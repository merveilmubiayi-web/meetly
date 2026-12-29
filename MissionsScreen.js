import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { useThemeStyles } from '../constants/themeStyles';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { backendGet, backendPost } from '../services/backendApi';

const usd = (micros) => `${(Number(micros) / 1_000_000).toFixed(2)} $`;
const RESULT = { APPROVED: 'Bravo, récompense en attente de validation.', PENDING: 'Participation envoyée, en attente de validation.', REJECTED: 'Réponse non retenue.' };

export default function MissionsScreen({ navigation }) {
  const themeStyles = useThemeStyles();
  const alert = useI18nAlert();
  const [missions, setMissions] = useState(null);
  const [links, setLinks] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => backendGet('/missions').then(setMissions).catch(() => setMissions([])), []);
  useEffect(() => { load(); }, [load]);

  const send = async (id, body) => {
    setBusy(true);
    try {
      const { status } = await backendPost(`/missions/${id}/participate`, body);
      alert('Meetly', RESULT[status]);
      await load();
    } catch {
      alert('Meetly', 'Participation impossible pour le moment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.screen, themeStyles.screen]}>
      <View style={[styles.header, themeStyles.header]}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityLabel="Retour"><Text style={[styles.backIcon, themeStyles.text]} translate={false}>‹</Text></TouchableOpacity>
        <Text style={[styles.title, themeStyles.text]}>Missions</Text>
      </View>
      {!missions ? <ActivityIndicator color="#7c5ce8" style={styles.content} /> : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {missions.length === 0 ? <Text style={themeStyles.secondaryText}>Aucune mission pour le moment.</Text> : null}
          {missions.map((mission) => (
            <View key={mission.id} style={[styles.card, themeStyles.card]}>
              <Text style={[styles.name, themeStyles.text]} translate={false}>{mission.title}</Text>
              <Text style={themeStyles.secondaryText}>Sponsorisé</Text>
              <Text style={[styles.description, themeStyles.text]} translate={false}>{mission.description}</Text>
              <Text style={themeStyles.secondaryText} translate={false}>{usd(mission.rewardMicros)}</Text>
              {mission.kind === 'QUIZ' ? mission.choices.map((choice, index) => (
                <TouchableOpacity key={index} disabled={busy} style={styles.button} onPress={() => send(mission.id, { answerIndex: index })}>
                  <Text style={styles.buttonText} translate={false}>{choice}</Text>
                </TouchableOpacity>
              )) : (
                <>
                  <TextInput style={[styles.input, themeStyles.text]} autoCapitalize="none" placeholder="https://…" placeholderTextColor="#8f95a8"
                    value={links[mission.id] || ''} onChangeText={(value) => setLinks((all) => ({ ...all, [mission.id]: value }))} />
                  <TouchableOpacity disabled={busy} style={styles.button} onPress={() => send(mission.id, { proofUrl: (links[mission.id] || '').trim() })}>
                    <Text style={styles.buttonText}>Envoyer le lien de ma création</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 52 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 32 },
  title: { fontSize: 16, fontWeight: '700' },
  content: { padding: 16 },
  card: { borderRadius: 14, padding: 16, marginBottom: 12 },
  name: { fontSize: 15, fontWeight: '800' },
  description: { marginVertical: 8 },
  input: { borderWidth: 1, borderColor: '#8f95a8', borderRadius: 10, padding: 10, marginTop: 10 },
  button: { backgroundColor: '#7c5ce8', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontWeight: '700' },
});
