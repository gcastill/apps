import { Ionicons } from '@expo/vector-icons';
import { CircularTimer, formatClock } from '@running/workout-core';
import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  getQuickLogAmounts,
  VARIATION_META,
  type PushupWorkoutDay,
} from '../data/pushupPlan';
import { announceQuickRestDone } from '../services/pushupAudio';
import {
  getDayTotalReps,
  type DailyPushupLog,
  type PushupCoachSettings,
  type PushupProfile,
} from '../storage/pushupStorage';
import { COLORS } from '../theme';

interface TodayScreenProps {
  profile: PushupProfile;
  settings: PushupCoachSettings;
  dailyGoal: number;
  todayLog?: DailyPushupLog;
  nextWorkout: PushupWorkoutDay;
  currentStreak: number;
  onQuickLogReps: (reps: number) => void;
  onDeleteEntry: (entryId: string) => void;
  onStartGuidedSession: (workout: PushupWorkoutDay) => void;
  onOpenProgram: () => void;
}

export const TodayScreen: React.FC<TodayScreenProps> = ({
  profile,
  settings,
  dailyGoal,
  todayLog,
  nextWorkout,
  currentStreak,
  onQuickLogReps,
  onDeleteEntry,
  onStartGuidedSession,
  onOpenProgram,
}) => {
  const [customReps, setCustomReps] = useState('');
  const [quickRestEndAt, setQuickRestEndAt] = useState<number | null>(null);
  const [quickRestRem, setQuickRestRem] = useState(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const todayTotal = getDayTotalReps(todayLog);
  const remaining = Math.max(0, dailyGoal - todayTotal);
  const progress = Math.min(1, todayTotal / Math.max(1, dailyGoal));
  const goalHit = todayTotal >= dailyGoal;
  const hit100 = todayTotal >= 100;
  const quickAmounts = getQuickLogAmounts(dailyGoal);

  useEffect(() => {
    if (quickRestEndAt === null) return;
    const id = setInterval(() => {
      const rem = Math.max(0, (quickRestEndAt - Date.now()) / 1000);
      setQuickRestRem(rem);
      if (rem <= 0) {
        setQuickRestEndAt(null);
        announceQuickRestDone(settingsRef.current);
      }
    }, 250);
    return () => clearInterval(id);
  }, [quickRestEndAt]);

  const handleQuickAdd = (reps: number) => {
    if (reps <= 0) return;
    onQuickLogReps(reps);
  };

  const handleCustomAdd = () => {
    const num = parseInt(customReps, 10);
    if (Number.isNaN(num) || num <= 0) return;
    onQuickLogReps(Math.min(500, num));
    setCustomReps('');
  };

  const startQuickRest = (sec: number) => {
    setQuickRestRem(sec);
    setQuickRestEndAt(Date.now() + sec * 1000);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>PUSHUP 100</Text>
          <Text style={styles.greeting}>
            {hit100
              ? '100 Club Today!'
              : goalHit
                ? 'Daily Goal Hit!'
                : "Let's get it"}
          </Text>
        </View>
        <View style={styles.streakChip}>
          <Ionicons name="flame" size={16} color={COLORS.gold} />
          <Text style={styles.streakText}>
            {currentStreak}d streak
          </Text>
        </View>
      </View>

      {/* Daily Progress Ring Hero */}
      <View style={styles.heroCard}>
        <View style={styles.ringWrap}>
          <CircularTimer
            size={212}
            strokeWidth={14}
            progress={progress}
            accentColor={goalHit ? COLORS.accent : COLORS.rest}
            phaseLabel={goalHit ? 'GOAL HIT' : 'TODAY'}
            timeText={`${todayTotal}`}
            detailText={`of ${dailyGoal} pushups`}
            subLabel={
              remaining > 0
                ? `${remaining} to go · ${VARIATION_META[profile.variation].label}`
                : todayTotal < 100
                  ? `${100 - todayTotal} from 100 today`
                  : '100+ pushups crushed!'
            }
          />
        </View>

        {/* Quick Log Buttons (Grease the Groove) */}
        <Text style={styles.quickLabel}>
          QUICK LOG A SET (SPLIT ACROSS THE DAY ANYTIME)
        </Text>
        <View style={styles.quickRow}>
          {quickAmounts.map((n) => (
            <Pressable
              key={n}
              style={({ pressed }) => [
                styles.quickBtn,
                pressed && { opacity: 0.78, transform: [{ scale: 0.96 }] },
              ]}
              onPress={() => handleQuickAdd(n)}
            >
              <Text style={styles.quickBtnText}>+{n}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.customRow}>
          <TextInput
            style={styles.customInput}
            keyboardType="number-pad"
            placeholder="Custom reps..."
            placeholderTextColor={COLORS.textMuted}
            value={customReps}
            onChangeText={setCustomReps}
            onSubmitEditing={handleCustomAdd}
          />
          <Pressable
            style={[
              styles.customAddBtn,
              !customReps && { opacity: 0.5 },
            ]}
            onPress={handleCustomAdd}
          >
            <Text style={styles.customAddText}>Log Set</Text>
          </Pressable>
        </View>

        {/* Inline Quick Rest Timer */}
        <View style={styles.quickRestBar}>
          {quickRestEndAt !== null ? (
            <View style={styles.activeRestRow}>
              <View style={styles.activeRestLeft}>
                <Ionicons name="timer-outline" size={18} color={COLORS.rest} />
                <Text style={styles.activeRestText}>
                  Resting · {formatClock(quickRestRem)}
                </Text>
              </View>
              <Pressable onPress={() => setQuickRestEndAt(null)}>
                <Text style={styles.cancelRestText}>Cancel</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.restTriggersRow}>
              <Text style={styles.restTriggerLabel}>Rest timer:</Text>
              {[45, 60, 90].map((sec) => (
                <Pressable
                  key={sec}
                  style={styles.restChip}
                  onPress={() => startQuickRest(sec)}
                >
                  <Text style={styles.restChipText}>{sec}s</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </View>

      {/* Guided 5-Set Session Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.planBadge}>
            <Text style={styles.planBadgeText}>
              {profile.level.toUpperCase()} · GUIDED SESSION
            </Text>
          </View>
          <Pressable onPress={onOpenProgram} hitSlop={8}>
            <Text style={styles.linkText}>Switch Level</Text>
          </Pressable>
        </View>

        <Text style={styles.sessionTitle}>{nextWorkout.title}</Text>
        <Text style={styles.sessionSub}>
          {nextWorkout.totalReps}+ total reps · {profile.defaultRestSec}s rest between sets
        </Text>

        <View style={styles.setsPreviewRow}>
          {nextWorkout.sets.map((reps, i) => (
            <View key={i} style={styles.setBox}>
              <Text style={styles.setBoxLbl}>S{i + 1}</Text>
              <Text style={styles.setBoxVal}>
                {i === nextWorkout.sets.length - 1 && nextWorkout.finalSetIsMax
                  ? `${reps}+`
                  : reps}
              </Text>
            </View>
          ))}
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.primaryBtn,
            pressed && { opacity: 0.88 },
          ]}
          onPress={() => onStartGuidedSession(nextWorkout)}
        >
          <Ionicons name="play" size={19} color={COLORS.white} />
          <Text style={styles.primaryBtnText}>Start Guided Sets</Text>
        </Pressable>
      </View>

      {/* Today's Logged Sets */}
      {todayLog && todayLog.entries.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            Today&apos;s Sets ({todayLog.entries.length})
          </Text>
          <View style={styles.entriesList}>
            {[...todayLog.entries].reverse().map((entry) => (
              <View key={entry.id} style={styles.entryRow}>
                <View style={styles.entryLeft}>
                  <View style={styles.entryRepBadge}>
                    <Text style={styles.entryRepText}>+{entry.reps}</Text>
                  </View>
                  <View>
                    <Text style={styles.entryMeta}>
                      {entry.workoutTitle ?? VARIATION_META[entry.variation].label}
                    </Text>
                    <Text style={styles.entryTime}>
                      {new Date(entry.loggedAt).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </Text>
                  </View>
                </View>
                <Pressable
                  hitSlop={10}
                  onPress={() => onDeleteEntry(entry.id)}
                >
                  <Ionicons
                    name="close-circle-outline"
                    size={19}
                    color={COLORS.textMuted}
                  />
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 34,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.4,
    color: COLORS.accent,
  },
  greeting: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  streakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  streakText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  heroCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  ringWrap: {
    alignItems: 'center',
    marginVertical: 6,
  },
  quickLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.textMuted,
    marginTop: 14,
    marginBottom: 8,
    textAlign: 'center',
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  quickBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.accent,
  },
  customRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  customInput: {
    flex: 1,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  customAddBtn: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  customAddText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  quickRestBar: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  restTriggersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  restTriggerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  restChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.restSoft,
    borderWidth: 1,
    borderColor: COLORS.rest,
  },
  restChipText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.rest,
  },
  activeRestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.restSoft,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  activeRestLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  activeRestText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.rest,
    fontVariant: ['tabular-nums'],
  },
  cancelRestText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  planBadge: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  planBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: COLORS.accent,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accent,
  },
  sessionTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  sessionSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 3,
    fontWeight: '600',
  },
  setsPreviewRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  setBox: {
    flex: 1,
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  setBoxLbl: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.textMuted,
  },
  setBoxVal: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  primaryBtn: {
    marginTop: 16,
    backgroundColor: COLORS.accent,
    borderRadius: 16,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.white,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  entriesList: {
    gap: 10,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceElevated,
  },
  entryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  entryRepBadge: {
    minWidth: 46,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
  },
  entryRepText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.accent,
  },
  entryMeta: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  entryTime: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 1,
  },
});
