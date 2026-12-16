import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { completeNativeGoogleSession, getGoogleRedirectUri } from '../config/auth';
import { useThemeStyles } from '../constants/themeStyles';
import { supabase } from '../lib/supabase';
import { syncNeonIdentity } from '../services/neonAuth';
import { useI18n } from '../i18n/I18nContext';

export default function RegisterScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const themeStyles = useThemeStyles();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  WebBrowser.maybeCompleteAuthSession();

  const handleGoogleLogin = async ({ testMode = false } = {}) => {
    setLoading(true);
    try {
      const redirectTo = getGoogleRedirectUri();
      __DEV__ && console.warn('[Google OAuth test]', { testMode, redirectTo });

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        },
      });

      if (error) throw error;
      if (!data?.url) throw new Error('URL Google manquante');

      if (testMode) {
        localizedAlert('Mode test Google', `Redirect URL:\n${redirectTo}\n\nURL OAuth générée:\n${data.url}`);
        __DEV__ && console.warn('[Google OAuth URL]', data.url);
        setLoading(false);
        return;
      }

      if (typeof window !== 'undefined') {
        window.location.assign(data.url);
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type === 'success') {
        const sessionReady = await completeNativeGoogleSession(result);
        if (!sessionReady) {
          localizedAlert('Connexion Google', 'Le retour de Google a été reçu, mais la session n’a pas pu être finalisée.');
        }
      } else if (result.type === 'cancel') {
        localizedAlert('Connexion Google', 'La connexion a été annulée.');
      }
    } catch (error) {
      console.error('Supabase Google login error', error);
      localizedAlert('Connexion Google impossible', error.message || 'Configure Google dans Supabase Authentication > Providers.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!name || !username || !email || !password || !confirmPassword) {
      localizedAlert(t('auth.register.errorTitle'), t('auth.register.errorRequired'));
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phoneNumber.trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const phoneRegex = /^\+?[0-9\s-]{7,15}$/;

    if (!emailRegex.test(trimmedEmail)) {
      localizedAlert(t('auth.register.errorTitle'), t('auth.register.errorEmail'));
      return;
    }

    if (trimmedPhone && !phoneRegex.test(trimmedPhone)) {
      localizedAlert(t('auth.register.errorTitle'), t('auth.register.errorPhone'));
      return;
    }

    const passwordHasRequiredFormat = password.length >= 10
      && /[A-Z]/.test(password)
      && /[^A-Za-z0-9]/.test(password);
    if (!passwordHasRequiredFormat) {
      localizedAlert(t('auth.register.errorTitle'), t('auth.register.errorPasswordFormat'));
      return;
    }

    if (password !== confirmPassword) {
      localizedAlert(t('auth.register.errorTitle'), t('auth.register.errorPasswordMatch'));
      return;
    }

    const formattedUsername = username.startsWith('@') ? username : `@${username}`;
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            name: name.trim(),
            username: formattedUsername,
            phoneNumber: trimmedPhone || null,
          },
        },
      });
      if (error) throw error;
      if (!data?.user?.id) throw new Error("L'identifiant du compte n'a pas été retourné.");

      let neonSyncSucceeded = !data.session;
      if (data.session?.access_token) {
        try {
          await syncNeonIdentity({
            supabaseAccessToken: data.session.access_token,
            password,
            displayName: name.trim(),
            username: formattedUsername,
            phoneNumber: trimmedPhone,
          });
          neonSyncSucceeded = true;
        } catch (syncError) {
          console.error('Neon account synchronization failed:', syncError);
          await supabase.auth.signOut();
          localizedAlert(
            'Synchronisation impossible',
            "Le compte a été créé, mais le serveur MEETLY n'a pas pu vérifier la session. Réessayez de vous connecter. Détail : " + syncError.message
          );
        }
      }

      if (data.session && neonSyncSucceeded) {
        // AuthProvider switches to the authenticated navigator as soon as the
        // Supabase auth event arrives. Do not navigate to HomeScreen here:
        // that route does not exist in the unauthenticated stack.
        localizedAlert(t('auth.register.createdTitle'), t('auth.register.createdBody'));
      } else if (!data.session) {
        localizedAlert(t('auth.register.verifyTitle'), t('auth.register.verifyBody'));
        navigation.replace('LoginScreen', { email: trimmedEmail });
      }
    } catch (error) {
      console.error('Supabase registration error', error);
      const message = error.status === 500 && error.message?.toLowerCase().includes('confirmation email')
        ? "Le serveur d'e-mails Supabase n'est pas configuré. Désactive la confirmation e-mail dans Authentication > Providers > Email, ou configure un SMTP."
        : error.message || t('auth.register.failGeneric');
      localizedAlert(t('auth.register.failTitle'), message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.scrollContainer, themeStyles.screen]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      style={[styles.container, themeStyles.screen]}
    >
      <Text style={[styles.title, themeStyles.text]}>{t('auth.register.title')}</Text>

      <TextInput style={[styles.input, themeStyles.input]} placeholder={t('auth.register.namePlaceholder')} placeholderTextColor={themeStyles.theme.textSecondary} value={name} onChangeText={setName} />
      <TextInput style={[styles.input, themeStyles.input]} placeholder={t('auth.register.usernamePlaceholder')} placeholderTextColor={themeStyles.theme.textSecondary} value={username} onChangeText={setUsername} autoCapitalize="none" />
      <TextInput style={[styles.input, themeStyles.input]} placeholder={t('auth.register.emailPlaceholder')} placeholderTextColor={themeStyles.theme.textSecondary} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <TextInput style={[styles.input, themeStyles.input]} placeholder={t('auth.register.phonePlaceholder')} placeholderTextColor={themeStyles.theme.textSecondary} value={phoneNumber} onChangeText={setPhoneNumber} keyboardType="phone-pad" autoCapitalize="none" />
      <TextInput style={[styles.input, themeStyles.input]} placeholder={t('auth.register.passwordPlaceholder')} placeholderTextColor={themeStyles.theme.textSecondary} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
      <TextInput style={[styles.input, themeStyles.input]} placeholder={t('auth.register.confirmPasswordPlaceholder')} placeholderTextColor={themeStyles.theme.textSecondary} value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry autoCapitalize="none" />

      <TouchableOpacity style={styles.button} onPress={handleRegister} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{t('auth.register.submit')}</Text>}
      </TouchableOpacity>
      <TouchableOpacity style={[styles.button, styles.googleButton]} onPress={() => handleGoogleLogin()} disabled={loading}>
        <Text style={styles.googleButtonText}>{t('auth.register.google')}</Text>
      </TouchableOpacity>
      {__DEV__ && (
        <TouchableOpacity style={[styles.button, styles.testButton]} onPress={() => handleGoogleLogin({ testMode: true })} disabled={loading}>
          <Text style={styles.testButtonText}>{t('auth.register.googleTest')}</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 24,
  },
  container: {
    backgroundColor: '#0a0a0c',
    flex: 1,
  },
  title: { fontSize: 28, fontWeight: 'bold', color: '#f0f0f2', marginBottom: 32, textAlign: 'center' },
  input: { backgroundColor: '#141418', color: '#f0f0f2', padding: 16, borderRadius: 12, marginBottom: 16, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.07)' },
  codeInput: { width: 220, letterSpacing: 12, fontSize: 22, paddingVertical: 12 },
  button: { backgroundColor: '#a613c4', padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 10 },
  buttonText: { color: '#fff', fontWeight: 'bold', fontSize: 16 },
  googleButton: { backgroundColor: '#fff', marginTop: 12 },
  googleButtonText: { color: '#111', fontWeight: 'bold', fontSize: 16 },
  testButton: { backgroundColor: '#1f2937', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', marginTop: 12 },
  testButtonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
