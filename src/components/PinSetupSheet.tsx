import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Delete,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { verifyPin } from '../utils/pinCrypto';
import { getBiometricSupport, type BiometricSupportInfo } from '../utils/webauthn';

type SetupMode = 'menu' | 'verify-current' | 'enter-new' | 'confirm-new';
type PendingAction = 'enable' | 'change' | 'disable';

interface PinSetupSheetProps {
  open: boolean;
  onClose: () => void;
}

export function PinSetupSheet({ open, onClose }: PinSetupSheetProps) {
  const {
    profile,
    hasPinLock,
    hasBiometricLock,
    savePinLock,
    disablePinLock,
    enableBiometricLock,
    disableBiometricLock,
  } = useAuth();
  const { haptic } = useTheme();

  const [mode, setMode] = useState<SetupMode>('menu');
  const [action, setAction] = useState<PendingAction>('enable');
  const [digits, setDigits] = useState('');
  const [verifiedCurrentPin, setVerifiedCurrentPin] = useState('');
  const [firstNewPin, setFirstNewPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricSupport, setBiometricSupport] = useState<BiometricSupportInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [shakeKey, setShakeKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    setMode('menu');
    setAction(hasPinLock ? 'change' : 'enable');
    setDigits('');
    setVerifiedCurrentPin('');
    setFirstNewPin('');
    setErrorMsg('');
    setSuccessMsg('');
    setBusy(false);
    setBiometricBusy(false);

    let active = true;
    void getBiometricSupport().then((info) => {
      if (active) setBiometricSupport(info);
    });
    return () => {
      active = false;
    };
  }, [open, hasPinLock]);

  const triggerError = useCallback(
    (msg: string) => {
      haptic('warning');
      setErrorMsg(msg);
      setDigits('');
      setShakeKey((k) => k + 1);
    },
    [haptic],
  );

  const handleEnableBiometrics = async () => {
    setErrorMsg('');
    setBiometricBusy(true);
    haptic('medium');
    try {
      await enableBiometricLock();
      haptic('success');
      setSuccessMsg(`${biometricSupport?.label || 'Biometric unlock'} is now active.`);
      window.setTimeout(() => {
        setSuccessMsg('');
      }, 2400);
    } catch (err) {
      haptic('warning');
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not enable biometric authentication.',
      );
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleDisableBiometrics = async () => {
    setErrorMsg('');
    setBiometricBusy(true);
    haptic('warning');
    try {
      await disableBiometricLock();
      haptic('success');
      setSuccessMsg('Biometric unlock has been turned off.');
      window.setTimeout(() => {
        setSuccessMsg('');
      }, 2200);
    } catch (err) {
      haptic('warning');
      setErrorMsg(err instanceof Error ? err.message : 'Could not disable biometric unlock.');
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleCompletePin = useCallback(
    async (pin: string) => {
      if (pin.length !== 4 || busy) return;
      setErrorMsg('');

      if (mode === 'verify-current') {
        setBusy(true);
        try {
          const ok = await verifyPin(pin, profile?.pinHash ?? '');
          if (!ok) {
            triggerError('Current PIN is incorrect.');
            return;
          }
          haptic('selection');
          setVerifiedCurrentPin(pin);
          setDigits('');

          if (action === 'disable') {
            await disablePinLock(pin);
            haptic('success');
            setMode('menu');
            setSuccessMsg('4-digit PIN lock has been turned off.');
            window.setTimeout(() => setSuccessMsg(''), 2400);
          } else {
            setMode('enter-new');
          }
        } catch (err) {
          triggerError(err instanceof Error ? err.message : 'Verification failed.');
        } finally {
          setBusy(false);
        }
        return;
      }

      if (mode === 'enter-new') {
        haptic('selection');
        setFirstNewPin(pin);
        setDigits('');
        setMode('confirm-new');
        return;
      }

      if (mode === 'confirm-new') {
        if (pin !== firstNewPin) {
          triggerError('PINs did not match. Enter your new 4-digit PIN again.');
          setFirstNewPin('');
          setMode('enter-new');
          return;
        }

        setBusy(true);
        try {
          await savePinLock(pin, action === 'change' ? verifiedCurrentPin : undefined);
          haptic('success');
          setMode('menu');
          setSuccessMsg(
            action === 'change'
              ? 'Your 4-digit PIN has been updated.'
              : '4-digit PIN lock is now active.',
          );
          window.setTimeout(() => setSuccessMsg(''), 2400);
        } catch (err) {
          triggerError(err instanceof Error ? err.message : 'Could not save PIN lock.');
        } finally {
          setBusy(false);
        }
      }
    },
    [
      action,
      busy,
      disablePinLock,
      firstNewPin,
      haptic,
      mode,
      profile?.pinHash,
      savePinLock,
      triggerError,
      verifiedCurrentPin,
    ],
  );

  const handleDigit = useCallback(
    (d: string) => {
      if (busy || mode === 'menu') return;
      haptic('light');
      setErrorMsg('');
      setDigits((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + d;
        if (next.length === 4) {
          void handleCompletePin(next);
        }
        return next;
      });
    },
    [busy, handleCompletePin, haptic, mode],
  );

  const handleBackspace = useCallback(() => {
    if (busy || mode === 'menu') return;
    haptic('selection');
    setDigits((prev) => prev.slice(0, -1));
  }, [busy, haptic, mode]);

  useEffect(() => {
    if (!open || mode === 'menu') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleDigit, mode, open]);

  const stepPrompt =
    mode === 'verify-current'
      ? action === 'disable'
        ? 'Enter your current PIN to turn off PIN lock'
        : 'Enter your current 4-digit PIN'
      : mode === 'enter-new'
        ? action === 'change'
          ? 'Choose a new 4-digit PIN'
          : 'Create a 4-digit privacy PIN'
        : 'Re-enter your 4-digit PIN to confirm';

  const biometricLabel =
    profile?.biometricDeviceLabel || biometricSupport?.label || 'Touch ID / Face ID';
  const canEnrollBiometric = Boolean(
    biometricSupport?.supported && biometricSupport?.platformAvailable,
  );

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="App Lock & Biometrics"
      subtitle="Secure SpendWise on open using Touch ID / Face ID or a 4-digit PIN"
    >
      {mode === 'menu' ? (
        <div className="space-y-4">
          {successMsg && (
            <div className="p-3 rounded-2xl bg-[#10B981]/14 border border-[#10B981]/30 flex items-center gap-2 text-xs font-semibold text-[#10B981]">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-2xl bg-[#FF453A]/12 border border-[#FF453A]/25 flex items-start gap-2 text-xs text-[#FF453A]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {/* Section 1: WebAuthn Biometric Authentication (Touch ID / Face ID) */}
          <div className="p-4 rounded-[22px] bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] flex items-center justify-center shrink-0">
                  <Fingerprint className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">{biometricLabel}</p>
                  <p className="text-xs text-ink-muted">
                    {hasBiometricLock
                      ? 'Active via WebAuthn hardware passkey'
                      : 'Fast, hardware-backed alternative to PIN'}
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${
                  hasBiometricLock
                    ? 'bg-[#10B981]/15 text-[#10B981]'
                    : 'bg-[var(--sw-canvas-elevated)] text-ink-muted'
                }`}
              >
                {hasBiometricLock ? 'Active' : 'Off'}
              </span>
            </div>

            {hasBiometricLock ? (
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={biometricBusy || !canEnrollBiometric}
                  onClick={handleEnableBiometrics}
                  className="h-10 px-3 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink flex items-center justify-center gap-1.5 disabled:opacity-45 transition"
                >
                  {biometricBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-[#0A84FF]" />
                  )}
                  <span>Re-register</span>
                </button>
                <button
                  type="button"
                  disabled={biometricBusy}
                  onClick={handleDisableBiometrics}
                  className="h-10 px-3 rounded-xl bg-[#FF453A]/12 hover:bg-[#FF453A]/18 text-[#FF453A] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45 transition"
                >
                  <LockOpen className="w-3.5 h-3.5" />
                  <span>Turn Off</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={biometricBusy || biometricSupport === null || !canEnrollBiometric}
                  onClick={handleEnableBiometrics}
                  className="w-full h-11 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-md disabled:opacity-45 transition"
                >
                  {biometricBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Fingerprint className="w-4 h-4" />
                  )}
                  <span>
                    {biometricBusy
                      ? 'Waiting for sensor...'
                      : `Enable ${biometricLabel}`}
                  </span>
                </button>
                {biometricSupport && !canEnrollBiometric && biometricSupport.reason && (
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    {biometricSupport.reason}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Section 2: 4-Digit Privacy PIN */}
          <div className="p-4 rounded-[22px] bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">4-Digit Privacy PIN</p>
                  <p className="text-xs text-ink-muted">
                    {hasPinLock
                      ? 'Salted PBKDF2 hash stored in Firestore'
                      : 'Works standalone or as a backup to biometrics'}
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${
                  hasPinLock
                    ? 'bg-[#10B981]/15 text-[#10B981]'
                    : 'bg-[var(--sw-canvas-elevated)] text-ink-muted'
                }`}
              >
                {hasPinLock ? 'Active' : 'Off'}
              </span>
            </div>

            {hasPinLock ? (
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setAction('change');
                    setDigits('');
                    setErrorMsg('');
                    setMode('verify-current');
                  }}
                  className="h-10 px-3 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink flex items-center justify-center gap-1.5 transition"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Change PIN</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    haptic('warning');
                    setAction('disable');
                    setDigits('');
                    setErrorMsg('');
                    setMode('verify-current');
                  }}
                  className="h-10 px-3 rounded-xl bg-[#FF453A]/12 hover:bg-[#FF453A]/18 text-[#FF453A] text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                >
                  <LockOpen className="w-3.5 h-3.5" />
                  <span>Turn Off</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  haptic('selection');
                  setAction('enable');
                  setDigits('');
                  setErrorMsg('');
                  setMode('enter-new');
                }}
                className="w-full h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-md transition"
              >
                <Lock className="w-4 h-4" />
                <span>Set Up 4-Digit PIN</span>
              </button>
            )}
          </div>

          <div className="px-1 flex items-start gap-2 text-[11px] text-ink-muted">
            <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              When either Biometrics or PIN is active, SpendWise locks automatically on app open and
              after 1 minute in the background.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Step Prompt + Dots */}
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#10B981]/14 text-[#10B981] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-ink">{stepPrompt}</p>

            <motion.div
              key={shakeKey}
              animate={shakeKey > 0 ? { x: [0, -9, 9, -6, 6, 0] } : undefined}
              transition={{ duration: 0.34 }}
              className="flex items-center justify-center gap-4 pt-1"
            >
              {[0, 1, 2, 3].map((idx) => {
                const filled = idx < digits.length;
                return (
                  <div
                    key={idx}
                    className={`w-3.5 h-3.5 rounded-full border-2 transition-all ${
                      filled
                        ? 'bg-[#10B981] border-[#10B981] scale-110 shadow-sm shadow-emerald-500/40'
                        : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)]'
                    }`}
                  />
                );
              })}
            </motion.div>

            <div className="min-h-[20px] flex items-center justify-center">
              {busy ? (
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#10B981]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Securing PIN...</span>
                </div>
              ) : errorMsg ? (
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF453A]">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>{errorMsg}</span>
                </div>
              ) : (
                <span className="text-[11px] text-ink-muted">
                  Hashed with PBKDF2-SHA256 before saving to Firestore
                </span>
              )}
            </div>
          </div>

          {/* Numeric Keypad */}
          <div className="grid grid-cols-3 gap-2.5 max-w-[250px] mx-auto">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
              <button
                key={num}
                type="button"
                disabled={busy}
                onClick={() => handleDigit(num)}
                className="h-13 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-lg font-bold font-mono text-ink active:scale-95 transition disabled:opacity-50"
              >
                {num}
              </button>
            ))}

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                haptic('selection');
                setMode('menu');
                setDigits('');
                setErrorMsg('');
              }}
              className="h-13 rounded-2xl text-xs font-semibold text-ink-muted hover:text-ink transition"
            >
              Back
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => handleDigit('0')}
              className="h-13 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-lg font-bold font-mono text-ink active:scale-95 transition disabled:opacity-50"
            >
              0
            </button>

            <button
              type="button"
              disabled={busy || digits.length === 0}
              onClick={handleBackspace}
              aria-label="Delete digit"
              className="h-13 rounded-2xl flex items-center justify-center text-ink-secondary hover:text-ink active:scale-95 transition disabled:opacity-40"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
