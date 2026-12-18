import { Ionicons } from '@expo/vector-icons';
import { formatDurationHuman } from '@running/workout-core';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TreadIntervalStrip } from '../components/TreadIntervalStrip';
import { CURATED_WORKOUTS } from '../data/templates';
import {
  estimateWorkoutDistanceMiles,
  FOCUS_META,
  getPeakIncline,
  type CompletedTreadSession,
  type PaceProfile,
  type TreadWorkout,
  type WorkoutFocus,
} from '../data/types';
import { COLORS } from '../theme';

interface LibraryScreenProps {
  profile: PaceProfile;
  customWorkouts: TreadWorkout[];
  history: CompletedTreadSession[];
  onSelectWorkout: (workout: TreadWorkout) => void;
  onDeleteCustomWorkout: (id: string) => void;
  onOpenBuilder: () => void;
}

type FocusFilter = 'all' | 'saved' | WorkoutFocus;

const FILTER_PILLS: Array<{ key: FocusFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'saved', label: 'My Workouts' },
  { key: 'signature', label: 'Signature' },
  { key: 'endurance', label: 'Endurance' },
  { key: 'strength', label: 'Strength' },
  { key: 'power', label: 'Power' },
  { key: 'esp', label: 'ESP' },
];

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  profile,
  customWorkouts,
  history,
  onSelectWorkout,
  onDeleteCustomWorkout,
  onOpenBuilder,
}) => {
  const [filter, setFilter] = useState<FocusFilter>('all');

  const allWorkouts = useMemo(
    () => [...customWorkouts, ...CURATED_WORKOUTS],
    [customWorkouts]
  );

  const visibleWorkouts = useMemo(() => {
    if (filter === 'all') return allWorkouts;
    if (filter === 'saved') return customWorkouts;
    return allWorkouts.filter((w) => w.focus === filter);
  }, [allWorkouts, customWorkouts, filter]);

  const bestDistanceByWorkout = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of history) {
      if (typeof s.distanceMiles === 'number') {
        map[s.workoutId] = Math.max(map[s.workoutId] ?? 0, s.distanceMiles);
      }
    }
    return map;
  }, [history]);

  const confirmDelete = (workout: TreadWorkout) => {
    Alert.alert(
      'Delete Saved Workout?',
      `Remove "${workout.title}" from your library?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => onDeleteCustomWorkout(workout.id),
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Workouts</Text>
          <Text style={styles.subtitle}>
            Curated 3G, 2G, Tread 50, Benchmarks &amp; custom sessions
          </Text>
        </View>
      </View>

      {/* Filter Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filterRow}
      >
        {FILTER_PILLS.map((pill) => {
          const active = filter === pill.key;
          const count =
            pill.key === 'saved' && customWorkouts.length > 0
              ? ` (${customWorkouts.length})`
              : '';
          return (
            <Pressable
              key={pill.key}
              style={[styles.filterPill, active && styles.filterPillActive]}
              onPress={() => setFilter(pill.key)}
            >
              <Text
                style={[
                  styles.filterPillText,
                  active && styles.filterPillTextActive,
                ]}
              >
                {pill.label}
                {count}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {visibleWorkouts.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="construct-outline" size={32} color={COLORS.textMuted} />
            <Text style={styles.emptyTitle}>No saved workouts yet</Text>
            <Text style={styles.emptySub}>
              Save a Daily Shuffle mix or build your own custom interval session.
            </Text>
            <Pressable style={styles.emptyBtn} onPress={onOpenBuilder}>
              <Ionicons name="add" size={18} color={COLORS.white} />
              <Text style={styles.emptyBtnText}>Build Custom Workout</Text>
            </Pressable>
          </View>
        ) : (
          visibleWorkouts.map((workout) => {
            const focusMeta = FOCUS_META[workout.focus];
            const estMiles = estimateWorkoutDistanceMiles(workout, profile);
            const peakInc = getPeakIncline(workout, profile);
            const bestDist = bestDistanceByWorkout[workout.id];

            return (
              <Pressable
                key={workout.id}
                style={({ pressed }) => [
                  styles.workoutCard,
                  pressed && { opacity: 0.88 },
                ]}
                onPress={() => onSelectWorkout(workout)}
              >
                <View style={styles.cardTopRow}>
                  <View style={styles.badgesRow}>
                    <View
                      style={[
                        styles.focusPill,
                        { backgroundColor: focusMeta.softBg },
                      ]}
                    >
                      <Text
                        style={[styles.focusPillText, { color: focusMeta.color }]}
                      >
                        {focusMeta.label.toUpperCase()}
                      </Text>
                    </View>
                    {workout.badge ? (
                      <View style={styles.metaPill}>
                        <Text style={styles.metaPillText}>{workout.badge}</Text>
                      </View>
                    ) : null}
                    {bestDist ? (
                      <View style={styles.prPill}>
                        <Ionicons name="trophy" size={10} color={COLORS.warning} />
                        <Text style={styles.prPillText}>
                          {bestDist.toFixed(2)} mi
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.cardRight}>
                    <Text style={styles.durationText}>
                      {formatDurationHuman(workout.totalDurationSec)}
                    </Text>
                    {workout.isCustom ? (
                      <Pressable
                        hitSlop={10}
                        onPress={(e) => {
                          e.stopPropagation();
                          confirmDelete(workout);
                        }}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={16}
                          color={COLORS.textMuted}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                <Text style={styles.cardTitle}>{workout.title}</Text>
                <Text style={styles.cardSubtitle}>{workout.subtitle}</Text>

                <View style={styles.stripWrap}>
                  <TreadIntervalStrip
                    intervals={workout.intervals}
                    totalDurationSec={workout.totalDurationSec}
                    height={7}
                  />
                </View>

                <View style={styles.cardFooter}>
                  <Text style={styles.footerStat}>
                    ~{estMiles.toFixed(2)} mi est
                  </Text>
                  <Text style={styles.footerDot}>·</Text>
                  <Text style={styles.footerStat}>
                    {workout.intervals.length} intervals
                  </Text>
                  {peakInc > 1 ? (
                    <>
                      <Text style={styles.footerDot}>·</Text>
                      <Text style={styles.footerStat}>Peak {peakInc}%</Text>
                    </>
                  ) : null}
                </View>
              </Pressable>
            );
          })
        )}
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
  filterPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  filterPillTextActive: {
    color: COLORS.white,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 36,
    gap: 12,
  },
  workoutCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  focusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  focusPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  metaPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  metaPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  prPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: COLORS.warningSoft,
  },
  prPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.warning,
  },
  cardRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  durationText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  cardSubtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 3,
    fontWeight: '600',
  },
  stripWrap: {
    marginTop: 12,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  footerStat: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  footerDot: {
    color: COLORS.textMuted,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 12,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 10,
  },
  emptySub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  emptyBtn: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
  },
  emptyBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.white,
  },
});
