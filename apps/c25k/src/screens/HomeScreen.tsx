import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { IntervalStrip } from '../components/IntervalStrip';
import {
  ALL_WORKOUTS,
  formatDurationHuman,
  type WorkoutDay,
} from '../data/c25kPlan';
import type {
  CompletedWorkoutsMap,
  UserSettings,
} from '../storage/progressStorage';
import { COLORS, PHASE_STYLES } from '../theme';

interface HomeScreenProps {
  nextWorkout: WorkoutDay;
  completedMap: CompletedWorkoutsMap;
  settings: UserSettings;
  currentStreak: number;
  onStartWorkout: (workout: WorkoutDay) => void;
  onStartOpenActivity: (kind: 'walk' | 'run') => void;
  onQuickLogOpenActivity: (kind: 'walk' | 'run', minutes: number) => Promise<void>;
  onPreviewWorkout: (workout: WorkoutDay) => void;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onOpenPlan: () => void;
}

const OPEN_PRESET_MINUTES = [15, 20, 30, 45, 60] as const;

export const HomeScreen: React.FC<HomeScreenProps> = ({
  nextWorkout,
  completedMap,
  settings,
  currentStreak,
  onStartWorkout,
  onStartOpenActivity,
  onQuickLogOpenActivity,
  onPreviewWorkout,
  onUpdateSettings,
  onOpenPlan,
}) => {
  const [openKind, setOpenKind] = useState<'walk' | 'run'>('walk');
  const [showQuickLog, setShowQuickLog] = useState(false);
  const [openMinutes, setOpenMinutes] = useState<number>(30);
  const [loggingOpen, setLoggingOpen] = useState(false);
  const [openStatus, setOpenStatus] = useState<string | null>(null);

  const handleQuickLog = async () => {
    if (loggingOpen) return;
    setLoggingOpen(true);
    setOpenStatus(null);
    try {
      await onQuickLogOpenActivity(openKind, openMinutes);
      setOpenStatus(
        `Logged ${openMinutes}m ${openKind === 'run' ? 'Free Run' : 'Recovery Walk'} to your streak!`
      );
    } finally {
      setLoggingOpen(false);
    }
  };
  const completedCount = ALL_WORKOUTS.filter((w) => Boolean(completedMap[w.id])).length;
  const totalWorkouts = ALL_WORKOUTS.length;
  const completionPct = Math.round((completedCount / totalWorkouts) * 100);
  const allCompleted = completedCount === totalWorkouts;

  const totalRunMinutes = Math.round(
    ALL_WORKOUTS.reduce((acc, w) => {
      const record = completedMap[w.id];
      if (!record) return acc;
      return acc + (w.runDurationSec * Math.max(1, record.timesCompleted)) / 60;
    }, 0)
  );

  const completedHistory = ALL_WORKOUTS.filter((w) =>
    Boolean(completedMap[w.id])
  )
    .map((w) => ({
      workout: w,
      record: completedMap[w.id],
    }))
    .sort((a, b) => (a.record.completedAt < b.record.completedAt ? 1 : -1));

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>COUCH TO 5K</Text>
          <Text style={styles.greeting}>
            {allCompleted ? '5K Graduate!' : 'Ready to run?'}
          </Text>
        </View>
        <View style={styles.weekChip}>
          <Ionicons name="flame" size={16} color={COLORS.accent} />
          <Text style={styles.weekChipText}>
            {currentStreak}d streak · W{nextWorkout.week}
          </Text>
        </View>
      </View>

      {/* Hero Next Workout Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <View style={styles.nextBadge}>
            <Text style={styles.nextBadgeText}>
              {allCompleted ? 'REPEAT FAVORITE' : 'UP NEXT'}
            </Text>
          </View>
          {nextWorkout.milestone ? (
            <View style={styles.milestoneBadge}>
              <Ionicons name="trophy" size={12} color={COLORS.warning} />
              <Text style={styles.milestoneText}>{nextWorkout.milestone}</Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.heroTitle}>{nextWorkout.title}</Text>
        <Text style={styles.heroSubtitle}>{nextWorkout.subtitle}</Text>
        <Text style={styles.heroSummary}>{nextWorkout.summary}</Text>

        {/* Visual Interval Bar */}
        <View style={styles.stripBlock}>
          <IntervalStrip
            intervals={nextWorkout.intervals}
            totalDurationSec={nextWorkout.totalDurationSec}
            height={12}
          />
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: PHASE_STYLES.warmup.color }]} />
              <Text style={styles.legendText}>Warm-up</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: PHASE_STYLES.run.color }]} />
              <Text style={styles.legendText}>Run</Text>
            </View>
            {nextWorkout.walkDurationSec > 0 ? (
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: PHASE_STYLES.walk.color }]} />
                <Text style={styles.legendText}>Walk</Text>
              </View>
            ) : null}
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: PHASE_STYLES.cooldown.color }]} />
              <Text style={styles.legendText}>Cool-down</Text>
            </View>
          </View>
        </View>

        {/* Quick Stats */}
        <View style={styles.statRow}>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>
              {formatDurationHuman(nextWorkout.totalDurationSec)}
            </Text>
            <Text style={styles.statLabel}>Total</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={[styles.statValue, { color: PHASE_STYLES.run.color }]}>
              {formatDurationHuman(nextWorkout.runDurationSec)}
            </Text>
            <Text style={styles.statLabel}>Running</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={[styles.statValue, { color: PHASE_STYLES.walk.color }]}>
              {formatDurationHuman(nextWorkout.walkDurationSec + 600)}
            </Text>
            <Text style={styles.statLabel}>Walking</Text>
          </View>
        </View>

        {/* Primary CTA */}
        <Pressable
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}
          onPress={() => onStartWorkout(nextWorkout)}
        >
          <Ionicons name="play" size={20} color={COLORS.white} />
          <Text style={styles.primaryBtnText}>Start Workout</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.secondaryBtnPressed]}
          onPress={() => onPreviewWorkout(nextWorkout)}
        >
          <Text style={styles.secondaryBtnText}>Preview Intervals</Text>
          <Ionicons name="chevron-forward" size={16} color={COLORS.textSecondary} />
        </Pressable>
      </View>

      {/* Open Walk / Free Run Card (Recovery Days & Bonus Sessions) */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View>
            <Text style={styles.cardTitle}>Recovery Walk or Free Run</Text>
            <Text style={styles.openSub}>
              Counts toward your streak without changing your 9-week plan
            </Text>
          </View>
        </View>

        <View style={styles.openKindRow}>
          {(
            [
              { key: 'walk', label: 'Recovery Walk', icon: 'walk', color: '#38BDF8' },
              { key: 'run', label: 'Free Run', icon: 'footsteps', color: COLORS.accent },
            ] as const
          ).map((opt) => {
            const active = openKind === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => {
                  setOpenKind(opt.key);
                  setOpenStatus(null);
                }}
                style={[
                  styles.openKindBtn,
                  active && {
                    borderColor: opt.color,
                    backgroundColor: `${opt.color}1F`,
                  },
                ]}
              >
                <Ionicons
                  name={opt.icon}
                  size={16}
                  color={active ? opt.color : COLORS.textSecondary}
                />
                <Text
                  style={[
                    styles.openKindText,
                    active && { color: opt.color },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.openActionsRow}>
          <Pressable
            onPress={() => onStartOpenActivity(openKind)}
            style={({ pressed }) => [
              styles.openStartBtn,
              {
                backgroundColor:
                  openKind === 'run' ? COLORS.accent : '#38BDF8',
              },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="play" size={15} color="#06121A" />
            <Text style={styles.openStartText}>
              Start {openKind === 'run' ? 'Free Run' : 'Recovery Walk'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setShowQuickLog((v) => !v);
              setOpenStatus(null);
            }}
            style={({ pressed }) => [
              styles.openLogBtn,
              pressed && { opacity: 0.8 },
            ]}
          >
            <Ionicons
              name={showQuickLog ? 'chevron-up' : 'checkmark-circle-outline'}
              size={16}
              color={COLORS.textPrimary}
            />
            <Text style={styles.openLogText}>Log Past</Text>
          </Pressable>
        </View>

        {showQuickLog ? (
          <View style={{ marginTop: 10, gap: 8 }}>
            <View style={styles.openMinsRow}>
              {OPEN_PRESET_MINUTES.map((mins) => {
                const active = openMinutes === mins;
                const activeColor = openKind === 'run' ? COLORS.accent : '#38BDF8';
                return (
                  <Pressable
                    key={mins}
                    onPress={() => {
                      setOpenMinutes(mins);
                      setOpenStatus(null);
                    }}
                    style={[
                      styles.openMinChip,
                      active && {
                        borderColor: activeColor,
                        backgroundColor: `${activeColor}22`,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.openMinText,
                        active && { color: activeColor },
                      ]}
                    >
                      {mins}m
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              onPress={() => void handleQuickLog()}
              disabled={loggingOpen}
              style={({ pressed }) => [
                styles.openLogBtn,
                pressed && { opacity: 0.8 },
              ]}
            >
              {loggingOpen ? (
                <ActivityIndicator size="small" color={COLORS.textPrimary} />
              ) : (
                <Ionicons
                  name="checkmark-circle"
                  size={16}
                  color={openKind === 'run' ? COLORS.accent : '#38BDF8'}
                />
              )}
              <Text style={styles.openLogText}>
                Save {openMinutes}m {openKind === 'run' ? 'Free Run' : 'Recovery Walk'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {openStatus ? (
          <Text style={styles.openStatusText}>{openStatus}</Text>
        ) : null}
      </View>

      {/* Progress Overview Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>9-Week Progress</Text>
          <Pressable onPress={onOpenPlan} hitSlop={8}>
            <Text style={styles.linkText}>View Schedule</Text>
          </Pressable>
        </View>

        <View style={styles.progressBarTrack}>
          <View style={[styles.progressBarFill, { width: `${completionPct}%` }]} />
        </View>

        <View style={styles.progressMetricsRow}>
          <View style={styles.metricItem}>
            <Text style={styles.metricNumber}>
              {completedCount}
              <Text style={styles.metricDenom}>/{totalWorkouts}</Text>
            </Text>
            <Text style={styles.metricLabel}>Workouts Done</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={styles.metricNumber}>{completionPct}%</Text>
            <Text style={styles.metricLabel}>Completed</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={styles.metricNumber}>{totalRunMinutes}m</Text>
            <Text style={styles.metricLabel}>Running Logged</Text>
          </View>
        </View>
      </View>

      {/* Completed Runs Breakdown */}
      {completedHistory.length > 0 ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Running Minutes by Workout</Text>
            <Text style={styles.loggedTotalTag}>{totalRunMinutes}m total</Text>
          </View>
          <View style={styles.historyList}>
            {completedHistory.slice(0, 8).map(({ workout, record }) => {
              const runSec =
                workout.runDurationSec * Math.max(1, record.timesCompleted);
              return (
                <Pressable
                  key={workout.id}
                  style={styles.historyRow}
                  onPress={() => onPreviewWorkout(workout)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.historyTitle}>
                      {workout.title}
                      {record.timesCompleted > 1
                        ? ` (${record.timesCompleted}×)`
                        : ''}
                    </Text>
                    <Text style={styles.historySub}>
                      {new Date(record.completedAt).toLocaleDateString()} ·{' '}
                      {formatDurationHuman(workout.totalDurationSec)} session
                    </Text>
                  </View>
                  <View style={styles.historyRunBadge}>
                    <Text style={styles.historyRunBadgeText}>
                      {formatDurationHuman(runSec)} run
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Quick Audio & Cue Controls */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Coaching Cues</Text>
        <Text style={styles.cardHint}>
          Plays over music or podcasts — even with your phone on silent.
        </Text>
        <View style={styles.cueChipsRow}>
          <Pressable
            style={[styles.cueChip, settings.voiceEnabled && styles.cueChipActive]}
            onPress={() => onUpdateSettings({ voiceEnabled: !settings.voiceEnabled })}
          >
            <Ionicons
              name={settings.voiceEnabled ? 'volume-high' : 'volume-mute'}
              size={16}
              color={settings.voiceEnabled ? COLORS.accent : COLORS.textMuted}
            />
            <Text
              style={[
                styles.cueChipText,
                settings.voiceEnabled && styles.cueChipTextActive,
              ]}
            >
              Voice
            </Text>
          </Pressable>

          <Pressable
            style={[styles.cueChip, settings.chimesEnabled && styles.cueChipActive]}
            onPress={() => onUpdateSettings({ chimesEnabled: !settings.chimesEnabled })}
          >
            <Ionicons
              name={settings.chimesEnabled ? 'notifications' : 'notifications-off'}
              size={16}
              color={settings.chimesEnabled ? COLORS.accent : COLORS.textMuted}
            />
            <Text
              style={[
                styles.cueChipText,
                settings.chimesEnabled && styles.cueChipTextActive,
              ]}
            >
              Chimes
            </Text>
          </Pressable>

          <Pressable
            style={[styles.cueChip, settings.hapticsEnabled && styles.cueChipActive]}
            onPress={() => onUpdateSettings({ hapticsEnabled: !settings.hapticsEnabled })}
          >
            <Ionicons
              name="phone-portrait-outline"
              size={16}
              color={settings.hapticsEnabled ? COLORS.accent : COLORS.textMuted}
            />
            <Text
              style={[
                styles.cueChipText,
                settings.hapticsEnabled && styles.cueChipTextActive,
              ]}
            >
              Haptics
            </Text>
          </Pressable>
        </View>
      </View>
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
    paddingBottom: 32,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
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
  weekChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  weekChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  heroCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  nextBadge: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  nextBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: COLORS.accent,
  },
  milestoneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.warningSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  milestoneText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.warning,
  },
  heroTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  heroSubtitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.accent,
    marginTop: 4,
  },
  heroSummary: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    marginTop: 8,
  },
  stripBlock: {
    marginTop: 18,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 16,
    paddingVertical: 14,
    marginTop: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  statLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  primaryBtn: {
    marginTop: 18,
    backgroundColor: COLORS.accent,
    borderRadius: 16,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  primaryBtnText: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.white,
  },
  secondaryBtn: {
    marginTop: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  secondaryBtnPressed: {
    opacity: 0.7,
  },
  secondaryBtnText: {
    fontSize: 14,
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
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  cardHint: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 4,
    marginBottom: 14,
    lineHeight: 18,
  },
  linkText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.accent,
  },
  progressBarTrack: {
    height: 10,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: COLORS.success,
  },
  progressMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  metricItem: {
    flex: 1,
  },
  metricNumber: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  metricDenom: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  metricLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  cueChipsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cueChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cueChipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  cueChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  cueChipTextActive: {
    color: COLORS.textPrimary,
  },
  loggedTotalTag: {
    fontSize: 13,
    fontWeight: '800',
    color: PHASE_STYLES.run.color,
  },
  historyList: {
    gap: 10,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceElevated,
    gap: 10,
  },
  historyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  historySub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  historyRunBadge: {
    backgroundColor: PHASE_STYLES.run.softBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  historyRunBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: PHASE_STYLES.run.color,
  },
  openSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  openKindRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  openKindBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  openKindText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  openMinsRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 10,
  },
  openMinChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  openMinText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  openActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  openStartBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
  },
  openStartText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#06121A',
  },
  openLogBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  openLogText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  openStatusText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accent,
    marginTop: 8,
    textAlign: 'center',
  },
});
