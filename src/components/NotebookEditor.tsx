import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo,
} from '@codemirror/commands';
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import { python } from '@codemirror/lang-python';
import { markdown } from '@codemirror/lang-markdown';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Download,
  Eraser,
  FileText,
  Loader2,
  Maximize2,
  Play,
  PlayCircle,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCodeCell,
  createMarkdownCell,
  parseNotebook,
  serializeNotebook,
  type NotebookCell,
  type NotebookDocument,
  type NotebookOutput,
} from '../shared/notebook.ts';
import type { VsCodeTheme } from '../shared/themes.ts';
import { resetNotebookKernel, runNotebookCell } from '../lib/pyodideRunner.ts';
import { GraphicsViewport } from './GraphicsViewport.tsx';

export interface NotebookEditorHandle {
  runAllCells: () => Promise<void>;
  runActiveCell: () => Promise<void>;
  insertText: (text: string) => void;
  triggerUndo: () => void;
  triggerRedo: () => void;
  focus: () => void;
}

interface NotebookEditorProps {
  fileId: string;
  value: string;
  theme: VsCodeTheme;
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  workspaceFiles: Array<{ path: string; content: string }>;
  onChange: (nextValue: string) => void;
  onSave: () => void;
  onRunningChange?: (running: boolean, status?: string) => void;
}

function createCellSyntaxHighlighting(theme: VsCodeTheme) {
  const c = theme.editor;
  const style = HighlightStyle.define([
    { tag: [t.comment, t.lineComment, t.blockComment], color: c.comment, fontStyle: 'italic' },
    { tag: [t.keyword, t.modifier, t.self, t.atom], color: c.keyword },
    { tag: [t.controlKeyword, t.moduleKeyword, t.meta], color: c.controlKeyword },
    { tag: [t.operatorKeyword, t.definitionKeyword], color: c.keyword },
    { tag: [t.string, t.special(t.string), t.character], color: c.string },
    { tag: [t.escape, t.regexp], color: c.escape },
    { tag: [t.number, t.integer, t.float], color: c.number },
    { tag: [t.bool, t.null], color: c.keyword },
    { tag: [t.typeName, t.className, t.namespace], color: c.type },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: c.func },
    { tag: [t.variableName, t.propertyName], color: c.variable },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket, t.paren, t.brace], color: c.punctuation },
    { tag: [t.heading, t.heading1, t.heading2, t.heading3], color: c.keyword, fontWeight: 'bold' },
    { tag: [t.strong], fontWeight: 'bold', color: c.keyword },
    { tag: [t.emphasis], fontStyle: 'italic' },
  ]);
  return syntaxHighlighting(style, { fallback: true });
}

function createCellTheme(theme: VsCodeTheme, fontSize: number) {
  const c = theme.editor;
  return EditorView.theme(
    {
      '&': {
        color: c.fg,
        backgroundColor: c.bg,
        fontSize: `${fontSize}px`,
      },
      '.cm-scroller': {
        overflowX: 'auto',
      },
      '.cm-content': {
        caretColor: c.caret,
        padding: '8px 0',
        minHeight: '34px',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: c.caret,
        borderLeftWidth: '2px',
      },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
        {
          backgroundColor: c.selection,
        },
      '.cm-activeLine': {
        backgroundColor: c.activeLine,
      },
      '.cm-gutters': {
        backgroundColor: c.gutterBg,
        color: c.gutterFg,
        border: 'none',
        paddingRight: '6px',
        userSelect: 'none',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        padding: '0 6px 0 10px',
        minWidth: '30px',
        fontVariantNumeric: 'tabular-nums',
      },
      '.cm-activeLineGutter': {
        backgroundColor: c.gutterBg,
        color: c.gutterActiveFg,
      },
      '.cm-matchingBracket': {
        backgroundColor: c.matchingBracketBg,
        outline: `1px solid ${c.matchingBracketBorder}`,
      },
      '.cm-tooltip': {
        backgroundColor: theme.ui.sidebar,
        border: `1px solid ${theme.ui.border}`,
        color: theme.ui.text,
      },
    },
    { dark: theme.isDark }
  );
}

interface CellCodeEditorProps {
  cellId: string;
  value: string;
  mode: 'python' | 'markdown';
  theme: VsCodeTheme;
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  onChange: (next: string) => void;
  onFocus: (view: EditorView) => void;
  onRunInPlace: () => void;
  onRunAndAdvance: () => void;
  onSave: () => void;
  registerView: (cellId: string, view: EditorView | null) => void;
}

function CellCodeEditor({
  cellId,
  value,
  mode,
  theme,
  fontSize,
  tabSize,
  wordWrap,
  onChange,
  onFocus,
  onRunInPlace,
  onRunAndAdvance,
  onSave,
  registerView,
}: CellCodeEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);

  const langComp = useRef(new Compartment()).current;
  const themeComp = useRef(new Compartment()).current;
  const hlComp = useRef(new Compartment()).current;
  const wrapComp = useRef(new Compartment()).current;
  const tabComp = useRef(new Compartment()).current;

  const cbRef = useRef({ onChange, onFocus, onRunInPlace, onRunAndAdvance, onSave });
  cbRef.current = { onChange, onFocus, onRunInPlace, onRunAndAdvance, onSave };

  useEffect(() => {
    if (!hostRef.current) return;

    const shortcuts = keymap.of([
      {
        key: 'Shift-Enter',
        preventDefault: true,
        run: () => {
          cbRef.current.onRunAndAdvance();
          return true;
        },
      },
      {
        key: 'Mod-Enter',
        preventDefault: true,
        run: () => {
          cbRef.current.onRunInPlace();
          return true;
        },
      },
      {
        key: 'Mod-s',
        preventDefault: true,
        run: () => {
          cbRef.current.onSave();
          return true;
        },
      },
    ]);

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        highlightActiveLine(),
        shortcuts,
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        langComp.of(mode === 'markdown' ? markdown() : python()),
        themeComp.of(createCellTheme(theme, fontSize)),
        hlComp.of(createCellSyntaxHighlighting(theme)),
        wrapComp.of(wordWrap ? EditorView.lineWrapping : []),
        tabComp.of([EditorState.tabSize.of(tabSize), indentUnit.of(' '.repeat(tabSize))]),
        EditorView.domEventHandlers({
          focus: (_e, view) => {
            cbRef.current.onFocus(view);
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            cbRef.current.onChange(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    registerView(cellId, view);

    return () => {
      registerView(cellId, null);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cellId]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: langComp.reconfigure(mode === 'markdown' ? markdown() : python()),
    });
  }, [mode, langComp]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: [
        themeComp.reconfigure(createCellTheme(theme, fontSize)),
        hlComp.reconfigure(createCellSyntaxHighlighting(theme)),
      ],
    });
  }, [theme, fontSize, themeComp, hlComp]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapComp.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap, wrapComp]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: tabComp.reconfigure([
        EditorState.tabSize.of(tabSize),
        indentUnit.of(' '.repeat(tabSize)),
      ]),
    });
  }, [tabSize, tabComp]);

  return <div ref={hostRef} className="w-full" />;
}

// Safe React Markdown renderer (no raw HTML injection)
function renderInlineMarkdown(line: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(line.slice(lastIndex, match.index));
    }
    const seg = match[0];
    if (seg.startsWith('`') && seg.endsWith('`')) {
      tokens.push(
        <code
          key={keyIdx++}
          className="px-1 py-0.5 rounded-xs bg-[var(--vsc-sidebar)] border border-[var(--vsc-border-subtle)] font-code text-[0.9em] text-[var(--vsc-text-strong)]"
        >
          {seg.slice(1, -1)}
        </code>
      );
    } else if (seg.startsWith('**') && seg.endsWith('**')) {
      tokens.push(
        <strong key={keyIdx++} className="font-semibold text-[var(--vsc-text-strong)]">
          {seg.slice(2, -2)}
        </strong>
      );
    }
    lastIndex = match.index + seg.length;
  }

  if (lastIndex < line.length) {
    tokens.push(line.slice(lastIndex));
  }
  return tokens;
}

function SafeMarkdownPreview({ source }: { source: string }) {
  const lines = source.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <pre
          key={`code-${i}`}
          className="my-2 p-2.5 bg-[var(--vsc-sidebar)] border border-[var(--vsc-border-subtle)] font-code text-[12px] overflow-x-auto text-[var(--vsc-text)]"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h3 key={`h3-${i}`} className="text-[14px] font-semibold text-[var(--vsc-text-strong)] mt-2 mb-1">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h2
          key={`h2-${i}`}
          className="text-[16px] font-semibold text-[var(--vsc-text-strong)] mt-2 mb-1 pb-1 border-b border-[var(--vsc-border-subtle)]"
        >
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(
        <h1
          key={`h1-${i}`}
          className="text-[19px] font-bold text-[var(--vsc-text-strong)] mt-1 mb-1.5 pb-1 border-b border-[var(--vsc-border-subtle)]"
        >
          {renderInlineMarkdown(trimmed.slice(2))}
        </h1>
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const items: string[] = [];
      while (
        i < lines.length &&
        (lines[i].trim().startsWith('- ') || lines[i].trim().startsWith('* '))
      ) {
        items.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 my-1.5 space-y-0.5 text-[13px] text-[var(--vsc-text)]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (!trimmed) {
      i++;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-[13px] leading-relaxed text-[var(--vsc-text)] my-1">
        {renderInlineMarkdown(raw)}
      </p>
    );
    i++;
  }

  if (blocks.length === 0) {
    return (
      <p className="text-[12px] italic text-[var(--vsc-text-muted)]">
        Empty Markdown cell — tap to edit...
      </p>
    );
  }

  return <div className="space-y-0.5">{blocks}</div>;
}

export const NotebookEditor = forwardRef<NotebookEditorHandle, NotebookEditorProps>(
  function NotebookEditor(
    {
      fileId,
      value,
      theme,
      fontSize,
      tabSize,
      wordWrap,
      workspaceFiles,
      onChange,
      onSave,
      onRunningChange,
    },
    ref
  ) {
    const [doc, setDoc] = useState<NotebookDocument>(() => parseNotebook(value));
    const [selectedCellId, setSelectedCellId] = useState<string | null>(
      () => parseNotebook(value).cells[0]?.id ?? null
    );
    const [editingMarkdownIds, setEditingMarkdownIds] = useState<Set<string>>(new Set());
    const [runningCellId, setRunningCellId] = useState<string | null>(null);
    const [isRunningAll, setIsRunningAll] = useState(false);
    const [kernelStatus, setKernelStatus] = useState<string>('Python 3.12 ML · Idle');
    const [cellDurations, setCellDurations] = useState<Record<string, number>>({});
    const [runtimeNote, setRuntimeNote] = useState<string | null>(null);
    const [zoomedPlot, setZoomedPlot] = useState<string | null>(null);

    const execCounterRef = useRef<number>(1);
    const docRef = useRef<NotebookDocument>(doc);
    docRef.current = doc;
    const lastSerializedRef = useRef<string>(value);
    const currentFileIdRef = useRef<string>(fileId);
    const cellViewsRef = useRef<Map<string, EditorView>>(new Map());
    const activeViewRef = useRef<EditorView | null>(null);

    // Sync when switching between different .ipynb files or external content reload
    useEffect(() => {
      const switched = fileId !== currentFileIdRef.current;
      if (switched || value !== lastSerializedRef.current) {
        currentFileIdRef.current = fileId;
        lastSerializedRef.current = value;
        const parsed = parseNotebook(value);
        setDoc(parsed);
        const maxExec = parsed.cells.reduce(
          (acc, c) => (typeof c.execution_count === 'number' && c.execution_count > acc ? c.execution_count : acc),
          0
        );
        execCounterRef.current = maxExec + 1;
        if (switched) {
          setSelectedCellId(parsed.cells[0]?.id ?? null);
          setEditingMarkdownIds(new Set());
          setCellDurations({});
          setRuntimeNote(null);
        }
      }
    }, [fileId, value]);

    const commitDoc = useCallback(
      (updater: (prev: NotebookDocument) => NotebookDocument) => {
        setDoc((prev) => {
          const next = updater(prev);
          docRef.current = next;
          const serialized = serializeNotebook(next);
          lastSerializedRef.current = serialized;
          onChange(serialized);
          return next;
        });
      },
      [onChange]
    );

    const registerView = useCallback((cellId: string, view: EditorView | null) => {
      if (view) {
        cellViewsRef.current.set(cellId, view);
      } else {
        cellViewsRef.current.delete(cellId);
      }
    }, []);

    const focusCell = useCallback((cellId: string) => {
      setSelectedCellId(cellId);
      window.setTimeout(() => {
        const view = cellViewsRef.current.get(cellId);
        if (view) {
          activeViewRef.current = view;
          view.focus();
        }
      }, 30);
    }, []);

    const handleAddCell = useCallback(
      (type: 'code' | 'markdown', afterIndex?: number) => {
        const newCell = type === 'code' ? createCodeCell('') : createMarkdownCell('');
        commitDoc((prev) => {
          const idx =
            typeof afterIndex === 'number'
              ? Math.min(prev.cells.length, afterIndex + 1)
              : prev.cells.length;
          const nextCells = [...prev.cells];
          nextCells.splice(idx, 0, newCell);
          return { ...prev, cells: nextCells };
        });
        if (type === 'markdown') {
          setEditingMarkdownIds((prev) => new Set(prev).add(newCell.id));
        }
        focusCell(newCell.id);
      },
      [commitDoc, focusCell]
    );

    const handleDeleteCell = useCallback(
      (cellId: string) => {
        commitDoc((prev) => {
          const filtered = prev.cells.filter((c) => c.id !== cellId);
          return {
            ...prev,
            cells: filtered.length > 0 ? filtered : [createCodeCell('')],
          };
        });
      },
      [commitDoc]
    );

    const handleMoveCell = useCallback(
      (index: number, delta: -1 | 1) => {
        commitDoc((prev) => {
          const target = index + delta;
          if (target < 0 || target >= prev.cells.length) return prev;
          const next = [...prev.cells];
          const [moved] = next.splice(index, 1);
          next.splice(target, 0, moved);
          return { ...prev, cells: next };
        });
      },
      [commitDoc]
    );

    const handleToggleCellType = useCallback(
      (cellId: string) => {
        commitDoc((prev) => ({
          ...prev,
          cells: prev.cells.map((c) => {
            if (c.id !== cellId) return c;
            if (c.cell_type === 'code') {
              return { id: c.id, cell_type: 'markdown', source: c.source, metadata: c.metadata };
            }
            return {
              id: c.id,
              cell_type: 'code',
              source: c.source,
              execution_count: null,
              outputs: [],
              metadata: c.metadata,
            };
          }),
        }));
      },
      [commitDoc]
    );

    const handleUpdateCellSource = useCallback(
      (cellId: string, nextSource: string) => {
        commitDoc((prev) => ({
          ...prev,
          cells: prev.cells.map((c) => (c.id === cellId ? { ...c, source: nextSource } : c)),
        }));
      },
      [commitDoc]
    );

    const executeCellById = useCallback(
      async (cellId: string): Promise<boolean> => {
        const cell = docRef.current.cells.find((c) => c.id === cellId);
        if (!cell) return true;

        if (cell.cell_type === 'markdown') {
          setEditingMarkdownIds((prev) => {
            const next = new Set(prev);
            next.delete(cellId);
            return next;
          });
          return true;
        }

        setRunningCellId(cellId);
        setKernelStatus('Running cell...');
        onRunningChange?.(true, 'Running notebook cell...');

        try {
          const res = await runNotebookCell({
            notebookId: fileId,
            code: cell.source,
            workspaceFiles,
            onProgress: (status) => {
              setKernelStatus(status);
              onRunningChange?.(true, status);
            },
          });

          const count = execCounterRef.current++;
          const outputs: NotebookOutput[] = [];

          if (res.stdout) {
            outputs.push({
              output_type: 'stream',
              name: 'stdout',
              text: res.stdout,
            });
          }

          if (res.resultText !== null) {
            outputs.push({
              output_type: 'execute_result',
              execution_count: count,
              data: { 'text/plain': res.resultText },
            });
          }

          for (const pngBase64 of res.plots) {
            outputs.push({
              output_type: 'display_data',
              data: { 'image/png': pngBase64 },
            });
          }

          if (res.graphicsScene) {
            outputs.push({
              output_type: 'display_data',
              data: { 'application/vnd.codedesk.graphics+json': res.graphicsScene },
            });
          }

          if (res.stderr) {
            if (!res.success) {
              const tbLines = res.stderr.split('\n');
              const lastLine = tbLines.filter((l) => l.trim()).pop() ?? 'Error';
              const colonIdx = lastLine.indexOf(':');
              outputs.push({
                output_type: 'error',
                ename: colonIdx > 0 ? lastLine.slice(0, colonIdx).trim() : 'Error',
                evalue: colonIdx > 0 ? lastLine.slice(colonIdx + 1).trim() : lastLine,
                traceback: tbLines,
              });
            } else {
              outputs.push({
                output_type: 'stream',
                name: 'stderr',
                text: res.stderr,
              });
            }
          }

          setCellDurations((prev) => ({ ...prev, [cellId]: res.durationMs }));
          if (res.runtimeNotes.length > 0) {
            setRuntimeNote(res.runtimeNotes[res.runtimeNotes.length - 1]);
          }

          commitDoc((prev) => ({
            ...prev,
            cells: prev.cells.map((c) =>
              c.id === cellId
                ? {
                    ...c,
                    execution_count: count,
                    outputs,
                  }
                : c
            ),
          }));

          setKernelStatus(`Python 3.12 ML · Ready (${res.durationMs} ms)`);
          return res.success;
        } finally {
          setRunningCellId(null);
          onRunningChange?.(false, '');
        }
      },
      [fileId, workspaceFiles, commitDoc, onRunningChange]
    );

    const handleRunAndAdvance = useCallback(
      async (cellId: string) => {
        if (runningCellId || isRunningAll) return;
        const cells = docRef.current.cells;
        const idx = cells.findIndex((c) => c.id === cellId);
        await executeCellById(cellId);

        const latest = docRef.current.cells;
        if (idx >= 0 && idx + 1 < latest.length) {
          focusCell(latest[idx + 1].id);
        } else {
          handleAddCell('code', idx);
        }
      },
      [runningCellId, isRunningAll, executeCellById, focusCell, handleAddCell]
    );

    const handleRunAllCells = useCallback(async () => {
      if (runningCellId || isRunningAll) return;
      setIsRunningAll(true);
      try {
        const snapshot = [...docRef.current.cells];
        for (const cell of snapshot) {
          const ok = await executeCellById(cell.id);
          if (!ok) break;
        }
      } finally {
        setIsRunningAll(false);
      }
    }, [runningCellId, isRunningAll, executeCellById]);

    const handleRestartKernel = useCallback(async () => {
      await resetNotebookKernel(fileId);
      execCounterRef.current = 1;
      setCellDurations({});
      setRuntimeNote(null);
      commitDoc((prev) => ({
        ...prev,
        cells: prev.cells.map((c) =>
          c.cell_type === 'code' ? { ...c, execution_count: null } : c
        ),
      }));
      setKernelStatus('Kernel restarted · Ready');
    }, [fileId, commitDoc]);

    const handleClearAllOutputs = useCallback(() => {
      setCellDurations({});
      commitDoc((prev) => ({
        ...prev,
        cells: prev.cells.map((c) =>
          c.cell_type === 'code' ? { ...c, execution_count: null, outputs: [] } : c
        ),
      }));
    }, [commitDoc]);

    useImperativeHandle(ref, () => ({
      runAllCells: handleRunAllCells,
      async runActiveCell() {
        const target = selectedCellId ?? docRef.current.cells[0]?.id;
        if (target) {
          await executeCellById(target);
        }
      },
      insertText(text: string) {
        const view = activeViewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        const insertStr = text === '\t' ? ' '.repeat(tabSize) : text;
        view.dispatch({
          changes: { from, to, insert: insertStr },
          selection: { anchor: from + insertStr.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      triggerUndo() {
        if (activeViewRef.current) {
          undo(activeViewRef.current);
          activeViewRef.current.focus();
        }
      },
      triggerRedo() {
        if (activeViewRef.current) {
          redo(activeViewRef.current);
          activeViewRef.current.focus();
        }
      },
      focus() {
        activeViewRef.current?.focus();
      },
    }));

    const isBusy = Boolean(runningCellId) || isRunningAll;
    const codeCellCount = useMemo(
      () => doc.cells.filter((c) => c.cell_type === 'code').length,
      [doc.cells]
    );

    const downloadPlot = (pngBase64: string, index: number) => {
      const a = document.createElement('a');
      a.href = `data:image/png;base64,${pngBase64}`;
      a.download = `notebook_plot_${index + 1}.png`;
      a.click();
    };

    return (
      <div className="flex flex-col h-full w-full bg-[var(--vsc-bg)] text-[var(--vsc-text)] overflow-hidden">
        {/* Sticky VS Code Notebook Toolbar */}
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[var(--vsc-sidebar)] border-b border-[var(--vsc-border-subtle)] shrink-0 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => handleAddCell('code')}
              className="flex items-center gap-1 px-2 py-1 text-[12px] text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer whitespace-nowrap"
              title="Add Code Cell"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--vsc-accent)]" />
              <span>Code</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddCell('markdown')}
              className="flex items-center gap-1 px-2 py-1 text-[12px] text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer whitespace-nowrap"
              title="Add Markdown Cell"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--vsc-accent)]" />
              <span>Markdown</span>
            </button>

            <span className="h-4 w-[1px] bg-[var(--vsc-border)] mx-1" />

            <button
              type="button"
              onClick={() => void handleRunAllCells()}
              disabled={isBusy || codeCellCount === 0}
              className="flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium text-[var(--vsc-run-icon)] hover:bg-[var(--vsc-hover)] disabled:opacity-40 rounded-xs cursor-pointer whitespace-nowrap"
              title="Run All Cells"
            >
              {isRunningAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlayCircle className="w-3.5 h-3.5" />
              )}
              <span>Run All</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRestartKernel()}
              disabled={isBusy}
              className="flex items-center gap-1 px-2 py-1 text-[12px] text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] disabled:opacity-40 rounded-xs cursor-pointer whitespace-nowrap"
              title="Restart Python Kernel (clears memory)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Restart</span>
            </button>

            <button
              type="button"
              onClick={handleClearAllOutputs}
              disabled={isBusy}
              className="flex items-center gap-1 px-2 py-1 text-[12px] text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] disabled:opacity-40 rounded-xs cursor-pointer whitespace-nowrap"
              title="Clear All Outputs"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear Outputs</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[var(--vsc-text-muted)] shrink-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isBusy ? 'bg-[#f59e0b] animate-pulse' : 'bg-[#22c55e]'
              }`}
            />
            <span className="font-code truncate max-w-[200px] sm:max-w-[300px]">
              {kernelStatus}
            </span>
          </div>
        </div>

        {/* Optional Runtime Info Note (PyTorch / Transformers CPU engine notice) */}
        {runtimeNote && (
          <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[var(--vsc-sidebar)]/70 border-b border-[var(--vsc-border-subtle)] text-[11px] text-[var(--vsc-text-muted)] shrink-0">
            <span className="truncate">{runtimeNote}</span>
            <button
              type="button"
              onClick={() => setRuntimeNote(null)}
              className="hover:text-[var(--vsc-text-strong)] cursor-pointer shrink-0"
              aria-label="Dismiss runtime note"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Scrollable Notebook Cells Canvas */}
        <div className="flex-1 min-h-0 overflow-y-auto px-2 sm:px-5 py-4 space-y-3">
          <div className="max-w-5xl mx-auto space-y-3 pb-16">
            {doc.cells.map((cell: NotebookCell, index: number) => {
              const isSelected = selectedCellId === cell.id;
              const isThisRunning = runningCellId === cell.id;
              const isEditingMd = editingMarkdownIds.has(cell.id);
              const duration = cellDurations[cell.id];
              const outputs = cell.outputs ?? [];

              return (
                <div
                  key={cell.id}
                  onClick={() => setSelectedCellId(cell.id)}
                  className={`group relative rounded-xs border transition-colors ${
                    isSelected
                      ? 'border-[var(--vsc-accent)]'
                      : 'border-[var(--vsc-border-subtle)] hover:border-[var(--vsc-border)]'
                  }`}
                >
                  {/* Active left focus accent bar (VS Code style) */}
                  {isSelected && (
                    <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-[var(--vsc-accent)]" />
                  )}

                  {/* Cell Top Mini Bar */}
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-[var(--vsc-sidebar)]/80 border-b border-[var(--vsc-border-subtle)] text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      {cell.cell_type === 'code' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void executeCellById(cell.id);
                          }}
                          disabled={isBusy}
                          className="flex items-center gap-1.5 px-2 py-0.5 bg-[var(--vsc-bg)] hover:bg-[var(--vsc-hover)] border border-[var(--vsc-border)] text-[var(--vsc-run-icon)] disabled:opacity-40 rounded-xs cursor-pointer"
                          title="Run Cell (Shift+Enter)"
                        >
                          {isThisRunning ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3 fill-current" />
                          )}
                          <span className="font-code text-[var(--vsc-text)] tabular-nums">
                            [{isThisRunning ? '*' : cell.execution_count ?? ' '}]
                          </span>
                        </button>
                      ) : (
                        <span className="flex items-center gap-1 px-1.5 py-0.5 text-[var(--vsc-text-muted)] font-code">
                          <FileText className="w-3 h-3" />
                          <span>Markdown</span>
                        </span>
                      )}

                      {cell.cell_type === 'code' && (
                        <span className="text-[var(--vsc-text-muted)] font-code hidden sm:inline">
                          Python
                        </span>
                      )}

                      {typeof duration === 'number' && (
                        <span className="flex items-center gap-1 text-[#22c55e] font-code tabular-nums">
                          <Check className="w-3 h-3" />
                          {duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(1)}s`}
                        </span>
                      )}
                    </div>

                    {/* Cell Action Buttons */}
                    <div className="flex items-center gap-0.5">
                      {cell.cell_type === 'markdown' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingMarkdownIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(cell.id)) next.delete(cell.id);
                              else next.add(cell.id);
                              return next;
                            });
                          }}
                          className="px-1.5 py-0.5 text-[11px] text-[var(--vsc-text)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                        >
                          {isEditingMd ? 'Preview' : 'Edit'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleCellType(cell.id);
                        }}
                        className="p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text-strong)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                        title={
                          cell.cell_type === 'code'
                            ? 'Convert to Markdown'
                            : 'Convert to Python Code'
                        }
                      >
                        {cell.cell_type === 'code' ? (
                          <FileText className="w-3.5 h-3.5" />
                        ) : (
                          <Code2 className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveCell(index, -1);
                        }}
                        disabled={index === 0}
                        className="p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text-strong)] hover:bg-[var(--vsc-hover)] disabled:opacity-30 rounded-xs cursor-pointer"
                        title="Move Cell Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveCell(index, 1);
                        }}
                        disabled={index === doc.cells.length - 1}
                        className="p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text-strong)] hover:bg-[var(--vsc-hover)] disabled:opacity-30 rounded-xs cursor-pointer"
                        title="Move Cell Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAddCell('code', index);
                        }}
                        className="p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text-strong)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                        title="Insert Code Cell Below"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCell(cell.id);
                        }}
                        className="p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-error)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                        title="Delete Cell"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Cell Editor / Markdown Body */}
                  {cell.cell_type === 'code' ? (
                    <div className="bg-[var(--vsc-bg)]">
                      <CellCodeEditor
                        cellId={cell.id}
                        value={cell.source}
                        mode="python"
                        theme={theme}
                        fontSize={fontSize}
                        tabSize={tabSize}
                        wordWrap={wordWrap}
                        onChange={(next) => handleUpdateCellSource(cell.id, next)}
                        onFocus={(view) => {
                          activeViewRef.current = view;
                          setSelectedCellId(cell.id);
                        }}
                        onRunInPlace={() => void executeCellById(cell.id)}
                        onRunAndAdvance={() => void handleRunAndAdvance(cell.id)}
                        onSave={onSave}
                        registerView={registerView}
                      />
                    </div>
                  ) : isEditingMd ? (
                    <div className="bg-[var(--vsc-bg)]">
                      <CellCodeEditor
                        cellId={cell.id}
                        value={cell.source}
                        mode="markdown"
                        theme={theme}
                        fontSize={fontSize}
                        tabSize={tabSize}
                        wordWrap={true}
                        onChange={(next) => handleUpdateCellSource(cell.id, next)}
                        onFocus={(view) => {
                          activeViewRef.current = view;
                          setSelectedCellId(cell.id);
                        }}
                        onRunInPlace={() => void executeCellById(cell.id)}
                        onRunAndAdvance={() => void handleRunAndAdvance(cell.id)}
                        onSave={onSave}
                        registerView={registerView}
                      />
                    </div>
                  ) : (
                    <div
                      onDoubleClick={() =>
                        setEditingMarkdownIds((prev) => new Set(prev).add(cell.id))
                      }
                      onClick={() => {
                        if (isSelected) {
                          setEditingMarkdownIds((prev) => new Set(prev).add(cell.id));
                        }
                      }}
                      className="px-4 py-3 cursor-text bg-[var(--vsc-bg)]"
                    >
                      <SafeMarkdownPreview source={cell.source} />
                    </div>
                  )}

                  {/* Inline Cell Outputs */}
                  {cell.cell_type === 'code' && outputs.length > 0 && (
                    <div className="border-t border-[var(--vsc-border-subtle)] bg-[var(--vsc-sidebar)]/40 px-3 py-2.5 space-y-2.5">
                      {outputs.map((out, outIdx) => {
                        if (out.output_type === 'stream') {
                          return (
                            <pre
                              key={outIdx}
                              className={`font-code text-[12.5px] leading-relaxed whitespace-pre-wrap break-words overflow-x-auto ${
                                out.name === 'stderr'
                                  ? 'text-[var(--vsc-warning)]'
                                  : 'text-[var(--vsc-text)]'
                              }`}
                            >
                              {out.text}
                            </pre>
                          );
                        }

                        if (out.output_type === 'error') {
                          return (
                            <pre
                              key={outIdx}
                              className="font-code text-[12px] leading-relaxed whitespace-pre-wrap break-words overflow-x-auto text-[var(--vsc-error)] border-l-2 border-[var(--vsc-error)] pl-2.5 py-1 bg-[var(--vsc-error)]/5"
                            >
                              {(out.traceback ?? []).join('\n') || `${out.ename}: ${out.evalue}`}
                            </pre>
                          );
                        }

                        const png = out.data?.['image/png'];
                        const plain = out.data?.['text/plain'];
                        const gfx = out.data?.['application/vnd.codedesk.graphics+json'];

                        return (
                          <div key={outIdx} className="space-y-2">
                            {plain && (
                              <pre className="font-code text-[12.5px] leading-relaxed whitespace-pre-wrap break-words overflow-x-auto text-[var(--vsc-text-strong)]">
                                {plain}
                              </pre>
                            )}
                            {png && (
                              <div className="relative inline-block max-w-full rounded-xs border border-[var(--vsc-border)] bg-[#111827] overflow-hidden">
                                <img
                                  src={`data:image/png;base64,${png}`}
                                  alt={`Notebook output plot ${outIdx + 1}`}
                                  className="block max-w-full h-auto max-h-[380px] object-contain cursor-zoom-in"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setZoomedPlot(png);
                                  }}
                                />
                                <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setZoomedPlot(png);
                                    }}
                                    className="p-1 bg-black/70 hover:bg-black text-white rounded-xs cursor-pointer"
                                    title="Zoom Plot"
                                  >
                                    <Maximize2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      downloadPlot(png, outIdx);
                                    }}
                                    className="p-1 bg-black/70 hover:bg-black text-white rounded-xs cursor-pointer"
                                    title="Download PNG"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                            {gfx && (
                              <div className="h-[290px] w-full border border-[var(--vsc-border)] rounded-xs overflow-hidden">
                                <GraphicsViewport scene={gfx} plots={[]} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Bottom Quick Insert Row */}
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleAddCell('code')}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] rounded-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Code Cell</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddCell('markdown')}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text-strong)] text-[12px] rounded-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Markdown Cell</span>
              </button>
            </div>
          </div>
        </div>

        {/* Plot Lightbox Modal */}
        {zoomedPlot && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
            onClick={() => setZoomedPlot(null)}
          >
            <div
              className="relative max-w-[95vw] max-h-[90vh] bg-[#111827] border border-[var(--vsc-border)] p-2"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setZoomedPlot(null)}
                className="absolute top-2 right-2 p-1.5 bg-black/75 hover:bg-black text-white rounded-xs cursor-pointer"
                aria-label="Close plot zoom"
              >
                <X className="w-4 h-4" />
              </button>
              <img
                src={`data:image/png;base64,${zoomedPlot}`}
                alt="Zoomed Matplotlib plot"
                className="max-w-full max-h-[84vh] object-contain"
              />
            </div>
          </div>
        )}
      </div>
    );
  }
);
