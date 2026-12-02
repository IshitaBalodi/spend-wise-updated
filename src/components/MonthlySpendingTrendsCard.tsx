import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from 'recharts';
import { AreaChart as AreaChartIcon, BarChart2, Layers, TrendingDown, TrendingUp } from 'lucide-react';
import { getCategoryColor, type Transaction } from '../schemas/finance';
import type { CurrencyCode } from '../schemas/phase1';
import { formatMoney } from '../utils/format';
import { formatMonthYear, getMonthKey, shiftMonthKey } from '../utils/financeMath';
import { useTheme } from '../context/ThemeContext';
import { useFinance } from '../context/FinanceContext';

type TrendWindow = 6 | 12;
type ChartMode = 'area' | 'bar';

interface MonthlySpendingTrendsCardProps {
  transactions: Transaction[];
  thisMonth: string;
  currency: CurrencyCode;
  hideBalances: boolean;
}

interface TrendRow {
  monthKey: string;
  label: string;
  fullLabel: string;
  total: number;
  [category: string]: string | number;
}

const MAX_EXPLICIT_CATEGORIES = 5;
const OTHER_BUCKET_LABEL = 'Other Categories';

export function MonthlySpendingTrendsCard({
  transactions,
  thisMonth,
  currency,
  hideBalances,
}: MonthlySpendingTrendsCardProps) {
  const { haptic } = useTheme();
  const { customCategories } = useFinance();
  const [windowMonths, setWindowMonths] = useState<TrendWindow>(6);
  const [chartMode, setChartMode] = useState<ChartMode>('area');
  const [focusedCategory, setFocusedCategory] = useState<string | null>(null);

  const { rows, series, totalSpend, avgMonthlySpend, peakMonth, latestVsPrevPct } = useMemo(() => {
    const monthKeys: string[] = [];
    for (let i = windowMonths - 1; i >= 0; i--) {
      monthKeys.push(shiftMonthKey(thisMonth, -i));
    }
    const monthSet = new Set(monthKeys);

    // 1. Aggregate expense totals per category across the selected window
    const categoryTotals: Record<string, number> = {};
    const monthCategoryMap: Record<string, Record<string, number>> = {};
    for (const mk of monthKeys) {
      monthCategoryMap[mk] = {};
    }

    for (const tx of transactions) {
      if (tx.type !== 'expense') continue;
      const mk = getMonthKey(tx.date);
      if (!monthSet.has(mk)) continue;
      const cat = tx.category || 'Other';
      categoryTotals[cat] = (categoryTotals[cat] ?? 0) + tx.amount;
      monthCategoryMap[mk][cat] = (monthCategoryMap[mk][cat] ?? 0) + tx.amount;
    }

    const sortedCategories = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
    const topCategories = sortedCategories.slice(0, MAX_EXPLICIT_CATEGORIES).map(([name]) => name);
    const hasOverflow = sortedCategories.length > MAX_EXPLICIT_CATEGORIES;

    const topSet = new Set(topCategories);
    const seriesList = topCategories.map((name, idx) => ({
      key: name,
      color: getCategoryColor(name, customCategories),
      total: Math.round((categoryTotals[name] ?? 0) * 100) / 100,
      gradientId: `sw-trend-grad-${idx}`,
    }));

    if (hasOverflow) {
      const overflowTotal = sortedCategories
        .slice(MAX_EXPLICIT_CATEGORIES)
        .reduce((sum, [, val]) => sum + val, 0);
      seriesList.push({
        key: OTHER_BUCKET_LABEL,
        color: '#64748B',
        total: Math.round(overflowTotal * 100) / 100,
        gradientId: 'sw-trend-grad-other',
      });
    }

    // 2. Build month-by-month rows for Recharts
    const dataRows: TrendRow[] = monthKeys.map((mk) => {
      const [y, m] = mk.split('-').map(Number);
      const shortLabel = new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(
        new Date(y || 2026, (m || 1) - 1, 1),
      );

      const row: TrendRow = {
        monthKey: mk,
        label: shortLabel,
        fullLabel: formatMonthYear(mk),
        total: 0,
      };

      for (const s of seriesList) {
        row[s.key] = 0;
      }

      const rawMap = monthCategoryMap[mk];
      let monthTotal = 0;
      for (const [cat, amount] of Object.entries(rawMap)) {
        const rounded = Math.round(amount * 100) / 100;
        monthTotal += rounded;
        if (topSet.has(cat)) {
          row[cat] = Math.round((Number(row[cat] ?? 0) + rounded) * 100) / 100;
        } else if (hasOverflow) {
          row[OTHER_BUCKET_LABEL] =
            Math.round((Number(row[OTHER_BUCKET_LABEL] ?? 0) + rounded) * 100) / 100;
        }
      }

      row.total = Math.round(monthTotal * 100) / 100;
      return row;
    });

    const grandTotal = dataRows.reduce((s, r) => s + r.total, 0);
    const activeMonthsCount = Math.max(1, dataRows.filter((r) => r.total > 0).length);
    const avg = Math.round((grandTotal / activeMonthsCount) * 100) / 100;

    let peak: TrendRow | null = null;
    for (const r of dataRows) {
      if (r.total > 0 && (!peak || r.total > peak.total)) {
        peak = r;
      }
    }

    const latest = dataRows[dataRows.length - 1]?.total ?? 0;
    const prev = dataRows[dataRows.length - 2]?.total ?? 0;
    const deltaPct = prev > 0 ? Math.round(((latest - prev) / prev) * 100) : null;

    return {
      rows: dataRows,
      series: seriesList,
      totalSpend: Math.round(grandTotal * 100) / 100,
      avgMonthlySpend: avg,
      peakMonth: peak,
      latestVsPrevPct: deltaPct,
    };
  }, [transactions, thisMonth, windowMonths, customCategories]);

  // Reset focusedCategory cleanly if the category disappears when switching window
  const activeFocused =
    focusedCategory && series.some((s) => s.key === focusedCategory) ? focusedCategory : null;

  const visibleSeries = activeFocused
    ? series.filter((s) => s.key === activeFocused)
    : series;

  const renderTooltip = ({ active, payload }: TooltipContentProps) => {
    if (!active || !payload || payload.length === 0) return null;
    const row = payload[0]?.payload as TrendRow | undefined;
    if (!row) return null;

    const items = payload
      .filter((p) => Number(p.value ?? 0) > 0)
      .sort((a, b) => Number(b.value ?? 0) - Number(a.value ?? 0));

    const visibleTotal = items.reduce((s, item) => s + Number(item.value ?? 0), 0);

    return (
      <div className="rounded-2xl border border-[var(--sw-glass-border)] bg-[var(--sw-canvas-elevated)]/95 backdrop-blur-xl px-3.5 py-2.5 shadow-xl min-w-[175px] space-y-1.5">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--sw-glass-border)] pb-1.5">
          <span className="text-[11px] font-bold text-ink">{row.fullLabel}</span>
          <span className="text-xs font-mono font-bold tabular-nums text-[#FF453A]">
            {hideBalances ? '••••' : formatMoney(visibleTotal, currency)}
          </span>
        </div>

        {items.length === 0 ? (
          <p className="text-[11px] text-ink-muted">No expenses recorded</p>
        ) : (
          <div className="space-y-1">
            {items.map((item) => {
              const val = Number(item.value ?? 0);
              const pct = visibleTotal > 0 ? Math.round((val / visibleTotal) * 100) : 0;
              return (
                <div
                  key={String(item.dataKey)}
                  className="flex items-center justify-between gap-3 text-[11px]"
                >
                  <span className="flex items-center gap-1.5 text-ink-secondary truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">{String(item.name ?? item.dataKey)}</span>
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-ink shrink-0">
                    {hideBalances ? '••••' : formatMoney(val, currency)}{' '}
                    <span className="text-ink-muted font-normal">({pct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="glass-card p-5 space-y-4">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div>
          <h3 className="text-sm font-bold text-ink">Monthly Spending Trends</h3>
          <p className="text-[11px] text-ink-muted">
            Categorized expense distribution over time
          </p>
        </div>

        <div className="flex items-center gap-1.5 print:hidden">
          {/* 6M / 12M Segmented Control */}
          <div className="flex items-center p-0.5 rounded-xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
            {([6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  haptic('selection');
                  setWindowMonths(m);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                  windowMonths === m
                    ? 'bg-[#10B981] text-white shadow-sm'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {m}M
              </button>
            ))}
          </div>

          {/* Stacked Area / Stacked Bar Switcher */}
          <div className="flex items-center p-0.5 rounded-xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
            <button
              type="button"
              aria-label="Stacked area chart"
              onClick={() => {
                haptic('selection');
                setChartMode('area');
              }}
              className={`p-1.5 rounded-lg transition ${
                chartMode === 'area'
                  ? 'bg-[var(--sw-canvas-elevated)] text-[#10B981] shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <AreaChartIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Stacked bar chart"
              onClick={() => {
                haptic('selection');
                setChartMode('bar');
              }}
              className={`p-1.5 rounded-lg transition ${
                chartMode === 'bar'
                  ? 'bg-[var(--sw-canvas-elevated)] text-[#10B981] shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {totalSpend <= 0 ? (
        <div className="py-7 text-center space-y-2">
          <Layers className="w-8 h-8 text-ink-muted mx-auto" />
          <p className="text-xs text-ink-secondary">
            Add expenses across months to visualize categorized spending trends over time.
          </p>
        </div>
      ) : (
        <>
          {/* Compact Insight Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-2xl bg-[var(--sw-field)]">
              <p className="text-[10px] font-semibold text-ink-muted">
                {windowMonths}M Total
              </p>
              <p className="text-xs font-mono font-bold tabular-nums text-ink mt-0.5 truncate">
                {hideBalances ? '••••' : formatMoney(totalSpend, currency, { compact: true })}
              </p>
            </div>

            <div className="p-2.5 rounded-2xl bg-[var(--sw-field)]">
              <p className="text-[10px] font-semibold text-ink-muted">Avg / Month</p>
              <p className="text-xs font-mono font-bold tabular-nums text-ink mt-0.5 truncate">
                {hideBalances ? '••••' : formatMoney(avgMonthlySpend, currency, { compact: true })}
              </p>
            </div>

            <div className="p-2.5 rounded-2xl bg-[var(--sw-field)]">
              <p className="text-[10px] font-semibold text-ink-muted">Peak Month</p>
              <div className="flex items-center gap-1 mt-0.5">
                <p className="text-xs font-bold text-ink truncate">
                  {peakMonth ? peakMonth.label : '—'}
                </p>
                {latestVsPrevPct !== null && (
                  <span
                    className={`inline-flex items-center text-[10px] font-mono font-semibold ${
                      latestVsPrevPct > 0 ? 'text-[#FF453A]' : 'text-[#10B981]'
                    }`}
                  >
                    {latestVsPrevPct > 0 ? (
                      <TrendingUp className="w-3 h-3" />
                    ) : (
                      <TrendingDown className="w-3 h-3" />
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Stacked Recharts Visualization */}
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'area' ? (
                <AreaChart data={rows} margin={{ top: 8, right: 6, left: -16, bottom: 0 }}>
                  <defs>
                    {visibleSeries.map((s) => (
                      <linearGradient
                        key={s.gradientId}
                        id={s.gradientId}
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor={s.color} stopOpacity={0.55} />
                        <stop offset="95%" stopColor={s.color} stopOpacity={0.08} />
                      </linearGradient>
                    ))}
                  </defs>
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--sw-glass-border)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval={windowMonths === 12 ? 1 : 0}
                    tick={{ fill: 'var(--sw-ink-muted)', fontSize: 11 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={48}
                    tickFormatter={(v) =>
                      hideBalances ? '' : formatMoney(Number(v ?? 0), currency, { compact: true })
                    }
                    tick={{ fill: 'var(--sw-ink-muted)', fontSize: 10 }}
                  />
                  <Tooltip content={renderTooltip} />
                  {visibleSeries.map((s) => (
                    <Area
                      key={s.key}
                      type="monotone"
                      dataKey={s.key}
                      name={s.key}
                      stackId="expenses"
                      stroke={s.color}
                      strokeWidth={2}
                      fill={`url(#${s.gradientId})`}
                      activeDot={{ r: 4, strokeWidth: 0 }}
                    />
                  ))}
                </AreaChart>
              ) : (
                <BarChart data={rows} margin={{ top: 8, right: 6, left: -16, bottom: 0 }}>
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--sw-glass-border)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval={windowMonths === 12 ? 1 : 0}
                    tick={{ fill: 'var(--sw-ink-muted)', fontSize: 11 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={48}
                    tickFormatter={(v) =>
                      hideBalances ? '' : formatMoney(Number(v ?? 0), currency, { compact: true })
                    }
                    tick={{ fill: 'var(--sw-ink-muted)', fontSize: 10 }}
                  />
                  <Tooltip content={renderTooltip} />
                  {visibleSeries.map((s, idx) => {
                    const isTop = idx === visibleSeries.length - 1;
                    return (
                      <Bar
                        key={s.key}
                        dataKey={s.key}
                        name={s.key}
                        stackId="expenses"
                        fill={s.color}
                        radius={isTop ? [6, 6, 0, 0] : [0, 0, 0, 0]}
                        maxBarSize={windowMonths === 12 ? 16 : 26}
                      />
                    );
                  })}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          {/* Interactive Category Focus Legend */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-semibold text-ink-muted px-0.5">
              <span>Tap a category to isolate trend</span>
              {activeFocused && (
                <button
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setFocusedCategory(null);
                  }}
                  className="text-[#0A84FF] hover:underline"
                >
                  Show all
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {series.map((s) => {
                const isSelected = activeFocused === s.key;
                const dimmed = activeFocused !== null && !isSelected;
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      setFocusedCategory((prev) => (prev === s.key ? null : s.key));
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${
                      isSelected
                        ? 'bg-[var(--sw-canvas-elevated)] border-[#10B981] text-ink shadow-sm'
                        : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                    } ${dimmed ? 'opacity-45' : 'opacity-100'}`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span>{s.key}</span>
                    <span className="font-mono text-[10px] text-ink-muted">
                      {hideBalances ? '••' : formatMoney(s.total, currency, { compact: true })}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
