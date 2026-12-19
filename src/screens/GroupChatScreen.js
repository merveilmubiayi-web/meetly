import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Platform, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Video from 'react-native-video';
import { BackIcon } from '../components/icons';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { getAvatarUri } from '../constants/assets';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';

const PAGE_SIZE = 40;
const MAX_LENGTH = 2000;
const MESSAGE_COLUMNS = 'id, sender_id, body, type, created_at, message_attachments(storage_key, file_name, mime_type, size_bytes)';

const mapGroupMessage = async (message) => {
  const attachment = message.message_attachments?.[0];
  const mime = attachment?.mime_type || '';
  const media_type = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : attachment ? 'document' : 'text';
  const media_url = attachment?.storage_key ? await resolveMediaReference(`tigris://${attachment.storage_key}`).catch(() => null) : null;
  return { ...message, media_type, media_url };
};
const SENDER_COLORS = ['#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#22d3ee', '#f97316'];

const senderColor = (id = '') => {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) % 997;
  return SENDER_COLORS[hash % SENDER_COLORS.length];
};

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

const dayLabel = (dateStr, language, tText) => {
  const d = new Date(dateStr);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return tText("Aujourd'hui");
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return tText('Hier');
  return d.toLocaleDateString(language, { day: '2-digit', month: 'long', year: 'numeric' });
};

const timeLabel = (dateStr, language) => new Date(dateStr).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });

const mediaPlaceholder = (type) => {
  switch (type) {
    case 'video': return '🎥 Vidéo';
    case 'audio': return '🎤 Note vocale';
    case 'document':
    case 'file': return '📎 Document';
    case 'location': return '📍 Position';
    case 'poll': return '📊 Sondage';
    default: return '📎 Pièce jointe';
  }
};

export default function GroupChatScreen({ navigation, route }) {
  const conversationId = route.params?.conversationId;
  const localizedAlert = useI18nAlert();
  const { language, tText } = useI18n();

  const [groupTitle, setGroupTitle] = useState(route.params?.title || tText('Groupe'));
  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState({});
  const [memberCount, setMemberCount] = useState(0);
  const [myId, setMyId] = useState(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);

  const messagesRef = useRef([]);
  const exitedRef = useRef(false);
  const markReadTimerRef = useRef(null);
  const membersTimerRef = useRef(null);

  useEffect(() => { messagesRef.current = messages; }, [messages]);

  const markRead = useCallback(() => {
    clearTimeout(markReadTimerRef.current);
    markReadTimerRef.current = setTimeout(() => {
      supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId }).then(() => {}, () => {});
    }, 400);
  }, [conversationId]);

  const loadMembers = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_group_members', { p_conversation_id: conversationId });
    if (error || !data) return;
    const resolvedMembers = await Promise.all(data.map(async (member) => ({
      ...member,
      avatar_url: await resolveMediaReference(member.avatar_url || null).catch(() => null),
    })));
    const map = {};
    resolvedMembers.forEach((member) => { map[member.user_id] = member; });
    setMembers(map);
    setMemberCount(resolvedMembers.length);
  }, [conversationId]);

  const loadMessages = useCallback(async () => {
    const { data, error } = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (error) {
      console.error('Erreur chargement des messages du groupe :', error);
      return;
    }
    const rows = data || [];
    const senderIds = [...new Set(rows.map((message) => message.sender_id).filter(Boolean))];
    if (senderIds.length) {
      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id, name, username, avatar_url')
        .in('id', senderIds);
      if (profilesError) {
        console.warn('Profils des auteurs de messages indisponibles :', profilesError.message);
      } else if (profiles?.length) {
        setMembers((previous) => {
          const next = { ...previous };
          profiles.forEach((profile) => {
            const existing = next[profile.id] || {};
            next[profile.id] = {
              ...existing,
              user_id: profile.id,
              name: profile.name || existing.name || null,
              username: profile.username || existing.username || null,
              avatar_url: profile.avatar_url || existing.avatar_url || null,
            };
          });
          return next;
        });
      }
    }
    setMessages(await Promise.all(rows.map(mapGroupMessage)));
    setHasOlder(rows.length === PAGE_SIZE);
  }, [conversationId]);

  const leaveScreen = useCallback((message) => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    localizedAlert('Groupe', message, [{ text: 'OK', onPress: () => navigation.popTo('ChatListScreen') }]);
  }, [localizedAlert, navigation]);

  useEffect(() => {
    let active = true;
    let channel = null;

    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData?.user?.id;
      if (!active || !uid) return;
      setMyId(uid);

      await Promise.all([loadMembers(), loadMessages()]);
      if (!active) return;
      setLoading(false);
      markRead();

      channel = supabase
        .channel(uniqueChannelName(`group-room-${conversationId}`))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` }, (payload) => {
          const incoming = payload.new;
          if (!incoming || incoming.deleted_at) return;
          loadMessages().then(() => {
            if (incoming.sender_id !== uid) markRead();
          });
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_attachments', filter: `conversation_id=eq.${conversationId}` }, () => {
          loadMessages();
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` }, (payload) => {
          const updated = payload.new;
          if (!updated) return;
          setMessages((prev) => (updated.deleted_at
            ? prev.filter((m) => m.id !== updated.id)
            : prev.map((m) => (m.id === updated.id ? { ...m, body: updated.body } : m))));
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${conversationId}` }, (payload) => {
          if (payload.eventType === 'DELETE' && payload.old?.user_id === uid) {
            leaveScreen("Vous ne faites plus partie de ce groupe.");
            return;
          }
          clearTimeout(membersTimerRef.current);
          membersTimerRef.current = setTimeout(loadMembers, 500);
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `id=eq.${conversationId}` }, (payload) => {
          if (payload.new?.title) setGroupTitle(payload.new.title);
        })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'conversations', filter: `id=eq.${conversationId}` }, () => {
          leaveScreen('Ce groupe a été supprimé.');
        })
        .subscribe();
    })();

    const unsubscribeFocus = navigation.addListener('focus', () => {
      loadMembers();
      markRead();
    });

    return () => {
      active = false;
      clearTimeout(markReadTimerRef.current);
      clearTimeout(membersTimerRef.current);
      unsubscribeFocus();
      if (channel) supabase.removeChannel(channel);
    };
  }, [conversationId, loadMembers, loadMessages, markRead, leaveScreen, navigation]);

  const loadOlder = async () => {
    if (loading || loadingOlder || !hasOlder) return;
    const oldest = messagesRef.current[messagesRef.current.length - 1];
    if (!oldest || String(oldest.id).startsWith('temp-')) return;
    setLoadingOlder(true);
    try {
      const { data, error } = await supabase
        .from('messages')
        .select(MESSAGE_COLUMNS)
        .eq('conversation_id', conversationId)
        .is('deleted_at', null)
        .lt('created_at', oldest.created_at)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE);
      if (error) throw error;
      const page = data || [];
      const mappedPage = await Promise.all(page.map(mapGroupMessage));
    setMessages((prev) => [...prev, ...mappedPage.filter((m) => !prev.some((existing) => existing.id === m.id))]);
      setHasOlder(page.length === PAGE_SIZE);
    } catch (error) {
      console.error('Erreur chargement des anciens messages :', error);
    } finally {
      setLoadingOlder(false);
    }
  };

  const insertMessage = async (temp) => {
    const { data, error } = await supabase
      .from('messages')
      .insert({ conversation_id: conversationId, sender_id: myId, body: temp.body, type: 'TEXT' })
      .select(MESSAGE_COLUMNS)
      .single();

    if (error || !data) {
      setMessages((prev) => prev.map((m) => (m.id === temp.id ? { ...m, status: 'failed' } : m)));
      return;
    }
    const mapped = await mapGroupMessage(data);
    setMessages((prev) => {
      const withoutTemp = prev.filter((m) => m.id !== temp.id);
      return withoutTemp.some((m) => m.id === mapped.id) ? withoutTemp : [mapped, ...withoutTemp];
    });
  };

  const send = () => {
    const text = input.trim();
    if (!text || !myId) return;
    setInput('');
    const temp = {
      id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender_id: myId,
      body: text,
      created_at: new Date().toISOString(),
      status: 'sending',
    };
    setMessages((prev) => [temp, ...prev]);
    insertMessage(temp);
  };

  const retry = (message) => {
    setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, status: 'sending' } : m)));
    insertMessage(message);
  };

  const openInfo = () => navigation.navigate('GroupInfoScreen', { conversationId, title: groupTitle });

  const renderMessage = ({ item, index }) => {
    const mine = item.sender_id === myId;
    const older = messages[index + 1];
    const showDay = !older || !sameDay(older.created_at, item.created_at);
    const showSender = !mine && (!older || older.sender_id !== item.sender_id || showDay);
    const member = members[item.sender_id];
    const senderName = member?.name || member?.username || (member ? tText('Membre') : tText('Ancien membre'));
    const isText = !item.media_type || item.media_type === 'text';
    const failed = item.status === 'failed';

    return (
      <View>
        {showDay ? (
          <View style={styles.dayWrap}>
            <Text style={styles.dayText} translate={false}>{dayLabel(item.created_at, language, tText)}</Text>
          </View>
        ) : null}

        <View style={[styles.messageRow, mine ? styles.rowMine : styles.rowOther]}>
          {!mine ? (
            showSender
              ? <Image source={{ uri: getAvatarUri(member?.avatar_url, senderName) }} style={styles.messageAvatar} />
              : <View style={styles.avatarSpacer} />
          ) : null}

          <TouchableOpacity
            activeOpacity={failed ? 0.7 : 1}
            onPress={() => { if (failed) retry(item); }}
            style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther, item.status === 'sending' && styles.bubbleSending]}
          >
            {showSender ? (
              <Text style={[styles.senderName, { color: senderColor(item.sender_id) }]} numberOfLines={1} translate={false}>{senderName}</Text>
            ) : null}

            {isText ? (
              <Text style={styles.bodyText} translate={false}>{item.body}</Text>
            ) : item.media_type === 'image' && item.media_url ? (
              <Image source={{ uri: item.media_url }} style={styles.mediaImage} resizeMode="cover" />
            ) : item.media_type === 'video' && item.media_url ? (
              <Video
                source={{ uri: item.media_url }}
                style={styles.mediaVideo}
                controls
                paused
                resizeMode="contain"
                onError={(error) => console.warn('Lecture vidéo du groupe impossible :', error?.error?.errorString || 'erreur média')}
              />
            ) : (
              <Text style={styles.bodyText}>{item.media_type === 'image' ? '📷 Photo' : mediaPlaceholder(item.media_type)}</Text>
            )}

            <Text style={styles.timeText} translate={false}>
              {failed ? tText("Échec de l'envoi · appuyer pour réessayer") : item.status === 'sending' ? '…' : timeLabel(item.created_at, language)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <BackIcon size={20} color="#ffffff" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.headerCenter} onPress={openInfo}>
          <Text style={styles.headerTitle} numberOfLines={1} translate={false}>{groupTitle}</Text>
          <View style={styles.subtitleRow}>
            <Text style={styles.headerSubtitle} translate={false}>{memberCount > 0 ? `${memberCount} ` : ''}</Text>
            <Text style={styles.headerSubtitle}>{memberCount > 1 ? 'membres' : 'membre'}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity onPress={openInfo} style={styles.infoButton} accessibilityLabel="Infos du groupe">
          <Text style={styles.infoIcon} translate={false}>ⓘ</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centered}><ActivityIndicator color="#a613c4" /></View>
      ) : (
        <FlatList
          data={messages}
          inverted
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          onEndReached={loadOlder}
          onEndReachedThreshold={0.3}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          ListFooterComponent={loadingOlder ? <ActivityIndicator color="#a613c4" style={styles.olderLoader} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyText}>Aucun message pour le moment. Dites bonjour 👋</Text>
            </View>
          }
        />
      )}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}>
        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Écrire un message"
            placeholderTextColor="#7b7b89"
            multiline
            maxLength={MAX_LENGTH}
          />
          <TouchableOpacity
            style={[styles.sendButton, !input.trim() && styles.sendDisabled]}
            onPress={send}
            disabled={!input.trim()}
            accessibilityLabel="Envoyer"
          >
            <Text style={styles.sendIcon} translate={false}>➤</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  backButton: { padding: 8 },
  headerCenter: { flex: 1, marginHorizontal: 6 },
  headerTitle: { color: '#fff', fontSize: 16, fontWeight: '800' },
  subtitleRow: { flexDirection: 'row' },
  headerSubtitle: { color: '#8a8a9a', fontSize: 12, marginTop: 1 },
  infoButton: { padding: 8 },
  infoIcon: { color: '#c77be0', fontSize: 22 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { paddingHorizontal: 10, paddingVertical: 10 },
  olderLoader: { paddingVertical: 12 },
  emptyWrap: { alignItems: 'center', marginTop: 80, transform: [{ scaleY: -1 }] },
  emptyText: { color: '#6a6a7a', fontSize: 14 },
  dayWrap: { alignItems: 'center', marginVertical: 10 },
  dayText: { color: '#9a9aa8', fontSize: 11, backgroundColor: '#141418', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', marginVertical: 2 },
  rowMine: { justifyContent: 'flex-end' },
  rowOther: { justifyContent: 'flex-start' },
  messageAvatar: { width: 28, height: 28, borderRadius: 14, marginRight: 6, backgroundColor: '#141418' },
  avatarSpacer: { width: 34 },
  bubble: { maxWidth: '78%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleMine: { backgroundColor: '#a613c4', borderBottomRightRadius: 4 },
  bubbleOther: { backgroundColor: '#1d1d23', borderBottomLeftRadius: 4 },
  bubbleSending: { opacity: 0.6 },
  senderName: { fontSize: 12, fontWeight: '800', marginBottom: 2 },
  bodyText: { color: '#f5f5f7', fontSize: 15, lineHeight: 20 },
  mediaImage: { width: 220, height: 220, borderRadius: 12, backgroundColor: '#0a0a0c' },
  mediaVideo: { width: 240, height: 180, borderRadius: 12, backgroundColor: '#000' },
  timeText: { color: 'rgba(255,255,255,0.55)', fontSize: 10, alignSelf: 'flex-end', marginTop: 3 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.05)', backgroundColor: '#0a0a0c' },
  input: { flex: 1, backgroundColor: '#141418', color: '#f5f5f7', borderRadius: 20, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, fontSize: 15, maxHeight: 120, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  sendButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#a613c4', alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  sendDisabled: { opacity: 0.4 },
  sendIcon: { color: '#fff', fontSize: 17 },
});