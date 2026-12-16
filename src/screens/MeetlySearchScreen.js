import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { BackIcon, SearchIcon } from '../components/icons';

export default function MeetlySearchScreen({ navigation, route }) {
  const [query, setQuery] = useState(route?.params?.query || '');
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('top');
  useEffect(() => {
    let active = true;
    supabase.from('posts')
      .select('id,text,created_at,author:users!posts_author_id_fkey(display_name,avatar_url),post_media(url,media_type,position)')
      .is('deleted_at', null).order('created_at', { ascending: false }).limit(100)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.warn('Meetly hashtag search:', error.message);
        setPosts((data || []).map((post) => {
          const media = [...(post.post_media || [])].sort((a, b) => (a.position || 0) - (b.position || 0))[0];
          return { ...post, caption: post.text || '', authorName: post.author?.display_name || 'Membre Meetly', mediaUrl: media?.url || null };
        }));
        setLoading(false);
      });
    return () => { active = false; };
  }, []);
  const normalized = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!normalized) return { posts: [], hashtags: [] };
    const cleanTag = normalized.replace(/^#/, '');
    const matchingPosts = posts.filter((post) => {
      const text = post.caption.toLowerCase();
      const author = post.authorName.toLowerCase();
      const tags = text.match(/#[\p{L}\p{N}_]+/gu) || [];
      return text.includes(normalized) || author.includes(normalized) || tags.some((tag) => tag.toLowerCase().includes(cleanTag));
    });
    const hashtags = [...new Set(posts.flatMap((post) => (post.caption.match(/#[\p{L}\p{N}_]+/gu) || []).filter((tag) => tag.toLowerCase().includes(cleanTag))))];
    return { posts: matchingPosts, hashtags };
  }, [normalized, posts]);
  const visiblePosts = filter === 'hashtag' ? results.posts.filter((post) => (post.caption.match(/#[\p{L}\p{N}_]+/gu) || []).some((tag) => tag.toLowerCase().includes(normalized.replace(/^#/, '')))) : results.posts;
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} style={styles.back}><BackIcon size={22} color="#fff" /></Pressable>
        <Text style={styles.title}>Recherche</Text><View style={{ width: 40 }} />
      </View>
      <View style={styles.searchBar}>
        <SearchIcon size={18} color="#8a8a9a" />
        <TextInput value={query} onChangeText={setQuery} placeholder="Rechercher une personne, vidéo ou hashtag..." placeholderTextColor="#8a8a9a" style={styles.input} returnKeyType="search" />
      </View>
      <View style={styles.filters}>
        {[{ key: 'top', label: 'Tout' }, { key: 'hashtag', label: 'Hashtags' }].map((item) => (
          <Pressable key={item.key} onPress={() => setFilter(item.key)} style={[styles.chip, filter === item.key && styles.chipActive]}>
            <Text style={[styles.chipText, filter === item.key && styles.chipTextActive]}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
      {loading ? <View style={styles.loading}><ActivityIndicator color="#a613c4" /></View> : (
        <FlatList
          data={visiblePosts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={results.hashtags.length ? (
            <View style={styles.tags}>
              <Text style={styles.subheading}>Hashtags</Text>
              <View style={styles.tagWrap}>{results.hashtags.map((tag) => (
                <Pressable key={tag} onPress={() => { setQuery(tag); setFilter('hashtag'); }} style={styles.tag}><Text style={styles.tagText}>{tag}</Text></Pressable>
              ))}</View>
            </View>
          ) : null}
          renderItem={({ item }) => (
            <View style={styles.post}>
              <Text style={styles.author}>{item.authorName}</Text>
              <Text style={styles.caption}>{item.caption}</Text>
              {item.mediaUrl ? <Image source={{ uri: item.mediaUrl }} style={styles.media} resizeMode="cover" /> : null}
            </View>
          )}
          ListEmptyComponent={<Text style={styles.empty}>{normalized ? 'Aucun résultat pour cette recherche.' : 'Recherche des personnes, publications et hashtags.'}</Text>}
        />
      )}
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.07)' },
  back: { width: 40, height: 40, justifyContent: 'center' },
  title: { color: '#fff', fontSize: 17, fontWeight: '800' },
  searchBar: { margin: 15, height: 45, borderRadius: 12, backgroundColor: '#141418', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 9 },
  input: { flex: 1, color: '#fff', fontSize: 13 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 15, paddingBottom: 10 },
  chip: { borderRadius: 30, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#141418' },
  chipActive: { backgroundColor: '#a613c4' },
  chipText: { color: '#aaa', fontSize: 11, fontWeight: '700' },
  chipTextActive: { color: '#fff' },
  list: { paddingHorizontal: 14, paddingBottom: 25 },
  tags: { marginBottom: 12 },
  subheading: { color: '#fff', fontWeight: '800', marginBottom: 9 },
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: { borderRadius: 20, backgroundColor: '#28122f', paddingHorizontal: 12, paddingVertical: 8 },
  tagText: { color: '#e6b5f1', fontWeight: '700', fontSize: 12 },
  post: { backgroundColor: '#141418', borderRadius: 14, padding: 13, marginBottom: 10 },
  author: { color: '#d8a3e4', fontSize: 11, fontWeight: '700', marginBottom: 7 },
  caption: { color: '#f0f0f2', fontSize: 13, lineHeight: 19 },
  media: { width: '100%', height: 220, borderRadius: 10, marginTop: 10 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { color: '#8a8a9a', textAlign: 'center', paddingVertical: 45, fontSize: 12 },
});
