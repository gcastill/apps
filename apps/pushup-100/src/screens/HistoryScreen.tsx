import { Ionicons } from '@expo/vector-icons';
import {
  AllAppsHistoryCard,
  WeightWorkoutChartCard,
  type UnifiedStreakSummary,
} from '@running/workout-core';
import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  formatShortDate,
  getRecentDateKeys,
} from '../data/pushupPlan';
import {
  computeStreaks,
  getDayTotalReps,
  type DailyLogsMap,
} from '../storage/pushupStorage';
import { COLORS } from '../theme';

interface HistoryScreenProps {
  logs: DailyLogsMap;
  currentDailyGoal: number;
  unifiedStreak?: UnifiedStreakSummary | null;
  onEditEntry?: (dateKey: string, entryId: string, newReps: number) => void;
  onDeleteEntry?: (dateKey: string, entryId: string) => void;
  onDeleteDay?: (dateKey: string) => void;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  logs,
  currentDailyGoal,
  unifiedStreak,
  onEditEntry,
  onDeleteEntry,
  onDeleteDay,
}) => {
  const [expandedDateKey, setExpandedDateKey] = useState<string | null>(null);
  const [editModalState, setEditModalState] = useState<{
    dateKey: string;
    entryId: string;
    title: string;
    repsText: string;
  } | null>(null);

  const adjustModalReps = (delta: number) => {
    setEditModalState((prev) => {
      if (!prev) return null;
      const cur = parseInt(prev.repsText || '0', 10);
      const next = Math.max(1, Math.min(500, (Number.isFinite(cur) ? cur : 0) + delta));
      return { ...prev, repsText: String(next) };
    });
  };
  const stats = computeStreaks(logs);
  const currentStreakDays = unifiedStreak?.currentStreakDays ?? stats.currentStreak;
  const bestStreakDays = Math.max(
    unifiedStreak?.longestStreakDays ?? 0,
    stats.bestStreak
  );
  const last14 = getRecentDateKeys(14);

  const barData = last14.map((dateKey) => {
    const log = logs[dateKey];
    const reps = getDayTotalReps(log);
    const goal = log?.goalAtTime ?? currentDailyGoal;
    return {
      dateKey,
      reps,
      goal,
      hitGoal: reps >= goal && reps > 0,
      hit100: reps >= 100,
    };
  });

  const maxBarReps = Math.max(
    100,
    currentDailyGoal,
    ...barData.map((b) => b.reps)
  );

  const loggedDays = Object.values(logs)
    .filter((l) => getDayTotalReps(l) > 0)
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1));

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Text style={styles.title}>History</Text>
        <Text style={styles.subtitle}>Streaks, volume, and 100-rep days</Text>
      </View>

      {/* Top Metrics */}
      <View style={styles.metricsGrid}>
        <View style={styles.metricCard}>
          <Text style={styles.metricNum}>
            {stats.totalPushups.toLocaleString()}
          </Text>
          <Text style={styles.metricLbl}>Lifetime Reps</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={[styles.metricNum, { color: COLORS.gold }]}>
            {currentStreakDays}d
          </Text>
          <Text style={styles.metricLbl}>
            {unifiedStreak ? 'All-App Streak' : 'Current Streak'}
          </Text>
        </View>
      </View>

      <View style={styles.metricsGrid}>
        <View style={styles.metricCard}>
          <Text style={[styles.metricNum, { color: COLORS.accent }]}>
            {stats.daysAt100Plus}
          </Text>
          <Text style={styles.metricLbl}>100+ Rep Days</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricNum}>{bestStreakDays}d</Text>
          <Text style={styles.metricLbl}>Best Streak</Text>
        </View>
      </View>

      <WeightWorkoutChartCard accentColor={COLORS.accent} appId="pushup-100" />

      <AllAppsHistoryCard accentColor={COLORS.accent} />

      {/* 14-Day Bar Chart */}
      <View style={styles.card}>
        <View style={styles.chartHeader}>
          <Text style={styles.cardTitle}>Last 14 Days</Text>
          <Text style={styles.chartHint}>Target: {currentDailyGoal}/day</Text>
        </View>

        <View style={styles.chartArea}>
          {barData.map((bar) => {
            const pct = Math.max(
              bar.reps > 0 ? 8 : 3,
              Math.round((bar.reps / maxBarReps) * 100)
            );
            const color = bar.hit100
              ? COLORS.gold
              : bar.hitGoal
                ? COLORS.accent
                : bar.reps > 0
                  ? COLORS.rest
                  : COLORS.surfaceElevated;
            const dayNum = bar.dateKey.slice(-2);

            return (
              <View key={bar.dateKey} style={styles.barCol}>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { height: `${pct}%`, backgroundColor: color },
                    ]}
                  />
                </View>
                <Text style={styles.barLabel}>{dayNum}</Text>
              </View>
            );
          })}
        </View>

        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: COLORS.gold }]} />
            <Text style={styles.legendText}>100+ Club</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: COLORS.accent }]} />
            <Text style={styles.legendText}>Goal Hit</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: COLORS.rest }]} />
            <Text style={styles.legendText}>Partial</Text>
          </View>
        </View>
      </View>

      {/* Daily Log */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Daily Log</Text>
        {loggedDays.length === 0 ? (
          <Text style={styles.emptyText}>
            Log your first set on the Today tab to start tracking your road to 100/day.
          </Text>
        ) : (
          <View style={styles.logList}>
            {loggedDays.slice(0, 30).map((day) => {
              const total = getDayTotalReps(day);
              const hit100 = total >= 100;
              const hitGoal = total >= day.goalAtTime;
              const isExpanded = expandedDateKey === day.dateKey;
              return (
                <View key={day.dateKey} style={styles.logDayWrap}>
                  <Pressable
                    onPress={() => {
                      setExpandedDateKey(isExpanded ? null : day.dateKey);
                    }}
                    style={styles.logRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.logDate}>
                        {formatShortDate(day.dateKey)}
                      </Text>
                      <Text style={styles.logSets}>
                        {day.entries.length} set{day.entries.length === 1 ? '' : 's'} ·{' '}
                        {day.entries.map((e) => e.reps).join(' + ')}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.logBadge,
                        hit100
                          ? { backgroundColor: COLORS.goldSoft }
                          : hitGoal
                            ? { backgroundColor: COLORS.accentSoft }
                            : { backgroundColor: COLORS.surfaceSubtle },
                      ]}
                    >
                      {hit100 ? (
                        <Ionicons name="trophy" size={12} color={COLORS.gold} />
                      ) : null}
                      <Text
                        style={[
                          styles.logBadgeText,
                          hit100
                            ? { color: COLORS.gold }
                            : hitGoal
                              ? { color: COLORS.accent }
                              : { color: COLORS.textSecondary },
                        ]}
                      >
                        {total} / {day.goalAtTime}
                      </Text>
                    </View>
                    <Ionicons
                      name={isExpanded ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={COLORS.textMuted}
                    />
                  </Pressable>

                  {isExpanded ? (
                    <View style={styles.expandedDayBox}>
                      {day.entries.map((entry, idx) => (
                        <View key={entry.id} style={styles.expandedEntryRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.expandedEntryTitle}>
                              {entry.workoutTitle ?? `Set ${idx + 1}`}
                            </Text>
                            <Text style={styles.expandedEntryReps}>
                              {entry.reps} reps
                            </Text>
                          </View>
                          <View style={styles.expandedEntryActions}>
                            <Pressable
                              hitSlop={8}
                              onPress={() => {
                                setEditModalState({
                                  dateKey: day.dateKey,
                                  entryId: entry.id,
                                  title: entry.workoutTitle ?? `Set ${idx + 1}`,
                                  repsText: String(entry.reps),
                                });
                              }}
                              style={styles.iconActionBtn}
                            >
                              <Ionicons
                                name="create-outline"
                                size={15}
                                color={COLORS.textSecondary}
                              />
                            </Pressable>
                            <Pressable
                              hitSlop={8}
                              onPress={() => {
                                Alert.alert(
                                  'Delete Set?',
                                  `Remove this ${entry.reps}-rep set from ${formatShortDate(day.dateKey)}?`,
                                  [
                                    { text: 'Cancel', style: 'cancel' },
                                    {
                                      text: 'Delete',
                                      style: 'destructive',
                                      onPress: () =>
                                        onDeleteEntry?.(day.dateKey, entry.id),
                                    },
                                  ]
                                );
                              }}
                              style={styles.iconActionBtn}
                            >
                              <Ionicons
                                name="trash-outline"
                                size={15}
                                color="#FB7185"
                              />
                            </Pressable>
                          </View>
                        </View>
                      ))}
                      {onDeleteDay ? (
                        <Pressable
                          onPress={() => {
                            Alert.alert(
                              'Delete Day Log?',
                              `Remove all ${day.entries.length} set${day.entries.length === 1 ? '' : 's'} logged on ${formatShortDate(day.dateKey)}?`,
                              [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Delete Day',
                                  style: 'destructive',
                                  onPress: () => {
                                    onDeleteDay(day.dateKey);
                                    setExpandedDateKey(null);
                                  },
                                },
                              ]
                            );
                          }}
                          style={styles.deleteDayBtn}
                        >
                          <Ionicons name="trash-outline" size={14} color="#FB7185" />
                          <Text style={styles.deleteDayText}>Delete Entire Day</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </View>
      {/* Edit Set Modal (positioned above keyboard) */}
      <Modal
        visible={editModalState !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditModalState(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.editModalBackdrop}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setEditModalState(null)}
          />
          {editModalState ? (
            <View style={styles.editModalCard}>
              <Text style={styles.editModalTitle}>Edit Pushups</Text>
              <Text style={styles.editModalSub}>
                {formatShortDate(editModalState.dateKey)} · {editModalState.title}
              </Text>

              <View style={styles.modalStepperRow}>
                <Pressable
                  onPress={() => adjustModalReps(-5)}
                  style={styles.modalStepBtn}
                >
                  <Text style={styles.modalStepText}>-5</Text>
                </Pressable>
                <Pressable
                  onPress={() => adjustModalReps(-1)}
                  style={styles.modalStepBtn}
                >
                  <Text style={styles.modalStepText}>-1</Text>
                </Pressable>
                <TextInput
                  style={styles.modalRepsInput}
                  value={editModalState.repsText}
                  onChangeText={(v) =>
                    setEditModalState((prev) =>
                      prev ? { ...prev, repsText: v } : null
                    )
                  }
                  keyboardType="number-pad"
                  selectTextOnFocus
                  autoFocus
                />
                <Pressable
                  onPress={() => adjustModalReps(1)}
                  style={styles.modalStepBtn}
                >
                  <Text style={styles.modalStepText}>+1</Text>
                </Pressable>
                <Pressable
                  onPress={() => adjustModalReps(5)}
                  style={styles.modalStepBtn}
                >
                  <Text style={styles.modalStepText}>+5</Text>
                </Pressable>
              </View>

              <View style={styles.modalActionsRow}>
                <Pressable
                  onPress={() => setEditModalState(null)}
                  style={styles.modalCancelBtn}
                >
                  <Text style={styles.inlineCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const parsed = parseInt(editModalState.repsText, 10);
                    if (!Number.isNaN(parsed) && parsed > 0) {
                      onEditEntry?.(
                        editModalState.dateKey,
                        editModalState.entryId,
                        parsed
                      );
                    }
                    setEditModalState(null);
                  }}
                  style={styles.modalSaveBtn}
                >
                  <Text style={styles.inlineSaveText}>Save Reps</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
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
    paddingBottom: 38,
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
    gap: 10,
  },
  metricCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  metricNum: {
    fontSize: 28,
    fontWeight: '900',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  metricLbl: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  chartHint: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  chartArea: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 124,
    gap: 5,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
  },
  barTrack: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 6,
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: 6,
  },
  barLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginTop: 5,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 14,
    justifyContent: 'center',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 8,
    lineHeight: 19,
  },
  logList: {
    marginTop: 10,
    gap: 10,
  },
  logDayWrap: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceElevated,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 10,
  },
  expandedDayBox: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  expandedEntryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 4,
  },
  expandedEntryTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  expandedEntryReps: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  expandedEntryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconActionBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  inlineRepsInput: {
    width: 70,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  inlineSaveBtn: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  inlineSaveText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#06121A',
  },
  inlineCancelBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  inlineCancelText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  deleteDayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
    backgroundColor: 'rgba(251, 113, 133, 0.08)',
    marginTop: 2,
  },
  deleteDayText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FB7185',
  },
  editModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  editModalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 14,
  },
  editModalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  editModalSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: -10,
  },
  modalStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalStepBtn: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalStepText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  modalRepsInput: {
    flex: 1,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    borderRadius: 12,
    paddingVertical: 10,
    fontSize: 20,
    fontWeight: '900',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  modalSaveBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
  },
  logDate: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  logSets: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  logBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  logBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
