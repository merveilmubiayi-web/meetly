import { supabase } from '../lib/supabase';

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_BACKEND_API_URL || 'https://meetly-rbqt.onrender.com/api/v1'
).replace(/\/+$/, '');

export function getBackendSocketUrl() {
  return API_BASE_URL.replace(/\/api\/v1$/, '');
}
let backendSession = null;
let sessionPromise = null;

async function saveSession(userId, payload) {
  const stored = {
    userId,
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    expiresAt: Date.now() + Number(payload.expiresIn || 900) * 1000,
  };
  backendSession = stored;
  return stored;
}

async function postJson(path, body, accessToken, supabaseAccessToken) {
  const response = await fetch(API_BASE_URL + path, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
      ...(supabaseAccessToken ? { 'X-Supabase-Access-Token': supabaseAccessToken } : {}),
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

async function getJson(path, accessToken, supabaseAccessToken) {
  const response = await fetch(API_BASE_URL + path, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
      ...(supabaseAccessToken ? { 'X-Supabase-Access-Token': supabaseAccessToken } : {}),
    },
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

    const stored = backendSession;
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

async function getCurrentSupabaseAccessToken() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.access_token || null;
}

export async function backendPost(path, body, { retryUnauthorized = true } = {}) {
  let token = await getBackendAccessToken();
  let supabaseToken = await getCurrentSupabaseAccessToken();
  try {
    return await postJson(path, body, token, supabaseToken);
  } catch (error) {
    if (!retryUnauthorized || (error.status !== 401 && error.status !== 403)) throw error;
    token = await getBackendAccessToken({ forceRefresh: true });
    supabaseToken = await getCurrentSupabaseAccessToken();
    return postJson(path, body, token, supabaseToken);
  }
}

export async function backendPutBinary(path, body, contentType, { retryUnauthorized = true } = {}) {
  const send = async (token, supabaseToken) => {
    const response = await fetch(API_BASE_URL + path, {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': contentType,
        Authorization: 'Bearer ' + token,
        ...(supabaseToken ? { 'X-Supabase-Access-Token': supabaseToken } : {}),
      },
      body,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.message || 'Le transfert du fichier vers Meetly a échoué.');
      error.status = response.status;
      throw error;
    }
    return payload;
  };

  let token = await getBackendAccessToken();
  let supabaseToken = await getCurrentSupabaseAccessToken();
  try {
    return await send(token, supabaseToken);
  } catch (error) {
    if (!retryUnauthorized || (error.status !== 401 && error.status !== 403)) throw error;
    token = await getBackendAccessToken({ forceRefresh: true });
    supabaseToken = await getCurrentSupabaseAccessToken();
    return send(token, supabaseToken);
  }
}

export async function backendGet(path, { retryUnauthorized = true } = {}) {
  let token = await getBackendAccessToken();
  let supabaseToken = await getCurrentSupabaseAccessToken();
  try {
    return await getJson(path, token, supabaseToken);
  } catch (error) {
    if (!retryUnauthorized || (error.status !== 401 && error.status !== 403)) throw error;
    token = await getBackendAccessToken({ forceRefresh: true });
    supabaseToken = await getCurrentSupabaseAccessToken();
    return getJson(path, token, supabaseToken);
  }
}

export async function clearBackendSession() {
  backendSession = null;
}
