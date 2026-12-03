import { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus2,
  FolderPlus,
  FolderUp,
  Palette,
  Pencil,
  Play,
  Search as SearchIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FileIcon, FolderIcon } from './FileIcon.tsx';
import { getLanguageInfo, type CppStandard } from '../shared/languages.ts';
import { THEME_LIST, type ThemeId } from '../shared/themes.ts';
import { QUICK_TEMPLATES } from '../shared/templates.ts';
import { MUJOCO_ROBOT_MODELS, type MujocoRobotModel } from '../shared/mujocoModels.ts';
import {
  MUJOCO_MENAGERIE_ROBOTS,
  type MenagerieRobotEntry,
} from '../shared/mujocoMenagerie.ts';
import type {
  EditorSettings,
  PythonEngineMode,
  SidebarView,
  WorkspaceFile,
} from '../types/ide.ts';

interface SidebarProps {
  view: SidebarView;
  files: WorkspaceFile[];
  activeFileId: string | null;
  dirtyIds: Set<string>;
  settings: EditorSettings;
  pythonEngineMode: PythonEngineMode;
  stdin: string;
  isRunning: boolean;
  onSelectFile: (fileId: string, line?: number) => void;
  onCreateFile: (path: string, templateContent?: string) => void;
  onRenameFile: (fileId: string, newPath: string) => void;
  onDeleteFile: (fileId: string) => void;
  onClearAllFiles: () => void;
  onUploadClick: () => void;
  onUploadFolderClick: () => void;
  onUpdateSettings: (partial: Partial<EditorSettings>) => void;
  onChangePythonEngineMode: (mode: PythonEngineMode) => void;
  onChangeStdin: (value: string) => void;
  onRunActive: () => void;
  onImportMenagerieRobot: (robot: MenagerieRobotEntry) => void;
  onImportMujocoRobot: (model: MujocoRobotModel) => void;
  onImportAllMujocoRobots: () => void;
  onCloseMobile?: () => void;
}

export function Sidebar({
  view,
  files,
  activeFileId,
  dirtyIds,
  settings,
  pythonEngineMode,
  stdin,
  isRunning,
  onSelectFile,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onClearAllFiles,
  onUploadClick,
  onUploadFolderClick,
  onUpdateSettings,
  onChangePythonEngineMode,
  onChangeStdin,
  onRunActive,
  onImportMenagerieRobot,
  onImportMujocoRobot,
  onImportAllMujocoRobots,
  onCloseMobile,
}: SidebarProps) {
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [creatingMode, setCreatingMode] = useState<'file' | 'folder' | null>(null);
  const [newPathInput, setNewPathInput] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? null,
    [files, activeFileId]
  );

  const { folders, rootFiles } = useMemo(() => {
    const folderMap = new Map<string, WorkspaceFile[]>();
    const roots: WorkspaceFile[] = [];

    const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
    for (const file of sorted) {
      if (!file.folder) {
        roots.push(file);
      } else {
        const list = folderMap.get(file.folder) ?? [];
        list.push(file);
        folderMap.set(file.folder, list);
      }
    }

    return {
      folders: Array.from(folderMap.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      rootFiles: roots,
    };
  }, [files]);

  const toggleFolder = (folderName: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderName)) {
        next.delete(folderName);
      } else {
        next.add(folderName);
      }
      return next;
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = newPathInput.trim();
    if (!raw) {
      setCreatingMode(null);
      return;
    }
    if (creatingMode === 'folder') {
      const cleanFolder = raw.replace(/^\/+|\/+$/g, '');
      if (cleanFolder) {
        onCreateFile(`${cleanFolder}/main.cpp`);
      }
    } else {
      onCreateFile(raw);
    }
    setNewPathInput('');
    setCreatingMode(null);
  };

  const handleRenameSubmit = (e: React.FormEvent, fileId: string) => {
    e.preventDefault();
    const trimmed = renameInput.trim();
    if (trimmed) {
      onRenameFile(fileId, trimmed);
    }
    setRenamingId(null);
    setRenameInput('');
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    const needle = caseSensitive ? q : q.toLowerCase();

    return files
      .map((file) => {
        const lines = file.content.split('\n');
        const matches: Array<{ line: number; text: string }> = [];
        for (let i = 0; i < lines.length; i++) {
          const hay = caseSensitive ? lines[i] : lines[i].toLowerCase();
          if (hay.includes(needle)) {
            matches.push({ line: i + 1, text: lines[i].trim() });
            if (matches.length >= 25) break;
          }
        }
        return { file, matches };
      })
      .filter((entry) => entry.matches.length > 0);
  }, [files, searchQuery, caseSensitive]);

  const renderFileRow = (file: WorkspaceFile, indented: boolean) => {
    const isActive = file.id === activeFileId;
    const isDirty = dirtyIds.has(file.id);
    const isRenaming = renamingId === file.id;
    const isConfirmingDelete = confirmDeleteId === file.id;

    if (isRenaming) {
      return (
        <form
          key={file.id}
          onSubmit={(e) => handleRenameSubmit(e, file.id)}
          className={`flex items-center gap-1.5 py-1 pr-2 ${indented ? 'pl-7' : 'pl-3'}`}
        >
          <FileIcon language={file.language} />
          <input
            autoFocus
            value={renameInput}
            onChange={(e) => setRenameInput(e.target.value)}
            onBlur={() => setRenamingId(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setRenamingId(null);
            }}
            className="flex-1 min-w-0 bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] text-[13px] px-1.5 py-0.5 border border-[var(--vsc-accent)] outline-none font-code"
            aria-label="Rename file"
          />
        </form>
      );
    }

    return (
      <div
        key={file.id}
        className={`group flex items-center justify-between min-h-[38px] md:min-h-[26px] pr-2 text-[13px] cursor-pointer select-none transition-colors ${
          indented ? 'pl-7' : 'pl-3'
        } ${
          isActive
            ? 'bg-[var(--vsc-selection)] text-[var(--vsc-text-strong)]'
            : 'text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)]'
        }`}
        onClick={() => {
          if (isConfirmingDelete) return;
          onSelectFile(file.id);
          onCloseMobile?.();
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <FileIcon language={file.language} />
          <span className="truncate">{file.name}</span>
          {isDirty && (
            <span
              className="w-2 h-2 rounded-full bg-[var(--vsc-dirty)] shrink-0"
              title="Unsaved changes"
              aria-label="Unsaved changes"
            />
          )}
        </div>

        {isConfirmingDelete ? (
          <div
            className="flex items-center gap-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                onDeleteFile(file.id);
                setConfirmDeleteId(null);
              }}
              className="px-2 py-1 md:py-0.5 text-[11px] bg-[#be1100] text-white rounded-xs hover:bg-[#d91a00] cursor-pointer"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteId(null)}
              className="px-1.5 py-1 md:py-0.5 text-[11px] text-[var(--vsc-text)] hover:bg-[var(--vsc-btn-sec)] rounded-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div
            className="flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setRenamingId(file.id);
                setRenameInput(file.path);
                setConfirmDeleteId(null);
              }}
              className="p-1.5 md:p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text-strong)] hover:bg-[var(--vsc-btn-sec)] rounded-xs cursor-pointer"
              title="Rename file"
              aria-label={`Rename ${file.name}`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteId(file.id)}
              className="p-1.5 md:p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-error)] hover:bg-[var(--vsc-btn-sec)] rounded-xs cursor-pointer"
              title="Delete file"
              aria-label={`Delete ${file.name}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="flex flex-col h-full w-full bg-[var(--vsc-sidebar)] text-[var(--vsc-text)] select-none border-r border-[var(--vsc-border-subtle)]">
      {/* Sidebar View Title */}
      <div className="flex items-center justify-between h-[35px] px-4 text-[11px] font-medium tracking-[0.04em] text-[var(--vsc-text-muted)] shrink-0">
        <span>
          {view === 'explorer' && 'EXPLORER'}
          {view === 'search' && 'SEARCH'}
          {view === 'run' && 'RUN AND COMPILE'}
          {view === 'settings' && 'SETTINGS & THEMES'}
        </span>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden p-1.5 -mr-1.5 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* EXPLORER VIEW */}
      {view === 'explorer' && (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="flex items-center justify-between px-3 py-1 bg-[var(--vsc-sidebar)] border-y border-[var(--vsc-border-subtle)] text-[11px] font-semibold text-[var(--vsc-text)]">
            <span className="truncate">WORKSPACE</span>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCreatingMode('file');
                  setNewPathInput('');
                }}
                className="p-1.5 md:p-1 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                title="New File"
                aria-label="New File"
              >
                <FilePlus2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingMode('folder');
                  setNewPathInput('');
                }}
                className="p-1.5 md:p-1 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                title="New Folder"
                aria-label="New Folder"
              >
                <FolderPlus className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
              <button
                type="button"
                onClick={onUploadClick}
                className="p-1.5 md:p-1 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                title="Open Local Files"
                aria-label="Open Local Files"
              >
                <Upload className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
              {files.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll((v) => !v)}
                  className="p-1.5 md:p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-error)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                  title="Delete All Files"
                  aria-label="Delete All Files"
                >
                  <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                </button>
              )}
            </div>
          </div>

          {confirmClearAll && files.length > 0 && (
            <div className="px-3 py-2 bg-[var(--vsc-bg)] border-b border-[var(--vsc-border)] space-y-2 text-[12px]">
              <p className="text-[var(--vsc-text)]">
                Delete all {files.length} file{files.length === 1 ? '' : 's'} from workspace?
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearAllFiles();
                    setConfirmClearAll(false);
                  }}
                  className="px-2.5 py-1 bg-[#be1100] hover:bg-[#d91a00] text-white text-[11px] font-medium cursor-pointer"
                >
                  Delete All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2.5 py-1 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] text-[11px] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {creatingMode && (
            <form
              onSubmit={handleCreateSubmit}
              className="px-3 py-2 bg-[var(--vsc-bg)] border-b border-[var(--vsc-border)]"
            >
              <label className="block text-[11px] text-[var(--vsc-text-muted)] mb-1">
                {creatingMode === 'folder'
                  ? 'Folder name (creates main.cpp inside)'
                  : 'File name or path (e.g. main.cpp, app.py)'}
              </label>
              <div className="flex items-center gap-1">
                <input
                  autoFocus
                  value={newPathInput}
                  onChange={(e) => setNewPathInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setCreatingMode(null);
                      setNewPathInput('');
                    }
                  }}
                  placeholder={creatingMode === 'folder' ? 'cpp' : 'main.cpp'}
                  className="flex-1 min-w-0 bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] text-[13px] px-2 py-1 border border-[var(--vsc-accent)] outline-none font-code"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 text-[12px] bg-[var(--vsc-accent)] text-white hover:bg-[var(--vsc-accent-hover)] cursor-pointer shrink-0"
                >
                  Add
                </button>
              </div>
            </form>
          )}

          <div className="flex-1 overflow-y-auto py-1">
            {folders.map(([folderName, folderFiles]) => {
              const isCollapsed = collapsedFolders.has(folderName);
              return (
                <div key={folderName}>
                  <button
                    type="button"
                    onClick={() => toggleFolder(folderName)}
                    className="w-full flex items-center gap-1.5 min-h-[36px] md:min-h-[26px] px-2 text-[13px] text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] cursor-pointer text-left"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 shrink-0 text-[var(--vsc-text-muted)]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0 text-[var(--vsc-text-muted)]" />
                    )}
                    <FolderIcon open={!isCollapsed} />
                    <span className="truncate font-medium">{folderName}</span>
                  </button>
                  {!isCollapsed && folderFiles.map((file) => renderFileRow(file, true))}
                </div>
              );
            })}

            {rootFiles.map((file) => renderFileRow(file, false))}

            {files.length === 0 && (
              <div className="px-4 py-6 text-[13px] text-[var(--vsc-text-muted)] space-y-3">
                <p>Workspace is empty. Create a file or open one from your device.</p>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingMode('file');
                      setNewPathInput('main.cpp');
                    }}
                    className="w-full py-1.5 px-3 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[12px] font-medium cursor-pointer"
                  >
                    New File
                  </button>
                  <button
                    type="button"
                    onClick={onUploadFolderClick}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] text-[12px] cursor-pointer"
                  >
                    <FolderUp className="w-3.5 h-3.5" />
                    <span>Import Robot Folder (XML + STL)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onImportMenagerieRobot(MUJOCO_MENAGERIE_ROBOTS[0]);
                      onCloseMobile?.();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] cursor-pointer"
                  >
                    <Bot className="w-3.5 h-3.5 text-[var(--vsc-accent)]" />
                    <span>Load Franka Emika Panda (CAD)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onImportMenagerieRobot(MUJOCO_MENAGERIE_ROBOTS[1]);
                      onCloseMobile?.();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] cursor-pointer"
                  >
                    <Bot className="w-3.5 h-3.5 text-[var(--vsc-accent)]" />
                    <span>Load Unitree Go2 (CAD)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SEARCH VIEW */}
      {view === 'search' && (
        <div className="flex flex-col flex-1 min-h-0 px-3 py-2 gap-3">
          <div className="flex items-center gap-1 bg-[var(--vsc-input-bg)] border border-[var(--vsc-border)] focus-within:border-[var(--vsc-accent)] px-2 py-1">
            <SearchIcon className="w-3.5 h-3.5 text-[var(--vsc-text-muted)] shrink-0" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search across all files"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-[var(--vsc-input-fg)] outline-none placeholder:text-[var(--vsc-text-muted)]"
            />
            <button
              type="button"
              onClick={() => setCaseSensitive((v) => !v)}
              className={`px-1.5 py-0.5 text-[11px] font-code rounded-xs cursor-pointer ${
                caseSensitive
                  ? 'bg-[var(--vsc-accent)] text-white'
                  : 'text-[var(--vsc-text-muted)] hover:bg-[var(--vsc-btn-sec)] hover:text-[var(--vsc-text-strong)]'
              }`}
              title="Match Case"
            >
              Aa
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2">
            {searchQuery.trim() && searchResults.length === 0 && (
              <p className="text-[12px] text-[var(--vsc-text-muted)] px-1">
                No matching lines found.
              </p>
            )}
            {searchResults.map(({ file, matches }) => (
              <div key={file.id} className="space-y-0.5">
                <div className="flex items-center gap-1.5 px-1 py-0.5 text-[12px] font-medium text-[var(--vsc-text-strong)]">
                  <FileIcon language={file.language} />
                  <span className="truncate">{file.path}</span>
                  <span className="ml-auto text-[11px] text-[var(--vsc-text-muted)] tabular-nums">
                    {matches.length}
                  </span>
                </div>
                {matches.map((m) => (
                  <button
                    key={`${file.id}:${m.line}`}
                    type="button"
                    onClick={() => {
                      onSelectFile(file.id, m.line);
                      onCloseMobile?.();
                    }}
                    className="w-full flex items-baseline gap-2 pl-5 pr-2 py-1 text-left text-[12px] hover:bg-[var(--vsc-hover)] cursor-pointer"
                  >
                    <span className="text-[var(--vsc-text-muted)] font-code text-[11px] tabular-nums shrink-0">
                      {m.line}
                    </span>
                    <span className="text-[var(--vsc-text)] font-code truncate">{m.text}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RUN & COMPILE VIEW */}
      {view === 'run' && (
        <div className="flex flex-col flex-1 min-h-0 px-3 py-2 gap-4 overflow-y-auto">
          <div className="space-y-2">
            <div className="text-[12px] text-[var(--vsc-text-muted)]">Active File</div>
            <div className="flex items-center gap-2 px-2.5 py-2 bg-[var(--vsc-bg)] border border-[var(--vsc-border)] text-[13px]">
              {activeFile ? (
                <>
                  <FileIcon language={activeFile.language} />
                  <span className="truncate flex-1">{activeFile.path}</span>
                  <span className="text-[11px] text-[var(--vsc-text-muted)]">
                    {getLanguageInfo(activeFile.language).label}
                  </span>
                </>
              ) : (
                <span className="text-[var(--vsc-text-muted)]">No file selected</span>
              )}
            </div>

            <button
              type="button"
              disabled={!activeFile || isRunning}
              onClick={() => {
                onRunActive();
                onCloseMobile?.();
              }}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] disabled:opacity-50 text-white text-[13px] font-medium cursor-pointer transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              {isRunning ? 'Running...' : 'Compile & Run'}
            </button>
          </div>

          <div className="space-y-1.5">
            <label
              className="block text-[12px] text-[var(--vsc-text-muted)]"
              htmlFor="sidebar-cpp-std"
            >
              C++ Compiler Standard
            </label>
            <select
              id="sidebar-cpp-std"
              value={settings.cppStandard}
              onChange={(e) => onUpdateSettings({ cppStandard: e.target.value as CppStandard })}
              className="w-full bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] text-[13px] px-2.5 py-1.5 border border-[var(--vsc-border)] focus:border-[var(--vsc-accent)] outline-none"
            >
              <option value="c++17">GNU C++17 (g++ -std=c++17)</option>
              <option value="c++20">GNU C++20 (g++ -std=c++20)</option>
              <option value="c++23">GNU C++23 (g++ -std=c++23)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              className="block text-[12px] text-[var(--vsc-text-muted)]"
              htmlFor="sidebar-py-engine"
            >
              Python Runtime Mode
            </label>
            <select
              id="sidebar-py-engine"
              value={pythonEngineMode}
              onChange={(e) => onChangePythonEngineMode(e.target.value as PythonEngineMode)}
              className="w-full bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] text-[12px] px-2.5 py-1.5 border border-[var(--vsc-border)] focus:border-[var(--vsc-accent)] outline-none"
            >
              <option value="auto">Auto (Mobile ML for torch/numpy/plt)</option>
              <option value="mobile-ml">Mobile Scientific / ML (WebAssembly)</option>
              <option value="server">Fast Server Python (Stdlib)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              className="block text-[12px] text-[var(--vsc-text-muted)]"
              htmlFor="sidebar-stdin"
            >
              Standard Input (stdin for cin / input)
            </label>
            <textarea
              id="sidebar-stdin"
              rows={3}
              value={stdin}
              onChange={(e) => onChangeStdin(e.target.value)}
              placeholder="Enter program input lines here..."
              className="w-full bg-[var(--vsc-bg)] text-[var(--vsc-text-strong)] text-[12px] font-code p-2 border border-[var(--vsc-border)] focus:border-[var(--vsc-accent)] outline-none resize-y"
            />
          </div>

          {/* Official Google DeepMind MuJoCo Menagerie (Real Industrial CAD Meshes) */}
          <div className="pt-2 border-t border-[var(--vsc-border)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--vsc-text-strong)]">
                <Bot className="w-3.5 h-3.5 text-[var(--vsc-accent)]" />
                <span>MUJOCO MENAGERIE (REAL CAD)</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onUploadFolderClick();
                  onCloseMobile?.();
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[11px] font-medium cursor-pointer"
                title="Import an entire robot folder (XML + assets/*.stl / *.obj)"
              >
                <FolderUp className="w-3 h-3" />
                <span>Import Folder</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onUploadClick();
                  onCloseMobile?.();
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] text-[11px] cursor-pointer"
                title="Import individual XML, URDF, STL, or OBJ files"
              >
                <Upload className="w-3 h-3" />
                <span>Import Files</span>
              </button>
            </div>

            <div className="space-y-1">
              {MUJOCO_MENAGERIE_ROBOTS.map((robot) => (
                <button
                  key={robot.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    onImportMenagerieRobot(robot);
                    onCloseMobile?.();
                  }}
                  className="w-full text-left px-2.5 py-2 bg-[var(--vsc-bg)] hover:bg-[var(--vsc-hover)] disabled:opacity-50 border border-[var(--vsc-accent)]/35 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--vsc-text-strong)] truncate">
                      {robot.name}
                    </span>
                    <span className="px-1 py-0 text-[9px] font-code bg-[var(--vsc-accent)] text-white shrink-0">
                      CAD
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--vsc-text-muted)] truncate">
                    {robot.dof} · {robot.description}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Built-in Offline MuJoCo Robot XML Library (Zero-Network) */}
          <div className="pt-2 border-t border-[var(--vsc-border)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-medium text-[var(--vsc-text-muted)]">
                OFFLINE MUJOCO ROBOTS (8 XMLs)
              </div>
              <button
                type="button"
                onClick={() => {
                  onImportAllMujocoRobots();
                  onCloseMobile?.();
                }}
                className="flex items-center gap-1 px-1.5 py-0.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[10px] cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>Import All</span>
              </button>
            </div>

            <div className="space-y-1">
              {MUJOCO_ROBOT_MODELS.map((robot) => (
                <button
                  key={robot.id}
                  type="button"
                  onClick={() => {
                    onImportMujocoRobot(robot);
                    onCloseMobile?.();
                  }}
                  className="w-full text-left px-2.5 py-2 bg-[var(--vsc-bg)] hover:bg-[var(--vsc-hover)] border border-[var(--vsc-border-subtle)] cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--vsc-text-strong)] truncate">
                      {robot.name}
                    </span>
                    <span className="text-[10px] font-code text-[var(--vsc-accent)] shrink-0">
                      {robot.category}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--vsc-text-muted)] truncate">
                    {robot.dof} · {robot.description}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Optional 1-Click 3D & Deep Learning Demos */}
          <div className="pt-2 border-t border-[var(--vsc-border)] space-y-2">
            <div className="text-[11px] font-medium text-[var(--vsc-text-muted)]">
              3D GRAPHICS, ROBOTICS &amp; ML EXAMPLES
            </div>
            <div className="space-y-1.5">
              {QUICK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onCreateFile(tpl.filename, tpl.code);
                    onCloseMobile?.();
                  }}
                  className="w-full text-left px-2.5 py-2 bg-[var(--vsc-bg)] hover:bg-[var(--vsc-hover)] border border-[var(--vsc-border-subtle)] cursor-pointer transition-colors"
                >
                  <div className="text-[12px] font-medium text-[var(--vsc-text-strong)] truncate">
                    {tpl.title}
                  </div>
                  <div className="text-[11px] text-[var(--vsc-text-muted)] truncate">
                    {tpl.subtitle}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--vsc-border)] space-y-1.5 text-[11px] text-[var(--vsc-text-muted)] leading-relaxed">
            <div className="font-medium text-[var(--vsc-text)]">BUILT-IN MOBILE LIBRARIES</div>
            <div>
              <strong className="text-[var(--vsc-text)]">Google MuJoCo (WASM):</strong>{' '}
              <span className="font-code">.xml / .mjcf / .urdf</span>,{' '}
              <span className="font-code">import mujoco</span>,{' '}
              <span className="font-code">mujoco/mujoco.h</span>
            </div>
            <div>
              <strong className="text-[var(--vsc-text)]">C++ Graphics:</strong>{' '}
              <span className="font-code">GL/glew.h</span>,{' '}
              <span className="font-code">GL/glut.h</span>,{' '}
              <span className="font-code">GLFW/glfw3.h</span>,{' '}
              <span className="font-code">SDL2/SDL.h</span>,{' '}
              <span className="font-code">graphics.h</span>,{' '}
              <span className="font-code">glm/glm.hpp</span>,{' '}
              <span className="font-code">codedesk/canvas3d.hpp</span>
            </div>
            <div>
              <strong className="text-[var(--vsc-text)]">Python ML/Sci:</strong>{' '}
              <span className="font-code">mujoco</span>,{' '}
              <span className="font-code">torch</span>,{' '}
              <span className="font-code">transformers</span>,{' '}
              <span className="font-code">numpy</span>,{' '}
              <span className="font-code">scipy</span>,{' '}
              <span className="font-code">pandas</span>,{' '}
              <span className="font-code">matplotlib</span>,{' '}
              <span className="font-code">scikit-learn</span>,{' '}
              <span className="font-code">sympy</span>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS & COLOR THEMES VIEW */}
      {view === 'settings' && (
        <div className="flex flex-col flex-1 min-h-0 px-3 py-2 gap-4 overflow-y-auto text-[13px]">
          {/* Color Theme Picker */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--vsc-text-strong)]">
              <Palette className="w-3.5 h-3.5 text-[var(--vsc-accent)]" />
              <span>Color Theme</span>
            </div>
            <div className="space-y-1">
              {THEME_LIST.map((themeItem) => {
                const selected = settings.theme === themeItem.id;
                return (
                  <button
                    key={themeItem.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: themeItem.id as ThemeId })}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left text-[12px] border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--vsc-selection)] border-[var(--vsc-accent)] text-[var(--vsc-text-strong)]'
                        : 'bg-[var(--vsc-bg)] border-[var(--vsc-border-subtle)] text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="flex items-center shrink-0 w-7 h-4 border border-black/25 overflow-hidden"
                        aria-hidden="true"
                      >
                        <span
                          className="w-1/2 h-full"
                          style={{ backgroundColor: themeItem.editor.bg }}
                        />
                        <span
                          className="w-1/4 h-full"
                          style={{ backgroundColor: themeItem.editor.keyword }}
                        />
                        <span
                          className="w-1/4 h-full"
                          style={{ backgroundColor: themeItem.ui.accent }}
                        />
                      </span>
                      <span className="truncate">{themeItem.name}</span>
                    </div>
                    {selected && (
                      <Check className="w-3.5 h-3.5 text-[var(--vsc-accent)] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--vsc-border-subtle)] space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="setting-font-size" className="text-[var(--vsc-text)]">
                  Editor Font Size
                </label>
                <span className="font-code text-[12px] text-[var(--vsc-text-muted)] tabular-nums">
                  {settings.fontSize}px
                </span>
              </div>
              <input
                id="setting-font-size"
                type="range"
                min={11}
                max={22}
                value={settings.fontSize}
                onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                className="w-full accent-[var(--vsc-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="setting-tab-size" className="block text-[var(--vsc-text)]">
                Tab Size
              </label>
              <select
                id="setting-tab-size"
                value={settings.tabSize}
                onChange={(e) =>
                  onUpdateSettings({ tabSize: Number(e.target.value) === 4 ? 4 : 2 })
                }
                className="w-full bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] px-2.5 py-1.5 border border-[var(--vsc-border)] focus:border-[var(--vsc-accent)] outline-none"
              >
                <option value={2}>2 Spaces</option>
                <option value={4}>4 Spaces</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="setting-cpp-std" className="block text-[var(--vsc-text)]">
                Default C++ Standard
              </label>
              <select
                id="setting-cpp-std"
                value={settings.cppStandard}
                onChange={(e) =>
                  onUpdateSettings({ cppStandard: e.target.value as CppStandard })
                }
                className="w-full bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] px-2.5 py-1.5 border border-[var(--vsc-border)] focus:border-[var(--vsc-accent)] outline-none"
              >
                <option value="c++17">C++17</option>
                <option value="c++20">C++20</option>
                <option value="c++23">C++23</option>
              </select>
            </div>

            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span>Word Wrap</span>
              <input
                type="checkbox"
                checked={settings.wordWrap}
                onChange={(e) => onUpdateSettings({ wordWrap: e.target.checked })}
                className="w-4 h-4 accent-[var(--vsc-accent)]"
              />
            </label>

            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span>Auto Save Changes</span>
              <input
                type="checkbox"
                checked={settings.autoSave}
                onChange={(e) => onUpdateSettings({ autoSave: e.target.checked })}
                className="w-4 h-4 accent-[var(--vsc-accent)]"
              />
            </label>
          </div>
        </div>
      )}
    </aside>
  );
}
