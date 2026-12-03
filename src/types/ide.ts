import type { CppStandard } from '../shared/languages.ts';
import type { ThemeId } from '../shared/themes.ts';
import type { GraphicsScenePayload, MissingLibraryHint } from '../shared/graphics.ts';

export interface WorkspaceFile {
  id: string;
  dbId?: number;
  path: string;
  name: string;
  folder: string;
  language: string;
  content: string;
  updatedAt?: string;
}

export interface EditorSettings {
  fontSize: number;
  tabSize: 2 | 4;
  wordWrap: boolean;
  cppStandard: CppStandard;
  autoSave: boolean;
  theme: ThemeId;
}

export interface SessionResumeState {
  activePath: string | null;
  openTabPaths: string[];
  cursorLine: number;
  cursorColumn: number;
}

export interface CompilerDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface ExecutionResult {
  success: boolean;
  stage: 'compile' | 'run' | 'validation';
  stdout: string;
  stderr: string;
  compileOutput: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  diagnostics: CompilerDiagnostic[];
  compilerLabel: string;
  graphicsScene?: GraphicsScenePayload | null;
  plots?: string[];
  missingLibraries?: MissingLibraryHint[];
  runtimeNotes?: string[];
}

export interface CursorPosition {
  line: number;
  column: number;
}

export type PythonEngineMode = 'auto' | 'mobile-ml' | 'server';
export type SidebarView = 'explorer' | 'search' | 'run' | 'settings';
export type PanelTab = 'terminal' | 'input' | 'problems' | 'graphics' | 'preview';
