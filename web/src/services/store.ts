import {canonicalIngredient} from '../kitchen/ingredients';
import { DuplicateCandidate, ExpirySource, ExpiryStatus, ExtractedScanItem, InventoryItem } from '../types';

/** Return today's local calendar date as YYYY-MM-DD (avoids UTC offset drift). */
export function getLocalTodayISO(dateObj: Date = new Date()): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Add days to a YYYY-MM-DD date string using UTC calendar arithmetic (DST-safe). */
export function addDaysToISO(isoDate: string, days: number): string {
  if (!isValidISODate(isoDate)) return getLocalTodayISO();
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function isValidISODate(value: string | undefined | null): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

/**
 * Deterministic calendar-day expiry classification.
 * Never throws and never invents a date for empty or invalid values.
 */
export function computeDaysAndStatus(
  expiryDateStr: string | undefined | null,
  referenceDate: Date = new Date()
): { daysRemaining: number | null; status: ExpiryStatus; isValidDate: boolean } {
  const raw = (expiryDateStr || '').trim();
  if (!raw || raw.toLowerCase() === 'unknown' || !isValidISODate(raw)) {
    return { daysRemaining: null, status: 'unknown', isValidDate: false };
  }

  const [y, m, d] = raw.split('-').map(Number);
  const expDay = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  const todayDay = Math.floor(Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate()) / 86400000);
  const daysRemaining = expDay - todayDay;

  let status: ExpiryStatus = 'fresh';
  if (daysRemaining < 0) status = 'expired';
  else if (daysRemaining === 0) status = 'expiring_today';
  else if (daysRemaining <= 3) status = 'use_soon';

  return { daysRemaining, status, isValidDate: true };
}

export function getExpirySourceLabel(source?: ExpirySource, isEstimatedFallback?: boolean): string {
  const resolved: ExpirySource = source || (isEstimatedFallback ? 'estimated' : 'user_entered');
  switch (resolved) {
    case 'manufacturer_verified':
      return 'Manufacturer label';
    case 'user_entered':
      return 'User entered';
    case 'estimated':
      return 'Estimated';
    case 'unknown':
    default:
      return 'Unknown expiry';
  }
}

export function computePantryHealthScore(items: InventoryItem[]): number {
  let scored = 0;
  let penalty = 0;
  items.forEach((item) => {
    const { status } = computeDaysAndStatus(item.expiryDate);
    if (status === 'unknown') return;
    scored += 1;
    if (status === 'expired') penalty += 25;
    else if (status === 'expiring_today') penalty += 15;
    else if (status === 'use_soon') penalty += 5;
  });
  if (scored === 0) return 100;
  const rawScore = 100 - penalty / scored;
  return Math.max(0, Math.min(100, Math.round(rawScore)));
}

/** Normalize product names consistently with backend product_catalog.normalize_product_name */
export function normalizeProductName(name: string): string {
  return (name || '')
    .toLowerCase()
    .trim()
    .replace(/\b\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|grams?|ml|l|ltr|ltrs|litres?|liters?|pkts?|packs?|pcs?|nos?)\b/g, ' ')
    .replace(/\b(?:fresh|organic|premium|classic|special|pack of \d+)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UNIT_CONVERSION: Record<string, { base: string; factor: number }> = {
  g: { base: 'g', factor: 1 },
  kg: { base: 'g', factor: 1000 },
  ml: { base: 'ml', factor: 1 },
  l: { base: 'ml', factor: 1000 },
  pcs: { base: 'pcs', factor: 1 },
  pack: { base: 'pack', factor: 1 },
  bottle: { base: 'bottle', factor: 1 },
  box: { base: 'box', factor: 1 },
  can: { base: 'can', factor: 1 },
  jar: { base: 'jar', factor: 1 },
  dozen: { base: 'pcs', factor: 12 },
  bunch: { base: 'bunch', factor: 1 },
};

export function areUnitsCompatible(unitA: string, unitB: string): boolean {
  const a = UNIT_CONVERSION[(unitA || '').toLowerCase()];
  const b = UNIT_CONVERSION[(unitB || '').toLowerCase()];
  if (!a || !b) return (unitA || '').toLowerCase() === (unitB || '').toLowerCase();
  return a.base === b.base;
}

/** Combine two compatible quantities, keeping the larger unit when appropriate. */
export function combineQuantities(qtyA: number, unitA: string, qtyB: number, unitB: string): { quantity: number; unit: string } | null {
  if (!areUnitsCompatible(unitA, unitB)) return null;
  const a = UNIT_CONVERSION[(unitA || '').toLowerCase()];
  const b = UNIT_CONVERSION[(unitB || '').toLowerCase()];
  if (!a || !b) {
    return { quantity: Math.round((qtyA + qtyB) * 100) / 100, unit: unitA };
  }
  const totalBase = qtyA * a.factor + qtyB * b.factor;
  if (a.base === 'g') {
    return totalBase >= 1000
      ? { quantity: Math.round((totalBase / 1000) * 100) / 100, unit: 'kg' }
      : { quantity: Math.round(totalBase * 100) / 100, unit: 'g' };
  }
  if (a.base === 'ml') {
    return totalBase >= 1000
      ? { quantity: Math.round((totalBase / 1000) * 100) / 100, unit: 'L' }
      : { quantity: Math.round(totalBase * 100) / 100, unit: 'ml' };
  }
  return { quantity: Math.round(totalBase * 100) / 100, unit: unitA === 'dozen' ? 'pcs' : unitA };
}

/**
 * Identify potential duplicate inventory items for an extracted receipt item.
 * Never automatically merges — surfaces structured hints for explicit human choice.
 */
export function findPotentialDuplicates(
  candidate: ExtractedScanItem,
  existingInventory: InventoryItem[]
): DuplicateCandidate[] {
  const normCand = normalizeProductName(candidate.normalizedName || candidate.name);
  if (!normCand) return [];
  const candTokens = new Set(normCand.split(' ').filter((t) => t.length >= 2));

  const matches: DuplicateCandidate[] = [];

  for (const existing of existingInventory) {
    const normExist = normalizeProductName(existing.name);
    if (!normExist) continue;

    let score = 0;
    const reasons: string[] = [];

    if (normCand === normExist) {
      score += 5;
      reasons.push('Same product name');
    } else if(canonicalIngredient(candidate.name)===canonicalIngredient(existing.name)) {
      score+=4;
      reasons.push('Recognized culinary ingredient alias — confirm product and batch');
    } else if (normCand.includes(normExist) || normExist.includes(normCand)) {
      score += 3;
      reasons.push('Similar product name');
    } else {
      const existTokens = new Set(normExist.split(' ').filter((t) => t.length >= 2));
      const overlap = [...candTokens].filter((t) => existTokens.has(t));
      const unionSize = new Set([...candTokens, ...existTokens]).size;
      const jaccard = unionSize > 0 ? overlap.length / unionSize : 0;
      if (overlap.length >= 2 || (overlap.length >= 1 && jaccard >= 0.5)) {
        score += 2.5;
        reasons.push('Matching keywords');
      } else {
        continue;
      }
    }

    if (candidate.category === existing.category) {
      score += 1;
    }
    if (candidate.storageLocation === existing.storageLocation) {
      score += 0.5;
    }
    if (candidate.purchaseDate && existing.purchaseDate && candidate.purchaseDate === existing.purchaseDate) {
      score += 0.5;
      reasons.push('same purchase date');
    }

    const unitsCompatible = areUnitsCompatible(candidate.unit, existing.unit);
    const differentExpiry = Boolean(candidate.expiryDate && existing.expiryDate && candidate.expiryDate !== existing.expiryDate);

    if (unitsCompatible) {
      reasons.push('compatible unit');
    }
    if (differentExpiry) {
      reasons.push('different expiry date');
    }

    matches.push({
      existingItem: existing,
      reason: reasons.join(' · '),
      unitsCompatible,
      differentExpiry,
      matchScore: score,
    });
  }

  return matches.sort((a, b) => b.matchScore - a.matchScore);
}
