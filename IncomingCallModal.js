import { useEffect, useState } from 'react';
import { Animated, Easing, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import { getAvatarUri } from '../constants/assets';
import { useI18n } from '../i18n/I18nContext';
import { I18nText as Text } from './I18nText';

export default function IncomingCallModal({ call, onAccept, onDecline }) {
  const [pulse] = useState(() => new Animated.Value(1));
  const { tText } = useI18n();
  useEffect(() => {
    if (!call) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.12, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [call, pulse]);

  if (!call) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={onDecline}>
      <View style={styles.container}>
        <Text style={styles.label}>{call.call_type === 'video' ? 'Appel vidéo entrant' : 'Appel vocal entrant'}</Text>
        <Animated.View style={[styles.avatarWrap, { transform: [{ scale: pulse }] }]}>
          <Image source={{ uri: getAvatarUri(call.callerAvatar, call.callerName) }} style={styles.avatar} />
        </Animated.View>
        <Text style={styles.name} translate={false}>{call.callerName || tText('Appel Meetly')}</Text>
        <Text style={styles.sub}>Meetly</Text>
        <View style={styles.actions}>
          <Pressable style={[styles.btn, styles.decline]} onPress={onDecline} accessibilityLabel={tText('Refuser')}><Text style={styles.glyph}>✕</Text><Text style={styles.btnLabel}>Refuser</Text></Pressable>
          <Pressable style={[styles.btn, styles.accept]} onPress={onAccept} accessibilityLabel={tText('Répondre')}><Text style={styles.glyph}>✆</Text><Text style={styles.btnLabel}>Répondre</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101a', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 90, paddingHorizontal: 24 },
  label: { color: '#9aa0b4', fontSize: 15, fontWeight: '600' },
  avatarWrap: { width: 160, height: 160, borderRadius: 80, borderWidth: 3, borderColor: '#7c5cf6', alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 144, height: 144, borderRadius: 72, backgroundColor: '#23273a' },
  name: { color: '#fff', fontSize: 30, fontWeight: '800', marginTop: -30 },
  sub: { color: '#9aa0b4', fontSize: 14, marginTop: -60 },
  actions: { flexDirection: 'row', gap: 70 },
  btn: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  decline: { backgroundColor: '#dc2626' },
  accept: { backgroundColor: '#22c55e' },
  glyph: { color: '#fff', fontSize: 30 },
  btnLabel: { color: '#c9c9d4', fontSize: 12, position: 'absolute', bottom: -24, width: 90, textAlign: 'center' },
});
