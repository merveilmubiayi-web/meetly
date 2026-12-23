import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { useI18n } from '../i18n/I18nContext';
import { supabase } from '../lib/supabase';
import { getAvatarUri } from '../constants/assets';
import { resolveMediaReference } from '../services/privateMedia';
import { debounce } from '../utils/debounce';
import { uniqueChannelName } from '../utils/realtime';

// Rend visible les lives en cours (call_sessions.call_type = 'live' et status = 'started')
// et permet de les rejoindre en tant que spectateur via LiveViewerScreen — jusqu'ici,
// rien dans l'app ne montrait les lives actifs, donc personne ne pouvait jamais les
// rejoindre une fois démarrés.
export default function ActiveLivesBar({ navigation }) {
  const { tFormat } = useI18n();
  const [lives, setLives] = useState([]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data: sessions } = await supabase
        .from('call_sessions')
        .select('id, room_name, initiated_by, started_at')
        .eq('call_type', 'live')
        .eq('status', 'started')
        .gt('expires_at', new Date().toISOString())
        .order('started_at', { ascending: false })
        .limit(20);
      if (!active) return;
      if (!sessions?.length) { setLives([]); return; }

      const authorIds = [...new Set(sessions.map((s) => s.initiated_by))];
      const { data: profiles } = await supabase.from('profiles').select('id, name, username, avatar_url').in('id', authorIds);
      const profileMap = Object.fromEntries((profiles || []).map((p) => [p.id, p]));

      if (!active) return;
      const resolvedLives = await Promise.all(sessions.map(async (s) => ({
        id: s.id,
        room: s.room_name,
        authorId: s.initiated_by,
        authorName: profileMap[s.initiated_by]?.name || profileMap[s.initiated_by]?.username || 'Utilisateur',
        authorAvatar: await resolveMediaReference(profileMap[s.initiated_by]?.avatar_url || null).catch(() => null),
      })));
      setLives(resolvedLives);
    };
    load();

    // call_type est une colonne simple : on peut filtrer précisément et éviter un
    // rechargement à chaque appel audio/vidéo 1:1 démarré ailleurs dans l'app.
    const debouncedLoad = debounce(load, 4000);
    const channel = supabase
      .channel(uniqueChannelName('active-lives'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_sessions', filter: 'call_type=eq.live' }, debouncedLoad)
      .subscribe();

    return () => { active = false; debouncedLoad.cancel(); supabase.removeChannel(channel); };
  }, []);

  if (!lives.length) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>En direct</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content}>
        {lives.map((live) => (
          <TouchableOpacity
            key={live.id}
            style={styles.item}
            onPress={() => navigation.navigate('LiveViewerScreen', { room: live.room, callSessionId: live.id })}
            accessibilityLabel={tFormat('{name} est en direct, rejoindre le live', { name: live.authorName })}
          >
            <View style={styles.avatarRing}>
              <Image source={{ uri: getAvatarUri(live.authorAvatar, live.authorName) }} style={styles.avatar} accessibilityLabel={tFormat('Live de {name}', { name: live.authorName })} />
              <View style={styles.badge}><Text style={styles.badgeText}>LIVE</Text></View>
            </View>
            <Text style={styles.label} numberOfLines={1}>{live.authorName.split(' ')[0]}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 4 },
  sectionTitle: { color: '#fff', fontSize: 15, fontWeight: '700', marginBottom: 10, paddingHorizontal: 16 },
  content: { paddingHorizontal: 16, gap: 14 },
  item: { width: 64, alignItems: 'center' },
  avatarRing: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, borderColor: '#e0264f', alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  badge: { position: 'absolute', bottom: -4, alignSelf: 'center', backgroundColor: '#e0264f', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  badgeText: { color: '#fff', fontSize: 8, fontWeight: '800' },
  label: { color: '#cfcfd8', fontSize: 11, marginTop: 6 },
});