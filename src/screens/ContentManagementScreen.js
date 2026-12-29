import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, SafeAreaView, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { useThemeStyles } from '../constants/themeStyles';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { supabase } from '../lib/supabase';

const TITLES = { posts: 'Suppression / Modération', comments: 'Autorisations des Commentaires', likes: 'Historique des Likes' };
const PERMISSIONS = [['everyone', 'Tout le monde'], ['friends', 'Amis uniquement'], ['nobody', 'Personne']];
const excerpt = (post) => post?.text || post?.caption || 'Publication sans texte';
const day = (value) => new Date(value).toLocaleDateString();

async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Connexion requise');
  return data.session.user.id;
}

async function loadRows(mode, userId) {
  if (mode === 'posts') {
    const { data, error } = await supabase.from('posts').select('id, text, caption, created_at')
      .eq('author_id', userId).eq('is_story', false).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data.map((p) => ({ id: p.id, title: excerpt(p), date: p.created_at }));
  }
  // Les « j'aime » sont enregistrés dans deux tables selon l'écran utilisé.
  const results = await Promise.all([
    supabase.from('post_likes').select('post_id, created_at, posts(text, caption, author_name)')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
    supabase.from('post_reactions').select('post_id, created_at, posts(text, caption, author_name)')
      .eq('user_id', userId).eq('type', 'LIKE').order('created_at', { ascending: false }).limit(100),
  ]);
  const failed = results.find((r) => r.error);
  if (failed) throw failed.error;
  const byPost = new Map();
  results.flatMap((r) => r.data)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .forEach((like) => {
      if (like.posts && !byPost.has(like.post_id)) {
        byPost.set(like.post_id, { id: like.post_id, title: excerpt(like.posts), author: like.posts.author_name, date: like.created_at });
      }
    });
  return [...byPost.values()];
}

export default function ContentManagementScreen({ navigation, route }) {
  const mode = route.params?.mode || 'posts';
  const themeStyles = useThemeStyles();
  const alert = useI18nAlert();
  const [rows, setRows] = useState([]);
  const [permission, setPermission] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const userId = await currentUserId();
      if (mode === 'comments') {
        const { data, error } = await supabase.from('profiles').select('comment_permission').eq('id', userId).single();
        if (error) throw error;
        setPermission(data.comment_permission || 'everyone');
      } else {
        setRows(await loadRows(mode, userId));
      }
    } catch (error) {
      console.warn('Gestion du contenu :', error.message);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const choose = async (value) => {
    setBusy(true);
    try {
      const userId = await currentUserId();
      const { error } = await supabase.from('profiles').update({ comment_permission: value }).eq('id', userId).select('id').single();
      if (error) throw error;
      setPermission(value);
    } catch (error) {
      alert('Meetly', 'Réglage non enregistré. Réessayez.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    setBusy(true);
    const { data, error } = await supabase.from('posts').delete().eq('id', id).select('id');
    setBusy(false);
    if (error || !data?.length) { alert('Meetly', 'Suppression impossible. Réessayez.'); return; }
    setRows((list) => list.filter((row) => row.id !== id));
  };

  const confirmRemove = (id) => alert('Supprimer la publication ?', 'Cette action est définitive.', [
    { text: 'Annuler', style: 'cancel' },
    { text: 'Supprimer', style: 'destructive', onPress: () => remove(id) },
  ]);

  let body;
  if (loading) body = <ActivityIndicator style={styles.center} color="#7c5ce8" />;
  else if (failed) {
    body = <TouchableOpacity style={styles.center} onPress={load}><Text style={themeStyles.text}>Chargement impossible. Toucher pour réessayer.</Text></TouchableOpacity>;
  } else if (mode === 'comments') {
    body = (
      <View style={styles.list}>
        <Text style={[styles.help, themeStyles.secondaryText]}>Qui peut commenter vos publications ?</Text>
        {PERMISSIONS.map(([value, label]) => (
          <TouchableOpacity key={value} disabled={busy} style={[styles.card, themeStyles.card, permission === value && styles.selected]} onPress={() => choose(value)}>
            <Text style={themeStyles.text}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    );
  } else {
    body = (
      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={[styles.help, themeStyles.secondaryText]}>Aucune publication pour le moment.</Text>}
        renderItem={({ item }) => (
          <View style={[styles.card, themeStyles.card]}>
            {item.author ? <Text style={styles.author} translate={false}>{item.author}</Text> : null}
            <Text style={themeStyles.text} numberOfLines={3} translate={false}>{item.title}</Text>
            <Text style={[styles.date, themeStyles.secondaryText]} translate={false}>{day(item.date)}</Text>
            {mode === 'posts' ? (
              <TouchableOpacity disabled={busy} onPress={() => confirmRemove(item.id)}><Text style={styles.delete}>Supprimer</Text></TouchableOpacity>
            ) : null}
          </View>
        )}
      />
    );
  }

  return (
    <SafeAreaView style={[styles.screen, themeStyles.screen]}>
      <View style={[styles.header, themeStyles.header]}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityLabel="Retour"><Text style={[styles.backIcon, themeStyles.text]} translate={false}>‹</Text></TouchableOpacity>
        <Text style={[styles.title, themeStyles.text]}>{TITLES[mode]}</Text>
      </View>
      {body}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 52 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 32 },
  title: { flex: 1, fontSize: 16, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  list: { padding: 16 },
  help: { marginBottom: 12 },
  card: { borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: 'transparent' },
  selected: { borderColor: '#7c5ce8' },
  author: { color: '#a613c4', fontWeight: '700', fontSize: 12, marginBottom: 4 },
  date: { fontSize: 12, marginTop: 6 },
  delete: { color: '#ef4444', fontWeight: '700', marginTop: 10 },
});
