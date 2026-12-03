import loadMujoco, {
  type MainModule,
  type MjData,
  type MjModel,
} from '@mujoco/mujoco';
// Vite resolves this to the served/hashed .wasm asset URL in both dev and production builds
import mujocoWasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import type { MujocoWorkspaceAsset } from '../shared/graphics.ts';
import {
  detectMenagerieRepoFolder,
  resolveMenagerieRobot,
  type MenagerieRobotEntry,
} from '../shared/mujocoMenagerie.ts';
import type { CompilerDiagnostic, ExecutionResult } from '../types/ide.ts';

export type MujocoModule = MainModule;

export interface MujocoActuatorInfo {
  index: number;
  name: string;
  min: number;
  max: number;
  limited: boolean;
}

export interface MujocoKeyframeInfo {
  index: number;
  name: string;
}

export interface MujocoModelSummary {
  nbody: number;
  ngeom: number;
  njnt: number;
  nq: number;
  nv: number;
  nu: number;
  nsite: number;
  ntendon: number;
  nmesh: number;
  nkey: number;
  nsensor: number;
  timestep: number;
  actuators: MujocoActuatorInfo[];
  keyframes: MujocoKeyframeInfo[];
  bodyNames: string[];
}

export interface AssetResolutionReport {
  menagerieRepo: string | null;
  fetchedFromMenagerie: string[];
  autoMatchedWorkspace: string[];
  proxiedFiles: string[];
}

export interface CompiledMujocoSession {
  mujoco: MujocoModule;
  model: MjModel;
  data: MjData;
  summary: MujocoModelSummary;
  assetReport: AssetResolutionReport;
  dispose: () => void;
}

let mujocoPromise: Promise<MujocoModule> | null = null;
let lastCompileError = '';

// In-memory browser cache for downloaded Menagerie CAD assets so re-runs are instant (0ms)
const menagerieAssetCache = new Map<string, Uint8Array | null>();

export async function getMujoco(
  onProgress?: (status: string) => void
): Promise<MujocoModule> {
  if (!mujocoPromise) {
    onProgress?.('Loading Google DeepMind MuJoCo WebAssembly engine...');
    mujocoPromise = loadMujoco({
      locateFile: (path: string) => (path.endsWith('.wasm') ? String(mujocoWasmUrl) : path),
      printErr: (text: string) => {
        if (text) lastCompileError = text;
      },
    })
      .then((mod) => {
        try {
          mod.FS.mkdir('/workspace');
        } catch {
          // directory already exists
        }
        return mod;
      })
      .catch((err) => {
        mujocoPromise = null;
        throw err;
      });
  }
  return mujocoPromise;
}

function normalizeVirtualPath(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  return `/workspace/${cleaned}`;
}

function joinPosix(baseDir: string, rel: string): string {
  if (!rel) return baseDir;
  if (rel.startsWith('/')) {
    return rel.startsWith('/workspace/') ? rel : `/workspace${rel}`;
  }
  const combined = `${baseDir.replace(/\/+$/, '')}/${rel}`;
  const out: string[] = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length > 1) out.pop();
    } else {
      out.push(part);
    }
  }
  return '/' + out.join('/');
}

function dirnamePosix(fullPath: string): string {
  const idx = fullPath.lastIndexOf('/');
  return idx <= 0 ? '/workspace' : fullPath.slice(0, idx);
}

function basenamePosix(p: string): string {
  const norm = p.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function ensureParentDirs(mujoco: MujocoModule, fullPath: string) {
  const parts = fullPath.split('/').filter(Boolean);
  let cur = '';
  for (let i = 0; i < parts.length - 1; i++) {
    cur += '/' + parts[i];
    try {
      mujoco.FS.mkdir(cur);
    } catch {
      // already exists
    }
  }
}

function fsFileExists(mujoco: MujocoModule, fullPath: string): boolean {
  try {
    mujoco.FS.stat(fullPath, false);
    return true;
  } catch {
    return false;
  }
}

function decodeWorkspaceAssetBytes(content: string): Uint8Array {
  if (content.startsWith('__BASE64__:')) {
    const b64 = content.slice('__BASE64__:'.length);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  return new TextEncoder().encode(content);
}

/**
 * Generates a valid, non-degenerate binary STL mesh (closed beveled octagonal prism)
 * so MuJoCo never crashes when a custom XML references a missing .stl file.
 */
function generateProceduralBinaryStl(label: string): Uint8Array {
  const sides = 12;
  const rx = 0.048;
  const ry = 0.048;
  const hz = 0.065;
  const triangles: Array<[number[], number[], number[]]> = [];

  const topCenter = [0, 0, hz];
  const botCenter = [0, 0, -hz];
  const topRing: number[][] = [];
  const botRing: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    topRing.push([x, y, hz]);
    botRing.push([x, y, -hz]);
  }

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    // Top cap (CCW looking from +Z)
    triangles.push([topCenter, topRing[i], topRing[next]]);
    // Bottom cap (CCW looking from -Z)
    triangles.push([botCenter, botRing[next], botRing[i]]);
    // Side quad (2 triangles)
    triangles.push([botRing[i], botRing[next], topRing[next]]);
    triangles.push([botRing[i], topRing[next], topRing[i]]);
  }

  const triCount = triangles.length;
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  const headerText = `CodeDesk proxy STL: ${label.slice(0, 56)}`;
  for (let i = 0; i < Math.min(80, headerText.length); i++) {
    bytes[i] = headerText.charCodeAt(i);
  }
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (const [a, b, c] of triangles) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    view.setFloat32(offset + 12, a[0], true);
    view.setFloat32(offset + 16, a[1], true);
    view.setFloat32(offset + 20, a[2], true);
    view.setFloat32(offset + 24, b[0], true);
    view.setFloat32(offset + 28, b[1], true);
    view.setFloat32(offset + 32, b[2], true);
    view.setFloat32(offset + 36, c[0], true);
    view.setFloat32(offset + 40, c[1], true);
    view.setFloat32(offset + 44, c[2], true);
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return bytes;
}

/**
 * Generates a valid, closed manifold ASCII Wavefront OBJ mesh for missing .obj references.
 */
function generateProceduralObj(label: string): Uint8Array {
  const sides = 12;
  const r = 0.048;
  const hz = 0.065;
  const lines: string[] = [`# CodeDesk proxy OBJ: ${label}`];
  // 1: top center, 2: bottom center
  lines.push(`v 0 0 ${hz}`);
  lines.push(`v 0 0 ${-hz}`);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    lines.push(`v ${(Math.cos(a) * r).toFixed(5)} ${(Math.sin(a) * r).toFixed(5)} ${hz}`);
  }
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    lines.push(`v ${(Math.cos(a) * r).toFixed(5)} ${(Math.sin(a) * r).toFixed(5)} ${-hz}`);
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const t0 = 3 + i;
    const t1 = 3 + next;
    const b0 = 3 + sides + i;
    const b1 = 3 + sides + next;
    lines.push(`f 1 ${t0} ${t1}`);
    lines.push(`f 2 ${b1} ${b0}`);
    lines.push(`f ${b0} ${b1} ${t1}`);
    lines.push(`f ${b0} ${t1} ${t0}`);
  }
  return new TextEncoder().encode(lines.join('\n') + '\n');
}

// Minimal valid 1x1 light-grey PNG for missing texture files
const FALLBACK_PNG_BYTES = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  ),
  (c) => c.charCodeAt(0)
);

async function fetchMenagerieAssetBytes(repoRelPath: string): Promise<Uint8Array | null> {
  const key = repoRelPath.replace(/^\/+/, '');
  if (menagerieAssetCache.has(key)) {
    return menagerieAssetCache.get(key) ?? null;
  }

  try {
    const res = await fetch(`/api/mujoco-menagerie/${key}`);
    if (!res.ok) {
      menagerieAssetCache.set(key, null);
      return null;
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    menagerieAssetCache.set(key, buf);
    return buf;
  } catch {
    return null;
  }
}

/**
 * Fetches an official Google DeepMind MuJoCo Menagerie robot's scene & robot XML
 * so it can be added straight into the user's workspace and simulated with real CAD meshes.
 */
export async function fetchOfficialMenagerieXmls(
  robot: MenagerieRobotEntry,
  onProgress?: (status: string) => void
): Promise<Array<{ path: string; content: string }>> {
  onProgress?.(`Downloading official ${robot.name} XML from Google DeepMind MuJoCo Menagerie...`);
  const filesToFetch = Array.from(new Set([robot.sceneFile, robot.robotFile]));
  const results: Array<{ path: string; content: string }> = [];

  for (const rel of filesToFetch) {
    const bytes = await fetchMenagerieAssetBytes(`${robot.repoFolder}/${rel}`);
    if (!bytes) {
      throw new Error(`Could not download ${robot.repoFolder}/${rel} from MuJoCo Menagerie.`);
    }
    const text = new TextDecoder().decode(bytes);
    const tagged = text.includes('menagerie:')
      ? text
      : `<!-- menagerie: ${robot.repoFolder} -->\n${text}`;
    results.push({
      path: `${robot.workspaceFolder}/${rel}`,
      content: tagged,
    });
  }

  return results;
}

export function mountWorkspaceInMujocoFS(
  mujoco: MujocoModule,
  workspaceFiles: MujocoWorkspaceAsset[] = []
): void {
  try {
    mujoco.FS.mkdir('/workspace');
  } catch {
    // exists
  }

  for (const file of workspaceFiles) {
    if (!file.path) continue;
    const full = normalizeVirtualPath(file.path);
    ensureParentDirs(mujoco, full);
    try {
      mujoco.FS.writeFile(full, decodeWorkspaceAssetBytes(file.content));
    } catch {
      // ignore individual unreadable workspace files
    }
  }
}

interface ParsedXmlRefs {
  meshdir: string;
  texturedir: string;
  includes: string[];
  meshes: string[];
  textures: string[];
  otherAssets: string[];
}

function parseXmlAssetReferences(xml: string): ParsedXmlRefs {
  let meshdir = '';
  let texturedir = '';
  let assetdir = '';

  const compilerMatch = xml.match(/<\s*compiler\b([^>]*)\/?>/i);
  if (compilerMatch?.[1]) {
    const attrs = compilerMatch[1];
    const mDir = attrs.match(/\bmeshdir\s*=\s*["']([^"']+)["']/i);
    const tDir = attrs.match(/\btexturedir\s*=\s*["']([^"']+)["']/i);
    const aDir = attrs.match(/\bassetdir\s*=\s*["']([^"']+)["']/i);
    if (aDir?.[1]) assetdir = aDir[1];
    if (mDir?.[1]) meshdir = mDir[1];
    if (tDir?.[1]) texturedir = tDir[1];
  }

  meshdir = meshdir || assetdir;
  texturedir = texturedir || assetdir;

  const includes: string[] = [];
  const meshes: string[] = [];
  const textures: string[] = [];
  const otherAssets: string[] = [];

  const incRe = /<\s*include\b[^>]*\bfile\s*=\s*["']([^"']+)["'][^>]*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = incRe.exec(xml)) !== null) {
    if (m[1]) includes.push(m[1].trim());
  }

  const meshRe = /<\s*mesh\b[^>]*\bfile\s*=\s*["']([^"']+)["'][^>]*\/?>/gi;
  while ((m = meshRe.exec(xml)) !== null) {
    if (m[1]) meshes.push(m[1].trim());
  }

  const texRe = /<\s*texture\b[^>]*\bfile\s*=\s*["']([^"']+)["'][^>]*\/?>/gi;
  while ((m = texRe.exec(xml)) !== null) {
    if (m[1]) textures.push(m[1].trim());
  }

  const otherRe = /<\s*(?:hfield|skin)\b[^>]*\bfile\s*=\s*["']([^"']+)["'][^>]*\/?>/gi;
  while ((m = otherRe.exec(xml)) !== null) {
    if (m[1]) otherAssets.push(m[1].trim());
  }

  return { meshdir, texturedir, includes, meshes, textures, otherAssets };
}

/**
 * Resolves all referenced XML includes, STL/OBJ meshes, and PNG textures across 3 tiers:
 * 1. Exact or basename-matched workspace file (fixes root vs assets/ folder mismatches).
 * 2. Official Google DeepMind MuJoCo Menagerie CAD asset download (cached via /api/mujoco-menagerie).
 * 3. Zero-crash procedural STL/OBJ/PNG fallback if offline or private custom mesh is missing.
 */
async function resolveAllReferencedAssets(params: {
  mujoco: MujocoModule;
  rootXml: string;
  virtualEntry: string;
  workspaceFiles: MujocoWorkspaceAsset[];
  onProgress?: (status: string) => void;
}): Promise<AssetResolutionReport> {
  const { mujoco, rootXml, virtualEntry, workspaceFiles, onProgress } = params;

  const menagerieRepo = detectMenagerieRepoFolder(rootXml, virtualEntry);
  const report: AssetResolutionReport = {
    menagerieRepo,
    fetchedFromMenagerie: [],
    autoMatchedWorkspace: [],
    proxiedFiles: [],
  };

  // Build fast basename lookup index from workspace files (for smart path auto-matching)
  const workspaceByBase = new Map<string, MujocoWorkspaceAsset>();
  for (const wf of workspaceFiles) {
    if (!wf.path) continue;
    const base = basenamePosix(wf.path).toLowerCase();
    if (!workspaceByBase.has(base)) {
      workspaceByBase.set(base, wf);
    }
  }

  const visitedXmlPaths = new Set<string>();
  const resolvedTargets = new Set<string>();
  const entryBaseDir = dirnamePosix(virtualEntry);

  async function resolveSingleAsset(
    targetVirtualPath: string,
    kind: 'xml' | 'mesh' | 'texture' | 'other',
    repoHintRelPath?: string
  ): Promise<boolean> {
    if (resolvedTargets.has(targetVirtualPath)) return true;
    resolvedTargets.add(targetVirtualPath);

    if (fsFileExists(mujoco, targetVirtualPath)) {
      return true;
    }

    const base = basenamePosix(targetVirtualPath);
    const baseLower = base.toLowerCase();

    // Tier 1: Smart basename match from workspace (e.g. user uploaded link0.stl at root, XML wants assets/link0.stl)
    const wsMatch = workspaceByBase.get(baseLower);
    if (wsMatch) {
      ensureParentDirs(mujoco, targetVirtualPath);
      mujoco.FS.writeFile(targetVirtualPath, decodeWorkspaceAssetBytes(wsMatch.content));
      report.autoMatchedWorkspace.push(targetVirtualPath.replace(/^\/workspace\//, ''));
      return true;
    }

    // Tier 2: Official Google DeepMind MuJoCo Menagerie auto-fetch (real CAD meshes & includes!)
    if (menagerieRepo) {
      const relFromEntry = targetVirtualPath.startsWith(entryBaseDir + '/')
        ? targetVirtualPath.slice(entryBaseDir.length + 1)
        : targetVirtualPath.replace(/^\/workspace\//, '');

      const candidates = new Set<string>();
      if (repoHintRelPath) candidates.add(`${menagerieRepo}/${repoHintRelPath.replace(/^\/+/, '')}`);
      candidates.add(`${menagerieRepo}/${relFromEntry}`);
      if (kind === 'mesh' || kind === 'texture') {
        candidates.add(`${menagerieRepo}/assets/${base}`);
      } else {
        candidates.add(`${menagerieRepo}/${base}`);
      }

      for (const candidate of candidates) {
        const bytes = await fetchMenagerieAssetBytes(candidate);
        if (bytes) {
          ensureParentDirs(mujoco, targetVirtualPath);
          mujoco.FS.writeFile(targetVirtualPath, bytes);
          report.fetchedFromMenagerie.push(base);
          return true;
        }
      }
    }

    // Tier 3: Zero-crash procedural STL/OBJ/PNG fallback (for offline or missing custom user meshes)
    if (kind !== 'xml') {
      ensureParentDirs(mujoco, targetVirtualPath);
      if (baseLower.endsWith('.stl')) {
        mujoco.FS.writeFile(targetVirtualPath, generateProceduralBinaryStl(base));
        report.proxiedFiles.push(targetVirtualPath.replace(/^\/workspace\//, ''));
        return true;
      }
      if (baseLower.endsWith('.obj')) {
        mujoco.FS.writeFile(targetVirtualPath, generateProceduralObj(base));
        report.proxiedFiles.push(targetVirtualPath.replace(/^\/workspace\//, ''));
        return true;
      }
      if (baseLower.endsWith('.png') || baseLower.endsWith('.jpg') || baseLower.endsWith('.jpeg')) {
        mujoco.FS.writeFile(targetVirtualPath, FALLBACK_PNG_BYTES);
        report.proxiedFiles.push(targetVirtualPath.replace(/^\/workspace\//, ''));
        return true;
      }
    }

    return false;
  }

  async function processXmlGraph(xmlText: string, xmlVirtualPath: string) {
    if (visitedXmlPaths.has(xmlVirtualPath)) return;
    visitedXmlPaths.add(xmlVirtualPath);

    const xmlDir = dirnamePosix(xmlVirtualPath);
    const refs = parseXmlAssetReferences(xmlText);

    // 1. Resolve <include file="..."/> first and recurse into them
    for (const inc of refs.includes) {
      const incTarget = joinPosix(xmlDir, inc);
      const ok = await resolveSingleAsset(incTarget, 'xml', inc);
      if (ok && fsFileExists(mujoco, incTarget)) {
        try {
          const incContent = mujoco.FS.readFile(incTarget, {
            encoding: 'utf8',
          }) as unknown as string;
          await processXmlGraph(incContent, incTarget);
        } catch {
          // ignore unreadable include
        }
      }
    }

    // 2. Collect all mesh / texture / other assets and resolve in fast parallel batches
    const meshBase = refs.meshdir ? joinPosix(xmlDir, refs.meshdir) : xmlDir;
    const texBase = refs.texturedir ? joinPosix(xmlDir, refs.texturedir) : xmlDir;

    const tasks: Array<{ target: string; kind: 'mesh' | 'texture' | 'other'; hint: string }> = [];
    for (const f of refs.meshes) {
      const hint = refs.meshdir ? `${refs.meshdir.replace(/\/+$/, '')}/${f}` : f;
      tasks.push({ target: joinPosix(meshBase, f), kind: 'mesh', hint });
    }
    for (const f of refs.textures) {
      const hint = refs.texturedir ? `${refs.texturedir.replace(/\/+$/, '')}/${f}` : f;
      tasks.push({ target: joinPosix(texBase, f), kind: 'texture', hint });
    }
    for (const f of refs.otherAssets) {
      tasks.push({ target: joinPosix(meshBase, f), kind: 'other', hint: f });
    }

    const total = tasks.length;
    if (total > 0 && menagerieRepo) {
      onProgress?.(`Loading ${total} official CAD mesh assets (${menagerieRepo})...`);
    }

    const BATCH = 10;
    let completed = 0;
    for (let i = 0; i < tasks.length; i += BATCH) {
      const slice = tasks.slice(i, i + BATCH);
      await Promise.all(
        slice.map((t) => resolveSingleAsset(t.target, t.kind, t.hint))
      );
      completed += slice.length;
      if (total >= 10 && menagerieRepo) {
        onProgress?.(`Loading CAD meshes (${completed}/${total})...`);
      }
    }
  }

  await processXmlGraph(rootXml, virtualEntry);
  return report;
}

/**
 * Synchronous last-resort fallback helper used by the Pyodide MuJoCo bridge
 * if a custom XML references a mesh/texture that wasn't pre-resolved.
 */
export function writeFallbackAssetToMujocoFS(
  mujoco: MujocoModule,
  targetVirtualPath: string
): boolean {
  const base = basenamePosix(targetVirtualPath);
  const baseLower = base.toLowerCase();
  if (fsFileExists(mujoco, targetVirtualPath)) return true;

  // Check if same filename already exists inside an adjacent assets/ directory
  const dir = dirnamePosix(targetVirtualPath);
  const siblingCandidates = [
    `${dir}/assets/${base}`,
    dir.endsWith('/assets') ? `${dir.slice(0, -7)}/${base}` : '',
  ].filter(Boolean);

  for (const cand of siblingCandidates) {
    if (fsFileExists(mujoco, cand)) {
      try {
        const bytes = mujoco.FS.readFile(cand);
        ensureParentDirs(mujoco, targetVirtualPath);
        mujoco.FS.writeFile(targetVirtualPath, bytes);
        return true;
      } catch {
        // continue
      }
    }
  }

  ensureParentDirs(mujoco, targetVirtualPath);
  if (baseLower.endsWith('.stl')) {
    mujoco.FS.writeFile(targetVirtualPath, generateProceduralBinaryStl(base));
    return true;
  }
  if (baseLower.endsWith('.obj')) {
    mujoco.FS.writeFile(targetVirtualPath, generateProceduralObj(base));
    return true;
  }
  if (/\.(png|jpg|jpeg)$/i.test(baseLower)) {
    mujoco.FS.writeFile(targetVirtualPath, FALLBACK_PNG_BYTES);
    return true;
  }
  return false;
}

export interface PythonMujocoPreResolveResult {
  workspaceFiles: MujocoWorkspaceAsset[];
  pathAliases: Record<string, string>;
  fetchedMenagerieRepos: string[];
  totalMeshesResolved: number;
}

/**
 * Async pre-resolution pass executed BEFORE Pyodide runs Python MuJoCo code.
 * Because Python's `mujoco.MjModel.from_xml_path` is synchronous, this pre-fetches
 * official Google DeepMind Menagerie XMLs and all referenced .stl/.obj/.png CAD meshes
 * for workspace XML files, `from_xml_path(...)` strings, and `load_robot_description(...)` calls.
 */
export async function preResolveMujocoAssetsForPython(params: {
  mujoco: MujocoModule;
  code: string;
  workspaceFiles: MujocoWorkspaceAsset[];
  onProgress?: (status: string) => void;
}): Promise<PythonMujocoPreResolveResult> {
  const { mujoco, code, workspaceFiles, onProgress } = params;
  const augmentedFiles: MujocoWorkspaceAsset[] = [...workspaceFiles];
  const existingPaths = new Set(
    workspaceFiles.map((f) => f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase())
  );
  const pathAliases: Record<string, string> = {};
  const fetchedMenagerieRepos = new Set<string>();
  let totalMeshesResolved = 0;

  mountWorkspaceInMujocoFS(mujoco, augmentedFiles);

  // Strip Python comments line-by-line so commented-out examples don't trigger extra downloads
  const uncommentedCode = code
    .split('\n')
    .map((line) => line.replace(/#.*$/, ''))
    .join('\n');

  // 1. Detect Menagerie robots referenced via load_robot_description("...") or XML file paths
  const requestedRobots = new Map<string, { robot: MenagerieRobotEntry; preferRobotFile?: string }>();
  const literalRegex = /["']([^"'\n]{3,260})["']/g;
  let match: RegExpExecArray | null;
  while ((match = literalRegex.exec(uncommentedCode)) !== null) {
    const lit = match[1].trim();
    const isXmlLit = /\.(xml|mjcf|urdf)$/i.test(lit);
    const isDescLit = /_description$|^(panda|franka|go2|g1|ur5e|h1)/i.test(lit);
    if (!isXmlLit && !isDescLit) continue;

    const robot = resolveMenagerieRobot(lit);
    if (robot) {
      const base = basenamePosix(lit).toLowerCase();
      const preferRobotFile =
        base === robot.robotFile.toLowerCase() ? robot.robotFile : robot.sceneFile;
      requestedRobots.set(robot.repoFolder, { robot, preferRobotFile });
      pathAliases[lit] = `${robot.workspaceFolder}/${preferRobotFile}`;
    }
  }

  // 2. Ensure any referenced Menagerie robot's official XMLs are downloaded & mounted
  for (const { robot } of requestedRobots.values()) {
    const sceneWorkspacePath = `${robot.workspaceFolder}/${robot.sceneFile}`;
    const robotWorkspacePath = `${robot.workspaceFolder}/${robot.robotFile}`;
    const hasScene = existingPaths.has(sceneWorkspacePath.toLowerCase());
    const hasRobot = existingPaths.has(robotWorkspacePath.toLowerCase());

    if (!hasScene || !hasRobot) {
      try {
        const fetched = await fetchOfficialMenagerieXmls(robot, onProgress);
        for (const item of fetched) {
          const norm = item.path.replace(/\\/g, '/').replace(/^\/+/, '');
          if (!existingPaths.has(norm.toLowerCase())) {
            existingPaths.add(norm.toLowerCase());
            augmentedFiles.push({ path: norm, content: item.content });
          }
          const full = normalizeVirtualPath(norm);
          ensureParentDirs(mujoco, full);
          mujoco.FS.writeFile(full, item.content);
        }
        fetchedMenagerieRepos.add(robot.repoFolder);
      } catch {
        // Offline or network failure; fall through to workspace / procedural resolution
      }
    }
  }

  // 3. Pre-resolve all referenced includes & CAD meshes for every XML/MJCF/URDF file
  const xmlFiles = augmentedFiles.filter((f) => /\.(xml|mjcf|urdf)$/i.test(f.path));
  for (const wf of xmlFiles) {
    const virtualEntry = normalizeVirtualPath(wf.path);
    const report = await resolveAllReferencedAssets({
      mujoco,
      rootXml: wf.content,
      virtualEntry,
      workspaceFiles: augmentedFiles,
      onProgress,
    });
    if (report.menagerieRepo && report.fetchedFromMenagerie.length > 0) {
      fetchedMenagerieRepos.add(report.menagerieRepo);
    }
    totalMeshesResolved +=
      report.fetchedFromMenagerie.length +
      report.autoMatchedWorkspace.length +
      report.proxiedFiles.length;
  }

  return {
    workspaceFiles: augmentedFiles,
    pathAliases,
    fetchedMenagerieRepos: Array.from(fetchedMenagerieRepos),
    totalMeshesResolved,
  };
}

export function extractModelSummary(mujoco: MujocoModule, model: MjModel): MujocoModelSummary {
  const actType = mujoco.mjtObj.mjOBJ_ACTUATOR.value;
  const keyType = mujoco.mjtObj.mjOBJ_KEY.value;
  const bodyType = mujoco.mjtObj.mjOBJ_BODY.value;

  const ctrlRange: Float64Array | number[] = model.actuator_ctrlrange ?? [];
  const ctrlLimited: Uint8Array | number[] = model.actuator_ctrllimited ?? [];

  const actuators: MujocoActuatorInfo[] = [];
  for (let i = 0; i < model.nu; i++) {
    let name = '';
    try {
      name = mujoco.mj_id2name(model, actType, i) || '';
    } catch {
      name = '';
    }
    const limited = Boolean(ctrlLimited[i]);
    const rawMin = Number(ctrlRange[i * 2] ?? -1);
    const rawMax = Number(ctrlRange[i * 2 + 1] ?? 1);
    const min = limited && rawMax > rawMin ? rawMin : -1.5;
    const max = limited && rawMax > rawMin ? rawMax : 1.5;
    actuators.push({
      index: i,
      name: name || `actuator_${i}`,
      min,
      max,
      limited,
    });
  }

  const keyframes: MujocoKeyframeInfo[] = [];
  for (let i = 0; i < model.nkey; i++) {
    let name = '';
    try {
      name = mujoco.mj_id2name(model, keyType, i) || '';
    } catch {
      name = '';
    }
    keyframes.push({
      index: i,
      name: name || `key_${i}`,
    });
  }

  const bodyNames: string[] = [];
  for (let i = 0; i < model.nbody; i++) {
    let name = '';
    try {
      name = mujoco.mj_id2name(model, bodyType, i) || '';
    } catch {
      name = '';
    }
    bodyNames.push(name || `body_${i}`);
  }

  return {
    nbody: model.nbody,
    ngeom: model.ngeom,
    njnt: model.njnt,
    nq: model.nq,
    nv: model.nv,
    nu: model.nu,
    nsite: model.nsite,
    ntendon: model.ntendon,
    nmesh: model.nmesh,
    nkey: model.nkey,
    nsensor: model.nsensor,
    timestep: Number(model.opt?.timestep ?? 0.002) || 0.002,
    actuators,
    keyframes,
    bodyNames,
  };
}

export async function compileMujocoModel(params: {
  xml: string;
  entryPath?: string;
  workspaceFiles?: MujocoWorkspaceAsset[];
  onProgress?: (status: string) => void;
}): Promise<CompiledMujocoSession> {
  const { xml, entryPath, workspaceFiles = [], onProgress } = params;
  const mujoco = await getMujoco(onProgress);
  lastCompileError = '';

  mountWorkspaceInMujocoFS(mujoco, workspaceFiles);

  const virtualEntry = normalizeVirtualPath(entryPath || 'model.xml');
  ensureParentDirs(mujoco, virtualEntry);
  mujoco.FS.writeFile(virtualEntry, xml);

  const assetReport = await resolveAllReferencedAssets({
    mujoco,
    rootXml: xml,
    virtualEntry,
    workspaceFiles,
    onProgress,
  });

  onProgress?.('Compiling robot kinematics & contacts in MuJoCo C++ WASM...');

  let model: MjModel | null = null;
  let lastErr: unknown = null;

  // Retry loop catches any unexpected relative mesh path MuJoCo reports at parse time
  for (let attempt = 0; attempt < 8; attempt++) {
    lastCompileError = '';
    try {
      model = mujoco.MjModel.from_xml_path(virtualEntry);
      break;
    } catch (err) {
      lastErr = err;
      const rawMsg =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
          ? err
          : lastCompileError || '';
      const missingMatch = rawMsg.match(/Error opening file\s*['"]([^'"]+)['"]/i);
      if (!missingMatch?.[1]) break;

      const missingRaw = missingMatch[1].trim();
      const missingVirtual = missingRaw.startsWith('/')
        ? missingRaw
        : joinPosix(dirnamePosix(virtualEntry), missingRaw);
      const base = basenamePosix(missingVirtual);
      const baseLower = base.toLowerCase();

      if (fsFileExists(mujoco, missingVirtual)) break;

      // Attempt Menagerie fetch, else procedural proxy
      let fixed = false;
      if (assetReport.menagerieRepo) {
        const bytes =
          (await fetchMenagerieAssetBytes(`${assetReport.menagerieRepo}/assets/${base}`)) ||
          (await fetchMenagerieAssetBytes(`${assetReport.menagerieRepo}/${base}`));
        if (bytes) {
          ensureParentDirs(mujoco, missingVirtual);
          mujoco.FS.writeFile(missingVirtual, bytes);
          assetReport.fetchedFromMenagerie.push(base);
          fixed = true;
        }
      }
      if (!fixed && baseLower.endsWith('.stl')) {
        ensureParentDirs(mujoco, missingVirtual);
        mujoco.FS.writeFile(missingVirtual, generateProceduralBinaryStl(base));
        assetReport.proxiedFiles.push(missingRaw);
        fixed = true;
      } else if (!fixed && baseLower.endsWith('.obj')) {
        ensureParentDirs(mujoco, missingVirtual);
        mujoco.FS.writeFile(missingVirtual, generateProceduralObj(base));
        assetReport.proxiedFiles.push(missingRaw);
        fixed = true;
      } else if (!fixed && /\.(png|jpg|jpeg)$/i.test(baseLower)) {
        ensureParentDirs(mujoco, missingVirtual);
        mujoco.FS.writeFile(missingVirtual, FALLBACK_PNG_BYTES);
        assetReport.proxiedFiles.push(missingRaw);
        fixed = true;
      }
      if (!fixed) break;
    }
  }

  if (!model) {
    const rawMsg =
      lastErr instanceof Error
        ? lastErr.message
        : typeof lastErr === 'string'
        ? lastErr
        : lastCompileError || 'Failed to compile MuJoCo XML model.';
    throw new Error(
      lastCompileError && !rawMsg.includes(lastCompileError)
        ? `${rawMsg}\n${lastCompileError}`
        : rawMsg
    );
  }

  const data = new mujoco.MjData(model);
  if (model.nkey > 0) {
    try {
      mujoco.mj_resetDataKeyframe(model, data, 0);
    } catch {
      mujoco.mj_resetData(model, data);
    }
  }
  mujoco.mj_forward(model, data);

  const summary = extractModelSummary(mujoco, model);
  let disposed = false;

  return {
    mujoco,
    model,
    data,
    summary,
    assetReport,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try {
        data.delete();
      } catch {
        // ignore
      }
      try {
        model.delete();
      } catch {
        // ignore
      }
    },
  };
}

function parseMujocoXmlDiagnostics(errMsg: string): CompilerDiagnostic[] {
  const diags: CompilerDiagnostic[] = [];
  const lineMatch = errMsg.match(/line\s+(\d+)/i);
  const line = lineMatch ? Math.max(1, Number(lineMatch[1])) : 1;
  diags.push({
    line,
    column: 1,
    severity: 'error',
    message: errMsg.trim(),
  });
  return diags;
}

/**
 * Compiles & validates an MJCF / URDF XML file in real Google DeepMind MuJoCo WASM
 * and returns an ExecutionResult that immediately opens the live 3D MuJoCo simulator.
 */
export async function runMujocoXmlFile(params: {
  xml: string;
  filename: string;
  workspaceFiles?: MujocoWorkspaceAsset[];
  autoDemo?: boolean;
  onProgress?: (status: string) => void;
}): Promise<ExecutionResult> {
  const { xml, filename, workspaceFiles = [], autoDemo = true, onProgress } = params;
  const startTime = Date.now();

  try {
    onProgress?.(`Compiling ${filename} in Google DeepMind MuJoCo WASM...`);
    const session = await compileMujocoModel({
      xml,
      entryPath: filename,
      workspaceFiles,
      onProgress,
    });
    const { summary, assetReport } = session;
    session.dispose();

    const modelNameMatch = xml.match(/model\s*=\s*["']([^"']+)["']/i);
    const title = modelNameMatch?.[1] || filename.replace(/^.*\//, '');

    const runtimeNotes: string[] = [
      'Running official Google DeepMind MuJoCo C++ physics engine natively via WebAssembly.',
    ];
    if (assetReport.fetchedFromMenagerie.length > 0) {
      runtimeNotes.push(
        `Loaded ${assetReport.fetchedFromMenagerie.length} real official CAD mesh/XML files from Google DeepMind MuJoCo Menagerie (${assetReport.menagerieRepo}).`
      );
    }
    if (assetReport.autoMatchedWorkspace.length > 0) {
      runtimeNotes.push(
        `Auto-matched ${assetReport.autoMatchedWorkspace.length} workspace mesh asset(s) into XML meshdir paths.`
      );
    }
    if (assetReport.proxiedFiles.length > 0) {
      const sample = assetReport.proxiedFiles.slice(0, 5).join(', ');
      const extra =
        assetReport.proxiedFiles.length > 5
          ? ` (+${assetReport.proxiedFiles.length - 5} more)`
          : '';
      runtimeNotes.push(
        `Auto-generated procedural 3D proxy meshes for ${assetReport.proxiedFiles.length} missing file(s): ${sample}${extra}. Use "Import Robot Folder" to load custom .stl/.obj CAD files.`
      );
    }

    const stdoutLines = [
      `MuJoCo Model Compiled: ${title}`,
      `Bodies: ${summary.nbody} | Geoms: ${summary.ngeom} | Joints: ${summary.njnt} | DOF (nq/nv): ${summary.nq}/${summary.nv}`,
      `Actuators: ${summary.nu} | Tendons: ${summary.ntendon} | Meshes: ${summary.nmesh} | Timestep: ${(summary.timestep * 1000).toFixed(2)} ms`,
      summary.actuators.length > 0
        ? `Controls: ${summary.actuators.map((a) => a.name).slice(0, 10).join(', ')}${summary.actuators.length > 10 ? ` (+${summary.actuators.length - 10} more)` : ''}`
        : 'Controls: Passive rigid-body physics (use Pull Robot to perturb)',
    ];

    return {
      success: true,
      stage: 'run',
      stdout: stdoutLines.join('\n') + '\n',
      stderr: '',
      compileOutput: '',
      exitCode: 0,
      timedOut: false,
      durationMs: Date.now() - startTime,
      diagnostics: [],
      compilerLabel: 'Google DeepMind MuJoCo WASM',
      runtimeNotes,
      graphicsScene: {
        mode: 'mujoco',
        title: `MuJoCo · ${title}`,
        frames: [],
        mujoco: {
          xml,
          entryPath: filename,
          workspaceFiles,
          autoDemo,
        },
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'MuJoCo XML compilation failed.';
    return {
      success: false,
      stage: 'compile',
      stdout: '',
      stderr: message,
      compileOutput: message,
      exitCode: 1,
      timedOut: false,
      durationMs: Date.now() - startTime,
      diagnostics: parseMujocoXmlDiagnostics(message),
      compilerLabel: 'Google DeepMind MuJoCo WASM',
    };
  }
}
