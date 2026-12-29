import { supabase } from '../lib/supabase';
import { ShoppingItem } from '../types';

export const GUEST_SHOPPING_KEY = 'haven_guest_shopping_v2';
export const GUEST_SHOPPING_SEED_IDS = new Set(['shop-1', 'shop-2']);

export function createDefaultGuestShoppingList(): ShoppingItem[] {
  return [
    {
      id: 'shop-1',
      name: 'Olive Oil 500ml',
      category: 'Oils',
      quantity: 1,
      unit: 'bottle',
      isAiSuggested: false,
      isCompleted: false,
    },
    {
      id: 'shop-2',
      name: 'Amul Milk 1L',
      category: 'Dairy',
      quantity: 2,
      unit: 'L',
      isAiSuggested: true,
      reason: 'Sample restock reminder in demo mode.',
      isCompleted: false,
    },
  ];
}

export function loadGuestShoppingList(): ShoppingItem[] {
  const saved = localStorage.getItem(GUEST_SHOPPING_KEY) ?? localStorage.getItem('haven_shopping_v1');
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as ShoppingItem[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // ignore corrupted guest cache
    }
  }
  return createDefaultGuestShoppingList();
}

export function saveGuestShoppingList(items: ShoppingItem[]): void {
  localStorage.setItem(GUEST_SHOPPING_KEY, JSON.stringify(items));
}

interface CloudShoppingRow {
  id: string;
  name: string;
  category: string;
  quantity: number | string;
  unit: string;
  is_ai_suggested: boolean;
  reason: string | null;
  is_completed: boolean;
}

function mapCloudShoppingRow(row: CloudShoppingRow): ShoppingItem {
  return {
    id: row.id,
    name: row.name,
    category: row.category || 'General',
    quantity: Number(row.quantity) || 1,
    unit: row.unit || 'pcs',
    isAiSuggested: Boolean(row.is_ai_suggested),
    reason: row.reason ?? undefined,
    isCompleted: Boolean(row.is_completed),
  };
}

export async function ensurePrimaryShoppingListId(householdId: string, userId: string): Promise<string> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const { data: existing, error: selectErr } = await supabase
    .from('shopping_lists')
    .select('id')
    .eq('household_id', householdId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (selectErr) {
    throw new Error(selectErr.message || 'Failed to query shopping lists.');
  }

  if (existing?.id) return existing.id;

  const { data: created, error: insertErr } = await supabase
    .from('shopping_lists')
    .insert({
      household_id: householdId,
      name: 'Household Shopping List',
    })
    .select('id')
    .single();

  if (insertErr || !created) {
    throw new Error(insertErr?.message || 'Failed to create shopping list.');
  }

  return created.id;
}

export async function fetchCloudShoppingList(householdId: string): Promise<ShoppingItem[]> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { data, error } = await supabase
    .from('shopping_list_items')
    .select('id, name, category, quantity, unit, is_ai_suggested, reason, is_completed')
    .eq('household_id', householdId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Failed to load cloud shopping list.');
  }

  return ((data || []) as CloudShoppingRow[]).map(mapCloudShoppingRow);
}

export async function addCloudShoppingItem(params: {
  householdId: string;
  userId: string;
  requestId?: string;
  item: Omit<ShoppingItem, 'id' | 'isCompleted'>;
}): Promise<ShoppingItem> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const listId = await ensurePrimaryShoppingListId(params.householdId, params.userId);

  const { data, error } = await supabase
    .from('shopping_list_items')
    .insert({
    ...(params.requestId ? {id:params.requestId}:{}),
      shopping_list_id: listId,
      household_id: params.householdId,
      created_by: params.userId,
      name: params.item.name.trim(),
      category: params.item.category || 'General',
      quantity: params.item.quantity || 1,
      unit: params.item.unit || 'pcs',
      is_ai_suggested: Boolean(params.item.isAiSuggested),
      reason: params.item.reason ?? null,
      is_completed: false,
    })
    .select('id, name, category, quantity, unit, is_ai_suggested, reason, is_completed')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to add shopping item.');
  }

  return mapCloudShoppingRow(data as CloudShoppingRow);
}

export async function toggleCloudShoppingItem(
  householdId: string,
  itemId: string,
  nextCompleted: boolean
): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { error } = await supabase
    .from('shopping_list_items')
    .update({ is_completed: nextCompleted })
    .eq('id', itemId)
    .eq('household_id', householdId);

  if (error) {
    throw new Error(error.message || 'Failed to update shopping item.');
  }
}

export async function deleteCloudShoppingItem(householdId: string, itemId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { error } = await supabase
    .from('shopping_list_items')
    .delete()
    .eq('id', itemId)
    .eq('household_id', householdId);

  if (error) {
    throw new Error(error.message || 'Failed to remove shopping item.');
  }
}

/** Merge only an explicitly compatible open item; optimistic guard avoids silent concurrent overwrite. */
export async function mergeCloudShoppingQuantity(householdId:string,item:ShoppingItem,quantity:number):Promise<void>{
 if(!supabase)throw new Error('Supabase client is not configured.');
 const {data,error}=await supabase.from('shopping_list_items').update({quantity})
   .eq('household_id',householdId).eq('id',item.id).eq('is_completed',false).eq('quantity',item.quantity).select('id');
 if(error||!data?.length)throw new Error(error?.message||'Shopping item changed. Refresh before adding more.');
}
