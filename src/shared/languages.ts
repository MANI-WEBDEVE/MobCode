import { createStarterNotebookJson } from './notebook.ts';

export type LanguageId =
  | 'cpp'
  | 'c'
  | 'python'
  | 'ipynb'
  | 'javascript'
  | 'typescript'
  | 'html'
  | 'css'
  | 'json'
  | 'markdown'
  | 'sql'
  | 'java'
  | 'rust'
  | 'xml'
  | 'plaintext';

export type CppStandard = 'c++17' | 'c++20' | 'c++23';

export interface LanguageInfo {
  id: LanguageId;
  label: string;
  shortLabel: string;
  extensions: string[];
  color: string;
  runnable: boolean;
  previewable?: boolean;
  template: string;
}

export const LANGUAGES: Record<LanguageId, LanguageInfo> = {
  cpp: {
    id: 'cpp',
    label: 'C++',
    shortLabel: 'C++',
    extensions: ['.cpp', '.cc', '.cxx', '.hpp', '.hh', '.hxx'],
    color: '#519aba',
    runnable: true,
    template: `#include <iostream>
using namespace std;

int main() {
    cout << "Hello from C++!" << "\\n";
    return 0;
}
`,
  },
  c: {
    id: 'c',
    label: 'C',
    shortLabel: 'C',
    extensions: ['.c', '.h'],
    color: '#599eff',
    runnable: true,
    template: `#include <stdio.h>

int main(void) {
    printf("Hello from C!\\n");
    return 0;
}
`,
  },
  python: {
    id: 'python',
    label: 'Python',
    shortLabel: 'PY',
    extensions: ['.py', '.pyw'],
    color: '#ffbc03',
    runnable: true,
    template: `def main():
    print("Hello from Python!")


if __name__ == "__main__":
    main()
`,
  },
  ipynb: {
    id: 'ipynb',
    label: 'Jupyter Notebook',
    shortLabel: 'NB',
    extensions: ['.ipynb'],
    color: '#f37626',
    runnable: true,
    template: createStarterNotebookJson(),
  },
  javascript: {
    id: 'javascript',
    label: 'JavaScript',
    shortLabel: 'JS',
    extensions: ['.js', '.mjs', '.cjs', '.jsx'],
    color: '#cbcb41',
    runnable: true,
    template: `console.log("Hello from JavaScript!");
`,
  },
  typescript: {
    id: 'typescript',
    label: 'TypeScript',
    shortLabel: 'TS',
    extensions: ['.ts', '.tsx'],
    color: '#519aba',
    runnable: true,
    template: `interface User {
  name: string;
  role: string;
}

const user: User = { name: "Developer", role: "Engineer" };
console.log(user);
`,
  },
  html: {
    id: 'html',
    label: 'HTML',
    shortLabel: 'HTML',
    extensions: ['.html', '.htm'],
    color: '#e37933',
    runnable: false,
    previewable: true,
    template: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Document</title>
</head>
<body>
  <h1>Hello World</h1>
</body>
</html>
`,
  },
  css: {
    id: 'css',
    label: 'CSS',
    shortLabel: 'CSS',
    extensions: ['.css', '.scss'],
    color: '#42a5f5',
    runnable: false,
    template: `:root {
  --bg: #1e1e1e;
  --fg: #d4d4d4;
}

body {
  background: var(--bg);
  color: var(--fg);
}
`,
  },
  json: {
    id: 'json',
    label: 'JSON',
    shortLabel: 'JSON',
    extensions: ['.json'],
    color: '#cbcb41',
    runnable: false,
    template: `{
  "name": "workspace",
  "version": "1.0.0"
}
`,
  },
  markdown: {
    id: 'markdown',
    label: 'Markdown',
    shortLabel: 'MD',
    extensions: ['.md', '.markdown'],
    color: '#519aba',
    runnable: false,
    template: `# Notes

Write your documentation here.
`,
  },
  sql: {
    id: 'sql',
    label: 'SQL',
    shortLabel: 'SQL',
    extensions: ['.sql'],
    color: '#dad8d8',
    runnable: false,
    template: `SELECT id, name, created_at
FROM records
ORDER BY created_at DESC;
`,
  },
  java: {
    id: 'java',
    label: 'Java',
    shortLabel: 'JAVA',
    extensions: ['.java'],
    color: '#cc3e44',
    runnable: true,
    template: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello from Java!");
    }
}
`,
  },
  rust: {
    id: 'rust',
    label: 'Rust',
    shortLabel: 'RS',
    extensions: ['.rs'],
    color: '#dea584',
    runnable: true,
    template: `fn main() {
    println!("Hello from Rust!");
}
`,
  },
  xml: {
    id: 'xml',
    label: 'XML / MuJoCo MJCF',
    shortLabel: 'XML',
    extensions: ['.xml', '.mjcf', '.urdf', '.svg'],
    color: '#e37933',
    runnable: true,
    template: `<mujoco model="robot_pendulum">
  <option timestep="0.002" gravity="0 0 -9.81"/>
  <worldbody>
    <light pos="0 -2 4" dir="0 0.5 -1" directional="true"/>
    <geom name="floor" type="plane" size="4 4 0.1" rgba="0.2 0.25 0.32 1"/>
    <body name="base" pos="0 0 1.2">
      <geom type="cylinder" size="0.12 0.05" rgba="0.3 0.35 0.42 1"/>
      <body name="link1" pos="0 0 0">
        <joint name="shoulder" type="hinge" axis="0 1 0" damping="0.1"/>
        <geom type="capsule" fromto="0 0 0 0.45 0 0" size="0.045" rgba="0.2 0.68 0.96 1"/>
        <body name="link2" pos="0.45 0 0">
          <joint name="elbow" type="hinge" axis="0 1 0" damping="0.08"/>
          <geom type="capsule" fromto="0 0 0 0.4 0 0" size="0.038" rgba="0.96 0.62 0.18 1"/>
        </body>
      </body>
    </body>
  </worldbody>
  <actuator>
    <motor name="shoulder_motor" joint="shoulder" gear="35" ctrllimited="true" ctrlrange="-1 1"/>
    <motor name="elbow_motor" joint="elbow" gear="20" ctrllimited="true" ctrlrange="-1 1"/>
  </actuator>
</mujoco>
`,
  },
  plaintext: {
    id: 'plaintext',
    label: 'Plain Text',
    shortLabel: 'TXT',
    extensions: ['.txt', '.log', '.env', '.gitignore'],
    color: '#8d8d8d',
    runnable: false,
    template: '',
  },
};

export const LANGUAGE_LIST: LanguageInfo[] = Object.values(LANGUAGES);

export function detectLanguageFromFilename(filename: string): LanguageId {
  const lower = filename.trim().toLowerCase();
  const lastDot = lower.lastIndexOf('.');
  if (lastDot === -1) return 'plaintext';
  const ext = lower.slice(lastDot);

  for (const info of LANGUAGE_LIST) {
    if (info.extensions.includes(ext)) {
      return info.id;
    }
  }
  return 'plaintext';
}

export function normalizeWorkspacePath(rawPath: string): {
  path: string;
  name: string;
  folder: string;
} | null {
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/+/g, '/');

  if (!cleaned || cleaned.length > 200) return null;

  const segments = cleaned.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || /[\0<>:"|?*]/.test(seg)) {
      return null;
    }
  }

  const name = segments[segments.length - 1];
  const folder = segments.length > 1 ? segments.slice(0, -1).join('/') : '';
  return { path: cleaned, name, folder };
}

export function getLanguageInfo(lang: string): LanguageInfo {
  if (lang in LANGUAGES) {
    return LANGUAGES[lang as LanguageId];
  }
  return LANGUAGES.plaintext;
}
