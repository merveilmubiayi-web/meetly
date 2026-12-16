import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Image, Modal, Pressable, RefreshControl, ScrollView,
  StatusBar, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { getAvatarUri } from '../constants/assets';
import GlassIconButton from '../components/GlassIconButton';
import GlassIconBadge from '../components/GlassIconBadge';
import {
  MenuIcon, SearchIcon, HomeIcon, FriendsIcon, PlusButtonIcon,
  MessagesIcon, BellIcon, ProfileIcon, SettingsIcon, ShieldIcon,
  BookmarkIcon, CoinsIcon, VerifiedIcon, ChevronRightIcon,
  ChevronDownIcon, EyeIcon, SparklesIcon, TrashIcon, LogoutIcon,
  HeartIcon, CommentIcon, ShareIcon,
} from '../components/icons';

const C = {
  bg: '#0a0a0c', card: '#141418', line: 'rgba(255,255,255,0.07)',
  text: '#f5f5f7', muted: '#8a8a9a', accent: '#a613c4', pink: '#f72585',
};

const REACTIONS = [
  { key: 'like', emoji: '👍' }, { key: 'love', emoji: '❤️' },
  { key: 'haha', emoji: '😂' }, { key: 'wow', emoji: '😮' },
  { key: 'sad', emoji: '😢' }, { key: 'angry', emoji: '😡' },
];

function Avatar({ uri, name, size = 40, style }) {
  return <Image source={{ uri: getAvatarUri(uri, name) }} style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.card }, style]} />;
}

function MenuRow({ icon, label, onPress, danger = false }) {
  return (
    <Pressable style={styles.menuRow} onPress={onPress}>
      <GlassIconBadge icon={icon} size={36} />
      <Text style={[styles.menuLabel, danger && { color: '#ff625b' }]}>{label}</Text>
      <ChevronRightIcon size={17} color={C.muted} />
    </Pressable>
  );
}

export default function MeetlyHomeScreen({ navigation }) {
  const { user, profile, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const displayName = profile?.name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Meetly';
  const avatarUrl = profile?.avatar_url || user?.user_metadata?.avatar_url || null;

  const loadFeed = useCallback(async () => {
    const [storiesResult, postsResult] = await Promise.all([
      supabase.from('stories')
        .select('*, author:users!stories_author_id_fkey(display_name,avatar_url)')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false }).limit(50),
      supabase.from('posts')
        .select('*, author:users!posts_author_id_fkey(display_name,avatar_url), post_media(*)')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(30),
    ]);

    if (storiesResult.error) console.warn('Meetly stories:', storiesResult.error.message);
    if (postsResult.error) console.warn('Meetly feed:', postsResult.error.message);

    setStories((storiesResult.data || []).map((story) => ({
      ...story,
      authorName: story.author?.display_name || 'Membre Meetly',
      authorAvatar: story.author?.avatar_url || null,
    })));

    setPosts((postsResult.data || []).map((post) => {
      const media = [...(post.post_media || [])].sort((a, b) => (a.position || 0) - (b.position || 0))[0];
      return {
        ...post,
        caption: post.text || '',
        authorName: post.author?.display_name || 'Membre Meetly',
        authorAvatar: post.author?.avatar_url || null,
        mediaUrl: media?.url || null,
        mediaType: media?.media_type || null,
      };
    }));
  }, []);

  useEffect(() => {
    let mounted = true;
    loadFeed().finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [loadFeed]);

  const refresh = async () => {
    setRefreshing(true);
    try { await loadFeed(); } finally { setRefreshing(false); }
  };

  const openPlaceholder = (route, title) => {
    setMenuOpen(false);
    navigation.navigate(route, { title });
  };

  const submitSearch = () => {
    const query = searchQuery.trim();
    if (query) navigation.navigate('MeetlySearch', { query });
  };

  const menuSections = [
    { icon: <ProfileIcon size={18} color="#fff" />, label: 'Mon profil', route: 'MeetlyProfile' },
    { icon: <FriendsIcon size={18} color="#fff" />, label: 'Amis', route: 'MeetlyFriends' },
    { icon: <MessagesIcon size={18} color="#fff" />, label: 'Messages', route: 'MeetlyMessages' },
    { icon: <BellIcon size={18} color="#fff" />, label: 'Notifications', route: 'MeetlyNotifications' },
    { icon: <CoinsIcon size={18} color="#fff" />, label: 'Portefeuille Meetly', route: 'MeetlyWallet' },
    { icon: <VerifiedIcon size={18} color={C.accent} />, label: 'Badge de vérification', route: 'MeetlyVerification' },
    { icon: <ShieldIcon size={18} color="#fff" />, label: 'Confidentialité et sécurité', route: 'MeetlyPrivacy' },
    { icon: <BookmarkIcon size={18} color="#fff" />, label: 'Publications enregistrées', route: 'MeetlySaved' },
    { icon: <SettingsIcon size={18} color="#fff" />, label: 'Paramètres', route: 'MeetlySettings' },
    { icon: <SparklesIcon size={18} color="#fff" />, label: 'Centre d’aide', route: 'MeetlyHelp' },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View style={styles.screen}>
        <View style={styles.header}>
          <Pressable onPress={() => setMenuOpen(true)} hitSlop={12} style={styles.headerIcon}>
            <MenuIcon size={23} color="#fff" />
          </Pressable>
          <Text style={styles.logo}>MEETLY</Text>
          <Pressable onPress={() => openPlaceholder('MeetlyProfile', 'Mon profil')} style={styles.profileButton}>
            <Avatar uri={avatarUrl} name={displayName} size={36} style={styles.profileAvatar} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.feed}
          contentContainerStyle={{ paddingBottom: 18 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.accent} />}
        >
          <View style={styles.storiesSection}>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Stories</Text>
              <Text style={styles.sectionHint}>Moments de ta communauté</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storiesList}>
              <Pressable style={styles.storyItem} onPress={() => openPlaceholder('MeetlyCreateStory', 'Créer une story')}>
                <View style={styles.addStoryCircle}>
                  <Avatar uri={avatarUrl} name={displayName} size={58} />
                  <View style={styles.addStoryBadge}><PlusButtonIcon size={19} variant="outline" color="#fff" /></View>
                </View>
                <Text style={styles.storyName}>Ajouter</Text>
              </Pressable>
              {stories.map((story, index) => (
                <Pressable key={story.id} style={styles.storyItem} onPress={() => openPlaceholder('MeetlyStoryViewer', 'Story')}>
                  <View style={styles.storyRing}><Avatar uri={story.authorAvatar} name={story.authorName} size={58} /></View>
                  <Text numberOfLines={1} style={styles.storyName}>{(story.authorName || 'Membre').split(' ')[0]}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          <View style={styles.searchBar}>
            <SearchIcon size={19} color={C.muted} />
            <TextInputShim
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={submitSearch}
              placeholder="Rechercher une personne, vidéo ou hashtag..."
              placeholderTextColor={C.muted}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && <Pressable onPress={() => setSearchQuery('')}><Text style={styles.clearSearch}>×</Text></Pressable>}
          </View>

          <View style={styles.feedHeading}>
            <View>
              <Text style={styles.sectionTitle}>Fil d’actualité</Text>
              <Text style={styles.sectionHint}>Les dernières publications</Text>
            </View>
            <Pressable onPress={refresh} style={styles.refreshButton}><Text style={styles.refreshGlyph}>↻</Text></Pressable>
          </View>

          {loading ? (
            <View style={styles.loading}><ActivityIndicator color={C.accent} size="large" /></View>
          ) : posts.length === 0 ? (
            <View style={styles.emptyFeed}>
              <View style={styles.emptyIcon}><PlusButtonIcon size={28} variant="outline" color={C.accent} /></View>
              <Text style={styles.emptyTitle}>Ton fil commence ici</Text>
              <Text style={styles.emptyText}>Les publications de ta communauté apparaîtront ici.</Text>
              <Pressable style={styles.createButton} onPress={() => openPlaceholder('MeetlyCreatePost', 'Créer une publication')}>
                <Text style={styles.createButtonText}>Créer une publication</Text>
              </Pressable>
            </View>
          ) : posts.map((post) => (
            <View key={post.id} style={styles.postCard}>
              <View style={styles.postHeader}>
                <Avatar uri={post.authorAvatar} name={post.authorName} size={42} />
                <View style={styles.postAuthor}>
                  <Text style={styles.authorName}>{post.authorName}</Text>
                  <Text style={styles.postDate}>{post.created_at ? new Date(post.created_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'À l’instant'}</Text>
                </View>
                <Pressable onPress={() => openPlaceholder('MeetlyPostOptions', 'Options de publication')}><Text style={styles.more}>•••</Text></Pressable>
              </View>
              {!!post.caption && <Text style={styles.postCaption}>{post.caption}</Text>}
              {!!post.mediaUrl && <Image source={{ uri: post.mediaUrl }} resizeMode="cover" style={styles.postMedia} />}
              <View style={styles.postActions}>
                <Pressable style={styles.postAction} onPress={() => openPlaceholder('MeetlyReactions', 'Réactions')}>
                  <HeartIcon size={21} color="#fff" /><Text style={styles.actionLabel}>J’aime</Text>
                </Pressable>
                <Pressable style={styles.postAction} onPress={() => openPlaceholder('MeetlyComments', 'Commentaires')}>
                  <CommentIcon size={21} color="#fff" /><Text style={styles.actionLabel}>Commenter</Text>
                </Pressable>
                <Pressable style={styles.postAction} onPress={() => openPlaceholder('MeetlyShare', 'Partager')}>
                  <ShareIcon size={21} color="#fff" /><Text style={styles.actionLabel}>Partager</Text>
                </Pressable>
                <Pressable style={styles.postAction} onPress={() => openPlaceholder('MeetlySavePost', 'Enregistrer')}>
                  <BookmarkIcon size={20} color="#fff" />
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>

        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
          <GlassIconButton icon={<HomeIcon size={22} color="#fff" filled />} label="Accueil" active onPress={() => {}} style={styles.tabButton} />
          <GlassIconButton icon={<FriendsIcon size={22} color={C.muted} />} label="Amis" onPress={() => openPlaceholder('MeetlyFriends', 'Amis')} style={styles.tabButton} />
          <Pressable style={styles.plusTab} onPress={() => openPlaceholder('MeetlyCreatePost', 'Créer une publication')}>
            <PlusButtonIcon size={46} variant="gradient" />
          </Pressable>
          <GlassIconButton icon={<MessagesIcon size={22} color={C.muted} />} label="Message" onPress={() => openPlaceholder('MeetlyMessages', 'Messages')} style={styles.tabButton} />
          <GlassIconButton icon={<BellIcon size={22} color={C.muted} />} label="Notifs" onPress={() => openPlaceholder('MeetlyNotifications', 'Notifications')} style={styles.tabButton} />
        </View>
      </View>

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <View style={styles.drawerRoot}>
          <Pressable style={styles.drawerBackdrop} onPress={() => setMenuOpen(false)} />
          <View style={[styles.drawer, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
            <View style={styles.drawerHeader}>
              <Text style={styles.drawerLogo}>MEETLY</Text>
              <Pressable onPress={() => setMenuOpen(false)}><Text style={styles.drawerClose}>×</Text></Pressable>
            </View>
            <View style={styles.drawerProfile}>
              <Avatar uri={avatarUrl} name={displayName} size={54} style={styles.profileAvatar} />
              <View style={{ flex: 1 }}>
                <Text style={styles.drawerName}>{displayName}</Text>
                <Text style={styles.drawerEmail}>{user?.email || 'Compte Meetly'}</Text>
              </View>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.drawerList}>
              {menuSections.map((item) => (
                <MenuRow key={item.route} icon={item.icon} label={item.label} onPress={() => openPlaceholder(item.route, item.label)} />
              ))}
              <View style={styles.drawerDivider} />
              <MenuRow icon={<EyeIcon size={18} color="#fff" />} label="Économiseur de données" onPress={() => openPlaceholder('MeetlyDataSaver', 'Économiseur de données')} />
              <MenuRow icon={<TrashIcon size={18} color={C.muted} />} label="Libérer de l’espace" onPress={() => openPlaceholder('MeetlyStorage', 'Stockage')} />
              <MenuRow icon={<ShieldIcon size={18} color="#fff" />} label="Politique de confidentialité" onPress={() => openPlaceholder('MeetlyPrivacy', 'Confidentialité')} />
              <MenuRow icon={<LogoutIcon size={18} color="#ff625b" />} label="Déconnexion" danger onPress={async () => { setMenuOpen(false); await signOut(); }} />
              <Text style={styles.drawerFooter}>MEETLY · Ta communauté, en mouvement.</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function TextInputShim(props) {
  const { TextInput } = require('react-native');
  return <TextInput style={styles.searchInput} {...props} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  screen: { flex: 1, backgroundColor: C.bg },
  header: { height: 58, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: C.line },
  headerIcon: { width: 42, height: 42, justifyContent: 'center' },
  logo: { color: '#fff', fontSize: 23, fontWeight: '900', letterSpacing: 1.5 },
  profileButton: { padding: 3 },
  profileAvatar: { borderWidth: 1.5, borderColor: C.accent },
  feed: { flex: 1 },
  storiesSection: { paddingTop: 17, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: C.line },
  sectionHeading: { paddingHorizontal: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 13 },
  sectionTitle: { color: C.text, fontSize: 16, fontWeight: '800' },
  sectionHint: { color: C.muted, fontSize: 11 },
  storiesList: { paddingHorizontal: 15, gap: 15 },
  storyItem: { width: 68, alignItems: 'center' },
  addStoryCircle: { width: 68, height: 68, borderRadius: 34, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  addStoryBadge: { position: 'absolute', right: -1, bottom: -1, width: 23, height: 23, borderRadius: 12, backgroundColor: C.accent, borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  storyRing: { width: 68, height: 68, borderRadius: 34, borderWidth: 2, borderColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  storyName: { color: '#c6c6ce', fontSize: 10, marginTop: 7, maxWidth: 68, textAlign: 'center' },
  searchBar: { marginHorizontal: 15, marginTop: 15, height: 46, paddingHorizontal: 13, borderRadius: 13, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchInput: { flex: 1, color: '#fff', fontSize: 13, paddingVertical: 0 },
  clearSearch: { color: C.muted, fontSize: 24, paddingHorizontal: 3 },
  feedHeading: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  refreshButton: { width: 35, height: 35, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  refreshGlyph: { color: C.accent, fontSize: 24 },
  loading: { paddingVertical: 65, alignItems: 'center' },
  emptyFeed: { marginHorizontal: 15, padding: 25, borderRadius: 18, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, alignItems: 'center' },
  emptyIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: 'rgba(166,19,196,0.12)', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '800', marginBottom: 7 },
  emptyText: { color: C.muted, textAlign: 'center', fontSize: 12, lineHeight: 18 },
  createButton: { backgroundColor: C.accent, paddingHorizontal: 17, paddingVertical: 11, borderRadius: 12, marginTop: 16 },
  createButtonText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  postCard: { marginHorizontal: 12, marginBottom: 12, paddingTop: 13, borderRadius: 17, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  postHeader: { paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 11 },
  postAuthor: { flex: 1 },
  authorName: { color: '#f0f0f2', fontSize: 13, fontWeight: '800' },
  postDate: { color: '#777786', fontSize: 10, marginTop: 3 },
  more: { color: C.muted, fontSize: 17, paddingHorizontal: 8 },
  postCaption: { color: '#f0f0f2', fontSize: 13, lineHeight: 20, paddingHorizontal: 13, marginBottom: 11 },
  postMedia: { width: '100%', height: 300, backgroundColor: C.bg, marginBottom: 10 },
  postActions: { minHeight: 48, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: C.line },
  postAction: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 9 },
  actionLabel: { color: '#9b9ba8', fontSize: 10, fontWeight: '600' },
  bottomBar: { minHeight: 64, paddingTop: 8, paddingHorizontal: 5, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  tabButton: { width: 58, height: 48, borderWidth: 0, backgroundColor: 'transparent' },
  plusTab: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginTop: -10 },
  drawerRoot: { flex: 1, flexDirection: 'row' },
  drawerBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.65)' },
  drawer: { width: '84%', maxWidth: 340, height: '100%', backgroundColor: '#101014', paddingHorizontal: 17, borderRightWidth: 1, borderRightColor: C.line },
  drawerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 5, marginBottom: 22 },
  drawerLogo: { color: '#fff', fontSize: 22, fontWeight: '900', letterSpacing: 1.4 },
  drawerClose: { color: C.muted, fontSize: 30, paddingHorizontal: 7 },
  drawerProfile: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 5, paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: C.line },
  drawerName: { color: '#fff', fontSize: 15, fontWeight: '800' },
  drawerEmail: { color: C.muted, fontSize: 11, marginTop: 4 },
  drawerList: { paddingTop: 10, paddingBottom: 20 },
  menuRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 3 },
  menuLabel: { color: '#e8e8ed', fontSize: 12, fontWeight: '600', flex: 1 },
  drawerDivider: { height: 1, backgroundColor: C.line, marginVertical: 10 },
  drawerFooter: { color: '#696977', fontSize: 10, textAlign: 'center', paddingTop: 17 },
});
