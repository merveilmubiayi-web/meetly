import { useEffect, useState } from 'react';
import { Image, Share, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "./I18nText";
import { getAvatarUri } from '../constants/assets';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';

export default function PostCard({ post, onComment, onOpenProfile }) {
  const localizedAlert = useI18nAlert();
  const { tText, language } = useI18n();
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [likes, setLikes] = useState(Number(post.likes_count || 0));
  const [mediaUrl, setMediaUrl] = useState(null);
  const [authorAvatarUrl, setAuthorAvatarUrl] = useState(null);
  const [authorAvatar, setAuthorAvatar] = useState(null);

  useEffect(() => {
    let active = true;
    const loadPostState = async () => {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData.user?.id;
      const [reactionResult, bookmarkResult, countResult, mediaResult] = await Promise.all([
        userId
          ? supabase.from('post_reactions').select('post_id').eq('post_id', post.id).eq('user_id', userId).eq('type', 'LIKE').maybeSingle()
          : Promise.resolve({ data: null }),
        userId
          ? supabase.from('post_bookmarks').select('post_id').eq('post_id', post.id).eq('user_id', userId).maybeSingle()
          : Promise.resolve({ data: null }),
        supabase.from('post_reactions').select('post_id', { count: 'exact', head: true }).eq('post_id', post.id).eq('type', 'LIKE'),
        supabase.from('post_media').select('url, media_type, position').eq('post_id', post.id).order('position', { ascending: true }).limit(1),
      ]);
      if (!active) return;
      setLiked(Boolean(reactionResult.data));
      setSaved(Boolean(bookmarkResult.data));
      if (typeof countResult.count === 'number') setLikes(countResult.count);

      const avatarReference = post.author_avatar || post.profile?.avatar_url || null;
      if (typeof avatarReference === 'string' && avatarReference.startsWith('tigris://')) {
        try {
          const signedAvatar = await getPrivateMediaDownloadUrl(avatarReference.slice('tigris://'.length));
          if (active) setAuthorAvatar(signedAvatar);
        } catch (error) {
          console.warn('Post author avatar is not authorized for this viewer:', error?.message || error);
        }
      } else if (avatarReference) {
        setAuthorAvatar(avatarReference);
      }

      const storedUrl = mediaResult.data?.[0]?.url || post.media_url || null;
      const avatarReference = post.author_avatar || post.profile?.avatar_url || null;
      try {
        const [resolvedMedia, resolvedAvatar] = await Promise.all([
          storedUrl ? resolveMediaReference(storedUrl) : Promise.resolve(null),
          avatarReference ? resolveMediaReference(avatarReference) : Promise.resolve(null),
        ]);
        if (active) {
          setMediaUrl(resolvedMedia);
          setAuthorAvatarUrl(resolvedAvatar);
        }
      } catch (error) {
        console.warn('Post media could not be resolved for this viewer:', error?.message || error);
      }
    };
    loadPostState().catch((error) => console.warn('Post state could not be loaded:', error?.message || error));
    return () => { active = false; };
  }, [post.id, post.media_url, post.author_avatar, post.profile?.avatar_url]);

  const requireUser = async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      localizedAlert('Connexion requise', 'Connecte-toi pour interagir avec cette publication.');
      return null;
    }
    return data.user;
  };

  const toggleLike = async () => {
    const user = await requireUser();
    if (!user) return;
    if (liked) {
      const { error } = await supabase.from('post_reactions')
        .delete().eq('post_id', post.id).eq('user_id', user.id).eq('type', 'LIKE');
      if (error) {
        localizedAlert('Erreur', error.message);
        return;
      }
      setLiked(false);
      setLikes((value) => Math.max(0, value - 1));
    } else {
      const { error } = await supabase.from('post_reactions')
        .insert({ post_id: post.id, user_id: user.id, type: 'LIKE' });
      if (error && error.code !== '23505') {
        localizedAlert('Erreur', error.message);
        return;
      }
      if (!error) {
        setLiked(true);
        setLikes((value) => value + 1);
      }
    }
  };

  const toggleSaved = async () => {
    const user = await requireUser();
    if (!user) return;
    if (saved) {
      const { error } = await supabase.from('post_bookmarks').delete().eq('post_id', post.id).eq('user_id', user.id);
      if (error) return localizedAlert('Erreur', error.message);
      setSaved(false);
    } else {
      const { error } = await supabase.from('post_bookmarks').insert({ post_id: post.id, user_id: user.id });
      if (error && error.code !== '23505') return localizedAlert('Erreur', error.message);
      setSaved(true);
    }
  };

  const postText = post.text || post.caption || '';
  const authorName = post.author_name || post.profile?.name || tText('Utilisateur');

  return (
    <View style={styles.card}>
      <TouchableOpacity style={styles.authorRow} onPress={() => onOpenProfile?.(post.author_id)}>
        <Image source={{ uri: authorAvatar || getAvatarUri(authorAvatarUrl, authorName) }} style={styles.avatar} />
        <View>
          <Text translate={false} style={styles.author}>{authorName}</Text>
          <Text style={styles.date} translate={false}>{new Date(post.created_at).toLocaleDateString(language)}</Text>
        </View>
      </TouchableOpacity>
      {postText ? <Text translate={false} style={styles.caption}>{postText}</Text> : null}
      {mediaUrl ? <Image source={{ uri: mediaUrl }} style={styles.media} resizeMode="cover" /> : null}
      <View style={styles.actions}>
        <TouchableOpacity onPress={toggleLike}><Text style={[styles.action, liked && styles.liked]}>{liked ? '♥' : '♡'} {likes}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => onComment?.(post)}><Text style={styles.action}>💬 Commenter</Text></TouchableOpacity>
        <TouchableOpacity onPress={toggleSaved}><Text style={[styles.action, saved && styles.saved]}>{saved ? '🔖' : '☆'}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => Share.share({ message: postText || tText('Publication Meetly') })}><Text style={styles.action}>↗</Text></TouchableOpacity>
      </View>
      <View style={styles.reactions}><Text>🔥</Text><Text>👏</Text><Text>😂</Text></View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#141418', marginHorizontal: 12, marginBottom: 12, borderRadius: 14, padding: 14 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#252530' },
  author: { color: '#fff', fontWeight: '700' },
  date: { color: '#8a8a9a', fontSize: 11, marginTop: 2 },
  caption: { color: '#f0f0f2', marginVertical: 12, lineHeight: 20 },
  media: { width: '100%', height: 220, borderRadius: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  action: { color: '#d8d8df', fontSize: 14 },
  liked: { color: '#e53952' },
  saved: { color: '#f2c14e' },
  reactions: { flexDirection: 'row', gap: 14, marginTop: 10 },
});
