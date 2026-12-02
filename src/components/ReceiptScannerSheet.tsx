import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Camera,
  Check,
  Edit3,
  Flashlight,
  FlashlightOff,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  SwitchCamera,
  Upload,
  X,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { AccountIcon } from './AccountIcon';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { CURRENCY_META } from '../schemas/phase1';
import { EXPENSE_CATEGORIES, transactionInputSchema } from '../schemas/finance';
import { formatMoney } from '../utils/format';
import { getTodayIso } from '../utils/financeMath';
import {
  compressImageFile,
  compressVideoFrame,
  type CompressedReceipt,
} from '../utils/receiptImage';
import type { TransactionDraft } from './AddTransactionSheet';

interface ReceiptItem {
  name: string;
  price: number;
}

interface ParsedReceiptResponse {
  readable: boolean;
  confidence?: 'high' | 'medium' | 'low';
  qualityTip?: string;
  merchant: string;
  totalAmount: number;
  tax?: number;
  date?: string;
  suggestedCategory: string;
  items?: ReceiptItem[];
}

interface ReceiptScannerSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenFullForm?: (draft: TransactionDraft) => void;
}

export function ReceiptScannerSheet({
  open,
  onClose,
  onOpenFullForm,
}: ReceiptScannerSheetProps) {
  const { user, profile, accounts } = useAuth();
  const { accountBalances, addTransaction } = useFinance();
  const { haptic } = useTheme();

  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const defaultAccountId = activeAccounts.find((a) => a.isDefault)?.id ?? activeAccounts[0]?.id ?? '';
  const currency = profile?.currency ?? 'INR';
  const currencySymbol = CURRENCY_META[currency].symbol;

  const [step, setStep] = useState<'camera' | 'scanning' | 'review'>('camera');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [qualityTip, setQualityTip] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<'high' | 'medium' | 'low'>('medium');
  const [zoomReceipt, setZoomReceipt] = useState(false);

  const [captured, setCaptured] = useState<CompressedReceipt | null>(null);
  const [items, setItems] = useState<ReceiptItem[]>([]);
  const [taxAmount, setTaxAmount] = useState<number>(0);

  // Pre-filled editable validation form state
  const [merchant, setMerchant] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [category, setCategory] = useState('Food & Dining');
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [date, setDate] = useState(getTodayIso());
  const [note, setNote] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
    setVideoReady(false);
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const startCamera = useCallback(
    async (desiredFacing: 'environment' | 'user') => {
      stopCamera();
      setCameraError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Live camera is not available in this browser. Use Gallery Upload below to scan any bill photo.',
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: desiredFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Graceful fallback to any available device camera (e.g. desktop webcam)
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps.torch));
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
      } catch {
        setCameraError(
          'Camera permission was denied or no camera was detected. Allow camera access in browser settings, or upload a bill image from Gallery.',
        );
        setCameraActive(false);
      }
    },
    [stopCamera],
  );

  useEffect(() => {
    if (open) {
      setStep('camera');
      setCaptured(null);
      setScanError(null);
      setQualityTip(null);
      setFieldErrors({});
      setZoomReceipt(false);
      setAccountId(defaultAccountId);
      void startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [open, defaultAccountId, startCamera, stopCamera]);

  const handleToggleCamera = () => {
    haptic('selection');
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    void startCamera(next);
  };

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
      haptic('selection');
    } catch {
      // Torch unsupported on this hardware
    }
  };

  const sendToScannerApi = async (receipt: CompressedReceipt) => {
    stopCamera();
    setCaptured(receipt);
    setStep('scanning');
    setScanError(null);
    setQualityTip(null);
    setFieldErrors({});

    try {
      const res = await fetch('/api/receipts/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': user?.uid ?? 'anonymous',
        },
        body: JSON.stringify({
          imageBase64: receipt.scanDataUrl,
          mimeType: receipt.mimeType,
        }),
      });

      const data = (await res.json()) as { parsed?: ParsedReceiptResponse; error?: string };
      if (!res.ok || !data.parsed) {
        throw new Error(data.error || 'Could not extract receipt details.');
      }

      const p = data.parsed;
      setMerchant(p.merchant || '');
      setAmountStr(p.totalAmount > 0 ? String(p.totalAmount) : '');
      const validCat = EXPENSE_CATEGORIES.some((c) => c.id === p.suggestedCategory)
        ? p.suggestedCategory
        : 'Other';
      setCategory(validCat);
      setDate(p.date && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(p.date) ? p.date : getTodayIso());
      setTaxAmount(p.tax ?? 0);
      setItems(Array.isArray(p.items) ? p.items.slice(0, 12) : []);
      setConfidence(p.confidence ?? (p.readable ? 'medium' : 'low'));

      const itemsSummary =
        Array.isArray(p.items) && p.items.length > 0
          ? p.items
              .slice(0, 4)
              .map((i) => i.name)
              .join(', ')
          : '';
      setNote(
        [itemsSummary, p.tax && p.tax > 0 ? `Tax: ${currencySymbol}${p.tax}` : '']
          .filter(Boolean)
          .join(' · ')
          .slice(0, 280),
      );

      if (!p.readable || p.totalAmount <= 0) {
        setQualityTip(
          p.qualityTip ||
            'Receipt text looked faint or slightly blurry. Double-check the merchant, date, and amount below or retake in brighter light.',
        );
      } else {
        haptic('success');
      }

      setStep('review');
    } catch (err) {
      haptic('warning');
      setScanError(
        err instanceof Error
          ? err.message
          : 'Could not reach the receipt scanner service. You can retry or complete the fields manually below.',
      );
      setConfidence('low');
      setDate(getTodayIso());
      setStep('review');
    }
  };

  const handleCaptureClick = () => {
    if (!videoRef.current || !videoReady) return;
    haptic('medium');
    try {
      const compressed = compressVideoFrame(videoRef.current);
      void sendToScannerApi(compressed);
    } catch {
      setCameraError('Could not capture frame. Try uploading the receipt from your gallery.');
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    haptic('medium');
    try {
      const compressed = await compressImageFile(file);
      void sendToScannerApi(compressed);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Failed to read the selected photo.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setScanError(null);
    setFieldErrors({});

    const amount = Number(amountStr.replace(/,/g, ''));
    const validated = transactionInputSchema.safeParse({
      type: 'expense',
      amount,
      accountId,
      toAccountId: '',
      category,
      sourceType: '',
      merchant: merchant.trim() || category,
      note: note.trim(),
      date,
      receiptThumb: captured?.thumbDataUrl ?? '',
    });

    if (!validated.success) {
      haptic('warning');
      const nextErrs: Record<string, string> = {};
      for (const issue of validated.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrs[key]) nextErrs[key] = issue.message;
      }
      setFieldErrors(nextErrs);
      setScanError(validated.error.issues[0]?.message ?? 'Please review the highlighted fields.');
      return;
    }

    setSaving(true);
    try {
      await addTransaction(validated.data);
      haptic('success');
      onClose();
    } catch (err) {
      haptic('warning');
      setScanError(err instanceof Error ? err.message : 'Failed to save scanned expense.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenInFullForm = () => {
    if (!onOpenFullForm) return;
    haptic('selection');
    onClose();
    onOpenFullForm({
      type: 'expense',
      amount: amountStr,
      accountId,
      category,
      merchant: merchant.trim(),
      note: note.trim(),
      date,
      receiptThumb: captured?.thumbDataUrl ?? '',
    });
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Scan Bill / Receipt"
      subtitle="Align receipt inside frame or upload from gallery — verify before saving"
    >
      {step === 'camera' && (
        <div className="space-y-4">
          {/* Live Camera Viewfinder with macOS Glass Framing */}
          <div className="relative w-full aspect-[4/3] rounded-[22px] overflow-hidden bg-slate-950 border border-[var(--sw-glass-border)] flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              onLoadedMetadata={() => setVideoReady(true)}
              className={`w-full h-full object-cover transition-opacity duration-200 ${
                cameraActive && videoReady ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {cameraActive && (
              <>
                {/* Top-right camera controls (Switch Camera + Torch) */}
                <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={() => void handleToggleTorch()}
                      aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
                      className="w-9 h-9 rounded-full bg-black/55 backdrop-blur-md text-white flex items-center justify-center active:scale-95 transition"
                    >
                      {torchOn ? (
                        <Flashlight className="w-4 h-4 text-[#FF9F0A]" />
                      ) : (
                        <FlashlightOff className="w-4 h-4" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleToggleCamera}
                    aria-label="Switch camera"
                    className="w-9 h-9 rounded-full bg-black/55 backdrop-blur-md text-white flex items-center justify-center active:scale-95 transition"
                  >
                    <SwitchCamera className="w-4 h-4" />
                  </button>
                </div>

                {/* Precision Corner Reticle Overlay */}
                <div className="absolute inset-5 pointer-events-none">
                  <div className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[#10B981] rounded-tl-xl" />
                  <div className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[#10B981] rounded-tr-xl" />
                  <div className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[#10B981] rounded-bl-xl" />
                  <div className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[#10B981] rounded-br-xl" />

                  <motion.div
                    animate={{ y: ['8%', '86%', '8%'] }}
                    transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute inset-x-3 h-0.5 bg-gradient-to-r from-transparent via-[#10B981] to-transparent opacity-80"
                  />
                </div>

                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-none">
                  <span className="px-3 py-1 rounded-full bg-black/60 backdrop-blur-md text-[11px] font-medium text-white flex items-center gap-1.5 whitespace-nowrap">
                    <Sun className="w-3.5 h-3.5 text-[#FF9F0A]" />
                    Keep total &amp; date sharp in frame
                  </span>
                </div>
              </>
            )}

            {!cameraActive && (
              <div className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-white/60">
                  <Camera className="w-6 h-6" />
                </div>
                <p className="text-xs text-white/80 max-w-[30ch] leading-relaxed">
                  {cameraError || 'Initializing device camera...'}
                </p>
                {cameraError && (
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    className="px-3 py-1.5 rounded-full bg-white/15 text-white text-[11px] font-semibold flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry Camera</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Primary Capture & Gallery Buttons */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!cameraActive || !videoReady}
              onClick={handleCaptureClick}
              className="h-12.5 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.985] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 disabled:opacity-45 transition"
            >
              <Camera className="w-4.5 h-4.5" />
              <span>Capture Bill</span>
            </button>

            <label className="h-12.5 rounded-2xl bg-[var(--sw-field)] hover:bg-[var(--sw-glass-subtle)] border border-[var(--sw-glass-border)] text-ink font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer transition">
              <Upload className="w-4.5 h-4.5 text-[#0A84FF]" />
              <span>Gallery Upload</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleGalleryUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}

      {step === 'scanning' && (
        <div className="py-8 flex flex-col items-center text-center space-y-4">
          {captured && (
            <div className="relative">
              <img
                src={captured.thumbDataUrl}
                alt="Captured receipt"
                className="w-40 h-48 object-cover rounded-2xl border border-[var(--sw-glass-border)] shadow-xl"
              />
              <motion.div
                animate={{ top: ['10%', '85%', '10%'] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute inset-x-2 h-0.5 bg-[#10B981] shadow-[0_0_12px_#10B981]"
              />
            </div>
          )}
          <div className="space-y-1">
            <div className="flex items-center justify-center gap-2 text-sm font-bold text-ink">
              <Loader2 className="w-4.5 h-4.5 animate-spin text-[#10B981]" />
              <span>Extracting merchant, date &amp; total...</span>
            </div>
            <p className="text-xs text-ink-muted">
              Running secure server-side receipt OCR
            </p>
          </div>
        </div>
      )}

      {step === 'review' && (
        <form onSubmit={handleSave} className="space-y-4" noValidate>
          {/* Zoomable Receipt Lightbox */}
          {zoomReceipt && captured && (
            <div className="relative rounded-2xl overflow-hidden border border-[var(--sw-glass-border)] bg-black/90">
              <img
                src={captured.scanDataUrl}
                alt="Full captured receipt"
                className="w-full max-h-72 object-contain"
              />
              <button
                type="button"
                onClick={() => setZoomReceipt(false)}
                aria-label="Close zoomed preview"
                className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Extracted Summary Banner */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)]">
            <div className="flex items-center gap-3 min-w-0">
              {captured && (
                <button
                  type="button"
                  onClick={() => setZoomReceipt((z) => !z)}
                  className="relative group shrink-0"
                  title="Tap to inspect receipt"
                >
                  <img
                    src={captured.thumbDataUrl}
                    alt="Scanned bill thumbnail"
                    className="w-12 h-14 rounded-xl object-cover border border-[var(--sw-glass-border)]"
                  />
                  <span className="absolute inset-0 rounded-xl bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                    <Maximize2 className="w-3.5 h-3.5" />
                  </span>
                </button>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-xs font-bold text-ink flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>Pre-Filled for Validation</span>
                  </p>
                  <span
                    className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                      confidence === 'high'
                        ? 'bg-[#10B981]/15 text-[#10B981]'
                        : confidence === 'medium'
                          ? 'bg-[#0A84FF]/15 text-[#0A84FF]'
                          : 'bg-[#FF9F0A]/18 text-[#FF9F0A]'
                    }`}
                  >
                    {confidence}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted truncate">
                  Tap photo to inspect · verify before saving
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {scanError && captured && (
                <button
                  type="button"
                  onClick={() => void sendToScannerApi(captured)}
                  className="px-2.5 py-1.5 rounded-xl bg-[#0A84FF]/15 text-[#0A84FF] text-[11px] font-semibold flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setStep('camera');
                  void startCamera(facingMode);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-[var(--sw-canvas-elevated)] border border-[var(--sw-glass-border)] text-[11px] font-semibold text-ink-secondary flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retake</span>
              </button>
            </div>
          </div>

          {qualityTip && (
            <div className="flex items-start gap-2 p-3 rounded-2xl bg-[#FF9F0A]/12 border border-[#FF9F0A]/25 text-xs text-ink">
              <Sun className="w-4 h-4 text-[#FF9F0A] shrink-0 mt-0.5" />
              <span>{qualityTip}</span>
            </div>
          )}

          {scanError && (
            <div className="flex items-start gap-2 p-3 rounded-2xl bg-[#FF453A]/12 border border-[#FF453A]/25 text-xs text-[#FF453A]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{scanError}</span>
            </div>
          )}

          {/* Core Extracted Fields: Amount, Date, Merchant */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="scan-amount" className="text-xs font-semibold text-ink-secondary">
                Amount ({currencySymbol})
              </label>
              <input
                id="scan-amount"
                type="number"
                inputMode="decimal"
                step="any"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
                className="glass-input w-full h-11 px-3.5 rounded-2xl text-base font-mono font-bold text-ink"
              />
              {fieldErrors.amount && (
                <p className="text-[11px] text-[#FF453A] font-medium">{fieldErrors.amount}</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="scan-date" className="text-xs font-semibold text-ink-secondary">
                Receipt Date
              </label>
              <input
                id="scan-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="glass-input w-full h-11 px-3 rounded-2xl text-xs font-mono text-ink"
              />
              {fieldErrors.date && (
                <p className="text-[11px] text-[#FF453A] font-medium">{fieldErrors.date}</p>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="scan-merchant" className="text-xs font-semibold text-ink-secondary">
              Merchant / Store
            </label>
            <input
              id="scan-merchant"
              type="text"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="Store or restaurant name"
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-sm font-medium text-ink"
            />
          </div>

          {/* Category + Account Picker with Live Balances */}
          <div className="space-y-1.5">
            <label htmlFor="scan-category" className="text-xs font-semibold text-ink-secondary">
              Category
            </label>
            <select
              id="scan-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="glass-input w-full h-11 px-3.5 rounded-2xl text-xs font-semibold text-ink"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-ink-secondary block">
              Paid From Account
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
                    className={`shrink-0 flex items-center gap-2 px-3 py-2 rounded-2xl border transition text-left ${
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

          {items.length > 0 && (
            <div className="p-3 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Detected Line Items {taxAmount > 0 ? `· Tax ${currencySymbol}${taxAmount}` : ''}
              </p>
              <div className="max-h-24 overflow-y-auto space-y-1 no-scrollbar">
                {items.map((it, idx) => (
                  <div key={`${it.name}-${idx}`} className="flex items-center justify-between text-xs">
                    <span className="text-ink-secondary truncate pr-2">{it.name}</span>
                    <span className="font-mono font-semibold text-ink shrink-0">
                      {currencySymbol}
                      {it.price}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note"
            className="glass-input w-full h-10 px-3.5 rounded-2xl text-xs text-ink"
          />

          <div className="flex items-center gap-2 pt-1">
            {onOpenFullForm && (
              <button
                type="button"
                onClick={handleOpenInFullForm}
                className="h-12 px-3.5 rounded-2xl bg-[var(--sw-field)] border border-[var(--sw-glass-border)] text-xs font-semibold text-ink-secondary flex items-center gap-1.5 shrink-0"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Full Form</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 h-12 rounded-2xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.985] text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4.5 h-4.5" />}
              <span>{saving ? 'Saving expense...' : 'Confirm & Save Expense'}</span>
            </button>
          </div>
        </form>
      )}
    </BottomSheet>
  );
}
