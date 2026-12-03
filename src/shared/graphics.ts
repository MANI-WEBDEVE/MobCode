export interface GraphicsMeshCommand {
  kind:
    | 'cube'
    | 'sphere'
    | 'cone'
    | 'torus'
    | 'cylinder'
    | 'plane'
    | 'teapot'
    | 'triangles'
    | 'lines'
    | 'points';
  color?: [number, number, number];
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  size?: number;
  radius?: number;
  height?: number;
  tube?: number;
  wireframe?: boolean;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  vertices?: number[];
  colors?: number[];
  label?: string;
}

export interface Graphics2DCommand {
  kind: 'clear' | 'line' | 'rect' | 'fillRect' | 'circle' | 'fillCircle' | 'pixel' | 'text';
  color?: [number, number, number, number];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  w?: number;
  h?: number;
  r?: number;
  text?: string;
}

export interface GraphicsImageBuffer {
  width: number;
  height: number;
  rgbaBase64: string;
}

export interface GraphicsFrame {
  t?: number;
  objects3d?: GraphicsMeshCommand[];
  commands2d?: Graphics2DCommand[];
  image?: GraphicsImageBuffer;
}

export interface MujocoWorkspaceAsset {
  path: string;
  content: string;
}

export interface MujocoScenePayload {
  xml: string;
  entryPath?: string;
  workspaceFiles?: MujocoWorkspaceAsset[];
  initialQpos?: number[];
  initialCtrl?: number[];
  trajectoryQpos?: number[][];
  trajectoryDt?: number;
  autoDemo?: boolean;
  liveSessionId?: number;
}

export interface GraphicsScenePayload {
  mode: '3d' | '2d' | 'image' | 'mujoco';
  title?: string;
  background?: [number, number, number];
  width?: number;
  height?: number;
  fps?: number;
  camera?: {
    position: [number, number, number];
    target?: [number, number, number];
  };
  frames: GraphicsFrame[];
  mujoco?: MujocoScenePayload;
}

export interface MissingLibraryHint {
  kind: 'cpp-header' | 'python-module';
  name: string;
  suggestion: string;
  canCreateHeader?: boolean;
  canRunInMobilePy?: boolean;
}

export const CODEDESK_GFX_BEGIN = '__CODEDESK_GFX_BEGIN__';
export const CODEDESK_GFX_END = '__CODEDESK_GFX_END__';
