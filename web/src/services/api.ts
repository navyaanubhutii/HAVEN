import {
  Category,
  ExpirySource,
  ExpiryStatus,
  ExtractedScanItem,
  OCRDiagnostics,
  OCRStatusInfo,
  ReceiptMetadata,
  ScanExtractionResult,
  StorageLocation,
} from '../types';
import { addDaysToISO, computeDaysAndStatus, getLocalTodayISO } from './store';

const API_BASE_URL = (window.location.hostname === 'haven-chi-lac.vercel.app'
  ? 'https://haven-backend-2vol.onrender.com'
  : (import.meta as any).env?.VITE_API_URL || 'http://localhost:8000').trim().replace(/\/+$/, '');

export interface ApiStatusResponse {
  isOnline: boolean;
  app?: string;
  version?: string;
  ocrAvailable?: boolean;
}

const CATEGORY_DEFAULT_DAYS: Record<string, number> = {
  Dairy: 5,
  Vegetables: 4,
  Fruits: 6,
  Grains: 180,
  Pulses: 240,
  Bakery: 4,
  Snacks: 60,
  Beverages: 30,
  Spices: 270,
  'Meat & Seafood': 2,
  'Frozen Foods': 90,
  'Household Essentials': 365,
  Household: 365,
  Other: 10,
};

function mapReceiptMeta(raw: any): ReceiptMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    merchantName: raw.merchant_name ?? null,
    purchaseDate: raw.purchase_date ?? null,
    effectivePurchaseDate: raw.effective_purchase_date || getLocalTodayISO(),
    currency: raw.currency ?? null,
    receiptTotal: typeof raw.receipt_total === 'number' ? raw.receipt_total : null,
    totalDiscountDetected: typeof raw.total_discount_detected === 'number' ? raw.total_discount_detected : null,
    linesProcessed: Number(raw.lines_processed) || 0,
    metadataLinesSkipped: Number(raw.metadata_lines_skipped) || 0,
  };
}

function mapDiagnostics(raw: any): OCRDiagnostics | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    engine: raw.engine || 'tesseract',
    tesseractVersion: raw.tesseract_version ?? null,
    language: raw.language || 'eng',
    meanConfidence: typeof raw.mean_confidence === 'number' ? raw.mean_confidence : null,
    linesRecognized: Number(raw.lines_recognized) || 0,
    preprocessingApplied: Array.isArray(raw.preprocessing_applied) ? raw.preprocessing_applied : [],
    imageDimensions: {
      width: Number(raw.image_dimensions?.width) || 0,
      height: Number(raw.image_dimensions?.height) || 0,
    },
    elapsedMs: Number(raw.elapsed_ms) || 0,
  };
}

export const api = {
  baseUrl: API_BASE_URL,

  async healthCheck(): Promise<ApiStatusResponse> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000);
      const res = await fetch(`${API_BASE_URL}/`, { method: 'GET', signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) return { isOnline: false };
      const data = await res.json();
      return {
        isOnline: true,
        app: data.app,
        version: data.version,
        ocrAvailable: Boolean(data.ocr_available),
      };
    } catch {
      return { isOnline: false };
    }
  },

  async getScanStatus(): Promise<OCRStatusInfo | null> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000);
      const res = await fetch(`${API_BASE_URL}/api/scan/status`, { method: 'GET', signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) return null;
      const data = await res.json();
      const ocr = data.ocr || {};
      return {
        available: Boolean(ocr.available),
        engine: ocr.engine || 'tesseract',
        tesseractVersion: ocr.tesseract_version ?? null,
        configuredLanguage: ocr.configured_language || 'eng',
        availableLanguages: Array.isArray(ocr.available_languages) ? ocr.available_languages : [],
        languageInstalled: Boolean(ocr.language_installed),
        opencvAvailable: Boolean(ocr.opencv_available),
        timeoutSeconds: Number(ocr.timeout_seconds) || 15,
        maxScanBytes: Number(data.max_scan_bytes) || 5 * 1024 * 1024,
        message: ocr.message,
      };
    } catch {
      return null;
    }
  },

  async estimateExpiryDays(name: string, category: string, purchaseDate?: string): Promise<number> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const params = new URLSearchParams({ name, category });
      if (purchaseDate) params.set('purchase_date', purchaseDate);
      const res = await fetch(`${API_BASE_URL}/api/expiry/estimate-days?${params.toString()}`, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (typeof data.estimated_days === 'number' && data.estimated_days > 0) {
          return data.estimated_days;
        }
      }
    } catch {
      // Fall back to deterministic category default offline
    }
    return CATEGORY_DEFAULT_DAYS[category] || 10;
  },

  async calculateExpiry(
    expiryDate: string,
    expirySource?: ExpirySource
  ): Promise<{ days_remaining: number | null; status: ExpiryStatus; label: string; color: string }> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`${API_BASE_URL}/api/expiry/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiry_date: expiryDate, expiry_source: expirySource }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Use shared calendar-day helper offline
    }

    const { daysRemaining, status } = computeDaysAndStatus(expiryDate);
    if (daysRemaining === null) {
      return { days_remaining: null, status: 'unknown', label: 'Expiry unknown', color: 'slate' };
    }
    const label =
      daysRemaining < 0
        ? `Expired ${Math.abs(daysRemaining)} day${Math.abs(daysRemaining) !== 1 ? 's' : ''} ago`
        : daysRemaining === 0
        ? 'Expires today'
        : daysRemaining <= 3
        ? `Use within ${daysRemaining} day${daysRemaining !== 1 ? 's' : ''}`
        : `${daysRemaining} days remaining`;

    return {
      days_remaining: daysRemaining,
      status,
      label,
      color: status === 'fresh' ? 'green' : status === 'use_soon' ? 'amber' : 'red',
    };
  },

  /**
   * Upload a receipt (JPEG, PNG, WebP, TXT, CSV) for local Tesseract OCR and parsing.
   * Supports caller cancellation via AbortSignal and never fabricates grocery items.
   */
  async extractScanItems(
    scanType: string,
    file: File,
    options?: { rotation?: number; signal?: AbortSignal }
  ): Promise<ScanExtractionResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90000);

    const onExternalAbort = () => controller.abort();
    if (options?.signal) {
      if (options.signal.aborted) {
        clearTimeout(timeoutId);
        return {
          success: false,
          method: 'cancelled',
          errorCode: 'cancelled',
          message: 'Scan cancelled.',
          detected_items: [],
        };
      }
      options.signal.addEventListener('abort', onExternalAbort);
    }

    try {
      const formData = new FormData();
      formData.append('scan_type', scanType);
      if (options?.rotation) {
        formData.append('rotation', String(options.rotation));
      }
      formData.append('file', file);

      const res = await fetch(`${API_BASE_URL}/api/scan/extract`, {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });

      let result: any = null;
      try {
        result = await res.json();
      } catch {
        result = null;
      }

      if (result && typeof result === 'object') {
        const detected_items: ExtractedScanItem[] = (result.detected_items || [])
          .map((item: any, idx: number): ExtractedScanItem => {
            const category = (item.category || 'Other') as Category;
            const purchaseDate = item.purchase_date || item.purchaseDate || getLocalTodayISO();
            const expiryDate =
              item.expiry_date ||
              item.expiryDate ||
              addDaysToISO(purchaseDate, CATEGORY_DEFAULT_DAYS[category] || 10);
            const ocrConf =
              typeof item.ocr_confidence === 'number' && !Number.isNaN(item.ocr_confidence)
                ? item.ocr_confidence
                : null;
            const rawSource = item.expiry_source || (item.is_estimated_expiry === false ? 'user_entered' : 'estimated');
            const expirySource: ExpirySource =
              rawSource === 'manufacturer_verified' || rawSource === 'user_entered' || rawSource === 'estimated' || rawSource === 'unknown'
                ? rawSource
                : 'estimated';

            return {
              id: `scan-${Date.now()}-${idx}`,
              name: String(item.name || '').trim(),
              normalizedName: item.normalized_name || undefined,
              category,
              categorySource: item.category_source || 'default_other',
              categoryReason: item.category_reason || undefined,
              quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
              unit: item.unit || 'pcs',
              unitPrice: typeof item.unit_price === 'number' ? item.unit_price : null,
              totalPrice: typeof item.total_price === 'number' ? item.total_price : null,
              currency: item.currency ?? null,
              purchaseDate,
              expiryDate,
              expirySource,
              expiryBasis: item.expiry_basis || undefined,
              expiryNote: item.expiry_note || undefined,
              isEstimatedExpiry: expirySource === 'estimated',
              storageLocation: (item.storage_location || item.storageLocation || 'Pantry') as StorageLocation,
              storageSource: item.storage_source || undefined,
              ocrConfidence: ocrConf,
              parseConfidence: item.parse_confidence === 'high' || item.parse_confidence === 'medium' ? item.parse_confidence : 'low',
              parseNotes: Array.isArray(item.parse_notes) ? item.parse_notes : [],
              needsReview: Boolean(item.needs_review),
              rawLine: item.raw_line || undefined,
              duplicateAction: 'add_separate',
            };
          })
          .filter((item: ExtractedScanItem) => item.name.length > 0);

        return {
          success: res.ok && Boolean(result.success) && detected_items.length > 0,
          method: result.method || (res.ok ? 'unknown' : 'error'),
          errorCode: result.error_code ?? null,
          message: result.message || (!res.ok ? 'Receipt could not be processed.' : undefined),
          detected_items,
          receiptMeta: mapReceiptMeta(result.receipt_meta),
          ocrDiagnostics: mapDiagnostics(result.ocr_diagnostics),
          warnings: Array.isArray(result.warnings) ? result.warnings : [],
        };
      }

      return {
        success: false,
        method: 'http_error',
        errorCode: `http_${res.status}`,
        message: `Server returned an unexpected error (HTTP ${res.status}).`,
        detected_items: [],
      };
    } catch (err: any) {
      if (options?.signal?.aborted) {
        return {
          success: false,
          method: 'cancelled',
          errorCode: 'cancelled',
          message: 'Scan cancelled.',
          detected_items: [],
        };
      }
      if (err?.name === 'AbortError') {
        return {
          success: false,
          method: 'timeout',
          errorCode: 'client_timeout',
          message: 'The scan request timed out. Try a smaller or clearer image, or add items manually.',
          detected_items: [],
        };
      }
      return {
        success: false,
        method: 'unavailable',
        errorCode: 'backend_unreachable',
        message: `Cannot reach the HAVEN backend at ${API_BASE_URL}. Start the FastAPI server and try again, or add groceries manually.`,
        detected_items: [],
      };
    } finally {
      clearTimeout(timeoutId);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  },

  async askCopilot(
    accessToken: string,
    payload: {
      question: string;
      inventory_items: unknown[];
      shopping_list: unknown[];
      meal_plan_items: unknown[];
      history_events: unknown[];
      preferences: Record<string, unknown>;
    }
  ): Promise<{
    answer: string;
    claim_type: string;
    tools_used: string[];
    provider: string;
    llm_active: boolean;
    action_suggestion: any;
  } | null> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(`${API_BASE_URL}/api/copilot/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },
};
