import { Ionicons } from '@expo/vector-icons';
import {
  fetchWeightTimeline,
  type FitnessAppId,
  type TimelineWorkoutRecord,
  type WeightEntryRecord,
} from '@gcastill/app-core';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import {
  autoSyncWeightIfGranted,
  syncWeightFromHealthConnect,
} from '../health/healthConnect';
import { COLORS } from './theme';

export interface WeightWorkoutChartCardProps {
  accentColor?: string;
  appId?: FitnessAppId;
}

const APP_COLORS: Record<string, { label: string; color: string }> = {
  c25k: { label: 'C25K', color: '#10B981' },
  'pushup-100': { label: 'Pushup 100', color: '#F59E0B' },
  'tread-studio': { label: 'Tread Studio', color: '#FB7185' },
  garmin: { label: 'Garmin', color: '#06B6D4' },
};

function parseDayMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function formatAxisDate(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export const WeightWorkoutChartCard: React.FC<WeightWorkoutChartCardProps> = ({
  accentColor = COLORS.accent,
  appId,
}) => {
  const [days, setDays] = useState<30 | 90>(30);
  const [firstWorkoutDate, setFirstWorkoutDate] = useState<string | null>(null);
  const [weights, setWeights] = useState<WeightEntryRecord[]>([]);
  const [workouts, setWorkouts] = useState<TimelineWorkoutRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [healthConnected, setHealthConnected] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [chartWidth, setChartWidth] = useState(300);

  const loadData = useCallback(async (span: number) => {
    setLoading(true);
    try {
      const res = await fetchWeightTimeline(span);
      setFirstWorkoutDate(res.firstWorkoutDate ?? null);
      setWeights(res.weights || []);
      setWorkouts(res.workouts || []);
    } catch {
      // Keep existing state if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(days);
  }, [days, loadData]);

  // Auto-sync silently from Health Connect on mount once permission is granted
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let active = true;
    autoSyncWeightIfGranted(90, appId)
      .then((granted) => {
        if (!active) return;
        setHealthConnected(granted);
        if (granted) {
          void loadData(days);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [appId, days, loadData]);

  const handleSyncHealth = async () => {
    if (syncing) return;
    setSyncing(true);
    setStatusMsg(null);
    const res = await syncWeightFromHealthConnect(90, appId);
    setSyncing(false);
    if (!res.ok) {
      setStatusMsg(res.error || 'Could not sync with Google Health Connect.');
      return;
    }
    setHealthConnected(true);
    const wCount = res.syncedWorkoutsCount ?? 0;
    const gLinked = res.garminLinkedCount ?? 0;
    const gImported = res.garminImportedCount ?? 0;
    const parts: string[] = [];
    if (res.syncedCount > 0) {
      parts.push(`${res.syncedCount} weigh-in${res.syncedCount === 1 ? '' : 's'}`);
    }
    if (wCount > 0) {
      parts.push(`${wCount} workout${wCount === 1 ? '' : 's'}`);
    }
    if (gLinked > 0) {
      parts.push(`linked ${gLinked} Garmin`);
    }
    if (gImported > 0) {
      parts.push(`imported ${gImported} Garmin`);
    }
    setStatusMsg(
      parts.length > 0
        ? `Synced ${parts.join(' · ')}`
        : 'Connected! Weigh-ins & Garmin metrics sync automatically.'
    );
    await loadData(days);
  };

  const summary = useMemo(() => {
    const latest = weights.length > 0 ? weights[weights.length - 1].weightLbs : null;
    const first = weights.length > 1 ? weights[0].weightLbs : null;
    const delta =
      latest !== null && first !== null
        ? Math.round((latest - first) * 10) / 10
        : null;
    return { latest, delta, totalWorkouts: workouts.length };
  }, [weights, workouts]);

  // SVG geometry
  const height = 168;
  const padLeft = 36;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 32; // space for workout dots + X labels
  const plotW = Math.max(120, chartWidth - padLeft - padRight);
  const plotH = height - padTop - padBottom;

  const endMs = useMemo(() => {
    const now = new Date();
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const windowStartMs = endMs - (days - 1) * 86_400_000;
  const firstWorkoutMs = firstWorkoutDate ? parseDayMs(firstWorkoutDate) : null;
  const clampedToFirstWorkout = Boolean(
    firstWorkoutMs !== null && firstWorkoutMs > windowStartMs
  );
  const startMs = clampedToFirstWorkout
    ? Math.min(firstWorkoutMs!, endMs - 86_400_000)
    : windowStartMs;
  const spanMs = Math.max(86_400_000, endMs - startMs);

  const xForDate = (iso: string) => {
    const t = parseDayMs(iso);
    const ratio = Math.max(0, Math.min(1, (t - startMs) / spanMs));
    return padLeft + ratio * plotW;
  };

  const { minW, maxW } = useMemo(() => {
    if (weights.length === 0) return { minW: 150, maxW: 200 };
    const vals = weights.map((w) => w.weightLbs);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = Math.max(2, (hi - lo) * 0.2);
    return { minW: Math.floor(lo - pad), maxW: Math.ceil(hi + pad) };
  }, [weights]);

  const yForWeight = (lbs: number) => {
    const ratio = (lbs - minW) / Math.max(1, maxW - minW);
    return padTop + plotH - ratio * plotH;
  };

  const weightPoints = weights
    .map((w) => `${xForDate(w.localDate).toFixed(1)},${yForWeight(w.weightLbs).toFixed(1)}`)
    .join(' ');

  // Group workouts by date so multiple apps on the same day stack cleanly
  const workoutsByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const w of workouts) {
      const list = map.get(w.localDate) ?? [];
      if (!list.includes(w.appId)) list.push(w.appId);
      map.set(w.localDate, list);
    }
    return Array.from(map.entries());
  }, [workouts]);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="pulse" size={18} color={accentColor} />
          <Text style={styles.title}>Weight &amp; Workouts</Text>
        </View>
        <View style={styles.controlsRow}>
          {Platform.OS === 'android' && healthConnected ? (
            <Pressable
              onPress={() => void handleSyncHealth()}
              disabled={syncing}
              style={styles.spanBtn}
            >
              {syncing ? (
                <ActivityIndicator size="small" color={accentColor} />
              ) : (
                <Ionicons name="sync-outline" size={14} color={COLORS.textSecondary} />
              )}
            </Pressable>
          ) : null}
          {([30, 90] as const).map((span) => (
            <Pressable
              key={span}
              onPress={() => setDays(span)}
              style={[
                styles.spanBtn,
                days === span && {
                  backgroundColor: `${accentColor}26`,
                  borderColor: accentColor,
                },
              ]}
            >
              <Text
                style={[
                  styles.spanText,
                  days === span && { color: accentColor },
                ]}
              >
                {span}d
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* KPI Strip */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiBox}>
          <Text style={styles.kpiNum}>
            {summary.latest !== null ? `${summary.latest.toFixed(1)}` : '—'}
          </Text>
          <Text style={styles.kpiLbl}>Latest (lbs)</Text>
        </View>
        <View style={styles.kpiDivider} />
        <View style={styles.kpiBox}>
          <Text
            style={[
              styles.kpiNum,
              summary.delta !== null && {
                color: summary.delta <= 0 ? COLORS.success : '#F59E0B',
              },
            ]}
          >
            {summary.delta !== null
              ? `${summary.delta > 0 ? '+' : ''}${summary.delta.toFixed(1)}`
              : '—'}
          </Text>
          <Text style={styles.kpiLbl}>
            {clampedToFirstWorkout ? 'Since Start' : `${days}d Change`}
          </Text>
        </View>
        <View style={styles.kpiDivider} />
        <View style={styles.kpiBox}>
          <Text style={[styles.kpiNum, { color: accentColor }]}>
            {summary.totalWorkouts}
          </Text>
          <Text style={styles.kpiLbl}>Workouts</Text>
        </View>
      </View>

      {/* SVG Graph */}
      <View
        style={styles.chartWrap}
        onLayout={(e) => {
          const w = Math.floor(e.nativeEvent.layout.width);
          if (w > 100 && Math.abs(w - chartWidth) > 2) setChartWidth(w);
        }}
      >
        {loading && weights.length === 0 && workouts.length === 0 ? (
          <View style={styles.emptyChart}>
            <ActivityIndicator color={accentColor} />
          </View>
        ) : (
          <Svg width={chartWidth} height={height}>
            {/* Horizontal grid lines */}
            {[0, 0.5, 1].map((frac, idx) => {
              const y = padTop + frac * plotH;
              const val = Math.round(maxW - frac * (maxW - minW));
              return (
                <React.Fragment key={idx}>
                  <Line
                    x1={padLeft}
                    y1={y}
                    x2={padLeft + plotW}
                    y2={y}
                    stroke={COLORS.border}
                    strokeWidth={1}
                    strokeDasharray="3,3"
                  />
                  {weights.length > 0 && (
                    <SvgText
                      x={padLeft - 6}
                      y={y + 4}
                      fontSize={10}
                      fill={COLORS.textMuted}
                      textAnchor="end"
                    >
                      {val}
                    </SvgText>
                  )}
                </React.Fragment>
              );
            })}

            {/* Workout bars/dots along bottom baseline */}
            {workoutsByDate.map(([iso, appIds]) => {
              const x = xForDate(iso);
              return appIds.map((appId, idx) => {
                const color = APP_COLORS[appId]?.color ?? accentColor;
                const y = padTop + plotH - 5 - idx * 7;
                return (
                  <Rect
                    key={`${iso}-${appId}`}
                    x={x - 2.5}
                    y={y}
                    width={5}
                    height={5}
                    rx={2.5}
                    fill={color}
                  />
                );
              });
            })}

            {/* Weight line + points */}
            {weights.length > 1 && (
              <Polyline
                points={weightPoints}
                fill="none"
                stroke="#38BDF8"
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {weights.map((w) => (
              <Circle
                key={w.localDate}
                cx={xForDate(w.localDate)}
                cy={yForWeight(w.weightLbs)}
                r={weights.length > 25 ? 2.5 : 3.5}
                fill="#38BDF8"
                stroke={COLORS.surface}
                strokeWidth={1.2}
              />
            ))}

            {/* X-axis labels */}
            <SvgText
              x={padLeft}
              y={height - 6}
              fontSize={10}
              fill={COLORS.textMuted}
              textAnchor="start"
            >
              {formatAxisDate(startMs)}
            </SvgText>
            <SvgText
              x={padLeft + plotW / 2}
              y={height - 6}
              fontSize={10}
              fill={COLORS.textMuted}
              textAnchor="middle"
            >
              {formatAxisDate((startMs + endMs) / 2)}
            </SvgText>
            <SvgText
              x={padLeft + plotW}
              y={height - 6}
              fontSize={10}
              fill={COLORS.textMuted}
              textAnchor="end"
            >
              Today
            </SvgText>
          </Svg>
        )}
      </View>

      {/* Legend */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#38BDF8' }]} />
          <Text style={styles.legendText}>Weight</Text>
        </View>
        {Object.entries(APP_COLORS).map(([key, meta]) => (
          <View key={key} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: meta.color }]} />
            <Text style={styles.legendText}>{meta.label}</Text>
          </View>
        ))}
      </View>

      {/* Android Health Connect Connect Button (only shown until granted; auto-syncs after) */}
      {Platform.OS === 'android' && !healthConnected && (
        <Pressable
          onPress={() => void handleSyncHealth()}
          disabled={syncing}
          style={({ pressed }) => [
            styles.syncBtn,
            { borderColor: `${accentColor}55`, backgroundColor: `${accentColor}1A` },
            pressed && { opacity: 0.8 },
          ]}
        >
          {syncing ? (
            <ActivityIndicator size="small" color={accentColor} />
          ) : (
            <Ionicons name="sync-outline" size={16} color={accentColor} />
          )}
          <Text style={[styles.syncBtnText, { color: accentColor }]}>
            {syncing ? 'Syncing Google Health…' : 'Connect Google Health & Garmin'}
          </Text>
        </Pressable>
      )}

      {statusMsg ? <Text style={styles.statusText}>{statusMsg}</Text> : null}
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  controlsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  spanBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
  },
  spanText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  kpiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiBox: {
    flex: 1,
    alignItems: 'center',
  },
  kpiNum: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  kpiLbl: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  kpiDivider: {
    width: 1,
    height: 24,
    backgroundColor: COLORS.border,
  },
  chartWrap: {
    width: '100%',
    minHeight: 168,
    justifyContent: 'center',
  },
  emptyChart: {
    height: 168,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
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
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  syncBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  statusText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
});
