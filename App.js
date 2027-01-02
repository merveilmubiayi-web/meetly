import { Component } from 'react';
import * as Sentry from '@sentry/react-native';
import { ObserveRoot } from 'expo-observe';
import { Button, Platform, LogBox, StyleSheet, Text, View } from 'react-native';
import 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/contexts/AuthContext';
import { AppProvider } from './src/contexts/AppContext';
import { ThemeProvider } from './src/contexts/ThemeContext';
import AppNavigator from './src/navigation/AppNavigator';
import DialogHost from './src/components/DialogHost';
import { I18nProvider } from './src/i18n/I18nContext';

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
if (sentryDsn) Sentry.init({ dsn: sentryDsn, environment: __DEV__ ? 'development' : 'production', tracesSampleRate: __DEV__ ? 1 : 0.1, enableNativeFramesTracking: true, sendDefaultPii: false, beforeSend(event) { if (event.user) delete event.user; if (event.extra) delete event.extra; if (event.request) { delete event.request.data; delete event.request.cookies; delete event.request.headers; delete event.request.query_string; } if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(({ data, ...item }) => item); return event; } });

// Register LiveKit react-native globals once at app startup on native platforms.
if (Platform.OS !== 'web') {
  try {
    const { registerGlobals } = require('@livekit/react-native');
    registerGlobals();
  } catch (e) {
    console.warn('LiveKit registerGlobals() failed or not available in this environment:', e?.message || e);
  }
}

// On ignore uniquement les alertes mineures et connues pour ne pas polluer la console,
// mais on laisse passer les erreurs critiques de connexion ou de caméra.
LogBox.ignoreLogs([
  'Setting a timer',
  'AsyncStorage has been extracted',
  'Warning:',
]);

class AppErrorBoundary extends Component {
  state = { hasError: false, error: null };

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('Application render error:', error, info);
    Sentry.captureException(error, { extra: { componentStack: info && info.componentStack } });
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.errorContainer}>
          <Text style={styles.errorTitle}>Meetly ne peut pas charger cet écran.</Text>
          <Text style={styles.errorMessage}>Réessaie pour relancer l’affichage.</Text>
          {!!this.state.error?.message && (
            <Text selectable style={styles.errorDetails}>{this.state.error.message}</Text>
          )}
          <Button title="Réessayer" onPress={() => this.setState({ hasError: false })} />
        </View>
      );
    }

    return this.props.children;
  }
}

function App() {
  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <AppProvider>
              <I18nProvider>
                <AppNavigator />
                <DialogHost />
              </I18nProvider>
            </AppProvider>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}

export default Sentry.wrap(ObserveRoot.wrap(App));

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0a0a0c',
    padding: 24,
  },
  errorTitle: { color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  errorMessage: { color: '#b0b0b8', fontSize: 14, textAlign: 'center', marginBottom: 18 },
});
