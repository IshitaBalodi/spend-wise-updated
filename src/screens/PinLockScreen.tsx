import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Delete,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getInitials } from '../utils/format';
import { detectBiometricLabel, getBiometricSupport } from '../utils/webauthn';

const MAX_ATTEMPTS_BEFORE_COOLDOWN = 5;
const COOLDOWN_SECONDS = 30;

export function PinLockScreen() {
  const {
    user,
    profile,
    hasPinLock,
    hasBiometricLock,
    unlockWithPin,
    unlockWithBiometrics,
    resetPinWithReauth,
    secureLogout,
  } = useAuth();
  const { haptic } = useTheme();

  const [digits, setDigits] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricAvailableHere, setBiometricAvailableHere] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [shakeKey, setShakeKey] = useState(0);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  // Forgot PIN / Biometric Recovery panel
  const [showForgot, setShowForgot] = useState(false);
  const [password, setPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  const autoTriggeredRef = useRef(false);

  const displayName = profile?.name || user?.displayName || 'SpendWise';
  const firstName = displayName.split(' ')[0];
  const biometricLabel = profile?.biometricDeviceLabel || detectBiometricLabel();
  const usesPasswordProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password'),
  );

  // Check if platform biometrics are available on this device/browser
  useEffect(() => {
    if (!hasBiometricLock) return;
    let active = true;
    void getBiometricSupport().then((info) => {
      if (!active) return;
      setBiometricAvailableHere(info.supported && info.platformAvailable);
    });
    return () => {
      active = false;
    };
  }, [hasBiometricLock]);

  const triggerBiometricUnlock = useCallback(
    async (isAutoAttempt = false) => {
      if (!hasBiometricLock || biometricBusy || verifying || showForgot) return;
      setBiometricBusy(true);
      if (!isAutoAttempt) {
        haptic('medium');
        setErrorMsg('');
      }
      try {
        const ok = await unlockWithBiometrics();
        if (ok) {
          haptic('success');
        } else if (!isAutoAttempt) {
          haptic('warning');
          setErrorMsg('Biometric verification did not match. Try again or use another method.');
        }
      } catch (err) {
        if (!isAutoAttempt) {
          haptic('warning');
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Biometric verification failed. Try again or use your PIN.',
          );
        }
      } finally {
        setBiometricBusy(false);
      }
    },
    [biometricBusy, haptic, hasBiometricLock, showForgot, unlockWithBiometrics, verifying],
  );

  // Gently auto-prompt Touch ID / Face ID once on open when in biometric-only mode
  useEffect(() => {
    if (!hasBiometricLock || hasPinLock || !biometricAvailableHere || autoTriggeredRef.current) {
      return;
    }
    autoTriggeredRef.current = true;
    const t = window.setTimeout(() => {
      void triggerBiometricUnlock(true);
    }, 220);
    return () => window.clearTimeout(t);
  }, [biometricAvailableHere, hasBiometricLock, hasPinLock, triggerBiometricUnlock]);

  // Countdown timer during PIN brute-force cooldown
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (!hasPinLock || candidate.length !== 4 || verifying || lockoutSeconds > 0) return;
      setVerifying(true);
      setErrorMsg('');
      try {
        const ok = await unlockWithPin(candidate);
        if (ok) {
          haptic('success');
          setDigits('');
          setFailedAttempts(0);
        } else {
          haptic('warning');
          const nextAttempts = failedAttempts + 1;
          setFailedAttempts(nextAttempts);
          setDigits('');
          setShakeKey((k) => k + 1);
          if (nextAttempts >= MAX_ATTEMPTS_BEFORE_COOLDOWN) {
            setLockoutSeconds(COOLDOWN_SECONDS);
            setFailedAttempts(0);
            setErrorMsg(`Too many incorrect attempts. Try again in ${COOLDOWN_SECONDS}s.`);
          } else {
            const remaining = MAX_ATTEMPTS_BEFORE_COOLDOWN - nextAttempts;
            setErrorMsg(
              `Incorrect PIN. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.`,
            );
          }
        }
      } catch {
        haptic('warning');
        setDigits('');
        setErrorMsg('Unable to verify PIN right now. Please try again.');
      } finally {
        setVerifying(false);
      }
    },
    [failedAttempts, haptic, hasPinLock, lockoutSeconds, unlockWithPin, verifying],
  );

  const handleDigit = useCallback(
    (d: string) => {
      if (!hasPinLock || verifying || lockoutSeconds > 0 || showForgot) return;
      haptic('light');
      setErrorMsg('');
      setDigits((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + d;
        if (next.length === 4) {
          void submitPin(next);
        }
        return next;
      });
    },
    [haptic, hasPinLock, lockoutSeconds, showForgot, submitPin, verifying],
  );

  const handleBackspace = useCallback(() => {
    if (!hasPinLock || verifying || lockoutSeconds > 0 || showForgot) return;
    haptic('selection');
    setDigits((prev) => prev.slice(0, -1));
  }, [haptic, hasPinLock, lockoutSeconds, showForgot, verifying]);

  const handleClear = useCallback(() => {
    if (!hasPinLock || verifying || lockoutSeconds > 0 || showForgot) return;
    haptic('selection');
    setDigits('');
    setErrorMsg('');
  }, [haptic, hasPinLock, lockoutSeconds, showForgot, verifying]);

  // Support physical keyboard input for desktop / laptop users when PIN is enabled
  useEffect(() => {
    if (!hasPinLock) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (showForgot) return;
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleClear, handleDigit, hasPinLock, showForgot]);

  const handleResetLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetting(true);
    try {
      await resetPinWithReauth(usesPasswordProvider ? password : undefined);
      haptic('success');
    } catch (err) {
      haptic('warning');
      const raw = err instanceof Error ? err.message : 'Re-authentication failed.';
      if (raw.includes('wrong-password') || raw.includes('invalid-credential')) {
        setResetError('Incorrect account password. Please try again.');
      } else if (raw.includes('popup-closed-by-user')) {
        setResetError('Google verification popup was closed. Try again to unlock.');
      } else {
        setResetError(raw);
      }
    } finally {
      setResetting(false);
    }
  };

  const handleLogout = async () => {
    haptic('medium');
    setLoggingOut(true);
    try {
      await secureLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="ambient-backdrop min-h-dvh flex items-center justify-center px-5 py-8">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        className="w-full max-w-sm glass-card rounded-[28px] p-6 sm:p-7 space-y-6"
      >
        {/* Top Crest & Greeting */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#10B981] to-[#059669] text-white font-bold text-lg flex items-center justify-center shadow-lg shadow-emerald-500/25">
              {getInitials(displayName)}
            </div>
            <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] flex items-center justify-center text-[#10B981] shadow-sm">
              {hasBiometricLock ? (
                <Fingerprint className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
            </div>
          </div>

          <div>
            <h1 className="text-lg font-bold tracking-tight text-ink">
              Welcome back, {firstName}
            </h1>
            <p className="text-xs text-ink-muted mt-0.5">
              {showForgot
                ? 'Verify your account to remove app lock'
                : hasBiometricLock && hasPinLock
                  ? `Use ${biometricLabel} or enter your 4-digit PIN`
                  : hasBiometricLock
                    ? `Verify with ${biometricLabel} to unlock SpendWise`
                    : 'Enter your 4-digit privacy PIN to unlock SpendWise'}
            </p>
          </div>
        </div>

        {!showForgot ? (
          <>
            {/* Biometric-Only Hero Unlock View */}
            {hasBiometricLock && !hasPinLock && (
              <div className="py-4 flex flex-col items-center space-y-4">
                <button
                  type="button"
                  disabled={biometricBusy}
                  onClick={() => void triggerBiometricUnlock(false)}
                  className="group relative w-24 h-24 rounded-[28px] bg-gradient-to-br from-[#10B981]/20 to-[#0A84FF]/15 border border-[#10B981]/35 flex items-center justify-center text-[#10B981] shadow-xl shadow-emerald-500/15 active:scale-95 transition disabled:opacity-60"
                  aria-label={`Unlock with ${biometricLabel}`}
                >
                  {biometricBusy ? (
                    <Loader2 className="w-10 h-10 animate-spin" />
                  ) : (
                    <Fingerprint className="w-11 h-11 group-hover:scale-105 transition-transform" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={biometricBusy}
                  onClick={() => void triggerBiometricUnlock(false)}
                  className="w-full h-12 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-[0.99] transition disabled:opacity-60"
                >
                  {biometricBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Fingerprint className="w-4.5 h-4.5" />
                  )}
                  <span>
                    {biometricBusy ? 'Waiting for biometric...' : `Unlock with ${biometricLabel}`}
                  </span>
                </button>

                {errorMsg ? (
                  <p className="text-xs font-medium text-[#FF453A] text-center leading-relaxed">
                    {errorMsg}
                  </p>
                ) : !biometricAvailableHere ? (
                  <p className="text-xs text-[#FF9F0A] text-center leading-relaxed">
                    Biometric sensor is unavailable on this device. Tap &ldquo;Recover access&rdquo;
                    below to unlock with your account.
                  </p>
                ) : (
                  <div className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>Hardware-backed WebAuthn verification</span>
                  </div>
                )}
              </div>
            )}

            {/* PIN Keypad View (with Biometric Fast-Unlock Button when both are enabled) */}
            {hasPinLock && (
              <>
                {hasBiometricLock && (
                  <button
                    type="button"
                    disabled={biometricBusy || verifying}
                    onClick={() => void triggerBiometricUnlock(false)}
                    className="w-full h-11 rounded-2xl bg-[#10B981]/14 hover:bg-[#10B981]/20 border border-[#10B981]/30 text-[#10B981] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-55"
                  >
                    {biometricBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Fingerprint className="w-4 h-4" />
                    )}
                    <span>
                      {biometricBusy ? 'Verifying biometric...' : `Unlock with ${biometricLabel}`}
                    </span>
                  </button>
                )}

                {/* 4 PIN Dots */}
                <div className="flex flex-col items-center space-y-3">
                  <motion.div
                    key={shakeKey}
                    animate={shakeKey > 0 ? { x: [0, -10, 10, -7, 7, 0] } : undefined}
                    transition={{ duration: 0.36 }}
                    className="flex items-center justify-center gap-4 py-1"
                    aria-label={`Entered ${digits.length} of 4 digits`}
                  >
                    {[0, 1, 2, 3].map((idx) => {
                      const filled = idx < digits.length;
                      return (
                        <motion.div
                          key={idx}
                          animate={{ scale: filled ? 1.15 : 1 }}
                          transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                          className={`w-4 h-4 rounded-full border-2 transition-colors ${
                            filled
                              ? 'bg-[#10B981] border-[#10B981] shadow-md shadow-emerald-500/35'
                              : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)]'
                          }`}
                        />
                      );
                    })}
                  </motion.div>

                  <div className="min-h-[20px] flex items-center justify-center px-2">
                    {verifying ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10B981]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Verifying...</span>
                      </div>
                    ) : lockoutSeconds > 0 ? (
                      <p className="text-xs font-semibold text-[#FF453A]">
                        Locked for {lockoutSeconds}s
                      </p>
                    ) : errorMsg ? (
                      <p className="text-xs font-semibold text-[#FF453A] text-center">{errorMsg}</p>
                    ) : (
                      <div className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
                        <span>Protected by PBKDF2 encryption</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Tactile iOS Glass Numeric Keypad */}
                <div className="grid grid-cols-3 gap-3 max-w-[260px] mx-auto">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                    <button
                      key={num}
                      type="button"
                      disabled={verifying || lockoutSeconds > 0}
                      onClick={() => handleDigit(num)}
                      className="h-15 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-xl font-bold font-mono text-ink active:scale-95 transition disabled:opacity-45"
                    >
                      {num}
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={verifying || lockoutSeconds > 0 || digits.length === 0}
                    onClick={handleClear}
                    className="h-15 rounded-2xl text-xs font-semibold text-ink-muted hover:text-ink transition disabled:opacity-40"
                  >
                    Clear
                  </button>

                  <button
                    type="button"
                    disabled={verifying || lockoutSeconds > 0}
                    onClick={() => handleDigit('0')}
                    className="h-15 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-xl font-bold font-mono text-ink active:scale-95 transition disabled:opacity-45"
                  >
                    0
                  </button>

                  <button
                    type="button"
                    disabled={verifying || lockoutSeconds > 0 || digits.length === 0}
                    onClick={handleBackspace}
                    aria-label="Delete digit"
                    className="h-15 rounded-2xl flex items-center justify-center text-ink-secondary hover:text-ink active:scale-95 transition disabled:opacity-40"
                  >
                    <Delete className="w-5 h-5" />
                  </button>
                </div>
              </>
            )}

            {/* Footer Escape Hatches */}
            <div className="pt-2 border-t border-[var(--sw-glass-border)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  haptic('selection');
                  setResetError('');
                  setPassword('');
                  setShowForgot(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A84FF] hover:underline"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{hasPinLock ? 'Forgot PIN?' : 'Recover access'}</span>
              </button>

              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF453A] hover:underline disabled:opacity-60"
              >
                {loggingOut ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogOut className="w-3.5 h-3.5" />
                )}
                <span>Sign Out</span>
              </button>
            </div>
          </>
        ) : (
          /* Account Re-Authentication Recovery Panel */
          <form onSubmit={handleResetLock} className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] text-xs text-ink-secondary leading-relaxed">
              {usesPasswordProvider ? (
                <>
                  Confirm the password for <strong className="text-ink">{user?.email}</strong> to
                  clear app lock and unlock your account.
                </>
              ) : (
                <>
                  Verify your identity with Google for{' '}
                  <strong className="text-ink">{user?.email}</strong> to clear app lock and unlock
                  your account.
                </>
              )}
            </div>

            {usesPasswordProvider && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-ink-secondary">
                  Account Password
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your SpendWise password"
                  className="glass-input w-full h-11 px-3.5 rounded-xl text-sm text-ink"
                />
              </div>
            )}

            {resetError && (
              <div className="p-3 rounded-xl bg-[#FF453A]/12 border border-[#FF453A]/25 flex items-start gap-2 text-xs text-[#FF453A]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{resetError}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={resetting}
                onClick={() => {
                  haptic('selection');
                  setShowForgot(false);
                }}
                className="h-11 px-4 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink-secondary"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={resetting || (usesPasswordProvider && !password)}
                className="flex-1 h-11 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-md disabled:opacity-60"
              >
                {resetting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {resetting
                    ? 'Verifying...'
                    : usesPasswordProvider
                      ? 'Verify & Unlock'
                      : 'Verify with Google'}
                </span>
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}
