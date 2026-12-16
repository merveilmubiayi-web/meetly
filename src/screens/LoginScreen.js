import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { completeNativeGoogleSession, getGoogleRedirectUri } from '../config/auth';
import { useThemeStyles } from '../constants/themeStyles';
import { supabase } from '../lib/supabase';
import { syncNeonIdentity } from '../services/neonAuth';
import { useI18n } from '../i18n/I18nContext';
import { checkLoginLock, formatCountdown, registerLoginFailure, registerLoginSuccess } from '../utils/loginLock';

export default function LoginScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const themeStyles = useThemeStyles();
  const { t, tText, tFormat } = useI18n();
  const initialEmail = navigation?.getState?.()?.routes?.find((route) => route.name === 'LoginScreen')?.params?.email || '';
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [lockUntil, setLockUntil] = useState(null); // timestamp (ms) de fin de verrouillage
  const [blocked, setBlocked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  WebBrowser.maybeCompleteAuthSession();

  // Compte à rebours en direct
  useEffect(() => {
    if (!lockUntil) { setSecondsLeft(0); return undefined; }
    const tick = () => {
      const left = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) { setLockUntil(null); setErrorText(''); }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [lockUntil]);

  // Renvoie true si le compte est verrouillé/bloqué (et met l'écran à jour)
  const applyLock = (result) => {
    if (result?.blocked) { setBlocked(true); setLockUntil(null); return true; }
    setBlocked(false);
    if (result?.locked && result.seconds_left > 0) { setLockUntil(Date.now() + result.seconds_left * 1000); return true; }
    return false;
  };

  const refreshLock = async () => {
    const normalized = email.trim().toLowerCase();
    if (!normalized.includes('@')) return;
    applyLock(await checkLoginLock(normalized));
  };

  useEffect(() => {
    const routeEmail = navigation?.getState?.()?.routes?.find((route) => route.name === 'LoginScreen')?.params?.email;
    if (routeEmail) setEmail(routeEmail);
  }, [navigation]);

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

  const navigateTo = (screen, action = 'navigate') => {
    if (action === 'replace') navigation.replace(screen);
    else navigation.navigate(screen);
  };

  const handleLogin = async () => {
    if (!email || !password) {
      localizedAlert(t('auth.login.missingFieldsTitle'), t('auth.login.missingFieldsBody'));
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    setErrorText('');
    setLoading(true);

    try {
      // 1) Le compte est-il verrouillé ? (vérifié côté serveur)
      if (applyLock(await checkLoginLock(normalizedEmail))) return;

      // 2) Tentative de connexion
      const { data, error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
      if (error) throw error;

      try {
        await syncNeonIdentity({
          supabaseAccessToken: data?.session?.access_token,
          password,
          displayName: data?.user?.user_metadata?.name || normalizedEmail.split('@')[0],
          username: data?.user?.user_metadata?.username,
          phoneNumber: data?.user?.user_metadata?.phoneNumber,
        });
      } catch (neonError) {
        await supabase.auth.signOut();
        throw new Error(`Connexion Neon impossible : ${neonError.message}`);
      }

      await registerLoginSuccess(normalizedEmail);
      // AppNavigator bascule tout seul vers HomeScreen dès que la session existe
    } catch (error) {
      console.warn('Login error:', error?.code, error?.message);
      const isBadCredentials = error?.code === 'invalid_credentials' || /invalid login credentials/i.test(error?.message || '');

      if (isBadCredentials) {
        const result = await registerLoginFailure(normalizedEmail);
        if (applyLock(result)) {
          setErrorText(result?.blocked ? '' : 'Trop de tentatives. Compte temporairement verrouillé.');
        } else {
          const left = result?.attempts_left;
          const base = t('auth.login.failBadCredentials');
          setErrorText(typeof left === 'number' ? `${base} ${tFormat(left > 1 ? 'Il vous reste {count} tentatives.' : 'Il vous reste {count} tentative.', { count: left })}` : base);
        }
      } else if (error?.code === 'email_not_confirmed') {
        setErrorText('Adresse e-mail non confirmée. Vérifiez votre boîte mail.');
      } else if (/Connexion Neon impossible/i.test(error?.message || '')) {
        setErrorText(error.message);
      } else if (/network|fetch/i.test(error?.message || '')) {
        setErrorText('Connexion internet indisponible. Réessayez.');
      } else {
        setErrorText(t('auth.login.failGeneric'));
      }
    } finally {
      setLoading(false);
    }
  };

  const loginDisabled = loading || blocked || secondsLeft > 0;

  return (
    <View style={[styles.container, themeStyles.screen]}>
      <View style={styles.logoContainer}>
        <Image source={require('../../assets/images/logo.jpg')} style={styles.logoIcon} accessibilityLabel={tText('Logo Meetly')} />
        <Text style={[styles.logoText, themeStyles.text]}>MEETLY</Text>
      </View>
      <Text style={[styles.subtitle, themeStyles.secondaryText]}>{t('auth.login.subtitle')}</Text>

      <TextInput
        style={[styles.input, themeStyles.input]}
        placeholder={t('auth.login.emailPlaceholder')}
        placeholderTextColor={themeStyles.theme.textSecondary}
        value={email}
        onChangeText={(value) => { setEmail(value); setErrorText(''); }}
        onBlur={refreshLock}
        keyboardType="email-address"
        autoCapitalize="none"
      />

      <TextInput
        style={[styles.input, themeStyles.input]}
        placeholder={t('auth.login.passwordPlaceholder')}
        placeholderTextColor={themeStyles.theme.textSecondary}
        value={password}
        onChangeText={(value) => { setPassword(value); setErrorText(''); }}
        onSubmitEditing={handleLogin}
        secureTextEntry
        autoCapitalize="none"
      />

      {blocked ? (
        <View style={styles.alertBox}>
          <Text style={styles.alertTitle}>Compte bloqué</Text>
          <Text style={styles.alertText}>Trop de tentatives échouées. Contactez le support Meetly pour débloquer votre compte.</Text>
        </View>
      ) : secondsLeft > 0 ? (
        <View style={styles.alertBox}>
          <Text style={styles.alertTitle}>Connexion verrouillée</Text>
          <Text style={styles.alertText}>Trop de tentatives. Réessayez dans</Text>
          <Text style={styles.countdown}>{formatCountdown(secondsLeft)}</Text>
        </View>
      ) : errorText ? (
        <View style={styles.alertBox}><Text style={styles.alertText}>{errorText}</Text></View>
      ) : null}

      <TouchableOpacity style={[styles.button, loginDisabled && styles.buttonDisabled]} onPress={handleLogin} disabled={loginDisabled}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{t('auth.login.submit')}</Text>}
      </TouchableOpacity>

      <TouchableOpacity style={[styles.button, styles.googleButton]} onPress={() => handleGoogleLogin()} disabled={loading}>
        <Text style={styles.googleButtonText}>{t('auth.login.google')}</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.linkContainer} onPress={() => navigateTo('Register')}>
        <Text style={[styles.linkText, themeStyles.secondaryText]}>{t('auth.login.newHere')} <Text style={styles.linkHighlight}>{t('auth.login.createAccount')}</Text></Text>
      </TouchableOpacity>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0c', // Design sombre unifié
    justifyContent: 'center',
    padding: 24,
    display: 'flex',
  },
  logoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    display: 'flex',
  },
  logoIcon: {
    width: 72,
    height: 72,
    marginBottom: 10,
  },
  logoText: {
    fontSize: 36,
    fontWeight: '900',
    color: '#fff', 
    textAlign: 'center',
    letterSpacing: 2,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#8a8a9a',
    textAlign: 'center',
    marginBottom: 40,
    paddingHorizontal: 10,
  },
  input: {
    backgroundColor: '#141418',
    color: '#f0f0f2',
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
  },
  button: {
    backgroundColor: '#a613c4', // Violet emblématique de Meetly
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 10,
    boxShadow: '0px 4px 5px rgba(166, 19, 196, 0.3)',
    elevation: 3,
  },
  buttonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  alertBox: {
    backgroundColor: 'rgba(220, 38, 38, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(220, 38, 38, 0.5)',
    borderRadius: 12,
    padding: 14,
    marginBottom: 6,
    alignItems: 'center',
  },
  alertTitle: { color: '#fca5a5', fontWeight: '800', fontSize: 15, marginBottom: 4 },
  alertText: { color: '#fecaca', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  countdown: { color: '#fff', fontSize: 30, fontWeight: '900', marginTop: 6, letterSpacing: 1 },
  linkContainer: {
    marginTop: 24,
    alignItems: 'center',
  },
  linkText: {
    color: '#8a8a9a',
    fontSize: 14,
  },
  linkHighlight: {
    color: '#a613c4',
    fontWeight: 'bold',
  },
  googleButton: {
    backgroundColor: '#ece9e3',
    marginTop: 12,
  },
  googleButtonText: {
    color: '#111111',
    fontWeight: 'bold',
    fontSize: 16,
  },
  testButton: {
    backgroundColor: '#1f2937',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    marginTop: 12,
  },
  testButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  recentAccounts: {
    marginTop: 24,
  },
  recentTitle: {
    color: '#8a8a9a',
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 10,
  },
  recentList: {
    gap: 10,
  },
  accountItem: {
    width: 118,
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#141418',
  },
  accountAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#252530',
  },
  accountName: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
    marginTop: 6,
  },
  accountEmail: {
    color: '#8a8a9a',
    fontSize: 10,
    marginTop: 2,
  },
  otherAccountButton: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  otherAccountText: {
    color: '#a613c4',
    fontWeight: '700',
    fontSize: 13,
  },
  createAccountButton: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 8,
    borderRadius: 10,
    backgroundColor: '#a613c4',
  },
  createAccountText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
});
