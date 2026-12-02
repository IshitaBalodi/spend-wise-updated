import type { ImportantPayment } from '../schemas/finance';
import type { CurrencyCode } from '../schemas/phase1';
import type { DueManualRule } from '../context/FinanceContext';
import { formatMoney } from './format';
import { getTodayIso } from './financeMath';

const REMINDER_ENABLED_PREFIX = 'spendwise_bill_reminders_';
const LAST_CHECK_PREFIX = 'spendwise_bill_reminders_notified_';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isBillRemindersEnabled(uid?: string): boolean {
  if (!uid || typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(`${REMINDER_ENABLED_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

export function setBillRemindersEnabled(uid: string, enabled: boolean): void {
  try {
    localStorage.setItem(`${REMINDER_ENABLED_PREFIX}${uid}`, enabled ? '1' : '0');
  } catch {
    // ignore storage restrictions
  }
}

export async function requestBillNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function sendAppNotification(
  title: string,
  options?: {
    body?: string;
    tag?: string;
    url?: string;
  },
): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const notifOptions: NotificationOptions = {
    body: options?.body,
    tag: options?.tag,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    data: { url: options?.url ?? '/' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, notifOptions);
        return true;
      }
    }
  } catch {
    // Fall back to window Notification below
  }

  try {
    new Notification(title, notifOptions);
    return true;
  } catch {
    return false;
  }
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

export interface DueBillsCheckResult {
  notified: boolean;
  duePaymentsCount: number;
  dueRulesCount: number;
}

export async function checkAndNotifyDueBills(params: {
  uid: string;
  payments: ImportantPayment[];
  dueManualRules: DueManualRule[];
  currency: CurrencyCode;
  force?: boolean;
}): Promise<DueBillsCheckResult> {
  const { uid, payments, dueManualRules, currency, force = false } = params;
  const todayIso = getTodayIso();

  const dueSoonPayments = payments.filter((p) => {
    if (p.isPaid) return false;
    const diff = daysBetweenIso(todayIso, p.dueDate);
    return diff <= 3; // overdue (diff < 0) or due within 3 days
  });

  const totalAlerts = dueSoonPayments.length + dueManualRules.length;
  if (totalAlerts === 0) {
    return { notified: false, duePaymentsCount: 0, dueRulesCount: 0 };
  }

  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return {
      notified: false,
      duePaymentsCount: dueSoonPayments.length,
      dueRulesCount: dueManualRules.length,
    };
  }

  const dedupeKey = `${LAST_CHECK_PREFIX}${uid}`;
  if (!force) {
    try {
      if (localStorage.getItem(dedupeKey) === todayIso) {
        return {
          notified: false,
          duePaymentsCount: dueSoonPayments.length,
          dueRulesCount: dueManualRules.length,
        };
      }
    } catch {
      // ignore storage errors
    }
  }

  const lines: string[] = [];
  for (const p of dueSoonPayments.slice(0, 3)) {
    const diff = daysBetweenIso(todayIso, p.dueDate);
    const when =
      diff < 0
        ? `${Math.abs(diff)}d overdue`
        : diff === 0
          ? 'due today'
          : `due in ${diff}d`;
    lines.push(`${p.title} (${formatMoney(p.amount, currency)} · ${when})`);
  }

  for (const item of dueManualRules.slice(0, 2)) {
    lines.push(`Confirm ${item.rule.title} (${formatMoney(item.rule.amount, currency)})`);
  }

  const remaining = totalAlerts - lines.length;
  if (remaining > 0) {
    lines.push(`+${remaining} more pending`);
  }

  const title =
    totalAlerts === 1
      ? 'SpendWise Bill Reminder'
      : `SpendWise: ${totalAlerts} Bills & Reminders Due`;

  const sent = await sendAppNotification(title, {
    body: lines.join(' • '),
    tag: `spendwise-bills-${todayIso}`,
    url: '/',
  });

  if (sent) {
    try {
      localStorage.setItem(dedupeKey, todayIso);
    } catch {
      // ignore
    }
  }

  return {
    notified: sent,
    duePaymentsCount: dueSoonPayments.length,
    dueRulesCount: dueManualRules.length,
  };
}
