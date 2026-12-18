import React, { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaView, StyleSheet, View } from 'react-native';
import { Room, RoomEvent, Track } from 'livekit-client';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { requestLiveKitToken } from '../config/api';
import { livekitConfig } from '../config/livekit';
import { supabase } from '../lib/supabase';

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
  const { room: roomName, mode = 'audio', token: providedToken, callSessionId, autoJoin = true } = route?.params || {};
  const roomRef = useRef(null);
  const [status, setStatus] = useState(autoJoin ? 'Connexion…' : callSessionId ? 'Appel en attente de réponse…' : 'Appel en attente de réponse…');
  const [tracks, setTracks] = useState([]);
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(mode === 'video');
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    let room;
    const start = async () => {
      try {
        const token = providedToken || (await requestLiveKitToken(roomName)).token;
        if (!token || !livekitConfig.url) throw new Error('Jeton ou serveur LiveKit indisponible.');
        room = new Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        const refreshTracks = () => {
          const next = [];
          for (const participant of room.remoteParticipants.values()) {
            for (const publication of participant.trackPublications.values()) {
              if (publication.track) next.push(publication.track);
            }
          }
          for (const publication of room.localParticipant.trackPublications.values()) {
            if (publication.track) next.push(publication.track);
          }
          if (active) setTracks(next);
        };
        room.on(RoomEvent.TrackSubscribed, refreshTracks);
        room.on(RoomEvent.TrackUnsubscribed, refreshTracks);
        room.on(RoomEvent.ParticipantConnected, refreshTracks);
        room.on(RoomEvent.ParticipantDisconnected, refreshTracks);
        await room.connect(livekitConfig.url, token, { autoSubscribe: true });
        if (!active) return;
        await room.localParticipant.setMicrophoneEnabled(true);
        if (mode === 'video') await room.localParticipant.setCameraEnabled(true);
        refreshTracks();
        setStatus('En communication');
      } catch (e) {
        if (callSessionId) {
          await supabase.from('call_sessions')
            .update({ status: 'ended', ended_at: new Date().toISOString() })
            .eq('id', callSessionId)
            .in('status', ['ringing', 'accepted', 'connected']);
        }
        if (active) { setError(e?.message || 'Impossible de rejoindre l’appel.'); setStatus('Échec de connexion'); }
      }
    };
    if (autoJoin) start();
    else if (callSessionId) {
      const channel = supabase
        .channel(`call-session-web-${callSessionId}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'call_sessions', filter: `id=eq.${callSessionId}` }, ({ new: next }) => {
          if (next?.status === 'accepted') start();
          if (next?.status === 'rejected' || next?.status === 'ended' || next?.status === 'missed') {
            room?.disconnect().catch(() => {});
            roomRef.current = null;
            if (active) {
              setTracks([]);
              setStatus('Appel terminé.');
            }
          }
        })
        .subscribe();
      return () => {
        active = false;
        supabase.removeChannel(channel);
        room?.disconnect().catch(() => {});
        roomRef.current = null;
      };
    }
    return () => {
      active = false;
      room?.disconnect().catch(() => {});
      roomRef.current = null;
    };
  }, [autoJoin, callSessionId, mode, providedToken, roomName]);

  const hangup = useCallback(async () => {
    const room = roomRef.current;
    if (room) await room.disconnect().catch(() => {});
    if (callSessionId) await supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', callSessionId);
    navigation.goBack();
  }, [callSessionId, navigation]);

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
