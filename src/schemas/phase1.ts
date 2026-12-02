import { z } from 'zod';
import type { Timestamp } from 'firebase/firestore';

export const CURRENCY_CODES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'CAD'] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  name: string;
  locale: string;
}

export const CURRENCY_META: Record<CurrencyCode, CurrencyMeta> = {
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', locale: 'en-IN' },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', locale: 'en-US' },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', locale: 'de-DE' },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', locale: 'en-GB' },
  AED: { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham', locale: 'en-AE' },
  CAD: { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', locale: 'en-CA' },
};

export const THEME_MODES = ['light', 'dark', 'system'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const ACCOUNT_TYPES = ['bank', 'cash', 'wallet_upi', 'savings', 'card'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_ICONS = [
  'landmark',
  'banknote',
  'smartphone',
  'piggy-bank',
  'credit-card',
  'wallet',
] as const;
export type AccountIconId = (typeof ACCOUNT_ICONS)[number];

export interface AccountTypeMeta {
  id: AccountType;
  label: string;
  shortLabel: string;
  defaultIcon: AccountIconId;
  defaultColor: string;
  placeholder: string;
  supportsLast4: boolean;
}

export const ACCOUNT_TYPE_META: Record<AccountType, AccountTypeMeta> = {
  bank: {
    id: 'bank',
    label: 'Bank Account',
    shortLabel: 'Bank',
    defaultIcon: 'landmark',
    defaultColor: '#0A84FF',
    placeholder: 'e.g. SBI Savings, HDFC Salary',
    supportsLast4: true,
  },
  cash: {
    id: 'cash',
    label: 'Cash',
    shortLabel: 'Cash',
    defaultIcon: 'banknote',
    defaultColor: '#10B981',
    placeholder: 'e.g. Cash Wallet, Home Cash',
    supportsLast4: false,
  },
  wallet_upi: {
    id: 'wallet_upi',
    label: 'Wallet / UPI',
    shortLabel: 'UPI',
    defaultIcon: 'smartphone',
    defaultColor: '#7C3AED',
    placeholder: 'e.g. Paytm UPI, PhonePe Wallet',
    supportsLast4: false,
  },
  savings: {
    id: 'savings',
    label: 'Savings',
    shortLabel: 'Savings',
    defaultIcon: 'piggy-bank',
    defaultColor: '#059669',
    placeholder: 'e.g. Emergency Savings',
    supportsLast4: true,
  },
  card: {
    id: 'card',
    label: 'Card',
    shortLabel: 'Card',
    defaultIcon: 'credit-card',
    defaultColor: '#FF9F0A',
    placeholder: 'e.g. HDFC Millennia Card',
    supportsLast4: true,
  },
};

export interface AccountPreset {
  label: string;
  name: string;
  type: AccountType;
  color: string;
  icon: AccountIconId;
}

export const ACCOUNT_PRESETS: AccountPreset[] = [
  { label: 'SBI Savings', name: 'SBI Savings', type: 'bank', color: '#1D4ED8', icon: 'landmark' },
  { label: 'HDFC Bank', name: 'HDFC Bank', type: 'bank', color: '#0F4C81', icon: 'landmark' },
  { label: 'ICICI Bank', name: 'ICICI Bank', type: 'bank', color: '#C2410C', icon: 'landmark' },
  { label: 'Axis Bank', name: 'Axis Bank', type: 'bank', color: '#9F1239', icon: 'landmark' },
  { label: 'UPI Wallet', name: 'UPI Wallet', type: 'wallet_upi', color: '#7C3AED', icon: 'smartphone' },
  { label: 'Cash in Hand', name: 'Cash in Hand', type: 'cash', color: '#10B981', icon: 'banknote' },
];

export const ACCOUNT_COLORS = [
  '#10B981',
  '#0A84FF',
  '#1D4ED8',
  '#7C3AED',
  '#FF9F0A',
  '#FF453A',
  '#0F766E',
  '#C2410C',
  '#9F1239',
  '#334155',
] as const;

export const signUpSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Enter your name (at least 2 characters)')
      .max(80, 'Name must be 80 characters or fewer'),
    email: z.string().trim().email('Enter a valid email address').max(254),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password is too long'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const signInSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254),
  password: z.string().min(1, 'Enter your password').max(128),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254),
});

export const onboardingProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Please enter your display name')
    .max(80, 'Name must be 80 characters or fewer'),
  currency: z.enum(CURRENCY_CODES),
  theme: z.enum(THEME_MODES),
});

export const firstAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter an account name (e.g. SBI Savings)')
    .max(60, 'Account name must be 60 characters or fewer'),
  type: z.enum(ACCOUNT_TYPES),
  last4: z
    .string()
    .trim()
    .refine((val) => val === '' || /^[0-9]{4}$/.test(val), {
      message: 'Last 4 digits must be exactly 4 numbers',
    }),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Select a valid accent color'),
  icon: z.enum(ACCOUNT_ICONS),
  openingBalance: z
    .number({ message: 'Enter a valid balance amount' })
    .finite('Balance must be a valid number')
    .min(-1_000_000_000, 'Amount is out of range')
    .max(1_000_000_000, 'Amount is out of range'),
});

export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type OnboardingProfileInput = z.infer<typeof onboardingProfileSchema>;
export type FirstAccountInput = z.infer<typeof firstAccountSchema>;

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  currency: CurrencyCode;
  theme: ThemeMode;
  hapticsEnabled: boolean;
  onboardingCompleted: boolean;
  monthlyBudgetLimit?: number;
  pinLockEnabled?: boolean;
  pinHash?: string;
  biometricEnabled?: boolean;
  biometricCredentialId?: string;
  biometricPublicKey?: string;
  biometricPublicKeyAlg?: number;
  biometricDeviceLabel?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Account {
  id: string;
  uid: string;
  name: string;
  type: AccountType;
  last4: string;
  color: string;
  icon: AccountIconId;
  openingBalance: number;
  isDefault: boolean;
  isArchived: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}
