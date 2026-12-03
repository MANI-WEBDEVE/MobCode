// Built-in C++ virtual headers for mobile WebGL/Three.js 3D & 2D graphics bridge
// Supports OpenGL 1.x–4.3 (GLEW, GLAD, GLUT, GLFW3, VAO/VBO/EBO/UBO/Textures/Compute),
// full GLM math, SDL2, graphics.h, conio.h, mujoco/mujoco.h, and codedesk/canvas3d.hpp.

import { CODEDESK_GFX_BEGIN, CODEDESK_GFX_END } from '../shared/graphics.ts';

const CODEDESK_GFX_CORE_HPP = `#ifndef CODEDESK_GFX_CORE_HPP
#define CODEDESK_GFX_CORE_HPP

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iomanip>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <type_traits>
#include <vector>

namespace codedesk_gfx {

struct Vec3 {
  float x = 0.0f, y = 0.0f, z = 0.0f;
};

struct Mat4 {
  float m[16];
  Mat4() { loadIdentity(); }
  void loadIdentity() {
    for (int i = 0; i < 16; ++i) m[i] = 0.0f;
    m[0] = m[5] = m[10] = m[15] = 1.0f;
  }
  static Mat4 multiply(const Mat4& a, const Mat4& b) {
    Mat4 r;
    for (int i = 0; i < 16; ++i) r.m[i] = 0.0f;
    for (int col = 0; col < 4; ++col) {
      for (int row = 0; row < 4; ++row) {
        float sum = 0.0f;
        for (int k = 0; k < 4; ++k) {
          sum += a.m[k * 4 + row] * b.m[col * 4 + k];
        }
        r.m[col * 4 + row] = sum;
      }
    }
    return r;
  }
  Vec3 transformPoint(float x, float y, float z) const {
    float nx = m[0] * x + m[4] * y + m[8] * z + m[12];
    float ny = m[1] * x + m[5] * y + m[9] * z + m[13];
    float nz = m[2] * x + m[6] * y + m[10] * z + m[14];
    float nw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (std::fabs(nw) > 1e-6f && std::fabs(nw - 1.0f) > 1e-6f) {
      nx /= nw; ny /= nw; nz /= nw;
    }
    return {nx, ny, nz};
  }
  void decompose(float pos[3], float rot[3], float scl[3]) const {
    pos[0] = m[12]; pos[1] = m[13]; pos[2] = m[14];
    float sx = std::sqrt(m[0]*m[0] + m[1]*m[1] + m[2]*m[2]);
    float sy = std::sqrt(m[4]*m[4] + m[5]*m[5] + m[6]*m[6]);
    float sz = std::sqrt(m[8]*m[8] + m[9]*m[9] + m[10]*m[10]);
    if (sx < 1e-6f) sx = 1.0f;
    if (sy < 1e-6f) sy = 1.0f;
    if (sz < 1e-6f) sz = 1.0f;
    scl[0] = sx; scl[1] = sy; scl[2] = sz;
    float r00 = m[0] / sx, r10 = m[1] / sx;
    float r01 = m[4] / sy, r11 = m[5] / sy, r21 = m[6] / sy;
    float r02 = m[8] / sz, r12 = m[9] / sz, r22 = m[10] / sz;
    (void)r10;
    float ry = std::asin(std::max(-1.0f, std::min(1.0f, r02)));
    float rx = 0.0f, rz = 0.0f;
    if (std::fabs(r02) < 0.99999f) {
      rx = std::atan2(-r12, r22);
      rz = std::atan2(-r01, r00);
    } else {
      rx = std::atan2(r21, r11);
      rz = 0.0f;
    }
    rot[0] = rx; rot[1] = ry; rot[2] = rz;
  }
};

struct MeshCmd {
  std::string kind;
  float color[3] = {0.3f, 0.72f, 0.98f};
  float position[3] = {0.0f, 0.0f, 0.0f};
  float rotation[3] = {0.0f, 0.0f, 0.0f};
  float scale[3] = {1.0f, 1.0f, 1.0f};
  float size = 1.0f;
  float radius = 0.5f;
  float height = 1.0f;
  float tube = 0.15f;
  bool wireframe = false;
  std::vector<float> vertices;
  std::vector<float> colors;
};

struct Cmd2D {
  std::string kind;
  int rgba[4] = {255, 255, 255, 255};
  float x1 = 0, y1 = 0, x2 = 0, y2 = 0, w = 0, h = 0, r = 0;
  std::string text;
};

struct ImageFrame {
  int width = 0;
  int height = 0;
  std::string rgbaBase64;
};

struct Frame {
  std::vector<MeshCmd> objects3d;
  std::vector<Cmd2D> commands2d;
  ImageFrame image;
};

inline std::string base64Encode(const std::vector<uint8_t>& data) {
  static const char tbl[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((data.size() + 2) / 3) * 4);
  size_t i = 0;
  while (i + 2 < data.size()) {
    uint32_t n = (static_cast<uint32_t>(data[i]) << 16) |
                 (static_cast<uint32_t>(data[i + 1]) << 8) |
                 static_cast<uint32_t>(data[i + 2]);
    out.push_back(tbl[(n >> 18) & 63]);
    out.push_back(tbl[(n >> 12) & 63]);
    out.push_back(tbl[(n >> 6) & 63]);
    out.push_back(tbl[n & 63]);
    i += 3;
  }
  if (i < data.size()) {
    uint32_t n = static_cast<uint32_t>(data[i]) << 16;
    if (i + 1 < data.size()) n |= static_cast<uint32_t>(data[i + 1]) << 8;
    out.push_back(tbl[(n >> 18) & 63]);
    out.push_back(tbl[(n >> 12) & 63]);
    out.push_back(i + 1 < data.size() ? tbl[(n >> 6) & 63] : '=');
    out.push_back('=');
  }
  return out;
}

inline std::string escapeJson(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (char c : s) {
    if (c == '"') out += "\\\\\\"";
    else if (c == '\\\\') out += "\\\\\\\\";
    else if (c == '\\n') out += "\\\\n";
    else if (c == '\\r') out += "\\\\r";
    else if (static_cast<unsigned char>(c) >= 32) out += c;
  }
  return out;
}

inline std::string fmtNum(float v) {
  if (!std::isfinite(v)) return "0";
  char buf[32];
  std::snprintf(buf, sizeof(buf), "%.5g", static_cast<double>(v));
  return std::string(buf);
}

inline uint64_t hashFrame(const Frame& f) {
  uint64_t h = 1469598103934665603ULL;
  auto mix = [&](uint64_t v) { h ^= v; h *= 1099511628211ULL; };
  mix(f.objects3d.size());
  mix(f.commands2d.size());
  mix(f.image.rgbaBase64.size());
  if (!f.image.rgbaBase64.empty()) {
    size_t step = std::max<size_t>(1, f.image.rgbaBase64.size() / 64);
    for (size_t i = 0; i < f.image.rgbaBase64.size(); i += step) {
      mix(static_cast<uint64_t>(f.image.rgbaBase64[i]));
    }
  }
  for (const auto& o : f.objects3d) {
    mix(o.vertices.size());
    mix(static_cast<uint64_t>(o.position[0] * 100.0f));
    mix(static_cast<uint64_t>(o.position[1] * 100.0f));
    mix(static_cast<uint64_t>(o.rotation[1] * 1000.0f));
    if (!o.vertices.empty()) {
      size_t step = std::max<size_t>(1, o.vertices.size() / 24);
      for (size_t i = 0; i < o.vertices.size(); i += step) {
        uint32_t bits = 0;
        std::memcpy(&bits, &o.vertices[i], sizeof(bits));
        mix(bits);
      }
    }
  }
  return h;
}

class Runtime {
public:
  std::string mode = "3d";
  std::string title = "C++ Graphics Output";
  float bg[3] = {0.06f, 0.08f, 0.13f};
  int width = 800;
  int height = 600;
  int fps = 24;
  bool hasCustomCamera = false;
  float camPos[3] = {4.2f, 3.2f, 5.2f};
  float camTarget[3] = {0.0f, 0.0f, 0.0f};

  float curColor[3] = {0.42f, 0.82f, 1.0f};
  int cur2dColor[4] = {255, 255, 255, 255};

  std::vector<Mat4> matrixStack;
  bool inBegin = false;
  int beginMode = 0;
  std::vector<float> immVerts;
  std::vector<float> immColors;

  Frame currentFrame;
  std::vector<Frame> frames;
  uint64_t lastFrameHash = 0;
  size_t totalFloatsStored = 0;
  bool flushed = false;
  static constexpr size_t MAX_FRAMES = 64;
  static constexpr size_t MAX_TOTAL_FLOATS = 140000;

  Runtime() {
    matrixStack.push_back(Mat4());
  }

  ~Runtime() {
    flush();
  }

  static Runtime& instance() {
    static Runtime rt;
    return rt;
  }

  Mat4& top() {
    if (matrixStack.empty()) matrixStack.push_back(Mat4());
    return matrixStack.back();
  }

  void pushMatrix() {
    if (matrixStack.size() < 64) matrixStack.push_back(top());
  }

  void popMatrix() {
    if (matrixStack.size() > 1) matrixStack.pop_back();
  }

  void loadIdentity() {
    top().loadIdentity();
  }

  void translate(float x, float y, float z) {
    Mat4 t;
    t.m[12] = x; t.m[13] = y; t.m[14] = z;
    top() = Mat4::multiply(top(), t);
  }

  void scale(float x, float y, float z) {
    Mat4 s;
    s.m[0] = x; s.m[5] = y; s.m[10] = z;
    top() = Mat4::multiply(top(), s);
  }

  void rotate(float angleDeg, float x, float y, float z) {
    float len = std::sqrt(x*x + y*y + z*z);
    if (len < 1e-6f) return;
    x /= len; y /= len; z /= len;
    float rad = angleDeg * 3.14159265358979f / 180.0f;
    float c = std::cos(rad);
    float s = std::sin(rad);
    float ic = 1.0f - c;
    Mat4 r;
    r.m[0] = x*x*ic + c;     r.m[4] = x*y*ic - z*s; r.m[8]  = x*z*ic + y*s; r.m[12] = 0;
    r.m[1] = y*x*ic + z*s;   r.m[5] = y*y*ic + c;   r.m[9]  = y*z*ic - x*s; r.m[13] = 0;
    r.m[2] = z*x*ic - y*s;   r.m[6] = z*y*ic + x*s; r.m[10] = z*z*ic + c;   r.m[14] = 0;
    r.m[3] = 0;              r.m[7] = 0;            r.m[11] = 0;            r.m[15] = 1;
    top() = Mat4::multiply(top(), r);
  }

  void addPrimitive(const std::string& kind, float size, float radius, float height, float tube, bool wire) {
    if (currentFrame.objects3d.size() > 600) return;
    MeshCmd cmd;
    cmd.kind = kind;
    cmd.color[0] = curColor[0]; cmd.color[1] = curColor[1]; cmd.color[2] = curColor[2];
    top().decompose(cmd.position, cmd.rotation, cmd.scale);
    cmd.size = size;
    cmd.radius = radius;
    cmd.height = height;
    cmd.tube = tube;
    cmd.wireframe = wire;
    currentFrame.objects3d.push_back(std::move(cmd));
  }

  void begin(int m) {
    inBegin = true;
    beginMode = m;
    immVerts.clear();
    immColors.clear();
  }

  void vertex(float x, float y, float z) {
    if (!inBegin) return;
    Vec3 p = top().transformPoint(x, y, z);
    immVerts.push_back(p.x); immVerts.push_back(p.y); immVerts.push_back(p.z);
    immColors.push_back(curColor[0]); immColors.push_back(curColor[1]); immColors.push_back(curColor[2]);
  }

  void end() {
    if (!inBegin) return;
    inBegin = false;
    size_t count = immVerts.size() / 3;
    if (count == 0) return;

    MeshCmd cmd;
    cmd.color[0] = curColor[0]; cmd.color[1] = curColor[1]; cmd.color[2] = curColor[2];

    auto pushTri = [&](size_t a, size_t b, size_t c) {
      size_t idx[3] = {a, b, c};
      for (int k = 0; k < 3; ++k) {
        size_t i = idx[k] * 3;
        cmd.vertices.push_back(immVerts[i]);
        cmd.vertices.push_back(immVerts[i+1]);
        cmd.vertices.push_back(immVerts[i+2]);
        cmd.colors.push_back(immColors[i]);
        cmd.colors.push_back(immColors[i+1]);
        cmd.colors.push_back(immColors[i+2]);
      }
    };

    auto pushSeg = [&](size_t a, size_t b) {
      size_t idx[2] = {a, b};
      for (int k = 0; k < 2; ++k) {
        size_t i = idx[k] * 3;
        cmd.vertices.push_back(immVerts[i]);
        cmd.vertices.push_back(immVerts[i+1]);
        cmd.vertices.push_back(immVerts[i+2]);
        cmd.colors.push_back(immColors[i]);
        cmd.colors.push_back(immColors[i+1]);
        cmd.colors.push_back(immColors[i+2]);
      }
    };

    if (beginMode == 0) {
      cmd.kind = "points";
      cmd.vertices = immVerts;
      cmd.colors = immColors;
    } else if (beginMode == 1) {
      cmd.kind = "lines";
      for (size_t i = 0; i + 1 < count; i += 2) pushSeg(i, i + 1);
    } else if (beginMode == 2 || beginMode == 3) {
      cmd.kind = "lines";
      for (size_t i = 0; i + 1 < count; ++i) pushSeg(i, i + 1);
      if (beginMode == 2 && count > 2) pushSeg(count - 1, 0);
    } else if (beginMode == 4) {
      cmd.kind = "triangles";
      for (size_t i = 0; i + 2 < count; i += 3) pushTri(i, i + 1, i + 2);
    } else if (beginMode == 5) {
      cmd.kind = "triangles";
      for (size_t i = 0; i + 2 < count; ++i) {
        if (i % 2 == 0) pushTri(i, i + 1, i + 2);
        else pushTri(i + 1, i, i + 2);
      }
    } else if (beginMode == 6 || beginMode == 9) {
      cmd.kind = "triangles";
      for (size_t i = 1; i + 1 < count; ++i) pushTri(0, i, i + 1);
    } else if (beginMode == 7) {
      cmd.kind = "triangles";
      for (size_t i = 0; i + 3 < count; i += 4) {
        pushTri(i, i + 1, i + 2);
        pushTri(i, i + 2, i + 3);
      }
    } else {
      cmd.kind = "triangles";
      for (size_t i = 0; i + 2 < count; i += 3) pushTri(i, i + 1, i + 2);
    }

    if (!cmd.vertices.empty()) {
      // Skip 2D fullscreen textured display quad when a CPU raytracer pixel buffer is already captured
      if (!currentFrame.image.rgbaBase64.empty() && count <= 6 && (beginMode == 4 || beginMode == 5 || beginMode == 7)) {
        return;
      }
      currentFrame.objects3d.push_back(std::move(cmd));
    }
  }

  void add2D(const Cmd2D& c) {
    mode = "2d";
    if (currentFrame.commands2d.size() < 2000) {
      currentFrame.commands2d.push_back(c);
    }
  }

  void setImageBuffer(int srcW, int srcH, const uint8_t* pixels, int channels, bool isFloat = false) {
    if (!pixels || srcW <= 0 || srcH <= 0 || (channels != 3 && channels != 4)) return;
    // Downscale cleanly to fit mobile JSON budget smoothly (max 240x180)
    int dstW = srcW;
    int dstH = srcH;
    const int MAX_W = 240;
    const int MAX_H = 180;
    if (dstW > MAX_W || dstH > MAX_H) {
      float scale = std::min(static_cast<float>(MAX_W) / dstW, static_cast<float>(MAX_H) / dstH);
      dstW = std::max(1, static_cast<int>(dstW * scale));
      dstH = std::max(1, static_cast<int>(dstH * scale));
    }
    std::vector<uint8_t> rgba(static_cast<size_t>(dstW) * static_cast<size_t>(dstH) * 4u, 255u);
    const float* fpixels = isFloat ? reinterpret_cast<const float*>(pixels) : nullptr;
    for (int y = 0; y < dstH; ++y) {
      int sy = std::min(srcH - 1, (y * srcH) / dstH);
      for (int x = 0; x < dstW; ++x) {
        int sx = std::min(srcW - 1, (x * srcW) / dstW);
        size_t sIdx = (static_cast<size_t>(sy) * static_cast<size_t>(srcW) + static_cast<size_t>(sx)) * static_cast<size_t>(channels);
        size_t dIdx = (static_cast<size_t>(y) * static_cast<size_t>(dstW) + static_cast<size_t>(x)) * 4u;
        if (isFloat && fpixels) {
          for (int c = 0; c < channels; ++c) {
            float v = std::max(0.0f, std::min(1.0f, fpixels[sIdx + c]));
            rgba[dIdx + c] = static_cast<uint8_t>(v * 255.0f);
          }
          if (channels == 3) rgba[dIdx + 3] = 255u;
        } else {
          rgba[dIdx + 0] = pixels[sIdx + 0];
          rgba[dIdx + 1] = pixels[sIdx + 1];
          rgba[dIdx + 2] = pixels[sIdx + 2];
          rgba[dIdx + 3] = channels == 4 ? pixels[sIdx + 3] : 255u;
        }
      }
    }
    currentFrame.image.width = dstW;
    currentFrame.image.height = dstH;
    currentFrame.image.rgbaBase64 = base64Encode(rgba);
    mode = "image";
  }

  void commitFrame() {
    if (currentFrame.objects3d.empty() && currentFrame.commands2d.empty() && currentFrame.image.rgbaBase64.empty()) return;
    size_t maxFramesAllowed = currentFrame.image.rgbaBase64.empty() ? MAX_FRAMES : 6;
    if (frames.size() >= maxFramesAllowed || totalFloatsStored >= MAX_TOTAL_FLOATS) {
      currentFrame = Frame();
      return;
    }

    // Deduplicate consecutive identical heavy frames to keep mobile JSON compact
    uint64_t h = hashFrame(currentFrame);
    if (!frames.empty() && h == lastFrameHash) {
      currentFrame = Frame();
      return;
    }
    lastFrameHash = h;

    for (const auto& o : currentFrame.objects3d) {
      totalFloatsStored += o.vertices.size();
    }
    frames.push_back(std::move(currentFrame));
    currentFrame = Frame();
  }

  void flush() {
    if (flushed) return;
    commitFrame();
    if (frames.empty()) return;
    flushed = true;

    std::ostringstream oss;
    oss << "\\n__CODEDESK_GFX_BEGIN__\\n";
    oss << "{\\"mode\\":\\"" << mode << "\\",\\"title\\":\\"" << escapeJson(title)
        << "\\",\\"width\\":" << width << ",\\"height\\":" << height
        << ",\\"fps\\":" << fps
        << ",\\"background\\":[" << fmtNum(bg[0]) << "," << fmtNum(bg[1]) << "," << fmtNum(bg[2]) << "]";
    if (hasCustomCamera) {
      oss << ",\\"camera\\":{\\"position\\":["
          << fmtNum(camPos[0]) << "," << fmtNum(camPos[1]) << "," << fmtNum(camPos[2])
          << "],\\"target\\":["
          << fmtNum(camTarget[0]) << "," << fmtNum(camTarget[1]) << "," << fmtNum(camTarget[2])
          << "]}";
    }
    oss << ",\\"frames\\":[";
    for (size_t fi = 0; fi < frames.size(); ++fi) {
      if (fi > 0) oss << ",";
      const auto& f = frames[fi];
      oss << "{";
      bool needComma = false;
      if (!f.objects3d.empty()) {
        oss << "\\"objects3d\\":[";
        for (size_t oi = 0; oi < f.objects3d.size(); ++oi) {
          if (oi > 0) oss << ",";
          const auto& o = f.objects3d[oi];
          oss << "{\\"kind\\":\\"" << o.kind << "\\""
              << ",\\"color\\":[" << fmtNum(o.color[0]) << "," << fmtNum(o.color[1]) << "," << fmtNum(o.color[2]) << "]";
          if (o.vertices.empty()) {
            oss << ",\\"position\\":[" << fmtNum(o.position[0]) << "," << fmtNum(o.position[1]) << "," << fmtNum(o.position[2]) << "]"
                << ",\\"rotation\\":[" << fmtNum(o.rotation[0]) << "," << fmtNum(o.rotation[1]) << "," << fmtNum(o.rotation[2]) << "]"
                << ",\\"scale\\":[" << fmtNum(o.scale[0]) << "," << fmtNum(o.scale[1]) << "," << fmtNum(o.scale[2]) << "]"
                << ",\\"size\\":" << fmtNum(o.size)
                << ",\\"radius\\":" << fmtNum(o.radius)
                << ",\\"height\\":" << fmtNum(o.height)
                << ",\\"tube\\":" << fmtNum(o.tube);
            if (o.wireframe) oss << ",\\"wireframe\\":true";
          } else {
            oss << ",\\"vertices\\":[";
            for (size_t vi = 0; vi < o.vertices.size(); ++vi) {
              if (vi > 0) oss << ",";
              oss << fmtNum(o.vertices[vi]);
            }
            oss << "]";
            if (!o.colors.empty() && o.colors.size() == o.vertices.size()) {
              oss << ",\\"colors\\":[";
              for (size_t ci = 0; ci < o.colors.size(); ++ci) {
                if (ci > 0) oss << ",";
                oss << fmtNum(o.colors[ci]);
              }
              oss << "]";
            }
          }
          oss << "}";
        }
        oss << "]";
        needComma = true;
      }
      if (!f.commands2d.empty()) {
        if (needComma) oss << ",";
        oss << "\\"commands2d\\":[";
        for (size_t ci = 0; ci < f.commands2d.size(); ++ci) {
          if (ci > 0) oss << ",";
          const auto& c = f.commands2d[ci];
          oss << "{\\"kind\\":\\"" << c.kind << "\\""
              << ",\\"color\\":[" << c.rgba[0] << "," << c.rgba[1] << "," << c.rgba[2] << "," << c.rgba[3] << "]"
              << ",\\"x1\\":" << fmtNum(c.x1) << ",\\"y1\\":" << fmtNum(c.y1);
          if (c.kind == "line") {
            oss << ",\\"x2\\":" << fmtNum(c.x2) << ",\\"y2\\":" << fmtNum(c.y2);
          } else if (c.kind == "rect" || c.kind == "fillRect") {
            oss << ",\\"w\\":" << fmtNum(c.w) << ",\\"h\\":" << fmtNum(c.h);
          } else if (c.kind == "circle" || c.kind == "fillCircle") {
            oss << ",\\"r\\":" << fmtNum(c.r);
          } else if (c.kind == "text") {
            oss << ",\\"text\\":\\"" << escapeJson(c.text) << "\\"";
          }
          oss << "}";
        }
        oss << "]";
        needComma = true;
      }
      if (!f.image.rgbaBase64.empty()) {
        if (needComma) oss << ",";
        oss << "\\"image\\":{\\"width\\":" << f.image.width
            << ",\\"height\\":" << f.image.height
            << ",\\"rgbaBase64\\":\\"" << f.image.rgbaBase64 << "\\"}";
      }
      oss << "}";
    }
    oss << "]}\\n__CODEDESK_GFX_END__\\n";
    std::cout << oss.str() << std::flush;
  }
};

} // namespace codedesk_gfx

#endif
`;

const GL_BASE_H = `#ifndef CODEDESK_GL_BASE_H
#define CODEDESK_GL_BASE_H

${CODEDESK_GFX_CORE_HPP}

typedef unsigned int GLenum;
typedef unsigned char GLboolean;
typedef unsigned int GLbitfield;
typedef signed char GLbyte;
typedef short GLshort;
typedef int GLint;
typedef int GLsizei;
typedef unsigned char GLubyte;
typedef unsigned short GLushort;
typedef unsigned int GLuint;
typedef float GLfloat;
typedef float GLclampf;
typedef double GLdouble;
typedef double GLclampd;
typedef void GLvoid;
typedef char GLchar;
typedef std::ptrdiff_t GLsizeiptr;
typedef std::ptrdiff_t GLintptr;

#define GL_FALSE 0
#define GL_TRUE 1
#define GL_POINTS 0x0000
#define GL_LINES 0x0001
#define GL_LINE_LOOP 0x0002
#define GL_LINE_STRIP 0x0003
#define GL_TRIANGLES 0x0004
#define GL_TRIANGLE_STRIP 0x0005
#define GL_TRIANGLE_FAN 0x0006
#define GL_QUADS 0x0007
#define GL_POLYGON 0x0009
#define GL_DEPTH_BUFFER_BIT 0x00000100
#define GL_STENCIL_BUFFER_BIT 0x00000400
#define GL_COLOR_BUFFER_BIT 0x00004000
#define GL_DEPTH_TEST 0x0B71
#define GL_LIGHTING 0x0B50
#define GL_LIGHT0 0x4000
#define GL_COLOR_MATERIAL 0x0B57
#define GL_BLEND 0x0BE2
#define GL_CULL_FACE 0x0B44
#define GL_MULTISAMPLE 0x809D
#define GL_PROGRAM_POINT_SIZE 0x8642
#define GL_SMOOTH 0x1D01
#define GL_FLAT 0x1D00
#define GL_MODELVIEW 0x1700
#define GL_PROJECTION 0x1701
#define GL_TEXTURE 0x1702
#define GL_BYTE 0x1400
#define GL_UNSIGNED_BYTE 0x1401
#define GL_SHORT 0x1402
#define GL_UNSIGNED_SHORT 0x1403
#define GL_INT 0x1404
#define GL_UNSIGNED_INT 0x1405
#define GL_FLOAT 0x1406
#define GL_DOUBLE 0x140A
#define GL_ARRAY_BUFFER 0x8892
#define GL_ELEMENT_ARRAY_BUFFER 0x8893
#define GL_UNIFORM_BUFFER 0x8A11
#define GL_SHADER_STORAGE_BUFFER 0x90D2
#define GL_STREAM_DRAW 0x88E0
#define GL_STATIC_DRAW 0x88E4
#define GL_DYNAMIC_DRAW 0x88E8
#define GL_STATIC_READ 0x88E5
#define GL_DYNAMIC_READ 0x88E9
#define GL_VERTEX_SHADER 0x8B31
#define GL_FRAGMENT_SHADER 0x8B30
#define GL_GEOMETRY_SHADER 0x8DD9
#define GL_COMPUTE_SHADER 0x91B9
#define GL_TESS_CONTROL_SHADER 0x8E88
#define GL_TESS_EVALUATION_SHADER 0x8E87
#define GL_COMPILE_STATUS 0x8B81
#define GL_LINK_STATUS 0x8B82
#define GL_INFO_LOG_LENGTH 0x8B84
#define GL_SRC_ALPHA 0x0302
#define GL_ONE_MINUS_SRC_ALPHA 0x0303
#define GL_ONE 1
#define GL_ZERO 0
#define GL_FRONT 0x0404
#define GL_BACK 0x0405
#define GL_FRONT_AND_BACK 0x0408
#define GL_CW 0x0900
#define GL_CCW 0x0901
#define GL_LESS 0x0201
#define GL_LEQUAL 0x0203
#define GL_GREATER 0x0204
#define GL_ALWAYS 0x0207
#define GL_LINE 0x1B01
#define GL_FILL 0x1B02
#define GL_VENDOR 0x1F00
#define GL_RENDERER 0x1F01
#define GL_VERSION 0x1F02
#define GL_SHADING_LANGUAGE_VERSION 0x8B8C

// Textures, Image Units & Compute Barriers (OpenGL 3.3–4.3)
#define GL_TEXTURE_1D 0x0DE0
#define GL_TEXTURE_2D 0x0DE1
#define GL_TEXTURE_3D 0x806F
#define GL_TEXTURE_CUBE_MAP 0x8513
#define GL_TEXTURE_MAG_FILTER 0x2800
#define GL_TEXTURE_MIN_FILTER 0x2801
#define GL_TEXTURE_WRAP_S 0x2802
#define GL_TEXTURE_WRAP_T 0x2803
#define GL_TEXTURE_WRAP_R 0x8072
#define GL_NEAREST 0x2600
#define GL_LINEAR 0x2601
#define GL_LINEAR_MIPMAP_LINEAR 0x2703
#define GL_REPEAT 0x2901
#define GL_CLAMP_TO_EDGE 0x812F
#define GL_RED 0x1903
#define GL_RG 0x8227
#define GL_RGB 0x1907
#define GL_RGBA 0x1908
#define GL_RGB8 0x8051
#define GL_RGBA8 0x8058
#define GL_RGBA16F 0x881A
#define GL_RGBA32F 0x8814
#define GL_DEPTH_COMPONENT 0x1902
#define GL_DEPTH_COMPONENT24 0x81A6
#define GL_TEXTURE0 0x84C0
#define GL_TEXTURE1 0x84C1
#define GL_TEXTURE2 0x84C2
#define GL_TEXTURE3 0x84C3
#define GL_TEXTURE4 0x84C4
#define GL_TEXTURE5 0x84C5
#define GL_TEXTURE6 0x84C6
#define GL_TEXTURE7 0x84C7
#define GL_READ_ONLY 0x88B8
#define GL_WRITE_ONLY 0x88B9
#define GL_READ_WRITE 0x88BA
#define GL_SHADER_IMAGE_ACCESS_BARRIER_BIT 0x00000020
#define GL_SHADER_STORAGE_BARRIER_BIT 0x00002000
#define GL_TEXTURE_FETCH_BARRIER_BIT 0x00000008
#define GL_ALL_BARRIER_BITS 0xFFFFFFFF
#define GL_FRAMEBUFFER 0x8D40
#define GL_RENDERBUFFER 0x8D41
#define GL_COLOR_ATTACHMENT0 0x8CE0
#define GL_DEPTH_ATTACHMENT 0x8D00
#define GL_FRAMEBUFFER_COMPLETE 0x8CD5
#define GL_TEXTURE_ENV 0x2300
#define GL_TEXTURE_ENV_MODE 0x2200
#define GL_REPLACE 0x1E01
#define GL_MODULATE 0x2100
#define GL_UNPACK_ALIGNMENT 0x0CF5
#define GL_PACK_ALIGNMENT 0x0D05
#define GL_RGB16F 0x881B
#define GL_RGB32F 0x8815
#define GL_BGR 0x80E0
#define GL_BGRA 0x80E1
#define GL_LUMINANCE 0x1909
#define GL_ALPHA 0x1906
#define GL_CLAMP 0x2900
#define GL_CLAMP_TO_BORDER 0x812D
#define GL_MIRRORED_REPEAT 0x8370
#define GL_POINT_SMOOTH 0x0B10
#define GL_LINE_SMOOTH 0x0B20
#define GL_NICEST 0x1102
#define GL_PERSPECTIVE_CORRECTION_HINT 0x0C50
#define GL_DITHER 0x0BD0
#define GL_SCISSOR_TEST 0x0C11
#define GL_STENCIL_TEST 0x0B90

inline void glClearColor(GLclampf r, GLclampf g, GLclampf b, GLclampf a) {
  (void)a;
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.bg[0] = r; rt.bg[1] = g; rt.bg[2] = b;
}
inline void glClearDepth(GLclampd depth) { (void)depth; }
inline void glClear(GLbitfield mask) { (void)mask; }
inline void glViewport(GLint x, GLint y, GLsizei w, GLsizei h) {
  (void)x; (void)y;
  auto& rt = codedesk_gfx::Runtime::instance();
  if (w > 0) rt.width = w;
  if (h > 0) rt.height = h;
}
inline void glScissor(GLint x, GLint y, GLsizei w, GLsizei h) { (void)x; (void)y; (void)w; (void)h; }
inline void glEnable(GLenum cap) { (void)cap; }
inline void glDisable(GLenum cap) { (void)cap; }
inline GLboolean glIsEnabled(GLenum cap) { (void)cap; return GL_FALSE; }
inline void glHint(GLenum target, GLenum mode) { (void)target; (void)mode; }
inline void glShadeModel(GLenum mode) { (void)mode; }
inline void glBlendFunc(GLenum s, GLenum d) { (void)s; (void)d; }
inline void glDepthFunc(GLenum fn) { (void)fn; }
inline void glDepthMask(GLboolean flag) { (void)flag; }
inline void glCullFace(GLenum mode) { (void)mode; }
inline void glFrontFace(GLenum mode) { (void)mode; }
inline void glPolygonMode(GLenum face, GLenum mode) { (void)face; (void)mode; }
inline void glPointSize(GLfloat s) { (void)s; }
inline void glLineWidth(GLfloat w) { (void)w; }
inline void glFlush() {}
inline void glFinish() {}
inline void glMatrixMode(GLenum mode) { (void)mode; }
inline void glLoadIdentity() { codedesk_gfx::Runtime::instance().loadIdentity(); }
inline void glLoadMatrixf(const GLfloat* m) {
  if (!m) return;
  auto& top = codedesk_gfx::Runtime::instance().top();
  for (int i = 0; i < 16; ++i) top.m[i] = m[i];
}
inline void glMultMatrixf(const GLfloat* m) {
  if (!m) return;
  codedesk_gfx::Mat4 rhs;
  for (int i = 0; i < 16; ++i) rhs.m[i] = m[i];
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.top() = codedesk_gfx::Mat4::multiply(rt.top(), rhs);
}
inline void glPushMatrix() { codedesk_gfx::Runtime::instance().pushMatrix(); }
inline void glPopMatrix() { codedesk_gfx::Runtime::instance().popMatrix(); }
inline void glTranslatef(GLfloat x, GLfloat y, GLfloat z) { codedesk_gfx::Runtime::instance().translate(x, y, z); }
inline void glTranslated(GLdouble x, GLdouble y, GLdouble z) { glTranslatef(static_cast<float>(x), static_cast<float>(y), static_cast<float>(z)); }
inline void glRotatef(GLfloat angle, GLfloat x, GLfloat y, GLfloat z) { codedesk_gfx::Runtime::instance().rotate(angle, x, y, z); }
inline void glRotated(GLdouble angle, GLdouble x, GLdouble y, GLdouble z) { glRotatef(static_cast<float>(angle), static_cast<float>(x), static_cast<float>(y), static_cast<float>(z)); }
inline void glScalef(GLfloat x, GLfloat y, GLfloat z) { codedesk_gfx::Runtime::instance().scale(x, y, z); }
inline void glScaled(GLdouble x, GLdouble y, GLdouble z) { glScalef(static_cast<float>(x), static_cast<float>(y), static_cast<float>(z)); }
inline void glColor3f(GLfloat r, GLfloat g, GLfloat b) {
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.curColor[0] = r; rt.curColor[1] = g; rt.curColor[2] = b;
}
inline void glColor4f(GLfloat r, GLfloat g, GLfloat b, GLfloat a) { (void)a; glColor3f(r, g, b); }
inline void glColor3d(GLdouble r, GLdouble g, GLdouble b) { glColor3f(static_cast<float>(r), static_cast<float>(g), static_cast<float>(b)); }
inline void glColor4d(GLdouble r, GLdouble g, GLdouble b, GLdouble a) { (void)a; glColor3d(r, g, b); }
inline void glColor3ub(GLubyte r, GLubyte g, GLubyte b) { glColor3f(r / 255.0f, g / 255.0f, b / 255.0f); }
inline void glColor4ub(GLubyte r, GLubyte g, GLubyte b, GLubyte a) { (void)a; glColor3ub(r, g, b); }
inline void glColor3fv(const GLfloat* v) { if (v) glColor3f(v[0], v[1], v[2]); }
inline void glColor4fv(const GLfloat* v) { if (v) glColor3f(v[0], v[1], v[2]); }
inline void glNormal3f(GLfloat x, GLfloat y, GLfloat z) { (void)x; (void)y; (void)z; }
inline void glTexCoord2f(GLfloat s, GLfloat t) { (void)s; (void)t; }
inline void glTexCoord2d(GLdouble s, GLdouble t) { (void)s; (void)t; }
inline void glTexEnvi(GLenum target, GLenum pname, GLint param) { (void)target; (void)pname; (void)param; }
inline void glTexEnvf(GLenum target, GLenum pname, GLfloat param) { (void)target; (void)pname; (void)param; }
inline void glBegin(GLenum mode) { codedesk_gfx::Runtime::instance().begin(static_cast<int>(mode)); }
inline void glEnd() { codedesk_gfx::Runtime::instance().end(); }
inline void glVertex2i(GLint x, GLint y) { codedesk_gfx::Runtime::instance().vertex(static_cast<float>(x), static_cast<float>(y), 0.0f); }
inline void glVertex2f(GLfloat x, GLfloat y) { codedesk_gfx::Runtime::instance().vertex(x, y, 0.0f); }
inline void glVertex2d(GLdouble x, GLdouble y) { glVertex2f(static_cast<float>(x), static_cast<float>(y)); }
inline void glVertex2fv(const GLfloat* v) { if (v) glVertex2f(v[0], v[1]); }
inline void glVertex3f(GLfloat x, GLfloat y, GLfloat z) { codedesk_gfx::Runtime::instance().vertex(x, y, z); }
inline void glVertex3d(GLdouble x, GLdouble y, GLdouble z) { glVertex3f(static_cast<float>(x), static_cast<float>(y), static_cast<float>(z)); }
inline void glVertex3fv(const GLfloat* v) { if (v) glVertex3f(v[0], v[1], v[2]); }
inline void glOrtho(GLdouble l, GLdouble r, GLdouble b, GLdouble t, GLdouble n, GLdouble f) {
  (void)l; (void)r; (void)b; (void)t; (void)n; (void)f;
}
inline void glFrustum(GLdouble l, GLdouble r, GLdouble b, GLdouble t, GLdouble n, GLdouble f) {
  (void)l; (void)r; (void)b; (void)t; (void)n; (void)f;
}
inline void glRasterPos2i(GLint x, GLint y) { (void)x; (void)y; }
inline void glRasterPos2f(GLfloat x, GLfloat y) { (void)x; (void)y; }
inline void glRasterPos2d(GLdouble x, GLdouble y) { (void)x; (void)y; }
inline void glWindowPos2i(GLint x, GLint y) { (void)x; (void)y; }
inline void glPixelZoom(GLfloat xfactor, GLfloat yfactor) { (void)xfactor; (void)yfactor; }
inline void glDrawPixels(GLsizei width, GLsizei height, GLenum format, GLenum type, const void* pixels) {
  if (!pixels || width <= 0 || height <= 0) return;
  int channels = (format == GL_RGBA || format == GL_BGRA) ? 4 : ((format == GL_RGB || format == GL_BGR) ? 3 : 0);
  if (channels == 0) return;
  bool isFloat = (type == GL_FLOAT);
  if (type == GL_UNSIGNED_BYTE || isFloat) {
    codedesk_gfx::Runtime::instance().setImageBuffer(
      static_cast<int>(width),
      static_cast<int>(height),
      static_cast<const uint8_t*>(pixels),
      channels,
      isFloat
    );
  }
}
inline const GLubyte* glGetString(GLenum name) {
  if (name == GL_VENDOR) return reinterpret_cast<const GLubyte*>("CodeDesk Mobile WebGL Bridge");
  if (name == GL_RENDERER) return reinterpret_cast<const GLubyte*>("Three.js WebGL2 Mobile Renderer");
  if (name == GL_SHADING_LANGUAGE_VERSION) return reinterpret_cast<const GLubyte*>("4.30 CodeDesk");
  return reinterpret_cast<const GLubyte*>("4.3 CodeDesk WebGL Compatibility");
}
inline GLenum glGetError() { return 0; }
inline void glGetIntegerv(GLenum pname, GLint* data) { (void)pname; if (data) *data = 0; }
inline void glGetFloatv(GLenum pname, GLfloat* data) { (void)pname; if (data) *data = 0.0f; }
inline void glGetDoublev(GLenum pname, GLdouble* data) { (void)pname; if (data) *data = 0.0; }
inline void glGetBooleanv(GLenum pname, GLboolean* data) { (void)pname; if (data) *data = GL_FALSE; }
inline void glPixelStorei(GLenum pname, GLint param) { (void)pname; (void)param; }
inline void glReadPixels(GLint x, GLint y, GLsizei w, GLsizei h, GLenum fmt, GLenum type, void* pixels) {
  (void)x; (void)y; (void)w; (void)h; (void)fmt; (void)type; (void)pixels;
}

// Per-VAO VBO / EBO / UBO tracking for real modern OpenGL 3.3–4.3 geometry capture!
namespace codedesk_gl_state {
  struct VaoState {
    GLuint vbo = 0;
    GLuint ebo = 0;
    int posSize = 3;
    int strideFloats = 3;
  };
  struct State {
    GLuint nextId = 1;
    GLuint boundVao = 0;
    GLuint boundArrayBuf = 0;
    GLuint boundElementBuf = 0;
    GLuint boundUniformBuf = 0;
    std::map<GLuint, VaoState> vaos;
    std::map<GLuint, std::vector<float>> floatBufs;
    std::map<GLuint, std::vector<uint32_t>> indexBufs;
    std::map<GLuint, std::vector<uint8_t>> rawBufs;
    std::map<GLuint, GLuint> uboBindings; // bindingIndex -> bufferId
  };
  inline State& get() {
    static State st;
    return st;
  }
}

inline void glGenVertexArrays(GLsizei n, GLuint* arrays) {
  auto& st = codedesk_gl_state::get();
  for (GLsizei i = 0; i < n; ++i) {
    arrays[i] = st.nextId++;
    st.vaos[arrays[i]] = {};
  }
}
inline void glBindVertexArray(GLuint array) {
  auto& st = codedesk_gl_state::get();
  st.boundVao = array;
  if (array != 0 && st.vaos.count(array)) {
    if (st.vaos[array].vbo) st.boundArrayBuf = st.vaos[array].vbo;
    if (st.vaos[array].ebo) st.boundElementBuf = st.vaos[array].ebo;
  }
}
inline void glDeleteVertexArrays(GLsizei n, const GLuint* arrays) { (void)n; (void)arrays; }

inline void glGenBuffers(GLsizei n, GLuint* buffers) {
  auto& st = codedesk_gl_state::get();
  for (GLsizei i = 0; i < n; ++i) buffers[i] = st.nextId++;
}
inline void glBindBuffer(GLenum target, GLuint buffer) {
  auto& st = codedesk_gl_state::get();
  if (target == GL_ARRAY_BUFFER) {
    st.boundArrayBuf = buffer;
    if (st.boundVao != 0) st.vaos[st.boundVao].vbo = buffer;
  } else if (target == GL_ELEMENT_ARRAY_BUFFER) {
    st.boundElementBuf = buffer;
    if (st.boundVao != 0) st.vaos[st.boundVao].ebo = buffer;
  } else if (target == GL_UNIFORM_BUFFER || target == GL_SHADER_STORAGE_BUFFER) {
    st.boundUniformBuf = buffer;
  }
}
inline void glBindBufferBase(GLenum target, GLuint index, GLuint buffer) {
  auto& st = codedesk_gl_state::get();
  if (target == GL_UNIFORM_BUFFER || target == GL_SHADER_STORAGE_BUFFER) {
    st.boundUniformBuf = buffer;
    st.uboBindings[index] = buffer;
  }
}
inline void glBindBufferRange(GLenum target, GLuint index, GLuint buffer, GLintptr offset, GLsizeiptr size) {
  (void)offset; (void)size;
  glBindBufferBase(target, index, buffer);
}
inline void glDeleteBuffers(GLsizei n, const GLuint* buffers) { (void)n; (void)buffers; }

inline void glBufferData(GLenum target, GLsizeiptr size, const void* data, GLenum usage) {
  (void)usage;
  auto& st = codedesk_gl_state::get();
  if (size <= 0) return;
  if (target == GL_ARRAY_BUFFER) {
    auto& buf = st.floatBufs[st.boundArrayBuf];
    size_t n = static_cast<size_t>(size) / sizeof(float);
    if (data) {
      const float* ptr = static_cast<const float*>(data);
      buf.assign(ptr, ptr + n);
    } else {
      buf.assign(n, 0.0f);
    }
  } else if (target == GL_ELEMENT_ARRAY_BUFFER) {
    auto& buf = st.indexBufs[st.boundElementBuf];
    size_t n = static_cast<size_t>(size) / sizeof(uint32_t);
    if (data) {
      const uint32_t* ptr = static_cast<const uint32_t*>(data);
      buf.assign(ptr, ptr + n);
    } else {
      buf.assign(n, 0u);
    }
  } else if (target == GL_UNIFORM_BUFFER || target == GL_SHADER_STORAGE_BUFFER) {
    auto& buf = st.rawBufs[st.boundUniformBuf];
    buf.assign(static_cast<size_t>(size), 0u);
    if (data) std::memcpy(buf.data(), data, static_cast<size_t>(size));
  }
}

inline void glBufferSubData(GLenum target, GLintptr offset, GLsizeiptr size, const void* data) {
  if (!data || size <= 0 || offset < 0) return;
  auto& st = codedesk_gl_state::get();
  if (target == GL_ARRAY_BUFFER) {
    auto& buf = st.floatBufs[st.boundArrayBuf];
    size_t startF = static_cast<size_t>(offset) / sizeof(float);
    size_t countF = static_cast<size_t>(size) / sizeof(float);
    if (buf.size() < startF + countF) buf.resize(startF + countF, 0.0f);
    std::memcpy(buf.data() + startF, data, countF * sizeof(float));
  } else if (target == GL_UNIFORM_BUFFER || target == GL_SHADER_STORAGE_BUFFER) {
    auto& buf = st.rawBufs[st.boundUniformBuf];
    size_t endPos = static_cast<size_t>(offset) + static_cast<size_t>(size);
    if (buf.size() < endPos) buf.resize(endPos, 0u);
    std::memcpy(buf.data() + offset, data, static_cast<size_t>(size));
  }
}

inline void glVertexAttribPointer(GLuint index, GLint size, GLenum type, GLboolean normalized, GLsizei stride, const void* pointer) {
  (void)type; (void)normalized; (void)pointer;
  auto& st = codedesk_gl_state::get();
  if (index == 0) {
    auto& vao = st.vaos[st.boundVao];
    vao.vbo = st.boundArrayBuf;
    vao.posSize = static_cast<int>(size);
    vao.strideFloats = stride > 0 ? static_cast<int>(stride / static_cast<GLsizei>(sizeof(float))) : static_cast<int>(size);
  }
}
inline void glEnableVertexAttribArray(GLuint index) { (void)index; }
inline void glDisableVertexAttribArray(GLuint index) { (void)index; }
inline void glVertexAttribDivisor(GLuint index, GLuint divisor) { (void)index; (void)divisor; }

// Textures, Framebuffers & Compute Shaders
inline void glActiveTexture(GLenum texture) { (void)texture; }
inline void glGenTextures(GLsizei n, GLuint* textures) {
  auto& st = codedesk_gl_state::get();
  for (GLsizei i = 0; i < n; ++i) textures[i] = st.nextId++;
}
inline void glDeleteTextures(GLsizei n, const GLuint* textures) { (void)n; (void)textures; }
inline void glBindTexture(GLenum target, GLuint texture) { (void)target; (void)texture; }
inline void glTexParameteri(GLenum target, GLenum pname, GLint param) { (void)target; (void)pname; (void)param; }
inline void glTexParameterf(GLenum target, GLenum pname, GLfloat param) { (void)target; (void)pname; (void)param; }
inline void glTexImage2D(GLenum target, GLint level, GLint internalformat, GLsizei width, GLsizei height, GLint border, GLenum format, GLenum type, const void* pixels) {
  (void)target; (void)level; (void)internalformat; (void)border;
  if (!pixels || width <= 0 || height <= 0) return;
  int channels = (format == GL_RGBA) ? 4 : (format == GL_RGB ? 3 : 0);
  if (channels == 0) return;
  bool isFloat = (type == GL_FLOAT);
  if (type == GL_UNSIGNED_BYTE || isFloat) {
    codedesk_gfx::Runtime::instance().setImageBuffer(
      static_cast<int>(width),
      static_cast<int>(height),
      static_cast<const uint8_t*>(pixels),
      channels,
      isFloat
    );
  }
}
inline void glTexSubImage2D(GLenum target, GLint level, GLint xoff, GLint yoff, GLsizei width, GLsizei height, GLenum format, GLenum type, const void* pixels) {
  (void)xoff; (void)yoff;
  glTexImage2D(target, level, format, width, height, 0, format, type, pixels);
}
inline void glGenerateMipmap(GLenum target) { (void)target; }
inline void glBindImageTexture(GLuint unit, GLuint texture, GLint level, GLboolean layered, GLint layer, GLenum access, GLenum format) {
  (void)unit; (void)texture; (void)level; (void)layered; (void)layer; (void)access; (void)format;
}
inline void glDispatchCompute(GLuint num_groups_x, GLuint num_groups_y, GLuint num_groups_z) {
  (void)num_groups_x; (void)num_groups_y; (void)num_groups_z;
  // Inspect bound objects/disk UBOs if a raytracer/compute shader uploaded celestial bodies (vec4 posRadius + vec4 color)
  auto& st = codedesk_gl_state::get();
  auto itObj = st.uboBindings.find(3);
  if (itObj != st.uboBindings.end()) {
    const auto& raw = st.rawBufs[itObj->second];
    // Expected std140 layout: int numObjects + 12 pad + vec4 posRadius[16] + vec4 color[16]
    if (raw.size() >= 16 + 16 * 16 * 2) {
      int numObjs = 0;
      std::memcpy(&numObjs, raw.data(), sizeof(int));
      if (numObjs > 0 && numObjs <= 16) {
        auto& rt = codedesk_gfx::Runtime::instance();
        const float* posArr = reinterpret_cast<const float*>(raw.data() + 16);
        const float* colArr = reinterpret_cast<const float*>(raw.data() + 16 + 16 * 16);
        for (int i = 0; i < numObjs; ++i) {
          float px = posArr[i * 4 + 0];
          float py = posArr[i * 4 + 1];
          float pz = posArr[i * 4 + 2];
          float pr = posArr[i * 4 + 3];
          float cr = colArr[i * 4 + 0];
          float cg = colArr[i * 4 + 1];
          float cb = colArr[i * 4 + 2];
          if (std::isfinite(pr) && pr > 0.0f) {
            rt.pushMatrix();
            rt.loadIdentity();
            rt.translate(px, py, pz);
            // Make black-color event horizon slightly glossy dark slate so silhouette + ring read cleanly
            if (cr < 0.05f && cg < 0.05f && cb < 0.05f) {
              rt.curColor[0] = 0.04f; rt.curColor[1] = 0.04f; rt.curColor[2] = 0.06f;
              rt.addPrimitive("sphere", 1.0f, pr, 1.0f, 0.1f, false);
              // Add accretion disk torus if diskUBO (binding 2) is present
              auto itDisk = st.uboBindings.find(2);
              if (itDisk != st.uboBindings.end() && st.rawBufs[itDisk->second].size() >= 8) {
                float r1 = 0.0f, r2 = 0.0f;
                std::memcpy(&r1, st.rawBufs[itDisk->second].data(), sizeof(float));
                std::memcpy(&r2, st.rawBufs[itDisk->second].data() + 4, sizeof(float));
                if (std::isfinite(r1) && std::isfinite(r2) && r2 > r1 && r1 > 0.0f) {
                  rt.rotate(90.0f, 1.0f, 0.0f, 0.0f);
                  rt.curColor[0] = 1.0f; rt.curColor[1] = 0.56f; rt.curColor[2] = 0.16f;
                  rt.addPrimitive("torus", 1.0f, (r1 + r2) * 0.5f, 1.0f, (r2 - r1) * 0.35f, false);
                }
              }
            } else {
              rt.curColor[0] = cr; rt.curColor[1] = cg; rt.curColor[2] = cb;
              rt.addPrimitive("sphere", 1.0f, pr, 1.0f, 0.1f, false);
            }
            rt.popMatrix();
          }
        }
      }
    }
  }
}
inline void glMemoryBarrier(GLbitfield barriers) { (void)barriers; }

inline void glGenFramebuffers(GLsizei n, GLuint* ids) {
  auto& st = codedesk_gl_state::get();
  for (GLsizei i = 0; i < n; ++i) ids[i] = st.nextId++;
}
inline void glDeleteFramebuffers(GLsizei n, const GLuint* ids) { (void)n; (void)ids; }
inline void glBindFramebuffer(GLenum target, GLuint fb) { (void)target; (void)fb; }
inline void glFramebufferTexture2D(GLenum target, GLenum attachment, GLenum textarget, GLuint texture, GLint level) {
  (void)target; (void)attachment; (void)textarget; (void)texture; (void)level;
}
inline GLenum glCheckFramebufferStatus(GLenum target) { (void)target; return GL_FRAMEBUFFER_COMPLETE; }
inline void glGenRenderbuffers(GLsizei n, GLuint* ids) {
  auto& st = codedesk_gl_state::get();
  for (GLsizei i = 0; i < n; ++i) ids[i] = st.nextId++;
}
inline void glDeleteRenderbuffers(GLsizei n, const GLuint* ids) { (void)n; (void)ids; }
inline void glBindRenderbuffer(GLenum target, GLuint rb) { (void)target; (void)rb; }
inline void glRenderbufferStorage(GLenum target, GLenum internalformat, GLsizei width, GLsizei height) {
  (void)target; (void)internalformat; (void)width; (void)height;
}
inline void glFramebufferRenderbuffer(GLenum target, GLenum attachment, GLenum rbtarget, GLuint rb) {
  (void)target; (void)attachment; (void)rbtarget; (void)rb;
}

// Shaders & Uniforms
inline GLuint glCreateShader(GLenum type) { (void)type; return codedesk_gl_state::get().nextId++; }
inline void glShaderSource(GLuint shader, GLsizei count, const GLchar* const* string, const GLint* length) {
  (void)shader; (void)count; (void)string; (void)length;
}
inline void glCompileShader(GLuint shader) { (void)shader; }
inline void glGetShaderiv(GLuint shader, GLenum pname, GLint* params) {
  (void)shader;
  if (!params) return;
  if (pname == GL_INFO_LOG_LENGTH) *params = 1;
  else *params = GL_TRUE;
}
inline void glGetShaderInfoLog(GLuint shader, GLsizei maxLen, GLsizei* len, GLchar* log) {
  (void)shader; (void)maxLen; if (len) *len = 0; if (log && maxLen > 0) log[0] = '\\0';
}
inline void glDeleteShader(GLuint shader) { (void)shader; }
inline GLuint glCreateProgram() { return codedesk_gl_state::get().nextId++; }
inline void glAttachShader(GLuint program, GLuint shader) { (void)program; (void)shader; }
inline void glLinkProgram(GLuint program) { (void)program; }
inline void glUseProgram(GLuint program) { (void)program; }
inline void glDeleteProgram(GLuint program) { (void)program; }
inline void glGetProgramiv(GLuint program, GLenum pname, GLint* params) {
  (void)program;
  if (!params) return;
  if (pname == GL_INFO_LOG_LENGTH) *params = 1;
  else *params = GL_TRUE;
}
inline void glGetProgramInfoLog(GLuint program, GLsizei maxLen, GLsizei* len, GLchar* log) {
  (void)program; (void)maxLen; if (len) *len = 0; if (log && maxLen > 0) log[0] = '\\0';
}
inline GLint glGetUniformLocation(GLuint program, const GLchar* name) { (void)program; (void)name; return 0; }
inline GLuint glGetUniformBlockIndex(GLuint program, const GLchar* name) { (void)program; (void)name; return 0; }
inline void glUniformBlockBinding(GLuint program, GLuint idx, GLuint binding) { (void)program; (void)idx; (void)binding; }
inline GLint glGetAttribLocation(GLuint program, const GLchar* name) { (void)program; (void)name; return 0; }
inline void glBindAttribLocation(GLuint program, GLuint idx, const GLchar* name) { (void)program; (void)idx; (void)name; }
inline void glValidateProgram(GLuint program) { (void)program; }
inline void glUniform1i(GLint loc, GLint v) { (void)loc; (void)v; }
inline void glUniform1ui(GLint loc, GLuint v) { (void)loc; (void)v; }
inline void glUniform2i(GLint loc, GLint x, GLint y) { (void)loc; (void)x; (void)y; }
inline void glUniform3i(GLint loc, GLint x, GLint y, GLint z) { (void)loc; (void)x; (void)y; (void)z; }
inline void glUniform4i(GLint loc, GLint x, GLint y, GLint z, GLint w) { (void)loc; (void)x; (void)y; (void)z; (void)w; }
inline void glUniform1iv(GLint loc, GLsizei count, const GLint* v) { (void)loc; (void)count; (void)v; }
inline void glUniform1f(GLint loc, GLfloat v) { (void)loc; (void)v; }
inline void glUniform1fv(GLint loc, GLsizei count, const GLfloat* v) { (void)loc; (void)count; (void)v; }
inline void glUniform2f(GLint loc, GLfloat x, GLfloat y) { (void)loc; (void)x; (void)y; }
inline void glUniform2fv(GLint loc, GLsizei count, const GLfloat* v) { (void)loc; (void)count; (void)v; }
inline void glUniform3f(GLint loc, GLfloat x, GLfloat y, GLfloat z) { (void)loc; glColor3f(x, y, z); }
inline void glUniform3fv(GLint loc, GLsizei count, const GLfloat* v) {
  (void)loc;
  if (count > 0 && v) glColor3f(v[0], v[1], v[2]);
}
inline void glUniform4f(GLint loc, GLfloat x, GLfloat y, GLfloat z, GLfloat w) { (void)loc; (void)w; glColor3f(x, y, z); }
inline void glUniform4fv(GLint loc, GLsizei count, const GLfloat* v) {
  (void)loc;
  if (count > 0 && v) glColor3f(v[0], v[1], v[2]);
}
inline void glUniformMatrix2fv(GLint loc, GLsizei count, GLboolean transpose, const GLfloat* value) {
  (void)loc; (void)count; (void)transpose; (void)value;
}
inline void glUniformMatrix3fv(GLint loc, GLsizei count, GLboolean transpose, const GLfloat* value) {
  (void)loc; (void)count; (void)transpose; (void)value;
}
inline void glUniformMatrix4fv(GLint loc, GLsizei count, GLboolean transpose, const GLfloat* value) {
  (void)loc; (void)count; (void)transpose; (void)value;
}

inline void glDrawArrays(GLenum mode, GLint first, GLsizei count) {
  auto& st = codedesk_gl_state::get();
  auto vaoIt = st.vaos.find(st.boundVao);
  GLuint vboId = (vaoIt != st.vaos.end() && vaoIt->second.vbo) ? vaoIt->second.vbo : st.boundArrayBuf;
  int stride = (vaoIt != st.vaos.end() && vaoIt->second.strideFloats >= 2) ? vaoIt->second.strideFloats : 3;
  int posSize = (vaoIt != st.vaos.end() && vaoIt->second.posSize >= 2) ? vaoIt->second.posSize : 3;

  // Skip 2D fullscreen texture overlay quads when 3D geometry OR a captured raytracer image is already in the frame
  auto& rt = codedesk_gfx::Runtime::instance();
  if (posSize == 2 && count <= 6 && (!rt.currentFrame.objects3d.empty() || !rt.currentFrame.image.rgbaBase64.empty())) {
    return;
  }

  const auto& vbo = st.floatBufs[vboId];
  if (vbo.empty() || count <= 0) return;

  glBegin(mode);
  for (GLsizei i = 0; i < count; ++i) {
    size_t base = static_cast<size_t>(first + i) * static_cast<size_t>(stride);
    if (base + 1 >= vbo.size()) break;
    float x = vbo[base];
    float y = vbo[base + 1];
    float z = (posSize >= 3 && base + 2 < vbo.size()) ? vbo[base + 2] : 0.0f;
    if (stride >= 6 && base + 5 < vbo.size()) {
      glColor3f(vbo[base + 3], vbo[base + 4], vbo[base + 5]);
    }
    glVertex3f(x, y, z);
  }
  glEnd();
}

inline void glDrawElements(GLenum mode, GLsizei count, GLenum type, const void* indices) {
  (void)type; (void)indices;
  auto& st = codedesk_gl_state::get();
  auto vaoIt = st.vaos.find(st.boundVao);
  GLuint vboId = (vaoIt != st.vaos.end() && vaoIt->second.vbo) ? vaoIt->second.vbo : st.boundArrayBuf;
  GLuint eboId = (vaoIt != st.vaos.end() && vaoIt->second.ebo) ? vaoIt->second.ebo : st.boundElementBuf;
  int stride = (vaoIt != st.vaos.end() && vaoIt->second.strideFloats >= 2) ? vaoIt->second.strideFloats : 3;
  int posSize = (vaoIt != st.vaos.end() && vaoIt->second.posSize >= 2) ? vaoIt->second.posSize : 3;

  const auto& vbo = st.floatBufs[vboId];
  const auto& ebo = st.indexBufs[eboId];
  if (vbo.empty() || count <= 0) return;
  if (ebo.empty()) {
    glDrawArrays(mode, 0, count);
    return;
  }

  glColor3f(0.32f, 0.78f, 0.98f);
  glBegin(mode);
  size_t limit = std::min<size_t>(static_cast<size_t>(count), ebo.size());
  for (size_t i = 0; i < limit; ++i) {
    size_t idx = static_cast<size_t>(ebo[i]);
    size_t base = idx * static_cast<size_t>(stride);
    if (base + 1 >= vbo.size()) continue;
    float x = vbo[base];
    float y = vbo[base + 1];
    float z = (posSize >= 3 && base + 2 < vbo.size()) ? vbo[base + 2] : 0.0f;
    glVertex3f(x, y, z);
  }
  glEnd();
}

inline void glDrawArraysInstanced(GLenum mode, GLint first, GLsizei count, GLsizei primcount) {
  (void)primcount;
  glDrawArrays(mode, first, count);
}
inline void glDrawElementsInstanced(GLenum mode, GLsizei count, GLenum type, const void* indices, GLsizei primcount) {
  (void)primcount;
  glDrawElements(mode, count, type, indices);
}

#endif
`;

const GL_GLEW_H = `#ifndef CODEDESK_GL_GLEW_H
#define CODEDESK_GL_GLEW_H
${GL_BASE_H}

#define GLEW_OK 0
#define GLEW_NO_ERROR 0
#define GLEW_EXPERIMENTAL 1
inline GLboolean glewExperimental = GL_TRUE;
inline GLenum glewInit() { return GLEW_OK; }
inline const GLubyte* glewGetErrorString(GLenum err) {
  (void)err;
  return reinterpret_cast<const GLubyte*>("No error");
}
inline const GLubyte* glewGetString(GLenum name) {
  (void)name;
  return reinterpret_cast<const GLubyte*>("2.2.0-codedesk-mobile");
}
inline int gladLoadGL() { return 1; }
inline int gladLoadGLLoader(void* fn) { (void)fn; return 1; }
#endif
`;

const GL_GLU_H = `#ifndef CODEDESK_GL_GLU_H
#define CODEDESK_GL_GLU_H
${GL_BASE_H}

inline void gluPerspective(GLdouble fovy, GLdouble aspect, GLdouble zNear, GLdouble zFar) {
  (void)fovy; (void)aspect; (void)zNear; (void)zFar;
}
inline void gluOrtho2D(GLdouble left, GLdouble right, GLdouble bottom, GLdouble top) {
  (void)left; (void)right; (void)bottom; (void)top;
}
inline void gluLookAt(
  GLdouble eyeX, GLdouble eyeY, GLdouble eyeZ,
  GLdouble centerX, GLdouble centerY, GLdouble centerZ,
  GLdouble upX, GLdouble upY, GLdouble upZ
) {
  (void)upX; (void)upY; (void)upZ;
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.hasCustomCamera = true;
  rt.camPos[0] = static_cast<float>(eyeX);
  rt.camPos[1] = static_cast<float>(eyeY);
  rt.camPos[2] = static_cast<float>(eyeZ);
  rt.camTarget[0] = static_cast<float>(centerX);
  rt.camTarget[1] = static_cast<float>(centerY);
  rt.camTarget[2] = static_cast<float>(centerZ);
}
#endif
`;

const GL_GLUT_H = `#ifndef CODEDESK_GL_GLUT_H
#define CODEDESK_GL_GLUT_H
${GL_GLU_H}

#define GLUT_RGB 0
#define GLUT_RGBA 0
#define GLUT_SINGLE 0
#define GLUT_DOUBLE 2
#define GLUT_DEPTH 16
#define GLUT_MULTISAMPLE 128

namespace codedesk_glut {
  using VoidFn = void (*)();
  using TimerFn = void (*)(int);
  inline VoidFn& displayFn() { static VoidFn fn = nullptr; return fn; }
  inline VoidFn& idleFn() { static VoidFn fn = nullptr; return fn; }
  inline TimerFn& timerFn() { static TimerFn fn = nullptr; return fn; }
  inline int& timerValue() { static int v = 0; return v; }
}

inline void glutInit(int* argc, char** argv) { (void)argc; (void)argv; }
inline void glutInitDisplayMode(unsigned int mode) { (void)mode; }
inline void glutInitWindowSize(int w, int h) {
  auto& rt = codedesk_gfx::Runtime::instance();
  if (w > 0) rt.width = w;
  if (h > 0) rt.height = h;
}
inline void glutInitWindowPosition(int x, int y) { (void)x; (void)y; }
inline int glutCreateWindow(const char* title) {
  if (title) codedesk_gfx::Runtime::instance().title = title;
  return 1;
}
inline void glutDisplayFunc(void (*fn)()) { codedesk_glut::displayFn() = fn; }
inline void glutIdleFunc(void (*fn)()) { codedesk_glut::idleFn() = fn; }
inline void glutReshapeFunc(void (*fn)(int, int)) { (void)fn; }
inline void glutKeyboardFunc(void (*fn)(unsigned char, int, int)) { (void)fn; }
inline void glutSpecialFunc(void (*fn)(int, int, int)) { (void)fn; }
inline void glutMouseFunc(void (*fn)(int, int, int, int)) { (void)fn; }
inline void glutMotionFunc(void (*fn)(int, int)) { (void)fn; }
inline void glutTimerFunc(unsigned int ms, void (*fn)(int), int val) {
  (void)ms;
  codedesk_glut::timerFn() = fn;
  codedesk_glut::timerValue() = val;
}
inline void glutPostRedisplay() {}
inline void glutSwapBuffers() { codedesk_gfx::Runtime::instance().commitFrame(); }

inline void glutSolidCube(GLdouble size) {
  codedesk_gfx::Runtime::instance().addPrimitive("cube", static_cast<float>(size), 0.5f, 1.0f, 0.1f, false);
}
inline void glutWireCube(GLdouble size) {
  codedesk_gfx::Runtime::instance().addPrimitive("cube", static_cast<float>(size), 0.5f, 1.0f, 0.1f, true);
}
inline void glutSolidSphere(GLdouble radius, GLint slices, GLint stacks) {
  (void)slices; (void)stacks;
  codedesk_gfx::Runtime::instance().addPrimitive("sphere", 1.0f, static_cast<float>(radius), 1.0f, 0.1f, false);
}
inline void glutWireSphere(GLdouble radius, GLint slices, GLint stacks) {
  (void)slices; (void)stacks;
  codedesk_gfx::Runtime::instance().addPrimitive("sphere", 1.0f, static_cast<float>(radius), 1.0f, 0.1f, true);
}
inline void glutSolidCone(GLdouble base, GLdouble height, GLint slices, GLint stacks) {
  (void)slices; (void)stacks;
  codedesk_gfx::Runtime::instance().addPrimitive("cone", 1.0f, static_cast<float>(base), static_cast<float>(height), 0.1f, false);
}
inline void glutWireCone(GLdouble base, GLdouble height, GLint slices, GLint stacks) {
  (void)slices; (void)stacks;
  codedesk_gfx::Runtime::instance().addPrimitive("cone", 1.0f, static_cast<float>(base), static_cast<float>(height), 0.1f, true);
}
inline void glutSolidTorus(GLdouble innerR, GLdouble outerR, GLint sides, GLint rings) {
  (void)sides; (void)rings;
  codedesk_gfx::Runtime::instance().addPrimitive("torus", 1.0f, static_cast<float>(outerR), 1.0f, static_cast<float>(innerR), false);
}
inline void glutWireTorus(GLdouble innerR, GLdouble outerR, GLint sides, GLint rings) {
  (void)sides; (void)rings;
  codedesk_gfx::Runtime::instance().addPrimitive("torus", 1.0f, static_cast<float>(outerR), 1.0f, static_cast<float>(innerR), true);
}
inline void glutSolidTeapot(GLdouble size) {
  codedesk_gfx::Runtime::instance().addPrimitive("teapot", static_cast<float>(size), static_cast<float>(size) * 0.5f, 1.0f, 0.1f, false);
}
inline void glutWireTeapot(GLdouble size) {
  codedesk_gfx::Runtime::instance().addPrimitive("teapot", static_cast<float>(size), static_cast<float>(size) * 0.5f, 1.0f, 0.1f, true);
}

inline void glutMainLoop() {
  auto disp = codedesk_glut::displayFn();
  if (!disp) return;
  auto& rt = codedesk_gfx::Runtime::instance();
  for (int i = 0; i < 48; ++i) {
    disp();
    if (codedesk_glut::idleFn()) codedesk_glut::idleFn()();
    if (codedesk_glut::timerFn()) {
      auto tfn = codedesk_glut::timerFn();
      codedesk_glut::timerFn() = nullptr;
      tfn(codedesk_glut::timerValue());
    }
    rt.commitFrame();
  }
  rt.flush();
}
#endif
`;

const GLFW_H = `#ifndef CODEDESK_GLFW3_H
#define CODEDESK_GLFW3_H
${GL_BASE_H}

#define GLFW_FALSE 0
#define GLFW_TRUE 1
#define GLFW_RELEASE 0
#define GLFW_PRESS 1
#define GLFW_REPEAT 2

#define GLFW_CONTEXT_VERSION_MAJOR 0x00022002
#define GLFW_CONTEXT_VERSION_MINOR 0x00022003
#define GLFW_OPENGL_PROFILE 0x00022008
#define GLFW_OPENGL_CORE_PROFILE 0x00032001
#define GLFW_OPENGL_COMPAT_PROFILE 0x00032002
#define GLFW_OPENGL_FORWARD_COMPAT 0x00022006
#define GLFW_RESIZABLE 0x00020003
#define GLFW_SAMPLES 0x0002100D
#define GLFW_CURSOR 0x00033001
#define GLFW_CURSOR_NORMAL 0x00034001
#define GLFW_CURSOR_HIDDEN 0x00034002
#define GLFW_CURSOR_DISABLED 0x00034003

// Mouse buttons & modifiers
#define GLFW_MOUSE_BUTTON_1 0
#define GLFW_MOUSE_BUTTON_2 1
#define GLFW_MOUSE_BUTTON_3 2
#define GLFW_MOUSE_BUTTON_4 3
#define GLFW_MOUSE_BUTTON_5 4
#define GLFW_MOUSE_BUTTON_6 5
#define GLFW_MOUSE_BUTTON_7 6
#define GLFW_MOUSE_BUTTON_8 7
#define GLFW_MOUSE_BUTTON_LEFT GLFW_MOUSE_BUTTON_1
#define GLFW_MOUSE_BUTTON_RIGHT GLFW_MOUSE_BUTTON_2
#define GLFW_MOUSE_BUTTON_MIDDLE GLFW_MOUSE_BUTTON_3
#define GLFW_MOD_SHIFT 0x0001
#define GLFW_MOD_CONTROL 0x0002
#define GLFW_MOD_ALT 0x0004
#define GLFW_MOD_SUPER 0x0008

// Standard GLFW Key Codes
#define GLFW_KEY_UNKNOWN -1
#define GLFW_KEY_SPACE 32
#define GLFW_KEY_0 48
#define GLFW_KEY_1 49
#define GLFW_KEY_2 50
#define GLFW_KEY_3 51
#define GLFW_KEY_4 52
#define GLFW_KEY_5 53
#define GLFW_KEY_6 54
#define GLFW_KEY_7 55
#define GLFW_KEY_8 56
#define GLFW_KEY_9 57
#define GLFW_KEY_A 65
#define GLFW_KEY_B 66
#define GLFW_KEY_C 67
#define GLFW_KEY_D 68
#define GLFW_KEY_E 69
#define GLFW_KEY_F 70
#define GLFW_KEY_G 71
#define GLFW_KEY_H 72
#define GLFW_KEY_I 73
#define GLFW_KEY_J 74
#define GLFW_KEY_K 75
#define GLFW_KEY_L 76
#define GLFW_KEY_M 77
#define GLFW_KEY_N 78
#define GLFW_KEY_O 79
#define GLFW_KEY_P 80
#define GLFW_KEY_Q 81
#define GLFW_KEY_R 82
#define GLFW_KEY_S 83
#define GLFW_KEY_T 84
#define GLFW_KEY_U 85
#define GLFW_KEY_V 86
#define GLFW_KEY_W 87
#define GLFW_KEY_X 88
#define GLFW_KEY_Y 89
#define GLFW_KEY_Z 90
#define GLFW_KEY_ESCAPE 256
#define GLFW_KEY_ENTER 257
#define GLFW_KEY_TAB 258
#define GLFW_KEY_BACKSPACE 259
#define GLFW_KEY_RIGHT 262
#define GLFW_KEY_LEFT 263
#define GLFW_KEY_DOWN 264
#define GLFW_KEY_UP 265
#define GLFW_KEY_F1 290
#define GLFW_KEY_F2 291
#define GLFW_KEY_F3 292
#define GLFW_KEY_F4 293
#define GLFW_KEY_F5 294
#define GLFW_KEY_F6 295
#define GLFW_KEY_F7 296
#define GLFW_KEY_F8 297
#define GLFW_KEY_F9 298
#define GLFW_KEY_F10 299
#define GLFW_KEY_F11 300
#define GLFW_KEY_F12 301
#define GLFW_KEY_MINUS 45
#define GLFW_KEY_EQUAL 61
#define GLFW_KEY_LEFT_BRACKET 91
#define GLFW_KEY_RIGHT_BRACKET 93
#define GLFW_KEY_INSERT 260
#define GLFW_KEY_DELETE 261
#define GLFW_KEY_PAGE_UP 266
#define GLFW_KEY_PAGE_DOWN 267
#define GLFW_KEY_HOME 268
#define GLFW_KEY_END 269
#define GLFW_KEY_KP_SUBTRACT 333
#define GLFW_KEY_KP_ADD 334
#define GLFW_KEY_LEFT_SHIFT 340
#define GLFW_KEY_LEFT_CONTROL 341
#define GLFW_KEY_LEFT_ALT 342
#define GLFW_KEY_RIGHT_SHIFT 344
#define GLFW_KEY_RIGHT_CONTROL 345
#define GLFW_KEY_RIGHT_ALT 346

struct GLFWwindow {
  int width = 800;
  int height = 600;
  int frameCount = 0;
  int maxFrames = 36;
  bool shouldClose = false;
  void* userPointer = nullptr;
  std::chrono::steady_clock::time_point createdAt = std::chrono::steady_clock::now();
};
struct GLFWmonitor {};
struct GLFWvidmode {
  int width = 1280;
  int height = 720;
  int redBits = 8;
  int greenBits = 8;
  int blueBits = 8;
  int refreshRate = 60;
};

typedef void (*GLFWerrorfun)(int, const char*);
typedef void (*GLFWwindowsizefun)(GLFWwindow*, int, int);
typedef void (*GLFWframebuffersizefun)(GLFWwindow*, int, int);
typedef void (*GLFWmousebuttonfun)(GLFWwindow*, int, int, int);
typedef void (*GLFWcursorposfun)(GLFWwindow*, double, double);
typedef void (*GLFWscrollfun)(GLFWwindow*, double, double);
typedef void (*GLFWkeyfun)(GLFWwindow*, int, int, int, int);

inline int glfwInit() { return GLFW_TRUE; }
inline GLFWerrorfun glfwSetErrorCallback(GLFWerrorfun cb) { return cb; }
inline void glfwWindowHint(int hint, int value) { (void)hint; (void)value; }
inline GLFWmonitor* glfwGetPrimaryMonitor() { static GLFWmonitor m; return &m; }
inline const GLFWvidmode* glfwGetVideoMode(GLFWmonitor* mon) { (void)mon; static GLFWvidmode vm; return &vm; }
inline GLFWwindow* glfwCreateWindow(int width, int height, const char* title, GLFWmonitor* mon, GLFWwindow* share) {
  (void)mon; (void)share;
  auto* w = new GLFWwindow();
  w->width = width > 0 ? width : 800;
  w->height = height > 0 ? height : 600;
  w->createdAt = std::chrono::steady_clock::now();
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.width = w->width;
  rt.height = w->height;
  if (title) rt.title = title;
  return w;
}
inline void glfwMakeContextCurrent(GLFWwindow* win) { (void)win; }
inline void glfwSetWindowTitle(GLFWwindow* win, const char* title) {
  (void)win;
  if (title) codedesk_gfx::Runtime::instance().title = title;
}
inline void glfwSetWindowSize(GLFWwindow* win, int w, int h) {
  if (win) { win->width = w; win->height = h; }
}
inline void glfwSetWindowPos(GLFWwindow* win, int x, int y) { (void)win; (void)x; (void)y; }
inline void glfwSetWindowAspectRatio(GLFWwindow* win, int numer, int denom) { (void)win; (void)numer; (void)denom; }
inline int glfwWindowShouldClose(GLFWwindow* win) {
  if (!win) return 1;
  if (win->shouldClose || win->frameCount >= win->maxFrames) return 1;
  if (win->frameCount >= 1) {
    double elapsedSec = std::chrono::duration<double>(
      std::chrono::steady_clock::now() - win->createdAt
    ).count();
    auto& rt = codedesk_gfx::Runtime::instance();
    // Heavy CPU raytracers (mode == "image"): finish cleanly after 1-3 frames or 0.9s so output is never timed out!
    if (rt.mode == "image" && (win->frameCount >= 3 || elapsedSec > 0.9)) return 1;
    // General OpenGL/GLFW simulations: finish cleanly before execution timeout
    if (elapsedSec > 2.8) return 1;
  }
  return 0;
}
inline void glfwSetWindowShouldClose(GLFWwindow* win, int val) {
  if (win) win->shouldClose = (val != 0);
}
inline void glfwSwapBuffers(GLFWwindow* win) {
  codedesk_gfx::Runtime::instance().commitFrame();
  if (win) win->frameCount++;
}
inline void glfwPollEvents() {}
inline void glfwSwapInterval(int interval) { (void)interval; }
inline double glfwGetTime() {
  return static_cast<double>(codedesk_gfx::Runtime::instance().frames.size()) / 24.0;
}
inline void glfwSetTime(double t) { (void)t; }
inline int glfwGetKey(GLFWwindow* win, int key) { (void)win; (void)key; return GLFW_RELEASE; }
inline int glfwGetMouseButton(GLFWwindow* win, int button) { (void)win; (void)button; return GLFW_RELEASE; }
inline void glfwGetCursorPos(GLFWwindow* win, double* xpos, double* ypos) {
  (void)win;
  if (xpos) *xpos = 0.0;
  if (ypos) *ypos = 0.0;
}
inline void glfwSetCursorPos(GLFWwindow* win, double xpos, double ypos) { (void)win; (void)xpos; (void)ypos; }
inline void glfwSetInputMode(GLFWwindow* win, int mode, int value) { (void)win; (void)mode; (void)value; }
inline void glfwSetWindowUserPointer(GLFWwindow* win, void* pointer) { if (win) win->userPointer = pointer; }
inline void* glfwGetWindowUserPointer(GLFWwindow* win) { return win ? win->userPointer : nullptr; }
inline GLFWmousebuttonfun glfwSetMouseButtonCallback(GLFWwindow* win, GLFWmousebuttonfun cb) { (void)win; return cb; }
inline GLFWcursorposfun glfwSetCursorPosCallback(GLFWwindow* win, GLFWcursorposfun cb) { (void)win; return cb; }
inline GLFWscrollfun glfwSetScrollCallback(GLFWwindow* win, GLFWscrollfun cb) { (void)win; return cb; }
inline GLFWkeyfun glfwSetKeyCallback(GLFWwindow* win, GLFWkeyfun cb) { (void)win; return cb; }
inline GLFWframebuffersizefun glfwSetFramebufferSizeCallback(GLFWwindow* win, GLFWframebuffersizefun cb) { (void)win; return cb; }
inline GLFWwindowsizefun glfwSetWindowSizeCallback(GLFWwindow* win, GLFWwindowsizefun cb) { (void)win; return cb; }
inline void glfwGetWindowSize(GLFWwindow* win, int* w, int* h) {
  if (w) *w = win ? win->width : 800;
  if (h) *h = win ? win->height : 600;
}
inline void glfwGetFramebufferSize(GLFWwindow* win, int* w, int* h) {
  glfwGetWindowSize(win, w, h);
}
inline void* glfwGetProcAddress(const char* name) { (void)name; return nullptr; }
inline void glfwDestroyWindow(GLFWwindow* win) { delete win; }
inline void glfwTerminate() { codedesk_gfx::Runtime::instance().flush(); }
#endif
`;

const SDL2_H = `#ifndef CODEDESK_SDL2_H
#define CODEDESK_SDL2_H
${CODEDESK_GFX_CORE_HPP}

typedef uint8_t Uint8;
typedef uint32_t Uint32;
#define SDL_INIT_VIDEO 0x00000020u
#define SDL_INIT_EVERYTHING 0x0000F231u
#define SDL_WINDOWPOS_CENTERED 0x2FFF0000u
#define SDL_WINDOW_SHOWN 0x00000004u
#define SDL_RENDERER_ACCELERATED 0x00000002u
#define SDL_QUIT 0x100

struct SDL_Rect { int x, y, w, h; };
struct SDL_Point { int x, y; };
struct SDL_Event { Uint32 type = 0; };
struct SDL_Window { int w = 640, h = 360; };
struct SDL_Renderer { int r = 255, g = 255, b = 255, a = 255; };

inline int SDL_Init(Uint32 flags) { (void)flags; codedesk_gfx::Runtime::instance().mode = "2d"; return 0; }
inline const char* SDL_GetError() { return ""; }
inline SDL_Window* SDL_CreateWindow(const char* title, int x, int y, int w, int h, Uint32 flags) {
  (void)x; (void)y; (void)flags;
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.mode = "2d";
  rt.width = w > 0 ? w : 640;
  rt.height = h > 0 ? h : 360;
  if (title) rt.title = title;
  auto* win = new SDL_Window();
  win->w = rt.width; win->h = rt.height;
  return win;
}
inline SDL_Renderer* SDL_CreateRenderer(SDL_Window* win, int index, Uint32 flags) {
  (void)win; (void)index; (void)flags;
  return new SDL_Renderer();
}
inline int SDL_SetRenderDrawColor(SDL_Renderer* ren, Uint8 r, Uint8 g, Uint8 b, Uint8 a) {
  if (ren) { ren->r = r; ren->g = g; ren->b = b; ren->a = a; }
  return 0;
}
inline int SDL_RenderClear(SDL_Renderer* ren) {
  codedesk_gfx::Cmd2D cmd;
  cmd.kind = "clear";
  if (ren) { cmd.rgba[0] = ren->r; cmd.rgba[1] = ren->g; cmd.rgba[2] = ren->b; cmd.rgba[3] = ren->a; }
  codedesk_gfx::Runtime::instance().add2D(cmd);
  return 0;
}
inline int SDL_RenderDrawLine(SDL_Renderer* ren, int x1, int y1, int x2, int y2) {
  codedesk_gfx::Cmd2D cmd;
  cmd.kind = "line"; cmd.x1 = static_cast<float>(x1); cmd.y1 = static_cast<float>(y1);
  cmd.x2 = static_cast<float>(x2); cmd.y2 = static_cast<float>(y2);
  if (ren) { cmd.rgba[0] = ren->r; cmd.rgba[1] = ren->g; cmd.rgba[2] = ren->b; cmd.rgba[3] = ren->a; }
  codedesk_gfx::Runtime::instance().add2D(cmd);
  return 0;
}
inline int SDL_RenderDrawPoint(SDL_Renderer* ren, int x, int y) {
  codedesk_gfx::Cmd2D cmd;
  cmd.kind = "pixel"; cmd.x1 = static_cast<float>(x); cmd.y1 = static_cast<float>(y);
  if (ren) { cmd.rgba[0] = ren->r; cmd.rgba[1] = ren->g; cmd.rgba[2] = ren->b; cmd.rgba[3] = ren->a; }
  codedesk_gfx::Runtime::instance().add2D(cmd);
  return 0;
}
inline int SDL_RenderDrawRect(SDL_Renderer* ren, const SDL_Rect* rect) {
  if (!rect) return 0;
  codedesk_gfx::Cmd2D cmd;
  cmd.kind = "rect";
  cmd.x1 = static_cast<float>(rect->x); cmd.y1 = static_cast<float>(rect->y);
  cmd.w = static_cast<float>(rect->w); cmd.h = static_cast<float>(rect->h);
  if (ren) { cmd.rgba[0] = ren->r; cmd.rgba[1] = ren->g; cmd.rgba[2] = ren->b; cmd.rgba[3] = ren->a; }
  codedesk_gfx::Runtime::instance().add2D(cmd);
  return 0;
}
inline int SDL_RenderFillRect(SDL_Renderer* ren, const SDL_Rect* rect) {
  if (!rect) return 0;
  codedesk_gfx::Cmd2D cmd;
  cmd.kind = "fillRect";
  cmd.x1 = static_cast<float>(rect->x); cmd.y1 = static_cast<float>(rect->y);
  cmd.w = static_cast<float>(rect->w); cmd.h = static_cast<float>(rect->h);
  if (ren) { cmd.rgba[0] = ren->r; cmd.rgba[1] = ren->g; cmd.rgba[2] = ren->b; cmd.rgba[3] = ren->a; }
  codedesk_gfx::Runtime::instance().add2D(cmd);
  return 0;
}
inline void SDL_RenderPresent(SDL_Renderer* ren) {
  (void)ren;
  codedesk_gfx::Runtime::instance().commitFrame();
}
inline int SDL_PollEvent(SDL_Event* ev) { (void)ev; return 0; }
inline void SDL_Delay(Uint32 ms) { (void)ms; }
inline void SDL_DestroyRenderer(SDL_Renderer* ren) { delete ren; }
inline void SDL_DestroyWindow(SDL_Window* win) { delete win; }
inline void SDL_Quit() { codedesk_gfx::Runtime::instance().flush(); }
#endif
`;

const GRAPHICS_BGI_H = `#ifndef CODEDESK_GRAPHICS_H
#define CODEDESK_GRAPHICS_H
${CODEDESK_GFX_CORE_HPP}

#define DETECT 0
enum BgiColors {
  BLACK=0, BLUE=1, GREEN=2, CYAN=3, RED=4, MAGENTA=5, BROWN=6, LIGHTGRAY=7,
  DARKGRAY=8, LIGHTBLUE=9, LIGHTGREEN=10, LIGHTCYAN=11, LIGHTRED=12, LIGHTMAGENTA=13, YELLOW=14, WHITE=15
};

namespace codedesk_bgi {
  inline void colorToRgba(int c, int out[4]) {
    static const int pal[16][3] = {
      {18,22,30},{37,99,235},{34,197,94},{6,182,212},{239,68,68},{217,70,239},{180,83,9},{203,213,225},
      {100,116,139},{96,165,250},{74,222,128},{34,211,238},{248,113,113},{232,121,249},{250,204,21},{248,250,252}
    };
    int idx = (c >= 0 && c < 16) ? c : 15;
    out[0] = pal[idx][0]; out[1] = pal[idx][1]; out[2] = pal[idx][2]; out[3] = 255;
  }
}

inline void initgraph(int* gd, int* gm, const char* path) {
  (void)gd; (void)gm; (void)path;
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.mode = "2d"; rt.title = "graphics.h Canvas"; rt.width = 640; rt.height = 480;
  codedesk_gfx::Cmd2D clr; clr.kind = "clear";
  clr.rgba[0] = 16; clr.rgba[1] = 20; clr.rgba[2] = 28; clr.rgba[3] = 255;
  rt.add2D(clr);
}
inline void initwindow(int w, int h, const char* title = "graphics.h") {
  auto& rt = codedesk_gfx::Runtime::instance();
  rt.mode = "2d"; rt.width = w > 0 ? w : 640; rt.height = h > 0 ? h : 480;
  if (title) rt.title = title;
}
inline void setcolor(int c) { codedesk_bgi::colorToRgba(c, codedesk_gfx::Runtime::instance().cur2dColor); }
inline void setbkcolor(int c) {
  codedesk_gfx::Cmd2D cmd; cmd.kind = "clear";
  codedesk_bgi::colorToRgba(c, cmd.rgba);
  codedesk_gfx::Runtime::instance().add2D(cmd);
}
inline void cleardevice() {
  codedesk_gfx::Cmd2D cmd; cmd.kind = "clear";
  cmd.rgba[0] = 16; cmd.rgba[1] = 20; cmd.rgba[2] = 28; cmd.rgba[3] = 255;
  codedesk_gfx::Runtime::instance().add2D(cmd);
}
inline void line(int x1, int y1, int x2, int y2) {
  auto& rt = codedesk_gfx::Runtime::instance();
  codedesk_gfx::Cmd2D cmd; cmd.kind = "line";
  cmd.x1 = static_cast<float>(x1); cmd.y1 = static_cast<float>(y1);
  cmd.x2 = static_cast<float>(x2); cmd.y2 = static_cast<float>(y2);
  std::memcpy(cmd.rgba, rt.cur2dColor, sizeof(cmd.rgba));
  rt.add2D(cmd);
}
inline void rectangle(int l, int t, int r, int b) {
  auto& rt = codedesk_gfx::Runtime::instance();
  codedesk_gfx::Cmd2D cmd; cmd.kind = "rect";
  cmd.x1 = static_cast<float>(l); cmd.y1 = static_cast<float>(t);
  cmd.w = static_cast<float>(r - l); cmd.h = static_cast<float>(b - t);
  std::memcpy(cmd.rgba, rt.cur2dColor, sizeof(cmd.rgba));
  rt.add2D(cmd);
}
inline void bar(int l, int t, int r, int b) {
  auto& rt = codedesk_gfx::Runtime::instance();
  codedesk_gfx::Cmd2D cmd; cmd.kind = "fillRect";
  cmd.x1 = static_cast<float>(l); cmd.y1 = static_cast<float>(t);
  cmd.w = static_cast<float>(r - l); cmd.h = static_cast<float>(b - t);
  std::memcpy(cmd.rgba, rt.cur2dColor, sizeof(cmd.rgba));
  rt.add2D(cmd);
}
inline void circle(int x, int y, int r) {
  auto& rt = codedesk_gfx::Runtime::instance();
  codedesk_gfx::Cmd2D cmd; cmd.kind = "circle";
  cmd.x1 = static_cast<float>(x); cmd.y1 = static_cast<float>(y); cmd.r = static_cast<float>(r);
  std::memcpy(cmd.rgba, rt.cur2dColor, sizeof(cmd.rgba));
  rt.add2D(cmd);
}
inline void fillellipse(int x, int y, int rx, int ry) {
  auto& rt = codedesk_gfx::Runtime::instance();
  codedesk_gfx::Cmd2D cmd; cmd.kind = "fillCircle";
  cmd.x1 = static_cast<float>(x); cmd.y1 = static_cast<float>(y); cmd.r = static_cast<float>((rx + ry) / 2);
  std::memcpy(cmd.rgba, rt.cur2dColor, sizeof(cmd.rgba));
  rt.add2D(cmd);
}
inline void putpixel(int x, int y, int c) {
  codedesk_gfx::Cmd2D cmd; cmd.kind = "pixel";
  cmd.x1 = static_cast<float>(x); cmd.y1 = static_cast<float>(y);
  codedesk_bgi::colorToRgba(c, cmd.rgba);
  codedesk_gfx::Runtime::instance().add2D(cmd);
}
inline void outtextxy(int x, int y, const char* text) {
  auto& rt = codedesk_gfx::Runtime::instance();
  codedesk_gfx::Cmd2D cmd; cmd.kind = "text";
  cmd.x1 = static_cast<float>(x); cmd.y1 = static_cast<float>(y);
  cmd.text = text ? text : "";
  std::memcpy(cmd.rgba, rt.cur2dColor, sizeof(cmd.rgba));
  rt.add2D(cmd);
}
inline void delay(int ms) { (void)ms; codedesk_gfx::Runtime::instance().commitFrame(); }
inline void closegraph() { codedesk_gfx::Runtime::instance().flush(); }
inline int getch() { return 0; }
#endif
`;

const GLM_HPP = `#ifndef CODEDESK_GLM_HPP
#define CODEDESK_GLM_HPP
#include <algorithm>
#include <cmath>
#include <sstream>
#include <string>
#include <type_traits>

namespace glm {

// Re-export std math/algorithm functions so "using namespace glm; using namespace std;"
// NEVER causes ambiguous overload errors on sin/cos/tan/sqrt/min/max/clamp/abs/pow/etc.!
using std::abs;
using std::acos;
using std::asin;
using std::atan;
using std::ceil;
using std::clamp;
using std::cos;
using std::exp;
using std::floor;
using std::log;
using std::max;
using std::min;
using std::pow;
using std::sin;
using std::sqrt;
using std::tan;

struct vec2;
struct vec3;
struct vec4;
struct dvec2;
struct dvec3;
struct dvec4;
struct mat3;
struct mat4;

struct vec2 {
  union { float x, r, s, u; };
  union { float y, g, t, v; };
  constexpr vec2() : x(0.0f), y(0.0f) {}
  constexpr vec2(float val) : x(val), y(val) {}
  constexpr vec2(float a, float b) : x(a), y(b) {}
  inline vec2(const vec3& v);
  inline vec2(const vec4& v);
  inline vec2(const dvec2& v);
  vec2 operator+(const vec2& o) const { return {x + o.x, y + o.y}; }
  vec2 operator-(const vec2& o) const { return {x - o.x, y - o.y}; }
  vec2 operator-() const { return {-x, -y}; }
  vec2 operator*(float k) const { return {x * k, y * k}; }
  vec2 operator*(const vec2& o) const { return {x * o.x, y * o.y}; }
  vec2 operator/(float k) const { return {x / k, y / k}; }
  vec2 operator/(const vec2& o) const { return {x / o.x, y / o.y}; }
  vec2& operator+=(const vec2& o) { x += o.x; y += o.y; return *this; }
  vec2& operator-=(const vec2& o) { x -= o.x; y -= o.y; return *this; }
  vec2& operator*=(float k) { x *= k; y *= k; return *this; }
  vec2& operator*=(const vec2& o) { x *= o.x; y *= o.y; return *this; }
  vec2& operator/=(float k) { x /= k; y /= k; return *this; }
  bool operator==(const vec2& o) const { return x == o.x && y == o.y; }
  bool operator!=(const vec2& o) const { return !(*this == o); }
  float& operator[](int i) { return i == 0 ? x : y; }
  float operator[](int i) const { return i == 0 ? x : y; }
};

struct vec3 {
  union { float x, r, s; };
  union { float y, g, t; };
  union { float z, b, p; };
  constexpr vec3() : x(0.0f), y(0.0f), z(0.0f) {}
  constexpr vec3(float val) : x(val), y(val), z(val) {}
  constexpr vec3(float a, float b_, float c) : x(a), y(b_), z(c) {}
  constexpr vec3(const vec2& v, float c) : x(v.x), y(v.y), z(c) {}
  inline vec3(const vec4& v);
  inline vec3(const dvec3& v);
  vec3 operator+(const vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
  vec3 operator-(const vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
  vec3 operator-() const { return {-x, -y, -z}; }
  vec3 operator*(float k) const { return {x * k, y * k, z * k}; }
  vec3 operator*(const vec3& o) const { return {x * o.x, y * o.y, z * o.z}; }
  vec3 operator/(float k) const { return {x / k, y / k, z / k}; }
  vec3 operator/(const vec3& o) const { return {x / o.x, y / o.y, z / o.z}; }
  vec3& operator+=(const vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
  vec3& operator-=(const vec3& o) { x -= o.x; y -= o.y; z -= o.z; return *this; }
  vec3& operator*=(float k) { x *= k; y *= k; z *= k; return *this; }
  vec3& operator*=(const vec3& o) { x *= o.x; y *= o.y; z *= o.z; return *this; }
  vec3& operator/=(float k) { x /= k; y /= k; z /= k; return *this; }
  bool operator==(const vec3& o) const { return x == o.x && y == o.y && z == o.z; }
  bool operator!=(const vec3& o) const { return !(*this == o); }
  float& operator[](int i) { return i == 0 ? x : (i == 1 ? y : z); }
  float operator[](int i) const { return i == 0 ? x : (i == 1 ? y : z); }
};

struct vec4 {
  union { float x, r, s; };
  union { float y, g, t; };
  union { float z, b, p; };
  union { float w, a, q; };
  constexpr vec4() : x(0.0f), y(0.0f), z(0.0f), w(0.0f) {}
  constexpr vec4(float val) : x(val), y(val), z(val), w(val) {}
  constexpr vec4(float a_, float b_, float c_, float d_) : x(a_), y(b_), z(c_), w(d_) {}
  constexpr vec4(const vec3& v, float d_) : x(v.x), y(v.y), z(v.z), w(d_) {}
  constexpr vec4(const vec2& v, float c_, float d_) : x(v.x), y(v.y), z(c_), w(d_) {}
  inline vec4(const dvec4& v);
  vec4 operator+(const vec4& o) const { return {x + o.x, y + o.y, z + o.z, w + o.w}; }
  vec4 operator-(const vec4& o) const { return {x - o.x, y - o.y, z - o.z, w - o.w}; }
  vec4 operator-() const { return {-x, -y, -z, -w}; }
  vec4 operator*(float k) const { return {x * k, y * k, z * k, w * k}; }
  vec4 operator*(const vec4& o) const { return {x * o.x, y * o.y, z * o.z, w * o.w}; }
  vec4 operator/(float k) const { return {x / k, y / k, z / k, w / k}; }
  vec4 operator/(const vec4& o) const { return {x / o.x, y / o.y, z / o.z, w / o.w}; }
  vec4& operator+=(const vec4& o) { x += o.x; y += o.y; z += o.z; w += o.w; return *this; }
  vec4& operator-=(const vec4& o) { x -= o.x; y -= o.y; z -= o.z; w -= o.w; return *this; }
  vec4& operator*=(float k) { x *= k; y *= k; z *= k; w *= k; return *this; }
  vec4& operator/=(float k) { x /= k; y /= k; z /= k; w /= k; return *this; }
  bool operator==(const vec4& o) const { return x == o.x && y == o.y && z == o.z && w == o.w; }
  bool operator!=(const vec4& o) const { return !(*this == o); }
  float& operator[](int i) { return i == 0 ? x : (i == 1 ? y : (i == 2 ? z : w)); }
  float operator[](int i) const { return i == 0 ? x : (i == 1 ? y : (i == 2 ? z : w)); }
};

struct dvec2 {
  union { double x, r, s, u; };
  union { double y, g, t, v; };
  constexpr dvec2() : x(0.0), y(0.0) {}
  constexpr dvec2(double val) : x(val), y(val) {}
  constexpr dvec2(double a, double b) : x(a), y(b) {}
  constexpr dvec2(const vec2& v) : x(v.x), y(v.y) {}
  dvec2 operator+(const dvec2& o) const { return {x + o.x, y + o.y}; }
  dvec2 operator-(const dvec2& o) const { return {x - o.x, y - o.y}; }
  dvec2 operator-() const { return {-x, -y}; }
  dvec2 operator*(double k) const { return {x * k, y * k}; }
  dvec2 operator*(const dvec2& o) const { return {x * o.x, y * o.y}; }
  dvec2 operator/(double k) const { return {x / k, y / k}; }
  dvec2 operator/(const dvec2& o) const { return {x / o.x, y / o.y}; }
  dvec2& operator+=(const dvec2& o) { x += o.x; y += o.y; return *this; }
  dvec2& operator-=(const dvec2& o) { x -= o.x; y -= o.y; return *this; }
  dvec2& operator*=(double k) { x *= k; y *= k; return *this; }
  dvec2& operator/=(double k) { x /= k; y /= k; return *this; }
  bool operator==(const dvec2& o) const { return x == o.x && y == o.y; }
  bool operator!=(const dvec2& o) const { return !(*this == o); }
  double& operator[](int i) { return i == 0 ? x : y; }
  double operator[](int i) const { return i == 0 ? x : y; }
};

struct dvec3 {
  union { double x, r, s; };
  union { double y, g, t; };
  union { double z, b, p; };
  constexpr dvec3() : x(0.0), y(0.0), z(0.0) {}
  constexpr dvec3(double val) : x(val), y(val), z(val) {}
  constexpr dvec3(double a, double b_, double c) : x(a), y(b_), z(c) {}
  constexpr dvec3(const dvec2& v, double c) : x(v.x), y(v.y), z(c) {}
  constexpr dvec3(const vec3& v) : x(v.x), y(v.y), z(v.z) {}
  inline dvec3(const dvec4& v);
  dvec3 operator+(const dvec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
  dvec3 operator-(const dvec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
  dvec3 operator-() const { return {-x, -y, -z}; }
  dvec3 operator*(double k) const { return {x * k, y * k, z * k}; }
  dvec3 operator*(const dvec3& o) const { return {x * o.x, y * o.y, z * o.z}; }
  dvec3 operator/(double k) const { return {x / k, y / k, z / k}; }
  dvec3 operator/(const dvec3& o) const { return {x / o.x, y / o.y, z / o.z}; }
  dvec3& operator+=(const dvec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
  dvec3& operator-=(const dvec3& o) { x -= o.x; y -= o.y; z -= o.z; return *this; }
  dvec3& operator*=(double k) { x *= k; y *= k; z *= k; return *this; }
  dvec3& operator/=(double k) { x /= k; y /= k; z /= k; return *this; }
  bool operator==(const dvec3& o) const { return x == o.x && y == o.y && z == o.z; }
  bool operator!=(const dvec3& o) const { return !(*this == o); }
  double& operator[](int i) { return i == 0 ? x : (i == 1 ? y : z); }
  double operator[](int i) const { return i == 0 ? x : (i == 1 ? y : z); }
};

struct dvec4 {
  union { double x, r, s; };
  union { double y, g, t; };
  union { double z, b, p; };
  union { double w, a, q; };
  constexpr dvec4() : x(0.0), y(0.0), z(0.0), w(0.0) {}
  constexpr dvec4(double val) : x(val), y(val), z(val), w(val) {}
  constexpr dvec4(double a_, double b_, double c_, double d_) : x(a_), y(b_), z(c_), w(d_) {}
  constexpr dvec4(const dvec3& v, double d_) : x(v.x), y(v.y), z(v.z), w(d_) {}
  constexpr dvec4(const vec4& v) : x(v.x), y(v.y), z(v.z), w(v.w) {}
  dvec4 operator+(const dvec4& o) const { return {x + o.x, y + o.y, z + o.z, w + o.w}; }
  dvec4 operator-(const dvec4& o) const { return {x - o.x, y - o.y, z - o.z, w - o.w}; }
  dvec4 operator-() const { return {-x, -y, -z, -w}; }
  dvec4 operator*(double k) const { return {x * k, y * k, z * k, w * k}; }
  dvec4 operator/(double k) const { return {x / k, y / k, z / k, w / k}; }
  dvec4& operator+=(const dvec4& o) { x += o.x; y += o.y; z += o.z; w += o.w; return *this; }
  dvec4& operator-=(const dvec4& o) { x -= o.x; y -= o.y; z -= o.z; w -= o.w; return *this; }
  dvec4& operator*=(double k) { x *= k; y *= k; z *= k; w *= k; return *this; }
  double& operator[](int i) { return i == 0 ? x : (i == 1 ? y : (i == 2 ? z : w)); }
  double operator[](int i) const { return i == 0 ? x : (i == 1 ? y : (i == 2 ? z : w)); }
};

inline vec2::vec2(const vec3& v) : x(v.x), y(v.y) {}
inline vec2::vec2(const vec4& v) : x(v.x), y(v.y) {}
inline vec2::vec2(const dvec2& v) : x(static_cast<float>(v.x)), y(static_cast<float>(v.y)) {}
inline vec3::vec3(const vec4& v) : x(v.x), y(v.y), z(v.z) {}
inline vec3::vec3(const dvec3& v) : x(static_cast<float>(v.x)), y(static_cast<float>(v.y)), z(static_cast<float>(v.z)) {}
inline vec4::vec4(const dvec4& v) : x(static_cast<float>(v.x)), y(static_cast<float>(v.y)), z(static_cast<float>(v.z)), w(static_cast<float>(v.w)) {}
inline dvec3::dvec3(const dvec4& v) : x(v.x), y(v.y), z(v.z) {}

inline vec2 operator*(float s, const vec2& v) { return {v.x * s, v.y * s}; }
inline vec3 operator*(float s, const vec3& v) { return {v.x * s, v.y * s, v.z * s}; }
inline vec4 operator*(float s, const vec4& v) { return {v.x * s, v.y * s, v.z * s, v.w * s}; }
inline dvec2 operator*(double s, const dvec2& v) { return {v.x * s, v.y * s}; }
inline dvec3 operator*(double s, const dvec3& v) { return {v.x * s, v.y * s, v.z * s}; }
inline dvec4 operator*(double s, const dvec4& v) { return {v.x * s, v.y * s, v.z * s, v.w * s}; }

struct ivec2 { int x = 0, y = 0; constexpr ivec2(int v = 0) : x(v), y(v) {} constexpr ivec2(int a, int b) : x(a), y(b) {} };
struct ivec3 { int x = 0, y = 0, z = 0; constexpr ivec3(int v = 0) : x(v), y(v), z(v) {} constexpr ivec3(int a, int b, int c) : x(a), y(b), z(c) {} };
struct ivec4 { int x = 0, y = 0, z = 0, w = 0; constexpr ivec4(int v = 0) : x(v), y(v), z(v), w(v) {} constexpr ivec4(int a, int b, int c, int d) : x(a), y(b), z(c), w(d) {} };
struct uvec2 { unsigned int x = 0, y = 0; constexpr uvec2(unsigned int v = 0) : x(v), y(v) {} constexpr uvec2(unsigned int a, unsigned int b) : x(a), y(b) {} };
struct uvec3 { unsigned int x = 0, y = 0, z = 0; constexpr uvec3(unsigned int v = 0) : x(v), y(v), z(v) {} constexpr uvec3(unsigned int a, unsigned int b, unsigned int c) : x(a), y(b), z(c) {} };

struct quat {
  float w = 1.0f, x = 0.0f, y = 0.0f, z = 0.0f;
  constexpr quat() = default;
  constexpr quat(float w_, float x_, float y_, float z_) : w(w_), x(x_), y(y_), z(z_) {}
};

struct mat3 {
  float m[9];
  mat3(float diag = 1.0f) {
    for (int i = 0; i < 9; ++i) m[i] = 0.0f;
    m[0] = m[4] = m[8] = diag;
  }
  mat3(const vec3& c0, const vec3& c1, const vec3& c2) {
    m[0] = c0.x; m[1] = c0.y; m[2] = c0.z;
    m[3] = c1.x; m[4] = c1.y; m[5] = c1.z;
    m[6] = c2.x; m[7] = c2.y; m[8] = c2.z;
  }
  inline mat3(const mat4& m4);
  vec3 operator*(const vec3& v) const {
    return {
      m[0]*v.x + m[3]*v.y + m[6]*v.z,
      m[1]*v.x + m[4]*v.y + m[7]*v.z,
      m[2]*v.x + m[5]*v.y + m[8]*v.z
    };
  }
  mat3 operator*(const mat3& b) const {
    mat3 r(0.0f);
    for (int c = 0; c < 3; ++c)
      for (int row = 0; row < 3; ++row)
        for (int k = 0; k < 3; ++k)
          r.m[c * 3 + row] += m[k * 3 + row] * b.m[c * 3 + k];
    return r;
  }
};

struct mat4 {
  float m[16];
  mat4(float diag = 1.0f) {
    for (int i = 0; i < 16; ++i) m[i] = 0.0f;
    m[0] = m[5] = m[10] = m[15] = diag;
  }
  mat4(const mat3& m3) {
    for (int i = 0; i < 16; ++i) m[i] = 0.0f;
    m[0] = m3.m[0]; m[1] = m3.m[1]; m[2] = m3.m[2];
    m[4] = m3.m[3]; m[5] = m3.m[4]; m[6] = m3.m[5];
    m[8] = m3.m[6]; m[9] = m3.m[7]; m[10] = m3.m[8];
    m[15] = 1.0f;
  }
  mat4 operator*(const mat4& b) const {
    mat4 r(0.0f);
    for (int c = 0; c < 4; ++c)
      for (int row = 0; row < 4; ++row)
        for (int k = 0; k < 4; ++k)
          r.m[c * 4 + row] += m[k * 4 + row] * b.m[c * 4 + k];
    return r;
  }
  vec4 operator*(const vec4& v) const {
    return {
      m[0]*v.x + m[4]*v.y + m[8]*v.z + m[12]*v.w,
      m[1]*v.x + m[5]*v.y + m[9]*v.z + m[13]*v.w,
      m[2]*v.x + m[6]*v.y + m[10]*v.z + m[14]*v.w,
      m[3]*v.x + m[7]*v.y + m[11]*v.z + m[15]*v.w
    };
  }
};

inline mat3::mat3(const mat4& m4) {
  m[0] = m4.m[0]; m[1] = m4.m[1]; m[2] = m4.m[2];
  m[3] = m4.m[4]; m[4] = m4.m[5]; m[5] = m4.m[6];
  m[6] = m4.m[8]; m[7] = m4.m[9]; m[8] = m4.m[10];
}

// Mixed-type scalar clamp helper (ONLY enabled when types differ, so it never collides with std::clamp)
template <typename T, typename U, typename V,
  typename = std::enable_if_t<std::is_arithmetic_v<T> && std::is_arithmetic_v<U> && std::is_arithmetic_v<V> &&
    !(std::is_same_v<T, U> && std::is_same_v<T, V>)>>
inline auto clamp(T x, U minVal, V maxVal) {
  using R = std::common_type_t<T, U, V>;
  R rx = static_cast<R>(x), rlo = static_cast<R>(minVal), rhi = static_cast<R>(maxVal);
  return rx < rlo ? rlo : (rx > rhi ? rhi : rx);
}

// Vector-only overloads (never collide with std scalar math!)
inline vec2 clamp(const vec2& v, float lo, float hi) { return {std::clamp(v.x, lo, hi), std::clamp(v.y, lo, hi)}; }
inline vec3 clamp(const vec3& v, float lo, float hi) { return {std::clamp(v.x, lo, hi), std::clamp(v.y, lo, hi), std::clamp(v.z, lo, hi)}; }
inline vec4 clamp(const vec4& v, float lo, float hi) { return {std::clamp(v.x, lo, hi), std::clamp(v.y, lo, hi), std::clamp(v.z, lo, hi), std::clamp(v.w, lo, hi)}; }
inline dvec3 clamp(const dvec3& v, double lo, double hi) { return {std::clamp(v.x, lo, hi), std::clamp(v.y, lo, hi), std::clamp(v.z, lo, hi)}; }

inline vec2 min(const vec2& a, const vec2& b) { return {std::min(a.x, b.x), std::min(a.y, b.y)}; }
inline vec2 max(const vec2& a, const vec2& b) { return {std::max(a.x, b.x), std::max(a.y, b.y)}; }
inline vec3 min(const vec3& a, const vec3& b) { return {std::min(a.x, b.x), std::min(a.y, b.y), std::min(a.z, b.z)}; }
inline vec3 max(const vec3& a, const vec3& b) { return {std::max(a.x, b.x), std::max(a.y, b.y), std::max(a.z, b.z)}; }
inline vec3 min(const vec3& a, float b) { return {std::min(a.x, b), std::min(a.y, b), std::min(a.z, b)}; }
inline vec3 max(const vec3& a, float b) { return {std::max(a.x, b), std::max(a.y, b), std::max(a.z, b)}; }
inline vec4 min(const vec4& a, const vec4& b) { return {std::min(a.x, b.x), std::min(a.y, b.y), std::min(a.z, b.z), std::min(a.w, b.w)}; }
inline vec4 max(const vec4& a, const vec4& b) { return {std::max(a.x, b.x), std::max(a.y, b.y), std::max(a.z, b.z), std::max(a.w, b.w)}; }

inline vec2 abs(const vec2& v) { return {std::fabs(v.x), std::fabs(v.y)}; }
inline vec3 abs(const vec3& v) { return {std::fabs(v.x), std::fabs(v.y), std::fabs(v.z)}; }
inline vec4 abs(const vec4& v) { return {std::fabs(v.x), std::fabs(v.y), std::fabs(v.z), std::fabs(v.w)}; }
inline dvec3 abs(const dvec3& v) { return {std::fabs(v.x), std::fabs(v.y), std::fabs(v.z)}; }

inline vec2 sqrt(const vec2& v) { return {std::sqrt(v.x), std::sqrt(v.y)}; }
inline vec3 sqrt(const vec3& v) { return {std::sqrt(v.x), std::sqrt(v.y), std::sqrt(v.z)}; }
inline vec3 pow(const vec3& v, const vec3& e) { return {std::pow(v.x, e.x), std::pow(v.y, e.y), std::pow(v.z, e.z)}; }
inline vec3 exp(const vec3& v) { return {std::exp(v.x), std::exp(v.y), std::exp(v.z)}; }
inline vec3 floor(const vec3& v) { return {std::floor(v.x), std::floor(v.y), std::floor(v.z)}; }
inline vec3 ceil(const vec3& v) { return {std::ceil(v.x), std::ceil(v.y), std::ceil(v.z)}; }

inline float atan(float y, float x) { return std::atan2(y, x); }
inline double atan(double y, double x) { return std::atan2(y, x); }

template <typename T>
inline T mix(const T& x, const T& y, float a) { return x * (1.0f - a) + y * a; }
inline double mix(double x, double y, double a) { return x * (1.0 - a) + y * a; }
inline dvec3 mix(const dvec3& x, const dvec3& y, double a) { return x * (1.0 - a) + y * a; }

inline float fract(float x) { return x - std::floor(x); }
inline double fract(double x) { return x - std::floor(x); }
inline float mod(float x, float y) { return x - y * std::floor(x / y); }
inline double mod(double x, double y) { return x - y * std::floor(x / y); }
inline float sign(float x) { return x > 0.0f ? 1.0f : (x < 0.0f ? -1.0f : 0.0f); }
inline double sign(double x) { return x > 0.0 ? 1.0 : (x < 0.0 ? -1.0 : 0.0); }
inline float step(float edge, float x) { return x < edge ? 0.0f : 1.0f; }
inline float smoothstep(float edge0, float edge1, float x) {
  float t = std::clamp((x - edge0) / (edge1 - edge0), 0.0f, 1.0f);
  return t * t * (3.0f - 2.0f * t);
}
inline float radians(float deg) { return deg * 3.14159265358979323846f / 180.0f; }
inline double radians(double deg) { return deg * 3.14159265358979323846 / 180.0; }
inline float degrees(float rad) { return rad * 180.0f / 3.14159265358979323846f; }
inline double degrees(double rad) { return rad * 180.0 / 3.14159265358979323846; }

inline float dot(const vec2& a, const vec2& b) { return a.x*b.x + a.y*b.y; }
inline float dot(const vec3& a, const vec3& b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
inline float dot(const vec4& a, const vec4& b) { return a.x*b.x + a.y*b.y + a.z*b.z + a.w*b.w; }
inline double dot(const dvec2& a, const dvec2& b) { return a.x*b.x + a.y*b.y; }
inline double dot(const dvec3& a, const dvec3& b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
inline double dot(const dvec4& a, const dvec4& b) { return a.x*b.x + a.y*b.y + a.z*b.z + a.w*b.w; }

inline float length2(const vec2& v) { return dot(v, v); }
inline float length2(const vec3& v) { return dot(v, v); }
inline float length2(const vec4& v) { return dot(v, v); }
inline double length2(const dvec2& v) { return dot(v, v); }
inline double length2(const dvec3& v) { return dot(v, v); }

inline float length(const vec2& v) { return std::sqrt(dot(v, v)); }
inline float length(const vec3& v) { return std::sqrt(dot(v, v)); }
inline float length(const vec4& v) { return std::sqrt(dot(v, v)); }
inline double length(const dvec2& v) { return std::sqrt(dot(v, v)); }
inline double length(const dvec3& v) { return std::sqrt(dot(v, v)); }
inline double length(const dvec4& v) { return std::sqrt(dot(v, v)); }

inline float distance(const vec2& a, const vec2& b) { return length(a - b); }
inline float distance(const vec3& a, const vec3& b) { return length(a - b); }
inline float distance(const vec4& a, const vec4& b) { return length(a - b); }
inline double distance(const dvec2& a, const dvec2& b) { return length(a - b); }
inline double distance(const dvec3& a, const dvec3& b) { return length(a - b); }
inline float distance2(const vec3& a, const vec3& b) { return length2(a - b); }
inline double distance2(const dvec3& a, const dvec3& b) { return length2(a - b); }

inline vec2 normalize(const vec2& v) { float l = length(v); return l > 1e-6f ? v / l : vec2(0.0f); }
inline vec3 normalize(const vec3& v) { float l = length(v); return l > 1e-6f ? v / l : vec3(0.0f); }
inline vec4 normalize(const vec4& v) { float l = length(v); return l > 1e-6f ? v / l : vec4(0.0f); }
inline dvec2 normalize(const dvec2& v) { double l = length(v); return l > 1e-12 ? v / l : dvec2(0.0); }
inline dvec3 normalize(const dvec3& v) { double l = length(v); return l > 1e-12 ? v / l : dvec3(0.0); }

inline vec3 cross(const vec3& a, const vec3& b) {
  return {a.y*b.z - a.z*b.y, a.z*b.x - a.x*b.z, a.x*b.y - a.y*b.x};
}
inline dvec3 cross(const dvec3& a, const dvec3& b) {
  return {a.y*b.z - a.z*b.y, a.z*b.x - a.x*b.z, a.x*b.y - a.y*b.x};
}
inline vec3 reflect(const vec3& I, const vec3& N) { return I - N * (2.0f * dot(N, I)); }
inline vec3 refract(const vec3& I, const vec3& N, float eta) {
  float ndoti = dot(N, I);
  float k = 1.0f - eta * eta * (1.0f - ndoti * ndoti);
  if (k < 0.0f) return vec3(0.0f);
  return I * eta - N * (eta * ndoti + std::sqrt(k));
}

inline mat4 transpose(const mat4& a) {
  mat4 r(0.0f);
  for (int c = 0; c < 4; ++c)
    for (int row = 0; row < 4; ++row)
      r.m[row * 4 + c] = a.m[c * 4 + row];
  return r;
}
inline mat3 transpose(const mat3& a) {
  mat3 r(0.0f);
  for (int c = 0; c < 3; ++c)
    for (int row = 0; row < 3; ++row)
      r.m[row * 3 + c] = a.m[c * 3 + row];
  return r;
}
inline mat4 inverse(const mat4& a) {
  const float* m = a.m;
  float inv[16];
  inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
  inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
  inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
  inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
  inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
  inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
  inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
  inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
  inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
  inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
  inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
  inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
  inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
  inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
  inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
  inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
  float det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
  mat4 out(1.0f);
  if (std::fabs(det) > 1e-12f) {
    float invDet = 1.0f / det;
    for (int i = 0; i < 16; ++i) out.m[i] = inv[i] * invDet;
  }
  return out;
}
inline mat4 translate(const mat4& base, const vec3& v) {
  mat4 t(1.0f); t.m[12] = v.x; t.m[13] = v.y; t.m[14] = v.z;
  return base * t;
}
inline mat4 scale(const mat4& base, const vec3& v) {
  mat4 s(1.0f); s.m[0] = v.x; s.m[5] = v.y; s.m[10] = v.z;
  return base * s;
}
inline mat4 rotate(const mat4& base, float angleRad, const vec3& axis) {
  vec3 a = normalize(axis);
  float c = std::cos(angleRad), s = std::sin(angleRad), ic = 1.0f - c;
  mat4 r(1.0f);
  r.m[0] = a.x*a.x*ic + c;     r.m[4] = a.x*a.y*ic - a.z*s; r.m[8]  = a.x*a.z*ic + a.y*s;
  r.m[1] = a.y*a.x*ic + a.z*s; r.m[5] = a.y*a.y*ic + c;     r.m[9]  = a.y*a.z*ic - a.x*s;
  r.m[2] = a.z*a.x*ic - a.y*s; r.m[6] = a.z*a.y*ic + a.x*s; r.m[10] = a.z*a.z*ic + c;
  return base * r;
}
inline vec3 rotate(const vec3& v, float angleRad, const vec3& axis) {
  mat4 r = rotate(mat4(1.0f), angleRad, axis);
  vec4 res = r * vec4(v, 1.0f);
  return vec3(res.x, res.y, res.z);
}
inline mat4 perspective(float fovy, float aspect, float zNear, float zFar) {
  float tanHalf = std::tan(fovy * 0.5f);
  mat4 r(0.0f);
  r.m[0] = 1.0f / (aspect * tanHalf);
  r.m[5] = 1.0f / tanHalf;
  r.m[10] = -(zFar + zNear) / (zFar - zNear);
  r.m[11] = -1.0f;
  r.m[14] = -(2.0f * zFar * zNear) / (zFar - zNear);
  return r;
}
inline mat4 ortho(float left, float right, float bottom, float top, float zNear = -1.0f, float zFar = 1.0f) {
  mat4 r(1.0f);
  r.m[0] = 2.0f / (right - left);
  r.m[5] = 2.0f / (top - bottom);
  r.m[10] = -2.0f / (zFar - zNear);
  r.m[12] = -(right + left) / (right - left);
  r.m[13] = -(top + bottom) / (top - bottom);
  r.m[14] = -(zFar + zNear) / (zFar - zNear);
  return r;
}
inline mat4 lookAt(const vec3& eye, const vec3& center, const vec3& up) {
  vec3 f = normalize(center - eye);
  vec3 s = normalize(cross(f, up));
  vec3 u = cross(s, f);
  mat4 r(1.0f);
  r.m[0] = s.x; r.m[4] = s.y; r.m[8]  = s.z; r.m[12] = -dot(s, eye);
  r.m[1] = u.x; r.m[5] = u.y; r.m[9]  = u.z; r.m[13] = -dot(u, eye);
  r.m[2] = -f.x; r.m[6] = -f.y; r.m[10] = -f.z; r.m[14] = dot(f, eye);
  return r;
}
inline const float* value_ptr(const mat4& m) { return m.m; }
inline const float* value_ptr(const mat3& m) { return m.m; }
inline const float* value_ptr(const vec2& v) { return &v.x; }
inline const float* value_ptr(const vec3& v) { return &v.x; }
inline const float* value_ptr(const vec4& v) { return &v.x; }

inline std::string to_string(const vec3& v) {
  std::ostringstream oss;
  oss << "vec3(" << v.x << ", " << v.y << ", " << v.z << ")";
  return oss.str();
}
inline std::string to_string(const vec4& v) {
  std::ostringstream oss;
  oss << "vec4(" << v.x << ", " << v.y << ", " << v.z << ", " << v.w << ")";
  return oss.str();
}

template <typename T = float>
inline constexpr T pi() { return static_cast<T>(3.14159265358979323846); }

} // namespace glm
#endif
`;

const CODEDESK_CANVAS3D_HPP = `#ifndef CODEDESK_CANVAS3D_HPP
#define CODEDESK_CANVAS3D_HPP
${CODEDESK_GFX_CORE_HPP}

namespace codedesk {

class Scene3D {
public:
  explicit Scene3D(const std::string& title = "C++ 3D Simulation", int fps = 24) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.mode = "3d";
    rt.title = title;
    rt.fps = fps > 0 ? fps : 24;
  }

  void setBackground(float r, float g, float b) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.bg[0] = r; rt.bg[1] = g; rt.bg[2] = b;
  }

  void setCamera(float px, float py, float pz, float tx = 0.0f, float ty = 0.0f, float tz = 0.0f) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.hasCustomCamera = true;
    rt.camPos[0] = px; rt.camPos[1] = py; rt.camPos[2] = pz;
    rt.camTarget[0] = tx; rt.camTarget[1] = ty; rt.camTarget[2] = tz;
  }

  void addCube(float x, float y, float z, float size, float r, float g, float b, bool wire = false) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.pushMatrix();
    rt.loadIdentity();
    rt.translate(x, y, z);
    rt.curColor[0] = r; rt.curColor[1] = g; rt.curColor[2] = b;
    rt.addPrimitive("cube", size, 0.5f, 1.0f, 0.1f, wire);
    rt.popMatrix();
  }

  void addSphere(float x, float y, float z, float radius, float r, float g, float b, bool wire = false) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.pushMatrix();
    rt.loadIdentity();
    rt.translate(x, y, z);
    rt.curColor[0] = r; rt.curColor[1] = g; rt.curColor[2] = b;
    rt.addPrimitive("sphere", 1.0f, radius, 1.0f, 0.1f, wire);
    rt.popMatrix();
  }

  void addCone(float x, float y, float z, float radius, float height, float r, float g, float b) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.pushMatrix();
    rt.loadIdentity();
    rt.translate(x, y, z);
    rt.curColor[0] = r; rt.curColor[1] = g; rt.curColor[2] = b;
    rt.addPrimitive("cone", 1.0f, radius, height, 0.1f, false);
    rt.popMatrix();
  }

  void addCylinder(float x, float y, float z, float radius, float height, float r, float g, float b) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.pushMatrix();
    rt.loadIdentity();
    rt.translate(x, y, z);
    rt.curColor[0] = r; rt.curColor[1] = g; rt.curColor[2] = b;
    rt.addPrimitive("cylinder", 1.0f, radius, height, 0.1f, false);
    rt.popMatrix();
  }

  void addTorus(float x, float y, float z, float radius, float tube, float r, float g, float b) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.pushMatrix();
    rt.loadIdentity();
    rt.translate(x, y, z);
    rt.curColor[0] = r; rt.curColor[1] = g; rt.curColor[2] = b;
    rt.addPrimitive("torus", 1.0f, radius, 1.0f, tube, false);
    rt.popMatrix();
  }

  void addPlane(float x, float y, float z, float width, float depth, float r, float g, float b) {
    auto& rt = codedesk_gfx::Runtime::instance();
    rt.pushMatrix();
    rt.loadIdentity();
    rt.translate(x, y, z);
    rt.scale(width, 1.0f, depth);
    rt.curColor[0] = r; rt.curColor[1] = g; rt.curColor[2] = b;
    rt.addPrimitive("plane", 1.0f, 0.5f, 1.0f, 0.1f, false);
    rt.popMatrix();
  }

  void nextFrame() {
    codedesk_gfx::Runtime::instance().commitFrame();
  }

  void render() {
    codedesk_gfx::Runtime::instance().flush();
  }
};

} // namespace codedesk
#endif
`;

const CONIO_H = `#ifndef CODEDESK_CONIO_H
#define CODEDESK_CONIO_H
#include <cstdio>
inline int getch() { return 0; }
inline int getche() { return 0; }
inline int kbhit() { return 0; }
inline void clrscr() {}
#endif
`;

const OMP_H = `#ifndef CODEDESK_OMP_H
#define CODEDESK_OMP_H
#include <chrono>
inline int omp_get_max_threads() { return 1; }
inline int omp_get_num_threads() { return 1; }
inline int omp_get_thread_num() { return 0; }
inline void omp_set_num_threads(int n) { (void)n; }
inline double omp_get_wtime() {
  using clk = std::chrono::steady_clock;
  return std::chrono::duration<double>(clk::now().time_since_epoch()).count();
}
#endif
`;

const MUJOCO_H = `#ifndef CODEDESK_MUJOCO_H
#define CODEDESK_MUJOCO_H
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

typedef double mjtNum;
typedef unsigned char mjtByte;

enum mjtObj {
  mjOBJ_UNKNOWN = 0, mjOBJ_BODY = 1, mjOBJ_XBODY = 2, mjOBJ_JOINT = 3,
  mjOBJ_DOF = 4, mjOBJ_GEOM = 5, mjOBJ_SITE = 6, mjOBJ_CAMERA = 7,
  mjOBJ_LIGHT = 8, mjOBJ_MESH = 10, mjOBJ_TENDON = 18, mjOBJ_ACTUATOR = 19,
  mjOBJ_SENSOR = 20, mjOBJ_KEY = 24
};

struct mjVFS { int nfile = 0; };
struct mjOption { mjtNum timestep = 0.002; mjtNum gravity[3] = {0.0, 0.0, -9.81}; };

struct mjModel {
  int nq = 16;
  int nv = 16;
  int nu = 12;
  int nbody = 8;
  int njnt = 8;
  int ngeom = 12;
  int nsite = 0;
  int ntendon = 0;
  int nkey = 0;
  mjOption opt;
  std::string _xml;
  std::string _entryPath;
  std::string _title;
  bool _emitted = false;
};

struct mjData {
  mjtNum time = 0.0;
  int ncon = 0;
  std::vector<mjtNum> _qpos;
  std::vector<mjtNum> _qvel;
  std::vector<mjtNum> _ctrl;
  std::vector<mjtNum> _xpos;
  mjtNum* qpos = nullptr;
  mjtNum* qvel = nullptr;
  mjtNum* ctrl = nullptr;
  mjtNum* xpos = nullptr;
};

namespace codedesk_mj {
  inline std::string escapeJson(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 32);
    for (unsigned char c : s) {
      if (c == '"') out += "\\\\\\"";
      else if (c == '\\\\') out += "\\\\\\\\";
      else if (c == '\\n') out += "\\\\n";
      else if (c == '\\r') out += "\\\\r";
      else if (c == '\\t') out += "\\\\t";
      else if (c >= 32) out += static_cast<char>(c);
    }
    return out;
  }

  inline void emitScene(mjModel* m, mjData* d = nullptr) {
    if (!m || m->_emitted || m->_xml.empty()) return;
    m->_emitted = true;
    std::ostringstream oss;
    oss << "\\n${CODEDESK_GFX_BEGIN}\\n";
    oss << "{\\"mode\\":\\"mujoco\\",\\"title\\":\\"MuJoCo C++ · "
        << escapeJson(m->_title.empty() ? "Robot Simulation" : m->_title)
        << "\\",\\"frames\\":[],\\"mujoco\\":{\\"xml\\":\\"" << escapeJson(m->_xml)
        << "\\",\\"entryPath\\":\\"" << escapeJson(m->_entryPath.empty() ? "model.xml" : m->_entryPath)
        << "\\",\\"autoDemo\\":true";
    if (d && !d->_ctrl.empty()) {
      oss << ",\\"initialCtrl\\":[";
      for (size_t i = 0; i < d->_ctrl.size(); ++i) {
        if (i > 0) oss << ",";
        oss << d->_ctrl[i];
      }
      oss << "]";
    }
    oss << "}}\\n${CODEDESK_GFX_END}\\n";
    std::cout << oss.str() << std::flush;
  }

  inline std::string defaultRobotXml() {
    return "<mujoco model=\\"cpp_arm\\"><option timestep=\\"0.002\\" gravity=\\"0 0 -9.81\\"/>"
           "<worldbody><light pos=\\"1 -2 4\\" dir=\\"-0.2 0.4 -1\\" directional=\\"true\\"/>"
           "<geom name=\\"floor\\" type=\\"plane\\" size=\\"6 6 0.1\\" rgba=\\"0.18 0.22 0.28 1\\"/>"
           "<body name=\\"base\\" pos=\\"0 0 0.2\\"><geom type=\\"cylinder\\" size=\\"0.14 0.12\\" rgba=\\"0.22 0.26 0.34 1\\"/>"
           "<body name=\\"arm1\\" pos=\\"0 0 0.12\\"><joint name=\\"j1\\" type=\\"hinge\\" axis=\\"0 0 1\\" damping=\\"0.6\\"/>"
           "<geom type=\\"capsule\\" fromto=\\"0 0 0 0 0 0.42\\" size=\\"0.05\\" rgba=\\"0.20 0.66 0.96 1\\"/>"
           "<body name=\\"arm2\\" pos=\\"0 0 0.42\\"><joint name=\\"j2\\" type=\\"hinge\\" axis=\\"0 1 0\\" damping=\\"0.5\\"/>"
           "<geom type=\\"capsule\\" fromto=\\"0 0 0 0.38 0 0\\" size=\\"0.042\\" rgba=\\"0.96 0.62 0.18 1\\"/>"
           "</body></body></body></worldbody>"
           "<actuator><motor name=\\"base_motor\\" joint=\\"j1\\" gear=\\"40\\" ctrllimited=\\"true\\" ctrlrange=\\"-1 1\\"/>"
           "<motor name=\\"elbow_motor\\" joint=\\"j2\\" gear=\\"35\\" ctrllimited=\\"true\\" ctrlrange=\\"-1 1\\"/></actuator></mujoco>";
  }
}

inline mjModel* mj_loadXML(const char* filename, const mjVFS* vfs, char* error, int error_sz) {
  (void)vfs;
  auto* m = new mjModel();
  if (filename && filename[0] != '\\0') {
    m->_entryPath = filename;
    std::ifstream ifs(filename);
    if (ifs.good()) {
      std::ostringstream ss;
      ss << ifs.rdbuf();
      m->_xml = ss.str();
    } else if (std::strstr(filename, "<mujoco") != nullptr) {
      m->_xml = filename;
      m->_entryPath = "inline_model.xml";
    } else {
      m->_xml = codedesk_mj::defaultRobotXml();
      if (error && error_sz > 0) error[0] = '\\0';
    }
    m->_title = m->_entryPath;
  } else {
    m->_xml = codedesk_mj::defaultRobotXml();
    m->_title = "robot.xml";
  }
  return m;
}

inline mjModel* mj_loadXMLString(const char* xml, char* error = nullptr, int error_sz = 0) {
  (void)error; (void)error_sz;
  auto* m = new mjModel();
  m->_xml = (xml && xml[0]) ? std::string(xml) : codedesk_mj::defaultRobotXml();
  m->_entryPath = "inline_model.xml";
  m->_title = "C++ MJCF Model";
  return m;
}

inline mjData* mj_makeData(const mjModel* m) {
  auto* d = new mjData();
  int nq = m ? m->nq : 16;
  int nv = m ? m->nv : 16;
  int nu = m ? m->nu : 12;
  int nb = m ? m->nbody : 8;
  d->_qpos.assign(static_cast<size_t>(nq), 0.0);
  d->_qvel.assign(static_cast<size_t>(nv), 0.0);
  d->_ctrl.assign(static_cast<size_t>(nu), 0.0);
  d->_xpos.assign(static_cast<size_t>(nb * 3), 0.0);
  d->qpos = d->_qpos.data();
  d->qvel = d->_qvel.data();
  d->ctrl = d->_ctrl.data();
  d->xpos = d->_xpos.data();
  return d;
}

inline void mj_step(const mjModel* m, mjData* d) {
  if (!m || !d) return;
  d->time += m->opt.timestep;
  for (int i = 0; i < m->nu && i < m->nq; ++i) {
    d->qvel[i] = d->qvel[i] * 0.99 + d->ctrl[i] * m->opt.timestep;
    d->qpos[i] += d->qvel[i] * m->opt.timestep;
  }
}

inline void mj_forward(const mjModel* m, mjData* d) { (void)m; (void)d; }
inline void mj_resetData(const mjModel* m, mjData* d) {
  (void)m;
  if (!d) return;
  d->time = 0.0;
  std::fill(d->_qpos.begin(), d->_qpos.end(), 0.0);
  std::fill(d->_qvel.begin(), d->_qvel.end(), 0.0);
  std::fill(d->_ctrl.begin(), d->_ctrl.end(), 0.0);
}
inline int mj_name2id(const mjModel* m, int type, const char* name) { (void)m; (void)type; (void)name; return 0; }
inline const char* mj_id2name(const mjModel* m, int type, int id) { (void)m; (void)type; (void)id; return ""; }

inline void mj_render(mjModel* m, mjData* d = nullptr) {
  codedesk_mj::emitScene(m, d);
}

inline void mj_deleteData(mjData* d) { delete d; }
inline void mj_deleteModel(mjModel* m) {
  if (m) {
    codedesk_mj::emitScene(m, nullptr);
    delete m;
  }
}
#endif
`;

export const CPP_VIRTUAL_HEADERS: Record<string, string> = {
  'gl/glew.h': GL_GLEW_H,
  'glew.h': GL_GLEW_H,
  'glad/glad.h': GL_GLEW_H,
  'gl/gl.h': GL_BASE_H,
  'opengl/gl.h': GL_BASE_H,
  'gl/glu.h': GL_GLU_H,
  'opengl/glu.h': GL_GLU_H,
  'gl/glut.h': GL_GLUT_H,
  'gl/freeglut.h': GL_GLUT_H,
  'glut/glut.h': GL_GLUT_H,
  'freeglut.h': GL_GLUT_H,
  'glfw/glfw3.h': GLFW_H,
  'glfw3.h': GLFW_H,
  'sdl2/sdl.h': SDL2_H,
  'sdl.h': SDL2_H,
  'graphics.h': GRAPHICS_BGI_H,
  'glm/glm.hpp': GLM_HPP,
  'glm/vec2.hpp': GLM_HPP,
  'glm/vec3.hpp': GLM_HPP,
  'glm/vec4.hpp': GLM_HPP,
  'glm/mat3x3.hpp': GLM_HPP,
  'glm/mat4x4.hpp': GLM_HPP,
  'glm/ext.hpp': GLM_HPP,
  'glm/common.hpp': GLM_HPP,
  'glm/geometric.hpp': GLM_HPP,
  'glm/trigonometric.hpp': GLM_HPP,
  'glm/gtc/matrix_transform.hpp': GLM_HPP,
  'glm/gtc/type_ptr.hpp': GLM_HPP,
  'glm/gtc/constants.hpp': GLM_HPP,
  'glm/gtc/quaternion.hpp': GLM_HPP,
  'glm/gtx/transform.hpp': GLM_HPP,
  'glm/gtx/quaternion.hpp': GLM_HPP,
  'glm/gtx/norm.hpp': GLM_HPP,
  'glm/gtx/rotate_vector.hpp': GLM_HPP,
  'glm/gtx/string_cast.hpp': GLM_HPP,
  'codedesk/canvas3d.hpp': CODEDESK_CANVAS3D_HPP,
  'canvas3d.hpp': CODEDESK_CANVAS3D_HPP,
  'mujoco/mujoco.h': MUJOCO_H,
  'mujoco.h': MUJOCO_H,
  'conio.h': CONIO_H,
  'omp.h': OMP_H,
};

export const SUPPORTED_VIRTUAL_HEADER_NAMES = [
  'GL/glew.h',
  'GL/gl.h',
  'GL/glu.h',
  'GL/glut.h',
  'GLFW/glfw3.h',
  'glad/glad.h',
  'SDL2/SDL.h',
  'graphics.h',
  'glm/glm.hpp',
  'codedesk/canvas3d.hpp',
  'mujoco/mujoco.h',
  'conio.h',
  'omp.h',
];
