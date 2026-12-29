import React, { useState } from 'react';
import { HavenLogo } from '../components/Logo';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Home,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { validateEmail, validatePassword } from '../services/auth';

type AuthViewMode = 'signin' | 'signup' | 'forgot';

export const AuthScreen: React.FC = () => {
  const {
    status,
    isSupabaseConfigured,
    supabaseConfigReason,
    pendingVerificationEmail,
    authError,
    sessionNotice,
    isBusy,
    signIn,
    signUp,
    resendVerification,
    requestPasswordReset,
    completePasswordRecovery,
    enterGuestMode,
    retryHouseholdSetup,
    signOut,
    clearAuthNotices,
  } = useAuth();

  const [mode, setMode] = useState<AuthViewMode>('signin');
  const [fullName, setFullName] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const switchMode = (nextMode: AuthViewMode) => {
    setMode(nextMode);
    setLocalError(null);
    setInfoMessage(null);
    clearAuthNotices();
  };

  // Dedicated Household Setup Error Recovery View
  if (status === 'error') {
    return (
      <div className="min-h-screen bg-linen dark:bg-charcoal flex flex-col justify-center p-6 max-w-md mx-auto">
        <div className="glass-panel p-6 rounded-3xl border border-red-200 dark:border-red-900/60 space-y-4 text-center">
          <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Household setup needs attention
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {authError || 'We signed you in, but could not initialize your household workspace.'}
          </p>
          <div className="space-y-2 pt-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={retryHouseholdSetup}
              className="w-full py-3 rounded-xl bg-haven-600 hover:bg-haven-700 text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>Retry Household Setup</span>
            </button>
            <button
              type="button"
              onClick={signOut}
              className="w-full py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Dedicated Awaiting Email Verification View
  if (status === 'awaiting_verification') {
    const targetEmail = pendingVerificationEmail || email;
    const handleResend = async () => {
      setLocalError(null);
      setInfoMessage(null);
      const res = await resendVerification(targetEmail);
      if (res.ok) {
        setInfoMessage('Verification email resent. Check your inbox and spam folder.');
      } else {
        setLocalError(res.error || 'Could not resend verification email.');
      }
    };

    return (
      <div className="min-h-screen bg-linen dark:bg-charcoal flex flex-col justify-center p-6 max-w-md mx-auto">
        <div className="glass-panel p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-4 text-center">
          <HavenLogo size={56} className="justify-center" />
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Verify your email
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            We sent a verification link to{' '}
            <span className="font-bold text-slate-900 dark:text-white">{targetEmail || 'your email'}</span>.
            Open the link to activate your HAVEN household, then sign in.
          </p>

          {(localError || authError) && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 text-left">
              {localError || authError}
            </div>
          )}

          {infoMessage && (
            <div role="status" className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 text-left">
              {infoMessage}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={isBusy || !targetEmail}
              onClick={handleResend}
              className="w-full py-3 rounded-xl bg-haven-600 hover:bg-haven-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              <span>Resend Verification Email</span>
            </button>

            <button
              type="button"
              onClick={signOut}
              className="w-full py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Back to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Dedicated Password Recovery Reset View (from email recovery link)
  if (status === 'password_recovery') {
    const handleResetPassword = async (e: React.FormEvent) => {
      e.preventDefault();
      setLocalError(null);
      const pwErr = validatePassword(password);
      if (pwErr) {
        setLocalError(pwErr);
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      const res = await completePasswordRecovery(password);
      if (!res.ok) {
        setLocalError(res.error || 'Could not update password.');
      }
    };

    return (
      <div className="min-h-screen bg-linen dark:bg-charcoal flex flex-col justify-center p-6 max-w-md mx-auto">
        <div className="glass-panel p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-4">
          <HavenLogo size={56} className="justify-center" />
          <div className="text-center">
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Set a new password
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Choose a strong password (at least 8 characters).
            </p>
          </div>

          <form onSubmit={handleResetPassword} className="space-y-3">
            <div>
              <label htmlFor="recovery-password" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                New Password
              </label>
              <input
                id="recovery-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
                required
              />
            </div>

            <div>
              <label htmlFor="recovery-confirm" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Confirm New Password
              </label>
              <input
                id="recovery-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
                required
              />
            </div>

            {localError && (
              <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {localError}
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-3 rounded-xl bg-haven-600 hover:bg-haven-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              <span>Update Password</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMessage(null);
    clearAuthNotices();

    if (!isSupabaseConfigured) {
      setLocalError(
        'Cloud authentication is not configured yet in this environment. Continue as Demo Guest for local persistence.'
      );
      return;
    }

    const emailErr = validateEmail(email);
    if (emailErr) {
      setLocalError(emailErr);
      return;
    }

    if (mode === 'forgot') {
      const res = await requestPasswordReset(email);
      if (res.ok) {
        setInfoMessage('If an account exists for that email, a password reset link has been sent.');
      } else {
        setLocalError(res.error || 'Could not send reset email.');
      }
      return;
    }

    const pwErr = validatePassword(password);
    if (pwErr) {
      setLocalError(pwErr);
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim()) {
        setLocalError('Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      const res = await signUp({
        email,
        password,
        fullName,
        householdName: householdName.trim() || `${fullName.trim()}'s Home`,
      });
      if (!res.ok) {
        setLocalError(res.error || 'Account creation failed.');
      }
      return;
    }

    const res = await signIn(email, password);
    if (!res.ok) {
      setLocalError(res.error || 'Sign in failed.');
    }
  };

  const displayedError = localError || authError;

  return (
    <div className="min-h-screen bg-linen dark:bg-charcoal flex flex-col justify-center p-6 max-w-md mx-auto">
      <div className="text-center mb-6">
        <HavenLogo size={68} className="justify-center mb-3" />
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          {mode === 'signup'
            ? 'Create your Haven'
            : mode === 'forgot'
              ? 'Reset your password'
              : 'Welcome back'}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {mode === 'signup'
            ? 'Set up your household memory layer'
            : mode === 'forgot'
              ? 'We will email you a secure recovery link'
              : 'Sign in to sync your household pantry'}
        </p>
      </div>

      {sessionNotice && (
        <div
          role="status"
          className="mb-4 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{sessionNotice}</span>
        </div>
      )}

      {!isSupabaseConfigured && (
        <div
          role="status"
          className="mb-4 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 space-y-1"
        >
          <div className="font-bold">Supabase cloud environment not configured</div>
          <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
            {supabaseConfigReason} Use <span className="font-semibold">Continue as Demo Guest</span> to explore HAVEN with isolated browser storage.
          </p>
        </div>
      )}

      {/* Auth Card */}
      <div className="glass-panel p-6 rounded-3xl shadow-sm border border-slate-200/80 dark:border-slate-800">
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {mode === 'signup' && (
            <>
              <div>
                <label htmlFor="auth-fullname" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Navya Anubhuti"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="auth-household" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Household Name <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <Home className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                  <input
                    id="auth-household"
                    type="text"
                    value={householdName}
                    onChange={(e) => setHouseholdName(e.target.value)}
                    placeholder="e.g. Green Nest"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
                required
              />
            </div>
          </div>

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Password
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-[11px] font-semibold text-haven-700 dark:text-haven-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-11 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-confirm-password" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
                  required
                />
              </div>
            </div>
          )}

          {displayedError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{displayedError}</span>
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isBusy || !isSupabaseConfigured}
            className="w-full py-3.5 rounded-xl bg-haven-600 hover:bg-haven-700 disabled:opacity-55 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-md shadow-haven-600/20 transition-all flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haven-600"
          >
            {isBusy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Please wait...</span>
              </>
            ) : (
              <>
                <span>
                  {mode === 'signup'
                    ? 'Create Account'
                    : mode === 'forgot'
                      ? 'Send Reset Link'
                      : 'Sign In'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {mode === 'forgot' && (
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="text-xs text-slate-600 dark:text-slate-300 hover:text-haven-600 font-semibold inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
          </div>
        )}

        <div className="relative my-5 text-center">
          <hr className="border-slate-200 dark:border-slate-800" />
          <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-linen dark:bg-charcoal px-3 text-xs text-slate-400 font-medium">
            OR
          </span>
        </div>

        <button
          type="button"
          onClick={enterGuestMode}
          className="w-full py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-haven-600"
        >
          <UserCheck className="w-4 h-4 text-haven-600 dark:text-haven-400" />
          <span>Continue as Demo Guest</span>
        </button>

        {mode !== 'forgot' && (
          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={() => switchMode(mode === 'signup' ? 'signin' : 'signup')}
              className="text-xs text-slate-500 hover:text-haven-600 dark:hover:text-haven-400 font-medium"
            >
              {mode === 'signup' ? 'Already have an account? Sign In' : "Don't have an account? Create Account"}
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-center gap-2 mt-6 text-xs text-slate-400">
        <ShieldCheck className="w-4 h-4 text-haven-600" />
        <span>
          {isSupabaseConfigured
            ? 'Supabase authentication · Local receipt OCR'
            : 'Guest mode uses isolated local browser storage'}
        </span>
      </div>
    </div>
  );
};
