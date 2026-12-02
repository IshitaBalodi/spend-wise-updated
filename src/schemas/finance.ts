import { z } from 'zod';
import type { Timestamp } from 'firebase/firestore';

export const TRANSACTION_TYPES = ['expense', 'income', 'transfer'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const INCOME_SOURCE_TYPES = ['salary', 'business', 'freelance', 'gift', 'other'] as const;
export type IncomeSourceType = (typeof INCOME_SOURCE_TYPES)[number];

export const PAYMENT_CATEGORIES = ['emi', 'card', 'fees', 'rent', 'utility', 'other'] as const;
export type PaymentCategory = (typeof PAYMENT_CATEGORIES)[number];

export const PAYMENT_FREQUENCIES = ['once', 'monthly', 'yearly'] as const;
export type PaymentFrequency = (typeof PAYMENT_FREQUENCIES)[number];

export const RECURRING_FREQUENCIES = ['monthly', 'weekly'] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const RECURRING_MODES = ['auto', 'manual'] as const;
export type RecurringMode = (typeof RECURRING_MODES)[number];

export const LEND_DIRECTIONS = ['lent', 'borrowed'] as const;
export type LendDirection = (typeof LEND_DIRECTIONS)[number];

export interface CategoryMeta {
  id: string;
  label: string;
  color: string;
  icon: string;
}

export const EXPENSE_CATEGORIES: CategoryMeta[] = [
  { id: 'Food & Dining', label: 'Food & Dining', color: '#F97316', icon: 'utensils' },
  { id: 'Groceries', label: 'Groceries', color: '#10B981', icon: 'shopping-basket' },
  { id: 'Transport', label: 'Transport', color: '#0A84FF', icon: 'car' },
  { id: 'Shopping', label: 'Shopping', color: '#EC4899', icon: 'shopping-bag' },
  { id: 'Bills & Utilities', label: 'Bills & Utilities', color: '#EAB308', icon: 'zap' },
  { id: 'Rent', label: 'Rent & Housing', color: '#6366F1', icon: 'home' },
  { id: 'Health', label: 'Health', color: '#FF453A', icon: 'heart-pulse' },
  { id: 'Entertainment', label: 'Entertainment', color: '#A855F7', icon: 'film' },
  { id: 'Education', label: 'Education', color: '#14B8A6', icon: 'graduation-cap' },
  { id: 'EMI & Loans', label: 'EMI & Loans', color: '#EF4444', icon: 'calendar-clock' },
  { id: 'Other', label: 'Other', color: '#64748B', icon: 'tag' },
];

export const INCOME_CATEGORIES: CategoryMeta[] = [
  { id: 'Salary', label: 'Salary', color: '#10B981', icon: 'briefcase' },
  { id: 'Business', label: 'Business', color: '#0A84FF', icon: 'building-2' },
  { id: 'Freelance', label: 'Freelance', color: '#8B5CF6', icon: 'laptop' },
  { id: 'Gift', label: 'Gift & Cashback', color: '#F59E0B', icon: 'gift' },
  { id: 'Other Income', label: 'Other Income', color: '#14B8A6', icon: 'plus-circle' },
];

export interface CustomCategory {
  id: string;
  label: string;
  type: 'expense' | 'income';
  color: string;
  icon: string;
}

export const CUSTOM_CATEGORY_COLORS: string[] = [
  '#10B981',
  '#0A84FF',
  '#F97316',
  '#EC4899',
  '#8B5CF6',
  '#EAB308',
  '#14B8A6',
  '#EF4444',
  '#6366F1',
  '#06B6D4',
];

export const PAYMENT_CATEGORY_LABELS: Record<PaymentCategory, string> = {
  emi: 'EMI / Loan',
  card: 'Credit Card',
  fees: 'Fees / Tuition',
  rent: 'Rent',
  utility: 'Utility Bill',
  other: 'Other Bill',
};

export function getCategoryColor(
  category: string,
  customCategories?: CustomCategory[],
): string {
  const custom = customCategories?.find(
    (c) => c.id.toLowerCase() === category.toLowerCase() || c.label.toLowerCase() === category.toLowerCase(),
  );
  if (custom) return custom.color;
  const found =
    EXPENSE_CATEGORIES.find((c) => c.id === category) ||
    INCOME_CATEGORIES.find((c) => c.id === category);
  if (found) return found.color;
  if (category === 'Transfer') return '#0A84FF';
  return '#64748B';
}

const TAG_REGEX = /(^|\s)#([a-zA-Z0-9_-]{1,24})\b/g;

export function normalizeTagName(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 24);
}

export function extractTags(note: string | null | undefined): string[] {
  if (!note) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  let match: RegExpExecArray | null;
  TAG_REGEX.lastIndex = 0;
  while ((match = TAG_REGEX.exec(note)) !== null) {
    const normalized = normalizeTagName(match[2] ?? '');
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      tags.push(normalized);
    }
  }
  return tags;
}

export function stripTagsFromNote(note: string | null | undefined): string {
  if (!note) return '';
  return note
    .replace(/(^|\s)#[a-zA-Z0-9_-]{1,24}\b/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function toggleTagInNote(note: string, rawTag: string): string {
  const tag = normalizeTagName(rawTag);
  if (!tag) return note;
  const existing = extractTags(note);
  const hasTag = existing.includes(tag);
  const baseText = stripTagsFromNote(note);
  const nextTags = hasTag ? existing.filter((t) => t !== tag) : [...existing, tag];
  const tagString = nextTags.map((t) => `#${t}`).join(' ');
  const combined = [baseText, tagString].filter(Boolean).join(' ').trim();
  return combined.slice(0, 300);
}

const dateStrSchema = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'Pick a valid date');

export const transactionInputSchema = z
  .object({
    type: z.enum(TRANSACTION_TYPES),
    amount: z
      .number({ message: 'Enter a valid amount' })
      .positive('Amount must be greater than 0')
      .max(1_000_000_000, 'Amount is too large'),
    accountId: z.string().min(1, 'Select an account'),
    toAccountId: z.string().default(''),
    category: z.string().trim().min(1, 'Select a category').max(50),
    sourceType: z.enum(['', ...INCOME_SOURCE_TYPES]).default(''),
    merchant: z.string().trim().max(100).default(''),
    note: z.string().trim().max(300).default(''),
    date: dateStrSchema,
    receiptThumb: z.string().max(180_000).default(''),
  })
  .refine((d) => d.type !== 'transfer' || (d.toAccountId.length > 0 && d.toAccountId !== d.accountId), {
    path: ['toAccountId'],
    message: 'Select a different destination account for transfer',
  });

export const categoryBudgetInputSchema = z.object({
  category: z.string().trim().min(1, 'Select a category').max(50),
  limit: z.number().positive('Limit must be greater than 0').max(1_000_000_000),
});

export const savingsGoalInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter goal name').max(60),
  targetAmount: z.number().positive('Target must be greater than 0').max(1_000_000_000),
  savedAmount: z.number().min(0).max(1_000_000_000).default(0),
  targetDate: z.string().refine((v) => v === '' || /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v), 'Invalid date'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const importantPaymentInputSchema = z.object({
  title: z.string().trim().min(1, 'Enter payment title').max(80),
  category: z.enum(PAYMENT_CATEGORIES),
  amount: z.number().positive('Amount must be greater than 0').max(1_000_000_000),
  dueDate: dateStrSchema,
  accountId: z.string().default(''),
  isRecurring: z.boolean().default(false),
  frequency: z.enum(PAYMENT_FREQUENCIES).default('once'),
  note: z.string().trim().max(200).default(''),
});

export const recurringRuleInputSchema = z.object({
  title: z.string().trim().min(1, 'Enter rule title (e.g. Monthly Salary)').max(80),
  type: z.enum(['income', 'expense']),
  amount: z.number().positive('Amount must be greater than 0').max(1_000_000_000),
  sourceType: z.enum(['', ...INCOME_SOURCE_TYPES]).default('salary'),
  category: z.string().trim().min(1).max(50),
  accountId: z.string().min(1, 'Select an account'),
  frequency: z.enum(RECURRING_FREQUENCIES),
  dayOfMonth: z.number().int().min(1).max(31),
  mode: z.enum(RECURRING_MODES),
  startDate: dateStrSchema,
});

export const lendBorrowInputSchema = z.object({
  personName: z.string().trim().min(1, 'Enter person name').max(80),
  direction: z.enum(LEND_DIRECTIONS),
  amount: z.number().positive('Amount must be greater than 0').max(1_000_000_000),
  accountId: z.string().default(''),
  date: dateStrSchema,
  dueDate: z.string().refine((v) => v === '' || /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v), 'Invalid date'),
  note: z.string().trim().max(200).default(''),
});

export type TransactionInput = z.infer<typeof transactionInputSchema>;
export type CategoryBudgetInput = z.infer<typeof categoryBudgetInputSchema>;
export type SavingsGoalInput = z.infer<typeof savingsGoalInputSchema>;
export type ImportantPaymentInput = z.infer<typeof importantPaymentInputSchema>;
export type RecurringRuleInput = z.infer<typeof recurringRuleInputSchema>;
export type LendBorrowInput = z.infer<typeof lendBorrowInputSchema>;

export interface Transaction {
  id: string;
  uid: string;
  type: TransactionType;
  amount: number;
  accountId: string;
  toAccountId: string;
  category: string;
  sourceType: IncomeSourceType | '';
  merchant: string;
  note: string;
  date: string;
  isAuto: boolean;
  recurringRuleId: string;
  receiptThumb: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CategoryBudget {
  id: string;
  uid: string;
  category: string;
  limit: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SavingsGoal {
  id: string;
  uid: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate: string;
  color: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ImportantPayment {
  id: string;
  uid: string;
  title: string;
  category: PaymentCategory;
  amount: number;
  dueDate: string;
  accountId: string;
  isRecurring: boolean;
  frequency: PaymentFrequency;
  isPaid: boolean;
  lastPaidDate: string;
  note: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RecurringRule {
  id: string;
  uid: string;
  title: string;
  type: 'income' | 'expense';
  amount: number;
  sourceType: IncomeSourceType | '';
  category: string;
  accountId: string;
  frequency: RecurringFrequency;
  dayOfMonth: number;
  mode: RecurringMode;
  startDate: string;
  lastGeneratedDate: string;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface LendBorrowEntry {
  id: string;
  uid: string;
  personName: string;
  direction: LendDirection;
  amount: number;
  settledAmount: number;
  accountId: string;
  date: string;
  dueDate: string;
  note: string;
  status: 'open' | 'settled';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}
