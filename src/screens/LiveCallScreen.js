import { CALL_TOPIC, encodeHangup, isHangup } from '../utils/callSignals';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, SafeAreaView, StatusBar, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { AndroidAudioTypePresets, AudioSession, VideoTrack, isTrackReference, useTracks } from '@livekit/react-native';
import { Room, RoomEvent, Track } from 'livekit-client';
import { BackIcon, PhoneIcon, VideoIcon, MicIcon } from '../components/icons';
import { backendPost } from '../services/backendApi';
import { resolveMediaReference } from '../services/privateMedia';
import { cancelCall, endCall, getCall, getCallToken } from '../services/callsApi';
import { livekitConfig } from '../config/livekit';
import { supabase } from '../lib/supabase';
import { usePresence } from '../utils/presenceManager';
const { getCallExpiryDelay } = require('../utils/callLifecycle');

const CALL_STATUS = { IDLE: 'idle', RINGING: 'ringing', CONNECTING: 'connecting', CONNECTED: 'connected', ENDED: 'ended' };
const formatTimer = (seconds) => `${Math.floor(seconds / 60) < 10 ? '0' : ''}${Math.floor(seconds / 60)}:${seconds % 60 < 10 ? '0' : ''}${seconds % 60}`;

function RingingRing({ size, color, delay = 0 }) {
  const [scale] = useState(() => new Animated.Value(1));
  const [opacity] = useState(() => new Animated.Value(0.7));

  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.parallel([
        Animated.timing(scale, { toValue: 1.6, duration: 1200, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0, duration: 1200, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(scale, { toValue: 1, duration: 0, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.7, duration: 0, useNativeDriver: true }),
      ]),
    ]));
    animation.start();
    return () => animation.stop();
  }, [delay, opacity, scale]);

  return <Animated.View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color, transform: [{ scale }], opacity }} />;
}

function CallVideoStage({ room }) {
  // La salle est passée directement : <LiveKitRoom connect={false}> la déconnectait.
  const tracks = useTracks([Track.Source.Camera], { room });
  const visibleTracks = tracks.filter(isTrackReference);
  return (
    <View style={styles.videoStage}>
      {visibleTracks.length ? visibleTracks.map((track) => (
        <VideoTrack
          key={track.publication.trackSid || track.participant.identity}
          trackRef={track}
          style={styles.videoTrack}
        />
      )) : <Text style={styles.videoWaiting}>En attente de la vidéo…</Text>}
    </View>
  );
}

const createRoomName = () => `meetly-${Math.floor(Math.random() * 9000 + 1000)}`;

export default function LiveCallScreen({ navigation, route }) {
  const localizedAlert = useI18nAlert();
  const { tFormat } = useI18n();
  const { room: roomParam = '', mode = 'audio', token: providedToken = null, serverUrl: initialServerUrl = null, callId: initialCallId = null, expiresAt: initialExpiresAt = null, callSessionId: legacySessionId = null, autoJoin = false, recipientId = null, recipientName = null, recipientAvatar = null, isLiveStream = false } = route?.params || {};
  const [roomName] = useState(roomParam || createRoomName());
  const [joined, setJoined] = useState(false);
  const [activeRoom, setActiveRoom] = useState(null);
  const [callStatus, setCallStatus] = useState(autoJoin ? CALL_STATUS.CONNECTING : CALL_STATUS.RINGING);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(false);
  const [isCameraEnabled, setIsCameraEnabled] = useState(mode === 'video');
  const [connecting, setConnecting] = useState(false);
  const [serverUrl, setServerUrl] = useState(initialServerUrl || livekitConfig.url);
  const [reconnecting, setReconnecting] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [recipient, setRecipient] = useState({ name: recipientName || 'Correspondant', avatar: recipientAvatar || null });
  const { online: recipientOnline } = usePresence(recipientId);
  const roomRef = useRef(null);
  const joinAttemptRef = useRef(false);
  const callIdRef = useRef(initialCallId || legacySessionId);
  const callTimerRef = useRef(null);
  const disconnectedHandlerRef = useRef(null);
  const abortedRef = useRef(false);
  const autoJoinStartedRef = useRef(false);
  const reconnectingHandlerRef = useRef(null);
  const reconnectedHandlerRef = useRef(null);

  const closeCallSession = useCallback(async (status = 'ENDED') => {
    const id = callIdRef.current;
    if (!id) return;
    try {
      if (status === 'CANCELLED') await cancelCall(id);
      else await endCall(id);
    } catch (error) {
      console.warn('Backend call cleanup failed:', error?.message || error);
    }
    callIdRef.current = null;
  }, []);

  useEffect(() => {
    if (!recipientId) return undefined;
    let active = true;
    supabase.from('profiles').select('name, avatar_url').eq('id', recipientId).maybeSingle().then(async ({ data }) => {
      if (!active || !data) return;
      const avatar = await resolveMediaReference(data.avatar_url || null).catch(() => null);
      if (active) setRecipient({ name: data.name || 'Correspondant', avatar });
    }).catch(() => {});
    return () => { active = false; };
  }, [recipientId]);

  const ensureMicrophone = async () => {
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) return false;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await AudioSession.configureAudio({
        ios: { defaultOutput: 'earpiece' },
        android: {
          preferredOutputList: ['bluetooth', 'headset', 'earpiece', 'speaker'],
          audioTypeOptions: AndroidAudioTypePresets.communication,
        },
      });
      await AudioSession.startAudioSession();
      return granted;
    } catch {
      console.warn('Microphone permission error');
      return false;
    }
  };

  const handleJoin = useCallback(async () => {
    if (!roomName.trim() || connecting || joinAttemptRef.current) return;
    joinAttemptRef.current = true;
    setCallStatus(CALL_STATUS.CONNECTING);
    setConnecting(true);
    setReconnecting(false);
    try {
      if (!(await ensureMicrophone())) {
        localizedAlert('Microphone requis', 'Autorisez l’accès au microphone pour démarrer un appel.');
        // Le correspondant a déjà accepté : libérer la session si le micro
        // est refusé, afin que l'appelant ne reste pas bloqué en sonnerie.
        await closeCallSession('ended');
        joinAttemptRef.current = false;
        setCallStatus(CALL_STATUS.ENDED);
        return;
      }
      let token = providedToken;
      let connectionServerUrl = serverUrl;
      if (!token && callIdRef.current) {
        const tokenResult = await getCallToken(callIdRef.current);
        token = tokenResult?.token;
        connectionServerUrl = tokenResult?.serverUrl || livekitConfig.url;
        setServerUrl(connectionServerUrl);
      }
      if (!token && isLiveStream) {
        const liveToken = await backendPost('/calls/live-token', { roomName, isHost: true });
        token = liveToken.token;
        connectionServerUrl = liveToken.serverUrl || livekitConfig.url;
        setServerUrl(connectionServerUrl);
      }
      if (!token || !connectionServerUrl) throw new Error('Connexion LiveKit indisponible');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      await room.prepareConnection(connectionServerUrl, token);
      await room.connect(connectionServerUrl, token, { autoSubscribe: true });
      // Raccroché pendant la connexion : ne pas laisser un micro ouvert.
      if (abortedRef.current) {
        await room.disconnect().catch(() => {});
        await AudioSession.stopAudioSession().catch(() => {});
        return;
      }
      roomRef.current = room;
      setActiveRoom(room);
      await room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
      if (mode === 'video') await room.localParticipant.setCameraEnabled(isCameraEnabled).catch(() => {});
      const onDisconnected = () => {
        joinAttemptRef.current = false;
        setJoined(false);
        setActiveRoom(null);
        setReconnecting(false);
        setCallStatus(CALL_STATUS.ENDED);
        closeCallSession();
      };
      disconnectedHandlerRef.current = onDisconnected;
      room.once(RoomEvent.Disconnected, onDisconnected);

      // Coupures réseau temporaires : LiveKit tente de reconnecter en interne avant
      // d'émettre un Disconnected définitif. On se contente d'informer l'utilisateur
      // sans raccrocher, pour ne pas couper un appel qui va se rétablir tout seul.
      const onReconnecting = () => setReconnecting(true);
      const onReconnected = () => setReconnecting(false);
      reconnectingHandlerRef.current = onReconnecting;
      reconnectedHandlerRef.current = onReconnected;
      room.on(RoomEvent.Reconnecting, onReconnecting);
      room.on(RoomEvent.Reconnected, onReconnected);

      setJoined(true);
      setCallStatus(CALL_STATUS.CONNECTED);
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      callTimerRef.current = setInterval(() => setCallDuration((value) => value + 1), 1000);
    } catch (joinError) {
      joinAttemptRef.current = false;
      console.warn('Appel indisponible :', joinError);
      await AudioSession.stopAudioSession().catch(() => {});
      await closeCallSession('ended');
      localizedAlert('Appel indisponible', 'La connexion a échoué. Relancez un nouvel appel depuis la conversation.');
      setCallStatus(CALL_STATUS.ENDED);
    } finally { setConnecting(false); }
  }, [closeCallSession, connecting, isCameraEnabled, isLiveStream, localizedAlert, mode, providedToken, roomName, serverUrl]);

  const handleHangup = useCallback(async (goBack = true) => {
    joinAttemptRef.current = false;
    abortedRef.current = true;
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    const room = roomRef.current;
    if (room) {
      // Prévenir l'autre tout de suite, sans attendre l'actualisation du statut.
      await room.localParticipant.publishData(encodeHangup(), { reliable: true, topic: CALL_TOPIC }).catch(() => {});
      if (disconnectedHandlerRef.current) room.off(RoomEvent.Disconnected, disconnectedHandlerRef.current);
      if (reconnectingHandlerRef.current) room.off(RoomEvent.Reconnecting, reconnectingHandlerRef.current);
      if (reconnectedHandlerRef.current) room.off(RoomEvent.Reconnected, reconnectedHandlerRef.current);
      room.disconnect().catch(() => {});
      roomRef.current = null;
    }
    setActiveRoom(null);
    await AudioSession.stopAudioSession().catch(() => {});
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    await closeCallSession(callStatus === CALL_STATUS.RINGING ? 'CANCELLED' : 'ENDED');
    setJoined(false);
    setReconnecting(false);
    setCallStatus(CALL_STATUS.ENDED);
    setIsMuted(false);
    if (goBack) navigation.goBack();
  }, [callStatus, closeCallSession, navigation]);

  useEffect(() => {
    if (!autoJoin || autoJoinStartedRef.current) return undefined;
    // Une seule tentative automatique, sinon un échec relance la connexion en boucle.
    const timeout = setTimeout(() => { autoJoinStartedRef.current = true; handleJoin(); }, 0);
    return () => clearTimeout(timeout);
  }, [autoJoin, handleJoin]);

  // The caller waits for the backend's atomic ACCEPTED transition; no direct call table writes.
  useEffect(() => {
    const callId = callIdRef.current;
    if (autoJoin || !callId || callStatus !== CALL_STATUS.RINGING) return undefined;
    let active = true;
    let joining = false;
    const poll = async () => {
      try {
        const call = await getCall(callId);
        if (!active) return;
        if (call.status === 'ACCEPTED' && !joining) {
          joining = true;
          handleJoin();
        } else if (['REJECTED', 'CANCELLED', 'ENDED', 'MISSED'].includes(call.status)) {
          setCallStatus(CALL_STATUS.ENDED);
          if (call.status === 'REJECTED') localizedAlert('Appel refusé', 'Ton correspondant a refusé l’appel.');
        }
      } catch (error) {
        if (active) console.warn('Call status refresh failed:', error?.message || error);
      }
    };
    poll();
    const interval = setInterval(poll, 1800);
    const expiry = initialExpiresAt ? getCallExpiryDelay({ expiresAt: initialExpiresAt }) : 45_000;
    const timeout = setTimeout(async () => {
      if (!active || joining) return;
      await closeCallSession('CANCELLED');
      setCallStatus(CALL_STATUS.ENDED);
    }, expiry);
    return () => {
      active = false;
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [autoJoin, callStatus, closeCallSession, handleJoin, initialExpiresAt, localizedAlert]);


  // Fin d'appel à distance : statut serveur, ou correspondant disparu (app fermée).
  useEffect(() => {
    if (!joined || !activeRoom) return undefined;
    let active = true;
    let aloneTimer = null;
    const finish = () => {
      if (!active) return;
      active = false;
      callIdRef.current = null;
      handleHangup(true);
    };
    const interval = setInterval(async () => {
      const id = callIdRef.current;
      if (!id) return;
      try {
        const call = await getCall(id);
        if (['ENDED', 'CANCELLED', 'REJECTED', 'MISSED'].includes(call.status)) finish();
      } catch (error) {
        console.warn('Call status refresh failed:', error?.message || error);
      }
    }, 3000);
    const onLeft = () => {
      clearTimeout(aloneTimer);
      aloneTimer = setTimeout(async () => {
        if (!active || activeRoom.remoteParticipants.size > 0) return;
        await closeCallSession();
        finish();
      }, 4000);
    };
    const onData = (payload, participant, kind, topic) => {
      if (topic !== CALL_TOPIC || !isHangup(payload)) return;
      callIdRef.current = null;
      finish();
    };
    activeRoom.on(RoomEvent.DataReceived, onData);
    activeRoom.on(RoomEvent.ParticipantDisconnected, onLeft);
    return () => {
      activeRoom.off(RoomEvent.DataReceived, onData);
      active = false;
      clearInterval(interval);
      clearTimeout(aloneTimer);
      activeRoom.off(RoomEvent.ParticipantDisconnected, onLeft);
    };
  }, [joined, activeRoom, closeCallSession, handleHangup]);

  useEffect(() => () => {
    abortedRef.current = true;
    setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    joinAttemptRef.current = false;
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    if (roomRef.current) roomRef.current.disconnect().catch(() => {});
    AudioSession.stopAudioSession().catch(() => {});
    closeCallSession('ENDED');
  }, [closeCallSession]);

  const toggleMute = () => {
    const room = roomRef.current;
    if (room?.localParticipant) room.localParticipant.setMicrophoneEnabled(isMuted).catch(() => {});
    setIsMuted((value) => !value);
  };
  const toggleSpeaker = async () => {
    const nextSpeakerState = !isSpeaker;
    try {
      const outputs = await AudioSession.getAudioOutputs();
      const output = Platform.OS === 'ios'
        ? (nextSpeakerState ? 'force_speaker' : 'default')
        : (nextSpeakerState ? 'speaker' : 'earpiece');
      if (!outputs.includes(output)) throw new Error('Sortie audio indisponible');
      await AudioSession.selectAudioOutput(output);
      setIsSpeaker(nextSpeakerState);
    } catch (error) {
      console.warn('Changement de sortie audio impossible :', error);
      localizedAlert('Sortie audio indisponible', 'Impossible de modifier la sortie audio sur cet appareil.');
    }
  };
  const toggleCamera = () => {
    const room = roomRef.current;
    if (room?.localParticipant?.setCameraEnabled) room.localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => {});
    setIsCameraEnabled((value) => !value);
  };
  const isRinging = callStatus === CALL_STATUS.RINGING && !joined;

  const waitingControls = (
    <View style={styles.inCallControls}>
      <TouchableOpacity style={[styles.controlBtn, styles.hangupBtn]} onPress={() => handleHangup()} accessibilityLabel="Raccrocher">
        <PhoneIcon size={24} color="#ffffff" />
        <Text style={styles.controlLabel}>Raccrocher</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.controlBtn, isSpeaker && styles.controlBtnActive]} onPress={toggleSpeaker} accessibilityLabel="Haut-parleur">
        <Text style={styles.speakerIcon}>HP</Text>
        <Text style={styles.controlLabel}>Haut-parleur</Text>
      </TouchableOpacity>
    </View>
  );



  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => handleHangup()} style={styles.backButton}><BackIcon size={20} color="#ffffff" /></TouchableOpacity>
        <Text style={styles.headerTitle}>{mode === 'video' ? 'Appel vidéo' : 'Appel vocal'}</Text>
        <View style={{ width: 24 }} />
      </View>
      <View style={styles.centerCard}>
        {mode === 'video' && activeRoom ? (
          <CallVideoStage room={activeRoom} />
        ) : (
          <View style={styles.avatarWrap}>
            {isRinging && <RingingRing size={132} color="#a613c4" />}
            {recipient.avatar ? <Image source={{ uri: recipient.avatar }} style={styles.avatar} /> : (mode === 'video' ? <VideoIcon size={44} color="#a613c4" /> : <PhoneIcon size={44} color="#a613c4" />)}
          </View>
        )}
        <View style={styles.nameRow}><Text style={styles.recipientName}>{recipient.name}</Text><View style={[styles.onlineDot, recipientOnline && styles.onlineDotActive]} /></View>
        <Text style={styles.roomName}>{roomName}</Text>
        <Text style={styles.callStatus}>{reconnecting ? 'Reconnexion...' : joined ? tFormat('En communication ({time})', { time: formatTimer(callDuration) }) : isRinging ? (recipientOnline ? 'Ça sonne…' : 'Appel en cours…') : connecting ? 'Connexion en cours...' : 'Appel terminé'}</Text>
        {!joined ? waitingControls : (
          <View style={styles.inCallControls}>
            <TouchableOpacity style={[styles.controlBtn, isMuted && styles.controlBtnActive]} onPress={toggleMute}><MicIcon size={24} color={isMuted ? '#ff3b30' : '#ffffff'} /><Text style={styles.controlLabel}>{isMuted ? 'Muet' : 'Micro'}</Text></TouchableOpacity>
            {mode === 'video' && <TouchableOpacity style={[styles.controlBtn, !isCameraEnabled && styles.controlBtnActive]} onPress={toggleCamera}><VideoIcon size={24} color={isCameraEnabled ? '#ffffff' : '#ff3b30'} /><Text style={styles.controlLabel}>{isCameraEnabled ? 'Caméra' : 'Vidéo désactivée'}</Text></TouchableOpacity>}
            <TouchableOpacity style={[styles.controlBtn, isSpeaker && styles.controlBtnActive]} onPress={toggleSpeaker}><Text style={styles.speakerIcon}>HP</Text><Text style={styles.controlLabel}>Haut-parleur</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.controlBtn, styles.hangupBtn]} onPress={() => handleHangup()}><PhoneIcon size={24} color="#ffffff" /><Text style={styles.controlLabel}>Raccrocher</Text></TouchableOpacity>
          </View>
        )}
        <Text style={styles.hint}>Appel securise - Meetly Voice &amp; Video</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  backButton: { padding: 6 },
  headerTitle: { color: '#ffffff', fontWeight: '700', fontSize: 16 },
  centerCard: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  videoStage: { width: '100%', minHeight: 260, maxHeight: 420, backgroundColor: '#15151b', borderRadius: 18, overflow: 'hidden', justifyContent: 'center', alignItems: 'center', marginBottom: 18 },
  videoTrack: { width: '100%', height: 320 },
  videoWaiting: { color: '#aaa', padding: 24 },
  avatarWrap: { width: 132, height: 132, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  avatar: { width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: '#a613c4' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  recipientName: { color: '#ffffff', fontSize: 22, fontWeight: '700', marginBottom: 4 },
  onlineDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#555866', marginBottom: 4 },
  onlineDotActive: { backgroundColor: '#34d399' },
  roomName: { color: '#8a8a9a', fontSize: 13, marginBottom: 6 },
  callStatus: { color: '#34d399', fontSize: 14, fontWeight: '600', marginBottom: 32 },
  inCallControls: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  controlBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#141418', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', justifyContent: 'center', alignItems: 'center' },
  controlBtnActive: { backgroundColor: 'rgba(255, 59, 48, 0.2)', borderColor: '#ff3b30' },
  hangupBtn: { backgroundColor: '#dc2626', borderColor: '#dc2626' },
  retryBtn: { backgroundColor: '#34d399', borderColor: '#34d399' },
  speakerIcon: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
  controlLabel: { color: '#8a8a9a', fontSize: 10, position: 'absolute', bottom: -20, textAlign: 'center' },
  hint: { color: '#6a6a7a', marginTop: 50, fontSize: 12, textAlign: 'center' },
});
