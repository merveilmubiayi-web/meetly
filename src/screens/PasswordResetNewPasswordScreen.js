import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, SafeAreaView, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { supabase } from '../lib/supabase';

export default function PasswordResetNewPasswordScreen({ navigation, route }) {
  const email = String(route.params?.email || '');
  const code = String(route.params?.code || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const savePassword = async () => {
    if (password.length < 8) { setError('Le mot de passe doit contenir au moins 8 caractères.'); return; }
    if (password !== confirmPassword) { setError('Les deux mots de passe ne correspondent pas.'); return; }
    setLoading(true);
    setError('');
    try {
      if (!email || !code) throw new Error('Code de récupération manquant. Recommencez la procédure.');
      const verifyResponse = await fetch(`${supabase.supabaseUrl}/auth/v1/verify`, {
        method: 'POST',
        headers: { apikey: supabase.supabaseKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'recovery', email, token: code }),
      });
      const recovery = await verifyResponse.json().catch(() => ({}));
      if (!verifyResponse.ok || !recovery.access_token) {
        throw new Error(recovery.msg || recovery.message || 'Code incorrect ou expiré. Demandez un nouveau code.');
      }
      const updateResponse = await fetch(`${supabase.supabaseUrl}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          apikey: supabase.supabaseKey,
          Authorization: `Bearer ${recovery.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password }),
      });
      const updated = await updateResponse.json().catch(() => ({}));
      if (!updateResponse.ok) throw new Error(updated.msg || updated.message || 'Impossible de modifier le mot de passe.');
      navigation.reset({ index: 0, routes: [{ name: 'LoginScreen', params: { email } }] });
    } catch (saveError) {
      setError(saveError.message || 'Impossible de modifier le mot de passe.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.card}>
          <Text style={styles.brand}>MEETLY</Text>
          <Text style={styles.title}>Créer un nouveau mot de passe</Text>
          <Text style={styles.description}>Choisissez un nouveau mot de passe pour votre compte.</Text>
          <TextInput style={styles.input} value={password} onChangeText={(value) => { setPassword(value); setError(''); }} placeholder="Nouveau mot de passe" placeholderTextColor="#858ba0" secureTextEntry autoComplete="new-password" />
          <TextInput style={styles.input} value={confirmPassword} onChangeText={(value) => { setConfirmPassword(value); setError(''); }} placeholder="Confirmer le mot de passe" placeholderTextColor="#858ba0" secureTextEntry autoComplete="new-password" />
          {!!error && <Text style={styles.error}>{error}</Text>}
          <TouchableOpacity style={[styles.button, loading && styles.disabled]} onPress={savePassword} disabled={loading}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Enregistrer le nouveau mot de passe</Text>}
          </TouchableOpacity>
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
  input: { color: '#fff', backgroundColor: '#0e101a', borderWidth: 1, borderColor: '#303650', borderRadius: 12, padding: 15 },
  error: { color: '#ff8b9b', fontSize: 13 },
  button: { backgroundColor: '#8056dc', borderRadius: 12, padding: 15, alignItems: 'center' },
  disabled: { opacity: 0.45 },
  buttonText: { color: '#fff', fontWeight: '800', textAlign: 'center' },
});
