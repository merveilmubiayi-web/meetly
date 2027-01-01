import { useEffect, useRef, useState } from 'react';
import { AppState, Dimensions, Image, Linking, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import { backendGet, backendPost } from '../services/backendApi';
import { useVideoPlayer, VideoView } from 'expo-video';

const TTL = 9 * 60_000; // le serveur refuse une impression après 10 minutes
const STEP = 400;
const REQUIRED = 1_200;
const caches = {};

// Une seule demande par personne : la liste recrée ses cellules en défilant.
function loadAd(userId, postId, placement) {
  let cache = caches[placement];
  if (!cache || cache.userId !== userId || Date.now() - cache.at > TTL) {
    cache = { userId, at: Date.now(), counted: false, promise: backendGet(postId ? `/ads/feed?postId=${encodeURIComponent(postId)}` : '/ads/feed').then((r) => r?.ad || null).catch(() => null) };
    caches[placement] = cache;
  }
  return cache;
}

function AdVideo({ uri }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; p.play(); });
  return <VideoView player={player} style={styles.image} nativeControls={false} contentFit="cover" />;
}

export default function SponsoredCard({ userId, postId, focused, placement = 'feed', onEmpty }) {
  const view = useRef(null);
  const [ad, setAd] = useState(null);
  const [entry, setEntry] = useState(null);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const current = loadAd(userId, postId, placement);
    current.promise.then((value) => { if (!active) return; setEntry(current); setAd(value); if (!value) onEmpty?.(); });
    return () => { active = false; };
  }, [userId, postId, focused, placement, onEmpty]);

  // Comptée seulement si au moins la moitié reste à l'écran pendant plus d'une seconde.
  useEffect(() => {
    if (!ad || !entry || entry.counted || !focused) return undefined;
    let seen = 0;
    const timer = setInterval(() => {
      view.current?.measureInWindow((x, y, width, height) => {
        const screen = Dimensions.get('window').height;
        const shown = Math.min(y + height, screen) - Math.max(y, 0);
        seen = AppState.currentState === 'active' && height > 0 && shown >= height / 2 ? seen + STEP : 0;
        if (seen >= REQUIRED && !entry.counted) {
          entry.counted = true;
          clearInterval(timer);
          backendPost('/ads/events/impression', { impressionId: ad.impressionId }).catch(() => {});
        }
      });
    }, STEP);
    return () => clearInterval(timer);
  }, [ad, entry, focused]);

  if (!ad) return null;

  const open = () => {
    if (!ad.linkUrl?.startsWith('https://')) return;
    backendPost('/ads/events/click', { impressionId: ad.impressionId }).catch(() => {});
    Linking.openURL(ad.linkUrl).catch(() => {});
  };

  return (
    <View ref={view} collapsable={false} style={styles.card}>
      <Text style={styles.label}>Sponsorisé</Text>
      <Text style={styles.advertiser} translate={false}>{ad.advertiser}</Text>
      <Text style={styles.headline} translate={false}>{ad.headline}</Text>
      {ad.videoUrl ? <AdVideo uri={ad.videoUrl} /> : null}
      {!ad.videoUrl && ad.imageUrl ? <Image source={{ uri: ad.imageUrl }} style={styles.image} resizeMode="cover" /> : null}
      {ad.linkUrl ? (
        <TouchableOpacity style={styles.button} onPress={open}><Text style={styles.buttonText}>En savoir plus</Text></TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#171a28', borderRadius: 16, padding: 14, marginHorizontal: 12, marginBottom: 14 },
  label: { color: '#8f95a8', fontSize: 11, fontWeight: '700', marginBottom: 6 },
  advertiser: { color: '#fff', fontWeight: '800', fontSize: 14 },
  headline: { color: '#e5e7ef', fontSize: 14, marginTop: 4 },
  image: { width: '100%', aspectRatio: 1.91, borderRadius: 12, marginTop: 10 },
  button: { backgroundColor: '#7c5ce8', borderRadius: 10, paddingVertical: 10, alignItems: 'center', marginTop: 10 },
  buttonText: { color: '#fff', fontWeight: '700' },
});
