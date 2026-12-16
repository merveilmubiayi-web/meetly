import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Image, Pressable, ScrollView, StatusBar, StyleSheet,
  Text, View, RefreshControl, Modal,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';

const C = {
  bg: '#08090D', surface: '#11131A', surface2: '#191C26',
  line: 'rgba(255,255,255,0.08)', text: '#F7F7FA',
  muted: '#9297A7', accent: '#8B5CF6', accent2: '#C084FC',
};

function Avatar({ uri, name, size = 42, ring = false }) {
  const initials = (name || 'M').trim().slice(0, 1).toUpperCase();
  return (
    <View style={[styles.avatarWrap, { width: size + (ring ? 5 : 0), height: size + (ring ? 5 : 0), borderRadius: (size + (ring ? 5 : 0)) / 2 }, ring && styles.storyRing]}>
      {uri ? <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} /> : (
        <View style={[styles.avatarFallback, { width: size, height: size, borderRadius: size / 2 }]}><Text style={styles.avatarInitial}>{initials}</Text></View>
      )}
    </View>
  );
}

function Tab({ icon, label, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={styles.tab}>
      <Text style={[styles.tabIcon, active && styles.tabIconActive]}>{icon}</Text>
      <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{label}</Text>
    </Pressable>
  );
}

export default function MidlayHomeScreen({ navigation }) {
  const { user, profile } = useAuth();
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const displayName = profile?.name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Bienvenue';
  const avatar = profile?.avatar_url || user?.user_metadata?.avatar_url || null;

  const loadHome = useCallback(async () => {
    const [storyResult, postResult] = await Promise.all([
      supabase.from('stories')
        .select('id,author_id,media_type,media_url,caption,created_at,expires_at,author:users!stories_author_id_fkey(display_name,avatar_url)')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false }).limit(30),
      supabase.from('posts')
        .select('id,author_id,text,created_at,author:users!posts_author_id_fkey(display_name,avatar_url),post_media(url,media_type,position)')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(30),
    ]);
    if (!storyResult.error) setStories(storyResult.data || []);
    else console.warn('Midlay stories:', storyResult.error.message);
    if (!postResult.error) {
      setPosts((postResult.data || []).map((post) => {
        const media = [...(post.post_media || [])].sort((a, b) => (a.position || 0) - (b.position || 0))[0];
        return { ...post, mediaUrl: media?.url || null, mediaType: media?.media_type || null };
      }));
    } else {
      console.warn('Midlay feed:', postResult.error.message);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadHome().finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadHome]);

  const refresh = async () => {
    setRefreshing(true);
    await loadHome();
    setRefreshing(false);
  };

  const openTab = (route) => navigation.navigate(route);
  const menuItems = [
    { icon: '◎', label: 'Mon profil', route: 'ProfileScreen' },
    { icon: '✉', label: 'Messages', route: 'ChatListScreen' },
    { icon: '♧', label: 'Amis', route: 'FriendsScreen' },
    { icon: '⚙', label: 'Paramètres', route: 'AccountSettingsScreen' },
    { icon: '◉', label: 'Notifications', route: 'NotificationScreen' },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View style={styles.page}>
        <View style={styles.header}>
          <Pressable onPress={() => setMenuOpen(true)} hitSlop={12} style={styles.menuButton}>
            <View style={styles.menuLine} /><View style={[styles.menuLine, { width: 17 }]} /><View style={styles.menuLine} />
          </Pressable>
          <Text style={styles.wordmark}>Midlay<Text style={styles.wordmarkDot}>.</Text></Text>
          <Pressable onPress={() => openTab('ProfileScreen')} hitSlop={10}>
            <Avatar uri={avatar} name={displayName} size={38} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.accent2} />}
        >
          <View style={styles.welcomeRow}>
            <View>
              <Text style={styles.eyebrow}>TON ESPACE SOCIAL</Text>
              <Text style={styles.greeting}>Bonjour, {displayName.split(' ')[0]} 👋</Text>
            </View>
            <Pressable style={styles.searchButton} onPress={() => navigation.navigate('SearchResults', { query: '' })}>
              <Text style={styles.searchGlyph}>⌕</Text>
            </Pressable>
          </View>

          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>Stories</Text>
            <Text style={styles.sectionHint}>Partager un moment</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storiesRow}>
            <Pressable style={styles.storyItem} onPress={() => navigation.navigate('StudioPostScreen')}>
              <View style={styles.addStoryCircle}>
                <Avatar uri={avatar} name={displayName} size={54} />
                <View style={styles.addBadge}><Text style={styles.addBadgeText}>+</Text></View>
              </View>
              <Text numberOfLines={1} style={styles.storyName}>Votre story</Text>
            </Pressable>
            {stories.map((story, index) => (
              <Pressable key={story.id} style={styles.storyItem} onPress={() => navigation.navigate('StoryViewer', { startIndex: index })}>
                <Avatar uri={story.author?.avatar_url} name={story.author?.display_name} size={54} ring />
                <Text numberOfLines={1} style={styles.storyName}>{story.author?.display_name || 'Membre'}</Text>
              </Pressable>
            ))}
            {!loading && stories.length === 0 && (
              <View style={styles.storyEmpty}><Text style={styles.storyEmptyText}>Les stories de ta communauté apparaîtront ici.</Text></View>
            )}
          </ScrollView>

          <View style={styles.feedHeader}>
            <View>
              <Text style={styles.sectionTitle}>Fil d’actualité</Text>
              <Text style={styles.sectionHint}>Les dernières nouvelles de ta communauté</Text>
            </View>
            <Pressable onPress={refresh} style={styles.filterButton}><Text style={styles.filterGlyph}>⌘</Text></Pressable>
          </View>

          {loading ? (
            <View style={styles.loadingState}><ActivityIndicator color={C.accent2} size="large" /><Text style={styles.loadingText}>Chargement du fil…</Text></View>
          ) : posts.length === 0 ? (
            <View style={styles.emptyFeed}>
              <View style={styles.emptyIcon}><Text style={styles.emptyIconText}>✦</Text></View>
              <Text style={styles.emptyTitle}>Ton fil commence ici</Text>
              <Text style={styles.emptyText}>Les publications de ta communauté apparaîtront ici. Tu peux être le premier à partager quelque chose.</Text>
              <Pressable style={styles.primaryButton} onPress={() => navigation.navigate('StudioPostScreen')}>
                <Text style={styles.primaryButtonText}>Créer une publication</Text>
              </Pressable>
            </View>
          ) : posts.map((post) => (
            <View key={post.id} style={styles.postCard}>
              <View style={styles.postTop}>
                <Avatar uri={post.author?.avatar_url} name={post.author?.display_name} size={42} />
                <View style={styles.postAuthor}>
                  <Text style={styles.authorName}>{post.author?.display_name || 'Membre Midlay'}</Text>
                  <Text style={styles.postDate}>{post.created_at ? new Date(post.created_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Récemment'}</Text>
                </View>
                <Pressable style={styles.moreButton}><Text style={styles.moreGlyph}>•••</Text></Pressable>
              </View>
              {!!post.text && <Text style={styles.postText}>{post.text}</Text>}
              {!!post.mediaUrl && <Image source={{ uri: post.mediaUrl }} resizeMode="cover" style={styles.postMedia} />}
              <View style={styles.postActions}>
                <Pressable style={styles.postAction}><Text style={styles.actionGlyph}>♡</Text><Text style={styles.actionLabel}>J’aime</Text></Pressable>
                <Pressable style={styles.postAction} onPress={() => navigation.navigate('ChatListScreen')}><Text style={styles.actionGlyph}>◯</Text><Text style={styles.actionLabel}>Commenter</Text></Pressable>
                <Pressable style={styles.postAction}><Text style={styles.actionGlyph}>↗</Text><Text style={styles.actionLabel}>Partager</Text></Pressable>
              </View>
            </View>
          ))}
          <View style={{ height: 22 }} />
        </ScrollView>

        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <Tab icon="⌂" label="Accueil" active onPress={() => {}} />
          <Tab icon="⌕" label="Découvrir" onPress={() => navigation.navigate('SearchResults', { query: '' })} />
          <Pressable style={styles.createTab} onPress={() => navigation.navigate('StudioPostScreen')}><Text style={styles.createTabText}>＋</Text></Pressable>
          <Tab icon="✉" label="Messages" onPress={() => openTab('ChatListScreen')} />
          <Tab icon="♙" label="Profil" onPress={() => openTab('ProfileScreen')} />
        </View>
      </View>

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <View style={styles.drawerRoot}>
          <Pressable style={styles.drawerBackdrop} onPress={() => setMenuOpen(false)} />
          <View style={[styles.drawer, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 18 }]}>
            <View style={styles.drawerBrandRow}>
              <Text style={styles.drawerBrand}>Midlay<Text style={styles.wordmarkDot}>.</Text></Text>
              <Pressable onPress={() => setMenuOpen(false)}><Text style={styles.closeDrawer}>×</Text></Pressable>
            </View>
            <View style={styles.drawerUser}>
              <Avatar uri={avatar} name={displayName} size={52} />
              <View style={{ flex: 1 }}><Text style={styles.drawerName}>{displayName}</Text><Text style={styles.drawerEmail}>{user?.email || 'Votre compte'}</Text></View>
            </View>
            <View style={styles.drawerDivider} />
            {menuItems.map((item) => (
              <Pressable key={item.route} style={styles.drawerItem} onPress={() => { setMenuOpen(false); openTab(item.route); }}>
                <Text style={styles.drawerItemIcon}>{item.icon}</Text><Text style={styles.drawerItemText}>{item.label}</Text><Text style={styles.drawerArrow}>›</Text>
              </Pressable>
            ))}
            <View style={styles.drawerFooter}><Text style={styles.drawerFooterText}>Midlay · Votre communauté, en mouvement.</Text></View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  page: { flex: 1, backgroundColor: C.bg },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: C.line },
  menuButton: { width: 42, height: 42, justifyContent: 'center', gap: 5 },
  menuLine: { width: 23, height: 2, borderRadius: 2, backgroundColor: C.text },
  wordmark: { color: C.text, fontSize: 25, fontWeight: '900', letterSpacing: -1.1 },
  wordmarkDot: { color: C.accent2 },
  avatarWrap: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.surface2 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#29233C' },
  avatarInitial: { color: '#E9D5FF', fontSize: 17, fontWeight: '800' },
  storyRing: { borderWidth: 2.5, borderColor: C.accent2 },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 18 },
  welcomeRow: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { color: C.accent2, fontSize: 10, letterSpacing: 1.8, fontWeight: '800', marginBottom: 7 },
  greeting: { color: C.text, fontSize: 23, fontWeight: '800', letterSpacing: -0.6 },
  searchButton: { width: 42, height: 42, borderRadius: 15, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  searchGlyph: { color: C.text, fontSize: 28, marginTop: -4 },
  sectionHeading: { paddingHorizontal: 20, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 13 },
  sectionTitle: { color: C.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  sectionHint: { color: C.muted, fontSize: 11, marginTop: 4 },
  storiesRow: { paddingHorizontal: 18, paddingBottom: 22, gap: 15, alignItems: 'flex-start' },
  storyItem: { width: 67, alignItems: 'center', gap: 7 },
  addStoryCircle: { width: 62, height: 62, borderRadius: 31, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  addBadge: { position: 'absolute', right: -1, bottom: -1, width: 22, height: 22, borderRadius: 11, backgroundColor: C.accent, borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  addBadgeText: { color: '#fff', fontSize: 17, fontWeight: '700', marginTop: -2 },
  storyName: { color: '#D7D8E0', fontSize: 10, maxWidth: 67 },
  storyEmpty: { width: 190, justifyContent: 'center', paddingTop: 12 },
  storyEmptyText: { color: C.muted, fontSize: 11, lineHeight: 16 },
  feedHeader: { paddingHorizontal: 20, paddingTop: 17, paddingBottom: 15, borderTopWidth: 1, borderTopColor: C.line, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  filterButton: { width: 36, height: 36, borderRadius: 12, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' },
  filterGlyph: { color: C.accent2, fontSize: 20 },
  loadingState: { paddingVertical: 70, alignItems: 'center', gap: 12 },
  loadingText: { color: C.muted, fontSize: 12 },
  emptyFeed: { marginHorizontal: 20, marginTop: 5, padding: 25, borderRadius: 23, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, alignItems: 'center' },
  emptyIcon: { width: 54, height: 54, borderRadius: 18, backgroundColor: '#28203A', alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyIconText: { color: C.accent2, fontSize: 26 },
  emptyTitle: { color: C.text, fontSize: 17, fontWeight: '800', marginBottom: 8 },
  emptyText: { color: C.muted, textAlign: 'center', fontSize: 12, lineHeight: 19, marginBottom: 18 },
  primaryButton: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 13, backgroundColor: C.accent },
  primaryButtonText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  postCard: { marginHorizontal: 16, marginBottom: 14, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, overflow: 'hidden', paddingTop: 15 },
  postTop: { paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 10 },
  postAuthor: { flex: 1 },
  authorName: { color: C.text, fontSize: 13, fontWeight: '800' },
  postDate: { color: C.muted, fontSize: 10, marginTop: 4 },
  moreButton: { padding: 8 },
  moreGlyph: { color: C.muted, fontSize: 16, letterSpacing: 2 },
  postText: { color: '#E5E6EC', fontSize: 13, lineHeight: 20, paddingHorizontal: 15, paddingTop: 14, paddingBottom: 12 },
  postMedia: { width: '100%', height: 300, backgroundColor: C.surface2 },
  postActions: { minHeight: 48, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: C.line, marginTop: 2 },
  postAction: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8 },
  actionGlyph: { color: C.accent2, fontSize: 19 },
  actionLabel: { color: C.muted, fontSize: 10, fontWeight: '600' },
  bottomBar: { minHeight: 68, paddingTop: 9, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: '#0D0F15', borderTopWidth: 1, borderTopColor: C.line },
  tab: { minWidth: 55, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabIcon: { color: '#74798A', fontSize: 22 },
  tabIconActive: { color: C.accent2 },
  tabLabel: { color: '#74798A', fontSize: 9, fontWeight: '600' },
  tabLabelActive: { color: C.accent2 },
  createTab: { width: 44, height: 44, borderRadius: 15, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginTop: -15, borderWidth: 4, borderColor: C.bg },
  createTabText: { color: '#fff', fontSize: 28, fontWeight: '500', marginTop: -3 },
  drawerRoot: { flex: 1, flexDirection: 'row' },
  drawerBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.62)' },
  drawer: { width: '82%', maxWidth: 330, height: '100%', backgroundColor: '#10121A', paddingHorizontal: 22, borderRightWidth: 1, borderRightColor: C.line },
  drawerBrandRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 },
  drawerBrand: { color: C.text, fontSize: 25, fontWeight: '900', letterSpacing: -1 },
  closeDrawer: { color: C.muted, fontSize: 30, paddingHorizontal: 6 },
  drawerUser: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 22 },
  drawerName: { color: C.text, fontSize: 14, fontWeight: '800' },
  drawerEmail: { color: C.muted, fontSize: 11, marginTop: 4 },
  drawerDivider: { height: 1, backgroundColor: C.line, marginBottom: 13 },
  drawerItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 15, gap: 14 },
  drawerItemIcon: { color: C.accent2, fontSize: 20, width: 24, textAlign: 'center' },
  drawerItemText: { color: '#E7E8EF', fontSize: 13, fontWeight: '600', flex: 1 },
  drawerArrow: { color: C.muted, fontSize: 22 },
  drawerFooter: { marginTop: 'auto', borderTopWidth: 1, borderTopColor: C.line, paddingTop: 18 },
  drawerFooterText: { color: C.muted, fontSize: 10, lineHeight: 16 },
});
