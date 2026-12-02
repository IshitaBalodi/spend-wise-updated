import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  Check,
  Edit3,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Tag,
  Wallet,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { AccountIcon } from './AccountIcon';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { CURRENCY_META } from '../schemas/phase1';
import {
  INCOME_SOURCE_TYPES,
  transactionInputSchema,
  type IncomeSourceType,
  type TransactionType,
} from '../schemas/finance';
import { parseVoiceInput, type ParsedVoiceTransaction } from '../utils/voiceParser';
import { getTodayIso } from '../utils/financeMath';
import { formatMoney } from '../utils/format';
import type { TransactionDraft } from './AddTransactionSheet';

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type VoiceLocale = 'en-IN' | 'hi-IN';

const VOICE_LANG_KEY = 'spendwise_voice_lang';

function readStoredVoiceLang(): VoiceLocale {
  try {
    const saved = localStorage.getItem(VOICE_LANG_KEY);
    if (saved === 'hi-IN' || saved === 'en-IN') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en-IN';
}

interface VoiceEntrySheetProps {
  open: boolean;
  onClose: () => void;
  onFallbackToManual: (draft: TransactionDraft) => void;
}

export function VoiceEntrySheet({
  open,
  onClose,
  onFallbackToManual,
}: VoiceEntrySheetProps) {
  const { user, profile, accounts } = useAuth();
  const { accountBalances, addTransaction, allExpenseCategories, allIncomeCategories } = useFinance();
  const { haptic } = useTheme();

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.isArchived), [accounts]);
  const currency = profile?.currency ?? 'INR';
  const currencySymbol = CURRENCY_META[currency].symbol;

  const [lang, setLang] = useState<VoiceLocale>(readStoredVoiceLang);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [manualPhrase, setManualPhrase] = useState('');
  const [showTypeInput, setShowTypeInput] = useState(false);
  const [parsed, setParsed] = useState<ParsedVoiceTransaction | null>(null);
  const [errorInfo, setErrorInfo] = useState<{
    type: 'unsupported' | 'denied' | 'no-speech' | 'parse' | 'other';
    message: string;
  } | null>(null);

  // Editable confirmation state (NEVER auto-saves!)
  const [editAmount, setEditAmount] = useState('');
  const [editType, setEditType] = useState<TransactionType>('expense');
  const [editCategory, setEditCategory] = useState('Food & Dining');
  const [editSourceType, setEditSourceType] = useState<IncomeSourceType | ''>('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editAccountId, setEditAccountId] = useState('');
  const [editToAccountId, setEditToAccountId] = useState('');
  const [editDate, setEditDate] = useState(getTodayIso());
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [aiParsing, setAiParsing] = useState(false);
  const [aiParsedBadge, setAiParsedBadge] = useState(false);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const sessionIdRef = useRef(0);
  const latestTranscriptRef = useRef('');

  const getSpeechCtor = (): (new () => SpeechRecognitionLike) | null => {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  };

  // Real-time local rule preview while user is actively speaking
  const livePreview = useMemo(() => {
    if (!listening || !transcript.trim()) return null;
    return parseVoiceInput(transcript, activeAccounts);
  }, [listening, transcript, activeAccounts]);

  // Tailored Hinglish / Hindi example prompts referencing user's real account names
  const examplePhrases = useMemo(() => {
    const bankAcc = activeAccounts.find((a) => a.type === 'bank' || a.type === 'savings');
    const bankShort = bankAcc ? bankAcc.name.split(/\s+/)[0] : 'SBI';
    if (lang === 'hi-IN') {
      return [
        'चाय 20 रुपये कैश से',
        `कल पेट्रोल 500 ${bankShort} से`,
        `सैलरी 50000 आया ${bankShort} में`,
        'परसों सब्जी डेढ़ सौ रुपये',
      ];
    }
    return [
      'chai 20 rupay cash se',
      `kal petrol 500 ${bankShort} se`,
      `salary 50000 aaya ${bankShort} me`,
      'parso sabzi dedh sau rupay',
    ];
  }, [activeAccounts, lang]);

  const applyParsedResult = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) {
        setErrorInfo({
          type: 'no-speech',
          message:
            'No speech detected. Tap the mic and speak clearly, e.g. "chai 20 rupay" or "salary 50000 aaya SBI me".',
        });
        return;
      }

      const res = parseVoiceInput(clean, activeAccounts);
      setTranscript(clean);
      setParsed(res);
      setAiParsedBadge(false);
      setEditAmount(res.amount ? String(res.amount) : '');
      setEditType(res.type);
      setEditCategory(res.category);
      setEditSourceType(res.sourceType);
      setEditMerchant(res.merchant);
      setEditNote(clean.slice(0, 300));
      setEditAccountId(res.accountId || activeAccounts[0]?.id || '');
      setEditToAccountId(
        res.toAccountId ||
          activeAccounts.find((a) => a.id !== (res.accountId || activeAccounts[0]?.id))?.id ||
          '',
      );
      setEditDate(res.date);

      if (!res.amount) {
        setErrorInfo({
          type: 'parse',
          message:
            'We heard you, but could not detect an amount. Enter the amount below, tap AI Smart Parse, or speak again.',
        });
      } else {
        setErrorInfo(null);
        haptic('success');
      }
    },
    [activeAccounts, haptic],
  );

  const abortRecognition = useCallback(() => {
    sessionIdRef.current += 1;
    if (recRef.current) {
      recRef.current.onstart = null;
      recRef.current.onresult = null;
      recRef.current.onerror = null;
      recRef.current.onend = null;
      try {
        recRef.current.abort();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
    setListening(false);
  }, []);

  const handleAiSmartParse = useCallback(
    async (explicitText?: string) => {
      const sourceText = (explicitText ?? transcript ?? manualPhrase).trim();
      if (!sourceText) {
        setShowTypeInput(true);
        setErrorInfo({
          type: 'no-speech',
          message: 'Speak or type a phrase first, then tap AI Smart Parse.',
        });
        return;
      }

      abortRecognition();
      haptic('medium');
      setAiParsing(true);
      setErrorInfo(null);
      setTranscript(sourceText);

      try {
        const res = await fetch('/api/ai/parse-voice', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(user?.uid ? { 'x-user-uid': user.uid } : {}),
          },
          body: JSON.stringify({
            transcript: sourceText,
            expenseCategories: allExpenseCategories.map((c) => c.id),
            incomeCategories: allIncomeCategories.map((c) => c.id),
            todayIso: getTodayIso(),
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          parsed?: {
            type: TransactionType;
            amount: number;
            category: string;
            merchant: string;
            note: string;
            date: string;
          };
          error?: string;
        };

        if (!res.ok || !payload.parsed) {
          throw new Error(payload.error || 'AI Smart Parse could not interpret that phrase.');
        }

        const aiData = payload.parsed;
        const localFallback = parseVoiceInput(sourceText, activeAccounts);

        setParsed({
          ...localFallback,
          type: aiData.type,
          amount: aiData.amount > 0 ? aiData.amount : localFallback.amount,
          category: aiData.category,
          merchant: aiData.merchant,
          date: aiData.date,
          dateLabel: aiData.date === getTodayIso() ? 'Today' : aiData.date,
          confidence: aiData.amount > 0 ? 'high' : 'low',
          matchedFields: {
            ...localFallback.matchedFields,
            amount: aiData.amount > 0,
            category: true,
          },
        });
        setEditType(aiData.type);
        setEditAmount(aiData.amount > 0 ? String(aiData.amount) : '');
        setEditCategory(aiData.type === 'transfer' ? 'Transfer' : aiData.category);
        if (aiData.type === 'income') {
          const catLower = aiData.category.toLowerCase();
          setEditSourceType(
            catLower.includes('salary')
              ? 'salary'
              : catLower.includes('business')
                ? 'business'
                : catLower.includes('freelance')
                  ? 'freelance'
                  : catLower.includes('gift')
                    ? 'gift'
                    : 'other',
          );
        } else {
          setEditSourceType('');
        }
        setEditMerchant(aiData.merchant);
        setEditNote(aiData.note || sourceText.slice(0, 300));
        setEditDate(aiData.date);
        if (!editAccountId) {
          setEditAccountId(localFallback.accountId || activeAccounts[0]?.id || '');
        }
        if (aiData.type === 'transfer' && !editToAccountId) {
          const fromId = editAccountId || localFallback.accountId || activeAccounts[0]?.id || '';
          setEditToAccountId(
            localFallback.toAccountId || activeAccounts.find((a) => a.id !== fromId)?.id || '',
          );
        }

        setAiParsedBadge(true);
        haptic('success');
      } catch (err) {
        haptic('warning');
        setErrorInfo({
          type: 'other',
          message: err instanceof Error ? err.message : 'AI Smart Parse failed. Try again.',
        });
      } finally {
        setAiParsing(false);
      }
    },
    [
      abortRecognition,
      activeAccounts,
      allExpenseCategories,
      allIncomeCategories,
      editAccountId,
      editToAccountId,
      haptic,
      manualPhrase,
      transcript,
      user?.uid,
    ],
  );

  const stopListening = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      setListening(false);
    }
  }, []);

  const startListening = useCallback(
    (overrideLang?: VoiceLocale) => {
      const Ctor = getSpeechCtor();
      if (!Ctor) {
        setShowTypeInput(true);
        setErrorInfo({
          type: 'unsupported',
          message:
            'Web Speech API is not available in this browser. Type a Hinglish phrase below to parse it locally, or use Chrome / Edge for live voice.',
        });
        return;
      }

      abortRecognition();
      const currentSession = ++sessionIdRef.current;
      const targetLang = overrideLang ?? lang;

      setErrorInfo(null);
      setParsed(null);
      setTranscript('');
      latestTranscriptRef.current = '';

      try {
        const recognition = new Ctor();
        recognition.lang = targetLang;
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
          if (sessionIdRef.current !== currentSession) return;
          haptic('medium');
          setListening(true);
        };

        recognition.onresult = (event) => {
          if (sessionIdRef.current !== currentSession) return;
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0].transcript;
          }
          latestTranscriptRef.current = combined;
          setTranscript(combined);
        };

        recognition.onerror = (ev) => {
          if (sessionIdRef.current !== currentSession) return;
          setListening(false);
          haptic('warning');
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            setShowTypeInput(true);
            setErrorInfo({
              type: 'denied',
              message:
                'Microphone permission was denied. Allow Microphone in your browser address bar, or type your Hinglish phrase below.',
            });
          } else if (ev.error === 'no-speech') {
            setErrorInfo({
              type: 'no-speech',
              message: 'No speech detected. Tap the mic and speak clearly right away.',
            });
          } else if (ev.error !== 'aborted') {
            setErrorInfo({
              type: 'other',
              message: `Voice capture stopped (${ev.error}). Try again or type your entry below.`,
            });
          }
        };

        recognition.onend = () => {
          if (sessionIdRef.current !== currentSession) return;
          setListening(false);
          if (latestTranscriptRef.current.trim()) {
            applyParsedResult(latestTranscriptRef.current);
          }
        };

        recRef.current = recognition;
        recognition.start();
      } catch {
        setListening(false);
        setShowTypeInput(true);
        setErrorInfo({
          type: 'other',
          message: 'Could not start microphone. Check browser permissions or type a phrase below.',
        });
      }
    },
    [abortRecognition, applyParsedResult, haptic, lang],
  );

  useEffect(() => {
    if (open) {
      setTranscript('');
      setManualPhrase('');
      setParsed(null);
      setErrorInfo(null);
      setShowTypeInput(false);
      startListening(lang);
    } else {
      abortRecognition();
    }
    return () => {
      abortRecognition();
    };
    // Intentionally trigger only when `open` changes so locale switching is handled explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSelectLanguage = (nextLang: VoiceLocale) => {
    haptic('selection');
    setLang(nextLang);
    try {
      localStorage.setItem(VOICE_LANG_KEY, nextLang);
    } catch {
      // ignore
    }
    if (listening) {
      startListening(nextLang);
    }
  };

  const handleParseTypedPhrase = (phrase: string) => {
    const clean = phrase.trim();
    if (!clean) return;
    abortRecognition();
    haptic('selection');
    setManualPhrase('');
    applyParsedResult(clean);
  };

  const handleConfirmSave = async () => {
    const amount = Number(editAmount.replace(/,/g, ''));
    const validated = transactionInputSchema.safeParse({
      type: editType,
      amount,
      accountId: editAccountId,
      toAccountId: editType === 'transfer' ? editToAccountId : '',
      category: editType === 'transfer' ? 'Transfer' : editCategory,
      sourceType: editType === 'income' ? editSourceType || 'other' : '',
      merchant: editMerchant.trim() || (editType === 'transfer' ? 'Self Transfer' : editCategory),
      note: (editNote || transcript).trim().slice(0, 300),
      date: editDate,
      receiptThumb: '',
    });

    if (!validated.success) {
      haptic('warning');
      setErrorInfo({
        type: 'parse',
        message:
          validated.error.issues[0]?.message ?? 'Please fill amount and account before saving.',
      });
      return;
    }

    setSaving(true);
    try {
      await addTransaction(validated.data);
      haptic('success');
      onClose();
    } catch (err) {
      haptic('warning');
      setErrorInfo({
        type: 'other',
        message: err instanceof Error ? err.message : 'Failed to save transaction.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleOpenManualForm = () => {
    abortRecognition();
    onClose();
    onFallbackToManual({
      type: editType,
      amount: editAmount,
      accountId: editAccountId,
      toAccountId: editType === 'transfer' ? editToAccountId : '',
      category: editType === 'transfer' ? 'Transfer' : editCategory,
      sourceType: editType === 'income' ? editSourceType || 'other' : '',
      merchant: editMerchant || transcript.slice(0, 60),
      note: editNote || transcript,
      date: editDate,
    });
  };

  const categories = editType === 'income' ? allIncomeCategories : allExpenseCategories;
  const liveAccountName = livePreview
    ? activeAccounts.find((a) => a.id === livePreview.accountId)?.name
    : undefined;

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        abortRecognition();
        onClose();
      }}
      title="Quick Voice Entry"
      subtitle="On-device Hinglish & Hindi parser — instant, private, review before saving"
    >
      <div className="space-y-4">
        {/* Language Toggle + Type Fallback Toggle */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {[
              { id: 'en-IN' as const, label: 'Hinglish (en-IN)' },
              { id: 'hi-IN' as const, label: 'हिन्दी (hi-IN)' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectLanguage(opt.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                  lang === opt.id
                    ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                    : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              haptic('selection');
              if (listening) stopListening();
              setShowTypeInput((prev) => !prev);
            }}
            className={`px-2.5 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1 transition ${
              showTypeInput
                ? 'bg-[#0A84FF]/15 border-[#0A84FF] text-[#0A84FF]'
                : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
            }`}
            title="Type a Hinglish phrase"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>Type</span>
          </button>
        </div>

        {/* Mic Visualizer */}
        <div className="flex flex-col items-center py-2 space-y-3">
          <div className="relative flex items-center justify-center">
            {listening && (
              <>
                <motion.div
                  animate={{ scale: [1, 1.5, 1], opacity: [0.45, 0, 0.45] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                  className="absolute w-20 h-20 rounded-full bg-[#10B981]/30"
                />
                <motion.div
                  animate={{ scale: [1, 1.25, 1], opacity: [0.6, 0.1, 0.6] }}
                  transition={{ duration: 1.1, repeat: Infinity }}
                  className="absolute w-20 h-20 rounded-full bg-[#10B981]/25"
                />
              </>
            )}
            <button
              type="button"
              onClick={() => (listening ? stopListening() : startListening())}
              className={`relative z-10 w-18 h-18 rounded-full flex items-center justify-center text-white shadow-xl transition active:scale-95 ${
                listening
                  ? 'bg-[#FF453A] shadow-red-500/30'
                  : 'bg-gradient-to-br from-[#10B981] to-[#059669] shadow-emerald-500/30'
              }`}
              aria-label={listening ? 'Stop listening' : 'Start listening'}
            >
              {listening ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
            </button>
          </div>

          <p className="text-xs font-semibold text-ink-secondary text-center">
            {listening
              ? `Listening (${lang === 'hi-IN' ? 'हिन्दी' : 'Hinglish'})... tap to finish`
              : parsed
                ? 'Parsed locally — verify & save below'
                : 'Tap mic & speak naturally in Hindi or Hinglish'}
          </p>

          {/* Live Transcript & Real-Time Rule Preview */}
          {transcript && (
            <div className="w-full p-3.5 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">
                  {listening ? 'Live Transcript' : 'Heard'}
                </span>
                {parsed && (
                  <div className="flex items-center gap-1.5">
                    {aiParsedBadge && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#8B5CF6]/15 text-[#8B5CF6]">
                        <Sparkles className="w-2.5 h-2.5" />
                        AI Matched
                      </span>
                    )}
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        parsed.confidence === 'high'
                          ? 'bg-[#10B981]/15 text-[#10B981]'
                          : parsed.confidence === 'medium'
                            ? 'bg-[#0A84FF]/15 text-[#0A84FF]'
                            : 'bg-[#FF9F0A]/15 text-[#FF9F0A]'
                      }`}
                    >
                      {parsed.confidence === 'high'
                        ? 'High Match'
                        : parsed.confidence === 'medium'
                          ? 'Partial Match'
                          : 'Check Amount'}
                    </span>
                  </div>
                )}
              </div>
              <p className="text-sm font-medium text-ink text-center">&ldquo;{transcript}&rdquo;</p>

              {/* AI Smart Parse button for current transcript */}
              {!listening && (
                <div className="flex justify-center pt-0.5">
                  <button
                    type="button"
                    disabled={aiParsing}
                    onClick={() => void handleAiSmartParse(transcript)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6]/15 to-[#0A84FF]/15 border border-[#8B5CF6]/30 text-[11px] font-semibold text-[#8B5CF6] hover:from-[#8B5CF6]/25 hover:to-[#0A84FF]/25 disabled:opacity-50 active:scale-95 transition"
                  >
                    {aiParsing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{aiParsing ? 'Smart Parsing...' : 'AI Smart Parse'}</span>
                  </button>
                </div>
              )}

              {/* Live Chips while listening */}
              {livePreview && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {livePreview.amount && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#10B981]/15 text-[#10B981] text-[11px] font-mono font-bold">
                      {formatMoney(livePreview.amount, currency)}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-ink-secondary text-[11px] font-semibold">
                    <Tag className="w-3 h-3" />
                    {livePreview.category}
                  </span>
                  {liveAccountName && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-ink-secondary text-[11px] font-semibold">
                      <Wallet className="w-3 h-3" />
                      {liveAccountName}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-ink-secondary text-[11px] font-semibold">
                    <Calendar className="w-3 h-3" />
                    {livePreview.dateLabel}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Optional Local Hinglish Phrase Input (Great for desktop / quiet rooms / unsupported browsers) */}
        {showTypeInput && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleParseTypedPhrase(manualPhrase);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={manualPhrase}
              onChange={(e) => setManualPhrase(e.target.value)}
              placeholder={
                lang === 'hi-IN'
                  ? 'जैसे: कल चाय 20 रुपये कैश से'
                  : 'e.g. kal chai 20 rupay cash se'
              }
              className="glass-input flex-1 h-10 px-3.5 rounded-xl text-xs font-medium text-ink"
            />
            <button
              type="submit"
              disabled={!manualPhrase.trim() || aiParsing}
              className="h-10 px-3 rounded-xl bg-[#10B981] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Parse</span>
            </button>
            <button
              type="button"
              disabled={!manualPhrase.trim() || aiParsing}
              onClick={() => {
                const text = manualPhrase.trim();
                if (!text) return;
                setManualPhrase('');
                void handleAiSmartParse(text);
              }}
              className="h-10 px-3 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 transition"
              title="Use Gemini AI to match custom categories & complex phrases"
            >
              {aiParsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>AI</span>
            </button>
          </form>
        )}

        {/* Quick Tappable Voice Phrase Examples (shown before a parsed result is locked in) */}
        {!parsed && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-ink-muted px-0.5">
              Try saying (or tap to test local parser):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {examplePhrases.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => handleParseTypedPhrase(phrase)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-[11px] font-medium text-ink-secondary transition active:scale-95"
                >
                  &ldquo;{phrase}&rdquo;
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Friendly Error Handling */}
        {errorInfo && (
          <div className="p-3.5 rounded-2xl bg-[#FF9F0A]/12 border border-[#FF9F0A]/25 text-xs text-ink space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-[#FF9F0A] shrink-0 mt-0.5" />
              <p className="leading-relaxed">{errorInfo.message}</p>
            </div>
            {(errorInfo.type === 'unsupported' ||
              errorInfo.type === 'parse' ||
              errorInfo.type === 'denied') && (
              <button
                type="button"
                onClick={handleOpenManualForm}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A84FF] hover:underline"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Open manual form {transcript ? 'with this text prefilled' : ''}</span>
              </button>
            )}
          </div>
        )}

        {/* Editable Confirmation Form (Never saves automatically!) */}
        {parsed && (
          <div className="p-4 rounded-[22px] bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">Confirm &amp; Edit Before Saving</span>
              <button
                type="button"
                onClick={() => startListening()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#10B981]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Speak again</span>
              </button>
            </div>

            {/* Transaction Type Segmented Control */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)]">
              {(
                [
                  { id: 'expense', label: 'Expense', icon: ArrowUpRight, activeBg: 'bg-[#FF453A]' },
                  { id: 'income', label: 'Income', icon: ArrowDownLeft, activeBg: 'bg-[#10B981]' },
                  { id: 'transfer', label: 'Transfer', icon: ArrowLeftRight, activeBg: 'bg-[#0A84FF]' },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = editType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      setEditType(item.id);
                      if (item.id === 'income') {
                        setEditCategory('Salary');
                        setEditSourceType('salary');
                      } else if (item.id === 'transfer') {
                        setEditCategory('Transfer');
                        if (!editToAccountId || editToAccountId === editAccountId) {
                          const other = activeAccounts.find((a) => a.id !== editAccountId);
                          setEditToAccountId(other?.id ?? '');
                        }
                      } else {
                        setEditCategory('Food & Dining');
                      }
                    }}
                    className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition ${
                      active ? `${item.activeBg} text-white shadow-sm` : 'text-ink-secondary'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Amount + Date */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-ink-muted">
                    Amount ({currencySymbol})
                  </label>
                  {parsed.matchedFields.amount && (
                    <span className="text-[10px] font-semibold text-[#10B981]">Detected</span>
                  )}
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  placeholder="0.00"
                  className="glass-input w-full h-10 px-3 rounded-xl text-sm font-mono font-bold text-ink"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-ink-muted">Date</label>
                  <span className="text-[10px] font-semibold text-[#0A84FF]">
                    {parsed.dateLabel}
                  </span>
                </div>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="glass-input w-full h-10 px-2.5 rounded-xl text-xs font-mono text-ink"
                />
              </div>
            </div>

            {/* Category + Title/Merchant (or Income Source) */}
            <div className="grid grid-cols-2 gap-2.5">
              {editType !== 'transfer' ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-ink-muted">Category</label>
                    {parsed.matchedFields.category && (
                      <span className="text-[10px] font-semibold text-[#10B981]">Auto</span>
                    )}
                  </div>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="glass-input w-full h-10 px-2.5 rounded-xl text-xs font-semibold text-ink"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-ink-muted">Category</label>
                  <div className="glass-input w-full h-10 px-3 rounded-xl text-xs font-semibold text-[#0A84FF] flex items-center">
                    Self Transfer
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-ink-muted">Title / Where</label>
                <input
                  type="text"
                  value={editMerchant}
                  onChange={(e) => setEditMerchant(e.target.value)}
                  placeholder="Merchant or description"
                  className="glass-input w-full h-10 px-3 rounded-xl text-xs font-medium text-ink"
                />
              </div>
            </div>

            {editType === 'income' && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-ink-muted">Income Source</label>
                <div className="flex flex-wrap gap-1.5">
                  {INCOME_SOURCE_TYPES.map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => {
                        haptic('selection');
                        setEditSourceType(src);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize border transition ${
                        (editSourceType || 'other') === src
                          ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                          : 'bg-[var(--sw-canvas-elevated)] border-[var(--sw-glass-border)] text-ink-secondary'
                      }`}
                    >
                      {src}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Account Picker with Live Balances */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-ink-muted">
                  {editType === 'transfer'
                    ? 'From Account'
                    : editType === 'income'
                      ? 'Credit To Account'
                      : 'Paid From Account'}
                </label>
                {parsed.matchedFields.account && (
                  <span className="text-[10px] font-semibold text-[#10B981]">Matched from speech</span>
                )}
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {activeAccounts.map((acc) => {
                  const selected = editAccountId === acc.id;
                  const bal = accountBalances[acc.id] ?? acc.openingBalance;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        haptic('selection');
                        setEditAccountId(acc.id);
                      }}
                      className={`shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border transition ${
                        selected
                          ? 'bg-[#10B981]/14 border-[#10B981]'
                          : 'bg-[var(--sw-canvas-elevated)] border-[var(--sw-glass-border)]'
                      }`}
                    >
                      <AccountIcon icon={acc.icon} color={acc.color} size="sm" />
                      <div className="text-left">
                        <p className="text-xs font-semibold text-ink leading-tight">{acc.name}</p>
                        <p className="text-[10px] font-mono text-ink-muted">
                          {formatMoney(bal, currency)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Destination Account Picker for Transfers */}
            {editType === 'transfer' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-ink-muted">To Account</label>
                  {parsed.matchedFields.toAccount && (
                    <span className="text-[10px] font-semibold text-[#0A84FF]">
                      Matched from speech
                    </span>
                  )}
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {activeAccounts
                    .filter((a) => a.id !== editAccountId)
                    .map((acc) => {
                      const selected = editToAccountId === acc.id;
                      const bal = accountBalances[acc.id] ?? acc.openingBalance;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => {
                            haptic('selection');
                            setEditToAccountId(acc.id);
                          }}
                          className={`shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border transition ${
                            selected
                              ? 'bg-[#0A84FF]/14 border-[#0A84FF]'
                              : 'bg-[var(--sw-canvas-elevated)] border-[var(--sw-glass-border)]'
                          }`}
                        >
                          <AccountIcon icon={acc.icon} color={acc.color} size="sm" />
                          <div className="text-left">
                            <p className="text-xs font-semibold text-ink leading-tight">
                              {acc.name}
                            </p>
                            <p className="text-[10px] font-mono text-ink-muted">
                              {formatMoney(bal, currency)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleOpenManualForm}
                className="h-11 px-3.5 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink-secondary hover:text-ink transition"
              >
                Full Form
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmSave}
                className="flex-1 h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-md disabled:opacity-60 transition"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>{saving ? 'Saving...' : 'Confirm & Save'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
