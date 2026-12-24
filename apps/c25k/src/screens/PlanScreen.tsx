import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { IntervalStrip } from '../components/IntervalStrip';
import {
  C25K_PLAN,
  formatDurationHuman,
  type WorkoutDay,
} from '../data/c25kPlan';
import type { CompletedWorkoutsMap } from '../storage/progressStorage';
import { COLORS, PHASE_STYLES } from '../theme';

interface PlanScreenProps {
  nextWorkoutId: string;
  completedMap: CompletedWorkoutsMap;
  isWeekUnlocked: (week: number) => boolean;
  onRequestUnlock: (week: number) => void;
  onSelectWorkout: (workout: WorkoutDay) => void;
  onToggleComplete: (workoutId: string) => void;
}

export const PlanScreen: React.FC<PlanScreenProps> = ({
  nextWorkoutId,
  completedMap,
  isWeekUnlocked,
  onRequestUnlock,
  onSelectWorkout,
  onToggleComplete,
}) => {
  const [selectedWeek, setSelectedWeek] = useState<number | 'all'>('all');

  const visibleWeeks =
    selectedWeek === 'all'
      ? C25K_PLAN
      : C25K_PLAN.filter((w) => w.week === selectedWeek);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>9-Week Plan</Text>
        <Text style={styles.subtitle}>27 structured runs from couch to 30 minutes</Text>
      </View>

      {/* Week Filter Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
        style={styles.filterScroll}
      >
        <Pressable
          style={[
            styles.filterPill,
            selectedWeek === 'all' && styles.filterPillActive,
          ]}
          onPress={() => setSelectedWeek('all')}
        >
          <Text
            style={[
              styles.filterPillText,
              selectedWeek === 'all' && styles.filterPillTextActive,
            ]}
          >
            All
          </Text>
        </Pressable>

        {C25K_PLAN.map((week) => {
          const weekDone = week.days.every((d) => Boolean(completedMap[d.id]));
          const isSelected = selectedWeek === week.week;
          return (
            <Pressable
              key={week.week}
              style={[
                styles.filterPill,
                isSelected && styles.filterPillActive,
                !isSelected && weekDone && styles.filterPillDone,
              ]}
              onPress={() => setSelectedWeek(week.week)}
            >
              <Text
                style={[
                  styles.filterPillText,
                  isSelected && styles.filterPillTextActive,
                  !isSelected && weekDone && styles.filterPillTextDone,
                ]}
              >
                W{week.week}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Weeks List */}
      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {visibleWeeks.map((weekPlan) => {
          const unlocked = isWeekUnlocked(weekPlan.week);
          const doneInWeek = weekPlan.days.filter((d) =>
            Boolean(completedMap[d.id])
          ).length;
          const weekRunSec = weekPlan.days.reduce(
            (acc, d) => acc + d.runDurationSec,
            0
          );

          return (
            <View key={weekPlan.week} style={styles.weekSection}>
              <View style={styles.weekHeader}>
                <View style={styles.weekHeaderLeft}>
                  <Text style={styles.weekNumber}>
                    WEEK {weekPlan.week} · {formatDurationHuman(weekRunSec)} RUNNING
                  </Text>
                  <Text style={styles.weekHeadline}>{weekPlan.headline}</Text>
                </View>
                {!unlocked ? (
                  <Pressable
                    onPress={() => onRequestUnlock(weekPlan.week)}
                    style={styles.lockedWeekPill}
                  >
                    <Ionicons name="lock-closed" size={12} color={COLORS.accent} />
                    <Text style={styles.lockedWeekText}>Unlock</Text>
                  </Pressable>
                ) : (
                  <View
                    style={[
                      styles.weekProgressPill,
                      doneInWeek === 3 && styles.weekProgressPillDone,
                    ]}
                  >
                    <Text
                      style={[
                        styles.weekProgressText,
                        doneInWeek === 3 && styles.weekProgressTextDone,
                      ]}
                    >
                      {doneInWeek}/3
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.weekDesc}>{weekPlan.description}</Text>

              <View style={styles.daysStack}>
                {weekPlan.days.map((day) => {
                  const record = completedMap[day.id];
                  const isDone = Boolean(record);
                  const isNext = day.id === nextWorkoutId;
                  const loggedRunSec = record
                    ? day.runDurationSec * Math.max(1, record.timesCompleted)
                    : day.runDurationSec;

                  return (
                    <Pressable
                      key={day.id}
                      style={({ pressed }) => [
                        styles.dayCard,
                        isNext && styles.dayCardNext,
                        !unlocked && styles.dayCardLocked,
                        pressed && styles.dayCardPressed,
                      ]}
                      onPress={() =>
                        unlocked ? onSelectWorkout(day) : onRequestUnlock(weekPlan.week)
                      }
                    >
                      <View style={styles.dayTopRow}>
                        <View style={styles.dayTitleGroup}>
                          <Text style={styles.dayTitle}>Day {day.day}</Text>
                          {isNext ? (
                            <View style={styles.nextPill}>
                              <Text style={styles.nextPillText}>NEXT</Text>
                            </View>
                          ) : null}
                          {day.milestone ? (
                            <View style={styles.milestonePill}>
                              <Ionicons name="star" size={10} color={COLORS.warning} />
                              <Text style={styles.milestonePillText}>{day.milestone}</Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.dayRightGroup}>
                          <View style={styles.runTimePill}>
                            <Text style={styles.runTimePillText}>
                              {formatDurationHuman(day.runDurationSec)} run
                            </Text>
                          </View>
                          <Text style={styles.dayDuration}>
                            {formatDurationHuman(day.totalDurationSec)}
                          </Text>
                          <Pressable
                            hitSlop={10}
                            onPress={(e) => {
                              e.stopPropagation();
                              onToggleComplete(day.id);
                            }}
                            style={[
                              styles.checkBtn,
                              isDone && styles.checkBtnDone,
                            ]}
                          >
                            <Ionicons
                              name={isDone ? 'checkmark' : 'ellipse-outline'}
                              size={16}
                              color={isDone ? COLORS.white : COLORS.textMuted}
                            />
                          </Pressable>
                        </View>
                      </View>

                      <Text style={styles.daySubtitle}>{day.subtitle}</Text>

                      {record ? (
                        <Text style={styles.completedMeta}>
                          Logged {formatDurationHuman(loggedRunSec)} running
                          {record.timesCompleted > 1
                            ? ` (${record.timesCompleted}×)`
                            : ''}{' '}
                          · {new Date(record.completedAt).toLocaleDateString()}
                        </Text>
                      ) : null}

                      <View style={styles.dayStripWrap}>
                        <IntervalStrip
                          intervals={day.intervals}
                          totalDurationSec={day.totalDurationSec}
                          height={6}
                        />
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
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
  filterScroll: {
    maxHeight: 46,
    marginBottom: 8,
  },
  filterRow: {
    paddingHorizontal: 20,
    gap: 8,
    alignItems: 'center',
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterPillActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  filterPillDone: {
    backgroundColor: COLORS.successSoft,
    borderColor: COLORS.success,
  },
  filterPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  filterPillTextActive: {
    color: COLORS.white,
  },
  filterPillTextDone: {
    color: COLORS.success,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 36,
    gap: 24,
  },
  weekSection: {
    gap: 10,
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekHeaderLeft: {
    flex: 1,
  },
  weekNumber: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.accent,
  },
  weekHeadline: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  weekDesc: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  weekProgressPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  weekProgressPillDone: {
    backgroundColor: COLORS.successSoft,
    borderColor: COLORS.success,
  },
  dayCardLocked: {
    opacity: 0.72,
  },
  lockedWeekPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 90, 54, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 90, 54, 0.35)',
  },
  lockedWeekText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.accent,
  },
  weekProgressText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textSecondary,
  },
  weekProgressTextDone: {
    color: COLORS.success,
  },
  daysStack: {
    gap: 10,
    marginTop: 2,
  },
  dayCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dayCardNext: {
    borderColor: COLORS.accent,
  },
  dayCardPressed: {
    opacity: 0.85,
  },
  dayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  dayTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  nextPill: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  nextPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: COLORS.accent,
  },
  milestonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.warningSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  milestonePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.warning,
  },
  dayRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  runTimePill: {
    backgroundColor: PHASE_STYLES.run.softBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  runTimePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: PHASE_STYLES.run.color,
  },
  dayDuration: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  completedMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.success,
    marginTop: 4,
  },
  checkBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  checkBtnDone: {
    backgroundColor: COLORS.success,
    borderColor: COLORS.success,
  },
  daySubtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 4,
    fontWeight: '600',
  },
  dayStripWrap: {
    marginTop: 10,
  },
});
