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
import type { TreadZone } from '../theme';
import { COLORS } from '../theme';

export const TREAD_CAST_NAMESPACE = 'urn:x-cast:com.gcastill.workout';

export interface TreadCastTickPayload {
  type: 'tick';
  workoutTitle: string;
  blockName?: string;
  zone: TreadZone;
  intervalLabel: string;
  cueNote?: string;
  intervalIndex: number;
  intervalCount: number;
  intervalRemainingSec: number;
  totalRemainingSec: number;
  totalDurationSec: number;
  isPaused: boolean;
  speedMph: number;
  inclinePct: number;
  next: {
    label: string;
    speedMph: number;
    inclinePct: number;
    durationSec: number;
  } | null;
  segments: Array<{ zone: TreadZone; durationSec: number }>;
  nowPlaying?: NowPlayingInfo | null;
}

export interface TreadCastCompletePayload {
  type: 'complete';
  workoutTitle: string;
  totalDurationSec: number;
  estDistanceLabel: string;
}

export interface TreadCastIdlePayload {
  type: 'idle';
}

export type TreadCastMessage =
  | TreadCastTickPayload
  | TreadCastCompletePayload
  | TreadCastIdlePayload;

export const TreadCastButton: React.FC<{ size?: number }> = ({ size = 20 }) => {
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

export function useTreadCast() {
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

  const channel = useCastChannel(TREAD_CAST_NAMESPACE, handleIncomingMessage);
  const castState = useCastState();
  const isConnected = Platform.OS !== 'web' && castState === CastState.CONNECTED;
  const lastSentKeyRef = useRef<string>('');

  const sendMessage = useCallback(
    (payload: TreadCastMessage) => {
      if (!channel) return;
      channel.sendMessage(payload as unknown as Record<string, unknown>).catch(() => {
        // Ignore transient disconnect errors during cast teardown
      });
    },
    [channel]
  );

  const sendTick = useCallback(
    (payload: TreadCastTickPayload) => {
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
    (payload: TreadCastCompletePayload) => {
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
    backgroundColor: 'rgba(255, 107, 26, 0.16)',
  },
});
