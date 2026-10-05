import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { subscribeDialog } from '../utils/dialog';

export default function DialogHost() {
  const { tText } = useI18n();
  const [queue, setQueue] = useState([]);

  useEffect(() => subscribeDialog((dialog) => setQueue((current) => [...current, dialog])), []);

  const current = queue[0];

  const close = useCallback((button) => {
    setQueue((items) => items.slice(1));
    if (typeof button?.onPress === 'function') setTimeout(() => button.onPress(), 0);
  }, []);

  if (!current) return null;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => close(current.buttons.find((b) => b.style === 'cancel'))}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {current.title ? <Text style={styles.title}>{tText(current.title)}</Text> : null}
          {current.message ? <Text style={styles.message}>{tText(current.message)}</Text> : null}
          <View style={styles.actions}>
            {current.buttons.map((button, index) => (
              <Pressable
                key={`${button.text}-${index}`}
                onPress={() => close(button)}
                style={[styles.button, button.style === 'destructive' && styles.destructive, button.style === 'cancel' && styles.cancel]}
              >
                <Text style={[styles.buttonText, button.style === 'cancel' && styles.cancelText]}>{tText(button.text || 'OK')}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 360, backgroundColor: '#141418', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  title: { color: '#fff', fontSize: 17, fontWeight: '800', marginBottom: 8 },
  message: { color: '#c9c9d4', fontSize: 14, lineHeight: 20, marginBottom: 18 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' },
  button: { backgroundColor: '#a613c4', paddingVertical: 10, paddingHorizontal: 18, borderRadius: 10 },
  destructive: { backgroundColor: '#dc2626' },
  cancel: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  buttonText: { color: '#fff', fontWeight: '700' },
  cancelText: { color: '#c9c9d4' },
});
