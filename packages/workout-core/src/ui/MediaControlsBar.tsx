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

  return (
    <View style={styles.bar}>
      <View style={styles.trackWrap}>
        <Ionicons
          name="musical-notes"
          size={15}
          color={playing ? accentColor : COLORS.textMuted}
        />
        {nowPlaying?.title ? (
          <View style={styles.trackTextWrap}>
            <Text style={styles.trackTitle} numberOfLines={1}>
              {nowPlaying.title}
            </Text>
            {nowPlaying.artist ? (
              <Text style={styles.trackArtist} numberOfLines={1}>
                {nowPlaying.artist}
              </Text>
            ) : null}
          </View>
        ) : !hasAccess ? (
          <Pressable
            onPress={() => openMediaNotificationAccessSettings()}
            hitSlop={8}
            style={styles.enableSongBtn}
          >
            <Text style={[styles.enableSongText, { color: accentColor }]}>
              Show song title
            </Text>
            <Ionicons name="chevron-forward" size={12} color={accentColor} />
          </Pressable>
        ) : (
          <Text style={styles.label}>{playing ? 'Playing' : 'Music'}</Text>
        )}
      </View>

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
  trackTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  trackTitle: {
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
