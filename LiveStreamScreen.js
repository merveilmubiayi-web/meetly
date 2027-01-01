import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import CameraPreview from '../components/CameraPreview';
import { LIVE_CATEGORIES } from '../components/liveCategories';
import { supabase } from '../lib/supabase';

const gradient = 'linear-gradient(90deg, #7c5cf6, #a855f7)';
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

export default function LiveStreamScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const insets = useSafeAreaInsets();
  const [starting, setStarting] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('talk');
  const [facing, setFacing] = useState('user');
  const [micOn, setMicOn] = useState(true);
  const [commentsEnabled, setCommentsEnabled] = useState(true);
  const [shareOnFeed, setShareOnFeed] = useState(false);
  const [followersOnly, setFollowersOnly] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [followers, setFollowers] = useState(null);
  const soon = () => localizedAlert('Meetly', 'Bientôt disponible.');

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data?.user) return;
      const { count } = await supabase.from('follows').select('follower_id', { count: 'exact', head: true })
        .eq('following_id', data.user.id).eq('status', 'ACCEPTED');
      if (active) setFollowers(count || 0);
    });
    return () => { active = false; };
  }, []);

  const start = async () => {
    setStarting(true);
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) throw new Error('Connexion requise');

      await supabase.from('call_sessions')
        .update({ status: 'ended', ended_at: new Date().toISOString() })
        .eq('initiated_by', user.id)
        .eq('call_type', 'live')
        .eq('status', 'started')
        .lte('expires_at', new Date().toISOString());

      const room = `live_${Crypto.randomUUID()}`;
      const { data: session, error } = await supabase
        .from('call_sessions')
        .insert({ room_name: room, initiated_by: user.id, call_type: 'live', status: 'started', title: title.trim() || null, category, ...(followersOnly ? { audience: 'followers' } : {}) })
        .select('id')
        .single();
      if (error) throw error;

      if (shareOnFeed) {
        const link = `https://meetly-mocha.vercel.app/?live=${encodeURIComponent(room)}`;
        const { error: shareError } = await supabase.from('posts').insert({
          author_id: user.id,
          text: [`🔴 En direct sur Meetly`, title.trim(), link].filter(Boolean).join('\n'),
          visibility: followersOnly ? 'FOLLOWERS' : 'PUBLIC',
        });
        // Le direct démarre même si la publication échoue.
        if (shareError) localizedAlert('Meetly', 'Le live démarre, mais le partage sur le fil a échoué.');
      }

      navigation.replace('LiveRoomScreen', { room, isHost: true, callSessionId: session.id, facing, micOn, commentsEnabled });
    } catch (error) {
      localizedAlert('Live indisponible', error.message);
    } finally {
      setStarting(false);
    }
  };

  const option = (label, value, onPress) => (
    <TouchableOpacity style={styles.option} onPress={onPress}>
      <Text style={styles.optionLabel}>{label}</Text>
      <Text style={styles.optionValue}>{value}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerButton} onPress={() => navigation.goBack()} accessibilityLabel="Retour"><Text style={styles.headerIcon} translate={false}>‹</Text></TouchableOpacity>
        <Text style={styles.headerTitle}>Préparer le Live</Text>
        <TouchableOpacity style={styles.headerButton} onPress={() => setSettingsOpen((value) => !value)} accessibilityLabel="Réglages"><Text style={styles.gear} translate={false}>⚙</Text></TouchableOpacity>
      </View>
      {settingsOpen ? (
        <View style={{ padding: 12 }}>
          {[
            [`Commentaires : ${commentsEnabled ? 'activés' : 'désactivés'}`, () => setCommentsEnabled((v) => !v)],
            [`Audience : ${followersOnly ? 'abonnés' : 'public'}`, () => setFollowersOnly((v) => !v)],
            [`Partage sur le fil : ${shareOnFeed ? 'oui' : 'non'}`, () => setShareOnFeed((v) => !v)],
          ].map(([label, action]) => (
            <TouchableOpacity key={label} style={{ paddingVertical: 10 }} onPress={action}><Text style={styles.cardTitle}>{label}</Text></TouchableOpacity>
          ))}
        </View>
      ) : null}
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 16 }]} keyboardShouldPersistTaps="handled">
        <View style={styles.preview}>
          <View style={StyleSheet.absoluteFill}><CameraPreview facing={facing} style={styles.fill} /></View>
          <Text style={styles.cameraChip}>{facing === 'user' ? '📷 Caméra avant activée' : '📷 Caméra arrière activée'}</Text>
          <TouchableOpacity style={styles.flip} onPress={() => setFacing(facing === 'user' ? 'environment' : 'user')} accessibilityLabel="Retourner la caméra"><Text style={styles.flipIcon} translate={false}>⟳</Text></TouchableOpacity>
        </View>

        <View style={styles.sheet}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sujet du direct</Text>
            <Text style={styles.muted}>Visible par la communauté</Text>
            <TextInput style={styles.input} value={title} onChangeText={setTitle} maxLength={100} placeholder="Ajouter un titre accrocheur…" placeholderTextColor="#8f95a8" />
            <View style={styles.pills}>
              {LIVE_CATEGORIES.map(([key, label]) => (
                <TouchableOpacity key={key} style={[styles.pill, category === key && styles.pillActive]} onPress={() => setCategory(key)}>
                  <Text style={styles.pillText}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <TouchableOpacity style={styles.card} onPress={soon}>
            <Text style={styles.cardTitle}>Filtres & Effets</Text>
            <Text style={styles.muted}>Bientôt disponible</Text>
          </TouchableOpacity>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.options}>
            {option('Audience', followersOnly ? 'Abonnés' : 'Public', () => setFollowersOnly((value) => !value))}
            {option('Micro', micOn ? 'Activé' : 'Coupé', () => setMicOn((value) => !value))}
            {option('Commentaires', commentsEnabled ? 'Activés' : 'Désactivés', () => setCommentsEnabled((value) => !value))}
            {option('Partager sur le fil', shareOnFeed ? 'Oui' : 'Non', () => setShareOnFeed((value) => !value))}
          </ScrollView>

          <TouchableOpacity style={[styles.start, gradientStyle, starting && styles.disabled]} onPress={start} disabled={starting}>
            <Text style={styles.startText}>{starting ? 'Connexion…' : '◉  DÉMARRER LE DIRECT'}</Text>
          </TouchableOpacity>
          <Text style={styles.footer}>{followersOnly ? `Votre direct sera réservé à vos ${followers ?? ''} abonnés.` : followers === null ? 'Votre direct sera visible par la communauté Meetly.' : `Votre direct sera visible par vos ${followers} abonnés et la communauté Meetly.`}</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const card = { borderRadius: 14, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#171a28' };
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101a' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 56 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerIcon: { color: '#fff', fontSize: 34 },
  gear: { color: '#fff', fontSize: 22 },
  headerTitle: { flex: 1, textAlign: 'center', color: '#fff', fontSize: 20, fontWeight: '800' },
  scroll: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  preview: { height: 300, backgroundColor: '#171a28', overflow: 'hidden', alignItems: 'center' },
  fill: { flex: 1 },
  cameraChip: { marginTop: 14, color: '#fff', fontSize: 13, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  flip: { position: 'absolute', top: 10, right: 10, width: 40, height: 40, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  flipIcon: { color: '#fff', fontSize: 22 },
  sheet: { marginTop: -16, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#11131f', padding: 16, gap: 12 },
  card: { ...card, padding: 14 },
  cardTitle: { color: '#fff', fontSize: 16, fontWeight: '800' },
  muted: { color: '#8f95a8', fontSize: 12, marginTop: 2 },
  input: { marginTop: 10, color: '#fff', backgroundColor: '#0e101a', borderRadius: 10, borderWidth: 1, borderColor: '#2a2f44', padding: 12, fontSize: 15, outlineStyle: 'none' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  pill: { borderRadius: 999, borderWidth: 1, borderColor: '#2a2f44', paddingHorizontal: 12, paddingVertical: 8 },
  pillActive: { backgroundColor: '#7c5cf6', borderColor: '#a873f8' },
  pillText: { color: '#fff', fontSize: 13 },
  options: { gap: 8 },
  option: { ...card, paddingHorizontal: 14, paddingVertical: 8, minHeight: 48 },
  optionLabel: { color: '#8f95a8', fontSize: 11 },
  optionValue: { color: '#fff', fontWeight: '700', fontSize: 13 },
  start: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8b5cf6' },
  disabled: { opacity: 0.5 },
  startText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  footer: { color: '#8f95a8', fontSize: 12, textAlign: 'center' },
});