import { useEffect, useMemo, useState } from 'react';
import { FlatList, Modal, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "./I18nText";
import { SafeAreaView } from 'react-native-safe-area-context';
import { LANGUAGES } from '../constants/languages';
import { useThemeStyles } from '../constants/themeStyles';
import { useI18n } from '../i18n/I18nContext';
import { translationApi } from '../services/translationApi';

const STATIC_LANGUAGE_CODES = ['fr', 'en', 'es', 'pt', 'de', 'it', 'ar'];

function CountryFlag({ code }) {
  const frame = { width: 30, height: 20, viewBox: '0 0 30 20' };

  if (code === 'fr') return <Svg {...frame}><Rect width="10" height="20" fill="#002395" /><Rect x="10" width="10" height="20" fill="#fff" /><Rect x="20" width="10" height="20" fill="#ed2939" /></Svg>;
  if (code === 'en') return <Svg {...frame}><Rect width="30" height="20" fill="#012169" /><Line x1="0" y1="0" x2="30" y2="20" stroke="#fff" strokeWidth="5" /><Line x1="30" y1="0" x2="0" y2="20" stroke="#fff" strokeWidth="5" /><Line x1="0" y1="0" x2="30" y2="20" stroke="#c8102e" strokeWidth="2" /><Line x1="30" y1="0" x2="0" y2="20" stroke="#c8102e" strokeWidth="2" /><Rect x="12" width="6" height="20" fill="#fff" /><Rect y="7" width="30" height="6" fill="#fff" /><Rect x="13.5" width="3" height="20" fill="#c8102e" /><Rect y="8.5" width="30" height="3" fill="#c8102e" /></Svg>;
  if (code === 'es') return <Svg {...frame}><Rect width="30" height="5" fill="#aa151b" /><Rect y="5" width="30" height="10" fill="#f1bf00" /><Rect y="15" width="30" height="5" fill="#aa151b" /></Svg>;
  if (code === 'pt') return <Svg {...frame}><Rect width="12" height="20" fill="#046a38" /><Rect x="12" width="18" height="20" fill="#da291c" /><Circle cx="12" cy="10" r="3" fill="#ffcd00" /><Circle cx="12" cy="10" r="1.5" fill="#fff" /></Svg>;
  if (code === 'de') return <Svg {...frame}><Rect width="30" height="6.67" fill="#000" /><Rect y="6.67" width="30" height="6.66" fill="#d00" /><Rect y="13.33" width="30" height="6.67" fill="#ffce00" /></Svg>;
  if (code === 'it') return <Svg {...frame}><Rect width="10" height="20" fill="#009246" /><Rect x="10" width="10" height="20" fill="#fff" /><Rect x="20" width="10" height="20" fill="#ce2b37" /></Svg>;
  if (code === 'sw') return <Text style={{ fontSize: 22 }}>🇹🇿</Text>;
  if (code === 'ln') return <Text style={{ fontSize: 22 }}>🇨🇩</Text>;
  if (code === 'zh') return <Text style={{ fontSize: 22 }}>🇨🇳</Text>;
  return <Svg {...frame}><Rect width="30" height="20" fill="#006c35" /><Line x1="7" y1="13" x2="24" y2="13" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" /><Line x1="8" y1="11" x2="8" y2="14" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" /></Svg>;
}

export default function LanguagePickerModal({ visible, currentCode, onSelect, onClose }) {
  const themeStyles = useThemeStyles();
  const { t, tFormat } = useI18n();
  const [query, setQuery] = useState('');
  const [supportedLanguages, setSupportedLanguages] = useState(() => new Set(STATIC_LANGUAGE_CODES));

  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    translationApi.getSupportedLanguages()
      .then((result) => { if (active) setSupportedLanguages(new Set([...STATIC_LANGUAGE_CODES, ...(result.languages || [])])); })
      .catch(() => { if (active) setSupportedLanguages(new Set(STATIC_LANGUAGE_CODES)); });
    return () => { active = false; };
  }, [visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LANGUAGES;
    return LANGUAGES.filter((lang) => lang.name.toLowerCase().includes(q) || lang.code.toLowerCase().includes(q));
  }, [query]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent={false}>
      <SafeAreaView style={[styles.safeArea, themeStyles.screen]}>
        <View style={[styles.header, themeStyles.header]}>
          <TouchableOpacity onPress={onClose} style={styles.closeButton} accessibilityLabel="Fermer">
            <Text style={[styles.closeIcon, themeStyles.text]}>{'\u2715'}</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, themeStyles.text]}>{t('settings.languagePickerTitle')}</Text>
          <View style={{ width: 28 }} />
        </View>

        <View style={styles.searchWrap}>
          <TextInput
            style={[styles.searchInput, themeStyles.input]}
            placeholder={t('settings.languageSearchPlaceholder')}
            placeholderTextColor={themeStyles.theme.textSecondary}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
          />
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.code}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            const active = item.code === currentCode;
            const unavailable = !supportedLanguages.has(item.code);
            return (
              <TouchableOpacity
                disabled={unavailable}
                style={[styles.row, { borderColor: themeStyles.theme.border }, active && styles.rowActive, unavailable && styles.rowUnavailable]}
                onPress={() => onSelect(item.code)}
                accessibilityLabel={tFormat('Choisir {name}', { name: item.name })}
              >
                <View style={styles.flag} accessibilityLabel={`${item.name} flag`}>
                  <CountryFlag code={item.code} />
                </View>
                <Text style={[styles.langName, themeStyles.text]}>{item.name}</Text>
                {unavailable ? <Text style={styles.unavailableText}>Indisponible avec DeepL</Text> : active && <Text style={styles.check}>{'\u2713'}</Text>}
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={<Text style={[styles.empty, themeStyles.secondaryText]}>{t('settings.languageEmpty')}</Text>}
          contentContainerStyle={styles.listContent}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1 },
  closeButton: { padding: 6 },
  closeIcon: { fontSize: 18 },
  headerTitle: { fontWeight: '700', fontSize: 16 },
  searchWrap: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  searchInput: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1 },
  listContent: { paddingHorizontal: 16, paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1 },
  rowUnavailable: { opacity: 0.45 },
  unavailableText: { color: '#888', fontSize: 10 },
  rowActive: { opacity: 1 },
  flag: { width: 30, height: 20, borderRadius: 3, overflow: 'hidden', marginRight: 14 },
  langName: { fontSize: 15, fontWeight: '600', flex: 1 },
  check: { color: '#a613c4', fontSize: 18, fontWeight: '800' },
  empty: { textAlign: 'center', marginTop: 40, fontSize: 13 },
});
