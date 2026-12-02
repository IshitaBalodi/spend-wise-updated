import { lazy, Suspense, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  BadgeCheck,
  Bell,
  Camera,
  Check,
  Download,
  Home,
  Loader2,
  Lock,
  LogOut,
  Mic,
  Moon,
  PieChart,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Vibrate,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { CURRENCY_CODES, CURRENCY_META, type CurrencyCode } from '../schemas/phase1';
import type { Transaction } from '../schemas/finance';
import { formatRealDate, getInitials, getTimeOfDayGreeting } from '../utils/format';
import { getTodayIso } from '../utils/financeMath';
import {
  checkAndNotifyDueBills,
  getNotificationPermission,
  isBillRemindersEnabled,
  requestBillNotificationPermission,
  setBillRemindersEnabled,
} from '../utils/notifications';
import { BottomSheet } from '../components/BottomSheet';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { AddTransactionSheet, type TransactionDraft } from '../components/AddTransactionSheet';
import { VoiceEntrySheet } from '../components/VoiceEntrySheet';
import { ReceiptScannerSheet } from '../components/ReceiptScannerSheet';
import { PinSetupSheet } from '../components/PinSetupSheet';
import { HomeScreen } from './HomeScreen';
import { TransactionsScreen } from './TransactionsScreen';
import { ReportsScreen } from './ReportsScreen';
import { GoalsHubScreen, type HubSection } from './GoalsHubScreen';

const AiAssistantSheet = lazy(() => import('../components/AiAssistantSheet'));

type NavTab = 'home' | 'transactions' | 'reports' | 'goals';

export function SpendWiseShell() {
  const {
    user,
    profile,
    accounts,
    hasPinLock,
    hasBiometricLock,
    hasAppLock,
    lockAppNow,
    updatePreferences,
    secureLogout,
  } = useAuth();
  const {
    transactions,
    budgets,
    goals,
    payments,
    recurringRules,
    lendBorrowEntries,
    dueManualRules,
    financeLoading,
    undoCandidate,
    dismissUndo,
    undoDeleteTransaction,
  } = useFinance();
  const {
    resolvedTheme,
    toggleDayNight,
    hapticsEnabled,
    setHapticsEnabled,
    haptic,
  } = useTheme();

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [hubSection, setHubSection] = useState<HubSection>(null);
  const [hideBalances, setHideBalances] = useState(false);

  // Power Sheets
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txDraft, setTxDraft] = useState<TransactionDraft | null>(null);
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  const [scannerSheetOpen, setScannerSheetOpen] = useState(false);
  const [assistantSheetOpen, setAssistantSheetOpen] = useState(false);
  const [pinSheetOpen, setPinSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [billRemindersOn, setBillRemindersOn] = useState<boolean>(() =>
    isBillRemindersEnabled(user?.uid),
  );
  const [reminderStatusNote, setReminderStatusNote] = useState<string>('');
  const [shareFeedback, setShareFeedback] = useState<string>('');

  const currency: CurrencyCode = profile?.currency ?? 'INR';
  const displayName = profile?.name || user?.displayName || 'Friend';

  // Sync bill reminders preference when user changes
  useEffect(() => {
    setBillRemindersOn(isBillRemindersEnabled(user?.uid));
  }, [user?.uid]);

  // Handle PWA Home Screen Shortcuts (/?action=add and /?action=scan)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (action === 'add') {
      setEditingTx(null);
      setTxDraft(null);
      setAddSheetOpen(true);
    } else if (action === 'scan') {
      setScannerSheetOpen(true);
    }
    if (action === 'add' || action === 'scan') {
      params.delete('action');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, []);

  // Run daily deduplicated PWA bill reminder check when enabled
  useEffect(() => {
    if (!billRemindersOn || !user?.uid || financeLoading) return;
    if (getNotificationPermission() !== 'granted') return;
    void checkAndNotifyDueBills({
      uid: user.uid,
      payments,
      dueManualRules,
      currency,
    });
  }, [billRemindersOn, user?.uid, financeLoading, payments, dueManualRules, currency]);

  const openAddTx = (draft?: TransactionDraft) => {
    setEditingTx(null);
    setTxDraft(draft ?? null);
    setAddSheetOpen(true);
  };

  const openEditTx = (tx: Transaction) => {
    haptic('selection');
    setEditingTx(tx);
    setTxDraft(null);
    setAddSheetOpen(true);
  };

  const handleNavigateHub = (sub: Exclude<HubSection, null>) => {
    setHubSection(sub);
    setActiveTab('goals');
  };

  const handleToggleTheme = () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    toggleDayNight();
    void updatePreferences({ theme: next });
  };

  const handleToggleHaptics = () => {
    const next = !hapticsEnabled;
    setHapticsEnabled(next);
    void updatePreferences({ hapticsEnabled: next });
  };

  const handleToggleBillReminders = async () => {
    if (!user?.uid) return;
    setReminderStatusNote('');
    if (billRemindersOn) {
      haptic('selection');
      setBillRemindersEnabled(user.uid, false);
      setBillRemindersOn(false);
      return;
    }

    const permission = await requestBillNotificationPermission();
    if (permission === 'granted') {
      haptic('success');
      setBillRemindersEnabled(user.uid, true);
      setBillRemindersOn(true);
      const res = await checkAndNotifyDueBills({
        uid: user.uid,
        payments,
        dueManualRules,
        currency,
        force: true,
      });
      if (res.notified) {
        setReminderStatusNote('Bill reminder sent! We will check due bills daily.');
      } else {
        setReminderStatusNote('Enabled — no bills due in the next 3 days right now.');
      }
    } else if (permission === 'unsupported') {
      haptic('warning');
      setReminderStatusNote('Browser notifications are not supported on this device.');
    } else {
      haptic('warning');
      setReminderStatusNote('Notifications are blocked. Enable them in your browser site settings.');
    }
  };

  const handleShareApp = async () => {
    haptic('medium');
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const sharePayload = {
      title: 'SpendWise — Personal Finance & Smart Money Manager',
      text: 'Track daily expenses, budgets, bills, and savings goals privately with SpendWise.',
      url: shareUrl,
    };

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(sharePayload);
        setShareFeedback('Shared!');
        window.setTimeout(() => setShareFeedback(''), 2500);
        return;
      } catch (err) {
        // User canceled native share sheet — do not fall back to error
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    // Clipboard fallback
    try {
      await navigator.clipboard.writeText(shareUrl);
      haptic('success');
      setShareFeedback('Link copied!');
      window.setTimeout(() => setShareFeedback(''), 2500);
    } catch {
      setShareFeedback('Copy failed');
      window.setTimeout(() => setShareFeedback(''), 2500);
    }
  };

  const handleExportBackupJson = () => {
    haptic('medium');
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'SpendWise',
      profile: { name: profile?.name, currency: profile?.currency, monthlyBudgetLimit: profile?.monthlyBudgetLimit ?? 0 },
      accounts,
      transactions,
      budgets,
      goals,
      payments,
      recurringRules,
      lendBorrowEntries,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spendwise-backup-${getTodayIso()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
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
    <div className="ambient-backdrop min-h-dvh pb-32 pt-safe">
      {/* Persistent Top Header */}
      <header className="w-full max-w-lg mx-auto px-5 pt-5 pb-3 flex items-center justify-between gap-2 print:hidden">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-ink-muted">{formatRealDate()}</p>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-ink truncate">
            {getTimeOfDayGreeting()}, {displayName.split(' ')[0]}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Budget Buddy AI Assistant Trigger */}
          <button
            type="button"
            onClick={() => {
              haptic('medium');
              setAssistantSheetOpen(true);
            }}
            aria-label="Open Budget Buddy AI Assistant"
            title="Budget Buddy AI"
            className="w-9.5 h-9.5 rounded-full glass-card flex items-center justify-center text-[#8B5CF6] hover:text-[#10B981] transition active:scale-95"
          >
            <Sparkles className="w-4.5 h-4.5" />
          </button>

          {/* Instant Camera Bill Scanner Trigger */}
          <button
            type="button"
            onClick={() => {
              haptic('medium');
              setScannerSheetOpen(true);
            }}
            aria-label="Scan receipt or bill"
            title="Scan Bill"
            className="w-9.5 h-9.5 rounded-full glass-card flex items-center justify-center text-[#0A84FF] hover:text-[#10B981] transition active:scale-95"
          >
            <Camera className="w-4.5 h-4.5" />
          </button>

          {/* Day / Night Button */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={resolvedTheme === 'dark' ? 'Switch to day mode' : 'Switch to night mode'}
            className="w-9.5 h-9.5 rounded-full glass-card flex items-center justify-center text-ink-secondary transition active:scale-95"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4.5 h-4.5 text-[#FF9F0A]" />
            ) : (
              <Moon className="w-4.5 h-4.5 text-[#0A84FF]" />
            )}
          </button>

          {/* Profile Avatar */}
          <button
            type="button"
            onClick={() => {
              haptic('selection');
              setConfirmLogout(false);
              setSettingsOpen(true);
            }}
            aria-label="Open profile and settings"
            className="w-9.5 h-9.5 rounded-full bg-gradient-to-br from-[#10B981] to-[#059669] text-white text-xs font-bold flex items-center justify-center shadow-md shadow-emerald-500/20 active:scale-95 transition"
          >
            {getInitials(displayName)}
          </button>
        </div>
      </header>

      {/* Active Screen */}
      <main className="w-full max-w-lg mx-auto px-5 mt-1">
        {activeTab === 'home' && (
          <HomeScreen
            hideBalances={hideBalances}
            onToggleHideBalances={() => setHideBalances((p) => !p)}
            onOpenAddTx={openAddTx}
            onEditTx={openEditTx}
            onOpenScanner={() => setScannerSheetOpen(true)}
            onNavigateHub={handleNavigateHub}
            onNavigateTransactions={() => setActiveTab('transactions')}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsScreen
            hideBalances={hideBalances}
            onOpenAddTx={() => openAddTx()}
            onEditTx={openEditTx}
            onOpenScanner={() => setScannerSheetOpen(true)}
          />
        )}

        {activeTab === 'reports' && <ReportsScreen hideBalances={hideBalances} />}

        {activeTab === 'goals' && (
          <GoalsHubScreen
            activeSection={hubSection}
            onSelectSection={setHubSection}
            hideBalances={hideBalances}
            onEditTx={openEditTx}
          />
        )}
      </main>

      {/* Floating Undo Toast on Transaction Delete */}
      <AnimatePresence>
        {undoCandidate && (
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2.5rem)] max-w-sm glass-dock rounded-2xl px-4 py-3 flex items-center justify-between gap-3 print:hidden"
          >
            <p className="text-xs font-medium text-ink truncate">
              Deleted <strong>{undoCandidate.merchant || undoCandidate.category}</strong>
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  haptic('success');
                  void undoDeleteTransaction();
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#10B981] text-white text-xs font-semibold"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                onClick={dismissUndo}
                className="text-xs text-ink-muted"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Glass Bottom Navigation Dock */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md pb-safe print:hidden"
      >
        <div className="glass-dock rounded-[28px] px-3 py-2 grid grid-cols-5 items-center">
          <NavItem
            icon={Home}
            label="Home"
            active={activeTab === 'home'}
            onClick={() => {
              haptic('selection');
              setActiveTab('home');
            }}
          />
          <NavItem
            icon={ArrowLeftRight}
            label="Transactions"
            active={activeTab === 'transactions'}
            onClick={() => {
              haptic('selection');
              setActiveTab('transactions');
            }}
          />

          {/* Center Normal Voice Entry Mic Button */}
          <div className="flex justify-center -mt-7">
            <button
              type="button"
              aria-label="Quick voice entry"
              onClick={() => {
                haptic('medium');
                setVoiceSheetOpen(true);
              }}
              className="w-14 h-14 rounded-full bg-gradient-to-br from-[#10B981] to-[#059669] text-white shadow-xl shadow-emerald-500/35 flex items-center justify-center border-4 border-[var(--sw-canvas)] active:scale-95 transition"
            >
              <Mic className="w-6 h-6" />
            </button>
          </div>

          <NavItem
            icon={PieChart}
            label="Reports"
            active={activeTab === 'reports'}
            onClick={() => {
              haptic('selection');
              setActiveTab('reports');
            }}
          />
          <NavItem
            icon={Target}
            label="Goals"
            active={activeTab === 'goals'}
            onClick={() => {
              haptic('selection');
              setHubSection(null);
              setActiveTab('goals');
            }}
          />
        </div>
      </nav>

      {/* Core Power Bottom Sheets */}
      <AddTransactionSheet
        open={addSheetOpen}
        onClose={() => {
          setAddSheetOpen(false);
          setEditingTx(null);
          setTxDraft(null);
        }}
        editingTx={editingTx}
        initialDraft={txDraft}
        onOpenScanner={() => setScannerSheetOpen(true)}
      />

      <VoiceEntrySheet
        open={voiceSheetOpen}
        onClose={() => setVoiceSheetOpen(false)}
        onFallbackToManual={(draft) => openAddTx(draft)}
      />

      <ReceiptScannerSheet
        open={scannerSheetOpen}
        onClose={() => setScannerSheetOpen(false)}
        onOpenFullForm={(draft) => openAddTx(draft)}
      />

      {assistantSheetOpen && (
        <Suspense fallback={null}>
          <AiAssistantSheet
            open={assistantSheetOpen}
            onClose={() => setAssistantSheetOpen(false)}
            onReviewTransaction={(draft) => {
              setAssistantSheetOpen(false);
              openAddTx(draft);
            }}
          />
        </Suspense>
      )}

      <PinSetupSheet open={pinSheetOpen} onClose={() => setPinSheetOpen(false)} />

      {/* Profile & Settings Bottom Sheet */}
      <BottomSheet
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          setConfirmLogout(false);
        }}
        title="Profile & Settings"
        subtitle="Appearance, currency, backup & account security"
      >
        <div className="space-y-5">
          <div className="p-4 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#10B981] to-[#059669] text-white font-bold text-base flex items-center justify-center shrink-0">
              {getInitials(displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-ink truncate">{displayName}</p>
                <BadgeCheck className="w-4 h-4 text-[#10B981] shrink-0" />
              </div>
              <p className="text-xs text-ink-muted truncate">{user?.email}</p>
              <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981] mt-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Private Cloud Sync Active</span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleToggleTheme}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] flex items-center justify-center">
                  {resolvedTheme === 'dark' ? (
                    <Moon className="w-4.5 h-4.5" />
                  ) : (
                    <Sun className="w-4.5 h-4.5 text-[#FF9F0A]" />
                  )}
                </div>
                <div className="text-left">
                  <p className="text-sm font-semibold text-ink">Day / Night Mode</p>
                  <p className="text-xs text-ink-muted">
                    {resolvedTheme === 'dark' ? 'Night (Dark Glass)' : 'Day (Light Glass)'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-ink">
                Switch
              </span>
            </button>

            <button
              type="button"
              onClick={handleToggleHaptics}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
                  <Vibrate className="w-4.5 h-4.5" />
                </div>
                <div className="text-left">
                  <p className="text-sm font-semibold text-ink">Haptic Feedback</p>
                  <p className="text-xs text-ink-muted">Tactile vibration on taps &amp; saves</p>
                </div>
              </div>
              <div
                className={`w-11 h-6.5 rounded-full p-0.5 transition-colors ${
                  hapticsEnabled ? 'bg-[#10B981]' : 'bg-ink-muted/30'
                }`}
              >
                <div
                  className={`w-5.5 h-5.5 rounded-full bg-white shadow-sm transition-transform ${
                    hapticsEnabled ? 'translate-x-4.5' : 'translate-x-0'
                  }`}
                />
              </div>
            </button>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => void handleToggleBillReminders()}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] transition"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#8B5CF6]/15 text-[#8B5CF6] flex items-center justify-center">
                    <Bell className="w-4.5 h-4.5" />
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-semibold text-ink">Bill Reminders</p>
                    <p className="text-xs text-ink-muted">
                      Daily alerts for overdue &amp; 3-day upcoming bills
                    </p>
                  </div>
                </div>
                <div
                  className={`w-11 h-6.5 rounded-full p-0.5 transition-colors shrink-0 ${
                    billRemindersOn ? 'bg-[#10B981]' : 'bg-ink-muted/30'
                  }`}
                >
                  <div
                    className={`w-5.5 h-5.5 rounded-full bg-white shadow-sm transition-transform ${
                      billRemindersOn ? 'translate-x-4.5' : 'translate-x-0'
                    }`}
                  />
                </div>
              </button>
              {reminderStatusNote && (
                <p className="text-[11px] font-medium text-ink-secondary px-2">
                  {reminderStatusNote}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportBackupJson}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#FF9F0A]/15 text-[#FF9F0A] flex items-center justify-center">
                  <Download className="w-4.5 h-4.5" />
                </div>
                <div className="text-left">
                  <p className="text-sm font-semibold text-ink">Download JSON Backup</p>
                  <p className="text-xs text-ink-muted">Export all accounts, transactions &amp; goals</p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[#10B981]">Export</span>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic('selection');
                setSettingsOpen(false);
                setPinSheetOpen(true);
              }}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
                  <Lock className="w-4.5 h-4.5" />
                </div>
                <div className="text-left">
                  <p className="text-sm font-semibold text-ink">App Lock (Biometrics &amp; PIN)</p>
                  <p className="text-xs text-ink-muted">
                    {hasBiometricLock && hasPinLock
                      ? `Active • ${profile?.biometricDeviceLabel || 'Biometrics'} & 4-digit PIN`
                      : hasBiometricLock
                        ? `Active • ${profile?.biometricDeviceLabel || 'Touch ID / Face ID'}`
                        : hasPinLock
                          ? 'Active • 4-digit PIN required on open'
                          : 'Off • Secure with Touch ID, Face ID, or PIN'}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-semibold px-3 py-1 rounded-full border ${
                  hasAppLock
                    ? 'bg-[#10B981]/14 border-[#10B981]/30 text-[#10B981]'
                    : 'bg-[var(--sw-canvas-elevated)] border-[var(--sw-glass-border)] text-ink'
                }`}
              >
                {hasAppLock ? 'Manage' : 'Set Up'}
              </span>
            </button>

            {hasAppLock && (
              <button
                type="button"
                onClick={() => {
                  haptic('medium');
                  setSettingsOpen(false);
                  lockAppNow();
                }}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[#0A84FF]/10 hover:bg-[#0A84FF]/15 border border-[#0A84FF]/20 transition"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] flex items-center justify-center">
                    <ShieldCheck className="w-4.5 h-4.5" />
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-semibold text-ink">Lock SpendWise Now</p>
                    <p className="text-xs text-ink-muted">
                      Immediately show {hasBiometricLock ? 'biometric / PIN' : 'privacy PIN'} lock screen
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#0A84FF]">Lock</span>
              </button>
            )}

            <PWAInstallButton variant="row" />

            <button
              type="button"
              onClick={() => void handleShareApp()}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] transition text-left"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] flex items-center justify-center">
                  {shareFeedback === 'Link copied!' || shareFeedback === 'Shared!' ? (
                    <Check className="w-4.5 h-4.5 text-[#10B981]" />
                  ) : (
                    <Share2 className="w-4.5 h-4.5" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">Share App with Friends</p>
                  <p className="text-xs text-ink-muted">
                    Send SpendWise link via native share or copy URL
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[#0A84FF]">
                {shareFeedback || 'Share'}
              </span>
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-ink-secondary px-1">Currency</p>
            <div className="grid grid-cols-3 gap-2">
              {CURRENCY_CODES.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    void updatePreferences({ currency: code });
                  }}
                  className={`h-10 rounded-xl text-xs font-semibold border transition ${
                    currency === code
                      ? 'bg-[#10B981]/14 border-[#10B981] text-[#10B981]'
                      : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                  }`}
                >
                  {CURRENCY_META[code].symbol} {code}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--sw-glass-border)]">
            {!confirmLogout ? (
              <button
                type="button"
                onClick={() => {
                  haptic('warning');
                  setConfirmLogout(true);
                }}
                className="w-full h-12 rounded-2xl bg-[#FF453A]/12 hover:bg-[#FF453A]/20 text-[#FF453A] font-semibold text-sm flex items-center justify-center gap-2 transition"
              >
                <LogOut className="w-4 h-4" />
                <span>Secure Logout</span>
              </button>
            ) : (
              <div className="p-4 rounded-2xl bg-[#FF453A]/10 border border-[#FF453A]/25 space-y-3">
                <p className="text-xs text-ink leading-relaxed">
                  Signing out clears all local storage and caches so the next person never sees your data.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setConfirmLogout(false)}
                    className="h-10 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={loggingOut}
                    onClick={handleLogout}
                    className="h-10 rounded-xl bg-[#FF453A] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {loggingOut && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{loggingOut ? 'Clearing...' : 'Confirm Logout'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}

function NavItem({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: typeof Home;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center justify-center py-1.5 gap-0.5 rounded-2xl transition ${
        active ? 'text-[#10B981]' : 'text-ink-muted hover:text-ink-secondary'
      }`}
    >
      <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 2} />
      <span className="text-[10px] font-semibold tracking-tight">{label}</span>
      {active && (
        <motion.span
          layoutId="bottom-nav-dot"
          className="w-1 h-1 rounded-full bg-[#10B981] mt-0.5"
        />
      )}
    </button>
  );
}
