import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { useThemeStyles } from '../constants/themeStyles';

const sections = [
  {
    title: '1. Informations que nous collectons',
    paragraphs: [
      'Nous collectons plusieurs types d’informations pour fournir et améliorer notre Service.',
      'Données de compte : nom d’utilisateur, adresse e-mail, photo de profil et mot de passe lors de la création de votre compte.',
      'Contenu généré par l’utilisateur : messages, textes, médias (photos, vidéos et audios) et contenus éphémères que vous publiez ou envoyez via nos fonctionnalités de discussion et d’appel.',
      'Données d’utilisation : adresse IP, type d’appareil, système d’exploitation, identifiants uniques d’appareil, temps de connexion et pages ou écrans consultés.',
      'Fichiers journaux et témoins de connexion (cookies) : données techniques nécessaires à l’authentification et au maintien de votre session active.',
    ],
  },
  {
    title: '2. Utilisation de vos données',
    paragraphs: [
      'Nous utilisons les données collectées pour fournir et maintenir le Service, permettre l’authentification, la messagerie instantanée, les appels vidéo et audio et la gestion du profil.',
      'Nous les utilisons aussi pour améliorer l’expérience utilisateur, optimiser les performances de l’application, corriger les bugs, détecter et prévenir les fraudes, abus ou incidents de sécurité, et vous envoyer des communications relatives au Service.',
    ],
  },
  {
    title: '3. Partage des données et sous-traitants',
    paragraphs: [
      'Nous ne vendons jamais vos données personnelles à des tiers.',
      'Nous pouvons partager des données avec des prestataires de confiance pour les services d’authentification et de base de données, l’infrastructure média et temps réel, l’hébergement et le déploiement du Service.',
      'Chaque prestataire est tenu par contrat de maintenir la confidentialité et la sécurité de vos informations.',
    ],
  },
  {
    title: '4. Conservation des données',
    paragraphs: [
      'Nous conservons vos informations personnelles aussi longtemps que votre compte reste actif.',
      'Les contenus éphémères sont supprimés de nos serveurs selon la durée de vie programmée dans l’application.',
      'Si vous supprimez votre compte, vos données personnelles associées seront supprimées ou anonymisées dans un délai raisonnable, sauf obligation légale contraire.',
    ],
  },
  {
    title: '5. Sécurité des données',
    paragraphs: [
      'La sécurité de vos données est une priorité. Nous appliquons des mesures de sécurité techniques et organisationnelles appropriées, notamment le chiffrement des données en transit et au repos et des contrôles d’accès stricts, pour empêcher tout accès non autorisé, modification, divulgation ou destruction de vos informations.',
    ],
  },
  {
    title: '6. Vos droits',
    paragraphs: [
      'Selon votre juridiction, notamment le RGPD en Europe ou les lois équivalentes, vous disposez du droit d’accès, du droit de rectification, du droit à l’effacement et du droit à la portabilité de vos données personnelles.',
      'Pour exercer l’un de ces droits, contactez-nous à l’adresse e-mail indiquée ci-dessous.',
    ],
  },
  {
    title: '7. Modifications de la politique de confidentialité',
    paragraphs: [
      'Nous pouvons mettre à jour cette Politique de confidentialité de temps à autre. Nous vous informerons de toute modification en publiant la nouvelle version sur cette page et en ajustant la date de dernière mise à jour.',
    ],
  },
];

export default function PrivacyPolicyScreen({ navigation }) {
  const themeStyles = useThemeStyles();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: '#0e101a' }]}>
      <View style={[styles.header, { backgroundColor: '#0e101a' }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityLabel="Retour">
          <Text style={[styles.backIcon, themeStyles.text]}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, themeStyles.text]}>Politique de confidentialité</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[styles.updated, themeStyles.secondaryText]}>Dernière mise à jour : 22 décembre 2026</Text>
        <Text style={[styles.intro, themeStyles.text]}>
          Cette politique décrit la manière dont Meetly collecte, utilise, stocke et protège vos informations lorsque vous utilisez notre application mobile et notre site web.
        </Text>

        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={[styles.sectionTitle, themeStyles.text]}>{section.title}</Text>
            {section.paragraphs.map((paragraph) => (
              <Text key={paragraph} style={[styles.paragraph, themeStyles.secondaryText]}>{paragraph}</Text>
            ))}
          </View>
        ))}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, themeStyles.text]}>Prestataires, lives et signalements</Text>
          <Text style={[styles.paragraph, themeStyles.secondaryText]}>Prestataires : Render, Supabase, Neon, Redis, LiveKit, Tigris, Vercel et Expo ; certains traitent les données hors de votre pays. Les commentaires et réactions d’un live sont visibles des participants et ne sont pas enregistrés par Meetly. Les signalements et demandes d’assistance sont conservés pour leur traitement. Âge minimum : [À COMPLÉTER].</Text>
          <TouchableOpacity onPress={() => navigation.navigate('LegalNotice')}>
            <Text style={styles.link}>Mentions légales et suppression du compte</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, themeStyles.text]}>8. Nous contacter</Text>
          <Text style={[styles.paragraph, themeStyles.secondaryText]}>Pour toute question ou préoccupation, contactez-nous :</Text>
          <TouchableOpacity onPress={() => Linking.openURL('mailto:support@meetly01.com')}>
            <Text style={styles.link}>support@meetly01.com</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => Linking.openURL('https://portfolio-merdi.vercel.app')}>
            <Text style={styles.link}>portfolio-merdi.vercel.app</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderBottomWidth: 1 },
  backButton: { width: 36, height: 40, justifyContent: 'center' },
  backIcon: { fontSize: 30, lineHeight: 34 },
  headerTitle: { fontSize: 16, fontWeight: '700', flex: 1, textAlign: 'center' },
  headerSpacer: { width: 36 },
  content: { padding: 18, paddingBottom: 40 },
  updated: { fontSize: 12, marginBottom: 12 },
  intro: { fontSize: 14, lineHeight: 21, marginBottom: 20 },
  section: { marginBottom: 20 },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 8 },
  paragraph: { fontSize: 13, lineHeight: 20, marginBottom: 8 },
  link: { color: '#7c5cf6', fontSize: 14, paddingVertical: 5 },
});
