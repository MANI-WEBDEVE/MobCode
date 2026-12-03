import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  Download,
  Grid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import type {
  Graphics2DCommand,
  GraphicsMeshCommand,
  GraphicsScenePayload,
} from '../shared/graphics.ts';
import { MujocoViewport } from './MujocoViewport.tsx';

interface GraphicsViewportProps {
  scene: GraphicsScenePayload | null;
  plots: string[];
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    return /SwiftShader|llvmpipe|Mesa|Software|ANGLE/i.test(rendererName);
  } catch {
    return false;
  }
}

function buildObjectFromCommand(
  cmd: GraphicsMeshCommand,
  globalWireframe: boolean
): THREE.Object3D | null {
  const color = new THREE.Color(
    cmd.color?.[0] ?? 0.3,
    cmd.color?.[1] ?? 0.72,
    cmd.color?.[2] ?? 0.98
  );

  // Raw vertex buffer geometry (triangles, lines, points from glBegin/glVertex3f or glDrawArrays)
  if (cmd.kind === 'triangles' && cmd.vertices && cmd.vertices.length >= 9) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(cmd.vertices, 3));
    const hasVertexColors = cmd.colors && cmd.colors.length === cmd.vertices.length;
    if (hasVertexColors) {
      geom.setAttribute('color', new THREE.Float32BufferAttribute(cmd.colors!, 3));
    }
    geom.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: hasVertexColors ? 0xffffff : color,
      vertexColors: Boolean(hasVertexColors),
      roughness: 0.42,
      metalness: 0.12,
      side: THREE.DoubleSide,
      wireframe: globalWireframe || Boolean(cmd.wireframe),
    });
    return new THREE.Mesh(geom, mat);
  }

  if (cmd.kind === 'lines' && cmd.vertices && cmd.vertices.length >= 6) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(cmd.vertices, 3));
    const hasColors = cmd.colors && cmd.colors.length === cmd.vertices.length;
    if (hasColors) {
      geom.setAttribute('color', new THREE.Float32BufferAttribute(cmd.colors!, 3));
    }
    const mat = new THREE.LineBasicMaterial({
      color: hasColors ? 0xffffff : color,
      vertexColors: Boolean(hasColors),
    });
    return new THREE.LineSegments(geom, mat);
  }

  if (cmd.kind === 'points' && cmd.vertices && cmd.vertices.length >= 3) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(cmd.vertices, 3));
    const hasColors = cmd.colors && cmd.colors.length === cmd.vertices.length;
    if (hasColors) {
      geom.setAttribute('color', new THREE.Float32BufferAttribute(cmd.colors!, 3));
    }
    const mat = new THREE.PointsMaterial({
      size: 0.14,
      color: hasColors ? 0xffffff : color,
      vertexColors: Boolean(hasColors),
    });
    return new THREE.Points(geom, mat);
  }

  // Standard 3D solid/wireframe primitives
  let geometry: THREE.BufferGeometry;
  switch (cmd.kind) {
    case 'cube': {
      const s = cmd.size ?? 1.0;
      geometry = new THREE.BoxGeometry(s, s, s);
      break;
    }
    case 'sphere': {
      const r = cmd.radius ?? 0.5;
      geometry = new THREE.SphereGeometry(r, 24, 18);
      break;
    }
    case 'cone': {
      const r = cmd.radius ?? 0.5;
      const h = cmd.height ?? 1.0;
      geometry = new THREE.ConeGeometry(r, h, 24);
      break;
    }
    case 'cylinder': {
      const r = cmd.radius ?? 0.5;
      const h = cmd.height ?? 1.0;
      geometry = new THREE.CylinderGeometry(r, r, h, 24);
      break;
    }
    case 'torus': {
      const r = cmd.radius ?? 1.0;
      const t = cmd.tube ?? 0.16;
      geometry = new THREE.TorusGeometry(r, t, 14, 42);
      break;
    }
    case 'plane': {
      geometry = new THREE.BoxGeometry(1, 0.06, 1);
      break;
    }
    case 'teapot': {
      // Stylized torus-knot stand-in for classic GLUT teapot
      const s = (cmd.size ?? 1.0) * 0.45;
      geometry = new THREE.TorusKnotGeometry(s, s * 0.3, 64, 12);
      break;
    }
    default:
      geometry = new THREE.BoxGeometry(1, 1, 1);
  }

  const isWire = globalWireframe || Boolean(cmd.wireframe);
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: cmd.roughness ?? 0.36,
    metalness: cmd.metalness ?? 0.18,
    wireframe: isWire,
    transparent: (cmd.opacity ?? 1) < 1,
    opacity: cmd.opacity ?? 1,
  });

  const mesh = new THREE.Mesh(geometry, material);
  if (cmd.position) mesh.position.set(cmd.position[0], cmd.position[1], cmd.position[2]);
  if (cmd.rotation) mesh.rotation.set(cmd.rotation[0], cmd.rotation[1], cmd.rotation[2]);
  if (cmd.scale) mesh.scale.set(cmd.scale[0], cmd.scale[1], cmd.scale[2]);
  return mesh;
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const anyObj = obj as unknown as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (anyObj.geometry) anyObj.geometry.dispose();
    if (anyObj.material) {
      if (Array.isArray(anyObj.material)) {
        anyObj.material.forEach((m) => m.dispose());
      } else {
        anyObj.material.dispose();
      }
    }
  });
}

function ThreeDCanvas({
  sceneData,
  playing,
  wireframe,
  showGrid,
  autoOrbit,
  resetSignal,
  frameIndex,
  onFrameTick,
}: {
  sceneData: GraphicsScenePayload;
  playing: boolean;
  wireframe: boolean;
  showGrid: boolean;
  autoOrbit: boolean;
  resetSignal: number;
  frameIndex: number;
  onFrameTick: (nextIdx: number) => void;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const stateRef = useRef({
    playing,
    wireframe,
    showGrid,
    autoOrbit,
    frameIndex,
    onFrameTick,
  });
  stateRef.current = { playing, wireframe, showGrid, autoOrbit, frameIndex, onFrameTick };

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const contentGroupRef = useRef<THREE.Group | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const lastBuiltFrameRef = useRef<{ idx: number; wire: boolean }>({ idx: -1, wire: false });

  // Reset camera when requested
  useEffect(() => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const pos = sceneData.camera?.position ?? [4.2, 3.2, 5.2];
    const tgt = sceneData.camera?.target ?? [0, 0, 0];
    cam.position.set(pos[0], pos[1], pos[2]);
    ctrl.target.set(tgt[0], tgt[1], tgt[2]);
    ctrl.update();
  }, [resetSignal, sceneData]);

  // Toggle grid visibility
  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.visible = showGrid;
    }
  }, [showGrid]);

  // Main Three.js WebGL lifecycle
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglError('WebGL is unavailable on this device.');
      return;
    }

    const isSoftwareGl = detectSoftwareWebGL(renderer);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    const width = Math.max(1, mount.clientWidth);
    const height = Math.max(1, mount.clientHeight);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bg = sceneData.background ?? [0.06, 0.08, 0.13];
    scene.background = new THREE.Color(bg[0], bg[1], bg[2]);

    // Studio IBL via RoomEnvironment + warm key + cool hemisphere fill
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.75);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.8);
    keyLight.position.set(6, 10, 7);
    scene.add(keyLight);

    const grid = new THREE.GridHelper(12, 12, 0x334155, 0x1e293b);
    grid.position.y = -0.02;
    grid.visible = stateRef.current.showGrid;
    scene.add(grid);
    gridRef.current = grid;

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);
    contentGroupRef.current = contentGroup;

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.05, 500);
    const camPos = sceneData.camera?.position ?? [4.2, 3.2, 5.2];
    const camTgt = sceneData.camera?.target ?? [0, 0, 0];
    camera.position.set(camPos[0], camPos[1], camPos[2]);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(camTgt[0], camTgt[1], camTgt[2]);
    controls.update();
    controlsRef.current = controls;

    const normTransform = {
      computed: false,
      scale: 1,
      offset: new THREE.Vector3(0, 0, 0),
    };

    const rebuildFrame = (idx: number, wire: boolean) => {
      if (lastBuiltFrameRef.current.idx === idx && lastBuiltFrameRef.current.wire === wire) {
        return;
      }
      lastBuiltFrameRef.current = { idx, wire };
      while (contentGroup.children.length > 0) {
        const ch = contentGroup.children[0];
        disposeObjectTree(ch);
        contentGroup.remove(ch);
      }
      contentGroup.scale.set(1, 1, 1);
      contentGroup.position.set(0, 0, 0);

      const frame = sceneData.frames[idx % Math.max(1, sceneData.frames.length)];
      if (!frame?.objects3d) return;
      for (const cmd of frame.objects3d) {
        const obj = buildObjectFromCommand(cmd, wire);
        if (obj) contentGroup.add(obj);
      }

      if (!normTransform.computed && contentGroup.children.length > 0) {
        const box = new THREE.Box3().setFromObject(contentGroup);
        if (!box.isEmpty()) {
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);
          const maxDim = Math.max(size.x, size.y, size.z);
          if (Number.isFinite(maxDim) && (maxDim > 22 || (maxDim > 0 && maxDim < 0.2))) {
            const targetSpan = 8.0;
            normTransform.scale = targetSpan / maxDim;
            normTransform.offset.copy(center).multiplyScalar(-normTransform.scale);
          }
        }
        normTransform.computed = true;
      }

      if (normTransform.scale !== 1) {
        contentGroup.scale.setScalar(normTransform.scale);
        contentGroup.position.copy(normTransform.offset);
      }
    };

    lastBuiltFrameRef.current = { idx: -1, wire: false };
    rebuildFrame(stateRef.current.frameIndex, stateRef.current.wireframe);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    ro.observe(mount);

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastAdvanceTime = performance.now();
    const frameIntervalMs = 1000 / Math.max(1, Math.min(60, sceneData.fps ?? 24));
    let localFrameIdx = stateRef.current.frameIndex;

    const afterDraw = (cb: () => void) => {
      if (isSoftwareGl) {
        timerId = window.setTimeout(cb, 20);
      } else {
        rafId = window.requestAnimationFrame(cb);
      }
    };

    const tick = () => {
      if (disposed) return;
      const st = stateRef.current;

      if (sceneData.frames.length > 1 && st.playing) {
        const now = performance.now();
        if (now - lastAdvanceTime >= frameIntervalMs) {
          lastAdvanceTime = now;
          localFrameIdx = (localFrameIdx + 1) % sceneData.frames.length;
          st.onFrameTick(localFrameIdx);
        }
      } else {
        localFrameIdx = st.frameIndex;
      }

      rebuildFrame(localFrameIdx, st.wireframe);
      controls.autoRotate = st.autoOrbit;
      controls.autoRotateSpeed = 1.6;
      controls.update();
      renderer.render(scene, camera);

      afterDraw(tick);
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      ro.disconnect();
      controls.dispose();
      disposeObjectTree(contentGroup);
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [sceneData]);

  if (webglError) {
    return (
      <div className="flex items-center justify-center h-full p-4 text-[13px] text-[var(--vsc-error)]">
        {webglError}
      </div>
    );
  }

  return <div ref={mountRef} className="w-full h-full touch-none select-none cursor-grab active:cursor-grabbing" />;
}

function Canvas2DRenderer({
  sceneData,
  playing,
  frameIndex,
  onFrameTick,
}: {
  sceneData: GraphicsScenePayload;
  playing: boolean;
  frameIndex: number;
  onFrameTick: (idx: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!playing || sceneData.frames.length <= 1) return;
    const interval = window.setInterval(() => {
      onFrameTick((frameIndex + 1) % sceneData.frames.length);
    }, 1000 / Math.max(1, Math.min(30, sceneData.fps ?? 20)));
    return () => window.clearInterval(interval);
  }, [playing, frameIndex, sceneData.frames.length, sceneData.fps, onFrameTick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = sceneData.width ?? 640;
    const h = sceneData.height ?? 360;
    canvas.width = w;
    canvas.height = h;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    const frame = sceneData.frames[frameIndex % Math.max(1, sceneData.frames.length)];
    const cmds: Graphics2DCommand[] = frame?.commands2d ?? [];

    for (const c of cmds) {
      const [r = 255, g = 255, b = 255, a = 255] = c.color ?? [255, 255, 255, 255];
      const rgba = `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
      ctx.strokeStyle = rgba;
      ctx.fillStyle = rgba;

      if (c.kind === 'clear') {
        ctx.fillRect(0, 0, w, h);
      } else if (c.kind === 'line') {
        ctx.beginPath();
        ctx.moveTo(c.x1 ?? 0, c.y1 ?? 0);
        ctx.lineTo(c.x2 ?? 0, c.y2 ?? 0);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (c.kind === 'rect') {
        ctx.lineWidth = 1.5;
        ctx.strokeRect(c.x1 ?? 0, c.y1 ?? 0, c.w ?? 0, c.h ?? 0);
      } else if (c.kind === 'fillRect') {
        ctx.fillRect(c.x1 ?? 0, c.y1 ?? 0, c.w ?? 0, c.h ?? 0);
      } else if (c.kind === 'circle') {
        ctx.beginPath();
        ctx.arc(c.x1 ?? 0, c.y1 ?? 0, Math.max(0, c.r ?? 0), 0, Math.PI * 2);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (c.kind === 'fillCircle') {
        ctx.beginPath();
        ctx.arc(c.x1 ?? 0, c.y1 ?? 0, Math.max(0, c.r ?? 0), 0, Math.PI * 2);
        ctx.fill();
      } else if (c.kind === 'pixel') {
        ctx.fillRect(c.x1 ?? 0, c.y1 ?? 0, 2, 2);
      } else if (c.kind === 'text') {
        ctx.font = '14px monospace';
        ctx.fillText(c.text ?? '', c.x1 ?? 0, c.y1 ?? 0);
      }
    }
  }, [sceneData, frameIndex]);

  return (
    <div className="flex items-center justify-center w-full h-full bg-[#0b101b] p-2 overflow-hidden">
      <canvas
        ref={canvasRef}
        className="max-w-full max-h-full object-contain border border-[var(--vsc-border)]"
      />
    </div>
  );
}

function ImageBufferRenderer({
  sceneData,
  playing,
  frameIndex,
  onFrameTick,
}: {
  sceneData: GraphicsScenePayload;
  playing: boolean;
  frameIndex: number;
  onFrameTick: (idx: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!playing || sceneData.frames.length <= 1) return;
    const interval = window.setInterval(() => {
      onFrameTick((frameIndex + 1) % sceneData.frames.length);
    }, 1000 / Math.max(1, Math.min(20, sceneData.fps ?? 12)));
    return () => window.clearInterval(interval);
  }, [playing, frameIndex, sceneData.frames.length, sceneData.fps, onFrameTick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const frame = sceneData.frames[frameIndex % Math.max(1, sceneData.frames.length)];
    const img = frame?.image;
    if (!img || !img.rgbaBase64) return;

    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      const binary = atob(img.rgbaBase64);
      const bytes = new Uint8ClampedArray(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const imgData = new ImageData(bytes, img.width, img.height);
      ctx.putImageData(imgData, 0, 0);
    } catch {
      // ignore decode errors
    }
  }, [sceneData, frameIndex]);

  return (
    <div className="flex items-center justify-center w-full h-full bg-[#05070c] p-2 overflow-hidden">
      <canvas
        ref={canvasRef}
        className="max-w-full max-h-full object-contain border border-[var(--vsc-border)]"
        style={{ imageRendering: 'auto' }}
      />
    </div>
  );
}

export function GraphicsViewport({
  scene,
  plots,
  fullscreen = false,
  onToggleFullscreen,
}: GraphicsViewportProps) {
  const [playing, setPlaying] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [frameIndex, setFrameIndex] = useState(0);
  const [controlsOpen, setControlsOpen] = useState(false);

  // Reset frame index whenever a new scene arrives
  useEffect(() => {
    setFrameIndex(0);
    setPlaying(true);
  }, [scene]);

  if (!scene && plots.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full px-6 text-center text-[13px] text-[var(--vsc-text-muted)] space-y-2">
        <Box className="w-8 h-8 opacity-40" />
        <div className="text-[var(--vsc-text)] font-medium">3D, Robotics &amp; Graphics Viewport Ready</div>
        <p className="max-w-md text-[12px] leading-relaxed">
          Run <code className="text-[var(--vsc-accent)]">MuJoCo XML / URDF</code> robots, Python{' '}
          <code className="text-[var(--vsc-accent)]">mujoco</code> /{' '}
          <code className="text-[var(--vsc-accent)]">matplotlib</code> /{' '}
          <code className="text-[var(--vsc-accent)]">codedesk3d</code>, or C++{' '}
          <code className="text-[var(--vsc-accent)]">GL/glew.h</code> /{' '}
          <code className="text-[var(--vsc-accent)]">mujoco/mujoco.h</code> to simulate interactively here.
        </p>
      </div>
    );
  }

  // Real-time interactive Google DeepMind MuJoCo WASM Physics Simulator
  if (scene?.mode === 'mujoco' && scene.mujoco) {
    return (
      <MujocoViewport
        title={scene.title}
        spec={scene.mujoco}
        fullscreen={fullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />
    );
  }

  // Matplotlib / Plot Image Gallery view
  if (!scene && plots.length > 0) {
    return (
      <div className="flex flex-col h-full bg-[var(--vsc-bg)]">
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--vsc-border-subtle)] text-[12px] shrink-0">
          <span className="text-[var(--vsc-text-strong)] font-medium">
            Python Plot Output ({plots.length} figure{plots.length === 1 ? '' : 's'})
          </span>
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="flex items-center gap-1 px-2 py-0.5 text-[11px] bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] cursor-pointer"
            >
              {fullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              <span>{fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
            </button>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-3 grid grid-cols-1 md:grid-cols-2 gap-3 content-start">
          {plots.map((src, i) => (
            <div
              key={i}
              className="flex flex-col bg-[#0f172a] border border-[var(--vsc-border)] overflow-hidden"
            >
              <div className="flex items-center justify-between px-2.5 py-1 bg-[var(--vsc-sidebar)] border-b border-[var(--vsc-border-subtle)] text-[11px] text-[var(--vsc-text-muted)]">
                <span>Figure {i + 1}</span>
                <a
                  href={src}
                  download={`plot_${i + 1}.png`}
                  className="flex items-center gap-1 text-[var(--vsc-text)] hover:text-[var(--vsc-accent)]"
                >
                  <Download className="w-3 h-3" />
                  <span>PNG</span>
                </a>
              </div>
              <img
                src={src}
                alt={`Matplotlib Figure ${i + 1}`}
                className="w-full h-auto object-contain bg-[#111827]"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Interactive 3D WebGL or 2D Canvas view
  const totalFrames = scene?.frames.length ?? 1;

  return (
    <div className="relative flex flex-col w-full h-full bg-[#0b101b] overflow-hidden">
      {/* Slim Header Bar (no backdrop-filter over WebGL) */}
      <div className="flex items-center justify-between px-3 py-1 bg-[var(--vsc-sidebar)] border-b border-[var(--vsc-border-subtle)] text-[11px] shrink-0 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-[var(--vsc-text-strong)] truncate">
            {scene?.title || (scene?.mode === '2d' ? '2D Graphics Canvas' : '3D WebGL Viewport')}
          </span>
          {totalFrames > 1 && (
            <span className="font-code text-[var(--vsc-text-muted)] tabular-nums shrink-0">
              Frame {frameIndex + 1}/{totalFrames}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {totalFrames > 1 && (
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="flex items-center gap-1 px-2 py-0.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] cursor-pointer"
              title={playing ? 'Pause animation' : 'Play animation'}
            >
              {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span className="hidden sm:inline">{playing ? 'Pause' : 'Play'}</span>
            </button>
          )}

          {scene?.mode === '3d' && (
            <button
              type="button"
              onClick={() => setControlsOpen((v) => !v)}
              className={`flex items-center gap-1 px-2 py-0.5 cursor-pointer ${
                controlsOpen
                  ? 'bg-[var(--vsc-accent)] text-white'
                  : 'bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)]'
              }`}
              title="3D Viewport Controls"
            >
              <Sliders className="w-3 h-3" />
              <span className="hidden sm:inline">Controls</span>
            </button>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="flex items-center gap-1 px-2 py-0.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] cursor-pointer"
              title={fullscreen ? 'Exit Fullscreen' : 'Fullscreen 3D View'}
            >
              {fullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
          )}
        </div>
      </div>

      {/* Collapsible 3D Control Strip (touch-friendly, opaque VS Code surface) */}
      {scene?.mode === '3d' && controlsOpen && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 bg-[var(--vsc-bg)] border-b border-[var(--vsc-border-subtle)] text-[11px] shrink-0">
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            className={`px-2 py-1 cursor-pointer ${
              wireframe
                ? 'bg-[var(--vsc-accent)] text-white'
                : 'bg-[var(--vsc-btn-sec)] text-[var(--vsc-text)]'
            }`}
          >
            Wireframe
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`flex items-center gap-1 px-2 py-1 cursor-pointer ${
              showGrid
                ? 'bg-[var(--vsc-accent)] text-white'
                : 'bg-[var(--vsc-btn-sec)] text-[var(--vsc-text)]'
            }`}
          >
            <Grid className="w-3 h-3" />
            <span>Grid</span>
          </button>
          <button
            type="button"
            onClick={() => setAutoOrbit((a) => !a)}
            className={`px-2 py-1 cursor-pointer ${
              autoOrbit
                ? 'bg-[var(--vsc-accent)] text-white'
                : 'bg-[var(--vsc-btn-sec)] text-[var(--vsc-text)]'
            }`}
          >
            Auto-Orbit
          </button>
          <button
            type="button"
            onClick={() => setResetSignal((n) => n + 1)}
            className="flex items-center gap-1 px-2 py-1 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Camera</span>
          </button>
          {totalFrames > 1 && (
            <label className="flex items-center gap-2 ml-auto text-[var(--vsc-text-muted)]">
              <span>Timeline</span>
              <input
                type="range"
                min={0}
                max={totalFrames - 1}
                value={frameIndex}
                onChange={(e) => {
                  setPlaying(false);
                  setFrameIndex(Number(e.target.value));
                }}
                className="w-28 accent-[var(--vsc-accent)]"
              />
            </label>
          )}
        </div>
      )}

      {/* Viewport Surface */}
      <div className="flex-1 min-h-0 relative">
        {scene?.mode === 'image' ? (
          <ImageBufferRenderer
            sceneData={scene}
            playing={playing}
            frameIndex={frameIndex}
            onFrameTick={setFrameIndex}
          />
        ) : scene?.mode === '2d' ? (
          <Canvas2DRenderer
            sceneData={scene}
            playing={playing}
            frameIndex={frameIndex}
            onFrameTick={setFrameIndex}
          />
        ) : (
          scene && (
            <ThreeDCanvas
              sceneData={scene}
              playing={playing}
              wireframe={wireframe}
              showGrid={showGrid}
              autoOrbit={autoOrbit}
              resetSignal={resetSignal}
              frameIndex={frameIndex}
              onFrameTick={setFrameIndex}
            />
          )
        )}

        {scene?.mode === '3d' && (
          <div className="pointer-events-none absolute bottom-2 left-2 px-2 py-0.5 bg-[#0f172a]/90 border border-white/10 text-[10px] text-[#cbd5e1]">
            Drag to orbit · Pinch/scroll to zoom
          </div>
        )}
      </div>
    </div>
  );
}
