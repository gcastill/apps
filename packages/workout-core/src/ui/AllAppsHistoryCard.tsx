import { Ionicons } from '@expo/vector-icons';
import {
  clearStandaloneGarminWorkouts,
  fetchCloudWorkouts,
  type CloudWorkoutItem,
  type GarminLinkedMetrics,
} from '@gcastill/app-core';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  subscribeHealthSyncComplete,
  syncGarminWorkoutsFromHealthConnect,
} from '../health/healthConnect';
import {
  DEFAULT_GARMIN_SYNC_PREFS,
  loadGarminSyncPrefs,
  saveGarminSyncPrefs,
  type GarminSyncPrefs,
} from '../health/healthPrefs';
import { COLORS } from './theme';
import { WorkoutDetailModal } from './WorkoutDetailModal';

export interface AllAppsHistoryCardProps {
  accentColor?: string;
}

const APP_META: Record<
  string,
  { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  c25k: { label: 'C25K', color: '#10B981', icon: 'footsteps' },
  'pushup-100': { label: 'Pushup 100', color: '#F59E0B', icon: 'barbell' },
  'tread-studio': { label: 'Tread Studio', color: '#FB7185', icon: 'flame' },
  garmin: { label: 'Watch', color: '#06B6D4', icon: 'watch' },
};

type FilterKey = 'all' | 'c25k' | 'pushup-100' | 'tread-studio' | 'garmin';

function extractGarminMetrics(item: CloudWorkoutItem): GarminLinkedMetrics | null {
  const meta =
    item.metadata && typeof item.metadata === 'object'
      ? (item.metadata as Record<string, unknown>)
      : null;
  const g =
    meta?.garmin && typeof meta.garmin === 'object'
      ? (meta.garmin as GarminLinkedMetrics)
      : null;
  return g;
}

function formatPace(secPerMile: number | null | undefined): string | null {
  if (!secPerMile || !Number.isFinite(secPerMile) || secPerMile <= 0) return null;
  const mins = Math.floor(secPerMile / 60);
  const secs = Math.round(secPerMile % 60);
  return `${mins}:${secs.toString().padStart(2, '0')} /mi`;
}

function formatWorkoutDate(localDate: string, completedAt: string): string {
  const src = localDate ? `${localDate}T12:00:00` : completedAt;
  const d = new Date(src);
  if (Number.isNaN(d.getTime())) return localDate || '';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatMetrics(item: CloudWorkoutItem): string {
  const parts: string[] = [];
  if (item.reps && item.reps > 0) parts.push(`${item.reps} reps`);
  if (item.app_id === 'c25k' && item.running_sec && item.running_sec >= 60) {
    parts.push(`${Math.round(item.running_sec / 60)}m running`);
  } else if (item.duration_sec && item.duration_sec >= 60) {
    parts.push(`${Math.round(item.duration_sec / 60)}m`);
  }
  if (item.distance_miles && item.distance_miles > 0) {
    parts.push(`${item.distance_miles.toFixed(2)} mi`);
  }
  return parts.join(' · ');
}

export const AllAppsHistoryCard: React.FC<AllAppsHistoryCardProps> = ({
  accentColor = COLORS.accent,
}) => {
  const [workouts, setWorkouts] = useState<CloudWorkoutItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [showGarminOpts, setShowGarminOpts] = useState(false);
  const [garminPrefs, setGarminPrefs] = useState<GarminSyncPrefs>(
    DEFAULT_GARMIN_SYNC_PREFS
  );
  const [updatingPrefs, setUpdatingPrefs] = useState(false);
  const [selectedWorkout, setSelectedWorkout] = useState<CloudWorkoutItem | null>(
    null
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchCloudWorkouts(60);
      setWorkouts(res.workouts || []);
    } catch {
      // Keep existing state if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (Platform.OS === 'android') {
      void loadGarminSyncPrefs().then(setGarminPrefs);
    }
    return subscribeHealthSyncComplete(() => {
      void load();
    });
  }, [load]);

  const handleToggleGarminPref = async (
    key: keyof GarminSyncPrefs,
    value: boolean
  ) => {
    const next: GarminSyncPrefs = { ...garminPrefs, [key]: value };
    setGarminPrefs(next);
    setUpdatingPrefs(true);
    try {
      await saveGarminSyncPrefs(next);
      if (key === 'importStandaloneGarmin' && !value) {
        await clearStandaloneGarminWorkouts();
      } else if (value) {
        await syncGarminWorkoutsFromHealthConnect(90);
      }
      await load();
    } catch {
      // Non-fatal
    } finally {
      setUpdatingPrefs(false);
    }
  };

  const hasGarminWorkouts = useMemo(
    () => workouts.some((w) => w.app_id === 'garmin'),
    [workouts]
  );

  const filtered = useMemo(
    () =>
      filter === 'all'
        ? workouts
        : workouts.filter((w) => w.app_id === filter),
    [workouts, filter]
  );

  const filterTabs: Array<{ key: FilterKey; label: string }> = hasGarminWorkouts
    ? [
        { key: 'all', label: 'All' },
        { key: 'c25k', label: 'C25K' },
        { key: 'pushup-100', label: 'Pushups' },
        { key: 'tread-studio', label: 'Tread' },
        { key: 'garmin', label: 'Watch' },
      ]
    : [
        { key: 'all', label: 'All' },
        { key: 'c25k', label: 'C25K' },
        { key: 'pushup-100', label: 'Pushups' },
        { key: 'tread-studio', label: 'Tread' },
      ];

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>All-App Activity</Text>
        <View style={styles.headerRight}>
          <Text style={styles.countText}>
            {filtered.length} {filtered.length === 1 ? 'session' : 'sessions'}
          </Text>
          {Platform.OS === 'android' ? (
            <Pressable
              onPress={() => setShowGarminOpts((v) => !v)}
              style={[
                styles.garminToggleBtn,
                showGarminOpts && { borderColor: '#06B6D4' },
              ]}
            >
              <Ionicons
                name="watch-outline"
                size={14}
                color={showGarminOpts ? '#06B6D4' : COLORS.textSecondary}
              />
            </Pressable>
          ) : null}
        </View>
      </View>

      {Platform.OS === 'android' && showGarminOpts ? (
        <View style={styles.garminOptsBox}>
          <View style={styles.garminOptRow}>
            <View style={styles.garminOptText}>
              <Text style={styles.garminOptTitle}>Link watch metrics</Text>
              <Text style={styles.garminOptSub}>
                Attach HR, distance, pace &amp; calories to matching runs
              </Text>
            </View>
            <Switch
              value={garminPrefs.linkGarminMetrics}
              disabled={updatingPrefs}
              onValueChange={(v) => void handleToggleGarminPref('linkGarminMetrics', v)}
              trackColor={{ false: COLORS.border, true: '#06B6D488' }}
              thumbColor={garminPrefs.linkGarminMetrics ? '#06B6D4' : COLORS.textMuted}
            />
          </View>
          <View style={styles.garminOptRow}>
            <View style={styles.garminOptText}>
              <Text style={styles.garminOptTitle}>Import standalone watch workouts</Text>
              <Text style={styles.garminOptSub}>
                Show unmatched Health Connect workouts in History &amp; Streaks
              </Text>
            </View>
            <Switch
              value={garminPrefs.importStandaloneGarmin}
              disabled={updatingPrefs}
              onValueChange={(v) =>
                void handleToggleGarminPref('importStandaloneGarmin', v)
              }
              trackColor={{ false: COLORS.border, true: '#06B6D488' }}
              thumbColor={
                garminPrefs.importStandaloneGarmin ? '#06B6D4' : COLORS.textMuted
              }
            />
          </View>
        </View>
      ) : null}

      <View style={styles.filterRow}>
        {filterTabs.map((tab) => {
          const active = filter === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setFilter(tab.key)}
              style={[
                styles.filterChip,
                active && {
                  backgroundColor: `${accentColor}26`,
                  borderColor: accentColor,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  active && { color: accentColor },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {loading && workouts.length === 0 ? (
        <View style={styles.emptyWrap}>
          <ActivityIndicator color={accentColor} />
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="calendar-outline" size={24} color={COLORS.textMuted} />
          <Text style={styles.emptyText}>No workouts logged yet.</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {filtered.slice(0, 30).map((item) => {
            const meta = APP_META[item.app_id] ?? {
              label: item.app_id,
              color: accentColor,
              icon: 'fitness' as const,
            };
            const metrics = formatMetrics(item);
            const garmin = extractGarminMetrics(item);
            const garminChips: string[] = [];
            if (garmin?.avgHr) {
              garminChips.push(
                garmin.maxHr
                  ? `${garmin.avgHr} avg / ${garmin.maxHr} max bpm`
                  : `${garmin.avgHr} bpm`
              );
            }
            const paceStr = formatPace(garmin?.paceSecPerMile);
            if (paceStr) garminChips.push(paceStr);
            if (garmin?.calories) garminChips.push(`${garmin.calories} kcal`);

            return (
              <Pressable
                key={item.id}
                onPress={() => setSelectedWorkout(item)}
                style={({ pressed }) => [
                  styles.row,
                  pressed && { opacity: 0.78 },
                ]}
              >
                <View
                  style={[
                    styles.iconBadge,
                    { backgroundColor: `${meta.color}22` },
                  ]}
                >
                  <Ionicons name={meta.icon} size={16} color={meta.color} />
                </View>
                <View style={styles.rowInfo}>
                  <View style={styles.rowTitleLine}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {item.workout_title}
                    </Text>
                    {garmin && item.app_id !== 'garmin' ? (
                      <View style={styles.garminLinkedPill}>
                        <Ionicons name="watch" size={10} color="#06B6D4" />
                        <Text style={styles.garminLinkedText}>Watch</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.rowSub}>
                    {meta.label} · {formatWorkoutDate(item.local_date, item.completed_at)}
                    {metrics ? ` · ${metrics}` : ''}
                  </Text>
                  {garminChips.length > 0 ? (
                    <Text style={styles.garminTelemetry}>
                      {garminChips.join(' · ')}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={COLORS.textMuted}
                />
              </Pressable>
            );
          })}
        </View>
      )}
      <WorkoutDetailModal
        workout={selectedWorkout}
        visible={selectedWorkout !== null}
        accentColor={accentColor}
        onClose={() => setSelectedWorkout(null)}
        onWorkoutUpdated={(updated) => {
          setWorkouts((prev) =>
            prev.map((w) => (w.id === updated.id ? updated : w))
          );
          setSelectedWorkout(updated);
        }}
        onWorkoutDeleted={(deletedId) => {
          setWorkouts((prev) => prev.filter((w) => w.id !== deletedId));
          setSelectedWorkout(null);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  garminToggleBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  garminOptsBox: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  garminOptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  garminOptText: {
    flex: 1,
  },
  garminOptTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  garminOptSub: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
  },
  filterChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 18,
    gap: 6,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  list: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowInfo: {
    flex: 1,
    minWidth: 0,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowTitle: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  garminLinkedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#06B6D41A',
    borderWidth: 1,
    borderColor: '#06B6D444',
  },
  garminLinkedText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#06B6D4',
  },
  rowSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  garminTelemetry: {
    fontSize: 11,
    fontWeight: '600',
    color: '#06B6D4',
    marginTop: 3,
  },
});
