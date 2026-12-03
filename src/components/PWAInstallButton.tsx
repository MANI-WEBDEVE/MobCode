import { useState } from 'react';
import { Check, Copy, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className="flex items-center gap-1.5 h-[30px] md:h-[24px] px-2 md:px-2.5 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[11px] font-medium rounded-xs cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        title="Install CodeDesk on Mobile or Desktop"
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-[400px] bg-[var(--vsc-sidebar)] border border-[var(--vsc-border)] shadow-2xl text-[var(--vsc-text)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 bg-[var(--vsc-titlebar)] border-b border-[var(--vsc-border)]">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--vsc-titlebar-fg)]">
                <Smartphone className="w-4 h-4 text-[var(--vsc-accent)]" />
                <span>Install CodeDesk on Mobile</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-[var(--vsc-text-muted)] hover:text-[var(--vsc-text-strong)] hover:bg-[var(--vsc-hover)] rounded-xs cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-[13px] leading-relaxed">
              {isIOS ? (
                <div className="space-y-2">
                  <div className="font-medium text-[var(--vsc-text-strong)]">iPhone / iPad (Safari)</div>
                  <ol className="list-decimal list-inside space-y-1.5 text-[var(--vsc-text)]">
                    <li>Open this app link directly in <strong>Safari</strong>.</li>
                    <li>Tap the <strong>Share</strong> icon at the bottom bar.</li>
                    <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                    <li>Tap <strong>Add</strong> to install full-screen.</li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--vsc-text-strong)]">Android (Chrome)</div>
                    <ol className="list-decimal list-inside space-y-1 text-[var(--vsc-text)]">
                      <li>Open this app link directly in <strong>Google Chrome</strong>.</li>
                      <li>Tap the <strong>three-dots menu (⋮)</strong> at the top-right.</li>
                      <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                    </ol>
                  </div>

                  <div className="pt-2 border-t border-[var(--vsc-border)] space-y-1.5">
                    <div className="font-medium text-[var(--vsc-text-strong)]">iPhone / iPad (Safari)</div>
                    <ol className="list-decimal list-inside space-y-1 text-[var(--vsc-text)]">
                      <li>Open the app link in <strong>Safari</strong>.</li>
                      <li>Tap <strong>Share</strong>, then tap <strong>Add to Home Screen</strong>.</li>
                    </ol>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-2 border-t border-[var(--vsc-border)]">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-[var(--vsc-accent)] hover:bg-[var(--vsc-accent-hover)] text-white text-[12px] font-medium cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>App URL Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy App URL</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="py-2 px-4 bg-[var(--vsc-btn-sec)] hover:bg-[var(--vsc-btn-sec-hover)] text-[var(--vsc-text)] text-[12px] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
