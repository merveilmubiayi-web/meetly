import AudioModule from 'expo-audio/build/AudioModule';
import { requestRecordingPermissionsAsync, setAudioModeAsync, RecordingPresets } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { supabase } from '../lib/supabase';
import { uploadToCloudinary } from '../utils/cloudinaryUpload';
import { uniqueChannelName } from '../utils/realtime';
import {
  MenuIcon,
  SearchIcon,
  HeartIcon,
  CommentIcon,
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
  const [modalRecordingDuration, setModalRecordingDuration] = useState(0);
  const [modalAudioUploading, setModalAudioUploading] = useState(false);
  const [playingCommentId, setPlayingCommentId] = useState(null);
  const [audioSound, setAudioSound] = useState(null);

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
          audioSound.remove();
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
      setModalComments((data || []).map((comment) => ({
        ...comment,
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

  const uploadMediaToCloudinary = async (uri, resourceType = 'auto', fileName = 'upload_audio') => {
    return uploadToCloudinary(uri, { resourceType, fileName });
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
    }
  };

  const startRecordingComment = async () => {
    if (!activePost) return;

    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        localizedAlert('Permission requise', 'L’accès au micro est nécessaire pour enregistrer un commentaire vocal.');
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
      });

      const recordingInstance = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
      await recordingInstance.prepareToRecordAsync();
      recordingInstance.record();
      setModalRecording(recordingInstance);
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
      const uploadedUrl = await uploadMediaToCloudinary(uri, 'auto', `comment_${activePost.id}_${Date.now()}.mp3`);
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
      const player = new AudioModule.AudioPlayer({ uri: comment.mediaUrl }, 500, false, 0);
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
        supabase.from('post_likes').select('*').eq('user_id', currentUserId),
      ]);
      if (!active) return;
      if (profileResult.error || savedResult.error) {
        console.warn('Supabase user data failed:', profileResult.error?.message || savedResult.error?.message);
        return;
      }
      const profile = profileResult.data;
      setCurrentUserProfile(profile ? { ...profile, displayName: profile.name, photoURL: profile.avatar_url } : null);
      setSavedPostIds((savedResult.data || []).map((item) => item.post_id));

      const reactionMap = Object.fromEntries((likesResult.data || []).map((item) => [item.post_id, item.reaction || 'love']));
      setUserReactions(reactionMap);
    };
    loadUserData();
    const channel = supabase.channel(`user-data-${currentUserId}-${Date.now()}`);
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${currentUserId}` }, loadUserData);
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'saved_posts', filter: `user_id=eq.${currentUserId}` }, loadUserData);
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
      console.warn('Supabase feed failed:', storiesResult.error?.message || postsResult.error?.message);
      // Une erreur pendant un rafraîchissement discret laisse le fil affiché tel quel.
      if (keepOlder) return;
      setError('Les tables Supabase posts/stories doivent être créées.');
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

    const postsList = (postsResult.data || []).map(mapPost).filter((item) => ['text', 'image', 'video'].includes(item.type));
    const storiesList = (storiesResult.data || []).map(mapPost).filter((item) => isStoryVisible(item.createdAt));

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

    setUserReactions((prev) => ({
      ...prev,
      [post.id]: isRemoving ? null : reactionKey,
    }));

    setPosts((items) =>
      items.map((item) =>
        item.id !== post.id
          ? item
          : { ...item, likedBy: newLikedBy, likesCount: newLikesCount }
      )
    );

    try {
      if (isRemoving) {
        await supabase.from('post_likes').delete().eq('post_id', post.id).eq('user_id', currentUserId);
      } else {
        await supabase.from('post_likes').upsert({ post_id: post.id, user_id: currentUserId, reaction: reactionKey });
      }
      // Persistance du compteur dans la table posts (utilisé par ProfileScreen)
      await supabase
        .from('posts')
        .update({ likes_count: newLikesCount, liked_by: newLikedBy })
        .eq('id', post.id);
    } catch (err) {
      console.warn('Erreur reaction:', err);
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
        localizedAlert('Favoris', 'Publication retirée de vos enregistrements.');
      } else {
        const { error } = await supabase.from('saved_posts').insert({ user_id: currentUserId, post_id: post.id });
        if (error) throw error;
        localizedAlert('Favoris', 'Publication enregistrée !');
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
        const newPosts = data.map(mapPost).filter((item) => ['text', 'image', 'video'].includes(item.type));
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
              localizedAlert('Copié', 'Le texte a été copié.');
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
              localizedAlert('Masqué', 'Cette publication a été masquée.');
            },
          },
          {
            text: 'Signaler la publication',
            style: 'destructive',
            onPress: () => localizedAlert('Merci', 'Le contenu a été signalé à l’équipe de modération.'),
          },
          {
            text: 'Copier le texte',
            onPress: () => {
              if (post.caption) Clipboard.setStringAsync(post.caption);
              localizedAlert('Copié', 'Le texte a été copié.');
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
      localizedAlert('Supprimé', 'Ta publication a été supprimée.');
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
        {item.caption ? <Text style={styles.postCaption}>{item.caption}</Text> : null}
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
            <GlassIconButton
              icon={reactionIcon}
              label={String(item.likesCount || 0)}
              active={isReactionActive}
              style={styles.actionButton}
              onPress={() => handleLike(item)}
              onLongPress={() => setActiveReactionPostId(activeReactionPostId === item.id ? null : item.id)}
              accessibilityLabel="Aimer la publication"
            />
            <GlassIconButton
              icon={<CommentIcon size={20} color="#ffffff" />}
              label={String(item.commentsCount || (commentsByPost[item.id] || []).length || 0)}
              style={styles.actionButton}
              onPress={() => openComments(item)}
              accessibilityLabel="Afficher les commentaires"
            />
            <GlassIconButton
              icon={<ShareIcon size={20} color="#ffffff" />}
              label="Partager"
              style={styles.actionButton}
              onPress={() => handleShare(item)}
              accessibilityLabel="Partager la publication"
            />
          </View>
          <GlassIconButton
            icon={<BookmarkIcon size={20} color={isSaved ? '#a613c4' : '#ffffff'} filled={isSaved} />}
            active={isSaved}
            style={styles.saveActionButton}
            onPress={() => toggleSavePost(item)}
            accessibilityLabel={isSaved ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          />
        </View>
        {(commentsByPost[item.id] || []).length > 0 && (
          <View style={styles.commentsSection}>
            {(commentsByPost[item.id] || []).slice(0, 3).map((comment) => (
              <Text key={comment.id} translate={false} style={styles.commentText}><Text translate={false} style={styles.commentAuthor}>{comment.authorName}:</Text> {comment.text}</Text>
            ))}
          </View>
        )}
        <View style={styles.commentInputRow}>
          <TextInput
            style={styles.commentInput}
            placeholder="Ajouter un commentaire..."
            placeholderTextColor="#8a8a9a"
            value={commentInputs[item.id] || ''}
            onChangeText={(text) => setCommentInputs((prev) => ({ ...prev, [item.id]: text }))}
          />
          <TouchableOpacity style={styles.commentButton} onPress={() => handleAddComment(item.id)}>
            <Text style={styles.commentButtonText}>Envoyer</Text>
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
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />
      {error && (
        <View style={{ backgroundColor: '#3b0000', padding: 10, alignItems: 'center' }}>
          <Text style={{ color: '#fff' }}>{error}</Text>
          <TouchableOpacity onPress={retryFetch} style={{ marginTop: 8 }}>
            <Text style={{ color: '#a613c4', fontWeight: '700' }}>Réessayer</Text>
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
        <TouchableOpacity style={styles.headerMenuButton} onPress={openDrawer}>
          <MenuIcon size={22} color="#ffffff" />
        </TouchableOpacity>

        <Text style={styles.logoText}>MEETLY</Text>

        <TouchableOpacity
          style={styles.profileHeaderButton}
          onPress={() => navigation.navigate('ProfileScreen')}
        >
          <Image source={{ uri: getAvatarUri(currentUserProfile?.photoURL, currentUserProfile?.displayName) }} style={styles.headerProfileAvatar} accessibilityLabel={tText('Ta photo de profil')} />
        </TouchableOpacity>
      </View>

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
          <FlatList
            ref={feedListRef}
            data={posts}
            keyExtractor={(item) => item.id}
            renderItem={renderPostItem}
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
                  <Text style={{ color: '#8a8a9a', fontSize: 13 }}>Chargement...</Text>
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
                        <PlusButtonIcon size={20} variant="outline" color="#a613c4" />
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
                          {story.authorName ? story.authorName.split(' ')[0] : 'User'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>

                {/* ─── BARRE DE RECHERCHE ─── */}
                <View style={styles.searchBarContainer}>
                  <View style={{ marginRight: 8 }}>
                    <SearchIcon size={18} color="#8a8a9a" />
                  </View>
                  <TextInput
                    style={styles.searchInput} 
                    placeholder="Rechercher une personne, vidéo ou hashtag..."
                    placeholderTextColor="#8a8a9a"
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    returnKeyType="search"
                    onSubmitEditing={handleSearchSubmit}
                  />
                  {searchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setSearchQuery('')}>
                      <CloseIcon size={16} color="#8a8a9a" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            }
          />
