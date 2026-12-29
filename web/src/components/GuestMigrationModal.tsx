import React, { useState } from 'react';
import { GuestDataSummary } from '../types';
import { ArrowRight, CheckCircle2, Database, Loader2, ShieldCheck, X } from 'lucide-react';

interface GuestMigrationModalProps {
  householdName: string;
  summary: GuestDataSummary;
  onImport: (clearLocalAfter: boolean) => Promise<void>;
  onKeepSeparate: () => void;
  onSkip: () => void;
}

export const GuestMigrationModal: React.FC<GuestMigrationModalProps> = ({
  householdName,
  summary,
  onImport,
  onKeepSeparate,
  onSkip,
}) => {
  const [clearLocalAfter, setClearLocalAfter] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleImport = async () => {
    setIsImporting(true);
    setError(null);
    try {
      await onImport(clearLocalAfter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Migration failed. Your local data was not changed.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-migration-title"
    >
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-haven-100 dark:bg-haven-900/40 text-haven-700 dark:text-haven-300 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 id="guest-migration-title" className="text-lg font-extrabold text-slate-900 dark:text-white">
                Import local guest items?
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Target household: <span className="font-semibold text-slate-700 dark:text-slate-200">{householdName}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Skip migration for now"
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          We found groceries saved locally in Guest Mode on this browser. Nothing is uploaded automatically — choose how you want to handle them:
        </p>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-linen dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700">
            <div className="text-slate-500 dark:text-slate-400">Pantry items</div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white">{summary.inventoryCount}</div>
          </div>
          <div className="p-3 rounded-2xl bg-linen dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700">
            <div className="text-slate-500 dark:text-slate-400">Shopping items</div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white">{summary.shoppingCount}</div>
          </div>
        </div>

        {summary.duplicateNamesCount > 0 && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {summary.duplicateNamesCount} item{summary.duplicateNamesCount === 1 ? '' : 's'} already exist in your cloud pantry and will be skipped automatically to avoid duplicates.
            </span>
          </div>
        )}

        <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={clearLocalAfter}
            onChange={(e) => setClearLocalAfter(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-haven-600 focus:ring-haven-600"
          />
          <span>Clear local guest items from this browser after verified cloud import</span>
        </label>

        {error && (
          <div role="alert" className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="button"
            disabled={isImporting}
            onClick={handleImport}
            className="w-full py-3 rounded-2xl bg-haven-600 hover:bg-haven-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
          >
            {isImporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Importing to cloud household...</span>
              </>
            ) : (
              <>
                <span>Import my local data</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isImporting}
              onClick={onKeepSeparate}
              className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Keep local separate
            </button>
            <button
              type="button"
              disabled={isImporting}
              onClick={onSkip}
              className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Skip for now
            </button>
          </div>
        </div>

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-haven-600" />
          <span>Idempotent import — safe against duplicate runs</span>
        </div>
      </div>
    </div>
  );
};
