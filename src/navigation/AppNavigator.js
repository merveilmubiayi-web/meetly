import { CommonActions, createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { useEffect, useState } from 'react';
import { useObserve } from 'expo-observe';
import { Animated, Linking, Platform, StyleSheet, View } from 'react-native';
import BottomTabBar from '../components/BottomTabBar';
import MeetlySplash from '../components/MeetlySplash';
import CallAndPushHost from '../components/CallAndPushHost';
import { useFonts } from 'expo-font';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import { useThemeMode } from '../contexts/ThemeContext';

import AccountSettingsScreen from '../screens/AccountSettingsScreen';
import BlockedUsersScreen from '../screens/BlockedUsersScreen';
import CertificationsScreen from '../screens/CertificationsScreen';
import ChatListScreen from '../screens/ChatListScreen';
import ChatScreen from '../screens/ChatScreen';
import CallScreen from '../screens/CallScreen';
import CreateGroupScreen from '../screens/CreateGroupScreen';
import FriendsScreen from '../screens/FriendsScreen';
import HelpScreen from '../screens/HelpScreen';
import HomeScreen from '../screens/HomeScreen';
import GroupChatScreen from '../screens/GroupChatScreen';
import GroupInfoScreen from '../screens/GroupInfoScreen';
import LiveCallScreen from '../screens/LiveCallScreen';
import LiveRoomScreen from '../screens/LiveRoomScreen';
import LiveStreamScreen from '../screens/LiveStreamScreen';
import LiveViewerScreen from '../screens/LiveViewerScreen';
import LoginScreen from '../screens/LoginScreen';
import { supabase } from '../lib/supabase';
import PasswordResetNewPasswordScreen from '../screens/PasswordResetNewPasswordScreen';
import NotificationScreen from '../screens/NotificationScreen';
import ProfileScreen from '../screens/ProfileScreen';
import ProfileVisibilityScreen from '../screens/ProfileVisibilityScreen';
import PrivacyPolicyScreen from '../screens/PrivacyPolicyScreen';
import LegalNoticeScreen from '../screens/LegalNoticeScreen';
import RecentAccountsScreen from '../screens/RecentAccountsScreen';
import RegisterScreen from '../screens/RegisterScreen';
import SavedPostsScreen from '../screens/SavedPostsScreen';
import SearchResultsScreen from '../screens/SearchResultsScreen';
import StoryViewer from '../screens/StoryViewer';
import StudioPostScreen from '../screens/StudioPostScreen';
import TikTokScreen from '../screens/TikTokScreen';
import WalletScreen from '../screens/WalletScreen';
import MissionsScreen from '../screens/MissionsScreen';
import BusinessScreen from '../screens/BusinessScreen';
import AdminScreen from '../screens/AdminScreen';
import StoreScreen from '../screens/StoreScreen';
import CreatorEarningsScreen from '../screens/CreatorEarningsScreen';
import ContentManagementScreen from '../screens/ContentManagementScreen';

const Stack = createStackNavigator();
const navigationRef = createNavigationContainerRef();

const TAB_ROUTES = ['HomeScreen', 'FriendsScreen', 'ChatListScreen', 'NotificationScreen'];
const SHOULD_SHOW_MEETLY_SPLASH = Platform.OS === 'web' || Platform.OS === 'android';
// Onglets : pas de transition ni de balayage « retour », comme une vraie barre d'onglets.
const TAB_OPTIONS = { animation: 'none', gestureEnabled: false };

const SCREEN_OPTIONS = {
  headerShown: false,
  gestureEnabled: true,
  gestureDirection: 'horizontal',
  // Web : sans ceci, un écran qui remplit la fenêtre passe en mode « page qui défile ». Comme le body
  // est en overflow hidden, les listes s'étirent sans fin et plus aucun balayage ne fonctionne.
  ...(Platform.OS === 'web' && { cardStyle: { flex: 1, minHeight: 0, overflow: 'hidden' } }),
};

// La pile reste [Accueil] ou [Accueil, onglet] : l'Accueil déjà ouvert est réutilisé (position
// conservée) au lieu d'être recréé ou empilé en double.
function openTab(name) {
  if (!navigationRef.isReady()) return;
  const { routes } = navigationRef.getRootState();
  const home = routes.find((route) => route.name === 'HomeScreen') ?? { name: 'HomeScreen' };

  if (name === 'HomeScreen' && navigationRef.getCurrentRoute()?.name === 'HomeScreen') {
    navigationRef.navigate('HomeScreen', { scrollToTopAt: Date.now() });
    return;
  }

  const nextRoutes = name === 'HomeScreen' ? [home] : [home, routes.findLast((route) => route.name === name) ?? { name }];
  navigationRef.dispatch(CommonActions.reset({ index: nextRoutes.length - 1, routes: nextRoutes }));
}

export default function AppNavigator() {
  const { user, loading, beginPasswordRecovery, isPasswordRecovery } = useAuth();
  const { markInteractive } = useObserve();
  const { unreadCounts } = useApp();
  const { theme } = useThemeMode();
  const [fontsLoaded] = useFonts(
    SHOULD_SHOW_MEETLY_SPLASH
      ? {
          'Montserrat-Bold': require('../../assets/assets/fonts/Montserrat-Bold.ttf'),
          'Montserrat-Regular': require('../../assets/assets/fonts/Montserrat-Regular.ttf'),
        }
      : {}
  );

  const [currentRoute, setCurrentRoute] = useState('HomeScreen');

  useEffect(() => {
    if (!loading && fontsLoaded && !showSplash) markInteractive({ routeName: currentRoute });
  }, [loading, fontsLoaded, showSplash, currentRoute, markInteractive]);

  useEffect(() => {
    let active = true;
    const handleRecoveryUrl = async (url) => {
      if (!url || !url.includes('password-reset')) return;
      try {
        const parsed = new URL(url);
        const params = new URLSearchParams(parsed.search);
        const fragment = new URLSearchParams(parsed.hash.replace(/^#/, ''));
        const code = params.get('code');
        const tokenHash = params.get('token_hash') || fragment.get('token_hash');
        const accessToken = fragment.get('access_token') || params.get('access_token');
        const refreshToken = fragment.get('refresh_token') || params.get('refresh_token');
        const type = params.get('type') || fragment.get('type');
        if (type && type !== 'recovery') return;
        beginPasswordRecovery();
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else if (tokenHash) {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
          if (error) throw error;
        } else if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (error) throw error;
        } else {
          throw new Error('Lien de récupération invalide ou incomplet.');
        }
        if (active && navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'PasswordResetNewPassword' }] });
      } catch (error) {
        console.warn('Password recovery link could not be handled:', error.message);
        if (active && navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: 'LoginScreen' }] });
      }
    };
    Linking.getInitialURL().then(handleRecoveryUrl).catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => handleRecoveryUrl(url));
    return () => { active = false; subscription.remove(); };
  }, [beginPasswordRecovery]);
  const [showSplash, setShowSplash] = useState(SHOULD_SHOW_MEETLY_SPLASH);
  const [introFinished, setIntroFinished] = useState(!SHOULD_SHOW_MEETLY_SPLASH);
  const [splashOpacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!SHOULD_SHOW_MEETLY_SPLASH || !fontsLoaded) return undefined;
    const timer = setTimeout(() => setIntroFinished(true), 3900);
    return () => clearTimeout(timer);
  }, [fontsLoaded]);

  useEffect(() => {
    if (!SHOULD_SHOW_MEETLY_SPLASH || !fontsLoaded || loading || !introFinished || !showSplash) return undefined;
    const fade = Animated.timing(splashOpacity, {
      toValue: 0,
      duration: 400,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) setShowSplash(false);
    });
    return () => fade.stop();
  }, [fontsLoaded, loading, introFinished, showSplash, splashOpacity]);

  return (
    <View style={styles.root}>
      {!loading && (
        <NavigationContainer
      ref={navigationRef}
      onReady={() => {
        const r = navigationRef.getCurrentRoute();
        setCurrentRoute(r?.name ?? 'HomeScreen');
      }}
      onStateChange={() => {
        const r = navigationRef.getCurrentRoute();
        setCurrentRoute(r?.name ?? 'HomeScreen');
      }}
    >
      <View style={[styles.appShell, { backgroundColor: theme.background }]}>
        <View style={[styles.navigatorContainer, { backgroundColor: theme.background }]}>
          {user ? (
            <Stack.Navigator screenOptions={SCREEN_OPTIONS}>
              <Stack.Screen name="HomeScreen" component={HomeScreen} />
              <Stack.Screen name="ProfileScreen" component={ProfileScreen} />
              <Stack.Screen name="AccountSettingsScreen" component={AccountSettingsScreen} />
              <Stack.Screen name="FriendsScreen" component={FriendsScreen} options={TAB_OPTIONS} />
              <Stack.Screen name="ChatListScreen" component={ChatListScreen} options={TAB_OPTIONS} />
              <Stack.Screen name="ChatRoom" component={ChatScreen} />
              <Stack.Screen name="GroupChatScreen" component={GroupChatScreen} />
              <Stack.Screen name="GroupInfoScreen" component={GroupInfoScreen} />
              <Stack.Screen name="CreateGroupScreen" component={CreateGroupScreen} />
              <Stack.Screen name="CallScreen" component={CallScreen} />
              <Stack.Screen name="StudioPostScreen" component={StudioPostScreen} />
              <Stack.Screen name="LiveCallScreen" component={LiveCallScreen} />
              <Stack.Screen name="LiveRoomScreen" component={LiveRoomScreen} />
              <Stack.Screen name="LiveStreamScreen" component={LiveStreamScreen} />
              <Stack.Screen name="LiveViewerScreen" component={LiveViewerScreen} />
              <Stack.Screen name="TikTokScreen" component={TikTokScreen} options={{ gestureEnabled: false }} />
              <Stack.Screen name="StoryViewer" component={StoryViewer} />
              <Stack.Screen name="NotificationScreen" component={NotificationScreen} options={TAB_OPTIONS} />
              <Stack.Screen name="HelpScreen" component={HelpScreen} />
              <Stack.Screen name="SavedPosts" component={SavedPostsScreen} />
              <Stack.Screen name="SearchResults" component={SearchResultsScreen} />
              <Stack.Screen name="BlockedUsers" component={BlockedUsersScreen} />
              <Stack.Screen name="ProfileVisibility" component={ProfileVisibilityScreen} />
              <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
              <Stack.Screen name="LegalNotice" component={LegalNoticeScreen} />
              <Stack.Screen name="Certifications" component={CertificationsScreen} />
              <Stack.Screen name="MeetlyWallet" component={WalletScreen} />
              <Stack.Screen name="Missions" component={MissionsScreen} />
              <Stack.Screen name="Business" component={BusinessScreen} />
              <Stack.Screen name="Admin" component={AdminScreen} />
              <Stack.Screen name="Store" component={StoreScreen} />
              <Stack.Screen name="CreatorEarnings" component={CreatorEarningsScreen} />
              <Stack.Screen name="ContentManagement" component={ContentManagementScreen} />
            </Stack.Navigator>
          ) : (
            <Stack.Navigator screenOptions={SCREEN_OPTIONS}>
              {!isPasswordRecovery && <Stack.Screen name="RecentAccounts" component={RecentAccountsScreen} />}
              {!isPasswordRecovery && <Stack.Screen name="LoginScreen" component={LoginScreen} />}
              {isPasswordRecovery && <Stack.Screen name="PasswordResetNewPassword" component={PasswordResetNewPasswordScreen} />}
              <Stack.Screen name="Register" component={RegisterScreen} />
            </Stack.Navigator>
          )}
        </View>

        {user && [...TAB_ROUTES, 'ProfileScreen'].includes(currentRoute) && (
          <BottomTabBar
            onTabPress={openTab}
            activeTab={currentRoute}
            unreadMessages={unreadCounts.messages}
            unreadNotifs={unreadCounts.notifications}
            onPlusPress={() => navigationRef.navigate('StudioPostScreen')}
          />
        )}
      </View>
      {user && <CallAndPushHost navigationRef={navigationRef} userId={user.id} />}
        </NavigationContainer>
      )}
      {showSplash && (
        <Animated.View
          pointerEvents="auto"
          style={[StyleSheet.absoluteFill, styles.splashOverlay, { opacity: splashOpacity }]}
        >
          {fontsLoaded ? <MeetlySplash autoHide={false} /> : <View style={styles.splashFallback} />}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  splashOverlay: {
    backgroundColor: '#000000',
    zIndex: 10000,
    elevation: 10000,
  },
  splashFallback: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
  },
  welcomeContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0a0a0c',
    paddingHorizontal: 24,
  },
  welcomeLogo: {
    width: 96,
    height: 96,
    marginBottom: 20,
  },
  welcomeTitle: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '800',
    marginBottom: 8,
  },
  welcomeSubtitle: {
    color: '#8a8a9a',
    fontSize: 15,
    textAlign: 'center',
  },
  appShell: {
    flex: 1,
    backgroundColor: '#0a0a0c',
  },
  navigatorContainer: {
    flex: 1,
    minHeight: 0,
  },
  previewHeader: {
    width: '86%',
    height: 22,
    borderRadius: 999,
    backgroundColor: '#141418',
    marginBottom: 18,
  },
  previewRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  previewCardLarge: {
    width: '65%',
    height: 180,
    borderRadius: 20,
    backgroundColor: '#141418',
  },
  previewCardSmall: {
    width: '30%',
    height: 180,
    borderRadius: 20,
    backgroundColor: '#141418',
  },
  previewContent: {
    width: '100%',
    flexDirection: 'column',
  },
  previewLine: {
    height: 16,
    borderRadius: 12,
    backgroundColor: '#141418',
    width: '100%',
    marginBottom: 12,
  },
  previewLineLong: {
    width: '100%',
  },
  previewLineShort: {
    width: '60%',
  },
});