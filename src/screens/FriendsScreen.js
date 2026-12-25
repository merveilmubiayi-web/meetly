import { usePresence } from '../utils/presenceManager';
import { MessagesIcon } from '../components/icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, StatusBar, StyleSheet, View, ScrollView, Platform } from 'react-native';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { useI18n } from '../i18n/I18nContext';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { SafeAreaView } from 'react-native-safe-area-context';
import SkeletonLoader from '../components/SkeletonLoader';
import { getAvatarUri } from '../constants/assets';
import { supabase } from '../lib/supabase';
import { messagingApi } from '../services/messagingApi';
import { useSafeBottomPadding } from '../utils/safeAreaHelpers';
import { BackIcon } from '../components/icons';
import { uniqueChannelName } from '../utils/realtime';
import { resolveMediaReference } from '../services/privateMedia';

const PAGE_SIZE = 20;

const TABS = [
  { key: 'friends', label: 'Amis' },
  { key: 'requests', label: 'Demandes' },
  { key: 'suggestions', label: 'Suggestions' },
  { key: 'followers', label: 'Abonnés' },
  { key: 'following', label: 'Abonnements' },
];

const gradient = 'linear-gradient(90deg, #6d5cf6, #a855f7)';
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

function PresenceLine({ userId }) {
  const { online } = usePresence(userId);
  return <Text style={[styles.bio, online && styles.online]}>{online ? 'En ligne' : 'Hors ligne'}</Text>;
}

const EMPTY_TEXT = {
  friends: "Pas encore d'amis. Suivez des membres : quand ils vous suivent en retour, vous devenez amis.",
  followers: "Personne ne vous suit pour l'instant.",
  following: "Vous ne suivez encore personne.",
  requests: "Aucune demande d’abonnement en attente.",
  suggestions: 'Aucun membre à suggérer pour le moment.',
};

// The database is the source of truth: both follow rows must be ACCEPTED.
const withFriendFlag = (item) => ({ ...item, is_friend: item.is_friend === true });

export default function FriendsScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const { tText, tFormat } = useI18n();
  const [tab, setTab] = useState('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [counts, setCounts] = useState({ friends: 0, followers: 0, following: 0, requests: 0 });
  const [currentUserId, setCurrentUserId] = useState(null);
  const [busyIds, setBusyIds] = useState({});
  const [chatBusyId, setChatBusyId] = useState(null);

  const requestIdRef = useRef(0);
  const itemsRef = useRef([]);
  const tabRef = useRef('friends');
  const searchRef = useRef('');
  const lastLocalActionRef = useRef(0);

  useEffect(() => { itemsRef.current = items; }, [items]);

  const setBusy = (id, value) => setBusyIds((prev) => {
    const next = { ...prev };
    if (value) next[id] = true; else delete next[id];
    return next;
  });

  const patchItem = (id, patch) => setItems((prev) => prev.map((item) => (item.id === id ? withFriendFlag({ ...item, ...patch }) : item)));
  const removeItem = (id) => setItems((prev) => prev.filter((item) => item.id !== id));

  const loadCounts = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_my_social_counts');
    if (!error && data?.[0]) {
      setCounts({
        friends: data[0].friends || 0,
        followers: data[0].followers || 0,
        following: data[0].following || 0,
        requests: data[0].requests || 0,
      });
    }
  }, []);

  const load = useCallback(async ({ reset = true, silent = false } = {}) => {
    const requestId = ++requestIdRef.current;
    if (reset && !silent) setLoading(true);
    if (!reset) setLoadingMore(true);

    try {
      const { data, error } = await supabase.rpc('get_social_list', {
        p_tab: tabRef.current,
        p_search: searchRef.current.trim() || null,
        p_limit: PAGE_SIZE,
        p_offset: reset ? 0 : itemsRef.current.length,
      });
      if (requestId !== requestIdRef.current) return;
      if (error) throw error;
      const page = await Promise.all((data || []).map(async (item) => ({
        ...item,
        avatar_url: await resolveMediaReference(item.avatar_url || null).catch(() => null),
      })));
      if (requestId !== requestIdRef.current) return;
      setItems((prev) => (reset
        ? page
        : [...prev, ...page.filter((entry) => !prev.some((existing) => existing.id === entry.id))]));
      setHasMore(page.length === PAGE_SIZE);
    } catch (error) {
      if (requestId === requestIdRef.current) console.error('Erreur liste sociale :', error);
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  // Changement d'onglet ou de recherche (recherche avec un léger délai)
  useEffect(() => {
    tabRef.current = tab;
    searchRef.current = searchQuery;
    const timer = setTimeout(() => load({ reset: true }), searchQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [tab, searchQuery, load]);

  // Utilisateur courant, compteurs et temps réel sur MES abonnements / abonnés uniquement
  useEffect(() => {
    let channel = null;
    let timer = null;
    let active = true;

    supabase.auth.getUser().then(({ data }) => {
      const uid = data?.user?.id;
      if (!uid || !active) return;
      setCurrentUserId(uid);
      loadCounts();

      const refresh = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          loadCounts();
          // Évite de recharger la liste juste après une action locale (déjà à jour)
          if (Date.now() - lastLocalActionRef.current > 1500) load({ reset: true, silent: true });
        }, 400);
      };

      channel = supabase
        .channel(uniqueChannelName(`friends-graph-${uid}`))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `following_id=eq.${uid}` }, refresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `follower_id=eq.${uid}` }, refresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `following_id=eq.${uid}` }, refresh)
        .subscribe();
    });

    const unsubscribeFocus = navigation.addListener('focus', () => {
      loadCounts();
      load({ reset: true, silent: true });
    });

    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribeFocus();
      if (channel) supabase.removeChannel(channel);
    };
  }, [loadCounts, load, navigation]);

  const handleLoadMore = () => {
    if (!loading && !loadingMore && hasMore) load({ reset: false });
  };

  const applyFollow = async (item, shouldFollow) => {
    if (!currentUserId || busyIds[item.id]) return;
    lastLocalActionRef.current = Date.now();
    setBusy(item.id, true);
    patchItem(item.id, { i_follow: shouldFollow });

    try {
      let result;
      let createdRequest = false;
      if (shouldFollow) {
        const { data: existingFollow, error: existingError } = await supabase
          .from('follows')
          .select('status')
          .eq('follower_id', currentUserId)
          .eq('following_id', item.id)
          .maybeSingle();
        if (existingError) throw existingError;
        if (!existingFollow) {
          result = await supabase.from('follows').upsert(
            { follower_id: currentUserId, following_id: item.id, status: 'PENDING' },
            { onConflict: 'follower_id,following_id', ignoreDuplicates: true }
          ).select('follower_id').maybeSingle();
          if (result.error) throw result.error;
          createdRequest = Boolean(result.data);
        }
      } else {
        result = await supabase.from('follows')
          .delete().eq('follower_id', currentUserId).eq('following_id', item.id);
        if (result.error) throw result.error;
      }
      if (shouldFollow && createdRequest) {
        const { error: notificationError } = await supabase.from('notifications').insert({
          recipient_id: item.id,
          sender_id: currentUserId,
          type: 'follow_request',
          message: 'vous a envoyé une demande de suivi.',
        });
        if (notificationError) console.warn('Follow request saved, notification failed:', notificationError.message);
      }

      if (!shouldFollow && (tabRef.current === 'following' || tabRef.current === 'friends')) removeItem(item.id);
      loadCounts();
    } catch (error) {
      console.error('Erreur follow :', error);
      patchItem(item.id, { i_follow: !shouldFollow });
      localizedAlert('Erreur', 'Impossible de mettre à jour le suivi.');
    } finally {
      setBusy(item.id, false);
    }
  };

  const askUnfollow = (item) => {
    localizedAlert(
      'Ne plus suivre ?',
      tFormat('Voulez-vous ne plus suivre {name} ?', { name: item.name || item.username }),
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Ne plus suivre', style: 'destructive', onPress: () => applyFollow(item, false) },
      ],
    );
  };

  const acceptFollowRequest = async (item) => {
    if (!currentUserId || busyIds[item.id]) return;
    setBusy(item.id, true);
    try {
      const { data: accepted, error } = await supabase.rpc('accept_follow_request', {
        p_requester_id: item.id,
      });
      if (error) throw error;
      if (!accepted?.accepted || !accepted?.is_friend) throw new Error('La demande n’a pas été confirmée.');
      await supabase.from('notifications').insert({
        recipient_id: item.id,
        sender_id: currentUserId,
        type: 'follow_accepted',
        message: 'a accepté votre demande de suivi.',
      });
      removeItem(item.id);
      loadCounts();
    } catch (error) {
      console.error('Accept follow request failed:', error);
      localizedAlert('Erreur', 'Impossible d’accepter cette demande.');
    } finally {
      setBusy(item.id, false);
    }
  };

  const handleFollowPress = (item) => {
    if (tabRef.current === 'requests') {
      acceptFollowRequest(item);
    } else if (item.i_follow) {
      askUnfollow(item);
    } else {
      applyFollow(item, true);
    }
  };

  const removeFollower = async (item) => {
    lastLocalActionRef.current = Date.now();
    try {
      const { error } = await supabase.rpc('remove_follower', { p_user: item.id });
      if (error) throw error;
      if (tabRef.current === 'followers' || tabRef.current === 'friends') removeItem(item.id);
      else patchItem(item.id, { follows_me: false });
      loadCounts();
    } catch (error) {
      console.error('Erreur retrait abonné :', error);
      localizedAlert('Erreur', "Impossible de retirer cet abonné.");
    }
  };

  const blockUser = async (item) => {
    if (!currentUserId) return;
    lastLocalActionRef.current = Date.now();
    try {
      const { error } = await supabase.from('blocked_users').insert({ blocker_id: currentUserId, blocked_id: item.id });
      if (error && error.code !== '23505') throw error;
      await Promise.all([
        supabase.from('follows').delete().eq('follower_id', currentUserId).eq('following_id', item.id),
        supabase.from('follows').delete().eq('follower_id', item.id).eq('following_id', currentUserId),
      ]);
      removeItem(item.id);
      loadCounts();
    } catch (error) {
      console.error('Erreur blocage :', error);
      localizedAlert('Erreur', 'Impossible de bloquer cet utilisateur.');
    }
  };

  const openMenu = (item) => {
    const buttons = [];
    if (item.follows_me) {
      buttons.push({ text: 'Retirer des abonnés', style: 'destructive', onPress: () => removeFollower(item) });
    }
    buttons.push({
      text: 'Bloquer',
      style: 'destructive',
      onPress: () => localizedAlert(
        'Bloquer cet utilisateur ?',
        tFormat('{name} ne pourra plus voir votre contenu ni vous écrire. Vos abonnements respectifs seront supprimés.', { name: item.name || item.username }),
        [
          { text: 'Annuler', style: 'cancel' },
          { text: 'Bloquer', style: 'destructive', onPress: () => blockUser(item) },
        ],
      ),
    });
    buttons.push({ text: 'Annuler', style: 'cancel' });
    localizedAlert(item.name || item.username || tText('Membre'), 'Que souhaitez-vous faire ?', buttons);
  };

  const handleStartChat = async (item) => {
    if (!currentUserId || chatBusyId) return;
    setChatBusyId(item.id);
    try {
      const conversation = await messagingApi.createDirectConversation(item.id);
      if (!conversation?.id) throw new Error('Identifiant de conversation manquant');
      navigation.push('ChatRoom', { chatId: conversation.id, recipientId: item.id });
    } catch (error) {
      console.error('Erreur initiation chat :', error);
      localizedAlert('Erreur', error.message || 'Impossible de démarrer la discussion.');
    } finally {
      setChatBusyId(null);
    }
  };

  const openProfile = (item) => navigation.navigate('ProfileScreen', { userId: item.id });

  const followLabel = (item) => {
    if (tab === 'requests') return 'Accepter';
    if (item.is_friend) return 'Amis';
    if (item.i_follow) return 'Abonné';
    if (item.follows_me) return 'Suivre en retour';
    return 'Suivre';
  };

  const subtitle = (item) => {
    if (item.mutual_count > 0) {
      return {
        text: tFormat(item.mutual_count > 1 ? '{count} amis en commun' : '{count} ami en commun', { count: item.mutual_count }),
        highlight: true,
      };
    }
    if (item.follows_me && !item.i_follow) return { text: tText('Vous suit'), highlight: true };
    return { text: item.bio || tText('Pas de bio disponible'), highlight: false };
  };

  const renderUserItem = ({ item }) => {
    const sub = subtitle(item);
    const busy = Boolean(busyIds[item.id]);
    const canMessage = item.i_follow;

    return (
      <View style={styles.userCard}>
        <View style={styles.cardTop}>
          <TouchableOpacity onPress={() => openProfile(item)}>
            <Image source={{ uri: getAvatarUri(item.avatar_url, item.name) }} style={styles.avatar} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.userInfo} onPress={() => openProfile(item)}>
            <View style={styles.nameRow}>
              <Text style={styles.displayName} numberOfLines={1} translate={false}>{item.name}</Text>
              {item.is_verified ? <Text style={styles.verifiedBadge}>⚡</Text> : null}
              {item.is_friend ? <Text style={styles.friendBadge}>Ami</Text> : null}
            </View>
            {sub.highlight
              ? <Text style={[styles.bio, styles.relationText]} numberOfLines={1} translate={false}>{sub.text}</Text>
              : <PresenceLine userId={item.id} />}
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuButton} onPress={() => openMenu(item)} accessibilityLabel="Plus d’options">
            <Text style={styles.menuButtonText} translate={false}>⋯</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.actionsGroup}>
          {canMessage ? (
            <TouchableOpacity style={styles.messageButton} onPress={() => handleStartChat(item)} disabled={chatBusyId === item.id}>
              {chatBusyId === item.id
                ? <ActivityIndicator size="small" color="#fff" />
                : <><MessagesIcon size={17} color="#ffffff" /><Text style={styles.messageButtonText}>Message</Text></>}
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.followButton, item.i_follow ? styles.followButtonActive : gradientStyle, busy && styles.buttonBusy]}
            onPress={() => handleFollowPress(item)}
            disabled={busy}
          >
            <Text style={styles.followButtonText}>{`${item.is_friend ? '✓' : '＋'} ${followLabel(item)}`}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const bottomPadding = useSafeBottomPadding(20);
  const searching = searchQuery.trim().length > 0;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0d1224" />

      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <BackIcon size={20} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Amis</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.searchHeader}>
        <TextInput
          style={styles.searchInput}
          placeholder="Rechercher un ami…"
          placeholderTextColor="#9aa0b4"
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsRow}>
          {TABS.map((entry) => {
            const active = tab === entry.key;
            const count = counts[entry.key];
            const label = entry.key === 'friends' ? `${count || 0} ${tText('Amis')}`
              : entry.key === 'suggestions' ? tText(entry.label) : `${tText(entry.label)} (${count || 0})`;
            return (
              <TouchableOpacity key={entry.key} style={[styles.tab, active && styles.tabActive, active && gradientStyle]} onPress={() => setTab(entry.key)}>
                <Text style={[styles.tabLabel, active && styles.tabTextActive]} translate={false}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.centerLoading}>
          {[...Array(4)].map((_, index) => (
            <SkeletonLoader key={index} style={[styles.skeletonFriendRow, index > 0 && styles.skeletonRowMargin]} />
          ))}
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderUserItem}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews
          style={styles.list}
          contentContainerStyle={[styles.listContainer, bottomPadding]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore ? <ActivityIndicator color="#7c5ce8" style={styles.listFooter} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {searching ? 'Aucun membre trouvé sous ce nom. 🔍' : EMPTY_TEXT[tab]}
              </Text>
              {!searching && (tab === 'friends' || tab === 'following') ? (
                <TouchableOpacity style={styles.emptyButton} onPress={() => setTab('suggestions')}>
                  <Text style={styles.emptyButtonText}>Découvrir des membres</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d1224' },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
  },
  backButton: { padding: 4 },
  headerTitle: { color: '#fff', fontWeight: '700', fontSize: 16 },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    gap: 6,
    paddingBottom: 6,
  },
  tab: {
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#171d33',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.04)',
  },
  tabActive: { backgroundColor: '#7c5ce8', borderColor: '#7c5ce8' },
  tabCount: { color: '#f0f0f2', fontWeight: '800', fontSize: 15 },
  tabLabel: { color: '#9aa0b4', fontSize: 10, marginTop: 2, fontWeight: '600' },
  tabTextActive: { color: '#fff' },
  searchHeader: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  searchInput: {
    backgroundColor: '#171d33',
    color: '#f0f0f2',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.04)',
  },
  centerLoading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { flex: 1 },
  listContainer: { paddingHorizontal: 16, paddingVertical: 10 },
  listFooter: { paddingVertical: 12 },
  skeletonFriendRow: { width: '94%', height: 90, borderRadius: 18, backgroundColor: '#171d33', marginBottom: 14 },
  skeletonRowMargin: { marginTop: 12 },
  userCard: {
    flexDirection: 'row',
    backgroundColor: '#171d33',
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.02)',
  },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#0d1224' },
  userInfo: { flex: 1, marginLeft: 14, marginRight: 8 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  displayName: { color: '#f0f0f2', fontWeight: '700', fontSize: 15, flexShrink: 1 },
  verifiedBadge: { color: '#7c5ce8', fontSize: 12, marginLeft: 4 },
  friendBadge: {
    color: '#fff',
    backgroundColor: 'rgba(124, 92, 232, 0.35)',
    fontSize: 10,
    fontWeight: '700',
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  username: { color: '#9aa0b4', fontSize: 12, marginTop: 2 },
  bio: { color: '#444e70', fontSize: 12, marginTop: 4 },
  relationText: { color: '#b7a2f5', fontWeight: '600' },
  actionsGroup: { alignItems: 'flex-end', gap: 6 },
  followButton: {
    backgroundColor: '#171d33',
    borderWidth: 1,
    borderColor: '#7c5ce8',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  followButtonActive: { backgroundColor: '#7c5ce8' },
  buttonBusy: { opacity: 0.5 },
  followButtonText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  secondaryRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  messageButton: {
    backgroundColor: '#7c5ce8',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    minWidth: 52,
    alignItems: 'center',
  },
  messageButtonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  menuButton: {
    backgroundColor: '#1b2138',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  menuButtonText: { color: '#c0c0cc', fontWeight: '800', fontSize: 16 },
  emptyContainer: { alignItems: 'center', marginTop: 60, paddingHorizontal: 24 },
  emptyText: { color: '#6f7691', fontSize: 14, textAlign: 'center' },
  emptyButton: {
    marginTop: 16,
    backgroundColor: '#7c5ce8',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  emptyButtonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});

// Habillage de la refonte : seules les propriétés listées changent.
const overrides = StyleSheet.create({
  container: { backgroundColor: '#0e101a' },
  headerTitle: { color: '#fff', fontSize: 22, fontWeight: '800', flex: 1, marginLeft: 10 },
  searchHeader: { paddingHorizontal: 16, paddingVertical: 6 },
  searchInput: { minHeight: 46, color: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#171a28', paddingHorizontal: 16, outlineStyle: 'none' },
  tabsRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10, marginHorizontal: 0, backgroundColor: 'transparent', borderWidth: 0 },
  tab: { flexGrow: 0, flexShrink: 0, flexDirection: 'row', minHeight: 38, paddingHorizontal: 16, paddingVertical: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#2a2f44' },
  tabActive: { backgroundColor: '#7c5cf6', borderColor: 'transparent' },
  tabLabel: { color: '#b8bccd', fontSize: 14, fontWeight: '600', marginTop: 0 },
  tabTextActive: { color: '#fff', fontWeight: '800' },
  userCard: { flexDirection: 'column', alignItems: 'stretch', gap: 12, padding: 14, marginBottom: 12, borderRadius: 18, borderWidth: 1, borderColor: '#262b3f', backgroundColor: '#161927' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#222a45', marginRight: 0 },
  userInfo: { flex: 1, minWidth: 0, marginRight: 0 },
  displayName: { color: '#fff', fontSize: 16, fontWeight: '800', flexShrink: 1 },
  friendBadge: { color: '#c4b5fd', backgroundColor: 'rgba(139,92,246,0.2)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, fontSize: 11, fontWeight: '700', overflow: 'hidden' },
  bio: { color: '#8f95a8', fontSize: 13, marginTop: 3 },
  online: { color: '#4ade80' },
  menuButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent', borderWidth: 0 },
  menuButtonText: { color: '#b8bccd', fontSize: 20 },
  actionsGroup: { flexDirection: 'row', gap: 10, alignItems: 'stretch' },
  messageButton: { flex: 1, flexDirection: 'row', gap: 8, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: '#2f3550', backgroundColor: 'transparent' },
  messageButtonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  followButton: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#7c5cf6', borderWidth: 1, borderColor: 'transparent' },
  followButtonActive: { backgroundColor: '#23273a', borderColor: '#2f3550' },
  followButtonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
const styles = { ...baseStyles };
Object.keys(overrides).forEach((key) => { styles[key] = StyleSheet.flatten([baseStyles[key], overrides[key]]); });
