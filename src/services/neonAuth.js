import AsyncStorage from '@react-native-async-storage/async-storage';
import { MEETLY_API_URL } from '../config/meetlyApi';

const SESSION_KEY = '@meetly/neon-auth-session';

async function request(path, body, accessToken) {
  const response = await fetch(`${MEETLY_API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.message;
    throw new Error(Array.isArray(message) ? message.join(', ') : message || `Erreur API (${response.status})`);
  }
  return payload;
}

async function persistSession(session) {
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function syncNeonIdentity({ supabaseAccessToken, password, displayName, username, phoneNumber }) {
  if (!supabaseAccessToken) throw new Error('Session Supabase absente. Reconnectez-vous.');
  const session = await request('/auth/sync-supabase', {
    supabaseAccessToken,
    password,
    displayName,
    username: username || undefined,
    phoneNumber: phoneNumber || undefined,
  });
  return persistSession(session);
}

export async function logoutNeonIdentity() {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    const session = raw ? JSON.parse(raw) : null;
    if (session?.accessToken) await request('/auth/logout', undefined, session.accessToken);
  } catch (error) {
    console.warn('Neon session logout failed:', error?.message || error);
  } finally {
    await AsyncStorage.removeItem(SESSION_KEY);
  }
}
