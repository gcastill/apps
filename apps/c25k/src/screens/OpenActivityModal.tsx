import { Ionicons } from '@expo/vector-icons';
import { formatClock } from '@running/workout-core';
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

  const [isRunning, setIsRunning] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Drift-free stopwatch using wall-clock timestamps
  const accumulatedMsRef = useRef(0);
  const startedAtMsRef = useRef<number | null>(Date.now());

  const computeElapsedSec = () => {
    const runningMs =
      startedAtMsRef.current !== null
        ? Math.max(0, Date.now() - startedAtMsRef.current)
        : 0;
    return Math.floor((accumulatedMsRef.current + runningMs) / 1000);
  };

  useEffect(() => {
    if (isRunning && keepAwakeEnabled) {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [isRunning, keepAwakeEnabled]);

  useEffect(() => {
    if (!isRunning) return;
    const id = setInterval(() => {
      setElapsedSec(computeElapsedSec());
    }, 250);
    return () => clearInterval(id);
  }, [isRunning]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        setElapsedSec(computeElapsedSec());
      }
    });
    return () => sub.remove();
  }, []);

  const handleTogglePause = () => {
    if (isRunning) {
      if (startedAtMsRef.current !== null) {
        accumulatedMsRef.current += Math.max(
          0,
          Date.now() - startedAtMsRef.current
        );
        startedAtMsRef.current = null;
      }
      setElapsedSec(Math.floor(accumulatedMsRef.current / 1000));
      setIsRunning(false);
    } else {
      startedAtMsRef.current = Date.now();
      setIsRunning(true);
    }
  };

  const handleDiscard = () => {
    const sec = computeElapsedSec();
    if (sec < 10) {
      onClose();
      return;
    }
    Alert.alert(
      `Discard ${isRun ? 'Free Run' : 'Recovery Walk'}?`,
      'This session will not be saved to your history or streak.',
      [
        { text: 'Keep Going', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: onClose,
        },
      ]
    );
  };

  const handleFinish = () => {
    const sec = computeElapsedSec();
    if (sec < 30) {
      Alert.alert(
        'Short Session',
        `You've only logged ${sec}s. Save it to your streak anyway, or discard it?`,
        [
          { text: 'Keep Going', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: onClose },
          {
            text: 'Save Anyway',
            onPress: () => onFinishAndSave(kind, Math.max(60, sec)),
          },
        ]
      );
      return;
    }
    onFinishAndSave(kind, sec);
  };

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: Math.max(20, insets.top + 12),
          paddingBottom: Math.max(28, insets.bottom + 16),
        },
      ]}
    >
      {/* Top Bar */}
      <View style={styles.topBar}>
        <Pressable onPress={handleDiscard} style={styles.iconBtn} hitSlop={8}>
          <Ionicons name="close" size={22} color={COLORS.textPrimary} />
        </Pressable>
        <View style={styles.topCenter}>
          <Text style={[styles.eyebrow, { color: accent }]}>
            {isRun ? 'OPEN RUN' : 'RECOVERY DAY'}
          </Text>
          <Text style={styles.headerTitle}>
            {isRun ? 'Free Run' : 'Recovery Walk'}
          </Text>
        </View>
        <View style={{ width: 40 }} />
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
          Go at your own pace — tap Finish &amp; Save whenever you&apos;re done.
          {'\n'}Counts toward your streak without changing your 9-week plan.
        </Text>
      </View>

      {/* Bottom Controls */}
      <View style={styles.controls}>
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
            onPress={handleFinish}
            style={({ pressed }) => [
              styles.finishBtn,
              { backgroundColor: accent },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="checkmark-circle" size={20} color="#06121A" />
            <Text style={styles.finishBtnText}>Finish &amp; Save</Text>
          </Pressable>
        </View>

        <Pressable onPress={handleDiscard} style={styles.discardBtn}>
          <Text style={styles.discardText}>Cancel without saving</Text>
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
      onRequestClose={onClose}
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCenter: {
    alignItems: 'center',
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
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
    paddingHorizontal: 12,
  },
  controls: {
    gap: 12,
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
    flex: 1.35,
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
  discardBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  discardText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
});
