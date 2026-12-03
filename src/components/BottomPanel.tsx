import {
  AlertCircle,
  AlertTriangle,
  Box,
  FilePlus2,
  Maximize2,
  Minimize2,
  Play,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { GraphicsViewport } from './GraphicsViewport.tsx';
import type { CompilerDiagnostic, ExecutionResult, PanelTab } from '../types/ide.ts';

interface BottomPanelProps {
  activeTab: PanelTab;
  onSelectTab: (tab: PanelTab) => void;
  result: ExecutionResult | null;
  isRunning: boolean;
  runStatusText: string;
  stdin: string;
  onChangeStdin: (value: string) => void;
  diagnostics: CompilerDiagnostic[];
  activeFilename: string;
  isHtmlFile: boolean;
  htmlContent: string;
  height: number;
  maximized: boolean;
  graphicsFullscreen: boolean;
  onToggleMaximize: () => void;
  onToggleGraphicsFullscreen: () => void;
  onClose: () => void;
  onClearOutput: () => void;
  onRunActive: () => void;
  onCreateMissingHeader: (headerPath: string) => void;
  onRunInMobilePython: () => void;
  onJumpToLine: (line: number, column: number) => void;
  onStartResize: (e: React.MouseEvent) => void;
}

export function BottomPanel({
  activeTab,
  onSelectTab,
  result,
  isRunning,
  runStatusText,
  stdin,
  onChangeStdin,
  diagnostics,
  activeFilename,
  isHtmlFile,
  htmlContent,
  height,
  maximized,
  graphicsFullscreen,
  onToggleMaximize,
  onToggleGraphicsFullscreen,
  onClose,
  onClearOutput,
  onRunActive,
  onCreateMissingHeader,
  onRunInMobilePython,
  onJumpToLine,
  onStartResize,
}: BottomPanelProps) {
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const hasGraphics = Boolean(result?.graphicsScene) || (result?.plots?.length ?? 0) > 0;
  const missingHints = result?.missingLibraries ?? [];

  return (
    <>
      <section
        className="flex flex-col bg-[var(--vsc-bg)] border-t border-[var(--vsc-border)] shrink-0"
        style={{ height: maximized ? '68vh' : `${height}px` }}
        aria-label="Integrated Panel"
      >
        {/* Drag Resize Handle */}
        <div
          onMouseDown={onStartResize}
          className="hidden md:block h-[3px] -mt-[2px] cursor-ns-resize hover:bg-[var(--vsc-accent)] transition-colors"
          title="Drag to resize panel"
        />

        {/* Panel Tab Bar */}
        <div className="flex items-center justify-between h-[35px] px-3 border-b border-[var(--vsc-border-subtle)] bg-[var(--vsc-bg)] shrink-0">
          <div className="flex items-center gap-4 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => onSelectTab('problems')}
              className={`relative flex items-center gap-1.5 h-[35px] text-[11px] font-medium tracking-wide whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'problems'
                  ? 'text-[var(--vsc-text-strong)]'
                  : 'text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text)]'
              }`}
            >
              <span>PROBLEMS</span>
              {diagnostics.length > 0 && (
                <span className="text-[11px] font-code tabular-nums text-[var(--vsc-text)]">
                  ({diagnostics.length})
                </span>
              )}
              {activeTab === 'problems' && (
                <span className="absolute bottom-0 left-0 right-0 h-[1px] bg-[var(--vsc-accent)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('terminal')}
              className={`relative flex items-center gap-1.5 h-[35px] text-[11px] font-medium tracking-wide whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'terminal'
                  ? 'text-[var(--vsc-text-strong)]'
                  : 'text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text)]'
              }`}
            >
              <span>TERMINAL</span>
              {activeTab === 'terminal' && (
                <span className="absolute bottom-0 left-0 right-0 h-[1px] bg-[var(--vsc-accent)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('graphics')}
              className={`relative flex items-center gap-1.5 h-[35px] text-[11px] font-medium tracking-wide whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'graphics'
                  ? 'text-[var(--vsc-text-strong)]'
                  : 'text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text)]'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D / GRAPHICS</span>
              {hasGraphics && (
                <span className="px-1 py-0 text-[10px] font-code bg-[var(--vsc-accent)] text-white">
                  {result?.graphicsScene
                    ? result.graphicsScene.mode.toUpperCase()
                    : `${result?.plots?.length ?? 1} PLOT`}
                </span>
              )}
              {activeTab === 'graphics' && (
                <span className="absolute bottom-0 left-0 right-0 h-[1px] bg-[var(--vsc-accent)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('input')}
              className={`relative flex items-center gap-1.5 h-[35px] text-[11px] font-medium tracking-wide whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'input'
                  ? 'text-[var(--vsc-text-strong)]'
                  : 'text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text)]'
              }`}
            >
              <span>INPUT (STDIN)</span>
              {stdin.trim().length > 0 && (
                <span className="text-[10px] text-[var(--vsc-accent)] font-code">*</span>
              )}
              {activeTab === 'input' && (
                <span className="absolute bottom-0 left-0 right-0 h-[1px] bg-[var(--vsc-accent)]" />
              )}
            </button>

            {isHtmlFile && (
              <button
                type="button"
                onClick={() => onSelectTab('preview')}
                className={`relative flex items-center gap-1.5 h-[35px] text-[11px] font-medium tracking-wide whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'preview'
                    ? 'text-[var(--vsc-text-strong)]'
                    : 'text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text)]'
                }`}
              >
                <span>PREVIEW</span>
                {activeTab === 'preview' && (
                  <span className="absolute bottom-0 left-0 right-0 h-[1px] bg-[var(--vsc-accent)]" />
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 ml-2">
            <button
              type="button"
              onClick={onRunActive}
              disabled={isRunning || !activeFilename}
              className="p-1.5 text-[var(--vsc-run-icon)] hover:bg-[var(--vsc-hover)] disabled:opacity-40 rounded-xs cursor-pointer"
              title="Run Active File"
              aria-label="Run Active File"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
            <button
              type="button"
              onClick={onClearOutput}
              className="p-1.5 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
              title="Clear Output"
              aria-label="Clear Output"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleMaximize}
              className="p-1.5 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
              title={maximized ? 'Restore Panel Size' : 'Maximize Panel Size'}
              aria-label={maximized ? 'Restore Panel Size' : 'Maximize Panel Size'}
            >
              {maximized ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
              title="Close Panel"
              aria-label="Close Panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Panel Body */}
        <div className="flex-1 min-h-0 overflow-auto bg-[var(--vsc-bg)]">
          {activeTab === 'terminal' && (
            <div className="p-3 font-code text-[13px] leading-relaxed select-text">
              {isRunning && (
                <div className="text-[var(--vsc-accent)]">
                  {runStatusText || `Compiling and running ${activeFilename}...`}
                </div>
              )}

              {!isRunning && !result && (
                <div className="text-[var(--vsc-text-muted)]">
                  {activeFilename
                    ? `Press Run (or Ctrl+Enter / F5) to compile and execute ${activeFilename}.`
                    : 'Create or open a code file to compile and run it here.'}
                </div>
              )}

              {!isRunning && result && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--vsc-text-muted)] border-b border-[var(--vsc-border-subtle)] pb-1.5">
                    <span className="text-[var(--vsc-text-strong)]">{result.compilerLabel}</span>
                    <span>·</span>
                    <span
                      className={
                        result.success ? 'text-[var(--vsc-run-icon)]' : 'text-[var(--vsc-error)]'
                      }
                    >
                      {result.success
                        ? 'Exited with code 0'
                        : result.stage === 'compile'
                        ? 'Compilation failed'
                        : result.timedOut
                        ? 'Time limit exceeded'
                        : `Exited with code ${result.exitCode ?? 1}`}
                    </span>
                    <span>·</span>
                    <span className="tabular-nums">{result.durationMs} ms</span>
                    {hasGraphics && (
                      <button
                        type="button"
                        onClick={() => onSelectTab('graphics')}
                        className="ml-auto flex items-center gap-1 px-2 py-0.5 text-[11px] font-sans bg-[var(--vsc-accent)] text-white hover:bg-[var(--vsc-accent-hover)] cursor-pointer"
                      >
                        <Box className="w-3 h-3" />
                        <span>
                          {result?.graphicsScene?.mode === 'mujoco'
                            ? 'Open MuJoCo 3D Simulator'
                            : 'Open 3D / Graphics View'}
                        </span>
                      </button>
                    )}
                  </div>

                  {result.runtimeNotes && result.runtimeNotes.length > 0 && (
                    <div className="space-y-1 font-sans text-[12px]">
                      {result.runtimeNotes.map((note, idx) => (
                        <div
                          key={idx}
                          className="px-2.5 py-1.5 bg-[var(--vsc-sidebar)] border-l-2 border-[var(--vsc-accent)] text-[var(--vsc-text)]"
                        >
                          {note}
                        </div>
                      ))}
                    </div>
                  )}

                  {missingHints.length > 0 && (
                    <div className="space-y-2 font-sans text-[12px]">
                      {missingHints.map((hint, idx) => (
                        <div
                          key={`${hint.name}:${idx}`}
                          className="p-2.5 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] space-y-2"
                        >
                          <div className="text-[var(--vsc-warning)] font-medium">
                            Missing {hint.kind === 'cpp-header' ? 'C/C++ Header' : 'Python Library'}:{' '}
                            <code className="font-code">{hint.name}</code>
                          </div>
                          <p className="text-[var(--vsc-text-muted)] leading-snug">{hint.suggestion}</p>
                          <div className="flex flex-wrap items-center gap-2">
                            {hint.canCreateHeader && (
                              <button
                                type="button"
                                onClick={() => onCreateMissingHeader(hint.name)}
                                className="flex items-center gap-1.5 px-2.5 py-1 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[11px] font-medium cursor-pointer"
                              >
                                <FilePlus2 className="w-3.5 h-3.5" />
                                <span>Create {hint.name} in Workspace</span>
                              </button>
                            )}
                            {hint.canRunInMobilePy && (
                              <button
                                type="button"
                                onClick={onRunInMobilePython}
                                className="flex items-center gap-1.5 px-2.5 py-1 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[11px] font-medium cursor-pointer"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Run in Mobile Scientific Python (ML)</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {result.compileOutput && result.stage === 'run' && (
                    <pre className="whitespace-pre-wrap break-words text-[var(--vsc-warning)] text-[12px] m-0">
                      {result.compileOutput}
                    </pre>
                  )}

                  {result.stdout && (
                    <pre className="whitespace-pre-wrap break-words text-[var(--vsc-text-strong)] m-0">
                      {result.stdout}
                    </pre>
                  )}

                  {result.stderr && (
                    <pre className="whitespace-pre-wrap break-words text-[var(--vsc-error)] m-0">
                      {result.stderr}
                    </pre>
                  )}

                  {result.success && !result.stdout && !result.stderr && !hasGraphics && (
                    <div className="text-[var(--vsc-text-muted)] text-[12px]">
                      Program finished with no output.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'graphics' && (
            <GraphicsViewport
              scene={result?.graphicsScene ?? null}
              plots={result?.plots ?? []}
              fullscreen={graphicsFullscreen}
              onToggleFullscreen={onToggleGraphicsFullscreen}
            />
          )}

          {activeTab === 'input' && (
            <div className="flex flex-col h-full p-3 gap-2">
              <div className="flex items-center justify-between text-[12px] text-[var(--vsc-text-muted)]">
                <span>
                  Standard input for C++ <code className="text-[var(--vsc-accent)]">cin</code> or
                  Python <code className="text-[var(--vsc-accent)]">input()</code>
                </span>
                {stdin && (
                  <button
                    type="button"
                    onClick={() => onChangeStdin('')}
                    className="text-[var(--vsc-text)] hover:text-[var(--vsc-text-strong)] cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                value={stdin}
                onChange={(e) => onChangeStdin(e.target.value)}
                placeholder={'Example:\nAli\n15 27'}
                className="flex-1 w-full bg-[var(--vsc-sidebar)] text-[var(--vsc-text-strong)] font-code text-[13px] p-2.5 border border-[var(--vsc-border)] focus:border-[var(--vsc-accent)] outline-none resize-none"
              />
            </div>
          )}

          {activeTab === 'problems' && (
            <div className="p-2 text-[13px]">
              {diagnostics.length === 0 ? (
                <div className="px-2 py-2 text-[var(--vsc-text-muted)]">
                  No problems have been detected in the workspace.
                </div>
              ) : (
                <div className="space-y-0.5">
                  <div className="px-2 py-1 text-[12px] text-[var(--vsc-text-muted)] flex items-center gap-3">
                    <span>{activeFilename}</span>
                    <span>
                      {errorCount} error{errorCount === 1 ? '' : 's'}, {warningCount} warning
                      {warningCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  {diagnostics.map((diag, index) => (
                    <button
                      key={`${diag.line}:${diag.column}:${index}`}
                      type="button"
                      onClick={() => onJumpToLine(diag.line, diag.column)}
                      className="w-full flex items-start gap-2 px-3 py-1.5 text-left hover:bg-[var(--vsc-hover)] cursor-pointer"
                    >
                      {diag.severity === 'error' ? (
                        <AlertCircle className="w-4 h-4 text-[var(--vsc-error)] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[var(--vsc-warning)] shrink-0 mt-0.5" />
                      )}
                      <span className="text-[var(--vsc-text)] flex-1 break-words">
                        {diag.message}
                      </span>
                      <span className="text-[var(--vsc-text-muted)] font-code text-[12px] tabular-nums shrink-0">
                        [Ln {diag.line}, Col {diag.column}]
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'preview' && isHtmlFile && (
            <iframe
              title="HTML Live Preview"
              sandbox="allow-scripts"
              srcDoc={htmlContent}
              className="w-full h-full bg-white border-0"
            />
          )}
        </div>
      </section>

      {/* Fullscreen Mobile-Native 3D / Graphics Modal */}
      {graphicsFullscreen && hasGraphics && (
        <div className="fixed inset-0 z-50 bg-[#0b101b] flex flex-col">
          <GraphicsViewport
            scene={result?.graphicsScene ?? null}
            plots={result?.plots ?? []}
            fullscreen
            onToggleFullscreen={onToggleGraphicsFullscreen}
          />
        </div>
      )}
    </>
  );
}
