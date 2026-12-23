import React, { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaView, StyleSheet, View } from 'react-native';
import { Room, RoomEvent, Track } from 'livekit-client';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { cancelCall, endCall, getCall, getCallToken } from '../services/callsApi';
import { livekitConfig } from '../config/livekit';
import { usePresence } from '../utils/presenceManager';
import { CALL_TOPIC, encodeHangup, isHangup, formatDuration } from '../utils/callSignals';

function BrowserTrack({ track, muted = false }) {
  const [element, setElement] = useState(null);
  useEffect(() => {
    if (!element || !track) return undefined;
    track.attach(element);
    return () => { try { track.detach(element); } catch {} };
  }, [element, track]);
  const isVideo = track?.kind === Track.Kind.Video;
  return createElement(isVideo ? 'video' : 'audio', {
    ref: setElement, autoPlay: true, playsInline: true, muted, controls: false,
    style: isVideo ? styles.video : styles.hiddenAudio,
  });
}

export default function LiveCallScreen({ navigation, route }) {
  const { mode = 'audio', token: providedToken, serverUrl, callId, autoJoin = false, recipientId = null, recipientName = null } = route?.params || {};
  const { online } = usePresence(recipientId);
  const roomRef = useRef(null);
  const answeredRef = useRef(Boolean(autoJoin));
  const finishedRef = useRef(false);
  const leftRef = useRef(false);
  const [phase, setPhase] = useState(autoJoin ? 'connecting' : 'waiting');
  const [endText, setEndText] = useState('Appel terminé');
  const [seconds, setSeconds] = useState(0);
  const [tracks, setTracks] = useState([]);
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(mode === 'video');
  const [error, setError] = useState(null);

  const leave = useCallback(() => {
    if (leftRef.current) return;
    leftRef.current = true;
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('HomeScreen');
  }, [navigation]);

  const closeSession = useCallback(async () => {
    if (!callId || finishedRef.current) return;
    finishedRef.current = true;
    try {
      if (answeredRef.current) await endCall(callId);
      else await cancelCall(callId);
    } catch (e) {
      console.warn('Call cleanup failed:', e?.message || e);
    }
  }, [callId]);

  useEffect(() => {
    let active = true;
    let room = null;
    let starting = false;
    let over = false;
    let interval = null;
    let aloneTimer = null;
    let leaveTimer = null;

    // Fin d'appel décidée par l'autre : on affiche le message puis on quitte l'écran.
    const finish = (message) => {
      if (over) return;
      over = true;
      clearInterval(interval);
      clearTimeout(aloneTimer);
      room?.disconnect().catch(() => {});
      if (!active) return;
      setTracks([]);
      setEndText(message);
      setPhase('ended');
      leaveTimer = setTimeout(leave, 1500);
    };

    const start = async (token, url) => {
      if (starting) return;
      starting = true;
      setPhase('connecting');
      try {
        if (!token) throw new Error('Jeton LiveKit indisponible.');
        room = new Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        const refresh = () => {
          if (!active) return;
          const next = [];
          for (const participant of room.remoteParticipants.values()) {
            for (const publication of participant.trackPublications.values()) {
              if (publication.track) next.push({ track: publication.track, local: false });
            }
          }
          // Jamais l'audio local : sinon on s'entend soi-même.
          for (const publication of room.localParticipant.trackPublications.values()) {
            if (publication.track?.kind === Track.Kind.Video) next.push({ track: publication.track, local: true });
          }
          setTracks(next);
          if (room.remoteParticipants.size > 0 && !over) { clearTimeout(aloneTimer); setPhase('connected'); }
        };
        room.on(RoomEvent.TrackSubscribed, refresh);
        room.on(RoomEvent.TrackUnsubscribed, refresh);
        room.on(RoomEvent.LocalTrackPublished, refresh);
        room.on(RoomEvent.ParticipantConnected, refresh);
        room.on(RoomEvent.DataReceived, (payload, participant, kind, topic) => {
          if (topic === CALL_TOPIC && isHangup(payload)) { finishedRef.current = true; finish('Appel terminé'); }
        });
        room.on(RoomEvent.ParticipantDisconnected, () => {
          refresh();
          clearTimeout(aloneTimer);
          aloneTimer = setTimeout(async () => {
            if (room.remoteParticipants.size > 0) return;
            await closeSession();
            finish('Appel terminé');
          }, 3000);
        });
        await room.connect(url || livekitConfig.url, token, { autoSubscribe: true });
        if (!active || over) { await room.disconnect(); return; }
        await room.startAudio().catch(() => {});
        await room.localParticipant.setMicrophoneEnabled(true);
        if (mode === 'video') await room.localParticipant.setCameraEnabled(true);
        refresh();
      } catch (e) {
        if (over) return;
        await closeSession();
        if (active) setError(e?.message || 'Impossible de rejoindre l’appel.');
        finish('Échec de connexion');
      }
    };

    if (autoJoin) start(providedToken, serverUrl);

    if (callId) {
      interval = setInterval(async () => {
        try {
          const call = await getCall(callId);
          if (!active || over) return;
          if (call.status === 'ACCEPTED' && !starting) {
            answeredRef.current = true;
            const result = await getCallToken(callId);
            if (active) start(result.token, result.serverUrl);
          } else if (['REJECTED', 'CANCELLED', 'ENDED', 'MISSED'].includes(call.status)) {
            finishedRef.current = true;
            finish(call.status === 'REJECTED' ? 'Appel refusé' : call.status === 'MISSED' ? 'Pas de réponse' : 'Appel terminé');
          }
        } catch (e) {
          console.warn('Call status refresh failed:', e?.message || e);
        }
      }, 2000);
    }

    return () => {
      active = false;
      clearInterval(interval);
      clearTimeout(aloneTimer);
      clearTimeout(leaveTimer);
      room?.disconnect().catch(() => {});
      roomRef.current = null;
      closeSession();
    };
  }, [autoJoin, callId, mode, providedToken, serverUrl, closeSession, leave]);

  useEffect(() => {
    if (phase !== 'connected') return undefined;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const hangup = useCallback(async () => {
    const room = roomRef.current;
    await room?.localParticipant.publishData(encodeHangup(), { reliable: true, topic: CALL_TOPIC }).catch(() => {});
    await closeSession();
    await room?.disconnect().catch(() => {});
    leave();
  }, [closeSession, leave]);

  const toggleMute = async () => {
    const next = !muted;
    await roomRef.current?.localParticipant.setMicrophoneEnabled(!next);
    setMuted(next);
  };
  const toggleCamera = async () => {
    const next = !camera;
    await roomRef.current?.localParticipant.setCameraEnabled(next);
    setCamera(next);
  };

  const status = error || (phase === 'waiting' ? (online ? 'Ça sonne…' : 'Appel en cours…')
    : phase === 'connecting' ? 'Connexion…'
      : phase === 'connected' ? `En communication ${formatDuration(seconds)}`
        : `${endText}${seconds ? ` · ${formatDuration(seconds)}` : ''}`);

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>{mode === 'video' ? 'Appel vidéo Meetly' : 'Appel audio Meetly'}</Text>
      {recipientName ? <Text style={styles.name} translate={false}>{recipientName}</Text> : null}
      <Text style={styles.status}>{status}</Text>
      <View style={styles.stage}>{tracks.filter(({ track }) => track.kind === Track.Kind.Video).map(({ track, local }, index) => <BrowserTrack key={track.sid || index} track={track} muted={local} />)}</View>
      {phase !== 'ended' ? (
        <View style={styles.controls}>
          <TouchableOpacity style={styles.control} onPress={toggleMute}><Text style={styles.controlText}>{muted ? 'Activer micro' : 'Couper micro'}</Text></TouchableOpacity>
          {mode === 'video' ? <TouchableOpacity style={styles.control} onPress={toggleCamera}><Text style={styles.controlText}>{camera ? 'Couper caméra' : 'Activer caméra'}</Text></TouchableOpacity> : null}
          <TouchableOpacity style={styles.hangup} onPress={hangup}><Text style={styles.controlText}>Raccrocher</Text></TouchableOpacity>
        </View>
      ) : null}
      <View style={styles.audio}>{tracks.filter(({ track }) => track.kind === Track.Kind.Audio).map(({ track }, index) => <BrowserTrack key={track.sid || index} track={track} />)}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#08080b', padding: 20 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: 18 },
  name: { color: '#fff', fontSize: 18, textAlign: 'center', marginTop: 10 },
  status: { color: '#aaa', textAlign: 'center', marginTop: 12, fontSize: 16 },
  stage: { flex: 1, justifyContent: 'center', gap: 10, marginVertical: 20 },
  video: { width: '100%', height: 280, backgroundColor: '#18181b', borderRadius: 14, objectFit: 'contain' },
  hiddenAudio: { width: 1, height: 1, opacity: 0 },
  controls: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 10, paddingBottom: 20 },
  control: { backgroundColor: '#292932', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  hangup: { backgroundColor: '#b91c1c', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  controlText: { color: '#fff', fontWeight: '700' },
  audio: { height: 1, overflow: 'hidden' },
});
