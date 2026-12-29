import { AuthError, Session, User } from '@supabase/supabase-js';
import { getSafeAuthRedirectUrl, isSupabaseConfigured, supabase } from '../lib/supabase';

export interface AuthActionResult<T = undefined> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
  requiresVerification?: boolean;
}

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  householdName?: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Email address is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  return null;
}

export function mapAuthError(error: AuthError | Error | unknown): { message: string; code: string } {
  const rawMessage =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : 'Authentication failed. Please try again.';
  const lower = rawMessage.toLowerCase();

  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return {
      code: 'invalid_credentials',
      message: 'Incorrect email or password. Please check your credentials and try again.',
    };
  }
  if (lower.includes('email not confirmed') || lower.includes('email_not_confirmed')) {
    return {
      code: 'email_not_confirmed',
      message: 'Please verify your email address before signing in. You can resend the verification email below.',
    };
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return {
      code: 'user_exists',
      message: 'An account with this email already exists. Try signing in or resetting your password.',
    };
  }
  if (lower.includes('expired') || lower.includes('invalid token') || lower.includes('otp_expired')) {
    return {
      code: 'expired_link',
      message: 'This verification or recovery link has expired or is invalid. Please request a new one.',
    };
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      code: 'rate_limited',
      message: 'Too many requests right now. Please wait a moment before trying again.',
    };
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return {
      code: 'network_error',
      message: 'Unable to reach the authentication service. Check your internet connection and try again.',
    };
  }
  if (lower.includes('password should be at least')) {
    return {
      code: 'weak_password',
      message: 'Password must be at least 8 characters long.',
    };
  }

  return {
    code: 'auth_error',
    message: rawMessage,
  };
}

export async function signUpWithPassword(
  input: SignUpInput
): Promise<AuthActionResult<{ user: User | null; session: Session | null }>> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      code: 'not_configured',
      error: 'Cloud authentication is not configured in this environment. You can continue in local guest mode.',
    };
  }

  const emailErr = validateEmail(input.email);
  if (emailErr) return { ok: false, code: 'validation_error', error: emailErr };

  const pwErr = validatePassword(input.password);
  if (pwErr) return { ok: false, code: 'validation_error', error: pwErr };

  const fullName = input.fullName.trim();
  if (!fullName) {
    return { ok: false, code: 'validation_error', error: 'Full name is required.' };
  }

  const householdName = (input.householdName || '').trim() || `${fullName}'s Home`;

  try {
    const { data, error } = await supabase.auth.signUp({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      options: {
        emailRedirectTo: getSafeAuthRedirectUrl('/'),
        data: {
          full_name: fullName,
          household_name: householdName,
        },
      },
    });

    if (error) {
      const mapped = mapAuthError(error);
      return { ok: false, code: mapped.code, error: mapped.message };
    }

    const requiresVerification = !data.session;
    return {
      ok: true,
      data: { user: data.user, session: data.session },
      requiresVerification,
    };
  } catch (err) {
    const mapped = mapAuthError(err);
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}

export async function signInWithPassword(
  input: SignInInput
): Promise<AuthActionResult<{ user: User; session: Session }>> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      code: 'not_configured',
      error: 'Cloud authentication is not configured in this environment.',
    };
  }

  const emailErr = validateEmail(input.email);
  if (emailErr) return { ok: false, code: 'validation_error', error: emailErr };

  if (!input.password) {
    return { ok: false, code: 'validation_error', error: 'Password is required.' };
  }

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: input.email.trim().toLowerCase(),
      password: input.password,
    });

    if (error) {
      const mapped = mapAuthError(error);
      return {
        ok: false,
        code: mapped.code,
        error: mapped.message,
        requiresVerification: mapped.code === 'email_not_confirmed',
      };
    }

    if (!data.session || !data.user) {
      return { ok: false, code: 'no_session', error: 'Sign-in did not return an active session.' };
    }

    return { ok: true, data: { user: data.user, session: data.session } };
  } catch (err) {
    const mapped = mapAuthError(err);
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}

export async function resendVerificationEmail(email: string): Promise<AuthActionResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: 'Cloud authentication is not configured.' };
  }
  const emailErr = validateEmail(email);
  if (emailErr) return { ok: false, code: 'validation_error', error: emailErr };

  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: getSafeAuthRedirectUrl('/') },
    });
    if (error) {
      const mapped = mapAuthError(error);
      return { ok: false, code: mapped.code, error: mapped.message };
    }
    return { ok: true };
  } catch (err) {
    const mapped = mapAuthError(err);
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}

export async function sendPasswordReset(email: string): Promise<AuthActionResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: 'Cloud authentication is not configured.' };
  }
  const emailErr = validateEmail(email);
  if (emailErr) return { ok: false, code: 'validation_error', error: emailErr };

  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: getSafeAuthRedirectUrl('/'),
    });
    if (error) {
      const mapped = mapAuthError(error);
      return { ok: false, code: mapped.code, error: mapped.message };
    }
    return { ok: true };
  } catch (err) {
    const mapped = mapAuthError(err);
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}

export async function updatePassword(newPassword: string): Promise<AuthActionResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: 'Cloud authentication is not configured.' };
  }
  const pwErr = validatePassword(newPassword);
  if (pwErr) return { ok: false, code: 'validation_error', error: pwErr };

  try {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      const mapped = mapAuthError(error);
      return { ok: false, code: mapped.code, error: mapped.message };
    }
    return { ok: true };
  } catch (err) {
    const mapped = mapAuthError(err);
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}

export async function signOutSession(): Promise<AuthActionResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: true };
  }
  try {
    const { error } = await supabase.auth.signOut();
    if (error) {
      const mapped = mapAuthError(error);
      return { ok: false, code: mapped.code, error: mapped.message };
    }
    return { ok: true };
  } catch (err) {
    const mapped = mapAuthError(err);
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}
