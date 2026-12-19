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

export async function backendPutBinary(path, body, contentType, { retryUnauthorized = true, onProgress } = {}) {
  const send = (token, supabaseToken) => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', API_BASE_URL + path, true);
    xhr.timeout = 180000;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.setRequestHeader('Authorization', 'Bearer ' + token);
    if (supabaseToken) xhr.setRequestHeader('X-Supabase-Access-Token', supabaseToken);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && typeof onProgress === 'function') {
        onProgress(Math.max(1, Math.min(97, Math.round((event.loaded / event.total) * 97))));
      }
    };
    xhr.onload = () => {
      let payload = {};
      try { payload = JSON.parse(xhr.responseText || '{}'); } catch {}
      if (xhr.status < 200 || xhr.status >= 300) {
        const error = new Error(payload.message || 'Le transfert du fichier vers Meetly a échoué.');
        error.status = xhr.status;
        reject(error);
        return;
      }
      resolve(payload);
    };
    xhr.onerror = () => reject(new Error('Connexion interrompue pendant le transfert du fichier.'));
    xhr.ontimeout = () => reject(new Error('Le transfert du fichier a dépassé le délai autorisé.'));
    xhr.onabort = () => reject(new Error('Le transfert du fichier a été annulé.'));
    xhr.send(body);
  });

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

async function requestJson(method, path, body, { retryUnauthorized = true } = {}) {
  const send = async (token, supabaseToken) => {
    const response = await fetch(API_BASE_URL + path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(supabaseToken ? { 'X-Supabase-Access-Token': supabaseToken } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.message || 'Le serveur Meetly est indisponible.');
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

export const backendPatch = (path, body, options) => requestJson('PATCH', path, body, options);
export const backendDelete = (path, options) => requestJson('DELETE', path, undefined, options);

export async function clearBackendSession() {
  backendSession = null;
}
