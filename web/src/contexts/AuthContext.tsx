import {disableExpiryPush} from "../components/ExpiryPush";
import React, { createContext, useCallback, useEffect, useRef, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase, supabaseConfigReason } from '../lib/supabase';
import {
  AuthActionResult,
  resendVerificationEmail,
  sendPasswordReset,
  signInWithPassword,
  signOutSession,
  signUpWithPassword,
  updatePassword,
} from '../services/auth';
import {
  initializeAndLoadHouseholdContext,
  updateCloudHouseholdName,
  updateCloudPreferences,
  updateCloudProfileName,
} from '../services/households';
import {
  AuthSessionSummary,
  AuthStatus,
  HouseholdRecord,
  UserPreferencesRecord,
  UserProfileRecord,
} from '../types';

export interface AuthContextValue {
  status: AuthStatus;
  isSupabaseConfigured: boolean;
  supabaseConfigReason: string | null;
  session: Session | null;
  user: AuthSessionSummary | null;
  profile: UserProfileRecord | null;
  household: HouseholdRecord | null;
  preferences: UserPreferencesRecord | null;
  pendingVerificationEmail: string | null;
  authError: string | null;
  sessionNotice: string | null;
  isBusy: boolean;
  signIn: (email: string, password: string) => Promise<AuthActionResult<{ user: User; session: Session }>>;
  signUp: (params: {
    email: string;
    password: string;
    fullName: string;
    householdName: string;
  }) => Promise<AuthActionResult<{ user: User | null; session: Session | null }>>;
  resendVerification: (email: string) => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  completePasswordRecovery: (newPassword: string) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  enterGuestMode: () => void;
  retryHouseholdSetup: () => Promise<void>;
  clearAuthNotices: () => void;
  updateProfileName: (fullName: string) => Promise<void>;
  renameHousehold: (name: string) => Promise<void>;
  savePreferences: (updates: Partial<UserPreferencesRecord>) => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

const GUEST_SESSION_KEY = 'haven_guest_mode_active_v2';

function summarizeUser(user: User | null): AuthSessionSummary | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  return {
    userId: user.id,
    email: user.email ?? null,
    emailVerified: Boolean(user.email_confirmed_at),
    fullName: typeof meta.full_name === 'string' ? meta.full_name : null,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('initializing');
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<AuthSessionSummary | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [household, setHousehold] = useState<HouseholdRecord | null>(null);
  const [preferences, setPreferences] = useState<UserPreferencesRecord | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const hadAuthenticatedSessionRef = useRef(false);
  const explicitSignOutRef = useRef(false);

  const clearAuthenticatedContext = useCallback(() => {
    setSession(null);
    setUser(null);
    setProfile(null);
    setHousehold(null);
    setPreferences(null);
    hadAuthenticatedSessionRef.current = false;
  }, []);

  const hydrateHouseholdForSession = useCallback(async (activeSession: Session) => {
    const activeUser = activeSession.user;
    const meta = (activeUser.user_metadata || {}) as Record<string, unknown>;
    const fullName = typeof meta.full_name === 'string' ? meta.full_name : null;
    const householdName = typeof meta.household_name === 'string' ? meta.household_name : null;

    setSession(activeSession);
    setUser(summarizeUser(activeUser));
    hadAuthenticatedSessionRef.current = true;
    localStorage.removeItem(GUEST_SESSION_KEY);

    try {
      const ctx = await initializeAndLoadHouseholdContext({
        userId: activeUser.id,
        email: activeUser.email ?? null,
        fullName,
        householdName,
      });
      setProfile(ctx.profile);
      setHousehold(ctx.household);
      setPreferences(ctx.preferences);
      setAuthError(null);
      setStatus('authenticated');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Your account is signed in, but household initialization failed.';
      setAuthError(message);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const bootstrap = async () => {
      if (!isSupabaseConfigured || !supabase) {
        if (!mounted) return;
        const wasGuest = localStorage.getItem(GUEST_SESSION_KEY) === 'true';
        setStatus(wasGuest ? 'guest' : 'unauthenticated');
        return;
      }

      try {
        const { data, error } = await supabase.auth.getSession();
        if (!mounted) return;

        if (error) {
          setAuthError('Previous session could not be restored. Please sign in again.');
          clearAuthenticatedContext();
          setStatus('unauthenticated');
          return;
        }

        if (data.session) {
          await hydrateHouseholdForSession(data.session);
        } else {
          const wasGuest = localStorage.getItem(GUEST_SESSION_KEY) === 'true';
          setStatus(wasGuest ? 'guest' : 'unauthenticated');
        }
      } catch {
        if (!mounted) return;
        setAuthError('Unable to restore your session. Please sign in again or continue as guest.');
        setStatus('unauthenticated');
      }
    };

    bootstrap();

    if (!isSupabaseConfigured || !supabase) {
      return () => {
        mounted = false;
      };
    }

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;

      if (event === 'PASSWORD_RECOVERY') {
        setSession(nextSession);
        setUser(summarizeUser(nextSession?.user ?? null));
        setAuthError(null);
        setStatus('password_recovery');
        return;
      }

      if (event === 'SIGNED_OUT') {
        const wasAuthenticated = hadAuthenticatedSessionRef.current;
        const userInitiated = explicitSignOutRef.current;
        explicitSignOutRef.current = false;
        clearAuthenticatedContext();
        localStorage.removeItem(GUEST_SESSION_KEY);
        if (wasAuthenticated && !userInitiated) {
          setSessionNotice('Your session expired or was signed out. Please sign in again.');
        }
        setStatus('unauthenticated');
        return;
      }

      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && nextSession) {
        await hydrateHouseholdForSession(nextSession);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [clearAuthenticatedContext, hydrateHouseholdForSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    setIsBusy(true);
    setAuthError(null);
    setSessionNotice(null);
    try {
      const result = await signInWithPassword({ email, password });
      if (!result.ok) {
        setAuthError(result.error || 'Sign in failed.');
        if (result.requiresVerification) {
          setPendingVerificationEmail(email.trim().toLowerCase());
          setStatus('awaiting_verification');
        }
      } else if (result.data?.session) {
        await hydrateHouseholdForSession(result.data.session);
      }
      return result;
    } finally {
      setIsBusy(false);
    }
  }, [hydrateHouseholdForSession]);

  const signUp = useCallback(
    async (params: { email: string; password: string; fullName: string; householdName: string }) => {
      setIsBusy(true);
      setAuthError(null);
      setSessionNotice(null);
      try {
        const result = await signUpWithPassword(params);
        if (!result.ok) {
          setAuthError(result.error || 'Account creation failed.');
          return result;
        }
        if (result.requiresVerification) {
          setPendingVerificationEmail(params.email.trim().toLowerCase());
          setStatus('awaiting_verification');
        } else if (result.data?.session) {
          await hydrateHouseholdForSession(result.data.session);
        }
        return result;
      } finally {
        setIsBusy(false);
      }
    },
    [hydrateHouseholdForSession]
  );

  const resendVerification = useCallback(async (email: string) => {
    setIsBusy(true);
    try {
      return await resendVerificationEmail(email);
    } finally {
      setIsBusy(false);
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    setIsBusy(true);
    try {
      return await sendPasswordReset(email);
    } finally {
      setIsBusy(false);
    }
  }, []);

  const completePasswordRecovery = useCallback(
    async (newPassword: string) => {
      setIsBusy(true);
      try {
        const res = await updatePassword(newPassword);
        if (res.ok && session) {
          await hydrateHouseholdForSession(session);
        }
        return res;
      } finally {
        setIsBusy(false);
      }
    },
    [hydrateHouseholdForSession, session]
  );

  const signOut = useCallback(async () => {
    setIsBusy(true);
    explicitSignOutRef.current = true;
    try {
      await disableExpiryPush().catch(()=>{});
      await signOutSession();
      clearAuthenticatedContext();
      localStorage.removeItem(GUEST_SESSION_KEY);
      setPendingVerificationEmail(null);
      setAuthError(null);
      setSessionNotice(null);
      setStatus('unauthenticated');
    } finally {
      setIsBusy(false);
    }
  }, [clearAuthenticatedContext]);

  const enterGuestMode = useCallback(() => {
    setAuthError(null);
    setSessionNotice(null);
    localStorage.setItem(GUEST_SESSION_KEY, 'true');
    setStatus('guest');
  }, []);

  const retryHouseholdSetup = useCallback(async () => {
    if (!session) {
      setStatus('unauthenticated');
      return;
    }
    setIsBusy(true);
    try {
      await hydrateHouseholdForSession(session);
    } finally {
      setIsBusy(false);
    }
  }, [hydrateHouseholdForSession, session]);

  const clearAuthNotices = useCallback(() => {
    setAuthError(null);
    setSessionNotice(null);
  }, []);

  const updateProfileName = useCallback(
    async (fullName: string) => {
      if (!user) return;
      const savedName = await updateCloudProfileName(user.userId, fullName);
      setUser((prev) => (prev ? { ...prev, fullName: savedName } : prev));
      setProfile((prev) => (prev ? { ...prev, fullName: savedName } : prev));
    },
    [user]
  );

  const renameHousehold = useCallback(
    async (name: string) => {
      if (!household) return;
      const saved = await updateCloudHouseholdName(household.id, name);
      setHousehold((prev) => (prev ? { ...prev, name: saved } : prev));
    },
    [household]
  );

  const savePreferences = useCallback(
    async (updates: Partial<UserPreferencesRecord>) => {
      if (!user) return;
      await updateCloudPreferences(user.userId, updates);
      setPreferences((prev) => ({
        language: updates.language ?? prev?.language ?? 'en',
        dietaryPrefs: updates.dietaryPrefs ?? prev?.dietaryPrefs ?? [],
        darkMode: updates.darkMode ?? prev?.darkMode ?? false,
      }));
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        status,
        isSupabaseConfigured,
        supabaseConfigReason,
        session,
        user,
        profile,
        household,
        preferences,
        pendingVerificationEmail,
        authError,
        sessionNotice,
        isBusy,
        signIn,
        signUp,
        resendVerification,
        requestPasswordReset,
        completePasswordRecovery,
        signOut,
        enterGuestMode,
        retryHouseholdSetup,
        clearAuthNotices,
        updateProfileName,
        renameHousehold,
        savePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
