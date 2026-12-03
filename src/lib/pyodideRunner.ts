import {
  CODEDESK_GFX_BEGIN,
  CODEDESK_GFX_END,
  type GraphicsScenePayload,
} from '../shared/graphics.ts';
import type { CompilerDiagnostic, ExecutionResult } from '../types/ide.ts';
import {
  PYTHON_MUJOCO_SHIM,
  prepareMujocoBridgeForPyodide,
  type LiveBridgeCallbacks,
} from './pyodideMujocoBridge.ts';

declare global {
  interface Window {
    loadPyodide?: (options: { indexURL: string }) => Promise<PyodideInterface>;
  }
}

interface PyodideFS {
  mkdirTree: (path: string) => void;
  writeFile: (path: string, data: string, opts?: { encoding: string }) => void;
}

interface PyodideInterface {
  FS: PyodideFS;
  loadPackage: (packages: string | string[]) => Promise<void>;
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    get: (name: string) => unknown;
    set: (name: string, value: unknown) => void;
  };
}

const PYODIDE_VERSION = '0.27.4';
const PYODIDE_CDN = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

const SCIENTIFIC_IMPORTS: Record<string, string[]> = {
  numpy: ['numpy'],
  np: ['numpy'],
  scipy: ['scipy'],
  pandas: ['pandas'],
  pd: ['pandas'],
  matplotlib: ['matplotlib'],
  plt: ['matplotlib'],
  sklearn: ['scikit-learn'],
  sympy: ['sympy'],
  PIL: ['pillow'],
  networkx: ['networkx'],
  torch: ['numpy'],
  transformers: ['numpy'],
  codedesk3d: ['numpy'],
  mujoco: ['numpy'],
  robot_descriptions: ['numpy'],
  gymnasium: ['numpy'],
  gym: ['numpy'],
};

const MOBILE_PYTHON_TRIGGERS = new Set(Object.keys(SCIENTIFIC_IMPORTS));

export function detectImportedPythonModules(code: string): string[] {
  const found = new Set<string>();
  const importRegex = /^\s*(?:from\s+([a-zA-Z_][\w]*)|import\s+([^\n#]+))/gm;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(code)) !== null) {
    if (match[1]) {
      found.add(match[1]);
    } else if (match[2]) {
      const parts = match[2].split(',');
      for (const part of parts) {
        const root = part.trim().split(/\s+as\s+/)[0]?.split('.')[0]?.trim();
        if (root) found.add(root);
      }
    }
  }
  return Array.from(found);
}

export function shouldUseMobileScientificPython(code: string): boolean {
  const modules = detectImportedPythonModules(code);
  return modules.some((m) => MOBILE_PYTHON_TRIGGERS.has(m));
}

// Built-in PyTorch-compatible autograd & neural network module backed by real NumPy
// plus codedesk3d 3D simulation library + matplotlib PNG capture hook
const PYTHON_BOOTSTRAP_SHIMS = `
import sys, types, json, math, io, base64

# ── 1. codedesk3d: Interactive Mobile 3D Simulation Bridge ──
def _install_codedesk3d():
    mod = types.ModuleType("codedesk3d")

    class Scene3D:
        def __init__(self, title="Python 3D Simulation", fps=24):
            self.title = str(title)
            self.fps = int(fps) if fps > 0 else 24
            self.background = [0.06, 0.08, 0.13]
            self.camera = None
            self._current = []
            self._frames = []

        def set_background(self, r, g, b):
            self.background = [float(r), float(g), float(b)]

        def set_camera(self, position=(4.5, 3.8, 5.5), target=(0.0, 0.0, 0.0)):
            self.camera = {
                "position": [float(position[0]), float(position[1]), float(position[2])],
                "target": [float(target[0]), float(target[1]), float(target[2])],
            }

        def _push(self, obj):
            if len(self._current) < 600:
                self._current.append(obj)

        def add_cube(self, position=(0,0,0), size=1.0, color=(0.25,0.75,0.98), rotation=(0,0,0), wireframe=False):
            self._push({
                "kind": "cube",
                "position": [float(x) for x in position],
                "rotation": [float(x) for x in rotation],
                "scale": [1, 1, 1],
                "size": float(size),
                "color": [float(c) for c in color],
                "wireframe": bool(wireframe),
            })

        def add_sphere(self, position=(0,0,0), radius=0.5, color=(0.95,0.45,0.35), wireframe=False):
            self._push({
                "kind": "sphere",
                "position": [float(x) for x in position],
                "rotation": [0, 0, 0],
                "scale": [1, 1, 1],
                "radius": float(radius),
                "color": [float(c) for c in color],
                "wireframe": bool(wireframe),
            })

        def add_cone(self, position=(0,0,0), radius=0.5, height=1.2, color=(0.35,0.9,0.55)):
            self._push({
                "kind": "cone",
                "position": [float(x) for x in position],
                "rotation": [0, 0, 0],
                "scale": [1, 1, 1],
                "radius": float(radius),
                "height": float(height),
                "color": [float(c) for c in color],
            })

        def add_torus(self, position=(0,0,0), radius=1.2, tube=0.2, color=(0.95,0.8,0.25), rotation=(0,0,0)):
            self._push({
                "kind": "torus",
                "position": [float(x) for x in position],
                "rotation": [float(x) for x in rotation],
                "scale": [1, 1, 1],
                "radius": float(radius),
                "tube": float(tube),
                "color": [float(c) for c in color],
            })

        def add_points(self, points, colors=None):
            verts = []
            cols = []
            for idx, p in enumerate(points):
                verts.extend([float(p[0]), float(p[1]), float(p[2])])
                if colors is not None:
                    c = colors[idx]
                    cols.extend([float(c[0]), float(c[1]), float(c[2])])
                else:
                    cols.extend([0.3, 0.8, 1.0])
            self._push({"kind": "points", "vertices": verts, "colors": cols})

        def next_frame(self):
            if len(self._frames) < 72 and self._current:
                self._frames.append({"objects3d": self._current})
                self._current = []

        def render(self):
            if self._current:
                self.next_frame()
            if not self._frames:
                return
            payload = {
                "mode": "3d",
                "title": self.title,
                "fps": self.fps,
                "background": self.background,
                "frames": self._frames,
            }
            if self.camera:
                payload["camera"] = self.camera
            print("\\n${CODEDESK_GFX_BEGIN}\\n" + json.dumps(payload) + "\\n${CODEDESK_GFX_END}\\n")

    mod.Scene3D = Scene3D
    sys.modules["codedesk3d"] = mod

_install_codedesk3d()

# ── 2. PyTorch-Compatible Autograd & Deep Learning Engine (NumPy-backed) ──
def _install_torch_compat():
    if "torch" in sys.modules:
        return
    import numpy as np

    torch_mod = types.ModuleType("torch")
    nn_mod = types.ModuleType("torch.nn")
    F_mod = types.ModuleType("torch.nn.functional")
    optim_mod = types.ModuleType("torch.optim")
    utils_mod = types.ModuleType("torch.utils")
    data_mod = types.ModuleType("torch.utils.data")
    cuda_mod = types.ModuleType("torch.cuda")

    _grad_enabled = [True]

    class no_grad:
        def __enter__(self):
            self._prev = _grad_enabled[0]
            _grad_enabled[0] = False
        def __exit__(self, *args):
            _grad_enabled[0] = self._prev

    def _unbroadcast(grad, shape):
        g = np.asarray(grad, dtype=np.float64)
        if g.shape == shape:
            return g
        while g.ndim > len(shape):
            g = g.sum(axis=0)
        for axis, dim in enumerate(shape):
            if dim == 1 and g.shape[axis] != 1:
                g = g.sum(axis=axis, keepdims=True)
        return g.reshape(shape)

    def _ensure_tensor(val):
        return val if isinstance(val, Tensor) else Tensor(val, requires_grad=False)

    class Tensor:
        def __init__(self, data, requires_grad=False, _children=(), _op="", dtype=None):
            arr = data.data if isinstance(data, Tensor) else data
            self.data = np.array(arr, dtype=np.float64 if dtype is None else dtype)
            self.requires_grad = bool(requires_grad) and _grad_enabled[0]
            self.grad = None
            self._backward = lambda: None
            self._prev = set(_children)
            self._op = _op

        @property
        def shape(self):
            return self.data.shape

        @property
        def ndim(self):
            return self.data.ndim

        @property
        def T(self):
            out = Tensor(self.data.T, requires_grad=self.requires_grad, _children=(self,), _op="T")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad.T)
            out._backward = _bw
            return out

        def size(self, dim=None):
            return self.data.shape if dim is None else self.data.shape[dim]

        def numel(self):
            return int(self.data.size)

        def item(self):
            return float(self.data.reshape(-1)[0])

        def tolist(self):
            return self.data.tolist()

        def numpy(self):
            return self.data.copy()

        def detach(self):
            return Tensor(self.data.copy(), requires_grad=False)

        def clone(self):
            return Tensor(self.data.copy(), requires_grad=self.requires_grad)

        def to(self, *args, **kwargs):
            return self

        def float(self):
            return Tensor(self.data.astype(np.float64), requires_grad=self.requires_grad)

        def long(self):
            return Tensor(self.data.astype(np.int64), requires_grad=False, dtype=np.int64)

        def zero_grad(self):
            self.grad = None

        def _accum_grad(self, g):
            g = _unbroadcast(g, self.data.shape)
            if self.grad is None:
                self.grad = g
            else:
                self.grad = self.grad + g

        def reshape(self, *shape):
            if len(shape) == 1 and isinstance(shape[0], (tuple, list)):
                shape = tuple(shape[0])
            out = Tensor(self.data.reshape(shape), requires_grad=self.requires_grad, _children=(self,), _op="reshape")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad.reshape(self.data.shape))
            out._backward = _bw
            return out

        view = reshape

        def transpose(self, dim0, dim1):
            out = Tensor(np.swapaxes(self.data, dim0, dim1), requires_grad=self.requires_grad, _children=(self,), _op="transpose")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(np.swapaxes(out.grad, dim0, dim1))
            out._backward = _bw
            return out

        def permute(self, *dims):
            if len(dims) == 1 and isinstance(dims[0], (tuple, list)):
                dims = tuple(dims[0])
            inv = np.argsort(dims)
            out = Tensor(np.transpose(self.data, dims), requires_grad=self.requires_grad, _children=(self,), _op="permute")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(np.transpose(out.grad, inv))
            out._backward = _bw
            return out

        def unsqueeze(self, dim):
            out = Tensor(np.expand_dims(self.data, axis=dim), requires_grad=self.requires_grad, _children=(self,), _op="unsqueeze")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(np.squeeze(out.grad, axis=dim))
            out._backward = _bw
            return out

        def squeeze(self, dim=None):
            out = Tensor(np.squeeze(self.data, axis=dim), requires_grad=self.requires_grad, _children=(self,), _op="squeeze")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad.reshape(self.data.shape))
            out._backward = _bw
            return out

        def masked_fill(self, mask, value):
            m = mask.data if isinstance(mask, Tensor) else np.asarray(mask)
            m_bool = m.astype(bool)
            filled = np.where(m_bool, float(value), self.data)
            out = Tensor(filled, requires_grad=self.requires_grad, _children=(self,), _op="masked_fill")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(np.where(m_bool, 0.0, out.grad))
            out._backward = _bw
            return out

        def __add__(self, other):
            other = _ensure_tensor(other)
            out = Tensor(self.data + other.data, requires_grad=self.requires_grad or other.requires_grad, _children=(self, other), _op="+")
            def _bw():
                if out.grad is None: return
                if self.requires_grad: self._accum_grad(out.grad)
                if other.requires_grad: other._accum_grad(out.grad)
            out._backward = _bw
            return out
        __radd__ = __add__

        def __neg__(self):
            return self * -1.0

        def __sub__(self, other):
            return self + (-_ensure_tensor(other))

        def __rsub__(self, other):
            return _ensure_tensor(other) + (-self)

        def __mul__(self, other):
            other = _ensure_tensor(other)
            out = Tensor(self.data * other.data, requires_grad=self.requires_grad or other.requires_grad, _children=(self, other), _op="*")
            def _bw():
                if out.grad is None: return
                if self.requires_grad: self._accum_grad(out.grad * other.data)
                if other.requires_grad: other._accum_grad(out.grad * self.data)
            out._backward = _bw
            return out
        __rmul__ = __mul__

        def __truediv__(self, other):
            other = _ensure_tensor(other)
            out = Tensor(self.data / other.data, requires_grad=self.requires_grad or other.requires_grad, _children=(self, other), _op="/")
            def _bw():
                if out.grad is None: return
                if self.requires_grad: self._accum_grad(out.grad / other.data)
                if other.requires_grad: other._accum_grad(-out.grad * self.data / (other.data ** 2))
            out._backward = _bw
            return out

        def __rtruediv__(self, other):
            return _ensure_tensor(other) / self

        def __pow__(self, p):
            out = Tensor(self.data ** p, requires_grad=self.requires_grad, _children=(self,), _op="**")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad * (p * (self.data ** (p - 1))))
            out._backward = _bw
            return out

        def __matmul__(self, other):
            other = _ensure_tensor(other)
            out = Tensor(self.data @ other.data, requires_grad=self.requires_grad or other.requires_grad, _children=(self, other), _op="@")
            def _bw():
                if out.grad is None: return
                if self.requires_grad: self._accum_grad(out.grad @ np.swapaxes(other.data, -1, -2))
                if other.requires_grad: other._accum_grad(np.swapaxes(self.data, -1, -2) @ out.grad)
            out._backward = _bw
            return out

        def __eq__(self, other):
            o = other.data if isinstance(other, Tensor) else other
            return Tensor((self.data == o).astype(np.float64), requires_grad=False)

        def __lt__(self, other):
            o = other.data if isinstance(other, Tensor) else other
            return Tensor((self.data < o).astype(np.float64), requires_grad=False)

        def __gt__(self, other):
            o = other.data if isinstance(other, Tensor) else other
            return Tensor((self.data > o).astype(np.float64), requires_grad=False)

        def sum(self, dim=None, keepdim=False):
            out = Tensor(self.data.sum(axis=dim, keepdims=keepdim), requires_grad=self.requires_grad, _children=(self,), _op="sum")
            def _bw():
                if not self.requires_grad or out.grad is None: return
                g = out.grad
                if dim is not None and not keepdim:
                    g = np.expand_dims(g, axis=dim)
                self._accum_grad(np.broadcast_to(g, self.data.shape))
            out._backward = _bw
            return out

        def mean(self, dim=None, keepdim=False):
            count = self.data.size if dim is None else self.data.shape[dim]
            return self.sum(dim=dim, keepdim=keepdim) / float(count)

        def var(self, dim=None, keepdim=False, unbiased=False):
            m = self.mean(dim=dim, keepdim=True)
            diff = self - m
            denom = (self.data.size if dim is None else self.data.shape[dim]) - (1 if unbiased else 0)
            return (diff * diff).sum(dim=dim, keepdim=keepdim) / float(max(1, denom))

        def std(self, dim=None, keepdim=False, unbiased=False):
            return (self.var(dim=dim, keepdim=keepdim, unbiased=unbiased) + 1e-12).sqrt()

        def sqrt(self):
            safe = np.clip(self.data, 1e-12, None)
            s = np.sqrt(safe)
            out = Tensor(s, requires_grad=self.requires_grad, _children=(self,), _op="sqrt")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad / (2.0 * s))
            out._backward = _bw
            return out

        def max(self, dim=None, keepdim=False):
            if dim is None:
                return Tensor(np.max(self.data), requires_grad=False)
            vals = Tensor(np.max(self.data, axis=dim, keepdims=keepdim), requires_grad=False)
            idx = Tensor(np.argmax(self.data, axis=dim), requires_grad=False, dtype=np.int64)
            return vals, idx

        def min(self, dim=None, keepdim=False):
            if dim is None:
                return Tensor(np.min(self.data), requires_grad=False)
            vals = Tensor(np.min(self.data, axis=dim, keepdims=keepdim), requires_grad=False)
            idx = Tensor(np.argmin(self.data, axis=dim), requires_grad=False, dtype=np.int64)
            return vals, idx

        def clamp(self, min=None, max=None):
            lo = -np.inf if min is None else float(min)
            hi = np.inf if max is None else float(max)
            clipped = np.clip(self.data, lo, hi)
            out = Tensor(clipped, requires_grad=self.requires_grad, _children=(self,), _op="clamp")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    mask = ((self.data >= lo) & (self.data <= hi)).astype(np.float64)
                    self._accum_grad(out.grad * mask)
            out._backward = _bw
            return out

        def relu(self):
            out = Tensor(np.maximum(0.0, self.data), requires_grad=self.requires_grad, _children=(self,), _op="relu")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad * (self.data > 0).astype(np.float64))
            out._backward = _bw
            return out

        def sigmoid(self):
            s = 1.0 / (1.0 + np.exp(-np.clip(self.data, -40.0, 40.0)))
            out = Tensor(s, requires_grad=self.requires_grad, _children=(self,), _op="sigmoid")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad * s * (1.0 - s))
            out._backward = _bw
            return out

        def tanh(self):
            t = np.tanh(self.data)
            out = Tensor(t, requires_grad=self.requires_grad, _children=(self,), _op="tanh")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad * (1.0 - t * t))
            out._backward = _bw
            return out

        def gelu(self):
            c = math.sqrt(2.0 / math.pi)
            inner = c * (self + 0.044715 * (self ** 3))
            return 0.5 * self * (1.0 + inner.tanh())

        def silu(self):
            return self * self.sigmoid()

        def exp(self):
            e = np.exp(np.clip(self.data, -40.0, 40.0))
            out = Tensor(e, requires_grad=self.requires_grad, _children=(self,), _op="exp")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad * e)
            out._backward = _bw
            return out

        def log(self):
            safe = np.clip(self.data, 1e-12, None)
            out = Tensor(np.log(safe), requires_grad=self.requires_grad, _children=(self,), _op="log")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    self._accum_grad(out.grad / safe)
            out._backward = _bw
            return out

        def softmax(self, dim=-1):
            shifted = self.data - np.max(self.data, axis=dim, keepdims=True)
            ex = np.exp(shifted)
            sm = ex / np.sum(ex, axis=dim, keepdims=True)
            out = Tensor(sm, requires_grad=self.requires_grad, _children=(self,), _op="softmax")
            def _bw():
                if self.requires_grad and out.grad is not None:
                    dot = np.sum(out.grad * sm, axis=dim, keepdims=True)
                    self._accum_grad(sm * (out.grad - dot))
            out._backward = _bw
            return out

        def backward(self, grad=None):
            topo = []
            visited = set()
            def build(v):
                if id(v) not in visited:
                    visited.add(id(v))
                    for ch in v._prev:
                        build(ch)
                    topo.append(v)
            build(self)
            self.grad = np.ones_like(self.data, dtype=np.float64) if grad is None else np.asarray(grad, dtype=np.float64)
            for node in reversed(topo):
                node._backward()

        def __getitem__(self, idx):
            return Tensor(self.data[idx], requires_grad=False)

        def __len__(self):
            return len(self.data)

        def __repr__(self):
            return f"tensor({np.array2string(self.data, precision=4)})"

    def _shape_arg(shape):
        return shape[0] if len(shape) == 1 and isinstance(shape[0], (tuple, list)) else shape

    # torch top-level helpers
    torch_mod.Tensor = Tensor
    torch_mod.tensor = lambda data, requires_grad=False, dtype=None: Tensor(data, requires_grad=requires_grad, dtype=dtype)
    torch_mod.zeros = lambda *shape, requires_grad=False, dtype=None: Tensor(np.zeros(_shape_arg(shape)), requires_grad=requires_grad, dtype=dtype)
    torch_mod.ones = lambda *shape, requires_grad=False, dtype=None: Tensor(np.ones(_shape_arg(shape)), requires_grad=requires_grad, dtype=dtype)
    torch_mod.zeros_like = lambda t, requires_grad=False: Tensor(np.zeros_like(_ensure_tensor(t).data), requires_grad=requires_grad)
    torch_mod.ones_like = lambda t, requires_grad=False: Tensor(np.ones_like(_ensure_tensor(t).data), requires_grad=requires_grad)
    torch_mod.full = lambda shape, fill_value, requires_grad=False: Tensor(np.full(shape, fill_value, dtype=np.float64), requires_grad=requires_grad)
    torch_mod.randn = lambda *shape, requires_grad=False: Tensor(np.random.randn(*_shape_arg(shape)), requires_grad=requires_grad)
    torch_mod.rand = lambda *shape, requires_grad=False: Tensor(np.random.rand(*_shape_arg(shape)), requires_grad=requires_grad)
    torch_mod.randint = lambda low, high=None, size=(1,): Tensor(np.random.randint(0 if high is None else low, low if high is None else high, size=size), dtype=np.int64)
    torch_mod.arange = lambda *args: Tensor(np.arange(*args, dtype=np.float64))
    torch_mod.linspace = lambda start, end, steps: Tensor(np.linspace(start, end, steps))
    torch_mod.eye = lambda n: Tensor(np.eye(n))
    torch_mod.tril = lambda t, diagonal=0: Tensor(np.tril(_ensure_tensor(t).data, k=diagonal))
    torch_mod.triu = lambda t, diagonal=0: Tensor(np.triu(_ensure_tensor(t).data, k=diagonal))
    torch_mod.where = lambda cond, x, y: Tensor(np.where(_ensure_tensor(cond).data.astype(bool), _ensure_tensor(x).data, _ensure_tensor(y).data))
    torch_mod.matmul = lambda a, b: _ensure_tensor(a) @ _ensure_tensor(b)
    torch_mod.transpose = lambda t, d0, d1: _ensure_tensor(t).transpose(d0, d1)
    torch_mod.sigmoid = lambda x: _ensure_tensor(x).sigmoid()
    torch_mod.relu = lambda x: _ensure_tensor(x).relu()
    torch_mod.tanh = lambda x: _ensure_tensor(x).tanh()
    torch_mod.exp = lambda x: _ensure_tensor(x).exp()
    torch_mod.log = lambda x: _ensure_tensor(x).log()
    torch_mod.sqrt = lambda x: _ensure_tensor(x).sqrt()
    torch_mod.sin = lambda x: Tensor(np.sin(_ensure_tensor(x).data))
    torch_mod.cos = lambda x: Tensor(np.cos(_ensure_tensor(x).data))
    torch_mod.abs = lambda x: Tensor(np.abs(_ensure_tensor(x).data))
    torch_mod.mean = lambda x, dim=None, keepdim=False: _ensure_tensor(x).mean(dim=dim, keepdim=keepdim)
    torch_mod.sum = lambda x, dim=None, keepdim=False: _ensure_tensor(x).sum(dim=dim, keepdim=keepdim)
    torch_mod.std = lambda x, dim=None, keepdim=False: _ensure_tensor(x).std(dim=dim, keepdim=keepdim)
    torch_mod.var = lambda x, dim=None, keepdim=False: _ensure_tensor(x).var(dim=dim, keepdim=keepdim)
    torch_mod.max = lambda x, dim=None, keepdim=False: _ensure_tensor(x).max(dim=dim, keepdim=keepdim)
    torch_mod.min = lambda x, dim=None, keepdim=False: _ensure_tensor(x).min(dim=dim, keepdim=keepdim)
    torch_mod.clamp = lambda x, min=None, max=None: _ensure_tensor(x).clamp(min=min, max=max)
    torch_mod.softmax = lambda x, dim=-1: _ensure_tensor(x).softmax(dim=dim)
    torch_mod.argmax = lambda x, dim=None: Tensor(np.argmax(_ensure_tensor(x).data, axis=dim), dtype=np.int64)
    torch_mod.cat = lambda tensors, dim=0: Tensor(np.concatenate([_ensure_tensor(t).data for t in tensors], axis=dim))
    torch_mod.stack = lambda tensors, dim=0: Tensor(np.stack([_ensure_tensor(t).data for t in tensors], axis=dim))
    torch_mod.einsum = lambda eq, *ops: Tensor(np.einsum(eq, *[_ensure_tensor(o).data for o in ops]))
    torch_mod.manual_seed = lambda seed: np.random.seed(int(seed))
    torch_mod.no_grad = no_grad
    torch_mod.device = lambda name="cpu": str(name)
    torch_mod.float32 = np.float64
    torch_mod.float64 = np.float64
    torch_mod.int64 = np.int64
    torch_mod.long = np.int64
    torch_mod.bool = np.bool_
    torch_mod.__version__ = "2.x-codedesk-mobile-autograd"

    cuda_mod.is_available = lambda: False
    cuda_mod.device_count = lambda: 0
    torch_mod.cuda = cuda_mod

    # torch.nn
    class Parameter(Tensor):
        def __init__(self, data, requires_grad=True):
            super().__init__(data, requires_grad=requires_grad)

    class Module:
        def __init__(self):
            self.training = True
        def __call__(self, *args, **kwargs):
            return self.forward(*args, **kwargs)
        def train(self, mode=True):
            self.training = mode
            for v in self.__dict__.values():
                if isinstance(v, Module):
                    v.train(mode)
            return self
        def eval(self):
            return self.train(False)
        def to(self, *args, **kwargs):
            return self
        def parameters(self):
            params = []
            seen = set()
            def collect(obj):
                if isinstance(obj, Parameter):
                    if id(obj) not in seen:
                        seen.add(id(obj))
                        params.append(obj)
                elif isinstance(obj, Module):
                    for v in obj.__dict__.values():
                        collect(v)
                elif isinstance(obj, (list, tuple)):
                    for item in obj:
                        collect(item)
                elif isinstance(obj, dict):
                    for item in obj.values():
                        collect(item)
            collect(self)
            return params
        def zero_grad(self):
            for p in self.parameters():
                p.zero_grad()

    class Linear(Module):
        def __init__(self, in_features, out_features, bias=True):
            super().__init__()
            limit = math.sqrt(2.0 / max(1, in_features))
            self.weight = Parameter(np.random.randn(in_features, out_features) * limit)
            self.bias = Parameter(np.zeros((1, out_features))) if bias else None
        def forward(self, x):
            x = _ensure_tensor(x)
            out = x @ self.weight
            if self.bias is not None:
                out = out + self.bias
            return out

    class ReLU(Module):
        def forward(self, x): return _ensure_tensor(x).relu()

    class LeakyReLU(Module):
        def __init__(self, negative_slope=0.01):
            super().__init__()
            self.slope = negative_slope
        def forward(self, x):
            x = _ensure_tensor(x)
            return x.relu() - ((-x).relu() * self.slope)

    class Sigmoid(Module):
        def forward(self, x): return _ensure_tensor(x).sigmoid()

    class Tanh(Module):
        def forward(self, x): return _ensure_tensor(x).tanh()

    class Softmax(Module):
        def __init__(self, dim=-1):
            super().__init__()
            self.dim = dim
        def forward(self, x): return _ensure_tensor(x).softmax(dim=self.dim)

    class Dropout(Module):
        def __init__(self, p=0.5):
            super().__init__()
            self.p = float(p)
        def forward(self, x):
            x = _ensure_tensor(x)
            if not self.training or self.p <= 0.0:
                return x
            mask = (np.random.rand(*x.shape) > self.p).astype(np.float64) / (1.0 - self.p)
            return x * Tensor(mask)

    class Sequential(Module):
        def __init__(self, *layers):
            super().__init__()
            self.layers = list(layers)
        def forward(self, x):
            for layer in self.layers:
                x = layer(x)
            return x

    class MSELoss(Module):
        def forward(self, pred, target):
            diff = _ensure_tensor(pred) - _ensure_tensor(target)
            return (diff * diff).mean()

    class L1Loss(Module):
        def forward(self, pred, target):
            diff = _ensure_tensor(pred) - _ensure_tensor(target)
            return ((diff * diff + 1e-12) ** 0.5).mean()

    class BCELoss(Module):
        def forward(self, pred, target):
            p = _ensure_tensor(pred)
            t = _ensure_tensor(target)
            return -(t * (p + 1e-7).log() + (1.0 - t) * (1.0 - p + 1e-7).log()).mean()

    class CrossEntropyLoss(Module):
        def forward(self, logits, target):
            logits = _ensure_tensor(logits)
            t = _ensure_tensor(target).data.astype(np.int64).reshape(-1)
            probs = logits.softmax(dim=-1)
            n = logits.shape[0]
            one_hot = np.zeros_like(logits.data)
            one_hot[np.arange(n), t] = 1.0
            return -(Tensor(one_hot) * (probs + 1e-9).log()).sum() / float(n)

    class GELU(Module):
        def forward(self, x): return _ensure_tensor(x).gelu()

    class SiLU(Module):
        def forward(self, x): return _ensure_tensor(x).silu()

    class Flatten(Module):
        def __init__(self, start_dim=1):
            super().__init__()
            self.start_dim = start_dim
        def forward(self, x):
            x = _ensure_tensor(x)
            new_shape = x.shape[:self.start_dim] + (-1,)
            return x.reshape(*new_shape)

    class ModuleList(Module):
        def __init__(self, modules=None):
            super().__init__()
            self._modules_list = list(modules) if modules else []
        def append(self, m):
            self._modules_list.append(m)
            return self
        def __iter__(self):
            return iter(self._modules_list)
        def __len__(self):
            return len(self._modules_list)
        def __getitem__(self, idx):
            return self._modules_list[idx]

    class Embedding(Module):
        def __init__(self, num_embeddings, embedding_dim):
            super().__init__()
            self.num_embeddings = int(num_embeddings)
            self.embedding_dim = int(embedding_dim)
            self.weight = Parameter(np.random.randn(self.num_embeddings, self.embedding_dim) * 0.08)
        def forward(self, indices):
            idx_arr = np.asarray(indices.data if isinstance(indices, Tensor) else indices, dtype=np.int64)
            idx_clipped = np.clip(idx_arr, 0, self.num_embeddings - 1)
            out_data = self.weight.data[idx_clipped]
            out = Tensor(out_data, requires_grad=self.weight.requires_grad, _children=(self.weight,), _op="embedding")
            def _bw():
                if self.weight.requires_grad and out.grad is not None:
                    g = np.zeros_like(self.weight.data)
                    np.add.at(g, idx_clipped, out.grad)
                    self.weight._accum_grad(g)
            out._backward = _bw
            return out

    class LayerNorm(Module):
        def __init__(self, normalized_shape, eps=1e-5):
            super().__init__()
            dim = normalized_shape[-1] if isinstance(normalized_shape, (tuple, list)) else int(normalized_shape)
            self.eps = float(eps)
            self.weight = Parameter(np.ones((dim,)))
            self.bias = Parameter(np.zeros((dim,)))
        def forward(self, x):
            x = _ensure_tensor(x)
            mean = x.mean(dim=-1, keepdim=True)
            var = ((x - mean) ** 2).mean(dim=-1, keepdim=True)
            norm = (x - mean) / (var + self.eps).sqrt()
            return norm * self.weight + self.bias

    def _scaled_dot_product_attention(q, k, v, attn_mask=None):
        q, k, v = _ensure_tensor(q), _ensure_tensor(k), _ensure_tensor(v)
        d_k = max(1, q.shape[-1])
        scores = (q @ k.transpose(-2, -1)) / math.sqrt(float(d_k))
        if attn_mask is not None:
            scores = scores + _ensure_tensor(attn_mask)
        weights = scores.softmax(dim=-1)
        return weights @ v, weights

    class MultiheadAttention(Module):
        def __init__(self, embed_dim, num_heads, dropout=0.0, batch_first=True):
            super().__init__()
            self.embed_dim = int(embed_dim)
            self.num_heads = max(1, int(num_heads))
            self.head_dim = max(1, self.embed_dim // self.num_heads)
            self.batch_first = bool(batch_first)
            self.q_proj = Linear(self.embed_dim, self.embed_dim)
            self.k_proj = Linear(self.embed_dim, self.embed_dim)
            self.v_proj = Linear(self.embed_dim, self.embed_dim)
            self.out_proj = Linear(self.embed_dim, self.embed_dim)
        def forward(self, query, key=None, value=None, attn_mask=None, need_weights=True):
            if key is None: key = query
            if value is None: value = key
            q, k, v = _ensure_tensor(query), _ensure_tensor(key), _ensure_tensor(value)
            unbatched = q.ndim == 2
            if unbatched:
                q, k, v = q.unsqueeze(0), k.unsqueeze(0), v.unsqueeze(0)
            if not self.batch_first:
                q, k, v = q.transpose(0, 1), k.transpose(0, 1), v.transpose(0, 1)
            B, T, E = q.shape
            S = k.shape[1]
            H, D = self.num_heads, self.head_dim
            Q = self.q_proj(q).reshape(B, T, H, D).transpose(1, 2)
            K = self.k_proj(k).reshape(B, S, H, D).transpose(1, 2)
            V = self.v_proj(v).reshape(B, S, H, D).transpose(1, 2)
            ctx, weights = _scaled_dot_product_attention(Q, K, V, attn_mask=attn_mask)
            ctx = ctx.transpose(1, 2).reshape(B, T, E)
            out = self.out_proj(ctx)
            avg_weights = weights.mean(dim=1)
            if not self.batch_first:
                out = out.transpose(0, 1)
            if unbatched:
                out = out.squeeze(0)
                avg_weights = avg_weights.squeeze(0)
            return (out, avg_weights) if need_weights else (out, None)

    class TransformerEncoderLayer(Module):
        def __init__(self, d_model, nhead, dim_feedforward=256, dropout=0.1, batch_first=True):
            super().__init__()
            self.self_attn = MultiheadAttention(d_model, nhead, dropout=dropout, batch_first=batch_first)
            self.linear1 = Linear(d_model, dim_feedforward)
            self.linear2 = Linear(dim_feedforward, d_model)
            self.norm1 = LayerNorm(d_model)
            self.norm2 = LayerNorm(d_model)
            self.dropout = Dropout(dropout)
        def forward(self, src, src_mask=None):
            attn_out, _ = self.self_attn(src, src, src, attn_mask=src_mask, need_weights=False)
            x = self.norm1(_ensure_tensor(src) + self.dropout(attn_out))
            ff = self.linear2(self.dropout(self.linear1(x).gelu()))
            return self.norm2(x + self.dropout(ff))

    nn_mod.Module = Module
    nn_mod.ModuleList = ModuleList
    nn_mod.Parameter = Parameter
    nn_mod.Linear = Linear
    nn_mod.Embedding = Embedding
    nn_mod.LayerNorm = LayerNorm
    nn_mod.MultiheadAttention = MultiheadAttention
    nn_mod.TransformerEncoderLayer = TransformerEncoderLayer
    nn_mod.ReLU = ReLU
    nn_mod.LeakyReLU = LeakyReLU
    nn_mod.GELU = GELU
    nn_mod.SiLU = SiLU
    nn_mod.Sigmoid = Sigmoid
    nn_mod.Tanh = Tanh
    nn_mod.Softmax = Softmax
    nn_mod.Dropout = Dropout
    nn_mod.Flatten = Flatten
    nn_mod.Sequential = Sequential
    nn_mod.MSELoss = MSELoss
    nn_mod.L1Loss = L1Loss
    nn_mod.BCELoss = BCELoss
    nn_mod.CrossEntropyLoss = CrossEntropyLoss
    nn_mod.functional = F_mod

    F_mod.relu = lambda x: _ensure_tensor(x).relu()
    F_mod.gelu = lambda x: _ensure_tensor(x).gelu()
    F_mod.silu = lambda x: _ensure_tensor(x).silu()
    F_mod.sigmoid = lambda x: _ensure_tensor(x).sigmoid()
    F_mod.tanh = lambda x: _ensure_tensor(x).tanh()
    F_mod.softmax = lambda x, dim=-1: _ensure_tensor(x).softmax(dim=dim)
    F_mod.layer_norm = lambda x, normalized_shape, eps=1e-5: LayerNorm(normalized_shape, eps=eps)(x)
    F_mod.scaled_dot_product_attention = lambda q, k, v, attn_mask=None: _scaled_dot_product_attention(q, k, v, attn_mask)[0]
    F_mod.mse_loss = lambda p, t: MSELoss()(p, t)
    F_mod.cross_entropy = lambda l, t: CrossEntropyLoss()(l, t)

    # torch.optim
    class Optimizer:
        def __init__(self, params, lr=1e-3):
            self.params = list(params)
            self.lr = float(lr)
        def zero_grad(self):
            for p in self.params:
                p.zero_grad()

    class SGD(Optimizer):
        def __init__(self, params, lr=1e-2, momentum=0.0):
            super().__init__(params, lr)
            self.momentum = float(momentum)
            self.v = [np.zeros_like(p.data) for p in self.params]
        def step(self):
            for i, p in enumerate(self.params):
                if p.grad is None: continue
                if self.momentum > 0:
                    self.v[i] = self.momentum * self.v[i] + p.grad
                    p.data -= self.lr * self.v[i]
                else:
                    p.data -= self.lr * p.grad

    class Adam(Optimizer):
        def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0.0):
            super().__init__(params, lr)
            self.b1, self.b2 = betas
            self.eps = eps
            self.weight_decay = float(weight_decay)
            self.t = 0
            self.m = [np.zeros_like(p.data) for p in self.params]
            self.v = [np.zeros_like(p.data) for p in self.params]
        def step(self):
            self.t += 1
            for i, p in enumerate(self.params):
                if p.grad is None: continue
                g = p.grad
                if self.weight_decay > 0.0:
                    p.data -= self.lr * self.weight_decay * p.data
                self.m[i] = self.b1 * self.m[i] + (1.0 - self.b1) * g
                self.v[i] = self.b2 * self.v[i] + (1.0 - self.b2) * (g * g)
                m_hat = self.m[i] / (1.0 - self.b1 ** self.t)
                v_hat = self.v[i] / (1.0 - self.b2 ** self.t)
                p.data -= self.lr * m_hat / (np.sqrt(v_hat) + self.eps)

    class AdamW(Adam):
        def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0.01):
            super().__init__(params, lr=lr, betas=betas, eps=eps, weight_decay=weight_decay)

    optim_mod.Optimizer = Optimizer
    optim_mod.SGD = SGD
    optim_mod.Adam = Adam
    optim_mod.AdamW = AdamW

    class TensorDataset:
        def __init__(self, *tensors):
            self.tensors = [_ensure_tensor(t) for t in tensors]
        def __len__(self):
            return len(self.tensors[0])
        def __getitem__(self, idx):
            return tuple(t[idx] for t in self.tensors)

    class DataLoader:
        def __init__(self, dataset, batch_size=32, shuffle=False):
            self.dataset = dataset
            self.batch_size = int(batch_size)
            self.shuffle = bool(shuffle)
        def __iter__(self):
            idx = np.arange(len(self.dataset))
            if self.shuffle:
                np.random.shuffle(idx)
            for i in range(0, len(idx), self.batch_size):
                batch_idx = idx[i:i+self.batch_size]
                yield tuple(Tensor(t.data[batch_idx]) for t in self.dataset.tensors)

    data_mod.TensorDataset = TensorDataset
    data_mod.DataLoader = DataLoader
    utils_mod.data = data_mod

    torch_mod.nn = nn_mod
    torch_mod.optim = optim_mod
    torch_mod.utils = utils_mod

    sys.modules["torch"] = torch_mod
    sys.modules["torch.nn"] = nn_mod
    sys.modules["torch.nn.functional"] = F_mod
    sys.modules["torch.optim"] = optim_mod
    sys.modules["torch.utils"] = utils_mod
    sys.modules["torch.utils.data"] = data_mod
    sys.modules["torch.cuda"] = cuda_mod


# ── 3. Lightweight Transformers Compatibility Engine (Mobile WebAssembly CPU) ──
def _install_transformers_compat():
    if "transformers" in sys.modules:
        return
    _install_torch_compat()
    import re
    import numpy as np
    import torch
    import torch.nn as nn

    tf_mod = types.ModuleType("transformers")

    class _ModelOutput(dict):
        def __getattr__(self, name):
            try:
                return self[name]
            except KeyError:
                raise AttributeError(name)

    class AutoConfig:
        def __init__(self, model_name="codedesk-mini-transformer", vocab_size=4096, hidden_size=64, num_attention_heads=4, num_hidden_layers=2):
            self.model_name = model_name
            self.vocab_size = int(vocab_size)
            self.hidden_size = int(hidden_size)
            self.num_attention_heads = int(num_attention_heads)
            self.num_hidden_layers = int(num_hidden_layers)

        @classmethod
        def from_pretrained(cls, name="bert-base-uncased", **kwargs):
            return cls(model_name=str(name), **kwargs)

    class AutoTokenizer:
        def __init__(self, name="bert-base-uncased", vocab_size=4096):
            self.name_or_path = str(name)
            self.vocab_size = int(vocab_size)
            self.pad_token = "[PAD]"
            self.unk_token = "[UNK]"
            self.cls_token = "[CLS]"
            self.sep_token = "[SEP]"
            self.pad_token_id = 0
            self.unk_token_id = 1
            self.cls_token_id = 2
            self.sep_token_id = 3
            self.vocab = {"[PAD]": 0, "[UNK]": 1, "[CLS]": 2, "[SEP]": 3}
            self.id_to_token = {0: "[PAD]", 1: "[UNK]", 2: "[CLS]", 3: "[SEP]"}

        @classmethod
        def from_pretrained(cls, name="bert-base-uncased", **kwargs):
            return cls(name=name)

        def tokenize(self, text):
            return re.findall(r"[A-Za-z0-9_']+|[^\w\s]", str(text).lower())

        def _token_to_id(self, tok):
            if tok in self.vocab:
                return self.vocab[tok]
            tid = 4 + (abs(hash(tok)) % (self.vocab_size - 4))
            while tid in self.id_to_token and self.id_to_token[tid] != tok:
                tid = 4 + ((tid + 1) % (self.vocab_size - 4))
            self.vocab[tok] = tid
            self.id_to_token[tid] = tok
            return tid

        def encode(self, text, add_special_tokens=True):
            ids = [self._token_to_id(t) for t in self.tokenize(text)]
            if add_special_tokens:
                ids = [self.cls_token_id] + ids + [self.sep_token_id]
            return ids

        def decode(self, token_ids, skip_special_tokens=True):
            if isinstance(token_ids, torch.Tensor):
                token_ids = token_ids.data.reshape(-1).astype(int).tolist()
            special = {self.pad_token_id, self.cls_token_id, self.sep_token_id}
            words = []
            for tid in token_ids:
                tid = int(tid)
                if skip_special_tokens and tid in special:
                    continue
                words.append(self.id_to_token.get(tid, f"tok_{tid}"))
            return " ".join(words)

        def batch_decode(self, sequences, skip_special_tokens=True):
            if isinstance(sequences, torch.Tensor):
                sequences = sequences.data.astype(int).tolist()
            return [self.decode(seq, skip_special_tokens=skip_special_tokens) for seq in sequences]

        def __call__(self, texts, padding=True, truncation=True, max_length=128, return_tensors=None):
            single = isinstance(texts, str)
            batch = [texts] if single else list(texts)
            encoded = [self.encode(t)[:max_length] if truncation else self.encode(t) for t in batch]
            max_len = max((len(s) for s in encoded), default=1)
            padded = []
            masks = []
            for seq in encoded:
                pad_n = max_len - len(seq) if padding else 0
                padded.append(seq + [self.pad_token_id] * pad_n)
                masks.append([1] * len(seq) + [0] * pad_n)

            if return_tensors == "pt":
                return _ModelOutput(
                    input_ids=torch.tensor(padded, dtype=np.int64),
                    attention_mask=torch.tensor(masks, dtype=np.int64),
                )
            if return_tensors == "np":
                return _ModelOutput(
                    input_ids=np.array(padded, dtype=np.int64),
                    attention_mask=np.array(masks, dtype=np.int64),
                )
            if single:
                return _ModelOutput(input_ids=padded[0], attention_mask=masks[0])
            return _ModelOutput(input_ids=padded, attention_mask=masks)

    class AutoModel(nn.Module):
        def __init__(self, config):
            super().__init__()
            self.config = config
            seed = abs(hash(config.model_name)) % (2 ** 31)
            rng_state = np.random.get_state()
            np.random.seed(seed)
            self.embeddings = nn.Embedding(config.vocab_size, config.hidden_size)
            self.layers = nn.ModuleList([
                nn.TransformerEncoderLayer(
                    d_model=config.hidden_size,
                    nhead=config.num_attention_heads,
                    dim_feedforward=config.hidden_size * 2,
                    dropout=0.0,
                    batch_first=True,
                )
                for _ in range(config.num_hidden_layers)
            ])
            np.random.set_state(rng_state)

        @classmethod
        def from_pretrained(cls, name="bert-base-uncased", **kwargs):
            return cls(AutoConfig.from_pretrained(name, **kwargs))

        def forward(self, input_ids, attention_mask=None):
            x = self.embeddings(input_ids)
            if x.ndim == 2:
                x = x.unsqueeze(0)
            for layer in self.layers:
                x = layer(x)
            pooled = x.mean(dim=1)
            return _ModelOutput(last_hidden_state=x, pooler_output=pooled)

    class AutoModelForCausalLM(AutoModel):
        def __init__(self, config):
            super().__init__(config)
            self.lm_head = nn.Linear(config.hidden_size, config.vocab_size)

        def forward(self, input_ids, attention_mask=None):
            base = super().forward(input_ids, attention_mask=attention_mask)
            logits = self.lm_head(base.last_hidden_state)
            return _ModelOutput(logits=logits, hidden_states=base.last_hidden_state)

        def generate(self, input_ids, max_new_tokens=12, temperature=0.8):
            ids = input_ids.data.astype(np.int64).copy() if isinstance(input_ids, torch.Tensor) else np.asarray(input_ids, dtype=np.int64)
            if ids.ndim == 1:
                ids = ids[None, :]
            for _ in range(int(max_new_tokens)):
                out = self.forward(torch.tensor(ids, dtype=np.int64))
                last_logits = out.logits.data[:, -1, :] / max(0.05, float(temperature))
                next_tok = np.argmax(last_logits, axis=-1, keepdims=True)
                ids = np.concatenate([ids, next_tok], axis=1)
            return torch.tensor(ids, dtype=np.int64)

    _POS_WORDS = {"good", "great", "awesome", "love", "excellent", "fast", "amazing", "best", "happy", "wonderful", "fantastic", "clean", "nice", "helpful", "cool", "win"}
    _NEG_WORDS = {"bad", "terrible", "hate", "slow", "broken", "worst", "sad", "awful", "error", "fail", "bug", "ugly", "poor", "boring", "horrible", "wrong"}

    def pipeline(task="sentiment-analysis", model=None):
        task_norm = str(task).lower().strip()
        tok = AutoTokenizer.from_pretrained(model or "distilbert-mobile-lite")
        enc = AutoModel.from_pretrained(model or "distilbert-mobile-lite")

        def _run(inputs):
            single = isinstance(inputs, str)
            texts = [inputs] if single else list(inputs)

            if task_norm in ("sentiment-analysis", "text-classification"):
                results = []
                for text in texts:
                    words = set(tok.tokenize(text))
                    pos = len(words & _POS_WORDS)
                    neg = len(words & _NEG_WORDS)
                    if pos >= neg:
                        score = min(0.99, 0.62 + 0.14 * (pos - neg) + (0.08 if pos > 0 else 0.0))
                        results.append({"label": "POSITIVE", "score": round(float(score), 4)})
                    else:
                        score = min(0.99, 0.62 + 0.14 * (neg - pos))
                        results.append({"label": "NEGATIVE", "score": round(float(score), 4)})
                return results

            if task_norm == "feature-extraction":
                batch = tok(texts, return_tensors="pt")
                with torch.no_grad():
                    out = enc(batch.input_ids)
                arr = out.last_hidden_state.tolist()
                return arr[0] if single else arr

            if task_norm == "text-generation":
                results = []
                for text in texts:
                    results.append({
                        "generated_text": f"{text} [Mobile CPU demo output — connect a GPU/API endpoint for pretrained LLM weights]"
                    })
                return results

            return [{"task": task_norm, "input": t, "status": "ok"} for t in texts]

        return _run

    tf_mod.AutoConfig = AutoConfig
    tf_mod.AutoTokenizer = AutoTokenizer
    tf_mod.AutoModel = AutoModel
    tf_mod.AutoModelForCausalLM = AutoModelForCausalLM
    tf_mod.pipeline = pipeline
    tf_mod.__version__ = "4.x-codedesk-mobile-lite"
    sys.modules["transformers"] = tf_mod


# ── 4. Gymnasium / Gym RL Environment Compatibility Layer (NumPy-backed) ──
def _install_gymnasium_compat():
    if "gymnasium" in sys.modules:
        return
    import numpy as np

    gym_mod = types.ModuleType("gymnasium")
    spaces_mod = types.ModuleType("gymnasium.spaces")
    utils_mod = types.ModuleType("gymnasium.utils")
    seeding_mod = types.ModuleType("gymnasium.utils.seeding")

    def np_random(seed=None):
        rng = np.random.default_rng(seed)
        return rng, seed

    seeding_mod.np_random = np_random
    utils_mod.seeding = seeding_mod

    class Space:
        def __init__(self, shape=None, dtype=None):
            self.shape = shape
            self.dtype = np.dtype(dtype) if dtype is not None else None
            self._np_random = np.random.default_rng()

        def seed(self, seed=None):
            self._np_random = np.random.default_rng(seed)
            return [seed]

        def sample(self):
            raise NotImplementedError

        def contains(self, x):
            return True

    class Box(Space):
        def __init__(self, low, high, shape=None, dtype=np.float32):
            dt = np.dtype(dtype)
            if shape is None:
                lo_arr = np.asarray(low, dtype=dt)
                hi_arr = np.asarray(high, dtype=dt)
                shape = lo_arr.shape if lo_arr.ndim > 0 else hi_arr.shape
                if not shape:
                    shape = (1,)
            else:
                shape = tuple(shape)
                lo_arr = np.broadcast_to(np.asarray(low, dtype=dt), shape).copy()
                hi_arr = np.broadcast_to(np.asarray(high, dtype=dt), shape).copy()
            super().__init__(shape=shape, dtype=dt)
            self.low = lo_arr
            self.high = hi_arr

        def sample(self):
            lo = np.where(np.isfinite(self.low), self.low, -1.0)
            hi = np.where(np.isfinite(self.high), self.high, 1.0)
            return self._np_random.uniform(lo, hi, size=self.shape).astype(self.dtype)

        def contains(self, x):
            arr = np.asarray(x)
            return arr.shape == self.shape and bool(np.all(arr >= self.low) and np.all(arr <= self.high))

        def __repr__(self):
            return f"Box({self.shape}, {self.dtype})"

    class Discrete(Space):
        def __init__(self, n, start=0):
            super().__init__(shape=(), dtype=np.int64)
            self.n = int(n)
            self.start = int(start)

        def sample(self):
            return int(self._np_random.integers(self.start, self.start + self.n))

        def contains(self, x):
            return isinstance(x, (int, np.integer)) and self.start <= int(x) < self.start + self.n

        def __repr__(self):
            return f"Discrete({self.n})"

    class MultiDiscrete(Space):
        def __init__(self, nvec):
            self.nvec = np.asarray(nvec, dtype=np.int64)
            super().__init__(shape=self.nvec.shape, dtype=np.int64)

        def sample(self):
            return np.array([int(self._np_random.integers(0, int(k))) for k in self.nvec.reshape(-1)], dtype=np.int64).reshape(self.shape)

    class Dict(Space):
        def __init__(self, spaces=None, **kwargs):
            super().__init__()
            self.spaces = dict(spaces or {})
            self.spaces.update(kwargs)

        def sample(self):
            return {k: v.sample() for k, v in self.spaces.items()}

        def __getitem__(self, key):
            return self.spaces[key]

    class Env:
        metadata = {"render_modes": ["human", "rgb_array"]}
        action_space = None
        observation_space = None

        def reset(self, *, seed=None, options=None):
            if seed is not None:
                self._np_random, _ = np_random(seed)
            return None, {}

        def step(self, action):
            raise NotImplementedError

        def render(self):
            return None

        def close(self):
            return None

        @property
        def np_random(self):
            if not hasattr(self, "_np_random") or self._np_random is None:
                self._np_random, _ = np_random()
            return self._np_random

        def __enter__(self):
            return self

        def __exit__(self, *args):
            self.close()
            return False

    spaces_mod.Space = Space
    spaces_mod.Box = Box
    spaces_mod.Discrete = Discrete
    spaces_mod.MultiDiscrete = MultiDiscrete
    spaces_mod.Dict = Dict

    gym_mod.Env = Env
    gym_mod.spaces = spaces_mod
    gym_mod.utils = utils_mod
    gym_mod.__version__ = "1.x-codedesk-rl-lab"

    sys.modules["gymnasium"] = gym_mod
    sys.modules["gymnasium.spaces"] = spaces_mod
    sys.modules["gymnasium.utils"] = utils_mod
    sys.modules["gymnasium.utils.seeding"] = seeding_mod
    sys.modules["gym"] = gym_mod
    sys.modules["gym.spaces"] = spaces_mod


# ── 5. Persistent Stateful Jupyter Notebook Kernels ──
_codedesk_nb_kernels = {}

def _codedesk_reset_kernel(nb_id):
    _codedesk_nb_kernels.pop(str(nb_id), None)
`;

let pyodidePromise: Promise<PyodideInterface> | null = null;
const loadedPackages = new Set<string>();
let shimsInstalled = false;

function loadPyodideScript(): Promise<void> {
  if (typeof window !== 'undefined' && typeof window.loadPyodide === 'function') {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-codedesk-pyodide]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Pyodide runtime.')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = `${PYODIDE_CDN}pyodide.js`;
    script.async = true;
    script.dataset.codedeskPyodide = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to download Mobile Python runtime (check internet connection).'));
    document.head.appendChild(script);
  });
}

async function getPyodide(onProgress?: (msg: string) => void): Promise<PyodideInterface> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      onProgress?.('Downloading Mobile Python (WebAssembly) runtime...');
      await loadPyodideScript();
      if (!window.loadPyodide) {
        throw new Error('Pyodide loader not initialized.');
      }
      onProgress?.('Starting Python 3.12 WebAssembly engine...');
      const py = await window.loadPyodide({ indexURL: PYODIDE_CDN });
      return py;
    })().catch((err) => {
      pyodidePromise = null;
      throw err;
    });
  }
  return pyodidePromise;
}

function parsePythonErrorLine(traceback: string): CompilerDiagnostic[] {
  const lines = traceback.split('\n');
  let lineNum = 1;
  for (const line of lines) {
    const m = /File "<exec>", line (\d+)/.exec(line);
    if (m) lineNum = Number(m[1]);
  }
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  const last = nonEmpty[nonEmpty.length - 1];
  if (!last) return [];
  return [{ line: lineNum, column: 1, severity: 'error', message: last }];
}

function extractGraphicsFromText(stdout: string): {
  cleanStdout: string;
  scene: GraphicsScenePayload | null;
} {
  const startIdx = stdout.indexOf(CODEDESK_GFX_BEGIN);
  const endIdx = stdout.indexOf(CODEDESK_GFX_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return { cleanStdout: stdout, scene: null };
  }
  const jsonSlice = stdout
    .slice(startIdx + CODEDESK_GFX_BEGIN.length, endIdx)
    .trim();
  const cleanStdout = `${stdout.slice(0, startIdx)}${stdout.slice(endIdx + CODEDESK_GFX_END.length)}`.trim();
  try {
    const parsed = JSON.parse(jsonSlice) as GraphicsScenePayload;
    if (
      parsed &&
      ((parsed.mode === 'mujoco' && Boolean(parsed.mujoco)) ||
        (Array.isArray(parsed.frames) && parsed.frames.length > 0))
    ) {
      return { cleanStdout, scene: parsed };
    }
  } catch {
    // ignore malformed scene JSON
  }
  return { cleanStdout, scene: null };
}

async function preparePythonRuntime(params: {
  code: string;
  workspaceFiles?: Array<{ path: string; content: string }>;
  onProgress?: (status: string) => void;
  liveCallbacks?: LiveBridgeCallbacks;
}): Promise<{
  pyodide: PyodideInterface;
  usesMatplotlib: boolean;
  usesMujoco: boolean;
  runtimeNotes: string[];
}> {
  const { code, workspaceFiles = [], onProgress, liveCallbacks } = params;
  const runtimeNotes: string[] = [];
  const pyodide = await getPyodide(onProgress);

  const imports = detectImportedPythonModules(code);
  const packagesToLoad = new Set<string>();
  const usesTorch = imports.includes('torch');
  const usesTransformers = imports.includes('transformers');
  const usesMujoco = imports.includes('mujoco') || imports.includes('robot_descriptions');
  const usesGym = imports.includes('gymnasium') || imports.includes('gym');
  const usesMatplotlib =
    imports.includes('matplotlib') || imports.includes('plt') || loadedPackages.has('matplotlib');

  for (const mod of imports) {
    const mapped = SCIENTIFIC_IMPORTS[mod];
    if (mapped) {
      for (const pkg of mapped) {
        if (!loadedPackages.has(pkg)) {
          packagesToLoad.add(pkg);
        }
      }
    }
  }

  if (packagesToLoad.size > 0) {
    const list = Array.from(packagesToLoad);
    onProgress?.(`Loading Python libraries: ${list.join(', ')}...`);
    await pyodide.loadPackage(list);
    for (const pkg of list) loadedPackages.add(pkg);
  }

  if (!shimsInstalled) {
    await pyodide.runPythonAsync(PYTHON_BOOTSTRAP_SHIMS);
    await pyodide.runPythonAsync(PYTHON_MUJOCO_SHIM);
    shimsInstalled = true;
  }

  let effectiveWorkspaceFiles = workspaceFiles;

  if (usesMujoco) {
    const { bridge, resolved } = await prepareMujocoBridgeForPyodide(
      workspaceFiles,
      code,
      onProgress,
      liveCallbacks
    );
    effectiveWorkspaceFiles = resolved.workspaceFiles;
    pyodide.globals.set('__codedesk_mujoco_js__', bridge);
    await pyodide.runPythonAsync('_install_mujoco_real(__codedesk_mujoco_js__)');
    runtimeNotes.push(
      'Google DeepMind MuJoCo WASM RL/VLA Lab active: live continuous MjModel/MjData physics, writable actuator/dynamics arrays, Jacobians, Renderer & interactive 3D mujoco.viewer.'
    );
    if (resolved.fetchedMenagerieRepos.length > 0 || resolved.totalMeshesResolved > 0) {
      const reposLabel =
        resolved.fetchedMenagerieRepos.length > 0
          ? ` (${resolved.fetchedMenagerieRepos.join(', ')})`
          : '';
      runtimeNotes.push(
        `Pre-resolved ${resolved.totalMeshesResolved} official MuJoCo Menagerie CAD mesh/asset file(s)${reposLabel}.`
      );
    }
  }

  if (usesGym) {
    await pyodide.runPythonAsync('_install_gymnasium_compat()');
    runtimeNotes.push(
      'Gymnasium RL environment API active: gym.Env, spaces.Box/Discrete/Dict ready for MuJoCo + PyTorch training loops.'
    );
  }

  if (usesTorch) {
    await pyodide.runPythonAsync('_install_torch_compat()');
    runtimeNotes.push(
      'PyTorch mobile runtime active: NumPy-powered autograd, nn.MultiheadAttention & TransformerEncoderLayer running locally on device CPU.'
    );
  }

  if (usesTransformers) {
    await pyodide.runPythonAsync('_install_transformers_compat()');
    runtimeNotes.push(
      'Transformers lite engine active: tokenizer, Transformer embeddings & local pipeline running on device CPU (for multi-GB pretrained HuggingFace weights, use a GPU server).'
    );
  }

  pyodide.FS.mkdirTree('/workspace');
  for (const f of effectiveWorkspaceFiles) {
    if (!/\.(py|xml|mjcf|urdf|json|txt|csv|yaml|yml)$/i.test(f.path)) continue;
    const cleanPath = f.path.replace(/^\/+/, '');
    const fullPath = `/workspace/${cleanPath}`;
    const dir = fullPath.slice(0, fullPath.lastIndexOf('/'));
    if (dir) pyodide.FS.mkdirTree(dir);
    pyodide.FS.writeFile(fullPath, f.content, { encoding: 'utf8' });
  }

  return { pyodide, usesMatplotlib, usesMujoco, runtimeNotes };
}

export async function runPythonInMobileBrowser(params: {
  code: string;
  stdin: string;
  workspaceFiles?: Array<{ path: string; content: string }>;
  onProgress?: (status: string) => void;
  onLiveScene?: (scene: GraphicsScenePayload, stdoutSoFar: string, runtimeNotes: string[]) => void;
  onLiveStdout?: (stdoutSoFar: string) => void;
}): Promise<ExecutionResult> {
  const { code, stdin, workspaceFiles = [], onProgress, onLiveScene, onLiveStdout } = params;
  const startTime = Date.now();
  let runtimeNotes: string[] = [];
  let liveSceneEmitted: GraphicsScenePayload | null = null;

  try {
    const prepared = await preparePythonRuntime({
      code,
      workspaceFiles,
      onProgress,
      liveCallbacks: onLiveScene
        ? {
            onLiveScene: (scene, stdoutSoFar) => {
              liveSceneEmitted = scene;
              onLiveScene(scene, stdoutSoFar, runtimeNotes);
            },
            onLiveStdout,
          }
        : undefined,
    });
    const pyodide = prepared.pyodide;
    runtimeNotes = prepared.runtimeNotes;

    onProgress?.('Running Python on mobile CPU...');

    pyodide.globals.set('__codedesk_user_code__', code);
    pyodide.globals.set('__codedesk_stdin__', stdin);
    pyodide.globals.set('__codedesk_use_mpl__', prepared.usesMatplotlib);
    pyodide.globals.set('__codedesk_enable_live_mj__', Boolean(prepared.usesMujoco && onLiveScene));

    const runnerScript = `
import sys, io, ast, inspect, base64, traceback

if '/workspace' not in sys.path:
    sys.path.insert(0, '/workspace')

__codedesk_stdout__ = io.StringIO()
__codedesk_stderr__ = io.StringIO()
__codedesk_plots__ = []

_orig_stdout, _orig_stderr, _orig_stdin = sys.stdout, sys.stderr, sys.stdin
sys.stdout = __codedesk_stdout__
sys.stderr = __codedesk_stderr__
sys.stdin = io.StringIO(__codedesk_stdin__)

if __codedesk_use_mpl__:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.close("all")

    def _codedesk_capture_show(*args, **kwargs):
        for fig_num in plt.get_fignums():
            fig = plt.figure(fig_num)
            buf = io.BytesIO()
            fig.savefig(buf, format="png", dpi=140, bbox_inches="tight", facecolor="#111827")
            buf.seek(0)
            __codedesk_plots__.append("data:image/png;base64," + base64.b64encode(buf.read()).decode("ascii"))
        plt.close("all")

    plt.show = _codedesk_capture_show

def _codedesk_transform_live_viewer(src):
    tree = ast.parse(src, "<exec>", "exec")
    has_launch_passive = False
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            fn = node.func
            if (isinstance(fn, ast.Attribute) and fn.attr == "launch_passive") or (
                isinstance(fn, ast.Name) and fn.id == "launch_passive"
            ):
                has_launch_passive = True
                break
    if not has_launch_passive:
        return None

    class _SyncAwaiter(ast.NodeTransformer):
        def __init__(self):
            self.in_while = 0
            self.changed = False

        def visit_While(self, node):
            self.in_while += 1
            self.generic_visit(node)
            self.in_while -= 1
            return node

        def visit_Call(self, node):
            self.generic_visit(node)
            if (
                self.in_while > 0
                and isinstance(node.func, ast.Attribute)
                and node.func.attr == "sync"
                and len(node.args) == 0
            ):
                self.changed = True
                new_call = ast.Call(
                    func=ast.Attribute(value=node.func.value, attr="_sync_async", ctx=ast.Load()),
                    args=[],
                    keywords=[],
                )
                return ast.Await(value=new_call)
            return node

    t1 = _SyncAwaiter()
    tree = t1.visit(tree)
    if not t1.changed:
        return None

    # Promote any def enclosing an await to async def and await direct calls to it
    promoted = set()
    for _ in range(4):
        newly_promoted = set()

        def _contains_await(n):
            for sub in ast.walk(n):
                if isinstance(sub, ast.Await):
                    return True
            return False

        class _FuncPromoter(ast.NodeTransformer):
            def visit_FunctionDef(self, node):
                self.generic_visit(node)
                if _contains_await(node):
                    newly_promoted.add(node.name)
                    return ast.AsyncFunctionDef(
                        name=node.name,
                        args=node.args,
                        body=node.body,
                        decorator_list=node.decorator_list,
                        returns=node.returns,
                        type_comment=node.type_comment,
                        type_params=getattr(node, "type_params", []),
                    )
                return node

        tree = _FuncPromoter().visit(tree)
        if not newly_promoted:
            break
        promoted |= newly_promoted

        class _CallAwaiter(ast.NodeTransformer):
            def visit_Await(self, node):
                return node

            def visit_Call(self, node):
                self.generic_visit(node)
                if isinstance(node.func, ast.Name) and node.func.id in promoted:
                    return ast.Await(value=node)
                return node

        tree = _CallAwaiter().visit(tree)

    ast.fix_missing_locations(tree)
    return compile(tree, "<exec>", "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)

__codedesk_ok__ = True
_mj_mod = sys.modules.get("mujoco")
try:
    _live_co = None
    if __codedesk_enable_live_mj__ and _mj_mod is not None:
        try:
            _live_co = _codedesk_transform_live_viewer(__codedesk_user_code__)
        except Exception:
            _live_co = None

    if _live_co is not None and _mj_mod is not None:
        _mj_mod._live_async_enabled = True
        _ns = {"__name__": "__main__"}
        _maybe_coro = eval(_live_co, _ns)
        if inspect.iscoroutine(_maybe_coro):
            await _maybe_coro
    else:
        if _mj_mod is not None:
            _mj_mod._live_async_enabled = False
        exec(compile(__codedesk_user_code__, "<exec>", "exec"), {"__name__": "__main__"})

    if __codedesk_use_mpl__:
        import matplotlib.pyplot as plt
        if plt.get_fignums():
            plt.show()
except SystemExit as e:
    if e.code not in (None, 0):
        __codedesk_ok__ = False
        print(f"SystemExit: {e.code}", file=sys.stderr)
except Exception:
    __codedesk_ok__ = False
    traceback.print_exc()
finally:
    if _mj_mod is not None:
        _mj_mod._live_async_enabled = False
    sys.stdout, sys.stderr, sys.stdin = _orig_stdout, _orig_stderr, _orig_stdin

(__codedesk_ok__, __codedesk_stdout__.getvalue(), __codedesk_stderr__.getvalue(), list(__codedesk_plots__))
`;

    const rawRes = (await pyodide.runPythonAsync(runnerScript)) as {
      toJs?: () => unknown[];
    };
    const tuple = typeof rawRes?.toJs === 'function' ? rawRes.toJs() : (rawRes as unknown as unknown[]);

    const ok = Boolean(tuple[0]);
    const rawStdout = String(tuple[1] ?? '');
    const stderr = String(tuple[2] ?? '');
    const plotsRaw = tuple[3];
    const plots: string[] = Array.isArray(plotsRaw) ? plotsRaw.map(String) : [];

    const { cleanStdout, scene } = extractGraphicsFromText(rawStdout);

    return {
      success: ok,
      stage: 'run',
      stdout: cleanStdout,
      stderr,
      compileOutput: '',
      exitCode: ok ? 0 : 1,
      timedOut: false,
      durationMs: Date.now() - startTime,
      diagnostics: ok ? [] : parsePythonErrorLine(stderr),
      compilerLabel: 'Python 3.12 Mobile (WebAssembly ML)',
      graphicsScene: scene ?? liveSceneEmitted,
      plots,
      runtimeNotes,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Mobile Python runtime error.';
    return {
      success: false,
      stage: 'run',
      stdout: '',
      stderr: message,
      compileOutput: '',
      exitCode: 1,
      timedOut: false,
      durationMs: Date.now() - startTime,
      diagnostics: [],
      compilerLabel: 'Python 3.12 Mobile (WebAssembly ML)',
      runtimeNotes,
    };
  }
}

export interface NotebookCellRunResult {
  success: boolean;
  stdout: string;
  stderr: string;
  resultText: string | null;
  plots: string[];
  graphicsScene: GraphicsScenePayload | null;
  durationMs: number;
  runtimeNotes: string[];
}

export async function runNotebookCell(params: {
  notebookId: string;
  code: string;
  workspaceFiles?: Array<{ path: string; content: string }>;
  onProgress?: (status: string) => void;
}): Promise<NotebookCellRunResult> {
  const { notebookId, code, workspaceFiles = [], onProgress } = params;
  const startTime = Date.now();
  let runtimeNotes: string[] = [];

  try {
    const prepared = await preparePythonRuntime({ code, workspaceFiles, onProgress });
    const pyodide = prepared.pyodide;
    runtimeNotes = prepared.runtimeNotes;

    onProgress?.('Executing notebook cell...');

    pyodide.globals.set('__codedesk_nb_id__', notebookId);
    pyodide.globals.set('__codedesk_nb_code__', code);
    pyodide.globals.set('__codedesk_nb_mpl__', prepared.usesMatplotlib);

    const cellScript = `
import sys, io, ast, base64, traceback

if '/workspace' not in sys.path:
    sys.path.insert(0, '/workspace')

if __codedesk_nb_id__ not in _codedesk_nb_kernels:
    _codedesk_nb_kernels[__codedesk_nb_id__] = {"__name__": "__main__"}

_ns = _codedesk_nb_kernels[__codedesk_nb_id__]
_out_buf = io.StringIO()
_err_buf = io.StringIO()
_plots = []
_result_text = None

_orig_stdout, _orig_stderr = sys.stdout, sys.stderr
sys.stdout = _out_buf
sys.stderr = _err_buf

if __codedesk_nb_mpl__:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.close("all")

    def _nb_capture_show(*args, **kwargs):
        for fig_num in plt.get_fignums():
            fig = plt.figure(fig_num)
            buf = io.BytesIO()
            fig.savefig(buf, format="png", dpi=140, bbox_inches="tight", facecolor="#111827")
            buf.seek(0)
            _plots.append(base64.b64encode(buf.read()).decode("ascii"))
        plt.close("all")

    plt.show = _nb_capture_show

_ok = True
try:
    _src = __codedesk_nb_code__
    _tree = ast.parse(_src, filename="<cell>", mode="exec")
    if _tree.body and isinstance(_tree.body[-1], ast.Expr):
        _last_expr = ast.Expression(_tree.body.pop().value)
        if _tree.body:
            exec(compile(_tree, "<cell>", "exec"), _ns)
        _val = eval(compile(_last_expr, "<cell>", "eval"), _ns)
        if _val is not None:
            _result_text = repr(_val)
    else:
        exec(compile(_tree, "<cell>", "exec"), _ns)

    if __codedesk_nb_mpl__:
        import matplotlib.pyplot as plt
        if plt.get_fignums():
            plt.show()
except SystemExit as e:
    if e.code not in (None, 0):
        _ok = False
        print(f"SystemExit: {e.code}", file=sys.stderr)
except Exception:
    _ok = False
    traceback.print_exc()
finally:
    sys.stdout, sys.stderr = _orig_stdout, _orig_stderr

(_ok, _out_buf.getvalue(), _err_buf.getvalue(), _result_text, list(_plots))
`;

    const rawRes = (await pyodide.runPythonAsync(cellScript)) as {
      toJs?: () => unknown[];
    };
    const tuple = typeof rawRes?.toJs === 'function' ? rawRes.toJs() : (rawRes as unknown as unknown[]);

    const ok = Boolean(tuple[0]);
    const rawStdout = String(tuple[1] ?? '');
    const stderr = String(tuple[2] ?? '');
    const resultText = tuple[3] != null ? String(tuple[3]) : null;
    const plotsRaw = tuple[4];
    const plots: string[] = Array.isArray(plotsRaw) ? plotsRaw.map(String) : [];

    const { cleanStdout, scene } = extractGraphicsFromText(rawStdout);

    return {
      success: ok,
      stdout: cleanStdout,
      stderr,
      resultText,
      plots,
      graphicsScene: scene,
      durationMs: Date.now() - startTime,
      runtimeNotes,
    };
  } catch (err: unknown) {
    return {
      success: false,
      stdout: '',
      stderr: err instanceof Error ? err.message : 'Notebook kernel error.',
      resultText: null,
      plots: [],
      graphicsScene: null,
      durationMs: Date.now() - startTime,
      runtimeNotes,
    };
  }
}

export async function resetNotebookKernel(notebookId: string): Promise<void> {
  if (!pyodidePromise) return;
  try {
    const pyodide = await pyodidePromise;
    if (!shimsInstalled) return;
    pyodide.globals.set('__codedesk_reset_nb_id__', notebookId);
    await pyodide.runPythonAsync('_codedesk_reset_kernel(__codedesk_reset_nb_id__)');
  } catch {
    // ignore if kernel was never started
  }
}
