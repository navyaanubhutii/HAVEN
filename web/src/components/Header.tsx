import React from 'react';
import { HavenLogo } from './Logo';
import { ShoppingBag, BarChart2, Moon, Sun, Sparkles, Calendar } from 'lucide-react';
import { ScreenType } from '../types';

interface HeaderProps {
  householdName: string;
  onNavigate: (screen: ScreenType) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  shoppingCount?: number;
  isBackendOnline?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  householdName,
  onNavigate,
  darkMode,
  onToggleDarkMode,
  shoppingCount = 0,
  isBackendOnline = true
}) => {
  return (
    <header className="sticky top-0 z-30 bg-linen/90 dark:bg-charcoal/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 py-3">
      <div className="max-w-6xl mx-auto flex items-center justify-between">
        <button aria-label="Go to dashboard" className="flex min-w-0 text-left items-center gap-2 cursor-pointer" onClick={() => onNavigate('home')}>
          <span className="hidden sm:block"><HavenLogo size={32} /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-lg leading-none tracking-tight text-haven-900 dark:text-haven-100">Haven</span>
              {!isBackendOnline && (
                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-semibold" title="Receipt service unreachable">
                  API offline
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400 font-medium">{householdName}</p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0 sm:gap-1.5">
          {/* HAVEN Copilot Button */}
          <button
            type="button"
            onClick={() => onNavigate('copilot')}
            title="HAVEN Copilot"
            aria-label="Open HAVEN Copilot"
            className="p-2 rounded-xl text-haven-700 dark:text-haven-300 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors"
          >
            <Sparkles className="w-5 h-5" />
          </button>

          {/* Meal Planner Button */}
          <button
            type="button"
            onClick={() => onNavigate('meal-planner')}
            title="Weekly Meal Planner"
            aria-label="Open Weekly Meal Planner"
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors"
          >
            <Calendar className="w-5 h-5" />
          </button>

          {/* Insights Button */}
          <button
            type="button"
            onClick={() => onNavigate('insights')}
            title="Insights & Predictions"
            aria-label="Open Insights and Predictions"
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors"
          >
            <BarChart2 className="w-5 h-5" />
          </button>

          {/* Shopping List Button */}
          <button
            onClick={() => onNavigate('shopping')}
            title="Shopping List" aria-label="Shopping list"
            className="relative p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors"
          >
            <ShoppingBag className="w-5 h-5" />
            {shoppingCount > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center">
                {shoppingCount}
              </span>
            )}
          </button>

          {/* Dark Mode Toggle */}
          <button
            aria-label="Dark mode" aria-pressed={darkMode} onClick={onToggleDarkMode}
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </header>
  );
};
