import { supabase } from '../lib/supabase';
import { GuestDataSummary, InventoryItem, ShoppingItem } from '../types';
import {
  GUEST_INVENTORY_KEY,
  GUEST_SEED_IDS,
  GUEST_WASTE_KEY,
  loadGuestInventory,
} from './inventoryRepository';
import {
  GUEST_SHOPPING_KEY,
  GUEST_SHOPPING_SEED_IDS,
  loadGuestShoppingList,
} from './shoppingRepository';
import { getLocalTodayISO, normalizeProductName } from './store';

const MIGRATION_DISMISS_PREFIX = 'haven_migration_dismissed_v2_';

export interface GuestMigrationPayload {
  inventoryItems: InventoryItem[];
  shoppingItems: ShoppingItem[];
  summary: GuestDataSummary;
}

export function isMigrationPromptDismissed(userId: string): boolean {
  return localStorage.getItem(`${MIGRATION_DISMISS_PREFIX}${userId}`) === 'true';
}

export function dismissMigrationPrompt(userId: string): void {
  localStorage.setItem(`${MIGRATION_DISMISS_PREFIX}${userId}`, 'true');
}

/**
 * Inspect local guest storage for user-created (non-seed) inventory or shopping items.
 * Never mixes guest data automatically into authenticated cloud state.
 */
export function inspectGuestDataForMigration(cloudInventory: InventoryItem[]): GuestMigrationPayload {
  const hasExplicitGuestInventory =
    localStorage.getItem(GUEST_INVENTORY_KEY) !== null ||
    localStorage.getItem('haven_inventory_v1') !== null;
  const hasExplicitGuestShopping =
    localStorage.getItem(GUEST_SHOPPING_KEY) !== null ||
    localStorage.getItem('haven_shopping_v1') !== null;

  const rawInventory = hasExplicitGuestInventory ? loadGuestInventory() : [];
  const rawShopping = hasExplicitGuestShopping ? loadGuestShoppingList() : [];

  const userInventory = rawInventory.filter((item) => !GUEST_SEED_IDS.has(item.id));
  const userShopping = rawShopping.filter((item) => !GUEST_SHOPPING_SEED_IDS.has(item.id));

  const cloudNames = new Set(cloudInventory.map((c) => normalizeProductName(c.name)).filter(Boolean));
  const duplicateNamesCount = userInventory.filter((item) =>
    cloudNames.has(normalizeProductName(item.name))
  ).length;

  const hasMeaningfulData = userInventory.length > 0 || userShopping.length > 0;

  return {
    inventoryItems: userInventory,
    shoppingItems: userShopping,
    summary: {
      inventoryCount: userInventory.length,
      shoppingCount: userShopping.length,
      wasteCount: 0,
      hasMeaningfulData,
      duplicateNamesCount,
    },
  };
}

export interface GuestMigrationExecutionResult {
  alreadyMigrated: boolean;
  insertedInventory: number;
  skippedInventory: number;
  insertedShopping: number;
}

export async function executeGuestMigration(params: {
  householdId: string;
  migrationKey: string;
  inventoryItems: InventoryItem[];
  shoppingItems: ShoppingItem[];
}): Promise<GuestMigrationExecutionResult> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const serializedInventory = params.inventoryItems.map((item) => ({
    name: item.name,
    normalized_name: normalizeProductName(item.name),
    category: item.category,
    quantity: item.quantity,
    unit: item.unit,
    purchase_date: item.purchaseDate || getLocalTodayISO(),
    expiry_date: item.expiryDate || null,
    storage_location: item.storageLocation,
    unit_price: item.unitPrice ?? null,
    total_price: item.price ?? null,
    currency: item.currency || 'INR',
    expiry_source: item.expirySource || (item.isEstimatedExpiry ? 'estimated' : 'user_entered'),
    is_estimated_expiry: Boolean(item.isEstimatedExpiry),
  }));

  const serializedShopping = params.shoppingItems.map((item) => ({
    name: item.name,
    category: item.category,
    quantity: item.quantity,
    unit: item.unit,
    is_ai_suggested: Boolean(item.isAiSuggested),
    reason: item.reason ?? null,
    is_completed: Boolean(item.isCompleted),
  }));

  const { data, error } = await supabase.rpc('migrate_guest_data', {
    p_household_id: params.householdId,
    p_migration_key: params.migrationKey,
    p_inventory_items: serializedInventory,
    p_shopping_items: serializedShopping,
  });

  if (error) {
    throw new Error(error.message || 'Failed to migrate local guest data.');
  }

  const res = (data || {}) as Record<string, unknown>;
  return {
    alreadyMigrated: Boolean(res.already_migrated),
    insertedInventory: Number(res.inserted_inventory) || 0,
    skippedInventory: Number(res.skipped_inventory) || 0,
    insertedShopping: Number(res.inserted_shopping) || 0,
  };
}

export function clearLocalGuestWorkspaceData(): void {
  localStorage.removeItem(GUEST_INVENTORY_KEY);
  localStorage.removeItem(GUEST_SHOPPING_KEY);
  localStorage.removeItem(GUEST_WASTE_KEY);
  localStorage.removeItem('haven_inventory_v1');
  localStorage.removeItem('haven_shopping_v1');
  localStorage.removeItem('haven_waste_v1');
}
