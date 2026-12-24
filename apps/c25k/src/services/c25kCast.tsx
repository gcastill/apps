import {
  mediaNextTrack,
  mediaPlayPause,
  mediaPreviousTrack,
  mediaVolumeDown,
  mediaVolumeUp,
  type NowPlayingInfo,
} from '@running/workout-core';
import React, { useCallback, useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  CastButton,
  CastState,
  useCastChannel,
  useCastState,
} from 'react-native-google-cast';
import { COLORS, type IntervalType } from '../theme';

export const C25K_CAST_NAMESPACE = 'urn:x-cast:com.gcastill.workout';

export interface C25kCastTickPayload {
  type: 'tick';
  appMode: 'c25k';
  workoutTitle: string;
  blockName?: string;
  zone: IntervalType;
  intervalLabel: string;
  cueNote?: string;
  intervalIndex: number;
  intervalCount: number;
  intervalRemainingSec: number;
  totalRemainingSec: number;
  totalDurationSec: number;
  runTotalSec: number;
  isPaused: boolean;
  next: {
    label: string;
    subtitle: string;
    durationSec: number;
  } | null;
  segments: Array<{ zone: IntervalType; durationSec: number }>;
  nowPlaying?: NowPlayingInfo | null;
}

export interface C25kCastCompletePayload {
  type: 'complete';
  appMode: 'c25k';
  workoutTitle: string;
  totalDurationSec: number;
  estDistanceLabel: string;
}

export interface C25kCastIdlePayload {
  type: 'idle';
}

export type C25kCastMessage =
  | C25kCastTickPayload
  | C25kCastCompletePayload
  | C25kCastIdlePayload;

export const C25kCastButton: React.FC<{ size?: number }> = ({ size = 20 }) => {
  const castState = useCastState();
  if (Platform.OS === 'web') return null;

  const isConnected = castState === CastState.CONNECTED;

  return (
    <View
      style={[
        styles.castBtnWrap,
        isConnected && styles.castBtnWrapConnected,
      ]}
    >
      <CastButton
        style={{
          width: size,
          height: size,
          tintColor: isConnected ? COLORS.accent : COLORS.textPrimary,
        }}
      />
    </View>
  );
};

export function useC25kCast() {
  const handleIncomingMessage = useCallback(
    (rawMessage: string | Record<string, unknown>) => {
      try {
        const parsed =
          typeof rawMessage === 'string'
            ? (JSON.parse(rawMessage) as { type?: string; action?: string })
            : (rawMessage as { type?: string; action?: string });
        if (parsed?.type === 'media') {
          if (parsed.action === 'next') mediaNextTrack();
          else if (parsed.action === 'previous') mediaPreviousTrack();
          else if (parsed.action === 'playPause') mediaPlayPause();
          else if (parsed.action === 'volumeUp') mediaVolumeUp();
          else if (parsed.action === 'volumeDown') mediaVolumeDown();
        }
      } catch {
        // Ignore malformed messages
      }
    },
    []
  );

  const channel = useCastChannel(C25K_CAST_NAMESPACE, handleIncomingMessage);
  const castState = useCastState();
  const isConnected = Platform.OS !== 'web' && castState === CastState.CONNECTED;
  const lastSentKeyRef = useRef<string>('');

  const sendMessage = useCallback(
    (payload: C25kCastMessage) => {
      if (!channel) return;
      channel.sendMessage(payload as unknown as Record<string, unknown>).catch(() => {
        // Ignore transient disconnect errors during cast teardown
      });
    },
    [channel]
  );

  const sendTick = useCallback(
    (payload: C25kCastTickPayload) => {
      if (!channel) return;
      const npKey = payload.nowPlaying
        ? `${payload.nowPlaying.title}|${payload.nowPlaying.isPlaying ? 1 : 0}`
        : '';
      const key = `${payload.intervalIndex}:${Math.ceil(payload.intervalRemainingSec)}:${payload.isPaused ? 1 : 0}:${npKey}`;
      if (key === lastSentKeyRef.current) return;
      lastSentKeyRef.current = key;
      sendMessage(payload);
    },
    [channel, sendMessage]
  );

  const sendComplete = useCallback(
    (payload: C25kCastCompletePayload) => {
      lastSentKeyRef.current = 'complete';
      sendMessage(payload);
    },
    [sendMessage]
  );

  const sendIdle = useCallback(() => {
    lastSentKeyRef.current = 'idle';
    sendMessage({ type: 'idle' });
  }, [sendMessage]);

  useEffect(() => {
    if (!channel) {
      lastSentKeyRef.current = '';
    }
  }, [channel]);

  return {
    isConnected,
    hasChannel: Boolean(channel),
    sendTick,
    sendComplete,
    sendIdle,
  };
}

const styles = StyleSheet.create({
  castBtnWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  castBtnWrapConnected: {
    borderColor: COLORS.accent,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
});
