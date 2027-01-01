import { createContext, useContext, useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { supabase } from '../lib/supabase';
import { presenceManager } from '../utils/presenceManager';
import { unregisterPush } from '../utils/pushNotifications';
import { clearBackendSession } from '../services/backendApi';

const AuthContext = createContext(null);
const RECENT_ACCOUNTS_KEY = '@meetly/recent-accounts';

function getIdentityMetadata(user) {
  const metadata = user?.user_metadata || {};
  const emailName = user?.email?.split('@')[0] || 'Meetly user';
  const displayName = [metadata.name, metadata.full_name, metadata.fullName, metadata.display_name, metadata.user_name]
    .find((value) => typeof value === 'string' && value.trim()) || emailName;
  const avatarUrl = [metadata.avatar_url, metadata.picture, metadata.photo_url, metadata.profile_image_url]
    .find((value) => typeof value === 'string' && value.trim()) || null;
  return {
    name: displayName.trim().slice(0, 80),
    username: typeof metadata.username === 'string' && metadata.username.trim()
      ? metadata.username.trim().replace(/^@/, '').slice(0, 30)
      : null,
    phone_number: typeof metadata.phoneNumber === 'string' && metadata.phoneNumber.trim()
      ? metadata.phoneNumber.trim().slice(0, 30)
      : null,
    avatar_url: avatarUrl,
  };
}

async function rememberAccount(user) {
  if (!user?.email) return;
  try {
    const stored = await AsyncStorage.getItem(RECENT_ACCOUNTS_KEY);
    const accounts = stored ? JSON.parse(stored) : [];
    const metadata = getIdentityMetadata(user);
    const nextAccount = {
      id: user.id,
      email: user.email,
      name: metadata.name,
      avatarUrl: metadata.avatar_url,
    };
    const nextAccounts = [nextAccount, ...accounts.filter((account) => account.email !== user.email)].slice(0, 5);
    await AsyncStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(nextAccounts));
  } catch (error) {
    console.warn('Recent accounts could not be saved:', error.message);
    __DEV__ && console.warn('Recent accounts could not be saved:', error.message);
  }
}

async function ensureProfile(user) {
  if (!user) return null;
  const metadata = getIdentityMetadata(user);
  const candidate = { id: user.id, ...metadata };
  const { data: inserted, error: insertError } = await supabase
    .from('profiles')
    .upsert(candidate, { onConflict: 'id', ignoreDuplicates: true })
    .select()
    .maybeSingle();
  if (insertError) throw insertError;
  if (inserted) return inserted;

  const { data: existing, error: readError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();
  if (readError) throw readError;
  if (!existing) throw new Error('Le profil Meetly n’a pas pu être créé ou retrouvé.');

  // Compléter uniquement les champs encore vides ou génériques : ne jamais écraser
  // le nom, le pseudo ou la photo que la personne a déjà personnalisés dans Meetly.
  const updates = {};
  const genericNames = new Set(['', 'meetly user', user.email?.split('@')[0]?.toLowerCase()]);
  if ((!existing.name || genericNames.has(String(existing.name).trim().toLowerCase())) && metadata.name) {
    updates.name = metadata.name;
  }
  if (!existing.avatar_url && metadata.avatar_url) updates.avatar_url = metadata.avatar_url;
  if (!existing.username && metadata.username) updates.username = metadata.username;
  if (!existing.phone_number && metadata.phone_number) updates.phone_number = metadata.phone_number;

  if (Object.keys(updates).length) {
    const { data: updated, error: updateError } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', user.id)
      .select()
      .maybeSingle();
    if (updateError) throw updateError;
    return updated || { ...existing, ...updates };
  }
  return existing;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  const beginPasswordRecovery = useCallback(() => setIsPasswordRecovery(true), []);

  useEffect(() => {
    let mounted = true;
    const applySession = async (nextSession, authEvent) => {
      if (authEvent === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
        await SecureStore.deleteItemAsync('meetly.biometric.session.v1').catch(() => undefined);
      } else if (nextSession?.access_token && nextSession?.refresh_token) {
        try {
          const biometricEnabled = await SecureStore.getItemAsync('meetly.biometric.session.v1');
          if (biometricEnabled) {
            await SecureStore.setItemAsync('meetly.biometric.session.v1', JSON.stringify({
              access_token: nextSession.access_token,
              refresh_token: nextSession.refresh_token,
            }));
          }
        } catch (error) {
          console.warn('Biometric session refresh could not be saved:', error?.message);
        }
      }
      if (!mounted) return;
      setSession(nextSession || null);
      setUser(nextSession?.user || null);

      if (nextSession?.user) {
        rememberAccount(nextSession.user);
        // ✅ Initialiser la présence globale dès le login (un seul canal Realtime pour toute l'app)
        presenceManager.initialize(nextSession.user.id).catch(() => {});
      } else {
        // 🔴 Nettoyer la présence au logout
        presenceManager.destroy().catch(() => {});
      }

      try {
        setProfile(nextSession?.user ? await ensureProfile(nextSession.user) : null);
      } catch (error) {
        console.warn('Profile initialization failed:', error.message);
        __DEV__ && console.warn('Profile initialization failed:', error.message);
        setProfile(null);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    supabase.auth.getSession().then(({ data }) => applySession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) =>
      applySession(nextSession, event)
    );
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(
    () => ({
      session,
      user: isPasswordRecovery ? null : user,
      profile: isPasswordRecovery ? null : profile,
      isPasswordRecovery,
      beginPasswordRecovery,
      loading,
      isAuthenticated: Boolean(user),
      signOut: async () => {
        await unregisterPush();
        await clearBackendSession();
        return supabase.auth.signOut();
      },
      refreshProfile: async () => {
        if (!user) return null;
        const nextProfile = await ensureProfile(user);
        setProfile(nextProfile);
        return nextProfile;
      },
    }),
    [session, user, profile, loading, isPasswordRecovery]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}