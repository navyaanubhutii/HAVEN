import { WasteTrend } from "../components/WasteTrend";
import type { WasteHistoryItem } from "../types";
import React from 'react';
import { InsightsData, PredictionReport, ScreenType } from '../types';
import {
  AlertTriangle,
  Award,
  Clock,
  HeartPulse,
  Info,
  Leaf,
  PackageCheck,
  Repeat,
  ShieldAlert,
  TrendingDown,
} from 'lucide-react';

interface InsightsScreenProps {
  events?: WasteHistoryItem[];
  insights: InsightsData & { hasData?: boolean; hasExplicitPrice?: boolean };
  predictions?: PredictionReport;
  onNavigate: (screen: ScreenType) => void;
}

export const InsightsScreen: React.FC<InsightsScreenProps> = ({
  insights,
  events = [],
  predictions,
  onNavigate,
}) => {
  const hasLoggedData = insights.itemsRescuedCount > 0 || insights.itemsWastedCount > 0;

  return (
    <div className="space-y-5 pb-24 animate-fade-in max-w-2xl mx-auto">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          Household Insights & Predictions
        </h1>
        <p className="text-xs text-slate-500">
          Consumption analytics, waste tracking, and explainable grocery replenishment predictions
        </p>
      </div>
      <WasteTrend events={events} />

      {/* Predictive Grocery Intelligence Section */}
      {predictions && (
        <div className="glass-panel p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Predictive Grocery Intelligence
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">{predictions.message}</p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-haven-100 dark:bg-haven-900 text-haven-700 dark:text-haven-300 text-[10px] font-bold uppercase">
              {predictions.dataSufficiency} data
            </span>
          </div>

          {predictions.predictions.length === 0 ? (
            <div className="p-3.5 rounded-2xl bg-linen dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
              <Info className="w-4 h-4 text-haven-600 shrink-0" />
              <span>
                More consumption history is required before estimating exact run-out dates. Mark items as Used or Wasted in your Pantry over time.
              </span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {predictions.predictions.slice(0, 5).map((pred) => (
                <div
                  key={pred.normalizedName}
                  className="p-3.5 rounded-2xl bg-white/70 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-slate-900 dark:text-white">
                      {pred.name}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold capitalize">
                      {pred.confidence} confidence
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-haven-700 dark:text-haven-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{pred.prediction}</span>
                    {pred.recommendedShoppingDate && (
                      <span className="text-slate-400 font-normal">
                        · Shop by {pred.recommendedShoppingDate}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">{pred.explanation}</p>
                </div>
              ))}
            </div>
          )}

          {predictions.overbuyingAlerts.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 space-y-1.5">
              <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>Potential Overbuying Detected</span>
              </div>
              {predictions.overbuyingAlerts.map((alert, i) => (
                <p key={i} className="text-xs text-amber-800 dark:text-amber-300">
                  <strong>{alert.name}:</strong> {alert.reason} {alert.suggestion}
                </p>
              ))}
            </div>
          )}

          {(predictions.frequentlyPurchased.length > 0 || predictions.frequentlyWasted.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {predictions.frequentlyPurchased.length > 0 && (
                <div className="p-3 rounded-2xl bg-white/60 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                  <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Repeat className="w-3.5 h-3.5 text-haven-600" />
                    <span>Frequently Purchased</span>
                  </div>
                  {predictions.frequentlyPurchased.slice(0, 3).map((fp, i) => (
                    <div key={i} className="flex justify-between text-slate-500">
                      <span>{fp.name}</span>
                      <span className="font-semibold">{fp.purchaseCount}x</span>
                    </div>
                  ))}
                </div>
              )}
              {predictions.frequentlyWasted.length > 0 && (
                <div className="p-3 rounded-2xl bg-white/60 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                  <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    <span>Frequently Wasted</span>
                  </div>
                  {predictions.frequentlyWasted.slice(0, 3).map((fw, i) => (
                    <div key={i} className="flex justify-between text-slate-500">
                      <span>{fw.name}</span>
                      <span className="font-semibold">{fw.wastedCount}x</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!hasLoggedData ? (
        <div className="glass-panel p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-haven-100 dark:bg-haven-900 text-haven-600 dark:text-haven-300 flex items-center justify-center mx-auto">
            <PackageCheck className="w-7 h-7" />
          </div>
          <div>
            <h3 className="font-bold text-base text-slate-900 dark:text-white">Insufficient Logged Data</h3>
            <p className="text-xs text-slate-500 mt-1">
              Start marking items as <span className="font-semibold">Used</span> or{' '}
              <span className="font-semibold">Wasted</span> in your Pantry to generate real household consumption insights.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pantry')}
            className="py-2.5 px-4 rounded-xl bg-haven-600 text-white font-bold text-xs shadow-sm"
          >
            Go to Pantry
          </button>
        </div>
      ) : (
        <>
          <div className="p-6 rounded-3xl bg-gradient-to-br from-haven-700 to-haven-900 text-white shadow-lg space-y-4">
            <div className="flex items-center justify-between text-haven-200 text-xs font-bold uppercase tracking-wider">
              <span>Household Consumption Impact</span>
              <Award className="w-5 h-5 text-amber-400" />
            </div>

            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-extrabold tracking-tight">{insights.itemsRescuedCount}</span>
              <span className="text-sm font-semibold text-haven-200">items Used Before Expiry</span>
            </div>

            {insights.hasExplicitPrice && insights.totalFoodSaved > 0 ? (
              <div className="text-xs text-amber-300 font-semibold">
                Value of used items with recorded price: ₹{insights.totalFoodSaved}
              </div>
            ) : (
              <div className="text-xs text-haven-200 opacity-80">
                (Add purchase prices when creating items to view monetary valuation)
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-haven-600/60 text-xs">
              <div>
                <div className="text-haven-300">Items Used</div>
                <div className="text-lg font-bold text-white mt-0.5">{insights.itemsRescuedCount} items</div>
              </div>
              <div>
                <div className="text-haven-300">Waste Action Ratio</div>
                <div className="text-lg font-bold text-amber-300 mt-0.5 flex items-center gap-1">
                  <TrendingDown className="w-4 h-4" />
                  <span>{insights.wasteReductionPercentage}% Success</span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="glass-panel p-4 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <HeartPulse className="w-5 h-5 text-haven-600" />
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-haven-100 text-haven-700">
                  Health
                </span>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                  {insights.pantryHealthScore}%
                </div>
                <div className="text-xs text-slate-500 font-medium mt-0.5">Current Pantry Health</div>
              </div>
            </div>

            <div className="glass-panel p-4 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <ShieldAlert className="w-5 h-5 text-amber-500" />
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  Wasted
                </span>
              </div>
              <div>
                <div className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {insights.mostFrequentlyWasted || 'None'}
                </div>
                <div className="text-xs text-slate-500 font-medium mt-0.5">Most Wasted Item</div>
              </div>
            </div>
          </div>

          <div className="glass-panel p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2">
              <Leaf className="w-5 h-5 text-haven-600" />
              <h3 className="font-bold text-base text-slate-900 dark:text-white">Environmental Impact</h3>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
              <div className="p-3 rounded-2xl bg-white/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
                <div className="text-slate-500">CO₂e Avoided</div>
                <div className="text-base font-extrabold text-haven-700 dark:text-haven-300 mt-1">
                  ~{insights.co2AvoidedKg} kg
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-white/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
                <div className="text-slate-500">Water Rescued</div>
                <div className="text-base font-extrabold text-haven-700 dark:text-haven-300 mt-1">
                  ~{insights.waterSavedLiters} L
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
