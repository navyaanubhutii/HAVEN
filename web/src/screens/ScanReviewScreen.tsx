import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Package,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ALL_CATEGORIES,
  COMMON_UNITS,
  Category,
  DuplicateAction,
  ExtractedScanItem,
  InventoryItem,
  OCRDiagnostics,
  ReceiptMetadata,
  STORAGE_LOCATIONS,
  ScanCommitOperation,
  ScreenType,
  StorageLocation,
} from '../types';
import {
  addDaysToISO,
  findPotentialDuplicates,
  getLocalTodayISO,
  isValidISODate,
} from '../services/store';
import { VisionStepBar } from './ScanScreen';

interface ScanReviewScreenProps {
  pendingItems: ExtractedScanItem[];
  existingInventory: InventoryItem[];
  receiptMeta?: ReceiptMetadata | null;
  ocrDiagnostics?: OCRDiagnostics | null;
  warnings?: string[];
  method?: string;
  onNavigate: (screen: ScreenType) => void;
  onConfirmAddToPantry: (operations: ScanCommitOperation[]) =>
    | {
        addedCount: number;
        combinedCount: number;
        skippedCount: number;
      }
    | Promise<{
        addedCount: number;
        combinedCount: number;
        skippedCount: number;
      }>;
}

type ReviewStep = 'review' | 'confirm' | 'success';

function formatCurrency(amount: number | null | undefined, currency?: string | null): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  const symbol = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '';
  return `${symbol}${amount.toFixed(2)}`;
}

function getOcrConfidenceBadge(conf: number | null) {
  if (conf === null) {
    return {
      label: 'Direct text',
      cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
      title: 'Parsed directly from text or CSV input; no OCR required.',
    };
  }
  const pct = Math.round(conf * 100);
  if (conf >= 0.85) {
    return {
      label: `OCR ${pct}%`,
      cls: 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      title: 'Measured mean word confidence reported by Tesseract OCR.',
    };
  }
  if (conf >= 0.65) {
    return {
      label: `OCR ${pct}%`,
      cls: 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      title: 'Moderate Tesseract OCR confidence — double-check spelling and numbers.',
    };
  }
  return {
    label: `OCR ${pct}% (low)`,
    cls: 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    title: 'Low Tesseract OCR confidence — verify carefully against your receipt.',
  };
}

function getParseBadge(level: ExtractedScanItem['parseConfidence']) {
  if (level === 'high') {
    return {
      label: 'Parsed cleanly',
      cls: 'bg-haven-50 text-haven-800 border border-haven-200 dark:bg-haven-900/40 dark:text-haven-200 dark:border-haven-800',
    };
  }
  if (level === 'medium') {
    return {
      label: 'Check fields',
      cls: 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
    };
  }
  return {
    label: 'Uncertain parse',
    cls: 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800',
  };
}

export const ScanReviewScreen: React.FC<ScanReviewScreenProps> = ({
  pendingItems,
  existingInventory,
  receiptMeta,
  ocrDiagnostics,
  warnings = [],
  method,
  onNavigate,
  onConfirmAddToPantry,
}) => {
  const [items, setItems] = useState<ExtractedScanItem[]>(() =>
    pendingItems.map((item, idx) => ({
      ...item,
      id: item.id || `review-${idx}-${Date.now()}`,
      duplicateAction: item.duplicateAction || 'add_separate',
    }))
  );
  const [step, setStep] = useState<ReviewStep>('review');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<Category>('Other');
  const [newQty, setNewQty] = useState<number>(1);
  const [newUnit, setNewUnit] = useState<string>('pcs');
  const [newPrice, setNewPrice] = useState<string>('');
  const [newStorage, setNewStorage] = useState<StorageLocation>('Pantry');
  const [newExpiry, setNewExpiry] = useState<string>(addDaysToISO(getLocalTodayISO(), 7));
  const [formError, setFormError] = useState('');
  const [commitSummary, setCommitSummary] = useState<{
    addedCount: number;
    combinedCount: number;
    skippedCount: number;
  } | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);
  const committedRef = useRef(false);

  // Detect potential duplicates dynamically as the user edits names/units/dates
  const duplicatesByIndex = useMemo(
    () => items.map((item) => findPotentialDuplicates(item, existingInventory)),
    [items, existingInventory]
  );

  const handleUpdateItem = (index: number, patch: Partial<ExtractedScanItem>) => {
    setItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleDuplicateDecision = (
    index: number,
    action: DuplicateAction,
    targetItemId?: string
  ) => {
    handleUpdateItem(index, {
      duplicateAction: action,
      duplicateTargetId: targetItemId,
      confirmedDifferentExpiryMerge: false,
    });
  };

  const handleAddManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!newName.trim()) {
      setFormError('Enter a product name.');
      return;
    }
    if (newQty <= 0) {
      setFormError('Quantity must be greater than zero.');
      return;
    }
    const today = receiptMeta?.effectivePurchaseDate || getLocalTodayISO();
    const added: ExtractedScanItem = {
      id: `manual-review-${Date.now()}`,
      name: newName.trim(),
      category: newCategory,
      categorySource: 'user_selected',
      quantity: newQty,
      unit: newUnit,
      totalPrice: newPrice ? parseFloat(newPrice) : null,
      unitPrice: newPrice ? parseFloat(newPrice) : null,
      currency: receiptMeta?.currency || 'INR',
      purchaseDate: today,
      expiryDate: newExpiry || addDaysToISO(today, 7),
      expirySource: 'user_entered',
      isEstimatedExpiry: false,
      storageLocation: newStorage,
      ocrConfidence: null,
      parseConfidence: 'high',
      parseNotes: ['Added manually during review'],
      needsReview: false,
      duplicateAction: 'add_separate',
    };
    setItems((prev) => [...prev, added]);
    setNewName('');
    setNewPrice('');
    setNewQty(1);
    setShowAddForm(false);
  };

  const summary = useMemo(() => {
    let toAdd = 0;
    let toCombine = 0;
    let toSkip = 0;
    let estimatedCount = 0;
    let missingConfirmMerge = 0;

    items.forEach((item, idx) => {
      const action = item.duplicateAction || 'add_separate';
      const dups = duplicatesByIndex[idx] || [];
      if (action === 'skip') {
        toSkip += 1;
        return;
      }
      if (item.expirySource === 'estimated') estimatedCount += 1;
      if (action === 'combine') {
        const target = dups.find((d) => d.existingItem.id === item.duplicateTargetId) || dups[0];
        if (target && target.unitsCompatible) {
          if (target.differentExpiry && !item.confirmedDifferentExpiryMerge) {
            missingConfirmMerge += 1;
          }
          toCombine += 1;
        } else {
          toAdd += 1;
        }
      } else {
        toAdd += 1;
      }
    });

    const invalidNames = items.some((it) => it.duplicateAction !== 'skip' && !it.name.trim());
    const invalidDates = items.some(
      (it) =>
        it.duplicateAction !== 'skip' &&
        it.expiryDate &&
        it.expirySource !== 'unknown' &&
        !isValidISODate(it.expiryDate)
    );

    return { toAdd, toCombine, toSkip, estimatedCount, missingConfirmMerge, invalidNames, invalidDates };
  }, [items, duplicatesByIndex]);

  const handleProceedToConfirm = () => {
    setFormError('');
    if (summary.invalidNames) {
      setFormError('Every non-skipped item needs a product name.');
      return;
    }
    if (summary.invalidDates) {
      setFormError('Fix invalid expiry dates before continuing.');
      return;
    }
    if (summary.missingConfirmMerge > 0) {
      setFormError('Confirm merging items with different expiration dates, or switch them to "Add separate batch".');
      return;
    }
    setStep('confirm');
  };

  const handleFinalCommit = async () => {
    if (committedRef.current || isCommitting) return;
    committedRef.current = true;
    setIsCommitting(true);
    setFormError('');

    const operations: ScanCommitOperation[] = items.map((item, idx) => {
      const dups = duplicatesByIndex[idx] || [];
      const chosenTarget =
        item.duplicateAction === 'combine'
          ? dups.find((d) => d.existingItem.id === item.duplicateTargetId) || dups[0]
          : undefined;
      return {
        action:
          item.duplicateAction === 'combine' && chosenTarget?.unitsCompatible
            ? 'combine'
            : item.duplicateAction === 'skip'
            ? 'skip'
            : 'add_separate',
        item,
        targetItemId: chosenTarget?.existingItem.id,
        confirmedDifferentExpiryMerge: Boolean(item.confirmedDifferentExpiryMerge),
      };
    });

    try {
      const result = await onConfirmAddToPantry(operations);
      setCommitSummary(result);
      setIsCommitting(false);
      setStep('success');
    } catch (err) {
      committedRef.current = false;
      setIsCommitting(false);
      setFormError(
        err instanceof Error
          ? err.message
          : 'Failed to save items to your pantry. Nothing was lost — please retry.'
      );
      setStep('review');
    }
  };

  // Empty state guard when user navigated to scan-review with nothing scanned
  if (pendingItems.length === 0 && items.length === 0 && step === 'review') {
    return (
      <div className="hv-shell space-y-6 pb-28 animate-fade-in">
        <VisionStepBar activeIndex={3} />
        <div className="hv-card p-8 text-center space-y-4">
          <Package className="w-10 h-10 text-haven-600 mx-auto" />
          <h1 className="text-xl font-bold text-haven-900 dark:text-linen">
            No scanned items waiting for review
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Scan a receipt photo or upload a text/CSV receipt first, or add groceries manually.
          </p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('scan')}
              className="py-2.5 px-5 rounded-2xl bg-haven-900 text-linen font-bold text-xs sm:text-sm"
            >
              Go to HAVEN Vision
            </button>
            <button
              type="button"
              onClick={() => onNavigate('add-item')}
              className="py-2.5 px-5 rounded-2xl border border-haven-200 dark:border-slate-700 text-xs sm:text-sm font-semibold"
            >
              Add manually
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STEP 5 — SUCCESS
  if (step === 'success' && commitSummary) {
    return (
      <div className="hv-shell space-y-6 pb-28 animate-fade-in">
        <VisionStepBar activeIndex={4} />
        <div className="hv-card p-8 sm:p-10 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-haven-100 dark:bg-haven-900/60 text-haven-700 dark:text-haven-300 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-haven-600 dark:text-haven-400">
              Pantry updated
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-haven-900 dark:text-linen">
              Your home, remembered.
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Added <strong>{commitSummary.addedCount}</strong> new item{commitSummary.addedCount !== 1 ? 's' : ''}
              {commitSummary.combinedCount > 0 ? `, combined ${commitSummary.combinedCount}` : ''}
              {commitSummary.skippedCount > 0 ? `, skipped ${commitSummary.skippedCount}` : ''}.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('pantry')}
              className="py-3.5 px-6 rounded-2xl bg-haven-900 hover:bg-haven-800 dark:bg-haven-500 dark:hover:bg-haven-400 text-linen dark:text-charcoal font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <span>Open Pantry</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('scan')}
              className="py-3.5 px-6 rounded-2xl border border-haven-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-haven-900 dark:text-linen font-semibold text-sm transition-colors hover:bg-haven-50 dark:hover:bg-slate-700"
            >
              Scan another receipt
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STEP 5 — CONFIRMATION
  if (step === 'confirm') {
    const activeItems = items.filter((it) => it.duplicateAction !== 'skip');
    return (
      <div className="hv-shell space-y-6 pb-28 animate-fade-in">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setStep('review')}
              className="p-2 rounded-xl border border-haven-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-haven-900 dark:text-linen hover:bg-haven-50 dark:hover:bg-slate-800"
              aria-label="Back to review"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-haven-600 dark:text-haven-400">
                Final confirmation
              </p>
              <h1 className="text-2xl font-extrabold text-haven-900 dark:text-linen">
                Confirm pantry update
              </h1>
            </div>
          </div>
          <VisionStepBar activeIndex={4} />
        </div>

        <div className="hv-hero-strip p-5 sm:p-6">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-2xl sm:text-3xl font-extrabold">{summary.toAdd}</div>
              <div className="text-[11px] text-haven-100/80 mt-0.5">New batches</div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-extrabold">{summary.toCombine}</div>
              <div className="text-[11px] text-haven-100/80 mt-0.5">Combined</div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-extrabold">{summary.toSkip}</div>
              <div className="text-[11px] text-haven-100/80 mt-0.5">Skipped</div>
            </div>
          </div>
        </div>

        {summary.estimatedCount > 0 && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>{summary.estimatedCount}</strong> item{summary.estimatedCount !== 1 ? 's use' : ' uses'} an estimated shelf life — not a manufacturer-verified date. Always check product labels before consuming.
            </span>
          </div>
        )}

        <div className="hv-card divide-y divide-haven-100 dark:divide-slate-800 overflow-hidden">
          {activeItems.map((item) => (
            <div key={item.id} className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
              <div className="min-w-0">
                <p className="font-bold text-haven-900 dark:text-linen truncate">{item.name}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {item.quantity} {item.unit} · {item.category} · {item.storageLocation}
                  {item.duplicateAction === 'combine' ? ' · Combine with existing' : ''}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-semibold text-haven-800 dark:text-haven-200">{item.expiryDate || 'Unknown'}</p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {item.expirySource === 'estimated'
                    ? 'Estimated'
                    : item.expirySource === 'user_entered'
                    ? 'User entered'
                    : item.expirySource === 'manufacturer_verified'
                    ? 'Label verified'
                    : 'Unknown'}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-3">
          <button
            type="button"
            onClick={() => setStep('review')}
            className="py-3.5 px-5 rounded-2xl border border-haven-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-haven-900 dark:text-linen font-semibold text-sm"
          >
            Back to edits
          </button>
          <button
            type="button"
            onClick={handleFinalCommit}
            disabled={isCommitting || activeItems.length === 0}
            className="flex-1 py-3.5 px-6 rounded-2xl bg-haven-900 hover:bg-haven-800 dark:bg-haven-500 dark:hover:bg-haven-400 disabled:opacity-50 text-linen dark:text-charcoal font-bold text-sm shadow-lg shadow-haven-900/20 flex items-center justify-center gap-2 transition-colors"
          >
            <Check className="w-4 h-4" />
            <span>
              {isCommitting
                ? 'Saving...'
                : `Confirm & update ${activeItems.length} item${activeItems.length !== 1 ? 's' : ''}`}
            </span>
          </button>
        </div>
      </div>
    );
  }

  // STEP 4 — REVIEW
  return (
    <div className="hv-shell space-y-5 pb-28 animate-fade-in">
      {/* Header */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('scan')}
              className="p-2 rounded-xl border border-haven-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-haven-900 dark:text-linen hover:bg-haven-50 dark:hover:bg-slate-800"
              aria-label="Back to scan screen"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-haven-600 dark:text-haven-400">
                Review extracted items
              </p>
              <h1 className="text-xl sm:text-2xl font-extrabold text-haven-900 dark:text-linen">
                {items.length} item{items.length !== 1 ? 's' : ''} ready to check
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-haven-200 dark:border-haven-800 bg-white dark:bg-slate-900 text-xs font-semibold text-haven-800 dark:text-haven-200 hover:bg-haven-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add missing item</span>
          </button>
        </div>

        <VisionStepBar activeIndex={3} />
      </div>

      {/* Receipt Metadata Summary */}
      {(receiptMeta || ocrDiagnostics) && (
        <div className="hv-card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {receiptMeta?.merchantName && (
              <span className="font-bold text-haven-900 dark:text-linen">
                {receiptMeta.merchantName}
              </span>
            )}
            {receiptMeta?.purchaseDate && (
              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                <Calendar className="w-3.5 h-3.5 text-haven-600 dark:text-haven-400" />
                {receiptMeta.purchaseDate}
              </span>
            )}
            {receiptMeta?.receiptTotal !== null && receiptMeta?.receiptTotal !== undefined && (
              <span className="font-semibold text-haven-800 dark:text-haven-200">
                Receipt total: {formatCurrency(receiptMeta.receiptTotal, receiptMeta.currency)}
              </span>
            )}
            {receiptMeta?.totalDiscountDetected ? (
              <span className="text-emerald-700 dark:text-emerald-400">
                Discount: {formatCurrency(receiptMeta.totalDiscountDetected, receiptMeta.currency)}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ocrDiagnostics && ocrDiagnostics.meanConfidence !== null ? (
              <span className="px-2.5 py-1 rounded-full bg-haven-50 dark:bg-haven-900/40 text-haven-800 dark:text-haven-200 font-semibold text-[11px]">
                Mean OCR {Math.round(ocrDiagnostics.meanConfidence * 100)}%
              </span>
            ) : method ? (
              <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold text-[11px]">
                {method === 'receipt_csv_parser' ? 'CSV import' : method === 'receipt_text_parser' ? 'Text import' : 'Local OCR'}
              </span>
            ) : null}
          </div>
        </div>
      )}

      {/* Warnings Banner */}
      {warnings.length > 0 && (
        <div
          role="status"
          className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-3.5 space-y-1 text-xs text-amber-900 dark:text-amber-200"
        >
          {warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* Honest Provenance Explainer */}
      <div className="flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-haven-50 dark:bg-haven-900/25 border border-haven-100 dark:border-haven-800/70 text-xs text-haven-900 dark:text-haven-100">
        <ShieldCheck className="w-4 h-4 text-haven-600 dark:text-haven-400 shrink-0 mt-0.5" />
        <span>
          <strong>Transparent confidence:</strong> OCR scores come directly from Tesseract. Categories and shelf-life dates are rule-based suggestions — editing an expiry date marks it as user-entered.
        </span>
      </div>

      {/* Add Missing Item Inline Form */}
      {showAddForm && (
        <form onSubmit={handleAddManualItem} className="hv-card p-4 sm:p-5 space-y-3 border-haven-300 dark:border-haven-700">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-haven-900 dark:text-linen">Add missing grocery item</h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Product name (e.g. Amul Paneer 200g)"
              className="sm:col-span-2 px-3 py-2.5 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
              required
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as Category)}
              className="px-3 py-2.5 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
            >
              {ALL_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={newQty}
                onChange={(e) => setNewQty(parseFloat(e.target.value) || 1)}
                className="w-24 px-3 py-2.5 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
              />
              <select
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                className="flex-1 px-3 py-2.5 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
              >
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
            <input
              type="number"
              step="0.01"
              min="0"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              placeholder="Total price (optional)"
              className="px-3 py-2.5 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
            />
            <select
              value={newStorage}
              onChange={(e) => setNewStorage(e.target.value as StorageLocation)}
              className="px-3 py-2.5 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
            >
              {STORAGE_LOCATIONS.map((loc) => (
                <option key={loc} value={loc}>{loc}</option>
              ))}
            </select>
            <input
              type="date"
              value={newExpiry}
              onChange={(e) => setNewExpiry(e.target.value)}
              className="sm:col-span-2 px-3 py-2.5 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="py-2 px-4 rounded-xl bg-haven-900 text-linen font-bold text-xs"
            >
              Add to review list
            </button>
          </div>
        </form>
      )}

      {/* Editable Item Cards */}
      <div className="space-y-3.5">
        {items.map((item, idx) => {
          const ocrBadge = getOcrConfidenceBadge(item.ocrConfidence);
          const parseBadge = getParseBadge(item.parseConfidence);
          const dups = duplicatesByIndex[idx] || [];
          const topDup = dups[0];
          const isSkipped = item.duplicateAction === 'skip';
          const needsAttention = Boolean(item.needsReview) || item.parseConfidence !== 'high';

          return (
            <div
              key={item.id || idx}
              className={`hv-card p-4 sm:p-5 space-y-3.5 transition-opacity ${
                isSkipped
                  ? 'opacity-55'
                  : needsAttention
                  ? 'border-l-4 border-l-amber-400 dark:border-l-amber-500'
                  : 'border-l-4 border-l-haven-500'
              }`}
            >
              {/* Top Row: Editable Name + Remove */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0 space-y-2">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => handleUpdateItem(idx, { name: e.target.value })}
                    aria-label={`Product name for item ${idx + 1}`}
                    className="w-full font-bold text-sm sm:text-base text-haven-900 dark:text-linen bg-transparent border-b border-haven-200/70 dark:border-slate-700 focus:border-haven-600 focus:outline-none pb-1"
                  />

                  {/* Separate Honest Confidence & Provenance Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                    <span className={`px-2 py-0.5 rounded-full ${ocrBadge.cls}`} title={ocrBadge.title}>
                      {ocrBadge.label}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full ${parseBadge.cls}`}>
                      {parseBadge.label}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-haven-50 dark:bg-slate-800 text-haven-700 dark:text-haven-300">
                      {item.categorySource === 'user_selected'
                        ? 'Category: User'
                        : item.categorySource === 'default_other'
                        ? 'Category: Needs review'
                        : `Category: Suggested (${item.categorySource === 'csv_column' ? 'CSV' : 'rule'})`}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                        item.expirySource === 'estimated'
                          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {item.expirySource === 'estimated' && <Sparkles className="w-2.5 h-2.5" />}
                      {item.expirySource === 'estimated'
                        ? 'Expiry: Estimated'
                        : item.expirySource === 'manufacturer_verified'
                        ? 'Expiry: Label verified'
                        : 'Expiry: User entered'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveItem(idx)}
                  aria-label={`Remove ${item.name}`}
                  className="p-2 rounded-xl text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* Parse Notes for Uncertain Items */}
              {item.parseNotes && item.parseNotes.length > 0 && needsAttention && (
                <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl px-3 py-1.5">
                  {item.parseNotes.join(' · ')}
                </p>
              )}

              {/* Editable Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs pt-2 border-t border-haven-100 dark:border-slate-800">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Category
                  </label>
                  <select
                    value={item.category}
                    onChange={(e) =>
                      handleUpdateItem(idx, {
                        category: e.target.value as Category,
                        categorySource: 'user_selected',
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700 font-medium"
                  >
                    {ALL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Quantity &amp; Unit
                  </label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={item.quantity}
                      onChange={(e) =>
                        handleUpdateItem(idx, {
                          quantity: Math.max(0.01, parseFloat(e.target.value) || 1),
                        })
                      }
                      className="w-16 px-2 py-2 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700 font-semibold"
                    />
                    <select
                      value={item.unit}
                      onChange={(e) => handleUpdateItem(idx, { unit: e.target.value })}
                      className="flex-1 min-w-0 px-1.5 py-2 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
                    >
                      {!COMMON_UNITS.includes(item.unit) && (
                        <option value={item.unit}>{item.unit}</option>
                      )}
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Price ({item.currency || receiptMeta?.currency || '₹'})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={item.totalPrice ?? ''}
                    placeholder="—"
                    onChange={(e) =>
                      handleUpdateItem(idx, {
                        totalPrice: e.target.value === '' ? null : Math.max(0, parseFloat(e.target.value) || 0),
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700 font-semibold"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Storage
                  </label>
                  <select
                    value={item.storageLocation}
                    onChange={(e) =>
                      handleUpdateItem(idx, {
                        storageLocation: e.target.value as StorageLocation,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
                  >
                    {STORAGE_LOCATIONS.map((loc) => (
                      <option key={loc} value={loc}>{loc}</option>
                    ))}
                  </select>
                </div>

                <div className="col-span-1 sm:col-span-2">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Purchase Date
                  </label>
                  <input
                    type="date"
                    value={item.purchaseDate}
                    onChange={(e) => handleUpdateItem(idx, { purchaseDate: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700"
                  />
                </div>

                <div className="col-span-1 sm:col-span-2">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Expiry Date {item.expirySource === 'estimated' ? '(estimated)' : '(user entered)'}
                  </label>
                  <input
                    type="date"
                    value={item.expiryDate}
                    onChange={(e) =>
                      handleUpdateItem(idx, {
                        expiryDate: e.target.value,
                        expirySource: e.target.value ? 'user_entered' : 'unknown',
                        isEstimatedExpiry: false,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl bg-linen dark:bg-slate-900 border border-haven-200 dark:border-slate-700 font-semibold"
                  />
                </div>
              </div>

              {/* Duplicate Detection Resolution UI */}
              {topDup && (
                <div className="rounded-2xl border border-haven-200 dark:border-haven-700 bg-haven-50/70 dark:bg-haven-950/70 p-3 space-y-2.5 text-xs">
                  <div className="flex items-start gap-2">
                    <Copy className="w-4 h-4 text-haven-700 dark:text-haven-300 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="font-bold text-haven-900 dark:text-linen">
                        Possible match in pantry: {topDup.existingItem.name}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-haven-200/80">
                        Existing: {topDup.existingItem.quantity} {topDup.existingItem.unit} · {topDup.existingItem.storageLocation} · exp {topDup.existingItem.expiryDate} ({topDup.reason})
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleDuplicateDecision(idx, 'add_separate', topDup.existingItem.id)}
                      className={`px-3 py-1.5 rounded-full font-semibold transition-colors ${
                        (item.duplicateAction || 'add_separate') === 'add_separate'
                          ? 'bg-haven-900 text-linen dark:bg-haven-500 dark:text-charcoal'
                          : 'bg-white dark:bg-slate-800 border border-haven-200 dark:border-slate-700 text-haven-800 dark:text-haven-200'
                      }`}
                    >
                      Add separate batch
                    </button>

                    <button
                      type="button"
                      disabled={!topDup.unitsCompatible}
                      onClick={() => handleDuplicateDecision(idx, 'combine', topDup.existingItem.id)}
                      title={
                        topDup.unitsCompatible
                          ? 'Add this quantity to the existing inventory entry'
                          : `Units (${item.unit} vs ${topDup.existingItem.unit}) are incompatible`
                      }
                      className={`px-3 py-1.5 rounded-full font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        item.duplicateAction === 'combine'
                          ? 'bg-haven-900 text-linen dark:bg-haven-500 dark:text-charcoal'
                          : 'bg-white dark:bg-slate-800 border border-haven-200 dark:border-slate-700 text-haven-800 dark:text-haven-200'
                      }`}
                    >
                      Combine quantities
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDuplicateDecision(idx, 'skip', topDup.existingItem.id)}
                      className={`px-3 py-1.5 rounded-full font-semibold transition-colors ${
                        item.duplicateAction === 'skip'
                          ? 'bg-slate-700 text-white'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Skip item
                    </button>
                  </div>

                  {item.duplicateAction === 'combine' && topDup.differentExpiry && (
                    <label className="flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 rounded-xl p-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.confirmedDifferentExpiryMerge)}
                        onChange={(e) =>
                          handleUpdateItem(idx, { confirmedDifferentExpiryMerge: e.target.checked })
                        }
                        className="mt-0.5 accent-haven-600"
                      />
                      <span>
                        These items have different expiry dates ({item.expiryDate} vs {topDup.existingItem.expiryDate}). I confirm combining them and keeping the earlier date for safety.
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-800 dark:text-red-200"
        >
          {formError}
        </div>
      )}

      {/* Sticky-style Action Footer */}
      <div className="pt-2 flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={() => onNavigate('scan')}
          className="py-3.5 px-5 rounded-2xl border border-haven-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-haven-900 dark:text-linen font-semibold text-sm"
        >
          Rescan receipt
        </button>
        <button
          type="button"
          onClick={handleProceedToConfirm}
          disabled={summary.toAdd + summary.toCombine === 0}
          className="flex-1 py-3.5 px-6 rounded-2xl bg-haven-900 hover:bg-haven-800 dark:bg-haven-500 dark:hover:bg-haven-400 disabled:opacity-50 text-linen dark:text-charcoal font-bold text-sm shadow-lg shadow-haven-900/20 flex items-center justify-center gap-2 transition-colors"
        >
          <span>
            Review summary ({summary.toAdd + summary.toCombine} item{summary.toAdd + summary.toCombine !== 1 ? 's' : ''})
          </span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
