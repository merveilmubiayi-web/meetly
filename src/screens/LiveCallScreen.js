import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, SafeAreaView, StatusBar, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { AndroidAudioTypePresets, AudioSession, LiveKitRoom, VideoTrack, isTrackReference, useTracks } from '@livekit/react-native';
import { Room, RoomEvent, Track } from 'livekit-client';
import { BackIcon, PhoneIcon, VideoIcon, MicIcon } from '../components/icons';
import { requestLiveKitToken } from '../config/api';
import { livekitConfig } from '../config/livekit';
import { supabase } from '../lib/supabase';
import { usePresence } from '../utils/presenceManager';
const { CALL_MAX_AGE_MS } = require('../utils/callLifecycle');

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

function CallVideoStage() {
  const tracks = useTracks([Track.Source.Camera]);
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
  const { room: roomParam = '', conversationId = null, mode = 'audio', token: providedToken = null, callSessionId: initialSessionId = null, autoJoin = false, recipientId = null, recipientName = null, recipientAvatar = null, isLiveStream = false } = route?.params || {};
  const [roomName] = useState(roomParam || createRoomName());
  const [joined, setJoined] = useState(false);
  const [activeRoom, setActiveRoom] = useState(null);
  const [callStatus, setCallStatus] = useState(autoJoin ? CALL_STATUS.CONNECTING : CALL_STATUS.RINGING);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(false);
  const [isCameraEnabled, setIsCameraEnabled] = useState(mode === 'video');
  const [connecting, setConnecting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [retryAvailable, setRetryAvailable] = useState(false);
  const [sessionChannelRetry, setSessionChannelRetry] = useState(0);
  const [callDuration, setCallDuration] = useState(0);
  const [recipient, setRecipient] = useState({ name: recipientName || 'Correspondant', avatar: recipientAvatar || null });
  const { isOnline: recipientOnline } = usePresence(recipientId);
  const roomRef = useRef(null);
  const joinAttemptRef = useRef(false);
  const callSessionIdRef = useRef(initialSessionId);
  const callTimerRef = useRef(null);
  const disconnectedHandlerRef = useRef(null);
  const reconnectingHandlerRef = useRef(null);
  const reconnectedHandlerRef = useRef(null);

  const updateCallSession = useCallback(async (status, extra = {}) => {
    const sessionId = callSessionIdRef.current;
    if (!sessionId) return;
    try { await supabase.from('call_sessions').update({ status, ...extra }).eq('id', sessionId); } catch { /* ignore */ }
  }, []);

  const closeCallSession = useCallback(async (status = 'ended') => {
    const sessionId = callSessionIdRef.current;
    if (!sessionId) return;
    await updateCallSession(status, { ended_at: new Date().toISOString() });
    callSessionIdRef.current = null;
  }, [updateCallSession]);

  useEffect(() => {
    if (!recipientId) return undefined;
    let active = true;
    supabase.from('profiles').select('name, avatar_url').eq('id', recipientId).maybeSingle().then(({ data }) => {
      if (active && data) setRecipient({ name: data.name || 'Correspondant', avatar: data.avatar_url || null });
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
    setRetryAvailable(false);
    try {
      if (!(await ensureMicrophone())) {
        localizedAlert('Microphone requis', 'Autorisez l’accès au microphone pour démarrer un appel.');
        // Le correspondant a déjà accepté : libérer la session si le micro
        // est refusé, afin que l'appelant ne reste pas bloqué en sonnerie.
        if (autoJoin) await closeCallSession('rejected');
        joinAttemptRef.current = false;
        setCallStatus(CALL_STATUS.ENDED);
        return;
      }
      if (!callSessionIdRef.current && conversationId) {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) throw new Error('Connectez-vous pour démarrer cet appel.');
        const { data: session, error: sessionError } = await supabase
          .from('call_sessions')
          .insert({
            conversation_id: conversationId,
            room_name: roomName,
            initiated_by: user.id,
            call_type: mode === 'video' ? 'video' : 'audio',
            status: 'ringing',
          })
          .select('id')
          .single();
        if (sessionError) throw sessionError;
        callSessionIdRef.current = session.id;
      }
      const token = providedToken || (await requestLiveKitToken(roomName).then((result) => result?.token).catch(() => null));
      if (!token || !livekitConfig?.url) throw new Error('Connexion LiveKit indisponible');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      await room.prepareConnection(livekitConfig.url, token);
      await room.connect(livekitConfig.url, token, { autoSubscribe: true });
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
        setRetryAvailable(true);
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
      if (!isLiveStream) await updateCallSession('connected', { connected_at: new Date().toISOString() });
      if (callTimerRef.current) clearInterval(callTimerRef.current);
      callTimerRef.current = setInterval(() => setCallDuration((value) => value + 1), 1000);
    } catch (joinError) {
      joinAttemptRef.current = false;
      console.warn('Appel indisponible :', joinError);
      await AudioSession.stopAudioSession().catch(() => {});
      await closeCallSession('ended');
      localizedAlert('Appel indisponible', 'La connexion a échoué. Relancez un nouvel appel depuis la conversation.');
      setRetryAvailable(false);
      setCallStatus(CALL_STATUS.ENDED);
    } finally { setConnecting(false); }
  }, [autoJoin, closeCallSession, connecting, conversationId, isCameraEnabled, isLiveStream, localizedAlert, mode, providedToken, roomName, updateCallSession]);

  const handleHangup = useCallback(async (goBack = true) => {
    joinAttemptRef.current = false;
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    const room = roomRef.current;
    if (room) {
      if (disconnectedHandlerRef.current) room.off(RoomEvent.Disconnected, disconnectedHandlerRef.current);
      if (reconnectingHandlerRef.current) room.off(RoomEvent.Reconnecting, reconnectingHandlerRef.current);
      if (reconnectedHandlerRef.current) room.off(RoomEvent.Reconnected, reconnectedHandlerRef.current);
      room.disconnect().catch(() => {});
      roomRef.current = null;
    }
    setActiveRoom(null);
    await AudioSession.stopAudioSession().catch(() => {});
    await closeCallSession();
    setJoined(false);
    setReconnecting(false);
    setRetryAvailable(false);
    setCallStatus(CALL_STATUS.ENDED);
    setIsMuted(false);
    if (goBack) navigation.goBack();
  }, [closeCallSession, navigation]);

  useEffect(() => {
    if (!autoJoin) return undefined;
    const timeout = setTimeout(() => handleJoin(), 0);
    return () => clearTimeout(timeout);
  }, [autoJoin, handleJoin]);

  // L'appelant ne doit jamais rester indéfiniment sur « Ça sonne… » si
  // l'autre appareil est hors ligne ou ne reçoit pas la notification.
  useEffect(() => {
    if (autoJoin || !initialSessionId || callStatus !== CALL_STATUS.RINGING) return undefined;
    const timeout = setTimeout(async () => {
      // N'expire que si l'appel sonne encore : un accept arrivé au même instant
      // doit gagner la course contre le délai.
      const { data: missed, error } = await supabase.from('call_sessions')
        .update({ status: 'missed', ended_at: new Date().toISOString() })
        .eq('id', initialSessionId)
        .eq('status', 'ringing')
        .select('id')
        .maybeSingle();
      if (error) console.warn('Call timeout update failed:', error.message);
      if (missed?.id) setCallStatus(CALL_STATUS.ENDED);
    }, CALL_MAX_AGE_MS);
    return () => clearTimeout(timeout);
  }, [autoJoin, callStatus, initialSessionId, updateCallSession]);

  useEffect(() => {
    const sessionId = callSessionIdRef.current;
    if (!sessionId) return undefined;
    let cancelled = false;
    const channel = supabase.channel(`call-session-${sessionId}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'call_sessions', filter: `id=eq.${sessionId}` }, ({ new: nextSession }) => {
      if (nextSession?.status === 'accepted' && callStatus === CALL_STATUS.RINGING) handleJoin();
      if (nextSession?.status === 'rejected' || nextSession?.status === 'ended' || nextSession?.status === 'missed') handleHangup(false);
    }).subscribe((status) => {
      if (cancelled) return;
      if (status === 'SUBSCRIBED') {
        // Rattraper une acceptation/refus survenu avant l'abonnement Realtime.
        supabase.from('call_sessions').select('status').eq('id', sessionId).maybeSingle().then(({ data, error }) => {
          if (cancelled || error || !data) return;
          if (data.status === 'accepted' && callStatus === CALL_STATUS.RINGING) handleJoin();
          if (['rejected', 'ended', 'missed'].includes(data.status)) handleHangup(false);
        });
      }
      // Le canal Supabase peut se couper pendant un appel en sonnerie (perte réseau
      // côté correspondant) ; on le recrée après un court délai plutôt que de laisser
      // l'appel bloqué sans jamais recevoir la mise à jour "accepted"/"rejected".
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setTimeout(() => { if (!cancelled) setSessionChannelRetry((value) => value + 1); }, 1500);
      }
    });
    return () => { cancelled = true; supabase.removeChannel(channel).catch(() => {}); };
  }, [callStatus, handleHangup, handleJoin, sessionChannelRetry]);

  useEffect(() => () => {
    joinAttemptRef.current = false;
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    if (roomRef.current) roomRef.current.disconnect().catch(() => {});
    AudioSession.stopAudioSession().catch(() => {});
    closeCallSession();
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

  const retryControls = (
    <View style={styles.inCallControls}>
      <TouchableOpacity style={[styles.controlBtn, styles.retryBtn]} onPress={() => handleJoin()} accessibilityLabel="Réessayer l'appel">
        <PhoneIcon size={24} color="#ffffff" />
        <Text style={styles.controlLabel}>Réessayer</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.controlBtn, styles.hangupBtn]} onPress={() => handleHangup()} accessibilityLabel="Quitter l'appel">
        <BackIcon size={20} color="#ffffff" />
        <Text style={styles.controlLabel}>Quitter</Text>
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
          <LiveKitRoom room={activeRoom} serverUrl={livekitConfig.url} token={providedToken || ''} connect={false}>
            <CallVideoStage />
          </LiveKitRoom>
        ) : (
          <View style={styles.avatarWrap}>
            {isRinging && <RingingRing size={132} color="#a613c4" />}
            {recipient.avatar ? <Image source={{ uri: recipient.avatar }} style={styles.avatar} /> : (mode === 'video' ? <VideoIcon size={44} color="#a613c4" /> : <PhoneIcon size={44} color="#a613c4" />)}
          </View>
        )}
        <View style={styles.nameRow}><Text style={styles.recipientName}>{recipient.name}</Text><View style={[styles.onlineDot, recipientOnline && styles.onlineDotActive]} /></View>
        <Text style={styles.roomName}>{roomName}</Text>
        <Text style={styles.callStatus}>{reconnecting ? 'Reconnexion...' : joined ? tFormat('En communication ({time})', { time: formatTimer(callDuration) }) : isRinging ? (recipientOnline ? 'Ça sonne...' : 'En attente...') : connecting ? 'Connexion en cours...' : (callStatus === CALL_STATUS.ENDED && retryAvailable) ? 'Connexion perdue' : 'Appel terminé'}</Text>
        {!joined ? ((callStatus === CALL_STATUS.ENDED && retryAvailable) ? retryControls : waitingControls) : (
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
