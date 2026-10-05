import { Alert, Platform } from 'react-native';

// Petit bus d'événements : n'importe quel écran peut afficher une boîte de dialogue,
// rendue par <DialogHost /> (monté une seule fois dans AppNavigator).
// Pourquoi : Alert.alert() de React Native est un NO-OP sur le web (react-native-web),
// donc toutes les erreurs de l'app (mot de passe incorrect, etc.) étaient silencieuses.
const listeners = new Set();

export function subscribeDialog(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function showDialog({ title, message, buttons }) {
  const dialog = {
    id: `${Date.now()}-${Math.random()}`,
    title: title || '',
    message: message || '',
    buttons: buttons?.length ? buttons : [{ text: 'OK' }],
  };
  if (listeners.size > 0) {
    listeners.forEach((listener) => listener(dialog));
    return;
  }
  // Filet de sécurité si le host n'est pas encore monté
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert([dialog.title, dialog.message].filter(Boolean).join('\n\n'));
  } else {
    Alert.alert(dialog.title, dialog.message, buttons);
  }
}
