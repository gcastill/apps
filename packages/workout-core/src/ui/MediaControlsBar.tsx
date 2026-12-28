import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  getNowPlaying,
  isMediaControlsSupported,
  isMediaMusicActive,
  mediaNextTrack,
  mediaPlayPause,
  mediaPreviousTrack,
  openMediaApp,
  type NowPlayingInfo,
} from '../media/mediaControls';
import {
  connectSpotify,
  disconnectSpotify,
  fetchSpotifyNowPlaying,
  getLastSpotifyControlError,
  isSpotifyConnected,
  spotifyNextTrack,
  spotifyPlayPause,
  spotifyPreviousTrack,
  subscribeSpotifyState,
  type SpotifyAppScheme,
} from '../media/spotifyAuth';
import { COLORS } from './theme';

export interface MediaControlsBarProps {
  accentColor?: string;
  scheme?: SpotifyAppScheme;
  /** Set to false to hide the Spotify OAuth prompt (e.g. during public/closed testing while Spotify is in Development Mode). */
  allowSpotifyConnect?: boolean;
}

const SPOTIFY_GREEN = '#1DB954';

export const MediaControlsBar: React.FC<MediaControlsBarProps> = ({
  accentColor = COLORS.accent,
  scheme = 'c25k',
  allowSpotifyConnect = true,
}) => {
  const nativeSupported = isMediaControlsSupported();
  const [spotifyConnected, setSpotifyConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [playing, setPlaying] = useState(() =>
    nativeSupported ? isMediaMusicActive() : false
  );
  const [nowPlaying, setNowPlaying] = useState<NowPlayingInfo | null>(() =>
    getNowPlaying()
  );

  const refreshState = useCallback(async () => {
    if (allowSpotifyConnect) {
      const connected = await isSpotifyConnected();
      setSpotifyConnected(connected);

      if (connected) {
        const spotifyInfo = await fetchSpotifyNowPlaying();
        if (spotifyInfo) {
          setNowPlaying(spotifyInfo);
          setPlaying(spotifyInfo.isPlaying);
          return;
        }
      }
    } else {
      setSpotifyConnected(false);
    }

    const fallback = getNowPlaying();
    setNowPlaying(fallback);
    if (fallback) {
      setPlaying(fallback.isPlaying);
    } else if (nativeSupported) {
      setPlaying(isMediaMusicActive());
    }
  }, [allowSpotifyConnect, nativeSupported]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void refreshState();
    const unsub = subscribeSpotifyState(() => {
      void refreshState();
    });
    const id = setInterval(() => {
      void refreshState();
    }, 4000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshState();
    });
    return () => {
      unsub();
      clearInterval(id);
      sub.remove();
    };
  }, [refreshState]);

  if (Platform.OS === 'web') return null;

  const scheduleRefresh = () => {
    setTimeout(() => {
      void refreshState();
    }, 500);
  };

  const tapHaptic = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const handleConnectSpotify = async () => {
    if (connecting) return;
    tapHaptic();
    setConnecting(true);
    try {
      const res = await connectSpotify(scheme);
      if (!res.ok && res.error && !res.error.includes('cancelled')) {
        Alert.alert('Spotify Connect', res.error);
      }
      await refreshState();
    } finally {
      setConnecting(false);
    }
  };

  const handleLongPressTrack = () => {
    if (!spotifyConnected) return;
    Alert.alert(
      'Disconnect Spotify?',
      'Stop showing Spotify Now Playing info in this app?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: () => {
            void disconnectSpotify().then(() => refreshState());
          },
        },
      ]
    );
  };

  const showSpotifyControlFailure = () => {
    const err = getLastSpotifyControlError();
    if (!err) return;
    if (err.status === 404 || err.reason === 'NO_ACTIVE_DEVICE') {
      Alert.alert(
        'Spotify Not Active',
        'Start playing a song in Spotify first so iOS registers an active playback device.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Open Spotify',
            onPress: () => openMediaApp('com.spotify.music'),
          },
        ]
      );
      return;
    }
    if (err.status === 403 || err.reason === 'PREMIUM_REQUIRED') {
      if (err.reason === 'DEV_MODE_BLOCKED') {
        Alert.alert(
          'Spotify Unavailable',
          'Spotify Connect is currently limited to approved test accounts. Use your phone’s built-in music controls instead.'
        );
        return;
      }
      const isPremium =
        err.reason === 'PREMIUM_REQUIRED' ||
        (err.message ?? '').toLowerCase().includes('premium');
      Alert.alert(
        'Spotify Playback Control',
        isPremium
          ? 'Spotify requires a Premium account for remote play, pause, and skip controls.'
          : 'Spotify declined the playback command. Open Spotify directly to control playback.',
        isPremium
          ? [{ text: 'OK' }]
          : [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Open Spotify',
                onPress: () => openMediaApp('com.spotify.music'),
              },
            ]
      );
      return;
    }
    if (err.status === 401) {
      Alert.alert(
        'Spotify Session Expired',
        'Please reconnect Spotify to control playback.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Reconnect',
            onPress: () => void handleConnectSpotify(),
          },
        ]
      );
    }
  };

  const handlePrev = () => {
    tapHaptic();
    if (spotifyConnected) {
      void spotifyPreviousTrack().then((ok) => {
        if (!ok) {
          if (nativeSupported) {
            mediaPreviousTrack();
          } else {
            showSpotifyControlFailure();
          }
        }
        scheduleRefresh();
      });
    } else if (nativeSupported) {
      mediaPreviousTrack();
      scheduleRefresh();
    }
  };

  const handlePlayPause = () => {
    tapHaptic();
    const wasPlaying = playing;
    setPlaying(!wasPlaying);
    if (spotifyConnected) {
      void spotifyPlayPause(wasPlaying).then((ok) => {
        if (ok) {
          scheduleRefresh();
          return;
        }
        if (nativeSupported) {
          mediaPlayPause();
          if (!wasPlaying && !nowPlaying?.title) {
            // If Spotify is completely asleep (no active device & media key didn't wake it), open Spotify so the user can start playback.
            setTimeout(() => {
              if (!isMediaMusicActive()) {
                openMediaApp('com.spotify.music');
              }
              void refreshState();
            }, 650);
            return;
          }
        } else {
          setPlaying(wasPlaying);
          if (!wasPlaying && !nowPlaying?.title) {
            // On iOS when Spotify has no active device, open Spotify directly.
            openMediaApp('com.spotify.music');
          } else {
            showSpotifyControlFailure();
          }
        }
        scheduleRefresh();
      });
    } else if (nativeSupported) {
      mediaPlayPause();
      scheduleRefresh();
    } else {
      scheduleRefresh();
    }
  };

  const handleNext = () => {
    tapHaptic();
    if (spotifyConnected) {
      void spotifyNextTrack().then((ok) => {
        if (!ok) {
          if (nativeSupported) {
            mediaNextTrack();
          } else {
            showSpotifyControlFailure();
          }
        }
        scheduleRefresh();
      });
    } else if (nativeSupported) {
      mediaNextTrack();
      scheduleRefresh();
    }
  };

  const handleOpenApp = () => {
    tapHaptic();
    openMediaApp(nowPlaying?.packageName ?? 'com.spotify.music');
  };

  const isSpotify =
    spotifyConnected || nowPlaying?.packageName === 'com.spotify.music';
  const showTransport = nativeSupported || spotifyConnected;

  if (!allowSpotifyConnect && !showTransport) {
    return null;
  }

  return (
    <View style={styles.bar}>
      {!spotifyConnected && !nowPlaying?.title && allowSpotifyConnect ? (
        <Pressable
          onPress={() => void handleConnectSpotify()}
          disabled={connecting}
          style={({ pressed }) => [
            styles.trackWrap,
            pressed && { opacity: 0.75 },
          ]}
          hitSlop={6}
        >
          <View
            style={[
              styles.appIconPill,
              {
                backgroundColor: 'rgba(29, 185, 84, 0.18)',
                borderColor: 'rgba(29, 185, 84, 0.45)',
              },
            ]}
          >
            {connecting ? (
              <ActivityIndicator size="small" color={SPOTIFY_GREEN} />
            ) : (
              <Ionicons name="musical-notes" size={14} color={SPOTIFY_GREEN} />
            )}
          </View>
          <View style={styles.trackTextWrap}>
            <Text style={[styles.connectTitle, { color: SPOTIFY_GREEN }]}>
              {connecting ? 'Connecting…' : 'Connect Spotify'}
            </Text>
            <Text style={styles.trackArtist} numberOfLines={1}>
              Show song &amp; album art
            </Text>
          </View>
        </Pressable>
      ) : (
        <Pressable
          onPress={handleOpenApp}
          onLongPress={handleLongPressTrack}
          style={({ pressed }) => [
            styles.trackWrap,
            pressed && { opacity: 0.72 },
          ]}
          hitSlop={6}
          accessibilityLabel={isSpotify ? 'Open Spotify' : 'Open music app'}
        >
          {nowPlaying?.albumArtUrl ? (
            <Image
              source={{ uri: nowPlaying.albumArtUrl }}
              style={styles.albumArt}
            />
          ) : (
            <View
              style={[
                styles.appIconPill,
                isSpotify && {
                  backgroundColor: 'rgba(29, 185, 84, 0.18)',
                  borderColor: 'rgba(29, 185, 84, 0.45)',
                },
              ]}
            >
              <Ionicons
                name="musical-notes"
                size={14}
                color={isSpotify ? SPOTIFY_GREEN : accentColor}
              />
            </View>
          )}

          {nowPlaying?.title ? (
            <View style={styles.trackTextWrap}>
              <View style={styles.trackTitleRow}>
                <Text style={styles.trackTitle} numberOfLines={1}>
                  {nowPlaying.title}
                </Text>
                <Ionicons
                  name="open-outline"
                  size={11}
                  color={isSpotify ? SPOTIFY_GREEN : COLORS.textMuted}
                />
              </View>
              <Text style={styles.trackArtist} numberOfLines={1}>
                {nowPlaying.artist || (isSpotify ? 'Spotify' : 'Playing')}
              </Text>
            </View>
          ) : (
            <View style={styles.trackTextWrap}>
              <View style={styles.trackTitleRow}>
                <Text style={styles.trackTitle} numberOfLines={1}>
                  {allowSpotifyConnect ? 'Open Spotify' : 'Music Controls'}
                </Text>
                <Ionicons
                  name="open-outline"
                  size={11}
                  color={allowSpotifyConnect ? SPOTIFY_GREEN : COLORS.textMuted}
                />
              </View>
              <Text style={styles.trackArtist} numberOfLines={1}>
                {playing
                  ? 'Playing'
                  : allowSpotifyConnect
                    ? 'Tap to pick a playlist'
                    : 'Tap to open music app'}
              </Text>
            </View>
          )}
        </Pressable>
      )}

      {showTransport ? (
        <View style={styles.buttons}>
          <Pressable
            onPress={handlePrev}
            style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
            hitSlop={8}
            accessibilityLabel="Previous song"
          >
            <Ionicons
              name="play-skip-back"
              size={18}
              color={COLORS.textPrimary}
            />
          </Pressable>

          <Pressable
            onPress={handlePlayPause}
            style={({ pressed }) => [
              styles.playBtn,
              {
                borderColor: `${isSpotify ? SPOTIFY_GREEN : accentColor}66`,
                backgroundColor: `${isSpotify ? SPOTIFY_GREEN : accentColor}22`,
              },
              pressed && styles.btnPressed,
            ]}
            hitSlop={4}
            accessibilityLabel={playing ? 'Pause music' : 'Play music'}
          >
            <Ionicons
              name={playing ? 'pause' : 'play'}
              size={18}
              color={isSpotify ? SPOTIFY_GREEN : accentColor}
              style={!playing ? { marginLeft: 2 } : undefined}
            />
          </Pressable>

          <Pressable
            onPress={handleNext}
            style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
            hitSlop={8}
            accessibilityLabel="Next song"
          >
            <Ionicons
              name="play-skip-forward"
              size={18}
              color={COLORS.textPrimary}
            />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(29, 185, 84, 0.35)',
  },
  trackWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  appIconPill: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  albumArt: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceSubtle,
  },
  trackTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  trackTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  trackTitle: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  connectTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  trackArtist: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 42,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.95 }],
  },
});
