import { useEffect, useState } from 'react';
import { FlatList, Modal, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { supabase } from '../lib/supabase';
import { inviteToCall } from '../services/callsApi';

async function loadFriends() {
  const { data } = await supabase.auth.getSession();
  const me = data.session?.user.id;
  if (!me) return [];
  const [out, back] = await Promise.all([
    supabase.from('follows').select('following_id').eq('follower_id', me).eq('status', 'ACCEPTED'),
    supabase.from('follows').select('follower_id').eq('following_id', me).eq('status', 'ACCEPTED'),
  ]);
  if (out.error || back.error) throw out.error || back.error;
  const followers = new Set(back.data.map((row) => row.follower_id));
  const ids = out.data.map((row) => row.following_id).filter((id) => followers.has(id));
  if (!ids.length) return [];
  const { data: profiles, error } = await supabase.from('profiles').select('id, name, username').in('id', ids);
  if (error) throw error;
  return profiles;
}

export default function InvitePicker({ callId, onClose }) {
  const alert = useI18nAlert();
  const [friends, setFriends] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    loadFriends().then((list) => active && setFriends(list)).catch(() => active && setFriends([]));
    return () => { active = false; };
  }, []);

  const invite = async (id) => {
    setBusy(true);
    try {
      await inviteToCall(callId, id);
      onClose();
      alert('Meetly', 'Invitation envoyée.');
    } catch {
      alert('Meetly', 'Invitation impossible. La personne est peut-être occupée, ou l’appel est complet.');
      setBusy(false);
    }
  };

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Ajouter un ami</Text>
          <FlatList
            data={friends || []}
            keyExtractor={(item) => item.id}
            ListEmptyComponent={<Text style={styles.empty}>{friends ? 'Aucun ami à ajouter.' : 'Chargement…'}</Text>}
            renderItem={({ item }) => (
              <TouchableOpacity disabled={busy} style={styles.row} onPress={() => invite(item.id)}>
                <Text style={styles.name} translate={false}>{item.name || item.username}</Text>
              </TouchableOpacity>
            )}
          />
          <TouchableOpacity style={styles.row} onPress={onClose}><Text style={styles.name}>Fermer</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { maxHeight: '60%', backgroundColor: '#171a28', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16 },
  title: { color: '#fff', fontSize: 17, fontWeight: '800', marginBottom: 8 },
  row: { paddingVertical: 14 },
  name: { color: '#fff', fontSize: 15 },
  empty: { color: '#8f95a8', paddingVertical: 14 },
});
