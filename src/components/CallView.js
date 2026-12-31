// Interface d'appel (maquettes « Appel audio » et « Appel vidéo »), partagée mobile et web.
import React, { useEffect, useState } from 'react';
import { Image, Platform, SafeAreaView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ConnectionQuality, RoomEvent, Track } from 'livekit-client';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { getAvatarUri } from '../constants/assets';
import InvitePicker from './InvitePicker';

const ICONS = {
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0 M12 18v3',
  speaker: 'M4 9h4l5-4v14l-5-4H4z M16 9a4 4 0 0 1 0 6 M18.5 6.5a8 8 0 0 1 0 11',
  camera: 'M3 7h12v10H3z M15 10l6-3v10l-6-3',
  message: 'M12 4c5 0 9 3 9 7s-4 7-9 7c-1 0-2 0-3-.5L4 19l1.5-3.500C4 14 3 13 3 11c0-4 4-7 9-7z',
  hangup: 'M3 14c5-5 13-5 18 0l-2.500 2.500-3.500-1.500v-3a12 12 0 0 0-6 0v3l-3.500 1.500z',
  invite: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z M3 20c0-3.500 3-5 6-5s6 1.500 6 5 M18 8v6 M15 11h6',
  flip: 'M4 12a8 8 0 0 1 14-5l2 2 M20 4v5h-5 M20 12a8 8 0 0 1-14 5l-2-2 M4 20v-5h5',
  back: 'M15 5l-7 7 7 7',
};

function Icon({ name, size = 24, color = '#fff' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={ICONS[name]} stroke={color} strokeWidth={1.9} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const time = (total) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

export default function CallView({ mode, room, recipientId, fallbackName, connected, statusText, seconds, video, hasVideo,
  muted, cameraOn, speakerOn, onMute, onCamera, onSpeaker, onHangup, navigation, ended, callId }) {
  const alert = useI18nAlert();
  const { user } = useAuth();
  const [peer, setPeer] = useState(null);
  const [remoteId, setRemoteId] = useState(null);
  const [isFriend, setIsFriend] = useState(false);
  const [poor, setPoor] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [beat, setBeat] = useState(0);
  const [facing, setFacing] = useState('user');
  const peerId = recipientId || remoteId;
  const [inviting, setInviting] = useState(false);
  const addPerson = () => {
    if (mode === 'video') alert('Meetly', 'L’ajout de personnes est réservé aux appels audio.');
    else if (!connected || !callId) alert('Meetly', 'Attendez que l’appel soit connecté.');
    else setInviting(true);
  };
  const speaker = onSpeaker || (() => alert('Haut-parleur', 'Le son est géré par votre appareil.'));
  const soon = () => alert('Meetly', 'Cette option sera bientôt disponible.');

  // Pour la personne appelée, l'identité du correspondant vient de la salle.
  useEffect(() => {
    if (!room) return undefined;
    const read = () => setRemoteId([...room.remoteParticipants.values()][0]?.identity || null);
    const quality = (value, participant) => {
      if (participant?.identity === room.localParticipant.identity) setPoor(value === ConnectionQuality.Poor || value === ConnectionQuality.Lost);
    };
    const speakers = (list) => setSpeaking(list.length > 0);
    read();
    const timer = setInterval(read, 2000);
    room.on(RoomEvent.ConnectionQualityChanged, quality);
    room.on(RoomEvent.ActiveSpeakersChanged, speakers);
    return () => {
      clearInterval(timer);
      room.off(RoomEvent.ConnectionQualityChanged, quality);
      room.off(RoomEvent.ActiveSpeakersChanged, speakers);
    };
  }, [room]);

  useEffect(() => {
    if (!peerId) return undefined;
    let active = true;
    supabase.from('profiles').select('name, username, avatar_url').eq('id', peerId).maybeSingle().then(async ({ data }) => {
      const avatar = await resolveMediaReference(data?.avatar_url || null).catch(() => null);
      if (active && data) setPeer({ name: data.name || data.username, avatar });
    });
    supabase.rpc('get_relationship_state', { p_other_user: peerId }).then(({ data }) => {
      const state = Array.isArray(data) ? data[0] : data;
      if (active) setIsFriend(Boolean(state?.is_friend));
    });
    return () => { active = false; };
  }, [peerId, user?.id]);

  useEffect(() => {
    if (!speaking) return undefined;
    const timer = setInterval(() => setBeat((value) => value + 1), 180);
    return () => clearInterval(timer);
  }, [speaking]);

  const name = peer?.name || fallbackName || 'Correspondant';
  const flip = async () => {
    const next = facing === 'user' ? 'environment' : 'user';
    try {
      const track = room?.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
      if (!track) return;
      await track.restartTrack({ facingMode: next });
      setFacing(next);
    } catch {
      alert('Caméra', 'Impossible de retourner la caméra.');
    }
  };
  const openChat = () => {
    if (!peerId) return;
    // « push » garde l'écran d'appel ouvert derrière la conversation.
    (navigation.push || navigation.navigate)('ChatScreen', { recipientId: peerId });
  };

  const control = (icon, label, onPress, style) => (
    <TouchableOpacity style={styles.control} onPress={onPress} accessibilityLabel={label}>
      <View style={[styles.circle, style]}><Icon name={icon} /></View>
      <Text style={styles.controlLabel} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
  const badge = connected ? <Text style={styles.badge}>● En appel • {time(seconds)}</Text> : null;
  const friend = isFriend ? <Text style={styles.friend}>✓ Ami</Text> : null;
  const signal = connected ? <Text style={styles.signal}>{poor ? 'Connexion faible' : 'Connexion stable'} • {mode === 'video' ? 'HD' : 'Audio HD'}</Text> : null;

  return (
    <SafeAreaView style={styles.container}>
      {hasVideo ? <View style={StyleSheet.absoluteFill}>{video}</View> : null}
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerButton} onPress={onHangup} accessibilityLabel="Raccrocher et revenir"><Icon name="back" /></TouchableOpacity>
        <View style={styles.headerTitle}>
          <Text style={styles.title}>{mode === 'video' ? 'Appel Vidéo' : 'Appel Audio'}</Text>
          <Text style={styles.subtitle}>Appel MEETLY</Text>
        </View>
        <TouchableOpacity style={styles.headerButton} onPress={addPerson} accessibilityLabel="Ajouter une personne"><Icon name="invite" /></TouchableOpacity>
        <TouchableOpacity style={styles.headerButton} onPress={hasVideo ? flip : soon} accessibilityLabel={hasVideo ? 'Retourner la caméra' : 'Plus d’options'}>
          {hasVideo ? <Icon name="flip" /> : <Text style={styles.more} translate={false}>•••</Text>}
        </TouchableOpacity>
      </View>

      {hasVideo ? (
        <View style={styles.videoInfo} pointerEvents="none">
          {badge}
          <View style={styles.nameRow}><Text style={styles.videoName} translate={false}>{name}</Text>{friend}</View>
          <Text style={styles.videoStatus}>{statusText}</Text>
        </View>
      ) : (
        <View style={styles.center}>
          <View style={styles.badgeRow}>{badge}</View>
          <View style={[styles.ring, styles.ring3]}><View style={[styles.ring, styles.ring2]}><View style={[styles.ring, styles.ring1]}>
            <Image source={{ uri: getAvatarUri(peer?.avatar, name) }} style={styles.avatar} />
          </View></View></View>
          <View style={styles.nameRow}><Text style={styles.name} translate={false}>{name}</Text>{friend}</View>
          <Text style={styles.status}>{statusText}</Text>
          {signal}
          <View style={styles.wave}>
            {Array.from({ length: 36 }, (_, index) => (
              <View key={index} style={[styles.bar, { height: speaking ? 6 + ((index * 7 + beat * 5) % 26) : 4 }]} />
            ))}
          </View>
        </View>
      )}

      {hasVideo ? <View style={styles.videoSignal} pointerEvents="none">{signal}</View> : null}
      {!ended ? (
        <View style={styles.panel}>
          <View style={styles.row}>
            {control('mic', muted ? 'Activer' : 'Muet', onMute, muted && styles.circleActive)}
            {hasVideo || mode === 'video' ? control('camera', 'Caméra', onCamera, !cameraOn && styles.circleActive) : control('speaker', 'Haut-parleur', speaker, speakerOn && styles.circleActive)}
            {hasVideo || mode === 'video' ? control('speaker', 'Haut-parleur', speaker, speakerOn && styles.circleActive) : control('camera', 'Vidéo', onCamera, cameraOn && styles.circleActive)}
          </View>
          <View style={styles.row}>
            {control('message', 'Message', openChat)}
            {control('hangup', 'Raccrocher', onHangup, styles.circleHangup)}
            {control('invite', 'Inviter', addPerson)}
          </View>
        </View>
      ) : null}
      {inviting ? <InvitePicker callId={callId} onClose={() => setInviting(false)} /> : null}
    </SafeAreaView>
  );
}

const glass = 'rgba(23,26,40,0.72)';
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101a' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingTop: Platform.OS === 'android' ? 32 : 6, paddingBottom: 8, backgroundColor: 'rgba(14,16,26,0.55)' },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, alignItems: 'center', paddingLeft: 44 },
  title: { color: '#fff', fontSize: 18, fontWeight: '800' },
  subtitle: { color: '#8f95a8', fontSize: 13 },
  more: { color: '#fff', fontSize: 16, fontWeight: '900' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  badgeRow: { position: 'absolute', top: 10, left: 14 },
  badge: { alignSelf: 'flex-start', color: '#4ade80', fontSize: 12, fontWeight: '700', backgroundColor: 'rgba(34,197,94,0.14)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  ring: { alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1 },
  ring3: { width: 250, height: 250, borderColor: 'rgba(139,92,246,0.15)' },
  ring2: { width: 214, height: 214, borderColor: 'rgba(139,92,246,0.35)' },
  ring1: { width: 180, height: 180, borderWidth: 3, borderColor: '#8b5cf6' },
  avatar: { width: 156, height: 156, borderRadius: 78, backgroundColor: '#222a45' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  name: { color: '#fff', fontSize: 24, fontWeight: '800' },
  friend: { color: '#c4b5fd', fontSize: 12, fontWeight: '700', backgroundColor: 'rgba(139,92,246,0.22)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  status: { color: '#b8bccd', fontSize: 16, marginTop: 6 },
  signal: { color: '#8f95a8', fontSize: 12, marginTop: 6 },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 40, marginTop: 18 },
  bar: { width: 3, borderRadius: 2, backgroundColor: '#8b5cf6' },
  videoInfo: { position: 'absolute', top: 92, left: 14, right: 130 },
  videoName: { color: '#fff', fontSize: 20, fontWeight: '800' },
  videoStatus: { color: '#e5e7f0', fontSize: 13, marginTop: 3 },
  videoSignal: { position: 'absolute', right: 16, bottom: 236 },
  panel: { marginHorizontal: 12, marginBottom: 14, marginTop: 'auto', padding: 14, gap: 12, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(139,92,246,0.25)', backgroundColor: glass, width: '94%', maxWidth: 460, alignSelf: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-around' },
  control: { alignItems: 'center', width: 92 },
  circle: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  circleActive: { backgroundColor: 'rgba(139,92,246,0.55)' },
  circleHangup: { backgroundColor: '#ef4444' },
  controlLabel: { color: '#fff', fontSize: 12, marginTop: 6 },
});