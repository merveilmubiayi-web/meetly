import Video from 'react-native-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, Image, PanResponder, Platform, StatusBar, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import TranslatedContent from '../components/TranslatedContent';
import SponsoredCard from '../components/SponsoredCard';

const { width } = Dimensions.get('window');
const DEFAULT_ADVANCE_MS = 5000;

export default function StoryViewer({ navigation, route }) {
  const startIndex = Number(route.params?.startIndex || 0);

  const [stories, setStories] = useState([]);
  const [index, setIndex] = useState(startIndex);
  const [progress] = useState(() => new Animated.Value(0));
  const timerRef = useRef(null);
  const videoRef = useRef(null);
  const [paused, setPaused] = useState(false);
  const [storyDurationMs, setStoryDurationMs] = useState(DEFAULT_ADVANCE_MS);
  const [currentUser, setCurrentUser] = useState(null);
  const [reactions, setReactions] = useState([]);
  const [showAd, setShowAd] = useState(false);
  const leave = useCallback(() => navigation.goBack(), [navigation]);
  const reactionSequenceRef = useRef(0);

  const addReaction = async () => {
    if (!story) return;

    // create local animated reaction with separate animated values
    reactionSequenceRef.current += 1;
    const sequence = reactionSequenceRef.current;
    const id = `reaction_${sequence}`;
    const left = 10 + ((sequence * 17) % 60); // offset from right
    const animY = new Animated.Value(0);
    const animX = new Animated.Value(0);
    const animOpacity = new Animated.Value(1);

    const newR = { id, left, animY, animX, opacity: animOpacity };
    setReactions((prev) => [...prev, newR]);

    // random horizontal drift between -30 and +30
    const drift = ((sequence * 13) % 61) - 30;

    // animate up, drift horizontally and fade out
    Animated.parallel([
      Animated.timing(animY, { toValue: -220, duration: 1600, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(animX, { toValue: drift, duration: 1600, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(animOpacity, { toValue: 0, duration: 1600, useNativeDriver: Platform.OS !== 'web' }),
    ]).start(() => {
      // cleanup
      setReactions((prev) => prev.filter((x) => x.id !== id));
    });

    // Reactions remain local until a canonical story-reactions table is introduced.
  };

  useEffect(() => {
    let active = true;
    const fetchStories = async () => {
      try {
        const [{ data: userData }, storiesResult] = await Promise.all([
          supabase.auth.getUser(),
          supabase.from('stories').select('*').order('created_at', { ascending: false }),
        ]);
        if (storiesResult.error) throw storiesResult.error;
        const rows = storiesResult.data || [];
        const authorIds = [...new Set(rows.map((item) => item.author_id).filter(Boolean))];
        const { data: profiles, error: profilesError } = authorIds.length
          ? await supabase.from('profiles').select('id, name, avatar_url').in('id', authorIds)
          : { data: [], error: null };
        if (profilesError) throw profilesError;
        if (!active) return;
        setCurrentUser(userData.user || null);
        const profileById = new Map((profiles || []).map((profile) => [profile.id, profile]));
        const list = await Promise.all(rows.map(async (item) => {
          const profile = profileById.get(item.author_id);
          let mediaUrl = null;
          let authorAvatar = null;
          try {
            [mediaUrl, authorAvatar] = await Promise.all([
              resolveMediaReference(item.media_url),
              resolveMediaReference(profile?.avatar_url || null),
            ]);
          } catch (error) {
            console.warn('Story media could not be resolved:', error?.message || error);
          }
          return {
            ...item,
            authorId: item.author_id,
            authorName: profile?.name || 'Meetly',
            authorAvatar,
            mediaUrl,
            type: item.media_type,
            createdAt: item.created_at,
          };
        }));
        if (active) {
          setStories(list);
          if (startIndex < list.length) setIndex(startIndex);
        }
      } catch (error) {
        console.error('Failed to load stories', error);
      }
    };
    fetchStories();
    return () => { active = false; };
  }, [startIndex]);


  useEffect(() => {
    const activeStory = stories[index];
    if (activeStory && currentUser?.id) {
      const viewedAt = new Date().toISOString();
      supabase.from('story_views').insert({
        story_id: activeStory.id,
        viewer_id: currentUser.id,
        viewed_at: viewedAt,
      }).then(async ({ error }) => {
        if (error?.code === '23505') {
          const { error: updateError } = await supabase.from('story_views')
            .update({ viewed_at: viewedAt })
            .eq('story_id', activeStory.id)
            .eq('viewer_id', currentUser.id);
          if (updateError) console.warn('Story view could not be refreshed:', updateError.message);
        } else if (error) {
          console.warn('Story view could not be recorded:', error.message);
        }
      });
    }
    startProgress();
    return () => stopProgress();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, stories, paused, currentUser?.id, storyDurationMs]);


  function startProgress() {
    // Images use the default story duration. Videos use their real duration once loaded.
    const s = stories[index];
    const duration = s?.type === 'video' ? storyDurationMs : DEFAULT_ADVANCE_MS;

    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: duration,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && !paused) goNext();
    });
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (!paused) goNext();
    }, duration + 200);
  }

  function stopProgress() {
    try { Animated.timing(progress).stop(); } catch {}
    if (timerRef.current) clearTimeout(timerRef.current);
  }

  function goNext() {
    // animate transition
    fadeOutCurrent(() => {
      if (index < stories.length - 1) setIndex((i) => i + 1);
      // Une annonce après la dernière story ; sans annonce, on sort tout de suite.
      else if (currentUser?.id) { stopProgress(); setShowAd(true); }
      else navigation.goBack();
    });
  }

  function goPrev() {
    fadeOutCurrent(() => {
      if (index > 0) setIndex((i) => i - 1);
      else navigation.goBack();
    });
  }

  // Transition animation
  const [fadeAnim] = useState(() => new Animated.Value(1));
  function fadeOutCurrent(cb) {
    Animated.timing(fadeAnim, { toValue: 0, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start(() => {
      fadeAnim.setValue(1);
      cb && cb();
    });
  }

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 10,
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 120) navigation.goBack();
    },
  }), [navigation]);

  const story = stories[index];
  const progressWidth = progress.interpolate({ inputRange: [0, 1], outputRange: [0, width] });

  if (showAd) {
    return (
      <View style={[styles.container, { justifyContent: 'center' }]}>
        <SponsoredCard userId={currentUser?.id} placement="story" focused onEmpty={leave} />
        <TouchableOpacity onPress={leave} style={{ alignSelf: 'center', padding: 16 }}><Text style={{ color: '#fff' }}>Fermer</Text></TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      <StatusBar hidden />
      <View style={styles.progressBarContainer}>
        {stories.map((s, i) => (
          <View key={s.id} style={styles.progressTrack}>
            <Animated.View style={[styles.progressFill, i === index ? { width: progressWidth } : { width: i < index ? width : 0 }]} />
          </View>
        ))}
      </View>

      <Animated.View style={[styles.mediaArea, { opacity: fadeAnim }]}> 
        {story ? (
          story.type === 'image' || !story.mediaUrl ? (
            <Image source={{ uri: story.mediaUrl || story.authorAvatar }} style={styles.media} resizeMode="cover" />
          ) : (
            <Video
              ref={videoRef}
              source={{ uri: story.mediaUrl }}
              style={styles.media}
              resizeMode="cover"
              paused={paused}
              repeat={false}
              onLoad={(event) => {
                if (Number.isFinite(event?.duration) && event.duration > 0) {
                  setStoryDurationMs(Math.max(1000, Math.floor(event.duration * 1000)));
                }
              }}
            />
          )
        ) : (
          <View style={styles.empty}><Text style={{ color: '#fff' }}>Chargement...</Text></View>
        )}

        {story?.caption ? (
          <View style={styles.captionOverlay}>
            <TranslatedContent text={story.caption} contentType="story" contentId={story.id} textStyle={styles.captionText} />
          </View>
        ) : null}

        {/* Reactions floating */}
        <View style={[styles.reactionsContainer, { pointerEvents: 'box-none' }]}>
          {reactions.map((r) => (
              <Animated.View key={r.id} style={[styles.reaction, { left: r.left, opacity: r.opacity, transform: [{ translateY: r.animY }, { translateX: r.animX }] }]}> 
                <Text style={{ fontSize: 22 }}>❤️</Text>
              </Animated.View>
            ))}
        </View>
      </Animated.View>

      <View style={[styles.controls, { pointerEvents: 'box-none' }]}>
        <TouchableOpacity style={styles.leftZone} onPress={goPrev} />
        <TouchableOpacity style={styles.centerZone} onPress={() => { setPaused((p) => !p); if (paused) startProgress(); else stopProgress(); }} />
        <TouchableOpacity style={styles.rightZone} onPress={goNext} />
      </View>

      <View style={styles.topBar}> 
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.closeButton}><Text style={styles.closeText}>✕</Text></TouchableOpacity>
        <View style={styles.authorInfo}>
          <Text translate={false} style={styles.authorName}>{story?.authorName || ''}</Text>
        </View>
        <TouchableOpacity onPress={() => addReaction()} style={styles.reactionButton}><Text style={{ color: '#fff' }}>💓</Text></TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  progressBarContainer: { position: 'absolute', top: 30, left: 12, right: 12, height: 4, flexDirection: 'row', zIndex: 50 },
  progressTrack: { flex: 1, backgroundColor: 'rgba(255,255,255,0.12)', height: 4, marginHorizontal: 3, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: '#fff' },
  mediaArea: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  media: { width: '100%', height: '100%' },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  controls: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  leftZone: { flex: 1 },
  centerZone: { flex: 1 },
  rightZone: { flex: 1 },
  topBar: { position: 'absolute', top: 36, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reactionButton: { padding: 8 },
  closeButton: { padding: 8 },
  closeText: { color: '#fff', fontSize: 20 },
  authorInfo: { marginLeft: 8 },
  authorName: { color: '#fff', fontWeight: '700' },
  captionOverlay: { position: 'absolute', left: 20, right: 20, bottom: 100, zIndex: 80, padding: 12, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.45)' },
  captionText: { color: '#fff', fontSize: 15, lineHeight: 21 },
  reactionsContainer: { position: 'absolute', right: 20, bottom: 80, top: 120, width: 80, zIndex: 70 },
  reaction: { position: 'absolute', right: 0 },
});