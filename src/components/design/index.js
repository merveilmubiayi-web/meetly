// Composants communs de la refonte (utilisés écran par écran à partir du lot 2).
import React from 'react';
import { Image, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../I18nText';
import { colors, radius, space, TOUCH } from '../../constants/design';

const gradient = `linear-gradient(90deg, ${colors.accentStart}, ${colors.accentEnd})`;
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

export function ScreenHeader({ title, onBack, right }) {
  return (
    <View style={styles.header}>
      {onBack ? <TouchableOpacity style={styles.back} onPress={onBack} accessibilityLabel="Retour"><Text style={styles.backIcon}>‹</Text></TouchableOpacity> : null}
      <Text style={styles.title} numberOfLines={1}>{title}</Text>
      {right}
    </View>
  );
}

export function SearchBar(props) {
  return <TextInput style={styles.search} placeholderTextColor={colors.textSecondary} returnKeyType="search" {...props} />;
}

export function FilterPills({ options, value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
      {options.map((option) => (
        <TouchableOpacity key={option.key} style={[styles.pill, value === option.key && [styles.pillActive, gradientStyle]]} onPress={() => onChange(option.key)}>
          <Text style={[styles.pillText, value === option.key && styles.pillTextActive]}>{option.label}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

export function Card({ style, children }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Avatar({ uri, size = 48, online = false }) {
  return (
    <View style={{ width: size, height: size }}>
      <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surfaceStrong }} />
      {online ? <View style={styles.dot} /> : null}
    </View>
  );
}

export function PrimaryButton({ label, onPress, disabled, style }) {
  return (
    <TouchableOpacity style={[styles.button, gradientStyle, disabled && styles.disabled, style]} onPress={onPress} disabled={disabled}>
      <Text style={styles.buttonText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m },
  back: { width: TOUCH, height: TOUCH, justifyContent: 'center' },
  backIcon: { color: colors.text, fontSize: 32 },
  title: { flex: 1, color: colors.text, fontSize: 22, fontWeight: '800' },
  search: { minHeight: TOUCH, marginHorizontal: space.l, paddingHorizontal: space.l, borderRadius: radius.field, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.glass, color: colors.text },
  pills: { gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m },
  pill: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.l, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.glassBorder },
  pillActive: { backgroundColor: colors.accent, borderColor: 'transparent' },
  pillText: { color: colors.textSecondary, fontWeight: '600' },
  pillTextActive: { color: colors.text },
  card: { padding: space.m, borderRadius: radius.card, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: colors.glass },
  dot: { position: 'absolute', right: 0, bottom: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.background, backgroundColor: colors.online },
  button: { minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, borderRadius: radius.pill, backgroundColor: colors.accent },
  buttonText: { color: colors.text, fontWeight: '700' },
  disabled: { opacity: 0.5 },
});
