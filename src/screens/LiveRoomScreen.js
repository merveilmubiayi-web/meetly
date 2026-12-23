import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, SafeAreaView, StatusBar, StyleSheet, View } from 'react-native';
import { AudioSession, LiveKitRoom, VideoTrack, isTrackReference, useTracks } from '@livekit/react-native';
import { Room, Track } from 'livekit-client';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { backendPost } from '../services/backendApi';
import { livekitConfig } from '../config/livekit';
import { supabase } from '../lib/supabase';
import LiveInteractions from '../components/LiveInteractions';

function LiveStage({ isHost, onLeave, room, roomName, connecting, error }) {
  const [ended, setEnded] = useState(false);
  const onEnded = useCallback(() => setEnded(true), []);
  const tracks = useTracks([Track.Source.Camera]);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(isHost);

  const toggleMic = useCallback(async () => {
    const next = !muted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!next);
      setMuted(next);
    } catch (e) {
      console.warn('Live microphone toggle failed:', e?.message || e);
    }
  }, [muted, room]);

  const toggleCamera = useCallback(async () => {
    const next = !cameraEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCameraEnabled(next);
    } catch (e) {
      console.warn('Live camera toggle failed:', e?.message || e);
    }
  }, [cameraEnabled, room]);

  const videos = tracks.filter((item) => isTrackReference(item) && !item.publication?.isMuted).slice(0, 6);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#08080b" />
      <View style={styles.header}>
        <View>
          <Text style={styles.liveBadge}>● EN DIRECT</Text>
          <Text style={styles.headerSub}>{isHost ? 'Vous diffusez en direct' : 'Vous regardez un live'}</Text>
        </View>
        <TouchableOpacity style={styles.leaveTop} onPress={onLeave}><Text style={styles.leaveTopText}>Quitter</Text></TouchableOpacity>
      </View>
      {error ? <View style={styles.center}><Text style={styles.errorText}>{error}</Text></View> : null}
      {connecting ? <View style={styles.center}><ActivityIndicator color="#fff" size="large" /><Text style={styles.mutedText}>Connexion au live…</Text></View> : null}
      {ended ? <Text style={styles.errorText}>Le live est terminé.</Text> : null}
      {!connecting && !error ? (
        <KeyboardAvoidingView style={styles.stageWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.stageGrid}>
            {videos.length ? videos.map((item, index) => (
              <View key={item.publication?.trackSid || index} style={{ width: videos.length > 2 ? '50%' : '100%', height: `${100 / (videos.length > 2 ? Math.ceil(videos.length / 2) : videos.length)}%`, padding: 1 }}>
                <VideoTrack trackRef={item} style={styles.videoFill} />
              </View>
            )) : <Text style={styles.placeholderText}>En attente du flux vidéo de l’hôte…</Text>}
          </View>
          <LiveInteractions room={room} roomName={roomName} isHost={isHost} onEnded={onEnded} />
        </KeyboardAvoidingView>
      ) : null}
      <View style={styles.controls}>
        {isHost ? (
          <>
            <TouchableOpacity style={[styles.control, muted && styles.controlOff]} onPress={toggleMic}><Text style={styles.controlText}>{muted ? 'Micro coupé' : 'Micro actif'}</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.control, !cameraEnabled && styles.controlOff]} onPress={toggleCamera}><Text style={styles.controlText}>{cameraEnabled ? 'Caméra active' : 'Caméra coupée'}</Text></TouchableOpacity>
          </>
        ) : null}
        <TouchableOpacity style={[styles.control, styles.endControl]} onPress={onLeave}><Text style={styles.controlText}>Terminer</Text></TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

export default function LiveRoomScreen({ navigation, route }) {
  const { room: roomName, isHost = false, callSessionId = null } = route?.params || {};
  const [token, setToken] = useState(null);
  const [serverUrl, setServerUrl] = useState(livekitConfig.url);
  const [connecting, setConnecting] = useState(true);
  const [error, setError] = useState(null);
  const room = useMemo(() => new Room({ adaptiveStream: true, dynacast: true }), []);

  useEffect(() => {
    let active = true;
    const connect = async () => {
      try {
        if (!roomName) throw new Error('Salle live introuvable.');
        if (isHost) {
          const permission = await requestRecordingPermissionsAsync();
          if (!permission.granted) throw new Error('Autorisez le microphone pour démarrer le live.');
        }
        await AudioSession.startAudioSession();
        const response = await backendPost('/calls/live-token', { roomName, isHost: Boolean(isHost) });
        if (!response?.token) throw new Error('Le serveur n’a pas fourni de jeton LiveKit.');
        if (active) {
          setServerUrl(response.serverUrl || livekitConfig.url);
          setToken(response.token);
        }
      } catch (e) {
        await AudioSession.stopAudioSession().catch(() => {});
        if (isHost && callSessionId) {
          await supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', callSessionId);
        }
        if (active) setError(e?.message || 'Impossible de rejoindre le live.');
      } finally {
        if (active) setConnecting(false);
      }
    };
    connect();
    return () => {
      active = false;
      // Retour arrière Android / geste : clore aussi le live, sinon il reste « fantôme ».
      if (isHost && callSessionId) supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', callSessionId).then(() => {});
      room.disconnect().catch(() => {});
      AudioSession.stopAudioSession().catch(() => {});
    };
  }, [callSessionId, isHost, room, roomName]);

  const leave = useCallback(async () => {
    try {
      if (isHost && callSessionId) {
        const { error: updateError } = await supabase
          .from('call_sessions')
          .update({ status: 'ended', ended_at: new Date().toISOString() })
          .eq('id', callSessionId);
        if (updateError) console.warn('Live end status update failed:', updateError.message);
      }
      await room.disconnect();
      await AudioSession.stopAudioSession().catch(() => {});
      navigation.goBack();
    } catch (e) {
      console.warn('Live leave failed:', e?.message || e);
      await AudioSession.stopAudioSession().catch(() => {});
      navigation.goBack();
    }
  }, [callSessionId, isHost, navigation, room]);

  if (error) {
    return <SafeAreaView style={styles.container}><View style={styles.center}><Text style={styles.errorText}>{error}</Text><TouchableOpacity style={styles.retry} onPress={() => navigation.goBack()}><Text style={styles.controlText}>Retour</Text></TouchableOpacity></View></SafeAreaView>;
  }

  if (!token) {
    return <SafeAreaView style={styles.container}><View style={styles.center}><ActivityIndicator color="#fff" size="large" /><Text style={styles.mutedText}>Préparation du live…</Text></View></SafeAreaView>;
  }

  return (
    <LiveKitRoom
      room={room}
      serverUrl={serverUrl}
      token={token}
      connect={Boolean(token)}
      audio={Boolean(isHost)}
      video={Boolean(isHost)}
      options={{ adaptiveStream: true, dynacast: true }}
      onError={(e) => {
        AudioSession.stopAudioSession().catch(() => {});
        setError(e?.message || 'Erreur de connexion au live.');
        if (isHost && callSessionId) {
          supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', callSessionId).then(() => {});
        }
      }}
    >
      <LiveStage isHost={isHost} onLeave={leave} room={room} roomName={roomName} connecting={connecting} error={error} />
    </LiveKitRoom>
  );
}

const styles = StyleSheet.create({
  stageWrap: { flex: 1, position: 'relative', overflow: 'hidden' },
  stageGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center' },
  videoFill: { width: '100%', height: '100%' },
  container: { flex: 1, backgroundColor: '#08080b' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14 },
  liveBadge: { color: '#ff385c', fontWeight: '900', fontSize: 15 },
  headerSub: { color: '#a1a1aa', fontSize: 12, marginTop: 3 },
  leaveTop: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#27272a' },
  leaveTopText: { color: '#fff', fontWeight: '700' },
  stageList: { flexGrow: 1, justifyContent: 'center', padding: 8 },
  videoTile: { width: '100%', height: 320, backgroundColor: '#111827', borderRadius: 16, overflow: 'hidden', marginBottom: 8 },
  videoPlaceholder: { minHeight: 280, borderRadius: 16, backgroundColor: '#15151b', alignItems: 'center', justifyContent: 'center', margin: 8, padding: 24 },
  placeholderText: { color: '#c4c4ce', textAlign: 'center' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 14 },
  mutedText: { color: '#aaa', marginTop: 12 },
  errorText: { color: '#fecaca', textAlign: 'center', fontSize: 15 },
  controls: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 12, padding: 18, paddingBottom: 28 },
  control: { paddingHorizontal: 18, paddingVertical: 13, borderRadius: 24, backgroundColor: '#292932' },
  controlOff: { backgroundColor: '#7f1d1d' },
  endControl: { backgroundColor: '#b91c1c' },
  controlText: { color: '#fff', fontWeight: '700' },
  retry: { padding: 12, backgroundColor: '#a613c4', borderRadius: 12 },
});
