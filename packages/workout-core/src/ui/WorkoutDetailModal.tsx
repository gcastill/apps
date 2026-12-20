import { Ionicons } from '@expo/vector-icons';
import type { CloudWorkoutItem, GarminLinkedMetrics } from '@gcastill/app-core';
import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { COLORS } from './theme';

export interface WorkoutDetailModalProps {
  workout: CloudWorkoutItem | null;
  visible: boolean;
  accentColor?: string;
  onClose: () => void;
  onActionPress?: () => void;
  actionLabel?: string;
}

const APP_META: Record<
  string,
  { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  c25k: { label: 'Couch to 5K', color: '#10B981', icon: 'footsteps' },
  'pushup-100': { label: 'Pushup 100', color: '#F59E0B', icon: 'barbell' },
  'tread-studio': { label: 'Tread Studio', color: '#FB7185', icon: 'flame' },
  garmin: { label: 'Garmin', color: '#06B6D4', icon: 'watch' },
};

function extractGarmin(item: CloudWorkoutItem): GarminLinkedMetrics | null {
  const meta =
    item.metadata && typeof item.metadata === 'object'
      ? (item.metadata as Record<string, unknown>)
      : null;
  return meta?.garmin && typeof meta.garmin === 'object'
    ? (meta.garmin as GarminLinkedMetrics)
    : null;
}

function formatPace(secPerMile: number | null | undefined): string | null {
  if (!secPerMile || !Number.isFinite(secPerMile) || secPerMile <= 0) return null;
  const mins = Math.floor(secPerMile / 60);
  const secs = Math.round(secPerMile % 60);
  return `${mins}:${secs.toString().padStart(2, '0')} /mi`;
}

function formatDuration(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '—';
  const totalMin = Math.round(sec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatFullDate(localDate: string, completedAt: string): string {
  const src = localDate ? `${localDate}T12:00:00` : completedAt;
  const d = new Date(src);
  if (Number.isNaN(d.getTime())) return localDate || '';
  return d.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function formatTimeRange(startIso?: string, endIso?: string): string | null {
  if (!startIso || !endIso) return null;
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  const fmt = (d: Date) =>
    d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${fmt(s)} – ${fmt(e)}`;
}

function hrEffortLabel(avgHr: number): { label: string; color: string } {
  if (avgHr >= 165) return { label: 'Peak Effort', color: '#FB7185' };
  if (avgHr >= 145) return { label: 'Tempo / Vigorous', color: '#F59E0B' };
  if (avgHr >= 125) return { label: 'Aerobic Endurance', color: '#10B981' };
  return { label: 'Easy / Recovery', color: '#38BDF8' };
}

export const WorkoutDetailModal: React.FC<WorkoutDetailModalProps> = ({
  workout,
  visible,
  accentColor = COLORS.accent,
  onClose,
  onActionPress,
  actionLabel,
}) => {
  if (!workout) return null;

  const meta = APP_META[workout.app_id] ?? {
    label: workout.app_id,
    color: accentColor,
    icon: 'fitness' as const,
  };
  const garmin = extractGarmin(workout);
  const paceStr = formatPace(garmin?.paceSecPerMile);
  const timeRange = formatTimeRange(garmin?.startTime, garmin?.endTime);
  const distMiles = garmin?.distanceMiles ?? workout.distance_miles ?? null;
  const effort = garmin?.avgHr ? hrEffortLabel(garmin.avgHr) : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.headerRow}>
            <View style={[styles.appIcon, { backgroundColor: `${meta.color}22` }]}>
              <Ionicons name={meta.icon} size={22} color={meta.color} />
            </View>
            <View style={styles.headerInfo}>
              <View style={styles.titleRow}>
                <Text style={styles.title} numberOfLines={1}>
                  {workout.workout_title}
                </Text>
              </View>
              <Text style={styles.subText}>
                {meta.label} · {formatFullDate(workout.local_date, workout.completed_at)}
              </Text>
              {timeRange ? (
                <Text style={styles.timeRangeText}>{timeRange}</Text>
              ) : null}
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={COLORS.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            {/* App-specific highlight strip */}
            {workout.app_id === 'c25k' && workout.running_sec ? (
              <View style={[styles.highlightBanner, { borderColor: `${meta.color}44`, backgroundColor: `${meta.color}14` }]}>
                <Ionicons name="footsteps" size={18} color={meta.color} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.highlightNum, { color: meta.color }]}>
                    {formatDuration(workout.running_sec)} Running
                  </Text>
                  <Text style={styles.highlightSub}>
                    Active running intervals ({formatDuration(workout.duration_sec)} total plan)
                  </Text>
                </View>
              </View>
            ) : workout.reps && workout.reps > 0 ? (
              <View style={[styles.highlightBanner, { borderColor: `${meta.color}44`, backgroundColor: `${meta.color}14` }]}>
                <Ionicons name="barbell" size={18} color={meta.color} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.highlightNum, { color: meta.color }]}>
                    {workout.reps} Pushups Completed
                  </Text>
                  <Text style={styles.highlightSub}>Logged in Pushup 100</Text>
                </View>
              </View>
            ) : null}

            {/* Garmin Watch Performance Section */}
            {garmin ? (
              <View style={styles.garminSection}>
                <View style={styles.garminHeader}>
                  <View style={styles.garminBadge}>
                    <Ionicons name="watch" size={13} color="#06B6D4" />
                    <Text style={styles.garminBadgeText}>
                      Linked Garmin · {garmin.title}
                    </Text>
                  </View>
                  {effort ? (
                    <Text style={[styles.effortText, { color: effort.color }]}>
                      {effort.label}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.kpiGrid}>
                  <View style={styles.kpiCard}>
                    <View style={styles.kpiIconRow}>
                      <Ionicons name="navigate" size={14} color="#06B6D4" />
                      <Text style={styles.kpiLabel}>Distance</Text>
                    </View>
                    <Text style={styles.kpiValue}>
                      {distMiles !== null ? `${distMiles.toFixed(2)} mi` : '—'}
                    </Text>
                  </View>

                  <View style={styles.kpiCard}>
                    <View style={styles.kpiIconRow}>
                      <Ionicons name="speedometer" size={14} color="#10B981" />
                      <Text style={styles.kpiLabel}>Avg Pace</Text>
                    </View>
                    <Text style={styles.kpiValue}>{paceStr ?? '—'}</Text>
                  </View>

                  <View style={styles.kpiCard}>
                    <View style={styles.kpiIconRow}>
                      <Ionicons name="heart" size={14} color="#FB7185" />
                      <Text style={styles.kpiLabel}>Heart Rate</Text>
                    </View>
                    <Text style={styles.kpiValue}>
                      {garmin.avgHr ? `${garmin.avgHr} bpm` : '—'}
                    </Text>
                    {garmin.maxHr ? (
                      <Text style={styles.kpiSub}>Peak {garmin.maxHr} bpm</Text>
                    ) : null}
                  </View>

                  <View style={styles.kpiCard}>
                    <View style={styles.kpiIconRow}>
                      <Ionicons name="flame" size={14} color="#F59E0B" />
                      <Text style={styles.kpiLabel}>Calories</Text>
                    </View>
                    <Text style={styles.kpiValue}>
                      {garmin.calories ? `${garmin.calories} kcal` : '—'}
                    </Text>
                    {garmin.durationSec ? (
                      <Text style={styles.kpiSub}>
                        {formatDuration(garmin.durationSec)} recorded
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.noGarminBox}>
                <Ionicons name="watch-outline" size={20} color={COLORS.textMuted} />
                <Text style={styles.noGarminText}>
                  No Garmin watch session linked to this workout yet.
                </Text>
              </View>
            )}
          </ScrollView>

          {onActionPress && actionLabel ? (
            <Pressable
              onPress={() => {
                onClose();
                onActionPress();
              }}
              style={[styles.actionBtn, { backgroundColor: accentColor }]}
            >
              <Text style={styles.actionBtnText}>{actionLabel}</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    maxHeight: '82%',
    gap: 14,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  appIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  subText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  timeRangeText: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    gap: 14,
    paddingBottom: 6,
  },
  highlightBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
  },
  highlightNum: {
    fontSize: 16,
    fontWeight: '800',
  },
  highlightSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  garminSection: {
    gap: 10,
  },
  garminHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  garminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#06B6D41A',
    borderWidth: 1,
    borderColor: '#06B6D444',
  },
  garminBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#06B6D4',
  },
  effortText: {
    fontSize: 12,
    fontWeight: '700',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  kpiSub: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 3,
  },
  noGarminBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  noGarminText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  actionBtn: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#06121A',
  },
});
