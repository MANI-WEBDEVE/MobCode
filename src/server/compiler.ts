import { spawn } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CppStandard } from '../shared/languages.ts';
import {
  CODEDESK_GFX_BEGIN,
  CODEDESK_GFX_END,
  type GraphicsScenePayload,
  type MissingLibraryHint,
} from '../shared/graphics.ts';
import { bundleCppSource, type WorkspaceHeaderFile } from './cppBundler.ts';

export interface CompilerDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface ExecutionResult {
  success: boolean;
  stage: 'compile' | 'run' | 'validation';
  stdout: string;
  stderr: string;
  compileOutput: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  diagnostics: CompilerDiagnostic[];
  compilerLabel: string;
  graphicsScene?: GraphicsScenePayload | null;
  plots?: string[];
  missingLibraries?: MissingLibraryHint[];
  runtimeNotes?: string[];
}

const MAX_CODE_BYTES = 200 * 1024;
const MAX_STDIN_BYTES = 64 * 1024;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024; // 2 MB to safely hold multi-frame 3D graphics JSON payloads
const MAX_TEXT_STDOUT_BYTES = 128 * 1024;
const COMPILE_TIMEOUT_MS = 12_000;
const RUN_TIMEOUT_MS = 12_000;
const REMOTE_TIMEOUT_MS = 18_000;

const ALLOWED_CPP_STANDARDS: Set<string> = new Set(['c++17', 'c++20', 'c++23']);

const binaryPathCache = new Map<string, string | null>();

async function resolveLocalBinary(binaryName: string): Promise<string | null> {
  if (binaryPathCache.has(binaryName)) {
    return binaryPathCache.get(binaryName) ?? null;
  }

  const candidateDirs = ['/usr/bin', '/usr/local/bin', '/bin'];
  for (const dir of candidateDirs) {
    const fullPath = path.join(dir, binaryName);
    try {
      await fs.access(fullPath, fsConstants.X_OK);
      binaryPathCache.set(binaryName, fullPath);
      return fullPath;
    } catch {
      // keep searching
    }
  }

  binaryPathCache.set(binaryName, null);
  return null;
}

interface SpawnCapture {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  truncated: boolean;
  enoent: boolean;
}

function runProcess(
  command: string,
  args: string[],
  options: {
    cwd: string;
    stdin?: string;
    timeoutMs: number;
  }
): Promise<SpawnCapture> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        PATH: '/usr/local/bin:/usr/bin:/bin',
        HOME: options.cwd,
        LANG: 'C.UTF-8',
        LC_ALL: 'C.UTF-8',
      },
    });

    let stdoutBytes = 0;
    let stderrBytes = 0;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, options.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes < MAX_OUTPUT_BYTES) {
        const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
        stdoutChunks.push(chunk.subarray(0, remaining));
        stdoutBytes += Math.min(chunk.length, remaining);
        if (chunk.length > remaining) truncated = true;
      } else {
        truncated = true;
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes < MAX_OUTPUT_BYTES) {
        const remaining = MAX_OUTPUT_BYTES - stderrBytes;
        stderrChunks.push(chunk.subarray(0, remaining));
        stderrBytes += Math.min(chunk.length, remaining);
        if (chunk.length > remaining) truncated = true;
      } else {
        truncated = true;
      }
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: '',
        stderr: `Failed to start runtime (${command}): ${err.message}`,
        exitCode: 1,
        timedOut: false,
        truncated: false,
        enoent: err.code === 'ENOENT',
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const suffix = truncated ? '\n[Output truncated at 128 KB]' : '';
      resolve({
        stdout:
          Buffer.concat(stdoutChunks).toString('utf8') +
          (stdoutBytes >= MAX_OUTPUT_BYTES ? suffix : ''),
        stderr:
          Buffer.concat(stderrChunks).toString('utf8') +
          (stderrBytes >= MAX_OUTPUT_BYTES ? suffix : ''),
        exitCode: code,
        timedOut,
        truncated,
        enoent: false,
      });
    });

    if (options.stdin && options.stdin.length > 0) {
      child.stdin.write(options.stdin);
    }
    child.stdin.end();
  });
}

function parseGccDiagnostics(output: string): CompilerDiagnostic[] {
  const diagnostics: CompilerDiagnostic[] = [];
  const regex =
    /(?:^|\n)[^\n:]*\.(?:cpp|cc|cxx|c|h|hpp):(\d+):(\d+):\s*(fatal error|error|warning):\s*(.+)/g;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(output)) !== null) {
    diagnostics.push({
      line: Number(match[1]),
      column: Number(match[2]),
      severity: match[3].includes('error') ? 'error' : 'warning',
      message: match[4].trim(),
    });
  }
  return diagnostics;
}

function parsePythonDiagnostics(stderr: string): CompilerDiagnostic[] {
  const diagnostics: CompilerDiagnostic[] = [];
  const lines = stderr.split('\n');
  let lastLine = 1;

  for (const line of lines) {
    const fileMatch = /File "[^"]+", line (\d+)/.exec(line);
    if (fileMatch) {
      lastLine = Number(fileMatch[1]);
    }
  }

  const trimmedLines = lines.map((l) => l.trim()).filter(Boolean);
  const errorMessage = trimmedLines[trimmedLines.length - 1];
  if (errorMessage && /Error:|Exception:/.test(errorMessage)) {
    diagnostics.push({
      line: lastLine,
      column: 1,
      severity: 'error',
      message: errorMessage,
    });
  }
  return diagnostics;
}

function decodeBase64Field(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    return Buffer.from(value, 'base64').toString('utf8');
  } catch {
    return value;
  }
}

function clampOutput(text: string): string {
  if (Buffer.byteLength(text, 'utf8') <= MAX_OUTPUT_BYTES) return text;
  return `${text.slice(0, MAX_OUTPUT_BYTES)}\n[Output truncated at 128 KB]`;
}

// Primary cloud execution engine (Judge0 CE — works reliably in slim Cloud Run containers)
async function executeViaJudge0(params: {
  language: string;
  code: string;
  stdin: string;
  cppStd: CppStandard;
  startTime: number;
}): Promise<ExecutionResult | null> {
  const { language, code, stdin, cppStd, startTime } = params;

  const langConfig: Record<
    string,
    { languageId: number; compilerOptions?: string; label: string }
  > = {
    cpp: {
      languageId: 105, // GCC 14.1.0
      compilerOptions: `-std=${cppStd} -O2 -Wall -Wno-unknown-pragmas -Wno-reorder -Wno-unused-variable -Wno-sign-compare`,
      label: `GCC 14 (${cppStd.toUpperCase()})`,
    },
    c: {
      languageId: 50, // GCC 9.2.0
      compilerOptions: '-std=c17 -O2 -Wall',
      label: 'GCC (C17)',
    },
    python: {
      languageId: 71, // Python 3
      label: 'Python 3',
    },
    javascript: {
      languageId: 63, // Node.js
      label: 'Node.js',
    },
    typescript: {
      languageId: 74, // TypeScript
      label: 'TypeScript',
    },
    java: {
      languageId: 62, // OpenJDK
      label: 'Java (OpenJDK)',
    },
    rust: {
      languageId: 73, // Rust
      label: 'Rust (rustc)',
    },
  };

  const cfg = langConfig[language];
  if (!cfg) return null;

  try {
    const body: Record<string, unknown> = {
      language_id: cfg.languageId,
      source_code: Buffer.from(code, 'utf8').toString('base64'),
      stdin: Buffer.from(stdin, 'utf8').toString('base64'),
    };
    if (cfg.compilerOptions) {
      body.compiler_options = cfg.compilerOptions;
    }

    const res = await fetch(
      'https://ce.judge0.com/submissions?base64_encoded=true&wait=true',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
      }
    );

    if (!res.ok) return null;

    const data = (await res.json()) as {
      stdout?: string | null;
      stderr?: string | null;
      compile_output?: string | null;
      message?: string | null;
      status?: { id?: number; description?: string };
    };

    const statusId = data.status?.id ?? 0;
    const stdout = clampOutput(decodeBase64Field(data.stdout));
    const stderr = clampOutput(decodeBase64Field(data.stderr));
    const compileOutput = clampOutput(decodeBase64Field(data.compile_output)).trim();
    const message = decodeBase64Field(data.message).trim();
    const durationMs = Date.now() - startTime;

    const isCompileError = statusId === 6;
    const isTimedOut = statusId === 5;
    const isSuccess = statusId === 3;

    let diagnostics: CompilerDiagnostic[] = [];
    if (language === 'cpp' || language === 'c') {
      diagnostics = parseGccDiagnostics(compileOutput);
    } else if (language === 'python' && stderr) {
      diagnostics = parsePythonDiagnostics(stderr);
    }

    if (isCompileError) {
      return {
        success: false,
        stage: 'compile',
        stdout: '',
        stderr: compileOutput || message || 'Compilation failed.',
        compileOutput,
        exitCode: 1,
        timedOut: false,
        durationMs,
        diagnostics,
        compilerLabel: cfg.label,
      };
    }

    const combinedStderr = [
      stderr,
      isTimedOut ? 'Process terminated: Time Limit Exceeded.' : '',
      !isSuccess && !stderr && message ? message : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      success: isSuccess,
      stage: 'run',
      stdout,
      stderr: combinedStderr,
      compileOutput,
      exitCode: isSuccess ? 0 : 1,
      timedOut: isTimedOut,
      durationMs,
      diagnostics,
      compilerLabel: cfg.label,
    };
  } catch {
    return null;
  }
}

// Secondary cloud execution fallback (Wandbox — GCC HEAD / CPython)
async function executeViaWandbox(params: {
  language: string;
  code: string;
  stdin: string;
  cppStd: CppStandard;
  startTime: number;
}): Promise<ExecutionResult | null> {
  const { language, code, stdin, cppStd, startTime } = params;

  const wandboxMap: Record<string, { compiler: string; options?: string; label: string }> = {
    cpp: {
      compiler: 'gcc-head',
      options: `${cppStd},warning`,
      label: `GCC (${cppStd.toUpperCase()})`,
    },
    c: {
      compiler: 'gcc-head-c',
      options: 'c17,warning',
      label: 'GCC (C17)',
    },
    python: {
      compiler: 'cpython-3.12.16',
      label: 'Python 3.12',
    },
  };

  const cfg = wandboxMap[language];
  if (!cfg) return null;

  try {
    const res = await fetch('https://wandbox.org/api/compile.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compiler: cfg.compiler,
        options: cfg.options ?? '',
        code,
        stdin,
      }),
      signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
    });

    if (!res.ok) return null;

    const data = (await res.json()) as {
      status?: string;
      compiler_output?: string;
      compiler_error?: string;
      program_output?: string;
      program_error?: string;
    };

    const programError = data.program_error ?? '';
    if (programError.includes('OCI runtime error')) {
      return null;
    }

    const compileOutput = [data.compiler_output, data.compiler_error]
      .filter(Boolean)
      .join('\n')
      .trim();
    const exitCode = data.status !== undefined ? Number(data.status) : 1;
    const hasRunOutput = Boolean(data.program_output) || Boolean(programError);
    const isCompileFail = exitCode !== 0 && Boolean(data.compiler_error) && !hasRunOutput;

    const diagnostics =
      language === 'cpp' || language === 'c'
        ? parseGccDiagnostics(compileOutput)
        : language === 'python' && programError
        ? parsePythonDiagnostics(programError)
        : [];

    return {
      success: exitCode === 0,
      stage: isCompileFail ? 'compile' : 'run',
      stdout: clampOutput(data.program_output ?? ''),
      stderr: clampOutput(isCompileFail ? compileOutput : programError),
      compileOutput: clampOutput(compileOutput),
      exitCode: Number.isFinite(exitCode) ? exitCode : 1,
      timedOut: false,
      durationMs: Date.now() - startTime,
      diagnostics,
      compilerLabel: cfg.label,
    };
  } catch {
    return null;
  }
}

async function executeViaCloudFallback(params: {
  language: string;
  code: string;
  stdin: string;
  cppStd: CppStandard;
  startTime: number;
}): Promise<ExecutionResult> {
  const judge0 = await executeViaJudge0(params);
  if (judge0) return judge0;

  const wandbox = await executeViaWandbox(params);
  if (wandbox) return wandbox;

  return {
    success: false,
    stage: 'run',
    stdout: '',
    stderr:
      'Compiler service is temporarily busy. Please try running your code again in a moment.',
    compileOutput: '',
    exitCode: 1,
    timedOut: false,
    durationMs: Date.now() - params.startTime,
    diagnostics: [],
    compilerLabel: 'Compiler',
  };
}

function extractGraphicsPayload(rawStdout: string): {
  stdout: string;
  graphicsScene: GraphicsScenePayload | null;
} {
  const startIdx = rawStdout.indexOf(CODEDESK_GFX_BEGIN);
  const endIdx = rawStdout.indexOf(CODEDESK_GFX_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return { stdout: clampTextStdout(rawStdout), graphicsScene: null };
  }

  const jsonBody = rawStdout.slice(startIdx + CODEDESK_GFX_BEGIN.length, endIdx).trim();
  const stripped = `${rawStdout.slice(0, startIdx)}${rawStdout.slice(
    endIdx + CODEDESK_GFX_END.length
  )}`.trim();

  try {
    const parsed = JSON.parse(jsonBody) as GraphicsScenePayload;
    if (
      parsed &&
      ((parsed.mode === 'mujoco' && Boolean(parsed.mujoco)) ||
        (Array.isArray(parsed.frames) && parsed.frames.length > 0))
    ) {
      return { stdout: clampTextStdout(stripped), graphicsScene: parsed };
    }
  } catch {
    // fallback to returning stripped text if JSON was truncated
  }
  return { stdout: clampTextStdout(stripped), graphicsScene: null };
}

function clampTextStdout(text: string): string {
  if (Buffer.byteLength(text, 'utf8') <= MAX_TEXT_STDOUT_BYTES) return text;
  return `${text.slice(0, MAX_TEXT_STDOUT_BYTES)}\n[Output truncated at 128 KB]`;
}

function detectMissingLibraries(
  language: string,
  compileOutput: string,
  stderr: string
): MissingLibraryHint[] {
  const hints: MissingLibraryHint[] = [];
  const seen = new Set<string>();
  const combined = `${compileOutput}\n${stderr}`;

  if (language === 'cpp' || language === 'c') {
    const headerRegex = /fatal error:\s*([^\s:]+):\s*No such file or directory/gi;
    let m: RegExpExecArray | null;
    while ((m = headerRegex.exec(combined)) !== null) {
      const header = m[1].trim();
      if (seen.has(header)) continue;
      seen.add(header);
      hints.push({
        kind: 'cpp-header',
        name: header,
        suggestion: `Header "${header}" was not found. Create "${header}" in your workspace or use built-in mobile headers (GL/glew.h, GL/glut.h, GLFW/glfw3.h, SDL2/SDL.h, graphics.h, glm/glm.hpp, mujoco/mujoco.h, codedesk/canvas3d.hpp).`,
        canCreateHeader: true,
      });
    }
  }

  if (language === 'python') {
    const modRegex = /ModuleNotFoundError:\s*No module named ['"]([^'"]+)['"]/gi;
    let m: RegExpExecArray | null;
    while ((m = modRegex.exec(combined)) !== null) {
      const mod = m[1].trim();
      if (seen.has(mod)) continue;
      seen.add(mod);
      hints.push({
        kind: 'python-module',
        name: mod,
        suggestion: `Module "${mod}" is not installed on the server. Run with Mobile Scientific Python (WebAssembly) for mujoco, numpy, scipy, pandas, matplotlib, scikit-learn, sympy, and PyTorch-compatible torch.`,
        canRunInMobilePy: true,
      });
    }
  }

  return hints;
}

function enrichExecutionResult(
  result: ExecutionResult,
  language: string,
  runtimeNotes: string[]
): ExecutionResult {
  const { stdout, graphicsScene } = extractGraphicsPayload(result.stdout);
  const missingLibraries = detectMissingLibraries(language, result.compileOutput, result.stderr);
  return {
    ...result,
    stdout,
    graphicsScene,
    missingLibraries: missingLibraries.length > 0 ? missingLibraries : undefined,
    runtimeNotes: runtimeNotes.length > 0 ? runtimeNotes : undefined,
  };
}

export async function executeCode(params: {
  language: string;
  code: string;
  stdin?: string;
  cppStandard?: CppStandard;
  workspaceFiles?: WorkspaceHeaderFile[];
}): Promise<ExecutionResult> {
  const { language, code, stdin = '', workspaceFiles = [] } = params;
  const cppStd = ALLOWED_CPP_STANDARDS.has(params.cppStandard ?? '')
    ? (params.cppStandard as CppStandard)
    : 'c++20';

  if (typeof code !== 'string' || Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
    return {
      success: false,
      stage: 'validation',
      stdout: '',
      stderr: 'Source code exceeds the 200 KB limit.',
      compileOutput: '',
      exitCode: 1,
      timedOut: false,
      durationMs: 0,
      diagnostics: [],
      compilerLabel: 'Validator',
    };
  }

  if (typeof stdin !== 'string' || Buffer.byteLength(stdin, 'utf8') > MAX_STDIN_BYTES) {
    return {
      success: false,
      stage: 'validation',
      stdout: '',
      stderr: 'Standard input exceeds the 64 KB limit.',
      compileOutput: '',
      exitCode: 1,
      timedOut: false,
      durationMs: 0,
      diagnostics: [],
      compilerLabel: 'Validator',
    };
  }

  const startTime = Date.now();

  // Remote-compiled languages without local toolchains (Java, Rust, TypeScript)
  if (language === 'java' || language === 'rust' || language === 'typescript') {
    const remoteRes = await executeViaCloudFallback({ language, code, stdin, cppStd, startTime });
    return enrichExecutionResult(remoteRes, language, []);
  }

  // C++ and C: bundle workspace headers & built-in mobile graphics headers first
  if (language === 'cpp' || language === 'c') {
    const bundled = bundleCppSource(code, workspaceFiles, language === 'cpp' ? 'main.cpp' : 'main.c');
    const usesVirtualGraphics = bundled.usedVirtualHeaders.length > 0;
    const effectiveLang = usesVirtualGraphics ? 'cpp' : language;
    const isCpp = effectiveLang === 'cpp';
    const runtimeNotes: string[] = [];

    if (bundled.usedVirtualHeaders.length > 0) {
      runtimeNotes.push(
        `Mobile Graphics Bridge enabled for: ${bundled.usedVirtualHeaders.map((h) => `<${h}>`).join(', ')}`
      );
    }
    if (bundled.inlinedWorkspaceFiles.length > 0) {
      runtimeNotes.push(
        `Linked workspace headers: ${bundled.inlinedWorkspaceFiles.join(', ')}`
      );
    }
    if (bundled.autoBootstrappedShaders.length > 0) {
      runtimeNotes.push(
        `Provided compatible shader stubs for missing files: ${bundled.autoBootstrappedShaders.join(', ')}`
      );
    }

    const localCompiler = await resolveLocalBinary(isCpp ? 'g++' : 'gcc');
    if (!localCompiler) {
      const remoteRes = await executeViaCloudFallback({
        language: effectiveLang,
        code: bundled.bundledCode,
        stdin,
        cppStd,
        startTime,
      });
      return enrichExecutionResult(remoteRes, language, runtimeNotes);
    }

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codedesk-'));
    try {
      const sourceFile = isCpp ? 'main.cpp' : 'main.c';
      const binaryName = 'main_bin';
      const compilerArgs = isCpp
        ? [`-std=${cppStd}`, '-O2', '-Wall', '-Wno-unknown-pragmas', '-Wno-reorder', '-Wno-unused-variable', '-Wno-sign-compare', '-o', binaryName, sourceFile]
        : ['-std=c17', '-O2', '-Wall', '-Wno-unknown-pragmas', '-Wno-unused-variable', '-o', binaryName, sourceFile];
      const compilerLabel = isCpp
        ? usesVirtualGraphics
          ? `g++ (${cppStd.toUpperCase()}) + Mobile 3D/2D Bridge`
          : `g++ (${cppStd.toUpperCase()})`
        : 'gcc (C17)';

      await fs.writeFile(path.join(tempDir, sourceFile), bundled.bundledCode, 'utf8');

      // Materialize workspace XML/MJCF/URDF/data assets into tempDir so C++ mj_loadXML() / fopen() can read them
      for (const wf of workspaceFiles) {
        if (!wf?.path || typeof wf.content !== 'string') continue;
        if (!/\.(xml|mjcf|urdf|txt|json|csv|obj|mtl)$/i.test(wf.path)) continue;
        const cleanRel = wf.path.replace(/\\/g, '/').replace(/^\/+/, '');
        if (!cleanRel || cleanRel.includes('..')) continue;
        const dest = path.resolve(tempDir, cleanRel);
        if (!dest.startsWith(path.resolve(tempDir) + path.sep)) continue;
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, wf.content, 'utf8');
      }

      const compileRes = await runProcess(localCompiler, compilerArgs, {
        cwd: tempDir,
        timeoutMs: COMPILE_TIMEOUT_MS,
      });

      if (compileRes.enoent) {
        const remoteRes = await executeViaCloudFallback({
          language: effectiveLang,
          code: bundled.bundledCode,
          stdin,
          cppStd,
          startTime,
        });
        return enrichExecutionResult(remoteRes, language, runtimeNotes);
      }

      const compileOutput = [compileRes.stdout, compileRes.stderr]
        .filter(Boolean)
        .join('\n')
        .trim();
      const diagnostics = parseGccDiagnostics(compileOutput);

      if (compileRes.timedOut || compileRes.exitCode !== 0) {
        return enrichExecutionResult(
          {
            success: false,
            stage: 'compile',
            stdout: '',
            stderr: compileRes.timedOut
              ? 'Compilation timed out after 12 seconds.'
              : compileOutput || 'Compilation failed.',
            compileOutput,
            exitCode: compileRes.exitCode,
            timedOut: compileRes.timedOut,
            durationMs: Date.now() - startTime,
            diagnostics,
            compilerLabel,
          },
          language,
          runtimeNotes
        );
      }

      const runRes = await runProcess(path.join(tempDir, binaryName), [], {
        cwd: tempDir,
        stdin,
        timeoutMs: RUN_TIMEOUT_MS,
      });

      return enrichExecutionResult(
        {
          success: !runRes.timedOut && runRes.exitCode === 0,
          stage: 'run',
          stdout: runRes.stdout,
          stderr: runRes.timedOut
            ? `${runRes.stderr}\nProcess terminated: Time Limit Exceeded (6s).`.trim()
            : runRes.stderr,
          compileOutput,
          exitCode: runRes.exitCode,
          timedOut: runRes.timedOut,
          durationMs: Date.now() - startTime,
          diagnostics,
          compilerLabel,
        },
        language,
        runtimeNotes
      );
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  // Python: prefer local python3 if installed, otherwise seamlessly use cloud compiler
  if (language === 'python') {
    const localPython = await resolveLocalBinary('python3');
    if (!localPython) {
      const remoteRes = await executeViaCloudFallback({ language, code, stdin, cppStd, startTime });
      return enrichExecutionResult(remoteRes, language, []);
    }

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codedesk-'));
    try {
      // Write workspace .py helper files into tempDir safely for local imports
      for (const wf of workspaceFiles) {
        if (!wf.path.endsWith('.py')) continue;
        const safeRel = wf.path.replace(/^\/+/, '');
        const fullTarget = path.resolve(tempDir, safeRel);
        if (!fullTarget.startsWith(tempDir + path.sep)) continue;
        await fs.mkdir(path.dirname(fullTarget), { recursive: true });
        await fs.writeFile(fullTarget, wf.content, 'utf8');
      }

      const sourceFile = 'main.py';
      await fs.writeFile(path.join(tempDir, sourceFile), code, 'utf8');

      const runRes = await runProcess(localPython, ['-u', sourceFile], {
        cwd: tempDir,
        stdin,
        timeoutMs: RUN_TIMEOUT_MS,
      });

      if (runRes.enoent) {
        const remoteRes = await executeViaCloudFallback({ language, code, stdin, cppStd, startTime });
        return enrichExecutionResult(remoteRes, language, []);
      }

      const diagnostics = runRes.exitCode !== 0 ? parsePythonDiagnostics(runRes.stderr) : [];

      return enrichExecutionResult(
        {
          success: !runRes.timedOut && runRes.exitCode === 0,
          stage: 'run',
          stdout: runRes.stdout,
          stderr: runRes.timedOut
            ? `${runRes.stderr}\nProcess terminated: Time Limit Exceeded (6s).`.trim()
            : runRes.stderr,
          compileOutput: '',
          exitCode: runRes.exitCode,
          timedOut: runRes.timedOut,
          durationMs: Date.now() - startTime,
          diagnostics,
          compilerLabel: 'Python 3',
        },
        language,
        []
      );
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  // JavaScript: always uses the active Node.js runtime (process.execPath)
  if (language === 'javascript') {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codedesk-'));
    try {
      const sourceFile = 'main.mjs';
      await fs.writeFile(path.join(tempDir, sourceFile), code, 'utf8');

      const runRes = await runProcess(process.execPath, [sourceFile], {
        cwd: tempDir,
        stdin,
        timeoutMs: RUN_TIMEOUT_MS,
      });

      return enrichExecutionResult(
        {
          success: !runRes.timedOut && runRes.exitCode === 0,
          stage: 'run',
          stdout: runRes.stdout,
          stderr: runRes.timedOut
            ? `${runRes.stderr}\nProcess terminated: Time Limit Exceeded (6s).`.trim()
            : runRes.stderr,
          compileOutput: '',
          exitCode: runRes.exitCode,
          timedOut: runRes.timedOut,
          durationMs: Date.now() - startTime,
          diagnostics: [],
          compilerLabel: 'Node.js',
        },
        language,
        []
      );
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return {
    success: false,
    stage: 'validation',
    stdout: '',
    stderr: `Direct execution is available for C++, C, Python, JavaScript, TypeScript, Java, and Rust. ${language.toUpperCase()} files can be edited and viewed in the editor.`,
    compileOutput: '',
    exitCode: 1,
    timedOut: false,
    durationMs: 0,
    diagnostics: [],
    compilerLabel: 'Runtime',
  };
}
