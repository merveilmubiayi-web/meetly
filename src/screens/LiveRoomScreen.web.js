import React, { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaView, StyleSheet, View } from 'react-native';
import { Room, RoomEvent, Track } from 'livekit-client';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { backendPost } from '../services/backendApi';
import LiveInteractions from '../components/LiveInteractions';
import { livekitConfig } from '../config/livekit';
import { supabase } from '../lib/supabase';

function BrowserTrack({ track, muted = false }) {
  const [element, setElement] = useState(null);
  useEffect(() => {
    if (!element || !track) return undefined;
    try { track.attach(element); } catch (error) { console.warn('Live track attach failed:', error?.message || error); }
    return () => { try { track.detach(element); } catch {} };
  }, [element, track]);
  const isVideo = track?.kind === Track.Kind.Video;
  return createElement(isVideo ? 'video' : 'audio', {
    ref: setElement,
    autoPlay: true,
    playsInline: true,
    muted: muted || Boolean(track?.isMuted),
    controls: false,
    style: isVideo ? styles.video : styles.hiddenAudio,
  });
}

export default function LiveRoomScreen({ navigation, route }) {
  const { room: roomName, isHost = false, callSessionId = null } = route?.params || {};
  const roomRef = useRef(null);
  const [status, setStatus] = useState('Préparation du live…');
  const [tracks, setTracks] = useState([]);
  const [error, setError] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(isHost);
  const [leaving, setLeaving] = useState(false);
  const [liveRoom, setLiveRoom] = useState(null);
  const onEnded = useCallback(() => setStatus('Le live est terminé.'), []);

  const refreshTracks = useCallback((room) => {
    const next = [];
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        if (publication.track) next.push({ track: publication.track, local: false });
      }
    }
    // Vidéo locale : l'hôte, ou un spectateur monté sur la scène.
    for (const publication of room.localParticipant.trackPublications.values()) {
      if (publication.track?.kind === Track.Kind.Video && !publication.isMuted) next.push({ track: publication.track, local: true });
    }
    setTracks(next);
  }, []);

  useEffect(() => {
    let active = true;
    let room;
    const connect = async () => {
      try {
        if (!roomName) throw new Error('Salle live introuvable.');
        if (!livekitConfig?.url) throw new Error('Serveur LiveKit indisponible.');
        setStatus('Obtention du jeton sécurisé…');
        const response = await backendPost('/calls/live-token', { roomName, isHost: Boolean(isHost) });
        if (!response?.token) throw new Error('Le serveur n’a pas fourni de jeton LiveKit.');
        room = new Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        setLiveRoom(room);
        const refresh = () => { if (active) refreshTracks(room); };
        room.on(RoomEvent.TrackSubscribed, refresh);
        room.on(RoomEvent.TrackUnsubscribed, refresh);
        room.on(RoomEvent.ParticipantConnected, refresh);
        room.on(RoomEvent.ParticipantDisconnected, refresh);
        room.on(RoomEvent.LocalTrackPublished, refresh);
        room.on(RoomEvent.LocalTrackUnpublished, refresh);
        room.on(RoomEvent.TrackMuted, refresh);
        room.on(RoomEvent.TrackUnmuted, refresh);
        room.on(RoomEvent.Disconnected, () => { if (active) setStatus('Connexion interrompue.'); });
        setStatus('Connexion au live…');
        await room.connect(response.serverUrl || livekitConfig.url, response.token, { autoSubscribe: true });
        if (!active) { await room.disconnect(); return; }
        if (isHost) {
          await room.localParticipant.setMicrophoneEnabled(true);
          await room.localParticipant.setCameraEnabled(true);
        }
        refreshTracks(room);
        setStatus(isHost ? 'Vous diffusez en direct' : 'Vous regardez le live');
      } catch (e) {
        await room?.disconnect().catch(() => {});
        if (roomRef.current === room) roomRef.current = null;
        if (isHost && callSessionId) {
          await supabase.from('call_sessions')
            .update({ status: 'ended', ended_at: new Date().toISOString() })
            .eq('id', callSessionId)
            .eq('status', 'started');
        }
        if (active) {
          setError(e?.message || 'Impossible de rejoindre le live.');
          setStatus('Échec de connexion');
        }
      }
    };
    connect();
    return () => {
      active = false;
      if (isHost && callSessionId) supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', callSessionId).then(() => {});
      room?.disconnect().catch(() => {});
      roomRef.current = null;
    };
  }, [callSessionId, isHost, refreshTracks, roomName]);

  const leave = useCallback(async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      if (isHost && callSessionId) {
        const { error: updateError } = await supabase.from('call_sessions')
          .update({ status: 'ended', ended_at: new Date().toISOString() })
          .eq('id', callSessionId)
          .eq('status', 'started');
        if (updateError) console.warn('Live end status update failed:', updateError.message);
      }
      await roomRef.current?.disconnect().catch(() => {});
    } finally {
      roomRef.current = null;
      navigation.goBack();
    }
  }, [callSessionId, isHost, leaving, navigation]);

  const toggleMic = async () => {
    const next = !muted;
    try {
      await roomRef.current?.localParticipant.setMicrophoneEnabled(!next);
      setMuted(next);
    } catch (e) { setError(e?.message || 'Impossible de modifier le microphone.'); }
  };

  const toggleCamera = async () => {
    const next = !cameraEnabled;
    try {
      await roomRef.current?.localParticipant.setCameraEnabled(next);
      setCameraEnabled(next);
      if (roomRef.current) refreshTracks(roomRef.current);
    } catch (e) { setError(e?.message || 'Impossible de modifier la caméra.'); }
  };

  const videos = tracks.filter(({ track }) => track.kind === Track.Kind.Video).slice(0, 6);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.liveBadge}>● EN DIRECT</Text>
          <Text style={styles.subTitle}>{status}</Text>
        </View>
        <TouchableOpacity style={styles.leave} onPress={leave} disabled={leaving}>
          <Text style={styles.buttonText}>{leaving ? 'Sortie…' : 'Quitter'}</Text>
        </TouchableOpacity>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.stageWrap}>
        <View style={styles.stage}>
          {videos.map(({ track, local }, index) => (
            <View key={track.sid || index} style={[styles.tile, { width: videos.length > 2 ? '50%' : '100%', height: `${100 / Math.max(1, videos.length > 2 ? Math.ceil(videos.length / 2) : videos.length)}%` }]}>
              <BrowserTrack track={track} muted={local} />
            </View>
          ))}
          {!videos.length && <Text style={styles.waiting}>En attente du flux vidéo…</Text>}
        </View>
        {liveRoom ? <LiveInteractions room={liveRoom} roomName={roomName} isHost={isHost} onEnded={onEnded} /> : null}
      </View>
      <View style={styles.audio}>
        {tracks.filter(({ track }) => track.kind === Track.Kind.Audio).map(({ track }, index) => (
          <BrowserTrack key={track.sid || index} track={track} />
        ))}
      </View>
      <View style={styles.controls}>
        {isHost ? (
          <>
            <TouchableOpacity style={styles.control} onPress={toggleMic}>
              <Text style={styles.buttonText}>{muted ? 'Activer le micro' : 'Couper le micro'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.control} onPress={toggleCamera}>
              <Text style={styles.buttonText}>{cameraEnabled ? 'Couper la caméra' : 'Activer la caméra'}</Text>
            </TouchableOpacity>
          </>
        ) : null}
        <TouchableOpacity style={styles.end} onPress={leave} disabled={leaving}>
          <Text style={styles.buttonText}>Terminer</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0e1c', padding: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  liveBadge: { color: '#ff385c', fontWeight: '900', fontSize: 15 },
  subTitle: { color: '#aaa', fontSize: 13, marginTop: 4 },
  leave: { backgroundColor: '#222a45', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  stageWrap: { flex: 1, position: 'relative', borderRadius: 14, overflow: 'hidden', backgroundColor: '#171d33' },
  stage: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center' },
  tile: { padding: 1 },
  video: { width: '100%', height: '100%', backgroundColor: '#171d33', objectFit: 'cover' },
  hiddenAudio: { width: 1, height: 1, opacity: 0 },
  waiting: { color: '#bbb', textAlign: 'center' },
  audio: { height: 1, overflow: 'hidden' },
  controls: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 10, paddingVertical: 18 },
  control: { backgroundColor: '#222a45', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  end: { backgroundColor: '#b91c1c', borderRadius: 24, paddingHorizontal: 18, paddingVertical: 12 },
  buttonText: { color: '#fff', fontWeight: '700' },
  error: { color: '#fecaca', textAlign: 'center', padding: 10 },
});
