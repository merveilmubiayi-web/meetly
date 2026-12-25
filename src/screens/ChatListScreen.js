import { usePresence } from '../utils/presenceManager';
import { getCallHistory } from '../services/callsApi';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, ScrollView, StatusBar, StyleSheet, View, Platform } from 'react-native';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import SkeletonLoader from '../components/SkeletonLoader';
import TranslatedContent from '../components/TranslatedContent';
import { BackIcon } from '../components/icons';
import { getAvatarUri } from '../constants/assets';
import { useThemeStyles } from '../constants/themeStyles';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';
import { messagingApi, connectMessagingSocket } from '../services/messagingApi';

const PAGE_SIZE = 30;
const STALE_RINGING_MS = 90 * 1000;

const FILTERS = [
  { key: 'inbox', label: 'Boîte de réception' },
  { key: 'unread', label: 'Non lus' },
  { key: 'groups', label: 'Groupes' },
  { key: 'received_calls', label: 'Appels reçus' },
  { key: 'missed_calls', label: 'Appels manqués' },
];

const EMPTY_TEXT = {
  inbox: 'Aucune discussion pour le moment. ✨',
  unread: 'Vous êtes à jour : aucun message non lu. ✅',
  groups: "Vous n'avez aucun groupe pour le moment.",
  received_calls: 'Aucun appel reçu.',
  missed_calls: 'Aucun appel manqué.',
};

const formatChatTime = (dateStr, language, tText) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return tText('Hier');
  return d.toLocaleDateString(language, { day: '2-digit', month: '2-digit' });
};

const messagePreview = (item, tText) => {
  switch (item.last_message_media_type) {
    case 'image': return tText('📷 Photo');
    case 'video': return tText('🎥 Vidéo');
    case 'audio': return tText('🎤 Note vocale');
    case 'poll': return tText('📊 Sondage');
    case 'location': return tText('📍 Position');
    case 'file':
    case 'document': return tText('📎 Document');
    case 'text':
    case null:
    case undefined: return item.last_message_body || tText('💬 Message');
    default: return tText('📎 Pièce jointe');
  }
};

// Appel plus récent que le dernier message ? On affiche alors l'événement d'appel.
const callPreview = (item, userId, tText) => {
  const incoming = item.last_call_initiated_by !== userId;
  const icon = item.last_call_type === 'video' ? '📹' : '📞';
  const stale = item.last_call_status === 'ringing'
    && Date.now() - new Date(item.last_call_at).getTime() > STALE_RINGING_MS;
  const status = stale ? 'missed' : item.last_call_status;

  if (status === 'missed') return { text: `${icon} ${tText(incoming ? 'Appel manqué' : 'Appel sans réponse')}`, missed: incoming };
  if (status === 'rejected') return { text: `${icon} ${tText('Appel refusé')}`, missed: false };
  if (status === 'ringing') return { text: `${icon} ${tText(incoming ? 'Appel entrant' : 'Appel en cours…')}`, missed: false };
  return { text: `${icon} ${tText(incoming ? 'Appel reçu' : 'Appel émis')}`, missed: false };
};

export default function ChatListScreen({ navigation }) {
  const themeStyles = useThemeStyles();
  const { language, tText, tFormat } = useI18n();
  const localizedAlert = useI18nAlert();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('inbox');
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [currentUserId, setCurrentUserId] = useState(null);

  const requestIdRef = useRef(0);
  const itemsRef = useRef([]);
  const filterRef = useRef('inbox');
  const searchRef = useRef('');
  const nextCursorRef = useRef(null);
  const socketRef = useRef(null);

  useEffect(() => { itemsRef.current = items; }, [items]);

  const loadUnreadTotal = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const result = await messagingApi.listConversations({ filter: 'unread', limit: 50 });
      setUnreadTotal((result.items || []).filter((entry) => entry.type === 'DIRECT').reduce((total, entry) => total + (entry._count?.messages || 0), 0));
    } catch (error) {
      console.warn('Compteur de messages non lus indisponible :', error?.message || error);
    }
  }, [currentUserId]);

  const load = useCallback(async ({ reset = true, silent = false } = {}) => {
    const requestId = ++requestIdRef.current;
    if (reset && !silent) setLoading(true);
    if (!reset) setLoadingMore(true);
    if (!currentUserId) {
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    try {
      const limit = reset && silent ? Math.min(Math.max(PAGE_SIZE, itemsRef.current.length), 50) : PAGE_SIZE;
      const filter = filterRef.current;
      let page = [];

      // Les appels restent sur leur parcours historique ; les discussions et groupes utilisent Neon.
      if (filter === 'received_calls' || filter === 'missed_calls') {
        const calls = await getCallHistory();
        const search = searchRef.current.trim().toLowerCase();
        const wanted = (calls || []).filter((call) => (
          (filter !== 'missed_calls' || ['MISSED', 'CANCELLED'].includes(call.status))
          && (!search || `${call.startedBy?.displayName || ''} ${call.startedBy?.username || ''}`.toLowerCase().includes(search))
        ));
        page = await Promise.all(wanted.map(async (call) => ({
          conversation_id: `call-${call.id}`,
          legacy_conversation: true,
          is_group: false,
          other_user_id: call.startedBy?.id,
          other_name: call.startedBy?.displayName || null,
          other_username: call.startedBy?.username || null,
          other_avatar_url: await resolveMediaReference(call.startedBy?.avatarUrl || null).catch(() => null),
          last_call_at: call.createdAt,
          last_activity_at: call.createdAt,
          last_call_initiated_by: call.startedById,
          last_call_type: String(call.type).toLowerCase(),
          last_call_status: call.status === 'CANCELLED' ? 'missed' : String(call.status).toLowerCase(),
          unread_count: 0,
          unread_calls: 0,
        })));
        nextCursorRef.current = null;
        setHasMore(false);
      } else {
        const result = await messagingApi.listConversations({
          filter,
          limit,
          search: searchRef.current.trim() || undefined,
          cursor: reset ? undefined : nextCursorRef.current || undefined,
        });
        const visibleConversations = (result.items || []).filter((entry) => (
          filter === 'groups' ? entry.type === 'GROUP' : entry.type === 'DIRECT'
        ));
        page = await Promise.all(visibleConversations.map(async (entry) => {
          const otherMember = (entry.members || []).find((member) => member.user?.id !== currentUserId);
          const lastMessage = entry.messages?.[0] || null;
          return {
            conversation_id: entry.id,
            is_group: entry.type === 'GROUP',
            title: entry.title || null,
            other_user_id: otherMember?.user?.id || null,
            other_name: otherMember?.user?.displayName || null,
            other_username: otherMember?.user?.username || null,
            other_avatar_url: await resolveMediaReference(otherMember?.user?.avatarUrl || null).catch(() => null),
            last_message_id: lastMessage?.id || null,
            last_message_body: lastMessage?.body || null,
            last_message_at: lastMessage?.createdAt || entry.lastMessageAt || null,
            last_message_sender_id: lastMessage?.senderId || null,
            last_message_media_type: lastMessage?.type?.toLowerCase() || 'text',
            unread_count: entry._count?.messages || 0,
            unread_calls: 0,
            last_activity_at: entry.lastMessageAt || lastMessage?.createdAt || entry.createdAt,
            last_call_at: null,
          };
        }));
        nextCursorRef.current = result.nextCursor || null;
        setHasMore(Boolean(result.nextCursor));
        setUnreadTotal(page.reduce((total, entry) => total + (entry.unread_count || 0), 0));
      }

      if (requestId !== requestIdRef.current) return;
      setLoadError(null);
      setItems((prev) => (reset
        ? page
        : [...prev, ...page.filter((entry) => !prev.some((existing) => existing.conversation_id === entry.conversation_id))]));
    } catch (error) {
      if (requestId === requestIdRef.current) {
        console.error('Erreur liste de conversations :', error);
        if (reset) setLoadError('Impossible de charger les discussions. Vérifiez votre connexion puis réessayez.');
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [currentUserId]);

  // Filtre ou recherche modifiés (recherche avec un léger délai)
  useEffect(() => {
    filterRef.current = activeFilter;
    searchRef.current = searchTerm;
    const timer = setTimeout(() => load({ reset: true }), searchTerm ? 300 : 0);
    return () => clearTimeout(timer);
  }, [activeFilter, searchTerm, currentUserId, load]);

  // Identité Supabase conservée pour l'authentification ; les conversations privées viennent de Neon.
  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active && data?.user?.id) setCurrentUserId(data.user.id);
    });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      loadUnreadTotal();
      load({ reset: true, silent: true });
    });
    return () => {
      active = false;
      unsubscribeFocus();
    };
  }, [load, loadUnreadTotal, navigation]);

  // Seuls les historiques d'appels restent temporairement synchronisés par Supabase.
  useEffect(() => {
    if (!currentUserId || !['received_calls', 'missed_calls'].includes(activeFilter)) return undefined;
    const channel = supabase
      .channel(uniqueChannelName(`chat-list-legacy-${currentUserId}`))
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'conversation_members',
        filter: `user_id=eq.${currentUserId}`,
      }, () => load({ reset: true, silent: true }))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [currentUserId, activeFilter, load]);

  useEffect(() => {
    if (!currentUserId) return undefined;
    let active = true;
    let timer = null;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (active) {
          loadUnreadTotal();
          load({ reset: true, silent: true });
        }
      }, 500);
    };
    connectMessagingSocket({ onError: (error) => console.warn('Temps réel messagerie :', error?.message || error) })
      .then((connection) => {
        if (!active) {
          connection.disconnect();
          return;
        }
        socketRef.current = connection;
        itemsRef.current.filter((item) => !item.legacy_conversation).forEach((item) => {
          connection.joinConversation(item.conversation_id);
        });
        connection.socket.on('message:new', refresh);
        connection.socket.on('message:receipt', refresh);
      })
      .catch((error) => console.warn('Connexion temps réel indisponible :', error?.message || error));
    return () => {
      active = false;
      clearTimeout(timer);
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [currentUserId, load, loadUnreadTotal]);

  useEffect(() => {
    if (!socketRef.current) return;
    items.filter((item) => !item.legacy_conversation).forEach((item) => {
      socketRef.current.joinConversation(item.conversation_id);
    });
  }, [items]);

  const handleLoadMore = () => {
    if (!loading && !loadingMore && hasMore) load({ reset: false });
  };

  const openChat = async (item) => {
    // Pastille effacée tout de suite ; le serveur confirme à l'ouverture de la discussion
    setItems((prev) => prev.map((entry) => (
      entry.conversation_id === item.conversation_id ? { ...entry, unread_count: 0, unread_calls: 0 } : entry
    )));
    if (item.is_group) {
      navigation.navigate('GroupChatScreen', { conversationId: item.conversation_id, title: item.title || 'Groupe' });
      return;
    }
    if (item.legacy_conversation) {
      try {
        const conversation = await messagingApi.createDirectConversation(item.other_user_id);
        if (!conversation?.id) throw new Error('Identifiant de conversation manquant');
        navigation.navigate('ChatRoom', { chatId: conversation.id, recipientId: item.other_user_id });
      } catch (error) {
        localizedAlert('Messagerie', error.message || 'Impossible d’ouvrir cette discussion.');
      }
      return;
    }
    navigation.navigate('ChatRoom', { chatId: item.conversation_id, recipientId: item.other_user_id });
  };

  const goCreateGroup = () => navigation.navigate('CreateGroupScreen');

  const renderChatItem = ({ item }) => {
    const displayName = item.is_group
      ? (item.title || tText('Groupe'))
      : (item.other_name || item.other_username || tText('Membre'));
    const isMe = item.last_message_sender_id === currentUserId;
    const badgeCount = (item.unread_count || 0) + (item.unread_calls || 0);
    const hasUnread = badgeCount > 0;
    const callIsLatest = Boolean(item.last_call_at)
      && (!item.last_message_at || new Date(item.last_call_at) > new Date(item.last_message_at));
    const call = callIsLatest ? callPreview(item, currentUserId, tText) : null;
    const searching = searchTerm.trim().length > 0;

    let previewText;
    let previewStyle = [styles.lastMessage, themeStyles.secondaryText];
    if (searching && item.search_match_body) {
      previewText = `💬 ${item.search_match_body}`;
    } else if (call) {
      previewText = call.text;
      if (call.missed) previewStyle = [styles.lastMessage, styles.missedCall];
    } else if (item.last_message_at) {
      previewText = `${isMe ? `${tText('Vous :')} ` : ''}${messagePreview(item, tText)}`;
      if (isMe) previewStyle = [styles.lastMessage, styles.myLastMessage];
    } else {
      previewText = tText('Aucun message');
    }
    if (hasUnread) previewStyle = [...previewStyle, styles.unreadMessage];

    return (
      <TouchableOpacity
        style={[styles.chatRow, { borderColor: themeStyles.theme.border }]}
        onPress={() => openChat(item)}
      >
        {item.is_group ? (
          <View style={[styles.avatar, styles.groupAvatar]}>
            <Text style={styles.groupAvatarText} translate={false}>{displayName.slice(0, 1).toUpperCase()}</Text>
          </View>
        ) : (
          <View>
            <Image
              source={{ uri: getAvatarUri(item.other_avatar_url, displayName) }}
              style={styles.avatar}
              accessibilityLabel={tFormat('Photo de profil de {name}', { name: displayName })}
            />
            <OnlineDot userId={item.other_user_id} />
          </View>
        )}

        <View style={styles.chatInfo}>
          <View style={styles.chatHeaderRow}>
            <Text style={[styles.username, themeStyles.text]} numberOfLines={1} translate={false}>
              {item.is_group ? '👥 ' : ''}{displayName}
            </Text>
            <Text style={[styles.time, hasUnread ? styles.timeUnread : themeStyles.mutedText]} translate={false}>
              {formatChatTime(item.last_activity_at, language, tText)}
            </Text>
          </View>
          {!searching && !call && item.last_message_media_type === 'text' && item.last_message_id && item.last_message_body ? (
            <TranslatedContent
              text={item.last_message_body}
              contentType="message"
              contentId={item.last_message_id}
              textStyle={previewStyle}
              numberOfLines={1}
              showToggle={false}
              prefix={isMe ? `${tText('Vous :')} ` : ''}
              containerStyle={styles.previewRow}
            />
          ) : <Text style={previewStyle} numberOfLines={1} translate={false}>{previewText}</Text>}
        </View>

        {hasUnread ? <View style={styles.unreadDot} /> : null}
      </TouchableOpacity>
    );
  };

  const searching = searchTerm.trim().length > 0;
  const showCreateCta = !searching && (activeFilter === 'inbox' || activeFilter === 'groups');

  return (
    <SafeAreaView style={[styles.container, themeStyles.screen]}>
      <StatusBar barStyle={themeStyles.statusBar} backgroundColor={themeStyles.theme.background} />

      <View style={[styles.header, themeStyles.header]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <BackIcon size={20} color="#ffffff" />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, themeStyles.text]}>Discussions</Text>
      </View>

      <View style={styles.searchWrap}>
        <TextInput
          value={searchTerm}
          onChangeText={setSearchTerm}
          placeholder="Rechercher une discussion…"
          placeholderTextColor="#6f7691"
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        {searching ? (
          <TouchableOpacity style={styles.clearButton} onPress={() => setSearchTerm('')} accessibilityLabel="Effacer la recherche">
            <Text style={styles.clearButtonText} translate={false}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.filterWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow} keyboardShouldPersistTaps="handled">
          {FILTERS.map((filter) => {
            const active = activeFilter === filter.key;
            return (
              <TouchableOpacity
                key={filter.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setActiveFilter(filter.key)}
              >
                <Text style={[styles.filterLabel, active && styles.filterLabelActive]}>{filter.label}</Text>
                {filter.key === 'unread' && unreadTotal > 0 ? (
                  <View style={[styles.chipBadge, active && styles.chipBadgeActive]}>
                    <Text style={[styles.chipBadgeText, active && styles.chipBadgeTextActive]} translate={false}>
                      {unreadTotal > 99 ? '99+' : unreadTotal}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.centerLoading}>
          {[...Array(4)].map((_, index) => (
            <SkeletonLoader key={index} style={[styles.skeletonChatRow, index > 0 && styles.skeletonRowMargin]} />
          ))}
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.conversation_id}
          renderItem={renderChatItem}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{ paddingBottom: 140 + insets.bottom }}
          ListFooterComponent={loadingMore ? <ActivityIndicator color="#7c5ce8" style={styles.listFooter} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {loadError ? 'Le chargement des discussions a échoué.' : (searching ? 'Aucun résultat pour cette recherche. 🔍' : EMPTY_TEXT[activeFilter])}
              </Text>
              {loadError ? (
                <>
                  <Text style={styles.emptyText}>{loadError}</Text>
                  <TouchableOpacity style={styles.emptyButton} onPress={() => load({ reset: true })}>
                    <Text style={styles.emptyButtonText}>Réessayer</Text>
                  </TouchableOpacity>
                </>
              ) : (showCreateCta ? (
                <TouchableOpacity style={styles.emptyButton} onPress={goCreateGroup}>
                  <Text style={styles.emptyButtonText}>Créer un groupe</Text>
                </TouchableOpacity>
              ) : null)}
            </View>
          }
        />
      )}

      <View style={[styles.fabs, { bottom: 80 + insets.bottom }]} pointerEvents="box-none">
        <TouchableOpacity style={[styles.fab, gradientStyle, styles.fabWide]} onPress={() => navigation.navigate('FriendsScreen')} accessibilityLabel="Nouveau message">
          <Text style={styles.fabText}>＋  Nouveau message</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.fab, gradientStyle]} onPress={goCreateGroup} accessibilityLabel="Créer un nouveau groupe">
          <Text style={styles.fabText}>＋  Groupe</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const gradient = 'linear-gradient(90deg, #6d5cf6, #a855f7)';
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

function OnlineDot({ userId }) {
  const { online } = usePresence(userId);
  return online ? <View style={styles.onlineDot} /> : null;
}

const baseStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d1224' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1, borderColor: 'rgba(255, 255, 255, 0.05)' },
  backButton: { padding: 4 },
  headerSpacer: { width: 28 },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#fff', letterSpacing: 0.5 },
  centerLoading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  skeletonChatRow: { width: '92%', height: 88, borderRadius: 18, backgroundColor: '#171d33', marginBottom: 16 },
  skeletonRowMargin: { marginTop: 12 },
  searchWrap: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, justifyContent: 'center' },
  searchInput: {
    backgroundColor: '#171d33',
    borderColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderRadius: 14,
    color: '#f5f5f7',
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    paddingRight: 40,
  },
  clearButton: { position: 'absolute', right: 24, top: 20, padding: 4 },
  clearButtonText: { color: '#9aa0b4', fontSize: 14, fontWeight: '700' },
  filterWrap: { paddingBottom: 6 },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 4 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171d33',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  filterChipActive: { backgroundColor: '#7c5ce8', borderColor: '#7c5ce8' },
  filterLabel: { color: '#d4d4dc', fontSize: 12, fontWeight: '600' },
  filterLabelActive: { color: '#ffffff' },
  chipBadge: { marginLeft: 6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: '#7c5ce8', alignItems: 'center', justifyContent: 'center' },
  chipBadgeActive: { backgroundColor: '#ffffff' },
  chipBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  chipBadgeTextActive: { color: '#7c5ce8' },
  chatRow: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 14, alignItems: 'center', borderBottomWidth: 1, borderColor: 'rgba(255, 255, 255, 0.02)' },
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#171d33' },
  groupAvatar: { alignItems: 'center', justifyContent: 'center' },
  groupAvatarText: { color: '#7c5ce8', fontSize: 20, fontWeight: '800' },
  previewRow: { flex: 1, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  chatInfo: { flex: 1, marginLeft: 14 },
  chatHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  username: { color: '#f0f0f2', fontWeight: '700', fontSize: 15, flexShrink: 1, marginRight: 8 },
  time: { color: '#6f7691', fontSize: 12 },
  timeUnread: { color: '#b7a2f5', fontWeight: '700' },
  lastMessage: { color: '#9aa0b4', fontSize: 13 },
  myLastMessage: { color: '#b7a2f5' },
  missedCall: { color: '#f87171' },
  unreadMessage: { fontWeight: '700' },
  unreadBadge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: '#7c5ce8', alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  unreadBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  listFooter: { paddingVertical: 12 },
  emptyContainer: { flex: 1, alignItems: 'center', marginTop: 80, paddingHorizontal: 24 },
  emptyText: { color: '#6f7691', fontSize: 14, textAlign: 'center' },
  emptyButton: { marginTop: 16, backgroundColor: '#7c5ce8', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  emptyButtonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  fab: {
    position: 'absolute',
    right: 16,
    backgroundColor: '#7c5ce8',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fabText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});

// Habillage de la refonte (maquette « Discussions »).
const styles = { ...baseStyles, ...StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101a' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 10 },
  headerTitle: { color: '#fff', fontSize: 22, fontWeight: '800' },
  searchInput: { flex: 1, minHeight: 46, color: '#fff', fontSize: 15, borderRadius: 14, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#171a28', paddingHorizontal: 16, outlineStyle: 'none' },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: '#2a2f44' },
  filterChipActive: { backgroundColor: '#7c5cf6', borderColor: '#7c5cf6' },
  filterLabel: { color: '#b8bccd', fontWeight: '600' },
  filterLabelActive: { color: '#fff', fontWeight: '800' },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#222a45', alignItems: 'center', justifyContent: 'center' },
  onlineDot: { position: 'absolute', right: 0, bottom: 0, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: '#0e101a', backgroundColor: '#22c55e' },
  unreadDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#8b5cf6' },
  fabs: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', gap: 12, justifyContent: 'center' },
  fab: { minHeight: 48, paddingHorizontal: 22, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8b5cf6' },
  fabWide: { flex: 1, maxWidth: 240 },
  fabText: { color: '#fff', fontWeight: '800', fontSize: 14 },
}) };