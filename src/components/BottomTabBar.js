import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { resolveMediaReference } from '../services/privateMedia';
import { getAvatarUri } from '../constants/assets';
import { I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GlassIconButton from './GlassIconButton';
import {
  HomeIcon,
  FriendsIcon,
  PlusButtonIcon,
  MessagesIcon,
} from './icons';

export default function BottomTabBar({ onTabPress, activeTab, onPlusPress, unreadMessages = 0 }) {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const [avatar, setAvatar] = useState(null);

  useEffect(() => {
    let active = true;
    resolveMediaReference(profile?.avatar_url || null).catch(() => null).then((uri) => { if (active) setAvatar(uri); });
    return () => { active = false; };
  }, [profile?.avatar_url]);

  const renderTab = (key, label, IconComponent, onPress, badgeCount = 0) => {
    const isActive = activeTab === key;

    return (
      <GlassIconButton
        key={key}
        icon={<IconComponent size={22} color={isActive ? '#ffffff' : '#8f95a8'} filled={isActive} />}
        label={label}
        active={isActive}
        style={isActive ? styles.tabActive : styles.tabIdle}
        onPress={onPress}
        badgeCount={badgeCount}
      />
    );
  };

  return (
    <View style={[
      styles.bottomTabBar,
      {
        height: 64 + insets.bottom,
        paddingBottom: 10 + insets.bottom,
        backgroundColor: '#0e101a',
        borderColor: '#1f2333',
      }
    ]}> 
      {renderTab('HomeScreen', 'Accueil', HomeIcon, () => onTabPress('HomeScreen'))}
      {renderTab('FriendsScreen', 'Amis', FriendsIcon, () => onTabPress('FriendsScreen'))}

      <TouchableOpacity style={styles.tabItemPlus} onPress={onPlusPress} activeOpacity={0.85}>
        <PlusButtonIcon size={42} variant="gradient" />
      </TouchableOpacity>

      {renderTab('ChatListScreen', 'Message', MessagesIcon, () => onTabPress('ChatListScreen'), unreadMessages)}
      <GlassIconButton
        icon={<Image source={{ uri: getAvatarUri(avatar, profile?.name) }} style={[styles.avatar, activeTab === 'ProfileScreen' && styles.avatarActive]} />}
        label="Profil"
        active={activeTab === 'ProfileScreen'}
        style={activeTab === 'ProfileScreen' ? styles.tabActive : styles.tabIdle}
        onPress={() => onTabPress('ProfileScreen')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bottomTabBar: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    width: '100%',
    zIndex: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingBottom: 10,
    paddingTop: 8,
    height: 64,
    justifyContent: 'space-around',
    alignItems: 'center',
    elevation: 10,
  },
  tabIdle: { backgroundColor: '#171a28', borderColor: '#2a2f44' },
  tabActive: { backgroundColor: 'rgba(139, 92, 246, 0.25)', borderColor: '#8b5cf6' },
  avatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#222a45' },
  avatarActive: { borderWidth: 2, borderColor: '#a873f8' },
  tabItemPlus: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  plusCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#a613c4',
    justifyContent: 'center',
    alignItems: 'center',
    boxShadow: '0px 4px 6px rgba(166, 19, 196, 0.3)',
    elevation: 5,
  },
  plusIconText: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '600',
    marginTop: -2,
  },
});