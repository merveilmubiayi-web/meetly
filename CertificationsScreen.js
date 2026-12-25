import React, { useState } from 'react';
import { SafeAreaView, StatusBar, StyleSheet, View } from 'react-native';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { useThemeStyles } from '../constants/themeStyles';
import { supabase } from '../lib/supabase';

export default function CertificationsScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const themeStyles = useThemeStyles();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!reason.trim()) {
      localizedAlert('Informations manquantes', 'Expliquez pourquoi vous souhaitez une vérification.');
      return;
    }

    try {
      setSubmitting(true);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error('unauthorized');
      const { error } = await supabase.from('verification_requests').insert({ user_id: userData.user.id, reason: reason.trim() });
      if (error) throw error;
      localizedAlert('Demande envoyée', 'Votre demande de vérification a bien été enregistrée.');
      setReason('');
    } catch {
      localizedAlert('Erreur', 'La demande n’a pas pu être envoyée.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: '#0e101a' }]}>
      <StatusBar barStyle={themeStyles.statusBar} backgroundColor={themeStyles.theme.background} />
      <View style={[styles.header, { backgroundColor: '#0e101a' }]}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={[styles.backIcon, themeStyles.text]}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, themeStyles.text]}>Badge bleu</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={[styles.card, { backgroundColor: '#161927', borderColor: '#262b3f' }]}>
        <Text style={[styles.title, themeStyles.text]}>Demande de vérification</Text>
        <Text style={[styles.text, themeStyles.secondaryText]}>Soumettez votre demande pour obtenir un badge de vérification sur Meetly.</Text>
        <TextInput style={[styles.input, { backgroundColor: '#0e101a', borderColor: '#2a2f44', color: '#ffffff' }]} placeholder="Pourquoi voulez-vous être vérifié ?" placeholderTextColor={themeStyles.theme.textSecondary} value={reason} onChangeText={setReason} multiline />
        <TouchableOpacity style={styles.button} onPress={handleSubmit} disabled={submitting}>
          <Text style={styles.buttonText}>{submitting ? 'Envoi...' : 'Envoyer la demande'}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101a' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  backIcon: { color: '#fff', fontSize: 20 },
  headerTitle: { color: '#fff', fontWeight: '700', fontSize: 16 },
  card: { margin: 16, backgroundColor: '#161927', borderRadius: 16, padding: 16 },
  title: { color: '#fff', fontWeight: '700', marginBottom: 8 },
  text: { color: '#9aa0b4', lineHeight: 20, marginBottom: 12 },
  input: { minHeight: 110, backgroundColor: '#0e101a', color: '#fff', borderRadius: 12, padding: 12, textAlignVertical: 'top' },
  button: { marginTop: 12, backgroundColor: '#7c5cf6', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '700' },
});
