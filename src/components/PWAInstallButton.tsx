import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useTheme } from '../context/ThemeContext';
import { BottomSheet } from './BottomSheet';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'row';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { canInstallNatively, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const { haptic } = useTheme();
  const [showGuideSheet, setShowGuideSheet] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const isAndroid =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

  if (isInstalled) {
    if (variant === 'row') {
      return (
        <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
              <CheckCircle2 className="w-4.5 h-4.5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-ink">App Installed</p>
              <p className="text-xs text-ink-muted">Running as standalone PWA</p>
            </div>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#10B981]/15 text-[#10B981]">
            Active
          </span>
        </div>
      );
    }
    return null;
  }

  const handleClick = async () => {
    haptic('selection');
    if (canInstallNatively) {
      const accepted = await promptInstall();
      if (!accepted) {
        setShowGuideSheet(true);
      }
      return;
    }
    setShowGuideSheet(true);
  };

  const handleCopyAppLink = async () => {
    haptic('success');
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      // Fallback copy via temporary input
      try {
        const input = document.createElement('input');
        input.value = url;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2400);
      } catch {
        // ignore
      }
    }
  };

  return (
    <>
      {variant === 'row' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] transition text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
              <Download className="w-4.5 h-4.5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-ink">Install SpendWise App</p>
              <p className="text-xs text-ink-muted">
                {canInstallNatively
                  ? '1-tap install for instant full-screen access'
                  : 'Add to Home Screen with offline support'}
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[#10B981]/15 text-[#10B981]">
            {canInstallNatively ? 'Install' : 'How to'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25 transition active:scale-95"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install App</span>
        </button>
      )}

      <BottomSheet
        open={showGuideSheet}
        onClose={() => setShowGuideSheet(false)}
        title={isIOS ? 'Install on iPhone / iPad' : 'Install SpendWise on Your Device'}
        subtitle="Full-screen mobile app with offline cache & quick shortcuts"
      >
        <div className="space-y-4">
          {canInstallNatively && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="w-full h-12 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-[0.985] transition"
            >
              <Download className="w-4 h-4" />
              <span>Install SpendWise Now (1-Tap)</span>
            </button>
          )}

          {isIOS ? (
            <div className="space-y-3">
              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
                <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] flex items-center justify-center shrink-0">
                  <Share className="w-4.5 h-4.5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">1. Open in Safari &amp; tap Share</p>
                  <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                    Tap the Share icon in Safari&apos;s toolbar at the bottom of your screen. (If you opened this inside WhatsApp or Instagram, tap &ldquo;Open in Safari&rdquo; first.)
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
                <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                  <PlusSquare className="w-4.5 h-4.5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">2. Choose &ldquo;Add to Home Screen&rdquo;</p>
                  <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                    Scroll down the share sheet, tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong> in the top-right corner.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
                <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                  {isAndroid ? <MoreVertical className="w-4.5 h-4.5" /> : <Smartphone className="w-4.5 h-4.5" />}
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {isAndroid ? '1. Tap Chrome Menu (⋮)' : '1. Open Browser Menu or Address Bar'}
                  </p>
                  <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                    {isAndroid
                      ? 'Tap the 3-dot menu (⋮) in the top-right corner of Chrome or Edge, then choose "Install app" or "Add to Home screen".'
                      : 'Look for the Install icon in the right side of your Chrome/Edge address bar, or open the browser menu and pick "Install SpendWise".'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
                <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] flex items-center justify-center shrink-0">
                  <ExternalLink className="w-4.5 h-4.5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">Using an In-App Browser?</p>
                  <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                    If you opened SpendWise inside WhatsApp, Instagram, Telegram, or an embedded preview, copy the link below and open it directly in Chrome or Safari to install.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Copy App Link button */}
          <button
            type="button"
            onClick={() => void handleCopyAppLink()}
            className="w-full h-11 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink flex items-center justify-center gap-2 active:scale-[0.985] transition"
          >
            {copiedLink ? (
              <>
                <Check className="w-4 h-4 text-[#10B981]" />
                <span className="text-[#10B981]">App Link Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-[#0A84FF]" />
                <span>Copy App Link</span>
              </>
            )}
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
