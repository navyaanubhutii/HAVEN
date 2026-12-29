import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  CheckCircle,
  ChefHat,
  Clock,
  Info,
  Package,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { InventoryItem, Recipe, ScreenType } from '../types';
import { recommendRecipes } from '../services/intelligenceEngine';

interface RecipesScreenProps {
  inventory: InventoryItem[];
  householdSize?: number;
  dietaryPrefs?: string[];
  allergies?: string[];
  cuisinePrefs?: string[];
  onNavigate: (screen: ScreenType) => void;
  onCookRecipe: (recipe: Recipe) => void;
  onPlanRecipe?: (recipe: Recipe) => void;
}

const ALLERGY_OPTIONS = ['dairy', 'gluten', 'nuts', 'peanuts', 'egg', 'soy'];

export const RecipesScreen: React.FC<RecipesScreenProps> = ({
  inventory,
  householdSize = 2,
  dietaryPrefs = [],
  allergies: initialAllergies = [],
  cuisinePrefs = [],
  onNavigate,
  onCookRecipe,
  onPlanRecipe,
}) => {
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [selectedFilter, setSelectedFilter] = useState<string>('All');
  const [cuisineFilter, setCuisineFilter] = useState<string>('All');
  const [maxCookTime, setMaxCookTime] = useState<number>(60);
  const [servings, setServings] = useState<number>(householdSize);
  const [activeAllergies, setActiveAllergies] = useState<string[]>(initialAllergies);

  const filters = ['All', 'Vegetarian', 'Vegan', 'Quick (<=20m)', 'Indian', 'Zero Missing'];
  const cuisines = ['All', 'Indian', 'Italian', 'Continental'];

  const effectiveDietary = useMemo(() => {
    if (selectedFilter === 'Vegetarian') return [...new Set([...dietaryPrefs, 'Vegetarian'])];
    if (selectedFilter === 'Vegan') return [...new Set([...dietaryPrefs, 'Vegan'])];
    return dietaryPrefs;
  }, [selectedFilter, dietaryPrefs]);

  const rankedRecipes = useMemo(() => {
    const base = recommendRecipes(inventory, {
      dietaryPrefs: effectiveDietary,
      allergies: activeAllergies,
      maxCookingTime: selectedFilter === 'Quick (<=20m)' ? 20 : maxCookTime,
      householdSize: servings,
      cuisinePrefs: cuisineFilter !== 'All' ? [cuisineFilter] : cuisinePrefs,
    });

    return base.filter((r) => {
      if (selectedFilter === 'Indian' && r.cuisine !== 'Indian') return false;
      if (selectedFilter === 'Zero Missing' && r.missingIngredients.length > 0) return false;
      if (cuisineFilter !== 'All' && r.cuisine !== cuisineFilter) return false;
      return true;
    });
  }, [inventory, effectiveDietary, activeAllergies, selectedFilter, maxCookTime, servings, cuisineFilter, cuisinePrefs]);

  const toggleAllergy = (allergy: string) => {
    setActiveAllergies((prev) =>
      prev.includes(allergy) ? prev.filter((a) => a !== allergy) : [...prev, allergy]
    );
  };

  const handleCook = (recipe: Recipe) => {
    confetti({ particleCount: 70, spread: 65, origin: { y: 0.6 } });
    onCookRecipe(recipe);
    setSelectedRecipe(null);
  };

  return (
    <div className="space-y-5 pb-24 animate-fade-in max-w-2xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            Kitchen Intelligence
          </h1>
          <p className="text-xs text-slate-500">
            Ranked by pantry availability, expiration urgency, allergies, and cooking time
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('meal-planner')}
          className="px-3 py-2 rounded-xl bg-haven-600 hover:bg-haven-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
        >
          <CalendarPlus className="w-3.5 h-3.5" />
          <span>Meal Planner</span>
        </button>
      </div>

      {/* Deterministic Engine Transparency */}
      <div className="p-3 rounded-2xl bg-haven-50 dark:bg-haven-950/40 border border-haven-200 dark:border-haven-800 text-xs text-haven-900 dark:text-haven-100 flex items-center gap-2">
        <Info className="w-4 h-4 text-haven-600 shrink-0" />
        <span>
          <strong>Deterministic Recipe Engine:</strong> Excludes expired pantry items automatically and scales quantities for{' '}
          <strong>{servings} serving(s)</strong>.
        </span>
      </div>

      {/* Controls Bar: Servings, Max Time, Cuisine */}
      <div className="glass-panel p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-haven-600" />
            <span className="font-semibold text-slate-700 dark:text-slate-200">Servings:</span>
            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
              <button
                type="button"
                aria-label="Decrease servings"
                onClick={() => setServings((s) => Math.max(1, s - 1))}
                className="px-2.5 py-1 font-bold text-slate-600 dark:text-slate-300"
              >
                -
              </button>
              <span className="px-2 font-bold text-slate-900 dark:text-white">{servings}</span>
              <button
                type="button"
                aria-label="Increase servings"
                onClick={() => setServings((s) => Math.min(12, s + 1))}
                className="px-2.5 py-1 font-bold text-slate-600 dark:text-slate-300"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-haven-600" />
            <label htmlFor="max-cook-time" className="font-semibold text-slate-700 dark:text-slate-200">
              Max {maxCookTime}m
            </label>
            <input
              id="max-cook-time"
              type="range"
              min={10}
              max={60}
              step={5}
              value={maxCookTime}
              onChange={(e) => setMaxCookTime(Number(e.target.value))}
              className="w-24 accent-haven-600"
            />
          </div>

          <select
            aria-label="Cuisine filter"
            value={cuisineFilter}
            onChange={(e) => setCuisineFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
          >
            {cuisines.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Cuisines' : c}
              </option>
            ))}
          </select>
        </div>

        {/* Allergy Exclusion Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Exclude allergies:</span>
          {ALLERGY_OPTIONS.map((allergy) => {
            const active = activeAllergies.includes(allergy);
            return (
              <button
                key={allergy}
                type="button"
                onClick={() => toggleAllergy(allergy)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize transition-colors ${
                  active
                    ? 'bg-red-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {active ? `No ${allergy}` : allergy}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setSelectedFilter(f)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
              selectedFilter === f
                ? 'bg-haven-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Recipe Cards or Honest Insufficient Explanation */}
      {rankedRecipes.length === 0 ? (
        <div className="glass-panel p-7 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-3">
          <Package className="w-10 h-10 text-haven-600 mx-auto" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Insufficient matching ingredients
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            No non-expired pantry items matched your active filters ({activeAllergies.length ? `excluding ${activeAllergies.join(', ')}` : 'no allergy exclusions'}). Add staple groceries or relax your time/dietary filters.
          </p>
          <div className="flex justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('add-item')}
              className="px-4 py-2 rounded-xl bg-haven-600 text-white text-xs font-semibold"
            >
              Add Groceries
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedFilter('All');
                setCuisineFilter('All');
                setMaxCookTime(60);
              }}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              Reset Filters
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {rankedRecipes.map((recipe, index) => {
            const isTopMatch = index === 0;
            return (
              <div
                key={recipe.id}
                onClick={() => setSelectedRecipe(recipe)}
                className={`glass-panel p-5 rounded-3xl border transition-all cursor-pointer hover:scale-[1.01] ${
                  isTopMatch
                    ? 'border-amber-400 dark:border-amber-500 shadow-md ring-1 ring-amber-400/30'
                    : 'border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  {isTopMatch && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wider">
                      <Sparkles className="w-3 h-3 text-amber-600" />
                      Top Pantry Match
                    </span>
                  )}
                  {recipe.cuisine && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                      {recipe.cuisine}
                    </span>
                  )}
                  {(recipe.expiringItemsUsed?.length ?? 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold">
                      Rescues expiring stock
                    </span>
                  )}
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{recipe.title}</h3>
                    <p className="text-xs text-slate-500 mt-1">{recipe.description}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="px-2.5 py-1 rounded-xl bg-haven-100 dark:bg-haven-900 text-haven-700 dark:text-haven-300 text-xs font-extrabold">
                      {recipe.pantryUtilizationPct ?? recipe.wasteReductionScore}% Pantry
                    </span>
                  </div>
                </div>

                {recipe.rankingReasons && recipe.rankingReasons.length > 0 && (
                  <p className="text-[11px] text-haven-700 dark:text-haven-300 mt-2 font-medium">
                    {recipe.rankingReasons.join(' · ')}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-4 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {recipe.totalTimeMins ?? recipe.prepTimeMins} mins
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ChefHat className="w-3.5 h-3.5" />
                    {recipe.dietaryType}
                  </span>
                  <span>
                    {recipe.missingIngredients.length === 0
                      ? '0 missing ingredients'
                      : `${recipe.missingIngredients.length} missing`}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-haven-600 dark:text-haven-400 ml-auto">
                    View Details <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recipe Detail Modal */}
      {selectedRecipe && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-charcoal w-full max-w-lg rounded-3xl p-6 space-y-4 max-h-[88vh] overflow-y-auto animate-fade-in border border-slate-200 dark:border-slate-800">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs font-bold text-amber-500 uppercase tracking-wider">
                  {selectedRecipe.cuisine || 'HAVEN'} · {selectedRecipe.servings || servings} servings
                </span>
                <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {selectedRecipe.title}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Prep {selectedRecipe.prepTimeMins}m · Cook {selectedRecipe.cookTimeMins ?? 15}m · Utilization{' '}
                  {selectedRecipe.pantryUtilizationPct ?? 0}%
                </p>
              </div>
              <button
                type="button"
                aria-label="Close recipe"
                onClick={() => setSelectedRecipe(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {selectedRecipe.description}
            </p>

            {(selectedRecipe.allergyWarnings?.length ?? 0) > 0 && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Contains allergens: <strong className="capitalize">{selectedRecipe.allergyWarnings?.join(', ')}</strong>
                </span>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-haven-50 dark:bg-haven-950/50 border border-haven-200 dark:border-haven-800 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-haven-800 dark:text-haven-200 flex items-center gap-1.5">
                <CheckCircle className="w-4 h-4 text-haven-600" />
                <span>Available in Pantry ({selectedRecipe.usedIngredients.length})</span>
              </h4>
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200">
                {selectedRecipe.usedIngredients.map((ing, i) => (
                  <li key={i} className="flex justify-between">
                    <span>
                      {ing.name} {ing.pantryItem ? <span className="text-slate-400">({ing.pantryItem})</span> : null}
                    </span>
                    <span className="font-semibold">{ing.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>

            {selectedRecipe.missingIngredients.length > 0 && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Missing Ingredients ({selectedRecipe.missingIngredients.length})
                </h4>
                <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  {selectedRecipe.missingIngredients.map((ing, i) => (
                    <li key={i} className="flex justify-between">
                      <span>{ing.name}</span>
                      <span className="font-semibold">{ing.quantity}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(selectedRecipe.substitutions?.length ?? 0) > 0 && (
              <div className="p-3.5 rounded-2xl bg-linen dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Substitutions</h4>
                {selectedRecipe.substitutions?.map((sub, i) => (
                  <p key={i} className="text-xs text-slate-600 dark:text-slate-300">
                    <strong>{sub.ingredient}:</strong> {sub.alternative}
                  </p>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Step-by-Step Instructions</h4>
              <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-200 list-decimal pl-4">
                {selectedRecipe.instructions.map((step, i) => (
                  <li key={i} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
              {onPlanRecipe && (
                <button
                  type="button"
                  onClick={() => {
                    onPlanRecipe(selectedRecipe);
                    setSelectedRecipe(null);
                  }}
                  className="py-3 rounded-2xl border border-haven-600 text-haven-700 dark:text-haven-300 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-haven-50 dark:hover:bg-haven-950/40"
                >
                  <CalendarPlus className="w-4 h-4" />
                  <span>Add to Meal Plan</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleCook(selectedRecipe)}
                className="py-3 rounded-2xl bg-haven-600 hover:bg-haven-700 text-white font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <ChefHat className="w-4 h-4" />
                <span>Cook & Auto-Deduct</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
