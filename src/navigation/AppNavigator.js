import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useThemeMode } from '../contexts/ThemeContext';
import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import RecentAccountsScreen from '../screens/RecentAccountsScreen';
import MeetlyHomeScreen from '../screens/MeetlyHomeScreen';
import MeetlyAccountMenuScreen from '../screens/MeetlyAccountMenuScreen';
import MeetlyPlaceholderScreen from '../screens/MeetlyPlaceholderScreen';
import MeetlySearchScreen from '../screens/MeetlySearchScreen';
import MeetlyMenuScreen from '../screens/MeetlyMenuScreen';

const Stack = createStackNavigator();
const MENU_DESTINATIONS = [
  'MeetlyProfile','MeetlyWallet','MeetlyVerification','MeetlyPrivacy',
  'MeetlyBlockedUsers','MeetlyProfileVisibility','MeetlyContentManagement',
  'MeetlyModeration','MeetlyCommentPermissions','MeetlySaved','MeetlyLikesHistory',
  'MeetlySettings','MeetlyStorage','MeetlyDataSaver','MeetlyPrivacyPolicy','MeetlyHelp',
];
const EMPTY_DESTINATIONS = [
  'MeetlyMessages','MeetlyFriends','MeetlyNotifications',
  'MeetlyCreateStory','MeetlyStoryViewer','MeetlyCreatePost',
  'MeetlyPostOptions','MeetlyReactions','MeetlyComments','MeetlyShare','MeetlySavePost',
];
export default function AppNavigator() {
  const { user, loading } = useAuth();
  const { theme } = useThemeMode();
  if (loading) return <View style={[styles.loader,{backgroundColor:theme.background}]}><ActivityIndicator size="large" color={theme.icon}/></View>;
  return <NavigationContainer><View style={[styles.shell,{backgroundColor:theme.background}]}><View style={styles.navigator}>
    {user ? <Stack.Navigator initialRouteName="HomeScreen" screenOptions={{headerShown:false,gestureEnabled:true,gestureDirection:'horizontal'}}>
      <Stack.Screen name="HomeScreen" component={MeetlyHomeScreen}/>
      <Stack.Screen name="MeetlySearch" component={MeetlySearchScreen}/>
      <Stack.Screen name="MeetlyAccountMenu" component={MeetlyAccountMenuScreen}/>
      {MENU_DESTINATIONS.map(name=><Stack.Screen key={name} name={name} component={MeetlyMenuScreen}/>)}
      {EMPTY_DESTINATIONS.map(name=><Stack.Screen key={name} name={name} component={MeetlyPlaceholderScreen}/>)}
    </Stack.Navigator> : <Stack.Navigator initialRouteName="RecentAccounts" screenOptions={{headerShown:false,gestureEnabled:true,gestureDirection:'horizontal'}}>
      <Stack.Screen name="RecentAccounts" component={RecentAccountsScreen}/>
      <Stack.Screen name="LoginScreen" component={LoginScreen}/>
      <Stack.Screen name="Register" component={RegisterScreen}/>
    </Stack.Navigator>}
  </View></View></NavigationContainer>;
}
const styles=StyleSheet.create({loader:{flex:1,alignItems:'center',justifyContent:'center'},shell:{flex:1},navigator:{flex:1,minHeight:0}});
