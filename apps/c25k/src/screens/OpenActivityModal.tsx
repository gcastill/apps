import { Ionicons } from '@expo/vector-icons';
import { formatClock, MediaControlsBar } from '@running/workout-core';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  type AppStateStatus,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../theme';

export type OpenActivityKind = 'walk' | 'run';

export interface OpenActivityModalProps {
  kind: OpenActivityKind | null;
  keepAwakeEnabled: boolean;
  onFinishAndSave: (kind: OpenActivityKind, elapsedSec: number) => void;
  onClose: () => void;
}

const KEEP_AWAKE_TAG = 'c25k-open-activity';

const OpenActivityContent: React.FC<{
  kind: OpenActivityKind;
  keepAwakeEnabled: boolean;
  onFinishAndSave: (kind: OpenActivityKind, elapsedSec: number) => void;
  onClose: () => void;
}> = ({ kind, keepAwakeEnabled, onFinishAndSave, onClose }) => {
  const insets = useSafeAreaInsets();
  const isRun = kind === 'run';
  const accent = isRun ? COLORS.accent : '#38BDF8';
  const activityLabel = isRun ? 'Free Run' : 'Recovery Walk';

  const [isRunning, setIsRunning] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [reviewing, setReviewing] = useState(false);

  // Drift-free stopwatch using wall-clock timestamps
  const accumulatedMsRef = useRef(0);
  const startedAtMsRef = useRef<number | null>(Date.now());
  const sessionStartIsoRef = useRef<string>(new Date().toISOString());

  const computeElapsedSec = () => {
    const runningMs =
      startedAtMsRef.current !== null
        ? Math.max(0, Date.now() - startedAtMsRef.current)
        : 0;
    return Math.floor((accumulatedMsRef.current + runningMs) / 1000);
  };

  const pauseClock = () => {
    if (startedAtMsRef.current !== null) {
      accumulatedMsRef.current += Math.max(
        0,
        Date.now() - startedAtMsRef.current
      );
      startedAtMsRef.current = null;
    }
    const sec = Math.floor(accumulatedMsRef.current / 1000);
    setElapsedSec(sec);
    setIsRunning(false);
    return sec;
  };

  useEffect(() => {
    if (isRunning && !reviewing && keepAwakeEnabled) {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [isRunning, reviewing, keepAwakeEnabled]);

  useEffect(() => {
    if (!isRunning || reviewing) return;
    const id = setInterval(() => {
      setElapsedSec(computeElapsedSec());
    }, 250);
    return () => clearInterval(id);
  }, [isRunning, reviewing]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active' && !reviewing) {
        setElapsedSec(computeElapsedSec());
      }
    });
    return () => sub.remove();
  }, [reviewing]);

  const handleTogglePause = () => {
    if (isRunning) {
      pauseClock();
    } else {
      startedAtMsRef.current = Date.now();
      setIsRunning(true);
    }
  };

  const handleFinishPress = () => {
    pauseClock();
    setReviewing(true);
  };

  const handleResumeFromReview = () => {
    setReviewing(false);
    startedAtMsRef.current = Date.now();
    setIsRunning(true);
  };

  const handleSave = () => {
    onFinishAndSave(kind, Math.max(60, elapsedSec));
  };

  const handleConfirmDiscard = () => {
    Alert.alert(
      `Discard ${activityLabel}?`,
      `Are you sure you want to discard this ${formatClock(elapsedSec)} ${activityLabel.toLowerCase()}? It will not be saved to your history or streak.`,
      [
        { text: 'Go Back', style: 'cancel' },
        {
          text: 'Yes, Discard',
          style: 'destructive',
          onPress: onClose,
        },
      ]
    );
  };

  const startTimeLabel = new Date(sessionStartIsoRef.current).toLocaleTimeString(
    undefined,
    { hour: 'numeric', minute: '2-digit' }
  );

  if (reviewing) {
    const mins = Math.max(1, Math.round(elapsedSec / 60));
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: Math.max(24, insets.top + 16),
            paddingBottom: Math.max(28, insets.bottom + 16),
          },
        ]}
      >
        <View style={styles.topCenterOnly}>
          <Text style={[styles.eyebrow, { color: accent }]}>SESSION SUMMARY</Text>
          <Text style={styles.headerTitle}>Save this {activityLabel}?</Text>
        </View>

        <View style={styles.summaryCard}>
          <View style={[styles.summaryIcon, { backgroundColor: `${accent}22` }]}>
            <Ionicons
              name={isRun ? 'footsteps' : 'walk'}
              size={32}
              color={accent}
            />
          </View>
          <Text style={styles.summaryClock}>{formatClock(elapsedSec)}</Text>
          <Text style={styles.summaryTitle}>
            {activityLabel} ({mins}m)
          </Text>
          <Text style={styles.summarySub}>
            Started at {startTimeLabel} · Counts toward your unified streak
          </Text>
        </View>

        <View style={styles.controls}>
          <Pressable
            onPress={handleSave}
            style={({ pressed }) => [
              styles.primaryFullBtn,
              { backgroundColor: accent },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="checkmark-circle" size={20} color="#06121A" />
            <Text style={styles.finishBtnText}>Save to Streak</Text>
          </Pressable>

          <Pressable
            onPress={handleConfirmDiscard}
            style={({ pressed }) => [
              styles.dontSaveBtn,
              pressed && { opacity: 0.8 },
            ]}
          >
            <Ionicons name="trash-outline" size={18} color="#FB7185" />
            <Text style={styles.dontSaveText}>Don&apos;t Save</Text>
          </Pressable>

          <Pressable
            onPress={handleResumeFromReview}
            style={styles.resumeLinkBtn}
          >
            <Text style={styles.resumeLinkText}>Resume timer instead</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: Math.max(24, insets.top + 16),
          paddingBottom: Math.max(28, insets.bottom + 16),
        },
      ]}
    >
      {/* Top Header (no accidental X button) */}
      <View style={styles.topCenterOnly}>
        <Text style={[styles.eyebrow, { color: accent }]}>
          {isRun ? 'OPEN RUN' : 'RECOVERY DAY'}
        </Text>
        <Text style={styles.headerTitle}>{activityLabel}</Text>
      </View>

      {/* Center Stopwatch */}
      <View style={styles.centerBlock}>
        <View style={[styles.ring, { borderColor: `${accent}55` }]}>
          <Ionicons
            name={isRun ? 'footsteps' : 'walk'}
            size={28}
            color={accent}
          />
          <Text style={styles.clockText}>{formatClock(elapsedSec)}</Text>
          <Text style={styles.statusPill}>
            {isRunning ? 'IN PROGRESS' : 'PAUSED'}
          </Text>
        </View>
        <Text style={styles.helperText}>
          Go at your own pace — tap Finish when you&apos;re done to review and
          save.
        </Text>
      </View>

      {/* Music Controls (Native Android Controls; Spotify OAuth disabled during closed testing) */}
      <MediaControlsBar
        accentColor={accent}
        scheme="c25k"
        allowSpotifyConnect={false}
      />

      {/* Bottom Controls */}
      <View style={styles.controlsRow}>
        <Pressable
          onPress={handleTogglePause}
          style={({ pressed }) => [
            styles.pauseBtn,
            pressed && { opacity: 0.8 },
          ]}
        >
          <Ionicons
            name={isRunning ? 'pause' : 'play'}
            size={20}
            color={COLORS.textPrimary}
          />
          <Text style={styles.pauseBtnText}>
            {isRunning ? 'Pause' : 'Resume'}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleFinishPress}
          style={({ pressed }) => [
            styles.finishBtn,
            { backgroundColor: accent },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons name="flag" size={18} color="#06121A" />
          <Text style={styles.finishBtnText}>Finish</Text>
        </Pressable>
      </View>
    </View>
  );
};

export const OpenActivityModal: React.FC<OpenActivityModalProps> = ({
  kind,
  keepAwakeEnabled,
  onFinishAndSave,
  onClose,
}) => {
  return (
    <Modal
      visible={kind !== null}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        // Ignore accidental Android back button while active; use Finish -> Don't Save
      }}
    >
      {kind ? (
        <OpenActivityContent
          key={kind}
          kind={kind}
          keepAwakeEnabled={keepAwakeEnabled}
          onFinishAndSave={onFinishAndSave}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  topCenterOnly: {
    alignItems: 'center',
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 4,
  },
  centerBlock: {
    alignItems: 'center',
    gap: 24,
  },
  ring: {
    width: 248,
    height: 248,
    borderRadius: 124,
    borderWidth: 6,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  clockText: {
    fontSize: 52,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  statusPill: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.textSecondary,
  },
  helperText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 14,
  },
  summaryCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 10,
  },
  summaryIcon: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  summaryClock: {
    fontSize: 48,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  summaryTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  summarySub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  controls: {
    gap: 10,
  },
  controlsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  pauseBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pauseBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  finishBtn: {
    flex: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 16,
  },
  primaryFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 16,
  },
  finishBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#06121A',
  },
  dontSaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(251, 113, 133, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
  },
  dontSaveText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FB7185',
  },
  resumeLinkBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  resumeLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
});
