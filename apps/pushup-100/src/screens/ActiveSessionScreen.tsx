import { Ionicons } from '@expo/vector-icons';
import {
  CircularTimer,
  formatClock,
  MediaControlsBar,
} from '@running/workout-core';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  type AppStateStatus,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  VARIATION_META,
  type PushupWorkoutDay,
} from '../data/pushupPlan';
import {
  announceRestAlmostOver,
  announceRestStart,
  announceSessionComplete,
  announceSetStart,
  configureCoachAudio,
  stopCoachSpeech,
} from '../services/pushupAudio';
import type {
  PushupCoachSettings,
  PushupProfile,
} from '../storage/pushupStorage';
import { COLORS } from '../theme';

interface ActiveSessionScreenProps {
  workout: PushupWorkoutDay | null;
  profile: PushupProfile;
  settings: PushupCoachSettings;
  onCompleteSession: (
    workout: PushupWorkoutDay,
    completedSets: number[],
    durationSec: number
  ) => void;
  onClose: () => void;
}

type SessionPhase = 'working' | 'resting' | 'finished';

const KEEP_AWAKE_TAG = 'pushup-100-active-session';

const ActiveSessionContent: React.FC<{
  workout: PushupWorkoutDay;
  profile: PushupProfile;
  settings: PushupCoachSettings;
  onCompleteSession: (
    workout: PushupWorkoutDay,
    completedSets: number[],
    durationSec: number
  ) => void;
  onClose: () => void;
}> = ({ workout, profile, settings, onCompleteSession, onClose }) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [setIndex, setSetIndex] = useState(0);
  const [phase, setPhase] = useState<SessionPhase>('working');
  const [actualReps, setActualReps] = useState(workout.sets[0] ?? 10);
  const [completedReps, setCompletedReps] = useState<number[]>([]);

  const restDuration = profile.defaultRestSec || workout.restSec;
  const [restTotalSec, setRestTotalSec] = useState(restDuration);
  const [restRemainingSec, setRestRemainingSec] = useState(restDuration);
  const restEndAtRef = useRef<number | null>(null);
  const firedCountdownsRef = useRef<Set<number>>(new Set());
  const savedRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());

  const ringSize = Math.min(Math.round(width * 0.68), Math.round(height * 0.34), 268);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Keep awake during active session
  useEffect(() => {
    if (phase !== 'finished' && settings.keepAwakeEnabled) {
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    }
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [phase, settings.keepAwakeEnabled]);

  // Announce initial set on open
  useEffect(() => {
    configureCoachAudio();
    announceSetStart(
      1,
      workout.sets.length,
      workout.sets[0] ?? 10,
      workout.sets.length === 1 && workout.finalSetIsMax,
      settingsRef.current
    );
    return () => {
      stopCoachSpeech();
    };
  }, [workout]);

  const startNextSet = useCallback(
    (nextIdx: number) => {
      restEndAtRef.current = null;
      firedCountdownsRef.current.clear();
      const target = workout.sets[nextIdx] ?? 10;
      setSetIndex(nextIdx);
      setActualReps(target);
      setPhase('working');
      announceSetStart(
        nextIdx + 1,
        workout.sets.length,
        target,
        nextIdx === workout.sets.length - 1 && workout.finalSetIsMax,
        settingsRef.current
      );
    },
    [workout]
  );

  // Drift-free rest countdown
  const syncRest = useCallback(() => {
    if (phase !== 'resting' || restEndAtRef.current === null) return;
    const rem = Math.max(0, (restEndAtRef.current - Date.now()) / 1000);
    setRestRemainingSec(rem);

    for (const mark of [3, 2, 1]) {
      if (
        rem <= mark &&
        rem > mark - 0.75 &&
        !firedCountdownsRef.current.has(mark)
      ) {
        firedCountdownsRef.current.add(mark);
        announceRestAlmostOver(mark, settingsRef.current);
      }
    }

    if (rem <= 0) {
      startNextSet(setIndex + 1);
    }
  }, [phase, setIndex, startNextSet]);

  useEffect(() => {
    if (phase !== 'resting') return;
    const id = setInterval(syncRest, 200);
    return () => clearInterval(id);
  }, [phase, syncRest]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active' && phase === 'resting') {
        syncRest();
      }
    });
    return () => sub.remove();
  }, [phase, syncRest]);

  const handleFinishSet = () => {
    const updated = [...completedReps, actualReps];
    setCompletedReps(updated);

    if (setIndex + 1 >= workout.sets.length) {
      const total = updated.reduce((a, b) => a + b, 0);
      setPhase('finished');
      announceSessionComplete(total, settingsRef.current);
      if (!savedRef.current) {
        savedRef.current = true;
        const durationSec = Math.max(
          60,
          Math.round((Date.now() - startedAtRef.current) / 1000)
        );
        onCompleteSession(workout, updated, durationSec);
      }
      return;
    }

    const nextRest = restDuration;
    const nextTarget = workout.sets[setIndex + 1] ?? 10;
    firedCountdownsRef.current.clear();
    setRestTotalSec(nextRest);
    setRestRemainingSec(nextRest);
    restEndAtRef.current = Date.now() + nextRest * 1000;
    setPhase('resting');
    announceRestStart(nextRest, setIndex + 2, nextTarget, settingsRef.current);
  };

  const handleAddRestTime = (extraSec: number) => {
    if (restEndAtRef.current === null) return;
    restEndAtRef.current += extraSec * 1000;
    setRestTotalSec((prev) => prev + extraSec);
    setRestRemainingSec((prev) => prev + extraSec);
  };

  const handleClosePress = () => {
    if (phase !== 'finished' && completedReps.length > 0) {
      Alert.alert(
        'End Session Early?',
        `You already completed ${completedReps.reduce((a, b) => a + b, 0)} pushups. Save those reps before leaving?`,
        [
          { text: 'Keep Going', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              stopCoachSpeech();
              onClose();
            },
          },
          {
            text: 'Save & Exit',
            onPress: () => {
              stopCoachSpeech();
              if (!savedRef.current) {
                savedRef.current = true;
                const durationSec = Math.max(
                  60,
                  Math.round((Date.now() - startedAtRef.current) / 1000)
                );
                onCompleteSession(workout, completedReps, durationSec);
              }
              onClose();
            },
          },
        ]
      );
      return;
    }
    stopCoachSpeech();
    onClose();
  };

  const totalCompletedSoFar = completedReps.reduce((a, b) => a + b, 0);
  const isFinalSet = setIndex === workout.sets.length - 1 && workout.finalSetIsMax;
  const targetReps = workout.sets[setIndex] ?? 10;

  if (phase === 'finished') {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: '#0A1C14',
            paddingTop: Math.max(20, insets.top + 12),
            paddingBottom: Math.max(24, insets.bottom + 16),
          },
        ]}
      >
        <View style={styles.celebrationBody}>
          <View style={styles.trophyCircle}>
            <Ionicons name="trophy" size={52} color={COLORS.gold} />
          </View>
          <Text style={styles.celebrationEyebrow}>SESSION COMPLETE</Text>
          <Text style={styles.celebrationTitle}>{totalCompletedSoFar} Pushups!</Text>
          <Text style={styles.celebrationSub}>
            {workout.title} · {VARIATION_META[profile.variation].label} form
          </Text>

          <View style={styles.setBreakdownRow}>
            {completedReps.map((reps, i) => (
              <View key={i} style={styles.setDoneChip}>
                <Text style={styles.setDoneChipLbl}>S{i + 1}</Text>
                <Text style={styles.setDoneChipVal}>{reps}</Text>
              </View>
            ))}
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [styles.doneBtn, pressed && { opacity: 0.88 }]}
          onPress={onClose}
        >
          <Text style={styles.doneBtnText}>Done</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: phase === 'resting' ? '#0A1624' : '#0B1A13',
          paddingTop: Math.max(16, insets.top + 8),
          paddingBottom: Math.max(24, insets.bottom + 12),
        },
      ]}
    >
      {/* Top bar */}
      <View style={styles.topBar}>
        <Pressable style={styles.iconPill} onPress={handleClosePress} hitSlop={8}>
          <Ionicons name="chevron-down" size={22} color={COLORS.textPrimary} />
        </Pressable>
        <View style={styles.topCenter}>
          <Text style={styles.workoutTitle}>{workout.title}</Text>
          <Text style={styles.workoutSub}>
            {VARIATION_META[profile.variation].label} · {totalCompletedSoFar} done so far
          </Text>
        </View>
        <View style={styles.iconPillPlaceholder} />
      </View>

      {/* Set Strip */}
      <View style={styles.setsProgressRow}>
        {workout.sets.map((reps, idx) => {
          const isDone = idx < completedReps.length;
          const isActive =
            (phase === 'working' && idx === setIndex) ||
            (phase === 'resting' && idx === setIndex + 1);
          return (
            <View
              key={idx}
              style={[
                styles.setPill,
                isDone && styles.setPillDone,
                isActive && styles.setPillActive,
              ]}
            >
              <Text style={styles.setPillLabel}>S{idx + 1}</Text>
              <Text
                style={[
                  styles.setPillNum,
                  isDone && { color: COLORS.accent },
                  isActive && { color: COLORS.white },
                ]}
              >
                {isDone
                  ? completedReps[idx]
                  : idx === workout.sets.length - 1 && workout.finalSetIsMax
                    ? `${reps}+`
                    : reps}
              </Text>
            </View>
          );
        })}
      </View>

      {/* Main Stage */}
      {phase === 'working' ? (
        <View style={styles.workingStage}>
          <View style={styles.phaseBadge}>
            <Text style={styles.phaseBadgeText}>
              {isFinalSet
                ? `FINAL SET · MAX REPS (MIN ${targetReps})`
                : `SET ${setIndex + 1} OF ${workout.sets.length}`}
            </Text>
          </View>

          <Text style={styles.bigRepCount}>{actualReps}</Text>
          <Text style={styles.repCaption}>
            {isFinalSet
              ? 'Go for clean max reps, then adjust if needed'
              : 'Target reps — adjust if you did more or fewer'}
          </Text>

          <View style={styles.repAdjustRow}>
            <Pressable
              style={styles.adjustBtn}
              onPress={() => setActualReps((v) => Math.max(1, v - 1))}
            >
              <Ionicons name="remove" size={24} color={COLORS.textPrimary} />
            </Pressable>
            <Pressable
              style={styles.adjustBtnSmall}
              onPress={() => setActualReps(targetReps)}
            >
              <Text style={styles.adjustResetText}>Target ({targetReps})</Text>
            </Pressable>
            <Pressable
              style={styles.adjustBtn}
              onPress={() => setActualReps((v) => Math.min(200, v + 1))}
            >
              <Ionicons name="add" size={24} color={COLORS.textPrimary} />
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.restingStage}>
          <CircularTimer
            size={ringSize}
            strokeWidth={14}
            progress={1 - restRemainingSec / Math.max(1, restTotalSec)}
            accentColor={COLORS.rest}
            phaseLabel="REST"
            timeText={formatClock(restRemainingSec)}
            subLabel={`Next: Set ${setIndex + 2} · ${workout.sets[setIndex + 1]}${
              setIndex + 1 === workout.sets.length - 1 && workout.finalSetIsMax
                ? '+'
                : ''
            } reps`}
          />

          <View style={styles.restActionsRow}>
            <Pressable
              style={styles.restSecondaryBtn}
              onPress={() => handleAddRestTime(30)}
            >
              <Ionicons name="add" size={16} color={COLORS.textPrimary} />
              <Text style={styles.restSecondaryText}>+30s</Text>
            </Pressable>
            <Pressable
              style={styles.restPrimaryBtn}
              onPress={() => startNextSet(setIndex + 1)}
            >
              <Text style={styles.restPrimaryText}>Skip Rest → Start Set</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Music Controls (Spotify OAuth + Native Android Controls) */}
      <MediaControlsBar accentColor={COLORS.accent} scheme="pushup100" />

      {/* Bottom Action */}
      <View style={styles.footer}>
        {phase === 'working' ? (
          <Pressable
            style={({ pressed }) => [
              styles.completeSetBtn,
              pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
            ]}
            onPress={handleFinishSet}
          >
            <Ionicons name="checkmark-circle" size={24} color={COLORS.white} />
            <Text style={styles.completeSetText}>
              {setIndex + 1 >= workout.sets.length
                ? `Finish Session (${actualReps} reps)`
                : `Done Set ${setIndex + 1} · Start ${restDuration}s Rest`}
            </Text>
          </Pressable>
        ) : (
          <Text style={styles.restHint}>
            Shake out your arms — chime &amp; 3-2-1 countdown will cue Set {setIndex + 2}
          </Text>
        )}
      </View>
    </View>
  );
};

export const ActiveSessionScreen: React.FC<ActiveSessionScreenProps> = ({
  workout,
  profile,
  settings,
  onCompleteSession,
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
        <ActiveSessionContent
          workout={workout}
          profile={profile}
          settings={settings}
          onCompleteSession={onCompleteSession}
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
  },
  iconPill: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillPlaceholder: {
    width: 40,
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
  workoutSub: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  setsProgressRow: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
  },
  setPill: {
    flex: 1,
    maxWidth: 66,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  setPillDone: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  setPillActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.white,
  },
  setPillLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.textMuted,
  },
  setPillNum: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textSecondary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  workingStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  phaseBadge: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  phaseBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.accent,
  },
  bigRepCount: {
    fontSize: 112,
    fontWeight: '900',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
    letterSpacing: -3,
    marginTop: 10,
  },
  repCaption: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
  repAdjustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 24,
  },
  adjustBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adjustBtnSmall: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  adjustResetText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  restingStage: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },
  restActionsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  restSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  restSecondaryText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  restPrimaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: COLORS.rest,
  },
  restPrimaryText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#07131E',
  },
  footer: {
    minHeight: 64,
    justifyContent: 'center',
  },
  completeSetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.accent,
    paddingVertical: 18,
    borderRadius: 18,
  },
  completeSetText: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.white,
  },
  restHint: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  celebrationBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trophyCircle: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 2,
    borderColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  celebrationEyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: COLORS.accent,
  },
  celebrationTitle: {
    fontSize: 36,
    fontWeight: '900',
    color: COLORS.textPrimary,
    marginTop: 6,
  },
  celebrationSub: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginTop: 6,
    fontWeight: '600',
  },
  setBreakdownRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 26,
    justifyContent: 'center',
  },
  setDoneChip: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    minWidth: 62,
  },
  setDoneChipLbl: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.textMuted,
  },
  setDoneChipVal: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.accent,
    marginTop: 2,
  },
  doneBtn: {
    backgroundColor: COLORS.accent,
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
