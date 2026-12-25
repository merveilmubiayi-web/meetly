import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, FlatList, Image, Keyboard, Platform, Share, StatusBar, StyleSheet, useWindowDimensions, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { useI18n } from '../i18n/I18nContext';
import GlassIconButton from '../components/GlassIconButton';
import Video from 'react-native-video'; // Composant vidéo natif ultra performant
import SkeletonLoader from '../components/SkeletonLoader';
import CommentsModal from '../components/CommentsModal';
import { getAvatarUri } from '../constants/assets';
import TranslatedContent from '../components/TranslatedContent';
import { supabase } from '../lib/supabase';
import { debounce } from '../utils/debounce';
import { CommentIcon, HeartIcon, HomeIcon, ShareIcon } from '../components/icons';
import { uniqueChannelName } from '../utils/realtime';
import { resolveMediaReference } from '../services/privateMedia';

const getNowTimestamp = () => Date.now();

const toVideo = (item) => ({
  ...item,
  mediaUrl: item.media_url,
  authorName: item.author_name || 'Meetly user',
  likesCount: item.likes_count || 0,
  likedBy: Array.isArray(item.liked_by) ? item.liked_by : [],
});

// Mise à jour discrète : l'ordre déjà affiché ne bouge pas, les nouvelles vidéos arrivent à la fin.
// Sinon la liste saute à chaque like ou commentaire reçu en temps réel.
const mergeVideos = (current, fresh) => {
  const freshById = new Map(fresh.map((video) => [video.id, video]));
  const kept = current.filter((video) => freshById.has(video.id)).map((video) => freshById.get(video.id));
  const known = new Set(kept.map((video) => video.id));
  return [...kept, ...fresh.filter((video) => !known.has(video.id))];
};
const VIEWABILITY_CONFIG = {
  itemVisiblePercentThreshold: 70,
  minimumViewTime: 80,
  waitForInteraction: false,
};

export default function TikTokScreen({ navigation, route }) {
  const { tText, tFormat } = useI18n();
  const { width, height: windowHeight } = useWindowDimensions();
  const [viewportHeight, setViewportHeight] = useState(windowHeight);
  const startVideoId = route.params?.startVideoId || null;
  const [currentUserId, setCurrentUserId] = useState(null);
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [measured, setMeasured] = useState(false);
  const [initialIndex, setInitialIndex] = useState(0);
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const isFocused = useIsFocused();
  const hasLoadedRef = useRef(false);
  const [commentsPost, setCommentsPost] = useState(null);
  const flatListRef = useRef(null);
  const activeTrackIndexRef = useRef(0);
  const videoCountRef = useRef(0);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUserId(data.user?.id || null));
  }, []);
  
  const updateActiveTrackIndex = useCallback((index) => {
    if (index === null || index === undefined || index < 0 || index >= videoCountRef.current) return;
    if (activeTrackIndexRef.current === index) return;

    activeTrackIndexRef.current = index;
    setActiveTrackIndex(index);
  }, []);

  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    if (!viewableItems?.length) return;

    const nextVisibleItem = viewableItems.find((item) => item.isViewable && item.index !== null);
    if (nextVisibleItem?.index !== undefined && nextVisibleItem.index !== null) {
      updateActiveTrackIndex(nextVisibleItem.index);
    }
  }, [updateActiveTrackIndex]);

  const onContainerLayout = useCallback(({ nativeEvent }) => {
    const nextHeight = nativeEvent.layout.height;
    if (nextHeight > 0) {
      setMeasured(true);
      setViewportHeight((currentHeight) => (
        Math.abs(currentHeight - nextHeight) < 1 ? currentHeight : nextHeight
      ));
    }
  }, []);

  // replace : remplace la liste (tirer pour actualiser). Sinon, fusion discrète sans toucher à la position.
  const loadVideos = useCallback(async ({ replace = false } = {}) => {
    const { data, error } = await supabase.from('posts').select('*').eq('type', 'video').order('created_at', { ascending: false }).limit(50);
    if (error) {
      console.warn('Supabase videos failed:', error.message);
      setLoading(false);
      return;
    }
    const mediaCache = new Map();
    const resolveOnce = (reference) => {
      if (!reference) return Promise.resolve(null);
      if (!mediaCache.has(reference)) {
        mediaCache.set(reference, resolveMediaReference(reference).catch(() => null));
      }
      return mediaCache.get(reference);
    };
    const videoList = await Promise.all((data || []).map(async (item) => {
      const [mediaUrl, authorAvatar] = await Promise.all([
        resolveOnce(item.media_url || null),
        resolveOnce(item.author_avatar || null),
      ]);
      return { ...toVideo(item), mediaUrl, authorAvatar };
    }));

    if (!hasLoadedRef.current) {
      // Premier chargement : on ouvre directement sur la vidéo touchée dans l'accueil.
      hasLoadedRef.current = true;
      const start = Math.max(0, startVideoId ? videoList.findIndex((video) => video.id === startVideoId) : 0);
      videoCountRef.current = videoList.length;
      activeTrackIndexRef.current = start;
      setActiveTrackIndex(start);
      setInitialIndex(start);
      setVideos(videoList);
      setLoading(false);
      return;
    }

    setVideos((current) => {
      const next = replace ? videoList : mergeVideos(current, videoList);
      videoCountRef.current = next.length;
      return next;
    });
    setLoading(false);
  }, [startVideoId]);

  // Premier affichage : chargement initial ; ensuite, chaque retour sur l'écran actualise sans rien déplacer.
  useFocusEffect(
    useCallback(() => {
      loadVideos();
    }, [loadVideos])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadVideos({ replace: true });
    } finally {
      setRefreshing(false);
    }
  }, [loadVideos]);

  useEffect(() => {
    let active = true;
    // TikTokScreen n'affiche que les posts vidéo (loadVideos filtre déjà type=video) :
    // filtrer aussi l'abonnement évite un rechargement à chaque post texte/image publié
    // ailleurs dans l'app, qui n'a jamais concerné cet écran.
    const debouncedLoadVideos = debounce(() => { if (active) loadVideos(); }, 4000);
    const channel = supabase.channel(uniqueChannelName('video-feed')).on('postgres_changes', { event: '*', schema: 'public', table: 'posts', filter: 'type=eq.video' }, debouncedLoadVideos).subscribe();

    return () => {
      active = false;
      debouncedLoadVideos.cancel();
      supabase.removeChannel(channel);
    };
  }, [loadVideos]);

  const [followingIds, setFollowingIds] = useState([]);
  const [heartBurst, setHeartBurst] = useState(null); // { id, x, y, animScale, animOpacity }
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (!currentUserId) return;
    supabase.from('follows').select('following_id').eq('follower_id', currentUserId).then(({ data }) => {
      setFollowingIds((data || []).map((f) => f.following_id));
    });
  }, [currentUserId]);

  const handleFollowToggle = async (authorId) => {
    if (!currentUserId || !authorId || authorId === currentUserId) return;
    const isFollowing = followingIds.includes(authorId);
    if (isFollowing) {
      setFollowingIds((prev) => prev.filter((id) => id !== authorId));
      await supabase.from('follows').delete().eq('follower_id', currentUserId).eq('following_id', authorId);
    } else {
      setFollowingIds((prev) => [...prev, authorId]);
      await supabase.from('follows').insert({ follower_id: currentUserId, following_id: authorId });
    }
  };

  const triggerHeartAnimation = (x = width / 2 - 40, y = windowHeight / 2 - 40) => {
    const scale = new Animated.Value(0);
    const opacity = new Animated.Value(1);
    const id = Date.now();

    setHeartBurst({ id, x, y, scale, opacity });

    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1.4,
        friction: 3,
        tension: 40,
        useNativeDriver: Platform.OS !== 'web',
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 800,
        delay: 250,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]).start(() => {
      setHeartBurst((prev) => (prev?.id === id ? null : prev));
    });
  };

  const handleDoubleTap = (item) => {
    const now = getNowTimestamp();
    const DOUBLE_TAP_DELAY = 300;
    if (now - lastTapRef.current < DOUBLE_TAP_DELAY) {
      // Double tap detected
      triggerHeartAnimation();
      const currentLikedBy = Array.isArray(item.likedBy) ? item.likedBy : [];
      if (!currentLikedBy.includes(currentUserId)) {
        handleLike(item);
      }
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const handleLike = async (item) => {
    if (!currentUserId) return;
    const currentLikedBy = Array.isArray(item.likedBy) ? item.likedBy : [];
    const hasLiked = currentLikedBy.includes(currentUserId);
    const newLikedBy = hasLiked
      ? currentLikedBy.filter((id) => id !== currentUserId)
      : [...currentLikedBy, currentUserId];
    const newLikesCount = Math.max(0, (item.likesCount || 0) + (hasLiked ? -1 : 1));

    // Optimistic UI update
    setVideos((items) =>
      items.map((v) =>
        v.id !== item.id
          ? v
          : { ...v, likedBy: newLikedBy, likesCount: newLikesCount }
      )
    );

    try {
      if (hasLiked) {
        await supabase.from('post_likes').delete().eq('post_id', item.id).eq('user_id', currentUserId);
      } else {
        await supabase.from('post_likes').insert({ post_id: item.id, user_id: currentUserId });
      }
    } catch (error) {
      console.warn('Erreur like video:', error);
    }
  };

  const handleShare = async (item) => {
    try {
      const shareLine = tFormat('Regardez cette vidéo sur Meetly: {url}', { url: `https://meetly.app/posts/${item.id}` });
      await Share.share({
        message: item.caption ? `${item.caption}\n${shareLine}` : shareLine,
        url: item.mediaUrl,
        title: tFormat('Voir la vidéo de {name}', { name: item.authorName || 'Meetly' }),
      });
    } catch (error) {
      console.error('Erreur de partage:', error);
    }
  };

  // Composant pour chaque cellule vidéo plein écran
  const renderVideoItem = ({ item, index }) => {
    const isPaused = !isFocused || index !== activeTrackIndex;
    const shouldPrepareVideo = index === activeTrackIndex || index === activeTrackIndex + 1;
    const isLiked = Array.isArray(item.likedBy) && item.likedBy.includes(currentUserId);
    const isAuthor = item.author_id === currentUserId;
    const isFollowing = followingIds.includes(item.author_id);

    return (
      <View style={[styles.videoCard, { width, height: viewportHeight }]}>
        <TouchableOpacity
          activeOpacity={1}
          style={styles.videoTapSurface}
          onPress={() => handleDoubleTap(item)}
          accessibilityRole="none"
        >
          {shouldPrepareVideo ? (
            // La vidéo ne doit jamais intercepter les gestes : le balayage va à la liste, le toucher au cœur.
            <View pointerEvents="none" style={styles.fullVideo}>
              <Video
                source={{ uri: item.mediaUrl }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                repeat
                paused={isPaused}
                muted={isPaused}
                playsInline
              />
            </View>
          ) : null}
        </TouchableOpacity>

        {/* Cœur géant animé lors du Double-Tap */}
        {heartBurst && (
          <Animated.View
            style={[
              styles.floatingHeartContainer,
              {
                pointerEvents: 'none',
                transform: [{ scale: heartBurst.scale }],
                opacity: heartBurst.opacity,
              },
            ]}
          >
            <Text style={styles.floatingHeartIcon}>💖</Text>
          </Animated.View>
        )}

        {/* Overlay d'informations de l'auteur (Bas gauche) */}
        <View pointerEvents="none" style={styles.overlayContainer}>
          <Text style={styles.authorName}>@{item.authorName.replace(/\s+/g, '').toLowerCase()}</Text>
          {item.caption ? <TranslatedContent text={item.caption} contentType="post" contentId={item.id} textStyle={styles.captionText} showToggle={false} /> : null}
          
          <View style={styles.musicRow}>
            <Text style={styles.musicIcon}>🎵</Text>
            <Text style={styles.musicText} numberOfLines={1}>
              Son d’origine - @{item.authorName.replace(/\s+/g, '').toLowerCase()}
            </Text>
          </View>
        </View>

        {/* Actions sociales verticales (Droite) */}
        <View pointerEvents="box-none" style={styles.rightActionsContainer}>
          {/* Avatar avec bouton Follow */}
          <View style={styles.avatarWrapper}>
            <Image
              source={{ uri: getAvatarUri(item.authorAvatar, item.authorName) }}
              style={styles.authorAvatar}
              accessibilityLabel={tFormat('Photo de profil de {name}', { name: item.authorName || tText('l’auteur') })}
            />
            {!isAuthor && !isFollowing && (
              <TouchableOpacity
                style={styles.followBadge}
                onPress={() => handleFollowToggle(item.author_id)}
              >
                <Text style={styles.followBadgeText}>+</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Like */}
          <GlassIconButton
            icon={<HeartIcon size={22} color={isLiked ? '#ffffff' : '#c6c6ce'} />}
            label={String(item.likesCount || 0)}
            active={isLiked}
            style={styles.actionButton}
            onPress={() => handleLike(item)}
            accessibilityLabel={isLiked ? 'Retirer le j’aime' : 'Aimer la vidéo'}
          />

          <GlassIconButton
            icon={<CommentIcon size={22} color="#ffffff" />}
            label={String(item.comments_count || 0)}
            style={styles.actionButton}
            onPress={() => setCommentsPost(item)}
            accessibilityLabel="Afficher les commentaires"
          />
          
          {/* Partager */}
          <GlassIconButton
            icon={<ShareIcon size={22} color="#ffffff" />}
            label="Partager"
            style={styles.actionButton}
            onPress={() => handleShare(item)}
            accessibilityLabel="Partager la vidéo"
          />
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container} onLayout={onContainerLayout}>
      <View style={styles.homeButton}>
        <GlassIconButton
          icon={<HomeIcon size={22} color="#ffffff" />}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('HomeScreen'))}
          accessibilityLabel="Retourner à l'accueil"
        />
      </View>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      
      {loading || !measured ? (
        <View style={styles.centerLoading}>
          <SkeletonLoader style={[styles.skeletonVideoLarge, { width, height: viewportHeight }]} />
          <SkeletonLoader style={[styles.skeletonVideoLarge, { width, height: viewportHeight }]} />
        </View>
      ) : (
        <FlatList
          data={videos}
          keyExtractor={(item) => item.id}
          renderItem={renderVideoItem}
          ref={flatListRef}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          bounces={false}
          decelerationRate="fast"
          initialScrollIndex={initialIndex}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onScrollBeginDrag={() => Keyboard.dismiss()}
          onMomentumScrollBegin={() => Keyboard.dismiss()}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={VIEWABILITY_CONFIG}
          getItemLayout={(_, index) => ({ length: viewportHeight, offset: viewportHeight * index, index })}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={3}
          style={styles.list}
          onScrollToIndexFailed={({ index }) => {
            if (flatListRef.current) {
              flatListRef.current.scrollToOffset({ offset: index * viewportHeight, animated: true });
            }
          }}
        />
      )}
      <CommentsModal
        visible={Boolean(commentsPost)}
        post={commentsPost}
        onClose={() => setCommentsPost(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000', // Noir pur TikTok
  },
  centerLoading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  list: Platform.select({ web: { overscrollBehavior: 'contain' }, default: {} }),
  skeletonVideoLarge: { borderRadius: 24, backgroundColor: '#141418', marginBottom: 18 },
  videoCard: {
    position: 'relative',
  },
  videoTapSurface: {
    ...StyleSheet.absoluteFillObject,
  },
  fullVideo: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
  },
  overlayContainer: {
    position: 'absolute',
    bottom: 40,
    left: 16,
    right: 80,
    zIndex: 10,
  },
  authorName: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 16,
    marginBottom: 6,
    textShadow: '1px 1px 3px rgba(0, 0, 0, 0.6)',
  },
  captionText: {
    color: '#e0e0e0',
    fontSize: 14,
    lineHeight: 18,
    textShadow: '1px 1px 3px rgba(0, 0, 0, 0.6)',
  },
  rightActionsContainer: {
    position: 'absolute',
    right: 12,
    bottom: 100,
    alignItems: 'center',
    zIndex: 10,
  },
  actionButton: {
    alignItems: 'center',
    marginBottom: 20,
    width: 58,
  },
  homeButton: { position: 'absolute', top: 44, left: 16, zIndex: 20 },
  floatingHeartContainer: {
    position: 'absolute',
    top: '40%',
    left: 0,
    right: 0,
    zIndex: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingHeartIcon: {
    fontSize: 90,
  },
  avatarWrapper: {
    position: 'relative',
    marginBottom: 20,
    alignItems: 'center',
  },
  authorAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  followBadge: {
    position: 'absolute',
    bottom: -8,
    backgroundColor: '#fe2c55',
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followBadgeText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: 'bold',
    lineHeight: 18,
  },
  musicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  musicIcon: {
    fontSize: 14,
    marginRight: 6,
  },
  musicText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '500',
    maxWidth: '85%',
  },
});