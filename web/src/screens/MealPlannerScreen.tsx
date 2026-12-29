import {reserveInventory,plannedIngredients} from '../kitchen/workspace';
import {estimateRecipeCost,calculateNutrition} from '../kitchen/nutrition';
import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Loader2,
  Plus,
  ShoppingBasket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  DayOfWeek,
  InventoryItem,
  MealPlanItem,
  MealPlanShoppingDiff,
  MealSlot,
  ShoppingItem,
} from '../types';
import { CURATED_RECIPES, computeMealPlanShoppingDiff, recommendRecipes, RecipeRecommendationOptions } from '../services/intelligenceEngine';

interface MealPlannerScreenProps {
  mealPlanItems: MealPlanItem[];
  inventory: InventoryItem[];
  shoppingList: ShoppingItem[];
  preferences?:RecipeRecommendationOptions;
  onAddMeal: (item: Omit<MealPlanItem, 'id'>) => Promise<void> | void;
  onUpdateMealServings: (id: string, servings: number) => Promise<void> | void;
  onMoveMeal?: (id:string,day:DayOfWeek,slot:MealSlot)=>void|Promise<void>;
  onDeleteMeal: (id: string) => Promise<void> | void;
  onAddShoppingItems: (
    items: Omit<ShoppingItem, 'id' | 'isCompleted'>[]
  ) => Promise<void> | void;
}

const DAYS: { key: DayOfWeek; label: string }[] = [
  { key: 'monday', label: 'Monday' },
  { key: 'tuesday', label: 'Tuesday' },
  { key: 'wednesday', label: 'Wednesday' },
  { key: 'thursday', label: 'Thursday' },
  { key: 'friday', label: 'Friday' },
  { key: 'saturday', label: 'Saturday' },
  { key: 'sunday', label: 'Sunday' },
];

const SLOTS: { key: MealSlot; label: string }[] = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'snacks', label: 'Snacks' },
];

export const MealPlannerScreen: React.FC<MealPlannerScreenProps> = ({
  mealPlanItems,
  inventory,
  shoppingList,
  preferences,
  onAddMeal,
  onUpdateMealServings,
  onDeleteMeal,
  onMoveMeal,
  onAddShoppingItems,
}) => {
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>('monday');
  const [addingSlot, setAddingSlot] = useState<MealSlot | null>(null);
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(CURATED_RECIPES[0].id);
  const [customTitle, setCustomTitle] = useState('');
  const [servingsInput, setServingsInput] = useState(2);
  const [diffPreview, setDiffPreview] = useState<MealPlanShoppingDiff | null>(null);
  const [isApplyingShop, setIsApplyingShop] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [suggested,setSuggested]=useState<Omit<MealPlanItem,'id'>[]|null>(null);
  const [applyingPlan,setApplyingPlan]=useState(false);
  const [moveMeal,setMoveMeal]=useState<MealPlanItem|null>(null),[moveDay,setMoveDay]=useState<DayOfWeek>('monday'),[moveSlot,setMoveSlot]=useState<MealSlot>('dinner'),[undoMove,setUndoMove]=useState<MealPlanItem|null>(null);
  const [weekCuisine,setWeekCuisine]=useState('Indian');
  const move=async(id:string,day:DayOfWeek,slot:MealSlot)=>{const prev=mealPlanItems.find(m=>m.id===id);if(!prev||!onMoveMeal)return;try{await onMoveMeal(id,day,slot);setUndoMove(prev);setFeedback('Moved '+prev.recipeTitle+' to '+day+' '+slot+'.');}catch(e){setFeedback('Move failed; reconnect or try again.');}};
  const previewWeek=()=>{
    let stock=reserveInventory(inventory,plannedIngredients(mealPlanItems));
    const draft:Omit<MealPlanItem,'id'>[]=[];
    const seen=new Set(mealPlanItems.map(m=>m.recipeId));
    for(const day of DAYS)for(const slot of SLOTS){
      if(mealPlanItems.some(m=>m.dayOfWeek===day.key&&m.mealSlot===slot.key))continue;
      const choices=recommendRecipes(stock,{...preferences,browseAll:true}).filter(r=>(weekCuisine==='Mixed'||(weekCuisine==='Indian'?r.cuisine==='Indian':r.cuisine!=='Indian'))&&r.mealSlots?.includes(slot.key));
      const chosen=choices.find(r=>!seen.has(r.id))||choices[0];if(!chosen)continue;
      seen.add(chosen.id);
      draft.push({dayOfWeek:day.key,mealSlot:slot.key,recipeId:chosen.id,recipeTitle:chosen.title,servings:chosen.servings||2,baseServings:chosen.servings||2,ingredients:(chosen.requiredIngredients||[]).map(i=>({name:i.name,numericQuantity:i.numericQuantity||0,unit:i.unit||'pcs'}))});
      stock=reserveInventory(stock,chosen.requiredIngredients||[]);
    }
    setSuggested(draft);
  };


  const dayMeals = useMemo(
    () => mealPlanItems.filter((m) => m.dayOfWeek === selectedDay),
    [mealPlanItems, selectedDay]
  );

  const liveDiff = useMemo(
    () => computeMealPlanShoppingDiff(mealPlanItems, inventory, shoppingList),
    [mealPlanItems, inventory, shoppingList]
  );

  const handleSaveMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingSlot) return;

    const recipe = CURATED_RECIPES.find((r) => r.id === selectedRecipeId);
    const title = customTitle.trim() || recipe?.title || 'Planned Meal';
    const ingredients =
      customTitle.trim() || !recipe
        ? []
        : recipe.ingredients.map((i) => ({
            name: i.name,
            numericQuantity: i.quantity,
            unit: i.unit,
          }));

    await onAddMeal({
      dayOfWeek: selectedDay,
      mealSlot: addingSlot,
      recipeId: customTitle.trim() ? undefined : recipe?.id,
      recipeTitle: title,
      servings: servingsInput,
      baseServings: recipe?.servings || servingsInput,
      ingredients,
    });

    setAddingSlot(null);
    setCustomTitle('');
  };

  const handleConfirmGenerateShopping = async () => {
    if (!diffPreview || diffPreview.toAdd.length === 0) {
      setDiffPreview(null);
      return;
    }
    setIsApplyingShop(true);
    try {
      await onAddShoppingItems(
        diffPreview.toAdd.map((item) => ({
          name: item.name,
          category: item.category,
          quantity: item.quantity,
          unit: item.unit,
          isAiSuggested: true,
          reason: item.reason,
        }))
      );
      setFeedback(`Added ${diffPreview.toAdd.length} missing ingredient(s) to your shopping list.`);
      setDiffPreview(null);
    } finally {
      setIsApplyingShop(false);
    }
  };

  return (
    <div className="space-y-5 pb-24 animate-fade-in max-w-2xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-6 h-6 text-haven-600" />
            <span>Weekly Meal Planner</span>
          </h1>
          <p className="text-xs text-slate-500">
            Plan your week and check what you still need to buy.
          </p>
        </div>

        <button
          type="button"
          disabled={mealPlanItems.length === 0}
          onClick={() => setDiffPreview(liveDiff)}
          className="px-3.5 py-2.5 rounded-xl bg-haven-600 hover:bg-haven-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <ShoppingBasket className="w-4 h-4" />
          <span>Generate Shopping List</span>
        </button>
      </div>

      <section className="glass-panel p-4 rounded-2xl space-y-3">
        <h2 className="font-bold">Plan with your pantry</h2>
        <p className="text-xs">Preview Indian-first suggestions for empty slots. Pantry quantities are reserved in the preview, never deducted until cooking is confirmed.</p>
        <label className="block text-xs">Weekly cuisine <select className="border rounded-lg p-2 bg-white dark:bg-slate-900" value={weekCuisine} onChange={e=>setWeekCuisine(e.target.value)}>{["Indian","International","Mixed"].map(c=><option key={c}>{c}</option>)}</select></label><button className="px-4 py-2 rounded-xl bg-haven-600 text-white text-xs font-semibold" onClick={previewWeek}>Suggest weekly plan</button>
        {suggested&&<div className="space-y-2"><h3 className="font-bold">Preview · {suggested.length} new meals</h3><div className="max-h-64 overflow-y-auto space-y-2">{suggested.map((m,i)=><p className="text-xs capitalize" key={i}>{m.dayOfWeek} · {m.mealSlot} — {m.recipeTitle} · {m.servings} servings</p>)}</div>
        <p className="text-xs">{computeMealPlanShoppingDiff([...mealPlanItems,...suggested.map((m,i)=>({...m,id:'draft-'+i}))],inventory,shoppingList).toAdd.length} remaining grocery lines after combining all planned meals.</p>
        <div className="flex gap-2"><button className="px-4 py-2 rounded-xl bg-haven-600 text-white text-xs font-semibold" disabled={applyingPlan||!suggested.length} onClick={async()=>{setApplyingPlan(true);let count=0;try{for(const meal of suggested){await onAddMeal(meal);count++;}setFeedback('Added '+count+' planned meals.');setSuggested(null);}catch{setFeedback('Saved '+count+' meals before an error. Check the planner before retrying.');setSuggested(null);}finally{setApplyingPlan(false);}}}>Confirm weekly plan</button><button disabled={applyingPlan} className="px-4 py-2 rounded-xl border text-xs" onClick={()=>setSuggested(null)}>Cancel preview</button></div></div>}
        {mealPlanItems.length>0&&(()=>{const cost=estimateRecipeCost(plannedIngredients(mealPlanItems),inventory);return <p className="text-xs">{cost.total===null?'Weekly price estimate unavailable.':(cost.covered===cost.totalIngredients?'Estimated':'Partial estimate')+' ₹'+cost.total.toFixed(2)+' · '+cost.covered+'/'+cost.totalIngredients+' ingredient lines priced.'}</p>})()}
      </section>
      {mealPlanItems.length>0&&<section className="glass-panel p-4 rounded-2xl"><h3 className="font-bold">Planned nutrition</h3><p className="text-xs mt-1">{(()=>{const n=calculateNutrition(plannedIngredients(mealPlanItems),1);return n.totals.kcal===undefined?'Energy data unavailable.':(n.complete?'Estimated':'Partial estimate')+' '+Math.round(n.totals.kcal)+' kcal for all planned portions · '+n.covered+'/'+n.totalIngredients+' ingredient lines covered.';})()} Planned, not consumed. See Kitchen Nutrition Overview for explicitly logged meals.</p></section>}
      {feedback && (
        <div
          role="status"
          className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>{undoMove&&onMoveMeal&&<button className="font-bold underline" onClick={async()=>{await onMoveMeal(undoMove.id,undoMove.dayOfWeek,undoMove.mealSlot);setUndoMove(null);setFeedback("Move undone.");}}>Undo move</button>}
        </div>
      )}

      {/* Overlap Summary */}
      {mealPlanItems.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-haven-50 dark:bg-haven-950/40 border border-haven-200 dark:border-haven-800 text-xs text-haven-900 dark:text-haven-100 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>{mealPlanItems.length}</strong> meal(s) planned this week ·{' '}
            <strong>{liveDiff.overlapIngredientsCount}</strong> shared ingredient(s) across recipes
          </span>
          <span className="font-semibold text-haven-700 dark:text-haven-300">
            {liveDiff.alreadyInPantry.length} covered by pantry · {liveDiff.toAdd.length} to buy
          </span>
        </div>
      )}

      <details className="rounded-2xl border border-emerald-700/30 p-4">
        <summary className="cursor-pointer font-semibold">Week at a glance · {mealPlanItems.length} meals</summary>
        <p className="mt-2 text-xs">Choose an open slot to plan a meal. Select a booked slot to review the day.</p>
        <div className="mt-3 grid grid-cols-4 gap-1 text-xs">
          {DAYS.map(day => <React.Fragment key={day.key}>
            <h3 className="col-span-4 mt-2 font-bold">{day.label}</h3>
            {SLOTS.map(slot => {
              const meals = mealPlanItems.filter(m=>m.dayOfWeek===day.key && m.mealSlot===slot.key);
              return <button key={slot.key} className="rounded-lg bg-emerald-100 text-emerald-950 text-left break-words p-2 hover:bg-lime-100"
                aria-label={day.label+' '+slot.label+' '+(meals.map(m=>m.recipeTitle).join(', ')||'Add meal')}
                onDragOver={e=>{if(onMoveMeal)e.preventDefault();}} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');void move(id,day.key,slot.key);}}
                onClick={()=>{setSelectedDay(day.key); if(!meals.length){setAddingSlot(slot.key);setServingsInput(2);}else document.getElementById('day-view')?.scrollIntoView({block:'center'});}}>
                <span className="block font-medium">{slot.label}</span>
                {meals.map(m=><span className="block mt-1" key={m.id} draggable={!!onMoveMeal} onDragStart={e=>{e.dataTransfer.setData("text/plain",m.id);e.stopPropagation();}}>{m.recipeTitle} · {m.servings} servings</span>)}
                {!meals.length && <span>+ Add</span>}
              </button>;
            })}
          </React.Fragment>)}
        </div>
      </details>
      <div id="day-view" />
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {DAYS.map((day) => {
          const count = mealPlanItems.filter((m) => m.dayOfWeek === day.key).length;
          const active = selectedDay === day.key;
          return (
            <button
              key={day.key}
              type="button"
              onClick={() => setSelectedDay(day.key)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                active
                  ? 'bg-haven-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>{day.label.slice(0, 3)}</span>
              {count > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-haven-100 dark:bg-haven-900 text-haven-700 dark:text-haven-300'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 4 Meal Slots for Selected Day */}
      <div className="space-y-3">
        {SLOTS.map((slot) => {
          const slotMeals = dayMeals.filter((m) => m.mealSlot === slot.key);
          return (
            <div
              key={slot.key}
              className="glass-panel p-4 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {slot.label}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setAddingSlot(slot.key);
                    setServingsInput(2);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-haven-50 dark:bg-haven-900/50 text-haven-700 dark:text-haven-300 text-xs font-semibold inline-flex items-center gap-1 hover:bg-haven-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Meal</span>
                </button>
              </div>

              {slotMeals.length === 0 ? (
                <p className="text-xs text-slate-400">No meal planned for {slot.label.toLowerCase()}.</p>
              ) : (
                <div className="space-y-2">
                  {slotMeals.map((meal) => (
                    <div
                      key={meal.id}
                      className="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-bold text-sm text-slate-900 dark:text-white">
                          {meal.recipeTitle}
                        </div>
                        <button className="text-xs font-semibold underline text-haven-700 dark:text-haven-300" onClick={()=>{setMoveMeal(meal);setMoveDay(meal.dayOfWeek);setMoveSlot(meal.mealSlot);}}>Move or repeat</button><div className="text-[11px] text-slate-500 mt-0.5">
                          {meal.ingredients.length > 0
                            ? `${meal.ingredients.length} tracked ingredients`
                            : 'Custom meal'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
                          <button
                            type="button"
                            aria-label={`Decrease servings for ${meal.recipeTitle}`}
                            onClick={() => onUpdateMealServings(meal.id, Math.max(1, meal.servings - 1))}
                            className="px-2 py-1 font-bold"
                          >
                            -
                          </button>
                          <span className="px-1.5 font-semibold inline-flex items-center gap-1">
                            <Users className="w-3 h-3 text-slate-400" />
                            {meal.servings}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase servings for ${meal.recipeTitle}`}
                            onClick={() => onUpdateMealServings(meal.id, Math.min(24, meal.servings + 1))}
                            className="px-2 py-1 font-bold"
                          >
                            +
                          </button>
                        </div>

                        <button
                          type="button"
                          aria-label={`Remove ${meal.recipeTitle}`}
                          onClick={() => onDeleteMeal(meal.id)}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {moveMeal&&<section aria-label="Move or repeat planned meal" className="glass-panel rounded-2xl p-4 space-y-3"><h3 className="font-bold">Move or repeat {moveMeal.recipeTitle}</h3><label className="block text-xs">Destination day<select value={moveDay} className="border rounded-lg p-2 bg-white dark:bg-slate-900 ml-2" onChange={e=>setMoveDay(e.target.value as DayOfWeek)}>{DAYS.map(d=><option key={d.key} value={d.key}>{d.label}</option>)}</select></label><label className="block text-xs">Destination meal<select value={moveSlot} className="border rounded-lg p-2 bg-white dark:bg-slate-900 ml-2" onChange={e=>setMoveSlot(e.target.value as MealSlot)}>{SLOTS.map(d=><option key={d.key} value={d.key}>{d.label}</option>)}</select></label><div className="flex gap-2 flex-wrap"><button disabled={!onMoveMeal} className="rounded-xl bg-haven-600 text-white p-2 text-xs" onClick={async()=>{await move(moveMeal.id,moveDay,moveSlot);setMoveMeal(null);}}>Move meal</button><button className="rounded-xl border p-2 text-xs" onClick={async()=>{const {id,...item}=moveMeal;try{await onAddMeal({...item,dayOfWeek:moveDay,mealSlot:moveSlot,notes:item.notes||'Repeat / batch-prep plan; confirm actual cooking separately.'});setFeedback('Added repeat meal.');setMoveMeal(null);}catch{setFeedback('Repeat failed; check connection.');}}}>Repeat meal</button><button className="rounded-xl border p-2 text-xs" onClick={()=>setMoveMeal(null)}>Cancel</button></div></section>}
      {/* Add Meal Modal */}
      {addingSlot && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveMeal}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white capitalize">
                Add {selectedDay} {addingSlot}
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setAddingSlot(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="meal-recipe-select" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Choose a curated recipe
              </label>
              <select
                id="meal-recipe-select"
                value={selectedRecipeId}
                onChange={(e) => setSelectedRecipeId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              >
                {CURATED_RECIPES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.cuisine} · {r.dietaryType})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="meal-custom-title" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Or enter a custom meal name (optional)
              </label>
              <input
                id="meal-custom-title"
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="e.g. Leftover Dal & Chapati"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              />
            </div>

            <div>
              <label htmlFor="meal-servings" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Servings
              </label>
              <input
                id="meal-servings"
                type="number"
                min={1}
                max={24}
                value={servingsInput}
                onChange={(e) => setServingsInput(Math.max(1, Number(e.target.value) || 2))}
                className="w-24 px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-haven-600 hover:bg-haven-700 text-white font-bold text-xs"
            >
              Save to Meal Plan
            </button>
          </form>
        </div>
      )}

      {/* Shopping Diff Preview Modal */}
      {diffPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-24"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Pantry-Checked Shopping Diff
              </h3>
              <button
                type="button"
                aria-label="Close diff preview"
                onClick={() => setDiffPreview(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {diffPreview.alreadyInPantry.length > 0 && (
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs space-y-1">
                <div className="font-bold text-emerald-800 dark:text-emerald-200">
                  Already in Pantry ({diffPreview.alreadyInPantry.length})
                </div>
                <p className="text-emerald-700 dark:text-emerald-300">
                  {diffPreview.alreadyInPantry.map((i) => i.name).join(', ')}
                </p>
              </div>
            )}

            {diffPreview.alreadyOnShoppingList.length > 0 && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs space-y-1">
                <div className="font-bold text-amber-800 dark:text-amber-200">
                  Already on Shopping List ({diffPreview.alreadyOnShoppingList.length})
                </div>
                <p className="text-amber-700 dark:text-amber-300">
                  {diffPreview.alreadyOnShoppingList.map((i) => i.name).join(', ')}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Missing Estimated Ingredients to Add ({diffPreview.toAdd.length})
              </div>
              {diffPreview.toAdd.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Nothing new to add — your pantry and existing shopping list cover your planned meals.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {diffPreview.toAdd.map((item, idx) => (
                    <li
                      key={idx}
                      className="p-2.5 rounded-xl bg-linen dark:bg-slate-800 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">{item.name}</span>
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-[10px]">
                          Estimated
                        </span>
                      </div>
                      <span className="font-bold text-haven-700 dark:text-haven-300">
                        {item.quantity} {item.unit}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <button
              type="button"
              disabled={isApplyingShop}
              onClick={handleConfirmGenerateShopping}
              className="w-full py-3 rounded-2xl bg-haven-600 hover:bg-haven-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2"
            >
              {isApplyingShop ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Adding to Shopping List...</span>
                </>
              ) : (
                <span>
                  {diffPreview.toAdd.length > 0
                    ? `Add ${diffPreview.toAdd.length} Item(s) to Shopping List`
                    : 'Done'}
                </span>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
