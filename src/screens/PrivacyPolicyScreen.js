import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { useThemeStyles } from '../constants/themeStyles';

const DOCUMENT_URL = 'https://meetly-meetly2.vercel.app/privacy/';

export default function DocumentScreen({ navigation }) {
  const themeStyles = useThemeStyles();
  const [openError, setOpenError] = useState(false);

  useEffect(() => {
    let active = true;
    Linking.openURL(DOCUMENT_URL).catch(() => {
      if (active) setOpenError(true);
    });
    return () => { active = false; };
  }, []);

  return (
    <SafeAreaView style={[styles.container, themeStyles.screen]}>
      <View style={styles.content}>
        <View style={styles.brand}><Text style={styles.brandText}>MEETLY</Text></View>
        <Text style={[styles.title, themeStyles.text]}>Politique de confidentialité</Text>
        <Text style={[styles.subtitle, themeStyles.secondaryText]}>Consultez la version complète et à jour de la politique de confidentialité de Meetly.</Text>
        {!openError ? (
          <View style={styles.loading}>
            <ActivityIndicator size="small" color="#d64be8" />
            <Text style={[styles.status, themeStyles.secondaryText]}>Ouverture du document officiel…</Text>
          </View>
        ) : (
          <TouchableOpacity style={styles.button} onPress={() => Linking.openURL(DOCUMENT_URL)}>
            <Text style={styles.buttonText}>Ouvrir le document</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back}>
          <Text style={[styles.backText, themeStyles.text]}>‹ Retour</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 36, gap: 18 },
  brand: { alignSelf: 'flex-start', backgroundColor: '#2b1833', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 },
  brandText: { color: '#ed9af5', fontSize: 12, fontWeight: '900', letterSpacing: 2 },
  title: { fontSize: 28, lineHeight: 35, fontWeight: '800' },
  subtitle: { fontSize: 15, lineHeight: 23 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  status: { fontSize: 14 },
  button: { marginTop: 12, alignSelf: 'flex-start', backgroundColor: '#d64be8', paddingHorizontal: 20, paddingVertical: 13, borderRadius: 12 },
  buttonText: { color: '#fff', fontWeight: '800' },
  back: { marginTop: 20, paddingVertical: 12, alignSelf: 'flex-start' },
  backText: { fontSize: 16, fontWeight: '700' },
});
