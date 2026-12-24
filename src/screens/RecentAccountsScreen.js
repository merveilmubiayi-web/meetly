import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { AuthLayout, LegalFooter, PrimaryButton, styles } from './authShared';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { getAvatarUri } from '../constants/assets';

const RECENT_ACCOUNTS_KEY = '@meetly/recent-accounts';

export default function RecentAccountsScreen({ navigation }) {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadAccounts = useCallback(async () => {
    try {
      const stored = await AsyncStorage.getItem(RECENT_ACCOUNTS_KEY);
      setAccounts(stored ? JSON.parse(stored) : []);
    } catch {
      setAccounts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', loadAccounts);
    return unsubscribe;
  }, [loadAccounts, navigation]);

  return (
    <AuthLayout title="Ravi de vous revoir" subtitle="Choisissez un compte pour continuer">
      {loading ? <ActivityIndicator color="#a855f7" /> : accounts.length ? accounts.map((account) => (
        <TouchableOpacity key={account.email} style={own.row} onPress={() => navigation.navigate('LoginScreen', { email: account.email })}>
          <Image source={{ uri: getAvatarUri(account.avatarUrl, account.name) }} style={own.avatar} />
          <View style={own.info}>
            <Text style={own.name} numberOfLines={1} translate={false}>{account.name}</Text>
            <Text style={own.email} numberOfLines={1} translate={false}>{account.email}</Text>
          </View>
          <Text style={own.arrow} translate={false}>›</Text>
        </TouchableOpacity>
      )) : <Text style={own.empty}>Aucun compte récemment utilisé</Text>}

      <View style={own.actions}>
        <PrimaryButton onPress={() => navigation.navigate('LoginScreen')}>
          <Text style={styles.primaryText}>Utiliser un autre compte</Text>
        </PrimaryButton>
        <TouchableOpacity style={styles.bottom} onPress={() => navigation.navigate('Register')}>
          <Text style={styles.bottomText}>Nouveau sur Meetly ? <Text style={styles.link}>Créer un compte</Text></Text>
        </TouchableOpacity>
      </View>
      <LegalFooter />
    </AuthLayout>
  );
}

const own = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, marginBottom: 12, borderRadius: 16, borderWidth: 1, borderColor: '#2c3145', backgroundColor: '#181a25' },
  avatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: '#8b5cf6' },
  info: { flex: 1, minWidth: 0 },
  name: { color: '#fff', fontSize: 16, fontWeight: '700' },
  email: { color: '#8f95a8', fontSize: 13, marginTop: 2 },
  arrow: { color: '#a873f8', fontSize: 28 },
  empty: { color: '#8f95a8', textAlign: 'center', marginVertical: 20 },
  actions: { marginTop: 12 },
});