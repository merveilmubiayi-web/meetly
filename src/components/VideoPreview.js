import { createElement, useCallback, useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Video from 'react-native-video';
import { useI18n } from '../i18n/I18nContext';

export const getVideoThumbnailUri = (post) => {
  if (post.thumbnailUrl) return post.thumbnailUrl;
  if (!post.mediaUrl?.includes('/video/upload/')) return null;
  return post.mediaUrl
    .replace('/video/upload/', '/video/upload/so_0,w_720,c_limit,q_auto,f_jpg/')
    .replace(/\.(mp4|mov|webm|m4v)(\?.*)?$/i, '.jpg$2');
};

const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

// Aperçu façon Facebook : image de couverture immédiate, lecture muette automatique quand
// la carte est visible, durée en bas à droite, toucher = ouvre le lecteur plein écran.
export default function VideoPreview({ post, active, onOpen }) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const { tText } = useI18n();
  const [webVideoElement, setWebVideoElement] = useState(null);
  const setWebVideoRef = useCallback((node) => setWebVideoElement(node), []);
  const thumb = thumbFailed ? null : getVideoThumbnailUri(post);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = webVideoElement;
    if (!el) return;
    if (active) {
      const attempt = el.play();
      if (attempt?.catch) attempt.catch(() => setPlaying(false));
    } else {
      el.pause();
    }
  }, [active, webVideoElement]);

  return (
    <Pressable onPress={onOpen} style={styles.container} accessibilityRole="button" accessibilityLabel={tText('Ouvrir la vidéo en plein écran')}>
      {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setThumbFailed(true)} /> : null}

      {post.mediaUrl ? (
        Platform.OS === 'web' ? (
          // #t=0.001 force Safari/iOS à afficher la première image au lieu d'un rectangle noir
          createElement('video', {
            ref: setWebVideoRef,
            src: `${post.mediaUrl}#t=0.001`,
            muted: true,
            loop: true,
            playsInline: true,
            preload: 'metadata',
            onLoadedMetadata: (e) => setDuration(e.currentTarget.duration),
            onPlaying: () => setPlaying(true),
            onPause: () => setPlaying(false),
            style: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover', backgroundColor: 'transparent', pointerEvents: 'none' },
          })
        ) : (
          // Enveloppe sans toucher : sinon la vue vidéo native peut garder le doigt et bloquer le défilement du fil.
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Video
              source={{ uri: post.mediaUrl }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              poster={thumb || undefined}
              posterResizeMode="cover"
              repeat
              muted
              paused={!active}
              onLoad={(e) => setDuration(e?.duration || 0)}
              onPlaybackStateChanged={(e) => setPlaying(Boolean(e?.isPlaying))}
            />
          </View>
        )
      ) : null}

      {!playing ? (
        <View pointerEvents="none" style={styles.playWrap}>
          <View style={styles.playCircle}><Text style={styles.playGlyph}>▶</Text></View>
        </View>
      ) : null}

      {formatDuration(duration) ? (
        <View pointerEvents="none" style={styles.durationBadge}><Text style={styles.durationText}>{formatDuration(duration)}</Text></View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', aspectRatio: 4 / 5, maxHeight: 520, backgroundColor: '#0a0a0c', overflow: 'hidden', marginBottom: 12 },
  playWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  playCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)' },
  playGlyph: { color: '#fff', fontSize: 24, marginLeft: 4 },
  durationBadge: { position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  durationText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});