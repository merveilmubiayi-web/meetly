import { Image, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { useAuth } from '../contexts/AuthContext';

export default function NotFoundScreen({ navigation }) {
  const { user } = useAuth();
  const goHome = () => {
    navigation.reset({ index: 0, routes: [{ name: user ? 'HomeScreen' : 'RecentAccounts' }] });
  };

  return (
    <View style={styles.container}>
      <Image source={require('../../assets/images/logo.jpg')} style={styles.logo} accessibilityLabel="Logo Meetly" />
      <Text style={styles.code}>404</Text>
      <Text style={styles.title}>Page introuvable</Text>
      <Text style={styles.body}>Oups, cette page n’existe pas ou a été déplacée. Vérifiez le lien ou revenez à l’accueil.</Text>
      <TouchableOpacity style={styles.button} onPress={goHome} accessibilityLabel="Retour à l’accueil">
        <Text style={styles.buttonText}>{user ? 'Retour à l’accueil' : 'Retour à la connexion'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0c', alignItems: 'center', justifyContent: 'center', padding: 28 },
  logo: { width: 64, height: 64, borderRadius: 16, marginBottom: 18 },
  code: { color: '#a613c4', fontSize: 84, fontWeight: '900', letterSpacing: 4, lineHeight: 92 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 4, marginBottom: 10 },
  body: { color: '#8a8a9a', fontSize: 14, textAlign: 'center', lineHeight: 21, maxWidth: 320, marginBottom: 28 },
  button: { backgroundColor: '#a613c4', paddingVertical: 14, paddingHorizontal: 28, borderRadius: 12 },
  buttonText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
