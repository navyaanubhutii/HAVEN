import { createClient, SupabaseClient } from '@supabase/supabase-js';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const rawUrl = (env.VITE_SUPABASE_URL || '').trim();
const rawPublishableKey = (
  env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const isSupabaseConfigured =
  isValidHttpUrl(rawUrl) && rawPublishableKey.length > 0;

export const supabaseConfigReason: string | null = isSupabaseConfigured
  ? null
  : !rawUrl
    ? 'Supabase URL (VITE_SUPABASE_URL) is not configured in this environment.'
    : !isValidHttpUrl(rawUrl)
      ? 'Supabase URL (VITE_SUPABASE_URL) is not a valid http(s) URL.'
      : 'Supabase public key (VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY) is not configured.';

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawPublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

/**
 * Build a safe same-origin redirect URL for Supabase email verification / password recovery.
 * Rejects protocol-relative or cross-origin paths to prevent open redirects.
 */
export function getSafeAuthRedirectUrl(relativePath = '/'): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  const cleanPath =
    relativePath.startsWith('/') && !relativePath.startsWith('//')
      ? relativePath
      : '/';
  return `${origin}${cleanPath}`;
}
