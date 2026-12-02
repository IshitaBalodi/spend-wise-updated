import { CURRENCY_META, type CurrencyCode } from '../schemas/phase1';

export function formatMoney(
  amount: number,
  currency: CurrencyCode = 'INR',
  options?: { compact?: boolean; showSign?: boolean },
): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.INR;
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const absVal = Math.abs(safeAmount);
  const formatter = new Intl.NumberFormat(meta.locale, {
    style: 'currency',
    currency: meta.code,
    maximumFractionDigits: absVal % 1 === 0 ? 0 : 2,
    minimumFractionDigits: absVal % 1 === 0 ? 0 : 2,
    notation: options?.compact ? 'compact' : 'standard',
  });

  const formatted = formatter.format(absVal);
  if (safeAmount < 0) {
    return `-${formatted}`;
  }
  if (options?.showSign && safeAmount > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

export function getTimeOfDayGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour >= 21 || hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatRealDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(now);
}

export function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'SW';
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}
