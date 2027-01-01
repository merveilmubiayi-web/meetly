import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, SafeAreaView, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { supabase } from '../lib/supabase';

const CODE_TTL_MS = 60_000;

export default function PasswordResetCodeScreen({ navigation, route }) {
  const email = String(route.params?.email || '').trim().toLowerCase();
  const sentAt = Number(route.params?.sentAt || Date.now());
  const [code, setCode] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(Math.max(0, Math.ceil((sentAt + CODE_TTL_MS - Date.now()) / 1000)));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((sentAt + CODE_TTL_MS - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [sentAt]);

  const verifyCode = async () => {
    if (secondsLeft <= 0) {
      setError('Ce code a expiré. Demandez un nouveau code.');
      return;
    }
    const cleanCode = code.replace(/\\s/g, '');
    if (!/^\\d{6,8}$/.test(cleanCode)) {
      setError('Saisissez le code reçu par e-mail.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: cleanCode, type: 'recovery' });
      if (verifyError) throw verifyError;
      navigation.replace('PasswordResetNewPassword', { email });
    } catch (verifyError) {
      setError(verifyError.message || 'Code incorrect ou expiré. Demandez un nouveau code.');
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    setLoading(true);
    setError('');
    try {
      const { error: sendError } = await supabase.auth.resetPasswordForEmail(email);
      if (sendError) throw sendError;
      navigation.replace('PasswordResetCode', { email, sentAt: Date.now() });
      setCode('');
    } catch (sendError) {
      setError(sendError.message || 'Impossible de renvoyer le code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.card}>
          <Text style={styles.brand}>MEETLY</Text>
          <Text style={styles.title}>Vérification du code</Text>
          <Text style={styles.description}>Saisissez le code envoyé à {email}. Il est valable pendant une minute.</Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={(value) => { setCode(value.replace(/[^0-9]/g, '').slice(0, 8)); setError(''); }}
            placeholder="Code de vérification"
            placeholderTextColor="#858ba0"
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={8}
          />
          <Text style={styles.timer}>{secondsLeft > 0 ? 'Expiration dans ' + secondsLeft + ' s' : 'Code expiré'}</Text>
          {!!error && <Text style={styles.error}>{error}</Text>}
          <TouchableOpacity style={[styles.button, (loading || secondsLeft <= 0) && styles.disabled]} onPress={verifyCode} disabled={loading || secondsLeft <= 0}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Vérifier le code</Text>}
          </TouchableOpacity>
          {secondsLeft <= 0 && (
            <TouchableOpacity style={styles.secondary} onPress={resendCode} disabled={loading}>
              <Text style={styles.secondaryText}>Renvoyer un code</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back}><Text style={styles.secondaryText}>Retour à la connexion</Text></TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0e101a' },
  container: { flex: 1, justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 440, alignSelf: 'center', backgroundColor: '#171d33', borderRadius: 20, padding: 24, gap: 14 },
  brand: { color: '#d98af0', fontWeight: '900', letterSpacing: 2, fontSize: 13 },
  title: { color: '#fff', fontSize: 25, fontWeight: '800' },
  description: { color: '#aeb4c7', fontSize: 14, lineHeight: 21 },
  input: { color: '#fff', backgroundColor: '#0e101a', borderWidth: 1, borderColor: '#303650', borderRadius: 12, padding: 15, fontSize: 18, letterSpacing: 4 },
  timer: { color: '#d7b3f3', fontWeight: '700' },
  error: { color: '#ff8b9b', fontSize: 13 },
  button: { backgroundColor: '#8056dc', borderRadius: 12, padding: 15, alignItems: 'center' },
  disabled: { opacity: 0.45 },
  buttonText: { color: '#fff', fontWeight: '800' },
  secondary: { padding: 12, alignItems: 'center' },
  secondaryText: { color: '#d5b4f0', fontWeight: '700' },
  back: { alignItems: 'center', padding: 8 },
});
