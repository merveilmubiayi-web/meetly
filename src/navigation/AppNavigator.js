import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useThemeMode } from '../contexts/ThemeContext';

import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import RecentAccountsScreen from '../screens/RecentAccountsScreen';
import MeetlyHomeScreen from '../screens/MeetlyHomeScreen';
import MeetlyPlaceholderScreen from '../screens/MeetlyPlaceholderScreen';
import MeetlySearchScreen from '../screens/MeetlySearchScreen';

const Stack = createStackNavigator();
const navigationRef = createNavigationContainerRef();

const EMPTY_DESTINATIONS = [
  'MeetlyMessages', 'MeetlyFriends', 'MeetlyNotifications', 'MeetlyProfile',
  'MeetlyWallet', 'MeetlyVerification', 'MeetlyPrivacy', 'MeetlySaved',
  'MeetlySettings', 'MeetlyHelp', 'MeetlyDataSaver', 'MeetlyStorage',
  'MeetlyCreateStory', 'MeetlyStoryViewer', 'MeetlyCreatePost',
  'MeetlyPostOptions', 'MeetlyReactions', 'MeetlyComments', 'MeetlyShare',
  'MeetlySavePost',
];

export default function AppNavigator() {
  const { user, loading } = useAuth();
  const { theme } = useThemeMode();
  const [currentRoute, setCurrentRoute] = useState('HomeScreen');

  if (loading) {
    return (
      <View style={[styles.loader, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.icon} />
      </View>
    );
  }

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={() => setCurrentRoute(navigationRef.getCurrentRoute()?.name || 'HomeScreen')}
      onStateChange={() => setCurrentRoute(navigationRef.getCurrentRoute()?.name || 'HomeScreen')}
    >
      <View style={[styles.shell, { backgroundColor: theme.background }]}>
        <View style={styles.navigator}>
          {user ? (
            <Stack.Navigator initialRouteName="HomeScreen" screenOptions={{ headerShown: false, gestureEnabled: true, gestureDirection: 'horizontal' }}>
              <Stack.Screen name="HomeScreen" component={MeetlyHomeScreen} />
              <Stack.Screen name="MeetlySearch" component={MeetlySearchScreen} />
              {EMPTY_DESTINATIONS.map((name) => (
                <Stack.Screen key={name} name={name} component={MeetlyPlaceholderScreen} />
              ))}
            </Stack.Navigator>
          ) : (
            <Stack.Navigator initialRouteName="RecentAccounts" screenOptions={{ headerShown: false, gestureEnabled: true, gestureDirection: 'horizontal' }}>
              <Stack.Screen name="RecentAccounts" component={RecentAccountsScreen} />
              <Stack.Screen name="LoginScreen" component={LoginScreen} />
              <Stack.Screen name="Register" component={RegisterScreen} />
            </Stack.Navigator>
          )}
        </View>
      </View>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shell: { flex: 1 },
  navigator: { flex: 1, minHeight: 0 },
});
