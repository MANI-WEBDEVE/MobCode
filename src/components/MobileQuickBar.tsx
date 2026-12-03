import { Redo2, Undo2 } from 'lucide-react';

interface MobileQuickBarProps {
  onInsert: (text: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const SYMBOLS: Array<{ label: string; value: string }> = [
  { label: 'TAB', value: '\t' },
  { label: '{', value: '{' },
  { label: '}', value: '}' },
  { label: '(', value: '(' },
  { label: ')', value: ')' },
  { label: ';', value: ';' },
  { label: '<', value: '<' },
  { label: '>', value: '>' },
  { label: '<<', value: '<< ' },
  { label: '>>', value: '>> ' },
  { label: '#', value: '#' },
  { label: '"', value: '"' },
  { label: "'", value: "'" },
  { label: '=', value: '=' },
  { label: '[', value: '[' },
  { label: ']', value: ']' },
  { label: ':', value: ':' },
  { label: '->', value: '->' },
  { label: '//', value: '// ' },
  { label: '&', value: '&' },
  { label: '|', value: '|' },
];

export function MobileQuickBar({ onInsert, onUndo, onRedo }: MobileQuickBarProps) {
  return (
    <div
      className="md:hidden flex items-center gap-1 px-1.5 py-1 bg-[var(--vsc-sidebar)] border-t border-[var(--vsc-border)] overflow-x-auto no-scrollbar shrink-0"
      aria-label="Mobile code symbols toolbar"
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onUndo}
        className="flex items-center justify-center min-w-[36px] h-[34px] px-2 bg-[var(--vsc-btn-sec)] active:bg-[var(--vsc-accent)] active:text-white text-[var(--vsc-text)] rounded-xs shrink-0"
        aria-label="Undo"
      >
        <Undo2 className="w-4 h-4" />
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onRedo}
        className="flex items-center justify-center min-w-[36px] h-[34px] px-2 bg-[var(--vsc-btn-sec)] active:bg-[var(--vsc-accent)] active:text-white text-[var(--vsc-text)] rounded-xs shrink-0"
        aria-label="Redo"
      >
        <Redo2 className="w-4 h-4" />
      </button>
      <div className="w-[1px] h-5 bg-[var(--vsc-border)] mx-0.5 shrink-0" />
      {SYMBOLS.map((sym) => (
        <button
          key={sym.label}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(sym.value)}
          className="flex items-center justify-center min-w-[36px] h-[34px] px-2 bg-[var(--vsc-btn-sec)] active:bg-[var(--vsc-accent)] active:text-white text-[var(--vsc-text-strong)] font-code text-[13px] rounded-xs shrink-0"
        >
          {sym.label}
        </button>
      ))}
    </div>
  );
}
