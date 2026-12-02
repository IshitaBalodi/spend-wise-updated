import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart2,
  CalendarClock,
  Check,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  Handshake,
  Loader2,
  Pause,
  Play,
  Plus,
  Repeat,
  Target,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import {
  ACCOUNT_COLORS,
  ACCOUNT_ICONS,
  ACCOUNT_PRESETS,
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_META,
  CURRENCY_META,
  type Account,
  type AccountIconId,
  type AccountType,
} from '../schemas/phase1';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  INCOME_SOURCE_TYPES,
  PAYMENT_CATEGORIES,
  PAYMENT_CATEGORY_LABELS,
  type IncomeSourceType,
  type LendBorrowEntry,
  type PaymentCategory,
  type PaymentFrequency,
  type RecurringFrequency,
  type RecurringMode,
  type RecurringRule,
  type SavingsGoal,
  type Transaction,
} from '../schemas/finance';
import { formatMoney } from '../utils/format';
import {
  exportTransactionsToCsv,
  formatShortDate,
  getMonthKey,
  getTodayIso,
} from '../utils/financeMath';
import { AccountIcon } from '../components/AccountIcon';
import { BottomSheet } from '../components/BottomSheet';
import { TransactionRow } from '../components/TransactionRow';

export type HubSection =
  | null
  | 'total_money'
  | 'bank_statement'
  | 'recurring'
  | 'goals'
  | 'payments'
  | 'budget'
  | 'lend_borrow';

interface GoalsHubScreenProps {
  activeSection: HubSection;
  onSelectSection: (section: HubSection) => void;
  hideBalances: boolean;
  onEditTx: (tx: Transaction) => void;
}

export function GoalsHubScreen({
  activeSection,
  onSelectSection,
  hideBalances,
  onEditTx,
}: GoalsHubScreenProps) {
  const { profile, accounts } = useAuth();
  const {
    transactions,
    budgets,
    goals,
    payments,
    recurringRules,
    lendBorrowEntries,
    accountBalances,
    accountsById,
    totalNetWorth,
    addAccount,
    updateAccount,
    deleteAccountSafely,
    setMonthlyBudgetLimit,
    upsertCategoryBudget,
    deleteCategoryBudget,
    addSavingsGoal,
    contributeToGoal,
    deleteSavingsGoal,
    addImportantPayment,
    markPaymentPaid,
    deleteImportantPayment,
    addRecurringRule,
    updateRecurringRuleAmount,
    toggleRecurringRuleActive,
    deleteRecurringRule,
    addLendBorrow,
    settleLendBorrow,
    deleteLendBorrow,
  } = useFinance();
  const { haptic } = useTheme();

  const currency = profile?.currency ?? 'INR';
  const currencySymbol = CURRENCY_META[currency].symbol;
  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const defaultAccountId = activeAccounts.find((a) => a.isDefault)?.id ?? activeAccounts[0]?.id ?? '';
  const todayIso = getTodayIso();
  const thisMonthKey = getMonthKey(todayIso);

  // --- Sub-state for Account Add/Edit/Delete ---
  const [accSheetOpen, setAccSheetOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('bank');
  const [accLast4, setAccLast4] = useState('');
  const [accColor, setAccColor] = useState('#0A84FF');
  const [accIcon, setAccIcon] = useState<AccountIconId>('landmark');
  const [accOpening, setAccOpening] = useState('');
  const [accDefault, setAccDefault] = useState(false);
  const [deletingAcc, setDeletingAcc] = useState<Account | null>(null);
  const [migrateTargetId, setMigrateTargetId] = useState('');

  // --- Sub-state for Bank Statement ---
  const [stmtAccountId, setStmtAccountId] = useState<string>(defaultAccountId);
  const [stmtFrom, setStmtFrom] = useState<string>(`${thisMonthKey}-01`);
  const [stmtTo, setStmtTo] = useState<string>(todayIso);

  // --- Sub-state for Recurring Salary / Rules ---
  const [recSheetOpen, setRecSheetOpen] = useState(false);
  const [recTitle, setRecTitle] = useState('Monthly Salary');
  const [recType, setRecType] = useState<'income' | 'expense'>('income');
  const [recAmount, setRecAmount] = useState('');
  const [recSource, setRecSource] = useState<IncomeSourceType>('salary');
  const [recCategory, setRecCategory] = useState('Salary');
  const [recAccountId, setRecAccountId] = useState(defaultAccountId);
  const [recFreq, setRecFreq] = useState<RecurringFrequency>('monthly');
  const [recDay, setRecDay] = useState('1');
  const [recMode, setRecMode] = useState<RecurringMode>('auto');
  const [recStart, setRecStart] = useState(todayIso);
  const [salaryEditRule, setSalaryEditRule] = useState<RecurringRule | null>(null);
  const [salaryNewAmount, setSalaryNewAmount] = useState('');
  const [salaryEffectiveDate, setSalaryEffectiveDate] = useState(todayIso);

  // --- Sub-state for Goals ---
  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalSaved, setGoalSaved] = useState('0');
  const [goalDate, setGoalDate] = useState('');
  const [goalColor, setGoalColor] = useState('#10B981');
  const [contributingGoal, setContributingGoal] = useState<SavingsGoal | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribAccountId, setContribAccountId] = useState('');

  // --- Sub-state for Important Payments ---
  const [paySheetOpen, setPaySheetOpen] = useState(false);
  const [payTitle, setPayTitle] = useState('');
  const [payCategory, setPayCategory] = useState<PaymentCategory>('emi');
  const [payAmount, setPayAmount] = useState('');
  const [payDueDate, setPayDueDate] = useState(todayIso);
  const [payAccountId, setPayAccountId] = useState(defaultAccountId);
  const [payRecurring, setPayRecurring] = useState(true);
  const [payFreq, setPayFreq] = useState<PaymentFrequency>('monthly');
  const [payNote, setPayNote] = useState('');

  // --- Sub-state for Budgets ---
  const [monthlyInput, setMonthlyInput] = useState(String(profile?.monthlyBudgetLimit ?? ''));
  const [catBudgetSheetOpen, setCatBudgetSheetOpen] = useState(false);
  const [budgetCat, setBudgetCat] = useState('Food & Dining');
  const [budgetLimitStr, setBudgetLimitStr] = useState('');

  // --- Sub-state for Lend / Borrow ---
  const [lbSheetOpen, setLbSheetOpen] = useState(false);
  const [lbPerson, setLbPerson] = useState('');
  const [lbDir, setLbDir] = useState<'lent' | 'borrowed'>('lent');
  const [lbAmount, setLbAmount] = useState('');
  const [lbAccountId, setLbAccountId] = useState(defaultAccountId);
  const [lbDate, setLbDate] = useState(todayIso);
  const [lbDue, setLbDue] = useState('');
  const [lbNote, setLbNote] = useState('');
  const [lbRecordTx, setLbRecordTx] = useState(true);
  const [settlingEntry, setSettlingEntry] = useState<LendBorrowEntry | null>(null);
  const [settleAmountStr, setSettleAmountStr] = useState('');
  const [settleAccountId, setSettleAccountId] = useState(defaultAccountId);

  const [busy, setBusy] = useState(false);

  // Helper: spent per category this month
  const monthSpentByCat = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tx of transactions) {
      if (tx.type !== 'expense' || getMonthKey(tx.date) !== thisMonthKey) continue;
      map[tx.category] = (map[tx.category] ?? 0) + tx.amount;
    }
    return map;
  }, [transactions, thisMonthKey]);

  const openAccountForm = (acc?: Account) => {
    haptic('selection');
    if (acc) {
      setEditingAcc(acc);
      setAccName(acc.name);
      setAccType(acc.type);
      setAccLast4(acc.last4);
      setAccColor(acc.color);
      setAccIcon(acc.icon);
      setAccOpening(String(acc.openingBalance));
      setAccDefault(acc.isDefault);
    } else {
      setEditingAcc(null);
      setAccName('');
      setAccType('bank');
      setAccLast4('');
      setAccColor('#0A84FF');
      setAccIcon('landmark');
      setAccOpening('0');
      setAccDefault(false);
    }
    setAccSheetOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    setBusy(true);
    try {
      const payload = {
        name: accName.trim(),
        type: accType,
        last4: ACCOUNT_TYPE_META[accType].supportsLast4 ? accLast4.trim() : '',
        color: accColor,
        icon: accIcon,
        openingBalance: Number(accOpening) || 0,
      };
      if (editingAcc) {
        await updateAccount(editingAcc.id, payload, accDefault);
      } else {
        await addAccount(payload, accDefault);
      }
      haptic('success');
      setAccSheetOpen(false);
    } finally {
      setBusy(false);
    }
  };

  // Bank statement calculations
  const activeStmtAccId = accountsById[stmtAccountId] ? stmtAccountId : defaultAccountId;
  const stmtTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (tx.accountId !== activeStmtAccId && tx.toAccountId !== activeStmtAccId) return false;
      if (stmtFrom && tx.date < stmtFrom) return false;
      if (stmtTo && tx.date > stmtTo) return false;
      return true;
    });
  }, [transactions, activeStmtAccId, stmtFrom, stmtTo]);

  const stmtTotals = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const tx of stmtTransactions) {
      if (tx.type === 'income' && tx.accountId === activeStmtAccId) inflow += tx.amount;
      else if (tx.type === 'expense' && tx.accountId === activeStmtAccId) outflow += tx.amount;
      else if (tx.type === 'transfer') {
        if (tx.toAccountId === activeStmtAccId) inflow += tx.amount;
        if (tx.accountId === activeStmtAccId) outflow += tx.amount;
      }
    }
    return { inflow, outflow };
  }, [stmtTransactions, activeStmtAccId]);

  const openLendTotal = useMemo(
    () =>
      lendBorrowEntries
        .filter((e) => e.status === 'open' && e.direction === 'lent')
        .reduce((s, e) => s + (e.amount - e.settledAmount), 0),
    [lendBorrowEntries],
  );
  const openBorrowTotal = useMemo(
    () =>
      lendBorrowEntries
        .filter((e) => e.status === 'open' && e.direction === 'borrowed')
        .reduce((s, e) => s + (e.amount - e.settledAmount), 0),
    [lendBorrowEntries],
  );

  // ================= HUB LANDING MENU (Matches Screenshot 2 in macOS Glass) =================
  if (!activeSection) {
    const hubItems: Array<{
      id: Exclude<HubSection, null>;
      title: string;
      subtitle: string;
      badge?: string;
      color: string;
      bg: string;
      icon: typeof Wallet;
    }> = [
      {
        id: 'total_money',
        title: 'Total Money',
        subtitle: 'Cash · Card · Bank · Savings · UPI',
        badge: hideBalances ? '••••' : formatMoney(totalNetWorth, currency),
        color: '#FF9F0A',
        bg: 'rgba(255, 159, 10, 0.14)',
        icon: Wallet,
      },
      {
        id: 'bank_statement',
        title: 'Bank Statement',
        subtitle: 'View account-wise income and expenses',
        color: '#0A84FF',
        bg: 'rgba(10, 132, 255, 0.14)',
        icon: FileSpreadsheet,
      },
      {
        id: 'recurring',
        title: 'Recurring Salary & Bills',
        subtitle: 'Auto or manual monthly salary & bills',
        badge: recurringRules.length > 0 ? `${recurringRules.length} active` : undefined,
        color: '#10B981',
        bg: 'rgba(16, 185, 129, 0.14)',
        icon: Repeat,
      },
      {
        id: 'goals',
        title: 'Goals',
        subtitle: 'Set and manage your savings goals',
        badge: goals.length > 0 ? `${goals.length}` : undefined,
        color: '#EC4899',
        bg: 'rgba(236, 72, 153, 0.14)',
        icon: Target,
      },
      {
        id: 'payments',
        title: 'Important Payments',
        subtitle: 'EMI · Card · Fees · Reminders',
        badge:
          payments.filter((p) => !p.isPaid).length > 0
            ? `${payments.filter((p) => !p.isPaid).length} due`
            : undefined,
        color: '#6366F1',
        bg: 'rgba(99, 102, 241, 0.14)',
        icon: CalendarClock,
      },
      {
        id: 'budget',
        title: 'Budget',
        subtitle: 'Manage monthly & category limits',
        color: '#14B8A6',
        bg: 'rgba(20, 184, 166, 0.14)',
        icon: BarChart2,
      },
      {
        id: 'lend_borrow',
        title: 'Lend / Borrow',
        subtitle: 'Track money lent and borrowed',
        color: '#F59E0B',
        bg: 'rgba(245, 158, 11, 0.15)',
        icon: Handshake,
      },
    ];

    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        className="space-y-3"
      >
        <div className="px-0.5 pb-1">
          <h2 className="text-xl font-bold tracking-tight text-ink">Money Hub</h2>
          <p className="text-xs text-ink-muted">Manage accounts, salary, budgets &amp; goals</p>
        </div>

        <div className="space-y-2.5">
          {hubItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  haptic('selection');
                  onSelectSection(item.id);
                }}
                className="w-full glass-card p-4 flex items-center justify-between gap-3 hover:bg-[var(--sw-glass-strong)] active:scale-[0.99] transition text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className="w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0"
                    style={{ backgroundColor: item.bg, color: item.color }}
                  >
                    <Icon className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-ink leading-snug">{item.title}</p>
                    <p className="text-xs text-ink-muted truncate">{item.subtitle}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.badge && (
                    <span className="text-xs font-bold font-mono tabular-nums text-ink-secondary">
                      {item.badge}
                    </span>
                  )}
                  <div className="w-8 h-8 rounded-full bg-[var(--sw-field)] flex items-center justify-center text-ink-muted">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </motion.div>
    );
  }

  // Sub-screen Header Helper
  const SubHeader = ({
    title,
    subtitle,
    action,
  }: {
    title: string;
    subtitle: string;
    action?: React.ReactNode;
  }) => (
    <div className="flex items-center justify-between gap-2 pb-1">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => {
            haptic('selection');
            onSelectSection(null);
          }}
          aria-label="Back to Money Hub"
          className="w-9 h-9 rounded-full glass-card flex items-center justify-center text-ink shrink-0 active:scale-95 transition"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h2 className="text-lg font-bold tracking-tight text-ink truncate">{title}</h2>
          <p className="text-[11px] text-ink-muted truncate">{subtitle}</p>
        </div>
      </div>
      {action}
    </div>
  );

  // ================= 1. TOTAL MONEY (MANUAL ACCOUNTS) =================
  if (activeSection === 'total_money') {
    return (
      <div className="space-y-4">
        <SubHeader
          title="Total Money"
          subtitle="Manual accounts & live net worth"
          action={
            <button
              type="button"
              onClick={() => openAccountForm()}
              className="h-9 px-3.5 rounded-full bg-[#10B981] text-white text-xs font-semibold flex items-center gap-1 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          }
        />

        <div className="glass-card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Net Worth ({activeAccounts.length} accounts)
          </p>
          <p className="text-3xl font-bold font-mono tabular-nums text-ink mt-1">
            {hideBalances ? `${currencySymbol} ••••••` : formatMoney(totalNetWorth, currency)}
          </p>
          <p className="text-xs text-ink-secondary mt-1">
            Opening balance + income - expense ± transfers
          </p>
        </div>

        <div className="space-y-2.5">
          {activeAccounts.map((acc) => {
            const liveBal = accountBalances[acc.id] ?? acc.openingBalance;
            return (
              <div key={acc.id} className="glass-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <AccountIcon icon={acc.icon} color={acc.color} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-ink truncate">{acc.name}</p>
                        {acc.isDefault && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#10B981]/14 text-[#10B981]">
                            Default
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted">
                        {ACCOUNT_TYPE_META[acc.type].label}
                        {acc.last4 ? ` · •••• ${acc.last4}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-bold font-mono tabular-nums text-ink">
                      {hideBalances ? '••••' : formatMoney(liveBal, currency)}
                    </p>
                    <p className="text-[10px] text-ink-muted">
                      Open: {formatMoney(acc.openingBalance, currency)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--sw-glass-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      setStmtAccountId(acc.id);
                      onSelectSection('bank_statement');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[var(--sw-field)] text-xs font-semibold text-[#0A84FF]"
                  >
                    Statement
                  </button>
                  <button
                    type="button"
                    onClick={() => openAccountForm(acc)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--sw-field)] text-xs font-semibold text-ink-secondary flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3" />
                    Edit
                  </button>
                  {activeAccounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        haptic('warning');
                        setDeletingAcc(acc);
                        setMigrateTargetId(activeAccounts.find((a) => a.id !== acc.id)?.id ?? '');
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-[#FF453A]/12 text-xs font-semibold text-[#FF453A]"
                      aria-label={`Delete ${acc.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Add/Edit Account Sheet */}
        <BottomSheet
          open={accSheetOpen}
          onClose={() => setAccSheetOpen(false)}
          title={editingAcc ? 'Edit Account' : 'Add Manual Account'}
          subtitle="Track bank, cash, UPI, savings, or card manually"
        >
          <form onSubmit={handleSaveAccount} className="space-y-4">
            {!editingAcc && (
              <div className="flex flex-wrap gap-1.5">
                {ACCOUNT_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setAccType(p.type);
                      setAccName(p.name);
                      setAccColor(p.color);
                      setAccIcon(p.icon);
                    }}
                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--sw-field)] border border-[var(--sw-glass-border)] text-ink-secondary"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-5 gap-1.5">
              {ACCOUNT_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setAccType(t);
                    setAccIcon(ACCOUNT_TYPE_META[t].defaultIcon);
                    setAccColor(ACCOUNT_TYPE_META[t].defaultColor);
                  }}
                  className={`py-2 rounded-xl text-[11px] font-semibold border ${
                    accType === t
                      ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                      : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                  }`}
                >
                  {ACCOUNT_TYPE_META[t].shortLabel}
                </button>
              ))}
            </div>

            <input
              type="text"
              required
              placeholder="Account Name (e.g. HDFC Salary)"
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm text-ink"
            />

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="text-[11px] font-semibold text-ink-muted block mb-1">
                  Opening Balance ({currencySymbol})
                </label>
                <input
                  type="number"
                  step="any"
                  value={accOpening}
                  onChange={(e) => setAccOpening(e.target.value)}
                  className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm font-mono font-bold text-ink"
                />
              </div>
              {ACCOUNT_TYPE_META[accType].supportsLast4 && (
                <div>
                  <label className="text-[11px] font-semibold text-ink-muted block mb-1">
                    Last 4
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="4821"
                    value={accLast4}
                    onChange={(e) => setAccLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="glass-input w-full h-11 px-3 rounded-2xl text-sm font-mono text-center text-ink"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              {ACCOUNT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setAccColor(hex)}
                  className={`w-7 h-7 rounded-full shrink-0 ${accColor === hex ? 'ring-2 ring-[#10B981] ring-offset-2' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              {ACCOUNT_ICONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  onClick={() => setAccIcon(ic)}
                  className={`p-1 rounded-xl border ${accIcon === ic ? 'border-[#10B981]' : 'border-transparent opacity-60'}`}
                >
                  <AccountIcon icon={ic} color={accColor} size="sm" />
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-ink">
              <input
                type="checkbox"
                checked={accDefault}
                onChange={(e) => setAccDefault(e.target.checked)}
                className="accent-[#10B981] w-4 h-4"
              />
              Set as default account for quick entry
            </label>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-2xl bg-[#10B981] text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>{editingAcc ? 'Update Account' : 'Create Account'}</span>
            </button>
          </form>
        </BottomSheet>

        {/* Safe Account Delete Sheet */}
        <BottomSheet
          open={Boolean(deletingAcc)}
          onClose={() => setDeletingAcc(null)}
          title={`Delete ${deletingAcc?.name ?? 'Account'}?`}
          subtitle="Choose what happens to transactions linked to this account"
        >
          {deletingAcc && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-[var(--sw-field)] space-y-2.5">
                <p className="text-xs font-semibold text-ink">
                  Option 1: Move existing transactions to another account
                </p>
                <select
                  value={migrateTargetId}
                  onChange={(e) => setMigrateTargetId(e.target.value)}
                  className="glass-input w-full h-10 px-3 rounded-xl text-xs font-semibold text-ink"
                >
                  {activeAccounts
                    .filter((a) => a.id !== deletingAcc.id)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={busy || !migrateTargetId}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await deleteAccountSafely(deletingAcc.id, {
                        mode: 'migrate',
                        targetAccountId: migrateTargetId,
                      });
                      haptic('success');
                      setDeletingAcc(null);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full h-10 rounded-xl bg-[#0A84FF] text-white text-xs font-semibold"
                >
                  Move Transactions &amp; Delete Account
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await deleteAccountSafely(deletingAcc.id, { mode: 'delete_all' });
                    haptic('warning');
                    setDeletingAcc(null);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full h-11 rounded-2xl bg-[#FF453A]/14 text-[#FF453A] text-xs font-semibold"
              >
                Option 2: Delete Account &amp; All Its Transactions
              </button>
            </div>
          )}
        </BottomSheet>
      </div>
    );
  }

  // ================= 2. BANK STATEMENT =================
  if (activeSection === 'bank_statement') {
    const selectedAcc = accountsById[activeStmtAccId];
    const currentBal = selectedAcc ? accountBalances[selectedAcc.id] ?? selectedAcc.openingBalance : 0;

    return (
      <div className="space-y-4">
        <SubHeader
          title="Bank Statement"
          subtitle="Account-wise income, expense & ledger"
          action={
            <button
              type="button"
              disabled={stmtTransactions.length === 0}
              onClick={() =>
                exportTransactionsToCsv(
                  stmtTransactions,
                  accountsById,
                  `${(selectedAcc?.name || 'account').replace(/\s+/g, '-').toLowerCase()}-statement.csv`,
                )
              }
              className="h-9 px-3 rounded-full glass-card text-xs font-semibold text-ink flex items-center gap-1.5 disabled:opacity-45"
            >
              <Download className="w-3.5 h-3.5 text-[#10B981]" />
              <span>CSV</span>
            </button>
          }
        />

        {/* Account Tabs */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {activeAccounts.map((acc) => (
            <button
              key={acc.id}
              type="button"
              onClick={() => {
                haptic('selection');
                setStmtAccountId(acc.id);
              }}
              className={`shrink-0 px-3.5 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                activeStmtAccId === acc.id
                  ? 'bg-[#0A84FF]/14 border-[#0A84FF] text-[#0A84FF]'
                  : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
              }`}
            >
              <span>{acc.name}</span>
            </button>
          ))}
        </div>

        {/* Date Range Filter */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="glass-card p-3">
            <label className="text-[10px] font-semibold uppercase text-ink-muted block">From</label>
            <input
              type="date"
              value={stmtFrom}
              onChange={(e) => setStmtFrom(e.target.value)}
              className="bg-transparent text-xs font-mono font-semibold text-ink w-full mt-0.5 focus:outline-none"
            />
          </div>
          <div className="glass-card p-3">
            <label className="text-[10px] font-semibold uppercase text-ink-muted block">To</label>
            <input
              type="date"
              value={stmtTo}
              onChange={(e) => setStmtTo(e.target.value)}
              className="bg-transparent text-xs font-mono font-semibold text-ink w-full mt-0.5 focus:outline-none"
            />
          </div>
        </div>

        {/* Statement Summary Card */}
        <div className="glass-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted">Current Balance</span>
            <span className="text-lg font-bold font-mono tabular-nums text-ink">
              {hideBalances ? '••••' : formatMoney(currentBal, currency)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--sw-glass-border)]">
            <div>
              <p className="text-[11px] text-ink-muted">Total Credit (In)</p>
              <p className="text-sm font-bold font-mono text-[#10B981]">
                +{formatMoney(stmtTotals.inflow, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-ink-muted">Total Debit (Out)</p>
              <p className="text-sm font-bold font-mono text-[#FF453A]">
                -{formatMoney(stmtTotals.outflow, currency)}
              </p>
            </div>
          </div>
        </div>

        {/* Transactions */}
        {stmtTransactions.length === 0 ? (
          <div className="glass-card p-6 text-center text-xs text-ink-secondary">
            No transactions in this account for the selected date range.
          </div>
        ) : (
          <div className="space-y-2">
            {stmtTransactions.map((tx) => (
              <TransactionRow
                key={tx.id}
                tx={tx}
                account={accountsById[tx.accountId]}
                toAccount={tx.toAccountId ? accountsById[tx.toAccountId] : undefined}
                currency={currency}
                hideAmount={hideBalances}
                onClick={() => onEditTx(tx)}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // ================= 3. RECURRING SALARY & BILLS =================
  if (activeSection === 'recurring') {
    return (
      <div className="space-y-4">
        <SubHeader
          title="Recurring Salary & Rules"
          subtitle="Auto-credit salary or manual monthly confirm"
          action={
            <button
              type="button"
              onClick={() => {
                haptic('selection');
                setRecAccountId(defaultAccountId);
                setRecSheetOpen(true);
              }}
              className="h-9 px-3.5 rounded-full bg-[#10B981] text-white text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Rule</span>
            </button>
          }
        />

        {recurringRules.length === 0 ? (
          <div className="glass-card p-6 text-center space-y-2">
            <Repeat className="w-8 h-8 text-[#10B981] mx-auto" />
            <p className="text-sm font-bold text-ink">Set up your Monthly Salary</p>
            <p className="text-xs text-ink-secondary max-w-[32ch] mx-auto">
              Choose <strong>AUTO</strong> to credit your bank account automatically every month (with duplicate-free catch-up), or <strong>MANUAL</strong> to confirm the amount when due.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {recurringRules.map((rule) => (
              <div key={rule.id} className="glass-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-bold text-ink">{rule.title}</p>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          rule.mode === 'auto'
                            ? 'bg-[#10B981]/14 text-[#10B981]'
                            : 'bg-[#0A84FF]/14 text-[#0A84FF]'
                        }`}
                      >
                        {rule.mode}
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {accountsById[rule.accountId]?.name ?? 'Account'} · {rule.frequency} (Day{' '}
                      {rule.dayOfMonth})
                    </p>
                    {rule.lastGeneratedDate && (
                      <p className="text-[11px] text-ink-muted">
                        Last posted: {formatShortDate(rule.lastGeneratedDate)}
                      </p>
                    )}
                  </div>
                  <p
                    className={`text-base font-bold font-mono tabular-nums ${
                      rule.type === 'income' ? 'text-[#10B981]' : 'text-[#FF453A]'
                    }`}
                  >
                    {rule.type === 'income' ? '+' : '-'}
                    {formatMoney(rule.amount, currency)}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--sw-glass-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      setSalaryEditRule(rule);
                      setSalaryNewAmount(String(rule.amount));
                      setSalaryEffectiveDate(todayIso);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[var(--sw-field)] text-xs font-semibold text-ink-secondary"
                  >
                    Change Amount
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleRecurringRuleActive(rule)}
                    className="px-2.5 py-1.5 rounded-xl bg-[var(--sw-field)] text-xs font-semibold text-ink-secondary flex items-center gap-1"
                  >
                    {rule.isActive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    {rule.isActive ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteRecurringRule(rule.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#FF453A]/12 text-[#FF453A]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Add Recurring Rule Sheet */}
        <BottomSheet
          open={recSheetOpen}
          onClose={() => setRecSheetOpen(false)}
          title="Add Recurring Salary / Bill"
          subtitle="Runs catch-up automatically on app open without duplicates"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const amt = Number(recAmount);
              if (!recTitle.trim() || !amt || amt <= 0) return;
              setBusy(true);
              try {
                await addRecurringRule({
                  title: recTitle.trim(),
                  type: recType,
                  amount: amt,
                  sourceType: recType === 'income' ? recSource : '',
                  category: recCategory,
                  accountId: recAccountId,
                  frequency: recFreq,
                  dayOfMonth: Number(recDay) || 1,
                  mode: recMode,
                  startDate: recStart,
                });
                haptic('success');
                setRecSheetOpen(false);
                setRecAmount('');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-2 gap-2">
              {(['income', 'expense'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setRecType(t);
                    setRecTitle(t === 'income' ? 'Monthly Salary' : 'Monthly Rent');
                    setRecCategory(t === 'income' ? 'Salary' : 'Rent');
                  }}
                  className={`h-10 rounded-xl text-xs font-semibold capitalize border ${
                    recType === t
                      ? 'bg-[#10B981]/14 border-[#10B981] text-[#10B981]'
                      : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                  }`}
                >
                  Recurring {t}
                </button>
              ))}
            </div>

            <input
              type="text"
              required
              placeholder="Title (e.g. Monthly Salary)"
              value={recTitle}
              onChange={(e) => setRecTitle(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm text-ink"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="number"
                required
                placeholder={`Amount (${currencySymbol})`}
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm font-mono font-bold text-ink"
              />
              <select
                value={recAccountId}
                onChange={(e) => setRecAccountId(e.target.value)}
                className="glass-input w-full h-11 px-3 rounded-2xl text-xs font-semibold text-ink"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            {recType === 'income' && (
              <div className="flex flex-wrap gap-1.5">
                {INCOME_SOURCE_TYPES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setRecSource(s);
                      setRecCategory(
                        INCOME_CATEGORIES.find((c) => c.id.toLowerCase().includes(s))?.id ?? 'Salary',
                      );
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize border ${
                      recSource === s
                        ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                        : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <select
                value={recFreq}
                onChange={(e) => setRecFreq(e.target.value as RecurringFrequency)}
                className="glass-input h-10 px-2.5 rounded-xl text-xs font-semibold text-ink"
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
              </select>

              <input
                type="number"
                min={1}
                max={31}
                value={recDay}
                onChange={(e) => setRecDay(e.target.value)}
                placeholder="Day"
                className="glass-input h-10 px-3 rounded-xl text-xs font-mono text-ink"
              />

              <input
                type="date"
                value={recStart}
                onChange={(e) => setRecStart(e.target.value)}
                className="glass-input h-10 px-2 rounded-xl text-[11px] font-mono text-ink"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRecMode('auto')}
                className={`p-3 rounded-2xl border text-left ${
                  recMode === 'auto'
                    ? 'bg-[#10B981]/14 border-[#10B981]'
                    : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)]'
                }`}
              >
                <p className="text-xs font-bold text-ink">AUTO</p>
                <p className="text-[11px] text-ink-muted">Posts automatically on due date</p>
              </button>
              <button
                type="button"
                onClick={() => setRecMode('manual')}
                className={`p-3 rounded-2xl border text-left ${
                  recMode === 'manual'
                    ? 'bg-[#0A84FF]/14 border-[#0A84FF]'
                    : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)]'
                }`}
              >
                <p className="text-xs font-bold text-ink">MANUAL</p>
                <p className="text-[11px] text-ink-muted">Reminds you to confirm amount</p>
              </button>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-2xl bg-[#10B981] text-white font-semibold text-sm"
            >
              {busy ? 'Saving...' : 'Save Recurring Rule'}
            </button>
          </form>
        </BottomSheet>

        {/* Salary Change Effective Date Sheet */}
        <BottomSheet
          open={Boolean(salaryEditRule)}
          onClose={() => setSalaryEditRule(null)}
          title="Update Recurring Amount"
          subtitle="New amount applies from your chosen effective date only"
        >
          {salaryEditRule && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const amt = Number(salaryNewAmount);
                if (!amt || amt <= 0) return;
                setBusy(true);
                try {
                  await updateRecurringRuleAmount(salaryEditRule, amt, salaryEffectiveDate);
                  haptic('success');
                  setSalaryEditRule(null);
                } finally {
                  setBusy(false);
                }
              }}
              className="space-y-4"
            >
              <input
                type="number"
                required
                value={salaryNewAmount}
                onChange={(e) => setSalaryNewAmount(e.target.value)}
                className="glass-input w-full h-11 px-3.5 rounded-2xl text-base font-mono font-bold text-ink"
              />
              <div>
                <label className="text-xs font-semibold text-ink-secondary block mb-1">
                  Effective From Date
                </label>
                <input
                  type="date"
                  value={salaryEffectiveDate}
                  onChange={(e) => setSalaryEffectiveDate(e.target.value)}
                  className="glass-input w-full h-11 px-3.5 rounded-2xl text-xs font-mono text-ink"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-2xl bg-[#10B981] text-white text-sm font-semibold"
              >
                Apply New Amount
              </button>
            </form>
          )}
        </BottomSheet>
      </div>
    );
  }

  // ================= 4. SAVINGS GOALS =================
  if (activeSection === 'goals') {
    return (
      <div className="space-y-4">
        <SubHeader
          title="Savings Goals"
          subtitle="Track milestones & grow your savings"
          action={
            <button
              type="button"
              onClick={() => setGoalSheetOpen(true)}
              className="h-9 px-3.5 rounded-full bg-[#10B981] text-white text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Goal</span>
            </button>
          }
        />

        {goals.length === 0 ? (
          <div className="glass-card p-6 text-center space-y-2">
            <Target className="w-8 h-8 text-[#EC4899] mx-auto" />
            <p className="text-sm font-bold text-ink">No savings goals yet</p>
            <p className="text-xs text-ink-secondary">
              Create goals for an emergency fund, laptop, trip, or bike.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {goals.map((g) => {
              const pct = Math.min(100, Math.round((g.savedAmount / Math.max(1, g.targetAmount)) * 100));
              return (
                <div key={g.id} className="glass-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-ink">{g.name}</p>
                      <p className="text-xs text-ink-muted">
                        {formatMoney(g.savedAmount, currency)} of {formatMoney(g.targetAmount, currency)}
                        {g.targetDate ? ` · Target ${formatShortDate(g.targetDate)}` : ''}
                      </p>
                    </div>
                    <span className="text-sm font-bold font-mono" style={{ color: g.color }}>
                      {pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--sw-field)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: g.color }}
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setContributingGoal(g);
                        setContribAmount('');
                        setContribAccountId(defaultAccountId);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#10B981]/14 text-[#10B981] text-xs font-semibold"
                    >
                      + Add Money
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSavingsGoal(g.id)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#FF453A]/12 text-[#FF453A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <BottomSheet open={goalSheetOpen} onClose={() => setGoalSheetOpen(false)} title="Create Savings Goal">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!goalName.trim() || !Number(goalTarget)) return;
              setBusy(true);
              try {
                await addSavingsGoal({
                  name: goalName.trim(),
                  targetAmount: Number(goalTarget),
                  savedAmount: Number(goalSaved) || 0,
                  targetDate: goalDate,
                  color: goalColor,
                });
                haptic('success');
                setGoalSheetOpen(false);
                setGoalName('');
                setGoalTarget('');
                setGoalSaved('0');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3.5"
          >
            <input
              type="text"
              required
              placeholder="Goal Name (e.g. Emergency Fund)"
              value={goalName}
              onChange={(e) => setGoalName(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm text-ink"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="number"
                required
                placeholder={`Target (${currencySymbol})`}
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                className="glass-input h-11 px-3.5 rounded-2xl text-sm font-mono font-bold text-ink"
              />
              <input
                type="number"
                placeholder="Already Saved"
                value={goalSaved}
                onChange={(e) => setGoalSaved(e.target.value)}
                className="glass-input h-11 px-3.5 rounded-2xl text-sm font-mono text-ink"
              />
            </div>
            <input
              type="date"
              value={goalDate}
              onChange={(e) => setGoalDate(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-xs font-mono text-ink"
            />
            <div className="flex gap-2">
              {['#10B981', '#0A84FF', '#EC4899', '#FF9F0A', '#7C3AED'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setGoalColor(c)}
                  className={`w-7 h-7 rounded-full ${goalColor === c ? 'ring-2 ring-offset-2 ring-[#10B981]' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <button type="submit" disabled={busy} className="w-full h-12 rounded-2xl bg-[#10B981] text-white text-sm font-semibold">
              Save Goal
            </button>
          </form>
        </BottomSheet>

        <BottomSheet
          open={Boolean(contributingGoal)}
          onClose={() => setContributingGoal(null)}
          title={`Add to ${contributingGoal?.name ?? 'Goal'}`}
        >
          {contributingGoal && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const amt = Number(contribAmount);
                if (!amt || amt <= 0) return;
                setBusy(true);
                try {
                  await contributeToGoal(contributingGoal, amt, contribAccountId || undefined);
                  haptic('success');
                  setContributingGoal(null);
                } finally {
                  setBusy(false);
                }
              }}
              className="space-y-3.5"
            >
              <input
                type="number"
                required
                placeholder={`Amount (${currencySymbol})`}
                value={contribAmount}
                onChange={(e) => setContribAmount(e.target.value)}
                className="glass-input w-full h-11 px-3.5 rounded-2xl text-base font-mono font-bold text-ink"
              />
              <select
                value={contribAccountId}
                onChange={(e) => setContribAccountId(e.target.value)}
                className="glass-input w-full h-11 px-3 rounded-2xl text-xs font-semibold text-ink"
              >
                <option value="">Don&apos;t deduct from account</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Deduct from {a.name}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={busy} className="w-full h-11 rounded-2xl bg-[#10B981] text-white text-sm font-semibold">
                Add Savings
              </button>
            </form>
          )}
        </BottomSheet>
      </div>
    );
  }

  // ================= 5. IMPORTANT PAYMENTS (EMI, CARD, FEES) =================
  if (activeSection === 'payments') {
    return (
      <div className="space-y-4">
        <SubHeader
          title="Important Payments"
          subtitle="EMI, Credit Card bills, Fees & Rent"
          action={
            <button
              type="button"
              onClick={() => {
                setPayAccountId(defaultAccountId);
                setPaySheetOpen(true);
              }}
              className="h-9 px-3.5 rounded-full bg-[#10B981] text-white text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Bill</span>
            </button>
          }
        />

        {payments.length === 0 ? (
          <div className="glass-card p-6 text-center space-y-2">
            <CalendarClock className="w-8 h-8 text-[#6366F1] mx-auto" />
            <p className="text-sm font-bold text-ink">No upcoming bills added</p>
            <p className="text-xs text-ink-secondary">
              Add EMIs, credit card due dates, or tuition fees — bills due within 30 days show on Home.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {payments.map((p) => (
              <div key={p.id} className="glass-card p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className={`text-sm font-bold truncate ${p.isPaid ? 'line-through text-ink-muted' : 'text-ink'}`}>
                      {p.title}
                    </p>
                    {p.isRecurring && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#0A84FF]/14 text-[#0A84FF]">
                        {p.frequency}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted">
                    {PAYMENT_CATEGORY_LABELS[p.category]} · Due {formatShortDate(p.dueDate)}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-bold font-mono tabular-nums text-ink">
                    {formatMoney(p.amount, currency)}
                  </span>
                  {!p.isPaid && (
                    <button
                      type="button"
                      onClick={() => void markPaymentPaid(p, p.accountId || defaultAccountId)}
                      className="px-3 py-1.5 rounded-full bg-[#10B981] text-white text-xs font-semibold"
                    >
                      Mark Paid
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteImportantPayment(p.id)}
                    className="p-1.5 rounded-xl bg-[#FF453A]/12 text-[#FF453A]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <BottomSheet open={paySheetOpen} onClose={() => setPaySheetOpen(false)} title="Add Important Payment">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!payTitle.trim() || !Number(payAmount)) return;
              setBusy(true);
              try {
                await addImportantPayment({
                  title: payTitle.trim(),
                  category: payCategory,
                  amount: Number(payAmount),
                  dueDate: payDueDate,
                  accountId: payAccountId,
                  isRecurring: payRecurring,
                  frequency: payRecurring ? payFreq : 'once',
                  note: payNote.trim(),
                });
                haptic('success');
                setPaySheetOpen(false);
                setPayTitle('');
                setPayAmount('');
                setPayNote('');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3.5"
          >
            <input
              type="text"
              required
              placeholder="Title (e.g. HDFC Credit Card, Bike EMI)"
              value={payTitle}
              onChange={(e) => setPayTitle(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm text-ink"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={payCategory}
                onChange={(e) => setPayCategory(e.target.value as PaymentCategory)}
                className="glass-input h-11 px-3 rounded-2xl text-xs font-semibold text-ink"
              >
                {PAYMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {PAYMENT_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                placeholder={`Amount (${currencySymbol})`}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="glass-input h-11 px-3.5 rounded-2xl text-sm font-mono font-bold text-ink"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                value={payDueDate}
                onChange={(e) => setPayDueDate(e.target.value)}
                className="glass-input h-11 px-3 rounded-2xl text-xs font-mono text-ink"
              />
              <select
                value={payAccountId}
                onChange={(e) => setPayAccountId(e.target.value)}
                className="glass-input h-11 px-3 rounded-2xl text-xs font-semibold text-ink"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={payRecurring}
                  onChange={(e) => setPayRecurring(e.target.checked)}
                  className="accent-[#10B981]"
                />
                Recurring bill
              </label>
              {payRecurring && (
                <select
                  value={payFreq}
                  onChange={(e) => setPayFreq(e.target.value as PaymentFrequency)}
                  className="glass-input h-9 px-3 rounded-xl text-xs font-semibold text-ink"
                >
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              )}
            </div>
            <button type="submit" disabled={busy} className="w-full h-12 rounded-2xl bg-[#10B981] text-white text-sm font-semibold">
              Save Payment Reminder
            </button>
          </form>
        </BottomSheet>
      </div>
    );
  }

  // ================= 6. BUDGET (MONTHLY + CATEGORY LIMITS WITH 80%/100% ALERTS) =================
  if (activeSection === 'budget') {
    return (
      <div className="space-y-4">
        <SubHeader
          title="Budget Limits"
          subtitle="Monthly target & category limits (80% / 100% alerts)"
          action={
            <button
              type="button"
              onClick={() => setCatBudgetSheetOpen(true)}
              className="h-9 px-3.5 rounded-full bg-[#10B981] text-white text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Category</span>
            </button>
          }
        />

        {/* Overall Monthly Budget Card (feeds Home screen!) */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await setMonthlyBudgetLimit(Number(monthlyInput) || 0);
              haptic('success');
            } finally {
              setBusy(false);
            }
          }}
          className="glass-card p-4 space-y-3"
        >
          <p className="text-xs font-bold text-ink">Overall Monthly Spending Goal</p>
          <div className="flex items-center gap-2">
            <input
              type="number"
              placeholder={`e.g. 25000 (${currencySymbol})`}
              value={monthlyInput}
              onChange={(e) => setMonthlyInput(e.target.value)}
              className="glass-input w-[184.6px] h-11 px-3.5 rounded-2xl text-base font-mono font-bold text-ink"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-11 px-4 rounded-2xl bg-[#10B981] text-white text-xs font-semibold"
            >
              Save
            </button>
          </div>
          <p className="text-[11px] text-ink-muted">
            Home&apos;s &ldquo;You Can Spend&rdquo; and progress ring update live from this limit.
          </p>
        </form>

        {/* Category Limits */}
        <div className="space-y-2.5">
          {budgets.length === 0 ? (
            <div className="glass-card p-6 text-center text-xs text-ink-secondary">
              No category budgets yet. Tap <strong>+ Category</strong> to limit Food, Shopping, Transport, etc.
            </div>
          ) : (
            budgets.map((b) => {
              const spent = monthSpentByCat[b.category] ?? 0;
              const pct = Math.round((spent / Math.max(1, b.limit)) * 100);
              const isOver = pct >= 100;
              const isWarn = !isOver && pct >= 80;
              const barColor = isOver ? '#FF453A' : isWarn ? '#FF9F0A' : '#10B981';

              return (
                <div key={b.id} className="glass-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-ink">{b.category}</p>
                        {(isWarn || isOver) && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: `${barColor}20`, color: barColor }}
                          >
                            <AlertTriangle className="w-3 h-3" />
                            {isOver ? '100% Exceeded' : '80%+ Warning'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted">
                        {formatMoney(spent, currency)} spent of {formatMoney(b.limit, currency)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteCategoryBudget(b.id)}
                      className="p-1.5 rounded-xl bg-[#FF453A]/12 text-[#FF453A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--sw-field)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.min(100, pct)}%`, backgroundColor: barColor }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        <BottomSheet open={catBudgetSheetOpen} onClose={() => setCatBudgetSheetOpen(false)} title="Set Category Limit">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const lim = Number(budgetLimitStr);
              if (!lim || lim <= 0) return;
              setBusy(true);
              try {
                await upsertCategoryBudget({ category: budgetCat, limit: lim });
                haptic('success');
                setCatBudgetSheetOpen(false);
                setBudgetLimitStr('');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-4"
          >
            <select
              value={budgetCat}
              onChange={(e) => setBudgetCat(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm font-semibold text-ink"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              required
              placeholder={`Monthly Limit (${currencySymbol})`}
              value={budgetLimitStr}
              onChange={(e) => setBudgetLimitStr(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-base font-mono font-bold text-ink"
            />
            <button type="submit" disabled={busy} className="w-full h-12 rounded-2xl bg-[#10B981] text-white text-sm font-semibold">
              Save Category Budget
            </button>
          </form>
        </BottomSheet>
      </div>
    );
  }

  // ================= 7. LEND / BORROW LEDGER =================
  return (
    <div className="space-y-4">
      <SubHeader
        title="Lend / Borrow"
        subtitle="Person-wise money lent & borrowed"
        action={
          <button
            type="button"
            onClick={() => {
              setLbAccountId(defaultAccountId);
              setLbSheetOpen(true);
            }}
            className="h-9 px-3.5 rounded-full bg-[#FF9F0A] text-slate-950 text-xs font-bold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-2.5">
        <div className="glass-card p-4">
          <p className="text-[11px] font-semibold text-ink-muted">You Will Receive (Lent)</p>
          <p className="text-lg font-bold font-mono tabular-nums text-[#10B981] mt-0.5">
            {formatMoney(openLendTotal, currency)}
          </p>
        </div>
        <div className="glass-card p-4">
          <p className="text-[11px] font-semibold text-ink-muted">You Owe (Borrowed)</p>
          <p className="text-lg font-bold font-mono tabular-nums text-[#FF9F0A] mt-0.5">
            {formatMoney(openBorrowTotal, currency)}
          </p>
        </div>
      </div>

      {lendBorrowEntries.length === 0 ? (
        <div className="glass-card p-6 text-center space-y-2">
          <Handshake className="w-8 h-8 text-[#FF9F0A] mx-auto" />
          <p className="text-sm font-bold text-ink">No lend/borrow records</p>
          <p className="text-xs text-ink-secondary">
            Track money given to or taken from friends &amp; settle with one tap.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {lendBorrowEntries.map((entry) => {
            const remaining = Math.max(0, entry.amount - entry.settledAmount);
            return (
              <div key={entry.id} className="glass-card p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-ink truncate">{entry.personName}</p>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        entry.status === 'settled'
                          ? 'bg-ink-muted/15 text-ink-muted'
                          : entry.direction === 'lent'
                            ? 'bg-[#10B981]/14 text-[#10B981]'
                            : 'bg-[#FF9F0A]/18 text-[#FF9F0A]'
                      }`}
                    >
                      {entry.status === 'settled' ? 'Settled' : entry.direction}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {formatShortDate(entry.date)}
                    {entry.note ? ` · ${entry.note}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <p className="text-sm font-bold font-mono tabular-nums text-ink">
                      {formatMoney(remaining > 0 ? remaining : entry.amount, currency)}
                    </p>
                    {entry.settledAmount > 0 && entry.status === 'open' && (
                      <p className="text-[10px] text-ink-muted">
                        Paid {formatMoney(entry.settledAmount, currency)}
                      </p>
                    )}
                  </div>
                  {entry.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettlingEntry(entry);
                        setSettleAmountStr(String(remaining));
                        setSettleAccountId(entry.accountId || defaultAccountId);
                      }}
                      className="px-3 py-1.5 rounded-full bg-[#10B981] text-white text-xs font-semibold"
                    >
                      Settle
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteLendBorrow(entry.id)}
                    className="p-1.5 rounded-xl bg-[#FF453A]/12 text-[#FF453A]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Lend / Borrow Sheet */}
      <BottomSheet open={lbSheetOpen} onClose={() => setLbSheetOpen(false)} title="Record Lend / Borrow">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!lbPerson.trim() || !Number(lbAmount)) return;
            setBusy(true);
            try {
              await addLendBorrow(
                {
                  personName: lbPerson.trim(),
                  direction: lbDir,
                  amount: Number(lbAmount),
                  accountId: lbAccountId,
                  date: lbDate,
                  dueDate: lbDue,
                  note: lbNote.trim(),
                },
                lbRecordTx,
              );
              haptic('success');
              setLbSheetOpen(false);
              setLbPerson('');
              setLbAmount('');
              setLbNote('');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setLbDir('lent')}
              className={`h-10 rounded-xl text-xs font-bold border ${
                lbDir === 'lent'
                  ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                  : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
              }`}
            >
              I Lent (Diya)
            </button>
            <button
              type="button"
              onClick={() => setLbDir('borrowed')}
              className={`h-10 rounded-xl text-xs font-bold border ${
                lbDir === 'borrowed'
                  ? 'bg-[#FF9F0A]/18 border-[#FF9F0A] text-[#FF9F0A]'
                  : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
              }`}
            >
              I Borrowed (Liya)
            </button>
          </div>
          <input
            type="text"
            required
            placeholder="Person Name (e.g. Rahul)"
            value={lbPerson}
            onChange={(e) => setLbPerson(e.target.value)}
            className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm text-ink"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="number"
              required
              placeholder={`Amount (${currencySymbol})`}
              value={lbAmount}
              onChange={(e) => setLbAmount(e.target.value)}
              className="glass-input h-11 px-3.5 rounded-2xl text-sm font-mono font-bold text-ink"
            />
            <input
              type="date"
              value={lbDate}
              onChange={(e) => setLbDate(e.target.value)}
              className="glass-input h-11 px-3 rounded-2xl text-xs font-mono text-ink"
            />
          </div>
          <select
            value={lbAccountId}
            onChange={(e) => setLbAccountId(e.target.value)}
            className="glass-input w-full h-11 px-3 rounded-2xl text-xs font-semibold text-ink"
          >
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Note (optional)"
            value={lbNote}
            onChange={(e) => setLbNote(e.target.value)}
            className="glass-input w-full h-10 px-3.5 rounded-2xl text-xs text-ink"
          />
          <label className="flex items-center gap-2 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              checked={lbRecordTx}
              onChange={(e) => setLbRecordTx(e.target.checked)}
              className="accent-[#10B981]"
            />
            Also update selected account balance
          </label>
          <button type="submit" disabled={busy} className="w-full h-12 rounded-2xl bg-[#FF9F0A] text-slate-950 font-bold text-sm">
            Save Entry
          </button>
        </form>
      </BottomSheet>

      {/* Settle Sheet */}
      <BottomSheet
        open={Boolean(settlingEntry)}
        onClose={() => setSettlingEntry(null)}
        title={`Settle with ${settlingEntry?.personName ?? ''}`}
      >
        {settlingEntry && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const amt = Number(settleAmountStr);
              if (!amt || amt <= 0) return;
              setBusy(true);
              try {
                await settleLendBorrow(settlingEntry, amt, settleAccountId || undefined);
                haptic('success');
                setSettlingEntry(null);
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3.5"
          >
            <input
              type="number"
              required
              value={settleAmountStr}
              onChange={(e) => setSettleAmountStr(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-base font-mono font-bold text-ink"
            />
            <select
              value={settleAccountId}
              onChange={(e) => setSettleAccountId(e.target.value)}
              className="glass-input w-full h-11 px-3 rounded-2xl text-xs font-semibold text-ink"
            >
              <option value="">Mark settled without account entry</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  Record in {a.name}
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy} className="w-full h-11 rounded-2xl bg-[#10B981] text-white font-semibold text-sm">
              Confirm Settlement
            </button>
          </form>
        )}
      </BottomSheet>
    </div>
  );
}
