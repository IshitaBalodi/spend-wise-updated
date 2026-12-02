import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bot,
  Calendar,
  CheckCircle2,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import type { TransactionDraft } from './AddTransactionSheet';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { CURRENCY_META } from '../schemas/phase1';
import type { IncomeSourceType, TransactionType } from '../schemas/finance';
import { getMonthKey, getTodayIso } from '../utils/financeMath';
import { formatMoney } from '../utils/format';

export interface SuggestedAssistantTransaction {
  type: TransactionType;
  amount: number;
  category: string;
  merchant: string;
  note: string;
  date: string;
  accountName: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  suggestedTransaction?: SuggestedAssistantTransaction | null;
}

interface AiAssistantSheetProps {
  open: boolean;
  onClose: () => void;
  onReviewTransaction: (draft: TransactionDraft) => void;
}

export function AiAssistantSheet({
  open,
  onClose,
  onReviewTransaction,
}: AiAssistantSheetProps) {
  const { user, profile, accounts } = useAuth();
  const {
    transactions,
    payments,
    lendBorrowEntries,
    accountBalances,
    totalNetWorth,
    allExpenseCategories,
    allIncomeCategories,
  } = useFinance();
  const { haptic } = useTheme();

  const currency = profile?.currency ?? 'INR';
  const currencySymbol = CURRENCY_META[currency].symbol;
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.isArchived), [accounts]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, loading, open]);

  // Lightweight anonymized snapshot sent with each assistant turn
  const financeContext = useMemo(() => {
    const todayIso = getTodayIso();
    const thisMonth = getMonthKey(todayIso);

    let thisMonthIncome = 0;
    let thisMonthExpense = 0;
    const catMap = new Map<string, number>();

    for (const tx of transactions) {
      if (getMonthKey(tx.date) !== thisMonth) continue;
      if (tx.type === 'income') {
        thisMonthIncome += tx.amount;
      } else if (tx.type === 'expense') {
        thisMonthExpense += tx.amount;
        catMap.set(tx.category, (catMap.get(tx.category) ?? 0) + tx.amount);
      }
    }

    const categoryTotals = Array.from(catMap.entries())
      .map(([category, amount]) => ({
        category,
        amount: Math.round(amount * 100) / 100,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10);

    const accountSnapshots = activeAccounts.slice(0, 15).map((acc) => ({
      name: acc.name,
      type: acc.type,
      balance: Math.round((accountBalances[acc.id] ?? acc.openingBalance) * 100) / 100,
    }));

    const upcomingBills = payments
      .filter((p) => !p.isPaid)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 10)
      .map((p) => ({
        title: p.title,
        amount: Math.round(p.amount * 100) / 100,
        dueDate: p.dueDate,
      }));

    const pendingLendBorrow = lendBorrowEntries
      .filter((e) => e.status === 'open')
      .map((e) => ({
        personName: e.personName,
        direction: e.direction,
        remainingAmount: Math.round(Math.max(0, e.amount - e.settledAmount) * 100) / 100,
      }))
      .filter((e) => e.remainingAmount > 0)
      .slice(0, 10);

    return {
      currency,
      todayIso,
      totalNetWorth: Math.round(totalNetWorth * 100) / 100,
      monthlyBudgetLimit: Math.round((profile?.monthlyBudgetLimit ?? 0) * 100) / 100,
      thisMonthIncome: Math.round(thisMonthIncome * 100) / 100,
      thisMonthExpense: Math.round(thisMonthExpense * 100) / 100,
      categoryTotals,
      accounts: accountSnapshots,
      upcomingBills,
      pendingLendBorrow,
      expenseCategories: allExpenseCategories.map((c) => c.id),
      incomeCategories: allIncomeCategories.map((c) => c.id),
    };
  }, [
    transactions,
    activeAccounts,
    accountBalances,
    payments,
    lendBorrowEntries,
    currency,
    totalNetWorth,
    profile?.monthlyBudgetLimit,
    allExpenseCategories,
    allIncomeCategories,
  ]);

  const starterChips = useMemo(
    () => [
      'Is mahine sabse zyada kharcha kahan hua?',
      'Mera total balance & due bills?',
      `Log ${currencySymbol}250 lunch today`,
      'Saving tips for this month',
    ],
    [currencySymbol],
  );

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    haptic('medium');
    setError(null);
    setInput('');

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const historyForApi = messages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 580),
    }));

    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const res = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(user?.uid ? { 'x-user-uid': user.uid } : {}),
        },
        body: JSON.stringify({
          message: trimmed,
          history: historyForApi,
          context: financeContext,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        reply?: string;
        suggestedTransaction?: SuggestedAssistantTransaction | null;
        error?: string;
      };

      if (!res.ok || !payload.reply) {
        if (res.status === 503) {
          throw new Error(
            'Budget Buddy AI is not configured yet. Add GEMINI_API_KEY in Settings > Secrets to enable AI chat.',
          );
        }
        if (res.status === 429) {
          throw new Error(
            payload.error || 'Rate limit reached. Please wait a moment before asking again.',
          );
        }
        throw new Error(payload.error || 'Budget Buddy AI could not reply right now.');
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: payload.reply,
        suggestedTransaction: payload.suggestedTransaction ?? null,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      haptic('success');
    } catch (err) {
      haptic('warning');
      setError(err instanceof Error ? err.message : 'Unable to reach Budget Buddy AI.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleReviewSuggested = (st: SuggestedAssistantTransaction) => {
    haptic('medium');
    const matchedAccount = st.accountName
      ? activeAccounts.find(
          (a) =>
            a.name.toLowerCase() === st.accountName.toLowerCase() ||
            a.name.toLowerCase().includes(st.accountName.toLowerCase()),
        )
      : undefined;
    const defaultAccount = activeAccounts.find((a) => a.isDefault) ?? activeAccounts[0];
    const resolvedAccountId = matchedAccount?.id ?? defaultAccount?.id ?? '';

    let sourceType: IncomeSourceType | '' = '';
    if (st.type === 'income') {
      const catLower = st.category.toLowerCase();
      sourceType = catLower.includes('salary')
        ? 'salary'
        : catLower.includes('business')
          ? 'business'
          : catLower.includes('freelance')
            ? 'freelance'
            : catLower.includes('gift')
              ? 'gift'
              : 'other';
    }

    onReviewTransaction({
      type: st.type,
      amount: String(st.amount),
      accountId: resolvedAccountId,
      toAccountId:
        st.type === 'transfer'
          ? activeAccounts.find((a) => a.id !== resolvedAccountId)?.id ?? ''
          : '',
      category: st.type === 'transfer' ? 'Transfer' : st.category,
      sourceType,
      merchant: st.merchant,
      note: st.note,
      date: st.date || getTodayIso(),
    });
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Budget Buddy AI"
      subtitle="Ask in English or Hinglish — powered by your live snapshot"
    >
      <div className="flex flex-col space-y-3.5">
        {/* Top Utility Strip */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#10B981]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Private anonymized snapshot · Never auto-saves</span>
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                haptic('selection');
                setMessages([]);
                setError(null);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-muted hover:text-[#FF453A] transition"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Starter Chips (shown when chat is empty) */}
        {messages.length === 0 && (
          <div className="p-4 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#10B981]/20 to-[#0A84FF]/20 border border-[#10B981]/25 text-[#10B981] flex items-center justify-center shrink-0">
                <Bot className="w-4.5 h-4.5" />
              </div>
              <div>
                <p className="text-xs font-bold text-ink">Hey! I&apos;m Budget Buddy</p>
                <p className="text-[11px] text-ink-muted">
                  Ask about spending, due bills, savings tips, or say &ldquo;Log {currencySymbol}250 lunch&rdquo;.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {starterChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(chip)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--sw-canvas-elevated)] hover:bg-[var(--sw-glass-strong)] border border-[var(--sw-glass-border)] text-[11px] font-semibold text-ink-secondary hover:text-ink transition active:scale-95 text-left"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Chat Message Stream */}
        {messages.length > 0 && (
          <div className="max-h-[46vh] overflow-y-auto space-y-3 pr-0.5">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const st = msg.suggestedTransaction;
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 space-y-2.5 text-xs leading-relaxed ${
                      isUser
                        ? 'bg-[#10B981] text-white rounded-br-md shadow-sm'
                        : 'bg-[var(--sw-field)] border border-[var(--sw-glass-border)] text-ink rounded-bl-md'
                    }`}
                  >
                    <p className="whitespace-pre-line">{msg.text}</p>

                    {/* 1-Tap "Review & Save" Action Card for Suggested Transactions */}
                    {st && (
                      <div className="p-3 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[#10B981]/35 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                                st.type === 'income'
                                  ? 'bg-[#10B981]/15 text-[#10B981]'
                                  : st.type === 'transfer'
                                    ? 'bg-[#0A84FF]/15 text-[#0A84FF]'
                                    : 'bg-[#FF453A]/15 text-[#FF453A]'
                              }`}
                            >
                              {st.type === 'income' ? (
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                              ) : st.type === 'transfer' ? (
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-ink truncate">{st.merchant}</p>
                              <p className="text-[10px] text-ink-muted truncate">{st.category}</p>
                            </div>
                          </div>

                          <p
                            className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                              st.type === 'income'
                                ? 'text-[#10B981]'
                                : st.type === 'transfer'
                                  ? 'text-[#0A84FF]'
                                  : 'text-[#FF453A]'
                            }`}
                          >
                            {st.type === 'income' ? '+' : st.type === 'expense' ? '-' : ''}
                            {formatMoney(st.amount, currency)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-ink-muted">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {st.date}
                          </span>
                          {st.accountName && (
                            <span className="inline-flex items-center gap-1">
                              <Wallet className="w-3 h-3" />
                              {st.accountName}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleReviewSuggested(st)}
                          className="w-full h-9 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Review &amp; Save</span>
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}

            {loading && (
              <div className="flex justify-start">
                <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-md bg-[var(--sw-field)] border border-[var(--sw-glass-border)] inline-flex items-center gap-2 text-xs text-ink-secondary">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#10B981]" />
                  <span>Budget Buddy is thinking...</span>
                </div>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>
        )}

        {/* Friendly Error Banner */}
        {error && (
          <div className="p-3 rounded-2xl bg-[#FF453A]/10 border border-[#FF453A]/25 flex items-start gap-2 text-xs text-[#FF453A]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        {/* Composer Form */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1">
          <input
            type="text"
            maxLength={500}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask in English or Hinglish..."
            disabled={loading}
            className="glass-input flex-1 h-11 px-3.5 rounded-2xl text-xs font-medium text-ink placeholder:text-ink-muted disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="Send message"
            className="h-11 w-11 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white flex items-center justify-center shadow-md shadow-emerald-500/20 disabled:opacity-45 active:scale-95 transition shrink-0"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </BottomSheet>
  );
}

export default AiAssistantSheet;
