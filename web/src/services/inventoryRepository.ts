import { supabase } from '../lib/supabase';
import {
  Category,
  ExpirySource,
  InventoryItem,
  ScanCommitOperation,
  StorageLocation,
  WasteHistoryItem,
} from '../types';
import {
  addDaysToISO,
  combineQuantities,
  computeDaysAndStatus,
  getLocalTodayISO,
  normalizeProductName,
} from './store';

export const GUEST_INVENTORY_KEY = 'haven_guest_inventory_v2';
export const GUEST_WASTE_KEY = 'haven_guest_waste_v2';
export const GUEST_SEED_IDS = new Set([
  'item-101',
  'item-102',
  'item-103',
  'item-104',
  'item-105',
  'item-106',
]);

export function createDefaultGuestInventory(): InventoryItem[] {
  const today = getLocalTodayISO();
  return [
    {
      id: 'item-101',
      name: 'Fresh Baby Spinach',
      category: 'Vegetables',
      quantity: 1,
      unit: 'pack',
      purchaseDate: today,
      expiryDate: today,
      storageLocation: 'Fridge',
      price: 40,
      status: 'expiring_today',
      daysRemaining: 0,
      isEstimatedExpiry: false,
      expirySource: 'user_entered',
    },
    {
      id: 'item-102',
      name: 'Amul T-Special Milk',
      category: 'Dairy',
      quantity: 2,
      unit: 'L',
      purchaseDate: today,
      expiryDate: addDaysToISO(today, 1),
      storageLocation: 'Fridge',
      price: 66,
      status: 'use_soon',
      daysRemaining: 1,
      isEstimatedExpiry: false,
      expirySource: 'user_entered',
    },
    {
      id: 'item-103',
      name: 'Whole Wheat Bread',
      category: 'Bakery',
      quantity: 1,
      unit: 'pack',
      purchaseDate: today,
      expiryDate: addDaysToISO(today, 3),
      storageLocation: 'Pantry',
      price: 45,
      status: 'use_soon',
      daysRemaining: 3,
      isEstimatedExpiry: true,
      expirySource: 'estimated',
    },
    {
      id: 'item-104',
      name: 'Fresh Hybrid Tomatoes',
      category: 'Vegetables',
      quantity: 1,
      unit: 'kg',
      purchaseDate: today,
      expiryDate: addDaysToISO(today, 5),
      storageLocation: 'Pantry',
      price: 50,
      status: 'fresh',
      daysRemaining: 5,
      isEstimatedExpiry: true,
      expirySource: 'estimated',
    },
    {
      id: 'item-105',
      name: 'Garlic Cloves',
      category: 'Vegetables',
      quantity: 200,
      unit: 'g',
      purchaseDate: today,
      expiryDate: addDaysToISO(today, 14),
      storageLocation: 'Pantry',
      price: 30,
      status: 'fresh',
      daysRemaining: 14,
      isEstimatedExpiry: true,
      expirySource: 'estimated',
    },
    {
      id: 'item-106',
      name: 'Spaghetti Pasta',
      category: 'Grains',
      quantity: 500,
      unit: 'g',
      purchaseDate: today,
      expiryDate: addDaysToISO(today, 120),
      storageLocation: 'Cabinet',
      price: 80,
      status: 'fresh',
      daysRemaining: 120,
      isEstimatedExpiry: true,
      expirySource: 'estimated',
    },
  ];
}

export function loadGuestInventory(): InventoryItem[] {
  const saved = localStorage.getItem(GUEST_INVENTORY_KEY) ?? localStorage.getItem('haven_inventory_v1');
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as InventoryItem[];
      if (Array.isArray(parsed)) {
        return parsed.map((item) => ({
          ...item,
          ...computeDaysAndStatus(item.expiryDate),
        }));
      }
    } catch {
      // ignore corrupted guest cache and fall back to seed
    }
  }
  return createDefaultGuestInventory();
}

export function saveGuestInventory(items: InventoryItem[]): void {
  localStorage.setItem(GUEST_INVENTORY_KEY, JSON.stringify(items));
}

export function loadGuestWasteHistory(): WasteHistoryItem[] {
  const saved = localStorage.getItem(GUEST_WASTE_KEY) ?? localStorage.getItem('haven_waste_v1');
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as WasteHistoryItem[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // ignore
    }
  }
  return [];
}

export function saveGuestWasteHistory(items: WasteHistoryItem[]): void {
  localStorage.setItem(GUEST_WASTE_KEY, JSON.stringify(items));
}

interface CloudInventoryRow {
  id: string;
  household_id: string;
  name: string;
  normalized_name: string | null;
  category: string;
  quantity: number | string;
  unit: string;
  purchase_date: string | null;
  expiry_date: string | null;
  storage_location: string;
  unit_price: number | string | null;
  total_price: number | string | null;
  price: number | string | null;
  currency: string | null;
  is_estimated_expiry: boolean;
  expiry_source: string | null;
  created_at?: string;
}

function mapCloudRowToInventoryItem(row: CloudInventoryRow): InventoryItem {
  const expiryDate = row.expiry_date || '';
  const { daysRemaining, status } = computeDaysAndStatus(expiryDate);
  const rawSource = row.expiry_source;
  const expirySource: ExpirySource =
    rawSource === 'manufacturer_verified' ||
    rawSource === 'user_entered' ||
    rawSource === 'estimated' ||
    rawSource === 'unknown'
      ? rawSource
      : row.is_estimated_expiry
        ? 'estimated'
        : expiryDate
          ? 'user_entered'
          : 'unknown';

  const totalPrice =
    row.total_price !== null && row.total_price !== undefined
      ? Number(row.total_price)
      : row.price !== null && row.price !== undefined
        ? Number(row.price)
        : undefined;

  return {
    id: row.id,
    name: row.name,
    category: (row.category || 'Other') as Category,
    quantity: Number(row.quantity ?? 1),
    unit: row.unit || 'pcs',
    purchaseDate: row.purchase_date || getLocalTodayISO(),
    expiryDate,
    storageLocation: (row.storage_location || 'Pantry') as StorageLocation,
    price: totalPrice,
    unitPrice: row.unit_price !== null && row.unit_price !== undefined ? Number(row.unit_price) : undefined,
    currency: row.currency || undefined,
    status,
    daysRemaining,
    isEstimatedExpiry: expirySource === 'estimated',
    expirySource,
  };
}

export async function fetchCloudInventory(householdId: string): Promise<InventoryItem[]> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { data, error } = await supabase
    .from('inventory_items')
    .select(
      'id, household_id, name, normalized_name, category, quantity, unit, purchase_date, expiry_date, storage_location, unit_price, total_price, currency, expiry_source, created_at'
    )
    .eq('household_id', householdId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Failed to load cloud inventory.');
  }

  return ((data || []) as CloudInventoryRow[]).map(mapCloudRowToInventoryItem);
}

export async function addCloudInventoryItem(params: {
  householdId: string;
  userId: string;
  requestId?: string;
  item: Omit<InventoryItem, 'id' | 'status' | 'daysRemaining'>;
}): Promise<InventoryItem> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const expirySource: ExpirySource =
    params.item.expirySource || (params.item.isEstimatedExpiry ? 'estimated' : params.item.expiryDate ? 'user_entered' : 'unknown');

  const payload = {
    ...(params.requestId ? {id:params.requestId}:{}),
    household_id: params.householdId,
    created_by: params.userId,
    name: params.item.name.trim(),
    normalized_name: normalizeProductName(params.item.name),
    category: params.item.category,
    quantity: params.item.quantity,
    unit: params.item.unit,
    purchase_date: params.item.purchaseDate || getLocalTodayISO(),
    expiry_date: params.item.expiryDate ? params.item.expiryDate : null,
    storage_location: params.item.storageLocation,
    unit_price: params.item.unitPrice ?? null,
    total_price: params.item.price ?? null,
    currency: params.item.currency ?? 'INR',
    expiry_source: expirySource,
    source_type: 'manual',
  };

  const { data, error } = await supabase
    .from('inventory_items')
    .insert(payload)
    .select(
      'id, household_id, name, normalized_name, category, quantity, unit, purchase_date, expiry_date, storage_location, unit_price, total_price, currency, expiry_source'
    )
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to save item to cloud pantry.');
  }

  return mapCloudRowToInventoryItem(data as CloudInventoryRow);
}

export async function deleteCloudInventoryItem(householdId: string, itemId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { error } = await supabase
    .from('inventory_items')
    .delete()
    .eq('id', itemId)
    .eq('household_id', householdId);

  if (error) {
    throw new Error(error.message || 'Failed to delete item from cloud pantry.');
  }
}

export async function updateCloudInventoryQuantity(
  householdId:string,itemId:string,newQuantity:number,expected?:{quantity:number;remainingPrice?:number}
):Promise<void>{
  if(!supabase)throw new Error('Supabase client is not configured.');
  if(!expected&&newQuantity<=0){await deleteCloudInventoryItem(householdId,itemId);return;}
  const table=supabase.from('inventory_items');
  const payload={quantity:Math.round(newQuantity*1000)/1000,...(expected?.remainingPrice!==undefined?{total_price:expected.remainingPrice}: {})};
  let q=(newQuantity<=0?table.delete():table.update(payload)).eq('id',itemId).eq('household_id',householdId);
  if(expected)q=q.eq('quantity',expected.quantity);
  const {data,error}=await q.select('id');
  if(error||!data?.length)throw new Error(error?.message||'Pantry batch changed. Refresh before logging cooking.');
}

export async function commitCloudScanOperations(params: {
  householdId: string;
  operations: ScanCommitOperation[];
  clientRequestId: string;
}): Promise<{ addedCount: number; combinedCount: number; skippedCount: number }> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const serializedOps = params.operations.map((op) => {
    const sc = op.item;
    const expirySource: ExpirySource =
      sc.expirySource || (sc.isEstimatedExpiry ? 'estimated' : sc.expiryDate ? 'user_entered' : 'unknown');

    return {
      action: op.action,
      target_item_id: op.targetItemId ?? null,
      confirmed_different_expiry_merge: Boolean(op.confirmedDifferentExpiryMerge),
      item: {
        name: sc.name.trim(),
        normalized_name: sc.normalizedName || normalizeProductName(sc.name),
        category: sc.category,
        quantity: sc.quantity,
        unit: sc.unit,
        purchase_date: sc.purchaseDate || getLocalTodayISO(),
        expiry_date: sc.expiryDate || null,
        storage_location: sc.storageLocation,
        unit_price: sc.unitPrice ?? null,
        total_price: sc.totalPrice ?? null,
        currency: sc.currency || 'INR',
        expiry_source: expirySource,
        is_estimated_expiry: expirySource === 'estimated',
      },
    };
  });

  const { data, error } = await supabase.rpc('commit_inventory_operations', {
    p_household_id: params.householdId,
    p_client_request_id: params.clientRequestId,
    p_operations: serializedOps,
  });

  if (error) {
    throw new Error(error.message || 'Failed to save scanned receipt items to cloud pantry.');
  }

  const res = (data || {}) as Record<string, unknown>;
  return {
    addedCount: Number(res.added_count) || 0,
    combinedCount: Number(res.combined_count) || 0,
    skippedCount: Number(res.skipped_count) || 0,
  };
}

export function applyLocalScanOperations(
  existingInventory: InventoryItem[],
  operations: ScanCommitOperation[]
): {
  nextInventory: InventoryItem[];
  addedCount: number;
  combinedCount: number;
  skippedCount: number;
} {
  let addedCount = 0;
  let combinedCount = 0;
  let skippedCount = 0;
  const nowTs = Date.now();
  const next = [...existingInventory];
  const newBatches: InventoryItem[] = [];

  operations.forEach((op, idx) => {
    if (op.action === 'skip') {
      skippedCount += 1;
      return;
    }
    const sc = op.item;
    const expirySource = sc.expirySource || (sc.isEstimatedExpiry ? 'estimated' : 'user_entered');
    const { daysRemaining, status } = computeDaysAndStatus(sc.expiryDate);

    if (op.action === 'combine' && op.targetItemId) {
      const targetIdx = next.findIndex((i) => i.id === op.targetItemId);
      if (targetIdx !== -1) {
        const existing = next[targetIdx];
        const combined = combineQuantities(existing.quantity, existing.unit, sc.quantity, sc.unit);
        const differentExpiry = Boolean(
          existing.expiryDate && sc.expiryDate && existing.expiryDate !== sc.expiryDate
        );
        if (combined && (!differentExpiry || op.confirmedDifferentExpiryMerge)) {
          const keptExpiry =
            existing.expiryDate && sc.expiryDate
              ? existing.expiryDate <= sc.expiryDate
                ? existing.expiryDate
                : sc.expiryDate
              : existing.expiryDate || sc.expiryDate;
          const keptSource =
            existing.expiryDate && sc.expiryDate && sc.expiryDate < existing.expiryDate
              ? expirySource
              : existing.expirySource || (existing.isEstimatedExpiry ? 'estimated' : 'user_entered');
          const updatedMeta = computeDaysAndStatus(keptExpiry);
          next[targetIdx] = {
            ...existing,
            quantity: combined.quantity,
            unit: combined.unit,
            expiryDate: keptExpiry,
            expirySource: keptSource,
            isEstimatedExpiry: keptSource === 'estimated',
            price:
              existing.price !== undefined || sc.totalPrice != null
                ? Math.round(((existing.price || 0) + (sc.totalPrice || 0)) * 100) / 100
                : undefined,
            daysRemaining: updatedMeta.daysRemaining,
            status: updatedMeta.status,
          };
          combinedCount += 1;
          return;
        }
      }
    }

    newBatches.push({
      id: `item-scan-${nowTs}-${idx}`,
      name: sc.name.trim(),
      category: sc.category,
      quantity: sc.quantity,
      unit: sc.unit,
      purchaseDate: sc.purchaseDate,
      expiryDate: sc.expiryDate,
      storageLocation: sc.storageLocation,
      price: sc.totalPrice != null ? sc.totalPrice : undefined,
      unitPrice: sc.unitPrice != null ? sc.unitPrice : undefined,
      currency: sc.currency || undefined,
      status,
      daysRemaining,
      isEstimatedExpiry: expirySource === 'estimated',
      expirySource,
    });
    addedCount += 1;
  });

  return {
    nextInventory: [...newBatches, ...next],
    addedCount,
    combinedCount,
    skippedCount,
  };
}

interface CloudWasteRow {
  id: string;
  item_name: string;
  category: string;
  quantity: number | string;
  unit: string;
  price: number | string | null;
  action_type: 'used_before_expiry' | 'wasted';
  logged_at: string;
}

export async function fetchCloudWasteHistory(householdId: string): Promise<WasteHistoryItem[]> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { data, error } = await supabase
    .from('waste_history')
    .select('id, item_name, category, quantity, unit, price:estimated_cost_inr, action_type, logged_at')
    .eq('household_id', householdId)
    .order('logged_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Failed to load waste history.');
  }

  return ((data || []) as CloudWasteRow[]).map((row) => ({
    id: row.id,
    itemName: row.item_name,
    category: row.category || 'Other',
    quantity: Number(row.quantity ?? 1),
    unit: row.unit || 'pcs',
    price: row.price !== null && row.price !== undefined ? Number(row.price) : undefined,
    actionType: row.action_type,
    loggedAt: row.logged_at,
  }));
}

export async function logCloudWasteEvent(params: {
  householdId: string;
  entry: Omit<WasteHistoryItem, 'id' | 'loggedAt'>;
}): Promise<WasteHistoryItem> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { data, error } = await supabase
    .from('waste_history')
    .insert({
      household_id: params.householdId,
      item_name: params.entry.itemName,
      category: params.entry.category,
      quantity: params.entry.quantity,
      unit: params.entry.unit,
      estimated_cost_inr: params.entry.price ?? null,
      action_type: params.entry.actionType,
    })
    .select('id, item_name, category, quantity, unit, price:estimated_cost_inr, action_type, logged_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to record consumption history.');
  }

  const row = data as CloudWasteRow;
  return {
    id: row.id,
    itemName: row.item_name,
    category: row.category || 'Other',
    quantity: Number(row.quantity ?? 1),
    unit: row.unit || 'pcs',
    price: row.price !== null && row.price !== undefined ? Number(row.price) : undefined,
    actionType: row.action_type,
    loggedAt: row.logged_at,
  };
}

/** Atomic confirmation with server-side membership and stale batch checks. */
export async function commitKitchenCooking(householdId:string, requestId:string, allocations:{batch:InventoryItem;quantity:number}[]){
 if(!supabase)throw new Error('Cloud is unavailable.');
 const {error}=await supabase.rpc('commit_kitchen_cooking',{
   p_household_id:householdId,p_request_id:requestId,
   p_allocations:allocations.filter(a=>Math.trunc(a.quantity*1000)>0).map(({batch,quantity})=>({id:batch.id,name:batch.name,unit:batch.unit,quantity:Math.trunc(quantity*1000)/1000,expected_quantity:batch.quantity,expiry_date:batch.expiryDate})),
 });
 if(error)throw new Error(error.message);
}
