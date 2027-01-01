import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { AuthLayout, Field, LegalFooter, PrimaryButton, SocialRow, styles } from './authShared';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { completeNativeGoogleSession, getGoogleRedirectUri } from '../config/auth';
import { supabase } from '../lib/supabase';
import { useI18n } from '../i18n/I18nContext';

export default function RegisterScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  WebBrowser.maybeCompleteAuthSession();

  const handleGoogleLogin = async ({ testMode = false, provider = 'google' } = {}) => {
    const label = { google: 'Google', apple: 'Apple', facebook: 'Facebook' }[provider];
    setLoading(true);
    try {
      const redirectTo = getGoogleRedirectUri();
      __DEV__ && console.warn('[Google OAuth test]', { testMode, redirectTo });

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: provider === 'google' ? { access_type: 'offline', prompt: 'consent' } : undefined,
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
          localizedAlert(`Connexion ${label}`, 'Le retour a été reçu, mais la session n’a pas pu être finalisée.');
        }
      } else if (result.type === 'cancel') {
        localizedAlert(`Connexion ${label}`, 'La connexion a été annulée.');
      }
    } catch (error) {
      console.error('Supabase Google login error', error);
      localizedAlert(`Connexion ${label} impossible`, error.message || 'Ce mode de connexion n’est pas encore activé.');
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

    const passwordHasRequiredFormat = password.length >= 8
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
      if (error) {
        const alreadyRegistered = error.code === 'user_already_exists'
          || /user already registered|already registered/i.test(error.message || '');
        if (alreadyRegistered) {
          localizedAlert(
            'Compte déjà existant',
            'Cette adresse e-mail possède déjà un compte Meetly. Connecte-toi avec cette adresse ou utilise « Se connecter avec Google » si tu avais créé ton compte avec Google.'
          );
          navigation.replace('LoginScreen', { email: trimmedEmail });
          return;
        }
        throw error;
      }
      if (data.session) {
        // AuthProvider switches to the authenticated navigator as soon as the
        // Supabase auth event arrives. Do not navigate to HomeScreen here:
        // that route does not exist in the unauthenticated stack.
        localizedAlert(t('auth.register.createdTitle'), t('auth.register.createdBody'));
      } else {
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
    <AuthLayout title="Créer votre compte" subtitle="Rejoignez votre communauté Meetly">
      <Field label="Nom complet" icon="user" placeholder={t('auth.register.namePlaceholder')} value={name} onChangeText={setName} autoComplete="name" />
      <Field label="Nom d’utilisateur" icon="at" placeholder={t('auth.register.usernamePlaceholder')} value={username} onChangeText={setUsername} autoCapitalize="none" />
      <Field label="Adresse e-mail" icon="mail" placeholder="votre@email.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Field label="Numéro de téléphone (facultatif)" icon="phone" placeholder="+243…" value={phoneNumber} onChangeText={setPhoneNumber} keyboardType="phone-pad" />
      <Field label="Mot de passe" icon="lock" secure placeholder="••••••••" value={password} onChangeText={setPassword} autoCapitalize="none" />
      <Text style={styles.hint}>Au moins 8 caractères, une majuscule et un symbole.</Text>
      <Field label="Confirmer le mot de passe" icon="lock" secure placeholder="••••••••" value={confirmPassword} onChangeText={setConfirmPassword} autoCapitalize="none" />

      <PrimaryButton onPress={handleRegister} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Créer mon compte</Text>}
      </PrimaryButton>
      <SocialRow onGoogle={() => handleGoogleLogin()} onApple={() => handleGoogleLogin({ provider: 'apple' })} onFacebook={() => handleGoogleLogin({ provider: 'facebook' })} disabled={loading} />
      <TouchableOpacity style={styles.bottom} onPress={() => navigation.navigate('LoginScreen')}>
        <Text style={styles.bottomText}>Déjà inscrit ? <Text style={styles.link}>Se connecter</Text></Text>
      </TouchableOpacity>
      <LegalFooter />
    </AuthLayout>
  );
}