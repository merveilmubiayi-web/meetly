import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { useThemeStyles } from '../constants/themeStyles';
import { supabase } from '../lib/supabase';

export default function LiveStreamScreen({ navigation }) {
  const localizedAlert = useI18nAlert();
  const themeStyles = useThemeStyles();
  const [starting, setStarting] = useState(false);
  const start = async () => {
    setStarting(true);
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) throw new Error('Connexion requise');

      await supabase.from('call_sessions')
        .update({ status: 'ended', ended_at: new Date().toISOString() })
        .eq('initiated_by', user.id)
        .eq('call_type', 'live')
        .eq('status', 'started')
        .lte('expires_at', new Date().toISOString());

      const room = `live_${Crypto.randomUUID()}`;
      const { data: session, error: sessionError } = await supabase
        .from('call_sessions')
        .insert({ room_name: room, initiated_by: user.id, call_type: 'live', status: 'started' })
        .select('id')
        .single();
      if (sessionError) throw sessionError;

      navigation.replace('LiveRoomScreen', { room, isHost: true, callSessionId: session.id });
    } catch (error) {
      localizedAlert('Live indisponible', error.message);
    } finally {
      setStarting(false);
    }
  };
  return <View style={[styles.container, themeStyles.screen]}><Text style={[styles.title, themeStyles.text]}>Démarrer un live</Text><Text style={[styles.text, themeStyles.secondaryText]}>Le flux vidéo est transporté par LiveKit.</Text><TouchableOpacity style={styles.button} onPress={start} disabled={starting}><Text style={styles.buttonText}>{starting ? 'Connexion...' : 'Démarrer le live'}</Text></TouchableOpacity></View>;
}
const styles = StyleSheet.create({ container: { flex: 1, backgroundColor: '#0d1224', justifyContent: 'center', padding: 24 }, title: { color: '#fff', fontSize: 26, fontWeight: '800', marginBottom: 12 }, text: { color: '#aaa', marginBottom: 20 }, button: { backgroundColor: '#7c5ce8', padding: 15, borderRadius: 10, alignItems: 'center' }, buttonText: { color: '#fff', fontWeight: '700' } });
