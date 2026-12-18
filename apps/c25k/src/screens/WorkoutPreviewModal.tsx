import { Ionicons } from '@expo/vector-icons';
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
import { IntervalStrip } from '../components/IntervalStrip';
import {
  formatDurationHuman,
  type WorkoutDay,
} from '../data/c25kPlan';
import { COLORS, PHASE_STYLES } from '../theme';

interface WorkoutPreviewModalProps {
  workout: WorkoutDay | null;
  isCompleted: boolean;
  onClose: () => void;
  onStart: (workout: WorkoutDay) => void;
  onToggleComplete: (workoutId: string) => void;
}

export const WorkoutPreviewModal: React.FC<WorkoutPreviewModalProps> = ({
  workout,
  isCompleted,
  onClose,
  onStart,
  onToggleComplete,
}) => {
  const insets = useSafeAreaInsets();

  if (!workout) return null;

  return (
    <Modal
      visible={Boolean(workout)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.container, { paddingBottom: Math.max(20, insets.bottom + 12) }]}>
        {/* Top Handle & Header */}
        <View style={styles.topBar}>
          <View>
            <Text style={styles.eyebrow}>WORKOUT PREVIEW</Text>
            <Text style={styles.title}>{workout.title}</Text>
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

          {/* Stats row */}
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>
                {formatDurationHuman(workout.totalDurationSec)}
              </Text>
              <Text style={styles.statLabel}>Total Time</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statValue, { color: PHASE_STYLES.run.color }]}>
                {formatDurationHuman(workout.runDurationSec)}
              </Text>
              <Text style={styles.statLabel}>Running</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{workout.intervals.length}</Text>
              <Text style={styles.statLabel}>Intervals</Text>
            </View>
          </View>

          {/* Proportional strip */}
          <View style={styles.stripWrap}>
            <IntervalStrip
              intervals={workout.intervals}
              totalDurationSec={workout.totalDurationSec}
              height={12}
            />
          </View>

          {/* Full interval breakdown */}
          <Text style={styles.sectionHeading}>Interval Breakdown</Text>
          <View style={styles.intervalsCard}>
            {workout.intervals.map((seg, idx) => {
              const phase = PHASE_STYLES[seg.type];
              return (
                <View
                  key={seg.id}
                  style={[
                    styles.intervalRow,
                    idx < workout.intervals.length - 1 && styles.intervalRowBorder,
                  ]}
                >
                  <View style={styles.intervalLeft}>
                    <Text style={styles.intervalIndex}>{idx + 1}</Text>
                    <View
                      style={[styles.intervalDot, { backgroundColor: phase.color }]}
                    />
                    <Text style={styles.intervalName}>{seg.label}</Text>
                  </View>
                  <View style={[styles.durationPill, { backgroundColor: phase.softBg }]}>
                    <Text style={[styles.durationPillText, { color: phase.color }]}>
                      {formatDurationHuman(seg.durationSec)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>

        {/* Bottom Actions */}
        <View style={styles.footer}>
          <Pressable
            style={[
              styles.markBtn,
              isCompleted && styles.markBtnCompleted,
            ]}
            onPress={() => onToggleComplete(workout.id)}
          >
            <Ionicons
              name={isCompleted ? 'checkmark-circle' : 'checkmark-circle-outline'}
              size={20}
              color={isCompleted ? COLORS.success : COLORS.textSecondary}
            />
            <Text
              style={[
                styles.markBtnText,
                isCompleted && styles.markBtnTextCompleted,
              ]}
            >
              {isCompleted ? 'Completed' : 'Mark Done'}
            </Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.startBtn, pressed && { opacity: 0.88 }]}
            onPress={() => onStart(workout)}
          >
            <Ionicons name="play" size={18} color={COLORS.white} />
            <Text style={styles.startBtnText}>Start Workout</Text>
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
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.accent,
  },
  title: {
    fontSize: 24,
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
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.accent,
  },
  summary: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    marginTop: 6,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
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
  stripWrap: {
    marginTop: 16,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 22,
    marginBottom: 10,
  },
  intervalsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  intervalRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  intervalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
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
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  markBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  markBtnCompleted: {
    backgroundColor: COLORS.successSoft,
    borderColor: COLORS.success,
  },
  markBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  markBtnTextCompleted: {
    color: COLORS.success,
  },
  startBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 16,
    backgroundColor: COLORS.accent,
  },
  startBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.white,
  },
});
