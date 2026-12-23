import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, Share, StyleSheet, TextInput, View } from 'react-native';
import { RoomEvent } from 'livekit-client';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { I18nText as Text } from './I18nText';
import { supabase } from '../lib/supabase';
import { backendPost } from '../services/backendApi';
import { sendReport } from '../services/report';
import { MAX_TEXT, createLimiter, decodeLiveEvent, encodeLiveEvent } from '../utils/liveEvents';

const TOPIC = 'meetly.live';
const VISIBLE_COMMENTS = 4;
const WEB_URL = 'https://meetly-lilac.vercel.app';

function Heart({ offset, onDone }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 1600, useNativeDriver: true }).start(onDone);
  }, [onDone, progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, -220] });
  const opacity = progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0.9, 0] });
  return <Animated.Text style={[styles.heart, { right: offset, opacity, transform: [{ translateY }] }]}>❤️</Animated.Text>;
}

// Couche transparente posée sur la vidéo : toucher = like, commentaires en bas, invités.
export default function LiveInteractions({ room, roomName, isHost, onEnded }) {
  const [messages, setMessages] = useState([]);
  const [hearts, setHearts] = useState([]);
  const [likes, setLikes] = useState(0);
  const [viewers, setViewers] = useState(0);
  const [requests, setRequests] = useState([]);
  const [guests, setGuests] = useState([]);
  const [onStage, setOnStage] = useState(false);
  const [asked, setAsked] = useState(false);
  const [text, setText] = useState('');
  const [notice, setNotice] = useState(null);
  const names = useRef(new Map());
  const muted = useRef(new Set());
  const hostId = useRef(null);
  const pendingHearts = useRef(0);
  const likesRef = useRef(0);
  const nextId = useRef(0);
  const allowChat = useMemo(() => createLimiter(3, 3000), []);
  const allowHearts = useMemo(() => createLimiter(3, 1000), []);
  const allowSignal = useMemo(() => createLimiter(2, 10000), []);
  const allowSend = useMemo(() => createLimiter(1, 800), []);

  useEffect(() => { likesRef.current = likes; }, [likes]);

  useEffect(() => {
    if (!roomName) return;
    supabase.from('call_sessions').select('initiated_by').eq('room_name', roomName).eq('call_type', 'live')
      .order('started_at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => { hostId.current = data?.initiated_by || null; });
  }, [roomName]);

  const addHearts = useCallback((count) => {
    setLikes((value) => value + count);
    setHearts((list) => {
      const added = Array.from({ length: Math.min(count, 4) }, () => ({ id: ++nextId.current, offset: 6 + Math.random() * 60 }));
      return [...list, ...added].slice(-18);
    });
  }, []);

  const addMessage = useCallback((identity, name, body) => {
    setMessages((list) => [...list, { id: ++nextId.current, identity, name, body }].slice(-VISIBLE_COMMENTS));
  }, []);

  // Le nom vient du profil lié à l'identité signée, jamais du message reçu.
  const nameOf = useCallback(async (identity) => {
    if (!names.current.has(identity)) {
      const { data } = await supabase.from('profiles').select('name, username').eq('id', identity).maybeSingle();
      names.current.set(identity, data?.name || data?.username || 'Invité');
    }
    return names.current.get(identity);
  }, []);

  const publish = useCallback((event, reliable, to) => room.localParticipant.publishData(
    encodeLiveEvent(event), { reliable, topic: TOPIC, ...(to ? { destinationIdentities: [to] } : {}) },
  ), [room]);

  const setGuest = useCallback(async (identity, allow) => {
    try {
      await backendPost('/calls/live-guest', { roomName, userId: identity, allow });
      setNotice(null);
      setRequests((list) => list.filter((r) => r.identity !== identity));
      const name = await nameOf(identity);
      setGuests((list) => [...list.filter((g) => g.identity !== identity), ...(allow ? [{ identity, name }] : [])]);
    } catch (e) {
      setNotice(/full/i.test(e?.message || '') ? 'La scène est complète (5 invités).' : 'Action impossible. Réessayez.');
    }
  }, [roomName, nameOf]);

  const enableStage = useCallback(async (enabled) => {
    setOnStage(enabled);
    setAsked(false);
    try {
      if (enabled && Platform.OS !== 'web') await requestRecordingPermissionsAsync();
      await room.localParticipant.setMicrophoneEnabled(enabled);
      await room.localParticipant.setCameraEnabled(enabled);
    } catch {
      setNotice('Autorisez la caméra et le micro pour monter.');
    }
  }, [room]);

  useEffect(() => {
    if (!room) return undefined;
    let endTimer = null;
    const count = () => setViewers(room.remoteParticipants.size);
    const onData = async (payload, participant, kind, topic) => {
      if (topic !== TOPIC || !participant) return;
      const id = participant.identity;
      const event = decodeLiveEvent(payload);
      if (!event) return;
      if (event.type === 'hearts' && allowHearts(id)) addHearts(event.count);
      else if (event.type === 'total' && id === hostId.current) setLikes((value) => Math.max(value, event.likes));
      else if (event.type === 'chat' && !muted.current.has(id) && allowChat(id)) addMessage(id, await nameOf(id), event.text);
      else if (event.type === 'join-request' && isHost && allowSignal(id)) {
        const name = await nameOf(id);
        setRequests((list) => [...list.filter((r) => r.identity !== id), { identity: id, name }].slice(-5));
      } else if (event.type === 'stage-leave' && isHost && allowSignal(`${id}:leave`)) setGuest(id, false);
      else if (event.type === 'join-refused' && id === hostId.current) { setAsked(false); setNotice('Demande refusée.'); }
    };
    const onPermissions = (previous, participant) => {
      if (isHost || participant?.identity !== room.localParticipant.identity) return;
      const can = Boolean(participant.permissions?.canPublish);
      if (can !== Boolean(previous?.canPublish)) enableStage(can);
    };
    const onLeft = (participant) => {
      count();
      setGuests((list) => list.filter((g) => g.identity !== participant.identity));
      setRequests((list) => list.filter((r) => r.identity !== participant.identity));
      if (isHost || participant.identity !== hostId.current) return;
      clearTimeout(endTimer);
      endTimer = setTimeout(() => {
        if (!room.remoteParticipants.has(hostId.current)) onEnded?.();
      }, 8000);
    };
    count();
    // Les personnes déjà présentes ne déclenchent pas d'événement : on relit aussi la liste.
    const poll = setInterval(count, 2000);
    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.ParticipantConnected, count);
    room.on(RoomEvent.ParticipantDisconnected, onLeft);
    room.on(RoomEvent.ParticipantPermissionsChanged, onPermissions);
    return () => {
      clearInterval(poll);
      clearTimeout(endTimer);
      room.off(RoomEvent.DataReceived, onData);
      room.off(RoomEvent.ParticipantConnected, count);
      room.off(RoomEvent.ParticipantDisconnected, onLeft);
      room.off(RoomEvent.ParticipantPermissionsChanged, onPermissions);
    };
  }, [room, isHost, onEnded, addHearts, addMessage, nameOf, setGuest, enableStage, allowChat, allowHearts, allowSignal]);

  // Cœurs regroupés (un envoi toutes les 700 ms) ; l'hôte rediffuse le total aux nouveaux venus.
  useEffect(() => {
    let ticks = 0;
    const timer = setInterval(() => {
      const total = pendingHearts.current;
      if (total) {
        pendingHearts.current = 0;
        publish({ type: 'hearts', count: Math.min(total, 50) }, false).catch(() => {});
      }
      ticks += 1;
      if (isHost && ticks % 7 === 0 && likesRef.current) publish({ type: 'total', likes: likesRef.current }, false).catch(() => {});
    }, 700);
    return () => clearInterval(timer);
  }, [publish, isHost]);

  const like = useCallback(() => { pendingHearts.current += 1; addHearts(1); }, [addHearts]);
  const removeHeart = useCallback((id) => setHearts((list) => list.filter((h) => h.id !== id)), []);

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

  const share = useCallback(async () => {
    const url = `${WEB_URL}/?live=${encodeURIComponent(roomName)}`;
    try {
      if (Platform.OS !== 'web') await Share.share({ message: `Regarde ce live sur Meetly : ${url}` });
      else if (navigator.share) await navigator.share({ title: 'Live Meetly', url });
      else { await navigator.clipboard.writeText(url); setNotice('Lien copié.'); }
    } catch { /* partage annulé */ }
  }, [roomName]);

  const askToJoin = useCallback(async () => {
    try {
      await publish({ type: 'join-request' }, true, hostId.current);
      setAsked(true);
      setNotice(null);
    } catch {
      setNotice('Demande non envoyée.');
    }
  }, [publish]);

  const leaveStage = useCallback(async () => {
    await enableStage(false);
    await publish({ type: 'stage-leave' }, true, hostId.current).catch(() => {});
  }, [enableStage, publish]);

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

  const action = (label, onPress, key) => (
    <Pressable key={key} style={styles.pill} onPress={onPress}><Text style={styles.pillText}>{label}</Text></Pressable>
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable style={StyleSheet.absoluteFill} onPress={like} accessibilityLabel="Aimer le live" />
      <View style={styles.top} pointerEvents="box-none">
        <View style={styles.topLeft} pointerEvents="box-none">
          {requests.map((r) => (
            <View key={r.identity} style={styles.request}>
              <Text style={styles.pillText} translate={false}>🙋 {r.name}</Text>
              {action('Accepter', () => setGuest(r.identity, true))}
              {action('Refuser', () => { setRequests((list) => list.filter((x) => x.identity !== r.identity)); publish({ type: 'join-refused' }, true, r.identity).catch(() => {}); })}
            </View>
          ))}
          {guests.map((g) => (
            <View key={g.identity} style={styles.request}>
              <Text style={styles.pillText} translate={false}>🎤 {g.name}</Text>
              {action('Retirer', () => setGuest(g.identity, false))}
            </View>
          ))}
        </View>
        <View style={styles.stats} pointerEvents="box-none">
          <Text style={styles.stat} translate={false}>👁 {viewers}   ❤️ {likes}</Text>
          {action('Partager', share)}
        </View>
      </View>
      <View style={styles.hearts} pointerEvents="none">
        {hearts.map((h) => <Heart key={h.id} offset={h.offset} onDone={() => removeHeart(h.id)} />)}
      </View>
      <View style={styles.bottom} pointerEvents="box-none">
        <View style={styles.comments} pointerEvents="box-none">
          {messages.map((m) => (
            <Pressable key={m.id} style={styles.bubble} onPress={like} onLongPress={() => mute(m.identity)}>
              <Text style={styles.message} translate={false} numberOfLines={2}><Text style={styles.author} translate={false}>{m.name} </Text>{m.body}</Text>
            </Pressable>
          ))}
        </View>
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        <View style={styles.row}>
          <TextInput style={styles.input} value={text} onChangeText={setText} onSubmitEditing={send}
            maxLength={MAX_TEXT} placeholder="Commenter…" placeholderTextColor="#ddd" returnKeyType="send" />
          <Pressable style={styles.button} onPress={send} accessibilityLabel="Envoyer"><Text style={styles.icon}>➤</Text></Pressable>
          {!isHost ? action(onStage ? 'Descendre' : asked ? 'En attente…' : '🙋 Monter', onStage ? leaveStage : asked ? undefined : askToJoin) : null}
          {!isHost ? <Pressable style={styles.button} onPress={report} accessibilityLabel="Signaler"><Text style={styles.icon}>⚑</Text></Pressable> : null}
        </View>
      </View>
    </View>
  );
}

const glass = 'rgba(0,0,0,0.4)';
const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', padding: 8 },
  topLeft: { flex: 1, gap: 6, alignItems: 'flex-start' },
  stats: { alignItems: 'flex-end', gap: 6 },
  stat: { color: '#fff', fontWeight: '800', backgroundColor: glass, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  request: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: glass, borderRadius: 16, padding: 6 },
  pill: { backgroundColor: 'rgba(124, 92, 232,0.85)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  hearts: { position: 'absolute', right: 0, bottom: 70, width: 100, height: 1 },
  heart: { position: 'absolute', bottom: 0, fontSize: 28 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 8 },
  comments: { alignItems: 'flex-start', gap: 4, maxWidth: '80%' },
  bubble: { backgroundColor: glass, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  message: { color: '#fff' },
  author: { color: '#b7a2f5', fontWeight: '700' },
  notice: { color: '#fbbf24', fontSize: 12, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  input: { flex: 1, minWidth: 0, color: '#fff', backgroundColor: glass, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  button: { width: 38, height: 38, borderRadius: 19, backgroundColor: glass, alignItems: 'center', justifyContent: 'center' },
  icon: { color: '#fff', fontSize: 16 },
});
