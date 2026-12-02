import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import type { CurrencyCode } from '../schemas/phase1';

export interface AiInsightsData {
  headline: string;
  summary: string;
  tips: string[];
  budgetAlert: string;
}

interface AiInsightsCardProps {
  currency: CurrencyCode;
  monthLabel: string;
  totalIncome: number;
  totalExpense: number;
  monthlyLimit: number;
  topCategories: Array<{ name: string; amount: number; percent: number }>;
  topMerchants: Array<{ name: string; amount: number; count: number }>;
  hasData: boolean;
}

export function AiInsightsCard({
  currency,
  monthLabel,
  totalIncome,
  totalExpense,
  monthlyLimit,
  topCategories,
  topMerchants,
  hasData,
}: AiInsightsCardProps) {
  const { user } = useAuth();
  const { haptic } = useTheme();

  const [insights, setInsights] = useState<AiInsightsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset cached advice when the selected report period changes
  useEffect(() => {
    setInsights(null);
    setError(null);
  }, [monthLabel]);

  const handleAnalyze = async () => {
    if (!hasData) return;
    haptic('medium');
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/ai/insights', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(user?.uid ? { 'x-user-uid': user.uid } : {}),
        },
        body: JSON.stringify({
          currency,
          monthLabel,
          totalIncome: Math.round(totalIncome * 100) / 100,
          totalExpense: Math.round(totalExpense * 100) / 100,
          monthlyLimit: Math.round(monthlyLimit * 100) / 100,
          topCategories: topCategories.slice(0, 8),
          topMerchants: topMerchants.slice(0, 8),
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        insights?: AiInsightsData;
        error?: string;
      };

      if (!res.ok || !payload.insights) {
        throw new Error(payload.error || 'Could not generate AI spending insights right now.');
      }

      setInsights(payload.insights);
      haptic('success');
    } catch (err) {
      haptic('warning');
      setError(err instanceof Error ? err.message : 'Unable to reach AI Spending Coach.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="glass-card p-5 space-y-3.5 relative overflow-hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#10B981]/20 to-[#0A84FF]/20 border border-[#10B981]/25 text-[#10B981] flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-ink">AI Spending Coach</h3>
            <p className="text-[11px] text-ink-muted truncate">
              Personalized cashflow insights for {monthLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || !hasData}
          onClick={() => void handleAnalyze()}
          className="shrink-0 h-8.5 px-3 rounded-full bg-[#10B981] hover:bg-[#059669] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-sm shadow-emerald-500/20 disabled:opacity-45 active:scale-95 transition"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Analyzing...</span>
            </>
          ) : insights ? (
            <>
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>Get Insights</span>
            </>
          )}
        </button>
      </div>

      {!hasData && (
        <p className="text-xs text-ink-secondary leading-relaxed">
          Log at least one income or expense in this period to unlock tailored coaching tips.
        </p>
      )}

      {error && (
        <div className="p-3 rounded-2xl bg-[#FF453A]/10 border border-[#FF453A]/25 text-xs text-[#FF453A] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading && !insights && (
        <div className="space-y-2.5 pt-1">
          <div className="h-4 w-2/3 rounded-lg bg-[var(--sw-field)] animate-pulse" />
          <div className="h-3 w-full rounded-lg bg-[var(--sw-field)] animate-pulse" />
          <div className="h-3 w-5/6 rounded-lg bg-[var(--sw-field)] animate-pulse" />
        </div>
      )}

      {insights && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3 pt-1"
        >
          {insights.budgetAlert && (
            <div className="p-3 rounded-2xl bg-[#FF9F0A]/12 border border-[#FF9F0A]/30 flex items-start gap-2.5 text-xs text-ink">
              <AlertTriangle className="w-4 h-4 text-[#FF9F0A] shrink-0 mt-0.5" />
              <p className="font-medium leading-relaxed">{insights.budgetAlert}</p>
            </div>
          )}

          <div className="p-3.5 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-1.5">
            <p className="text-sm font-bold text-ink">{insights.headline}</p>
            {insights.summary && (
              <p className="text-xs text-ink-secondary leading-relaxed">{insights.summary}</p>
            )}
          </div>

          {insights.tips.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted px-0.5">
                Actionable Tips
              </p>
              <ul className="space-y-1.5">
                {insights.tips.map((tip, idx) => (
                  <li
                    key={`${idx}-${tip.slice(0, 16)}`}
                    className="p-2.5 rounded-xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] flex items-start gap-2 text-xs text-ink leading-relaxed"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0 mt-0.5" />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </motion.div>
      )}
    </section>
  );
}
