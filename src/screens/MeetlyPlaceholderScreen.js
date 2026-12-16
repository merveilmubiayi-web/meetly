import { Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackIcon } from '../components/icons';

export default function MeetlyPlaceholderScreen({ navigation, route }) {
  const title = route?.params?.title || ({
    MeetlyMessages: 'Messages', MeetlyFriends: 'Amis',
    MeetlyNotifications: 'Notifications', MeetlyProfile: 'Mon profil',
    MeetlyWallet: 'Portefeuille Meetly', MeetlyVerification: 'Badge de vérification',
    MeetlyPrivacy: 'Confidentialité et sécurité', MeetlySaved: 'Publications enregistrées',
    MeetlySettings: 'Paramètres', MeetlyHelp: 'Centre d’aide',
    MeetlyDataSaver: 'Économiseur de données', MeetlyStorage: 'Stockage',
    MeetlyCreateStory: 'Créer une story', MeetlyStoryViewer: 'Story',
    MeetlyCreatePost: 'Créer une publication', MeetlyPostOptions: 'Options de publication',
    MeetlyReactions: 'Réactions', MeetlyComments: 'Commentaires',
    MeetlyShare: 'Partager', MeetlySavePost: 'Enregistrer',
    MeetlyBlockedUsers: 'Utilisateurs bloqués', MeetlyProfileVisibility: 'Visibilité du profil',
  }[route?.name] || 'MEETLY');
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} style={styles.back}><BackIcon size={23} color="#fff" /></Pressable>
        <Text style={styles.brand}>MEETLY</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>{title}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { height: 58, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.07)' },
  back: { width: 40, height: 40, justifyContent: 'center' },
  brand: { color: '#fff', fontSize: 21, fontWeight: '900', letterSpacing: 1.3 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, paddingVertical: 24 },
  title: { color: '#fff', fontSize: 24, fontWeight: '800', marginBottom: 10 },
});
