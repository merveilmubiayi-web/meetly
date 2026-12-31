import VoiceNotePlayer from '../components/VoiceNotePlayer';
import TranslatedContent from '../components/TranslatedContent';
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
import { messagingApi, connectMessagingSocket } from '../services/messagingApi';
import { getPrivateMediaDownloadUrl } from '../services/privateMedia';
import RetentionNotice from '../components/RetentionNotice';

const PAGE_SIZE = 40;
const MAX_LENGTH = 2000;

const senderColor = (id = '') => {
  const colors = ['#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#22d3ee', '#f97316'];
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) % 997;
  return colors[hash % colors.length];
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
const isStructuredPayload = (value) => {
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return false;
  try {
    const parsed = JSON.parse(value);
    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
};

async function mapGroupMessage(message) {
  const attachment = message.attachments?.[0];
  const mime = attachment?.mimeType || '';
  const media_type = mime.startsWith('image/') ? 'image'
    : mime.startsWith('video/') ? 'video'
    : mime.startsWith('audio/') ? 'audio'
    : attachment ? 'document' : 'text';
  let media_url = null;
  if (attachment?.storageKey) {
    try { media_url = await getPrivateMediaDownloadUrl(attachment.storageKey); }
    catch (error) { console.warn('Média de groupe indisponible :', error?.message || error); }
  }
  return {
    id: message.id,
    sender_id: message.senderId,
    body: message.body,
    created_at: message.createdAt,
    media_type,
    media_url,
    storage_key: attachment?.storageKey || null,
    status: 'sent',
  };
}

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
  const [playingId, setPlayingId] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const cursorRef = useRef(null);
  const activeRef = useRef(true);

  const loadConversation = useCallback(async () => {
    const conversation = await messagingApi.getConversation(conversationId);
    if (conversation?.title) setGroupTitle(conversation.title);
    const rows = (conversation?.members || []).map((entry) => ({
      ...entry.user,
      user_id: entry.user?.id,
      name: entry.user?.displayName || entry.user?.username,
      avatar_url: entry.user?.avatarUrl,
      role: entry.role,
    }));
    const map = {};
    rows.forEach((member) => { map[member.user_id] = member; });
    setMembers(map);
    setMemberCount(rows.length);
  }, [conversationId]);

  const loadMessages = useCallback(async () => {
    const page = await messagingApi.listMessages(conversationId, { limit: PAGE_SIZE });
    const rows = await Promise.all((page.items || []).map(mapGroupMessage));
    if (!activeRef.current) return;
    setMessages((previous) => {
      const pending = previous.filter((message) => message.status === 'sending' || message.status === 'failed');
      const serverIds = new Set(rows.map((message) => message.id));
      return [...rows, ...pending.filter((message) => !serverIds.has(message.id))];
    });
    cursorRef.current = page.nextCursor || null;
    setHasOlder(Boolean(page.nextCursor));
  }, [conversationId]);

  useEffect(() => {
    activeRef.current = true;
    let connection = null;
    let focusSubscription;
    (async () => {
      try {
        const { data } = await supabase.auth.getUser();
        if (!activeRef.current || !data?.user?.id) return;
        const uid = data.user.id;
        setMyId(uid);
        await Promise.all([loadConversation(), loadMessages()]);
        await messagingApi.markRead(conversationId).catch(() => {});
        if (!activeRef.current) return;
        setLoading(false);
        connection = await connectMessagingSocket({
          onError: (error) => console.warn('Socket groupe :', error?.message || error),
        });
        if (!activeRef.current) { connection.disconnect(); return; }
        connection.joinConversation(conversationId);
        const refresh = (message) => {
          if (!message?.conversationId || message.conversationId === conversationId) {
            loadMessages().catch((error) => console.warn('Actualisation du groupe impossible :', error?.message || error));
          }
        };
        const onNewMessage = (message) => {
          refresh(message);
          if (message?.senderId && message.senderId !== uid) {
            messagingApi.markRead(conversationId).catch(() => {});
          }
        };
        connection.socket.on('message:new', onNewMessage);
        connection.socket.on('message:updated', refresh);
        connection.socket.on('message:receipt', refresh);
      } catch (error) {
        console.error('Chargement du groupe Neon impossible :', error);
        localizedAlert('Messagerie', error.message || 'Impossible de charger ce groupe.');
        setLoading(false);
      }
    })();
    focusSubscription = navigation.addListener('focus', () => {
      loadConversation().catch(() => {});
      loadMessages().catch(() => {});
      messagingApi.markRead(conversationId).catch(() => {});
    });
    return () => {
      activeRef.current = false;
      focusSubscription?.();
      connection?.disconnect();
    };
  }, [conversationId, loadConversation, loadMessages, localizedAlert, navigation]);

  const loadOlder = async () => {
    if (loading || loadingOlder || !hasOlder || !cursorRef.current) return;
    setLoadingOlder(true);
    try {
      const page = await messagingApi.listMessages(conversationId, { limit: PAGE_SIZE, cursor: cursorRef.current });
      const mapped = await Promise.all((page.items || []).map(mapGroupMessage));
      setMessages((previous) => [...previous, ...mapped.filter((message) => !previous.some((item) => item.id === message.id))]);
      cursorRef.current = page.nextCursor || null;
      setHasOlder(Boolean(page.nextCursor));
    } catch (error) {
      localizedAlert('Messages', error.message || 'Impossible de charger les anciens messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const send = async () => {
    const body = input.trim();
    if (!body || !myId) return;
    setInput('');
    const temp = {
      id: 'temp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      sender_id: myId,
      body,
      created_at: new Date().toISOString(),
      media_type: 'text',
      status: 'sending',
    };
    setMessages((previous) => [temp, ...previous]);
    try {
      const sent = await messagingApi.sendMessage(conversationId, {
        body,
        clientMessageId: temp.id,
      });
      const mapped = await mapGroupMessage(sent);
      setMessages((previous) => {
        const withoutTemp = previous.filter((message) => message.id !== temp.id);
        return withoutTemp.some((message) => message.id === mapped.id) ? withoutTemp : [mapped, ...withoutTemp];
      });
    } catch (error) {
      setMessages((previous) => previous.map((message) => message.id === temp.id ? { ...message, status: 'failed' } : message));
      localizedAlert('Envoi impossible', error.message || 'Appuyez sur le message pour réessayer.');
    }
  };

  const retry = async (message) => {
    setMessages((previous) => previous.map((item) => item.id === message.id ? { ...item, status: 'sending' } : item));
    try {
      const sent = await messagingApi.sendMessage(conversationId, {
        body: message.body,
        clientMessageId: message.id,
      });
      const mapped = await mapGroupMessage(sent);
      setMessages((previous) => {
        const withoutTemp = previous.filter((item) => item.id !== message.id);
        return withoutTemp.some((item) => item.id === mapped.id) ? withoutTemp : [mapped, ...withoutTemp];
      });
    } catch (error) {
      setMessages((previous) => previous.map((item) => item.id === message.id ? { ...item, status: 'failed' } : item));
    }
  };

  const openInfo = () => navigation.navigate('GroupInfoScreen', { conversationId, title: groupTitle });

  const renderMessage = ({ item, index }) => {
    const mine = item.sender_id === myId;
    const older = messages[index + 1];
    const showDay = !older || !sameDay(older.created_at, item.created_at);
    const showSender = !mine && (!older || older.sender_id !== item.sender_id || showDay);
    const member = members[item.sender_id];
    const senderName = member ? (member.name || member.username || tText('Membre')) : tText('Ancien membre');
    const isText = !item.media_type || item.media_type === 'text';
    const failed = item.status === 'failed';
    return (
      <View>
        {showDay ? <View style={styles.dayWrap}><Text style={styles.dayText} translate={false}>{dayLabel(item.created_at, language, tText)}</Text></View> : null}
        <View style={[styles.messageRow, mine ? styles.rowMine : styles.rowOther]}>
          {!mine ? (showSender
            ? <Image source={{ uri: getAvatarUri(member?.avatar_url, senderName) }} style={styles.messageAvatar} />
            : <View style={styles.avatarSpacer} />) : null}
          <TouchableOpacity
            activeOpacity={failed ? 0.7 : 1}
            onPress={() => { if (failed) retry(item); }}
            style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther, item.status === 'sending' && styles.bubbleSending]}
          >
            {showSender ? <Text style={[styles.senderName, { color: senderColor(item.sender_id) }]} numberOfLines={1} translate={false}>{senderName}</Text> : null}
            {isText ? (mine || isStructuredPayload(item.body) ? <Text style={styles.bodyText} translate={false}>{item.body}</Text> : <TranslatedContent text={item.body} contentType="message" contentId={item.id} textStyle={styles.bodyText} />)
              : item.media_type === 'audio' && item.media_url
                ? <VoiceNotePlayer uri={item.media_url} storageKey={item.storage_key} isMe={mine} messageId={item.id}
                    currentPlayingId={playingId} onPlayStart={setPlayingId} onPlayStop={() => setPlayingId(null)} />
              : item.media_type === 'image' && item.media_url
                ? <Image source={{ uri: item.media_url }} style={styles.mediaImage} resizeMode="cover" />
                : item.media_type === 'video' && item.media_url
                  ? <Video source={{ uri: item.media_url }} style={styles.mediaVideo} controls paused resizeMode="contain" />
                  : <Text style={styles.bodyText}>{item.media_type === 'image' ? '📷 Photo' : item.media_type === 'video' ? '🎥 Vidéo' : item.media_type === 'audio' ? '🎤 Note vocale' : '📎 Document'}</Text>}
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
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}><BackIcon size={20} color="#ffffff" /></TouchableOpacity>
        <TouchableOpacity style={styles.headerCenter} onPress={openInfo}>
          <Text style={styles.headerTitle} numberOfLines={1} translate={false}>{groupTitle}</Text>
          <View style={styles.subtitleRow}>
            <Text style={styles.headerSubtitle} translate={false}>{memberCount > 0 ? `${memberCount} ` : ''}</Text>
            <Text style={styles.headerSubtitle}>{memberCount > 1 ? 'membres' : 'membre'}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity onPress={openInfo} style={styles.infoButton} accessibilityLabel="Infos du groupe"><Text style={styles.infoIcon} translate={false}>ⓘ</Text></TouchableOpacity>
      </View>
      <RetentionNotice />
      {loading ? <View style={styles.centered}><ActivityIndicator color="#a613c4" /></View> : (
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
          ListEmptyComponent={<View style={styles.emptyWrap}><Text style={styles.emptyText}>Aucun message pour le moment. Dites bonjour 👋</Text></View>}
        />
      )}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}>
        <View style={styles.inputBar}>
          <TextInput style={styles.input} value={input} onChangeText={setInput} placeholder="Écrire un message" placeholderTextColor="#7b7b89" multiline maxLength={MAX_LENGTH} />
          <TouchableOpacity style={[styles.sendButton, !input.trim() && styles.sendDisabled]} onPress={send} disabled={!input.trim()} accessibilityLabel="Envoyer">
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