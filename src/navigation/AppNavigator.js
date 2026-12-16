import { createNavigationContainerRef, NavigationContainer, StackActions } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import BottomTabBar from '../components/BottomTabBar';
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
import LiveStreamScreen from '../screens/LiveStreamScreen';
import LiveViewerScreen from '../screens/LiveViewerScreen';
import LoginScreen from '../screens/LoginScreen';
import NotificationScreen from '../screens/NotificationScreen';
import ProfileScreen from '../screens/ProfileScreen';
import ProfileVisibilityScreen from '../screens/ProfileVisibilityScreen';
import PrivacyPolicyScreen from '../screens/PrivacyPolicyScreen';
import RecentAccountsScreen from '../screens/RecentAccountsScreen';
import RegisterScreen from '../screens/RegisterScreen';
import SavedPostsScreen from '../screens/SavedPostsScreen';
import SearchResultsScreen from '../screens/SearchResultsScreen';
import StoryViewer from '../screens/StoryViewer';
import StudioPostScreen from '../screens/StudioPostScreen';
import TikTokScreen from '../screens/TikTokScreen';

const Stack = createStackNavigator();
const navigationRef = createNavigationContainerRef();

export default function AppNavigator() {
  const { user, loading } = useAuth();
  const { unreadCounts } = useApp();
  const { theme } = useThemeMode();

  const [currentRoute, setCurrentRoute] = useState('ChatListScreen');
  // Preview-only entry point: ?previewHome=1 opens Home without creating or bypassing an auth session.
  const previewHome = Platform.OS === 'web'
    && typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('previewHome') === '1';

  if (loading) {
    return (
      <View style={[styles.loaderContainer, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.icon} />
      </View>
    );
  }

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={() => {
        const r = navigationRef.getCurrentRoute();
        setCurrentRoute(r?.name ?? 'ChatListScreen');
      }}
      onStateChange={() => {
        const r = navigationRef.getCurrentRoute();
        setCurrentRoute(r?.name ?? 'ChatListScreen');
      }}
    >
      <View style={[styles.appShell, { backgroundColor: theme.background }]}>
        <View style={[styles.navigatorContainer, { backgroundColor: theme.background }]}>
          {user || previewHome ? (
            <Stack.Navigator initialRouteName={previewHome && !user ? 'HomeScreen' : 'ChatListScreen'} screenOptions={{ headerShown: false, gestureEnabled: true, gestureDirection: 'horizontal' }}>
              <Stack.Screen name="ChatListScreen" component={ChatListScreen} />
              <Stack.Screen name="HomeScreen" component={HomeScreen} />
              <Stack.Screen name="ProfileScreen" component={ProfileScreen} />
              <Stack.Screen name="AccountSettingsScreen" component={AccountSettingsScreen} />
              <Stack.Screen name="FriendsScreen" component={FriendsScreen} />
              <Stack.Screen name="ChatRoom" component={ChatScreen} />
              <Stack.Screen name="GroupChatScreen" component={GroupChatScreen} />
              <Stack.Screen name="GroupInfoScreen" component={GroupInfoScreen} />
              <Stack.Screen name="CreateGroupScreen" component={CreateGroupScreen} />
              <Stack.Screen name="CallScreen" component={CallScreen} />
              <Stack.Screen name="StudioPostScreen" component={StudioPostScreen} />
              <Stack.Screen name="LiveCallScreen" component={LiveCallScreen} />
              <Stack.Screen name="LiveStreamScreen" component={LiveStreamScreen} />
              <Stack.Screen name="LiveViewerScreen" component={LiveViewerScreen} />
              <Stack.Screen name="TikTokScreen" component={TikTokScreen} options={{ gestureEnabled: false }} />
              <Stack.Screen name="StoryViewer" component={StoryViewer} />
              <Stack.Screen name="NotificationScreen" component={NotificationScreen} />
              <Stack.Screen name="HelpScreen" component={HelpScreen} />
              <Stack.Screen name="SavedPosts" component={SavedPostsScreen} />
              <Stack.Screen name="SearchResults" component={SearchResultsScreen} />
              <Stack.Screen name="BlockedUsers" component={BlockedUsersScreen} />
              <Stack.Screen name="ProfileVisibility" component={ProfileVisibilityScreen} />
              <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
              <Stack.Screen name="Certifications" component={CertificationsScreen} />
            </Stack.Navigator>
          ) : (
            <Stack.Navigator screenOptions={{ headerShown: false, gestureEnabled: true, gestureDirection: 'horizontal' }}>
              <Stack.Screen name="RecentAccounts" component={RecentAccountsScreen} />
              <Stack.Screen name="LoginScreen" component={LoginScreen} />
              <Stack.Screen name="Register" component={RegisterScreen} />
            </Stack.Navigator>
          )}
        </View>

        {(user || previewHome) && ['HomeScreen', 'ChatListScreen', 'NotificationScreen', 'ProfileScreen', 'FriendsScreen'].includes(currentRoute) && (
          <BottomTabBar
            navigation={{
              navigate: (name, params) => navigationRef.current?.navigate(name, params),
              replace: (name, params) => navigationRef.current?.dispatch(StackActions.replace(name, params)),
            }}
            activeTab={currentRoute}
            unreadMessages={unreadCounts.messages}
            unreadNotifs={unreadCounts.notifications}
            onPlusPress={() => navigationRef.current?.navigate('StudioPostScreen')}
          />
        )}
      </View>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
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
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0a0a0c',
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