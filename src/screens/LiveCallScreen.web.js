import React, { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaView, StyleSheet, View } from 'react-native';
import { Room, RoomEvent, Track } from 'livekit-client';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { cancelCall, endCall, getCall, getCallToken } from '../services/callsApi';
import { livekitConfig } from '../config/livekit';

function BrowserTrack({ track }) {
  const [element, setElement] = useState(null);
  useEffect(() => {
    if (!element || !track) return undefined;
    track.attach(element);
    return () => { try { track.detach(element); } catch {} };
  }, [element, track]);
  const isVideo = track?.kind === Track.Kind.Video;
  return createElement(isVideo ? 'video' : 'audio', {
    ref: setElement,
    autoPlay: true,
    playsInline: true,
    muted: track?.isMuted || false,
    controls: false,
    style: isVideo ? styles.video : styles.hiddenAudio,
  });
}

export default function LiveCallScreen({ navigation, route }) {
  const { mode = 'audio', token: providedToken, serverUrl, callId, autoJoin = false } = route?.params || {};
  const roomRef = useRef(null);
  const answeredRef = useRef(Boolean(autoJoin));
  const finishedRef = useRef(false);
  const [status, setStatus] = useState(autoJoin ? 'Connexion…' : 'Appel en attente de réponse…');
  const [tracks, setTracks] = useState([]);
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(mode === 'video');
  const [error, setError] = useState(null);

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
    let interval = null;

    const stop = (message) => {
      clearInterval(interval);
      room?.disconnect().catch(() => {});
      if (active) { setTracks([]); setStatus(message); }
    };

    const start = async (token, url) => {
      if (starting) return;
      starting = true;
      try {
        if (!token) throw new Error('Jeton LiveKit indisponible.');
        room = new Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        const refreshTracks = () => {
          const next = [];
          for (const participant of room.remoteParticipants.values()) {
            for (const publication of participant.trackPublications.values()) {
              if (publication.track) next.push(publication.track);
            }
          }
          // Jamais l'audio local : sinon on s'entend soi-même.
          for (const publication of room.localParticipant.trackPublications.values()) {
            if (publication.track?.kind === Track.Kind.Video) next.push(publication.track);
          }
          if (active) setTracks(next);
        };
        room.on(RoomEvent.TrackSubscribed, refreshTracks);
        room.on(RoomEvent.TrackUnsubscribed, refreshTracks);
        room.on(RoomEvent.ParticipantDisconnected, refreshTracks);
        await room.connect(url || livekitConfig.url, token, { autoSubscribe: true });
        if (!active) { await room.disconnect(); return; }
        await room.startAudio().catch(() => {});
        await room.localParticipant.setMicrophoneEnabled(true);
        if (mode === 'video') await room.localParticipant.setCameraEnabled(true);
        refreshTracks();
        if (active) setStatus('En communication');
      } catch (e) {
        await closeSession();
        if (active) { setError(e?.message || 'Impossible de rejoindre l’appel.'); setStatus('Échec de connexion'); }
      }
    };

    if (autoJoin) start(providedToken, serverUrl);

    if (callId) {
      interval = setInterval(async () => {
        try {
          const call = await getCall(callId);
          if (!active) return;
          if (call.status === 'ACCEPTED' && !starting) {
            answeredRef.current = true;
            const result = await getCallToken(callId);
            if (active) start(result.token, result.serverUrl);
          } else if (['REJECTED', 'CANCELLED', 'ENDED', 'MISSED'].includes(call.status)) {
            finishedRef.current = true;
            stop(call.status === 'REJECTED' ? 'Appel refusé.' : 'Appel terminé.');
          }
        } catch (e) {
          console.warn('Call status refresh failed:', e?.message || e);
        }
      }, 2000);
    }

    return () => {
      active = false;
      clearInterval(interval);
      room?.disconnect().catch(() => {});
      roomRef.current = null;
      closeSession();
    };
  }, [autoJoin, callId, mode, providedToken, serverUrl, closeSession]);

  const hangup = useCallback(async () => {
    await roomRef.current?.disconnect().catch(() => {});
    await closeSession();
    navigation.goBack();
  }, [closeSession, navigation]);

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

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>{mode === 'video' ? 'Appel vidéo Meetly' : 'Appel audio Meetly'}</Text>
      <Text style={styles.status}>{error || status}</Text>
      <View style={styles.stage}>{tracks.filter((track) => track.kind === Track.Kind.Video).map((track, index) => <BrowserTrack key={track.sid || index} track={track} />)}</View>
      <View style={styles.controls}>
        <TouchableOpacity style={styles.control} onPress={toggleMute}><Text style={styles.controlText}>{muted ? 'Activer micro' : 'Couper micro'}</Text></TouchableOpacity>
        {mode === 'video' ? <TouchableOpacity style={styles.control} onPress={toggleCamera}><Text style={styles.controlText}>{camera ? 'Couper caméra' : 'Activer caméra'}</Text></TouchableOpacity> : null}
        <TouchableOpacity style={styles.hangup} onPress={hangup}><Text style={styles.controlText}>Raccrocher</Text></TouchableOpacity>
      </View>
      <View style={styles.audio}>{tracks.filter((track) => track.kind === Track.Kind.Audio).map((track, index) => <BrowserTrack key={track.sid || index} track={track} />)}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#08080b', padding: 20 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: 18 },
  status: { color: '#aaa', textAlign: 'center', marginTop: 12 },
  stage: { flex: 1, justifyContent: 'center', gap: 10, marginVertical: 20 },
  video: { width: '100%', height: 280, backgroundColor: '#18181b', borderRadius: 14, objectFit: 'contain' },
  hiddenAudio: { width: 1, height: 1, opacity: 0 },
  controls: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 10, paddingBottom: 20 },
  control: { backgroundColor: '#292932', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  hangup: { backgroundColor: '#b91c1c', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  controlText: { color: '#fff', fontWeight: '700' },
  audio: { height: 1, overflow: 'hidden' },
});
