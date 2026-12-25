import { useEffect, useState } from 'react';
import { Image, SafeAreaView, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import Video from 'react-native-video';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { useThemeStyles } from '../constants/themeStyles';
import SkeletonLoader from '../components/SkeletonLoader';
import TranslatedContent from '../components/TranslatedContent';
import { useI18n } from '../i18n/I18nContext';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';

export default function SavedPostsScreen({ navigation }) {
  const { tText } = useI18n();
  const themeStyles = useThemeStyles();
  const [savedPosts, setSavedPosts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let channel = null;
    const loadSavedPosts = async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setLoading(false); return; }
      // saved_posts a une colonne user_id : cet écran n'affiche que les favoris de
      // l'utilisateur courant, donc filtrer ne change rien à ce qui s'affiche —
      // ça évite juste de recharger quand un autre utilisateur sauvegarde un post.
      if (!channel) {
        channel = supabase.channel(`saved-posts-feed-${userData.user.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'post_bookmarks', filter: `user_id=eq.${userData.user.id}` }, () => { if (active) loadSavedPosts(); }).subscribe();
      }
      const { data, error } = await supabase.from('post_bookmarks').select('post_id, posts(*, post_media(url, media_type, position))').eq('user_id', userData.user.id);
      if (!active) return;
      if (error) console.error('Erreur favoris Supabase :', error.message);
      const mapped = await Promise.all((data || []).map(async (item) => {
        const post = item.posts || {};
        const media = (post.post_media || []).sort((a, b) => a.position - b.position)[0];
        const postMedia = await resolveMediaReference(media?.url || post.media_url || null).catch(() => null);
        return {
          ...post,
          id: item.post_id,
          postAuthor: post.author_name,
          postCaption: post.text || post.caption,
          postMedia,
          postMediaType: media?.media_type || post.type || 'image',
        };
      }));
      if (active) {
        setSavedPosts(mapped);
        setLoading(false);
      }
    };
    loadSavedPosts();
    return () => { active = false; if (channel) supabase.removeChannel(channel); };
  }, []);

  return (
    <SafeAreaView style={[styles.container, themeStyles.screen]}>
      <StatusBar barStyle={themeStyles.statusBar} backgroundColor={themeStyles.theme.background} />
      <View style={[styles.header, themeStyles.header]}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={[styles.backIcon, themeStyles.text]}>◁</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, themeStyles.text]}>Enregistrements</Text>
        <View style={{ width: 24 }} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          {[...Array(3)].map((_, index) => (
            <SkeletonLoader key={index} style={[styles.skeletonSavedPost, index > 0 && styles.skeletonSavedPostSpacing]} />
          ))}
        </View>
      ) : savedPosts.length === 0 ? (
        <View style={[styles.card, themeStyles.card]}><Text style={[styles.title, themeStyles.text]}>Aucun enregistrement</Text><Text style={[styles.text, themeStyles.secondaryText]}>Sauvegarde des publications depuis le flux principal.</Text></View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {savedPosts.map((item) => (
            <View key={item.id} style={[styles.card, themeStyles.card]}>
              <Text style={styles.author}>{item.postAuthor || 'Auteur'}</Text>
              {item.postCaption ? <TranslatedContent text={item.postCaption} contentType="post" contentId={item.id} textStyle={[styles.title, themeStyles.text]} /> : <Text style={[styles.title, themeStyles.text]}>{tText('Publication sauvegardée')}</Text>}
              {item.postMedia && item.postMediaType === 'video' ? (
                <Video source={{ uri: item.postMedia }} style={styles.media} controls resizeMode="cover" paused />
              ) : item.postMedia ? (
                <Image source={{ uri: item.postMedia }} style={styles.media} accessibilityLabel={tText('Publication enregistrée')} />
              ) : null}
            </View>
          ))}
        </ScrollView>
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
  skeletonSavedPost: { width: '90%', height: 140, borderRadius: 18, backgroundColor: '#141418', marginBottom: 14 },
  skeletonSavedPostSpacing: { marginTop: 10 },
  list: { padding: 16 },
  card: { backgroundColor: '#141418', borderRadius: 14, padding: 14, marginBottom: 12 },
  author: { color: '#a613c4', fontWeight: 'bold', fontSize: 12, marginBottom: 4 },
  title: { color: '#fff', fontWeight: '500', marginBottom: 4 },
  text: { color: '#8a8a9a' },
  media: { width: '100%', height: 180, borderRadius: 12, marginTop: 8, marginBottom: 8 },
});