import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { useThemeStyles } from '../constants/themeStyles';
import { sendReport } from '../services/report';

// TODO avant publication : remplacer chaque [À COMPLÉTER].
const sections = [
  ['Éditeur', 'Nom ou raison sociale : [À COMPLÉTER]. Adresse : [À COMPLÉTER]. Directeur de la publication : [À COMPLÉTER]. N° d’immatriculation : [À COMPLÉTER]. Contact : support@meetly01.com.'],
  ['Hébergement et prestataires', 'Render (API), Supabase et Neon (bases de données et authentification), Upstash ou Redis (cache), LiveKit (audio, vidéo, lives), Tigris (fichiers), Vercel (web), Expo (notifications).'],
  ['Règles de la communauté', 'Sont interdits : contenus illégaux, haineux, violents, sexuels impliquant des mineurs, harcèlement, usurpation d’identité et spam. Les contenus et comptes fautifs peuvent être supprimés.'],
  ['Signalement', 'Utilisez « Signaler » sur une publication ou un live, ou écrivez à support@meetly01.com.'],
  ['Propriété intellectuelle', 'La marque et l’application Meetly appartiennent à l’éditeur. Vous conservez vos droits sur vos contenus et autorisez leur affichage dans le service.'],
  ['Droit applicable', 'Droit de la République démocratique du Congo, dont l’ordonnance-loi n° 23/010 du 13 mars 2023 portant Code du numérique, sans priver l’utilisateur des protections impératives de son pays.'],
];

export default function LegalNoticeScreen({ navigation }) {
  const themeStyles = useThemeStyles();
  const [state, setState] = useState('idle');
  const requestDeletion = async () => {
    if (state !== 'confirm') { setState('confirm'); return; }
    setState('sending');
    try {
      await sendReport('[Demande de suppression de compte et de données]');
      setState('sent');
    } catch {
      setState('error');
    }
  };
  const label = { idle: 'Demander la suppression de mon compte', confirm: 'Toucher encore pour confirmer', sending: 'Envoi…', sent: 'Demande envoyée', error: 'Échec, réessayer' }[state];
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: '#0e101a' }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <TouchableOpacity onPress={() => navigation.goBack()}><Text style={[styles.back, themeStyles.text]}>‹ Retour</Text></TouchableOpacity>
        <Text style={[styles.title, themeStyles.text]}>Mentions légales</Text>
        {sections.map(([title, body]) => (
          <View key={title} style={styles.section}>
            <Text style={[styles.heading, themeStyles.text]}>{title}</Text>
            <Text style={[styles.body, themeStyles.secondaryText]}>{body}</Text>
          </View>
        ))}
        <TouchableOpacity style={styles.danger} onPress={requestDeletion} disabled={state === 'sending' || state === 'sent'}>
          <Text style={styles.dangerText}>{label}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, gap: 16 },
  back: { fontSize: 16 },
  title: { fontSize: 22, fontWeight: '800' },
  section: { gap: 4 },
  heading: { fontSize: 16, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 21 },
  danger: { padding: 14, borderRadius: 12, backgroundColor: '#b91c1c', alignItems: 'center' },
  dangerText: { color: '#fff', fontWeight: '700' },
});
