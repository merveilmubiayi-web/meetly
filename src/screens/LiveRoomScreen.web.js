import React, { useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { requestLiveKitToken } from '../config/api';
import { supabase } from '../lib/supabase';

export default function LiveRoomScreen({ navigation, route }) {
  const { room, isHost = false, callSessionId = null } = route?.params || {};
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('La diffusion audio/vidéo en direct nécessite l’application mobile Meetly.');
  useEffect(() => {
    let active = true;
    if (room) requestLiveKitToken(room).then(() => {
      if (active) setError('Le lecteur de live est disponible dans l’application mobile Meetly.');
    }).catch((e) => {
      if (active) setError(e?.message || 'Live indisponible.');
    }).finally(() => { if (active) setLoading(false); });
    else setLoading(false);
    return () => { active = false; };
  }, [room]);
  const leave = async () => {
    if (isHost && callSessionId) {
      await supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', callSessionId);
    }
    navigation.goBack();
  };
  return <SafeAreaView style={styles.container}><View style={styles.content}>{loading ? <ActivityIndicator color="#a613c4" /> : null}<Text style={styles.message}>{error}</Text><TouchableOpacity style={styles.button} onPress={leave}><Text style={styles.buttonText}>Retour</Text></TouchableOpacity></View></SafeAreaView>;
}
const styles = StyleSheet.create({ container: { flex: 1, backgroundColor: '#08080b' }, content: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 18 }, message: { color: '#fff', textAlign: 'center', fontSize: 16 }, button: { backgroundColor: '#a613c4', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24 }, buttonText: { color: '#fff', fontWeight: '700' } });
