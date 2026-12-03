import type { MjData, MjModel } from '@mujoco/mujoco';
import {
  CODEDESK_GFX_BEGIN,
  CODEDESK_GFX_END,
  type GraphicsScenePayload,
  type MujocoWorkspaceAsset,
} from '../shared/graphics.ts';
import { resolveMenagerieRobot } from '../shared/mujocoMenagerie.ts';
import { MUJOCO_ROBOT_MODELS } from '../shared/mujocoModels.ts';
import {
  extractModelSummary,
  getMujoco,
  mountWorkspaceInMujocoFS,
  preResolveMujocoAssetsForPython,
  writeFallbackAssetToMujocoFS,
  type CompiledMujocoSession,
  type MujocoModule,
  type PythonMujocoPreResolveResult,
} from './mujocoRuntime.ts';

interface StoredModel {
  model: MjModel;
  xml: string;
  entryPath: string;
}

interface LiveMujocoSession {
  id: number;
  mujoco: MujocoModule;
  modelId: number;
  dataId: number;
  model: MjModel;
  data: MjData;
  xml: string;
  entryPath: string;
  running: boolean;
  pendingResolve: ((stepBudget: number) => void) | null;
  resetFlag: boolean;
}

export interface LiveBridgeCallbacks {
  onLiveScene?: (scene: GraphicsScenePayload, stdoutSoFar: string) => void;
  onLiveStdout?: (stdoutSoFar: string) => void;
}

const modelStore = new Map<number, StoredModel>();
const dataStore = new Map<number, { data: MjData; modelId: number }>();
const liveSessions = new Map<number, LiveMujocoSession>();
let nextHandleId = 1;
let latestWorkspaceFiles: MujocoWorkspaceAsset[] = [];
let latestPathAliases: Record<string, string> = {};
let activeLiveCallbacks: LiveBridgeCallbacks | null = null;

function clearStaleHandlesIfHuge() {
  if (modelStore.size <= 16 && dataStore.size <= 32) return;
  const activeModelIds = new Set<number>();
  const activeDataIds = new Set<number>();
  for (const sess of liveSessions.values()) {
    activeModelIds.add(sess.modelId);
    activeDataIds.add(sess.dataId);
  }
  for (const [id, entry] of dataStore) {
    if (activeDataIds.has(id)) continue;
    try {
      entry.data.delete();
    } catch {
      // ignore
    }
    dataStore.delete(id);
  }
  for (const [id, entry] of modelStore) {
    if (activeModelIds.has(id)) continue;
    try {
      entry.model.delete();
    } catch {
      // ignore
    }
    modelStore.delete(id);
  }
}

export function stopLiveMujocoSession(sessionId: number): void {
  const sess = liveSessions.get(sessionId);
  if (!sess) return;
  sess.running = false;
  if (sess.pendingResolve) {
    const resolve = sess.pendingResolve;
    sess.pendingResolve = null;
    resolve(0);
  }
}

export function stopAllLiveMujocoSessions(): void {
  for (const id of Array.from(liveSessions.keys())) {
    stopLiveMujocoSession(id);
  }
}

export function isLiveMujocoSessionRunning(sessionId: number): boolean {
  return Boolean(liveSessions.get(sessionId)?.running);
}

/**
 * Advances a suspended live continuous Python viewer loop by `stepBudget` physics iterations
 * synchronized to the 3D viewport's animation frame (or applies a user-requested Reset).
 */
export function driveLiveMujocoFrame(
  sessionId: number,
  stepBudget: number,
  resetKeyIdx?: number | null
): boolean {
  const sess = liveSessions.get(sessionId);
  if (!sess) return false;

  if (resetKeyIdx !== undefined && resetKeyIdx !== null) {
    try {
      if (sess.model.nkey > 0 && resetKeyIdx >= 0 && resetKeyIdx < sess.model.nkey) {
        sess.mujoco.mj_resetDataKeyframe(sess.model, sess.data, resetKeyIdx);
      } else {
        sess.mujoco.mj_resetData(sess.model, sess.data);
      }
      sess.mujoco.mj_forward(sess.model, sess.data);
      sess.resetFlag = true;
    } catch {
      // ignore
    }
  }

  if (!sess.running) return false;

  if (stepBudget > 0 && sess.pendingResolve) {
    const resolve = sess.pendingResolve;
    sess.pendingResolve = null;
    resolve(Math.max(1, Math.min(64, Math.floor(stepBudget))));
  }

  return sess.running;
}

/**
 * Attaches MujocoViewport directly to Python's live WASM (mujoco, model, data) handles
 * for zero-copy, zero-reset, true real-time continuous 3D rendering.
 */
export function attachLiveMujocoSession(sessionId: number): CompiledMujocoSession | null {
  const sess = liveSessions.get(sessionId);
  if (!sess) return null;

  const summary = extractModelSummary(sess.mujoco, sess.model);
  return {
    mujoco: sess.mujoco,
    model: sess.model,
    data: sess.data,
    summary,
    assetReport: {
      menagerieRepo: null,
      fetchedFromMenagerie: [],
      autoMatchedWorkspace: [],
      proxiedFiles: [],
    },
    dispose: () => {
      // Stop the Python loop cleanly; keep WASM model/data intact until next GC cleanup
      stopLiveMujocoSession(sessionId);
      liveSessions.delete(sessionId);
    },
  };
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

function dirnamePosix(fullPath: string): string {
  const idx = fullPath.lastIndexOf('/');
  return idx <= 0 ? '/workspace' : fullPath.slice(0, idx);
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

function fsFileExists(mujoco: MujocoModule, fullPath: string): boolean {
  try {
    mujoco.FS.stat(fullPath, false);
    return true;
  } catch {
    return false;
  }
}

function copyIntoTypedArray(target: ArrayLike<number> | undefined | null, src: unknown) {
  if (!target || !Array.isArray(src)) return;
  const writable = target as unknown as { [index: number]: number; length: number };
  const n = Math.min(writable.length, src.length);
  for (let i = 0; i < n; i++) {
    const val = Number(src[i]);
    if (Number.isFinite(val)) writable[i] = val;
  }
}

function compileXmlWithSyncRetry(mujoco: MujocoModule, fullPath: string): MjModel {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 16; attempt++) {
    try {
      return mujoco.MjModel.from_xml_path(fullPath);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const missingMatch = msg.match(/Error opening file\s*['"]([^'"]+)['"]/i);
      if (!missingMatch?.[1]) break;

      const missingRaw = missingMatch[1].trim();
      const missingVirtual = missingRaw.startsWith('/')
        ? missingRaw
        : joinPosix(dirnamePosix(fullPath), missingRaw);

      if (!writeFallbackAssetToMujocoFS(mujoco, missingVirtual)) {
        break;
      }
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(String(lastErr ?? `Failed to load MuJoCo XML: ${fullPath}`));
}

function summarizeModel(m: MjModel, xml: string, entryPath: string, handleId: number) {
  return {
    id: handleId,
    xml,
    entryPath,
    nbody: m.nbody,
    ngeom: m.ngeom,
    njnt: m.njnt,
    nq: m.nq,
    nv: m.nv,
    nu: m.nu,
    nsite: m.nsite,
    ntendon: m.ntendon,
    nkey: m.nkey,
    nsensor: m.nsensor,
    nmesh: m.nmesh,
    ncam: m.ncam,
    timestep: Number(m.opt?.timestep ?? 0.002) || 0.002,
    gravity: Array.from((m.opt?.gravity as ArrayLike<number> | undefined) ?? [0, 0, -9.81]),
  };
}

function resolveVirtualXmlPath(
  mujoco: MujocoModule,
  rawPath: string
): { fullPath: string; entryPath: string; xmlText: string } {
  const trimmed = String(rawPath || '').trim();
  const normalized = trimmed.replace(/\\/g, '/');
  const clean = normalized.replace(/^\/+/, '');
  const directFull = clean.startsWith('workspace/') ? `/${clean}` : `/workspace/${clean}`;

  const tryRead = (full: string): { fullPath: string; entryPath: string; xmlText: string } | null => {
    if (!fsFileExists(mujoco, full)) return null;
    try {
      const bytes = mujoco.FS.readFile(full);
      const xmlText = new TextDecoder().decode(bytes);
      const entryPath = full.replace(/^\/workspace\//, '');
      return { fullPath: full, entryPath, xmlText };
    } catch {
      return null;
    }
  };

  // 1. Exact workspace path
  const direct = tryRead(directFull);
  if (direct) return direct;

  // 2. Pre-resolved alias map (e.g. /mnt/inam/Physical-robots/franka_emika_panda/scene.xml)
  const aliasedRel = latestPathAliases[trimmed] || latestPathAliases[normalized];
  if (aliasedRel) {
    const aliasedFull = aliasedRel.startsWith('/workspace/')
      ? aliasedRel
      : `/workspace/${aliasedRel.replace(/^\/+/, '')}`;
    const aliasedHit = tryRead(aliasedFull);
    if (aliasedHit) return aliasedHit;
  }

  // 3. Smart tail-segment match against workspace files
  const segs = clean.toLowerCase().split('/').filter(Boolean);
  if (segs.length >= 2) {
    const tail2 = segs.slice(-2).join('/');
    const match2 = latestWorkspaceFiles.find((wf) =>
      wf.path.replace(/\\/g, '/').toLowerCase().endsWith(tail2)
    );
    if (match2) {
      const hit = tryRead(`/workspace/${match2.path.replace(/\\/g, '/').replace(/^\/+/, '')}`);
      if (hit) return hit;
    }
  }
  const baseName = segs[segs.length - 1] || '';
  if (baseName) {
    const baseMatches = latestWorkspaceFiles.filter((wf) => {
      const wfBase = wf.path.replace(/\\/g, '/').split('/').pop()?.toLowerCase();
      return wfBase === baseName;
    });
    if (baseMatches.length === 1) {
      const hit = tryRead(`/workspace/${baseMatches[0].path.replace(/\\/g, '/').replace(/^\/+/, '')}`);
      if (hit) return hit;
    }
  }

  // 4. Official Google DeepMind Menagerie robot match
  const menagerieRobot = resolveMenagerieRobot(trimmed);
  if (menagerieRobot) {
    const targetFile =
      baseName === menagerieRobot.robotFile.toLowerCase()
        ? menagerieRobot.robotFile
        : menagerieRobot.sceneFile;
    const hit =
      tryRead(`/workspace/${menagerieRobot.workspaceFolder}/${targetFile}`) ||
      tryRead(`/workspace/${menagerieRobot.workspaceFolder}/${menagerieRobot.sceneFile}`) ||
      tryRead(`/workspace/${menagerieRobot.workspaceFolder}/${menagerieRobot.robotFile}`);
    if (hit) return hit;
  }

  // 5. Built-in fallback robot XMLs
  const builtin = MUJOCO_ROBOT_MODELS.find(
    (r) =>
      r.filename.toLowerCase() === clean.toLowerCase() ||
      r.filename.split('/').pop()?.toLowerCase() === baseName ||
      r.id.toLowerCase() === baseName.replace(/\.xml$/i, '') ||
      (menagerieRobot && r.id.toLowerCase().includes(menagerieRobot.id.split('_').pop() || ''))
  );
  if (builtin) {
    const fallbackFull = `/workspace/${builtin.filename}`;
    ensureParentDirs(mujoco, fallbackFull);
    mujoco.FS.writeFile(fallbackFull, builtin.xml);
    return { fullPath: fallbackFull, entryPath: builtin.filename, xmlText: builtin.xml };
  }

  throw new Error(
    `MuJoCo XML file not found: ${rawPath}. Import the robot folder in Explorer or use an official Menagerie robot (e.g. load_robot_description("panda_mj_description")).`
  );
}

function createBridgeObject(mujoco: MujocoModule) {
  return {
    fromXmlString(xml: string) {
      clearStaleHandlesIfHuge();
      const entryPath = `/workspace/__py_model_${nextHandleId}.xml`;
      ensureParentDirs(mujoco, entryPath);
      mujoco.FS.writeFile(entryPath, xml);
      const model = compileXmlWithSyncRetry(mujoco, entryPath);
      const id = nextHandleId++;
      modelStore.set(id, { model, xml, entryPath: `__py_model_${id}.xml` });
      return JSON.stringify(summarizeModel(model, xml, `__py_model_${id}.xml`, id));
    },

    fromXmlPath(rawPath: string) {
      clearStaleHandlesIfHuge();
      const resolved = resolveVirtualXmlPath(mujoco, rawPath);
      const model = compileXmlWithSyncRetry(mujoco, resolved.fullPath);
      const id = nextHandleId++;
      modelStore.set(id, { model, xml: resolved.xmlText, entryPath: resolved.entryPath });
      return JSON.stringify(summarizeModel(model, resolved.xmlText, resolved.entryPath, id));
    },

    loadRobotDescription(descName: string) {
      clearStaleHandlesIfHuge();
      const robot = resolveMenagerieRobot(descName);
      const targetPath = robot
        ? `${robot.workspaceFolder}/${robot.sceneFile}`
        : String(descName || '');
      const resolved = resolveVirtualXmlPath(mujoco, targetPath);
      const model = compileXmlWithSyncRetry(mujoco, resolved.fullPath);
      const id = nextHandleId++;
      modelStore.set(id, { model, xml: resolved.xmlText, entryPath: resolved.entryPath });
      return JSON.stringify(summarizeModel(model, resolved.xmlText, resolved.entryPath, id));
    },

    getModelParams(modelId: number) {
      const m = modelStore.get(modelId)?.model;
      if (!m) throw new Error('Invalid MuJoCo MjModel handle.');
      return JSON.stringify({
        opt_timestep: Number(m.opt?.timestep ?? 0.002) || 0.002,
        opt_gravity: Array.from((m.opt?.gravity as ArrayLike<number> | undefined) ?? [0, 0, -9.81]),
        actuator_gainprm: Array.from((m.actuator_gainprm as ArrayLike<number> | undefined) ?? []),
        actuator_biasprm: Array.from((m.actuator_biasprm as ArrayLike<number> | undefined) ?? []),
        actuator_ctrlrange: Array.from((m.actuator_ctrlrange as ArrayLike<number> | undefined) ?? []),
        actuator_forcerange: Array.from((m.actuator_forcerange as ArrayLike<number> | undefined) ?? []),
        body_mass: Array.from((m.body_mass as ArrayLike<number> | undefined) ?? []),
        geom_friction: Array.from((m.geom_friction as ArrayLike<number> | undefined) ?? []),
        geom_rgba: Array.from((m.geom_rgba as ArrayLike<number> | undefined) ?? []),
        geom_size: Array.from((m.geom_size as ArrayLike<number> | undefined) ?? []),
        geom_type: Array.from((m.geom_type as ArrayLike<number> | undefined) ?? []),
        dof_damping: Array.from((m.dof_damping as ArrayLike<number> | undefined) ?? []),
        dof_armature: Array.from((m.dof_armature as ArrayLike<number> | undefined) ?? []),
        jnt_range: Array.from((m.jnt_range as ArrayLike<number> | undefined) ?? []),
        key_qpos: Array.from((m.key_qpos as ArrayLike<number> | undefined) ?? []),
        key_ctrl: Array.from((m.key_ctrl as ArrayLike<number> | undefined) ?? []),
      });
    },

    setModelParams(modelId: number, paramsJson: string) {
      const m = modelStore.get(modelId)?.model;
      if (!m) return;
      try {
        const p = JSON.parse(paramsJson) as Record<string, unknown>;
        if (typeof p.opt_timestep === 'number' && Number.isFinite(p.opt_timestep) && p.opt_timestep > 0) {
          if (m.opt) m.opt.timestep = p.opt_timestep;
        }
        copyIntoTypedArray(m.opt?.gravity as ArrayLike<number> | undefined, p.opt_gravity);
        copyIntoTypedArray(m.actuator_gainprm as ArrayLike<number> | undefined, p.actuator_gainprm);
        copyIntoTypedArray(m.actuator_biasprm as ArrayLike<number> | undefined, p.actuator_biasprm);
        copyIntoTypedArray(m.actuator_ctrlrange as ArrayLike<number> | undefined, p.actuator_ctrlrange);
        copyIntoTypedArray(m.actuator_forcerange as ArrayLike<number> | undefined, p.actuator_forcerange);
        copyIntoTypedArray(m.body_mass as ArrayLike<number> | undefined, p.body_mass);
        copyIntoTypedArray(m.geom_friction as ArrayLike<number> | undefined, p.geom_friction);
        copyIntoTypedArray(m.dof_damping as ArrayLike<number> | undefined, p.dof_damping);
        copyIntoTypedArray(m.dof_armature as ArrayLike<number> | undefined, p.dof_armature);
        copyIntoTypedArray(m.jnt_range as ArrayLike<number> | undefined, p.jnt_range);
      } catch {
        // ignore
      }
    },

    makeData(modelId: number) {
      const entry = modelStore.get(modelId);
      if (!entry) throw new Error('Invalid MuJoCo MjModel handle.');
      const data = new mujoco.MjData(entry.model);
      mujoco.mj_forward(entry.model, data);
      const id = nextHandleId++;
      dataStore.set(id, { data, modelId });
      return id;
    },

    // Lightweight hot-path state pull (called every mj_step — ~30x smaller than full geom matrices!)
    getStateFast(dataId: number) {
      const entry = dataStore.get(dataId);
      if (!entry) throw new Error('Invalid MuJoCo MjData handle.');
      const d = entry.data;
      return JSON.stringify({
        time: Number(d.time ?? 0),
        ncon: Number(d.ncon ?? 0),
        qpos: Array.from(d.qpos ?? []),
        qvel: Array.from(d.qvel ?? []),
        qacc: Array.from((d.qacc as ArrayLike<number> | undefined) ?? []),
        ctrl: Array.from(d.ctrl ?? []),
        qfrc_applied: Array.from((d.qfrc_applied as ArrayLike<number> | undefined) ?? []),
        qfrc_bias: Array.from((d.qfrc_bias as ArrayLike<number> | undefined) ?? []),
        qfrc_actuator: Array.from((d.qfrc_actuator as ArrayLike<number> | undefined) ?? []),
        actuator_force: Array.from((d.actuator_force as ArrayLike<number> | undefined) ?? []),
        sensordata: Array.from(d.sensordata ?? []),
      });
    },

    // Lazy on-demand field pull for heavy geometry/kinematic arrays
    getStateField(dataId: number, fieldName: string) {
      const entry = dataStore.get(dataId);
      if (!entry) throw new Error('Invalid MuJoCo MjData handle.');
      const d = entry.data as unknown as Record<string, ArrayLike<number> | undefined>;
      const arr = d[fieldName];
      return JSON.stringify(arr ? Array.from(arr) : []);
    },

    setState(dataId: number, stateJson: string) {
      const entry = dataStore.get(dataId);
      if (!entry) return;
      const d = entry.data;
      try {
        const s = JSON.parse(stateJson) as Record<string, unknown>;
        if (typeof s.time === 'number' && Number.isFinite(s.time)) {
          d.time = s.time;
        }
        if (s.qpos !== undefined) copyIntoTypedArray(d.qpos, s.qpos);
        if (s.qvel !== undefined) copyIntoTypedArray(d.qvel, s.qvel);
        if (s.ctrl !== undefined) copyIntoTypedArray(d.ctrl, s.ctrl);
        if (s.qfrc_applied !== undefined) {
          copyIntoTypedArray(d.qfrc_applied as ArrayLike<number> | undefined, s.qfrc_applied);
        }
        if (s.xfrc_applied !== undefined) {
          copyIntoTypedArray(d.xfrc_applied as ArrayLike<number> | undefined, s.xfrc_applied);
        }
      } catch {
        // ignore
      }
    },

    step(modelId: number, dataId: number, nstep: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      const count = Math.max(1, Math.min(2000, Math.floor(nstep || 1)));
      for (let i = 0; i < count; i++) {
        mujoco.mj_step(m, d);
      }
    },

    step1(modelId: number, dataId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      mujoco.mj_step1(m, d);
    },

    step2(modelId: number, dataId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      mujoco.mj_step2(m, d);
    },

    forward(modelId: number, dataId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      mujoco.mj_forward(m, d);
    },

    inverse(modelId: number, dataId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      mujoco.mj_inverse(m, d);
    },

    resetData(modelId: number, dataId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      mujoco.mj_resetData(m, d);
      mujoco.mj_forward(m, d);
    },

    resetDataKeyframe(modelId: number, dataId: number, keyIdx: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      mujoco.mj_resetDataKeyframe(m, d, Math.max(0, Math.floor(keyIdx || 0)));
      mujoco.mj_forward(m, d);
    },

    jacBody(modelId: number, dataId: number, bodyId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      const jacp = new Float64Array(3 * m.nv);
      const jacr = new Float64Array(3 * m.nv);
      mujoco.mj_jacBody(m, d, jacp, jacr, Math.floor(bodyId));
      return JSON.stringify({ jacp: Array.from(jacp), jacr: Array.from(jacr) });
    },

    jacSite(modelId: number, dataId: number, siteId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      const jacp = new Float64Array(3 * m.nv);
      const jacr = new Float64Array(3 * m.nv);
      mujoco.mj_jacSite(m, d, jacp, jacr, Math.floor(siteId));
      return JSON.stringify({ jacp: Array.from(jacp), jacr: Array.from(jacr) });
    },

    jacGeom(modelId: number, dataId: number, geomId: number) {
      const m = modelStore.get(modelId)?.model;
      const d = dataStore.get(dataId)?.data;
      if (!m || !d) throw new Error('Invalid MuJoCo model/data handle.');
      const jacp = new Float64Array(3 * m.nv);
      const jacr = new Float64Array(3 * m.nv);
      mujoco.mj_jacGeom(m, d, jacp, jacr, Math.floor(geomId));
      return JSON.stringify({ jacp: Array.from(jacp), jacr: Array.from(jacr) });
    },

    name2id(modelId: number, objType: number, name: string) {
      const m = modelStore.get(modelId)?.model;
      if (!m) return -1;
      return mujoco.mj_name2id(m, objType, name);
    },

    id2name(modelId: number, objType: number, id: number) {
      const m = modelStore.get(modelId)?.model;
      if (!m) return '';
      return mujoco.mj_id2name(m, objType, id) || '';
    },

    getBuiltinModelsJson() {
      const map: Record<string, string> = {};
      for (const item of MUJOCO_ROBOT_MODELS) {
        map[item.id] = item.xml;
      }
      return JSON.stringify(map);
    },

    getWorkspaceFilesJson() {
      return JSON.stringify(latestWorkspaceFiles);
    },

    // ── True Live Continuous Python Viewer Hooks ──
    canLiveStream() {
      return Boolean(activeLiveCallbacks?.onLiveScene);
    },

    openLiveSession(modelId: number, dataId: number, title: string, stdoutSoFar: string) {
      const storedModel = modelStore.get(modelId);
      const storedData = dataStore.get(dataId);
      if (!storedModel || !storedData) {
        throw new Error('Cannot open live MuJoCo session: invalid model or data handle.');
      }

      stopAllLiveMujocoSessions();

      const sessionId = nextHandleId++;
      const sess: LiveMujocoSession = {
        id: sessionId,
        mujoco,
        modelId,
        dataId,
        model: storedModel.model,
        data: storedData.data,
        xml: storedModel.xml,
        entryPath: storedModel.entryPath,
        running: true,
        pendingResolve: null,
        resetFlag: false,
      };
      liveSessions.set(sessionId, sess);

      const displayTitle =
        title?.trim() || `MuJoCo · ${storedModel.entryPath.split('/').pop() || 'Live'}`;
      const payload: GraphicsScenePayload = {
        mode: 'mujoco',
        title: displayTitle,
        frames: [],
        mujoco: {
          xml: storedModel.xml,
          entryPath: storedModel.entryPath,
          workspaceFiles: latestWorkspaceFiles,
          autoDemo: false,
          liveSessionId: sessionId,
        },
      };

      activeLiveCallbacks?.onLiveScene?.(payload, stdoutSoFar || '');
      return sessionId;
    },

    isLiveSessionRunning(sessionId: number) {
      return Boolean(liveSessions.get(sessionId)?.running);
    },

    waitLiveFrame(sessionId: number): Promise<number> {
      const sess = liveSessions.get(sessionId);
      if (!sess || !sess.running) {
        return Promise.resolve(0);
      }
      return new Promise<number>((resolve) => {
        sess.pendingResolve = resolve;
      });
    },

    consumeResetFlag(sessionId: number) {
      const sess = liveSessions.get(sessionId);
      if (!sess || !sess.resetFlag) return false;
      sess.resetFlag = false;
      return true;
    },

    flushLiveStdout(stdoutSoFar: string) {
      activeLiveCallbacks?.onLiveStdout?.(stdoutSoFar || '');
    },

    closeLiveSession(sessionId: number) {
      stopLiveMujocoSession(sessionId);
    },
  };
}

export interface PreparedMujocoBridge {
  bridge: ReturnType<typeof createBridgeObject>;
  resolved: PythonMujocoPreResolveResult;
}

export async function prepareMujocoBridgeForPyodide(
  workspaceFiles: MujocoWorkspaceAsset[],
  code = '',
  onProgress?: (status: string) => void,
  liveCallbacks?: LiveBridgeCallbacks
): Promise<PreparedMujocoBridge> {
  activeLiveCallbacks = liveCallbacks ?? null;
  const mujoco = await getMujoco(onProgress);
  mountWorkspaceInMujocoFS(mujoco, workspaceFiles);
  const resolved = await preResolveMujocoAssetsForPython({
    mujoco,
    code,
    workspaceFiles,
    onProgress,
  });
  latestWorkspaceFiles = resolved.workspaceFiles;
  latestPathAliases = resolved.pathAliases;
  return {
    bridge: createBridgeObject(mujoco),
    resolved,
  };
}

export const PYTHON_MUJOCO_SHIM = `
def _install_mujoco_real(js_bridge):
    import sys, types, json, time as _time
    import numpy as np

    mj = types.ModuleType("mujoco")
    viewer_mod = types.ModuleType("mujoco.viewer")
    models_mod = types.ModuleType("mujoco.models")

    mj.__version__ = "3.x (Google DeepMind WASM · Live RL/VLA Lab)"

    class mjtObj:
        mjOBJ_UNKNOWN = 0
        mjOBJ_BODY = 1
        mjOBJ_XBODY = 2
        mjOBJ_JOINT = 3
        mjOBJ_DOF = 4
        mjOBJ_GEOM = 5
        mjOBJ_SITE = 6
        mjOBJ_CAMERA = 7
        mjOBJ_LIGHT = 8
        mjOBJ_MESH = 10
        mjOBJ_TENDON = 18
        mjOBJ_ACTUATOR = 19
        mjOBJ_SENSOR = 20
        mjOBJ_KEY = 24

    class _MjOpt:
        def __init__(self, timestep, gravity):
            self.timestep = float(timestep)
            self.gravity = np.array(gravity, dtype=np.float64)

    class MjModel:
        def __init__(self, meta):
            self._id = int(meta["id"])
            self._xml = str(meta["xml"])
            self._entry_path = str(meta.get("entryPath", "model.xml"))
            self.nbody = int(meta["nbody"])
            self.ngeom = int(meta["ngeom"])
            self.njnt = int(meta["njnt"])
            self.nq = int(meta["nq"])
            self.nv = int(meta["nv"])
            self.nu = int(meta["nu"])
            self.nsite = int(meta["nsite"])
            self.ntendon = int(meta["ntendon"])
            self.nkey = int(meta["nkey"])
            self.nsensor = int(meta["nsensor"])
            self.nmesh = int(meta.get("nmesh", 0))
            self.ncam = int(meta.get("ncam", 0))
            self.opt = _MjOpt(meta["timestep"], meta.get("gravity", [0.0, 0.0, -9.81]))
            self._last_param_sig = None
            self._pull_params()

        def _pull_params(self):
            p = json.loads(js_bridge.getModelParams(self._id))
            self.opt.timestep = float(p["opt_timestep"])
            self.opt.gravity = np.array(p["opt_gravity"], dtype=np.float64)

            def _arr2d(key, rows, cols):
                raw = p.get(key) or []
                if rows <= 0 or len(raw) == 0:
                    return np.zeros((max(0, rows), cols), dtype=np.float64)
                return np.array(raw, dtype=np.float64).reshape(rows, -1)

            def _arr1d(key, n, dtype=np.float64):
                raw = p.get(key) or []
                if len(raw) == 0:
                    return np.zeros((max(0, n),), dtype=dtype)
                return np.array(raw, dtype=dtype)

            self.actuator_gainprm = _arr2d("actuator_gainprm", self.nu, 10)
            self.actuator_biasprm = _arr2d("actuator_biasprm", self.nu, 10)
            self.actuator_ctrlrange = _arr2d("actuator_ctrlrange", self.nu, 2)
            self.actuator_forcerange = _arr2d("actuator_forcerange", self.nu, 2)
            self.body_mass = _arr1d("body_mass", self.nbody)
            self.geom_friction = _arr2d("geom_friction", self.ngeom, 3)
            self.geom_rgba = _arr2d("geom_rgba", self.ngeom, 4)
            self.geom_size = _arr2d("geom_size", self.ngeom, 3)
            self.geom_type = _arr1d("geom_type", self.ngeom, dtype=np.int32)
            self.dof_damping = _arr1d("dof_damping", self.nv)
            self.dof_armature = _arr1d("dof_armature", self.nv)
            self.jnt_range = _arr2d("jnt_range", self.njnt, 2)
            self.key_qpos = _arr2d("key_qpos", self.nkey, self.nq)
            self.key_ctrl = _arr2d("key_ctrl", self.nkey, self.nu)
            self._last_param_sig = self._compute_param_sig()

        def _compute_param_sig(self):
            return (
                float(self.opt.timestep),
                self.opt.gravity.tobytes(),
                self.actuator_gainprm.tobytes(),
                self.actuator_biasprm.tobytes(),
                self.actuator_ctrlrange.tobytes(),
                self.actuator_forcerange.tobytes(),
                self.body_mass.tobytes(),
                self.geom_friction.tobytes(),
                self.dof_damping.tobytes(),
                self.dof_armature.tobytes(),
                self.jnt_range.tobytes(),
            )

        def _push_if_dirty(self):
            sig = self._compute_param_sig()
            if sig == self._last_param_sig:
                return
            self._last_param_sig = sig
            payload = {
                "opt_timestep": float(self.opt.timestep),
                "opt_gravity": self.opt.gravity.reshape(-1).tolist(),
                "actuator_gainprm": self.actuator_gainprm.reshape(-1).tolist(),
                "actuator_biasprm": self.actuator_biasprm.reshape(-1).tolist(),
                "actuator_ctrlrange": self.actuator_ctrlrange.reshape(-1).tolist(),
                "actuator_forcerange": self.actuator_forcerange.reshape(-1).tolist(),
                "body_mass": self.body_mass.reshape(-1).tolist(),
                "geom_friction": self.geom_friction.reshape(-1).tolist(),
                "dof_damping": self.dof_damping.reshape(-1).tolist(),
                "dof_armature": self.dof_armature.reshape(-1).tolist(),
                "jnt_range": self.jnt_range.reshape(-1).tolist(),
            }
            js_bridge.setModelParams(self._id, json.dumps(payload))

        @classmethod
        def from_xml_string(cls, xml):
            meta = json.loads(js_bridge.fromXmlString(str(xml)))
            return cls(meta)

        @classmethod
        def from_xml_path(cls, path):
            meta = json.loads(js_bridge.fromXmlPath(str(path)))
            return cls(meta)

        def body(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self, mjtObj.mjOBJ_BODY, name_or_id)
            return types.SimpleNamespace(id=idx, name=mj_id2name(self, mjtObj.mjOBJ_BODY, idx), mass=self.body_mass[idx:idx+1] if 0 <= idx < self.nbody else np.zeros((1,)))

        def actuator(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self, mjtObj.mjOBJ_ACTUATOR, name_or_id)
            return types.SimpleNamespace(
                id=idx,
                name=mj_id2name(self, mjtObj.mjOBJ_ACTUATOR, idx),
                gainprm=self.actuator_gainprm[idx] if 0 <= idx < self.nu else np.zeros((10,)),
                biasprm=self.actuator_biasprm[idx] if 0 <= idx < self.nu else np.zeros((10,)),
                ctrlrange=self.actuator_ctrlrange[idx] if 0 <= idx < self.nu else np.zeros((2,)),
            )

        def joint(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self, mjtObj.mjOBJ_JOINT, name_or_id)
            return types.SimpleNamespace(id=idx, name=mj_id2name(self, mjtObj.mjOBJ_JOINT, idx), range=self.jnt_range[idx] if 0 <= idx < self.njnt else np.zeros((2,)))

        def site(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self, mjtObj.mjOBJ_SITE, name_or_id)
            return types.SimpleNamespace(id=idx, name=mj_id2name(self, mjtObj.mjOBJ_SITE, idx))

        def geom(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self, mjtObj.mjOBJ_GEOM, name_or_id)
            return types.SimpleNamespace(id=idx, name=mj_id2name(self, mjtObj.mjOBJ_GEOM, idx), friction=self.geom_friction[idx] if 0 <= idx < self.ngeom else np.zeros((3,)))

        def camera(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self, mjtObj.mjOBJ_CAMERA, name_or_id)
            return types.SimpleNamespace(id=idx, name=mj_id2name(self, mjtObj.mjOBJ_CAMERA, idx))

        def sensor(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self, mjtObj.mjOBJ_SENSOR, name_or_id)
            return types.SimpleNamespace(id=idx, name=mj_id2name(self, mjtObj.mjOBJ_SENSOR, idx))

        def __repr__(self):
            return f"<mujoco.MjModel nbody={self.nbody} njnt={self.njnt} nq={self.nq} nv={self.nv} nu={self.nu}>"

    class MjData:
        def __init__(self, model):
            self._model = model
            self._id = int(js_bridge.makeData(model._id))
            self._ver = 0
            self._lazy_cache = {}
            self._xfrc_sig = None
            self._pull()

        def _pull(self):
            st = json.loads(js_bridge.getStateFast(self._id))
            self._ver += 1
            self._lazy_cache.clear()
            self._xfrc_sig = None
            self.time = float(st["time"])
            self.ncon = int(st["ncon"])
            self.qpos = np.array(st["qpos"], dtype=np.float64)
            self.qvel = np.array(st["qvel"], dtype=np.float64)
            self.qacc = np.array(st["qacc"], dtype=np.float64)
            self.ctrl = np.array(st["ctrl"], dtype=np.float64)
            self.qfrc_applied = np.array(st["qfrc_applied"], dtype=np.float64)
            self.qfrc_bias = np.array(st["qfrc_bias"], dtype=np.float64)
            self.qfrc_actuator = np.array(st["qfrc_actuator"], dtype=np.float64)
            self.actuator_force = np.array(st["actuator_force"], dtype=np.float64)
            self.sensordata = np.array(st["sensordata"], dtype=np.float64)
            self._snap_time = self.time
            self._snap_qpos = self.qpos.tobytes()
            self._snap_qvel = self.qvel.tobytes()
            self._snap_ctrl = self.ctrl.tobytes()
            self._snap_qfrc = self.qfrc_applied.tobytes()

        def _lazy_2d(self, field, cols):
            cached = self._lazy_cache.get(field)
            if cached is not None:
                return cached
            raw = json.loads(js_bridge.getStateField(self._id, field))
            arr = np.array(raw, dtype=np.float64).reshape(-1, cols) if raw else np.zeros((0, cols), dtype=np.float64)
            self._lazy_cache[field] = arr
            if field == "xfrc_applied":
                self._xfrc_sig = arr.tobytes()
            return arr

        @property
        def xpos(self): return self._lazy_2d("xpos", 3)

        @property
        def xquat(self): return self._lazy_2d("xquat", 4)

        @property
        def xmat(self): return self._lazy_2d("xmat", 9)

        @property
        def geom_xpos(self): return self._lazy_2d("geom_xpos", 3)

        @property
        def geom_xmat(self): return self._lazy_2d("geom_xmat", 9)

        @property
        def site_xpos(self): return self._lazy_2d("site_xpos", 3)

        @property
        def site_xmat(self): return self._lazy_2d("site_xmat", 9)

        @property
        def cvel(self): return self._lazy_2d("cvel", 6)

        @property
        def xfrc_applied(self): return self._lazy_2d("xfrc_applied", 6)

        @xfrc_applied.setter
        def xfrc_applied(self, val):
            arr = np.asarray(val, dtype=np.float64).reshape(-1, 6)
            self._lazy_cache["xfrc_applied"] = arr
            self._xfrc_sig = b"__dirty__"

        def _push(self):
            payload = {}
            if float(self.time) != self._snap_time:
                payload["time"] = float(self.time)
            if self.qpos.tobytes() != self._snap_qpos:
                payload["qpos"] = self.qpos.reshape(-1).tolist()
            if self.qvel.tobytes() != self._snap_qvel:
                payload["qvel"] = self.qvel.reshape(-1).tolist()
            if self.ctrl.tobytes() != self._snap_ctrl:
                payload["ctrl"] = self.ctrl.reshape(-1).tolist()
            if self.qfrc_applied.tobytes() != self._snap_qfrc:
                payload["qfrc_applied"] = self.qfrc_applied.reshape(-1).tolist()
            xfrc = self._lazy_cache.get("xfrc_applied")
            if xfrc is not None and xfrc.tobytes() != self._xfrc_sig:
                payload["xfrc_applied"] = xfrc.reshape(-1).tolist()
            if payload:
                js_bridge.setState(self._id, json.dumps(payload))

        def body(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self._model, mjtObj.mjOBJ_BODY, name_or_id)
            return types.SimpleNamespace(
                id=idx,
                xpos=self.xpos[idx],
                xquat=self.xquat[idx],
                xmat=self.xmat[idx],
                cvel=self.cvel[idx] if idx < len(self.cvel) else np.zeros(6),
                xfrc_applied=self.xfrc_applied[idx] if idx < len(self.xfrc_applied) else np.zeros(6),
            )

        def site(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self._model, mjtObj.mjOBJ_SITE, name_or_id)
            return types.SimpleNamespace(id=idx, xpos=self.site_xpos[idx], xmat=self.site_xmat[idx])

        def geom(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self._model, mjtObj.mjOBJ_GEOM, name_or_id)
            return types.SimpleNamespace(id=idx, xpos=self.geom_xpos[idx], xmat=self.geom_xmat[idx])

        def actuator(self, name_or_id):
            idx = int(name_or_id) if isinstance(name_or_id, (int, np.integer)) else mj_name2id(self._model, mjtObj.mjOBJ_ACTUATOR, name_or_id)
            return types.SimpleNamespace(id=idx, ctrl=self.ctrl[idx:idx+1], force=self.actuator_force[idx:idx+1])

        def __repr__(self):
            return f"<mujoco.MjData time={self.time:.4f}s ncon={self.ncon}>"

    def mj_step(model, data, nstep=1):
        model._push_if_dirty()
        data._push()
        js_bridge.step(model._id, data._id, int(nstep))
        data._pull()

    def mj_step1(model, data):
        model._push_if_dirty()
        data._push()
        js_bridge.step1(model._id, data._id)
        data._pull()

    def mj_step2(model, data):
        model._push_if_dirty()
        data._push()
        js_bridge.step2(model._id, data._id)
        data._pull()

    def mj_forward(model, data):
        model._push_if_dirty()
        data._push()
        js_bridge.forward(model._id, data._id)
        data._pull()

    def mj_inverse(model, data):
        model._push_if_dirty()
        data._push()
        js_bridge.inverse(model._id, data._id)
        data._pull()

    def mj_resetData(model, data):
        model._push_if_dirty()
        js_bridge.resetData(model._id, data._id)
        data._pull()

    def mj_resetDataKeyframe(model, data, key):
        model._push_if_dirty()
        js_bridge.resetDataKeyframe(model._id, data._id, int(key))
        data._pull()

    def _fill_jac(res_json, jacp, jacr, nv):
        res = json.loads(res_json)
        if jacp is not None:
            jp = np.array(res["jacp"], dtype=np.float64).reshape(3, nv)
            jacp[...] = jp.reshape(jacp.shape)
        if jacr is not None:
            jr = np.array(res["jacr"], dtype=np.float64).reshape(3, nv)
            jacr[...] = jr.reshape(jacr.shape)

    def mj_jacBody(model, data, jacp, jacr, body):
        data._push()
        _fill_jac(js_bridge.jacBody(model._id, data._id, int(body)), jacp, jacr, model.nv)

    def mj_jacSite(model, data, jacp, jacr, site):
        data._push()
        _fill_jac(js_bridge.jacSite(model._id, data._id, int(site)), jacp, jacr, model.nv)

    def mj_jacGeom(model, data, jacp, jacr, geom):
        data._push()
        _fill_jac(js_bridge.jacGeom(model._id, data._id, int(geom)), jacp, jacr, model.nv)

    def mj_name2id(model, obj_type, name):
        return int(js_bridge.name2id(model._id, int(obj_type), str(name)))

    def mj_id2name(model, obj_type, idx):
        return str(js_bridge.id2name(model._id, int(obj_type), int(idx)))

    class Renderer:
        """Lightweight pinhole camera RGB/Depth observation renderer for VLA & vision-based RL."""
        def __init__(self, model, height=240, width=320):
            self.model = model
            self.height = max(32, int(height))
            self.width = max(32, int(width))
            self._data = None
            self._depth = False
            self._eye = np.array([1.5, -1.5, 1.15], dtype=np.float64)
            self._target = np.array([0.0, 0.0, 0.45], dtype=np.float64)

        def enable_depth_rendering(self):
            self._depth = True

        def disable_depth_rendering(self):
            self._depth = False

        def update_scene(self, data, camera=-1):
            self._data = data
            if isinstance(camera, dict):
                if "eye" in camera:
                    self._eye = np.array(camera["eye"], dtype=np.float64)
                if "target" in camera:
                    self._target = np.array(camera["target"], dtype=np.float64)

        def render(self):
            H, W = self.height, self.width
            img = np.zeros((H, W, 3), dtype=np.uint8)
            ys = np.linspace(0.0, 1.0, H)[:, None]
            sky_r = (60 + 135 * ys).clip(0, 255)
            sky_g = (95 + 120 * ys).clip(0, 255)
            sky_b = (145 + 88 * ys).clip(0, 255)
            img[:, :, 0] = sky_r.astype(np.uint8)
            img[:, :, 1] = sky_g.astype(np.uint8)
            img[:, :, 2] = sky_b.astype(np.uint8)
            depth_buf = np.full((H, W), 10.0, dtype=np.float32)

            if self._data is None or len(self._data.geom_xpos) == 0:
                return depth_buf if self._depth else img

            fwd = self._target - self._eye
            fwd = fwd / (np.linalg.norm(fwd) + 1e-9)
            world_up = np.array([0.0, 0.0, 1.0])
            right = np.cross(fwd, world_up)
            right = right / (np.linalg.norm(right) + 1e-9)
            up = np.cross(right, fwd)
            focal = 0.85 * min(H, W)

            gpos = self._data.geom_xpos
            gsize = self.model.geom_size
            grgba = self.model.geom_rgba
            gtype = self.model.geom_type

            items = []
            for i in range(len(gpos)):
                if i < len(gtype) and int(gtype[i]) == 0:
                    continue
                rel = gpos[i] - self._eye
                z = float(np.dot(rel, fwd))
                if z <= 0.08:
                    continue
                x = float(np.dot(rel, right))
                y = float(np.dot(rel, up))
                u = int(W * 0.5 + (x / z) * focal)
                v = int(H * 0.5 - (y / z) * focal)
                rad_world = float(np.max(gsize[i])) if i < len(gsize) else 0.05
                rad_world = max(0.025, min(0.25, rad_world if rad_world > 0 else 0.05))
                rad_px = max(2, int((rad_world / z) * focal))
                rgba = grgba[i] if i < len(grgba) else np.array([0.85, 0.88, 0.92, 1.0])
                items.append((z, u, v, rad_px, rgba))

            items.sort(key=lambda t: -t[0])
            for z, u, v, r, rgba in items:
                x0, x1 = max(0, u - r), min(W, u + r + 1)
                y0, y1 = max(0, v - r), min(H, v + r + 1)
                if x0 >= x1 or y0 >= y1:
                    continue
                yy, xx = np.ogrid[y0:y1, x0:x1]
                dx = (xx - u) / float(max(1, r))
                dy = (yy - v) / float(max(1, r))
                dist2 = dx * dx + dy * dy
                mask = dist2 <= 1.0
                shade = np.clip(0.55 + 0.45 * np.sqrt(np.clip(1.0 - dist2, 0.0, 1.0)) - 0.18 * dx - 0.22 * dy, 0.25, 1.0)
                col = np.clip(rgba[:3] * 255.0, 20, 255)
                sub_img = img[y0:y1, x0:x1]
                sub_d = depth_buf[y0:y1, x0:x1]
                for c in range(3):
                    sub_img[:, :, c] = np.where(mask, (col[c] * shade).astype(np.uint8), sub_img[:, :, c])
                sub_d[:] = np.where(mask, np.float32(z), sub_d)

            return depth_buf if self._depth else img

        def close(self):
            self._data = None

        def __enter__(self):
            return self

        def __exit__(self, *args):
            self.close()
            return False

    def _emit_mujoco_scene(model, data=None, trajectory=None, title=None, auto_demo=False, dt=None):
        ws = json.loads(js_bridge.getWorkspaceFilesJson())
        spec = {
            "xml": model._xml,
            "entryPath": model._entry_path,
            "workspaceFiles": ws,
            "autoDemo": bool(auto_demo),
        }
        if data is not None:
            spec["initialQpos"] = data.qpos.tolist()
            spec["initialCtrl"] = data.ctrl.tolist()
        if trajectory is not None and len(trajectory) > 0:
            max_out = 360
            stride = max(1, len(trajectory) // max_out)
            sampled = [
                (frame.tolist() if hasattr(frame, "tolist") else list(frame))
                for frame in trajectory[::stride]
            ]
            spec["trajectoryQpos"] = sampled
            spec["trajectoryDt"] = float(dt) if (dt and dt > 0) else max(0.012, model.opt.timestep * stride)
        payload = {
            "mode": "mujoco",
            "title": str(title) if title else f"MuJoCo · {model._entry_path.split('/')[-1]}",
            "frames": [],
            "mujoco": spec,
        }
        print("\\n${CODEDESK_GFX_BEGIN}\\n" + json.dumps(payload) + "\\n${CODEDESK_GFX_END}\\n")

    # Flag toggled by runner when AST async-live mode is active
    mj._live_async_enabled = False

    class _PassiveViewer:
        def __init__(self, model, data, title=None, max_duration_sec=2.5):
            self.model = model
            self.data = data if data is not None else MjData(model)
            self.title = title
            ts = max(1e-4, float(model.opt.timestep))
            self.max_steps = max(360, min(1500, int(max_duration_sec / ts)))
            self._frames = []
            self._times = []
            self._running = True
            self._orig_sleep = None
            self._live_id = None
            self._step_budget = 1
            self._steps_used = 0
            self._last_flush = _time.monotonic()

        def is_running(self):
            if self._live_id is not None:
                return self._running and bool(js_bridge.isLiveSessionRunning(self._live_id))
            return self._running and len(self._frames) < self.max_steps

        def sync(self):
            if self._live_id is not None:
                return
            if self.data is not None and len(self._frames) < self.max_steps:
                self._frames.append(self.data.qpos.copy())
                self._times.append(float(self.data.time))

        async def _sync_async(self):
            if self._live_id is None:
                self.sync()
                return
            self._steps_used += 1
            if self._steps_used < self._step_budget:
                return
            now = _time.monotonic()
            if now - self._last_flush >= 0.25:
                self._last_flush = now
                if hasattr(sys.stdout, "getvalue"):
                    js_bridge.flushLiveStdout(sys.stdout.getvalue())
            next_budget = await js_bridge.waitLiveFrame(self._live_id)
            nb = int(next_budget) if next_budget is not None else 0
            if nb <= 0 or not bool(js_bridge.isLiveSessionRunning(self._live_id)):
                self._running = False
                return
            self._step_budget = nb
            self._steps_used = 0
            if bool(js_bridge.consumeResetFlag(self._live_id)) and self.data is not None:
                self.data._pull()

        def close(self):
            if self._orig_sleep is not None:
                _time.sleep = self._orig_sleep
                self._orig_sleep = None
            if self._live_id is not None:
                lid = self._live_id
                self._live_id = None
                self._running = False
                if hasattr(sys.stdout, "getvalue"):
                    js_bridge.flushLiveStdout(sys.stdout.getvalue())
                js_bridge.closeLiveSession(lid)
                return
            if self._running:
                self._running = False
                eff_dt = None
                if len(self._frames) >= 2:
                    max_out = 360
                    stride = max(1, len(self._frames) // max_out)
                    sampled_times = self._times[::stride]
                    if len(sampled_times) >= 2:
                        span = sampled_times[-1] - sampled_times[0]
                        if span > 1e-6:
                            eff_dt = span / float(len(sampled_times) - 1)
                _emit_mujoco_scene(
                    self.model,
                    self.data,
                    trajectory=self._frames if self._frames else None,
                    title=self.title,
                    auto_demo=len(self._frames) == 0,
                    dt=eff_dt,
                )

        def __enter__(self):
            self._orig_sleep = _time.sleep
            orig = self._orig_sleep

            if bool(mj._live_async_enabled) and bool(js_bridge.canLiveStream()):
                self.model._push_if_dirty()
                self.data._push()
                js_bridge.forward(self.model._id, self.data._id)
                self.data._pull()
                stdout_now = sys.stdout.getvalue() if hasattr(sys.stdout, "getvalue") else ""
                self._live_id = int(
                    js_bridge.openLiveSession(
                        self.model._id,
                        self.data._id,
                        str(self.title or ""),
                        stdout_now,
                    )
                )
                self._step_budget = 1
                self._steps_used = 0
                # Pacing is driven directly by the 3D display frame clock (waitLiveFrame)
                def _live_noop_sleep(secs):
                    return None
                _time.sleep = _live_noop_sleep
                return self

            def _fast_sleep(secs):
                if float(secs) > 0.05:
                    orig(min(float(secs), 0.1))
            _time.sleep = _fast_sleep
            return self

        def __exit__(self, exc_type, exc_val, exc_tb):
            self.close()
            return False

    def launch(model, data=None, trajectory=None, title=None, auto_demo=False):
        _emit_mujoco_scene(model, data, trajectory=trajectory, title=title, auto_demo=auto_demo)

    def launch_passive(model, data=None, title=None, **kwargs):
        return _PassiveViewer(model, data, title=title)

    viewer_mod.launch = launch
    viewer_mod.launch_passive = launch_passive

    builtins = json.loads(js_bridge.getBuiltinModelsJson())
    for k, v in builtins.items():
        setattr(models_mod, k, v)
    models_mod.list_models = lambda: list(builtins.keys())

    mj.mjtObj = mjtObj
    mj.MjModel = MjModel
    mj.MjData = MjData
    mj.Renderer = Renderer
    mj.mj_step = mj_step
    mj.mj_step1 = mj_step1
    mj.mj_step2 = mj_step2
    mj.mj_forward = mj_forward
    mj.mj_inverse = mj_inverse
    mj.mj_resetData = mj_resetData
    mj.mj_resetDataKeyframe = mj_resetDataKeyframe
    mj.mj_jacBody = mj_jacBody
    mj.mj_jacSite = mj_jacSite
    mj.mj_jacGeom = mj_jacGeom
    mj.mj_name2id = mj_name2id
    mj.mj_id2name = mj_id2name
    mj.viewer = viewer_mod
    mj.models = models_mod
    mj.render = launch

    sys.modules["mujoco"] = mj
    sys.modules["mujoco.viewer"] = viewer_mod
    sys.modules["mujoco.models"] = models_mod

    # ── Native robot_descriptions.loaders.mujoco compatibility backed by Official Menagerie ──
    rd_root = types.ModuleType("robot_descriptions")
    rd_loaders = types.ModuleType("robot_descriptions.loaders")
    rd_mj = types.ModuleType("robot_descriptions.loaders.mujoco")

    def load_robot_description(description_name, **kwargs):
        meta = json.loads(js_bridge.loadRobotDescription(str(description_name)))
        return MjModel(meta)

    rd_mj.load_robot_description = load_robot_description
    rd_loaders.mujoco = rd_mj
    rd_root.loaders = rd_loaders
    rd_root.load_robot_description = load_robot_description

    sys.modules["robot_descriptions"] = rd_root
    sys.modules["robot_descriptions.loaders"] = rd_loaders
    sys.modules["robot_descriptions.loaders.mujoco"] = rd_mj
`;
