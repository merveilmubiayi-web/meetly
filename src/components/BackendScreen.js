import { SafeAreaView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import { useThemeStyles } from '../constants/themeStyles';

export const usd = (micros) => `${(Number(micros || 0) / 1_000_000).toFixed(2)} $`;
export const STATUS = { DRAFT: 'Brouillon', PENDING_REVIEW: 'En validation', APPROVED: 'Active', PAUSED: 'Suspendue', ENDED: 'Terminée', REJECTED: 'Refusée' };

export function Page({ title, navigation, children }) {
  const theme = useThemeStyles();
  return (
    <SafeAreaView style={[styles.screen, theme.screen]}>
      <View style={[styles.header, theme.header]}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityLabel="Retour"><Text style={[styles.backIcon, theme.text]} translate={false}>‹</Text></TouchableOpacity>
        <Text style={[styles.title, theme.text]}>{title}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">{children}</ScrollView>
    </SafeAreaView>
  );
}

export function Card({ children }) {
  const theme = useThemeStyles();
  return <View style={[styles.card, theme.card]}>{children}</View>;
}

export function Field(props) {
  const theme = useThemeStyles();
  return <TextInput placeholderTextColor="#8f95a8" autoCapitalize="none" style={[styles.input, theme.text]} {...props} />;
}

export function Button({ label, onPress, disabled, danger }) {
  return (
    <TouchableOpacity disabled={disabled} style={[styles.button, danger && styles.danger, disabled && styles.off]} onPress={onPress}>
      <Text style={styles.buttonText}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Line({ children, strong, raw }) {
  const theme = useThemeStyles();
  return <Text style={[theme.text, strong && styles.strong]} translate={!raw}>{children}</Text>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 52 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 32 },
  title: { fontSize: 16, fontWeight: '700' },
  content: { padding: 16, paddingBottom: 60 },
  card: { borderRadius: 14, padding: 14, marginBottom: 12 },
  input: { borderWidth: 1, borderColor: '#8f95a8', borderRadius: 10, padding: 10, marginTop: 8 },
  button: { backgroundColor: '#7c5ce8', borderRadius: 10, paddingVertical: 10, alignItems: 'center', marginTop: 8 },
  danger: { backgroundColor: '#b91c1c' },
  off: { opacity: 0.5 },
  buttonText: { color: '#fff', fontWeight: '700' },
  strong: { fontWeight: '800' },
});
