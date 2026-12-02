import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getFriendlyAuthError } from '../lib/firebase';
import {
  forgotPasswordSchema,
  signInSchema,
  signUpSchema,
} from '../schemas/phase1';
import { GoogleMark } from './WelcomeScreen';

export type AuthMode = 'signin' | 'signup' | 'forgot';

interface AuthScreenProps {
  initialMode: AuthMode;
  onBack: () => void;
}

function getPasswordStrength(password: string): { score: number; label: string; color: string } {
  if (!password) return { score: 0, label: '', color: 'transparent' };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 1) return { score: 1, label: 'Weak', color: '#FF453A' };
  if (score === 2) return { score: 2, label: 'Fair', color: '#FF9F0A' };
  if (score === 3) return { score: 3, label: 'Strong', color: '#0A84FF' };
  return { score: 4, label: 'Very Strong', color: '#10B981' };
}

export function AuthScreen({ initialMode, onBack }: AuthScreenProps) {
  const { signInWithEmail, signUpWithEmail, signInWithGoogle, sendResetEmail } = useAuth();
  const { resolvedTheme, toggleDayNight, haptic } = useTheme();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const switchMode = (next: AuthMode) => {
    haptic('selection');
    setMode(next);
    setFieldErrors({});
    setFormError(null);
    setResetSentEmail(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setResetSentEmail(null);

    if (mode === 'signup') {
      const result = signUpSchema.safeParse({ name, email, password, confirmPassword });
      if (!result.success) {
        haptic('warning');
        const errors: Record<string, string> = {};
        for (const issue of result.error.issues) {
          const key = String(issue.path[0] ?? 'form');
          if (!errors[key]) errors[key] = issue.message;
        }
        setFieldErrors(errors);
        return;
      }

      setSubmitting(true);
      try {
        await signUpWithEmail(result.data.name, result.data.email, result.data.password);
        haptic('success');
      } catch (err) {
        haptic('warning');
        setFormError(getFriendlyAuthError(err).message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'signin') {
      const result = signInSchema.safeParse({ email, password });
      if (!result.success) {
        haptic('warning');
        const errors: Record<string, string> = {};
        for (const issue of result.error.issues) {
          const key = String(issue.path[0] ?? 'form');
          if (!errors[key]) errors[key] = issue.message;
        }
        setFieldErrors(errors);
        return;
      }

      setSubmitting(true);
      try {
        await signInWithEmail(result.data.email, result.data.password);
        haptic('success');
      } catch (err) {
        haptic('warning');
        setFormError(getFriendlyAuthError(err).message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'forgot') {
      const result = forgotPasswordSchema.safeParse({ email });
      if (!result.success) {
        haptic('warning');
        setFieldErrors({ email: result.error.issues[0]?.message ?? 'Enter a valid email' });
        return;
      }

      setSubmitting(true);
      try {
        await sendResetEmail(result.data.email);
        haptic('success');
        setResetSentEmail(result.data.email);
      } catch (err) {
        haptic('warning');
        setFormError(getFriendlyAuthError(err).message);
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleGoogle = async () => {
    haptic('medium');
    setFormError(null);
    setGoogleSubmitting(true);
    try {
      await signInWithGoogle();
      haptic('success');
    } catch (err) {
      haptic('warning');
      setFormError(getFriendlyAuthError(err).message);
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <div className="ambient-backdrop min-h-dvh flex flex-col px-5 pt-safe pb-safe">
      {/* Header */}
      <header className="w-full max-w-md mx-auto pt-5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            haptic('selection');
            if (mode === 'forgot') {
              switchMode('signin');
            } else {
              onBack();
            }
          }}
          aria-label="Go back"
          className="w-10 h-10 rounded-full glass-card flex items-center justify-center text-ink hover:text-[#10B981] transition active:scale-95"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
        </button>

        <span className="text-sm font-semibold text-ink-secondary">
          {mode === 'forgot' ? 'Reset Password' : 'SpendWise Account'}
        </span>

        <button
          type="button"
          onClick={toggleDayNight}
          aria-label="Toggle day or night mode"
          className="w-10 h-10 rounded-full glass-card flex items-center justify-center text-ink-secondary transition active:scale-95"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-4.5 h-4.5 text-[#FF9F0A]" />
          ) : (
            <Moon className="w-4.5 h-4.5 text-[#0A84FF]" />
          )}
        </button>
      </header>

      <main className="w-full max-w-md mx-auto my-auto py-7">
        <motion.div
          layout
          transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          className="glass-card p-6 space-y-5"
        >
          {/* Segmented Control for Sign In / Sign Up */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
              {(['signin', 'signup'] as const).map((tab) => {
                const active = mode === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => switchMode(tab)}
                    className={`relative h-10 rounded-xl text-sm font-semibold transition ${
                      active ? 'text-ink' : 'text-ink-muted hover:text-ink-secondary'
                    }`}
                  >
                    {active && (
                      <motion.div
                        layoutId="auth-segment"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-xl bg-[var(--sw-canvas-elevated)] shadow-sm border border-[var(--sw-glass-border)]"
                      />
                    )}
                    <span className="relative z-10">
                      {tab === 'signin' ? 'Sign In' : 'Sign Up'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Heading */}
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              {mode === 'signin' && 'Welcome back'}
              {mode === 'signup' && 'Create your account'}
              {mode === 'forgot' && 'Forgot your password?'}
            </h1>
            <p className="text-sm text-ink-secondary">
              {mode === 'signin' && 'Sign in to access your private accounts and balances.'}
              {mode === 'signup' && 'Start fresh with real accounts — zero placeholder data.'}
              {mode === 'forgot' && 'Enter your email and we will send a secure reset link.'}
            </p>
          </div>

          {/* Feedback Banners */}
          <AnimatePresence mode="wait">
            {formError && (
              <motion.div
                key="error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#FF453A]/12 border border-[#FF453A]/25 text-xs text-[#FF453A] leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </motion.div>
            )}

            {resetSentEmail && (
              <motion.div
                key="reset-ok"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#10B981]/12 border border-[#10B981]/25 text-xs text-[#10B981] leading-relaxed"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Password reset link sent to <strong>{resetSentEmail}</strong>. Check your inbox or spam folder.
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="text-xs font-semibold text-ink-secondary">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    placeholder="e.g. Aarav Sharma"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="glass-input w-full h-12 pl-10 pr-4 rounded-2xl text-sm text-ink placeholder:text-ink-muted"
                  />
                </div>
                {fieldErrors.name && (
                  <p className="text-xs text-[#FF453A] font-medium">{fieldErrors.name}</p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="text-xs font-semibold text-ink-secondary">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="glass-input w-full h-12 pl-10 pr-4 rounded-2xl text-sm text-ink placeholder:text-ink-muted"
                />
              </div>
              {fieldErrors.email && (
                <p className="text-xs text-[#FF453A] font-medium">{fieldErrors.email}</p>
              )}
            </div>

            {mode !== 'forgot' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="auth-password" className="text-xs font-semibold text-ink-secondary">
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-semibold text-[#10B981] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="glass-input w-full h-12 pl-10 pr-11 rounded-2xl text-sm text-ink placeholder:text-ink-muted"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-ink-muted hover:text-ink transition"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {mode === 'signup' && password.length > 0 && (
                  <div className="flex items-center gap-2 pt-1">
                    <div className="flex-1 flex gap-1">
                      {[1, 2, 3, 4].map((step) => (
                        <div
                          key={step}
                          className="h-1 flex-1 rounded-full transition-colors"
                          style={{
                            backgroundColor:
                              strength.score >= step
                                ? strength.color
                                : 'var(--sw-glass-border)',
                          }}
                        />
                      ))}
                    </div>
                    <span
                      className="text-[11px] font-semibold"
                      style={{ color: strength.color }}
                    >
                      {strength.label}
                    </span>
                  </div>
                )}

                {fieldErrors.password && (
                  <p className="text-xs text-[#FF453A] font-medium">{fieldErrors.password}</p>
                )}
              </div>
            )}

            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-confirm" className="text-xs font-semibold text-ink-secondary">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="glass-input w-full h-12 pl-10 pr-4 rounded-2xl text-sm text-ink placeholder:text-ink-muted"
                  />
                </div>
                {fieldErrors.confirmPassword && (
                  <p className="text-xs text-[#FF453A] font-medium">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12.5 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.985] text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {mode === 'signin' && (submitting ? 'Signing in...' : 'Sign In')}
                {mode === 'signup' && (submitting ? 'Creating account...' : 'Create Account')}
                {mode === 'forgot' && (submitting ? 'Sending link...' : 'Send Reset Link')}
              </span>
            </button>
          </form>

          {mode !== 'forgot' && (
            <>
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-[var(--sw-glass-border)]" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  or
                </span>
                <div className="h-px flex-1 bg-[var(--sw-glass-border)]" />
              </div>

              <button
                type="button"
                disabled={googleSubmitting}
                onClick={handleGoogle}
                className="w-full h-12 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] active:scale-[0.985] text-ink font-semibold text-sm flex items-center justify-center gap-2.5 transition disabled:opacity-60"
              >
                {googleSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#10B981]" />
                ) : (
                  <GoogleMark />
                )}
                <span>Continue with Google</span>
              </button>
            </>
          )}

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="w-full text-center text-xs font-semibold text-[#10B981] hover:underline pt-1"
            >
              Back to Sign In
            </button>
          )}
        </motion.div>
      </main>
    </div>
  );
}
