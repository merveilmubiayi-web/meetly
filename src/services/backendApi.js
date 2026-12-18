import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_BACKEND_API_URL || 'https://meetly-rbqt.onrender.com/api/v1'
).replace(/\/+$/, '');
const SESSION_KEY = '@meetly/backend-session-v1';
let sessionPromise = null;

async function readStoredSession() {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function saveSession(userId, payload) {
  const stored = {
    userId,
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    expiresAt: Date.now() + Number(payload.expiresIn || 900) * 1000,
  };
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(stored));
  return stored;
}

async function postJson(path, body, accessToken) {
  const response = await fetch(API_BASE_URL + path, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || 'Le serveur Meetly est indisponible.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function createBackendSession(userId) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const supabaseAccessToken = data.session?.access_token;
  if (!supabaseAccessToken || data.session?.user?.id !== userId) {
    throw new Error('La session de connexion a expiré. Reconnecte-toi.');
  }
  const payload = await postJson('/auth/sync-supabase', {
    supabaseAccessToken,
    deviceLabel: 'MEETLY mobile',
  });
  if (!payload.accessToken || !payload.refreshToken) {
    throw new Error('Le backend Meetly n’a pas fourni une session valide.');
  }
  return saveSession(userId, payload);
}

async function refreshBackendSession(userId, stored) {
  const payload = await postJson('/auth/refresh', { refreshToken: stored.refreshToken });
  if (!payload.accessToken || !payload.refreshToken) {
    throw new Error('Le renouvellement de la session Meetly a échoué.');
  }
  return saveSession(userId, payload);
}

export async function getBackendAccessToken({ forceRefresh = false } = {}) {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    const userId = data.session?.user?.id;
    if (!userId || !data.session?.access_token) {
      throw new Error('Connexion requise pour accéder au stockage Meetly.');
    }

    const stored = await readStoredSession();
    if (!forceRefresh && stored?.userId === userId &&
        stored.accessToken && stored.expiresAt > Date.now() + 60_000) {
      return stored.accessToken;
    }

    if (stored?.userId === userId && stored.refreshToken) {
      try {
        const refreshed = await refreshBackendSession(userId, stored);
        return refreshed.accessToken;
      } catch (refreshError) {
        if (refreshError.status !== 401 && refreshError.status !== 403) throw refreshError;
      }
    }

    const created = await createBackendSession(userId);
    return created.accessToken;
  })();
  try {
    return await sessionPromise;
  } finally {
    sessionPromise = null;
  }
}

export async function backendPost(path, body, { retryUnauthorized = true } = {}) {
  let token = await getBackendAccessToken();
  try {
    return await postJson(path, body, token);
  } catch (error) {
    if (!retryUnauthorized || (error.status !== 401 && error.status !== 403)) throw error;
    token = await getBackendAccessToken({ forceRefresh: true });
    return postJson(path, body, token);
  }
}

export async function clearBackendSession() {
  await AsyncStorage.removeItem(SESSION_KEY);
}
