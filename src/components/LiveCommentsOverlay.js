import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import TranslatedContent from './TranslatedContent';
import { supabase } from '../lib/supabase';

export default function LiveCommentsOverlay({ callSessionId }) {
  const [userId, setUserId] = useState(null);
  const [comments, setComments] = useState([]);
  const [draft, setDraft] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);

  const loadComments = useCallback(async () => {
    if (!callSessionId) return;
    const { data, error } = await supabase
      .from('live_comments')
      .select('id, author_id, body, created_at')
      .eq('call_session_id', callSessionId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) {
      console.warn('Live comments unavailable:', error.message);
      return;
    }
    setComments((data || []).reverse());
  }, [callSessionId]);

  useEffect(() => {
    if (!callSessionId) return undefined;
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) setUserId(data.user?.id || null);
    });
    loadComments();
    const channel = supabase
      .channel('live-comments-' + callSessionId)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'live_comments',
        filter: 'call_session_id=eq.' + callSessionId,
      }, loadComments)
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [callSessionId, loadComments]);

  const send = async () => {
    const body = draft.trim();
    if (!body || !callSessionId || !userId || sending) return;
    setSending(true);
    try {
      const { error } = await supabase.from('live_comments').insert({
        call_session_id: callSessionId,
        author_id: userId,
        body,
      });
      if (error) throw error;
      setDraft('');
      setSendError(null);
      setExpanded(true);
      await loadComments();
    } catch (error) {
      console.warn('Live comment could not be sent:', error?.message || error);
      setSendError(/rate limit/i.test(error?.message || '')
        ? 'Vous envoyez trop de commentaires. Réessayez dans quelques secondes.'
        : 'Impossible d’envoyer le commentaire. Réessayez.');
    } finally {
      setSending(false);
    }
  };

  if (!callSessionId) return null;
  return (
    <View pointerEvents="box-none" style={styles.anchor}>
      {expanded ? (
        <View style={styles.panel}>
          <View style={styles.header}>
            <View style={styles.headingRow}><Text style={styles.heading}>Commentaires</Text><Text style={styles.count}>({comments.length})</Text></View>
            <TouchableOpacity onPress={() => setExpanded(false)} accessibilityLabel="Réduire les commentaires">
              <Text style={styles.close}>⌄</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
            {comments.map((comment) => (
              <View key={comment.id} style={styles.comment}>
                <Text style={styles.author}>{comment.author_id === userId ? 'Moi' : 'Membre'}</Text>
                <TranslatedContent text={comment.body} contentType="live_comment" contentId={comment.id} textStyle={styles.body} />
              </View>
            ))}
            {!comments.length ? <Text style={styles.empty}>Soyez le premier à commenter.</Text> : null}
          </ScrollView>
          {sendError ? <Text style={styles.error}>{sendError}</Text> : null}
          <View style={styles.composer}>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={(value) => { setDraft(value); setSendError(null); }}
              placeholder="Écrire un commentaire…"
              maxLength={500}
              editable={!sending}
              returnKeyType="send"
              onSubmitEditing={send}
            />
            <TouchableOpacity style={[styles.send, (!draft.trim() || sending) && styles.disabled]} disabled={!draft.trim() || sending} onPress={send}>
              <Text style={styles.sendText}>{sending ? '…' : 'Envoyer'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={styles.collapsed} onPress={() => setExpanded(true)}>
          <Text style={styles.collapsedText}>Commentaires · {comments.length}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', left: 12, right: 12, bottom: 112, zIndex: 100, alignItems: 'flex-start' },
  panel: { width: '100%', maxWidth: 440, maxHeight: 230, borderRadius: 16, padding: 10, backgroundColor: 'rgba(10,12,22,0.88)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  count: { color: '#cbd5e1', fontSize: 12 },
  heading: { color: '#fff', fontWeight: '800', fontSize: 13 },
  close: { color: '#fff', fontSize: 22, paddingHorizontal: 8 },
  list: { maxHeight: 145 },
  listContent: { gap: 8, paddingBottom: 6 },
  comment: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  author: { color: '#c4b5fd', fontSize: 11, fontWeight: '800', minWidth: 42 },
  body: { color: '#fff', fontSize: 12, lineHeight: 17, flex: 1 },
  empty: { color: '#cbd5e1', fontSize: 12, paddingVertical: 10 },
  error: { color: '#fca5a5', fontSize: 11, paddingTop: 4 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8 },
  input: { flex: 1, minHeight: 38, maxHeight: 60, color: '#fff', borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 12, paddingVertical: 8, outlineStyle: 'none' },
  send: { backgroundColor: '#7c5cf6', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 },
  sendText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  collapsed: { backgroundColor: 'rgba(10,12,22,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  collapsedText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});
