import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getFriendlyAuthError } from '../lib/firebase';

export function VerifyEmailScreen() {
  const { user, resendVerificationEmail, refreshVerificationStatus, secureLogout } = useAuth();
  const { haptic } = useTheme();

  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleCheck = async () => {
    haptic('medium');
    setNotice(null);
    setChecking(true);
    try {
      const verified = await refreshVerificationStatus();
      if (verified) {
        haptic('success');
      } else {
        haptic('warning');
        setNotice({
          type: 'error',
          text: 'Your email is not verified yet. Open the verification link we sent to your inbox, then tap Continue again.',
        });
      }
    } catch (err) {
      haptic('warning');
      setNotice({ type: 'error', text: getFriendlyAuthError(err).message });
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    haptic('selection');
    setNotice(null);
    setResending(true);
    try {
      await resendVerificationEmail();
      haptic('success');
      setCooldown(60);
      setNotice({
        type: 'info',
        text: 'A fresh verification link has been sent. Please check your inbox and spam folder.',
      });
    } catch (err) {
      haptic('warning');
      setNotice({ type: 'error', text: getFriendlyAuthError(err).message });
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="ambient-backdrop min-h-dvh flex items-center justify-center px-5 pt-safe pb-safe">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        className="glass-card w-full max-w-md p-6 space-y-5 text-center"
      >
        <div className="mx-auto w-16 h-16 rounded-[22px] bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
          <MailCheck className="w-8 h-8" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-ink">Verify your email</h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
            We sent a verification link to{' '}
            <span className="font-semibold text-ink">{user?.email}</span>. Verify your inbox to unlock your encrypted SpendWise workspace.
          </p>
        </div>

        {notice && (
          <div
            className={`flex items-start gap-2.5 p-3.5 rounded-2xl text-xs text-left leading-relaxed border ${
              notice.type === 'info'
                ? 'bg-[#10B981]/12 border-[#10B981]/25 text-[#10B981]'
                : 'bg-[#FF453A]/12 border-[#FF453A]/25 text-[#FF453A]'
            }`}
          >
            {notice.type === 'info' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={checking}
            onClick={handleCheck}
            className="w-full h-12.5 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.985] text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition disabled:opacity-60"
          >
            {checking ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>{checking ? 'Checking verification...' : "I've Verified — Continue"}</span>
          </button>

          <button
            type="button"
            disabled={resending || cooldown > 0}
            onClick={handleResend}
            className="w-full h-12 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-ink font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            {resending && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {cooldown > 0
                ? `Resend link in ${cooldown}s`
                : resending
                  ? 'Sending...'
                  : 'Resend Verification Email'}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            haptic('selection');
            void secureLogout();
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-[#FF453A] transition pt-1"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out &amp; use another account</span>
        </button>
      </motion.div>
    </div>
  );
}
