import { createCodeCell, createEmptyNotebook, createMarkdownCell, serializeNotebook } from './notebook.ts';

export interface CodeTemplate {
  id: string;
  title: string;
  subtitle: string;
  filename: string;
  category: 'cpp-3d' | 'cpp-2d' | 'python-ml' | 'python-3d';
  code: string;
}

const AI_TRANSFORMER_NOTEBOOK_JSON = serializeNotebook(
  createEmptyNotebook([
    createMarkdownCell(
      '# AI & Transformer Lab (Jupyter Notebook)\nRun cells step by step with **Shift+Enter** or click **Run All**. Variables stay in memory across cells.\n- **NumPy + Matplotlib** inline high-DPI charts\n- **PyTorch** `nn.MultiheadAttention` & `TransformerEncoderLayer`\n- **Transformers** tokenizer, embeddings & local pipeline'
    ),
    createCodeCell(
      `import numpy as np
import matplotlib.pyplot as plt
import torch
import torch.nn as nn

torch.manual_seed(7)
print("NumPy:", np.__version__)
print("PyTorch engine:", torch.__version__)`
    ),
    createCodeCell(
      `# Multi-Head Self-Attention + Attention Heatmap
tokens = ["AI", "models", "learn", "deep", "patterns", "fast"]
seq_len = len(tokens)
d_model = 16

embed = nn.Embedding(32, d_model)
attn = nn.MultiheadAttention(embed_dim=d_model, num_heads=4, batch_first=True)
encoder = nn.TransformerEncoderLayer(d_model=d_model, nhead=4, dim_feedforward=32, batch_first=True)

ids = torch.arange(seq_len).long().unsqueeze(0)
x = embed(ids)
attn_out, attn_weights = attn(x, x, x)
encoded = encoder(attn_out)

print("Encoded Transformer shape:", encoded.shape)

# Plot attention heatmap inline
w = attn_weights.squeeze(0).numpy()
fig, ax = plt.subplots(figsize=(5.2, 4.2))
im = ax.imshow(w, cmap="magma")
ax.set_xticks(range(seq_len))
ax.set_yticks(range(seq_len))
ax.set_xticklabels(tokens)
ax.set_yticklabels(tokens)
ax.set_title("Multi-Head Self-Attention Weights")
fig.colorbar(im, ax=ax, fraction=0.046)
plt.tight_layout()
plt.show()`
    ),
    createCodeCell(
      `# Transformers Tokenizer, Embeddings & Local Pipeline
from transformers import AutoTokenizer, AutoModel, pipeline

tokenizer = AutoTokenizer.from_pretrained("distilbert-base-uncased")
model = AutoModel.from_pretrained("distilbert-base-uncased", hidden_size=32, num_attention_heads=4)

texts = [
    "Transformers and PyTorch make deep learning awesome!",
    "Slow broken code causes terrible bugs.",
]
batch = tokenizer(texts, return_tensors="pt")
with torch.no_grad():
    out = model(batch.input_ids)

print("Token IDs shape:", batch.input_ids.shape)
print("Hidden state shape:", out.last_hidden_state.shape)

clf = pipeline("sentiment-analysis")
clf(texts)`
    ),
  ])
);

export const QUICK_TEMPLATES: CodeTemplate[] = [
  {
    id: 'opengl-glew-cube',
    title: 'OpenGL 3D Cube (GL/glew.h)',
    subtitle: 'GLEW + GLUT animated 3D scene',
    filename: 'opengl_3d.cpp',
    category: 'cpp-3d',
    code: `#include <GL/glew.h>
#include <GL/glut.h>
#include <iostream>
#include <cmath>

float angle = 0.0f;

void display() {
  glClearColor(0.06f, 0.08f, 0.13f, 1.0f);
  glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
  glLoadIdentity();

  // Central rotating wireframe + solid core
  glPushMatrix();
  glRotatef(angle, 0.4f, 1.0f, 0.2f);
  glColor3f(0.18f, 0.62f, 0.98f);
  glutSolidCube(1.5);
  glColor3f(0.95f, 0.80f, 0.25f);
  glutWireCube(1.75);
  glPopMatrix();

  // Orbiting satellite spheres
  for (int i = 0; i < 3; ++i) {
    float rad = (angle * 0.035f) + i * 2.094f;
    glPushMatrix();
    glTranslatef(std::cos(rad) * 2.5f, std::sin(rad * 1.5f) * 0.6f, std::sin(rad) * 2.5f);
    glColor3f(0.25f + 0.3f * i, 0.85f - 0.2f * i, 0.95f);
    glutSolidSphere(0.32, 20, 20);
    glPopMatrix();
  }

  // Orbit ring
  glPushMatrix();
  glRotatef(90.0f, 1.0f, 0.0f, 0.0f);
  glColor3f(0.35f, 0.45f, 0.65f);
  glutWireTorus(0.03, 2.5, 10, 48);
  glPopMatrix();

  glutSwapBuffers();
  angle += 7.5f;
}

int main(int argc, char** argv) {
  glutInit(&argc, argv);
  glutCreateWindow("OpenGL 3D Orbital Demo");
  if (glewInit() != GLEW_OK) {
    std::cerr << "GLEW init failed\\n";
    return 1;
  }
  std::cout << "GLEW initialized! Rendering 3D animation frames...\\n";
  glutDisplayFunc(display);
  glutMainLoop();
  return 0;
}
`,
  },
  {
    id: 'cpp-physics-3d',
    title: 'C++ 3D Physics Simulation',
    subtitle: 'GLM + codedesk/canvas3d.hpp',
    filename: 'physics_sim_3d.cpp',
    category: 'cpp-3d',
    code: `#include <codedesk/canvas3d.hpp>
#include <glm/glm.hpp>
#include <iostream>
#include <vector>
#include <cmath>

struct Ball {
  glm::vec3 pos;
  glm::vec3 vel;
  float radius;
  float r, g, b;
};

int main() {
  codedesk::Scene3D scene("3D Bouncing Physics Simulation", 24);
  scene.setBackground(0.05f, 0.07f, 0.11f);
  scene.setCamera(0.0f, 4.2f, 8.5f, 0.0f, 1.2f, 0.0f);

  std::vector<Ball> balls = {
    {{-2.0f, 3.6f,  0.0f}, { 0.9f, 0.0f,  0.4f}, 0.42f, 0.98f, 0.36f, 0.36f},
    {{ 0.0f, 4.4f, -1.2f}, {-0.6f, 0.0f,  0.8f}, 0.48f, 0.25f, 0.78f, 0.98f},
    {{ 2.0f, 3.0f,  1.0f}, {-0.8f, 0.0f, -0.5f}, 0.38f, 0.34f, 0.92f, 0.56f},
    {{ 0.5f, 5.0f,  0.5f}, { 0.4f, 0.0f, -0.7f}, 0.34f, 0.98f, 0.78f, 0.22f},
  };

  const float dt = 0.055f;
  const float gravity = -9.81f;

  for (int frame = 0; frame < 60; ++frame) {
    // Floor pad
    scene.addPlane(0.0f, 0.0f, 0.0f, 8.0f, 8.0f, 0.14f, 0.17f, 0.24f);

    for (auto& b : balls) {
      b.vel.y += gravity * dt;
      b.pos = b.pos + b.vel * dt;

      if (b.pos.y < b.radius) {
        b.pos.y = b.radius;
        b.vel.y = -b.vel.y * 0.86f;
      }
      if (std::fabs(b.pos.x) > 3.2f) { b.vel.x = -b.vel.x; }
      if (std::fabs(b.pos.z) > 3.2f) { b.vel.z = -b.vel.z; }

      scene.addSphere(b.pos.x, b.pos.y, b.pos.z, b.radius, b.r, b.g, b.b);
    }
    scene.nextFrame();
  }

  std::cout << "Simulated 60 physics frames across " << balls.size() << " rigid spheres.\\n";
  scene.render();
  return 0;
}
`,
  },
  {
    id: 'sdl2-2d-graphics',
    title: 'SDL2 2D Graphics Demo',
    subtitle: 'SDL2/SDL.h primitives on mobile',
    filename: 'sdl2_demo.cpp',
    category: 'cpp-2d',
    code: `#include <SDL2/SDL.h>
#include <iostream>
#include <cmath>

int main() {
  SDL_Init(SDL_INIT_VIDEO);
  SDL_Window* win = SDL_CreateWindow("SDL2 Mobile Graphics", 0, 0, 640, 360, 0);
  SDL_Renderer* ren = SDL_CreateRenderer(win, -1, 0);

  for (int frame = 0; frame < 36; ++frame) {
    SDL_SetRenderDrawColor(ren, 16, 22, 34, 255);
    SDL_RenderClear(ren);

    // Horizon grid lines
    SDL_SetRenderDrawColor(ren, 45, 70, 110, 255);
    for (int x = 0; x <= 640; x += 40) {
      SDL_RenderDrawLine(ren, x, 0, x, 360);
    }

    // Animated wave bars
    for (int i = 0; i < 24; ++i) {
      float phase = frame * 0.25f + i * 0.35f;
      int h = static_cast<int>(90 + 70 * std::sin(phase));
      SDL_SetRenderDrawColor(ren, 55 + i * 7, 175, 250 - i * 4, 255);
      SDL_Rect bar{28 + i * 25, 310 - h, 18, h};
      SDL_RenderFillRect(ren, &bar);
    }

    SDL_RenderPresent(ren);
  }

  std::cout << "Rendered 36 SDL2 frames cleanly.\\n";
  SDL_DestroyRenderer(ren);
  SDL_DestroyWindow(win);
  SDL_Quit();
  return 0;
}
`,
  },
  {
    id: 'pytorch-dl-train',
    title: 'PyTorch Neural Net + Plot',
    subtitle: 'torch autograd + matplotlib on mobile',
    filename: 'pytorch_xor.py',
    category: 'python-ml',
    code: `import torch
import torch.nn as nn
import torch.optim as optim
import matplotlib.pyplot as plt

torch.manual_seed(42)

# XOR dataset
X = torch.tensor([[0.0, 0.0], [0.0, 1.0], [1.0, 0.0], [1.0, 1.0]])
y = torch.tensor([[0.0], [1.0], [1.0], [0.0]])

# 2-layer Neural Network
model = nn.Sequential(
    nn.Linear(2, 16),
    nn.Tanh(),
    nn.Linear(16, 1),
    nn.Sigmoid(),
)

criterion = nn.MSELoss()
optimizer = optim.Adam(model.parameters(), lr=0.05)

losses = []
for epoch in range(250):
    optimizer.zero_grad()
    preds = model(X)
    loss = criterion(preds, y)
    loss.backward()
    optimizer.step()
    losses.append(loss.item())
    if (epoch + 1) % 50 == 0:
        print(f"Epoch {epoch + 1:3d} | Loss: {loss.item():.5f}")

print("\\nFinal Predictions:")
with torch.no_grad():
    out = model(X)
    for inp, pred, target in zip(X.tolist(), out.tolist(), y.tolist()):
        print(f"  {inp} -> {pred[0]:.4f} (target {target[0]:.0f})")

# Plot training loss curve right in the IDE Graphics panel
plt.figure(figsize=(6, 3.4))
plt.plot(losses, color="#38bdf8", linewidth=2)
plt.title("PyTorch MLP Training Loss (XOR)")
plt.xlabel("Epoch")
plt.ylabel("MSE Loss")
plt.grid(True, alpha=0.3)
plt.tight_layout()
plt.show()
`,
  },
  {
    id: 'python-3d-wave',
    title: 'Python 3D Wave Simulation',
    subtitle: 'NumPy + codedesk3d interactive 3D',
    filename: 'wave_3d.py',
    category: 'python-3d',
    code: `import numpy as np
import codedesk3d

scene = codedesk3d.Scene3D(title="NumPy 3D Ripple Wave", fps=24)
scene.set_background(0.05, 0.07, 0.12)
scene.set_camera(position=(5.5, 4.8, 5.5), target=(0.0, 0.2, 0.0))

grid = np.linspace(-2.6, 2.6, 11)

for frame in range(36):
    t = frame * 0.28
    for x in grid:
        for z in grid:
            r = np.sqrt(x * x + z * z)
            y = 0.85 * np.sin(r * 2.2 - t) * np.exp(-0.22 * r)
            hue = (y + 0.85) / 1.7
            scene.add_cube(
                position=(float(x), float(y), float(z)),
                size=0.34,
                color=(0.15 + 0.75 * hue, 0.45 + 0.4 * (1 - hue), 0.95),
            )
    scene.next_frame()

print("Generated 36 frames of 3D NumPy wave simulation.")
scene.render()
`,
  },
  {
    id: 'jupyter-ai-transformer',
    title: 'AI & Transformer Notebook (.ipynb)',
    subtitle: 'Jupyter + NumPy + PyTorch + Transformers',
    filename: 'ai_transformer_lab.ipynb',
    category: 'python-ml',
    code: AI_TRANSFORMER_NOTEBOOK_JSON,
  },
  {
    id: 'mujoco-quadruped-python',
    title: 'MuJoCo Quadruped Gait (Python)',
    subtitle: 'Real Google MuJoCo WASM + trot controller',
    filename: 'mujoco_quadruped_control.py',
    category: 'python-3d',
    code: `import mujoco
import mujoco.viewer
import numpy as np

# Load real Google DeepMind MuJoCo Quadruped Robot Dog XML
model = mujoco.MjModel.from_xml_string(mujoco.models.quadruped)
data = mujoco.MjData(model)
if model.nkey > 0:
    mujoco.mj_resetDataKeyframe(model, data, 0)

print(f"Loaded MuJoCo model: nbody={model.nbody}, nq={model.nq}, nu={model.nu}, dt={model.opt.timestep}s")

# Run diagonal trotting gait controller inside real MuJoCo physics
with mujoco.viewer.launch_passive(model, data, title="Quadruped Trotting Gait") as viewer:
    for step in range(420):
        t = data.time
        # Diagonal pairs (FL+RR vs FR+RL) trotting phase
        swing_a = 0.28 * np.sin(6.5 * t)
        swing_b = 0.28 * np.sin(6.5 * t + np.pi)
        data.ctrl[:] = [
            0.0, 0.35 + swing_a, -0.72 - 0.22 * swing_a,
            0.0, 0.35 + swing_b, -0.72 - 0.22 * swing_b,
            0.0, 0.35 + swing_b, -0.72 - 0.22 * swing_b,
            0.0, 0.35 + swing_a, -0.72 - 0.22 * swing_a,
        ]
        mujoco.mj_step(model, data)
        if step % 3 == 0:
            viewer.sync()

print(f"Simulated {data.time:.2f}s | Trunk Z = {data.qpos[2]:.3f} m | Active contacts = {data.ncon}")
`,
  },
  {
    id: 'mujoco-robotics-notebook',
    title: 'MuJoCo Robotics Lab (.ipynb)',
    subtitle: 'Google MuJoCo + NumPy + Matplotlib inline 3D',
    filename: 'mujoco_robotics_lab.ipynb',
    category: 'python-3d',
    code: serializeNotebook(
      createEmptyNotebook([
        createMarkdownCell(
          '# Google DeepMind MuJoCo Robotics Lab\nRun real **MuJoCo C++ physics** natively on mobile via WebAssembly right inside Jupyter cells!\n- Inspect `MjModel` & `MjData` state vectors (`qpos`, `qvel`, `ctrl`, `xpos`)\n- Plot joint kinematics with **Matplotlib**\n- Interact with the live **3D MuJoCo simulator** (drag limbs, adjust motor sliders)'
        ),
        createCodeCell(
          `import mujoco
import mujoco.viewer
import numpy as np
import matplotlib.pyplot as plt

print("MuJoCo engine:", mujoco.__version__)
print("Built-in Robot XMLs:", mujoco.models.list_models())`
        ),
        createCodeCell(
          `# Load 6-DOF Industrial Robotic Arm + Parallel Gripper
model = mujoco.MjModel.from_xml_string(mujoco.models.robot_arm_6dof)
data = mujoco.MjData(model)
mujoco.mj_resetDataKeyframe(model, data, 0)

times, yaw_hist, shoulder_hist, elbow_hist = [], [], [], []
with mujoco.viewer.launch_passive(model, data, title="6-DOF Arm Trajectory") as viewer:
    for step in range(360):
        t = data.time
        # Smooth sinusoidal pick-and-place trajectory
        data.ctrl[:] = [
            0.9 * np.sin(2.2 * t),
            0.35 + 0.35 * np.sin(2.2 * t + 0.5),
            0.65 + 0.45 * np.cos(2.2 * t),
            0.5 * np.sin(3.0 * t),
            0.55 + 0.3 * np.sin(2.2 * t),
            0.8 * np.sin(1.8 * t),
            0.016 + 0.014 * np.sin(4.0 * t),
            0.016 + 0.014 * np.sin(4.0 * t),
        ]
        mujoco.mj_step(model, data)
        times.append(t)
        yaw_hist.append(data.qpos[7])
        shoulder_hist.append(data.qpos[8])
        elbow_hist.append(data.qpos[9])
        if step % 3 == 0:
            viewer.sync()

print(f"Completed {len(times)} MuJoCo physics steps ({data.time:.2f}s)")`
        ),
        createCodeCell(
          `# Plot Joint Angle Trajectories
fig, ax = plt.subplots(figsize=(6.2, 3.2))
ax.plot(times, yaw_hist, label="Base Yaw (j1)", linewidth=2)
ax.plot(times, shoulder_hist, label="Shoulder (j2)", linewidth=2)
ax.plot(times, elbow_hist, label="Elbow (j3)", linewidth=2)
ax.set_title("MuJoCo 6-DOF Robotic Arm Joint Angles")
ax.set_xlabel("Simulation Time (s)")
ax.set_ylabel("Angle (rad)")
ax.legend()
ax.grid(True, alpha=0.3)
plt.tight_layout()
plt.show()`
        ),
      ])
    ),
  },
  {
    id: 'mujoco-cpp-robot',
    title: 'C++ MuJoCo Robot (mujoco/mujoco.h)',
    subtitle: 'Load MJCF XML in C++ & launch MuJoCo 3D',
    filename: 'mujoco_robot.cpp',
    category: 'cpp-3d',
    code: `#include <mujoco/mujoco.h>
#include <iostream>
#include <cmath>

int main() {
  char err[1000] = "";
  // Loads a workspace XML file (e.g. robots/robot_arm_6dof.xml) or default MuJoCo arm
  mjModel* m = mj_loadXML("robots/robot_arm_6dof.xml", nullptr, err, sizeof(err));
  if (!m) {
    std::cerr << "MuJoCo load error: " << err << "\\n";
    return 1;
  }

  mjData* d = mj_makeData(m);
  for (int i = 0; i < 100; ++i) {
    d->ctrl[0] = 0.6 * std::sin(i * 0.05);
    d->ctrl[1] = 0.4 * std::cos(i * 0.05);
    mj_step(m, d);
  }

  std::cout << "MuJoCo C++ simulation stepped to t=" << d->time << "s\\n";
  mj_render(m, d);
  mj_deleteData(d);
  mj_deleteModel(m);
  return 0;
}
`,
  },
];
