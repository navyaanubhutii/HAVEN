import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { OCRStatusInfo, ScanExtractionResult, ScreenType } from '../types';
import { api } from '../services/api';

interface ScanScreenProps {
  onNavigate: (screen: ScreenType) => void;
  onScanComplete: (result: ScanExtractionResult) => void;
}

type VisionStep = 'capture' | 'preview' | 'processing';

const ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
]);
const ACCEPTED_EXT_REGEX = /\.(jpe?g|png|webp|txt|csv)$/i;
const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp)$/i;
const MAX_CLIENT_BYTES = 5 * 1024 * 1024;

const PROCESSING_STAGES = [
  { id: 'validate', label: 'Validating receipt' },
  { id: 'prepare', label: 'Preparing image' },
  { id: 'ocr', label: 'Recognizing text' },
  { id: 'parse', label: 'Organizing grocery items' },
  { id: 'review', label: 'Preparing review' },
] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const VisionStepBar: React.FC<{ activeIndex: number }> = ({ activeIndex }) => {
  const steps = ['Capture', 'Preview', 'Processing', 'Review', 'Confirm'];
  return (
    <nav aria-label="HAVEN Vision progress" className="w-full">
      <ol className="flex items-center justify-between gap-1.5 sm:gap-2">
        {steps.map((label, idx) => {
          const done = idx < activeIndex;
          const active = idx === activeIndex;
          return (
            <li key={label} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
              <div
                className={`w-full h-1.5 rounded-full hv-step-pill ${
                  done
                    ? 'bg-haven-600 dark:bg-haven-400'
                    : active
                    ? 'bg-haven-800 dark:bg-haven-200'
                    : 'bg-haven-100 dark:bg-slate-800'
                }`}
              />
              <span
                className={`text-[10px] sm:text-[11px] font-semibold truncate ${
                  active
                    ? 'text-haven-900 dark:text-haven-100'
                    : done
                    ? 'text-haven-700 dark:text-haven-300'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
                aria-current={active ? 'step' : undefined}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export const ScanScreen: React.FC<ScanScreenProps> = ({ onNavigate, onScanComplete }) => {
  const [step, setStep] = useState<VisionStep>('capture');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isImageFile, setIsImageFile] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string>('');
  const [rotation, setRotation] = useState<number>(0);
  const [dragOver, setDragOver] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [scanError, setScanError] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [activeStageIdx, setActiveStageIdx] = useState<number>(0);
  const [ocrStatus, setOcrStatus] = useState<OCRStatusInfo | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const abortRef = useRef<AbortController | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let mounted = true;
    api.getScanStatus().then((status) => {
      if (mounted) {
        setOcrStatus(status);
        setStatusLoading(false);
      }
    });
    return () => {
      mounted = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const clearSelection = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setTextPreview('');
    setSelectedFile(null);
    setIsImageFile(false);
    setRotation(0);
    setScanError('');
    setErrorCode(null);
    setValidationError('');
    setActiveStageIdx(0);
    setStep('capture');
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleFileChosen = (file: File) => {
    setValidationError('');
    setScanError('');
    setErrorCode(null);

    const extOk = ACCEPTED_EXT_REGEX.test(file.name);
    const mimeOk = file.type ? ACCEPTED_MIME_TYPES.has(file.type.toLowerCase()) : false;
    if (!extOk && !mimeOk) {
      setValidationError(
        'Unsupported format. Please choose a JPEG, PNG, or WebP receipt photo, or a .txt / .csv receipt file.'
      );
      return;
    }

    if (file.size === 0) {
      setValidationError('This file is empty. Please choose another receipt.');
      return;
    }

    const maxBytes = ocrStatus?.maxScanBytes || MAX_CLIENT_BYTES;
    if (file.size > maxBytes) {
      setValidationError(
        `File is ${formatBytes(file.size)}, which exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`
      );
      return;
    }

    const isImg =
      file.type.startsWith('image/') || IMAGE_EXT_REGEX.test(file.name);

    if (previewUrl) URL.revokeObjectURL(previewUrl);

    setSelectedFile(file);
    setIsImageFile(isImg);
    setRotation(0);

    if (isImg) {
      setPreviewUrl(URL.createObjectURL(file));
      setTextPreview('');
    } else {
      setPreviewUrl(null);
      const reader = new FileReader();
      reader.onload = () => {
        const content = typeof reader.result === 'string' ? reader.result : '';
        setTextPreview(content.slice(0, 1400));
      };
      reader.readAsText(file);
    }

    setStep('preview');
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileChosen(file);
  };

  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  const handleCancelProcessing = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStep('preview');
    setActiveStageIdx(0);
    setScanError('Scan cancelled. You can adjust the receipt or retry whenever ready.');
    setErrorCode('cancelled');
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;

    setScanError('');
    setErrorCode(null);
    setStep('processing');
    // Honest client-side milestone tracking (no fabricated percentages):
    // Step 0 = validating receipt, Step 1 = preparing/sending, Step 2 = awaiting backend OCR/parse
    setActiveStageIdx(0);

    const controller = new AbortController();
    abortRef.current = controller;

    // Brief synchronous-feeling transition into upload stage
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (controller.signal.aborted) return;
    setActiveStageIdx(isImageFile ? 2 : 3);

    let upload = selectedFile;
    if (isImageFile && !ocrStatus?.available) {
      try {
        const { readPhoto } = await import('../services/browserOCR');
        upload = await readPhoto(selectedFile, rotation, controller.signal);
        setActiveStageIdx(3);
      } catch {
        if (!controller.signal.aborted) setScanError('Could not read this photo in your browser. Try a smaller, clearer photo or upload receipt text.');
        return;
      }
    }
    const result = await api.extractScanItems('receipt', upload, {
      rotation: upload === selectedFile && isImageFile ? rotation : 0,
      signal: controller.signal,
    });

    if (controller.signal.aborted) return;
    abortRef.current = null;

    if (result.success && result.detected_items.length > 0) {
      setActiveStageIdx(4);
      await new Promise((resolve) => setTimeout(resolve, 120));
      onScanComplete(result);
      onNavigate('scan-review');
    } else {
      setScanError(
        result.message ||
          'We could not extract any grocery items from this receipt. Try a clearer photo or add items manually.'
      );
      setErrorCode(result.errorCode || 'failed');
    }
  };

  const activeStepIndex = step === 'capture' ? 0 : step === 'preview' ? 1 : 2;

  return (
    <div className="hv-shell space-y-6 pb-28 animate-fade-in">
      {/* Editorial Header */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-haven-600 dark:text-haven-400">
              HAVEN Vision
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-haven-900 dark:text-linen mt-0.5">
              Scan a grocery receipt
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-lg">
              Turn a receipt photo, text, or CSV export into structured pantry candidates — verified by you before anything is saved.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('add-item')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-haven-200 dark:border-haven-800 bg-white dark:bg-slate-900 text-xs font-semibold text-haven-800 dark:text-haven-200 hover:bg-haven-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add manually</span>
          </button>
        </div>

        <VisionStepBar activeIndex={activeStepIndex} />
      </div>

      {/* Live Local Engine Readiness Strip */}
      <div
        role="status"
        className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl text-xs border ${
          statusLoading
            ? 'bg-haven-50/70 dark:bg-slate-900/60 border-haven-100 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            : ocrStatus?.available
            ? 'bg-haven-50 dark:bg-haven-900/30 border-haven-200 dark:border-haven-800 text-haven-900 dark:text-haven-100'
            : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {statusLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-haven-600" />
          ) : ocrStatus?.available ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-haven-600 dark:text-haven-400" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
          <span className="truncate">
            {statusLoading
              ? 'Checking local Tesseract OCR engine...'
              : ocrStatus?.available
              ? `Local OCR ready · Tesseract ${ocrStatus.tesseractVersion || ''} (${ocrStatus.configuredLanguage})${
                  ocrStatus.opencvAvailable ? ' · Enhanced preprocessing' : ''
                }`
              : ocrStatus === null
              ? 'Backend unreachable — start the FastAPI server to scan receipts.'
              : 'Connected · Browser OCR for photos · HAVEN parses receipt text'}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-haven-700 dark:text-haven-300 shrink-0">
          <Lock className="w-3 h-3" />
          Receipt processing
        </span>
      </div>

      {/* Hidden inputs for file upload & mobile camera capture */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.txt,.csv,text/plain,text/csv"
        onChange={handleInputChange}
        className="hidden"
        aria-label="Upload receipt photo, text, or CSV file"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={handleInputChange}
        className="hidden"
        aria-label="Capture receipt photo with camera"
      />

      {/* STEP 1 — CAPTURE */}
      {step === 'capture' && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileChosen(file);
            }}
            className={`hv-card p-6 sm:p-10 text-center transition-colors border-2 border-dashed ${
              dragOver
                ? 'border-haven-600 bg-haven-50/70 dark:bg-haven-900/20'
                : 'border-haven-200 dark:border-haven-800/80'
            }`}
          >
            <div className="w-16 h-16 rounded-2xl bg-haven-900 text-linen flex items-center justify-center mx-auto shadow-md shadow-haven-900/15">
              <Camera className="w-8 h-8 stroke-[1.6]" />
            </div>

            <h2 className="text-xl font-bold text-haven-900 dark:text-linen mt-5">
              Bring your receipt into focus
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">
              Take a well-lit, flat photo of your grocery bill or drop a file here. Optimized for Indian supermarket &amp; quick-commerce receipts.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 mt-6 max-w-md mx-auto">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="flex-1 py-3.5 px-5 rounded-2xl bg-haven-900 hover:bg-haven-800 dark:bg-haven-500 dark:hover:bg-haven-400 text-linen dark:text-charcoal font-bold text-sm shadow-md flex items-center justify-center gap-2 transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>Take Photo</span>
              </button>

              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="flex-1 py-3.5 px-5 rounded-2xl bg-linen dark:bg-slate-800 hover:bg-haven-50 dark:hover:bg-slate-700 border border-haven-200 dark:border-slate-700 text-haven-900 dark:text-linen font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Upload className="w-4 h-4" />
                <span>Upload File</span>
              </button>
            </div>

            {/* Supported formats clearly documented */}
            <div className="mt-6 pt-5 border-t border-haven-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-haven-600 dark:text-haven-400" />
                JPEG, PNG, WebP (up to 5 MB)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-haven-600 dark:text-haven-400" />
                Plain text (.txt) &amp; CSV (.csv)
              </span>
            </div>
          </div>

          {validationError && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Privacy & Tips Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="hv-card p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-haven-50 dark:bg-haven-900/40 text-haven-700 dark:text-haven-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-haven-900 dark:text-linen">Private by design</p>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                  Browser OCR sends extracted text to HAVEN. When server OCR is available, photos are processed on the HAVEN backend.
                </p>
              </div>
            </div>

            <div className="hv-card p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-haven-50 dark:bg-haven-900/40 text-haven-700 dark:text-haven-300 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-haven-900 dark:text-linen">Always human-verified</p>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                  OCR never invents missing groceries. You review names, prices, duplicates, and estimated shelf lives before saving to your pantry.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2 — PREVIEW */}
      {step === 'preview' && selectedFile && (
        <div className="hv-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-haven-900 dark:text-linen truncate">
                {selectedFile.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isImageFile ? 'Receipt photo' : 'Receipt text / CSV'} · {formatBytes(selectedFile.size)}
                {rotation !== 0 ? ` · Rotated ${rotation}°` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {isImageFile && (
                <button
                  type="button"
                  onClick={handleRotate}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-haven-200 dark:border-slate-700 bg-linen dark:bg-slate-800 text-xs font-semibold text-haven-900 dark:text-linen hover:bg-haven-50 dark:hover:bg-slate-700 transition-colors"
                  title="Rotate image 90 degrees clockwise"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-haven-200 dark:border-slate-700 bg-linen dark:bg-slate-800 text-xs font-semibold text-haven-900 dark:text-linen hover:bg-haven-50 dark:hover:bg-slate-700 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Replace</span>
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                aria-label="Cancel and remove receipt"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Preview Canvas */}
          <div className="rounded-2xl bg-linen dark:bg-slate-950/70 border border-haven-100 dark:border-slate-800 p-4 flex items-center justify-center min-h-[260px] max-h-[420px] overflow-hidden">
            {isImageFile && previewUrl ? (
              <img
                src={previewUrl}
                alt="Preview of uploaded grocery receipt"
                style={{ transform: `rotate(${rotation}deg)` }}
                className="max-h-[380px] max-w-full object-contain rounded-lg transition-transform duration-200"
              />
            ) : (
              <pre className="w-full max-h-[360px] overflow-auto text-left text-xs font-mono text-haven-900 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                {textPreview || 'Preparing preview...'}
              </pre>
            )}
          </div>

          {scanError && (
            <div
              role="alert"
              className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{scanError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={clearSelection}
              className="py-3 px-5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleAnalyze}
              className="py-3.5 px-6 rounded-2xl bg-haven-900 hover:bg-haven-800 dark:bg-haven-500 dark:hover:bg-haven-400 text-linen dark:text-charcoal font-bold text-sm shadow-lg shadow-haven-900/15 flex items-center justify-center gap-2 transition-colors"
            >
              <span>Analyze receipt</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3 — PROCESSING (and honest error / retry state) */}
      {step === 'processing' && (
        <div className="hv-card p-6 sm:p-8 space-y-6">
          {!scanError ? (
            <>
              <div className="text-center space-y-2">
                <div className="w-14 h-14 rounded-full bg-haven-50 dark:bg-haven-900/50 text-haven-700 dark:text-haven-300 flex items-center justify-center mx-auto">
                  <Loader2 className="w-7 h-7 animate-spin" />
                </div>
                <h2 className="text-xl font-bold text-haven-900 dark:text-linen">
                  Reading your receipt
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Reading your receipt and preparing the review. Large photos may take a minute.
                </p>
              </div>

              <ol className="space-y-2.5 max-w-sm mx-auto" aria-live="polite">
                {PROCESSING_STAGES.map((stage, idx) => {
                  const completed = idx < activeStageIdx;
                  const current = idx === activeStageIdx;
                  return (
                    <li
                      key={stage.id}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm border ${
                        current
                          ? 'bg-haven-50 dark:bg-haven-900/30 border-haven-300 dark:border-haven-700 text-haven-900 dark:text-linen font-semibold'
                          : completed
                          ? 'bg-white/60 dark:bg-slate-900/40 border-haven-100 dark:border-slate-800 text-haven-700 dark:text-haven-300'
                          : 'bg-transparent border-transparent text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {completed ? (
                        <CheckCircle2 className="w-4 h-4 text-haven-600 dark:text-haven-400 shrink-0" />
                      ) : current ? (
                        <Loader2 className="w-4 h-4 text-haven-700 dark:text-haven-300 animate-spin shrink-0" />
                      ) : (
                        <span className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-700 shrink-0" />
                      )}
                      <span>{stage.label}</span>
                    </li>
                  );
                })}
              </ol>

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={handleCancelProcessing}
                  className="py-2.5 px-5 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Cancel scan
                </button>
              </div>
            </>
          ) : (
            <div className="text-center space-y-5 max-w-md mx-auto">
              <div className="w-14 h-14 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto">
                <AlertCircle className="w-7 h-7" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-haven-900 dark:text-linen">
                  Receipt could not be read
                </h2>
                <p role="alert" className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {scanError}
                </p>
                {errorCode && (
                  <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 pt-1">
                    Status code: {errorCode}
                  </p>
                )}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 bg-linen dark:bg-slate-900/70 rounded-2xl p-3 border border-haven-100 dark:border-slate-800">
                HAVEN never substitutes demo or guessed groceries when recognition fails. You can retry with a clearer image or add items manually.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
                <button
                  type="button"
                  onClick={handleAnalyze}
                  className="py-3 px-5 rounded-2xl bg-haven-900 hover:bg-haven-800 dark:bg-haven-500 dark:hover:bg-haven-400 text-linen dark:text-charcoal font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Retry scan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep('preview')}
                  className="py-3 px-5 rounded-2xl border border-haven-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-haven-900 dark:text-linen font-semibold text-xs sm:text-sm transition-colors hover:bg-haven-50 dark:hover:bg-slate-700"
                >
                  Adjust image
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('add-item')}
                  className="py-3 px-5 rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs sm:text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Add manually
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
