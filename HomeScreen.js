import { useApp } from '../contexts/AppContext';
import VoiceNotePlayer from '../components/VoiceNotePlayer';
import TranslatedContent from '../components/TranslatedContent';
import { sendReport } from '../services/report';
import { AudioModule, createAudioPlayer, setAudioModeAsync, useAudioRecorder, RecordingPresets } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Svg, { Circle } from 'react-native-svg';
import MicIcon from '../components/icons/MicIcon';
import { subscribePostPublishEvents } from '../utils/postPublishEvents';
import { Animated, Easing, FlatList, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, Share, StatusBar, StyleSheet, View } from 'react-native';
import VideoPreview from '../components/VideoPreview';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomDrawerContent from '../components/CustomDrawerContent';
import GlassIconButton from '../components/GlassIconButton';
import SkeletonLoader from '../components/SkeletonLoader';
import { getAvatarUri } from '../constants/assets';
import ActiveLivesBar from './ActiveLivesBar';
import SponsoredCard from '../components/SponsoredCard';
import { supabase } from '../lib/supabase';
import { uploadPrivateMedia, getPrivateMediaDownloadUrl, resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';
import {
  MenuIcon,
  SearchIcon,
  HeartIcon,
  CommentIcon,
  BellIcon,
  ShareIcon,
  BookmarkIcon,
  CloseIcon,
  PlusButtonIcon,
} from '../components/icons';

const toDateValue = (value) => {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value?.toDate === 'function') return value.toDate();
  if (typeof value === 'number') return new Date(value);
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
  return null;
};

const isStoryVisible = (value) => {
  const createdAt = toDateValue(value);
  if (!createdAt) return false;
  const diffHours = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60);
  return diffHours <= 24;
};

const formatRelativeTime = (value, tText, tFormat, language) => {
  const createdAt = toDateValue(value);
  if (!createdAt) return tText('À l’instant');

  const diffMs = Date.now() - createdAt.getTime();
  if (diffMs < 0) return tText('À l’instant');
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 1) return tText('À l’instant');
  if (diffMinutes < 60) return tFormat('il y a {count} min', { count: diffMinutes });

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return tFormat('il y a {count} h', { count: diffHours });

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return tFormat('il y a {count} j', { count: diffDays });

  return createdAt.toLocaleDateString(language);
};

const REACTIONS = [
  { key: 'like', emoji: '👍', label: 'J’aime', color: '#3b82f6' },
  { key: 'love', emoji: '❤️', label: 'J’adore', color: '#ef4444' },
  { key: 'haha', emoji: '😂', label: 'Haha', color: '#f59e0b' },
  { key: 'wow', emoji: '😮', label: 'Wouah', color: '#f59e0b' },
  { key: 'sad', emoji: '😢', label: 'Triste', color: '#3b82f6' },
  { key: 'angry', emoji: '😡', label: 'Grr', color: '#ef4444' },
];
const FEED_VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 50 };

export default function HomeScreen({ navigation, route }) {
  const localizedAlert = useI18nAlert();
  const { language, tText, tFormat } = useI18n();
  const [supabaseUserId, setSupabaseUserId] = useState(null);
  const currentUserId = supabaseUserId;
  const insets = useSafeAreaInsets();

  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentUserProfile, setCurrentUserProfile] = useState(null);
  const { unreadCounts } = useApp();
  const [savedPostIds, setSavedPostIds] = useState([]);
  const [userReactions, setUserReactions] = useState({});
  const [activeReactionPostId, setActiveReactionPostId] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [commentInputs, setCommentInputs] = useState({});
  const [commentsByPost, setCommentsByPost] = useState({});
  const [searchQuery, setSearchQuery] = useState('');

  const [activePost, setActivePost] = useState(null);
  const [commentModalVisible, setCommentModalVisible] = useState(false);
  const [modalComments, setModalComments] = useState([]);
  const [modalCommentInput, setModalCommentInput] = useState('');
  const [modalRecording, setModalRecording] = useState(null);
  const modalAudioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [modalRecordingDuration, setModalRecordingDuration] = useState(0);
  const [modalAudioUploading, setModalAudioUploading] = useState(false);
  const [playingCommentId, setPlayingCommentId] = useState(null);
  const [audioSound, setAudioSound] = useState(null);
  const [postPublishProgress, setPostPublishProgress] = useState(null);

  const commentsListenerRef = useRef(null);
  const modalRecordingInterval = useRef(null);
  const audioSubscriptionRef = useRef(null);

  const [showCreateMenu] = useState(false);
  const createAnim = useMemo(() => new Animated.Value(0), []);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState(true);
  const [visibleVideoIds, setVisibleVideoIds] = useState([]);
  const onFeedViewableItemsChanged = useCallback(({ viewableItems }) => {
    setVisibleVideoIds(viewableItems.filter((entry) => entry.isViewable).map((entry) => entry.item.id));
  }, []);
  const [refreshing, setRefreshing] = useState(false);
  const feedListRef = useRef(null);
  const hasBeenFocusedRef = useRef(false);
  const isFocused = useIsFocused();

  const [drawerVisible, setDrawerVisible] = useState(false);
  const drawerAnim = useMemo(() => new Animated.Value(-320), []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setSupabaseUserId(data.user?.id || null));
  }, []);

  const handleSearchSubmit = () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    navigation.navigate('SearchResults', { query: trimmed });
  };

  useEffect(() => {
    return () => {
      if (commentsListenerRef.current) {
        commentsListenerRef.current();
        commentsListenerRef.current = null;
      }
      if (modalRecordingInterval.current) {
        clearInterval(modalRecordingInterval.current);
        modalRecordingInterval.current = null;
      }
      if (audioSound) {
        try {
          audioSound.release();
        } catch {}
      }
    };
  }, [audioSound]);

  const stopAudioPlayback = async () => {
    if (!audioSound) return;
    try {
      audioSound.pause();
      if (audioSubscriptionRef.current) {
        audioSubscriptionRef.current.remove();
        audioSubscriptionRef.current = null;
      }
      audioSound.remove();
    } catch (error) {
      console.warn('Erreur arrêt lecture audio:', error);
    }
    setAudioSound(null);
    setPlayingCommentId(null);
  };

  const closeCommentsModal = () => {
    if (commentsListenerRef.current) {
      commentsListenerRef.current();
      commentsListenerRef.current = null;
    }
    stopAudioPlayback();
    setCommentModalVisible(false);
    setActivePost(null);
    setModalComments([]);
    setModalCommentInput('');
    setModalRecording(null);
    setModalRecordingDuration(0);
    setModalAudioUploading(false);
  };

  const openComments = (post) => {
    setActivePost(post);
    setCommentModalVisible(true);
    if (commentsListenerRef.current) {
      commentsListenerRef.current();
      commentsListenerRef.current = null;
    }
    let active = true;
    const loadComments = async () => {
      const { data, error } = await supabase.from('comments').select('*').eq('post_id', post.id).order('created_at', { ascending: true });
      if (!active) return;
      if (error) {
        console.warn('Commentaires Supabase failed:', error.message);
        return;
      }
      const authorIds = [...new Set((data || []).map((comment) => comment.author_id))];
      const { data: people } = authorIds.length
        ? await supabase.from('profiles').select('id, name, username').in('id', authorIds)
        : { data: [] };
      if (!active) return;
      const names = Object.fromEntries((people || []).map((p) => [p.id, p.name || p.username]));
      setModalComments((data || []).map((comment) => ({
        ...comment,
        authorName: names[comment.author_id] || 'Membre',
        authorId: comment.author_id,
        text: comment.body,
        mediaType: comment.media_type,
        mediaUrl: comment.media_url,
        createdAt: comment.created_at,
      })));
    };
    loadComments();
    const channel = supabase.channel(uniqueChannelName(`comments-${post.id}`)).on('postgres_changes', { event: '*', schema: 'public', table: 'comments', filter: `post_id=eq.${post.id}` }, loadComments).subscribe();
    commentsListenerRef.current = () => {
      active = false;
      supabase.removeChannel(channel);
    };
  };

  const uploadCommentMediaToTigris = async (uri, resourceType = 'audio', fileName = 'upload_audio.m4a') => {
    // Expo Audio records WebM in browsers and M4A/AAC on iOS/Android.
    const webAudio = resourceType === 'audio' && Platform.OS === 'web';
    const normalizedFileName = webAudio ? fileName.replace(/\\.m4a$/i, '.webm') : fileName;
    const mimeType = resourceType === 'audio' ? (webAudio ? 'audio/webm' : 'audio/mp4') : resourceType === 'video' ? 'video/mp4' : 'image/jpeg';
    const uploaded = await uploadPrivateMedia(uri, { fileName: normalizedFileName, mimeType });
    return `tigris://${uploaded.key}`;
  };

  const submitComment = async (postId, { text, mediaType = 'text', mediaUrl = '', replyToId = null, replyToName = null }) => {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) {
      localizedAlert('Connexion requise', 'Tu dois être connecté pour commenter.');
      return null;
    }

    const commentBody = replyToName ? `@${replyToName} ${text?.trim() || ''}` : text?.trim() || '';

    const { data, error } = await supabase.from('comments').insert({
      post_id: postId,
      author_id: user.id,
      text: commentBody,
      body: commentBody,
      media_type: mediaType,
      media_url: mediaUrl || null,
      reply_to_id: replyToId || null,
    }).select().single();
    if (error) throw error;

    const formattedComment = {
      ...data,
      id: data.id,
      authorId: data.author_id,
      authorName: currentUserProfile?.displayName || user.email || 'Moi',
      text: data.body,
      mediaType: data.media_type,
      mediaUrl: data.media_url,
      createdAt: data.created_at,
      replyToId: data.reply_to_id,
    };

    setCommentsByPost((prev) => ({
      ...prev,
      [postId]: [...(prev[postId] || []), formattedComment],
    }));

    setModalComments((prev) => [...prev, formattedComment]);

    setPosts((prevPosts) =>
      prevPosts.map((p) =>
        p.id === postId
          ? { ...p, commentsCount: (p.commentsCount || 0) + 1 }
          : p
      )
    );

    setReplyingTo(null);
    return formattedComment;
  };

  const handleAddComment = async (postId, text = null) => {
    const commentText = text !== null ? text : commentInputs[postId];
    if (!commentText || !commentText.trim()) return;

    try {
      await submitComment(postId, {
        text: commentText.trim(),
        mediaType: 'text',
        replyToId: replyingTo?.commentId || null,
        replyToName: replyingTo?.authorName || null,
      });
      if (text === null) {
        setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
      } else {
        setModalCommentInput('');
      }
    } catch (error) {
      console.error('Erreur ajout commentaire:', error);
      localizedAlert('Erreur de commentaire', error?.message || 'Impossible d’envoyer ce commentaire.');
    }
  };

  const startRecordingComment = async () => {
    if (!activePost) return;

    try {
      const { granted } = await AudioModule.requestRecordingPermissionsAsync();
      if (!granted) {
        localizedAlert('Permission requise', 'L’accès au micro est nécessaire pour enregistrer un commentaire vocal.');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
      });

      await modalAudioRecorder.prepareToRecordAsync();
      modalAudioRecorder.record();
      setModalRecording(modalAudioRecorder);
      setModalRecordingDuration(0);
      modalRecordingInterval.current = setInterval(() => {
        setModalRecordingDuration((prev) => prev + 100);
      }, 100);
    } catch (error) {
      console.error('Erreur démarrage enregistrement vocal :', error);
      localizedAlert('Erreur', 'Impossible de démarrer l’enregistrement vocal.');
    }
  };

  const stopRecordingComment = async () => {
    if (!modalRecording || !activePost) return;

    try {
      await modalRecording.stop();
      const uri = modalRecording.uri;
      setModalRecording(null);
      if (modalRecordingInterval.current) {
        clearInterval(modalRecordingInterval.current);
        modalRecordingInterval.current = null;
        setModalRecordingDuration(0);
      }

      if (!uri) {
        throw new Error('Impossible de récupérer le fichier audio.');
      }

      setModalAudioUploading(true);
      const audioExtension = Platform.OS === 'web' ? 'webm' : 'm4a';
      const uploadedUrl = await uploadCommentMediaToTigris(uri, 'audio', `comment_${activePost.id}_${Date.now()}.${audioExtension}`);
      await submitComment(activePost.id, {
        text: 'Note vocale',
        mediaType: 'audio',
        mediaUrl: uploadedUrl,
      });
    } catch (error) {
      console.error('Erreur arrêt enregistrement vocal :', error);
      localizedAlert('Erreur', 'Impossible d’envoyer le commentaire vocal.');
    } finally {
      setModalAudioUploading(false);
    }
  };

  const togglePlayComment = async (comment) => {
    if (!comment.mediaUrl) return;
    if (playingCommentId === comment.id) {
      await stopAudioPlayback();
      return;
    }

    try {
      await stopAudioPlayback();
      let audioSource = comment.mediaUrl;
      if (audioSource.startsWith('tigris://')) {
        audioSource = await getPrivateMediaDownloadUrl(audioSource.slice('tigris://'.length));
      }
      const player = createAudioPlayer(audioSource, { updateInterval: 500 });
      audioSubscriptionRef.current = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          stopAudioPlayback();
        }
      });
      player.play();
      setAudioSound(player);
      setPlayingCommentId(comment.id);
    } catch (error) {
      console.error('Erreur lecture audio commentaire :', error);
      localizedAlert('Erreur audio', 'Impossible de lire la note vocale.');
    }
  };

  // Écoute de l'utilisateur et de ses favoris locaux
  useEffect(() => {
    if (!currentUserId) return;
    let active = true;
    const loadUserData = async () => {
      const [profileResult, savedResult, likesResult] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', currentUserId).maybeSingle(),
        supabase.from('saved_posts').select('post_id').eq('user_id', currentUserId),
        supabase.from('post_likes').select('post_id, reaction').eq('user_id', currentUserId),
      ]);
      if (!active) return;
      if (profileResult.error || savedResult.error || likesResult.error) {
        console.warn('Supabase user data failed:', profileResult.error?.message || savedResult.error?.message || likesResult.error?.message);
        return;
      }
      const profile = profileResult.data;
      const photoURL = await resolveMediaReference(profile?.avatar_url || null).catch(() => null);
      if (!active) return;
      setCurrentUserProfile(profile ? { ...profile, displayName: profile.name, photoURL } : null);
      setSavedPostIds((savedResult.data || []).map((item) => item.post_id));

      const reactionMap = Object.fromEntries((likesResult.data || []).map((item) => [item.post_id, item.reaction]));
      setUserReactions(reactionMap);
    };
    loadUserData();
    const channel = supabase.channel(`user-data-${currentUserId}-${Date.now()}`);
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${currentUserId}` }, loadUserData);
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'post_bookmarks', filter: `user_id=eq.${currentUserId}` }, loadUserData);
    channel.subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  // Récupération des posts et des stories depuis Supabase
  // keepOlder : rafraîchissement discret qui conserve les pages déjà chargées (et donc la position).
  const loadFeed = useCallback(async ({ keepOlder = false } = {}) => {
    const [storiesResult, postsResult] = await Promise.all([
      supabase.from('stories').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.from('posts').select('*').eq('is_story', false).order('created_at', { ascending: false }).limit(30),
    ]);

    if (storiesResult.error || postsResult.error) {
      const failedResults = [
        storiesResult.error ? { table: 'stories', error: storiesResult.error } : null,
        postsResult.error ? { table: 'posts', error: postsResult.error } : null,
      ].filter(Boolean);
      const details = failedResults
        .map(({ table, error: queryError }) => `${table}: ${queryError.code || 'erreur'} — ${queryError.message || 'lecture impossible'}`)
        .join(' | ');
      console.error('Supabase feed query failed:', details, failedResults);
      // Une erreur pendant un rafraîchissement discret laisse le fil affiché tel quel.
      if (keepOlder) return;
      setError(`Impossible de charger le fil (${details}). Réessaie dans un instant.`);
      setLoading(false);
      return;
    }

    const mapPost = (item) => ({
      ...item,
      authorId: item.author_id,
      authorName: item.author_name || 'Meetly User',
      authorAvatar: item.author_avatar,
      mediaUrl: item.media_url,
      thumbnailUrl: item.thumbnail_url,
      likesCount: item.likes_count || 0,
      likedBy: Array.isArray(item.liked_by) ? item.liked_by : [],
      commentsCount: item.comments_count || (Array.isArray(item.latest_comments) ? item.latest_comments.length : 0),
      createdAt: item.created_at,
      latestComments: Array.isArray(item.latest_comments) ? item.latest_comments : [],
    });

    const postsList = (await Promise.all((postsResult.data || []).map(async (row) => {
      const post = mapPost(row);
      const [mediaUrl, authorAvatar, thumbnailUrl] = await Promise.all([
        resolveMediaReference(post.mediaUrl).catch(() => null),
        resolveMediaReference(post.authorAvatar).catch(() => null),
        resolveMediaReference(post.thumbnailUrl).catch(() => null),
      ]);
      return { ...post, mediaUrl, authorAvatar, thumbnailUrl };
    }))).filter((item) => ['text', 'image', 'video'].includes(item.type));
    const storiesList = (await Promise.all((storiesResult.data || []).map(async (row) => {
      const story = mapPost(row);
      const [mediaUrl, authorAvatar] = await Promise.all([
        resolveMediaReference(story.mediaUrl).catch(() => null),
        resolveMediaReference(story.authorAvatar).catch(() => null),
      ]);
      return { ...story, mediaUrl, authorAvatar };
    }))).filter((item) => isStoryVisible(item.createdAt));

    setStories(storiesList);
    setPosts((previous) => {
      if (!keepOlder || !postsList.length) return postsList;
      const oldest = postsList[postsList.length - 1].createdAt;
      return [...postsList, ...previous.filter((item) => item.createdAt < oldest)];
    });
    const comments = Object.fromEntries(postsList.map((item) => [item.id, item.latestComments || []]));
    setCommentsByPost((previous) => (keepOlder ? { ...previous, ...comments } : comments));
    setLoading(false);
    setError(null);
  }, []);

  useEffect(() => {
    let dismissTimer = null;
    const unsubscribe = subscribePostPublishEvents((event) => {
      if (event.type === 'started') {
        setPostPublishProgress({ progress: 1 });
      } else if (event.type === 'progress') {
        setPostPublishProgress((current) => current
          ? { ...current, progress: Math.max(current.progress || 1, event.progress || 1) }
          : current);
      } else if (event.type === 'completed') {
        setPostPublishProgress({ progress: 100 });
        loadFeed({ keepOlder: true }).finally(() => {
          dismissTimer = setTimeout(() => setPostPublishProgress(null), 850);
        });
      } else if (event.type === 'failed') {
        setPostPublishProgress(null);
        localizedAlert('Erreur de publication', event.message || 'La publication n’a pas pu être envoyée.');
      }
    });
    return () => {
      unsubscribe();
      if (dismissTimer) clearTimeout(dismissTimer);
    };
  }, [loadFeed, localizedAlert]);

  useEffect(() => {
    let active = true;
    const fetchFeed = async () => {
      setLoading(true);
      try {
        await loadFeed();
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    fetchFeed();

    return () => {
      active = false;
    };
  }, [reloadKey, loadFeed]);

  // Au retour sur l'Accueil : mise à jour discrète. Le premier affichage est déjà chargé ci-dessus.
  useFocusEffect(
    useCallback(() => {
      if (!hasBeenFocusedRef.current) {
        hasBeenFocusedRef.current = true;
        return;
      }
      loadFeed({ keepOlder: true });
    }, [loadFeed])
  );

  // Toucher « Accueil » quand on y est déjà : remonte en haut du fil et l'actualise.
  const scrollToTopRequest = route.params?.scrollToTopAt;
  useEffect(() => {
    if (!scrollToTopRequest) return;
    const scrollToTopAndRefresh = async () => {
      feedListRef.current?.scrollToOffset({ offset: 0, animated: true });
      await loadFeed({ keepOlder: true });
    };
    scrollToTopAndRefresh();
  }, [scrollToTopRequest, loadFeed]);

  const handlePullRefresh = async () => {
    setRefreshing(true);
    try {
      await loadFeed();
      setHasMorePosts(true);
    } finally {
      setRefreshing(false);
    }
  };

  // Sélection d'une réaction multiple (Facebook-like)
  const handleSelectReaction = async (post, reactionKey = 'love') => {
    if (!currentUserId) {
      localizedAlert('Connexion requise', 'Connecte-toi pour réagir.');
      return;
    }
    setActiveReactionPostId(null);
    const prevReaction = userReactions[post.id];
    const isRemoving = prevReaction === reactionKey;

    const currentLikedBy = Array.isArray(post.likedBy) ? post.likedBy : [];
    const newLikedBy = isRemoving
      ? currentLikedBy.filter((id) => id !== currentUserId)
      : currentLikedBy.includes(currentUserId) ? currentLikedBy : [...currentLikedBy, currentUserId];
    
    const countDiff = isRemoving ? -1 : prevReaction ? 0 : 1;
    const newLikesCount = Math.max(0, (post.likesCount || 0) + countDiff);

    const previousLikesCount = Number(post.likesCount || 0);
    setUserReactions((prev) => ({ ...prev, [post.id]: isRemoving ? null : reactionKey }));
    setPosts((items) => items.map((item) => item.id !== post.id
      ? item
      : { ...item, likedBy: newLikedBy, likesCount: newLikesCount }));

    try {
      if (isRemoving) {
        const { error } = await supabase.from('post_likes')
          .delete().eq('post_id', post.id).eq('user_id', currentUserId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('post_likes').upsert(
          { post_id: post.id, user_id: currentUserId, reaction: reactionKey },
          { onConflict: 'post_id,user_id' }
        );
        if (error) throw error;
      }
      // Re-read the durable row after the write: the UI must reflect the database,
      // not only the optimistic state.
      const { data: persistedReaction, error: verifyError } = await supabase.from('post_likes')
        .select('post_id, reaction').eq('post_id', post.id).eq('user_id', currentUserId).maybeSingle();
      if (verifyError) throw verifyError;
      if (isRemoving ? Boolean(persistedReaction) : persistedReaction?.reaction !== reactionKey) {
        throw new Error('La réaction n’a pas été confirmée par la base de données.');
      }
    } catch (err) {
      console.warn('Erreur reaction:', err);
      setUserReactions((prev) => ({ ...prev, [post.id]: prevReaction || null }));
      setPosts((items) => items.map((item) => item.id !== post.id
        ? item
        : { ...item, likedBy: currentLikedBy, likesCount: previousLikesCount }));
      localizedAlert('Erreur', 'Le J’aime n’a pas pu être enregistré. Réessaie.');
    }
  };

  // Gestion des Likes basique (toggle)
  const handleLike = async (post) => {
    const prevReaction = userReactions[post.id];
    if (prevReaction) {
      await handleSelectReaction(post, prevReaction);
    } else {
      await handleSelectReaction(post, 'love');
    }
  };

  // Sauvegarde des posts favoris
  const toggleSavePost = async (post) => {
    if (!currentUserId) {
      localizedAlert('Connexion requise', 'Connecte-toi pour enregistrer des publications.');
      return;
    }

    try {
      const { data: saved, error: readError } = await supabase.from('saved_posts').select('post_id').eq('user_id', currentUserId).eq('post_id', post.id).maybeSingle();
      if (readError) throw readError;
      if (saved) {
        const { error } = await supabase.from('saved_posts').delete().eq('user_id', currentUserId).eq('post_id', post.id);
        if (error) throw error;
        // État mis à jour sans notification de succès.
      } else {
        const { error } = await supabase.from('saved_posts').insert({ user_id: currentUserId, post_id: post.id });
        if (error) throw error;
        // État mis à jour sans notification de succès.
      }
    } catch (error) {
      console.error('Erreur enregistrement post:', error);
      localizedAlert('Erreur', "L'opération a échoué.");
    }
  };

  const handleShare = async (item) => {
    try {
      const postUrl = `https://meetly.app/posts/${item.id}`;
      const isVideoPost = item.type === 'video';
      const shareLine = tFormat(isVideoPost ? 'Regardez cette vidéo sur Meetly: {url}' : 'Regardez cette publication sur Meetly: {url}', { url: postUrl });
      await Share.share({
        message: item.caption ? `${item.caption}\n${shareLine}` : shareLine,
        url: item.mediaUrl || postUrl,
        title: tFormat(isVideoPost ? 'Voir la vidéo de {name}' : 'Voir la publication de {name}', { name: item.authorName || 'Meetly' }),
      });
    } catch (error) {
      console.error('Erreur de partage:', error);
    }
  };

  const handleLoadMore = async () => {
    if (loadingMore || !hasMorePosts || posts.length === 0) return;
    const lastPost = posts[posts.length - 1];
    if (!lastPost?.createdAt) return;

    setLoadingMore(true);
    try {
      const { data, error: fetchErr } = await supabase
        .from('posts')
        .select('*')
        .eq('is_story', false)
        .lt('created_at', lastPost.createdAt)
        .order('created_at', { ascending: false })
        .limit(15);

      if (fetchErr) throw fetchErr;
      if (!data || data.length === 0) {
        setHasMorePosts(false);
      } else {
        const mapPost = (item) => ({
          ...item,
          authorId: item.author_id,
          authorName: item.author_name || 'Meetly User',
          authorAvatar: item.author_avatar,
          mediaUrl: item.media_url,
          likesCount: item.likes_count || 0,
          likedBy: Array.isArray(item.liked_by) ? item.liked_by : [],
          commentsCount: item.comments_count || (Array.isArray(item.latest_comments) ? item.latest_comments.length : 0),
          createdAt: item.created_at,
          latestComments: Array.isArray(item.latest_comments) ? item.latest_comments : [],
        });
        const newPosts = (await Promise.all(data.map(async (row) => {
          const post = mapPost(row);
          const [mediaUrl, authorAvatar, thumbnailUrl] = await Promise.all([
            resolveMediaReference(post.mediaUrl).catch(() => null),
            resolveMediaReference(post.authorAvatar).catch(() => null),
            resolveMediaReference(post.thumbnail_url || null).catch(() => null),
          ]);
          return { ...post, mediaUrl, authorAvatar, thumbnailUrl };
        }))).filter((item) => ['text', 'image', 'video'].includes(item.type));
        if (newPosts.length < 15) setHasMorePosts(false);
        setPosts((prev) => [...prev, ...newPosts]);
      }
    } catch (err) {
      console.warn('Erreur chargement posts supplémentaires:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  const handlePostOptions = (post) => {
    const isOwner = post.authorId === currentUserId;
    if (isOwner) {
      localizedAlert(
        'Options de publication',
        'Que souhaites-tu faire ?',
        [
          {
            text: 'Supprimer la publication',
            style: 'destructive',
            onPress: () => confirmDeletePost(post.id),
          },
          {
            text: 'Copier le texte',
            onPress: () => {
              if (post.caption) Clipboard.setStringAsync(post.caption);
              // Copie silencieuse.
            },
          },
          { text: 'Annuler', style: 'cancel' },
        ]
      );
    } else {
      localizedAlert(
        'Options',
        'Que souhaites-tu faire ?',
        [
          {
            text: 'Masquer cette publication',
            onPress: () => {
              setPosts((prev) => prev.filter((p) => p.id !== post.id));
              // Retrait silencieux du fil.
            },
          },
          {
            text: 'Signaler la publication',
            style: 'destructive',
            onPress: () => sendReport(`[Signalement publication] id=${post.id}`)
              .then(() => localizedAlert('Merci', 'Signalement envoyé à l’équipe.'))
              .catch(() => localizedAlert('Erreur', 'Signalement non envoyé.')),
          },
          {
            text: 'Copier le texte',
            onPress: () => {
              if (post.caption) Clipboard.setStringAsync(post.caption);
              // Copie silencieuse.
            },
          },
          { text: 'Annuler', style: 'cancel' },
        ]
      );
    }
  };

  const confirmDeletePost = async (postId) => {
    try {
      const { error: delErr } = await supabase.from('posts').delete().eq('id', postId);
      if (delErr) throw delErr;
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      // Publication retirée du fil sans notification.
    } catch (err) {
      console.error('Erreur suppression post:', err);
      localizedAlert('Erreur', 'Impossible de supprimer la publication.');
    }
  };

  const renderPostItem = ({ item }) => {
    const isLiked = item.likedBy && item.likedBy.includes(currentUserId);
    const isSaved = savedPostIds.includes(item.id);
    const userReactionKey = userReactions[item.id];
    const userReactionObj = REACTIONS.find((r) => r.key === userReactionKey);
    const isReactionActive = Boolean(userReactionObj || isLiked);
    const reactionColor = userReactionObj ? userReactionObj.color : isLiked ? '#fe2c55' : '#ffffff';
    const reactionIcon = <HeartIcon size={20} color={reactionColor} filled={isReactionActive} />;
    const postContent = item.text || item.caption || '';
    return (
      <View style={styles.postContainer}>
        <View style={styles.postHeader}>
          <Image source={{ uri: getAvatarUri(item.authorAvatar, item.authorName) }} style={styles.postAvatar} accessibilityLabel={tFormat('Photo de profil de {name}', { name: item.authorName || tText('l’auteur') })} />
          <View style={styles.postHeaderInfo}>
            <Text style={styles.postAuthorName} translate={false}>{item.authorName || tText('Anonyme')}</Text>
            <Text style={styles.postTime} translate={false}>{formatRelativeTime(item.createdAt, tText, tFormat, language)}</Text>
          </View>
          <TouchableOpacity style={styles.moreButton} onPress={() => handlePostOptions(item)}>
            <Text style={styles.moreButtonText}>•••</Text>
          </TouchableOpacity>
        </View>
        {postContent ? <TranslatedContent text={postContent} contentType="post" contentId={item.id} textStyle={styles.postCaption} /> : null}
        {item.type === 'image' && item.mediaUrl ? (
          <Image source={{ uri: item.mediaUrl }} style={styles.postMedia} resizeMode="cover" accessibilityLabel={tFormat('Image publiée par {name}', { name: item.authorName || tText('l’auteur') })} />
        ) : null}

        {item.type === 'video' ? (
          <VideoPreview
            post={item}
            active={isFocused && visibleVideoIds.includes(item.id)}
            onOpen={() => navigation.navigate('TikTokScreen', { startVideoId: item.id })}
          />
        ) : null}
        {/* ─── BARRE FLOTTANTE DE RÉACTIONS (FACEBOOK-LIKE) ─── */}
        {activeReactionPostId === item.id && (
          <View style={styles.reactionPickerBar}>
            {REACTIONS.map((r) => (
              <TouchableOpacity
                key={r.key}
                style={styles.reactionPickerBtn}
                onPress={() => handleSelectReaction(item, r.key)}
              >
                <Text style={styles.reactionPickerEmoji}>{r.emoji}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity onPress={() => setActiveReactionPostId(null)} style={styles.reactionPickerClose}>
              <Text style={styles.reactionPickerCloseText}>✕</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.postActions}>
          <View style={styles.leftActions}>
            <TouchableOpacity style={styles.feedAction} onPress={() => handleLike(item)}
              onLongPress={() => setActiveReactionPostId(activeReactionPostId === item.id ? null : item.id)} accessibilityLabel="Aimer la publication">
              {reactionIcon}
              <Text style={styles.feedCount} translate={false}>{item.likesCount || 0}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.feedAction} onPress={() => openComments(item)} accessibilityLabel="Afficher les commentaires">
              <CommentIcon size={22} color="#ffffff" />
              <Text style={styles.feedCount} translate={false}>{item.commentsCount || (commentsByPost[item.id] || []).length || 0}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.feedAction} onPress={() => handleShare(item)} accessibilityLabel="Partager la publication">
              <ShareIcon size={22} color="#ffffff" />
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.feedAction} onPress={() => toggleSavePost(item)}
            accessibilityLabel={isSaved ? 'Retirer des favoris' : 'Ajouter aux favoris'}>
            <BookmarkIcon size={22} color={isSaved ? '#a873f8' : '#ffffff'} filled={isSaved} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const startLive = () => {
    // Auparavant : logique de démarrage de live dupliquée ici (préfixe de salon et
    // mode différents de LiveStreamScreen). Un seul chemin maintenant : celui de
    // LiveStreamScreen, qui est aussi celui que les spectateurs rejoignent.
    navigation.navigate('LiveStreamScreen');
  };

  const createMenuTranslate = createAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [80, 0],
  });

  const openDrawer = () => {
    setDrawerVisible(true);
    Animated.timing(drawerAnim, {
      toValue: 0,
      duration: 220,
      easing: Easing.out(Easing.ease),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };

  const closeDrawer = () => {
    Animated.timing(drawerAnim, {
      toValue: -320,
      duration: 220,
      easing: Easing.out(Easing.ease),
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => setDrawerVisible(false));
  };

  const retryFetch = () => {
    setError(null);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0d1224" />
      {error && (
        <View style={{ backgroundColor: '#3b0000', padding: 10, alignItems: 'center' }}>
          <Text style={{ color: '#fff' }}>{error}</Text>
          <TouchableOpacity onPress={retryFetch} style={{ marginTop: 8 }}>
            <Text style={{ color: '#7c5ce8', fontWeight: '700' }}>Réessayer</Text>
          </TouchableOpacity>
        </View>
      )}
      
      {drawerVisible ? (
        <View style={styles.drawerOverlay}>
          <TouchableOpacity style={styles.drawerBackdrop} activeOpacity={1} onPress={closeDrawer} />
          <Animated.View style={[styles.drawerPanel, { transform: [{ translateX: drawerAnim }] }]}>
            <CustomDrawerContent navigation={navigation} onClose={closeDrawer} />
          </Animated.View>
        </View>
      ) : null}

      <View style={[styles.appHeader, { paddingTop: 12 + insets.top }]}>
        <Text style={styles.logoText} translate={false}>MEETLY</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.headerIcon} onPress={openDrawer} accessibilityLabel="Menu">
            <MenuIcon size={24} color="#ffffff" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIcon} onPress={() => navigation.navigate('NotificationScreen')} accessibilityLabel="Notifications">
            <BellIcon size={24} color="#ffffff" />
            {unreadCounts.notifications > 0 ? (
              <View style={styles.bellBadge}><Text style={styles.bellBadgeText} translate={false}>{unreadCounts.notifications > 99 ? '99+' : unreadCounts.notifications}</Text></View>
            ) : null}
          </TouchableOpacity>
        </View>
      </View>

      {postPublishProgress ? (
        <View style={styles.publishProgressBanner}>
          <View style={styles.publishProgressRing}>
            <Svg width={44} height={44} viewBox="0 0 44 44">
              <Circle cx="22" cy="22" r="18" stroke="#2f3858" strokeWidth="4" fill="none" />
              <Circle
                cx="22" cy="22" r="18"
                stroke="#ffffff"
                strokeWidth="4"
                fill="none"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 18}
                strokeDashoffset={2 * Math.PI * 18 * (1 - (postPublishProgress.progress || 1) / 100)}
                rotation="-90"
                origin="22, 22"
              />
            </Svg>
            <Text style={styles.publishProgressPercent}>{Math.round(postPublishProgress.progress || 1)}%</Text>
          </View>
          <View style={styles.publishProgressCopy}>
            <Text style={styles.publishProgressTitle}>Publication en cours</Text>
            <Text style={styles.publishProgressSubtitle}>Votre contenu arrive dans le fil…</Text>
          </View>
        </View>
      ) : null}

      {loading ? (
        <View style={[styles.centerLoading, { paddingBottom: 92 + insets.bottom }]}> 
          <SkeletonLoader style={styles.skeletonHeader} />
          <View style={styles.skeletonStoriesRow}>
            {[...Array(4)].map((_, index) => (
              <SkeletonLoader key={index} style={styles.skeletonStory} />
            ))}
          </View>
          <SkeletonLoader style={styles.skeletonLine} />
          {[...Array(3)].map((_, index) => (
            <SkeletonLoader key={index} style={styles.skeletonPost} />
          ))}
        </View>
      ) : (
        <>
          <FlatList            ref={feedListRef}
            data={posts}
            keyExtractor={(item) => item.id}
            renderItem={({ item, index }) => (
              <>
                {renderPostItem({ item })}
                {/* Après la 3e publication, ou la dernière si le fil est plus court. */}
                {index === Math.min(2, posts.length - 1) ? <SponsoredCard userId={supabaseUserId} focused={isFocused} /> : null}
              </>
            )}
            initialNumToRender={4}
            maxToRenderPerBatch={4}
            windowSize={7}
            showsVerticalScrollIndicator={false}
            style={styles.feedList}
            refreshing={refreshing}
            onRefresh={handlePullRefresh}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.4}
            onViewableItemsChanged={onFeedViewableItemsChanged}
            viewabilityConfig={FEED_VIEWABILITY_CONFIG}
            ListFooterComponent={
              loadingMore ? (
                <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                  <Text style={{ color: '#9aa0b4', fontSize: 13 }}>Chargement...</Text>
                </View>
              ) : null
            }
            contentContainerStyle={[styles.scrollListPadding, { paddingBottom: 92 + insets.bottom }]}
            ListHeaderComponent={
              <View style={styles.headerExtension}>
                {/* ─── LIVES EN COURS ─── */}
                <ActiveLivesBar navigation={navigation} />

                {/* ─── SECTION STORIES ─── */}
                <View style={styles.storiesSection}>
                  <Text style={styles.sectionTitle}>Stories</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.storiesListContent}
                  >
                    <TouchableOpacity
                      style={styles.addStoryCard}
                      onPress={() => navigation.navigate('StudioPostScreen', { type: 'story' })}
                    >
                      <View style={styles.addStoryCircle}>
                        <PlusButtonIcon size={20} variant="outline" color="#a873f8" />
                      </View>
                      <Text style={styles.storyUsername} numberOfLines={1}>Ajouter</Text>
                    </TouchableOpacity>

                    {stories.map((story, idx) => (
                      <TouchableOpacity key={story.id} style={styles.storyCard} onPress={() => navigation.navigate('StoryViewer', { startIndex: idx })}>
                        <View style={styles.storyImageContainer}>
                          <Image
                            source={{ uri: getAvatarUri(story.authorAvatar, story.authorName) }}
                            style={styles.storyAvatar}
                            accessibilityLabel={tFormat('Story de {name}', { name: story.authorName || tText('un utilisateur') })}
                          />
                        </View>
                        <Text style={styles.storyUsername} numberOfLines={1}>
                          {story.authorName ? <Text translate={false}>{story.authorName.split(' ')[0]}</Text> : 'User'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>

                {/* ─── BARRE DE RECHERCHE ─── */}
                <View style={styles.searchBarContainer}>
                  <View style={{ marginRight: 8 }}>
                    <SearchIcon size={18} color="#9aa0b4" />
                  </View>
                  <TextInput
                    style={styles.searchInput} 
                    placeholder="Rechercher une personne, une vidéo…"
                    placeholderTextColor="#9aa0b4"
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    returnKeyType="search"
                    onSubmitEditing={handleSearchSubmit}
                  />
                  {searchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setSearchQuery('')}>
                      <CloseIcon size={16} color="#9aa0b4" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            }
          />

          {/* Commentaire modal half screen */}
          <Modal visible={commentModalVisible} transparent animationType="slide">
            <View style={styles.commentModalOverlay}>
              <TouchableOpacity style={styles.commentModalBackdrop} activeOpacity={1} onPress={closeCommentsModal} />
              <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={styles.commentModalSheet} 
              >
                <View style={styles.commentModalHandle} />
                <View style={styles.commentModalHeader}>
                  <Text style={styles.commentModalTitle}>Commentaires</Text>
                  <TouchableOpacity onPress={closeCommentsModal} style={styles.commentModalCloseButton}>
                    <Text style={styles.commentModalClose}>✕</Text>
                  </TouchableOpacity>
                </View>
                {activePost ? (
                  <Text style={styles.commentModalSubtitle}>Publication de {activePost.authorName || 'Anonyme'}</Text>
                ) : null}
                {modalComments.length === 0 ? (
                  <View style={styles.commentEmpty}>
                    <Text style={styles.commentEmptyText}>Aucun commentaire pour l’instant.</Text>
                  </View>
                ) : (
                  <FlatList
                    data={modalComments}
                    keyExtractor={(item) => item.id}
                    renderItem={({ item }) => (
                      <View style={[styles.commentModalItem, item.replyToId && styles.commentReplyItem]}>
                          <Text translate={false} style={styles.commentModalAuthor}>{item.authorName || 'Anonyme'}</Text>
                        {item.mediaType === 'audio' && item.mediaUrl ? (
                          <VoiceNotePlayer
                            uri={item.mediaUrl}
                            storageKey={item.mediaUrl.startsWith('tigris://') ? item.mediaUrl.slice('tigris://'.length) : undefined}
                            messageId={item.id}
                            currentPlayingId={playingCommentId}
                            onPlayStart={setPlayingCommentId}
                            onPlayStop={() => setPlayingCommentId(null)}
                          />
                        ) : (
                          <TranslatedContent text={item.text || ''} contentType="comment" contentId={item.id} textStyle={styles.commentModalText} />
                        )}
                        <TouchableOpacity
                          style={styles.replyCommentButton}
                          onPress={() => setReplyingTo({ commentId: item.id, authorName: item.authorName || 'utilisateur' })}
                        >
                          <Text style={styles.replyCommentText}>Répondre</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={styles.commentModalList}
                  />
                )}
                {replyingTo ? (
                  <View style={styles.replyingBanner}>
                    <Text style={styles.replyingBannerText}>Réponse à @{replyingTo.authorName}</Text>
                    <TouchableOpacity onPress={() => setReplyingTo(null)}>
                      <Text style={styles.replyingBannerClose}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                <View style={styles.commentModalInputRow}>
                  <TouchableOpacity
                    style={[styles.voiceButton, modalRecording ? styles.voiceButtonRecording : null]}
                    onPress={async () => {
                      if (modalRecording) {
                        await stopRecordingComment();
                      } else {
                        await startRecordingComment();
                      }
                    }}
                  >
                    {modalRecording ? <View style={styles.recordingStopMark} /> : <MicIcon size={22} color="#ffffff" />}
                  </TouchableOpacity>
                  <TextInput
                    style={styles.commentModalInput} 
                    placeholder="Écrire un commentaire..."
                    placeholderTextColor="#9aa0b4"
                    value={modalCommentInput}
                    onChangeText={setModalCommentInput}
                  />
                  <TouchableOpacity
                    style={styles.commentButton}
                    onPress={() => handleAddComment(activePost?.id, modalCommentInput)}
                    disabled={modalAudioUploading}
                  >
                    <Text style={styles.commentButtonText}>{modalAudioUploading ? 'Envoi...' : 'Envoyer'}</Text>
                  </TouchableOpacity>
                </View>
                {modalRecording ? (
                  <Text style={styles.commentModalStatus}>Enregistrement : {Math.floor(modalRecordingDuration / 1000)}s</Text>
                ) : null}
              </KeyboardAvoidingView>
            </View>
          </Modal>

          {/* Boutons d'options d'ajouts */}
          <Animated.View style={[styles.createMenuContainer, { transform: [{ translateY: createMenuTranslate }] }]}> 
            {showCreateMenu && (
              <View style={styles.createMenuInner}>
                <TouchableOpacity style={styles.createOption} onPress={() => navigation.navigate('StudioPostScreen', { type: 'image' })}>
                  <Text style={styles.createEmoji}>🖼️</Text>
                  <Text style={styles.createLabel}>Image</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.createOption} onPress={() => navigation.navigate('StudioPostScreen', { type: 'video' })}>
                  <Text style={styles.createEmoji}>🎥</Text>
                  <Text style={styles.createLabel}>Vidéo</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.createOption} onPress={() => navigation.navigate('StudioPostScreen', { type: 'text' })}>
                  <Text style={styles.createEmoji}>✍️</Text>
                  <Text style={styles.createLabel}>Texte</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.createOption} onPress={() => startLive()}>
                  <Text style={styles.createEmoji}>🔴</Text>
                  <Text style={styles.createLabel}>Live</Text>
                </TouchableOpacity>
              </View>
            )}
          </Animated.View>

        </>
      )}
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d1224',
  },
  appHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: '#0d1224',
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  skeletonHeader: {
    width: '70%',
    height: 16,
    borderRadius: 10,
    marginBottom: 16,
    backgroundColor: '#171d33',
  },
  skeletonStoriesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 18,
    paddingHorizontal: 16,
  },
  skeletonStory: {
    width: 72,
    height: 92,
    borderRadius: 18,
    backgroundColor: '#171d33',
  },
  skeletonLine: {
    width: '90%',
    height: 14,
    borderRadius: 10,
    marginBottom: 20,
    alignSelf: 'center',
    backgroundColor: '#171d33',
  },
  skeletonPost: {
    width: '90%',
    height: 180,
    borderRadius: 22,
    marginBottom: 16,
    alignSelf: 'center',
    backgroundColor: '#171d33',
  },
  headerMenuButton: {
    padding: 4,
  },
  menuIcon: {
    fontSize: 22,
    color: '#fff',
  },
  logoText: {
    fontSize: 24,
    fontWeight: '900',
    color: '#fff',
    letterSpacing: 1.5,
  },
  profileHeaderButton: {
    padding: 2,
  },
  headerProfileAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#7c5ce8',
  },
  publishProgressBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 6,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#171d33',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  publishProgressRing: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  publishProgressPercent: {
    position: 'absolute',
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  publishProgressCopy: {
    marginLeft: 12,
    flex: 1,
  },
  publishProgressTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  publishProgressSubtitle: {
    color: '#9aa0b4',
    fontSize: 11,
    marginTop: 3,
  },
  centerLoading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  storiesContainer: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
    marginBottom: 8,
  },
  storyCard: {
    alignItems: 'center',
    marginRight: 16,
  },
  storyImageContainer: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    borderColor: '#7c5ce8',
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  storyAvatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#171d33',
  },
  storyUsername: {
    color: '#9aa0b4',
    fontSize: 11,
    marginTop: 6,
    maxWidth: 68,
    textAlign: 'center',
  },
  postContainer: {
    backgroundColor: '#171d33',
    marginBottom: 10,
    borderRadius: 16,
    marginHorizontal: 12,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.03)',
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  postAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#0d1224',
  },
  postHeaderInfo: {
    flex: 1,
    marginLeft: 12,
  },
  postAuthorName: {
    color: '#f0f0f2',
    fontWeight: '700',
    fontSize: 14,
  },
  postTime: {
    color: '#6f7691',
    fontSize: 11,
    marginTop: 2,
  },
  moreButton: {
    padding: 4,
  },
  moreButtonText: {
    color: '#6f7691',
    fontSize: 14,
  },
  postCaption: {
    color: '#f0f0f2',
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  postMedia: {
    width: '100%',
    height: 300,
    backgroundColor: '#0d1224',
    marginBottom: 12,
  },
  videoPreview: {
    width: '100%',
    height: 300,
    marginBottom: 12,
    justifyContent: 'center',
    backgroundColor: '#171d33',
  },
  videoPreviewMedia: {
    width: '100%',
    height: '100%',
  },
  videoGestureHint: {
    position: 'absolute',
    left: 12,
    bottom: 14,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
  },
  videoGestureHintText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  postActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 4,
  },
  leftActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 20,
  },
  saveActionButton: {
    width: 50,
    height: 44,
  },
  actionText: {
    color: '#9aa0b4',
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 6,
  },
  commentsSection: {
    paddingHorizontal: 14,
    marginTop: 8,
  },
  commentText: {
    color: '#c6c6ce',
    fontSize: 12,
    marginBottom: 4,
  },
  commentAuthor: {
    color: '#fff',
    fontWeight: '700',
  },
  commentInputRow: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    marginTop: 10,
    gap: 8,
  },
  commentInput: {
    flex: 1,
    backgroundColor: '#0d1224',
    borderRadius: 10,
    color: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  commentButton: {
    backgroundColor: '#7c5ce8',
    borderRadius: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  commentButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  feedList: {
    flex: 1,
  },
  scrollListPadding: {
    paddingBottom: 90,
  },
  drawerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 999,
    flexDirection: 'row',
  },
  drawerBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  drawerPanel: {
    width: 300,
    height: '100%',
    backgroundColor: '#0d1224',
  },
  bottomTabBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(10, 10, 12, 0.85)',
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderTopWidth: 1, 
    borderColor: 'rgba(255, 255, 255, 0.1)',
    paddingBottom: 25, 
    paddingTop: 14,
    justifyContent: 'space-around',
    alignItems: 'center',
    boxShadow: '0px -4px 8px rgba(0, 0, 0, 0.2)',
    elevation: 10,
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 60,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'transparent'
  },
  tabIcon: {
    fontSize: 24,
    color: 'rgba(255, 255, 255, 0.5)',
  },
  tabIconActive: {
    fontSize: 24,
    color: '#ffffff',
  },
  tabLabel: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 10,
    marginTop: 2,
    fontWeight: '500',
  },
  tabItemPlus: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  plusCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#7c5ce8',
    justifyContent: 'center',
    alignItems: 'center',
    boxShadow: '0px 4px 6px rgba(124, 92, 232, 0.3)',
    elevation: 5,
  },
  plusIconText: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '600',
    marginTop: -2,
  },
  createMenuContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 80,
    alignItems: 'center',
    pointerEvents: 'box-none',
    zIndex: 100,
  },
  createMenuInner: {
    backgroundColor: 'rgba(20, 20, 24, 0.95)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  createOption: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 68,
  },
  createEmoji: {
    fontSize: 22,
  },
  createLabel: {
    fontSize: 11,
    color: '#fff',
    marginTop: 6,
  },
  commentModalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  commentModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  commentModalSheet: {
    backgroundColor: '#171d33',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    maxHeight: '62%',
    minHeight: '52%',
  },
  commentModalHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#6f7691',
    alignSelf: 'center',
    marginBottom: 10,
  },
  commentModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  commentModalTitle: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  commentModalCloseButton: {
    padding: 8,
  },
  commentModalClose: {
    color: '#fff',
    fontSize: 18,
  },
  commentModalSubtitle: {
    color: '#9aa0b4',
    fontSize: 12,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  commentModalList: {
    paddingHorizontal: 0,
    paddingBottom: 10,
  },
  commentModalItem: {
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  commentReplyItem: {
    marginLeft: 20,
    borderLeftWidth: 2,
    borderLeftColor: '#7c5ce8',
  },
  replyCommentButton: {
    alignSelf: 'flex-start',
    marginTop: 7,
  },
  replyCommentText: {
    color: '#b7a2f5',
    fontSize: 11,
    fontWeight: '700',
  },
  replyingBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#222a45',
  },
  replyingBannerText: {
    color: '#b7a2f5',
    fontSize: 12,
  },
  replyingBannerClose: {
    color: '#fff',
  },
  commentModalAuthor: {
    color: '#fff',
    fontWeight: '700',
    marginBottom: 4,
    fontSize: 13,
  },
  commentModalText: {
    color: '#c6c6ce',
    fontSize: 13,
    lineHeight: 18,
  },
  commentEmpty: {
    paddingHorizontal: 16,
    paddingVertical: 24,
    alignItems: 'center',
  },
  commentEmptyText: {
    color: '#9aa0b4',
    fontSize: 13,
  },
  commentModalInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  commentModalInput: {
    flex: 1,
    backgroundColor: '#0d1224',
    borderRadius: 14,
    color: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginHorizontal: 10,
    fontSize: 13,
    maxHeight: 100,
  },
  commentModalStatus: {
    color: '#9aa0b4',
    fontSize: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  voiceButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#222a45',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  recordingStopMark: {
    width: 12,
    height: 12,
    borderRadius: 3,
    backgroundColor: '#ffffff',
  },
  voiceButtonRecording: {
    backgroundColor: '#c4295a',
  },
  voiceButtonText: {
    fontSize: 18,
  },
  headerExtension: {
    backgroundColor: '#0d1224',
    paddingBottom: 10,
  },
  storiesSection: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.03)',
  },
  sectionTitle: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
    marginLeft: 16,
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  storiesListContent: {
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  addStoryCard: {
    alignItems: 'center',
    marginRight: 14,
    width: 65,
  },
  addStoryCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#171d33',
    borderWidth: 2,
    borderColor: '#7c5ce8',
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  addStoryPlus: {
    color: '#7c5ce8',
    fontSize: 22,
    fontWeight: 'bold',
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171d33',
    borderRadius: 12,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    color: '#fff',
    fontSize: 14,
    height: '100%',
  },
  clearSearchIcon: {
    color: '#9aa0b4',
    fontSize: 16,
    padding: 4,
  },
  searchFilterBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#171d33',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  filterChipActive: {
    backgroundColor: '#7c5ce8',
    borderColor: '#7c5ce8',
  },
  filterChipText: {
    color: '#c8c8d0',
    fontSize: 12,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: '#fff',
  },
  searchResultsContainer: {
    flex: 1,
    backgroundColor: '#0d1224',
  },
  searchResultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
  },
  backToFeedButton: {
    paddingVertical: 6,
  },
  backToFeedText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  searchResultsTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  searchResultsList: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 120,
  },
  emptySearchState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 40,
  },
  emptySearchText: {
    color: '#9aa0b4',
    fontSize: 14,
    textAlign: 'center',
  },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171d33',
    marginHorizontal: 12,
    marginBottom: 10,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.04)',
  },
  searchResultAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#0d1224',
  },
  searchResultHashtagBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#2b1234',
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchResultHashtagText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '800',
  },
  searchResultInfo: {
    flex: 1,
    marginLeft: 12,
  },
  searchResultTitle: {
    color: '#f0f0f2',
    fontWeight: '700',
    fontSize: 14,
  },
  searchResultSubtitle: {
    color: '#9aa0b4',
    fontSize: 12,
    marginTop: 2,
  },
  searchResultAction: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#7c5ce8',
  },
  searchResultActionText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
  },
});

// Habillage de la refonte (maquette « Accueil ») : remplace les entrées de même nom.
const styles = { ...baseStyles, ...StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101a' },
  appHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, borderColor: '#1f2333', backgroundColor: '#0e101a' },
  logoText: { color: '#fff', fontSize: 26, fontWeight: '900', letterSpacing: 0.5 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerIcon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  bellBadge: { position: 'absolute', top: 4, right: 2, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center' },
  bellBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  headerExtension: { paddingTop: 4, paddingBottom: 8, borderBottomWidth: 1, borderColor: '#1f2333' },
  storiesSection: { paddingTop: 8, paddingBottom: 12 },
  sectionTitle: { color: '#fff', fontSize: 16, fontWeight: '800', paddingHorizontal: 16, marginBottom: 12 },
  storiesListContent: { paddingHorizontal: 16, gap: 14 },
  addStoryCard: { alignItems: 'center', width: 70 },
  addStoryCircle: { width: 66, height: 66, borderRadius: 33, borderWidth: 2, borderStyle: 'dashed', borderColor: '#7c5cf6', alignItems: 'center', justifyContent: 'center' },
  storyCard: { alignItems: 'center', width: 70 },
  storyImageContainer: { width: 66, height: 66, borderRadius: 33, borderWidth: 2, borderColor: '#8b5cf6', alignItems: 'center', justifyContent: 'center' },
  storyAvatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#222a45' },
  storyUsername: { color: '#e5e7f0', fontSize: 12, marginTop: 6, textAlign: 'center' },  searchBarContainer: { flexDirection: 'row', alignItems: 'center', minHeight: 46, marginHorizontal: 16, marginBottom: 6, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#171a28' },
  searchInput: { flex: 1, minWidth: 0, color: '#fff', fontSize: 15, paddingVertical: 10, outlineStyle: 'none' },
  postContainer: { marginBottom: 14, borderBottomWidth: 1, borderColor: '#1f2333', paddingBottom: 6 },
  postHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 },
  postAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#222a45' },
  postHeaderInfo: { flex: 1 },
  postAuthorName: { color: '#fff', fontSize: 15, fontWeight: '700' },
  postTime: { color: '#8f95a8', fontSize: 12, marginTop: 2 },
  moreButton: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  moreButtonText: { color: '#cfd2de', fontSize: 16, letterSpacing: 1 },
  postCaption: { color: '#e5e7f0', fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingBottom: 10 },
  postMedia: { width: '100%', aspectRatio: 1, backgroundColor: '#171a28' },
  postActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 4 },
  leftActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  feedAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 44, minHeight: 44 },
  feedCount: { color: '#cfd2de', fontSize: 14, fontWeight: '600' },
}) };