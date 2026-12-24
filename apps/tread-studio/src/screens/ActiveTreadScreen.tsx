import { Ionicons } from '@expo/vector-icons';
import {
  CircularTimer,
  formatClock,
  formatDurationHuman,
  getNowPlaying,
  MediaControlsBar,
  useWorkoutTimer,
} from '@running/workout-core';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TreadIntervalStrip } from '../components/TreadIntervalStrip';
import {
  estimateWorkoutDistanceMiles,
  getHighIntensitySeconds,
  resolveIntervalTarget,
  type CompletedTreadSession,
  type PaceProfile,
  type TreadCoachSettings,
  type TreadWorkout,
} from '../data/types';
import {
  announceCountdown,
  announceTreadComplete,
  announceTreadHalfway,
  announceTreadInterval,
} from '../services/treadAudio';
import { TreadCastButton, useTreadCast } from '../services/treadCast';
import { COLORS, ZONE_STYLES } from '../theme';

interface ActiveTreadScreenProps {
  workout: TreadWorkout | null;
  profile: PaceProfile;
  settings: TreadCoachSettings;
  previousBestDistance?: number;
  onUpdateSettings: (partial: Partial<TreadCoachSettings>) => void;
  onLogSession: (session: CompletedTreadSession) => void;
  onClose: () => void;
}

const COUNTDOWN_MARKS = [3, 2, 1];

const ActiveTreadContent: React.FC<{
  workout: TreadWorkout;
  profile: PaceProfile;
  settings: TreadCoachSettings;
  previousBestDistance?: number;
  onUpdateSettings: (partial: Partial<TreadCoachSettings>) => void;
  onLogSession: (session: CompletedTreadSession) => void;
  onClose: () => void;
}> = ({
  workout,
  profile,
  settings,
  previousBestDistance,
  onUpdateSettings,
  onLogSession,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [distanceInput, setDistanceInput] = useState('');
  const [sessionSaved, setSessionSaved] = useState(false);

  const cast = useTreadCast();
  const isCastingRef = useRef(cast.hasChannel);
  isCastingRef.current = cast.hasChannel;

  const timer = useWorkoutTimer(workout, {
    keepAwakeEnabled: settings.keepAwakeEnabled,
    keepAwakeTag: 'tread-studio-active',
    countdownSeconds: settings.countdownEnabled ? COUNTDOWN_MARKS : undefined,
    onIntervalStart: (interval) => {
      announceTreadInterval(interval, profile, settings);
    },
    onCountdownTick: (secondsLeft, nextInterval) => {
      announceCountdown(secondsLeft, nextInterval, settings);
    },
    onHalfway: () => {
      announceTreadHalfway(settings);
    },
    onWorkoutComplete: (completed) => {
      announceTreadComplete(completed, settings);
    },
  });

  const zone = ZONE_STYLES[timer.currentInterval.zone];
  const target = resolveIntervalTarget(timer.currentInterval, profile);
  const nextZone = timer.nextInterval
    ? ZONE_STYLES[timer.nextInterval.zone]
    : null;
  const nextTarget = timer.nextInterval
    ? resolveIntervalTarget(timer.nextInterval, profile)
    : null;

  const castSegments = useMemo(
    () =>
      workout.intervals.map((seg) => ({
        zone: seg.zone,
        durationSec: seg.durationSec,
      })),
    [workout.intervals]
  );

  // Stream live 1-second updates to Chromecast TV board while connected
  useEffect(() => {
    if (!cast.hasChannel) return;
    if (timer.isFinished) {
      const estMiles = estimateWorkoutDistanceMiles(workout, profile);
      cast.sendComplete({
        type: 'complete',
        workoutTitle: workout.title,
        totalDurationSec: workout.totalDurationSec,
        estDistanceLabel: `~${estMiles.toFixed(1)} mi`,
      });
      return;
    }
    cast.sendTick({
      type: 'tick',
      workoutTitle: workout.title,
      blockName: timer.currentInterval.blockName,
      zone: timer.currentInterval.zone,
      intervalLabel: timer.currentInterval.label,
      cueNote: timer.currentInterval.cueNote,
      intervalIndex: timer.currentIndex,
      intervalCount: workout.intervals.length,
      intervalRemainingSec: timer.intervalRemainingSec,
      totalRemainingSec: timer.totalRemainingSec,
      totalDurationSec: workout.totalDurationSec,
      isPaused: !timer.isRunning,
      speedMph: target.speedMph,
      inclinePct: target.inclinePct,
      next:
        timer.nextInterval && nextTarget
          ? {
              label: timer.nextInterval.label,
              speedMph: nextTarget.speedMph,
              inclinePct: nextTarget.inclinePct,
              durationSec: timer.nextInterval.durationSec,
            }
          : null,
      segments: castSegments,
      nowPlaying: getNowPlaying(),
    });
  }, [
    cast,
    castSegments,
    nextTarget,
    profile,
    target.inclinePct,
    target.speedMph,
    timer.currentIndex,
    timer.currentInterval,
    timer.intervalRemainingSec,
    timer.isFinished,
    timer.isRunning,
    timer.nextInterval,
    timer.totalRemainingSec,
    workout,
  ]);

  useEffect(() => {
    return () => {
      cast.sendIdle();
    };
  }, [cast.sendIdle]);

  const ringSize = Math.min(Math.round(width * 0.64), Math.round(height * 0.31), 252);

  const handleClosePress = () => {
    if (timer.hasStarted && !timer.isFinished) {
      Alert.alert(
        'End Tread Workout?',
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
      'This will reset the timer back to interval 1.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restart', style: 'destructive', onPress: timer.reset },
      ]
    );
  };

  const handleFinishAndSave = () => {
    if (!sessionSaved) {
      const parsedDist = parseFloat(distanceInput.replace(',', '.'));
      const validDistance =
        !Number.isNaN(parsedDist) && parsedDist > 0 ? parsedDist : undefined;

      onLogSession({
        id: `session-${Date.now()}`,
        workoutId: workout.id,
        workoutTitle: workout.title,
        focus: workout.focus,
        completedAt: new Date().toISOString(),
        durationSec: workout.totalDurationSec,
        distanceMiles: validDistance,
        runnerMode: profile.mode,
      });
      setSessionSaved(true);
    }
    onClose();
  };

  if (timer.isFinished) {
    const estMiles = estimateWorkoutDistanceMiles(workout, profile);
    const highIntensitySec = getHighIntensitySeconds(workout);
    const parsedDist = parseFloat(distanceInput.replace(',', '.'));
    const isNewPr =
      !Number.isNaN(parsedDist) &&
      parsedDist > 0 &&
      (previousBestDistance === undefined || parsedDist > previousBestDistance);

    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.container,
          {
            backgroundColor: '#0E1914',
            paddingTop: Math.max(20, insets.top + 12),
            paddingBottom: Math.max(24, insets.bottom + 16),
          },
        ]}
      >
        <View style={styles.celebrationBody}>
          <View style={styles.trophyCircle}>
            <Ionicons name="flame" size={52} color={COLORS.accent} />
          </View>
          <Text style={styles.celebrationEyebrow}>TREAD BLOCK COMPLETE</Text>
          <Text style={styles.celebrationTitle}>{workout.title}</Text>

          <View style={styles.summaryGrid}>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryVal}>
                {formatDurationHuman(workout.totalDurationSec)}
              </Text>
              <Text style={styles.summaryLbl}>Total</Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={[styles.summaryVal, { color: COLORS.accent }]}>
                {formatDurationHuman(highIntensitySec)}
              </Text>
              <Text style={styles.summaryLbl}>Push + AO</Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryVal}>~{estMiles.toFixed(2)}</Text>
              <Text style={styles.summaryLbl}>Est. Miles</Text>
            </View>
          </View>

          {/* Challenge Tracker / Distance Log Input */}
          <View style={styles.trackerCard}>
            <View style={styles.trackerHeader}>
              <Ionicons name="trophy-outline" size={16} color={COLORS.warning} />
              <Text style={styles.trackerTitle}>
                {workout.trackDistance
                  ? 'Challenge Tracker · Record Distance'
                  : 'Log Treadmill Distance (Optional)'}
              </Text>
            </View>
            <View style={styles.trackerInputRow}>
              <TextInput
                style={styles.distanceInput}
                keyboardType="decimal-pad"
                placeholder={estMiles.toFixed(2)}
                placeholderTextColor={COLORS.textMuted}
                value={distanceInput}
                onChangeText={setDistanceInput}
              />
              <Text style={styles.milesSuffix}>miles</Text>
            </View>
            {isNewPr ? (
              <Text style={styles.newPrText}>
                New Personal Best!{' '}
                {previousBestDistance
                  ? `(Previous: ${previousBestDistance.toFixed(2)} mi)`
                  : ''}
              </Text>
            ) : previousBestDistance ? (
              <Text style={styles.prevPrHint}>
                Current PR: {previousBestDistance.toFixed(2)} mi
              </Text>
            ) : null}
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [styles.doneBtn, pressed && { opacity: 0.88 }]}
          onPress={handleFinishAndSave}
        >
          <Text style={styles.doneBtnText}>Save &amp; Finish</Text>
        </Pressable>
      </KeyboardAvoidingView>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: timer.hasStarted ? zone.glowBg : COLORS.bg,
          paddingTop: Math.max(14, insets.top + 6),
          paddingBottom: Math.max(20, insets.bottom + 10),
        },
      ]}
    >
      {/* Top Bar */}
      <View style={styles.topBar}>
        <Pressable style={styles.iconPillBtn} onPress={handleClosePress} hitSlop={8}>
          <Ionicons name="chevron-down" size={22} color={COLORS.textPrimary} />
        </Pressable>

        <View style={styles.topCenter}>
          <Text style={styles.workoutTitle} numberOfLines={1}>
            {workout.title}
          </Text>
          <Text style={styles.workoutSubtitle} numberOfLines={1}>
            {timer.currentInterval.blockName ?? workout.subtitle}
          </Text>
        </View>

        <View style={styles.topRightActions}>
          <TreadCastButton size={18} />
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
              !settings.countdownEnabled && styles.iconPillBtnMuted,
            ]}
            onPress={() =>
              onUpdateSettings({ countdownEnabled: !settings.countdownEnabled })
            }
            hitSlop={6}
            accessibilityLabel="Toggle 3-2-1 countdown"
          >
            <Text
              style={[
                styles.countdownToggleText,
                !settings.countdownEnabled && { color: COLORS.textMuted },
              ]}
            >
              3·2·1
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Main Circular Timer + Live Treadmill Targets */}
      <View style={styles.timerStage}>
        <CircularTimer
          size={ringSize}
          strokeWidth={13}
          progress={timer.intervalProgress}
          accentColor={zone.color}
          phaseLabel={zone.label}
          timeText={formatClock(timer.intervalRemainingSec)}
          subLabel={`Interval ${timer.currentIndex + 1} of ${workout.intervals.length}`}
        />

        {/* Big Speed & Incline Dashboard */}
        <View style={styles.targetGrid}>
          <View style={[styles.targetCard, { borderColor: `${zone.color}66` }]}>
            <Text style={styles.targetLabel}>TARGET SPEED</Text>
            <View style={styles.targetValueRow}>
              <Text style={styles.targetNum}>{target.speedMph.toFixed(1)}</Text>
              <Text style={styles.targetUnit}>mph</Text>
            </View>
          </View>
          <View style={[styles.targetCard, { borderColor: `${zone.color}66` }]}>
            <Text style={styles.targetLabel}>INCLINE</Text>
            <View style={styles.targetValueRow}>
              <Text style={[styles.targetNum, target.inclinePct >= 4 && { color: COLORS.warning }]}>
                {target.inclinePct}
              </Text>
              <Text style={styles.targetUnit}>%</Text>
            </View>
          </View>
        </View>

        {timer.currentInterval.cueNote ? (
          <Text style={styles.cueNoteText}>{timer.currentInterval.cueNote}</Text>
        ) : null}

        {/* Up Next Card */}
        <View style={styles.upNextCard}>
          <Text style={styles.upNextLabel}>UP NEXT</Text>
          {timer.nextInterval && nextZone && nextTarget ? (
            <View style={styles.upNextRow}>
              <View
                style={[styles.upNextDot, { backgroundColor: nextZone.color }]}
              />
              <Text style={styles.upNextText} numberOfLines={1}>
                {timer.nextInterval.label} · {formatDurationHuman(timer.nextInterval.durationSec)} ·{' '}
                {nextTarget.speedMph.toFixed(1)} mph / {nextTarget.inclinePct}%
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
        <TreadIntervalStrip
          intervals={workout.intervals}
          totalDurationSec={workout.totalDurationSec}
          height={9}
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
          <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
          <Text style={styles.skipBtnSub}>PREV</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.playPauseBtn,
            { backgroundColor: zone.color },
            pressed && styles.playPauseBtnPressed,
          ]}
          onPress={timer.togglePlayPause}
          accessibilityLabel={timer.isRunning ? 'Pause workout' : 'Start workout'}
        >
          <Ionicons
            name={timer.isRunning ? 'pause' : 'play'}
            size={34}
            color={COLORS.white}
            style={!timer.isRunning ? { marginLeft: 4 } : undefined}
          />
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.7 }]}
          onPress={timer.skipNext}
          accessibilityLabel="Next interval"
        >
          <Ionicons name="chevron-forward" size={20} color={COLORS.textPrimary} />
          <Text style={styles.skipBtnSub}>NEXT</Text>
        </Pressable>
      </View>

      {/* Music Controls (Spotify OAuth + Native Android Controls) */}
      <MediaControlsBar accentColor={zone.color} scheme="treadstudio" />

      {/* Bottom status / restart */}
      <View style={styles.bottomHintRow}>
        {timer.hasStarted && !timer.isRunning ? (
          <Pressable style={styles.restartPill} onPress={handleResetPress}>
            <Ionicons name="refresh" size={14} color={COLORS.textSecondary} />
            <Text style={styles.restartPillText}>Restart Workout</Text>
          </Pressable>
        ) : (
          <Text style={styles.bottomHintText}>
            {timer.isRunning
              ? 'Voice cues duck your music automatically'
              : 'Tap play when your treadmill belt is moving'}
          </Text>
        )}
      </View>
    </View>
  );
};

export const ActiveTreadScreen: React.FC<ActiveTreadScreenProps> = ({
  workout,
  profile,
  settings,
  previousBestDistance,
  onUpdateSettings,
  onLogSession,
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
        <ActiveTreadContent
          workout={workout}
          profile={profile}
          settings={settings}
          previousBestDistance={previousBestDistance}
          onUpdateSettings={onUpdateSettings}
          onLogSession={onLogSession}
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
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  workoutSubtitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accent,
    marginTop: 2,
  },
  topRightActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconPillBtn: {
    height: 38,
    minWidth: 38,
    paddingHorizontal: 9,
    borderRadius: 19,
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
  countdownToggleText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  timerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  targetGrid: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  targetCard: {
    flex: 1,
    backgroundColor: 'rgba(20, 28, 43, 0.88)',
    borderRadius: 16,
    paddingVertical: 11,
    alignItems: 'center',
    borderWidth: 1,
  },
  targetLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: COLORS.textMuted,
  },
  targetValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    marginTop: 2,
  },
  targetNum: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  targetUnit: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  cueNoteText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.warning,
    textAlign: 'center',
  },
  upNextCard: {
    backgroundColor: 'rgba(20, 28, 43, 0.82)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    width: '100%',
  },
  upNextLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.textMuted,
    marginBottom: 3,
  },
  upNextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  upNextDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  upNextText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  progressSection: {
    backgroundColor: 'rgba(20, 28, 43, 0.82)',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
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
    fontSize: 15,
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
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtnSub: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.textSecondary,
    letterSpacing: 0.6,
    marginTop: -2,
  },
  playPauseBtn: {
    width: 80,
    height: 80,
    borderRadius: 40,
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
    minHeight: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomHintText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  restartPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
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
    paddingHorizontal: 8,
  },
  trophyCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 2,
    borderColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  celebrationEyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: COLORS.success,
  },
  celebrationTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 4,
    textAlign: 'center',
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 22,
    width: '100%',
  },
  summaryCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryVal: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  summaryLbl: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 3,
  },
  trackerCard: {
    width: '100%',
    marginTop: 18,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  trackerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 10,
  },
  trackerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  trackerInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  distanceInput: {
    flex: 1,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  milesSuffix: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  newPrText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.warning,
    marginTop: 10,
  },
  prevPrHint: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 8,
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
