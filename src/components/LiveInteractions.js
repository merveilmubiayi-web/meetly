import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { RoomEvent } from 'livekit-client';
import { I18nText as Text } from './I18nText';
import { supabase } from '../lib/supabase';
import { sendReport } from '../services/report';
import { MAX_TEXT, createLimiter, decodeLiveEvent, encodeLiveEvent } from '../utils/liveEvents';

const TOPIC = 'meetly.live';

function Heart({ offset, onDone }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 1800, useNativeDriver: true }).start(onDone);
  }, [onDone, progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, -180] });
  const opacity = progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] });
  return <Animated.Text style={[styles.heart, { right: offset, opacity, transform: [{ translateY }] }]}>❤️</Animated.Text>;
}

export default function LiveInteractions({ room, roomName, isHost, onEnded }) {
  const [messages, setMessages] = useState([]);
  const [hearts, setHearts] = useState([]);
  const [viewers, setViewers] = useState(0);
  const [text, setText] = useState('');
  const [notice, setNotice] = useState(null);
  const names = useRef(new Map());
  const muted = useRef(new Set());
  const pendingHearts = useRef(0);
  const nextId = useRef(0);
  const allowChat = useMemo(() => createLimiter(3, 3000), []);
  const allowHearts = useMemo(() => createLimiter(3, 1000), []);
  const allowSend = useMemo(() => createLimiter(1, 1000), []);

  const addHearts = useCallback((count) => {
    setHearts((list) => {
      const added = Array.from({ length: Math.min(count, 5) }, () => ({ id: ++nextId.current, offset: 8 + Math.random() * 40 }));
      return [...list, ...added].slice(-15);
    });
  }, []);

  const addMessage = useCallback((identity, name, body) => {
    setMessages((list) => [...list, { id: ++nextId.current, identity, name, body }].slice(-40));
  }, []);

  // Le nom vient du profil lié à l'identité signée, jamais du message reçu.
  const nameOf = useCallback(async (identity) => {
    if (!names.current.has(identity)) {
      const { data } = await supabase.from('profiles').select('name, username').eq('id', identity).maybeSingle();
      names.current.set(identity, data?.name || data?.username || 'Invité');
    }
    return names.current.get(identity);
  }, []);

  useEffect(() => {
    if (!room) return undefined;
    let endTimer = null;
    const count = () => setViewers(room.remoteParticipants.size);
    const onData = async (payload, participant, kind, topic) => {
      if (topic !== TOPIC || !participant || muted.current.has(participant.identity)) return;
      const event = decodeLiveEvent(payload);
      if (event?.type === 'hearts' && allowHearts(participant.identity)) addHearts(event.count);
      if (event?.type === 'chat' && allowChat(participant.identity)) {
        addMessage(participant.identity, await nameOf(participant.identity), event.text);
      }
    };
    const onLeft = (participant) => {
      count();
      if (isHost || !participant?.permissions?.canPublish) return;
      // Délai de grâce : l'hôte peut se reconnecter après une coupure réseau.
      clearTimeout(endTimer);
      endTimer = setTimeout(() => {
        const hostStillThere = [...room.remoteParticipants.values()].some((p) => p.permissions?.canPublish);
        if (!hostStillThere) onEnded?.();
      }, 8000);
    };
    count();
    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.ParticipantConnected, count);
    room.on(RoomEvent.ParticipantDisconnected, onLeft);
    room.on(RoomEvent.Connected, count);
    return () => {
      clearTimeout(endTimer);
      room.off(RoomEvent.DataReceived, onData);
      room.off(RoomEvent.ParticipantConnected, count);
      room.off(RoomEvent.ParticipantDisconnected, onLeft);
      room.off(RoomEvent.Connected, count);
    };
  }, [room, isHost, onEnded, addHearts, addMessage, nameOf, allowChat, allowHearts]);

  const publish = useCallback((event, reliable) => room.localParticipant
    .publishData(encodeLiveEvent(event), { reliable, topic: TOPIC }), [room]);

  // Les cœurs sont regroupés : un envoi toutes les 700 ms au plus.
  useEffect(() => {
    const timer = setInterval(() => {
      const total = pendingHearts.current;
      if (!total) return;
      pendingHearts.current = 0;
      publish({ type: 'hearts', count: Math.min(total, 10) }, false).catch(() => {});
    }, 700);
    return () => clearInterval(timer);
  }, [publish]);

  const send = useCallback(async () => {
    const body = text.trim();
    if (!body || !allowSend('me')) return;
    try {
      await publish({ type: 'chat', text: body }, true);
      addMessage('me', 'Moi', body);
      setText('');
      setNotice(null);
    } catch {
      setNotice('Message non envoyé. Réessayez.');
    }
  }, [text, allowSend, publish, addMessage]);

  const report = useCallback(async () => {
    try {
      await sendReport(`[Signalement live] salle=${roomName}`);
      setNotice('Signalement envoyé.');
    } catch {
      setNotice('Signalement non envoyé.');
    }
  }, [roomName]);

  // Appui long sur un message : masquer cette personne pour soi.
  const mute = useCallback((identity) => {
    if (identity === 'me') return;
    muted.current.add(identity);
    setMessages((list) => list.filter((m) => m.identity !== identity));
  }, []);

  return (
    <View style={styles.wrap}>
      <View style={styles.hearts} pointerEvents="none">
        {hearts.map((h) => <Heart key={h.id} offset={h.offset} onDone={() => setHearts((list) => list.filter((x) => x.id !== h.id))} />)}
      </View>
      <Text style={styles.viewers} translate={false}>👁 {viewers}</Text>
      <ScrollView style={styles.list} ref={(ref) => ref?.scrollToEnd({ animated: false })}>
        {messages.map((m) => (
          <Pressable key={m.id} onLongPress={() => mute(m.identity)}>
            <Text style={styles.message} translate={false}><Text style={styles.author} translate={false}>{m.name} </Text>{m.body}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      <View style={styles.row}>
        <TextInput style={styles.input} value={text} onChangeText={setText} onSubmitEditing={send}
          maxLength={MAX_TEXT} placeholder="Commenter…" placeholderTextColor="#8a8a94" returnKeyType="send" />
        <Pressable style={styles.button} onPress={send} accessibilityLabel="Envoyer"><Text style={styles.icon}>➤</Text></Pressable>
        <Pressable style={styles.button} onPress={() => { pendingHearts.current += 1; addHearts(1); }} accessibilityLabel="Aimer"><Text style={styles.icon}>❤️</Text></Pressable>
        {!isHost ? <Pressable style={styles.button} onPress={report} accessibilityLabel="Signaler"><Text style={styles.icon}>⚑</Text></Pressable> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 12 },
  hearts: { position: 'absolute', right: 0, bottom: 50, width: 80, height: 1 },
  heart: { position: 'absolute', bottom: 0, fontSize: 24 },
  viewers: { color: '#fff', fontWeight: '700', marginBottom: 4 },
  list: { maxHeight: 140 },
  message: { color: '#f4f4f5', paddingVertical: 3 },
  author: { color: '#c084fc', fontWeight: '700' },
  notice: { color: '#fbbf24', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  input: { flex: 1, color: '#fff', backgroundColor: '#1f1f27', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  button: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#292932', alignItems: 'center', justifyContent: 'center' },
  icon: { color: '#fff', fontSize: 17 },
});
