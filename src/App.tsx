import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  FilePlus2,
  Files,
  LogOut,
  Menu,
  Palette,
  PanelBottom,
  PanelLeft,
  Play,
  Save,
  Search,
  Settings,
  Terminal,
  Upload,
  User as UserIcon,
  WifiOff,
  WrapText,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import {
  createFileApi,
  deleteAllFilesApi,
  deleteFileApi,
  executeCodeApi,
  fetchWorkspace,
  syncFilesApi,
  updateFileApi,
  updateSettingsApi,
  type ServerFileDTO,
  type SettingsUpdatePayload,
} from './lib/api.ts';
import {
  LANGUAGE_LIST,
  detectLanguageFromFilename,
  getLanguageInfo,
  normalizeWorkspacePath,
  type CppStandard,
} from './shared/languages.ts';
import {
  THEME_LIST,
  applyThemeToDocument,
  getTheme,
  type ThemeId,
} from './shared/themes.ts';
import type {
  CursorPosition,
  EditorSettings,
  ExecutionResult,
  PanelTab,
  PythonEngineMode,
  SessionResumeState,
  SidebarView,
  WorkspaceFile,
} from './types/ide.ts';
import {
  runPythonInMobileBrowser,
  shouldUseMobileScientificPython,
} from './lib/pyodideRunner.ts';
import {
  fetchOfficialMenagerieXmls,
  runMujocoXmlFile,
} from './lib/mujocoRuntime.ts';
import { stopAllLiveMujocoSessions } from './lib/pyodideMujocoBridge.ts';
import {
  MUJOCO_ROBOT_MODELS,
  isMujocoOrUrdfXml,
  type MujocoRobotModel,
} from './shared/mujocoModels.ts';
import {
  MUJOCO_MENAGERIE_ROBOTS,
  type MenagerieRobotEntry,
} from './shared/mujocoMenagerie.ts';
import { CodeEditor, type CodeEditorHandle } from './components/CodeEditor.tsx';
import { NotebookEditor, type NotebookEditorHandle } from './components/NotebookEditor.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { BottomPanel } from './components/BottomPanel.tsx';
import { MobileQuickBar } from './components/MobileQuickBar.tsx';
import { FileIcon } from './components/FileIcon.tsx';
import { QuickOpenModal } from './components/QuickOpenModal.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { useOnlineStatus } from './hooks/usePWAInstall.ts';

// Fresh dynamic storage keys (starts 100% empty; never restores old static files)
const LOCAL_FILES_KEY = 'codedesk_dynamic_files_v2';
const LOCAL_SETTINGS_KEY = 'codedesk_settings_v2';
const LOCAL_SESSION_KEY = 'codedesk_session_v2';
const LOCAL_STDIN_KEY = 'codedesk_stdin_v2';

const DEFAULT_SETTINGS: EditorSettings = {
  fontSize: 14,
  tabSize: 2,
  wordWrap: false,
  cppStandard: 'c++20',
  autoSave: true,
  theme: 'dark-plus',
};

const EMPTY_SESSION: SessionResumeState = {
  activePath: null,
  openTabPaths: [],
  cursorLine: 1,
  cursorColumn: 1,
};

function loadLocalFiles(): WorkspaceFile[] {
  try {
    const raw = localStorage.getItem(LOCAL_FILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadLocalSettings(): EditorSettings {
  try {
    const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      fontSize: typeof parsed.fontSize === 'number' ? parsed.fontSize : DEFAULT_SETTINGS.fontSize,
      tabSize: parsed.tabSize === 4 ? 4 : 2,
      wordWrap: Boolean(parsed.wordWrap),
      cppStandard: ['c++17', 'c++20', 'c++23'].includes(parsed.cppStandard)
        ? parsed.cppStandard
        : 'c++20',
      autoSave: parsed.autoSave !== false,
      theme: getTheme(parsed.theme).id,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadLocalSession(): SessionResumeState {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return EMPTY_SESSION;
    const parsed = JSON.parse(raw);
    return {
      activePath: typeof parsed.activePath === 'string' ? parsed.activePath : null,
      openTabPaths: Array.isArray(parsed.openTabPaths)
        ? parsed.openTabPaths.filter((x: unknown): x is string => typeof x === 'string')
        : [],
      cursorLine: typeof parsed.cursorLine === 'number' && parsed.cursorLine >= 1 ? parsed.cursorLine : 1,
      cursorColumn:
        typeof parsed.cursorColumn === 'number' && parsed.cursorColumn >= 1
          ? parsed.cursorColumn
          : 1,
    };
  } catch {
    return EMPTY_SESSION;
  }
}

function loadLocalStdin(): string {
  try {
    return localStorage.getItem(LOCAL_STDIN_KEY) ?? '';
  } catch {
    return '';
  }
}

function mapServerFile(dto: ServerFileDTO): WorkspaceFile {
  return {
    id: `db-${dto.id}`,
    dbId: dto.id,
    path: dto.path,
    name: dto.name,
    folder: dto.folder,
    language: dto.language,
    content: dto.content,
    updatedAt: dto.updatedAt,
  };
}

function readBinaryFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : '');
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read binary file'));
    reader.readAsDataURL(file);
  });
}

function resolveRestoredWorkspace(
  workspaceFiles: WorkspaceFile[],
  session: SessionResumeState
): { tabIds: string[]; activeId: string | null } {
  if (workspaceFiles.length === 0) {
    return { tabIds: [], activeId: null };
  }

  const byPath = new Map(workspaceFiles.map((f) => [f.path, f.id]));
  const restoredTabs: string[] = [];

  for (const p of session.openTabPaths) {
    const id = byPath.get(p);
    if (id && !restoredTabs.includes(id)) {
      restoredTabs.push(id);
    }
  }

  let activeId = session.activePath ? byPath.get(session.activePath) ?? null : null;
  if (activeId && !restoredTabs.includes(activeId)) {
    restoredTabs.push(activeId);
  }
  if (!activeId) {
    activeId = restoredTabs[0] ?? workspaceFiles[0].id;
    if (!restoredTabs.includes(activeId)) {
      restoredTabs.push(activeId);
    }
  }

  return { tabIds: restoredTabs, activeId };
}

export default function App() {
  const editorRef = useRef<CodeEditorHandle | null>(null);
  const notebookRef = useRef<NotebookEditorHandle | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const folderUploadRef = useRef<HTMLInputElement | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const sessionSyncTimerRef = useRef<number | null>(null);
  const pendingCursorRestoreRef = useRef<{ fileId: string; line: number; column: number } | null>(
    null
  );
  const isOnline = useOnlineStatus();

  // Initial local bootstrap (starts empty unless user already created files)
  const initialBootstrap = useMemo(() => {
    const localFiles = loadLocalFiles();
    const localSession = loadLocalSession();
    const resolved = resolveRestoredWorkspace(localFiles, localSession);
    return {
      files: localFiles,
      session: localSession,
      tabIds: resolved.tabIds,
      activeId: resolved.activeId,
    };
  }, []);

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncingWorkspace, setSyncingWorkspace] = useState(false);

  // Workspace state
  const [files, setFiles] = useState<WorkspaceFile[]>(initialBootstrap.files);
  const [openTabIds, setOpenTabIds] = useState<string[]>(initialBootstrap.tabIds);
  const [activeFileId, setActiveFileId] = useState<string | null>(initialBootstrap.activeId);
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<EditorSettings>(() => loadLocalSettings());

  // Empty-state quick file creation input
  const [quickCreateName, setQuickCreateName] = useState('');

  // Layout state
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sidebarView, setSidebarView] = useState<SidebarView>('explorer');
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('terminal');
  const [panelHeight, setPanelHeight] = useState(215);
  const [panelMaximized, setPanelMaximized] = useState(false);
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [activeMenu, setActiveMenu] = useState<'file' | 'edit' | 'view' | 'run' | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Editor & compiler state
  const [cursor, setCursor] = useState<CursorPosition>({
    line: initialBootstrap.session.cursorLine,
    column: initialBootstrap.session.cursorColumn,
  });
  const [stdin, setStdin] = useState<string>(() => loadLocalStdin());
  const [pythonEngineMode, setPythonEngineMode] = useState<PythonEngineMode>('auto');
  const [isRunning, setIsRunning] = useState(false);
  const [runStatusText, setRunStatusText] = useState('');
  const [graphicsFullscreen, setGraphicsFullscreen] = useState(false);
  const [execResult, setExecResult] = useState<ExecutionResult | null>(null);
  const [lastRunFileId, setLastRunFileId] = useState<string | null>(null);
  const runTokenRef = useRef(0);

  const activeTheme = useMemo(() => getTheme(settings.theme), [settings.theme]);

  // Apply CSS custom properties whenever theme changes
  useEffect(() => {
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

  // Queue initial cursor restoration on first mount if a file was resumed
  useEffect(() => {
    if (
      initialBootstrap.activeId &&
      (initialBootstrap.session.cursorLine > 1 || initialBootstrap.session.cursorColumn > 1)
    ) {
      pendingCursorRestoreRef.current = {
        fileId: initialBootstrap.activeId,
        line: initialBootstrap.session.cursorLine,
        column: initialBootstrap.session.cursorColumn,
      };
    }
  }, [initialBootstrap]);

  // Execute pending cursor jump once active editor mounts
  useEffect(() => {
    const pending = pendingCursorRestoreRef.current;
    if (!pending || pending.fileId !== activeFileId) return;
    const timer = window.setTimeout(() => {
      editorRef.current?.goToLine(pending.line, pending.column, false);
      pendingCursorRestoreRef.current = null;
    }, 60);
    return () => window.clearTimeout(timer);
  }, [activeFileId]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 2800);
  }, []);

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? null,
    [files, activeFileId]
  );

  const activeDiagnostics = useMemo(() => {
    if (!execResult || lastRunFileId !== activeFileId) return [];
    return execResult.diagnostics;
  }, [execResult, lastRunFileId, activeFileId]);

  const errorCount = useMemo(
    () => activeDiagnostics.filter((d) => d.severity === 'error').length,
    [activeDiagnostics]
  );
  const warningCount = useMemo(
    () => activeDiagnostics.filter((d) => d.severity === 'warning').length,
    [activeDiagnostics]
  );

  const getToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  // Persist guest files & settings to localStorage
  useEffect(() => {
    if (!authReady || user) return;
    try {
      localStorage.setItem(LOCAL_FILES_KEY, JSON.stringify(files));
    } catch {
      // ignore storage errors
    }
  }, [files, user, authReady]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STDIN_KEY, stdin);
    } catch {
      // ignore storage errors
    }
  }, [stdin]);

  // Persist exact resume state (last active file, open tabs, cursor line & col) locally + to Cloud SQL
  useEffect(() => {
    if (!authReady) return;

    const idToPath = new Map(files.map((f) => [f.id, f.path]));
    const openTabPaths = openTabIds
      .map((id) => idToPath.get(id))
      .filter((p): p is string => Boolean(p));
    const activePath = activeFileId ? idToPath.get(activeFileId) ?? null : null;

    const sessionState: SessionResumeState = {
      activePath,
      openTabPaths,
      cursorLine: cursor.line,
      cursorColumn: cursor.column,
    };

    try {
      localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(sessionState));
    } catch {
      // ignore storage errors
    }

    if (user) {
      if (sessionSyncTimerRef.current) {
        window.clearTimeout(sessionSyncTimerRef.current);
      }
      sessionSyncTimerRef.current = window.setTimeout(async () => {
        const token = await getToken();
        if (!token) return;
        await updateSettingsApi(token, {
          lastActivePath: activePath,
          lastOpenTabs: openTabPaths,
          lastCursorLine: cursor.line,
          lastCursorColumn: cursor.column,
        }).catch(() => {});
      }, 900);
    }
  }, [files, openTabIds, activeFileId, cursor.line, cursor.column, user, authReady, getToken]);

  // Listen for Firebase Auth state and load Cloud SQL workspace + exact last session
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (!firebaseUser) {
        const local = loadLocalFiles();
        const localSession = loadLocalSession();
        const resolved = resolveRestoredWorkspace(local, localSession);
        setFiles(local);
        setOpenTabIds(resolved.tabIds);
        setActiveFileId(resolved.activeId);
        setSettings(loadLocalSettings());
        setDirtyIds(new Set());
        if (resolved.activeId) {
          pendingCursorRestoreRef.current = {
            fileId: resolved.activeId,
            line: localSession.cursorLine,
            column: localSession.cursorColumn,
          };
        }
        return;
      }

      setSyncingWorkspace(true);
      try {
        const token = await firebaseUser.getIdToken();
        const workspace = await fetchWorkspace(token);
        const mappedFiles = workspace.files.map(mapServerFile);

        let parsedTabs: string[] = [];
        try {
          const rawTabs = JSON.parse(workspace.settings.lastOpenTabs || '[]');
          if (Array.isArray(rawTabs)) {
            parsedTabs = rawTabs.filter((t): t is string => typeof t === 'string');
          }
        } catch {
          parsedTabs = [];
        }

        const cloudSession: SessionResumeState = {
          activePath: workspace.settings.lastActivePath ?? null,
          openTabPaths: parsedTabs,
          cursorLine: workspace.settings.lastCursorLine || 1,
          cursorColumn: workspace.settings.lastCursorColumn || 1,
        };

        const resolved = resolveRestoredWorkspace(mappedFiles, cloudSession);
        setFiles(mappedFiles);
        setOpenTabIds(resolved.tabIds);
        setActiveFileId(resolved.activeId);
        setDirtyIds(new Set());
        setCursor({
          line: cloudSession.cursorLine,
          column: cloudSession.cursorColumn,
        });

        if (resolved.activeId) {
          pendingCursorRestoreRef.current = {
            fileId: resolved.activeId,
            line: cloudSession.cursorLine,
            column: cloudSession.cursorColumn,
          };
        }

        setSettings({
          fontSize: workspace.settings.fontSize,
          tabSize: workspace.settings.tabSize === 4 ? 4 : 2,
          wordWrap: workspace.settings.wordWrap,
          cppStandard: ['c++17', 'c++20', 'c++23'].includes(workspace.settings.cppStandard)
            ? (workspace.settings.cppStandard as CppStandard)
            : 'c++20',
          autoSave: workspace.settings.autoSave,
          theme: getTheme(workspace.settings.theme).id,
        });
      } catch (err) {
        console.error('Workspace load failed:', err);
        showToast('Could not sync cloud workspace. Using local files.');
      } finally {
        setSyncingWorkspace(false);
      }
    });

    return () => unsubscribe();
  }, [showToast]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      setAccountMenuOpen(false);
      showToast('Signed in and workspace restored.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled.';
      setAuthError(msg);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setAccountMenuOpen(false);
    showToast('Signed out. Switched to local workspace.');
  };

  const handleSyncLocalToCloud = async () => {
    const token = await getToken();
    if (!token) return;
    const local = loadLocalFiles();
    if (local.length === 0) {
      showToast('No local files to import.');
      setAccountMenuOpen(false);
      return;
    }
    try {
      setSyncingWorkspace(true);
      const res = await syncFilesApi(
        token,
        local.map((f) => ({ path: f.path, content: f.content, language: f.language }))
      );
      const mapped = res.files.map(mapServerFile);
      setFiles(mapped);
      setAccountMenuOpen(false);
      showToast('Local files merged into your cloud workspace.');
    } catch {
      showToast('Failed to merge local files.');
    } finally {
      setSyncingWorkspace(false);
    }
  };

  const saveFile = useCallback(
    async (fileToSave: WorkspaceFile) => {
      if (!user || !fileToSave.dbId) {
        setDirtyIds((prev) => {
          const next = new Set(prev);
          next.delete(fileToSave.id);
          return next;
        });
        return;
      }

      try {
        const token = await getToken();
        if (!token) return;
        await updateFileApi(token, fileToSave.dbId, {
          content: fileToSave.content,
          language: fileToSave.language,
        });
        setDirtyIds((prev) => {
          const next = new Set(prev);
          next.delete(fileToSave.id);
          return next;
        });
      } catch (err) {
        console.error('Save error:', err);
        showToast('Failed to save file.');
      }
    },
    [user, getToken, showToast]
  );

  const handleSaveActive = useCallback(async () => {
    if (!activeFile) return;
    await saveFile(activeFile);
    showToast(`Saved ${activeFile.name}`);
  }, [activeFile, saveFile, showToast]);

  const handleContentChange = useCallback(
    (nextContent: string) => {
      if (!activeFileId) return;

      let updatedFile: WorkspaceFile | null = null;
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id !== activeFileId) return f;
          updatedFile = { ...f, content: nextContent };
          return updatedFile;
        })
      );

      setDirtyIds((prev) => {
        const next = new Set(prev);
        next.add(activeFileId);
        return next;
      });

      if (settings.autoSave) {
        if (autoSaveTimerRef.current) {
          window.clearTimeout(autoSaveTimerRef.current);
        }
        autoSaveTimerRef.current = window.setTimeout(() => {
          if (updatedFile) {
            void saveFile(updatedFile);
          }
        }, 900);
      }
    },
    [activeFileId, settings.autoSave, saveFile]
  );

  const handleSelectFile = useCallback((fileId: string, line?: number) => {
    setActiveFileId(fileId);
    setOpenTabIds((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]));
    if (line) {
      window.setTimeout(() => {
        editorRef.current?.goToLine(line, 1, true);
      }, 40);
    }
  }, []);

  const handleCloseTab = (fileId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenTabIds((prev) => {
      const idx = prev.indexOf(fileId);
      const next = prev.filter((id) => id !== fileId);
      if (activeFileId === fileId) {
        const fallback = next[Math.max(0, idx - 1)] ?? next[0] ?? null;
        setActiveFileId(fallback);
      }
      return next;
    });
  };

  const handleCreateFile = async (
    rawPath: string,
    customContent?: string,
    options?: { silent?: boolean; select?: boolean }
  ): Promise<WorkspaceFile | null> => {
    const normalized = normalizeWorkspacePath(rawPath);
    if (!normalized) {
      if (!options?.silent) showToast('Invalid file name.');
      return null;
    }

    const existing = files.find((f) => f.path.toLowerCase() === normalized.path.toLowerCase());
    if (existing) {
      if (options?.select !== false) handleSelectFile(existing.id);
      return existing;
    }

    const lang = detectLanguageFromFilename(normalized.name);
    const content = customContent ?? getLanguageInfo(lang).template;

    if (user) {
      try {
        const token = await getToken();
        if (!token) return null;
        const res = await createFileApi(token, {
          path: normalized.path,
          content,
          language: lang,
        });
        const created = mapServerFile(res.file);
        setFiles((prev) => [...prev, created]);
        if (options?.select !== false) handleSelectFile(created.id);
        if (!options?.silent) showToast(`Created ${created.name}`);
        return created;
      } catch (err: unknown) {
        if (!options?.silent) showToast(err instanceof Error ? err.message : 'Could not create file.');
        return null;
      }
    } else {
      const created: WorkspaceFile = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        path: normalized.path,
        name: normalized.name,
        folder: normalized.folder,
        language: lang,
        content,
      };
      setFiles((prev) => [...prev, created]);
      if (options?.select !== false) handleSelectFile(created.id);
      return created;
    }
  };

  const handleRenameFile = async (fileId: string, rawNewPath: string) => {
    const normalized = normalizeWorkspacePath(rawNewPath);
    if (!normalized) {
      showToast('Invalid file path.');
      return;
    }
    const target = files.find((f) => f.id === fileId);
    if (!target) return;
    if (target.path === normalized.path) return;

    const lang = detectLanguageFromFilename(normalized.name);

    if (user && target.dbId) {
      try {
        const token = await getToken();
        if (!token) return;
        const res = await updateFileApi(token, target.dbId, {
          path: normalized.path,
          language: lang,
        });
        const updated = mapServerFile(res.file);
        setFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Rename failed.');
      }
    } else {
      setFiles((prev) =>
        prev.map((f) =>
          f.id === fileId
            ? {
                ...f,
                path: normalized.path,
                name: normalized.name,
                folder: normalized.folder,
                language: lang,
              }
            : f
        )
      );
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target) return;

    if (user && target.dbId) {
      try {
        const token = await getToken();
        if (!token) return;
        await deleteFileApi(token, target.dbId);
      } catch {
        showToast('Failed to delete file.');
        return;
      }
    }

    const nextFiles = files.filter((f) => f.id !== fileId);
    const nextTabs = openTabIds.filter((id) => id !== fileId);
    const nextActive = activeFileId === fileId ? (nextTabs[0] ?? nextFiles[0]?.id ?? null) : activeFileId;

    setFiles(nextFiles);
    setOpenTabIds(nextActive && !nextTabs.includes(nextActive) ? [...nextTabs, nextActive] : nextTabs);
    setActiveFileId(nextActive);
    setDirtyIds((prev) => {
      const next = new Set(prev);
      next.delete(fileId);
      return next;
    });
    if (lastRunFileId === fileId) {
      setExecResult(null);
      setLastRunFileId(null);
    }
    showToast(`Deleted ${target.name}`);
  };

  const handleClearAllFiles = async () => {
    if (user) {
      try {
        const token = await getToken();
        if (!token) return;
        await deleteAllFilesApi(token);
      } catch {
        showToast('Failed to clear workspace.');
        return;
      }
    }

    setFiles([]);
    setOpenTabIds([]);
    setActiveFileId(null);
    setDirtyIds(new Set());
    setExecResult(null);
    setLastRunFileId(null);
    showToast('Workspace cleared.');
  };

  const handleChangeLanguage = async (newLang: string) => {
    if (!activeFile) return;
    setFiles((prev) =>
      prev.map((f) => (f.id === activeFile.id ? { ...f, language: newLang } : f))
    );
    if (user && activeFile.dbId) {
      const token = await getToken();
      if (token) {
        await updateFileApi(token, activeFile.dbId, { language: newLang }).catch(() => {});
      }
    }
  };

  const handleUpdateSettings = async (partial: Partial<EditorSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
    if (user) {
      const token = await getToken();
      if (token) {
        const payload: SettingsUpdatePayload = { ...partial };
        await updateSettingsApi(token, payload).catch(() => {});
      }
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;

    const uploadedList = Array.from(selected).slice(0, 120);
    const createdFiles: WorkspaceFile[] = [];
    let primaryRobotFile: WorkspaceFile | null = null;

    for (const file of uploadedList) {
      const relPath =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const isRobotOrMesh = /\.(xml|mjcf|urdf|stl|obj|png|jpg|jpeg|mtl)$/i.test(relPath);
      const maxSize = isRobotOrMesh ? 4 * 1024 * 1024 : 350 * 1024;
      if (file.size > maxSize) {
        showToast(`Skipped ${file.name}: larger than ${isRobotOrMesh ? '4 MB' : '350 KB'}.`);
        continue;
      }
      const isBinaryAsset = /\.(stl|png|jpg|jpeg)$/i.test(relPath);
      const content = isBinaryAsset
        ? `__BASE64__:${await readBinaryFileAsBase64(file)}`
        : await file.text();
      const created = await handleCreateFile(relPath, content, {
        silent: uploadedList.length > 3,
        select: uploadedList.length <= 3,
      });
      if (created) {
        createdFiles.push(created);
        if (isMujocoOrUrdfXml(content, relPath)) {
          // Prefer scene.xml over inner robot.xml when importing a full folder
          if (
            !primaryRobotFile ||
            /scene\.xml$/i.test(relPath) ||
            (!/scene\.xml$/i.test(primaryRobotFile.name) && /\.xml$/i.test(relPath))
          ) {
            primaryRobotFile = created;
          }
        }
      }
    }

    if (primaryRobotFile) {
      handleSelectFile(primaryRobotFile.id);
      const merged = [...files];
      for (const f of createdFiles) {
        if (!merged.some((x) => x.id === f.id)) merged.push(f);
      }
      showToast(
        `Imported ${createdFiles.length} file${createdFiles.length === 1 ? '' : 's'} — launching ${primaryRobotFile.name} in Google MuJoCo...`
      );
      await runMujocoTarget(primaryRobotFile, merged);
    } else if (createdFiles.length > 1) {
      handleSelectFile(createdFiles[0].id);
      showToast(`Imported ${createdFiles.length} files into workspace.`);
    }
    e.target.value = '';
  };

  const handleDownloadActive = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runMujocoTarget = useCallback(
    async (targetFile: WorkspaceFile, allWorkspaceFiles: WorkspaceFile[]) => {
      setPanelOpen(true);
      setPanelTab('terminal');
      setIsRunning(true);
      setRunStatusText(`Loading Google DeepMind MuJoCo WASM for ${targetFile.name}...`);
      setLastRunFileId(targetFile.id);

      const assets = allWorkspaceFiles
        .filter((f) => f.id !== targetFile.id)
        .map((f) => ({ path: f.path, content: f.content }));

      try {
        const res = await runMujocoXmlFile({
          xml: targetFile.content,
          filename: targetFile.path,
          workspaceFiles: assets,
          onProgress: (status) => setRunStatusText(status),
        });
        setExecResult(res);
        if (res.graphicsScene) {
          setPanelTab('graphics');
          if (panelHeight < 340) {
            setPanelHeight(360);
          }
        }
      } catch (err: unknown) {
        setExecResult({
          success: false,
          stage: 'run',
          stdout: '',
          stderr: err instanceof Error ? err.message : 'MuJoCo simulation failed.',
          compileOutput: '',
          exitCode: 1,
          timedOut: false,
          durationMs: 0,
          diagnostics: [],
          compilerLabel: 'Google DeepMind MuJoCo (WASM)',
        });
      } finally {
        setIsRunning(false);
        setRunStatusText('');
      }
    },
    [panelHeight]
  );

  const handleImportMenagerieRobot = useCallback(
    async (robot: MenagerieRobotEntry) => {
      if (isRunning) return;
      setPanelOpen(true);
      setPanelTab('terminal');
      setIsRunning(true);
      setRunStatusText(`Downloading official ${robot.name} from Google DeepMind MuJoCo Menagerie...`);

      try {
        const xmlFiles = await fetchOfficialMenagerieXmls(robot, (msg) => setRunStatusText(msg));
        const createdList: WorkspaceFile[] = [];
        for (let i = 0; i < xmlFiles.length; i++) {
          const created = await handleCreateFile(xmlFiles[i].path, xmlFiles[i].content, {
            silent: true,
            select: i === 0,
          });
          if (created) createdList.push(created);
        }

        const sceneTarget =
          createdList.find((f) => f.name.toLowerCase() === robot.sceneFile.toLowerCase()) ??
          createdList[0];
        if (!sceneTarget) {
          setIsRunning(false);
          setRunStatusText('');
          return;
        }

        handleSelectFile(sceneTarget.id);
        const merged = [...files];
        for (const f of createdList) {
          if (!merged.some((x) => x.id === f.id)) merged.push(f);
        }
        showToast(`Loaded official ${robot.name} (CAD) — compiling in Google MuJoCo...`);
        await runMujocoTarget(sceneTarget, merged);
      } catch (err: unknown) {
        setIsRunning(false);
        setRunStatusText('');
        showToast(
          err instanceof Error ? err.message : `Failed to load ${robot.name} from MuJoCo Menagerie.`
        );
      }
    },
    [files, handleSelectFile, isRunning, runMujocoTarget, showToast]
  );

  const handleImportMujocoRobot = useCallback(
    async (model: MujocoRobotModel) => {
      const created = await handleCreateFile(model.filename, model.xml, { silent: true });
      if (!created) return;
      const nextFiles = files.some((f) => f.id === created.id) ? files : [...files, created];
      showToast(`Loaded ${model.name} — launching Google MuJoCo 3D...`);
      await runMujocoTarget(created, nextFiles);
    },
    [files, runMujocoTarget, showToast]
  );

  const handleImportAllMujocoRobots = useCallback(async () => {
    const createdList: WorkspaceFile[] = [];
    for (let i = 0; i < MUJOCO_ROBOT_MODELS.length; i++) {
      const m = MUJOCO_ROBOT_MODELS[i];
      const f = await handleCreateFile(m.filename, m.xml, {
        silent: true,
        select: i === 0,
      });
      if (f) createdList.push(f);
    }
    if (createdList.length > 0) {
      const first = createdList[0];
      handleSelectFile(first.id);
      const merged = [...files];
      for (const f of createdList) {
        if (!merged.some((x) => x.id === f.id)) merged.push(f);
      }
      showToast(`Imported all ${createdList.length} Google MuJoCo robot XML files into robots/.`);
      await runMujocoTarget(first, merged);
    }
  }, [files, handleSelectFile, runMujocoTarget, showToast]);

  const handleRunActive = useCallback(
    async (forceMobilePython = false) => {
      if (!activeFile || isRunning) return;

      // Stop any active continuous Python MuJoCo viewer loop cleanly before starting a new run
      stopAllLiveMujocoSessions();

      if (activeFile.language === 'ipynb') {
        await notebookRef.current?.runAllCells();
        return;
      }

      if (activeFile.language === 'xml' || isMujocoOrUrdfXml(activeFile.content, activeFile.name)) {
        await runMujocoTarget(activeFile, files);
        return;
      }

      const langInfo = getLanguageInfo(activeFile.language);
      if (langInfo.previewable) {
        setPanelOpen(true);
        setPanelTab('preview');
        return;
      }

      const myRunToken = ++runTokenRef.current;
      let liveSceneStarted = false;

      setPanelOpen(true);
      setPanelTab('terminal');
      setIsRunning(true);
      setRunStatusText(`Compiling and running ${activeFile.name}...`);
      setLastRunFileId(activeFile.id);

      // Give any previously stopped live Python coroutine one macrotask to exit its finally block
      await new Promise((r) => window.setTimeout(r, 10));
      if (runTokenRef.current !== myRunToken) return;

      const workspacePayload = files
        .filter((f) => f.id !== activeFile.id)
        .map((f) => ({ path: f.path, content: f.content }));

      const useMobilePython =
        activeFile.language === 'python' &&
        (forceMobilePython ||
          pythonEngineMode === 'mobile-ml' ||
          (pythonEngineMode === 'auto' && shouldUseMobileScientificPython(activeFile.content)));

      try {
        const res = useMobilePython
          ? await runPythonInMobileBrowser({
              code: activeFile.content,
              stdin,
              workspaceFiles: workspacePayload,
              onProgress: (status) => {
                if (runTokenRef.current === myRunToken) {
                  setRunStatusText(status);
                }
              },
              onLiveScene: (scene, stdoutSoFar, runtimeNotes) => {
                if (runTokenRef.current !== myRunToken) return;
                liveSceneStarted = true;
                setExecResult({
                  success: true,
                  stage: 'run',
                  stdout: stdoutSoFar,
                  stderr: '',
                  compileOutput: '',
                  exitCode: 0,
                  timedOut: false,
                  durationMs: 0,
                  diagnostics: [],
                  compilerLabel: 'Python 3.12 Mobile (Live MuJoCo)',
                  graphicsScene: scene,
                  plots: [],
                  runtimeNotes,
                });
                setPanelTab('graphics');
                if (panelHeight < 360) {
                  setPanelHeight(360);
                }
                setIsRunning(false);
                setRunStatusText('');
              },
              onLiveStdout: (stdoutSoFar) => {
                if (runTokenRef.current !== myRunToken) return;
                setExecResult((prev) => (prev ? { ...prev, stdout: stdoutSoFar } : prev));
              },
            })
          : await executeCodeApi({
              language: activeFile.language,
              code: activeFile.content,
              stdin,
              cppStandard: settings.cppStandard,
              workspaceFiles: workspacePayload,
            });

        if (runTokenRef.current !== myRunToken) return;

        if (liveSceneStarted) {
          // Preserve existing graphicsScene reference so live 3D viewport does not reload/reset on Stop
          setExecResult((prev) => ({
            ...res,
            graphicsScene: prev?.graphicsScene ?? res.graphicsScene,
          }));
          if (!res.success) {
            setPanelTab('terminal');
          }
        } else {
          setExecResult(res);
          // Automatically switch to the 3D / Graphics tab when a MuJoCo, 3D/2D scene, or Matplotlib plot is rendered
          if (res.graphicsScene || (res.plots && res.plots.length > 0)) {
            setPanelTab('graphics');
            const minHeight = res.graphicsScene?.mode === 'mujoco' ? 360 : 300;
            if (panelHeight < minHeight) {
              setPanelHeight(minHeight);
            }
          }
        }
      } catch (err: unknown) {
        if (runTokenRef.current !== myRunToken) return;
        setExecResult({
          success: false,
          stage: 'run',
          stdout: '',
          stderr: err instanceof Error ? err.message : 'Execution failed.',
          compileOutput: '',
          exitCode: 1,
          timedOut: false,
          durationMs: 0,
          diagnostics: [],
          compilerLabel: 'Runtime',
        });
      } finally {
        if (runTokenRef.current === myRunToken) {
          setIsRunning(false);
          setRunStatusText('');
        }
      }
    },
    [
      activeFile,
      files,
      isRunning,
      stdin,
      settings.cppStandard,
      pythonEngineMode,
      panelHeight,
      runMujocoTarget,
    ]
  );

  const handleCreateMissingHeader = useCallback(
    async (headerPath: string) => {
      const clean = headerPath.replace(/^\/+/, '');
      const guard = clean.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
      const stub = `#ifndef ${guard}\n#define ${guard}\n\n// Define your declarations or functions for ${clean} here\n\n#endif\n`;
      await handleCreateFile(clean, stub);
      showToast(`Created header ${clean} in workspace.`);
    },
    [showToast]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setQuickOpenVisible(true);
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (mod && e.key === '`') {
        e.preventDefault();
        setPanelOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setActiveMenu(null);
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleStartPanelResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setPanelMaximized(false);
    const startY = e.clientY;
    const startHeight = panelHeight;

    const onMove = (moveEvent: MouseEvent) => {
      const delta = startY - moveEvent.clientY;
      setPanelHeight(Math.max(120, Math.min(window.innerHeight * 0.65, startHeight + delta)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const openTabs = useMemo(
    () => openTabIds.map((id) => files.find((f) => f.id === id)).filter(Boolean) as WorkspaceFile[],
    [openTabIds, files]
  );

  const activeLangInfo = activeFile ? getLanguageInfo(activeFile.language) : null;

  const statusBarBg = isRunning
    ? 'var(--vsc-statusbar-running)'
    : activeFile
    ? 'var(--vsc-statusbar)'
    : 'var(--vsc-statusbar-empty)';

  return (
    <div
      className="flex flex-col h-dvh w-screen bg-[var(--vsc-bg)] text-[var(--vsc-text)] overflow-hidden"
      onClick={() => {
        if (activeMenu) setActiveMenu(null);
      }}
    >
      <input
        ref={fileUploadRef}
        type="file"
        multiple
        onChange={handleFileUpload}
        className="hidden"
        accept=".cpp,.cc,.cxx,.c,.h,.hpp,.py,.ipynb,.js,.ts,.tsx,.jsx,.html,.css,.json,.md,.sql,.java,.rs,.xml,.mjcf,.urdf,.stl,.obj,.png,.txt"
      />
      <input
        ref={folderUploadRef}
        type="file"
        multiple
        onChange={handleFileUpload}
        className="hidden"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
      />

      {/* TOP TITLE BAR */}
      <header className="flex items-center justify-between h-[44px] md:h-[35px] px-2 md:px-3 bg-[var(--vsc-titlebar)] text-[var(--vsc-titlebar-fg)] border-b border-[var(--vsc-border-subtle)] select-none shrink-0 z-30">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="md:hidden flex items-center justify-center w-10 h-10 -ml-1 text-[var(--vsc-titlebar-fg)] hover:bg-[var(--vsc-hover)] rounded-xs shrink-0"
            aria-label="Open file explorer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <svg
            viewBox="0 0 24 24"
            className="w-4 h-4 text-[var(--vsc-accent)] shrink-0 mr-1"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M17.5 2L8.7 10.2 4.3 6.9 2.5 7.8v8.4l1.8.9 4.4-3.3 8.8 8.2L21.5 20V4L17.5 2zm0 4.6v10.8L11.6 12l5.9-5.4z" />
          </svg>

          {/* Desktop Menubar */}
          <nav className="hidden md:flex items-center text-[13px] text-[var(--vsc-titlebar-fg)]">
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenu((m) => (m === 'file' ? null : 'file'));
                }}
                className={`px-2 py-0.5 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer whitespace-nowrap ${
                  activeMenu === 'file' ? 'bg-[var(--vsc-hover)]' : ''
                }`}
              >
                File
              </button>
              {activeMenu === 'file' && (
                <div className="absolute left-0 top-full mt-1 w-52 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-xl py-1 z-50 text-[13px] text-[var(--vsc-text)]">
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarOpen(true);
                      setSidebarView('explorer');
                      void handleCreateFile(`main_${Date.now().toString().slice(-3)}.cpp`);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>New C++ File</span>
                    <span className="opacity-70 text-[11px]">.cpp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarOpen(true);
                      setSidebarView('explorer');
                      void handleCreateFile(`script_${Date.now().toString().slice(-3)}.py`);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>New Python File</span>
                    <span className="opacity-70 text-[11px]">.py</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarOpen(true);
                      setSidebarView('explorer');
                      void handleCreateFile(`notebook_${Date.now().toString().slice(-3)}.ipynb`);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>New Jupyter Notebook</span>
                    <span className="opacity-70 text-[11px]">.ipynb</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarOpen(true);
                      setSidebarView('explorer');
                      void handleCreateFile(`robot_${Date.now().toString().slice(-3)}.xml`);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>New MuJoCo Robot XML</span>
                    <span className="opacity-70 text-[11px]">.xml</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarOpen(true);
                      setSidebarView('explorer');
                      void handleImportAllMujocoRobots();
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Import All 8 MuJoCo Robots</span>
                    <span className="opacity-70 text-[11px]">MJCF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      fileUploadRef.current?.click();
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Import Local File / XML / URDF...</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      folderUploadRef.current?.click();
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Import Robot Folder (XML + STL)...</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleSaveActive();
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Save</span>
                    <span className="opacity-70 text-[11px]">Ctrl+S</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDownloadActive();
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Download Active File</span>
                  </button>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenu((m) => (m === 'edit' ? null : 'edit'));
                }}
                className={`px-2 py-0.5 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer whitespace-nowrap ${
                  activeMenu === 'edit' ? 'bg-[var(--vsc-hover)]' : ''
                }`}
              >
                Edit
              </button>
              {activeMenu === 'edit' && (
                <div className="absolute left-0 top-full mt-1 w-48 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-xl py-1 z-50 text-[13px] text-[var(--vsc-text)]">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeFile?.language === 'ipynb') {
                        notebookRef.current?.triggerUndo();
                      } else {
                        editorRef.current?.triggerUndo();
                      }
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Undo</span>
                    <span className="opacity-70 text-[11px]">Ctrl+Z</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeFile?.language === 'ipynb') {
                        notebookRef.current?.triggerRedo();
                      } else {
                        editorRef.current?.triggerRedo();
                      }
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Redo</span>
                    <span className="opacity-70 text-[11px]">Ctrl+Y</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      editorRef.current?.openSearch();
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Find &amp; Replace</span>
                    <span className="opacity-70 text-[11px]">Ctrl+F</span>
                  </button>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenu((m) => (m === 'view' ? null : 'view'));
                }}
                className={`px-2 py-0.5 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer whitespace-nowrap ${
                  activeMenu === 'view' ? 'bg-[var(--vsc-hover)]' : ''
                }`}
              >
                View
              </button>
              {activeMenu === 'view' && (
                <div className="absolute left-0 top-full mt-1 w-56 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-xl py-1 z-50 text-[13px] text-[var(--vsc-text)]">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickOpenVisible(true);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Quick Open File...</span>
                    <span className="opacity-70 text-[11px]">Ctrl+P</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarView('settings');
                      setSidebarOpen(true);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Color Theme...</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarOpen((v) => !v);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Toggle Primary Side Bar</span>
                    <span className="opacity-70 text-[11px]">Ctrl+B</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPanelOpen((v) => !v);
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Toggle Terminal Panel</span>
                    <span className="opacity-70 text-[11px]">Ctrl+`</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleUpdateSettings({ wordWrap: !settings.wordWrap });
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>{settings.wordWrap ? 'Disable Word Wrap' : 'Enable Word Wrap'}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenu((m) => (m === 'run' ? null : 'run'));
                }}
                className={`px-2 py-0.5 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer whitespace-nowrap ${
                  activeMenu === 'run' ? 'bg-[var(--vsc-hover)]' : ''
                }`}
              >
                Run
              </button>
              {activeMenu === 'run' && (
                <div className="absolute left-0 top-full mt-1 w-52 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-xl py-1 z-50 text-[13px] text-[var(--vsc-text)]">
                  <button
                    type="button"
                    onClick={() => {
                      void handleRunActive();
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Compile &amp; Run</span>
                    <span className="opacity-70 text-[11px]">F5</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPanelOpen(true);
                      setPanelTab('input');
                      setActiveMenu(null);
                    }}
                    className="w-full flex justify-between px-3 py-1.5 hover:bg-[var(--vsc-focus-selection)] hover:text-white text-left cursor-pointer"
                  >
                    <span>Edit Standard Input (stdin)</span>
                  </button>
                </div>
              )}
            </div>
          </nav>

          <button
            type="button"
            onClick={() => setQuickOpenVisible(true)}
            className="md:hidden flex items-center gap-1.5 text-[13px] font-medium text-[var(--vsc-titlebar-fg)] truncate max-w-[140px]"
          >
            <span className="truncate">{activeFile ? activeFile.name : 'CodeDesk'}</span>
          </button>
        </div>

        {/* Center: Desktop Quick Open Search Bar */}
        <button
          type="button"
          onClick={() => setQuickOpenVisible(true)}
          className="hidden md:flex items-center justify-center gap-2 w-[340px] lg:w-[420px] h-[24px] px-3 bg-[var(--vsc-bg)]/60 hover:bg-[var(--vsc-bg)]/90 border border-[var(--vsc-border)] rounded-sm text-[12px] text-[var(--vsc-titlebar-fg)] cursor-pointer truncate"
          title="Quick Open File (Ctrl+P)"
        >
          <Search className="w-3.5 h-3.5 text-[var(--vsc-text-muted)] shrink-0" />
          <span className="truncate">
            {activeFile ? `${activeFile.name} — CodeDesk` : 'CodeDesk'}
          </span>
        </button>

        {/* Right: Install + Mobile Run/Terminal OR Desktop Layout Toggles + Account */}
        <div className="flex items-center gap-1 shrink-0">
          <PWAInstallButton />

          <button
            type="button"
            onClick={() => void handleRunActive()}
            disabled={!activeFile || isRunning}
            className="md:hidden flex items-center gap-1 h-[30px] px-2.5 bg-[var(--vsc-accent)] active:bg-[var(--vsc-accent-hover)] disabled:opacity-40 text-white text-[12px] font-medium rounded-xs shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{isRunning ? 'Run...' : 'Run'}</span>
          </button>
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className={`md:hidden flex items-center justify-center w-9 h-9 rounded-xs shrink-0 ${
              panelOpen
                ? 'bg-[var(--vsc-hover)] text-[var(--vsc-text-strong)]'
                : 'text-[var(--vsc-titlebar-fg)]'
            }`}
            aria-label="Toggle Terminal"
          >
            <Terminal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className={`hidden md:flex items-center justify-center w-7 h-7 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer ${
              sidebarOpen ? 'text-[var(--vsc-text-strong)]' : 'text-[var(--vsc-text-muted)]'
            }`}
            title="Toggle Primary Side Bar (Ctrl+B)"
            aria-label="Toggle Primary Side Bar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className={`hidden md:flex items-center justify-center w-7 h-7 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer ${
              panelOpen ? 'text-[var(--vsc-text-strong)]' : 'text-[var(--vsc-text-muted)]'
            }`}
            title="Toggle Panel (Ctrl+`)"
            aria-label="Toggle Panel"
          >
            <PanelBottom className="w-4 h-4" />
          </button>

          {/* Account Button */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setAccountMenuOpen((v) => !v);
              }}
              className="flex items-center justify-center w-8 h-8 md:w-7 md:h-7 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer"
              title={user ? `Signed in as ${user.email}` : 'Sign in with Google to sync workspace'}
              aria-label="Account"
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account'}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full object-cover"
                />
              ) : (
                <UserIcon className="w-4 h-4 text-[var(--vsc-titlebar-fg)]" />
              )}
            </button>

            {accountMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-full mt-1.5 w-64 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-2xl p-3 z-50 text-[13px] text-[var(--vsc-text)] space-y-2.5"
              >
                {user ? (
                  <>
                    <div className="space-y-0.5 pb-2 border-b border-[var(--vsc-border)]">
                      <div className="font-medium text-[var(--vsc-text-strong)] truncate">
                        {user.displayName || 'Developer'}
                      </div>
                      <div className="text-[12px] text-[var(--vsc-text-muted)] truncate">
                        {user.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSyncLocalToCloud()}
                      className="w-full py-1.5 px-2.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] text-[12px] text-left cursor-pointer"
                    >
                      Import Local Guest Files
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="w-full flex items-center gap-2 py-1.5 px-2.5 hover:bg-[var(--vsc-hover)] text-[var(--vsc-error)] text-[12px] cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </>
                ) : (
                  <>
                    <div className="space-y-1">
                      <div className="font-medium text-[var(--vsc-text-strong)]">
                        Cloud Workspace Sync
                      </div>
                      <p className="text-[12px] text-[var(--vsc-text-muted)] leading-snug">
                        Sign in with Google to sync your files, theme, and exact resume position across mobile and desktop.
                      </p>
                    </div>
                    {authError && <p className="text-[12px] text-[var(--vsc-error)]">{authError}</p>}
                    <button
                      type="button"
                      onClick={() => void handleSignIn()}
                      className="w-full py-1.5 px-3 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[12px] font-medium cursor-pointer"
                    >
                      Sign in with Google
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* MAIN WORKBENCH */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Desktop Activity Bar */}
        <nav
          className="hidden md:flex flex-col items-center justify-between w-[48px] bg-[var(--vsc-activity)] border-r border-[var(--vsc-border-subtle)] shrink-0 select-none"
          aria-label="Activity Bar"
        >
          <div className="flex flex-col w-full">
            {(
              [
                { id: 'explorer', icon: Files, label: 'Explorer' },
                { id: 'search', icon: Search, label: 'Search' },
                { id: 'run', icon: Play, label: 'Run and Compile' },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isSelected = sidebarOpen && sidebarView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (sidebarOpen && sidebarView === item.id) {
                      setSidebarOpen(false);
                    } else {
                      setSidebarView(item.id);
                      setSidebarOpen(true);
                    }
                  }}
                  className="relative flex items-center justify-center w-full h-[48px] cursor-pointer transition-colors"
                  style={{
                    color: isSelected
                      ? 'var(--vsc-activity-active)'
                      : 'var(--vsc-activity-fg)',
                  }}
                  title={item.label}
                  aria-label={item.label}
                >
                  {isSelected && (
                    <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-[var(--vsc-activity-active)]" />
                  )}
                  <Icon className="w-[22px] h-[22px]" strokeWidth={1.6} />
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => fileUploadRef.current?.click()}
              className="flex items-center justify-center w-full h-[48px] cursor-pointer transition-colors"
              style={{ color: 'var(--vsc-activity-fg)' }}
              title="Open Local Files"
              aria-label="Open Local Files"
            >
              <Upload className="w-[20px] h-[20px]" strokeWidth={1.6} />
            </button>
          </div>

          <div className="flex flex-col w-full pb-1">
            <button
              type="button"
              onClick={() => {
                if (sidebarOpen && sidebarView === 'settings') {
                  setSidebarOpen(false);
                } else {
                  setSidebarView('settings');
                  setSidebarOpen(true);
                }
              }}
              className="relative flex items-center justify-center w-full h-[48px] cursor-pointer transition-colors"
              style={{
                color:
                  sidebarOpen && sidebarView === 'settings'
                    ? 'var(--vsc-activity-active)'
                    : 'var(--vsc-activity-fg)',
              }}
              title="Settings & Color Themes"
              aria-label="Settings & Color Themes"
            >
              {sidebarOpen && sidebarView === 'settings' && (
                <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-[var(--vsc-activity-active)]" />
              )}
              <Settings className="w-[22px] h-[22px]" strokeWidth={1.6} />
            </button>
          </div>
        </nav>

        {/* Desktop Sidebar */}
        {sidebarOpen && (
          <div className="hidden md:block w-[250px] lg:w-[270px] h-full shrink-0">
            <Sidebar
              view={sidebarView}
              files={files}
              activeFileId={activeFileId}
              dirtyIds={dirtyIds}
              settings={settings}
              pythonEngineMode={pythonEngineMode}
              stdin={stdin}
              isRunning={isRunning}
              onSelectFile={handleSelectFile}
              onCreateFile={(p, content) => void handleCreateFile(p, content)}
              onRenameFile={(id, p) => void handleRenameFile(id, p)}
              onDeleteFile={(id) => void handleDeleteFile(id)}
              onClearAllFiles={() => void handleClearAllFiles()}
              onUploadClick={() => fileUploadRef.current?.click()}
              onUploadFolderClick={() => folderUploadRef.current?.click()}
              onUpdateSettings={(s) => void handleUpdateSettings(s)}
              onChangePythonEngineMode={setPythonEngineMode}
              onChangeStdin={setStdin}
              onRunActive={() => void handleRunActive()}
              onImportMenagerieRobot={(robot) => void handleImportMenagerieRobot(robot)}
              onImportMujocoRobot={(model) => void handleImportMujocoRobot(model)}
              onImportAllMujocoRobots={() => void handleImportAllMujocoRobots()}
            />
          </div>
        )}

        {/* Mobile Slide-Over Explorer Drawer */}
        {mobileDrawerOpen && (
          <div
            className="md:hidden fixed inset-0 z-40 flex bg-black/55"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <div
              className="flex h-full w-[86vw] max-w-[330px] bg-[var(--vsc-sidebar)] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col items-center w-[46px] bg-[var(--vsc-activity)] border-r border-[var(--vsc-border-subtle)] pt-1 shrink-0">
                {(
                  [
                    { id: 'explorer', icon: Files, label: 'Explorer' },
                    { id: 'search', icon: Search, label: 'Search' },
                    { id: 'run', icon: Play, label: 'Run' },
                    { id: 'settings', icon: Settings, label: 'Settings & Themes' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const isSelected = sidebarView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSidebarView(item.id)}
                      className="relative flex items-center justify-center w-full h-[46px]"
                      style={{
                        color: isSelected
                          ? 'var(--vsc-activity-active)'
                          : 'var(--vsc-activity-fg)',
                      }}
                      aria-label={item.label}
                    >
                      {isSelected && (
                        <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-[var(--vsc-activity-active)]" />
                      )}
                      <Icon className="w-5 h-5" strokeWidth={1.6} />
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 min-w-0 h-full">
                <Sidebar
                  view={sidebarView}
                  files={files}
                  activeFileId={activeFileId}
                  dirtyIds={dirtyIds}
                  settings={settings}
                  pythonEngineMode={pythonEngineMode}
                  stdin={stdin}
                  isRunning={isRunning}
                  onSelectFile={handleSelectFile}
                  onCreateFile={(p, content) => void handleCreateFile(p, content)}
                  onRenameFile={(id, p) => void handleRenameFile(id, p)}
                  onDeleteFile={(id) => void handleDeleteFile(id)}
                  onClearAllFiles={() => void handleClearAllFiles()}
                  onUploadClick={() => {
                    setMobileDrawerOpen(false);
                    fileUploadRef.current?.click();
                  }}
                  onUploadFolderClick={() => {
                    setMobileDrawerOpen(false);
                    folderUploadRef.current?.click();
                  }}
                  onUpdateSettings={(s) => void handleUpdateSettings(s)}
                  onChangePythonEngineMode={setPythonEngineMode}
                  onChangeStdin={setStdin}
                  onRunActive={() => void handleRunActive()}
                  onImportMenagerieRobot={(robot) => void handleImportMenagerieRobot(robot)}
                  onImportMujocoRobot={(model) => void handleImportMujocoRobot(model)}
                  onImportAllMujocoRobots={() => void handleImportAllMujocoRobots()}
                  onCloseMobile={() => setMobileDrawerOpen(false)}
                />
              </div>
            </div>
          </div>
        )}

        {/* Editor Group + Bottom Panel */}
        <main className="flex flex-col flex-1 min-w-0 min-h-0 bg-[var(--vsc-bg)]">
          {/* Editor Tabs Bar */}
          {openTabs.length > 0 && (
            <div className="flex items-center justify-between h-[35px] bg-[var(--vsc-sidebar)] border-b border-[var(--vsc-border-subtle)] shrink-0">
              <div className="flex items-center h-full overflow-x-auto no-scrollbar flex-1 min-w-0">
                {openTabs.map((tab) => {
                  const isActive = tab.id === activeFileId;
                  const isDirty = dirtyIds.has(tab.id);
                  return (
                    <div
                      key={tab.id}
                      onClick={() => setActiveFileId(tab.id)}
                      className={`group relative flex items-center gap-2 h-full px-3 text-[13px] border-r border-[var(--vsc-border-subtle)] cursor-pointer select-none shrink-0 ${
                        isActive
                          ? 'bg-[var(--vsc-bg)] text-[var(--vsc-text-strong)]'
                          : 'bg-[var(--vsc-tab-inactive)] text-[var(--vsc-tab-inactive-fg)] hover:bg-[var(--vsc-hover)]'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute top-0 left-0 right-0 h-[1px] bg-[var(--vsc-accent)]" />
                      )}
                      <FileIcon language={tab.language} />
                      <span className="whitespace-nowrap">{tab.name}</span>
                      {isDirty && (
                        <span className="w-2 h-2 rounded-full bg-[var(--vsc-dirty)] shrink-0" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleCloseTab(tab.id, e)}
                        className={`p-0.5 rounded-xs hover:bg-[var(--vsc-hover)] cursor-pointer ${
                          isActive ? 'opacity-100' : 'opacity-60 group-hover:opacity-100'
                        }`}
                        aria-label={`Close ${tab.name}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {activeFile && (
                <div className="flex items-center gap-0.5 px-2 shrink-0 bg-[var(--vsc-sidebar)]">
                  <button
                    type="button"
                    onClick={() => void handleRunActive()}
                    disabled={isRunning}
                    className="hidden md:flex items-center gap-1.5 h-[26px] px-2.5 text-[12px] font-medium text-[var(--vsc-run-icon)] hover:bg-[var(--vsc-hover)] disabled:opacity-40 rounded-xs cursor-pointer whitespace-nowrap"
                    title="Compile & Run (F5 / Ctrl+Enter)"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{isRunning ? 'Running...' : 'Run'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSaveActive()}
                    className="p-1.5 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                    title="Save File (Ctrl+S)"
                    aria-label="Save File"
                  >
                    <Save className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleUpdateSettings({ wordWrap: !settings.wordWrap })}
                    className={`p-1.5 rounded-xs cursor-pointer ${
                      settings.wordWrap
                        ? 'bg-[var(--vsc-selection)] text-[var(--vsc-text-strong)]'
                        : 'text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)]'
                    }`}
                    title="Toggle Word Wrap"
                    aria-label="Toggle Word Wrap"
                  >
                    <WrapText className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadActive}
                    className="p-1.5 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                    title="Download File"
                    aria-label="Download File"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* VS Code Breadcrumbs Bar */}
          {activeFile && (
            <div className="hidden md:flex items-center gap-1 h-[22px] px-4 bg-[var(--vsc-bg)] text-[12px] text-[var(--vsc-text-muted)] select-none shrink-0 border-b border-[var(--vsc-border-subtle)]">
              <span>workspace</span>
              {activeFile.folder &&
                activeFile.folder.split('/').map((seg) => (
                  <span key={seg} className="flex items-center gap-1">
                    <ChevronRight className="w-3 h-3 text-[var(--vsc-text-muted)]" />
                    <span>{seg}</span>
                  </span>
                ))}
              <ChevronRight className="w-3 h-3 text-[var(--vsc-text-muted)]" />
              <span className="flex items-center gap-1.5 text-[var(--vsc-text)]">
                <FileIcon language={activeFile.language} />
                <span>{activeFile.name}</span>
              </span>
            </div>
          )}

          {/* Code Editor / Jupyter Notebook Surface OR Clean Dynamic Empty Welcome */}
          <div className="flex-1 min-h-0 relative overflow-hidden">
            {activeFile ? (
              activeFile.language === 'ipynb' ? (
                <NotebookEditor
                  ref={notebookRef}
                  fileId={activeFile.id}
                  value={activeFile.content}
                  theme={activeTheme}
                  fontSize={settings.fontSize}
                  tabSize={settings.tabSize}
                  wordWrap={settings.wordWrap}
                  workspaceFiles={files
                    .filter((f) => f.id !== activeFile.id)
                    .map((f) => ({ path: f.path, content: f.content }))}
                  onChange={handleContentChange}
                  onSave={() => void handleSaveActive()}
                  onRunningChange={(running, status) => {
                    setIsRunning(running);
                    setRunStatusText(status ?? '');
                  }}
                />
              ) : (
                <CodeEditor
                  ref={editorRef}
                  fileId={activeFile.id}
                  value={activeFile.content}
                  language={activeFile.language}
                  theme={activeTheme}
                  fontSize={settings.fontSize}
                  tabSize={settings.tabSize}
                  wordWrap={settings.wordWrap}
                  diagnostics={activeDiagnostics}
                  onChange={handleContentChange}
                  onCursorChange={setCursor}
                  onSave={() => void handleSaveActive()}
                  onRun={() => void handleRunActive()}
                />
              )
            ) : (
              <div className="flex flex-col items-center justify-center h-full px-6 text-center select-none">
                <svg
                  viewBox="0 0 24 24"
                  className="w-16 h-16 opacity-20 mb-4 text-[var(--vsc-text)]"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M17.5 2L8.7 10.2 4.3 6.9 2.5 7.8v8.4l1.8.9 4.4-3.3 8.8 8.2L21.5 20V4L17.5 2zm0 4.6v10.8L11.6 12l5.9-5.4z" />
                </svg>

                <div className="w-full max-w-[400px] space-y-4">
                  <div className="space-y-1">
                    <h1 className="text-[16px] font-semibold text-[var(--vsc-text-strong)]">
                      {files.length === 0 ? 'Empty Workspace' : 'No Editor Open'}
                    </h1>
                    <p className="text-[13px] text-[var(--vsc-text-muted)]">
                      Create any code file (.cpp, .py, .ipynb, .xml, .urdf, .js) or import MuJoCo robots and local files.
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = quickCreateName.trim();
                      if (!trimmed) return;
                      void handleCreateFile(trimmed);
                      setQuickCreateName('');
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      value={quickCreateName}
                      onChange={(e) => setQuickCreateName(e.target.value)}
                      placeholder="e.g. main.cpp, model.ipynb, robot.xml"
                      className="flex-1 min-w-0 bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] text-[13px] px-3 py-2 border border-[var(--vsc-border)] focus:border-[var(--vsc-accent)] outline-none font-code"
                    />
                    <button
                      type="submit"
                      className="flex items-center gap-1.5 px-3 py-2 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[12px] font-medium cursor-pointer shrink-0"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>Create</span>
                    </button>
                  </form>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCreateFile('main.cpp')}
                      className="px-3 py-1.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] cursor-pointer"
                    >
                      New main.cpp
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCreateFile('notebook.ipynb')}
                      className="px-3 py-1.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] cursor-pointer"
                    >
                      New notebook.ipynb
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleImportMenagerieRobot(MUJOCO_MENAGERIE_ROBOTS[0])}
                      className="px-3 py-1.5 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[12px] font-medium cursor-pointer"
                    >
                      Franka Emika Panda (CAD)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleImportMenagerieRobot(MUJOCO_MENAGERIE_ROBOTS[1])}
                      className="px-3 py-1.5 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[12px] font-medium cursor-pointer"
                    >
                      Unitree Go2 (CAD)
                    </button>
                    <button
                      type="button"
                      onClick={() => folderUploadRef.current?.click()}
                      className="px-3 py-1.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] cursor-pointer"
                    >
                      Import Robot Folder
                    </button>
                    <button
                      type="button"
                      onClick={() => fileUploadRef.current?.click()}
                      className="px-3 py-1.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] cursor-pointer"
                    >
                      Open Local File
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Quiet VS Code Notification Toast */}
            {toastMessage && (
              <div className="absolute bottom-3 right-3 z-30 flex items-center gap-2 px-3 py-2 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-xl text-[12px] text-[var(--vsc-text-strong)]">
                <span>{toastMessage}</span>
                <button
                  type="button"
                  onClick={() => setToastMessage(null)}
                  className="text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text-strong)] cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Mobile Quick-Insert Code Keys Toolbar */}
          {activeFile && (
            <MobileQuickBar
              onInsert={(text) => {
                if (activeFile.language === 'ipynb') {
                  notebookRef.current?.insertText(text);
                } else {
                  editorRef.current?.insertText(text);
                }
              }}
              onUndo={() => {
                if (activeFile.language === 'ipynb') {
                  notebookRef.current?.triggerUndo();
                } else {
                  editorRef.current?.triggerUndo();
                }
              }}
              onRedo={() => {
                if (activeFile.language === 'ipynb') {
                  notebookRef.current?.triggerRedo();
                } else {
                  editorRef.current?.triggerRedo();
                }
              }}
            />
          )}

          {/* Integrated Bottom Panel */}
          {panelOpen && (
            <BottomPanel
              activeTab={panelTab}
              onSelectTab={setPanelTab}
              result={execResult}
              isRunning={isRunning}
              runStatusText={runStatusText}
              stdin={stdin}
              onChangeStdin={setStdin}
              diagnostics={activeDiagnostics}
              activeFilename={activeFile?.name ?? ''}
              isHtmlFile={activeFile?.language === 'html'}
              htmlContent={activeFile?.content ?? ''}
              height={panelHeight}
              maximized={panelMaximized}
              graphicsFullscreen={graphicsFullscreen}
              onToggleMaximize={() => setPanelMaximized((v) => !v)}
              onToggleGraphicsFullscreen={() => setGraphicsFullscreen((v) => !v)}
              onClose={() => {
                setPanelOpen(false);
                setGraphicsFullscreen(false);
              }}
              onClearOutput={() => {
                setExecResult(null);
                setGraphicsFullscreen(false);
              }}
              onRunActive={() => void handleRunActive()}
              onCreateMissingHeader={(h) => void handleCreateMissingHeader(h)}
              onRunInMobilePython={() => {
                setPythonEngineMode('mobile-ml');
                void handleRunActive(true);
              }}
              onJumpToLine={(line, col) => editorRef.current?.goToLine(line, col, true)}
              onStartResize={handleStartPanelResize}
            />
          )}
        </main>
      </div>

      {/* VS CODE STATUS BAR */}
      <footer
        className="flex items-center justify-between h-[24px] md:h-[22px] px-2.5 text-[11px] select-none shrink-0 transition-colors"
        style={{
          backgroundColor: statusBarBg,
          color: 'var(--vsc-statusbar-fg)',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setAccountMenuOpen((v) => !v)}
            className="flex items-center gap-1 hover:bg-white/15 px-1.5 h-full cursor-pointer whitespace-nowrap shrink-0"
            title={user ? 'Workspace synced to your account' : 'Sign in to sync across devices'}
          >
            {user ? <Cloud className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
            <span>
              {syncingWorkspace ? 'Syncing...' : user ? 'Cloud Synced' : 'Local'}
            </span>
          </button>

          {!isOnline && (
            <span
              className="flex items-center gap-1 px-1.5 bg-[#9e6a03] text-white whitespace-nowrap shrink-0"
              title="Offline Mode — Local files remain editable"
            >
              <WifiOff className="w-3 h-3" />
              <span>Offline</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setPanelOpen(true);
              setPanelTab('problems');
            }}
            className="flex items-center gap-2 hover:bg-white/15 px-1.5 h-full cursor-pointer tabular-nums whitespace-nowrap shrink-0"
            title="Problems"
          >
            <span className="flex items-center gap-1">
              <AlertCircle className="w-3 h-3" />
              {errorCount}
            </span>
            <span className="flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              {warningCount}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {activeFile && (
            <span className="font-code tabular-nums whitespace-nowrap">
              Ln {cursor.line}, Col {cursor.column}
            </span>
          )}

          <span className="hidden md:inline whitespace-nowrap tabular-nums">
            Spaces: {settings.tabSize}
          </span>

          {/* Quick Theme Switcher right in the Status Bar */}
          <label className="flex items-center gap-1 hover:bg-white/15 px-1 cursor-pointer">
            <Palette className="w-3 h-3 shrink-0" aria-hidden="true" />
            <select
              value={settings.theme}
              onChange={(e) => void handleUpdateSettings({ theme: e.target.value as ThemeId })}
              className="bg-transparent text-[11px] outline-none cursor-pointer max-w-[95px] sm:max-w-none"
              style={{ color: 'var(--vsc-statusbar-fg)' }}
              aria-label="Select Color Theme"
            >
              {THEME_LIST.map((themeItem) => (
                <option
                  key={themeItem.id}
                  value={themeItem.id}
                  className="bg-[#252526] text-[#cccccc]"
                >
                  {themeItem.name}
                </option>
              ))}
            </select>
          </label>

          {activeFile?.language === 'cpp' && (
            <select
              value={settings.cppStandard}
              onChange={(e) =>
                void handleUpdateSettings({ cppStandard: e.target.value as CppStandard })
              }
              className="hidden sm:inline bg-transparent text-[11px] outline-none cursor-pointer hover:bg-white/15 px-1"
              style={{ color: 'var(--vsc-statusbar-fg)' }}
              aria-label="C++ Standard"
            >
              <option value="c++17" className="bg-[#252526] text-[#cccccc]">
                C++17
              </option>
              <option value="c++20" className="bg-[#252526] text-[#cccccc]">
                C++20
              </option>
              <option value="c++23" className="bg-[#252526] text-[#cccccc]">
                C++23
              </option>
            </select>
          )}

          {activeFile && activeLangInfo && (
            <select
              value={activeFile.language}
              onChange={(e) => void handleChangeLanguage(e.target.value)}
              className="bg-transparent text-[11px] outline-none cursor-pointer hover:bg-white/15 px-1"
              style={{ color: 'var(--vsc-statusbar-fg)' }}
              aria-label="Select Language Mode"
            >
              {LANGUAGE_LIST.map((lang) => (
                <option
                  key={lang.id}
                  value={lang.id}
                  className="bg-[#252526] text-[#cccccc]"
                >
                  {lang.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </footer>

      <QuickOpenModal
        open={quickOpenVisible}
        files={files}
        onClose={() => setQuickOpenVisible(false)}
        onSelect={(id) => handleSelectFile(id)}
      />
    </div>
  );
}
