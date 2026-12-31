import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, ScrollView, StyleSheet, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { useThemeStyles } from '../constants/themeStyles';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { backendGet, backendPost } from '../services/backendApi';

const usd = (micros) => `${(Number(micros || 0) / 1_000_000).toFixed(2)} $`;

function AdPlayer({ session, onEnd }) {
  const player = useVideoPlayer(session.videoUrl, (p) => p.play());
  useEffect(() => {
    const subscription = player.addListener('playToEnd', onEnd);
    return () => subscription.remove();
  }, [player, onEnd]);
  return <VideoView player={player} style={styles.video} nativeControls={false} contentFit="contain" />;
}

export default function WalletScreen({ navigation }) {
  const themeStyles = useThemeStyles();
  const alert = useI18nAlert();
  const [data, setData] = useState(null);
  const [offers, setOffers] = useState([]);
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [overview, available] = await Promise.all([backendGet('/rewards/me'), backendGet('/rewards/available')]);
      setData(overview);
      setOffers(available);
    } catch (error) {
      console.warn('Portefeuille :', error.message);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const start = async (campaignId) => {
    setBusy(true);
    try {
      setSession(await backendPost(`/rewards/campaigns/${campaignId}/sessions`, {}));
    } catch {
      alert('Meetly', 'Cette publicité n’est pas disponible pour le moment.');
    } finally {
      setBusy(false);
    }
  };

  const finish = useCallback(async () => {
    const id = session.sessionId;
    try {
      // Petite marge pour l'écart entre le lecteur et l'horloge du serveur.
      await new Promise((resolve) => setTimeout(resolve, 800));
      await backendPost(`/rewards/sessions/${id}/complete`, {});
      alert('Meetly', 'Récompense enregistrée, en attente de validation.');
    } catch {
      alert('Meetly', 'La récompense n’a pas pu être validée.');
    }
    setSession(null);
    load();
  }, [session, alert, load]);

  let body;
  if (failed) {
    body = <TouchableOpacity style={styles.center} onPress={load}><Text style={themeStyles.text}>Chargement impossible. Toucher pour réessayer.</Text></TouchableOpacity>;
  } else if (!data) body = <ActivityIndicator style={styles.center} color="#7c5ce8" />;
  else if (session) {
    body = (
      <View style={styles.player}>
        <AdPlayer session={session} onEnd={finish} />
        <TouchableOpacity onPress={() => setSession(null)}><Text style={styles.cancel}>Abandonner (sans récompense)</Text></TouchableOpacity>
      </View>
    );
  } else {
    body = (
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.card, themeStyles.card]}>
          <Text style={themeStyles.secondaryText}>Solde disponible</Text>
          <Text style={[styles.amount, themeStyles.text]} translate={false}>{usd(data.availableMicros)}</Text>
          <Text style={themeStyles.secondaryText}>En attente de validation</Text>
          <Text style={[styles.pending, themeStyles.text]} translate={false}>{usd(data.pendingMicros)}</Text>
          <Text style={[styles.note, themeStyles.secondaryText]}>Les retraits ne sont pas encore ouverts.</Text>
        </View>
        <TouchableOpacity style={styles.button} onPress={() => navigation.navigate('Missions')}>
          <Text style={styles.buttonText}>Voir les missions</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={() => navigation.navigate('Business')}>
          <Text style={styles.buttonText}>Espace annonceur</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={() => navigation.navigate('Admin')}>
          <Text style={styles.buttonText}>Administration</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={() => navigation.navigate('CreatorEarnings')}>
          <Text style={styles.buttonText}>Revenus créateur</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={() => navigation.navigate('Store')}>
          <Text style={styles.buttonText}>Crédits, retraits et Premium</Text>
        </TouchableOpacity>
        <Text style={[styles.section, themeStyles.text]}>Gagner des récompenses</Text>
        {offers.length === 0 ? <Text style={themeStyles.secondaryText}>Aucune publicité rémunérée pour le moment.</Text> : null}
        {offers.map((offer) => (
          <View key={offer.campaignId} style={[styles.card, themeStyles.card]}>
            <Text style={[styles.advertiser, themeStyles.text]} translate={false}>{offer.advertiser}</Text>
            <Text style={themeStyles.text} translate={false}>{offer.headline}</Text>
            <Text style={themeStyles.secondaryText} translate={false}>{offer.durationSeconds} s · {usd(offer.rewardMicros)}</Text>
            <TouchableOpacity disabled={busy} style={styles.button} onPress={() => start(offer.campaignId)}>
              <Text style={styles.buttonText}>Regarder la publicité</Text>
            </TouchableOpacity>
          </View>
        ))}
        {data.history.length ? <Text style={[styles.section, themeStyles.text]}>Historique</Text> : null}
        {data.history.map((item) => (
          <Text key={item.id} style={[styles.line, themeStyles.secondaryText]} translate={false}>
            {new Date(item.completedAt).toLocaleDateString()} · +{usd(item.rewardMicros)}
          </Text>
        ))}
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, themeStyles.screen]}>
      <View style={[styles.header, themeStyles.header]}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityLabel="Retour"><Text style={[styles.backIcon, themeStyles.text]} translate={false}>‹</Text></TouchableOpacity>
        <Text style={[styles.title, themeStyles.text]}>Portefeuille</Text>
      </View>
      {body}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 52 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 32 },
  title: { fontSize: 16, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16 },
  card: { borderRadius: 14, padding: 16, marginBottom: 12 },
  amount: { fontSize: 32, fontWeight: '800', marginBottom: 10 },
  pending: { fontSize: 18, fontWeight: '700' },
  note: { fontSize: 12, marginTop: 10 },
  section: { fontSize: 16, fontWeight: '800', marginVertical: 10 },
  advertiser: { fontWeight: '800', marginBottom: 4 },
  button: { backgroundColor: '#7c5ce8', borderRadius: 10, paddingVertical: 10, alignItems: 'center', marginTop: 10 },
  buttonText: { color: '#fff', fontWeight: '700' },
  line: { paddingVertical: 6 },
  player: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  video: { width: '100%', flex: 1 },
  cancel: { color: '#fff', textAlign: 'center', padding: 18 },
});
