import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  isMediaControlsSupported,
  isMediaMusicActive,
  mediaNextTrack,
  mediaPlayPause,
  mediaPreviousTrack,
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

  useEffect(() => {
    if (!supported) return;
    setPlaying(isMediaMusicActive());
    const id = setInterval(() => {
      setPlaying(isMediaMusicActive());
    }, 2000);
    return () => clearInterval(id);
  }, [supported]);

  if (!supported) return null;

  const scheduleRefresh = () => {
    setTimeout(() => {
      setPlaying(isMediaMusicActive());
    }, 350);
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
      <View style={styles.labelWrap}>
        <Ionicons
          name="musical-notes"
          size={15}
          color={playing ? accentColor : COLORS.textMuted}
        />
        <Text style={styles.label}>{playing ? 'Music' : 'Audio'}</Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  labelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    letterSpacing: 0.3,
  },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  btn: {
    width: 38,
    height: 36,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 44,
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
