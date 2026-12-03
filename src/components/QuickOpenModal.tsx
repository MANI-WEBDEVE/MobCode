import { useEffect, useMemo, useState } from 'react';
import { FileIcon } from './FileIcon.tsx';
import type { WorkspaceFile } from '../types/ide.ts';

interface QuickOpenModalProps {
  open: boolean;
  files: WorkspaceFile[];
  onClose: () => void;
  onSelect: (fileId: string) => void;
}

export function QuickOpenModal({ open, files, onClose, onSelect }: QuickOpenModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) => f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)
    );
  }, [files, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[6vh] px-4 bg-black/45"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-2 border-b border-[var(--vsc-border)]">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[selectedIndex]) {
                onSelect(filtered[selectedIndex].id);
                onClose();
              }
            }}
            placeholder="Search files by name (Ctrl+P)"
            className="w-full bg-[var(--vsc-input-bg)] text-[var(--vsc-input-fg)] text-[13px] px-2.5 py-1.5 border border-[var(--vsc-accent)] outline-none placeholder:text-[var(--vsc-text-muted)]"
          />
        </div>

        <div className="max-h-[300px] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-3 py-4 text-[13px] text-[var(--vsc-text-muted)]">
              No files in workspace.
            </div>
          ) : (
            filtered.map((file, idx) => (
              <button
                key={file.id}
                type="button"
                onClick={() => {
                  onSelect(file.id);
                  onClose();
                }}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-[13px] cursor-pointer ${
                  idx === selectedIndex
                    ? 'bg-[var(--vsc-focus-selection)] text-white'
                    : 'text-[var(--vsc-text)]'
                }`}
              >
                <FileIcon language={file.language} />
                <span className="font-medium truncate">{file.name}</span>
                {file.folder && (
                  <span className="text-[12px] text-[var(--vsc-text-muted)] truncate">
                    {file.folder}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
