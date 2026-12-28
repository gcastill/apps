import { Ionicons } from '@expo/vector-icons';
import {
  CircularTimer,
  getNowPlaying,
  MediaControlsBar,
  useWorkoutTimer,
} from '@running/workout-core';
import React, { useEffect, useMemo, useRef } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IntervalStrip } from '../components/IntervalStrip';
import {
  formatClock,
  formatDurationHuman,
  type WorkoutDay,
} from '../data/c25kPlan';
import {
  announceHalfway,
  announceInterval,
  announceWorkoutComplete,
} from '../services/coachAudio';
import { C25kCastButton, useC25kCast } from '../services/c25kCast';
import type { UserSettings } from '../storage/progressStorage';
import { COLORS, PHASE_STYLES } from '../theme';

interface ActiveWorkoutScreenProps {
  workout: WorkoutDay | null;
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onWorkoutComplete: (workout: WorkoutDay) => void;
  onClose: () => void;
}

const ActiveWorkoutContent: React.FC<{
  workout: WorkoutDay;
  settings: UserSettings;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onWorkoutComplete: (workout: WorkoutDay) => void;
  onClose: () => void;
}> = ({
  workout,
  settings,
  onUpdateSettings,
  onWorkoutComplete,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const cast = useC25kCast();
  const isCastingRef = useRef(cast.hasChannel);
  isCastingRef.current = cast.hasChannel;

  const timer = useWorkoutTimer(workout, {
    keepAwakeEnabled: settings.keepAwakeEnabled,
    keepAwakeTag: 'c25k-active-workout',
    onIntervalStart: (interval) => {
      announceInterval(interval, settings);
    },
    onHalfway: () => {
      announceHalfway(settings);
    },
    onWorkoutComplete: (completed) => {
      announceWorkoutComplete(completed, settings);
      onWorkoutComplete(completed);
    },
  });
  const phase = PHASE_STYLES[timer.currentInterval.type];
  const nextPhase = timer.nextInterval
    ? PHASE_STYLES[timer.nextInterval.type]
    : null;

  const castSegments = useMemo(
    () =>
      workout.intervals.map((seg) => ({
        zone: seg.type,
        durationSec: seg.durationSec,
      })),
    [workout.intervals]
  );

  // Stream live 1-second updates to TV Cast Board while connected
  useEffect(() => {
    if (!cast.hasChannel) return;
    if (timer.isFinished) {
      cast.sendComplete({
        type: 'complete',
        appMode: 'c25k',
        workoutTitle: workout.title,
        totalDurationSec: workout.totalDurationSec,
        estDistanceLabel: `${formatDurationHuman(workout.runDurationSec)} run`,
      });
      return;
    }

    cast.sendTick({
      type: 'tick',
      appMode: 'c25k',
      workoutTitle: workout.title,
      blockName: workout.subtitle,
      zone: timer.currentInterval.type,
      intervalLabel: timer.currentInterval.label,
      cueNote: timer.currentInterval.type === 'run'
        ? 'Keep a conversational jogging pace'
        : timer.currentInterval.type === 'walk'
          ? 'Catch your breath with a brisk walk'
          : undefined,
      intervalIndex: timer.currentIndex,
      intervalCount: workout.intervals.length,
      intervalRemainingSec: timer.intervalRemainingSec,
      totalRemainingSec: timer.totalRemainingSec,
      totalDurationSec: workout.totalDurationSec,
      runTotalSec: workout.runDurationSec,
      isPaused: !timer.isRunning,
      next: timer.nextInterval
        ? {
            label: timer.nextInterval.label,
            subtitle: `${formatDurationHuman(timer.nextInterval.durationSec)}`,
            durationSec: timer.nextInterval.durationSec,
          }
        : null,
      segments: castSegments,
      nowPlaying: getNowPlaying(),
    });
  }, [
    cast,
    castSegments,
    timer.currentIndex,
    timer.currentInterval,
    timer.intervalRemainingSec,
    timer.isFinished,
    timer.isRunning,
    timer.nextInterval,
    timer.totalRemainingSec,
    workout.intervals.length,
    workout.runDurationSec,
    workout.subtitle,
    workout.title,
    workout.totalDurationSec,
  ]);

  // Reset TV board to idle when closing the workout screen
  useEffect(() => {
    return () => {
      if (isCastingRef.current) {
        cast.sendIdle();
      }
    };
  }, [cast.sendIdle]);

  const ringSize = Math.min(Math.round(width * 0.72), Math.round(height * 0.36), 284);

  const handleClosePress = () => {
    if (timer.hasStarted && !timer.isFinished) {
      Alert.alert(
        'End Workout?',
        'Your current timer progress will be lost if you leave now.',
        [
          { text: 'Keep Going', style: 'cancel' },
          {
            text: 'End Workout',
            style: 'destructive',
            onPress: () => {
              timer.reset();
              onClose();
            },
          },
        ]
      );
      return;
    }
    timer.reset();
    onClose();
  };

  const handleResetPress = () => {
    Alert.alert(
      'Restart Workout?',
      'This will reset the timer back to the beginning of the warm-up.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restart', style: 'destructive', onPress: timer.reset },
      ]
    );
  };

  if (timer.isFinished) {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: '#0B1915',
            paddingTop: Math.max(20, insets.top + 12),
            paddingBottom: Math.max(24, insets.bottom + 16),
          },
        ]}
      >
        <View style={styles.celebrationBody}>
          <View style={styles.trophyCircle}>
            <Ionicons name="trophy" size={56} color={COLORS.warning} />
          </View>
          <Text style={styles.celebrationEyebrow}>WORKOUT COMPLETE</Text>
          <Text style={styles.celebrationTitle}>{workout.title}</Text>
          <Text style={styles.celebrationSubtitle}>
            Amazing job! You crushed today&apos;s session and moved one step closer to 5K.
          </Text>

          <View style={styles.summaryGrid}>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryVal}>
                {formatDurationHuman(workout.totalDurationSec)}
              </Text>
              <Text style={styles.summaryLbl}>Total Time</Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={[styles.summaryVal, { color: PHASE_STYLES.run.color }]}>
                {formatDurationHuman(workout.runDurationSec)}
              </Text>
              <Text style={styles.summaryLbl}>Running</Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={[styles.summaryVal, { color: PHASE_STYLES.walk.color }]}>
                {formatDurationHuman(workout.walkDurationSec + 600)}
              </Text>
              <Text style={styles.summaryLbl}>Walking</Text>
            </View>
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [styles.doneBtn, pressed && { opacity: 0.88 }]}
          onPress={onClose}
        >
          <Text style={styles.doneBtnText}>Finish &amp; Continue</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: timer.hasStarted ? phase.glowBg : COLORS.bg,
          paddingTop: Math.max(16, insets.top + 8),
          paddingBottom: Math.max(24, insets.bottom + 12),
        },
      ]}
    >
      {/* Top Bar */}
      <View style={styles.topBar}>
        <Pressable style={styles.iconPillBtn} onPress={handleClosePress} hitSlop={8}>
          <Ionicons name="chevron-down" size={22} color={COLORS.textPrimary} />
        </Pressable>

        <View style={styles.topCenter}>
          <Text style={styles.workoutTitle}>{workout.title}</Text>
          <Text style={styles.workoutSubtitle}>{workout.subtitle}</Text>
        </View>

        <View style={styles.topRightActions}>
          <C25kCastButton size={19} />
          <Pressable
            style={[
              styles.iconPillBtn,
              !settings.voiceEnabled && styles.iconPillBtnMuted,
            ]}
            onPress={() => onUpdateSettings({ voiceEnabled: !settings.voiceEnabled })}
            hitSlop={6}
            accessibilityLabel="Toggle voice coach"
          >
            <Ionicons
              name={settings.voiceEnabled ? 'volume-high' : 'volume-mute'}
              size={18}
              color={settings.voiceEnabled ? COLORS.textPrimary : COLORS.textMuted}
            />
          </Pressable>
          <Pressable
            style={[
              styles.iconPillBtn,
              !settings.chimesEnabled && styles.iconPillBtnMuted,
            ]}
            onPress={() => onUpdateSettings({ chimesEnabled: !settings.chimesEnabled })}
            hitSlop={6}
            accessibilityLabel="Toggle chimes"
          >
            <Ionicons
              name={settings.chimesEnabled ? 'notifications' : 'notifications-off'}
              size={18}
              color={settings.chimesEnabled ? COLORS.textPrimary : COLORS.textMuted}
            />
          </Pressable>
        </View>
      </View>

      {/* Main Circular Timer */}
      <View style={styles.timerStage}>
        <CircularTimer
          size={ringSize}
          strokeWidth={14}
          progress={timer.intervalProgress}
          accentColor={phase.color}
          phaseLabel={phase.label}
          timeText={formatClock(timer.intervalRemainingSec)}
          subLabel={`Interval ${timer.currentIndex + 1} of ${workout.intervals.length}`}
        />

        {/* Up Next Card */}
        <View style={styles.upNextCard}>
          <Text style={styles.upNextLabel}>UP NEXT</Text>
          {timer.nextInterval && nextPhase ? (
            <View style={styles.upNextRow}>
              <View
                style={[styles.upNextDot, { backgroundColor: nextPhase.color }]}
              />
              <Text style={styles.upNextText}>
                {timer.nextInterval.label} · {formatDurationHuman(timer.nextInterval.durationSec)}
              </Text>
            </View>
          ) : (
            <View style={styles.upNextRow}>
              <Ionicons name="flag" size={14} color={COLORS.success} />
              <Text style={styles.upNextText}>Finish Line!</Text>
            </View>
          )}
        </View>
      </View>

      {/* Overall Workout Progress */}
      <View style={styles.progressSection}>
        <IntervalStrip
          intervals={workout.intervals}
          totalDurationSec={workout.totalDurationSec}
          height={10}
          elapsedSec={timer.elapsedSec}
          activeIndex={timer.currentIndex}
        />
        <View style={styles.timeMetaRow}>
          <View>
            <Text style={styles.timeMetaLabel}>ELAPSED</Text>
            <Text style={styles.timeMetaValue}>{formatClock(timer.elapsedSec)}</Text>
          </View>
          <View style={styles.timeMetaCenter}>
            <Text style={styles.timeMetaLabel}>OVERALL</Text>
            <Text style={styles.timeMetaValue}>
              {Math.round(timer.totalProgress * 100)}%
            </Text>
          </View>
          <View style={styles.timeMetaRight}>
            <Text style={styles.timeMetaLabel}>REMAINING</Text>
            <Text style={styles.timeMetaValue}>
              {formatClock(timer.totalRemainingSec)}
            </Text>
          </View>
        </View>
      </View>

      {/* Transport Controls */}
      <View style={styles.controlsArea}>
        <Pressable
          style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.7 }]}
          onPress={timer.skipPrevious}
          accessibilityLabel="Previous interval"
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
          <Text style={styles.skipBtnSub}>PREV</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.playPauseBtn,
            { backgroundColor: phase.color },
            pressed && styles.playPauseBtnPressed,
          ]}
          onPress={timer.togglePlayPause}
          accessibilityLabel={timer.isRunning ? 'Pause workout' : 'Start workout'}
        >
          <Ionicons
            name={timer.isRunning ? 'pause' : 'play'}
            size={36}
            color={COLORS.white}
            style={!timer.isRunning ? { marginLeft: 4 } : undefined}
          />
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.7 }]}
          onPress={timer.skipNext}
          accessibilityLabel="Next interval"
        >
          <Ionicons name="chevron-forward" size={22} color={COLORS.textPrimary} />
          <Text style={styles.skipBtnSub}>NEXT</Text>
        </Pressable>
      </View>

      {/* Music Controls (Native Android Controls; Spotify OAuth disabled during closed testing) */}
      <MediaControlsBar
        accentColor={phase.color}
        scheme="c25k"
        allowSpotifyConnect={false}
      />

      {/* Subtle status / restart action */}
      <View style={styles.bottomHintRow}>
        {timer.hasStarted && !timer.isRunning ? (
          <Pressable style={styles.restartPill} onPress={handleResetPress}>
            <Ionicons name="refresh" size={14} color={COLORS.textSecondary} />
            <Text style={styles.restartPillText}>Restart Workout</Text>
          </Pressable>
        ) : (
          <Text style={styles.bottomHintText}>
            {timer.isRunning
              ? 'Audio cues play automatically at every transition'
              : 'Tap play to start your 5-minute warm-up'}
          </Text>
        )}
      </View>
    </View>
  );
};

export const ActiveWorkoutScreen: React.FC<ActiveWorkoutScreenProps> = ({
  workout,
  settings,
  onUpdateSettings,
  onWorkoutComplete,
  onClose,
}) => {
  return (
    <Modal
      visible={Boolean(workout)}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      {workout ? (
        <ActiveWorkoutContent
          workout={workout}
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onWorkoutComplete={onWorkoutComplete}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 20,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
  },
  workoutTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  workoutSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  topRightActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconPillBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillBtnMuted: {
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderColor: 'rgba(255,255,255,0.06)',
  },
  timerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  upNextCard: {
    backgroundColor: 'rgba(20, 28, 43, 0.82)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignItems: 'center',
    minWidth: 230,
  },
  upNextLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.textMuted,
    marginBottom: 4,
  },
  upNextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  upNextDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  upNextText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  progressSection: {
    backgroundColor: 'rgba(20, 28, 43, 0.82)',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  timeMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timeMetaCenter: {
    alignItems: 'center',
  },
  timeMetaRight: {
    alignItems: 'flex-end',
  },
  timeMetaLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: COLORS.textMuted,
  },
  timeMetaValue: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  controlsArea: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  skipBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtnSub: {
    fontSize: 9,
    fontWeight: '800',
    color: COLORS.textSecondary,
    letterSpacing: 0.4,
    marginTop: -2,
  },
  playPauseBtn: {
    width: 86,
    height: 86,
    borderRadius: 43,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  playPauseBtnPressed: {
    transform: [{ scale: 0.95 }],
    opacity: 0.9,
  },
  bottomHintRow: {
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomHintText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  restartPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  restartPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  celebrationBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  trophyCircle: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: COLORS.warningSoft,
    borderWidth: 2,
    borderColor: COLORS.warning,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  celebrationEyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: COLORS.success,
  },
  celebrationTitle: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 6,
  },
  celebrationSubtitle: {
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 300,
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 28,
    width: '100%',
  },
  summaryCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryVal: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  summaryLbl: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 4,
  },
  doneBtn: {
    backgroundColor: COLORS.success,
    borderRadius: 16,
    paddingVertical: 17,
    alignItems: 'center',
  },
  doneBtnText: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.white,
  },
});
