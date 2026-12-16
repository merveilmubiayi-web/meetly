import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { presenceManager } from '../utils/presenceManager';
import { unregisterPush } from '../utils/pushNotifications';

const AuthContext = createContext(null);
const RECENT_ACCOUNTS_KEY = '@meetly/recent-accounts';

async function rememberAccount(user) {
  if (!user?.email) return;
  try {
    const stored = await AsyncStorage.getItem(RECENT_ACCOUNTS_KEY);
    const accounts = stored ? JSON.parse(stored) : [];
    const nextAccount = {
      id: user.id,
      email: user.email,
      name: user.user_metadata?.name || user.email.split('@')[0],
      avatarUrl: user.user_metadata?.avatar_url || null,
    };
    const nextAccounts = [nextAccount, ...accounts.filter((account) => account.email !== user.email)].slice(0, 5);
    await AsyncStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(nextAccounts));
  } catch (error) {
    console.warn('Recent accounts could not be saved:', error.message);
  }
}

async function ensureProfile(user) {
  if (!user) return null;
  const profile = {
    id: user.id,
    name: user.user_metadata?.name || user.email?.split('@')[0] || 'Meetly user',
    username: user.user_metadata?.username || null,
    phone_number: user.user_metadata?.phoneNumber || null,
    avatar_url: user.user_metadata?.avatar_url || null,
  };
  const { data, error } = await supabase
    .from('profiles')
    .upsert(profile, { onConflict: 'id', ignoreDuplicates: true })
    .select()
    .maybeSingle();
  if (error) throw error;
  return data || profile;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    let authEventReceived = false;
    let sessionRevision = 0;
    let sessionEffectsTimer = null;

    // Never let a slow profile/database request keep the whole app behind
    // the initial loading screen. Navigation only needs the auth session.
    const applySession = (nextSession) => {
      if (!mounted) return;
      const revision = ++sessionRevision;
      const nextUser = nextSession?.user || null;

      setSession(nextSession || null);
      setUser(nextUser);
      setLoading(false);

      // Do not call Supabase data/realtime APIs from inside onAuthStateChange.
      // Supabase Auth holds an internal lock while notifying listeners; starting
      // another Supabase request synchronously here can stall session restoration.
      setProfile(null);
      if (sessionEffectsTimer) clearTimeout(sessionEffectsTimer);
      sessionEffectsTimer = setTimeout(() => {
        if (!mounted || revision !== sessionRevision) return;
        if (nextUser) {
          rememberAccount(nextUser);
          presenceManager.initialize(nextUser.id).catch(() => {});
          // Profile hydration is deliberately non-blocking for app startup.
          ensureProfile(nextUser)
            .then((nextProfile) => {
              if (mounted && revision === sessionRevision) setProfile(nextProfile);
            })
            .catch((error) => {
              console.warn('Profile initialization failed:', error.message);
              if (mounted && revision === sessionRevision) setProfile(null);
            });
        } else {
          presenceManager.destroy().catch(() => {});
        }
      }, 0);
    };

    const loadingFallback = setTimeout(() => {
      if (mounted) setLoading(false);
    }, 8000);

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authEventReceived = true;
      applySession(nextSession);
    });

    supabase.auth.getSession()
      .then(({ data, error }) => {
        clearTimeout(loadingFallback);
        if (error) console.warn('Session restoration failed:', error.message);
        // An auth event is newer/more authoritative than this initial snapshot.
        if (!authEventReceived) applySession(data?.session || null);
      })
      .catch((error) => {
        clearTimeout(loadingFallback);
        console.warn('Session restoration failed:', error.message);
        if (mounted && !authEventReceived) setLoading(false);
      });

    return () => {
      mounted = false;
      clearTimeout(loadingFallback);
      if (sessionEffectsTimer) clearTimeout(sessionEffectsTimer);
      listener.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(
    () => ({
      session,
      user,
      profile,
      loading,
      isAuthenticated: Boolean(user),
      signOut: async () => { await unregisterPush(); return supabase.auth.signOut(); },
      refreshProfile: async () => {
        if (!user) return null;
        const nextProfile = await ensureProfile(user);
        setProfile(nextProfile);
        return nextProfile;
      },
    }),
    [session, user, profile, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
