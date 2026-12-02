import type { Account } from '../schemas/phase1';
import type {
  ImportantPayment,
  PaymentFrequency,
  RecurringRule,
  Transaction,
} from '../schemas/finance';

export function formatIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayIso(): string {
  return formatIsoDate(new Date());
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + days);
  return formatIsoDate(dt);
}

export function getMonthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function formatReadableDate(iso: string): string {
  const dt = parseIsoDate(iso);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function formatShortDate(iso: string): string {
  const dt = parseIsoDate(iso);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

export function formatMonthYear(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, 1);
  return new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Pure account balance math:
 * Balance = openingBalance + income - expense + transfersIn - transfersOut
 */
export function computeAccountBalance(account: Account, transactions: Transaction[]): number {
  let bal = account.openingBalance;
  for (const tx of transactions) {
    if (tx.type === 'income' && tx.accountId === account.id) {
      bal += tx.amount;
    } else if (tx.type === 'expense' && tx.accountId === account.id) {
      bal -= tx.amount;
    } else if (tx.type === 'transfer') {
      if (tx.accountId === account.id) bal -= tx.amount;
      if (tx.toAccountId === account.id) bal += tx.amount;
    }
  }
  return Math.round(bal * 100) / 100;
}

export function computeAccountBalancesMap(
  accounts: Account[],
  transactions: Transaction[],
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const acc of accounts) {
    map[acc.id] = acc.openingBalance;
  }
  for (const tx of transactions) {
    if (tx.type === 'income' && tx.accountId in map) {
      map[tx.accountId] += tx.amount;
    } else if (tx.type === 'expense' && tx.accountId in map) {
      map[tx.accountId] -= tx.amount;
    } else if (tx.type === 'transfer') {
      if (tx.accountId in map) map[tx.accountId] -= tx.amount;
      if (tx.toAccountId && tx.toAccountId in map) map[tx.toAccountId] += tx.amount;
    }
  }
  for (const id of Object.keys(map)) {
    map[id] = Math.round(map[id] * 100) / 100;
  }
  return map;
}

export interface MonthlyBudgetSummary {
  spent: number;
  income: number;
  limit: number;
  remaining: number;
  percentUsed: number;
  status: 'no_goal' | 'on_track' | 'near_limit' | 'over_budget';
}

export function computeMonthlyBudgetSummary(
  transactions: Transaction[],
  monthKey: string,
  monthlyLimit: number,
): MonthlyBudgetSummary {
  let spent = 0;
  let income = 0;
  for (const tx of transactions) {
    if (getMonthKey(tx.date) !== monthKey) continue;
    if (tx.type === 'expense') spent += tx.amount;
    else if (tx.type === 'income') income += tx.amount;
  }
  spent = Math.round(spent * 100) / 100;
  income = Math.round(income * 100) / 100;

  if (!monthlyLimit || monthlyLimit <= 0) {
    return {
      spent,
      income,
      limit: 0,
      remaining: 0,
      percentUsed: 0,
      status: 'no_goal',
    };
  }

  const remaining = Math.round((monthlyLimit - spent) * 100) / 100;
  const percentUsed = Math.round((spent / monthlyLimit) * 100);
  const status =
    spent > monthlyLimit
      ? 'over_budget'
      : percentUsed >= 80
        ? 'near_limit'
        : 'on_track';

  return { spent, income, limit: monthlyLimit, remaining, percentUsed, status };
}

/**
 * Clamp a day-of-month (e.g. 31) safely to the last valid day of a given year/month.
 */
function clampedMonthlyDate(year: number, monthIndex0: number, dayOfMonth: number): string {
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, dayOfMonth), daysInMonth);
  return formatIsoDate(new Date(year, monthIndex0, safeDay));
}

/**
 * Pure, idempotent catch-up generator: returns all missed occurrence dates (YYYY-MM-DD)
 * strictly after rule.lastGeneratedDate (if set), on or after rule.startDate, and <= todayIso.
 * Caps at 24 occurrences per run for safety.
 */
export function getDueRecurringOccurrences(
  rule: RecurringRule,
  todayIso: string = getTodayIso(),
): string[] {
  if (!rule.isActive) return [];
  if (rule.startDate > todayIso) return [];

  const dates: string[] = [];
  const lastGen = rule.lastGeneratedDate || '';

  if (rule.frequency === 'monthly') {
    const startDt = parseIsoDate(rule.startDate);
    let y = startDt.getFullYear();
    let m = startDt.getMonth();

    for (let guard = 0; guard < 120; guard++) {
      const occ = clampedMonthlyDate(y, m, rule.dayOfMonth);
      if (occ > todayIso) break;
      if (occ >= rule.startDate && (!lastGen || occ > lastGen)) {
        dates.push(occ);
        if (dates.length >= 24) break;
      }
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
    }
  } else {
    // Weekly frequency starting from startDate every 7 days
    let cursor = rule.startDate;
    for (let guard = 0; guard < 260; guard++) {
      if (cursor > todayIso) break;
      if (!lastGen || cursor > lastGen) {
        dates.push(cursor);
        if (dates.length >= 24) break;
      }
      cursor = addDaysIso(cursor, 7);
    }
  }

  return dates;
}

export function advancePaymentDueDate(dueDateIso: string, frequency: PaymentFrequency): string {
  const dt = parseIsoDate(dueDateIso);
  if (frequency === 'monthly') {
    const targetMonth = dt.getMonth() + 1;
    return clampedMonthlyDate(dt.getFullYear() + Math.floor(targetMonth / 12), targetMonth % 12, dt.getDate());
  }
  if (frequency === 'yearly') {
    return clampedMonthlyDate(dt.getFullYear() + 1, dt.getMonth(), dt.getDate());
  }
  return dueDateIso;
}

export function getUpcomingPayments30Days(
  payments: ImportantPayment[],
  todayIso: string = getTodayIso(),
): ImportantPayment[] {
  const limitIso = addDaysIso(todayIso, 30);
  return payments
    .filter((p) => !p.isPaid && p.dueDate <= limitIso)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export interface CsvExportOptions {
  currency?: string;
  periodLabel?: string;
  includeSummary?: boolean;
}

function escapeCsvCell(value: string | number | null | undefined, isNumeric = false): string {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) on non-numeric text fields
  if (!isNumeric && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTransactionsCsv(
  transactions: Transaction[],
  accountsById: Record<string, Account>,
  options: CsvExportOptions = {},
): string {
  const { currency = 'INR', periodLabel = '', includeSummary = true } = options;

  // Sort chronologically (oldest -> newest) for clean bookkeeping statements
  const sorted = [...transactions].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    const tA = a.createdAt?.toMillis?.() ?? 0;
    const tB = b.createdAt?.toMillis?.() ?? 0;
    return tA - tB;
  });

  const headers = [
    'Date',
    'Type',
    'Category',
    'Source',
    'Merchant / Title',
    'Account',
    'To Account',
    'Currency',
    'Signed Amount',
    'Amount',
    'Entry Mode',
    'Note',
  ];

  let totalIncome = 0;
  let totalExpense = 0;
  let totalTransfers = 0;

  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(',')];

  for (const tx of sorted) {
    if (tx.type === 'income') totalIncome += tx.amount;
    else if (tx.type === 'expense') totalExpense += tx.amount;
    else if (tx.type === 'transfer') totalTransfers += tx.amount;

    const signedAmount =
      tx.type === 'expense'
        ? -Math.abs(tx.amount)
        : tx.type === 'income'
          ? Math.abs(tx.amount)
          : 0;

    const row = [
      escapeCsvCell(tx.date),
      escapeCsvCell(tx.type.charAt(0).toUpperCase() + tx.type.slice(1)),
      escapeCsvCell(tx.category),
      escapeCsvCell(tx.sourceType || ''),
      escapeCsvCell(tx.merchant || tx.category),
      escapeCsvCell(accountsById[tx.accountId]?.name ?? 'Account'),
      escapeCsvCell(tx.toAccountId ? accountsById[tx.toAccountId]?.name ?? '' : ''),
      escapeCsvCell(currency),
      escapeCsvCell(signedAmount.toFixed(2), true),
      escapeCsvCell(tx.amount.toFixed(2), true),
      escapeCsvCell(tx.isAuto ? 'Auto Recurring' : 'Manual'),
      escapeCsvCell(tx.note || ''),
    ];
    lines.push(row.join(','));
  }

  if (includeSummary) {
    const netSavings = Math.round((totalIncome - totalExpense) * 100) / 100;
    lines.push('');
    lines.push(
      [
        escapeCsvCell('SUMMARY'),
        escapeCsvCell(periodLabel || 'Selected Period'),
        escapeCsvCell(`${sorted.length} Transactions`),
        '',
        '',
        '',
        '',
        escapeCsvCell(currency),
        '',
        '',
        '',
        '',
      ].join(','),
    );
    lines.push(
      [
        escapeCsvCell('Total Income'),
        '',
        '',
        '',
        '',
        '',
        '',
        escapeCsvCell(currency),
        escapeCsvCell(totalIncome.toFixed(2), true),
        escapeCsvCell(totalIncome.toFixed(2), true),
        '',
        '',
      ].join(','),
    );
    lines.push(
      [
        escapeCsvCell('Total Expense'),
        '',
        '',
        '',
        '',
        '',
        '',
        escapeCsvCell(currency),
        escapeCsvCell((-totalExpense).toFixed(2), true),
        escapeCsvCell(totalExpense.toFixed(2), true),
        '',
        '',
      ].join(','),
    );
    if (totalTransfers > 0) {
      lines.push(
        [
          escapeCsvCell('Total Transfers'),
          '',
          '',
          '',
          '',
          '',
          '',
          escapeCsvCell(currency),
          escapeCsvCell('0.00', true),
          escapeCsvCell(totalTransfers.toFixed(2), true),
          '',
          '',
        ].join(','),
      );
    }
    lines.push(
      [
        escapeCsvCell('Net Savings'),
        '',
        '',
        '',
        '',
        '',
        '',
        escapeCsvCell(currency),
        escapeCsvCell(netSavings.toFixed(2), true),
        escapeCsvCell(Math.abs(netSavings).toFixed(2), true),
        '',
        '',
      ].join(','),
    );
  }

  // Prepend UTF-8 BOM so Microsoft Excel & Google Sheets preserve ₹ and Devanagari text
  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportTransactionsToCsv(
  transactions: Transaction[],
  accountsById: Record<string, Account>,
  filename = `spendwise-statement-${getTodayIso()}.csv`,
  options: CsvExportOptions = {},
): void {
  const csv = buildTransactionsCsv(transactions, accountsById, options);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

