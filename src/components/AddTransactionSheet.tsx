import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  Camera,
  Check,
  Delete,
  Hash,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { AccountIcon } from './AccountIcon';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { CURRENCY_META } from '../schemas/phase1';
import {
  CUSTOM_CATEGORY_COLORS,
  extractTags,
  INCOME_SOURCE_TYPES,
  normalizeTagName,
  toggleTagInNote,
  transactionInputSchema,
  type IncomeSourceType,
  type Transaction,
  type TransactionType,
} from '../schemas/finance';
import { formatMoney } from '../utils/format';
import { getTodayIso } from '../utils/financeMath';
import { compressImageFile } from '../utils/receiptImage';

export interface TransactionDraft {
  type?: TransactionType;
  amount?: string;
  accountId?: string;
  toAccountId?: string;
  category?: string;
  sourceType?: IncomeSourceType | '';
  merchant?: string;
  note?: string;
  date?: string;
  receiptThumb?: string;
}

interface AddTransactionSheetProps {
  open: boolean;
  onClose: () => void;
  editingTx?: Transaction | null;
  initialDraft?: TransactionDraft | null;
  onOpenScanner?: () => void;
}

export function AddTransactionSheet({
  open,
  onClose,
  editingTx,
  initialDraft,
  onOpenScanner,
}: AddTransactionSheetProps) {
  const { profile, accounts } = useAuth();
  const {
    accountBalances,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    customCategories,
    allExpenseCategories,
    allIncomeCategories,
    allTags,
    addCustomCategory,
    deleteCustomCategory,
  } = useFinance();
  const { haptic } = useTheme();

  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const defaultAccountId = activeAccounts.find((a) => a.isDefault)?.id ?? activeAccounts[0]?.id ?? '';
  const currency = profile?.currency ?? 'INR';
  const currencySymbol = CURRENCY_META[currency].symbol;

  const [type, setType] = useState<TransactionType>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [toAccountId, setToAccountId] = useState('');
  const [category, setCategory] = useState('Food & Dining');
  const [sourceType, setSourceType] = useState<IncomeSourceType | ''>('salary');
  const [merchant, setMerchant] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(getTodayIso());
  const [receiptThumb, setReceiptThumb] = useState('');
  const [showKeypad, setShowKeypad] = useState(false);

  // Inline custom category creator state
  const [showCustomCreator, setShowCustomCreator] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(CUSTOM_CATEGORY_COLORS[0]);

  // #Tag quick input state
  const [tagInput, setTagInput] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowKeypad(false);
    setShowCustomCreator(false);
    setNewCatName('');
    setTagInput('');
    if (editingTx) {
      setType(editingTx.type);
      setAmountStr(String(editingTx.amount));
      setAccountId(editingTx.accountId || defaultAccountId);
      setToAccountId(editingTx.toAccountId || '');
      setCategory(editingTx.category);
      setSourceType(editingTx.sourceType || '');
      setMerchant(editingTx.merchant);
      setNote(editingTx.note);
      setDate(editingTx.date);
      setReceiptThumb(editingTx.receiptThumb || '');
    } else {
      const nextType = initialDraft?.type ?? 'expense';
      setType(nextType);
      setAmountStr(initialDraft?.amount ?? '');
      const firstAcc = initialDraft?.accountId || defaultAccountId;
      setAccountId(firstAcc);
      const secondAcc =
        initialDraft?.toAccountId ||
        activeAccounts.find((a) => a.id !== firstAcc)?.id ||
        '';
      setToAccountId(secondAcc);
      setCategory(
        initialDraft?.category ??
          (nextType === 'income' ? 'Salary' : nextType === 'transfer' ? 'Transfer' : 'Food & Dining'),
      );
      setSourceType(initialDraft?.sourceType ?? (nextType === 'income' ? 'salary' : ''));
      setMerchant(initialDraft?.merchant ?? '');
      setNote(initialDraft?.note ?? '');
      setDate(initialDraft?.date ?? getTodayIso());
      setReceiptThumb(initialDraft?.receiptThumb ?? '');
    }
  }, [open, editingTx, initialDraft, defaultAccountId]);

  const handleTypeSwitch = (next: TransactionType) => {
    haptic('selection');
    setType(next);
    if (next === 'income') {
      setCategory('Salary');
      setSourceType('salary');
    } else if (next === 'transfer') {
      setCategory('Transfer');
      setSourceType('');
      if (!toAccountId || toAccountId === accountId) {
        setToAccountId(activeAccounts.find((a) => a.id !== accountId)?.id ?? '');
      }
    } else {
      setCategory('Food & Dining');
      setSourceType('');
    }
  };

  const handleKeypadPress = (key: string) => {
    haptic('light');
    if (key === 'back') {
      setAmountStr((prev) => prev.slice(0, -1));
      return;
    }
    if (key === '.' && amountStr.includes('.')) return;
    if (amountStr.length >= 11) return;
    setAmountStr((prev) => prev + key);
  };

  const handleAttachPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setReceiptThumb(compressed.thumbDataUrl);
      haptic('success');
    } catch {
      setError('Could not attach image. Try a JPG or PNG photo.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const amount = Number(amountStr.replace(/,/g, ''));
    const parsed = transactionInputSchema.safeParse({
      type,
      amount,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : '',
      category: type === 'transfer' ? 'Transfer' : category,
      sourceType: type === 'income' ? sourceType || 'other' : '',
      merchant: merchant.trim(),
      note: note.trim(),
      date,
      receiptThumb,
    });

    if (!parsed.success) {
      haptic('warning');
      setError(parsed.error.issues[0]?.message ?? 'Please check the details.');
      return;
    }

    setSaving(true);
    try {
      if (editingTx) {
        await updateTransaction(editingTx.id, parsed.data);
      } else {
        await addTransaction(parsed.data);
      }
      haptic('success');
      onClose();
    } catch (err) {
      haptic('warning');
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingTx) return;
    haptic('warning');
    setSaving(true);
    try {
      await deleteTransaction(editingTx.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const categoriesList = type === 'income' ? allIncomeCategories : allExpenseCategories;
  const customCategoryIds = new Set(
    customCategories.filter((c) => c.type === (type === 'income' ? 'income' : 'expense')).map((c) => c.id),
  );
  const activeTags = extractTags(note);
  const quickTagSuggestions = Array.from(
    new Set([...allTags, 'work', 'family', 'trip', 'reimbursable', 'urgent']),
  ).slice(0, 10);

  const handleCreateCustomCategory = () => {
    const trimmed = newCatName.trim();
    if (!trimmed || type === 'transfer') return;
    try {
      const created = addCustomCategory({
        label: trimmed,
        type: type === 'income' ? 'income' : 'expense',
        color: newCatColor,
      });
      haptic('success');
      setCategory(created.id);
      setNewCatName('');
      setShowCustomCreator(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create category.');
    }
  };

  const handleAddTagFromInput = () => {
    const clean = normalizeTagName(tagInput);
    if (!clean) return;
    haptic('selection');
    if (!activeTags.includes(clean)) {
      setNote((prev) => toggleTagInNote(prev, clean));
    }
    setTagInput('');
  };

  const accentColor =
    type === 'income' ? '#10B981' : type === 'transfer' ? '#0A84FF' : '#FF453A';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editingTx ? 'Edit Transaction' : 'Add Transaction'}
      subtitle="Linked directly to your real account balance"
    >
      <form onSubmit={handleSave} className="space-y-4" noValidate>
        {/* Type Segmented Control */}
        <div className="grid grid-cols-3 p-1 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
          {[
            { id: 'expense' as const, label: 'Expense', icon: ArrowUpRight, color: '#FF453A' },
            { id: 'income' as const, label: 'Income', icon: ArrowDownLeft, color: '#10B981' },
            { id: 'transfer' as const, label: 'Transfer', icon: ArrowLeftRight, color: '#0A84FF' },
          ].map((tab) => {
            const active = type === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTypeSwitch(tab.id)}
                className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  active
                    ? 'bg-[var(--sw-canvas-elevated)] shadow-sm text-ink border border-[var(--sw-glass-border)]'
                    : 'text-ink-muted hover:text-ink-secondary'
                }`}
              >
                <Icon className="w-3.5 h-3.5" style={{ color: active ? tab.color : undefined }} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Amount Hero Field + Scan Bill shortcut */}
        <div className="p-4 rounded-[22px] bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Amount ({currency})
            </span>
            <div className="flex items-center gap-1.5">
              {!editingTx && onOpenScanner && (
                <button
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    onClose();
                    onOpenScanner();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#0A84FF]/14 text-[#0A84FF]"
                >
                  <Camera className="w-3 h-3" />
                  <span>Scan Bill</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  haptic('selection');
                  setShowKeypad((p) => !p);
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--sw-canvas-elevated)] text-ink-secondary border border-[var(--sw-glass-border)]"
              >
                {showKeypad ? 'Hide Keypad' : 'Keypad'}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-3xl font-bold" style={{ color: accentColor }}>
              {currencySymbol}
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              placeholder="0"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full bg-transparent text-3xl font-bold font-mono tabular-nums text-ink placeholder:text-ink-muted/40 focus:outline-none"
            />
          </div>

          {showKeypad && (
            <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[var(--sw-glass-border)]">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => handleKeypadPress(k)}
                  className="h-11 rounded-xl bg-[var(--sw-canvas-elevated)] hover:bg-[var(--sw-glass-strong)] border border-[var(--sw-glass-border)] font-mono font-bold text-base text-ink flex items-center justify-center active:scale-95 transition"
                >
                  {k === 'back' ? <Delete className="w-4.5 h-4.5" /> : k}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Account Selector (From / Primary) */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-ink-secondary block">
            {type === 'transfer' ? 'From Account' : type === 'income' ? 'Credit To Account' : 'Paid From Account'}
          </label>
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {activeAccounts.map((acc) => {
              const selected = accountId === acc.id;
              const liveBal = accountBalances[acc.id] ?? acc.openingBalance;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setAccountId(acc.id);
                  }}
                  className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-2xl border transition text-left ${
                    selected
                      ? 'bg-[#10B981]/14 border-[#10B981]'
                      : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)]'
                  }`}
                >
                  <AccountIcon icon={acc.icon} color={acc.color} size="sm" />
                  <div>
                    <p className="text-xs font-bold text-ink leading-tight">{acc.name}</p>
                    <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                      {formatMoney(liveBal, currency)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Destination Account for Transfers */}
        {type === 'transfer' && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-ink-secondary block">
              To Account
            </label>
            {activeAccounts.length < 2 ? (
              <p className="text-xs text-[#FF9F0A] p-3 rounded-2xl bg-[#FF9F0A]/12">
                Add a second manual account in Goals Hub → Total Money to transfer between accounts.
              </p>
            ) : (
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {activeAccounts
                  .filter((a) => a.id !== accountId)
                  .map((acc) => {
                    const selected = toAccountId === acc.id;
                    const liveBal = accountBalances[acc.id] ?? acc.openingBalance;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          haptic('selection');
                          setToAccountId(acc.id);
                        }}
                        className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-2xl border transition text-left ${
                          selected
                            ? 'bg-[#0A84FF]/14 border-[#0A84FF]'
                            : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)]'
                        }`}
                      >
                        <AccountIcon icon={acc.icon} color={acc.color} size="sm" />
                        <div>
                          <p className="text-xs font-bold text-ink leading-tight">{acc.name}</p>
                          <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                            {formatMoney(liveBal, currency)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* Income Source Type Pills */}
        {type === 'income' && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-ink-secondary block">Income Source</label>
            <div className="flex flex-wrap gap-1.5">
              {INCOME_SOURCE_TYPES.map((src) => {
                const active = sourceType === src;
                const label = src.charAt(0).toUpperCase() + src.slice(1);
                return (
                  <button
                    key={src}
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      setSourceType(src);
                      const mappedCat =
                        src === 'salary'
                          ? 'Salary'
                          : src === 'business'
                            ? 'Business'
                            : src === 'freelance'
                              ? 'Freelance'
                              : src === 'gift'
                                ? 'Gift'
                                : 'Other Income';
                      setCategory(mappedCat);
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                      active
                        ? 'bg-[#10B981]/16 border-[#10B981] text-[#10B981]'
                        : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Category Grid + Inline Custom Category Creator */}
        {type !== 'transfer' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-ink-secondary">Category</label>
              <button
                type="button"
                onClick={() => {
                  haptic('selection');
                  setShowCustomCreator((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                  showCustomCreator
                    ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                    : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary hover:text-ink'
                }`}
              >
                <Plus className="w-3 h-3" />
                <span>Custom</span>
              </button>
            </div>

            {showCustomCreator && (
              <div className="p-3 rounded-2xl bg-[var(--sw-field)] border border-[#10B981]/35 space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={50}
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreateCustomCategory();
                      }
                    }}
                    placeholder={type === 'income' ? 'e.g. Dividends, Bonus' : 'e.g. Pets, Coffee, Gym'}
                    className="glass-input flex-1 h-9 px-3 rounded-xl text-xs font-medium text-ink placeholder:text-ink-muted"
                  />
                  <button
                    type="button"
                    disabled={!newCatName.trim()}
                    onClick={handleCreateCustomCategory}
                    className="h-9 px-3 rounded-xl bg-[#10B981] text-white text-xs font-semibold disabled:opacity-45 active:scale-95 transition"
                  >
                    Add
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {CUSTOM_CATEGORY_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select color ${hex}`}
                      onClick={() => {
                        haptic('selection');
                        setNewCatColor(hex);
                      }}
                      className={`w-6 h-6 rounded-full transition flex items-center justify-center ${
                        newCatColor === hex ? 'ring-2 ring-offset-2 ring-offset-[var(--sw-canvas)] ring-ink scale-110' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    >
                      {newCatColor === hex && <Check className="w-3 h-3 text-white" />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {categoriesList.map((cat) => {
                const active = category === cat.id;
                const isCustom = customCategoryIds.has(cat.id);
                return (
                  <div key={cat.id} className="relative group">
                    <button
                      type="button"
                      onClick={() => {
                        haptic('selection');
                        setCategory(cat.id);
                      }}
                      className={`w-full px-2.5 py-2 rounded-2xl border text-left transition flex items-center gap-2 ${
                        active
                          ? 'border-[#10B981] bg-[#10B981]/12 text-ink'
                          : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="text-[11px] font-semibold truncate">{cat.label}</span>
                    </button>
                    {isCustom && (
                      <button
                        type="button"
                        aria-label={`Remove custom category ${cat.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          haptic('warning');
                          deleteCustomCategory(cat.id);
                          if (category === cat.id) {
                            setCategory(type === 'income' ? 'Salary' : 'Food & Dining');
                          }
                        }}
                        className="absolute -top-1.5 -right-1.5 w-4.5 h-4.5 rounded-full bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-ink-muted hover:text-[#FF453A] flex items-center justify-center shadow-sm"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Title/Merchant + Date */}
        <div className="grid grid-cols-5 gap-2.5">
          <div className="col-span-3 space-y-1">
            <label htmlFor="tx-merchant" className="text-xs font-semibold text-ink-secondary">
              {type === 'income' ? 'Title / Payer' : 'Where / Merchant'}
            </label>
            <input
              id="tx-merchant"
              type="text"
              placeholder={type === 'income' ? 'e.g. Monthly Salary' : 'e.g. Chai, Swiggy, Petrol'}
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm text-ink placeholder:text-ink-muted"
            />
          </div>

          <div className="col-span-2 space-y-1">
            <label htmlFor="tx-date" className="text-xs font-semibold text-ink-secondary flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              <span>Date</span>
            </label>
            <input
              id="tx-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="glass-input w-full h-11 px-2.5 rounded-2xl text-xs font-mono text-ink"
            />
          </div>
        </div>

        {/* #Tags + Note & Optional Receipt Image */}
        <div className="space-y-2.5">
          {/* #Tags Input + Quick Pills (stored inside existing note field for Firestore rules compatibility) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-ink-secondary flex items-center gap-1">
                <Hash className="w-3 h-3 text-[#0A84FF]" />
                <span>Tags</span>
              </label>
              {activeTags.length > 0 && (
                <span className="text-[10px] font-semibold text-[#0A84FF]">
                  {activeTags.length} selected
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    handleAddTagFromInput();
                  }
                }}
                placeholder="Add #tag (e.g. goa, client, tax)"
                className="glass-input flex-1 h-9 px-3 rounded-xl text-xs text-ink placeholder:text-ink-muted"
              />
              <button
                type="button"
                disabled={!normalizeTagName(tagInput)}
                onClick={handleAddTagFromInput}
                className="h-9 px-3 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] border border-[#0A84FF]/30 text-xs font-semibold disabled:opacity-40 active:scale-95 transition"
              >
                + Tag
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {quickTagSuggestions.map((tag) => {
                const selected = activeTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      setNote((prev) => toggleTagInNote(prev, tag));
                    }}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                      selected
                        ? 'bg-[#0A84FF]/16 border-[#0A84FF] text-[#0A84FF]'
                        : 'bg-[var(--sw-field)] border-[var(--sw-glass-border)] text-ink-secondary hover:text-ink'
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          </div>

          <input
            type="text"
            placeholder="Optional note (e.g. Split with friends #trip)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm text-ink placeholder:text-ink-muted"
          />

          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink-secondary cursor-pointer hover:text-ink transition">
              <ImageIcon className="w-4 h-4 text-[#0A84FF]" />
              <span>{receiptThumb ? 'Change Receipt Photo' : 'Attach Receipt Photo'}</span>
              <input type="file" accept="image/*" onChange={handleAttachPhoto} className="hidden" />
            </label>

            {receiptThumb && (
              <div className="flex items-center gap-2">
                <img
                  src={receiptThumb}
                  alt="Receipt preview"
                  className="w-9 h-9 rounded-xl object-cover border border-[var(--sw-glass-border)]"
                />
                <button
                  type="button"
                  onClick={() => setReceiptThumb('')}
                  className="text-xs font-semibold text-[#FF453A]"
                >
                  Remove
                </button>
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-2xl bg-[#FF453A]/12 border border-[#FF453A]/25 text-xs text-[#FF453A]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          {editingTx && (
            <button
              type="button"
              disabled={saving}
              onClick={handleDelete}
              aria-label="Delete transaction"
              className="h-12.5 w-12.5 rounded-2xl bg-[#FF453A]/14 text-[#FF453A] hover:bg-[#FF453A]/22 flex items-center justify-center shrink-0 transition"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="flex-1 h-12.5 rounded-2xl text-white font-semibold text-sm shadow-lg flex items-center justify-center gap-2 transition active:scale-[0.985] disabled:opacity-60"
            style={{ backgroundColor: accentColor }}
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4.5 h-4.5" />}
            <span>{saving ? 'Saving...' : editingTx ? 'Update Entry' : 'Save Transaction'}</span>
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
