import { supabase } from '../lib/supabase';
import {
  HouseholdRecord,
  HouseholdRole,
  UserPreferencesRecord,
  UserProfileRecord,
} from '../types';

export interface HouseholdContextResult {
  profile: UserProfileRecord;
  household: HouseholdRecord;
  preferences: UserPreferencesRecord;
}

const DEFAULT_PREFERENCES: UserPreferencesRecord = {
  language: 'en',
  dietaryPrefs: [],
  darkMode: false,
};

function sanitizeLanguage(lang: unknown): UserPreferencesRecord['language'] {
  if (lang === 'en' || lang === 'hi' || lang === 'kn' || lang === 'ta' || lang === 'te') {
    return lang;
  }
  return 'en';
}

/**
 * Idempotently initialize or retrieve the authenticated user's profile,
 * primary household, owner membership, and preferences.
 */
export async function initializeAndLoadHouseholdContext(params: {
  userId: string;
  email: string | null;
  fullName?: string | null;
  householdName?: string | null;
}): Promise<HouseholdContextResult> {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const rpcPayload = {
    p_household_name: (params.householdName || '').trim() || 'My Haven Home',
    p_display_name: (params.fullName || '').trim() || null,
    p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    p_currency: 'INR',
  };

  const { data: rpcData, error: rpcError } = await supabase.rpc('initialize_household', rpcPayload);
  if (rpcError) {
    throw new Error(rpcError.message || 'Failed to initialize household.');
  }

  const initializedHouseholdId =
    rpcData && typeof rpcData === 'object' && 'household_id' in rpcData
      ? String((rpcData as { household_id: unknown }).household_id)
      : null;

  const [profileRes, membershipRes, prefsRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, active_household_id')
      .eq('id', params.userId)
      .maybeSingle(),
    supabase
      .from('household_memberships')
      .select('household_id, role, households ( id, name, owner_id, timezone, preferred_currency )')
      .eq('user_id', params.userId)
      .limit(1)
      .maybeSingle(),
    supabase
      .from('user_preferences')
      .select('language, dietary_prefs, dark_mode')
      .eq('user_id', params.userId)
      .maybeSingle(),
  ]);

  if (profileRes.error) {
    throw new Error(profileRes.error.message || 'Failed to load profile.');
  }
  if (membershipRes.error) {
    throw new Error(membershipRes.error.message || 'Failed to load household membership.');
  }

  const rawHousehold = membershipRes.data?.households as unknown as
    | {
        id: string;
        name: string;
        owner_id: string | null;
        timezone: string | null;
        preferred_currency: string | null;
      }
    | Array<{
        id: string;
        name: string;
        owner_id: string | null;
        timezone: string | null;
        preferred_currency: string | null;
      }>
    | null;

  const householdRow = Array.isArray(rawHousehold) ? rawHousehold[0] : rawHousehold;
  const householdId = householdRow?.id || membershipRes.data?.household_id || initializedHouseholdId;

  if (!householdId) {
    throw new Error('Household membership could not be resolved.');
  }

  const { count: membersCount } = await supabase
    .from('household_memberships')
    .select('id', { count: 'exact', head: true })
    .eq('household_id', householdId);

  const profile: UserProfileRecord = {
    id: params.userId,
    email: params.email,
    fullName: profileRes.data?.full_name ?? params.fullName ?? null,
    activeHouseholdId: profileRes.data?.active_household_id ?? householdId,
  };

  const household: HouseholdRecord = {
    id: householdId,
    name: householdRow?.name || rpcPayload.p_household_name,
    ownerId: householdRow?.owner_id ?? params.userId,
    timezone: householdRow?.timezone || rpcPayload.p_timezone,
    preferredCurrency: householdRow?.preferred_currency || 'INR',
    role: ((membershipRes.data?.role as HouseholdRole) || 'owner'),
    membersCount: membersCount && membersCount > 0 ? membersCount : 1,
  };

  const preferences: UserPreferencesRecord = prefsRes.data
    ? {
        language: sanitizeLanguage(prefsRes.data.language),
        dietaryPrefs: Array.isArray(prefsRes.data.dietary_prefs)
          ? prefsRes.data.dietary_prefs.map(String)
          : [],
        darkMode: Boolean(prefsRes.data.dark_mode),
      }
    : DEFAULT_PREFERENCES;

  return { profile, household, preferences };
}

export async function updateCloudProfileName(userId: string, fullName: string): Promise<string> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const trimmed = fullName.trim();
  if (!trimmed) throw new Error('Display name cannot be empty.');
  const { error } = await supabase
    .from('profiles')
    .update({ full_name: trimmed })
    .eq('id', userId);
  if (error) throw new Error(error.message || 'Failed to update display name.');
  return trimmed;
}

export async function updateCloudHouseholdName(householdId: string, name: string): Promise<string> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Household name cannot be empty.');
  const { error } = await supabase
    .from('households')
    .update({ name: trimmed })
    .eq('id', householdId);
  if (error) throw new Error(error.message || 'Failed to rename household.');
  return trimmed;
}

export async function updateCloudPreferences(
  userId: string,
  updates: Partial<UserPreferencesRecord>
): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const payload: Record<string, unknown> = { user_id: userId };
  if (updates.language !== undefined) payload.language = updates.language;
  if (updates.dietaryPrefs !== undefined) payload.dietary_prefs = updates.dietaryPrefs;
  if (updates.darkMode !== undefined) payload.dark_mode = updates.darkMode;

  const { error } = await supabase
    .from('user_preferences')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) throw new Error(error.message || 'Failed to save preferences.');
}
