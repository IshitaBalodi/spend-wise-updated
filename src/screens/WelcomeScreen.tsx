import { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Landmark,
  Mic,
  Moon,
  ShieldCheck,
  Sun,
  Wallet,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { getFriendlyAuthError } from '../lib/firebase';
import { formatRealDate } from '../utils/format';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface WelcomeScreenProps {
  onStartSignUp: () => void;
  onStartSignIn: () => void;
}

export function WelcomeScreen({ onStartSignUp, onStartSignIn }: WelcomeScreenProps) {
  const { resolvedTheme, toggleDayNight, haptic } = useTheme();
  const { signInWithGoogle } = useAuth();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const handleGoogle = async () => {
    haptic('medium');
    setGoogleError(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      haptic('success');
    } catch (err) {
      haptic('warning');
      setGoogleError(getFriendlyAuthError(err).message);
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="ambient-backdrop min-h-dvh flex flex-col justify-between px-5 pt-safe pb-safe">
      {/* Top Bar */}
      <header className="w-full max-w-md mx-auto pt-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-[#10B981] to-[#059669] flex items-center justify-center text-white shadow-lg shadow-emerald-500/25">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <span className="text-base font-bold tracking-tight text-ink block leading-none">
              SpendWise
            </span>
            <span className="text-[11px] font-medium text-ink-muted">
              {formatRealDate()}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={toggleDayNight}
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-10 h-10 rounded-full glass-card flex items-center justify-center text-ink-secondary hover:text-ink transition active:scale-95"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4.5 h-4.5 text-[#FF9F0A]" />
            ) : (
              <Moon className="w-4.5 h-4.5 text-[#0A84FF]" />
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-md mx-auto my-auto py-8 space-y-6">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          className="space-y-3"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#10B981]">
            Personal Finance, Reimagined
          </p>
          <h1 className="text-[36px] sm:text-[40px] font-bold tracking-[-0.03em] leading-[1.08] text-ink">
            Know every rupee.
            <br />
            <span className="text-[#10B981]">Own your calm.</span>
          </h1>
          <p className="text-[15px] leading-relaxed text-ink-secondary max-w-[34ch]">
            Track manual bank accounts, cash, UPI, recurring salary, budgets, and daily spends — privately synced to your own encrypted cloud.
          </p>
        </motion.div>

        {/* Glass Feature Highlights (zero fake balances or demo data) */}
        <motion.div
          initial={{ opacity: 0, y: 22 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 28, delay: 0.08 }}
          className="glass-card p-5 space-y-4"
        >
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-[#0A84FF]/15 text-[#0A84FF] flex items-center justify-center shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-ink">Manual Bank, Cash &amp; UPI Accounts</h2>
              <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                No risky bank passwords required. Set your real opening balance and track every account cleanly.
              </p>
            </div>
          </div>

          <div className="h-px bg-[var(--sw-glass-border)]" />

          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-ink">Built for Speed &amp; Real Life</h2>
              <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                Designed around Indian Rupees (₹), Hinglish voice capture, receipt scanning, and automatic salary tracking.
              </p>
            </div>
          </div>

          <div className="h-px bg-[var(--sw-glass-border)]" />

          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-[#FF9F0A]/15 text-[#FF9F0A] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-ink">Strictly Private Per Account</h2>
              <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                Protected by Firebase Auth and zero-trust per-user security rules with offline-first sync.
              </p>
            </div>
          </div>
        </motion.div>

        {googleError && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#FF453A]/12 border border-[#FF453A]/25 text-xs text-[#FF453A]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{googleError}</span>
          </div>
        )}
      </main>

      {/* Bottom Auth CTAs */}
      <motion.footer
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 28, delay: 0.14 }}
        className="w-full max-w-md mx-auto pb-6 space-y-3"
      >
        <button
          type="button"
          onClick={() => {
            haptic('medium');
            onStartSignUp();
          }}
          className="w-full h-13.5 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.985] text-white font-semibold text-[15px] shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition"
        >
          <span>Create Free Account</span>
          <ArrowRight className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          disabled={googleLoading}
          onClick={handleGoogle}
          className="w-full h-13 rounded-2xl glass-card hover:bg-[var(--sw-glass-strong)] active:scale-[0.985] text-ink font-semibold text-sm flex items-center justify-center gap-2.5 transition disabled:opacity-60"
        >
          {googleLoading ? (
            <Loader2 className="w-4.5 h-4.5 animate-spin text-[#10B981]" />
          ) : (
            <GoogleMark />
          )}
          <span>{googleLoading ? 'Connecting Google...' : 'Continue with Google'}</span>
        </button>

        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => {
              haptic('selection');
              onStartSignIn();
            }}
            className="text-sm text-ink-secondary hover:text-ink transition"
          >
            Already have an account?{' '}
            <span className="font-semibold text-[#10B981]">Sign In</span>
          </button>
        </div>
      </motion.footer>
    </div>
  );
}

export function GoogleMark() {
  return (
    <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}
