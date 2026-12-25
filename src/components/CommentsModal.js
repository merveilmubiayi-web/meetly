import VoiceNotePlayer from './VoiceNotePlayer';
import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "./I18nText";
import { getAvatarUri } from '../constants/assets';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';
import TranslatedContent from './TranslatedContent';

export default function CommentsModal({ visible, post, onClose }) {
  const localizedAlert = useI18nAlert();
  const { tFormat, language } = useI18n();
  const [comments, setComments] = useState([]);
  const [body, setBody] = useState('');
  const [playingId, setPlayingId] = useState(null);
  const [replyTo, setReplyTo] = useState(null);

  useEffect(() => {
    if (!visible || !post?.id) return undefined;
    let active = true;
    const load = async () => {
      const { data, error } = await supabase.from('comments').select('id, body, created_at, author_id, reply_to_id, media_type, media_url').eq('post_id', post.id).order('created_at', { ascending: true });
      if (!active || error) return;
      const authorIds = [...new Set((data || []).map((c) => c.author_id))];
      const { data: profiles } = authorIds.length
        ? await supabase.from('profiles').select('id, name, username, avatar_url').in('id', authorIds)
        : { data: [] };
      const profileMap = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
      const nextComments = await Promise.all((data || []).map(async (c) => {
        const author = profileMap[c.author_id];
        const authorAvatar = await resolveMediaReference(author?.avatar_url || null).catch(() => null);
        return {
          ...c,
          authorName: author?.name || author?.username || 'Membre',
          authorAvatar,
        };
      }));
      if (active) setComments(nextComments);
    };
    load();
    const channel = supabase.channel(uniqueChannelName(`comments-modal-${post.id}`)).on('postgres_changes', { event: '*', schema: 'public', table: 'comments', filter: `post_id=eq.${post.id}` }, load).subscribe();
    return () => { active = false; supabase.removeChannel(channel); };
  }, [visible, post?.id]);

  const submit = async () => {
    const text = body.trim();
    if (!text || !post?.id) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      localizedAlert('Connexion requise', 'Connecte-toi pour commenter.');
      return;
    }
    const authorName = replyTo?.authorName || 'utilisateur';
    const { error } = await supabase.from('comments').insert({
      post_id: post.id,
      author_id: userData.user.id,
      text: replyTo ? `@${authorName} ${text}` : text,
      body: replyTo ? `@${authorName} ${text}` : text,
      reply_to_id: replyTo?.id || null,
    });
    if (error) localizedAlert('Erreur', error.message);
    else {
      setBody('');
      setReplyTo(null);
    }
  };

  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <Pressable style={styles.backdrop} onPress={onClose}>
      <Pressable style={styles.sheet} onPress={(event) => event.stopPropagation()}>
        <View style={styles.header}><Text style={styles.title}>Commentaires</Text><TouchableOpacity onPress={onClose}><Text style={styles.close}>Fermer</Text></TouchableOpacity></View>
        <ScrollView style={styles.list}>{comments.map((comment) => {
          const isReply = Boolean(comment.reply_to_id);
          return <View key={comment.id} style={[styles.comment, isReply && styles.reply]}>
            <View style={styles.authorRow}>
              <Image source={{ uri: getAvatarUri(comment.authorAvatar, comment.authorName) }} style={styles.commentAvatar} />
              <Text translate={false} style={styles.author}>{comment.authorName}</Text>
            </View>
            {comment.media_type === 'audio' && comment.media_url ? (
              <VoiceNotePlayer
                uri={comment.media_url}
                storageKey={comment.media_url.startsWith('tigris://') ? comment.media_url.slice('tigris://'.length) : undefined}
                messageId={comment.id} currentPlayingId={playingId}
                onPlayStart={setPlayingId} onPlayStop={() => setPlayingId(null)}
              />
            ) : <TranslatedContent text={comment.text || comment.body || ''} contentType="comment" contentId={comment.id} textStyle={styles.body} />}
            <View style={styles.commentFooter}>
              <Text style={styles.date}>{new Date(comment.created_at).toLocaleString(language)}</Text>
              <TouchableOpacity onPress={() => setReplyTo({ id: comment.id, authorName: comment.authorName })}>
                <Text style={styles.replyAction}>Répondre</Text>
              </TouchableOpacity>
            </View>
          </View>;
        })}</ScrollView>
        {replyTo ? <View style={styles.replyBanner}><Text style={styles.replyBannerText}>Réponse à @{replyTo.authorName}</Text><TouchableOpacity onPress={() => setReplyTo(null)}><Text style={styles.cancelReply}>✕</Text></TouchableOpacity></View> : null}
        <View style={styles.inputRow}><TextInput style={styles.input} value={body} onChangeText={setBody} placeholder={replyTo ? tFormat('Répondre à @{name}', { name: replyTo.authorName }) : 'Écrire un commentaire...'} placeholderTextColor="#888" /><TouchableOpacity style={styles.send} onPress={submit}><Text style={styles.sendText}>Envoyer</Text></TouchableOpacity></View>
      </Pressable>
    </Pressable>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.65)' },
  sheet: { maxHeight: '80%', backgroundColor: '#111116', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { color: '#fff', fontSize: 18, fontWeight: '800' },
  close: { color: '#c56be0' },
  list: { minHeight: 160 },
  comment: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#25252e' },
  authorRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  commentAvatar: { width: 24, height: 24, borderRadius: 12, marginRight: 8, backgroundColor: '#20202a' },
  reply: { marginLeft: 22, borderLeftWidth: 2, borderLeftColor: '#a613c4', paddingLeft: 10 },
  author: { color: '#c56be0', fontWeight: '700', fontSize: 13 },
  body: { color: '#fff', marginTop: 2, marginLeft: 32 },
  date: { color: '#777783', fontSize: 11, marginTop: 4, marginLeft: 32 },
  commentFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  replyAction: { color: '#c56be0', fontSize: 11, fontWeight: '700' },
  replyBanner: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#20202a', padding: 8, borderRadius: 8, marginTop: 8 },
  replyBannerText: { color: '#c56be0', fontSize: 12 },
  cancelReply: { color: '#fff' },
  inputRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  input: { flex: 1, backgroundColor: '#20202a', color: '#fff', borderRadius: 10, paddingHorizontal: 12 },
  send: { backgroundColor: '#a613c4', borderRadius: 10, justifyContent: 'center', paddingHorizontal: 14 },
  sendText: { color: '#fff', fontWeight: '700' },
});