import { Ionicons } from '@expo/vector-icons';
import {
  fetchCloudWorkouts,
  type CloudWorkoutItem,
} from '@gcastill/app-core';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { COLORS } from './theme';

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
};

type FilterKey = 'all' | 'c25k' | 'pushup-100' | 'tread-studio';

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
  }, [load]);

  const filtered = useMemo(
    () =>
      filter === 'all'
        ? workouts
        : workouts.filter((w) => w.app_id === filter),
    [workouts, filter]
  );

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>All-App Activity</Text>
        <Text style={styles.countText}>
          {filtered.length} {filtered.length === 1 ? 'session' : 'sessions'}
        </Text>
      </View>

      <View style={styles.filterRow}>
        {(
          [
            { key: 'all', label: 'All' },
            { key: 'c25k', label: 'C25K' },
            { key: 'pushup-100', label: 'Pushups' },
            { key: 'tread-studio', label: 'Tread' },
          ] as const
        ).map((tab) => {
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
            return (
              <View key={item.id} style={styles.row}>
                <View
                  style={[
                    styles.iconBadge,
                    { backgroundColor: `${meta.color}22` },
                  ]}
                >
                  <Ionicons name={meta.icon} size={16} color={meta.color} />
                </View>
                <View style={styles.rowInfo}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {item.workout_title}
                  </Text>
                  <Text style={styles.rowSub}>
                    {meta.label} · {formatWorkoutDate(item.local_date, item.completed_at)}
                    {metrics ? ` · ${metrics}` : ''}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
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
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  rowSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
});
