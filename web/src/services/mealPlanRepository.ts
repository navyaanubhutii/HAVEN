import { supabase } from '../lib/supabase';
import { DayOfWeek, MealPlanItem, MealSlot } from '../types';
import { getLocalTodayISO } from './store';

export const GUEST_MEAL_PLAN_KEY = 'haven_guest_meal_plan_v3';

export function getCurrentWeekStartISO(): string {
  const now = new Date();
  const day = now.getDay(); // 0=Sun .. 6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  return getLocalTodayISO(monday);
}

export function loadGuestMealPlan(): MealPlanItem[] {
  const saved = localStorage.getItem(GUEST_MEAL_PLAN_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as MealPlanItem[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // ignore corrupted guest meal plan
    }
  }
  return [];
}

export function saveGuestMealPlan(items: MealPlanItem[]): void {
  localStorage.setItem(GUEST_MEAL_PLAN_KEY, JSON.stringify(items));
}

interface CloudMealPlanRow {
  id: string;
  day_of_week: DayOfWeek;
  meal_slot: MealSlot;
  recipe_id: string | null;
  recipe_title: string;
  servings: number;
  ingredients: MealPlanItem['ingredients'] | null;
  notes: string | null;
}

function mapCloudMealRow(row: CloudMealPlanRow): MealPlanItem {
  return {
    id: row.id,
    dayOfWeek: row.day_of_week,
    mealSlot: row.meal_slot,
    recipeId: row.recipe_id ?? undefined,
    recipeTitle: row.recipe_title,
    servings: Number(row.servings) || 2,
    baseServings: Number(row.servings) || 2,
    ingredients: Array.isArray(row.ingredients) ? row.ingredients : [],
    notes: row.notes ?? undefined,
  };
}

export async function ensureActiveMealPlanId(householdId: string, userId: string): Promise<string> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const weekStart = getCurrentWeekStartISO();

  const { data: existing, error: selErr } = await supabase
    .from('meal_plans')
    .select('id')
    .eq('household_id', householdId)
    .eq('week_start_date', weekStart)
    .maybeSingle();

  if (selErr) throw new Error(selErr.message || 'Failed to load meal plan.');
  if (existing?.id) return existing.id;

  const { data: created, error: insErr } = await supabase
    .from('meal_plans')
    .insert({
      household_id: householdId,
      week_start_date: weekStart,
      title: `Week of ${weekStart}`,
      created_by: userId,
    })
    .select('id')
    .single();

  if (insErr || !created) throw new Error(insErr?.message || 'Failed to create weekly meal plan.');
  return created.id;
}

export async function fetchCloudMealPlan(householdId: string): Promise<MealPlanItem[]> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const weekStart = getCurrentWeekStartISO();

  const { data: plan, error: planErr } = await supabase
    .from('meal_plans')
    .select('id')
    .eq('household_id', householdId)
    .eq('week_start_date', weekStart)
    .maybeSingle();

  if (planErr) throw new Error(planErr.message || 'Failed to load meal plan.');
  if (!plan?.id) return [];

  const { data, error } = await supabase
    .from('meal_plan_items')
    .select('id, day_of_week, meal_slot, recipe_id, recipe_title, servings, ingredients, notes')
    .eq('meal_plan_id', plan.id)
    .eq('household_id', householdId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message || 'Failed to load meal plan items.');
  return ((data || []) as CloudMealPlanRow[]).map(mapCloudMealRow);
}

export async function addCloudMealPlanItem(params: {
  householdId: string;
  userId: string;
  item: Omit<MealPlanItem, 'id'>;
}): Promise<MealPlanItem> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const mealPlanId = await ensureActiveMealPlanId(params.householdId, params.userId);

  const { data, error } = await supabase
    .from('meal_plan_items')
    .insert({
      meal_plan_id: mealPlanId,
      household_id: params.householdId,
      day_of_week: params.item.dayOfWeek,
      meal_slot: params.item.mealSlot,
      recipe_id: params.item.recipeId ?? null,
      recipe_title: params.item.recipeTitle.trim(),
      servings: Math.max(1, Math.min(24, params.item.servings || 2)),
      ingredients: (params.item.ingredients||[]).map(i=>({...i,numericQuantity:i.numericQuantity*(params.item.servings/(params.item.baseServings||params.item.servings||1))})),
      notes: params.item.notes ?? null,
      created_by: params.userId,
    })
    .select('id, day_of_week, meal_slot, recipe_id, recipe_title, servings, ingredients, notes')
    .single();

  if (error || !data) throw new Error(error?.message || 'Failed to save planned meal.');
  return mapCloudMealRow(data as CloudMealPlanRow);
}

export async function updateCloudMealPlanItem(params: {
  householdId: string;
  itemId: string;
  updates: Partial<Pick<MealPlanItem, 'recipeId' | 'recipeTitle' | 'servings' | 'ingredients' | 'notes' | 'dayOfWeek' | 'mealSlot'>>;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const payload: Record<string, unknown> = {};
  if (params.updates.recipeId !== undefined) payload.recipe_id = params.updates.recipeId;
  if (params.updates.recipeTitle !== undefined) payload.recipe_title = params.updates.recipeTitle;
  if (params.updates.servings !== undefined) payload.servings = Math.max(1, Math.min(24, params.updates.servings));
  if (params.updates.ingredients !== undefined) payload.ingredients = params.updates.ingredients;
  if (params.updates.notes !== undefined) payload.notes = params.updates.notes;
  if (params.updates.dayOfWeek !== undefined) payload.day_of_week = params.updates.dayOfWeek;
  if (params.updates.mealSlot !== undefined) payload.meal_slot = params.updates.mealSlot;

  const { error } = await supabase
    .from('meal_plan_items')
    .update(payload)
    .eq('id', params.itemId)
    .eq('household_id', params.householdId);

  if (error) throw new Error(error.message || 'Failed to update planned meal.');
}

export async function deleteCloudMealPlanItem(householdId: string, itemId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { error } = await supabase
    .from('meal_plan_items')
    .delete()
    .eq('id', itemId)
    .eq('household_id', householdId);

  if (error) throw new Error(error.message || 'Failed to remove planned meal.');
}
