import { Folder, FolderOpen } from 'lucide-react';
import { getLanguageInfo } from '../shared/languages.ts';

interface FileIconProps {
  language: string;
  className?: string;
}

export function FileIcon({ language, className = '' }: FileIconProps) {
  const info = getLanguageInfo(language);
  const badgeText =
    info.id === 'cpp'
      ? 'C++'
      : info.id === 'c'
      ? 'C'
      : info.id === 'python'
      ? 'PY'
      : info.id === 'ipynb'
      ? 'NB'
      : info.id === 'javascript'
      ? 'JS'
      : info.id === 'typescript'
      ? 'TS'
      : info.id === 'html'
      ? '<>'
      : info.id === 'css'
      ? '#'
      : info.id === 'json'
      ? '{}'
      : info.id === 'markdown'
      ? 'M↓'
      : info.id === 'sql'
      ? 'DB'
      : info.id === 'java'
      ? 'JV'
      : info.id === 'rust'
      ? 'RS'
      : info.id === 'xml'
      ? 'XML'
      : 'TXT';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 font-code font-semibold tracking-tighter select-none ${className}`}
      style={{
        color: info.color,
        width: '18px',
        fontSize: badgeText.length >= 3 ? '8.5px' : '10px',
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      {badgeText}
    </span>
  );
}

export function FolderIcon({ open }: { open: boolean }) {
  return open ? (
    <FolderOpen className="w-4 h-4 shrink-0 text-[var(--vsc-folder)]" />
  ) : (
    <Folder className="w-4 h-4 shrink-0 text-[var(--vsc-folder)]" />
  );
}
