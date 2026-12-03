import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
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
  foldGutter,
  foldKeymap,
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
import {
  highlightSelectionMatches,
  openSearchPanel,
  searchKeymap,
} from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { sql } from '@codemirror/lang-sql';
import { java } from '@codemirror/lang-java';
import { rust } from '@codemirror/lang-rust';
import { xml } from '@codemirror/lang-xml';
import type { VsCodeTheme } from '../shared/themes.ts';
import type { CompilerDiagnostic, CursorPosition } from '../types/ide.ts';

function createSyntaxHighlighting(theme: VsCodeTheme) {
  const c = theme.editor;
  const style = HighlightStyle.define([
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: c.comment, fontStyle: 'italic' },
    { tag: [t.keyword, t.modifier, t.self, t.atom], color: c.keyword },
    { tag: [t.controlKeyword, t.moduleKeyword, t.processingInstruction, t.meta], color: c.controlKeyword },
    { tag: [t.operatorKeyword, t.definitionKeyword], color: c.keyword },
    { tag: [t.string, t.special(t.string), t.character], color: c.string },
    { tag: [t.escape, t.regexp], color: c.escape },
    { tag: [t.number, t.integer, t.float], color: c.number },
    { tag: [t.bool, t.null], color: c.keyword },
    { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: c.type },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: c.func },
    { tag: [t.variableName, t.propertyName, t.attributeName], color: c.variable },
    { tag: [t.definition(t.variableName)], color: c.variable },
    { tag: [t.tagName], color: c.tag },
    { tag: [t.angleBracket], color: c.gutterFg },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket, t.paren, t.brace, t.squareBracket], color: c.punctuation },
    { tag: [t.heading, t.heading1, t.heading2, t.heading3], color: c.keyword, fontWeight: 'bold' },
    { tag: [t.strong], fontWeight: 'bold', color: c.keyword },
    { tag: [t.emphasis], fontStyle: 'italic' },
    { tag: [t.link, t.url], color: theme.ui.accent, textDecoration: 'underline' },
    { tag: [t.invalid], color: c.invalid },
  ]);
  return syntaxHighlighting(style, { fallback: true });
}

function createEditorTheme(theme: VsCodeTheme, fontSize: number) {
  const c = theme.editor;
  return EditorView.theme(
    {
      '&': {
        color: c.fg,
        backgroundColor: c.bg,
        fontSize: `${fontSize}px`,
        height: '100%',
      },
      '.cm-content': {
        caretColor: c.caret,
        padding: '8px 0 120px 0',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: c.caret,
        borderLeftWidth: '2px',
      },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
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
        paddingRight: '8px',
        userSelect: 'none',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        padding: '0 8px 0 16px',
        minWidth: '42px',
        fontVariantNumeric: 'tabular-nums',
      },
      '.cm-activeLineGutter': {
        backgroundColor: c.gutterBg,
        color: c.gutterActiveFg,
      },
      '.cm-foldGutter .cm-gutterElement': {
        color: c.gutterFg,
        padding: '0 2px',
        cursor: 'pointer',
      },
      '.cm-matchingBracket, .cm-nonmatchingBracket': {
        backgroundColor: c.matchingBracketBg,
        outline: `1px solid ${c.matchingBracketBorder}`,
      },
      '.cm-selectionMatch': {
        backgroundColor: c.selectionMatchBg,
      },
      '.cm-tooltip': {
        backgroundColor: theme.ui.sidebar,
        border: `1px solid ${theme.ui.border}`,
        color: theme.ui.text,
      },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: theme.ui.focusSelection,
        color: '#ffffff',
      },
    },
    { dark: theme.isDark }
  );
}

function getLanguageExtension(language: string) {
  switch (language) {
    case 'cpp':
    case 'c':
      return cpp();
    case 'python':
      return python();
    case 'javascript':
      return javascript({ jsx: true });
    case 'typescript':
      return javascript({ jsx: true, typescript: true });
    case 'html':
      return html();
    case 'css':
      return css();
    case 'json':
      return json();
    case 'markdown':
      return markdown();
    case 'sql':
      return sql();
    case 'java':
      return java();
    case 'rust':
      return rust();
    case 'xml':
      return xml();
    default:
      return [];
  }
}

const setDiagnosticsEffect = StateEffect.define<CompilerDiagnostic[]>();

const diagnosticDecorationsField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setDiagnosticsEffect)) {
        const builder = new RangeSetBuilder<Decoration>();
        const doc = tr.state.doc;
        const sorted = [...effect.value].sort((a, b) => a.line - b.line);
        const seenLines = new Set<number>();

        for (const diag of sorted) {
          if (diag.line >= 1 && diag.line <= doc.lines && !seenLines.has(diag.line)) {
            seenLines.add(diag.line);
            const lineInfo = doc.line(diag.line);
            const cls = diag.severity === 'error' ? 'cm-line-error' : 'cm-line-warning';
            builder.add(lineInfo.from, lineInfo.from, Decoration.line({ class: cls }));
          }
        }
        next = builder.finish();
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export interface CodeEditorHandle {
  insertText: (text: string) => void;
  goToLine: (line: number, column?: number, focusEditor?: boolean) => void;
  openSearch: () => void;
  triggerUndo: () => void;
  triggerRedo: () => void;
  focus: () => void;
}

interface CodeEditorProps {
  fileId: string;
  value: string;
  language: string;
  theme: VsCodeTheme;
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  diagnostics: CompilerDiagnostic[];
  onChange: (nextValue: string) => void;
  onCursorChange: (pos: CursorPosition) => void;
  onSave: () => void;
  onRun: () => void;
}

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(
  function CodeEditor(
    {
      fileId,
      value,
      language,
      theme,
      fontSize,
      tabSize,
      wordWrap,
      diagnostics,
      onChange,
      onCursorChange,
      onSave,
      onRun,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const currentFileIdRef = useRef<string>(fileId);

    const langCompartment = useRef(new Compartment()).current;
    const themeCompartment = useRef(new Compartment()).current;
    const highlightCompartment = useRef(new Compartment()).current;
    const wrapCompartment = useRef(new Compartment()).current;
    const tabCompartment = useRef(new Compartment()).current;

    const callbacksRef = useRef({ onChange, onCursorChange, onSave, onRun });
    callbacksRef.current = { onChange, onCursorChange, onSave, onRun };

    useImperativeHandle(ref, () => ({
      insertText(text: string) {
        const view = viewRef.current;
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
      goToLine(line: number, column = 1, focusEditor = true) {
        const view = viewRef.current;
        if (!view) return;
        const safeLine = Math.max(1, Math.min(line, view.state.doc.lines));
        const lineObj = view.state.doc.line(safeLine);
        const pos = Math.min(lineObj.to, lineObj.from + Math.max(0, column - 1));
        view.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: 'center' }),
        });
        if (focusEditor) {
          view.focus();
        }
      },
      openSearch() {
        const view = viewRef.current;
        if (!view) return;
        openSearchPanel(view);
        view.focus();
      },
      triggerUndo() {
        const view = viewRef.current;
        if (!view) return;
        undo(view);
        view.focus();
      },
      triggerRedo() {
        const view = viewRef.current;
        if (!view) return;
        redo(view);
        view.focus();
      },
      focus() {
        viewRef.current?.focus();
      },
    }));

    // Initialize CodeMirror view once
    useEffect(() => {
      if (!containerRef.current) return;

      const customShortcuts = keymap.of([
        {
          key: 'Mod-s',
          preventDefault: true,
          run: () => {
            callbacksRef.current.onSave();
            return true;
          },
        },
        {
          key: 'Mod-Enter',
          preventDefault: true,
          run: () => {
            callbacksRef.current.onRun();
            return true;
          },
        },
        {
          key: 'F5',
          preventDefault: true,
          run: () => {
            callbacksRef.current.onRun();
            return true;
          },
        },
      ]);

      const state = EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          foldGutter(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          autocompletion(),
          rectangularSelection(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          diagnosticDecorationsField,
          customShortcuts,
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            indentWithTab,
          ]),
          langCompartment.of(getLanguageExtension(language)),
          themeCompartment.of(createEditorTheme(theme, fontSize)),
          highlightCompartment.of(createSyntaxHighlighting(theme)),
          wrapCompartment.of(wordWrap ? EditorView.lineWrapping : []),
          tabCompartment.of([
            EditorState.tabSize.of(tabSize),
            indentUnit.of(' '.repeat(tabSize)),
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              callbacksRef.current.onChange(update.state.doc.toString());
            }
            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head;
              const lineObj = update.state.doc.lineAt(head);
              callbacksRef.current.onCursorChange({
                line: lineObj.number,
                column: head - lineObj.from + 1,
              });
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });

      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sync document when active file changes or external content updates
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const currentDoc = view.state.doc.toString();
      const switchedFile = fileId !== currentFileIdRef.current;
      if (switchedFile || currentDoc !== value) {
        currentFileIdRef.current = fileId;
        view.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: value },
          selection: switchedFile ? { anchor: 0 } : undefined,
        });
      }
    }, [fileId, value]);

    // Sync language compartment
    useEffect(() => {
      viewRef.current?.dispatch({
        effects: langCompartment.reconfigure(getLanguageExtension(language)),
      });
    }, [language, langCompartment]);

    // Sync color theme & font size
    useEffect(() => {
      viewRef.current?.dispatch({
        effects: [
          themeCompartment.reconfigure(createEditorTheme(theme, fontSize)),
          highlightCompartment.reconfigure(createSyntaxHighlighting(theme)),
        ],
      });
    }, [theme, fontSize, themeCompartment, highlightCompartment]);

    // Sync word wrap
    useEffect(() => {
      viewRef.current?.dispatch({
        effects: wrapCompartment.reconfigure(wordWrap ? EditorView.lineWrapping : []),
      });
    }, [wordWrap, wrapCompartment]);

    // Sync tab size
    useEffect(() => {
      viewRef.current?.dispatch({
        effects: tabCompartment.reconfigure([
          EditorState.tabSize.of(tabSize),
          indentUnit.of(' '.repeat(tabSize)),
        ]),
      });
    }, [tabSize, tabCompartment]);

    // Sync error/warning line highlights
    useEffect(() => {
      viewRef.current?.dispatch({
        effects: setDiagnosticsEffect.of(diagnostics),
      });
    }, [diagnostics]);

    return (
      <div
        ref={containerRef}
        className="w-full h-full bg-[var(--vsc-bg)] overflow-hidden"
        aria-label="Code editor"
      />
    );
  }
);
