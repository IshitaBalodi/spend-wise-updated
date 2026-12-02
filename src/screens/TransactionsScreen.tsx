import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Hash,
  Inbox,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { extractTags, type Transaction, type TransactionType } from '../schemas/finance';
import { formatMoney } from '../utils/format';
import {
  addDaysIso,
  formatMonthYear,
  formatReadableDate,
  getMonthKey,
  getTodayIso,
  shiftMonthKey,
} from '../utils/financeMath';
import { TransactionRow } from '../components/TransactionRow';

type TxViewMode = 'daily' | 'monthly' | 'calendar';

interface TransactionsScreenProps {
  hideBalances: boolean;
  onOpenAddTx: () => void;
  onEditTx: (tx: Transaction) => void;
  onOpenScanner: () => void;
}

export function TransactionsScreen({
  hideBalances,
  onOpenAddTx,
  onEditTx,
  onOpenScanner,
}: TransactionsScreenProps) {
  const { profile, accounts } = useAuth();
  const { transactions, accountsById, allTags } = useFinance();
  const { haptic } = useTheme();

  const currency = profile?.currency ?? 'INR';
  const todayIso = getTodayIso();

  const [viewMode, setViewMode] = useState<TxViewMode>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedMonth, setSelectedMonth] = useState<string>(getMonthKey(todayIso));
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');

  // Filter base list by search, type, and account
  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (
        accountFilter !== 'all' &&
        tx.accountId !== accountFilter &&
        tx.toAccountId !== accountFilter
      ) {
        return false;
      }
      if (tagFilter !== 'all' && !extractTags(tx.note).includes(tagFilter)) {
        return false;
      }
      if (q) {
        const accName = accountsById[tx.accountId]?.name?.toLowerCase() ?? '';
        const haystack = `${tx.merchant} ${tx.category} ${tx.note} ${accName} ${tx.date}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, typeFilter, accountFilter, tagFilter, searchQuery, accountsById]);

  // View-scoped transactions
  const visibleTransactions = useMemo(() => {
    if (viewMode === 'daily' || viewMode === 'calendar') {
      return baseFiltered.filter((tx) => tx.date === selectedDate);
    }
    return baseFiltered.filter((tx) => getMonthKey(tx.date) === selectedMonth);
  }, [baseFiltered, viewMode, selectedDate, selectedMonth]);

  // Totals for current view
  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    const source =
      viewMode === 'monthly'
        ? baseFiltered.filter((t) => getMonthKey(t.date) === selectedMonth)
        : visibleTransactions;
    for (const tx of source) {
      if (tx.type === 'income') income += tx.amount;
      if (tx.type === 'expense') expense += tx.amount;
    }
    return { income, expense };
  }, [viewMode, baseFiltered, selectedMonth, visibleTransactions]);

  // Calendar grid for selectedMonth
  const calendarData = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const firstDay = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    const startWeekday = firstDay.getDay(); // 0=Sun

    const dayTotals: Record<string, { expense: number; income: number; count: number }> = {};
    for (const tx of baseFiltered) {
      if (getMonthKey(tx.date) !== selectedMonth) continue;
      if (!dayTotals[tx.date]) dayTotals[tx.date] = { expense: 0, income: 0, count: 0 };
      dayTotals[tx.date].count += 1;
      if (tx.type === 'expense') dayTotals[tx.date].expense += tx.amount;
      if (tx.type === 'income') dayTotals[tx.date].income += tx.amount;
    }

    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < startWeekday; i++) cells.push({ iso: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${selectedMonth}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, day: d });
    }
    return { cells, dayTotals };
  }, [selectedMonth, baseFiltered]);

  const handleStepDate = (delta: number) => {
    haptic('selection');
    if (viewMode === 'daily') {
      const next = addDaysIso(selectedDate, delta);
      setSelectedDate(next);
      setSelectedMonth(getMonthKey(next));
    } else {
      const nextMonth = shiftMonthKey(selectedMonth, delta);
      setSelectedMonth(nextMonth);
      if (viewMode === 'calendar') {
        setSelectedDate(`${nextMonth}-01`);
      }
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className="space-y-4"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Transactions</h2>
          <p className="text-xs text-ink-muted">Track every date, account &amp; receipt</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              haptic('selection');
              onOpenScanner();
            }}
            aria-label="Scan bill"
            className="w-9 h-9 rounded-full glass-card flex items-center justify-center text-[#0A84FF] active:scale-95 transition"
          >
            <Camera className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              haptic('medium');
              onOpenAddTx();
            }}
            className="h-9 px-3.5 rounded-full bg-[#10B981] text-white text-xs font-semibold flex items-center gap-1 shadow-md shadow-emerald-500/20 active:scale-95 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      </div>

      {/* Daily / Monthly / Calendar Segmented Tabs (Screenshot 3 style in macOS Glass) */}
      <div className="grid grid-cols-3 p-1 rounded-2xl glass-card">
        {(['daily', 'monthly', 'calendar'] as const).map((tab) => {
          const active = viewMode === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => {
                haptic('selection');
                setViewMode(tab);
              }}
              className={`h-9 rounded-xl text-xs font-semibold capitalize transition ${
                active
                  ? 'bg-[var(--sw-canvas-elevated)] text-[#10B981] shadow-sm border border-[var(--sw-glass-border)]'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {/* Date / Month Navigator */}
      <div className="flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={() => handleStepDate(-1)}
          aria-label="Previous"
          className="w-9 h-9 rounded-full glass-card flex items-center justify-center text-ink active:scale-95 transition"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="text-center">
          <p className="text-sm font-bold text-ink">
            {viewMode === 'daily' ? formatReadableDate(selectedDate) : formatMonthYear(selectedMonth)}
          </p>
          {((viewMode === 'daily' && selectedDate !== todayIso) ||
            (viewMode !== 'daily' && selectedMonth !== getMonthKey(todayIso))) && (
            <button
              type="button"
              onClick={() => {
                setSelectedDate(todayIso);
                setSelectedMonth(getMonthKey(todayIso));
              }}
              className="text-[11px] font-semibold text-[#10B981] hover:underline"
            >
              Jump to Today
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => handleStepDate(1)}
          aria-label="Next"
          className="w-9 h-9 rounded-full glass-card flex items-center justify-center text-ink active:scale-95 transition"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Calendar Interactive Grid (shows exact date-by-date activity) */}
      {viewMode === 'calendar' && (
        <div className="glass-card p-3.5 space-y-2.5">
          <div className="grid grid-cols-7 text-center text-[10px] font-bold uppercase tracking-wider text-ink-muted">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarData.cells.map((cell, idx) => {
              if (!cell.iso || !cell.day) {
                return <div key={`empty-${idx}`} className="h-12" />;
              }
              const stats = calendarData.dayTotals[cell.iso];
              const isSelected = selectedDate === cell.iso;
              const isToday = todayIso === cell.iso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setSelectedDate(cell.iso!);
                  }}
                  className={`h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 border transition ${
                    isSelected
                      ? 'bg-[#10B981] text-white border-[#10B981] shadow-sm'
                      : isToday
                        ? 'bg-[#10B981]/12 border-[#10B981]/40 text-ink'
                        : 'bg-[var(--sw-field)] border-transparent text-ink hover:border-[var(--sw-glass-border)]'
                  }`}
                >
                  <span className="text-xs font-bold leading-none">{cell.day}</span>
                  {stats && (
                    <div className="flex items-center gap-0.5 mt-0.5">
                      {stats.income > 0 && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelected ? 'bg-white' : 'bg-[#10B981]'
                          }`}
                        />
                      )}
                      {stats.expense > 0 && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelected ? 'bg-white/85' : 'bg-[#FF453A]'
                          }`}
                        />
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <p className="text-[11px] font-semibold text-ink-secondary text-center pt-1 border-t border-[var(--sw-glass-border)]">
            Showing entries for <span className="text-ink">{formatReadableDate(selectedDate)}</span>
          </p>
        </div>
      )}

      {/* Search + Filters */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search merchant, category, account, note..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="glass-input w-full h-10 pl-10 pr-9 rounded-2xl text-xs text-ink placeholder:text-ink-muted"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {(['all', 'expense', 'income', 'transfer'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                haptic('selection');
                setTypeFilter(t);
              }}
              className={`shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold capitalize border transition ${
                typeFilter === t
                  ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                  : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
              }`}
            >
              {t}
            </button>
          ))}

          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            aria-label="Filter by account"
            className="shrink-0 h-7 px-2.5 rounded-full text-[11px] font-semibold bg-[var(--sw-field)] border border-[var(--sw-glass-border)] text-ink-secondary"
          >
            <option value="all">All Accounts</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </select>
        </div>

        {/* #Tag Filter Pills */}
        {allTags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted pr-1">
              <Hash className="w-3 h-3 text-[#0A84FF]" />
              Tags
            </span>
            <button
              type="button"
              onClick={() => {
                haptic('selection');
                setTagFilter('all');
              }}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                tagFilter === 'all'
                  ? 'bg-[#0A84FF]/15 border-[#0A84FF] text-[#0A84FF]'
                  : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
              }`}
            >
              All
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  haptic('selection');
                  setTagFilter((prev) => (prev === tag ? 'all' : tag));
                }}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                  tagFilter === tag
                    ? 'bg-[#0A84FF]/16 border-[#0A84FF] text-[#0A84FF]'
                    : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="glass-card px-4 py-3">
          <p className="text-[11px] font-semibold text-ink-muted">Income</p>
          <p className="text-base font-bold font-mono tabular-nums text-[#10B981]">
            {hideBalances ? '••••' : formatMoney(totals.income, currency)}
          </p>
        </div>
        <div className="glass-card px-4 py-3">
          <p className="text-[11px] font-semibold text-ink-muted">Expense</p>
          <p className="text-base font-bold font-mono tabular-nums text-[#FF453A]">
            {hideBalances ? '••••' : formatMoney(totals.expense, currency)}
          </p>
        </div>
      </div>

      {/* Transaction List */}
      {visibleTransactions.length === 0 ? (
        <div className="glass-card p-8 text-center space-y-2.5">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--sw-field)] text-ink-muted flex items-center justify-center">
            <Inbox className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold text-ink">No transactions found</p>
          <p className="text-xs text-ink-secondary">
            Choose another date or tap <strong>Add</strong> to record an income or expense.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visibleTransactions.map((tx) => (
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
    </motion.div>
  );
}
