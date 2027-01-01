import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, Platform, Pressable, Share, StyleSheet, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoomEvent } from 'livekit-client';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { I18nText as Text } from './I18nText';
import { supabase } from '../lib/supabase';
import { backendPost } from '../services/backendApi';
import { sendReport } from '../services/report';
import { resolveMediaReference } from '../services/privateMedia';
import { getAvatarUri } from '../constants/assets';
import { sendGift } from '../services/paymentsApi';
import { categoryLabel } from './liveCategories';
import { MAX_TEXT, createLimiter, decodeLiveEvent, encodeLiveEvent } from '../utils/liveEvents';
import { sendGift } from '../services/paymentsApi';

const TOPIC = 'meetly.live';
const VISIBLE_COMMENTS = 4;
// Adresse de production du projet Vercel (sur le web, on garde l'adresse visitée).
const WEB_URL = 'https://meetly-mocha.vercel.app';

const EMOJIS = ['❤️', '❤️', '❤️', '😍', '👏', '⭐'];
const ICONS = {
  gift: 'M4 11h16v9H4z M3 7h18v4H3z M12 7v13 M12 7C9 7 7 6 8 4.5S12 5 12 7c0-2 3-4 4-2.5S15 7 12 7',
  question: 'M4 4h16v12H9l-5 4z M10 8.5a2 2 0 1 1 2.5 2c-.5.2-.5.6-.5 1 M12 14h.01',
  join: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M3 20c0-3.5 3-5 6-5s6 1.500 6 5 M18 8v6 M15 11h6',
  share: 'M14 5l7 6-7 6v-4C8 13 5 15 3 19c0-6 4-10 11-10z',
  heart: 'M12 20S3 14.500 3 8.500A4.500 4.500 0 0 1 12 6a4.500 4.500 0 0 1 9 2.500C21 14.500 12 20 12 20z',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0 M12 18v3',
  camera: 'M3 7h12v10H3z M15 10l6-3v10l-6-3',
};

function Action({ icon, label, color, fill = 'none', onPress }) {
  return (
    <Pressable style={styles.action} onPress={onPress} accessibilityLabel={label}>
      <View style={[styles.circle, color && { backgroundColor: color }]}>
        <Svg width={22} height={22} viewBox="0 0 24 24"><Path d={ICONS[icon]} stroke={fill === 'none' ? '#fff' : fill} fill={fill} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></Svg>
      </View>
      <Text style={styles.actionLabel} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Heart({ offset, emoji, onDone }) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 1600, useNativeDriver: true }).start(onDone);
  }, [onDone, progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, -220] });
  const opacity = progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0.9, 0] });
  return <Animated.Text style={[styles.heart, { right: offset, opacity, transform: [{ translateY }] }]}>{emoji}</Animated.Text>;
}

function RequestRows({ requests, guests, onGuestAction, onRefuse }) {
  return (
    <>
      {requests.map((request) => (
        <View key={request.identity} style={styles.request}>
          <Text style={styles.pillText} translate={false}>🙋 {request.name}</Text>
          <Pressable style={styles.pill} onPress={() => onGuestAction(request.identity, true)}>
            <Text style={styles.pillText}>Accepter</Text>
          </Pressable>
          <Pressable style={styles.pill} onPress={() => onRefuse(request.identity)}>
            <Text style={styles.pillText}>Refuser</Text>
          </Pressable>
        </View>
      ))}
      {guests.map((guest) => (
        <View key={guest.identity} style={styles.request}>
          <Text style={styles.pillText} translate={false}>🎤 {guest.name}</Text>
          <Pressable style={styles.pill} onPress={() => onGuestAction(guest.identity, false)}>
            <Text style={styles.pillText}>Retirer</Text>
          </Pressable>
        </View>
      ))}
    </>
  );
}

// Couche transparente posée sur la vidéo : toucher = like, commentaires en bas, invités.
export default function LiveInteractions({ room, roomName, isHost, onEnded, onClose, hostControls, commentsEnabled = true }) {
  const insets = useSafeAreaInsets();
  const [live, setLive] = useState(null);
  const [host, setHost] = useState(null);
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
  const [chatOn, setChatOn] = useState(commentsEnabled);
  const [questions, setQuestions] = useState([]);
  const [asking, setAsking] = useState(false);
  const [gifting, setGifting] = useState(false);
  const chatRef = useRef(commentsEnabled);
  const allowQuestions = useMemo(() => createLimiter(2, 30000), []);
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
  useEffect(() => { chatRef.current = chatOn; }, [chatOn]);

  // Nom et photo viennent du profil lié à l'identité signée, jamais du message reçu.
  const personOf = useCallback(async (identity) => {
    if (!names.current.has(identity)) {
      const { data } = await supabase.from('profiles').select('name, username, avatar_url').eq('id', identity).maybeSingle();
      const avatar = await resolveMediaReference(data?.avatar_url || null).catch(() => null);
      names.current.set(identity, { name: data?.name || data?.username || 'Invité', avatar });
    }
    return names.current.get(identity);
  }, []);
  const nameOf = useCallback(async (identity) => (await personOf(identity)).name, [personOf]);

  useEffect(() => {
    if (!roomName) return;
    supabase.from('call_sessions').select('initiated_by, title, category').eq('room_name', roomName).eq('call_type', 'live')
      .order('started_at', { ascending: false }).limit(1).maybeSingle()
      .then(async ({ data }) => {
        hostId.current = data?.initiated_by || null;
        setLive(data);
        if (data?.initiated_by) setHost(await personOf(data.initiated_by));
      });
  }, [roomName, personOf]);

  const addHearts = useCallback((count) => {
    setLikes((value) => value + count);
    setHearts((list) => {
      const added = Array.from({ length: Math.min(count, 4) }, () => ({ id: ++nextId.current, offset: 6 + Math.random() * 60, emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)] }));
      return [...list, ...added].slice(-18);
    });
  }, []);

  const addMessage = useCallback((identity, person, body) => {
    setMessages((list) => [...list, { id: ++nextId.current, identity, ...person, body }].slice(-VISIBLE_COMMENTS));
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

  const refuseGuest = useCallback((identity) => {
    setRequests((list) => list.filter((request) => request.identity !== identity));
    publish({ type: 'join-refused' }, true, identity).catch(() => {});
  }, [publish]);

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
      else if (event.type === 'chat' && chatRef.current && !muted.current.has(id) && allowChat(id)) addMessage(id, await personOf(id), event.text);
      else if (event.type === 'chat-setting' && id === hostId.current) { chatRef.current = event.enabled; setChatOn(event.enabled); }
      else if (event.type === 'question' && isHost && !muted.current.has(id) && allowQuestions(id)) {
        const name = await nameOf(id);
        setQuestions((list) => [...list, { id: ++nextId.current, name, body: event.text }].slice(-3));
      }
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
    const welcome = () => {
      count();
      if (isHost) publish({ type: 'chat-setting', enabled: chatRef.current }, true).catch(() => {});
    };
    // Les personnes déjà présentes ne déclenchent pas d'événement : on relit aussi la liste.
    const poll = setInterval(count, 2000);
    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.ParticipantConnected, welcome);
    room.on(RoomEvent.ParticipantDisconnected, onLeft);
    room.on(RoomEvent.ParticipantPermissionsChanged, onPermissions);
    return () => {
      clearInterval(poll);
      clearTimeout(endTimer);
      room.off(RoomEvent.DataReceived, onData);
      room.off(RoomEvent.ParticipantConnected, welcome);
      room.off(RoomEvent.ParticipantDisconnected, onLeft);
      room.off(RoomEvent.ParticipantPermissionsChanged, onPermissions);
    };
  }, [room, isHost, onEnded, addHearts, addMessage, nameOf, personOf, setGuest, enableStage, allowChat, allowHearts, allowSignal, allowQuestions, publish]);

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
      // Les nouveaux venus reçoivent aussi le réglage des commentaires.
      if (isHost && ticks % 7 === 0) publish({ type: 'chat-setting', enabled: chatRef.current }, true).catch(() => {});
      if (isHost && ticks % 7 === 0 && likesRef.current) publish({ type: 'total', likes: likesRef.current }, false).catch(() => {});
    }, 700);
    return () => clearInterval(timer);
  }, [publish, isHost]);

  const like = useCallback(() => { pendingHearts.current += 1; addHearts(1); }, [addHearts]);
  const removeHeart = useCallback((id) => setHearts((list) => list.filter((h) => h.id !== id)), []);

  const send = useCallback(async () => {
    const body = text.trim();
    if (!body || (!asking && !chatOn) || !allowSend('me')) return;
    try {
      if (asking) {
        await publish({ type: 'question', text: body }, true, hostId.current);
        setText('');
        setAsking(false);
        setNotice('Question envoyée à l’hôte.');
        return;
      }
      await publish({ type: 'chat', text: body }, true);
      addMessage('me', await personOf(room.localParticipant.identity), body);
      setText('');
      setNotice(null);
    } catch {
      setNotice('Message non envoyé. Réessayez.');
    }
  }, [text, asking, chatOn, allowSend, publish, addMessage, personOf, room]);

  const share = useCallback(async () => {
    const base = Platform.OS === 'web' ? window.location.origin : WEB_URL;
    const url = `${base}/?live=${encodeURIComponent(roomName)}`;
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

  const offer = async (code, label) => {
    setGifting(false);
    try {
      if (!hostId.current) throw new Error('Créateur indisponible.');
      await sendGift(hostId.current, code);
      setNotice('Cadeau envoyé.');
    } catch (error) {
      setNotice(error?.message || 'Cadeau non envoyé.');
    }
  };

  const toggleChat = () => {
    const enabled = !chatOn;
    chatRef.current = enabled;
    setChatOn(enabled);
    publish({ type: 'chat-setting', enabled }, true).catch(() => setNotice('Action impossible. Réessayez.'));
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable style={StyleSheet.absoluteFill} onPress={like} accessibilityLabel="Aimer le live" />
      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.hostCard}>
          <View>
            <Image source={{ uri: getAvatarUri(host?.avatar, host?.name) }} style={styles.hostAvatar} />
            <View style={styles.dot} />
          </View>
          <View style={styles.hostInfo}>
            <Text style={styles.hostName} numberOfLines={1} translate={false}>{host?.name || ' '}</Text>
            <View style={styles.liveLine}>
              <Text style={styles.liveTag} translate={false}>LIVE</Text>
              <Text style={styles.spectators} numberOfLines={1}>{`${viewers} spectateurs`}</Text>
            </View>
          </View>
          <Text style={styles.eye} translate={false}>👁 {viewers}</Text>
          {!isHost ? <Pressable style={styles.close} onPress={report} accessibilityLabel="Signaler"><Text style={styles.closeText} translate={false}>⚑</Text></Pressable> : null}
          <Pressable style={styles.close} onPress={onClose} accessibilityLabel="Quitter le live"><Text style={styles.closeText} translate={false}>✕</Text></Pressable>
        </View>
        <View style={styles.chips} pointerEvents="none">
          {categoryLabel(live?.category) ? <Text style={styles.chip}>{categoryLabel(live.category)}</Text> : <View />}
          {live?.title ? <Text style={[styles.chip, styles.titleChip]} numberOfLines={1} translate={false}>{live.title}</Text> : null}
        </View>
        <RequestRows requests={requests} guests={guests} onGuestAction={setGuest} onRefuse={refuseGuest} />
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 8 }]} pointerEvents="box-none">
        <View style={styles.hearts} pointerEvents="none">
          {hearts.map((h) => <Heart key={h.id} offset={h.offset} emoji={h.emoji} onDone={() => removeHeart(h.id)} />)}
        </View>
        <View style={styles.comments} pointerEvents="box-none">
          {messages.map((m) => (
            <Pressable key={m.id} style={styles.bubble} onPress={like} onLongPress={() => mute(m.identity === room.localParticipant.identity ? 'me' : m.identity)}>
              <Image source={{ uri: getAvatarUri(m.avatar, m.name) }} style={styles.commentAvatar} />
              <View style={styles.commentBody}>
                <Text style={styles.author} numberOfLines={1} translate={false}>{m.name}</Text>
                <Text style={styles.message} numberOfLines={2} translate={false}>{m.body}</Text>
              </View>
            </Pressable>
          ))}
        </View>
        {questions.map((q) => (
          <Pressable key={q.id} style={styles.request} onPress={() => setQuestions((list) => list.filter((item) => item.id !== q.id))} accessibilityLabel="Marquer la question comme traitée">
            <Text style={styles.pillText} translate={false}>❓ {q.name} : {q.body}  ✕</Text>
          </Pressable>
        ))}
        {gifting ? (
          <View style={styles.giftOptions}>
            {[['rose', '🌹 Rose · 0,10 $'], ['coeur', '💜 Cœur · 0,50 $'], ['couronne', '👑 Couronne · 2,00 $']].map(([code, label]) => (
              <Pressable key={code} style={styles.giftOption} onPress={() => offer(code, label)}>
                <Text style={styles.pillText} translate={false}>{label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        <View style={styles.bar}>
          <TextInput style={styles.input} value={text} onChangeText={setText} onSubmitEditing={send}
            editable={asking || chatOn}
            maxLength={MAX_TEXT} placeholder={asking ? 'Posez votre question…' : chatOn ? 'Ajouter un commentaire…' : 'Commentaires désactivés'} placeholderTextColor="#cfd2de" returnKeyType="send" />
          {isHost ? (
            <>
              <Action icon="mic" label={hostControls?.muted ? 'Coupé' : 'Micro'} color={hostControls?.muted ? '#b91c1c' : undefined} onPress={hostControls?.toggleMic} />
              <Action icon="camera" label="Caméra" color={hostControls?.cameraEnabled ? undefined : '#b91c1c'} onPress={hostControls?.toggleCamera} />
              <Action icon="question" label={chatOn ? 'Chat' : 'Chat coupé'} color={chatOn ? undefined : '#b91c1c'} onPress={toggleChat} />
            </>
          ) : (
            <>
              <Action icon="gift" label="Cadeaux" color="#8b5cf6" onPress={() => setGifting((value) => !value)} />
              <Action icon="question" label="Questions" color={asking ? '#8b5cf6' : undefined} onPress={() => setAsking((value) => !value)} />
              <Action icon="join" label={onStage ? 'Descendre' : asked ? 'Attente' : 'Rejoindre'} color="#1f7a8c" onPress={onStage ? leaveStage : asked ? undefined : askToJoin} />
            </>
          )}
          <Action icon="share" label="Partager" onPress={share} />
          <Action icon="heart" fill="#ff4d6d" label={String(likes)} onPress={like} />
        </View>
      </View>
    </View>
  );
}

const glass = 'rgba(14,16,26,0.55)';
const styles = StyleSheet.create({
  top: { paddingHorizontal: 10, gap: 8 },
  hostCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: glass },
  hostAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#222a45' },
  dot: { position: 'absolute', right: 0, bottom: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#0e101a', backgroundColor: '#22c55e' },
  hostInfo: { flex: 1, minWidth: 0 },
  hostName: { color: '#fff', fontWeight: '800', fontSize: 15 },
  liveLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  liveTag: { color: '#fff', fontSize: 10, fontWeight: '900', backgroundColor: '#ef4444', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  spectators: { color: '#cfd2de', fontSize: 11, flexShrink: 1 },
  eye: { color: '#fff', fontWeight: '700', fontSize: 13, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  close: { width: 32, height: 36, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#fff', fontSize: 18 },
  chips: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  chip: { color: '#fff', fontSize: 12, backgroundColor: glass, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  titleChip: { flexShrink: 1 },
  request: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: glass, borderRadius: 16, padding: 6 },
  pill: { backgroundColor: 'rgba(139,92,246,0.9)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  pillText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 8 },
  hearts: { position: 'absolute', right: 0, bottom: 90, width: 90, height: 1 },
  heart: { position: 'absolute', bottom: 0, fontSize: 26 },
  comments: { alignItems: 'flex-start', gap: 6, maxWidth: '82%' },
  bubble: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: glass, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 8, paddingVertical: 6 },
  commentAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#222a45' },
  commentBody: { flexShrink: 1 },
  author: { color: '#b8bccd', fontSize: 11 },
  message: { color: '#fff', fontSize: 14 },
  giftOptions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, marginBottom: 8 },
  giftOption: { backgroundColor: 'rgba(139,92,246,0.8)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  notice: { color: '#fbbf24', fontSize: 12, marginTop: 6 },
  bar: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, marginTop: 10 },
  input: { flex: 1, minWidth: 0, height: 46, color: '#fff', backgroundColor: glass, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 12, outlineStyle: 'none' },
  action: { width: 46, alignItems: 'center' },
  circle: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: glass },
  actionLabel: { color: '#fff', fontSize: 9, marginTop: 3 },
});