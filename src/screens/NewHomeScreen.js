import { useMemo } from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';

const COLORS = {
  background: '#090A10',
  surface: '#12141E',
  surfaceSoft: '#191C29',
  border: 'rgba(255,255,255,0.08)',
  text: '#F7F7FB',
  muted: '#9296A8',
  accent: '#8B72F8',
  accentSoft: 'rgba(139,114,248,0.16)',
};

function Shortcut({ icon, title, subtitle }) {
  return (
    <View style={styles.shortcut}>
      <View style={styles.shortcutIcon}><Text style={styles.shortcutEmoji}>{icon}</Text></View>
      <Text style={styles.shortcutTitle}>{title}</Text>
      <Text style={styles.shortcutSubtitle}>{subtitle}</Text>
    </View>
  );
}

export default function NewHomeScreen() {
  const { user, profile, signOut } = useAuth();
  const displayName = profile?.name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Bienvenue';
  const initials = useMemo(
    () => displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'M',
    [displayName]
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.background} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>m</Text></View>
            <Text style={styles.brandName}>meetly</Text>
          </View>
          <View style={styles.headerRight}>
            <View style={styles.onlineDot} />
            <View style={styles.avatar}><Text style={styles.avatarText}>{initials}</Text></View>
          </View>
        </View>

        <View style={styles.greetingBlock}>
          <Text style={styles.eyebrow}>VOTRE ESPACE, À VOTRE RYTHME</Text>
          <Text style={styles.greeting}>Bonjour, <Text style={styles.greetingName}>{displayName.split(' ')[0]}</Text></Text>
          <Text style={styles.intro}>Ravi de vous retrouver. Votre nouvel espace Meetly commence ici.</Text>
        </View>

        <View style={styles.hero}>
          <View style={styles.heroGlow} />
          <View style={styles.heroTop}>
            <View style={styles.heroTag}><View style={styles.heroTagDot} /><Text style={styles.heroTagText}>VOTRE ESPACE PERSONNEL</Text></View>
            <Text style={styles.heroSymbol}>✦</Text>
          </View>
          <Text style={styles.heroTitle}>Les bonnes{ '\n' }rencontres commencent{ '\n' }par une conversation.</Text>
          <Text style={styles.heroDescription}>Retrouvez bientôt ici vos échanges, vos proches et toutes vos activités.</Text>
          <View style={styles.heroLine}><View style={styles.heroLineFill} /></View>
          <Text style={styles.heroFootnote}>MEETLY · CONNECTER AUTREMENT</Text>
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionTitle}>Votre espace</Text>
            <Text style={styles.sectionSubtitle}>Tout ce dont vous avez besoin, au même endroit.</Text>
          </View>
          <View style={styles.sectionBadge}><Text style={styles.sectionBadgeText}>01</Text></View>
        </View>

        <View style={styles.shortcutsGrid}>
          <Shortcut icon="✉" title="Messages" subtitle="Vos conversations" />
          <Shortcut icon="◉" title="Appels" subtitle="Audio et vidéo" />
          <Shortcut icon="◎" title="Communauté" subtitle="Restez connectés" />
          <Shortcut icon="✧" title="Découvrir" subtitle="Explorez Meetly" />
        </View>

        <View style={styles.bottomNote}>
          <View style={styles.bottomNoteIcon}><Text style={styles.bottomNoteIconText}>✦</Text></View>
          <View style={styles.bottomNoteCopy}>
            <Text style={styles.bottomNoteTitle}>Un nouvel espace prend vie.</Text>
            <Text style={styles.bottomNoteText}>Nous construisons Meetly avec vous, une étape à la fois.</Text>
          </View>
        </View>

        <TouchableOpacity accessibilityRole="button" onPress={signOut} style={styles.signOut}>
          <Text style={styles.signOutText}>Se déconnecter</Text>
        </TouchableOpacity>
        <Text style={styles.version}>MEETLY · VOTRE ESPACE</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 34 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 38 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 34, height: 34, borderRadius: 12, backgroundColor: COLORS.accent, alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: '#fff', fontSize: 24, fontWeight: '900', lineHeight: 28 },
  brandName: { color: COLORS.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.8 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#50D6A0' },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: COLORS.accentSoft, borderWidth: 1, borderColor: 'rgba(139,114,248,0.45)', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#D8D0FF', fontWeight: '800', fontSize: 13 },
  greetingBlock: { marginBottom: 25 },
  eyebrow: { color: '#A99AFB', fontSize: 10, letterSpacing: 2, fontWeight: '800', marginBottom: 12 },
  greeting: { color: COLORS.text, fontSize: 31, lineHeight: 38, fontWeight: '700', letterSpacing: -1.1 },
  greetingName: { color: '#A99AFB' },
  intro: { color: COLORS.muted, fontSize: 14, lineHeight: 22, marginTop: 9, maxWidth: 310 },
  hero: { backgroundColor: '#17152A', borderRadius: 26, padding: 22, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(169,154,251,0.19)', marginBottom: 32 },
  heroGlow: { position: 'absolute', width: 210, height: 210, borderRadius: 105, backgroundColor: 'rgba(139,114,248,0.16)', top: -110, right: -65 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 28 },
  heroTag: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.07)', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 20 },
  heroTagDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#A99AFB' },
  heroTagText: { color: '#D5D0F2', fontSize: 9, letterSpacing: 1.2, fontWeight: '800' },
  heroSymbol: { color: '#B8AFFF', fontSize: 24 },
  heroTitle: { color: '#fff', fontSize: 27, lineHeight: 33, fontWeight: '800', letterSpacing: -0.8 },
  heroDescription: { color: '#B7B3CB', fontSize: 13, lineHeight: 21, marginTop: 13, maxWidth: 285 },
  heroLine: { height: 3, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 3, marginTop: 24, marginBottom: 12 },
  heroLineFill: { width: '28%', height: 3, backgroundColor: '#A99AFB', borderRadius: 3 },
  heroFootnote: { color: '#8983A7', fontSize: 9, letterSpacing: 1.5, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 },
  sectionTitle: { color: COLORS.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  sectionSubtitle: { color: COLORS.muted, fontSize: 12, marginTop: 5 },
  sectionBadge: { width: 31, height: 31, borderRadius: 11, backgroundColor: COLORS.surfaceSoft, alignItems: 'center', justifyContent: 'center' },
  sectionBadgeText: { color: '#A99AFB', fontSize: 11, fontWeight: '800' },
  shortcutsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  shortcut: { width: '48%', flexGrow: 1, minHeight: 130, backgroundColor: COLORS.surface, borderRadius: 19, borderWidth: 1, borderColor: COLORS.border, padding: 15 },
  shortcutIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: COLORS.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  shortcutEmoji: { color: '#C5B9FF', fontSize: 19, fontWeight: '700' },
  shortcutTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  shortcutSubtitle: { color: COLORS.muted, fontSize: 11, marginTop: 5 },
  bottomNote: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: '#111923', borderWidth: 1, borderColor: 'rgba(80,214,160,0.14)', padding: 15, borderRadius: 18, marginTop: 25 },
  bottomNoteIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: 'rgba(80,214,160,0.12)', alignItems: 'center', justifyContent: 'center' },
  bottomNoteIconText: { color: '#71DDB2', fontSize: 18 },
  bottomNoteCopy: { flex: 1 },
  bottomNoteTitle: { color: '#E7F7F0', fontSize: 12, fontWeight: '800' },
  bottomNoteText: { color: '#91A79E', fontSize: 11, lineHeight: 17, marginTop: 3 },
  signOut: { alignSelf: 'center', paddingVertical: 14, paddingHorizontal: 18, marginTop: 12 },
  signOutText: { color: '#9296A8', fontSize: 12, fontWeight: '700' },
  version: { textAlign: 'center', color: '#505364', fontSize: 9, letterSpacing: 2, marginTop: 3 },
});
