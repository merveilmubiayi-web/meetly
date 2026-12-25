import { useEffect, useState } from 'react';
import { Image, StatusBar, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { SafeAreaView } from 'react-native-safe-area-context';
import SkeletonLoader from '../components/SkeletonLoader';
import { useThemeStyles } from '../constants/themeStyles';
import { getAvatarUri } from '../constants/assets';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';

export default function BlockedUsersScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const { tText, tFormat } = useI18n();
  const themeStyles = useThemeStyles();
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let channel = null;
    const loadBlocked = async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setLoading(false); return; }
      // blocked_users a une colonne blocker_id : cet écran n'affiche de toute façon
      // que les blocages de l'utilisateur courant, donc filtrer ne change rien à
      // ce qui s'affiche — ça évite juste de recharger quand quelqu'un d'autre
      // bloque quelqu'un ailleurs dans l'app.
      if (!channel) {
        channel = supabase.channel(uniqueChannelName(`blocked-users-${userData.user.id}`)).on('postgres_changes', { event: '*', schema: 'public', table: 'blocked_users', filter: `blocker_id=eq.${userData.user.id}` }, () => { if (active) loadBlocked(); }).subscribe();
      }
      const { data, error } = await supabase.from('blocked_users').select('blocked_id').eq('blocker_id', userData.user.id);
      if (!active) return;
      if (error) console.warn('Blocked users load failed:', error.message);
      const ids = (data || []).map((item) => item.blocked_id);
      if (!ids.length) {
        setBlockedUsers([]);
        setLoading(false);
        return;
      }
      const { data: profiles, error: profilesError } = await supabase.from('profiles').select('*').in('id', ids);
      if (profilesError) console.warn('Blocked profiles load failed:', profilesError.message);
      const resolvedProfiles = await Promise.all((profiles || []).map(async (profile) => ({
        ...profile,
        id: profile.id,
        displayName: profile.name,
        photoURL: await resolveMediaReference(profile.avatar_url || null).catch(() => null),
      })));
      setBlockedUsers(resolvedProfiles);
      setLoading(false);
    };
    loadBlocked();
    return () => { active = false; if (channel) supabase.removeChannel(channel); };
  }, []);

  const handleUnblock = async (userId) => {
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { error } = await supabase.from('blocked_users').delete().eq('blocker_id', userData.user.id).eq('blocked_id', userId);
      if (error) throw error;
      setBlockedUsers((prev) => prev.filter((user) => user.id !== userId));
      localizedAlert('Succès', 'Utilisateur débloqué.');
    } catch (error) {
      console.error('Erreur blocage:', error);
      localizedAlert('Erreur', 'Impossible de débloquer cet utilisateur.');
    }
  };

  return (
    <SafeAreaView style={[styles.container, themeStyles.screen]}>
      <StatusBar barStyle={themeStyles.statusBar} backgroundColor={themeStyles.theme.background} />
      <View style={[styles.header, themeStyles.header]}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={[styles.backIcon, themeStyles.text]}>◁</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, themeStyles.text]}>Utilisateurs bloqués</Text>
        <View style={{ width: 24 }} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          {[...Array(4)].map((_, index) => (
            <SkeletonLoader key={index} style={[styles.skeletonUserRow, index > 0 && styles.skeletonRowSpacing]} />
          ))}
        </View>
      ) : blockedUsers.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.title}>Aucun utilisateur bloqué</Text>
          <Text style={styles.text}>Vous n’avez pas encore bloqué de compte.</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {blockedUsers.map((user) => (
            <View key={user.id} style={styles.userRow}>
              <Image source={{ uri: getAvatarUri(user.photoURL, user.displayName) }} style={styles.avatar} accessibilityLabel={tFormat('Photo de profil de {name}', { name: user.displayName || tText('cet utilisateur') })} />
              <View style={styles.userInfo}>
                <Text style={styles.displayName}>{user.displayName ? <Text translate={false}>{user.displayName}</Text> : 'Utilisateur'}</Text>
                <Text style={styles.username} translate={false}>{user.username || '@user'}</Text>
              </View>
              <TouchableOpacity style={styles.unblockButton} onPress={() => handleUnblock(user.id)}>
                <Text style={styles.unblockButtonText}>Débloquer</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  backIcon: { color: '#fff', fontSize: 20 },
  headerTitle: { color: '#fff', fontWeight: '700', fontSize: 16 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  skeletonUserRow: { width: '90%', height: 82, backgroundColor: '#141418', borderRadius: 18 },
  skeletonRowSpacing: { marginTop: 14 },
  card: { margin: 16, backgroundColor: '#141418', borderRadius: 16, padding: 16 },
  title: { color: '#fff', fontWeight: '700', marginBottom: 8 },
  text: { color: '#8a8a9a', lineHeight: 20 },
  list: { padding: 16 },
  userRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#141418', borderRadius: 14, padding: 12, marginBottom: 10 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#0a0a0c' },
  userInfo: { flex: 1, marginLeft: 10 },
  displayName: { color: '#fff', fontWeight: '700' },
  username: { color: '#8a8a9a', marginTop: 2 },
  unblockButton: { backgroundColor: '#a613c4', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  unblockButtonText: { color: '#fff', fontWeight: '700', fontSize: 12 },
});