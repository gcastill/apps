import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  getNowPlaying,
  hasMediaNotificationAccess,
  isMediaControlsSupported,
  isMediaMusicActive,
  mediaNextTrack,
  mediaPlayPause,
  mediaPreviousTrack,
  openMediaApp,
  openMediaNotificationAccessSettings,
  type NowPlayingInfo,
} from '../media/mediaControls';
import { COLORS } from './theme';

export interface MediaControlsBarProps {
  accentColor?: string;
}

export const MediaControlsBar: React.FC<MediaControlsBarProps> = ({
  accentColor = COLORS.accent,
}) => {
  const supported = isMediaControlsSupported();
  const [playing, setPlaying] = useState(() =>
    supported ? isMediaMusicActive() : false
  );
  const [nowPlaying, setNowPlaying] = useState<NowPlayingInfo | null>(() =>
    supported ? getNowPlaying() : null
  );
  const [hasAccess, setHasAccess] = useState(() =>
    supported ? hasMediaNotificationAccess() : false
  );

  const refreshState = useCallback(() => {
    if (!supported) return;
    const access = hasMediaNotificationAccess();
    setHasAccess(access);
    const info = access ? getNowPlaying() : null;
    setNowPlaying(info);
    setPlaying(info ? info.isPlaying : isMediaMusicActive());
  }, [supported]);

  useEffect(() => {
    if (!supported) return;
    refreshState();
    const id = setInterval(refreshState, 2000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshState();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [supported, refreshState]);

  if (!supported) return null;

  const scheduleRefresh = () => {
    setTimeout(refreshState, 400);
  };

  const tapHaptic = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const handlePrev = () => {
    tapHaptic();
    mediaPreviousTrack();
    scheduleRefresh();
  };

  const handlePlayPause = () => {
    tapHaptic();
    mediaPlayPause();
    setPlaying((prev) => !prev);
    scheduleRefresh();
  };

  const handleNext = () => {
    tapHaptic();
    mediaNextTrack();
    scheduleRefresh();
  };

  const isSpotify = nowPlaying?.packageName === 'com.spotify.music';
  const noteColor = isSpotify
    ? '#1DB954'
    : playing
      ? accentColor
      : COLORS.textMuted;

  const handleOpenApp = () => {
    tapHaptic();
    openMediaApp(nowPlaying?.packageName ?? 'com.spotify.music');
  };

  return (
    <View style={styles.bar}>
      <Pressable
        onPress={
          nowPlaying?.title
            ? handleOpenApp
            : !hasAccess
              ? () => openMediaNotificationAccessSettings()
              : handleOpenApp
        }
        style={({ pressed }) => [
          styles.trackWrap,
          pressed && { opacity: 0.72 },
        ]}
        hitSlop={6}
        accessibilityLabel={
          isSpotify ? 'Open Spotify' : 'Open music app'
        }
      >
        <View
          style={[
            styles.appIconPill,
            isSpotify && {
              backgroundColor: 'rgba(29, 185, 84, 0.18)',
              borderColor: 'rgba(29, 185, 84, 0.45)',
            },
          ]}
        >
          <Ionicons name="musical-notes" size={14} color={noteColor} />
        </View>
        {nowPlaying?.title ? (
          <View style={styles.trackTextWrap}>
            <View style={styles.trackTitleRow}>
              <Text style={styles.trackTitle} numberOfLines={1}>
                {nowPlaying.title}
              </Text>
              <Ionicons
                name="open-outline"
                size={11}
                color={isSpotify ? '#1DB954' : COLORS.textMuted}
              />
            </View>
            {nowPlaying.artist ? (
              <Text style={styles.trackArtist} numberOfLines={1}>
                {isSpotify ? `Spotify · ${nowPlaying.artist}` : nowPlaying.artist}
              </Text>
            ) : isSpotify ? (
              <Text style={styles.trackArtist}>Spotify</Text>
            ) : null}
          </View>
        ) : !hasAccess ? (
          <View style={styles.enableSongBtn}>
            <Text style={[styles.enableSongText, { color: accentColor }]}>
              Show song title
            </Text>
            <Ionicons name="chevron-forward" size={12} color={accentColor} />
          </View>
        ) : (
          <View style={styles.enableSongBtn}>
            <Text style={styles.label}>{playing ? 'Playing' : 'Spotify'}</Text>
            <Ionicons name="open-outline" size={11} color={COLORS.textMuted} />
          </View>
        )}
      </Pressable>

      <View style={styles.buttons}>
        <Pressable
          onPress={handlePrev}
          style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
          hitSlop={8}
          accessibilityLabel="Previous song"
        >
          <Ionicons name="play-skip-back" size={18} color={COLORS.textPrimary} />
        </Pressable>

        <Pressable
          onPress={handlePlayPause}
          style={({ pressed }) => [
            styles.playBtn,
            { borderColor: `${accentColor}55`, backgroundColor: `${accentColor}1F` },
            pressed && styles.btnPressed,
          ]}
          hitSlop={8}
          accessibilityLabel={playing ? 'Pause music' : 'Play music'}
        >
          <Ionicons
            name={playing ? 'pause' : 'play'}
            size={18}
            color={accentColor}
            style={!playing ? { marginLeft: 2 } : undefined}
          />
        </Pressable>

        <Pressable
          onPress={handleNext}
          style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
          hitSlop={8}
          accessibilityLabel="Next song"
        >
          <Ionicons name="play-skip-forward" size={18} color={COLORS.textPrimary} />
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  trackWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  appIconPill: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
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
  trackArtist: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    letterSpacing: 0.3,
  },
  enableSongBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  enableSongText: {
    fontSize: 11,
    fontWeight: '700',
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
