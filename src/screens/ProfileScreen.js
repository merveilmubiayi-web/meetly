import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, ImageBackground, Modal, StatusBar, StyleSheet, useWindowDimensions, View, Platform } from 'react-native';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import SkeletonLoader from '../components/SkeletonLoader';
import TranslatedContent from '../components/TranslatedContent';
import { getAvatarUri, getCoverColor } from '../constants/assets';
import { useThemeStyles } from '../constants/themeStyles';
import { supabase } from '../lib/supabase';
import { appCache, CACHE_KEYS } from '../utils/cache';
import { uploadPrivateMedia, getPrivateMediaDownloadUrl, resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';
import { messagingApi } from '../services/messagingApi';
import { subscribeCreator } from '../services/paymentsApi';
import {
  BackIcon,
  CameraIcon,
  GridIcon,
  HeartIcon,
  PinIcon,
  MessagesIcon,
  UserPlusIcon,
  UserCheckIcon,
  VerifiedIcon,
  CloseIcon,
} from '../components/icons';

export default function ProfileScreen() {
  const localizedAlert = useI18nAlert();
  const themeStyles = useThemeStyles();
  const navigation = useNavigation();
  const route = useRoute();
  const { width } = useWindowDimensions();
  const COLUMN_WIDTH = Math.max(80, Math.floor(Math.min(width, 768) / 3) - 2);
  const insets = useSafeAreaInsets();

  const [sessionUser, setSessionUser] = useState(null);
  const userId = route.params?.userId || sessionUser?.id;
  const isOwnProfile = !!(sessionUser && userId === sessionUser.id);

  const [userData, setUserData] = useState(null);
  const [userPosts, setUserPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [isAvatarViewerVisible, setAvatarViewerVisible] = useState(false);
  const [isBioModalVisible, setBioModalVisible] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [activeTab, setActiveTab] = useState('posts');

  // Compteurs dynamiques
  const [totalLikes, setTotalLikes] = useState(0);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followStatus, setFollowStatus] = useState(null);
  const [followLoading, setFollowLoading] = useState(false);

  // Charger l'utilisateur connecté
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setSessionUser(data.user || null));
  }, []);

  // Charger le profil complet + posts + abonnements
  const loadProfile = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const [profileResult, postsResult, followersResult, followingResult] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase
        .from('posts')
        .select('id, author_id, text, visibility, created_at, post_media(url, media_type, position)')
        .eq('author_id', userId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false }),
      supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', userId).eq('status', 'ACCEPTED'),
      supabase.from('follows').select('following_id', { count: 'exact', head: true }).eq('follower_id', userId).eq('status', 'ACCEPTED'),
    ]);

    if (profileResult.error) {
      console.error('Erreur profil:', profileResult.error.message);
      setLoading(false);
      return;
    }
    if (postsResult.error) {
      console.error('Erreur publications:', postsResult.error.message);
    }

    const profile = profileResult.data;
    if (!profile) {
      setUserData(null);
      setUserPosts([]);
      setLoading(false);
      return;
    }

    const resolveProfileImage = async (value) => {
      if (typeof value !== 'string' || !value.startsWith('tigris://')) return value;
      try {
        return await getPrivateMediaDownloadUrl(value.slice('tigris://'.length));
      } catch (error) {
        // The current backend grants private media reads to the owner only.
        console.warn('Profile media is not authorized for this viewer yet:', error?.message || error);
        return null;
      }
    };
    const [avatarUrl, coverUrl] = await Promise.all([
      resolveProfileImage(profile.avatar_url),
      resolveProfileImage(profile.cover_url),
    ]);

    setUserData({
      ...profile,
      displayName: profile.name,
      username: profile.username?.replace(/^@/, ''),
      phoneNumber: profile.phone_number,
      photoURL: avatarUrl,
      coverUrl,
    });

    const rows = postsResult.data || [];
    const postIds = rows.map((post) => post.id);
    const { data: reactions, error: reactionsError } = postIds.length
      ? await supabase.from('post_reactions').select('post_id, user_id, type').in('post_id', postIds).eq('type', 'LIKE')
      : { data: [], error: null };
    if (reactionsError) console.warn('Likes could not be loaded:', reactionsError.message);

    const reactionRows = reactions || [];
    const posts = await Promise.all(rows.map(async (post) => {
      const postReactions = reactionRows.filter((reaction) => reaction.post_id === post.id);
      const media = (post.post_media || []).sort((a, b) => a.position - b.position)[0];
      let mediaUrl = null;
      try {
        mediaUrl = await resolveMediaReference(media?.url || null);
      } catch (error) {
        console.warn('Profile post media could not be resolved:', error?.message || error);
      }
      return {
        ...post,
        authorId: post.author_id,
        author_name: profile.name,
        author_avatar: avatarUrl,
        caption: post.text,
        type: media?.media_type || 'text',
        media_url: mediaUrl,
        mediaUrl,
        likedBy: postReactions.map((reaction) => reaction.user_id),
        isPinned: false,
        likesCount: postReactions.length,
      };
    }));
    setUserPosts(posts);
    setTotalLikes(reactionRows.length);
    setFollowersCount(followersResult.count || 0);
    setFollowingCount(followingResult.count || 0);
    setLoading(false);
  }, [userId]);


  // Vérifier si l'utilisateur courant suit ce profil
  const checkFollowStatus = useCallback(async () => {
    if (!sessionUser?.id || !userId || isOwnProfile) return;
    const { data } = await supabase
      .from('follows')
      .select('status')
      .eq('follower_id', sessionUser.id)
      .eq('following_id', userId)
      .maybeSingle();
    setFollowStatus(data?.status || null);
    setIsFollowing(Boolean(data));
  }, [sessionUser, userId, isOwnProfile]);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
      checkFollowStatus();
    }, [loadProfile, checkFollowStatus])
  );

  // Abonnement Realtime pour les abonnés
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const channel = supabase
      .channel(uniqueChannelName(`profile-follows-${userId}`))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'follows', filter: `following_id=eq.${userId}` },
        async () => {
          if (!active) return;
          const { count } = await supabase
            .from('follows')
            .select('follower_id', { count: 'exact', head: true })
            .eq('following_id', userId)
            .eq('status', 'ACCEPTED');
          setFollowersCount(count || 0);
        }
      )
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [userId]);

  // --- Actions ---

  const handleFollow = async () => {
    if (!sessionUser?.id || !userId || isOwnProfile || followLoading) return;
    setFollowLoading(true);
    try {
      if (isFollowing) {
        const { error } = await supabase
          .from('follows')
          .delete()
          .eq('follower_id', sessionUser.id)
          .eq('following_id', userId);
        if (error) throw error;
        setIsFollowing(false);
        if (followStatus === 'ACCEPTED') setFollowersCount((count) => Math.max(0, count - 1));
        setFollowStatus(null);
      } else {
        // Every new relationship starts as a request, including public profiles.
        const status = 'PENDING';
        const { data: existingFollow, error: existingError } = await supabase
          .from('follows')
          .select('status')
          .eq('follower_id', sessionUser.id)
          .eq('following_id', userId)
          .maybeSingle();
        if (existingError) throw existingError;
        let persistedStatus = existingFollow?.status || null;
        let createdRequest = false;
        if (!existingFollow) {
          const { data: followRow, error } = await supabase
            .from('follows')
            .upsert(
              { follower_id: sessionUser.id, following_id: userId, status },
              { onConflict: 'follower_id,following_id', ignoreDuplicates: true }
            )
            .select('status')
            .maybeSingle();
          if (error) throw error;
          persistedStatus = followRow?.status || null;
          createdRequest = Boolean(followRow);
          if (!persistedStatus) {
            const { data: latestFollow, error: latestError } = await supabase
              .from('follows')
              .select('status')
              .eq('follower_id', sessionUser.id)
              .eq('following_id', userId)
              .maybeSingle();
            if (latestError) throw latestError;
            persistedStatus = latestFollow?.status || status;
          }
        }
        setIsFollowing(true);
        setFollowStatus(persistedStatus);
        // Notify only when this action actually created a new request.
        if (createdRequest) {
          const { error: notificationError } = await supabase.from('notifications').insert({
            recipient_id: userId,
            sender_id: sessionUser.id,
            type: 'follow_request',
            message: 'vous a envoyé une demande de suivi.',
          });
          if (notificationError) console.warn('Follow saved, notification failed:', notificationError.message);
        }
      }
    } catch (err) {
      console.error('Erreur follow:', err);
      localizedAlert('Erreur', "L'opération a échoué.");
    } finally {
      setFollowLoading(false);
    }
  };

  const handleStartChat = async () => {
    if (!sessionUser?.id || !userId || !isFollowing) return;
    try {
      const conversation = await messagingApi.createDirectConversation(userId);
      if (!conversation?.id || (conversation.type && conversation.type !== 'DIRECT')) {
        throw new Error('La conversation privée n’a pas pu être préparée.');
      }
      navigation.push('ChatRoom', { chatId: conversation.id, recipientId: userId });
    } catch (error) {
      localizedAlert('Messagerie', error.message || 'Impossible de démarrer la discussion.');
    }
  };

  const handleUpdateProfilePicture = async () => {
    if (!isOwnProfile) return;
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      localizedAlert('Permission requise', "L'accès aux photos est nécessaire.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled && result.assets?.[0]?.uri) {
      await uploadProfileMediaToTigris(result.assets[0].uri, 'photoURL');
    }
  };

  const handleUpdateCoverImage = async () => {
    if (!isOwnProfile) return;
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      localizedAlert('Permission requise', "L'accès aux photos est nécessaire.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.7,
    });
    if (!result.canceled && result.assets?.[0]?.uri) {
      await uploadProfileMediaToTigris(result.assets[0].uri, 'coverUrl');
    }
  };

  const uploadProfileMediaToTigris = async (localUri, field) => {
    if (!sessionUser?.id) {
      localizedAlert('Connexion requise', 'Reconnecte-toi avant de modifier ton profil.');
      return;
    }
    setUploading(true);
    try {
      const fileName = `${field === 'coverUrl' ? 'cover' : 'avatar'}_${sessionUser.id}_${Date.now()}.jpg`;
      const uploadedMedia = await uploadPrivateMedia(localUri, {
        fileName,
        mimeType: 'image/jpeg',
      });
      // Store the stable object key, never a short-lived signed download URL.
      const stableReference = `tigris://${uploadedMedia.key}`;
      const updateData = field === 'coverUrl'
        ? { cover_url: stableReference }
        : { avatar_url: stableReference };
      const { data: updatedProfileRow, error } = await supabase
        .from('profiles')
        .update(updateData)
        .eq('id', sessionUser.id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!updatedProfileRow) throw new Error('Le profil n’a pas été mis à jour.');

      appCache.invalidate(CACHE_KEYS.profile(sessionUser.id));
      const signedUrl = await getPrivateMediaDownloadUrl(uploadedMedia.key);
      setUserData((prev) => ({
        ...prev,
        ...updateData,
        photoURL: field === 'coverUrl' ? prev?.photoURL : signedUrl,
        coverUrl: field === 'coverUrl' ? signedUrl : prev?.coverUrl,
      }));
      // Mise à jour silencieuse : l’image apparaît immédiatement dans le profil.
    } catch (error) {
      console.error('Erreur téléversement profil:', error);
      localizedAlert(
        'Modification du profil impossible',
        error?.message || 'Le transfert de la couverture a échoué. Vérifie ta connexion puis réessaie.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSaveBio = async () => {
    if (!isOwnProfile) return;
    try {
      const { error } = await supabase
        .from('profiles')
        .upsert({ id: sessionUser.id, bio: bioDraft }, { onConflict: 'id' });
      if (error) throw error;
      setUserData((prev) => ({ ...prev, bio: bioDraft }));
      setBioModalVisible(false);
      // La modification est reflétée directement dans le profil.
    } catch (_error) {
      localizedAlert('Erreur', "Impossible de mettre à jour ta description.");
    }
  };

  const getFilteredPosts = () => {
    if (activeTab === 'liked') {
      return userPosts.filter((post) => post.likedBy?.includes(sessionUser?.id));
    }
    if (activeTab === 'pinned') {
      return userPosts.filter((post) => post.isPinned === true);
    }
    return userPosts;
  };

  const handleOpenPost = (post) => {
    // Navigue vers le HomeScreen avec le post ouvert ou un écran PostDetail si disponible
    navigation.popTo('HomeScreen', { highlightPostId: post.id });
  };

  const renderGridItem = ({ item }) => (
    <TouchableOpacity
      style={[styles.gridItem, { width: COLUMN_WIDTH, height: COLUMN_WIDTH }]}
      onPress={() => handleOpenPost(item)}
      activeOpacity={0.85}
    >
      {item.type === 'image' && item.mediaUrl ? (
        <Image source={{ uri: item.mediaUrl }} style={styles.gridImage} />
      ) : (
        <View style={styles.gridTextCard}>
          <Text style={styles.gridTextCardContent} numberOfLines={3}>
            {item.caption}
          </Text>
        </View>
      )}
      {/* Overlay compteur likes */}
      {item.likesCount > 0 && (
        <View style={styles.gridLikeBadge}>
          <Text style={styles.gridLikeText}>♥ {item.likesCount}</Text>
        </View>
      )}
    </TouchableOpacity>
  );

  const formatCount = (n) => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return String(n);
  };

  // --- Skeleton ---
  if (loading) {
    return (
      <SafeAreaView style={[styles.container, themeStyles.screen]}>
        <StatusBar barStyle={themeStyles.statusBar} backgroundColor={themeStyles.theme.background} />
        <View style={styles.profileSkeletonContainer}>
          <SkeletonLoader style={styles.skeletonCover} />
          <View style={styles.profileSkeletonHeader}>
            <SkeletonLoader style={styles.skeletonAvatar} />
            <View style={styles.profileSkeletonTextGroup}>
              <SkeletonLoader style={styles.skeletonName} />
              <SkeletonLoader style={styles.skeletonSubline} />
            </View>
          </View>
          <View style={styles.skeletonStatsRow}>
            {[...Array(4)].map((_, i) => (
              <SkeletonLoader key={i} style={styles.skeletonStat} />
            ))}
          </View>
          <View style={styles.profileSkeletonTabs}>
            {[...Array(3)].map((_, i) => (
              <SkeletonLoader key={i} style={styles.skeletonTab} />
            ))}
          </View>
          <View style={styles.profileSkeletonGrid}>
            {[...Array(6)].map((_, i) => (
              <SkeletonLoader
                key={i}
                style={[styles.skeletonGridItem, { width: COLUMN_WIDTH, height: COLUMN_WIDTH }]}
              />
            ))}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, themeStyles.screen]}>
      <StatusBar barStyle={themeStyles.statusBar} backgroundColor={themeStyles.theme.background} />

      {/* Header */}
      <View style={[styles.header, themeStyles.header]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <BackIcon size={22} color={themeStyles.theme?.text || '#ffffff'} />
        </TouchableOpacity>
        <Text translate={false} style={[styles.headerUsername, themeStyles.text]}>
          @{userData?.username || 'username'}
        </Text>
        <View style={{ width: 30 }} />
      </View>

      <FlatList
        data={getFilteredPosts()}
        keyExtractor={(item) => item.id}
        renderItem={renderGridItem}
        numColumns={3}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}
        ListHeaderComponent={
          <View style={styles.profileHeaderContainer}>

            {/* Photo de couverture */}
            <View style={styles.coverWrapper}>
              {userData?.coverUrl ? (
                <ImageBackground
                  source={{ uri: userData.coverUrl }}
                  style={styles.coverBackground}
                  resizeMode="cover"
                >
                  <View style={styles.coverOverlay} />
                  {isOwnProfile && (
                    <TouchableOpacity style={styles.changeCoverButton} onPress={handleUpdateCoverImage}>
                      <Text style={styles.changeCoverButtonText}>Modifier</Text>
                    </TouchableOpacity>
                  )}
                </ImageBackground>
              ) : (
                <View
                  style={[
                    styles.coverBackground,
                    { backgroundColor: getCoverColor(userData?.username || userData?.displayName) },
                  ]}
                >
                  <View style={styles.coverOverlay} />
                  {isOwnProfile && (
                    <TouchableOpacity style={styles.changeCoverButton} onPress={handleUpdateCoverImage}>
                      <Text style={styles.changeCoverButtonText}>Modifier</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Avatar superposé */}
              <View style={styles.avatarContainer}>
                <TouchableOpacity activeOpacity={0.9} onPress={() => setAvatarViewerVisible(true)}>
                  <Image
                    source={{ uri: getAvatarUri(userData?.photoURL, userData?.displayName) }}
                    style={styles.avatar}
                  />
                  {uploading && (
                    <View style={styles.avatarLoader}>
                      <ActivityIndicator size="small" color="#fff" />
                    </View>
                  )}
                </TouchableOpacity>
                {isOwnProfile && !uploading && (
                  <TouchableOpacity style={styles.cameraBadge} onPress={handleUpdateProfilePicture}>
                    <CameraIcon size={16} color="#ffffff" />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Nom & Bio */}
            <View style={styles.bioContainer}>
              <View style={styles.nameRow}>
                <Text style={[styles.displayName, themeStyles.text]}>
                  {userData?.displayName ? <Text translate={false}>{userData.displayName}</Text> : "Nom d'usage"}
                </Text>
                {userData?.is_verified && (
                  <View style={styles.verifiedBadgeContainer}>
                    <VerifiedIcon size={16} color="#7c5ce8" />
                  </View>
                )}
              </View>
              {userData?.region && (
                <Text style={[styles.regionText, themeStyles.secondaryText]}>
                  📍 <Text translate={false}>{userData.region}</Text>
                </Text>
              )}
              {userData?.bio ? (
                isOwnProfile
                  ? <Text translate={false} style={[styles.bioText, themeStyles.secondaryText]}>{userData.bio}</Text>
                  : <TranslatedContent text={userData.bio} contentType="profile" contentId={userId} textStyle={[styles.bioText, themeStyles.secondaryText]} />
              ) : (
                <Text style={[styles.bioText, themeStyles.secondaryText]}>Aucune biographie pour le moment.</Text>
              )}
            </View>

            {/* Statistiques calculées depuis les données du profil */}
            <View style={styles.statsContainer}>
              <View style={styles.statBox}>
                <Text style={[styles.statNumber, themeStyles.text]}>{formatCount(userPosts.length)}</Text>
                <Text style={[styles.statLabel, themeStyles.mutedText]}>Publications</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statNumber, themeStyles.text]}>{formatCount(followersCount)}</Text>
                <Text style={[styles.statLabel, themeStyles.mutedText]}>Abonnés</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statNumber, themeStyles.text]}>{formatCount(followingCount)}</Text>
                <Text style={[styles.statLabel, themeStyles.mutedText]}>Abonnements</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statNumber, themeStyles.text]}>{formatCount(totalLikes)}</Text>
                <Text style={[styles.statLabel, themeStyles.mutedText]}>J’aime</Text>
              </View>
            </View>

            {!isOwnProfile && userId ? (
              <TouchableOpacity
                style={{ alignSelf: 'center', paddingVertical: 8 }}
                onPress={() => localizedAlert('Soutenir ce créateur', 'Abonnement de 30 jours : 1,00 $ en crédits, sans renouvellement automatique.', [
                  { text: 'Annuler', style: 'cancel' },
                  { text: 'Confirmer', onPress: () => subscribeCreator(userId)
                    .then(() => localizedAlert('Meetly', 'Abonnement activé.'))
                    .catch((error) => localizedAlert('Meetly', error?.message || 'Action impossible.')) },
                ])}
              >
                <Text style={{ color: '#a613c4', fontWeight: '700' }}>⭐ Soutenir ce créateur</Text>
              </TouchableOpacity>
            ) : null}
            {/* Boutons d'action */}
            <View style={styles.actionRow}>
              {isOwnProfile ? (
                <TouchableOpacity
                  style={[styles.primaryButton, gradientStyle]}
                  onPress={() => { setBioDraft(userData?.bio || ''); setBioModalVisible(true); }}
                  disabled={uploading}
                >
                  <Text style={styles.primaryButtonText}>
                    {userData?.bio ? 'Modifier la description' : 'Ajouter une description'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <>
                  <TouchableOpacity
                    style={[
                      styles.primaryButton,
                      { flex: 1, marginRight: 8 },
                      isFollowing ? styles.followingButton : gradientStyle,
                    ]}
                    onPress={handleFollow}
                    disabled={followLoading}
                  >
                    {followLoading ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <View style={styles.primaryButtonContent}>
                        {isFollowing ? (
                          <UserCheckIcon size={16} color="#ffffff" />
                        ) : (
                          <UserPlusIcon size={16} color="#ffffff" />
                        )}
                        <Text style={styles.primaryButtonText}>
                          {isFollowing ? (followStatus === 'PENDING' ? 'Demande envoyée' : 'Abonné') : 'Suivre'}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                  {isFollowing ? (
                    <TouchableOpacity
                      style={[styles.primaryButton, { backgroundColor: '#171d33', width: 50 }]}
                      onPress={handleStartChat}
                    >
                      <MessagesIcon size={20} color="#ffffff" />
                    </TouchableOpacity>
                  ) : null}
                </>
              )}
            </View>

            {isOwnProfile && (
              <TouchableOpacity
                style={[styles.primaryButton, { marginTop: 10, backgroundColor: '#171d33' }]}
                onPress={() => navigation.navigate('MeetlyWallet')}
              >
                <Text style={styles.primaryButtonText}>Portefeuille de récompenses</Text>
              </TouchableOpacity>
            )}

            {/* Modal avatar fullscreen */}
            <Modal visible={isAvatarViewerVisible} transparent animationType="fade">
              <View style={styles.modalOverlay}>
                <TouchableOpacity
                  style={styles.modalBackground}
                  onPress={() => setAvatarViewerVisible(false)}
                />
                <View style={styles.modalContent}>
                  <TouchableOpacity
                    style={styles.modalCloseButton}
                    onPress={() => setAvatarViewerVisible(false)}
                  >
                    <CloseIcon size={18} color="#ffffff" />
                  </TouchableOpacity>
                  <Image
                    source={{ uri: getAvatarUri(userData?.photoURL, userData?.displayName) }}
                    style={styles.avatarPreview}
                  />
                </View>
              </View>
            </Modal>

            {/* Modal bio */}
            <Modal visible={isBioModalVisible} transparent animationType="slide">
              <View style={styles.modalOverlay}>
                <TouchableOpacity
                  style={styles.modalBackground}
                  onPress={() => setBioModalVisible(false)}
                />
                <View style={styles.bioModalContent}>
                  <Text style={[styles.modalTitle, themeStyles.text]}>
                    {userData?.bio ? 'Modifier la description' : 'Ajouter une description'}
                  </Text>
                  <TextInput
                    style={[styles.bioInput, themeStyles.input]}
                    placeholder="Décris-toi en quelques mots..."
                    placeholderTextColor={themeStyles.theme?.textSecondary || '#9aa0b4'}
                    value={bioDraft}
                    onChangeText={setBioDraft}
                    multiline
                    textAlignVertical="top"
                    maxLength={200}
                  />
                  <Text style={styles.charCount}>{bioDraft.length}/200</Text>
                  <View style={styles.modalButtonsRow}>
                    <TouchableOpacity
                      style={styles.modalButton}
                      onPress={() => setBioModalVisible(false)}
                    >
                      <Text style={styles.modalButtonText}>Annuler</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.modalButton, styles.modalButtonPrimary]}
                      onPress={handleSaveBio}
                    >
                      <Text style={styles.modalButtonPrimaryText}>Enregistrer</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </Modal>

            {/* Onglets de filtres */}
            <View style={styles.filterTabBar}>
              <TouchableOpacity
                style={[styles.tabButton, activeTab === 'posts' && styles.activeTabButton]}
                onPress={() => setActiveTab('posts')}
              >
                <GridIcon size={22} color={activeTab === 'posts' ? '#ffffff' : '#9aa0b4'} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabButton, activeTab === 'liked' && styles.activeTabButton]}
                onPress={() => setActiveTab('liked')}
              >
                <HeartIcon size={22} color={activeTab === 'liked' ? '#ffffff' : '#9aa0b4'} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabButton, activeTab === 'pinned' && styles.activeTabButton]}
                onPress={() => setActiveTab('pinned')}
              >
                <PinIcon size={22} color={activeTab === 'pinned' ? '#ffffff' : '#9aa0b4'} />
              </TouchableOpacity>
            </View>

          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyGrid}>
            <CameraIcon size={38} color="#9aa0b4" />
            <Text style={[styles.emptyGridText, themeStyles.mutedText]}>
              {activeTab === 'liked'
                ? 'Aucun post aimé'
                : activeTab === 'pinned'
                ? 'Aucun post épinglé'
                : 'Aucune publication'}
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const gradient = 'linear-gradient(90deg, #6d5cf6, #a855f7)';
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

const baseStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d1224' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#0d1224',
  },
  backButton: { padding: 4 },
  backIcon: { fontSize: 18, color: '#fff' },
  headerUsername: { color: '#fff', fontWeight: '800', fontSize: 16 },
  logoutButton: { padding: 4 },
  profileHeaderContainer: { paddingTop: 8 },

  // Cover + Avatar
  coverWrapper: { width: '100%', height: 180, position: 'relative', marginBottom: 55 },
  coverBackground: { width: '100%', height: '100%', overflow: 'hidden' },
  coverOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.2)' },
  changeCoverButton: {
    position: 'absolute',
    right: 12,
    top: 12,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  changeCoverButtonText: { color: '#fff', fontSize: 11, fontWeight: '700' },

  avatarContainer: { position: 'absolute', bottom: -45, left: 16, width: 90, height: 90, zIndex: 10 },
  avatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#171d33',
    borderWidth: 3,
    borderColor: '#0d1224',
  },
  avatarLoader: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 45,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: '#7c5ce8',
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#0d1224',
  },

  // Bio
  bioContainer: { paddingHorizontal: 16, marginTop: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  displayName: { color: '#f0f0f2', fontWeight: '700', fontSize: 18 },
  verifiedBadge: { color: '#7c5ce8', fontSize: 13, marginLeft: 4 },
  regionText: { color: '#9aa0b4', fontSize: 13, marginTop: 2, fontWeight: '600' },
  bioText: { color: '#c0c0c5', fontSize: 14, lineHeight: 19, marginTop: 6 },

  // Stats
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 16,
  },
  statBox: { alignItems: 'flex-start', flex: 1 },
  statNumber: { color: '#f0f0f2', fontSize: 16, fontWeight: 'bold' },
  statLabel: { color: '#6f7691', fontSize: 12, marginTop: 2 },

  // Actions
  actionRow: { flexDirection: 'row', paddingHorizontal: 16, marginTop: 14 },
  primaryButton: {
    flex: 1,
    backgroundColor: '#7c5ce8',
    borderRadius: 10,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  followingButton: { backgroundColor: '#222a45', borderWidth: 1, borderColor: '#7c5ce8' },
  primaryButtonText: { color: '#fff', fontWeight: '700', fontSize: 14 },

  // Modals
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBackground: { ...StyleSheet.absoluteFillObject },
  modalContent: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#0d1224',
    borderRadius: 24,
    overflow: 'hidden',
    alignItems: 'center',
    padding: 20,
  },
  modalCloseButton: { position: 'absolute', top: 16, right: 16, zIndex: 10, padding: 10 },
  modalCloseText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  avatarPreview: { width: '100%', height: 360, borderRadius: 20, backgroundColor: '#171d33' },
  bioModalContent: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#171d33',
    borderRadius: 24,
    padding: 20,
  },
  modalTitle: { color: '#fff', fontSize: 18, fontWeight: '800', marginBottom: 12 },
  bioInput: {
    backgroundColor: '#0d1224',
    borderRadius: 14,
    padding: 16,
    color: '#fff',
    minHeight: 140,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    marginBottom: 4,
  },
  charCount: { color: '#6f7691', fontSize: 11, textAlign: 'right', marginBottom: 12 },
  modalButtonsRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  modalButton: {
    flex: 1,
    borderRadius: 12,
    backgroundColor: '#0d1224',
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalButtonPrimary: { backgroundColor: '#7c5ce8' },
  modalButtonText: { color: '#fff', fontWeight: '700' },
  modalButtonPrimaryText: { color: '#fff', fontWeight: '800' },

  // Tabs
  filterTabBar: {
    flexDirection: 'row',
    marginTop: 20,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  tabButton: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  activeTabButton: { borderBottomWidth: 2, borderBottomColor: '#7c5ce8' },

  // Grid
  gridItem: { margin: 1, backgroundColor: '#171d33', position: 'relative' },
  gridImage: { width: '100%', height: '100%' },
  gridTextCard: { flex: 1, padding: 8, justifyContent: 'center', alignItems: 'center' },
  gridTextCardContent: { color: '#9aa0b4', fontSize: 11, textAlign: 'center' },
  gridLikeBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  gridLikeText: { color: '#fff', fontSize: 10, fontWeight: '700' },

  emptyGrid: { alignItems: 'center', marginTop: 40, paddingHorizontal: 20 },
  emptyGridIcon: { fontSize: 40, marginBottom: 10 },
  emptyGridText: { fontSize: 14, color: '#9aa0b4', textAlign: 'center' },

  // Skeletons
  profileSkeletonContainer: { flex: 1, backgroundColor: '#0d1224', paddingHorizontal: 16, paddingTop: 16 },
  skeletonCover: { width: '100%', height: 140, borderRadius: 20, marginBottom: 18, backgroundColor: '#171d33' },
  profileSkeletonHeader: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 18 },
  skeletonAvatar: { width: 92, height: 92, borderRadius: 46, backgroundColor: '#171d33' },
  profileSkeletonTextGroup: { flex: 1 },
  skeletonName: { width: '70%', height: 18, borderRadius: 10, marginBottom: 10, backgroundColor: '#171d33' },
  skeletonSubline: { width: '40%', height: 14, borderRadius: 10, backgroundColor: '#171d33' },
  skeletonStatsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
  skeletonStat: { flex: 1, height: 54, borderRadius: 16, backgroundColor: '#171d33', marginRight: 10 },
  profileSkeletonTabs: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
  skeletonTab: { flex: 1, height: 36, borderRadius: 18, backgroundColor: '#171d33', marginRight: 10 },
  profileSkeletonGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  skeletonGridItem: { borderRadius: 16, marginBottom: 6, backgroundColor: '#171d33' },
});

// Habillage de la refonte : seules les propriétés listées changent.
const overrides = StyleSheet.create({
  container: { backgroundColor: '#0e101a' },
  header: { backgroundColor: '#0e101a', borderBottomColor: '#1f2333' },
  headerUsername: { color: '#fff', fontWeight: '800' },
  coverBackground: { borderBottomLeftRadius: 22, borderBottomRightRadius: 22, overflow: 'hidden' },
  changeCoverButton: { borderRadius: 999, backgroundColor: 'rgba(14,16,26,0.65)' },
  avatar: { borderWidth: 3, borderColor: '#8b5cf6' },
  cameraBadge: { backgroundColor: '#8b5cf6', borderColor: '#0e101a' },
  displayName: { color: '#fff', fontSize: 23, fontWeight: '800' },
  regionText: { color: '#8f95a8' },
  bioText: { color: '#cfd2de', lineHeight: 20 },
  statsContainer: { marginHorizontal: 16, paddingVertical: 14, borderRadius: 18, borderWidth: 1, borderColor: '#262b3f', backgroundColor: '#161927' },
  statNumber: { color: '#fff', fontWeight: '800' },
  statLabel: { color: '#8f95a8' },
  actionRow: { paddingHorizontal: 16 },
  primaryButton: { flexGrow: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: '#7c5cf6' },
  followingButton: { backgroundColor: '#23273a', borderWidth: 1, borderColor: '#2f3550' },
  primaryButtonText: { color: '#fff', fontWeight: '800' },
  filterTabBar: { borderColor: '#1f2333' },
  activeTabButton: { borderBottomWidth: 2, borderColor: '#8b5cf6' },
  gridImage: { borderRadius: 8 },
  bioModalContent: { backgroundColor: '#161927', borderColor: '#262b3f' },
});
const styles = { ...baseStyles };
Object.keys(overrides).forEach((key) => { styles[key] = StyleSheet.flatten([baseStyles[key], overrides[key]]); });