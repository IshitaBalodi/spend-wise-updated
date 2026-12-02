import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { getCategoryColor, type TransactionType } from '../schemas/finance';
import { formatMoney } from '../utils/format';
import {
  exportTransactionsToCsv,
  formatMonthYear,
  getMonthKey,
  getTodayIso,
  shiftMonthKey,
} from '../utils/financeMath';
import { AccountIcon } from '../components/AccountIcon';
import { AiInsightsCard } from '../components/AiInsightsCard';
import { BottomSheet } from '../components/BottomSheet';
import { MonthlySpendingTrendsCard } from '../components/MonthlySpendingTrendsCard';

type DateRangeKey = 'this_month' | 'last_month' | 'last_3_months' | 'all';
type CsvTypeFilter = 'all' | TransactionType;

interface ReportsScreenProps {
  hideBalances: boolean;
}

export function ReportsScreen({ hideBalances }: ReportsScreenProps) {
  const { profile, accounts } = useAuth();
  const { transactions, accountsById, accountBalances, customCategories } = useFinance();
  const { haptic } = useTheme();

  const currency = profile?.currency ?? 'INR';
  const todayIso = getTodayIso();
  const thisMonth = getMonthKey(todayIso);
  const lastMonth = shiftMonthKey(thisMonth, -1);

  const [range, setRange] = useState<DateRangeKey>('this_month');

  // Dedicated Monthly CSV Export BottomSheet state
  const [csvSheetOpen, setCsvSheetOpen] = useState(false);
  const [exportMonth, setExportMonth] = useState<string>(thisMonth);
  const [exportTypeFilter, setExportTypeFilter] = useState<CsvTypeFilter>('all');
  const [exportAccountFilter, setExportAccountFilter] = useState<string>('all');
  const [includeSummary, setIncludeSummary] = useState<boolean>(true);
  const [exportFeedback, setExportFeedback] = useState<string>('');

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.isArchived), [accounts]);

  // Distinct months present in user's history (plus current & previous month) for quick selection
  const availableMonths = useMemo(() => {
    const set = new Set<string>([thisMonth, lastMonth]);
    for (const tx of transactions) {
      const mk = getMonthKey(tx.date);
      if (mk.length === 7) set.add(mk);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions, thisMonth, lastMonth]);

  const filteredTx = useMemo(() => {
    if (range === 'all') return transactions;
    if (range === 'this_month') {
      return transactions.filter((t) => getMonthKey(t.date) === thisMonth);
    }
    if (range === 'last_month') {
      return transactions.filter((t) => getMonthKey(t.date) === lastMonth);
    }
    const allowedMonths = new Set([
      thisMonth,
      lastMonth,
      shiftMonthKey(thisMonth, -2),
    ]);
    return transactions.filter((t) => allowedMonths.has(getMonthKey(t.date)));
  }, [transactions, range, thisMonth, lastMonth]);

  // Transactions matching the Monthly CSV Export sheet configuration
  const monthlyExportTx = useMemo(() => {
    return transactions.filter((tx) => {
      if (getMonthKey(tx.date) !== exportMonth) return false;
      if (exportTypeFilter !== 'all' && tx.type !== exportTypeFilter) return false;
      if (
        exportAccountFilter !== 'all' &&
        tx.accountId !== exportAccountFilter &&
        tx.toAccountId !== exportAccountFilter
      ) {
        return false;
      }
      return true;
    });
  }, [transactions, exportMonth, exportTypeFilter, exportAccountFilter]);

  const monthlyExportTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let transfers = 0;
    for (const tx of monthlyExportTx) {
      if (tx.type === 'income') income += tx.amount;
      else if (tx.type === 'expense') expense += tx.amount;
      else if (tx.type === 'transfer') transfers += tx.amount;
    }
    return {
      count: monthlyExportTx.length,
      income: Math.round(income * 100) / 100,
      expense: Math.round(expense * 100) / 100,
      transfers: Math.round(transfers * 100) / 100,
      net: Math.round((income - expense) * 100) / 100,
    };
  }, [monthlyExportTx]);

  const kpis = useMemo(() => {
    let income = 0;
    let expense = 0;
    const activeDays = new Set<string>();
    for (const tx of filteredTx) {
      if (tx.type === 'income') income += tx.amount;
      if (tx.type === 'expense') {
        expense += tx.amount;
        activeDays.add(tx.date);
      }
    }
    const dayDivisor =
      range === 'this_month'
        ? Math.max(1, new Date().getDate())
        : Math.max(1, activeDays.size);
    const dailyAvg = Math.round((expense / dayDivisor) * 100) / 100;

    // Month-over-month expense comparison
    const thisMonthExp = transactions
      .filter((t) => t.type === 'expense' && getMonthKey(t.date) === thisMonth)
      .reduce((s, t) => s + t.amount, 0);
    const lastMonthExp = transactions
      .filter((t) => t.type === 'expense' && getMonthKey(t.date) === lastMonth)
      .reduce((s, t) => s + t.amount, 0);
    const momDeltaPct =
      lastMonthExp > 0 ? Math.round(((thisMonthExp - lastMonthExp) / lastMonthExp) * 100) : null;

    return { income, expense, net: income - expense, dailyAvg, momDeltaPct };
  }, [filteredTx, transactions, range, thisMonth, lastMonth]);

  // Category Donut data
  const categoryBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tx of filteredTx) {
      if (tx.type !== 'expense') continue;
      map[tx.category] = (map[tx.category] ?? 0) + tx.amount;
    }
    const total = Object.values(map).reduce((a, b) => a + b, 0);
    return Object.entries(map)
      .map(([name, value]) => ({
        name,
        value: Math.round(value * 100) / 100,
        percent: total > 0 ? Math.round((value / total) * 100) : 0,
        color: getCategoryColor(name, customCategories),
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredTx, customCategories]);

  // Top merchants for AI Spending Coach
  const topMerchants = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    for (const tx of filteredTx) {
      if (tx.type !== 'expense') continue;
      const key = (tx.merchant || tx.category).trim();
      if (!key) continue;
      const existing = map.get(key) ?? { amount: 0, count: 0 };
      existing.amount += tx.amount;
      existing.count += 1;
      map.set(key, existing);
    }
    return Array.from(map.entries())
      .map(([name, stats]) => ({
        name,
        amount: Math.round(stats.amount * 100) / 100,
        count: stats.count,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);
  }, [filteredTx]);

  const activePeriodLabel = useMemo(() => {
    if (range === 'this_month') return formatMonthYear(thisMonth);
    if (range === 'last_month') return formatMonthYear(lastMonth);
    if (range === 'last_3_months') return 'Last 3 Months';
    return 'All Time';
  }, [range, thisMonth, lastMonth]);

  // 6-Month Bar Chart data
  const monthlyTrend = useMemo(() => {
    const months: string[] = [];
    for (let i = 5; i >= 0; i--) {
      months.push(shiftMonthKey(thisMonth, -i));
    }
    return months.map((mk) => {
      let inc = 0;
      let exp = 0;
      for (const tx of transactions) {
        if (getMonthKey(tx.date) !== mk) continue;
        if (tx.type === 'income') inc += tx.amount;
        if (tx.type === 'expense') exp += tx.amount;
      }
      const [y, m] = mk.split('-').map(Number);
      const label = new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(
        new Date(y, m - 1, 1),
      );
      return { month: label, Income: Math.round(inc), Expense: Math.round(exp) };
    });
  }, [transactions, thisMonth]);

  // Account-wise summary for filtered range
  const accountStats = useMemo(() => {
    return activeAccounts.map((acc) => {
      let inflow = 0;
      let outflow = 0;
      for (const tx of filteredTx) {
        if (tx.type === 'income' && tx.accountId === acc.id) inflow += tx.amount;
        if (tx.type === 'expense' && tx.accountId === acc.id) outflow += tx.amount;
      }
      return {
        account: acc,
        balance: accountBalances[acc.id] ?? acc.openingBalance,
        inflow,
        outflow,
      };
    });
  }, [activeAccounts, filteredTx, accountBalances]);

  const showExportToast = (message: string) => {
    setExportFeedback(message);
    window.setTimeout(() => {
      setExportFeedback((prev) => (prev === message ? '' : prev));
    }, 3200);
  };

  const openMonthlyCsvSheet = () => {
    haptic('selection');
    setExportMonth(range === 'last_month' ? lastMonth : thisMonth);
    setExportTypeFilter('all');
    setExportAccountFilter('all');
    setCsvSheetOpen(true);
  };

  const handleDownloadMonthlyCsv = () => {
    if (monthlyExportTx.length === 0) return;
    haptic('success');
    const monthLabel = formatMonthYear(exportMonth);
    const suffixParts = [exportMonth];
    if (exportTypeFilter !== 'all') suffixParts.push(exportTypeFilter);
    if (exportAccountFilter !== 'all') {
      const accSlug = (accountsById[exportAccountFilter]?.name ?? 'account')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      if (accSlug) suffixParts.push(accSlug);
    }
    const filename = `spendwise-${suffixParts.join('-')}.csv`;
    exportTransactionsToCsv(monthlyExportTx, accountsById, filename, {
      currency,
      periodLabel: monthLabel,
      includeSummary,
    });
    showExportToast(`Exported ${monthlyExportTx.length} entries (${monthLabel}) to CSV`);
    setCsvSheetOpen(false);
  };

  const handleQuickExportCurrentMonth = () => {
    const targetMonth = range === 'last_month' ? lastMonth : thisMonth;
    const monthTx = transactions.filter((tx) => getMonthKey(tx.date) === targetMonth);
    if (monthTx.length === 0) {
      openMonthlyCsvSheet();
      return;
    }
    haptic('success');
    const monthLabel = formatMonthYear(targetMonth);
    exportTransactionsToCsv(monthTx, accountsById, `spendwise-${targetMonth}.csv`, {
      currency,
      periodLabel: monthLabel,
      includeSummary: true,
    });
    showExportToast(`Downloaded ${monthLabel} statement (${monthTx.length} rows)`);
  };

  const handlePrintPdf = () => {
    haptic('medium');
    window.print();
  };

  const quickMonthKey = range === 'last_month' ? lastMonth : thisMonth;
  const quickMonthCount = useMemo(
    () => transactions.filter((t) => getMonthKey(t.date) === quickMonthKey).length,
    [transactions, quickMonthKey],
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className="space-y-4"
    >
      {/* Header + Export Buttons */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Reports</h2>
          <p className="text-xs text-ink-muted">Live analytics &amp; monthly CSV records</p>
        </div>

        <div className="flex items-center gap-1.5 print:hidden">
          <button
            type="button"
            onClick={openMonthlyCsvSheet}
            className="h-8.5 px-3 rounded-full glass-card text-[11px] font-semibold text-ink flex items-center gap-1.5 active:scale-95 transition"
          >
            <Download className="w-3.5 h-3.5 text-[#10B981]" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="h-8.5 px-3 rounded-full glass-card text-[11px] font-semibold text-ink flex items-center gap-1.5 active:scale-95 transition"
          >
            <FileText className="w-3.5 h-3.5 text-[#0A84FF]" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Export Success Confirmation Banner */}
      {exportFeedback && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-4 py-2.5 rounded-2xl bg-[#10B981]/14 border border-[#10B981]/30 flex items-center gap-2 text-xs font-semibold text-[#10B981]"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{exportFeedback}</span>
        </motion.div>
      )}

      {/* Date Range Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {[
          { id: 'this_month' as const, label: 'This Month' },
          { id: 'last_month' as const, label: 'Last Month' },
          { id: 'last_3_months' as const, label: 'Last 3 Months' },
          { id: 'all' as const, label: 'All Time' },
        ].map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => {
              haptic('selection');
              setRange(r.id);
            }}
            className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
              range === r.id
                ? 'bg-[#10B981] border-[#10B981] text-white'
                : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="glass-card p-4">
          <p className="text-[11px] font-semibold text-ink-muted">Income</p>
          <p className="text-lg font-bold font-mono tabular-nums text-[#10B981] mt-0.5">
            {hideBalances ? '••••' : formatMoney(kpis.income, currency)}
          </p>
        </div>
        <div className="glass-card p-4">
          <p className="text-[11px] font-semibold text-ink-muted">Expense</p>
          <p className="text-lg font-bold font-mono tabular-nums text-[#FF453A] mt-0.5">
            {hideBalances ? '••••' : formatMoney(kpis.expense, currency)}
          </p>
        </div>
        <div className="glass-card p-4">
          <p className="text-[11px] font-semibold text-ink-muted">Daily Avg Spend</p>
          <p className="text-base font-bold font-mono tabular-nums text-ink mt-0.5">
            {hideBalances ? '••••' : formatMoney(kpis.dailyAvg, currency)}
          </p>
        </div>
        <div className="glass-card p-4">
          <p className="text-[11px] font-semibold text-ink-muted">vs Last Month</p>
          <div className="flex items-center gap-1 mt-0.5">
            {kpis.momDeltaPct === null ? (
              <span className="text-sm font-semibold text-ink-muted">No prior month</span>
            ) : (
              <>
                {kpis.momDeltaPct > 0 ? (
                  <TrendingUp className="w-4 h-4 text-[#FF453A]" />
                ) : (
                  <TrendingDown className="w-4 h-4 text-[#10B981]" />
                )}
                <span
                  className={`text-base font-bold font-mono tabular-nums ${
                    kpis.momDeltaPct > 0 ? 'text-[#FF453A]' : 'text-[#10B981]'
                  }`}
                >
                  {kpis.momDeltaPct > 0 ? `+${kpis.momDeltaPct}%` : `${kpis.momDeltaPct}%`}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* AI Spending Coach */}
      <AiInsightsCard
        currency={currency}
        monthLabel={activePeriodLabel}
        totalIncome={kpis.income}
        totalExpense={kpis.expense}
        monthlyLimit={profile?.monthlyBudgetLimit ?? 0}
        topCategories={categoryBreakdown.slice(0, 8).map((c) => ({
          name: c.name,
          amount: c.value,
          percent: c.percent,
        }))}
        topMerchants={topMerchants}
        hasData={kpis.income > 0 || kpis.expense > 0}
      />

      {/* Category Donut Chart */}
      <section className="glass-card p-5 space-y-4">
        <h3 className="text-sm font-bold text-ink">Spending by Category</h3>
        {categoryBreakdown.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <BarChart3 className="w-8 h-8 text-ink-muted mx-auto" />
            <p className="text-xs text-ink-secondary">
              Add expenses in this date range to view category breakdown.
            </p>
          </div>
        ) : (
          <>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryBreakdown}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={84}
                    paddingAngle={3}
                  >
                    {categoryBreakdown.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} stroke="none" />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val) => formatMoney(Number(val ?? 0), currency)}
                    contentStyle={{
                      borderRadius: 14,
                      border: '1px solid var(--sw-glass-border)',
                      background: 'var(--sw-canvas-elevated)',
                      color: 'var(--sw-ink)',
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2">
              {categoryBreakdown.slice(0, 6).map((cat) => (
                <div key={cat.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-semibold text-ink">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      {cat.name}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-ink">
                      {hideBalances ? '••••' : formatMoney(cat.value, currency)}{' '}
                      <span className="text-ink-muted font-normal">({cat.percent}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--sw-field)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${cat.percent}%`, backgroundColor: cat.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Monthly Spending Trends (Categorized Expense Distribution Over Time) */}
      <MonthlySpendingTrendsCard
        transactions={transactions}
        thisMonth={thisMonth}
        currency={currency}
        hideBalances={hideBalances}
      />

      {/* Monthly Income vs Expense Bar Chart */}
      <section className="glass-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-ink">6-Month Income vs Expense</h3>
          <div className="flex items-center gap-3 text-[11px] font-semibold">
            <span className="flex items-center gap-1 text-[#10B981]">
              <span className="w-2 h-2 rounded-full bg-[#10B981]" />
              Income
            </span>
            <span className="flex items-center gap-1 text-[#FF453A]">
              <span className="w-2 h-2 rounded-full bg-[#FF453A]" />
              Expense
            </span>
          </div>
        </div>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyTrend} barGap={4}>
              <XAxis
                dataKey="month"
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'var(--sw-ink-muted)', fontSize: 11 }}
              />
              <YAxis hide />
              <Tooltip
                formatter={(val) => formatMoney(Number(val ?? 0), currency)}
                contentStyle={{
                  borderRadius: 14,
                  border: '1px solid var(--sw-glass-border)',
                  background: 'var(--sw-canvas-elevated)',
                  color: 'var(--sw-ink)',
                  fontSize: 12,
                }}
              />
              <Bar dataKey="Income" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={18} />
              <Bar dataKey="Expense" fill="#FF453A" radius={[6, 6, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Account-Wise Report */}
      <section className="glass-card p-5 space-y-3">
        <h3 className="text-sm font-bold text-ink">Account-Wise Breakdown</h3>
        <div className="space-y-2.5">
          {accountStats.map(({ account, balance, inflow, outflow }) => (
            <div
              key={account.id}
              className="p-3 rounded-2xl bg-[var(--sw-field)] flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <AccountIcon icon={account.icon} color={account.color} size="sm" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink truncate">{account.name}</p>
                  <p className="text-[11px] text-ink-muted">
                    +{formatMoney(inflow, currency)} · -{formatMoney(outflow, currency)}
                  </p>
                </div>
              </div>
              <p className="text-sm font-bold font-mono tabular-nums text-ink shrink-0">
                {hideBalances ? '••••' : formatMoney(balance, currency)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Monthly CSV Record-Keeping Card */}
      <section className="glass-card p-5 space-y-3.5 print:hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink">Monthly CSV Export</h3>
              <p className="text-xs text-ink-muted">
                Excel &amp; Google Sheets ready statements with summary totals
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={quickMonthCount === 0}
            onClick={handleQuickExportCurrentMonth}
            className="h-11 px-3.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md disabled:opacity-45 active:scale-[0.98] transition"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {formatMonthYear(quickMonthKey).split(' ')[0]} CSV ({quickMonthCount})
            </span>
          </button>

          <button
            type="button"
            onClick={openMonthlyCsvSheet}
            className="h-11 px-3.5 rounded-xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
          >
            <Calendar className="w-3.5 h-3.5 text-[#0A84FF] shrink-0" />
            <span>Pick Month &amp; Filter</span>
          </button>
        </div>
      </section>

      {/* Monthly CSV Export Bottom Sheet */}
      <BottomSheet
        open={csvSheetOpen}
        onClose={() => setCsvSheetOpen(false)}
        title="Export Monthly CSV"
        subtitle="Download clean spreadsheet records for any month"
      >
        <div className="space-y-4">
          {/* Month Navigator */}
          <div className="p-3 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => {
                  haptic('selection');
                  setExportMonth((m) => shiftMonthKey(m, -1));
                }}
                className="w-9 h-9 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] flex items-center justify-center text-ink active:scale-95 transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="text-center">
                <p className="text-sm font-bold text-ink">{formatMonthYear(exportMonth)}</p>
                <p className="text-[11px] font-mono text-ink-muted">{exportMonth}</p>
              </div>

              <button
                type="button"
                aria-label="Next month"
                disabled={exportMonth >= thisMonth}
                onClick={() => {
                  haptic('selection');
                  setExportMonth((m) => shiftMonthKey(m, 1));
                }}
                className="w-9 h-9 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] flex items-center justify-center text-ink disabled:opacity-35 active:scale-95 transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Month Chips from User History */}
            {availableMonths.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
                {availableMonths.slice(0, 8).map((mk) => (
                  <button
                    key={mk}
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      setExportMonth(mk);
                    }}
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                      exportMonth === mk
                        ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                        : 'bg-[var(--sw-canvas-elevated)] border-[var(--sw-glass-border)] text-ink-secondary'
                    }`}
                  >
                    {formatMonthYear(mk).replace(/\s20(\d{2})$/, " '$1")}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Type & Account Filters */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">Transaction Type</label>
              <select
                value={exportTypeFilter}
                onChange={(e) => {
                  haptic('selection');
                  setExportTypeFilter(e.target.value as CsvTypeFilter);
                }}
                className="glass-input w-full h-10 px-3 rounded-xl text-xs font-semibold text-ink"
              >
                <option value="all">All Types</option>
                <option value="expense">Expenses Only</option>
                <option value="income">Income Only</option>
                <option value="transfer">Transfers Only</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ink-muted">Account</label>
              <select
                value={exportAccountFilter}
                onChange={(e) => {
                  haptic('selection');
                  setExportAccountFilter(e.target.value);
                }}
                className="glass-input w-full h-10 px-3 rounded-xl text-xs font-semibold text-ink"
              >
                <option value="all">All Accounts</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Summary Footer Toggle */}
          <button
            type="button"
            onClick={() => {
              haptic('selection');
              setIncludeSummary((v) => !v);
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] transition"
          >
            <div className="text-left">
              <p className="text-xs font-semibold text-ink">Include Monthly Summary Rows</p>
              <p className="text-[11px] text-ink-muted">
                Appends Total Income, Expense &amp; Net Savings at the bottom
              </p>
            </div>
            <div
              className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                includeSummary ? 'bg-[#10B981]' : 'bg-ink-muted/30'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                  includeSummary ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </div>
          </button>

          {/* Live Preview of Selected Monthly Export */}
          <div className="p-3.5 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink-secondary">Rows ready to export</span>
              <span className="font-mono font-bold text-ink">
                {monthlyExportTotals.count}{' '}
                {monthlyExportTotals.count === 1 ? 'transaction' : 'transactions'}
              </span>
            </div>

            {monthlyExportTotals.count > 0 ? (
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--sw-glass-border)]">
                <div>
                  <p className="text-[10px] font-semibold text-ink-muted">Income</p>
                  <p className="text-xs font-mono font-bold text-[#10B981]">
                    {hideBalances ? '••••' : formatMoney(monthlyExportTotals.income, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-ink-muted">Expense</p>
                  <p className="text-xs font-mono font-bold text-[#FF453A]">
                    {hideBalances ? '••••' : formatMoney(monthlyExportTotals.expense, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-ink-muted">Net</p>
                  <p
                    className={`text-xs font-mono font-bold ${
                      monthlyExportTotals.net >= 0 ? 'text-[#10B981]' : 'text-[#FF453A]'
                    }`}
                  >
                    {hideBalances ? '••••' : formatMoney(monthlyExportTotals.net, currency)}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-ink-muted pt-1">
                No transactions found for {formatMonthYear(exportMonth)} with these filters. Try
                switching months above.
              </p>
            )}
          </div>

          {/* Download Action */}
          <button
            type="button"
            disabled={monthlyExportTotals.count === 0}
            onClick={handleDownloadMonthlyCsv}
            className="w-full h-12 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-45 active:scale-[0.99] transition"
          >
            <Download className="w-4 h-4" />
            <span>
              Download {formatMonthYear(exportMonth)} CSV ({monthlyExportTotals.count})
            </span>
          </button>
        </div>
      </BottomSheet>
    </motion.div>
  );
}
