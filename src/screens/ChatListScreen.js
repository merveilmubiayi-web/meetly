import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import SkeletonLoader from '../components/SkeletonLoader';
import { BackIcon } from '../components/icons';
import { getAvatarUri } from '../constants/assets';
import { useThemeStyles } from '../constants/themeStyles';
import { useI18n } from '../i18n/I18nContext';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';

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
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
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

  useEffect(() => { itemsRef.current = items; }, [items]);

  const loadUnreadTotal = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_chat_unread_total');
    if (!error && typeof data === 'number') setUnreadTotal(data);
  }, []);

  const load = useCallback(async ({ reset = true, silent = false } = {}) => {
    const requestId = ++requestIdRef.current;
    if (reset && !silent) setLoading(true);
    if (!reset) setLoadingMore(true);

    try {
      // Rafraîchissement silencieux : on recharge autant de lignes que déjà affichées
      const limit = reset && silent ? Math.min(Math.max(PAGE_SIZE, itemsRef.current.length), 100) : PAGE_SIZE;
      const { data, error } = await supabase.rpc('get_chat_list', {
        p_search: searchRef.current.trim() || null,
        p_filter: filterRef.current,
        p_limit: limit,
        p_offset: reset ? 0 : itemsRef.current.length,
      });
      if (requestId !== requestIdRef.current) return;
      if (error) throw error;
      const page = await Promise.all((data || []).map(async (entry) => ({
        ...entry,
        other_avatar_url: await resolveMediaReference(entry.other_avatar_url || null).catch(() => null),
      })));
      setItems((prev) => (reset
        ? page
        : [...prev, ...page.filter((entry) => !prev.some((existing) => existing.conversation_id === entry.conversation_id))]));
      setHasMore(page.length === limit);
    } catch (error) {
      if (requestId === requestIdRef.current) console.error('Erreur liste de conversations :', error);
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  // Filtre ou recherche modifiés (recherche avec un léger délai)
  useEffect(() => {
    filterRef.current = activeFilter;
    searchRef.current = searchTerm;
    const timer = setTimeout(() => load({ reset: true }), searchTerm ? 300 : 0);
    return () => clearTimeout(timer);
  }, [activeFilter, searchTerm, load]);

  // Temps réel allégé : UN seul canal, limité à MES lignes conversation_members.
  // Un trigger SQL met à jour ces lignes à chaque nouveau message / appel.
  useEffect(() => {
    let channel = null;
    let timer = null;
    let active = true;

    supabase.auth.getUser().then(({ data }) => {
      const uid = data?.user?.id;
      if (!uid || !active) return;
      setCurrentUserId(uid);
      loadUnreadTotal();

      const refresh = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!active) return;
          loadUnreadTotal();
          load({ reset: true, silent: true });
        }, 800);
      };

      channel = supabase
        .channel(uniqueChannelName(`chat-list-${uid}`))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${uid}` }, refresh)
        .subscribe();
    });

    const unsubscribeFocus = navigation.addListener('focus', () => {
      loadUnreadTotal();
      load({ reset: true, silent: true });
    });

    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribeFocus();
      if (channel) supabase.removeChannel(channel);
    };
  }, [load, loadUnreadTotal, navigation]);

  const handleLoadMore = () => {
    if (!loading && !loadingMore && hasMore) load({ reset: false });
  };

  const openChat = (item) => {
    // Pastille effacée tout de suite ; le serveur confirme à l'ouverture de la discussion
    setItems((prev) => prev.map((entry) => (
      entry.conversation_id === item.conversation_id ? { ...entry, unread_count: 0, unread_calls: 0 } : entry
    )));
    if (item.is_group) {
      navigation.navigate('GroupChatScreen', { conversationId: item.conversation_id, title: item.title || 'Groupe' });
    } else {
      navigation.navigate('ChatRoom', { chatId: item.conversation_id, recipientId: item.other_user_id });
    }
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
            <Text style={styles.groupAvatarText}>{displayName.slice(0, 1).toUpperCase()}</Text>
          </View>
        ) : (
          <Image
            source={{ uri: getAvatarUri(item.other_avatar_url, displayName) }}
            style={styles.avatar}
            accessibilityLabel={tFormat('Photo de profil de {name}', { name: displayName })}
          />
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
          <Text style={previewStyle} numberOfLines={1} translate={false}>{previewText}</Text>
        </View>

        {hasUnread ? (
          <View style={styles.unreadBadge}>
            <Text style={styles.unreadBadgeText} translate={false}>{badgeCount > 99 ? '99+' : badgeCount}</Text>
          </View>
        ) : null}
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
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.searchWrap}>
        <TextInput
          value={searchTerm}
          onChangeText={setSearchTerm}
          placeholder="Rechercher un mot, une personne, un groupe"
          placeholderTextColor="#7b7b89"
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
          ListFooterComponent={loadingMore ? <ActivityIndicator color="#a613c4" style={styles.listFooter} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {searching ? 'Aucun résultat pour cette recherche. 🔍' : EMPTY_TEXT[activeFilter]}
              </Text>
              {showCreateCta ? (
                <TouchableOpacity style={styles.emptyButton} onPress={goCreateGroup}>
                  <Text style={styles.emptyButtonText}>Créer un groupe</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      )}

      <TouchableOpacity
        style={[styles.fab, { bottom: 72 + insets.bottom }]}
        onPress={goCreateGroup}
        accessibilityLabel="Créer un nouveau groupe"
      >
        <Text style={styles.fabText}>👥  Nouveau groupe</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1, borderColor: 'rgba(255, 255, 255, 0.05)' },
  backButton: { padding: 4 },
  headerSpacer: { width: 28 },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#fff', letterSpacing: 0.5 },
  centerLoading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  skeletonChatRow: { width: '92%', height: 88, borderRadius: 18, backgroundColor: '#141418', marginBottom: 16 },
  skeletonRowMargin: { marginTop: 12 },
  searchWrap: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, justifyContent: 'center' },
  searchInput: {
    backgroundColor: '#141418',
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
  clearButtonText: { color: '#9a9aa8', fontSize: 14, fontWeight: '700' },
  filterWrap: { paddingBottom: 6 },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 4 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#141418',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  filterChipActive: { backgroundColor: '#a613c4', borderColor: '#a613c4' },
  filterLabel: { color: '#d4d4dc', fontSize: 12, fontWeight: '600' },
  filterLabelActive: { color: '#ffffff' },
  chipBadge: { marginLeft: 6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: '#a613c4', alignItems: 'center', justifyContent: 'center' },
  chipBadgeActive: { backgroundColor: '#ffffff' },
  chipBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  chipBadgeTextActive: { color: '#a613c4' },
  chatRow: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 14, alignItems: 'center', borderBottomWidth: 1, borderColor: 'rgba(255, 255, 255, 0.02)' },
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#141418' },
  groupAvatar: { alignItems: 'center', justifyContent: 'center' },
  groupAvatarText: { color: '#a613c4', fontSize: 20, fontWeight: '800' },
  chatInfo: { flex: 1, marginLeft: 14 },
  chatHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  username: { color: '#f0f0f2', fontWeight: '700', fontSize: 15, flexShrink: 1, marginRight: 8 },
  time: { color: '#6a6a7a', fontSize: 12 },
  timeUnread: { color: '#c77be0', fontWeight: '700' },
  lastMessage: { color: '#8a8a9a', fontSize: 13 },
  myLastMessage: { color: '#c084fc' },
  missedCall: { color: '#f87171' },
  unreadMessage: { fontWeight: '700' },
  unreadBadge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: '#a613c4', alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  unreadBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  listFooter: { paddingVertical: 12 },
  emptyContainer: { flex: 1, alignItems: 'center', marginTop: 80, paddingHorizontal: 24 },
  emptyText: { color: '#6a6a7a', fontSize: 14, textAlign: 'center' },
  emptyButton: { marginTop: 16, backgroundColor: '#a613c4', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  emptyButtonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  fab: {
    position: 'absolute',
    right: 16,
    backgroundColor: '#a613c4',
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