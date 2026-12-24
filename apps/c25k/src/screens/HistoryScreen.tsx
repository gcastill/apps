import { Ionicons } from '@expo/vector-icons';
import {
  AllAppsHistoryCard,
  fetchCloudWorkouts,
  WeightWorkoutChartCard,
  WorkoutDetailModal,
  type CloudWorkoutItem,
  type UnifiedStreakSummary,
} from '@running/workout-core';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ALL_WORKOUTS, type WorkoutDay } from '../data/c25kPlan';
import type { CompletedWorkoutsMap } from '../storage/progressStorage';
import { COLORS } from '../theme';

interface HistoryScreenProps {
  completedMap: CompletedWorkoutsMap;
  unifiedStreak: UnifiedStreakSummary | null;
  onSelectWorkout: (workout: WorkoutDay) => void;
  onRemoveCompletedWorkout?: (workoutId: string) => void;
}

function formatDurationMin(sec: number): string {
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatCompletedDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  completedMap,
  unifiedStreak,
  onSelectWorkout,
  onRemoveCompletedWorkout,
}) => {
  const [cloudRuns, setCloudRuns] = useState<CloudWorkoutItem[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<{
    workout: WorkoutDay;
    cloudItem: CloudWorkoutItem;
  } | null>(null);

  useEffect(() => {
    void fetchCloudWorkouts(60)
      .then((res) =>
        setCloudRuns((res.workouts || []).filter((w) => w.app_id === 'c25k'))
      )
      .catch(() => {});
  }, [completedMap]);
  const completedRuns = ALL_WORKOUTS.filter((w) => Boolean(completedMap[w.id]))
    .map((w) => ({
      workout: w,
      record: completedMap[w.id],
    }))
    .sort((a, b) =>
      a.record.completedAt < b.record.completedAt ? 1 : -1
    );

  const totalRunSec = completedRuns.reduce(
    (sum, item) =>
      sum + item.workout.runDurationSec * Math.max(1, item.record.timesCompleted || 1),
    0
  );
  const totalSessions = completedRuns.reduce(
    (sum, item) => sum + Math.max(1, item.record.timesCompleted || 1),
    0
  );

  const currentStreakDays = unifiedStreak?.currentStreakDays ?? 0;
  const bestStreakDays = unifiedStreak?.longestStreakDays ?? 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Text style={styles.title}>History</Text>
        <Text style={styles.subtitle}>Streaks, completed runs, and minutes running</Text>
      </View>

      <View style={styles.metricsGrid}>
        <View style={styles.metricCard}>
          <Text style={[styles.metricNum, { color: COLORS.accent }]}>
            {currentStreakDays}d
          </Text>
          <Text style={styles.metricLbl}>All-App Streak</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricNum}>{bestStreakDays}d</Text>
          <Text style={styles.metricLbl}>Best Streak</Text>
        </View>
      </View>

      <View style={styles.metricsGrid}>
        <View style={styles.metricCard}>
          <Text style={styles.metricNum}>
            {completedRuns.length} / {ALL_WORKOUTS.length}
          </Text>
          <Text style={styles.metricLbl}>Plan Days Done</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricNum}>
            {totalRunSec > 0 ? formatDurationMin(totalRunSec) : '0m'}
          </Text>
          <Text style={styles.metricLbl}>
            Minutes Running ({totalSessions} {totalSessions === 1 ? 'run' : 'runs'})
          </Text>
        </View>
      </View>

      <WeightWorkoutChartCard accentColor={COLORS.accent} appId="c25k" />

      <AllAppsHistoryCard accentColor={COLORS.accent} />

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Completed Runs</Text>
        {completedRuns.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Ionicons name="footsteps-outline" size={28} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>
              No runs logged yet. Finish Week 1 Day 1 to start your streak!
            </Text>
          </View>
        ) : (
          <View style={styles.logList}>
            {completedRuns.map(({ workout, record }) => {
              const matchedCloud = cloudRuns.find(
                (c) => c.workout_key === workout.id
              );
              const cloudItem: CloudWorkoutItem = matchedCloud ?? {
                id: workout.id,
                app_id: 'c25k',
                workout_key: workout.id,
                workout_title: workout.title,
                completed_at: record.completedAt,
                local_date: record.completedAt.slice(0, 10),
                duration_sec: workout.totalDurationSec,
                running_sec: workout.runDurationSec,
                reps: null,
                distance_miles: null,
                metadata: null,
              };
              const hasGarmin = Boolean(
                cloudItem.metadata &&
                  typeof cloudItem.metadata === 'object' &&
                  (cloudItem.metadata as Record<string, unknown>).garmin
              );
              return (
                <Pressable
                  key={workout.id}
                  style={({ pressed }) => [
                    styles.logRow,
                    pressed && { opacity: 0.75 },
                  ]}
                  onPress={() => setSelectedDetail({ workout, cloudItem })}
                >
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>
                      W{workout.week}D{workout.day}
                    </Text>
                  </View>
                  <View style={styles.logInfo}>
                    <Text style={styles.logTitle} numberOfLines={1}>
                      {workout.title}
                    </Text>
                    <Text style={styles.logMeta}>
                      {formatCompletedDate(record.completedAt)} ·{' '}
                      {formatDurationMin(workout.runDurationSec)} running
                      {cloudItem.distance_miles
                        ? ` · ${cloudItem.distance_miles.toFixed(2)} mi`
                        : ''}
                      {hasGarmin ? ' · Garmin' : ''}
                      {record.timesCompleted > 1
                        ? ` · ${record.timesCompleted}×`
                        : ''}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={COLORS.textMuted}
                  />
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      <WorkoutDetailModal
        workout={selectedDetail?.cloudItem ?? null}
        visible={selectedDetail !== null}
        accentColor={COLORS.accent}
        onClose={() => setSelectedDetail(null)}
        actionLabel="Open Workout to Run Again"
        onActionPress={
          selectedDetail
            ? () => onSelectWorkout(selectedDetail.workout)
            : undefined
        }
        onWorkoutUpdated={(updated) => {
          setCloudRuns((prev) =>
            prev.map((c) => (c.id === updated.id ? updated : c))
          );
          setSelectedDetail((prev) =>
            prev ? { ...prev, cloudItem: updated } : null
          );
        }}
        onWorkoutDeleted={(deletedId) => {
          const targetWorkoutId = selectedDetail?.workout.id;
          setCloudRuns((prev) => {
            const next = prev.filter((c) => c.id !== deletedId);
            if (
              targetWorkoutId &&
              !next.some((c) => c.workout_key === targetWorkoutId)
            ) {
              onRemoveCompletedWorkout?.(targetWorkoutId);
            }
            return next;
          });
          setSelectedDetail(null);
        }}
      />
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
    paddingBottom: 36,
    gap: 14,
  },
  header: {
    marginBottom: 2,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  metricCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  metricNum: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  metricLbl: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 4,
    fontWeight: '600',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 12,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  logList: {
    gap: 10,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  badge: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.accent,
  },
  logInfo: {
    flex: 1,
    minWidth: 0,
  },
  logTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  logMeta: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
});
