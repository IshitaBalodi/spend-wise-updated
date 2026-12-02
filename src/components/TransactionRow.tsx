import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Image as ImageIcon,
  Repeat,
} from 'lucide-react';
import type { Account, CurrencyCode } from '../schemas/phase1';
import {
  extractTags,
  getCategoryColor,
  type CustomCategory,
  type Transaction,
} from '../schemas/finance';
import { useFinance } from '../context/FinanceContext';
import { formatMoney } from '../utils/format';
import { formatShortDate } from '../utils/financeMath';
import { AccountIcon } from './AccountIcon';

interface TransactionRowProps {
  tx: Transaction;
  account?: Account;
  toAccount?: Account;
  currency: CurrencyCode;
  hideAmount?: boolean;
  customCategories?: CustomCategory[];
  onClick?: () => void;
}

export function TransactionRow({
  tx,
  account,
  toAccount,
  currency,
  hideAmount = false,
  customCategories: customCategoriesProp,
  onClick,
}: TransactionRowProps) {
  const { customCategories: contextCustomCategories } = useFinance();
  const customCategories = customCategoriesProp ?? contextCustomCategories;

  const catColor = getCategoryColor(tx.category, customCategories);
  const tags = extractTags(tx.note);

  const amountColor =
    tx.type === 'income'
      ? 'text-[#10B981]'
      : tx.type === 'transfer'
        ? 'text-[#0A84FF]'
        : 'text-[#FF453A]';

  const prefix = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '';
  const title = tx.merchant || tx.category;

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full glass-card p-3.5 flex items-center justify-between gap-3 hover:bg-[var(--sw-glass-strong)] active:scale-[0.99] transition text-left"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
          style={{ backgroundColor: `${catColor}20`, color: catColor }}
        >
          {tx.type === 'income' ? (
            <ArrowDownLeft className="w-5 h-5" />
          ) : tx.type === 'transfer' ? (
            <ArrowLeftRight className="w-5 h-5" />
          ) : (
            <ArrowUpRight className="w-5 h-5" />
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-bold text-ink truncate">{title}</p>
            {tx.isAuto && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#0A84FF]/14 text-[#0A84FF] shrink-0">
                <Repeat className="w-2.5 h-2.5" />
                Auto
              </span>
            )}
            {tx.receiptThumb && (
              <ImageIcon className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-label="Receipt attached" />
            )}
          </div>

          <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-ink-muted flex-wrap">
            {account && (
              <span className="inline-flex items-center gap-1 text-ink-secondary font-medium">
                <span className="inline-block scale-[0.55] -ml-1.5 -mr-1.5">
                  <AccountIcon icon={account.icon} color={account.color} size="sm" />
                </span>
                <span className="truncate max-w-[110px]">{account.name}</span>
              </span>
            )}
            {tx.type === 'transfer' && toAccount && (
              <span className="truncate max-w-[100px]">→ {toAccount.name}</span>
            )}
            <span>·</span>
            <span>{tx.category}</span>
            <span>·</span>
            <span>{formatShortDate(tx.date)}</span>
          </div>

          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 mt-1.5">
              {tags.slice(0, 4).map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#0A84FF]/12 text-[#0A84FF] text-[10px] font-semibold leading-none"
                >
                  #{tag}
                </span>
              ))}
              {tags.length > 4 && (
                <span className="text-[10px] font-semibold text-ink-muted">
                  +{tags.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="text-right shrink-0">
        <p className={`text-sm font-bold font-mono tabular-nums ${amountColor}`}>
          {hideAmount ? '••••' : `${prefix}${formatMoney(tx.amount, currency)}`}
        </p>
      </div>
    </button>
  );
}
