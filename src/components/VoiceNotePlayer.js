import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { getPrivateMediaDownloadUrl } from '../services/privateMedia';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "./I18nText";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { PlayIcon, PauseIcon, MicIcon } from './icons';

// Generate consistent fake or metering-based waveform bars for each audio
const generateBars = (seedStr = 'meetly') => {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash << 5) - hash + seedStr.charCodeAt(i);
    hash |= 0;
  }
  const count = 28;
  const bars = [];
  for (let i = 0; i < count; i++) {
    const val = Math.abs(Math.sin((hash + i * 7) * 0.45));
    bars.push(Math.max(4, Math.round(val * 24)));
  }
  return bars;
};

const formatAudioTime = (millis) => {
  if (!millis || millis < 0 || isNaN(millis)) return '0:00';
  const totalSeconds = Math.floor(millis / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
};

export default function VoiceNotePlayer({
  uri,
  storageKey,
  durationMillis,
  isMe = true,
  messageId,
  currentPlayingId,
  onPlayStart,
  onPlayStop,
}) {
  const player = useAudioPlayer(null, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [bars] = useState(() => generateBars(uri || messageId || 'voice'));
  const hasLoadedRef = useRef(false);
  const pendingPlayRef = useRef(false);
  const didFinishRef = useRef(false);
  const loadedAtRef = useRef(0);

  useEffect(() => {
    hasLoadedRef.current = false;
    pendingPlayRef.current = false;
  }, [uri]);

  // A remote voice note may need time to load after replace(). Queue the first
  // play request and start playback as soon as expo-audio reports it is ready.
  useEffect(() => {
    if (status.error && pendingPlayRef.current) {
      pendingPlayRef.current = false;
      hasLoadedRef.current = false;
      if (onPlayStop) onPlayStop(messageId);
      console.error('Error loading voice note:', status.error);
      return;
    }
    if (status.isLoaded) {
      hasLoadedRef.current = true;
      if (pendingPlayRef.current) {
        pendingPlayRef.current = false;
        player.play();
      }
    }
  }, [status.isLoaded, status.error, messageId, onPlayStop, player]);

  const isPlaying = status.playing;
  const positionMillis = (status.currentTime || 0) * 1000;
  const duration = (status.duration || (durationMillis ? durationMillis / 1000 : 0)) * 1000;
  const isCurrentActive = currentPlayingId === messageId && isPlaying;

  useEffect(() => {
    if (currentPlayingId !== messageId && isPlaying) {
      player.pause();
    }
  }, [currentPlayingId, messageId, isPlaying, player]);

  useEffect(() => {
    if (status.didJustFinish && !didFinishRef.current) {
      didFinishRef.current = true;
      player.seekTo(0).catch(() => {});
      if (onPlayStop) onPlayStop(messageId);
    } else if (!status.didJustFinish) {
      didFinishRef.current = false;
    }
  }, [status.didJustFinish, messageId, onPlayStop, player]);

  const togglePlay = async () => {
    if (!uri) return;

    try {
      if (isPlaying) {
        player.pause();
        if (onPlayStop) onPlayStop(messageId);
        return;
      }

      if (pendingPlayRef.current) return;
      if (onPlayStart) onPlayStart(messageId);
      // Après un appel, iOS peut rester en mode enregistrement (son dans l'écouteur).
      if (Platform.OS !== 'web') {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      }
      // Les liens privés expirent après 5 min : en redemander un au besoin.
      const expired = storageKey && Date.now() - loadedAtRef.current > 4 * 60 * 1000;
      if (!hasLoadedRef.current || expired) {
        const source = storageKey ? await getPrivateMediaDownloadUrl(storageKey) : uri;
        loadedAtRef.current = Date.now();
        // Si le lecteur est déjà prêt, isLoaded ne changera pas : lancer directement.
        pendingPlayRef.current = !status.isLoaded;
        player.replace(source);
        if (status.isLoaded) player.play();
        if (playbackSpeed !== 1.0) {
          player.setPlaybackRate(playbackSpeed, 'high');
        }
        return;
      }
      player.play();
    } catch (err) {
      pendingPlayRef.current = false;
      if (onPlayStop) onPlayStop(messageId);
      console.error('Error playing voice note:', err);
    }
  };

  const toggleSpeed = () => {
    const nextSpeed = playbackSpeed === 1.0 ? 1.5 : playbackSpeed === 1.5 ? 2.0 : 1.0;
    setPlaybackSpeed(nextSpeed);
    try {
      player.setPlaybackRate(nextSpeed, 'high');
    } catch (e) {
      console.warn('Could not set rate', e);
    }
  };

  const handleSeek = async (barIndex) => {
    if (!duration || !hasLoadedRef.current) return;
    const seekPosition = (barIndex / bars.length) * (duration / 1000);
    try {
      await player.seekTo(seekPosition);
    } catch (e) {
      console.warn('Seek error:', e);
    }
  };

  const progress = duration > 0 ? Math.min(1, Math.max(0, positionMillis / duration)) : 0;
  const activeBarCount = Math.floor(progress * bars.length);

  return (
    <View style={styles.container}>
      {/* Play/Pause Button */}
      <TouchableOpacity
        style={[
          styles.playButton,
          isMe ? styles.playButtonMe : styles.playButtonThem,
        ]}
        onPress={togglePlay}
        activeOpacity={0.8}
        accessibilityLabel={isCurrentActive ? 'Mettre en pause' : 'Écouter'}
      >
        {isCurrentActive ? (
          <PauseIcon size={18} color={isMe ? '#7c5cf6' : '#ffffff'} />
        ) : (
          <PlayIcon size={18} color={isMe ? '#7c5cf6' : '#ffffff'} />
        )}
      </TouchableOpacity>

      {/* Waveform & Duration */}
      <View style={styles.waveColumn}>
        <View style={styles.waveRow}>
          {bars.map((height, idx) => {
            const isPlayed = idx <= activeBarCount;
            return (
              <TouchableOpacity
                key={idx}
                onPress={() => handleSeek(idx)}
                style={styles.barTouchArea}
                hitSlop={{ top: 8, bottom: 8, left: 1, right: 1 }}
              >
                <View
                  style={[
                    styles.bar,
                    { height },
                    isPlayed
                      ? isMe
                        ? styles.barPlayedMe
                        : styles.barPlayedThem
                      : isMe
                      ? styles.barUnplayedMe
                      : styles.barUnplayedThem,
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.footerRow}>
          <Text style={[styles.timeText, isMe ? styles.timeMe : styles.timeThem]}>
            {isPlaying || positionMillis > 0
              ? formatAudioTime(positionMillis)
              : formatAudioTime(duration || durationMillis || 0)}
          </Text>

          {isCurrentActive && (
            <TouchableOpacity onPress={toggleSpeed} style={styles.speedBadge}>
              <Text style={styles.speedText}>{playbackSpeed}x</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Mic icon indicator */}
      <View style={styles.micBadge}>
        <MicIcon size={14} color={isMe ? 'rgba(255,255,255,0.7)' : '#9aa0b4'} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
    minWidth: 210,
    maxWidth: 260,
  },
  playButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  playButtonMe: {
    backgroundColor: '#ffffff',
  },
  playButtonThem: {
    backgroundColor: '#7c5ce8',
  },
  waveColumn: {
    flex: 1,
    justifyContent: 'center',
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 26,
    gap: 2,
  },
  barTouchArea: {
    flex: 1,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bar: {
    width: 2.5,
    borderRadius: 1.5,
  },
  barPlayedMe: {
    backgroundColor: '#ffffff',
  },
  barUnplayedMe: {
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  barPlayedThem: {
    backgroundColor: '#7c5ce8',
  },
  barUnplayedThem: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  timeText: {
    fontSize: 11,
    fontWeight: '500',
  },
  timeMe: {
    color: 'rgba(255, 255, 255, 0.75)',
  },
  timeThem: {
    color: '#9aa0b4',
  },
  speedBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  speedText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
  },
  micBadge: {
    marginLeft: 6,
    alignSelf: 'flex-end',
    marginBottom: 6,
  },
});
