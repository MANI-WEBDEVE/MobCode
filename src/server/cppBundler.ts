import { CPP_VIRTUAL_HEADERS } from './cppVirtualHeaders.ts';

export interface WorkspaceHeaderFile {
  path: string;
  content: string;
}

export interface CppBundleResult {
  bundledCode: string;
  usedVirtualHeaders: string[];
  inlinedWorkspaceFiles: string[];
  autoBootstrappedShaders: string[];
}

function normalizeHeaderKey(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').trim();
}

function escapeCppStringLiteral(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '')
    .replace(/\n/g, '\\n');
}

// Detect shader filenames referenced in C++ code (e.g. "grid.vert", "grid.frag", "geodesic.comp")
function detectReferencedShaderFiles(code: string): string[] {
  const found = new Set<string>();
  const regex = /"([a-zA-Z0-9_\-./]+\.(?:vert|frag|comp|glsl|vs|fs))"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(code)) !== null) {
    const clean = normalizeHeaderKey(match[1]);
    if (clean && !clean.includes('..') && !clean.includes('/')) {
      found.add(clean);
    }
  }
  return Array.from(found);
}

function defaultShaderStub(filename: string): string {
  if (filename.endsWith('.comp')) {
    return '#version 430 core\nlayout(local_size_x = 16, local_size_y = 16) in;\nvoid main() {}\n';
  }
  if (filename.endsWith('.frag') || filename.endsWith('.fs')) {
    return '#version 330 core\nout vec4 FragColor;\nvoid main() { FragColor = vec4(0.35, 0.8, 1.0, 1.0); }\n';
  }
  return '#version 330 core\nlayout(location = 0) in vec3 aPos;\nvoid main() { gl_Position = vec4(aPos, 1.0); }\n';
}

export function bundleCppSource(
  sourceCode: string,
  workspaceFiles: WorkspaceHeaderFile[] = [],
  entryFilename = 'main.cpp'
): CppBundleResult {
  const workspaceMap = new Map<string, string>();
  const basenameMap = new Map<string, string>();

  for (const file of workspaceFiles) {
    if (!file || typeof file.path !== 'string' || typeof file.content !== 'string') continue;
    const norm = normalizeHeaderKey(file.path).toLowerCase();
    workspaceMap.set(norm, file.content);
    const base = norm.split('/').pop();
    if (base && !basenameMap.has(base)) {
      basenameMap.set(base, file.content);
    }
  }

  const usedVirtual = new Set<string>();
  const inlinedLocal = new Set<string>();
  const emittedVirtualKeys = new Set<string>();
  const activeStack = new Set<string>();

  const expand = (code: string, currentFile: string, depth: number): string => {
    if (depth > 10) return code;

    const lines = code.split(/\r?\n/);
    const out: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const match = /^\s*#\s*include\s*([<"])([^>"]+)[>"].*$/.exec(line);
      if (!match) {
        out.push(line);
        continue;
      }

      const delimiter = match[1];
      const rawTarget = match[2];
      const cleanTarget = normalizeHeaderKey(rawTarget);
      const lowerKey = cleanTarget.toLowerCase();

      // 1. Check user's workspace headers first when using "..."
      if (delimiter === '"') {
        const localContent = workspaceMap.get(lowerKey) ?? basenameMap.get(lowerKey);
        if (localContent !== undefined) {
          if (!activeStack.has(lowerKey)) {
            activeStack.add(lowerKey);
            inlinedLocal.add(cleanTarget);
            out.push(`/* [CodeDesk Workspace Include: ${cleanTarget}] */`);
            out.push(`#line 1 "${cleanTarget.replace(/"/g, '')}"`);
            out.push(expand(localContent, cleanTarget, depth + 1));
            out.push(`#line ${i + 2} "${currentFile.replace(/"/g, '')}"`);
            activeStack.delete(lowerKey);
          }
          continue;
        }
      }

      // 2. Check built-in CodeDesk virtual graphics/math headers (<GL/glew.h>, <GLFW/glfw3.h>, etc.)
      const virtualContent = CPP_VIRTUAL_HEADERS[lowerKey];
      if (virtualContent !== undefined) {
        usedVirtual.add(cleanTarget);
        if (!emittedVirtualKeys.has(lowerKey)) {
          emittedVirtualKeys.add(lowerKey);
          out.push(`#line 1 "codedesk_virtual_${lowerKey.replace(/[^a-z0-9]/g, '_')}.hpp"`);
          out.push(virtualContent);
        }
        out.push(`#line ${i + 2} "${currentFile.replace(/"/g, '')}"`);
        continue;
      }

      // 3. Standard library or external header — keep untouched for GCC/Clang
      out.push(line);
    }

    return out.join('\n');
  };

  let bundledCode = expand(sourceCode, entryFilename, 0);

  // If using virtual OpenGL/GLFW graphics and the code reads external shader files (e.g. grid.vert, geodesic.comp),
  // ensure workspace shader files (or compatible default stubs if not yet created) exist in CWD BEFORE global
  // constructors (like `Engine engine;`) run, so both local GCC and cloud Judge0 run smoothly!
  const autoBootstrappedShaders: string[] = [];
  if (usedVirtual.size > 0) {
    const filesToMaterialize: Array<{ name: string; content: string }> = [];
    const seenNames = new Set<string>();

    // Materialize user's actual workspace shader/data files first
    for (const wf of workspaceFiles) {
      if (!wf || typeof wf.path !== 'string' || typeof wf.content !== 'string') continue;
      const clean = normalizeHeaderKey(wf.path);
      if (/\.(vert|frag|comp|glsl|vs|fs|txt|csv|obj)$/i.test(clean) && !clean.includes('/')) {
        if (!seenNames.has(clean.toLowerCase()) && wf.content.length <= 48_000) {
          seenNames.add(clean.toLowerCase());
          filesToMaterialize.push({ name: clean, content: wf.content });
        }
      }
    }

    // For any shader filename referenced by the C++ code that doesn't exist yet in workspace, provide a compatible stub
    for (const shaderName of detectReferencedShaderFiles(sourceCode)) {
      if (!seenNames.has(shaderName.toLowerCase())) {
        seenNames.add(shaderName.toLowerCase());
        autoBootstrappedShaders.push(shaderName);
        filesToMaterialize.push({ name: shaderName, content: defaultShaderStub(shaderName) });
      }
    }

    if (filesToMaterialize.length > 0) {
      const writeCalls = filesToMaterialize
        .map(
          (f) =>
            `    { FILE* fp = std::fopen("${escapeCppStringLiteral(f.name)}", "rb"); if (!fp) { fp = std::fopen("${escapeCppStringLiteral(f.name)}", "wb"); if (fp) { const char* d = "${escapeCppStringLiteral(f.content)}"; std::fwrite(d, 1, std::strlen(d), fp); std::fclose(fp); } } else { std::fclose(fp); } }`
        )
        .join('\n');

      // Use GCC constructor priority 101 so files exist BEFORE any global objects like `Engine engine;` construct!
      const assetBootstrap = `
#include <cstdio>
#include <cstring>
namespace codedesk_assets {
  __attribute__((constructor(101))) static void materializeAssets() {
${writeCalls}
  }
}
#line 1 "${entryFilename.replace(/"/g, '')}"
`;
      bundledCode = assetBootstrap + bundledCode;
    }
  }

  return {
    bundledCode,
    usedVirtualHeaders: Array.from(usedVirtual),
    inlinedWorkspaceFiles: Array.from(inlinedLocal),
    autoBootstrappedShaders,
  };
}
