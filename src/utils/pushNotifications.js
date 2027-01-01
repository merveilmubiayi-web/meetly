import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { backendPost } from '../services/backendApi';

// Ne fait rien sur le web : les notifications push d'une PWA sont un autre système (service worker).
export const pushSupported = Platform.OS === 'ios' || Platform.OS === 'android';

if (pushSupported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export async function setupNotificationChannels(labels = {}) {
  if (!pushSupported) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: labels.notifications || 'Notifications', importance: Notifications.AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync('messages', { name: labels.messages || 'Messages', importance: Notifications.AndroidImportance.HIGH, vibrationPattern: [0, 200, 100, 200] });
    await Notifications.setNotificationChannelAsync('calls', {
      name: labels.calls || 'Appels',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      vibrationPattern: [0, 800, 400, 800, 400, 800],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
    });
  }
  await Notifications.setNotificationCategoryAsync('incoming_call', [
    { identifier: 'accept', buttonTitle: labels.reply || 'Répondre', options: { opensAppToForeground: true } },
    { identifier: 'decline', buttonTitle: labels.decline || 'Refuser', options: { opensAppToForeground: false, isDestructive: true } },
  ]);
}

let registeredToken = null;

export async function registerForPush(labels = {}) {
  if (!pushSupported) return null;
  try {
    if (!Device.isDevice) return null; // simulateur : pas de push
    await setupNotificationChannels(labels);

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return null;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    if (!token) return null;

    await backendPost('/calls/push-token', { token, platform: Platform.OS });
    registeredToken = token;
    return token;
  } catch (error) {
    console.warn('Push registration failed:', error?.message || error);
    return null;
  }
}

// À appeler avant signOut : ce téléphone ne doit plus recevoir les notifications de ce compte
export async function unregisterPush() {
  if (!registeredToken) return;
  try { await backendPost('/calls/push-token/remove', { token: registeredToken }); } catch { /* ignore */ }
  registeredToken = null;
}
