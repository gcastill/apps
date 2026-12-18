import { Ionicons } from '@expo/vector-icons';
import { formatDurationHuman } from '@running/workout-core';
import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TreadIntervalStrip } from '../components/TreadIntervalStrip';
import {
  estimateWorkoutDistanceMiles,
  FOCUS_META,
  getHighIntensitySeconds,
  getPeakIncline,
  resolveIntervalTarget,
  type CompletedTreadSession,
  type PaceProfile,
  type TreadWorkout,
} from '../data/types';
import { COLORS, ZONE_STYLES } from '../theme';

interface WorkoutPreviewModalProps {
  workout: TreadWorkout | null;
  profile: PaceProfile;
  history: CompletedTreadSession[];
  onClose: () => void;
  onStart: (workout: TreadWorkout) => void;
}

export const WorkoutPreviewModal: React.FC<WorkoutPreviewModalProps> = ({
  workout,
  profile,
  history,
  onClose,
  onStart,
}) => {
  const insets = useSafeAreaInsets();
  if (!workout) return null;

  const focusMeta = FOCUS_META[workout.focus];
  const estMiles = estimateWorkoutDistanceMiles(workout, profile);
  const highIntensitySec = getHighIntensitySeconds(workout);
  const peakInc = getPeakIncline(workout, profile);

  const matchingSessions = history.filter((s) => s.workoutId === workout.id);
  const bestDistance = matchingSessions.reduce(
    (best, s) => Math.max(best, s.distanceMiles ?? 0),
    0
  );

  return (
    <Modal
      visible={Boolean(workout)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.container,
          { paddingBottom: Math.max(20, insets.bottom + 12) },
        ]}
      >
        {/* Header */}
        <View style={styles.topBar}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: focusMeta.color }]}>
              {focusMeta.label.toUpperCase()} TEMPLATE
            </Text>
            <Text style={styles.title} numberOfLines={2}>
              {workout.title}
            </Text>
          </View>
          <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={8}>
            <Ionicons name="close" size={22} color={COLORS.textPrimary} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.subtitle}>{workout.subtitle}</Text>
          <Text style={styles.summary}>{workout.summary}</Text>

          {bestDistance > 0 ? (
            <View style={styles.prBanner}>
              <Ionicons name="trophy" size={16} color={COLORS.warning} />
              <Text style={styles.prBannerText}>
                Personal Best: {bestDistance.toFixed(2)} mi ({matchingSessions.length}{' '}
                attempt{matchingSessions.length === 1 ? '' : 's'})
              </Text>
            </View>
          ) : null}

          {/* Stats row */}
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>
                {formatDurationHuman(workout.totalDurationSec)}
              </Text>
              <Text style={styles.statLabel}>Total</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statValue, { color: COLORS.accent }]}>
                {formatDurationHuman(highIntensitySec)}
              </Text>
              <Text style={styles.statLabel}>Push + AO</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>~{estMiles.toFixed(1)} mi</Text>
              <Text style={styles.statLabel}>Est. Dist</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statValue, { color: COLORS.warning }]}>
                {peakInc}%
              </Text>
              <Text style={styles.statLabel}>Peak Inc</Text>
            </View>
          </View>

          <View style={styles.stripWrap}>
            <TreadIntervalStrip
              intervals={workout.intervals}
              totalDurationSec={workout.totalDurationSec}
              height={12}
            />
          </View>

          <Text style={styles.sectionHeading}>
            Interval Breakdown ({workout.intervals.length})
          </Text>
          <View style={styles.intervalsCard}>
            {workout.intervals.map((seg, idx) => {
              const zone = ZONE_STYLES[seg.zone];
              const target = resolveIntervalTarget(seg, profile);
              const prevBlock =
                idx > 0 ? workout.intervals[idx - 1].blockName : undefined;
              const showBlockHeader =
                seg.blockName && seg.blockName !== prevBlock;

              return (
                <React.Fragment key={seg.id}>
                  {showBlockHeader ? (
                    <View style={styles.blockHeaderRow}>
                      <Text style={styles.blockHeaderText}>
                        {seg.blockName?.toUpperCase()}
                      </Text>
                    </View>
                  ) : null}
                  <View
                    style={[
                      styles.intervalRow,
                      idx < workout.intervals.length - 1 &&
                        styles.intervalRowBorder,
                    ]}
                  >
                    <View style={styles.intervalLeft}>
                      <Text style={styles.intervalIndex}>{idx + 1}</Text>
                      <View
                        style={[
                          styles.intervalDot,
                          { backgroundColor: zone.color },
                        ]}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.intervalName}>{seg.label}</Text>
                        <Text style={styles.intervalTarget}>
                          {target.speedLabel} · {target.inclineLabel} incline
                        </Text>
                      </View>
                    </View>
                    <View
                      style={[
                        styles.durationPill,
                        { backgroundColor: zone.softBg },
                      ]}
                    >
                      <Text
                        style={[styles.durationPillText, { color: zone.color }]}
                      >
                        {formatDurationHuman(seg.durationSec)}
                      </Text>
                    </View>
                  </View>
                </React.Fragment>
              );
            })}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            style={({ pressed }) => [
              styles.startBtn,
              pressed && { opacity: 0.88 },
            ]}
            onPress={() => onStart(workout)}
          >
            <Ionicons name="play" size={19} color={COLORS.white} />
            <Text style={styles.startBtnText}>Start Treadmill Workout</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: 20,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 12,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  title: {
    fontSize: 23,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 24,
  },
  subtitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.accent,
  },
  summary: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    marginTop: 6,
  },
  prBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    backgroundColor: COLORS.warningSoft,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  prBannerText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.warning,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statValue: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  statLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  stripWrap: {
    marginTop: 14,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 20,
    marginBottom: 10,
  },
  intervalsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  blockHeaderRow: {
    backgroundColor: COLORS.surfaceElevated,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  blockHeaderText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: COLORS.textSecondary,
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  intervalRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  intervalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  intervalIndex: {
    width: 22,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
    fontVariant: ['tabular-nums'],
  },
  intervalDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  intervalName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  intervalTarget: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
    fontWeight: '600',
  },
  durationPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  durationPillText: {
    fontSize: 13,
    fontWeight: '800',
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 16,
    backgroundColor: COLORS.accent,
  },
  startBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.white,
  },
});
