import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackIcon } from '../components/icons';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { getAvatarUri } from '../constants/assets';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';

const MAX_TITLE = 60;

/**
 * Infos du groupe + gestion des membres.
 *  - Administrateur principal (créateur) : ajoute, retire n'importe qui, nomme / retire des administrateurs,
 *    renomme, supprime le groupe.
 *  - Administrateur : ajoute des membres, retire des membres simples, renomme.
 *  - Membre : consulte, quitte.
 * Les droits sont vérifiés côté serveur (fonctions SQL) : l'interface ne fait que les refléter.
 */
export default function GroupInfoScreen({ navigation, route }) {
  const conversationId = route.params?.conversationId;
  const localizedAlert = useI18nAlert();
  const { tText, tFormat } = useI18n();
  const insets = useSafeAreaInsets();

  const [title, setTitle] = useState(route.params?.title || tText('Groupe'));
  const [members, setMembers] = useState([]);
  const [myId, setMyId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');

  const exitedRef = useRef(false);
  const myIdRef = useRef(null);
  const reloadTimerRef = useRef(null);

  const me = members.find((member) => member.user_id === myId);
  const iAmOwner = Boolean(me?.is_owner);
  const iAmAdmin = Boolean(me?.is_owner || String(me?.role || '').toLowerCase() === 'admin');

  const exitToList = useCallback((message) => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    localizedAlert('Groupe', message, [{ text: 'OK', onPress: () => navigation.popTo('ChatListScreen') }]);
  }, [localizedAlert, navigation]);

  const load = useCallback(async () => {
    try {
      const [membersResult, conversationResult] = await Promise.all([
        supabase.rpc('get_group_members', { p_conversation_id: conversationId }),
        supabase.from('conversations').select('title').eq('id', conversationId).maybeSingle(),
      ]);
      if (membersResult.error) throw membersResult.error;
      const rows = await Promise.all((membersResult.data || []).map(async (row) => ({
        ...row,
        avatar_url: await resolveMediaReference(row.avatar_url || null).catch(() => null),
      })));

      if (myIdRef.current && !rows.some((row) => row.user_id === myIdRef.current)) {
        exitToList("Vous ne faites plus partie de ce groupe.");
        return;
      }
      setMembers(rows);
      if (conversationResult.data?.title) setTitle(conversationResult.data.title);
    } catch (error) {
      console.error('Erreur chargement du groupe :', error);
    } finally {
      setLoading(false);
    }
  }, [conversationId, exitToList]);

  useEffect(() => {
    let active = true;
    let channel = null;

    (async () => {
      const { data } = await supabase.auth.getUser();
      const uid = data?.user?.id;
      if (!active || !uid) return;
      myIdRef.current = uid;
      setMyId(uid);
      await load();

      const scheduleReload = () => {
        clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = setTimeout(load, 500);
      };

      channel = supabase
        .channel(uniqueChannelName(`group-info-${conversationId}`))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${conversationId}` }, scheduleReload)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `id=eq.${conversationId}` }, scheduleReload)
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'conversations', filter: `id=eq.${conversationId}` }, () => exitToList('Ce groupe a été supprimé.'))
        .subscribe();
    })();

    const unsubscribeFocus = navigation.addListener('focus', () => { if (myIdRef.current) load(); });

    return () => {
      active = false;
      clearTimeout(reloadTimerRef.current);
      unsubscribeFocus();
      if (channel) supabase.removeChannel(channel);
    };
  }, [conversationId, load, exitToList, navigation]);

  const callRpc = async (fn, args) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc(fn, args);
      if (error) throw error;
      return true;
    } catch (error) {
      console.error(`Erreur ${fn} :`, error);
      localizedAlert('Erreur', error.message || 'Action impossible.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveTitle = async () => {
    const next = draftTitle.trim();
    if (!next || next === title) { setEditing(false); return; }
    if (await callRpc('rename_group', { p_conversation_id: conversationId, p_title: next })) {
      setTitle(next);
      setEditing(false);
    }
  };

  const confirmRemove = (member) => {
    const name = member.name || member.username || tText('ce membre');
    localizedAlert('Retirer du groupe ?', tFormat('{name} ne pourra plus lire ni écrire dans ce groupe.', { name }), [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retirer',
        style: 'destructive',
        onPress: async () => {
          if (await callRpc('remove_group_member', { p_conversation_id: conversationId, p_user_id: member.user_id })) load();
        },
      },
    ]);
  };

  const toggleAdmin = async (member) => {
    const makeAdmin = member.role !== 'admin';
    if (await callRpc('set_group_admin', { p_conversation_id: conversationId, p_user_id: member.user_id, p_is_admin: makeAdmin })) load();
  };

  const openMemberMenu = (member) => {
    const name = member.name || member.username || tText('Membre');
    const buttons = [
      { text: 'Voir le profil', onPress: () => navigation.navigate('ProfileScreen', { userId: member.user_id }) },
    ];
    if (iAmOwner && !member.is_owner) {
      buttons.push({
        text: member.role === 'admin' ? "Retirer le statut d'administrateur" : 'Nommer administrateur',
        onPress: () => toggleAdmin(member),
      });
    }
    const canRemove = member.user_id !== myId && !member.is_owner && (iAmOwner || (iAmAdmin && member.role !== 'admin'));
    if (canRemove) buttons.push({ text: 'Retirer du groupe', style: 'destructive', onPress: () => confirmRemove(member) });
    buttons.push({ text: 'Annuler', style: 'cancel' });
    localizedAlert(name, 'Que souhaitez-vous faire ?', buttons);
  };

  const successor = () => {
    const candidates = members
      .filter((member) => member.user_id !== myId)
      .sort((a, b) => (Number(b.role === 'admin') - Number(a.role === 'admin')) || (new Date(a.joined_at) - new Date(b.joined_at)));
    return candidates[0] || null;
  };

  const confirmLeave = () => {
    const next = successor();
    let message = 'Vous ne recevrez plus les messages de ce groupe.';
    if (iAmOwner) {
      message = next
        ? tFormat("Vous êtes l'administrateur principal. Ce rôle sera transféré à {name}.", { name: next.name || next.username })
        : 'Vous êtes le dernier membre : le groupe sera supprimé.';
    }
    localizedAlert('Quitter le groupe ?', message, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Quitter',
        style: 'destructive',
        onPress: async () => {
          exitedRef.current = true;
          if (await callRpc('leave_group', { p_conversation_id: conversationId })) {
            navigation.popTo('ChatListScreen');
          } else {
            exitedRef.current = false;
          }
        },
      },
    ]);
  };

  const confirmDelete = () => {
    localizedAlert('Supprimer le groupe ?', 'Tous les messages seront supprimés pour tous les membres. Cette action est définitive.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: async () => {
          exitedRef.current = true;
          if (await callRpc('delete_group', { p_conversation_id: conversationId })) {
            navigation.popTo('ChatListScreen');
          } else {
            exitedRef.current = false;
          }
        },
      },
    ]);
  };

  const goAddMembers = () => {
    if (!iAmAdmin) {
      localizedAlert('Ajouter des membres', 'Seuls les administrateurs peuvent ajouter des membres à ce groupe.');
      return;
    }
    navigation.navigate('CreateGroupScreen', {
      mode: 'add',
      conversationId,
      existingMemberIds: members.map((member) => member.user_id),
    });
  };

  const reportGroup = () => {
    localizedAlert('Signaler le groupe', 'Choisissez le motif du signalement.', [
      { text: 'Spam ou contenu indésirable', onPress: () => submitGroupReport('spam') },
      { text: 'Harcèlement ou intimidation', onPress: () => submitGroupReport('harassment') },
      { text: 'Contenu inapproprié', onPress: () => submitGroupReport('inappropriate_content') },
      { text: 'Autre motif', onPress: () => submitGroupReport('other') },
      { text: 'Annuler', style: 'cancel' },
    ]);
  };

  const submitGroupReport = async (reason) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('report_group', {
        p_conversation_id: conversationId,
        p_reason: reason,
        p_details: null,
      });
      if (error) throw error;
      localizedAlert('Signalement envoyé', 'Merci. Votre signalement a été transmis pour examen.');
    } catch (error) {
      console.error('Erreur signalement du groupe :', error);
      localizedAlert('Signalement', error.message || 'Impossible de signaler ce groupe pour le moment.');
    } finally {
      setBusy(false);
    }
  };

  const renderMember = ({ item }) => {
    const name = item.name || item.username || tText('Membre');
    const isMe = item.user_id === myId;
    const canManage = !isMe && !item.is_owner && (iAmOwner || iAmAdmin);

    return (
      <TouchableOpacity style={styles.memberRow} onPress={() => openMemberMenu(item)}>
        <Image source={{ uri: getAvatarUri(item.avatar_url, name) }} style={styles.avatar} />
        <View style={styles.memberInfo}>
          <View style={styles.nameRow}>
            <Text style={styles.memberName} numberOfLines={1} translate={false}>{name}</Text>
            {isMe ? <Text style={styles.youTag}>(vous)</Text> : null}
          </View>
          {item.is_owner ? (
            <Text style={styles.ownerBadge}>👑 Administrateur principal</Text>
          ) : item.role === 'admin' ? (
            <Text style={styles.adminBadge}>🛡️ Administrateur</Text>
          ) : (
            <Text style={styles.memberSub} numberOfLines={1} translate={false}>{item.username || ''}</Text>
          )}
        </View>
        {canManage || !isMe ? <Text style={styles.moreIcon} translate={false}>⋯</Text> : null}
      </TouchableOpacity>
    );
  };

  const header = (
    <View>
      <View style={styles.titleCard}>
        <View style={styles.bigAvatar}>
          <Text style={styles.bigAvatarText} translate={false}>{(title || 'G').slice(0, 1).toUpperCase()}</Text>
        </View>

        {editing ? (
          <View style={styles.editRow}>
            <TextInput
              style={styles.editInput}
              value={draftTitle}
              onChangeText={setDraftTitle}
              maxLength={MAX_TITLE}
              autoFocus
              placeholder="Nom du groupe"
              placeholderTextColor="#7b7b89"
            />
            <TouchableOpacity style={styles.editSave} onPress={saveTitle} disabled={busy}>
              <Text style={styles.editSaveText}>OK</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.editCancel} onPress={() => setEditing(false)}>
              <Text style={styles.editCancelText} translate={false}>✕</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.titleRow}>
            <Text style={styles.groupTitle} numberOfLines={2} translate={false}>{title}</Text>
            {iAmAdmin ? (
              <TouchableOpacity onPress={() => { setDraftTitle(title); setEditing(true); }} accessibilityLabel="Modifier le nom du groupe">
                <Text style={styles.pencil} translate={false}>✎</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        <View style={styles.countRow}>
          <Text style={styles.groupSub} translate={false}>
            {tFormat(members.length > 1 ? 'Groupe · {count} membres' : 'Groupe · {count} membre', { count: members.length })}
          </Text>
        </View>
      </View>

      <TouchableOpacity style={styles.addRow} onPress={goAddMembers} disabled={busy}>
        <View style={styles.addIconWrap}><Text style={styles.addIcon} translate={false}>＋</Text></View>
        <Text style={styles.addText}>Ajouter des membres</Text>
      </TouchableOpacity>

      <Text style={styles.sectionTitle}>Membres</Text>
    </View>
  );

  const footer = (
    <View style={styles.dangerZone}>
      <TouchableOpacity style={styles.dangerRow} onPress={reportGroup} disabled={busy}>
        <Text style={styles.dangerText}>🚩 Signaler le groupe</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.dangerRow} onPress={confirmLeave} disabled={busy}>
        <Text style={styles.dangerText}>🚪 Quitter le groupe</Text>
      </TouchableOpacity>
      {iAmOwner ? (
        <TouchableOpacity style={styles.dangerRow} onPress={confirmDelete} disabled={busy}>
          <Text style={styles.dangerText}>🗑️ Supprimer le groupe</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />

      <View style={styles.headerBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <BackIcon size={20} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Infos du groupe</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.centered}><ActivityIndicator color="#a613c4" /></View>
      ) : (
        <FlatList
          data={members}
          keyExtractor={(item) => item.user_id}
          renderItem={renderMember}
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 40 + insets.bottom }}
        />
      )}

      {busy ? (
        <View style={styles.busyOverlay} pointerEvents="auto"><ActivityIndicator color="#fff" /></View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0c' },
  headerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  backButton: { padding: 4, width: 40 },
  headerSpacer: { width: 40 },
  headerTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  titleCard: { alignItems: 'center', paddingVertical: 22, paddingHorizontal: 20 },
  bigAvatar: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#141418', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#a613c4' },
  bigAvatarText: { color: '#c77be0', fontSize: 34, fontWeight: '900' },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, gap: 10 },
  groupTitle: { color: '#fff', fontSize: 21, fontWeight: '800', textAlign: 'center', flexShrink: 1 },
  pencil: { color: '#c77be0', fontSize: 20 },
  editRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, gap: 8, width: '100%' },
  editInput: { flex: 1, backgroundColor: '#141418', color: '#f5f5f7', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  editSave: { backgroundColor: '#a613c4', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  editSaveText: { color: '#fff', fontWeight: '800' },
  editCancel: { padding: 8 },
  editCancelText: { color: '#9a9aa8', fontSize: 16, fontWeight: '700' },
  countRow: { flexDirection: 'row', marginTop: 6 },
  groupSub: { color: '#8a8a9a', fontSize: 13 },
  addRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#141418', marginHorizontal: 16, borderRadius: 14 },
  addIconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#a613c4', alignItems: 'center', justifyContent: 'center' },
  addIcon: { color: '#fff', fontSize: 22, fontWeight: '700' },
  addText: { color: '#f0f0f2', fontWeight: '700', fontSize: 15, marginLeft: 12 },
  sectionTitle: { color: '#c77be0', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 16, marginTop: 22, marginBottom: 6 },
  memberRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#141418' },
  memberInfo: { flex: 1, marginLeft: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  memberName: { color: '#f0f0f2', fontWeight: '700', fontSize: 15, flexShrink: 1 },
  youTag: { color: '#8a8a9a', fontSize: 12, marginLeft: 6 },
  ownerBadge: { color: '#fbbf24', fontSize: 12, fontWeight: '700', marginTop: 2 },
  adminBadge: { color: '#c77be0', fontSize: 12, fontWeight: '700', marginTop: 2 },
  memberSub: { color: '#8a8a9a', fontSize: 12, marginTop: 2 },
  moreIcon: { color: '#9a9aa8', fontSize: 20, fontWeight: '800', paddingHorizontal: 8 },
  dangerZone: { marginTop: 24, marginHorizontal: 16, borderRadius: 14, backgroundColor: '#141418', overflow: 'hidden' },
  dangerRow: { paddingVertical: 15, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.04)' },
  dangerText: { color: '#f87171', fontWeight: '700', fontSize: 15 },
  busyOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
});