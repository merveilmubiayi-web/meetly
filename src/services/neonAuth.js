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

export async function registerNeonIdentity({ userId, email, password, displayName, username, phoneNumber }) {
  const session = await request('/auth/register', {
    userId,
    email,
    password,
    displayName,
    username: username || undefined,
    phoneNumber: phoneNumber || undefined,
    deviceLabel: 'MEETLY mobile',
  });
  return persistSession(session);
}

export async function loginNeonIdentity({ email, password, user }) {
  try {
    const session = await request('/auth/login', {
      email,
      password,
      deviceLabel: 'MEETLY mobile',
    });
    return persistSession(session);
  } catch (loginError) {
    // Supabase has already verified this password. On the first migrated login,
    // create the corresponding Neon record with the exact same UUID.
    if (!user?.id || !/incorrect|unauthorized|401/i.test(loginError.message)) throw loginError;
    const session = await request('/auth/register', {
      userId: user.id,
      email,
      password,
      displayName: user.user_metadata?.name || email.split('@')[0],
      username: user.user_metadata?.username || undefined,
      phoneNumber: user.user_metadata?.phoneNumber || undefined,
      deviceLabel: 'MEETLY mobile',
    });
    return persistSession(session);
  }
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
