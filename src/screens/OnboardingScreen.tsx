import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  LogOut,
  Moon,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  ACCOUNT_COLORS,
  ACCOUNT_ICONS,
  ACCOUNT_PRESETS,
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_META,
  CURRENCY_CODES,
  CURRENCY_META,
  firstAccountSchema,
  onboardingProfileSchema,
  type AccountIconId,
  type AccountType,
  type CurrencyCode,
  type ThemeMode,
} from '../schemas/phase1';
import { AccountIcon } from '../components/AccountIcon';
import { formatMoney } from '../utils/format';

export function OnboardingScreen() {
  const { user, pendingName, completeOnboarding, secureLogout } = useAuth();
  const { theme, setTheme, haptic } = useTheme();

  const [step, setStep] = useState<1 | 2>(1);

  // Step 1: Profile & Currency
  const [name, setName] = useState<string>(
    pendingName || user?.displayName || user?.email?.split('@')[0] || '',
  );
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [selectedTheme, setSelectedTheme] = useState<ThemeMode>(theme);

  // Step 2: First Manual Account
  const [accountType, setAccountType] = useState<AccountType>('bank');
  const [accountName, setAccountName] = useState<string>('');
  const [last4, setLast4] = useState<string>('');
  const [accountColor, setAccountColor] = useState<string>(ACCOUNT_TYPE_META.bank.defaultColor);
  const [accountIcon, setAccountIcon] = useState<AccountIconId>(ACCOUNT_TYPE_META.bank.defaultIcon);
  const [openingBalanceText, setOpeningBalanceText] = useState<string>('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parsedBalance = useMemo(() => {
    const cleaned = openingBalanceText.replace(/,/g, '').trim();
    if (cleaned === '') return 0;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : NaN;
  }, [openingBalanceText]);

  const currencyMeta = CURRENCY_META[currency];
  const typeMeta = ACCOUNT_TYPE_META[accountType];

  const handleSelectType = (nextType: AccountType) => {
    haptic('selection');
    setAccountType(nextType);
    setAccountIcon(ACCOUNT_TYPE_META[nextType].defaultIcon);
    setAccountColor(ACCOUNT_TYPE_META[nextType].defaultColor);
    if (!ACCOUNT_TYPE_META[nextType].supportsLast4) {
      setLast4('');
    }
  };

  const handleApplyPreset = (preset: (typeof ACCOUNT_PRESETS)[number]) => {
    haptic('selection');
    setAccountType(preset.type);
    setAccountName(preset.name);
    setAccountColor(preset.color);
    setAccountIcon(preset.icon);
    if (!ACCOUNT_TYPE_META[preset.type].supportsLast4) {
      setLast4('');
    }
    setErrors((prev) => ({ ...prev, name: '' }));
  };

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    const parsed = onboardingProfileSchema.safeParse({
      name,
      currency,
      theme: selectedTheme,
    });
    if (!parsed.success) {
      haptic('warning');
      const nextErrs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        nextErrs[String(issue.path[0] ?? 'name')] = issue.message;
      }
      setErrors(nextErrs);
      return;
    }
    haptic('medium');
    setTheme(selectedTheme);
    setStep(2);
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    setSubmitError(null);

    const parsedProfile = onboardingProfileSchema.safeParse({
      name,
      currency,
      theme: selectedTheme,
    });
    const parsedAccount = firstAccountSchema.safeParse({
      name: accountName,
      type: accountType,
      last4: typeMeta.supportsLast4 ? last4.trim() : '',
      color: accountColor,
      icon: accountIcon,
      openingBalance: parsedBalance,
    });

    if (!parsedProfile.success || !parsedAccount.success) {
      haptic('warning');
      const nextErrs: Record<string, string> = {};
      if (!parsedAccount.success) {
        for (const issue of parsedAccount.error.issues) {
          const key = String(issue.path[0] ?? 'account');
          if (!nextErrs[key]) nextErrs[key] = issue.message;
        }
      }
      setErrors(nextErrs);
      return;
    }

    setSaving(true);
    try {
      await completeOnboarding(parsedProfile.data, parsedAccount.data);
      haptic('success');
    } catch (err) {
      haptic('warning');
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Could not save your account right now. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ambient-backdrop min-h-dvh flex flex-col px-5 pt-safe pb-safe">
      {/* Header & Progress */}
      <header className="w-full max-w-md mx-auto pt-5 space-y-4">
        <div className="flex items-center justify-between">
          {step === 2 ? (
            <button
              type="button"
              onClick={() => {
                haptic('selection');
                setErrors({});
                setStep(1);
              }}
              className="w-10 h-10 rounded-full glass-card flex items-center justify-center text-ink transition active:scale-95"
              aria-label="Back to step 1"
            >
              <ArrowLeft className="w-4.5 h-4.5" />
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full glass-card text-xs font-semibold text-[#10B981]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Fresh Setup</span>
            </div>
          )}

          <span className="text-xs font-semibold text-ink-muted">
            Step {step} of 2
          </span>

          <button
            type="button"
            onClick={() => {
              haptic('selection');
              void secureLogout();
            }}
            aria-label="Sign out"
            className="w-10 h-10 rounded-full glass-card flex items-center justify-center text-ink-muted hover:text-[#FF453A] transition active:scale-95"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Track */}
        <div className="grid grid-cols-2 gap-2">
          <div className="h-1.5 rounded-full bg-[#10B981]" />
          <div
            className={`h-1.5 rounded-full transition-colors duration-300 ${
              step === 2 ? 'bg-[#10B981]' : 'bg-[var(--sw-glass-border)]'
            }`}
          />
        </div>
      </header>

      <main className="w-full max-w-md mx-auto py-6 flex-1 flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {step === 1 ? (
            <motion.form
              key="step-1"
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              onSubmit={handleNextStep}
              className="glass-card p-6 space-y-6"
              noValidate
            >
              <div className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight text-ink">
                  Personalize SpendWise
                </h1>
                <p className="text-sm text-ink-secondary">
                  Tell us what to call you and pick your primary currency.
                </p>
              </div>

              {/* Display Name */}
              <div className="space-y-1.5">
                <label htmlFor="onboard-name" className="text-xs font-semibold text-ink-secondary">
                  Your Name
                </label>
                <input
                  id="onboard-name"
                  type="text"
                  placeholder="Enter your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="glass-input w-full h-12 px-4 rounded-2xl text-sm font-medium text-ink placeholder:text-ink-muted"
                />
                {errors.name && (
                  <p className="text-xs text-[#FF453A] font-medium">{errors.name}</p>
                )}
              </div>

              {/* Currency Selector (INR default) */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-ink-secondary block">
                  Primary Currency
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {CURRENCY_CODES.map((code) => {
                    const meta = CURRENCY_META[code];
                    const active = currency === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => {
                          haptic('selection');
                          setCurrency(code);
                        }}
                        className={`p-3 rounded-2xl border text-left transition active:scale-[0.97] ${
                          active
                            ? 'bg-[#10B981]/14 border-[#10B981] text-ink'
                            : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary hover:text-ink'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-lg font-bold leading-none">{meta.symbol}</span>
                          {active && <Check className="w-3.5 h-3.5 text-[#10B981]" />}
                        </div>
                        <p className="text-xs font-semibold mt-1.5">{meta.code}</p>
                        <p className="text-[10px] text-ink-muted truncate">{meta.name}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Theme Choice */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-ink-secondary block">
                  Appearance
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      setSelectedTheme('light');
                      setTheme('light');
                    }}
                    className={`h-11 rounded-2xl border flex items-center justify-center gap-2 text-xs font-semibold transition ${
                      selectedTheme === 'light'
                        ? 'bg-[#10B981]/14 border-[#10B981] text-ink'
                        : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                    }`}
                  >
                    <Sun className="w-4 h-4 text-[#FF9F0A]" />
                    <span>Day (Light)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      setSelectedTheme('dark');
                      setTheme('dark');
                    }}
                    className={`h-11 rounded-2xl border flex items-center justify-center gap-2 text-xs font-semibold transition ${
                      selectedTheme === 'dark'
                        ? 'bg-[#10B981]/14 border-[#10B981] text-ink'
                        : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                    }`}
                  >
                    <Moon className="w-4 h-4 text-[#0A84FF]" />
                    <span>Night (Dark)</span>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-12.5 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.985] text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition"
              >
                <span>Continue to First Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </motion.form>
          ) : (
            <motion.form
              key="step-2"
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 16 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              onSubmit={handleFinish}
              className="space-y-4 pb-8"
              noValidate
            >
              {/* Live Glass Account Preview Card */}
              <div
                className="relative overflow-hidden rounded-[24px] p-5 text-white shadow-xl"
                style={{
                  background: `linear-gradient(135deg, ${accountColor}, #0F172A)`,
                }}
              >
                <div className="absolute -right-8 -top-8 w-32 h-32 rounded-full bg-white/12 blur-2xl pointer-events-none" />
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-white/18 backdrop-blur-md flex items-center justify-center">
                      <AccountIcon icon={accountIcon} color={accountColor} size="sm" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                        {typeMeta.label}
                      </p>
                      <h2 className="text-base font-bold tracking-tight">
                        {accountName.trim() || 'Your First Account'}
                      </h2>
                    </div>
                  </div>
                  {typeMeta.supportsLast4 && last4.length === 4 && (
                    <span className="font-mono text-xs px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-md">
                      •••• {last4}
                    </span>
                  )}
                </div>

                <div className="mt-5">
                  <p className="text-[11px] font-medium text-white/75">Opening Balance</p>
                  <p className="text-2xl font-bold font-mono tabular-nums tracking-tight mt-0.5">
                    {formatMoney(Number.isFinite(parsedBalance) ? parsedBalance : 0, currency)}
                  </p>
                </div>
              </div>

              {/* Form Card */}
              <div className="glass-card p-5 space-y-5">
                <div className="space-y-1">
                  <h1 className="text-xl font-bold tracking-tight text-ink">
                    Add your first account
                  </h1>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    Manual tracking — no bank login needed. Enter the real balance you currently hold.
                  </p>
                </div>

                {submitError && (
                  <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#FF453A]/12 border border-[#FF453A]/25 text-xs text-[#FF453A]">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                {/* Quick Presets */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Quick Fill
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {ACCOUNT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--sw-field)] hover:bg-[#10B981]/15 hover:text-[#10B981] border border-[var(--sw-glass-border)] text-ink-secondary transition active:scale-95"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Account Type Selector */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary block">
                    Account Type
                  </label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {ACCOUNT_TYPES.map((type) => {
                      const meta = ACCOUNT_TYPE_META[type];
                      const active = accountType === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => handleSelectType(type)}
                          className={`py-2.5 px-1 rounded-2xl border flex flex-col items-center gap-1 transition active:scale-95 ${
                            active
                              ? 'bg-[#10B981]/14 border-[#10B981] text-[#10B981]'
                              : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                          }`}
                        >
                          <span className="text-[11px] font-semibold leading-tight">
                            {meta.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Account Name */}
                <div className="space-y-1.5">
                  <label htmlFor="acc-name" className="text-xs font-semibold text-ink-secondary">
                    Account Name
                  </label>
                  <input
                    id="acc-name"
                    type="text"
                    placeholder={typeMeta.placeholder}
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    className="glass-input w-full h-12 px-4 rounded-2xl text-sm font-medium text-ink placeholder:text-ink-muted"
                  />
                  {errors.name && (
                    <p className="text-xs text-[#FF453A] font-medium">{errors.name}</p>
                  )}
                </div>

                {/* Opening Balance + Optional Last 4 */}
                <div className={`grid gap-3 ${typeMeta.supportsLast4 ? 'grid-cols-3' : 'grid-cols-1'}`}>
                  <div className={`${typeMeta.supportsLast4 ? 'col-span-2' : ''} space-y-1.5`}>
                    <label htmlFor="acc-balance" className="text-xs font-semibold text-ink-secondary">
                      Opening Balance ({currencyMeta.symbol})
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-muted">
                        {currencyMeta.symbol}
                      </span>
                      <input
                        id="acc-balance"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        placeholder="0"
                        value={openingBalanceText}
                        onChange={(e) => setOpeningBalanceText(e.target.value)}
                        className="glass-input w-full h-12 pl-9 pr-4 rounded-2xl text-sm font-mono font-semibold tabular-nums text-ink placeholder:text-ink-muted"
                      />
                    </div>
                    {errors.openingBalance && (
                      <p className="text-xs text-[#FF453A] font-medium">{errors.openingBalance}</p>
                    )}
                  </div>

                  {typeMeta.supportsLast4 && (
                    <div className="space-y-1.5">
                      <label htmlFor="acc-last4" className="text-xs font-semibold text-ink-secondary">
                        Last 4 (opt.)
                      </label>
                      <input
                        id="acc-last4"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        placeholder="4821"
                        value={last4}
                        onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        className="glass-input w-full h-12 px-3 rounded-2xl text-sm font-mono text-center tracking-widest text-ink placeholder:text-ink-muted"
                      />
                      {errors.last4 && (
                        <p className="text-[11px] text-[#FF453A] font-medium">{errors.last4}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Color & Icon Picker */}
                <div className="space-y-2.5">
                  <label className="text-xs font-semibold text-ink-secondary block">
                    Card Color &amp; Icon
                  </label>
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                    {ACCOUNT_COLORS.map((hex) => {
                      const active = accountColor === hex;
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            haptic('selection');
                            setAccountColor(hex);
                          }}
                          aria-label={`Select color ${hex}`}
                          className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center transition ${
                            active ? 'ring-2 ring-offset-2 ring-[#10B981] scale-110' : 'opacity-85 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: hex }}
                        >
                          {active && <Check className="w-3.5 h-3.5 text-white" />}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    {ACCOUNT_ICONS.map((iconId) => {
                      const active = accountIcon === iconId;
                      return (
                        <button
                          key={iconId}
                          type="button"
                          onClick={() => {
                            haptic('selection');
                            setAccountIcon(iconId);
                          }}
                          className={`p-1 rounded-2xl border transition ${
                            active
                              ? 'border-[#10B981] bg-[#10B981]/12 scale-105'
                              : 'border-transparent opacity-65 hover:opacity-100'
                          }`}
                        >
                          <AccountIcon icon={iconId} color={accountColor} size="sm" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full h-13 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.985] text-white font-semibold text-sm shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="w-4.5 h-4.5 animate-spin" />
                  ) : (
                    <Check className="w-4.5 h-4.5" />
                  )}
                  <span>{saving ? 'Creating your workspace...' : 'Finish Setup & Open SpendWise'}</span>
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
