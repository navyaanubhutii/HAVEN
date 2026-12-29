import {ExpiryPush} from "../components/ExpiryPush";
import {Membership} from '../components/Membership';
import React, { useEffect, useState } from 'react';
import { HouseholdProfile, ScreenType } from '../types';
import {
  Check,
  CheckCircle2,
  Cloud,
  Globe,
  HardDrive,
  Key,
  Loader2,
  LogOut,
  Pencil,
  ShieldCheck,
  UserCheck,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

interface ProfileScreenProps {
  profile: HouseholdProfile;
  onUpdateProfile: (updated: Partial<HouseholdProfile>) => void;
  onNavigate: (screen: ScreenType) => void;
  onLogout: () => void;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  profile,
  onUpdateProfile,
  onNavigate,
  onLogout,
}) => {
  const {
    status,
    isSupabaseConfigured,
    user,
    household,
    updateProfileName,
    renameHousehold,
    requestPasswordReset,
  } = useAuth();

  const isAuthenticated = status === 'authenticated';
  const [selectedLanguage, setSelectedLanguage] = useState(profile.language);
  const [dietaryPrefs, setDietaryPrefs] = useState<string[]>(profile.dietaryPrefs);

  const [displayNameInput, setDisplayNameInput] = useState(user?.fullName || '');
  const [householdNameInput, setHouseholdNameInput] = useState(household?.name || profile.name);
  const [isSavingIdentity, setIsSavingIdentity] = useState(false);
  const [identityFeedback, setIdentityFeedback] = useState<string | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  useEffect(() => {
    setSelectedLanguage(profile.language);
    setDietaryPrefs(profile.dietaryPrefs);
    setHouseholdNameInput(household?.name || profile.name);
  }, [profile, household]);

  useEffect(() => {
    setDisplayNameInput(user?.fullName || '');
  }, [user]);

  const languages = [
    { code: 'en', label: 'English' },
    { code: 'hi', label: 'Hindi (हिंदी)' },
    { code: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
    { code: 'ta', label: 'Tamil (தமிழ்)' },
    { code: 'te', label: 'Telugu (తెలుగు)' },
  ];

  const dietaryOptions = ['Vegetarian', 'Vegan', 'Gluten-Free', 'Jain', 'Non-Veg'];

  const toggleDietary = (opt: string) => {
    const updated = dietaryPrefs.includes(opt)
      ? dietaryPrefs.filter((p) => p !== opt)
      : [...dietaryPrefs, opt];
    setDietaryPrefs(updated);
    onUpdateProfile({ dietaryPrefs: updated });
  };

  const handleLanguageChange = (lang: HouseholdProfile['language']) => {
    setSelectedLanguage(lang);
    onUpdateProfile({ language: lang });
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    setIdentityFeedback(null);
    setIdentityError(null);
    setIsSavingIdentity(true);
    try {
      if (isAuthenticated) {
        if (displayNameInput.trim() && displayNameInput.trim() !== (user?.fullName || '')) {
          await updateProfileName(displayNameInput.trim());
        }
        if (householdNameInput.trim() && householdNameInput.trim() !== (household?.name || '')) {
          await renameHousehold(householdNameInput.trim());
        }
        setIdentityFeedback('Account and household details saved.');
      } else {
        if (householdNameInput.trim()) {
          onUpdateProfile({ name: householdNameInput.trim() });
          setIdentityFeedback('Local guest household name updated.');
        }
      }
    } catch (err) {
      setIdentityError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setIsSavingIdentity(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email) return;
    setResetMessage(null);
    const res = await requestPasswordReset(user.email);
    setResetMessage(
      res.ok
        ? `Password reset email sent to ${user.email}.`
        : res.error || 'Could not send password reset email.'
    );
  };

  return (
    <div className="space-y-5 pb-24 animate-fade-in max-w-md mx-auto">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Household & Settings</h1>
        <p className="text-xs text-slate-500">Manage account identity, household details, and preferences</p>
      </div>

      {/* Account & Household Card */}
      {isAuthenticated && user && household && <Membership key={user.userId+household.id} home={household.id} user={user.userId} owner={household.role==='owner'}/>}
      {isAuthenticated && user && household && <ExpiryPush key={user.userId+household.id} user={user.userId} home={household.id}/>}
      <div className="glass-panel p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-haven-600 text-white flex items-center justify-center font-bold text-lg shrink-0">
              {isAuthenticated ? <Cloud className="w-5 h-5" /> : <UserCheck className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="font-extrabold text-base text-slate-900 dark:text-white">
                {household?.name || profile.name}
              </h2>
              <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                <Users className="w-3.5 h-3.5" />
                <span>
                  {household?.membersCount ?? profile.membersCount} Household Member
                  {(household?.membersCount ?? profile.membersCount) === 1 ? '' : 's'}
                </span>
                {isAuthenticated && household?.role && (
                  <span className="px-1.5 py-0.5 rounded-full bg-haven-100 dark:bg-haven-900/50 text-haven-700 dark:text-haven-300 text-[10px] font-bold uppercase">
                    {household.role}
                  </span>
                )}
              </div>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
              isAuthenticated
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
            }`}
          >
            {isAuthenticated ? 'Cloud Synced' : 'Guest Mode'}
          </span>
        </div>

        {isAuthenticated && user ? (
          <div className="p-3 rounded-2xl bg-white/70 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Account</span>
              <span className="font-semibold text-slate-900 dark:text-white">{user.email}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Email verification</span>
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {user.emailVerified ? 'Verified' : 'Pending'}
              </span>
            </div>
          </div>
        ) : (
          <div className="p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/40 text-xs text-amber-900 dark:text-amber-200 space-y-2">
            <p>
              You are exploring HAVEN in isolated Guest Mode. Data stays only in this browser.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('auth')}
              className="text-xs font-bold text-haven-700 dark:text-haven-300 underline"
            >
              Sign in or create an account
            </button>
          </div>
        )}

        <form onSubmit={handleSaveIdentity} className="space-y-3 pt-1">
          {isAuthenticated && (
            <div>
              <label htmlFor="profile-display-name" className="block text-[11px] font-semibold text-slate-500 mb-1">
                Your Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="Your name"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-haven-600"
              />
            </div>
          )}

          <div>
            <label htmlFor="profile-household-name" className="block text-[11px] font-semibold text-slate-500 mb-1">
              Household Name
            </label>
            <div className="flex gap-2">
              <input
                id="profile-household-name"
                type="text"
                value={householdNameInput}
                onChange={(e) => setHouseholdNameInput(e.target.value)}
                placeholder="Household name"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-haven-600"
              />
              <button
                type="submit"
                disabled={isSavingIdentity}
                className="px-3.5 py-2.5 rounded-xl bg-haven-600 hover:bg-haven-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                {isSavingIdentity ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pencil className="w-3.5 h-3.5" />}
                <span>Save</span>
              </button>
            </div>
          </div>

          {identityFeedback && (
            <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              {identityFeedback}
            </p>
          )}
          {identityError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-medium">
              {identityError}
            </p>
          )}
        </form>
      </div>

      {/* Multilingual Selector */}
      <div className="glass-panel p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
          <Globe className="w-4 h-4 text-haven-600" />
          <span>Language Preference</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {languages.map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() => handleLanguageChange(lang.code as HouseholdProfile['language'])}
              className={`p-3 rounded-2xl text-xs font-semibold text-left transition-all border ${
                selectedLanguage === lang.code
                  ? 'bg-haven-600 text-white border-haven-600 shadow-sm'
                  : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dietary Preferences */}
      <div className="glass-panel p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
          <UtensilsCrossed className="w-4 h-4 text-amber-500" />
          <span>Dietary Preferences</span>
        </div>

        <div className="flex flex-wrap gap-2">
          {dietaryOptions.map((opt) => {
            const isSelected = dietaryPrefs.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() => toggleDietary(opt)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  isSelected
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                    : 'bg-white/60 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5" />}
                <span>{opt}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Security & Persistence Status Card */}
      <div className="glass-panel p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-haven-600" />
            <span>Persistence & Privacy</span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              isAuthenticated
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
            }`}
          >
            {isAuthenticated ? 'Cloud Account' : 'Local Guest'}
          </span>
        </div>

        <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
            <span className="inline-flex items-center gap-1.5">
              {isAuthenticated ? <Cloud className="w-3.5 h-3.5 text-emerald-600" /> : <HardDrive className="w-3.5 h-3.5 text-amber-600" />}
              Storage Backend
            </span>
            <span className="font-bold">
              {isAuthenticated
                ? 'Supabase PostgreSQL'
                : isSupabaseConfigured
                  ? 'Browser Local Storage (Guest)'
                  : 'Browser Local Storage (Unconfigured)'}
            </span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-haven-600" />
              Receipt Photos
            </span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">Processed transiently (Not stored)</span>
          </div>
        </div>

        {isAuthenticated && user?.email && (
          <div className="pt-1 space-y-2">
            <button
              type="button"
              onClick={handleSendPasswordReset}
              className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Send Password Reset Email
            </button>
            {resetMessage && (
              <p role="status" className="text-xs text-slate-600 dark:text-slate-300">
                {resetMessage}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Logout Button */}
      <button
        type="button"
        onClick={onLogout}
        className="w-full py-3.5 rounded-2xl border border-red-200 dark:border-red-950 text-red-600 dark:text-red-400 font-bold text-xs flex items-center justify-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
      >
        <LogOut className="w-4 h-4" />
        <span>{isAuthenticated ? 'Sign Out' : 'Exit Guest Mode'}</span>
      </button>
    </div>
  );
};
