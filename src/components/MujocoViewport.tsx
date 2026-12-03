import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  Hand,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Square,
  StepForward,
  Sun,
} from 'lucide-react';
import type { MujocoScenePayload } from '../shared/graphics.ts';
import {
  compileMujocoModel,
  type CompiledMujocoSession,
  type MujocoModelSummary,
} from '../lib/mujocoRuntime.ts';
import {
  attachLiveMujocoSession,
  driveLiveMujocoFrame,
  isLiveMujocoSessionRunning,
  stopLiveMujocoSession,
} from '../lib/pyodideMujocoBridge.ts';

interface MujocoViewportProps {
  title?: string;
  spec: MujocoScenePayload;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

// Reusable math objects at module scope (zero GC inside animation loop)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _dragPlane = new THREE.Plane();
const _dragHit = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();
const _bodyWorldThree = new THREE.Vector3();
const _forceThree = new THREE.Vector3();
const _camDelta = new THREE.Vector3();

function probeSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Generates the iconic Google DeepMind MuJoCo Simulate equirectangular studio skybox
 * (slate-blue zenith tapering cleanly to bright robotics-lab horizon).
 */
function createMujocoSkyTexture(darkMode: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    if (darkMode) {
      grad.addColorStop(0.0, '#0a1220');
      grad.addColorStop(0.38, '#132136');
      grad.addColorStop(0.5, '#1d324d');
      grad.addColorStop(0.54, '#142030');
      grad.addColorStop(1.0, '#090f18');
    } else {
      grad.addColorStop(0.0, '#2c537d');
      grad.addColorStop(0.28, '#4e7da8');
      grad.addColorStop(0.46, '#9cbcd9');
      grad.addColorStop(0.5, '#cedfeb');
      grad.addColorStop(0.54, '#8ea4ba');
      grad.addColorStop(1.0, '#46586b');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-DPI procedural MuJoCo Simulate ground plane checkerboard with crisp calibration edge marks.
 */
function createMujocoGroundTexture(
  maxAnisotropy: number,
  darkMode: boolean
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const tileA = darkMode ? '#1c2738' : '#8fa6be';
    const tileB = darkMode ? '#243349' : '#a8bdd2';
    const edgeMark = darkMode ? 'rgba(186, 210, 235, 0.20)' : 'rgba(240, 248, 255, 0.52)';
    const subMark = darkMode ? 'rgba(148, 163, 184, 0.08)' : 'rgba(255, 255, 255, 0.16)';

    ctx.fillStyle = tileA;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = tileB;
    ctx.fillRect(0, 0, half, half);
    ctx.fillRect(half, half, half, half);

    // Subtle quarter sub-grid
    ctx.strokeStyle = subMark;
    ctx.lineWidth = 1;
    const q = size / 4;
    for (let i = 1; i < 4; i++) {
      if (i === 2) continue;
      ctx.beginPath();
      ctx.moveTo(q * i, 0);
      ctx.lineTo(q * i, size);
      ctx.moveTo(0, q * i);
      ctx.lineTo(size, q * i);
      ctx.stroke();
    }

    // Crisp MuJoCo mark="edge" meter tile borders
    ctx.strokeStyle = edgeMark;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
    ctx.beginPath();
    ctx.moveTo(half, 0);
    ctx.lineTo(half, size);
    ctx.moveTo(0, half);
    ctx.lineTo(size, half);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 28);
  tex.anisotropy = Math.min(16, maxAnisotropy || 4);
  return tex;
}

/**
 * Converts a MuJoCo Z-up world position (mx, my, mz) and row-major 3x3 rotation matrix
 * into Three.js Y-up position and quaternion via pure right-handed rotation R_z2y.
 */
function applyMujocoPoseToObject(
  obj: THREE.Object3D,
  xpos: ArrayLike<number>,
  xmat: ArrayLike<number>,
  index: number
) {
  const p = index * 3;
  const m = index * 9;
  const mx = Number(xpos[p] ?? 0);
  const my = Number(xpos[p + 1] ?? 0);
  const mz = Number(xpos[p + 2] ?? 0);

  const m0 = Number(xmat[m] ?? 1);
  const m1 = Number(xmat[m + 1] ?? 0);
  const m2 = Number(xmat[m + 2] ?? 0);
  const m3 = Number(xmat[m + 3] ?? 0);
  const m4 = Number(xmat[m + 4] ?? 1);
  const m5 = Number(xmat[m + 5] ?? 0);
  const m6 = Number(xmat[m + 6] ?? 0);
  const m7 = Number(xmat[m + 7] ?? 0);
  const m8 = Number(xmat[m + 8] ?? 1);

  _mat4.set(
    m0, m1, m2, 0,
    m6, m7, m8, 0,
    -m3, -m4, -m5, 0,
    0, 0, 0, 1
  );
  _quat.setFromRotationMatrix(_mat4);

  obj.position.set(mx, mz, -my);
  obj.quaternion.copy(_quat);
}

/**
 * Decodes an embedded MuJoCo 2D texture from model.tex_data into a Three.js DataTexture.
 */
function buildMujocoTexture(
  model: CompiledMujocoSession['model'],
  texId: number,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture | null {
  if (texId < 0 || texId >= model.ntex || !model.tex_data) return null;
  const width = Number(model.tex_width?.[texId] ?? 0);
  const height = Number(model.tex_height?.[texId] ?? 0);
  const nchan = Number(model.tex_nchannel?.[texId] ?? 3);
  const adr = Number(model.tex_adr?.[texId] ?? 0);
  if (width <= 0 || height <= 0 || width > 2048 || height > 2048) return null;

  const src = model.tex_data;
  const pixelCount = width * height;
  const rgba = new Uint8Array(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const s = adr + i * nchan;
    rgba[i * 4] = Number(src[s] ?? 200);
    rgba[i * 4 + 1] = Number(src[s + (nchan > 1 ? 1 : 0)] ?? 200);
    rgba[i * 4 + 2] = Number(src[s + (nchan > 2 ? 2 : 0)] ?? 200);
    rgba[i * 4 + 3] = nchan >= 4 ? Number(src[s + 3] ?? 255) : 255;
  }

  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeatX > 0 && repeatY > 0) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = Math.min(16, maxAnisotropy || 4);
  tex.needsUpdate = true;
  return tex;
}

interface ResolvedPbrMaterial {
  color: THREE.Color;
  emissive: THREE.Color;
  opacity: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  texId: number;
  texRepeatX: number;
  texRepeatY: number;
}

function resolveGeomMaterialSpec(
  model: CompiledMujocoSession['model'],
  geomIdx: number
): ResolvedPbrMaterial {
  const matId = Number(model.geom_matid?.[geomIdx] ?? -1);
  let r = 0.78;
  let g = 0.80;
  let b = 0.84;
  let a = 1.0;

  let specular = 0.5;
  let shininess = 0.5;
  let reflectance = 0.0;
  let emission = 0.0;
  let explicitMetallic = -1;
  let explicitRoughness = -1;
  let texId = -1;
  let texRepeatX = 1;
  let texRepeatY = 1;

  if (matId >= 0 && model.mat_rgba) {
    r = Number(model.mat_rgba[matId * 4] ?? r);
    g = Number(model.mat_rgba[matId * 4 + 1] ?? g);
    b = Number(model.mat_rgba[matId * 4 + 2] ?? b);
    a = Number(model.mat_rgba[matId * 4 + 3] ?? 1);
    specular = Number(model.mat_specular?.[matId] ?? 0.5);
    shininess = Number(model.mat_shininess?.[matId] ?? 0.5);
    reflectance = Number(model.mat_reflectance?.[matId] ?? 0.0);
    emission = Number(model.mat_emission?.[matId] ?? 0.0);
    explicitMetallic = Number(model.mat_metallic?.[matId] ?? -1);
    explicitRoughness = Number(model.mat_roughness?.[matId] ?? -1);

    // In MuJoCo 3.x mat_texid is [nmat * mjNTEXROLE] (role 1 = RGB) or [nmat]
    if (model.mat_texid) {
      const stride = model.nmat > 0 ? Math.round(model.mat_texid.length / model.nmat) : 1;
      if (stride > 1) {
        texId = Number(model.mat_texid[matId * stride + 1] ?? -1);
      } else {
        texId = Number(model.mat_texid[matId] ?? -1);
      }
    }
    if (model.mat_texrepeat) {
      texRepeatX = Number(model.mat_texrepeat[matId * 2] ?? 1) || 1;
      texRepeatY = Number(model.mat_texrepeat[matId * 2 + 1] ?? 1) || 1;
    }
  } else if (model.geom_rgba) {
    r = Number(model.geom_rgba[geomIdx * 4] ?? r);
    g = Number(model.geom_rgba[geomIdx * 4 + 1] ?? g);
    b = Number(model.geom_rgba[geomIdx * 4 + 2] ?? b);
    a = Number(model.geom_rgba[geomIdx * 4 + 3] ?? 1);
  }

  // MuJoCo default uncolored geom rgba is [0.5, 0.5, 0.5, 1]; lift slightly to brushed alloy look
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);

  let metalness: number;
  let roughness: number;
  let clearcoat = 0;
  let clearcoatRoughness = 0.2;

  if (explicitMetallic >= 0) {
    metalness = Math.max(0, Math.min(1, explicitMetallic));
  } else if (sat < 0.08 && lum >= 0.78) {
    // Glossy ceramic / white industrial shell (Franka Emika Panda, Unitree Go2 white shell)
    metalness = 0.08;
    clearcoat = 0.75;
    clearcoatRoughness = 0.16;
  } else if (sat < 0.12 && lum > 0.28 && lum < 0.78) {
    // Brushed aluminum / machined titanium / steel joints (UR5e, Panda joints, Unitree actuators)
    metalness = Math.min(0.85, 0.58 + reflectance * 0.35 + specular * 0.15);
    clearcoat = 0.18;
  } else if (lum <= 0.24) {
    // Matte carbon fiber / anodized black housing / rubber pads
    metalness = specular > 0.55 ? 0.35 : 0.12;
  } else {
    // Painted metallic/industrial accent color (UR blue, Franka green/red LEDs, Unitree trim)
    metalness = Math.min(0.55, 0.18 + specular * 0.25);
    clearcoat = shininess > 0.4 ? 0.45 : 0.15;
  }

  if (explicitRoughness >= 0) {
    roughness = Math.max(0.06, Math.min(0.95, explicitRoughness));
  } else if (lum >= 0.78 && sat < 0.08) {
    roughness = 0.24;
  } else if (metalness > 0.5) {
    roughness = Math.max(0.18, Math.min(0.45, 0.42 - shininess * 0.24));
  } else if (lum <= 0.24) {
    roughness = Math.max(0.42, Math.min(0.84, 0.74 - shininess * 0.25));
  } else {
    roughness = Math.max(0.22, Math.min(0.62, 0.48 - shininess * 0.22));
  }

  const color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const emissive =
    emission > 0.01
      ? new THREE.Color().setRGB(
          r * emission,
          g * emission,
          b * emission,
          THREE.SRGBColorSpace
        )
      : new THREE.Color(0x000000);

  return {
    color,
    emissive,
    opacity: Number.isFinite(a) ? Math.max(0.05, Math.min(1, a)) : 1,
    metalness,
    roughness,
    clearcoat,
    clearcoatRoughness,
    texId,
    texRepeatX,
    texRepeatY,
  };
}

/**
 * Builds razor-sharp CAD BufferGeometry from MuJoCo compiled mesh data,
 * preserving exact per-face CAD vertex normals (mesh_facenormal) and UVs (mesh_facetexcoord)
 * so machined chamfers on Franka Panda, Unitree Go2/G1, and UR5e look crisp rather than blobby.
 */
function buildMujocoMeshGeometry(
  model: CompiledMujocoSession['model'],
  meshId: number
): THREE.BufferGeometry | null {
  if (meshId < 0 || meshId >= model.nmesh) return null;
  const vertAdr = Number(model.mesh_vertadr?.[meshId] ?? 0);
  const vertNum = Number(model.mesh_vertnum?.[meshId] ?? 0);
  const faceAdr = Number(model.mesh_faceadr?.[meshId] ?? 0);
  const faceNum = Number(model.mesh_facenum?.[meshId] ?? 0);
  if (vertNum <= 0 || faceNum <= 0) return null;

  const verts = model.mesh_vert;
  const faces = model.mesh_face;
  const normals = model.mesh_normal;
  const faceNormals = model.mesh_facenormal;
  const normalAdr = Number(model.mesh_normaladr?.[meshId] ?? 0);
  const normalNum = Number(model.mesh_normalnum?.[meshId] ?? 0);

  const texcoords = model.mesh_texcoord;
  const faceTexcoords = model.mesh_facetexcoord;
  const texAdr = Number(model.mesh_texcoordadr?.[meshId] ?? 0);
  const texNum = Number(model.mesh_texcoordnum?.[meshId] ?? 0);

  const hasCadNormals = Boolean(normals && faceNormals && normalNum > 0);
  const hasCadUvs = Boolean(texcoords && faceTexcoords && texNum > 0);

  if (hasCadNormals) {
    const triVerts = faceNum * 3;
    const outPos = new Float32Array(triVerts * 3);
    const outNorm = new Float32Array(triVerts * 3);
    const outUv = hasCadUvs ? new Float32Array(triVerts * 2) : null;

    let validNormals = true;
    for (let i = 0; i < triVerts; i++) {
      const fOff = faceAdr * 3 + i;
      const vi = Number(faces[fOff] ?? 0);
      const ni = Number(faceNormals[fOff] ?? -1);

      const vp = (vertAdr + vi) * 3;
      outPos[i * 3] = Number(verts[vp] ?? 0);
      outPos[i * 3 + 1] = Number(verts[vp + 1] ?? 0);
      outPos[i * 3 + 2] = Number(verts[vp + 2] ?? 0);

      if (ni >= 0 && ni < normalNum) {
        const np = (normalAdr + ni) * 3;
        outNorm[i * 3] = Number(normals[np] ?? 0);
        outNorm[i * 3 + 1] = Number(normals[np + 1] ?? 0);
        outNorm[i * 3 + 2] = Number(normals[np + 2] ?? 1);
      } else {
        validNormals = false;
      }

      if (outUv && faceTexcoords && texcoords) {
        const ti = Number(faceTexcoords[fOff] ?? -1);
        if (ti >= 0 && ti < texNum) {
          const tp = (texAdr + ti) * 2;
          outUv[i * 2] = Number(texcoords[tp] ?? 0);
          outUv[i * 2 + 1] = 1 - Number(texcoords[tp + 1] ?? 0);
        }
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
    if (validNormals) {
      geom.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
    } else {
      geom.computeVertexNormals();
    }
    if (outUv) {
      geom.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
    }
    return geom;
  }

  // Fallback indexed build with smooth computed normals
  const positions = new Float32Array(vertNum * 3);
  for (let i = 0; i < vertNum * 3; i++) {
    positions[i] = Number(verts[vertAdr * 3 + i] ?? 0);
  }
  const indices = new Uint32Array(faceNum * 3);
  for (let i = 0; i < faceNum * 3; i++) {
    indices[i] = Number(faces[faceAdr * 3 + i] ?? 0);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  return geom;
}

export function MujocoViewport({
  title,
  spec,
  fullscreen = false,
  onToggleFullscreen,
}: MujocoViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<CompiledMujocoSession | null>(null);

  const [loadingText, setLoadingText] = useState<string>('Initializing Google DeepMind MuJoCo...');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [summary, setSummary] = useState<MujocoModelSummary | null>(null);

  const [playing, setPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [livePythonActive, setLivePythonActive] = useState<boolean>(Boolean(spec.liveSessionId));
  const [autoDemo, setAutoDemo] = useState<boolean>(
    !spec.liveSessionId &&
      Boolean(spec.autoDemo) &&
      !(spec.trajectoryQpos && spec.trajectoryQpos.length > 0)
  );
  const [replayMode, setReplayMode] = useState<boolean>(
    !spec.liveSessionId && Boolean(spec.trajectoryQpos && spec.trajectoryQpos.length > 0)
  );
  const [pullMode, setPullMode] = useState<boolean>(false);
  const [followRobot, setFollowRobot] = useState<boolean>(false);
  const [showCollisions, setShowCollisions] = useState<boolean>(false);
  const [hasCollisionGroup, setHasCollisionGroup] = useState<boolean>(false);
  const [darkStudio, setDarkStudio] = useState<boolean>(false);
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const [actuatorsOpen, setActuatorsOpen] = useState<boolean>(false);
  const [ctrlValues, setCtrlValues] = useState<number[]>([]);
  const [selectedKey, setSelectedKey] = useState<number>(0);

  // Live lightweight telemetry (throttled ~8 Hz so React never chokes WebGL)
  const [telemetry, setTelemetry] = useState<{
    time: number;
    contacts: number;
    dragBody: string | null;
    replayIdx: number;
    replayTotal: number;
  }>({
    time: 0,
    contacts: 0,
    dragBody: null,
    replayIdx: 0,
    replayTotal: spec.trajectoryQpos?.length ?? 0,
  });

  // Mutable ref state read inside Three.js animation loop (never remounts canvas)
  const simStateRef = useRef({
    playing,
    simSpeed,
    autoDemo,
    replayMode,
    pullMode,
    followRobot,
    showCollisions,
    darkStudio,
    stepOnce: false,
    resetRequested: false,
    resetKeyIdx: -1,
    cameraPreset: null as null | 'iso' | 'side' | 'top',
    manualCtrl: [] as number[],
    homeCtrl: [] as number[],
    replayIdx: 0,
    replayAccum: 0,
  });

  simStateRef.current.playing = playing;
  simStateRef.current.simSpeed = simSpeed;
  simStateRef.current.autoDemo = autoDemo;
  simStateRef.current.replayMode = replayMode;
  simStateRef.current.pullMode = pullMode;
  simStateRef.current.followRobot = followRobot;
  simStateRef.current.showCollisions = showCollisions;
  simStateRef.current.darkStudio = darkStudio;

  // Reset UI toggles when a brand-new XML spec arrives
  useEffect(() => {
    const isLive = Boolean(spec.liveSessionId);
    const hasTraj = !isLive && Boolean(spec.trajectoryQpos && spec.trajectoryQpos.length > 0);
    setLivePythonActive(isLive);
    setReplayMode(hasTraj);
    setAutoDemo(!isLive && !hasTraj && Boolean(spec.autoDemo));
    setPlaying(true);
    setShowCollisions(false);
    setSelectedKey(0);
    simStateRef.current.replayIdx = 0;
    simStateRef.current.replayAccum = 0;
  }, [spec]);

  const handleActuatorChange = (index: number, value: number) => {
    setAutoDemo(false);
    setReplayMode(false);
    setCtrlValues((prev) => {
      const next = [...prev];
      next[index] = value;
      simStateRef.current.manualCtrl = next;
      return next;
    });
    const session = sessionRef.current;
    if (session && session.data.ctrl && index < session.model.nu) {
      session.data.ctrl[index] = value;
    }
  };

  const handleZeroControls = () => {
    setAutoDemo(false);
    const session = sessionRef.current;
    if (!session) return;
    const base =
      simStateRef.current.homeCtrl.length === session.model.nu
        ? [...simStateRef.current.homeCtrl]
        : new Array<number>(session.model.nu).fill(0);
    setCtrlValues(base);
    simStateRef.current.manualCtrl = base;
    for (let i = 0; i < session.model.nu; i++) {
      session.data.ctrl[i] = base[i];
    }
  };

  const handleResetPhysics = (keyIdx = selectedKey) => {
    simStateRef.current.resetKeyIdx = keyIdx;
    simStateRef.current.resetRequested = true;
    simStateRef.current.replayIdx = 0;
    simStateRef.current.replayAccum = 0;
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let disposed = false;
    let frameId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    let studioSkyTex: THREE.CanvasTexture | null = null;
    let darkSkyTex: THREE.CanvasTexture | null = null;
    let studioFloorTex: THREE.CanvasTexture | null = null;
    let darkFloorTex: THREE.CanvasTexture | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let session: CompiledMujocoSession | null = null;
    const disposableTextures: THREE.Texture[] = [];

    const cleanupListeners: Array<() => void> = [];

    const boot = async () => {
      setErrorText(null);
      setLoadingText('Loading Google DeepMind MuJoCo WASM...');

      try {
        if (spec.liveSessionId != null) {
          session = attachLiveMujocoSession(spec.liveSessionId);
        }
        if (!session) {
          session = await compileMujocoModel({
            xml: spec.xml,
            entryPath: spec.entryPath,
            workspaceFiles: spec.workspaceFiles,
            onProgress: (msg) => {
              if (!disposed) setLoadingText(msg);
            },
          });
        }
      } catch (err) {
        if (!disposed) {
          setErrorText(err instanceof Error ? err.message : 'Failed to compile MuJoCo XML.');
          setLoadingText('');
        }
        return;
      }

      if (disposed) {
        session.dispose();
        return;
      }

      sessionRef.current = session;
      const { mujoco, model, data, summary: modelSummary } = session;

      // Apply optional initial state from Python/C++
      if (spec.initialQpos && spec.initialQpos.length > 0) {
        for (let i = 0; i < Math.min(model.nq, spec.initialQpos.length); i++) {
          data.qpos[i] = spec.initialQpos[i];
        }
        mujoco.mj_forward(model, data);
      }

      const initCtrl = new Array<number>(model.nu).fill(0);
      for (let i = 0; i < model.nu; i++) {
        initCtrl[i] =
          spec.initialCtrl && i < spec.initialCtrl.length
            ? spec.initialCtrl[i]
            : Number(data.ctrl?.[i] ?? 0);
        data.ctrl[i] = initCtrl[i];
      }
      simStateRef.current.homeCtrl = [...initCtrl];
      simStateRef.current.manualCtrl = [...initCtrl];
      setCtrlValues(initCtrl);
      setSummary(modelSummary);
      setLoadingText('');

      // ── Three.js Studio PBR Setup (Official MuJoCo Simulate Aesthetic) ──
      const isSoftwareGl = probeSoftwareWebGL();
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
        setErrorText('WebGL is unavailable on this device.');
        session.dispose();
        sessionRef.current = null;
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const width = Math.max(1, mount.clientWidth);
      const height = Math.max(1, mount.clientHeight);
      renderer.setSize(width, height, false);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      mount.innerHTML = '';
      mount.appendChild(renderer.domElement);

      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      studioSkyTex = createMujocoSkyTexture(false);
      darkSkyTex = createMujocoSkyTexture(true);
      studioFloorTex = createMujocoGroundTexture(maxAniso, false);
      darkFloorTex = createMujocoGroundTexture(maxAniso, true);

      const scene = new THREE.Scene();
      const studioFog = new THREE.Fog(0xbfd4e8, 10, 42);
      const darkFog = new THREE.Fog(0x132033, 10, 40);

      // Mandatory Studio IBL (RoomEnvironment)
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.72;
      roomEnv.dispose();
      pmrem.dispose();

      // Calibrated 3-point MuJoCo Robotics Studio Lighting Rig
      const hemi = new THREE.HemisphereLight(0xe4f1ff, 0x7e92a6, 1.05);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfffaf0, 2.25);
      keyLight.position.set(3.5, 7.5, 4.5);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(2048, 2048);
        keyLight.shadow.camera.near = 0.5;
        keyLight.shadow.camera.far = 24;
        keyLight.shadow.camera.left = -3.5;
        keyLight.shadow.camera.right = 3.5;
        keyLight.shadow.camera.top = 3.5;
        keyLight.shadow.camera.bottom = -3.5;
        keyLight.shadow.bias = -0.0003;
        keyLight.shadow.normalBias = 0.018;
      }
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0xcce4ff, 0.78);
      rimLight.position.set(-4.5, 3.8, -4.5);
      scene.add(rimLight);

      const fillLight = new THREE.DirectionalLight(0xdcebff, 0.42);
      fillLight.position.set(-3.5, 2.2, 4.0);
      scene.add(fillLight);

      // ── Build Three.js Meshes for Every MuJoCo Geom ──
      const rootGroup = new THREE.Group();
      scene.add(rootGroup);

      const geomMeshes: Array<THREE.Mesh | null> = [];
      const collisionMeshes: THREE.Mesh[] = [];
      const floorMaterials: THREE.MeshStandardMaterial[] = [];
      const pickableMeshes: THREE.Mesh[] = [];

      const geomTypes = model.geom_type;
      const geomSizes = model.geom_size;
      const geomBodyIds = model.geom_bodyid;
      const geomDataIds = model.geom_dataid;
      const geomGroups = model.geom_group;
      const GEOM = mujoco.mjtGeom;

      // Determine whether this model separates visual geoms (group 0-2) from collision shells (group >= 3)
      let visualNonFloorCount = 0;
      let collisionCount = 0;
      for (let g = 0; g < model.ngeom; g++) {
        const gType = Number(geomTypes[g]);
        if (gType === GEOM.mjGEOM_PLANE.value) continue;
        const grp = Number(geomGroups?.[g] ?? 0);
        if (grp >= 3) collisionCount++;
        else visualNonFloorCount++;
      }
      const separateCollisions = visualNonFloorCount > 0 && collisionCount > 0;
      setHasCollisionGroup(separateCollisions);

      const meshGeomCache = new Map<number, THREE.BufferGeometry>();
      const mjTexCache = new Map<number, THREE.DataTexture | null>();

      for (let g = 0; g < model.ngeom; g++) {
        const gType = Number(geomTypes[g]);
        const sx = Number(geomSizes[g * 3] ?? 0.1);
        const sy = Number(geomSizes[g * 3 + 1] ?? 0.1);
        const sz = Number(geomSizes[g * 3 + 2] ?? 0.1);
        const bodyId = Number(geomBodyIds[g] ?? 0);
        const grp = Number(geomGroups?.[g] ?? 0);
        const isCollisionGeom = separateCollisions && grp >= 3;
        const matSpec = resolveGeomMaterialSpec(model, g);

        let geometry: THREE.BufferGeometry | null = null;
        let material: THREE.Material;
        let isFloor = false;

        const createRobotMaterial = (doubleSided = false): THREE.Material => {
          if (isCollisionGeom) {
            return new THREE.MeshStandardMaterial({
              color: 0x38bdf8,
              roughness: 0.45,
              metalness: 0.1,
              transparent: true,
              opacity: 0.34,
              wireframe: false,
              depthWrite: false,
              side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
            });
          }

          let mapTex: THREE.DataTexture | null = null;
          if (matSpec.texId >= 0) {
            if (!mjTexCache.has(matSpec.texId)) {
              const built = buildMujocoTexture(
                model,
                matSpec.texId,
                maxAniso,
                matSpec.texRepeatX,
                matSpec.texRepeatY
              );
              mjTexCache.set(matSpec.texId, built);
              if (built) disposableTextures.push(built);
            }
            mapTex = mjTexCache.get(matSpec.texId) ?? null;
          }

          return new THREE.MeshPhysicalMaterial({
            color: matSpec.color,
            emissive: matSpec.emissive,
            map: mapTex ?? undefined,
            roughness: matSpec.roughness,
            metalness: matSpec.metalness,
            clearcoat: isSoftwareGl ? 0 : matSpec.clearcoat,
            clearcoatRoughness: matSpec.clearcoatRoughness,
            transparent: matSpec.opacity < 0.99,
            opacity: matSpec.opacity,
            side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
          });
        };

        if (gType === GEOM.mjGEOM_PLANE.value) {
          isFloor = true;
          const pw = sx > 0 ? Math.min(sx * 2, 80) : 48;
          const ph = sy > 0 ? Math.min(sy * 2, 80) : 48;
          geometry = new THREE.PlaneGeometry(pw, ph);
          const fMat = new THREE.MeshStandardMaterial({
            map: simStateRef.current.darkStudio ? darkFloorTex : studioFloorTex,
            roughness: 0.56,
            metalness: 0.12,
          });
          floorMaterials.push(fMat);
          material = fMat;
        } else if (gType === GEOM.mjGEOM_SPHERE.value) {
          geometry = new THREE.SphereGeometry(Math.max(0.003, sx), 28, 20);
          material = createRobotMaterial(false);
        } else if (gType === GEOM.mjGEOM_CAPSULE.value) {
          geometry = new THREE.CapsuleGeometry(
            Math.max(0.0025, sx),
            Math.max(0.002, sy * 2),
            12,
            24
          );
          geometry.rotateX(Math.PI / 2);
          material = createRobotMaterial(false);
        } else if (gType === GEOM.mjGEOM_CYLINDER.value) {
          geometry = new THREE.CylinderGeometry(
            Math.max(0.0025, sx),
            Math.max(0.0025, sx),
            Math.max(0.002, sy * 2),
            28
          );
          geometry.rotateX(Math.PI / 2);
          material = createRobotMaterial(false);
        } else if (gType === GEOM.mjGEOM_ELLIPSOID.value) {
          geometry = new THREE.SphereGeometry(1, 24, 18);
          geometry.scale(Math.max(0.003, sx), Math.max(0.003, sy), Math.max(0.003, sz));
          material = createRobotMaterial(false);
        } else if (gType === GEOM.mjGEOM_BOX.value) {
          geometry = new THREE.BoxGeometry(
            Math.max(0.003, sx * 2),
            Math.max(0.003, sy * 2),
            Math.max(0.003, sz * 2)
          );
          material = createRobotMaterial(false);
        } else if (gType === GEOM.mjGEOM_MESH.value) {
          const meshId = Number(geomDataIds?.[g] ?? -1);
          let cached = meshGeomCache.get(meshId);
          if (!cached) {
            const built = buildMujocoMeshGeometry(model, meshId);
            if (built) {
              meshGeomCache.set(meshId, built);
              cached = built;
            }
          }
          geometry = cached ? cached.clone() : new THREE.BoxGeometry(0.08, 0.08, 0.08);
          material = createRobotMaterial(true);
        } else {
          geomMeshes.push(null);
          continue;
        }

        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = !isFloor && !isCollisionGeom && !isSoftwareGl;
        mesh.receiveShadow = !isCollisionGeom && !isSoftwareGl;
        mesh.visible = !isCollisionGeom || simStateRef.current.showCollisions;
        mesh.userData.bodyId = bodyId;
        mesh.userData.geomId = g;
        applyMujocoPoseToObject(mesh, data.geom_xpos, data.geom_xmat, g);
        rootGroup.add(mesh);
        geomMeshes.push(mesh);

        if (isCollisionGeom) {
          collisionMeshes.push(mesh);
        } else if (!isFloor && bodyId > 0) {
          mesh.layers.enable(1);
          pickableMeshes.push(mesh);
        }
      }

      // Guarantee a studio floor plane exists even for standalone XMLs (like panda.xml without scene.xml!)
      if (floorMaterials.length === 0) {
        const defaultFloorGeo = new THREE.PlaneGeometry(48, 48);
        defaultFloorGeo.rotateX(-Math.PI / 2);
        const defaultFloorMat = new THREE.MeshStandardMaterial({
          map: simStateRef.current.darkStudio ? darkFloorTex : studioFloorTex,
          roughness: 0.56,
          metalness: 0.12,
        });
        floorMaterials.push(defaultFloorMat);
        const defaultFloor = new THREE.Mesh(defaultFloorGeo, defaultFloorMat);
        defaultFloor.position.y = -0.002;
        defaultFloor.receiveShadow = !isSoftwareGl;
        rootGroup.add(defaultFloor);
      }

      const applyStudioBackdrop = (isDark: boolean) => {
        scene.background = isDark ? darkSkyTex : studioSkyTex;
        scene.fog = isDark ? darkFog : studioFog;
        hemi.intensity = isDark ? 0.85 : 1.08;
        keyLight.intensity = isDark ? 2.0 : 2.3;
        scene.environmentIntensity = isDark ? 0.58 : 0.75;
        for (const fm of floorMaterials) {
          fm.map = isDark ? darkFloorTex : studioFloorTex;
          fm.needsUpdate = true;
        }
      };
      applyStudioBackdrop(simStateRef.current.darkStudio);

      // Build subtle site markers (only visible non-zero alpha sites)
      const siteMeshes: THREE.Mesh[] = [];
      for (let s = 0; s < model.nsite; s++) {
        const sa = Number(model.site_rgba?.[s * 4 + 3] ?? 1);
        const sSize = Math.max(0.006, Math.min(0.025, Number(model.site_size?.[s * 3] ?? 0.01)));
        const sr = Number(model.site_rgba?.[s * 4] ?? 0.15);
        const sg = Number(model.site_rgba?.[s * 4 + 1] ?? 0.85);
        const sb = Number(model.site_rgba?.[s * 4 + 2] ?? 0.55);
        const sMesh = new THREE.Mesh(
          new THREE.SphereGeometry(sSize, 12, 10),
          new THREE.MeshStandardMaterial({
            color: new THREE.Color().setRGB(sr, sg, sb, THREE.SRGBColorSpace),
            roughness: 0.3,
            transparent: sa < 0.99,
            opacity: Math.max(0, Math.min(1, sa)),
          })
        );
        sMesh.visible = sa > 0.05;
        rootGroup.add(sMesh);
        siteMeshes.push(sMesh);
      }

      // Build spatial tendon lines (cables, wires, muscles)
      const tendonLines: THREE.Line[] = [];
      for (let t = 0; t < model.ntendon; t++) {
        const tr = Number(model.tendon_rgba?.[t * 4] ?? 0.78);
        const tg = Number(model.tendon_rgba?.[t * 4 + 1] ?? 0.84);
        const tb = Number(model.tendon_rgba?.[t * 4 + 2] ?? 0.92);
        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
        lineGeo.setDrawRange(0, 0);
        const lineMat = new THREE.LineBasicMaterial({
          color: new THREE.Color().setRGB(tr, tg, tb, THREE.SRGBColorSpace),
        });
        const line = new THREE.Line(lineGeo, lineMat);
        line.frustumCulled = false;
        rootGroup.add(line);
        tendonLines.push(line);
      }

      // Interactive Pull Force Tether Line
      const dragLineGeo = new THREE.BufferGeometry();
      dragLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const dragLineMat = new THREE.LineBasicMaterial({ color: 0x0ea5e9 });
      const dragLine = new THREE.Line(dragLineGeo, dragLineMat);
      dragLine.visible = false;
      dragLine.frustumCulled = false;
      scene.add(dragLine);

      // Compute tight initial bounding box of visible robot geoms to frame camera & shadow frustum
      const robotBox = new THREE.Box3();
      for (const m of pickableMeshes) {
        if (m.visible) robotBox.expandByObject(m);
      }
      const initialCenter = new THREE.Vector3(0, 0.48, 0);
      let initialDist = 1.9;
      let shadowExtent = 2.6;
      if (!robotBox.isEmpty()) {
        const sz = new THREE.Vector3();
        robotBox.getCenter(initialCenter);
        robotBox.getSize(sz);
        const maxDim = Math.max(sz.x, sz.y, sz.z, 0.3);
        initialDist = Math.max(0.75, Math.min(7.5, maxDim * 1.95));
        shadowExtent = Math.max(1.8, Math.min(6.0, maxDim * 2.4));
      }

      if (!isSoftwareGl) {
        keyLight.shadow.camera.left = -shadowExtent;
        keyLight.shadow.camera.right = shadowExtent;
        keyLight.shadow.camera.top = shadowExtent;
        keyLight.shadow.camera.bottom = -shadowExtent;
        keyLight.shadow.camera.updateProjectionMatrix();
      }

      const camera = new THREE.PerspectiveCamera(44, width / height, 0.02, 120);
      const setCameraPreset = (preset: 'iso' | 'side' | 'top') => {
        const target = initialCenter.clone();
        if (preset === 'side') {
          camera.position.set(
            target.x,
            target.y + initialDist * 0.22,
            target.z + initialDist * 1.12
          );
        } else if (preset === 'top') {
          camera.position.set(target.x, target.y + initialDist * 1.5, target.z + 0.01);
        } else {
          camera.position.set(
            target.x + initialDist * 0.78,
            target.y + initialDist * 0.48,
            target.z + initialDist * 0.86
          );
        }
        if (controls) {
          controls.target.copy(target);
          controls.update();
        }
      };

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.minDistance = 0.18;
      controls.maxDistance = 30;
      setCameraPreset('iso');

      // Sync visual meshes, sites, and tendons from MuJoCo MjData
      const syncVisuals = () => {
        const gxpos = data.geom_xpos;
        const gxmat = data.geom_xmat;
        for (let g = 0; g < geomMeshes.length; g++) {
          const mesh = geomMeshes[g];
          if (!mesh) continue;
          applyMujocoPoseToObject(mesh, gxpos, gxmat, g);
        }

        if (siteMeshes.length > 0 && data.site_xpos) {
          const sxpos = data.site_xpos;
          for (let s = 0; s < siteMeshes.length; s++) {
            const p = s * 3;
            siteMeshes[s].position.set(
              Number(sxpos[p] ?? 0),
              Number(sxpos[p + 2] ?? 0),
              -Number(sxpos[p + 1] ?? 0)
            );
          }
        }

        if (tendonLines.length > 0 && data.ten_wrapadr && data.ten_wrapnum && data.wrap_xpos) {
          const wadr = data.ten_wrapadr;
          const wnum = data.ten_wrapnum;
          const wxpos = data.wrap_xpos;
          for (let t = 0; t < tendonLines.length; t++) {
            const start = Number(wadr[t] ?? 0);
            const count = Math.min(12, Number(wnum[t] ?? 0));
            const attr = tendonLines[t].geometry.getAttribute('position') as THREE.BufferAttribute;
            const arr = attr.array as Float32Array;
            for (let k = 0; k < count; k++) {
              const wi = (start + k) * 3;
              arr[k * 3] = Number(wxpos[wi] ?? 0);
              arr[k * 3 + 1] = Number(wxpos[wi + 2] ?? 0);
              arr[k * 3 + 2] = -Number(wxpos[wi + 1] ?? 0);
            }
            attr.needsUpdate = true;
            tendonLines[t].geometry.setDrawRange(0, count);
          }
        }
      };

      // ── Interactive Body Drag Perturbation (Mobile Touch + Shift/Pull Mouse) ──
      let draggedBodyId = -1;
      const dragTargetThree = new THREE.Vector3();
      const dragNormal = new THREE.Vector3();

      const updatePointerNDC = (clientX: number, clientY: number) => {
        if (!renderer) return;
        const rect = renderer.domElement.getBoundingClientRect();
        _pointer.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        _pointer.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      };

      const onPointerDown = (e: PointerEvent) => {
        const wantsPull = simStateRef.current.pullMode || e.shiftKey;
        if (!wantsPull || pickableMeshes.length === 0) return;

        updatePointerNDC(e.clientX, e.clientY);
        _raycaster.layers.set(1);
        _raycaster.setFromCamera(_pointer, camera);
        const hits = _raycaster.intersectObjects(pickableMeshes, false);
        if (hits.length === 0) return;

        const bodyId = Number(hits[0].object.userData.bodyId ?? -1);
        if (bodyId <= 0) return;

        draggedBodyId = bodyId;
        dragTargetThree.copy(hits[0].point);
        camera.getWorldDirection(dragNormal).negate();
        _dragPlane.setFromNormalAndCoplanarPoint(dragNormal, hits[0].point);
        if (controls) controls.enabled = false;
        renderer?.domElement.setPointerCapture?.(e.pointerId);
      };

      const onPointerMove = (e: PointerEvent) => {
        if (draggedBodyId <= 0) return;
        updatePointerNDC(e.clientX, e.clientY);
        _raycaster.setFromCamera(_pointer, camera);
        if (_raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
          dragTargetThree.copy(_dragHit);
        }
      };

      const releaseDrag = () => {
        if (draggedBodyId > 0) {
          const off = draggedBodyId * 6;
          if (data.xfrc_applied) {
            for (let k = 0; k < 6; k++) data.xfrc_applied[off + k] = 0;
          }
          draggedBodyId = -1;
          dragLine.visible = false;
          if (controls) controls.enabled = true;
        }
      };

      const dom = renderer.domElement;
      dom.addEventListener('pointerdown', onPointerDown);
      dom.addEventListener('pointermove', onPointerMove);
      dom.addEventListener('pointerup', releaseDrag);
      dom.addEventListener('pointercancel', releaseDrag);
      cleanupListeners.push(() => {
        dom.removeEventListener('pointerdown', onPointerDown);
        dom.removeEventListener('pointermove', onPointerMove);
        dom.removeEventListener('pointerup', releaseDrag);
        dom.removeEventListener('pointercancel', releaseDrag);
      });

      // Responsive container ResizeObserver
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || !renderer) return;
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      });
      resizeObserver.observe(mount);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // ── Physics + Render Loop (Software-WebGL paced via afterDraw) ──
      const timestep = Math.max(0.0005, modelSummary.timestep);
      const trajectory = spec.trajectoryQpos ?? [];
      const trajDt = spec.trajectoryDt ?? Math.max(0.016, timestep * 8);
      let lastWall = performance.now();
      let lastHudUpdate = 0;
      let prevFollowPos: THREE.Vector3 | null = null;
      let prevShowCollisions = simStateRef.current.showCollisions;
      let prevDarkStudio = simStateRef.current.darkStudio;

      const afterDraw = (cb: () => void) => {
        if (!renderer) return;
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
        } else {
          frameId = window.setTimeout(cb, 80);
        }
      };

      // Keyframe-aware smooth demo motion (keeps Franka Panda & Unitree Go2 balanced around home pose!)
      const hasHomeKey = model.nkey > 0;
      const applyDemoController = (simTime: number) => {
        if (model.nu === 0) return;
        const home = simStateRef.current.homeCtrl;
        for (let i = 0; i < model.nu; i++) {
          const act = modelSummary.actuators[i];
          const span = Math.max(0.1, act.max - act.min);
          const center = hasHomeKey ? (home[i] ?? 0) : (act.min + act.max) * 0.5;
          const amp = hasHomeKey ? Math.min(span * 0.14, 0.28) : span * 0.34;
          const phase = i * 0.75;
          const freq = hasHomeKey ? 1.8 : model.nu <= 2 ? 2.4 : 3.0;
          const raw = center + amp * Math.sin(simTime * freq + phase);
          data.ctrl[i] = Math.max(act.min, Math.min(act.max, raw));
        }
      };

      const tick = () => {
        if (disposed || !renderer || !controls) return;
        const now = performance.now();
        const wallDt = Math.min(0.05, Math.max(0.001, (now - lastWall) / 1000));
        lastWall = now;

        const st = simStateRef.current;

        if (st.showCollisions !== prevShowCollisions) {
          prevShowCollisions = st.showCollisions;
          for (const cm of collisionMeshes) {
            cm.visible = st.showCollisions;
          }
        }

        if (st.darkStudio !== prevDarkStudio) {
          prevDarkStudio = st.darkStudio;
          applyStudioBackdrop(st.darkStudio);
        }

        if (st.cameraPreset) {
          setCameraPreset(st.cameraPreset);
          st.cameraPreset = null;
        }

        const liveId = spec.liveSessionId;
        const isLivePy = liveId != null && isLiveMujocoSessionRunning(liveId);

        if (isLivePy && liveId != null) {
          // True Live Continuous Python Viewer Mode (zero 417 cap, zero auto-reset)
          let resetKeyToApply: number | null = null;
          if (st.resetRequested) {
            st.resetRequested = false;
            releaseDrag();
            resetKeyToApply = st.resetKeyIdx;
            prevFollowPos = null;
          }

          // Apply interactive body pull spring force directly into shared WASM MjData
          if (draggedBodyId > 0 && data.xpos && data.xfrc_applied) {
            const bp = draggedBodyId * 3;
            _bodyWorldThree.set(
              Number(data.xpos[bp] ?? 0),
              Number(data.xpos[bp + 2] ?? 0),
              -Number(data.xpos[bp + 1] ?? 0)
            );
            _forceThree.copy(dragTargetThree).sub(_bodyWorldThree);
            const stiffness = 95;
            _forceThree.multiplyScalar(stiffness).clampLength(0, 260);
            const off = draggedBodyId * 6;
            data.xfrc_applied[off] = _forceThree.x;
            data.xfrc_applied[off + 1] = -_forceThree.z;
            data.xfrc_applied[off + 2] = _forceThree.y;
            data.xfrc_applied[off + 3] = 0;
            data.xfrc_applied[off + 4] = 0;
            data.xfrc_applied[off + 5] = 0;
          }

          const maxSubsteps = isSoftwareGl ? 8 : 24;
          let steps = 0;
          if (st.stepOnce) {
            st.stepOnce = false;
            steps = 1;
          } else if (st.playing) {
            steps = Math.max(1, Math.min(maxSubsteps, Math.round((wallDt * st.simSpeed) / timestep)));
          }

          driveLiveMujocoFrame(liveId, steps, resetKeyToApply);
        } else {
          if (st.resetRequested) {
            st.resetRequested = false;
            releaseDrag();
            if (model.nkey > 0 && st.resetKeyIdx >= 0 && st.resetKeyIdx < model.nkey) {
              mujoco.mj_resetDataKeyframe(model, data, st.resetKeyIdx);
            } else {
              mujoco.mj_resetData(model, data);
            }
            const nextHome = new Array<number>(model.nu).fill(0);
            for (let i = 0; i < model.nu; i++) {
              nextHome[i] = Number(data.ctrl?.[i] ?? 0);
            }
            st.homeCtrl = nextHome;
            if (!st.autoDemo) {
              st.manualCtrl = [...nextHome];
              setCtrlValues([...nextHome]);
            }
            mujoco.mj_forward(model, data);
            prevFollowPos = null;
          }

          // Trajectory Replay Mode (offline rollout replay)
          if (st.replayMode && trajectory.length > 0) {
            if (st.playing || st.stepOnce) {
              if (st.stepOnce) {
                st.stepOnce = false;
                st.replayIdx = (st.replayIdx + 1) % trajectory.length;
              } else {
                st.replayAccum += wallDt * st.simSpeed;
                while (st.replayAccum >= trajDt) {
                  st.replayAccum -= trajDt;
                  st.replayIdx = (st.replayIdx + 1) % trajectory.length;
                }
              }
            }
            const frameQ = trajectory[st.replayIdx];
            if (frameQ) {
              for (let i = 0; i < Math.min(model.nq, frameQ.length); i++) {
                data.qpos[i] = frameQ[i];
              }
              mujoco.mj_forward(model, data);
            }
          } else {
            // Live Real-Time MuJoCo Physics Stepping
            const shouldStep = st.playing || st.stepOnce;
            if (shouldStep) {
              const maxSubsteps = isSoftwareGl ? 8 : 24;
              const steps = st.stepOnce
                ? 1
                : Math.max(1, Math.min(maxSubsteps, Math.round((wallDt * st.simSpeed) / timestep)));
              st.stepOnce = false;

              for (let s = 0; s < steps; s++) {
                if (st.autoDemo) {
                  applyDemoController(Number(data.time ?? 0));
                }

                // Apply interactive body pull spring force
                if (draggedBodyId > 0 && data.xpos && data.xfrc_applied) {
                  const bp = draggedBodyId * 3;
                  _bodyWorldThree.set(
                    Number(data.xpos[bp] ?? 0),
                    Number(data.xpos[bp + 2] ?? 0),
                    -Number(data.xpos[bp + 1] ?? 0)
                  );
                  _forceThree.copy(dragTargetThree).sub(_bodyWorldThree);
                  const stiffness = 95;
                  _forceThree.multiplyScalar(stiffness).clampLength(0, 260);
                  const off = draggedBodyId * 6;
                  data.xfrc_applied[off] = _forceThree.x;
                  data.xfrc_applied[off + 1] = -_forceThree.z;
                  data.xfrc_applied[off + 2] = _forceThree.y;
                  data.xfrc_applied[off + 3] = 0;
                  data.xfrc_applied[off + 4] = 0;
                  data.xfrc_applied[off + 5] = 0;
                }

                mujoco.mj_step(model, data);
              }
            }
          }
        }

        syncVisuals();

        // Update pull force visual tether
        if (draggedBodyId > 0 && data.xpos) {
          const bp = draggedBodyId * 3;
          const attr = dragLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          const arr = attr.array as Float32Array;
          arr[0] = Number(data.xpos[bp] ?? 0);
          arr[1] = Number(data.xpos[bp + 2] ?? 0);
          arr[2] = -Number(data.xpos[bp + 1] ?? 0);
          arr[3] = dragTargetThree.x;
          arr[4] = dragTargetThree.y;
          arr[5] = dragTargetThree.z;
          attr.needsUpdate = true;
          dragLine.visible = true;
        } else {
          dragLine.visible = false;
        }

        // Smooth camera follow on root moving body (body index 1)
        if (st.followRobot && model.nbody > 1 && data.xpos) {
          _pos.set(
            Number(data.xpos[3] ?? 0),
            Number(data.xpos[5] ?? 0.5),
            -Number(data.xpos[4] ?? 0)
          );
          if (prevFollowPos) {
            _camDelta.copy(_pos).sub(prevFollowPos);
            const alpha = 1 - Math.exp(-8 * wallDt);
            _camDelta.multiplyScalar(alpha);
            controls.target.add(_camDelta);
            camera.position.add(_camDelta);
          } else {
            prevFollowPos = new THREE.Vector3();
          }
          prevFollowPos.copy(_pos);
        } else {
          prevFollowPos = null;
        }

        // Keep directional key light centered near robot for razor-sharp shadows
        if (!isSoftwareGl && model.nbody > 1 && data.xpos) {
          keyLight.target.position.set(
            Number(data.xpos[3] ?? 0),
            0,
            -Number(data.xpos[4] ?? 0)
          );
          keyLight.position.set(
            keyLight.target.position.x + 3.5,
            7.5,
            keyLight.target.position.z + 4.5
          );
          keyLight.target.updateMatrixWorld();
        }

        controls.update();
        renderer.render(scene, camera);

        // Throttled telemetry HUD sync (~8 Hz)
        if (now - lastHudUpdate > 125) {
          lastHudUpdate = now;
          if (spec.liveSessionId != null) {
            const stillRunning = isLiveMujocoSessionRunning(spec.liveSessionId);
            setLivePythonActive((prev) => (prev === stillRunning ? prev : stillRunning));
          }
          setTelemetry({
            time: Number(data.time ?? 0),
            contacts: Number(data.ncon ?? 0),
            dragBody: draggedBodyId > 0 ? modelSummary.bodyNames[draggedBodyId] ?? null : null,
            replayIdx: st.replayIdx,
            replayTotal: trajectory.length,
          });
        }

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = window.requestAnimationFrame(tick);
        }
      };

      syncVisuals();
      tick();
    };

    void boot();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      cleanupListeners.forEach((fn) => fn());
      resizeObserver?.disconnect();
      controls?.dispose();
      studioSkyTex?.dispose();
      darkSkyTex?.dispose();
      studioFloorTex?.dispose();
      darkFloorTex?.dispose();
      disposableTextures.forEach((t) => t.dispose());
      envTarget?.dispose();
      if (renderer) {
        if (renderer.domElement.parentNode === mount) {
          mount.removeChild(renderer.domElement);
        }
        renderer.dispose();
      }
      if (sessionRef.current === session) {
        sessionRef.current = null;
      }
      session?.dispose();
    };
  }, [spec]);

  return (
    <div className="relative flex flex-col w-full h-full bg-[#2c537d] overflow-hidden select-none">
      {/* Dedicated Isolated WebGL Canvas Container */}
      <div
        ref={mountRef}
        className={`flex-1 min-h-0 w-full touch-none ${
          pullMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Minimal Top-Left Engine Telemetry Bar (Opaque, Zero Viewport Clutter) */}
      <div className="pointer-events-none absolute top-2 left-2 right-2 flex items-center justify-between gap-2 z-10">
        <div className="pointer-events-auto flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1 bg-[#111827] border border-white/15 text-[11px] text-[#e2e8f0] shadow-md">
          <span className="flex items-center gap-1 font-medium text-[#38bdf8]">
            <Cpu className="w-3.5 h-3.5" />
            <span>{title || 'Google MuJoCo'}</span>
          </span>
          {summary && (
            <>
              <span className="text-[#64748b]">|</span>
              <span className="font-code tabular-nums">t={telemetry.time.toFixed(2)}s</span>
              <span className="hidden sm:inline font-code tabular-nums text-[#94a3b8]">
                DOF {summary.nq}/{summary.nv}
              </span>
              <span className="hidden sm:inline font-code tabular-nums text-[#94a3b8]">
                Act {summary.nu}
              </span>
              <span className="font-code tabular-nums text-[#94a3b8]">
                Con {telemetry.contacts}
              </span>
            </>
          )}
          {telemetry.dragBody && (
            <span className="px-1.5 py-0 bg-[#0284c7] text-white font-code">
              Pulling: {telemetry.dragBody}
            </span>
          )}
          {livePythonActive && (
            <span className="px-1.5 py-0 bg-[#059669] text-white font-code">
              Live Python
            </span>
          )}
          {!livePythonActive && replayMode && telemetry.replayTotal > 0 && (
            <span className="px-1.5 py-0 bg-[#0f766e] text-white font-code tabular-nums">
              Rollout {telemetry.replayIdx + 1}/{telemetry.replayTotal}
            </span>
          )}
        </div>

        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="pointer-events-auto flex items-center gap-1 px-2 py-1 bg-[#111827] hover:bg-[#1e293b] border border-white/15 text-[11px] text-[#e2e8f0] cursor-pointer shadow-md shrink-0"
            title={fullscreen ? 'Exit Fullscreen' : 'Fullscreen MuJoCo Viewport'}
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{fullscreen ? 'Exit' : 'Fullscreen'}</span>
          </button>
        )}
      </div>

      {/* Loading / Error Overlay */}
      {loadingText && !errorText && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#182c44] text-[#e2e8f0] px-4 text-center gap-2">
          <Cpu className="w-6 h-6 text-[#38bdf8]" />
          <div className="text-[13px] font-medium">{loadingText}</div>
          <div className="text-[11px] text-[#94a3b8]">
            Official Google DeepMind MuJoCo C++ physics engine (WebAssembly)
          </div>
        </div>
      )}

      {errorText && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0d1420] text-[#f87171] px-6 text-center gap-2">
          <div className="text-[13px] font-semibold">MuJoCo XML Compilation Error</div>
          <pre className="max-w-lg whitespace-pre-wrap break-words text-[11px] font-code text-[#fca5a5] bg-[#1e1b2e] border border-[#f87171]/30 p-3">
            {errorText}
          </pre>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Mid-Viewport Occlusion) */}
      {!errorText && !loadingText && (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 w-[min(960px,calc(100%-16px))] flex flex-col items-center pointer-events-none">
          {/* Collapse / Expand Handle */}
          <button
            type="button"
            onClick={() => setDockExpanded((v) => !v)}
            className="pointer-events-auto flex items-center gap-1 px-2.5 py-0.5 bg-[#111827] hover:bg-[#1e293b] border border-b-0 border-white/15 text-[10px] text-[#cbd5e1] cursor-pointer"
          >
            {dockExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
            <span>{dockExpanded ? 'Hide Controls' : 'Show MuJoCo Controls'}</span>
          </button>

          {dockExpanded && (
            <div className="pointer-events-auto w-full bg-[#111827] border border-white/15 shadow-2xl">
              {/* Expandable Actuator Control Sliders Drawer */}
              {actuatorsOpen && summary && summary.actuators.length > 0 && (
                <div className="max-h-[150px] overflow-y-auto px-3 py-2 border-b border-white/10 bg-[#0b111d] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#94a3b8]">
                    <span>Live Joint Actuators ({summary.actuators.length})</span>
                    <button
                      type="button"
                      onClick={handleZeroControls}
                      className="px-1.5 py-0.5 bg-[#1e293b] hover:bg-[#334155] text-[#e2e8f0] text-[10px] cursor-pointer"
                    >
                      Home / Zero
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5">
                    {summary.actuators.map((act) => {
                      const val = ctrlValues[act.index] ?? 0;
                      return (
                        <label
                          key={act.index}
                          className="flex items-center gap-2 text-[11px] text-[#cbd5e1]"
                        >
                          <span className="font-code truncate w-24 shrink-0" title={act.name}>
                            {act.name}
                          </span>
                          <input
                            type="range"
                            min={act.min}
                            max={act.max}
                            step={(act.max - act.min) / 100}
                            value={val}
                            onChange={(e) => handleActuatorChange(act.index, Number(e.target.value))}
                            className="flex-1 min-w-0 accent-[#38bdf8]"
                          />
                          <span className="font-code tabular-nums w-10 text-right text-[10px] text-[#94a3b8]">
                            {val.toFixed(2)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compact Primary Transport & Robotics Bar */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11px] text-[#e2e8f0]">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    className="flex items-center gap-1 px-2 py-1 bg-[#0284c7] hover:bg-[#0369a1] text-white font-medium cursor-pointer"
                    title={playing ? 'Pause Physics' : 'Play Physics'}
                  >
                    {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{playing ? 'Pause' : 'Play'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      simStateRef.current.stepOnce = true;
                    }}
                    className="flex items-center gap-1 px-2 py-1 bg-[#1e293b] hover:bg-[#334155] cursor-pointer"
                    title="Step 1 Physics Tick"
                  >
                    <StepForward className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Step</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleResetPhysics(selectedKey)}
                    className="flex items-center gap-1 px-2 py-1 bg-[#1e293b] hover:bg-[#334155] cursor-pointer"
                    title="Reset Simulation State"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Reset</span>
                  </button>

                  <select
                    value={simSpeed}
                    onChange={(e) => setSimSpeed(Number(e.target.value))}
                    className="bg-[#1e293b] text-[#e2e8f0] px-1.5 py-1 text-[11px] outline-none cursor-pointer"
                    aria-label="Simulation Speed"
                  >
                    <option value={0.25}>0.25x</option>
                    <option value={0.5}>0.5x</option>
                    <option value={1}>1x</option>
                    <option value={2}>2x</option>
                  </select>

                  {livePythonActive && spec.liveSessionId != null && (
                    <button
                      type="button"
                      onClick={() => {
                        stopLiveMujocoSession(spec.liveSessionId!);
                        setLivePythonActive(false);
                      }}
                      className="flex items-center gap-1 px-2 py-1 bg-[#dc2626] hover:bg-[#b91c1c] text-white cursor-pointer"
                      title="Stop live Python control loop (keeps 3D physics active)"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </button>
                  )}

                  {!livePythonActive && spec.trajectoryQpos && spec.trajectoryQpos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setReplayMode((r) => !r)}
                      className={`px-2 py-1 cursor-pointer ${
                        replayMode
                          ? 'bg-[#0f766e] text-white'
                          : 'bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1]'
                      }`}
                      title="Toggle between recorded Python rollout and live interactive physics"
                    >
                      {replayMode ? 'Rollout' : 'Live Physics'}
                    </button>
                  )}

                  {summary && summary.nu > 0 && !replayMode && !livePythonActive && (
                    <button
                      type="button"
                      onClick={() => setAutoDemo((a) => !a)}
                      className={`flex items-center gap-1 px-2 py-1 cursor-pointer ${
                        autoDemo
                          ? 'bg-[#0284c7] text-white'
                          : 'bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1]'
                      }`}
                      title="Toggle Smooth Sinusoidal Demo Motion Policy"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Demo Motion</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPullMode((p) => !p)}
                    className={`flex items-center gap-1 px-2 py-1 cursor-pointer ${
                      pullMode
                        ? 'bg-[#0284c7] text-white'
                        : 'bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1]'
                    }`}
                    title="Touch or drag any robot limb to apply live physics perturbation force (or Shift+Drag)"
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span>{pullMode ? 'Pulling On' : 'Pull'}</span>
                  </button>

                  {hasCollisionGroup && (
                    <button
                      type="button"
                      onClick={() => setShowCollisions((c) => !c)}
                      className={`flex items-center gap-1 px-2 py-1 cursor-pointer ${
                        showCollisions
                          ? 'bg-[#0284c7] text-white'
                          : 'bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1]'
                      }`}
                      title="Toggle MuJoCo Collision Geometry Overlay (Group 3)"
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Col</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setDarkStudio((d) => !d)}
                    className="flex items-center gap-1 px-2 py-1 bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1] cursor-pointer"
                    title={darkStudio ? 'Switch to Bright MuJoCo Studio' : 'Switch to Dark Lab'}
                  >
                    {darkStudio ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => setFollowRobot((f) => !f)}
                    className={`flex items-center gap-1 px-2 py-1 cursor-pointer ${
                      followRobot
                        ? 'bg-[#0284c7] text-white'
                        : 'bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1]'
                    }`}
                    title="Follow Robot Camera"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Follow</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      simStateRef.current.cameraPreset = 'iso';
                    }}
                    className="px-2 py-1 bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1] cursor-pointer"
                    title="Reset Camera View"
                  >
                    Iso
                  </button>

                  {summary && summary.keyframes.length > 0 && (
                    <select
                      value={selectedKey}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setSelectedKey(idx);
                        handleResetPhysics(idx);
                      }}
                      className="bg-[#1e293b] text-[#e2e8f0] px-1.5 py-1 text-[11px] outline-none cursor-pointer max-w-[95px]"
                      aria-label="MuJoCo Keyframe"
                    >
                      {summary.keyframes.map((k) => (
                        <option key={k.index} value={k.index}>
                          Key: {k.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {summary && summary.nu > 0 && (
                    <button
                      type="button"
                      onClick={() => setActuatorsOpen((v) => !v)}
                      className={`flex items-center gap-1 px-2 py-1 cursor-pointer ${
                        actuatorsOpen
                          ? 'bg-[#0284c7] text-white'
                          : 'bg-[#1e293b] hover:bg-[#334155] text-[#cbd5e1]'
                      }`}
                      title="Open Live Joint Actuator Sliders"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Motors ({summary.nu})</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
