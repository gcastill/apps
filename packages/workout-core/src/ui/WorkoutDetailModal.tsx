import { Ionicons } from '@expo/vector-icons';
import {
  deleteCloudWorkout,
  fetchWorkoutCoach,
  generateWorkoutCoachInsight,
  logCloudWorkout,
  type CloudAppId,
  type CloudWorkoutItem,
  type GarminHrPoint,
  type GarminLinkedMetrics,
  type WorkoutCoachInsight,
} from '@gcastill/app-core';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Line,
  Polyline,
  Rect,
  Text as SvgText,
} from 'react-native-svg';
import { notifyHealthSyncComplete } from '../health/healthConnect';
import { COLORS } from './theme';

export interface WorkoutDetailModalProps {
  workout: CloudWorkoutItem | null;
  visible: boolean;
  accentColor?: string;
  onClose: () => void;
  onActionPress?: () => void;
  actionLabel?: string;
  onWorkoutUpdated?: (updated: CloudWorkoutItem) => void;
  onWorkoutDeleted?: (deletedId: string) => void;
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

type C25kSegmentType = 'warmup' | 'run' | 'walk' | 'cooldown';

interface C25kSegment {
  type: C25kSegmentType;
  startSec: number;
  endSec: number;
}

const SEGMENT_COLORS: Record<C25kSegmentType, { fill: string; dot: string; label: string }> = {
  warmup: { fill: 'rgba(245, 158, 11, 0.16)', dot: '#F59E0B', label: 'Warm-up' },
  run: { fill: 'rgba(16, 185, 129, 0.24)', dot: '#10B981', label: 'Run' },
  walk: { fill: 'rgba(56, 189, 248, 0.14)', dot: '#38BDF8', label: 'Walk' },
  cooldown: { fill: 'rgba(129, 140, 248, 0.18)', dot: '#818CF8', label: 'Cool-down' },
};

function getC25kIntervalsForKey(workoutKey: string): C25kSegment[] {
  const m = workoutKey.toLowerCase().match(/w(\d)d(\d)/);
  if (!m) return [];
  const week = Number(m[1]);
  const day = Number(m[2]);

  const repeat = (
    pat: Array<[C25kSegmentType, number]>,
    times: number
  ): Array<[C25kSegmentType, number]> => {
    const out: Array<[C25kSegmentType, number]> = [];
    for (let i = 0; i < times; i++) out.push(...pat);
    return out;
  };

  let main: Array<[C25kSegmentType, number]> = [];
  if (week === 1) main = repeat([['run', 60], ['walk', 90]], 8);
  else if (week === 2) main = repeat([['run', 90], ['walk', 120]], 6);
  else if (week === 3) main = repeat([['run', 90], ['walk', 90], ['run', 180], ['walk', 180]], 2);
  else if (week === 4) main = [['run', 180], ['walk', 90], ['run', 300], ['walk', 150], ['run', 180], ['walk', 90], ['run', 300]];
  else if (week === 5 && day === 1) main = [['run', 300], ['walk', 180], ['run', 300], ['walk', 180], ['run', 300]];
  else if (week === 5 && day === 2) main = [['run', 480], ['walk', 300], ['run', 480]];
  else if (week === 5 && day === 3) main = [['run', 1200]];
  else if (week === 6 && day === 1) main = [['run', 300], ['walk', 180], ['run', 480], ['walk', 180], ['run', 300]];
  else if (week === 6 && day === 2) main = [['run', 600], ['walk', 180], ['run', 600]];
  else if (week === 6 && day === 3) main = [['run', 1320]];
  else if (week === 7) main = [['run', 1500]];
  else if (week === 8) main = [['run', 1680]];
  else if (week === 9) main = [['run', 1800]];
  else return [];

  const full: Array<[C25kSegmentType, number]> = [
    ['warmup', 300],
    ...main,
    ['cooldown', 300],
  ];
  const segments: C25kSegment[] = [];
  let cursor = 0;
  for (const [type, dur] of full) {
    segments.push({ type, startSec: cursor, endSec: cursor + dur });
    cursor += dur;
  }
  return segments;
}

const HR_ZONES = [
  { zone: 5, name: 'Peak', minPct: 0.9, maxPct: 1.2, color: '#FB7185' },
  { zone: 4, name: 'Threshold', minPct: 0.8, maxPct: 0.9, color: '#F59E0B' },
  { zone: 3, name: 'Endurance', minPct: 0.7, maxPct: 0.8, color: '#10B981' },
  { zone: 2, name: 'Fat Burn', minPct: 0.6, maxPct: 0.7, color: '#38BDF8' },
  { zone: 1, name: 'Warm Up', minPct: 0, maxPct: 0.6, color: '#94A3B8' },
] as const;

function computeHrZoneBreakdown(
  hrSeries: GarminHrPoint[],
  totalDurationSec: number,
  observedMaxHr: number | null
) {
  const estMaxHr = Math.max(190, observedMaxHr ? observedMaxHr + 4 : 190);
  const zoneSecs: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  for (let i = 0; i < hrSeries.length; i++) {
    const cur = hrSeries[i];
    const nextT =
      i + 1 < hrSeries.length
        ? hrSeries[i + 1].t
        : Math.max(cur.t, totalDurationSec);
    const dt = Math.max(1, Math.min(120, nextT - cur.t));
    const pct = cur.bpm / estMaxHr;
    const z =
      pct >= 0.9 ? 5 : pct >= 0.8 ? 4 : pct >= 0.7 ? 3 : pct >= 0.6 ? 2 : 1;
    zoneSecs[z] += dt;
  }

  const totalAccounted = Object.values(zoneSecs).reduce((a, b) => a + b, 0) || 1;
  const rows = HR_ZONES.map((z) => {
    const sec = zoneSecs[z.zone];
    const pct = Math.round((sec / totalAccounted) * 100);
    const loBpm = z.minPct > 0 ? Math.round(estMaxHr * z.minPct) : 0;
    const hiBpm = z.zone < 5 ? Math.round(estMaxHr * z.maxPct) - 1 : null;
    const rangeLabel =
      z.zone === 1
        ? `<${hiBpm! + 1}`
        : z.zone === 5
          ? `${loBpm}+`
          : `${loBpm}–${hiBpm}`;
    return {
      ...z,
      sec,
      pct,
      rangeLabel,
    };
  });

  const highIntensityMin = Math.round((zoneSecs[4] + zoneSecs[5]) / 60);
  return { estMaxHr, rows, highIntensityMin };
}

function formatZoneTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

const HeartRateIntervalChart: React.FC<{
  hrSeries: GarminHrPoint[];
  durationSec: number;
  segments: C25kSegment[];
  observedMaxHr: number | null;
  clippedFromSec?: number | null;
}> = ({ hrSeries, durationSec, segments, observedMaxHr, clippedFromSec }) => {
  const [chartWidth, setChartWidth] = useState(280);
  const [fullscreen, setFullscreen] = useState(false);
  const { width: winW, height: winH } = useWindowDimensions();

  const planTotalSec =
    segments.length > 0 ? segments[segments.length - 1].endSec : 0;
  const maxHrT = hrSeries.length > 0 ? hrSeries[hrSeries.length - 1].t : 0;
  const totalSec = clippedFromSec
    ? Math.max(60, durationSec)
    : Math.max(60, durationSec, planTotalSec, maxHrT);

  const { minBpm, maxBpm, peakPoint } = useMemo(() => {
    let lo = 240;
    let hi = 40;
    let peak = hrSeries[0];
    for (const pt of hrSeries) {
      if (pt.bpm < lo) lo = pt.bpm;
      if (pt.bpm > hi) {
        hi = pt.bpm;
        peak = pt;
      }
    }
    const pad = Math.max(8, Math.round((hi - lo) * 0.15));
    return {
      minBpm: Math.max(50, Math.floor((lo - pad) / 5) * 5),
      maxBpm: Math.min(220, Math.ceil((hi + pad) / 5) * 5),
      peakPoint: peak,
    };
  }, [hrSeries]);

  const intervalAvgs = useMemo(() => {
    if (segments.length === 0) return null;
    const sums: Record<'run' | 'walk' | 'warmcool', { sum: number; n: number }> = {
      run: { sum: 0, n: 0 },
      walk: { sum: 0, n: 0 },
      warmcool: { sum: 0, n: 0 },
    };
    for (const pt of hrSeries) {
      const seg = segments.find((s) => pt.t >= s.startSec && pt.t < s.endSec);
      if (!seg) continue;
      if (seg.type === 'run') {
        sums.run.sum += pt.bpm;
        sums.run.n += 1;
      } else if (seg.type === 'walk') {
        sums.walk.sum += pt.bpm;
        sums.walk.n += 1;
      } else {
        sums.warmcool.sum += pt.bpm;
        sums.warmcool.n += 1;
      }
    }
    return {
      run: sums.run.n > 0 ? Math.round(sums.run.sum / sums.run.n) : null,
      walk: sums.walk.n > 0 ? Math.round(sums.walk.sum / sums.walk.n) : null,
      warmcool:
        sums.warmcool.n > 0
          ? Math.round(sums.warmcool.sum / sums.warmcool.n)
          : null,
    };
  }, [hrSeries, segments]);

  const height = 164;
  const padLeft = 34;
  const padRight = 10;
  const padTop = 12;
  const padBottom = 24;
  const plotW = Math.max(120, chartWidth - padLeft - padRight);
  const plotH = height - padTop - padBottom;

  const xForSec = (sec: number) =>
    padLeft + Math.max(0, Math.min(1, sec / totalSec)) * plotW;
  const yForBpm = (bpm: number) =>
    padTop +
    plotH -
    Math.max(0, Math.min(1, (bpm - minBpm) / Math.max(1, maxBpm - minBpm))) *
      plotH;

  const polylinePoints = hrSeries
    .map((pt) => `${xForSec(pt.t).toFixed(1)},${yForBpm(pt.bpm).toFixed(1)}`)
    .join(' ');

  const totalMin = Math.round(totalSec / 60);
  const midMin = Math.round(totalMin / 2);

  const zoneData = useMemo(
    () => computeHrZoneBreakdown(hrSeries, totalSec, observedMaxHr),
    [hrSeries, totalSec, observedMaxHr]
  );

  return (
    <View style={styles.hrChartCard}>
      <View style={styles.hrChartHeader}>
        <View style={styles.kpiIconRow}>
          <Ionicons name="pulse" size={15} color="#FB7185" />
          <Text style={styles.hrChartTitle}>
            {segments.length > 0 ? 'Heart Rate & Intervals' : 'Heart Rate Over Time'}
          </Text>
        </View>
        <View style={styles.hrHeaderRight}>
          {peakPoint ? (
            <Text style={styles.hrPeakBadge}>Peak {peakPoint.bpm} bpm</Text>
          ) : null}
          <Pressable
            onPress={() => setFullscreen(true)}
            style={styles.expandBtn}
            hitSlop={8}
          >
            <Ionicons name="expand-outline" size={15} color={COLORS.textPrimary} />
          </Pressable>
        </View>
      </View>

      <View
        onLayout={(e) => {
          const w = Math.floor(e.nativeEvent.layout.width);
          if (w > 100 && Math.abs(w - chartWidth) > 2) setChartWidth(w);
        }}
      >
        <Svg width={chartWidth} height={height}>
          {/* C25K shaded interval bands */}
          {segments.map((seg, i) => {
            const x1 = xForSec(seg.startSec);
            const x2 = xForSec(seg.endSec);
            return (
              <Rect
                key={i}
                x={x1}
                y={padTop}
                width={Math.max(1, x2 - x1)}
                height={plotH}
                fill={SEGMENT_COLORS[seg.type].fill}
              />
            );
          })}

          {/* Horizontal BPM gridlines */}
          {[0, 0.5, 1].map((frac, idx) => {
            const y = padTop + frac * plotH;
            const val = Math.round(maxBpm - frac * (maxBpm - minBpm));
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
                <SvgText
                  x={padLeft - 5}
                  y={y + 4}
                  fontSize={10}
                  fill={COLORS.textMuted}
                  textAnchor="end"
                >
                  {val}
                </SvgText>
              </React.Fragment>
            );
          })}

          {/* Heart Rate Line */}
          {hrSeries.length > 1 ? (
            <Polyline
              points={polylinePoints}
              fill="none"
              stroke="#FB7185"
              strokeWidth={2.4}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}

          {/* Peak HR Marker */}
          {peakPoint ? (
            <Circle
              cx={xForSec(peakPoint.t)}
              cy={yForBpm(peakPoint.bpm)}
              r={4}
              fill="#FB7185"
              stroke={COLORS.surface}
              strokeWidth={1.5}
            />
          ) : null}

          {/* X-axis minute labels */}
          <SvgText
            x={padLeft}
            y={height - 5}
            fontSize={10}
            fill={COLORS.textMuted}
            textAnchor="start"
          >
            0m
          </SvgText>
          <SvgText
            x={padLeft + plotW / 2}
            y={height - 5}
            fontSize={10}
            fill={COLORS.textMuted}
            textAnchor="middle"
          >
            {midMin}m
          </SvgText>
          <SvgText
            x={padLeft + plotW}
            y={height - 5}
            fontSize={10}
            fill={COLORS.textMuted}
            textAnchor="end"
          >
            {totalMin}m
          </SvgText>
        </Svg>
      </View>

      {/* Legend */}
      <View style={styles.hrLegendRow}>
        {segments.length > 0 ? (
          <>
            {(['warmup', 'run', 'walk', 'cooldown'] as const).map((t) => (
              <View key={t} style={styles.hrLegendItem}>
                <View
                  style={[
                    styles.hrLegendSwatch,
                    { backgroundColor: SEGMENT_COLORS[t].dot },
                  ]}
                />
                <Text style={styles.hrLegendText}>{SEGMENT_COLORS[t].label}</Text>
              </View>
            ))}
          </>
        ) : null}
        <View style={styles.hrLegendItem}>
          <View style={[styles.hrLegendLine, { backgroundColor: '#FB7185' }]} />
          <Text style={styles.hrLegendText}>HR</Text>
        </View>
      </View>

      {clippedFromSec ? (
        <Text style={styles.clippedNote}>
          Clipped to {formatDuration(durationSec)} workout (watch ran{' '}
          {formatDuration(clippedFromSec)})
        </Text>
      ) : null}

      {/* Per-interval Average HR Strip */}
      {intervalAvgs && (intervalAvgs.run || intervalAvgs.walk || intervalAvgs.warmcool) ? (
        <View style={styles.intervalAvgRow}>
          {intervalAvgs.run ? (
            <View style={styles.intervalAvgPill}>
              <Text style={[styles.intervalAvgVal, { color: '#10B981' }]}>
                {intervalAvgs.run} bpm
              </Text>
              <Text style={styles.intervalAvgLbl}>Run Avg</Text>
            </View>
          ) : null}
          {intervalAvgs.walk ? (
            <View style={styles.intervalAvgPill}>
              <Text style={[styles.intervalAvgVal, { color: '#38BDF8' }]}>
                {intervalAvgs.walk} bpm
              </Text>
              <Text style={styles.intervalAvgLbl}>Walk Avg</Text>
            </View>
          ) : null}
          {intervalAvgs.warmcool ? (
            <View style={styles.intervalAvgPill}>
              <Text style={[styles.intervalAvgVal, { color: '#F59E0B' }]}>
                {intervalAvgs.warmcool} bpm
              </Text>
              <Text style={styles.intervalAvgLbl}>Warm/Cool</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* 5-Zone Time-in-Zone Breakdown (Garmin / Orangetheory style) */}
      <View style={styles.zonesBox}>
        <View style={styles.zonesHeader}>
          <Text style={styles.zonesTitle}>Time in Heart Rate Zones</Text>
          <Text style={styles.zonesSub}>
            {zoneData.highIntensityMin > 0
              ? `${zoneData.highIntensityMin}m in Z4–Z5 · Est. max ${zoneData.estMaxHr}`
              : `Est. max ${zoneData.estMaxHr} bpm`}
          </Text>
        </View>

        {/* Stacked distribution bar (Z1 -> Z5) */}
        <View style={styles.stackedZoneBar}>
          {[...zoneData.rows].reverse().map((row) =>
            row.sec > 0 ? (
              <View
                key={row.zone}
                style={{
                  flex: row.sec,
                  height: '100%',
                  backgroundColor: row.color,
                }}
              />
            ) : null
          )}
        </View>

        {zoneData.rows.map((row) => (
          <View key={row.zone} style={styles.zoneRow}>
            <View style={[styles.zoneBadge, { backgroundColor: `${row.color}24` }]}>
              <Text style={[styles.zoneBadgeText, { color: row.color }]}>
                Z{row.zone}
              </Text>
            </View>
            <View style={styles.zoneMeta}>
              <Text style={styles.zoneName}>{row.name}</Text>
              <Text style={styles.zoneRange}>{row.rangeLabel} bpm</Text>
            </View>
            <View style={styles.zoneBarTrack}>
              <View
                style={[
                  styles.zoneBarFill,
                  {
                    width: `${Math.max(row.pct > 0 ? 4 : 0, row.pct)}%`,
                    backgroundColor: row.color,
                  },
                ]}
              />
            </View>
            <Text style={styles.zoneTimeText}>
              {formatZoneTime(row.sec)} ({row.pct}%)
            </Text>
          </View>
        ))}
      </View>

      {/* Full-Screen Landscape Chart Modal */}
      {fullscreen ? (
        <Modal
          visible={fullscreen}
          transparent={false}
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setFullscreen(false)}
        >
          {(() => {
            const landW = Math.max(winW, winH);
            const landH = Math.min(winW, winH);
            const fsPadH = 28;
            const fsSvgW = Math.max(320, landW - fsPadH * 2);
            const fsSvgH = Math.max(160, landH - 116);
            const fsPadLeft = 40;
            const fsPadRight = 14;
            const fsPadTop = 14;
            const fsPadBottom = 26;
            const fsPlotW = fsSvgW - fsPadLeft - fsPadRight;
            const fsPlotH = fsSvgH - fsPadTop - fsPadBottom;
            const fx = (sec: number) =>
              fsPadLeft + Math.max(0, Math.min(1, sec / totalSec)) * fsPlotW;
            const fy = (bpm: number) =>
              fsPadTop +
              fsPlotH -
              Math.max(
                0,
                Math.min(1, (bpm - minBpm) / Math.max(1, maxBpm - minBpm))
              ) *
                fsPlotH;
            const fsPoints = hrSeries
              .map((pt) => `${fx(pt.t).toFixed(1)},${fy(pt.bpm).toFixed(1)}`)
              .join(' ');

            // Build clean 5-minute X ticks
            const tickStepMin = totalMin <= 20 ? 2 : totalMin <= 45 ? 5 : 10;
            const ticks: number[] = [];
            for (let m = 0; m <= totalMin; m += tickStepMin) {
              ticks.push(m);
            }
            if (ticks[ticks.length - 1] !== totalMin) {
              ticks.push(totalMin);
            }

            return (
              <View style={styles.fsRoot}>
                <View
                  style={[
                    styles.fsRotated,
                    {
                      width: landW,
                      height: landH,
                      transform: [{ rotate: '90deg' }],
                    },
                  ]}
                >
                  {/* Top Bar */}
                  <View style={styles.fsHeader}>
                    <View style={styles.kpiIconRow}>
                      <Ionicons name="pulse" size={18} color="#FB7185" />
                      <Text style={styles.fsTitle}>
                        {segments.length > 0
                          ? 'Heart Rate & Intervals'
                          : 'Heart Rate Over Time'}
                      </Text>
                      {clippedFromSec ? (
                        <Text style={styles.fsClipped}>
                          · {formatDuration(durationSec)}
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.fsStatsRow}>
                      {intervalAvgs?.run ? (
                        <Text style={[styles.fsStatChip, { color: '#10B981' }]}>
                          Run {intervalAvgs.run}
                        </Text>
                      ) : null}
                      {intervalAvgs?.walk ? (
                        <Text style={[styles.fsStatChip, { color: '#38BDF8' }]}>
                          Walk {intervalAvgs.walk}
                        </Text>
                      ) : null}
                      {peakPoint ? (
                        <Text style={[styles.fsStatChip, { color: '#FB7185' }]}>
                          Peak {peakPoint.bpm} bpm
                        </Text>
                      ) : null}
                      <Pressable
                        onPress={() => setFullscreen(false)}
                        style={styles.fsCloseBtn}
                      >
                        <Ionicons
                          name="contract-outline"
                          size={18}
                          color={COLORS.textPrimary}
                        />
                      </Pressable>
                    </View>
                  </View>

                  {/* Landscape SVG Chart */}
                  <Svg width={fsSvgW} height={fsSvgH}>
                    {segments.map((seg, i) => {
                      const x1 = fx(seg.startSec);
                      const x2 = fx(seg.endSec);
                      return (
                        <Rect
                          key={i}
                          x={x1}
                          y={fsPadTop}
                          width={Math.max(1, x2 - x1)}
                          height={fsPlotH}
                          fill={SEGMENT_COLORS[seg.type].fill}
                        />
                      );
                    })}

                    {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                      const y = fsPadTop + frac * fsPlotH;
                      const val = Math.round(maxBpm - frac * (maxBpm - minBpm));
                      return (
                        <React.Fragment key={idx}>
                          <Line
                            x1={fsPadLeft}
                            y1={y}
                            x2={fsPadLeft + fsPlotW}
                            y2={y}
                            stroke={COLORS.border}
                            strokeWidth={1}
                            strokeDasharray="3,3"
                          />
                          <SvgText
                            x={fsPadLeft - 6}
                            y={y + 4}
                            fontSize={11}
                            fill={COLORS.textMuted}
                            textAnchor="end"
                          >
                            {val}
                          </SvgText>
                        </React.Fragment>
                      );
                    })}

                    {hrSeries.length > 1 ? (
                      <Polyline
                        points={fsPoints}
                        fill="none"
                        stroke="#FB7185"
                        strokeWidth={2.8}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ) : null}

                    {peakPoint ? (
                      <Circle
                        cx={fx(peakPoint.t)}
                        cy={fy(peakPoint.bpm)}
                        r={5}
                        fill="#FB7185"
                        stroke={COLORS.bg}
                        strokeWidth={2}
                      />
                    ) : null}

                    {ticks.map((m) => (
                      <SvgText
                        key={m}
                        x={fx(m * 60)}
                        y={fsSvgH - 6}
                        fontSize={11}
                        fill={COLORS.textMuted}
                        textAnchor={
                          m === 0
                            ? 'start'
                            : m === totalMin
                              ? 'end'
                              : 'middle'
                        }
                      >
                        {m}m
                      </SvgText>
                    ))}
                  </Svg>

                  {/* Bottom Legend */}
                  <View style={styles.fsLegendRow}>
                    {segments.length > 0 ? (
                      <>
                        {(['warmup', 'run', 'walk', 'cooldown'] as const).map(
                          (t) => (
                            <View key={t} style={styles.hrLegendItem}>
                              <View
                                style={[
                                  styles.hrLegendSwatch,
                                  { backgroundColor: SEGMENT_COLORS[t].dot },
                                ]}
                              />
                              <Text style={styles.hrLegendText}>
                                {SEGMENT_COLORS[t].label}
                              </Text>
                            </View>
                          )
                        )}
                      </>
                    ) : null}
                    <View style={styles.hrLegendItem}>
                      <View
                        style={[
                          styles.hrLegendLine,
                          { backgroundColor: '#FB7185' },
                        ]}
                      />
                      <Text style={styles.hrLegendText}>Heart Rate (bpm)</Text>
                    </View>
                  </View>
                </View>
              </View>
            );
          })()}
        </Modal>
      ) : null}
    </View>
  );
};

export const WorkoutDetailModal: React.FC<WorkoutDetailModalProps> = ({
  workout,
  visible,
  accentColor = COLORS.accent,
  onClose,
  onActionPress,
  actionLabel,
  onWorkoutUpdated,
  onWorkoutDeleted,
}) => {
  const [coachInsight, setCoachInsight] = useState<WorkoutCoachInsight | null>(
    null
  );
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editReps, setEditReps] = useState('');
  const [editDurationMin, setEditDurationMin] = useState('');
  const [editRunningMin, setEditRunningMin] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  useEffect(() => {
    setEditing(false);
    setEditError(null);
    setSaving(false);
    setDeleting(false);
    if (!visible || !workout?.id) {
      setCoachInsight(null);
      setCoachError(null);
      setCoachLoading(false);
      return;
    }
    let active = true;
    setCoachInsight(null);
    setCoachError(null);
    void fetchWorkoutCoach(workout.id)
      .then((res) => {
        if (!active) return;
        if (res.coaching) setCoachInsight(res.coaching);
      })
      .catch(() => {
        // Non-fatal: user can still generate on demand
      });
    return () => {
      active = false;
    };
  }, [visible, workout?.id]);

  const startEditing = () => {
    if (!workout) return;
    setEditTitle(workout.workout_title);
    setEditReps(workout.reps != null ? String(workout.reps) : '');
    setEditDurationMin(
      workout.duration_sec > 0
        ? String(Math.round(workout.duration_sec / 60))
        : ''
    );
    setEditRunningMin(
      workout.running_sec != null && workout.running_sec > 0
        ? String(Math.round(workout.running_sec / 60))
        : ''
    );
    setEditError(null);
    setEditing(true);
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }, 50);
  };

  const adjustReps = (delta: number) => {
    const cur = parseInt(editReps || '0', 10);
    const next = Math.max(0, (Number.isFinite(cur) ? cur : 0) + delta);
    setEditReps(String(next));
  };

  const handleSaveEdit = async () => {
    if (!workout || saving) return;
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      setEditError('Please enter a workout title.');
      return;
    }

    const showReps = workout.app_id === 'pushup-100' || workout.reps != null;
    let nextReps: number | null = workout.reps;
    if (showReps) {
      const parsedReps = parseInt(editReps.trim() || '0', 10);
      if (Number.isNaN(parsedReps) || parsedReps < 0) {
        setEditError('Reps must be a valid number.');
        return;
      }
      nextReps = parsedReps;
    }

    const initialDurMin =
      workout.duration_sec > 0 ? Math.round(workout.duration_sec / 60) : 0;
    const trimmedDur = editDurationMin.trim();
    let nextDurationSec = workout.duration_sec;
    if (trimmedDur === '') {
      nextDurationSec = 0;
    } else {
      const parsedDur = Number(trimmedDur);
      if (Number.isNaN(parsedDur) || parsedDur < 0) {
        setEditError('Duration must be a valid number of minutes.');
        return;
      }
      if (Math.round(parsedDur) !== initialDurMin) {
        nextDurationSec = Math.round(parsedDur * 60);
      }
    }

    let nextRunningSec = workout.running_sec;
    if (workout.app_id === 'c25k' && workout.running_sec != null) {
      const initialRunMin = Math.round(workout.running_sec / 60);
      const trimmedRun = editRunningMin.trim();
      if (trimmedRun === '') {
        nextRunningSec = null;
      } else {
        const parsedRun = Number(trimmedRun);
        if (Number.isNaN(parsedRun) || parsedRun < 0) {
          setEditError('Running minutes must be a valid number.');
          return;
        }
        if (Math.round(parsedRun) !== initialRunMin) {
          nextRunningSec = Math.round(parsedRun * 60);
        }
      }
    }

    setSaving(true);
    setEditError(null);
    try {
      await logCloudWorkout({
        id: workout.id,
        appId: workout.app_id as CloudAppId,
        workoutKey: workout.workout_key,
        workoutTitle: trimmedTitle,
        completedAt: workout.completed_at,
        localDate: workout.local_date,
        durationSec: nextDurationSec,
        runningSec: nextRunningSec,
        reps: nextReps,
        distanceMiles: workout.distance_miles,
        metadata: workout.metadata ?? undefined,
      });
      const updated: CloudWorkoutItem = {
        ...workout,
        workout_title: trimmedTitle,
        duration_sec: nextDurationSec,
        running_sec: nextRunningSec,
        reps: nextReps,
      };
      onWorkoutUpdated?.(updated);
      notifyHealthSyncComplete();
      setEditing(false);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Could not save workout changes.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePress = () => {
    if (!workout || deleting) return;
    Alert.alert(
      'Delete Workout?',
      `Remove "${workout.workout_title}" from your workout history? Your streak will be recalculated.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeleting(true);
              try {
                await deleteCloudWorkout(workout.id);
                onWorkoutDeleted?.(workout.id);
                notifyHealthSyncComplete();
                onClose();
              } catch (err) {
                Alert.alert(
                  'Delete Failed',
                  err instanceof Error
                    ? err.message
                    : 'Could not delete workout right now.'
                );
              } finally {
                setDeleting(false);
              }
            })();
          },
        },
      ]
    );
  };

  const handleGenerateCoach = async () => {
    if (!workout?.id || coachLoading) return;
    setCoachLoading(true);
    setCoachError(null);
    try {
      const res = await generateWorkoutCoachInsight(workout.id);
      setCoachInsight(res.coaching);
    } catch (err) {
      setCoachError(
        err instanceof Error
          ? err.message
          : 'Could not generate Coach Breakdown right now.'
      );
    } finally {
      setCoachLoading(false);
    }
  };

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
  const c25kSegments =
    workout.app_id === 'c25k'
      ? getC25kIntervalsForKey(workout.workout_key || workout.id)
      : [];
  const rawHrSeries =
    Array.isArray(garmin?.hrSeries) && garmin.hrSeries.length > 1
      ? garmin.hrSeries
      : null;

  // Clip watch HR data if the watch kept recording past the app's workout duration
  const plannedDurationSec =
    c25kSegments.length > 0
      ? c25kSegments[c25kSegments.length - 1].endSec
      : workout.app_id !== 'garmin' && workout.duration_sec >= 60
        ? workout.duration_sec
        : 0;
  const isClipped = Boolean(
    plannedDurationSec > 0 &&
      garmin &&
      garmin.durationSec > plannedDurationSec + 30 &&
      rawHrSeries
  );
  const hrSeries = isClipped && rawHrSeries
    ? rawHrSeries.filter((pt) => pt.t <= plannedDurationSec)
    : rawHrSeries;
  const effectiveDurationSec = isClipped
    ? plannedDurationSec
    : garmin?.durationSec || workout.duration_sec;

  const displayAvgHr =
    isClipped && hrSeries && hrSeries.length > 0
      ? Math.round(
          hrSeries.reduce((sum, pt) => sum + pt.bpm, 0) / hrSeries.length
        )
      : (garmin?.avgHr ?? null);
  const displayMaxHr =
    isClipped && hrSeries && hrSeries.length > 0
      ? hrSeries.reduce((mx, pt) => Math.max(mx, pt.bpm), 0)
      : (garmin?.maxHr ?? null);
  const effort = displayAvgHr ? hrEffortLabel(displayAvgHr) : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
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
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => (editing ? setEditing(false) : startEditing())}
                style={[
                  styles.closeBtn,
                  editing && {
                    backgroundColor: `${accentColor}26`,
                    borderWidth: 1,
                    borderColor: accentColor,
                  },
                ]}
                accessibilityLabel="Edit workout"
              >
                <Ionicons
                  name={editing ? 'checkmark-done' : 'create-outline'}
                  size={18}
                  color={editing ? accentColor : COLORS.textSecondary}
                />
              </Pressable>
              <Pressable onPress={onClose} style={styles.closeBtn}>
                <Ionicons name="close" size={20} color={COLORS.textSecondary} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            ref={scrollRef}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
            keyboardShouldPersistTaps="handled"
          >
            {editing ? (
              <View style={styles.editCard}>
                <Text style={styles.editHeading}>Edit Workout</Text>

                <View style={styles.editField}>
                  <Text style={styles.editLabel}>Workout Title</Text>
                  <TextInput
                    style={styles.editInput}
                    value={editTitle}
                    onChangeText={setEditTitle}
                    placeholder="Workout title"
                    placeholderTextColor={COLORS.textMuted}
                  />
                </View>

                {workout.app_id === 'pushup-100' || workout.reps != null ? (
                  <View style={styles.editField}>
                    <Text style={styles.editLabel}>Pushup Reps</Text>
                    <View style={styles.stepperRow}>
                      <Pressable
                        onPress={() => adjustReps(-5)}
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepBtnText}>-5</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => adjustReps(-1)}
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepBtnText}>-1</Text>
                      </Pressable>
                      <TextInput
                        style={[styles.editInput, styles.repsInput]}
                        value={editReps}
                        onChangeText={setEditReps}
                        keyboardType="number-pad"
                        placeholder="0"
                        placeholderTextColor={COLORS.textMuted}
                      />
                      <Pressable
                        onPress={() => adjustReps(1)}
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepBtnText}>+1</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => adjustReps(5)}
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepBtnText}>+5</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                <View style={styles.editDualRow}>
                  <View style={[styles.editField, { flex: 1 }]}>
                    <Text style={styles.editLabel}>Duration (min)</Text>
                    <TextInput
                      style={styles.editInput}
                      value={editDurationMin}
                      onChangeText={setEditDurationMin}
                      keyboardType="decimal-pad"
                      placeholder="0"
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>
                  {workout.app_id === 'c25k' && workout.running_sec != null ? (
                    <View style={[styles.editField, { flex: 1 }]}>
                      <Text style={styles.editLabel}>Running (min)</Text>
                      <TextInput
                        style={styles.editInput}
                        value={editRunningMin}
                        onChangeText={setEditRunningMin}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={COLORS.textMuted}
                      />
                    </View>
                  ) : null}
                </View>

                {editError ? (
                  <Text style={styles.coachErrorText}>{editError}</Text>
                ) : null}

                <View style={styles.editBtnRow}>
                  <Pressable
                    onPress={() => setEditing(false)}
                    disabled={saving}
                    style={styles.editCancelBtn}
                  >
                    <Text style={styles.editCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleSaveEdit()}
                    disabled={saving}
                    style={[
                      styles.editSaveBtn,
                      { backgroundColor: accentColor },
                      saving && { opacity: 0.7 },
                    ]}
                  >
                    {saving ? (
                      <ActivityIndicator size="small" color="#06121A" />
                    ) : (
                      <Text style={styles.editSaveText}>Save Changes</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : null}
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
                      {displayAvgHr ? `${displayAvgHr} bpm` : '—'}
                    </Text>
                    {displayMaxHr ? (
                      <Text style={styles.kpiSub}>Peak {displayMaxHr} bpm</Text>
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

                {hrSeries && hrSeries.length > 1 ? (
                  <HeartRateIntervalChart
                    hrSeries={hrSeries}
                    durationSec={effectiveDurationSec}
                    segments={c25kSegments}
                    observedMaxHr={displayMaxHr}
                    clippedFromSec={isClipped ? garmin.durationSec : null}
                  />
                ) : null}
              </View>
            ) : (
              <View style={styles.noGarminBox}>
                <Ionicons name="watch-outline" size={20} color={COLORS.textMuted} />
                <Text style={styles.noGarminText}>
                  No Garmin watch session linked to this workout yet.
                </Text>
              </View>
            )}

            {/* Coach Breakdown Card */}
            <View style={styles.coachCard}>
              <View style={styles.coachHeader}>
                <View style={styles.kpiIconRow}>
                  <Ionicons name="sparkles" size={15} color={accentColor} />
                  <Text style={styles.coachTitle}>Coach Breakdown</Text>
                </View>
                {coachInsight?.readinessTag ? (
                  <View
                    style={[
                      styles.readinessPill,
                      {
                        backgroundColor: `${accentColor}22`,
                        borderColor: `${accentColor}55`,
                      },
                    ]}
                  >
                    <Text style={[styles.readinessText, { color: accentColor }]}>
                      {coachInsight.readinessTag}
                    </Text>
                  </View>
                ) : null}
              </View>

              {coachInsight ? (
                <View style={styles.coachBody}>
                  <Text style={styles.coachHeadline}>{coachInsight.headline}</Text>

                  <View style={styles.coachBlock}>
                    <Text style={styles.coachBlockLabel}>Effort &amp; Zones</Text>
                    <Text style={styles.coachBlockText}>
                      {coachInsight.effortSummary}
                    </Text>
                  </View>

                  <View style={styles.coachBlock}>
                    <Text style={styles.coachBlockLabel}>Recovery &amp; Pacing</Text>
                    <Text style={styles.coachBlockText}>
                      {coachInsight.recoveryInsight}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.coachTipBox,
                      {
                        backgroundColor: `${accentColor}14`,
                        borderColor: `${accentColor}44`,
                      },
                    ]}
                  >
                    <Text style={[styles.coachTipLabel, { color: accentColor }]}>
                      Next Session
                    </Text>
                    <Text style={styles.coachBlockText}>
                      {coachInsight.nextSessionTip}
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.coachEmpty}>
                  <Text style={styles.coachEmptyText}>
                    Get personalized feedback on your heart rate zones, interval
                    recovery, and pacing for next time.
                  </Text>
                  <Pressable
                    onPress={() => void handleGenerateCoach()}
                    disabled={coachLoading}
                    style={({ pressed }) => [
                      styles.coachBtn,
                      {
                        borderColor: `${accentColor}55`,
                        backgroundColor: `${accentColor}1A`,
                      },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    {coachLoading ? (
                      <ActivityIndicator size="small" color={accentColor} />
                    ) : (
                      <Ionicons name="sparkles" size={15} color={accentColor} />
                    )}
                    <Text style={[styles.coachBtnText, { color: accentColor }]}>
                      {coachLoading
                        ? 'Analyzing workout…'
                        : 'Get Coach Breakdown'}
                    </Text>
                  </Pressable>
                  {coachError ? (
                    <Text style={styles.coachErrorText}>{coachError}</Text>
                  ) : null}
                </View>
              )}
            </View>

            {/* Delete Workout Action */}
            <Pressable
              onPress={handleDeletePress}
              disabled={deleting}
              style={({ pressed }) => [
                styles.deleteBtn,
                pressed && { opacity: 0.75 },
                deleting && { opacity: 0.5 },
              ]}
            >
              {deleting ? (
                <ActivityIndicator size="small" color="#FB7185" />
              ) : (
                <Ionicons name="trash-outline" size={16} color="#FB7185" />
              )}
              <Text style={styles.deleteBtnText}>
                {deleting ? 'Deleting…' : 'Delete Workout'}
              </Text>
            </Pressable>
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
        </View>
      </KeyboardAvoidingView>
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
    maxHeight: '90%',
    gap: 12,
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editCard: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  editHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  editField: {
    gap: 5,
  },
  editLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  editInput: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  repsInput: {
    flex: 1,
    textAlign: 'center',
  },
  editDualRow: {
    flexDirection: 'row',
    gap: 10,
  },
  editBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  editCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  editSaveBtn: {
    flex: 2,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editSaveText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#06121A',
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
    backgroundColor: 'rgba(251, 113, 133, 0.08)',
    marginTop: 2,
  },
  deleteBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FB7185',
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
  hrChartCard: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  hrChartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hrChartTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  hrHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  expandBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsRoot: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsRotated: {
    backgroundColor: COLORS.bg,
    paddingHorizontal: 28,
    paddingVertical: 18,
    justifyContent: 'space-between',
  },
  fsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  fsTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  fsClipped: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  fsStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  fsStatChip: {
    fontSize: 12,
    fontWeight: '800',
  },
  fsCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  hrPeakBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FB7185',
  },
  hrLegendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'center',
  },
  hrLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  hrLegendSwatch: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  hrLegendLine: {
    width: 12,
    height: 2.5,
    borderRadius: 2,
  },
  hrLegendText: {
    fontSize: 10,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  clippedNote: {
    fontSize: 10,
    color: COLORS.textMuted,
    fontStyle: 'italic',
  },
  intervalAvgRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  intervalAvgPill: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  intervalAvgVal: {
    fontSize: 14,
    fontWeight: '800',
  },
  intervalAvgLbl: {
    fontSize: 10,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  zonesBox: {
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 7,
  },
  zonesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  zonesTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  zonesSub: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  stackedZoneBar: {
    flexDirection: 'row',
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    marginBottom: 4,
    gap: 1,
  },
  zoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  zoneBadge: {
    width: 26,
    paddingVertical: 2,
    borderRadius: 6,
    alignItems: 'center',
  },
  zoneBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  zoneMeta: {
    width: 68,
  },
  zoneName: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  zoneRange: {
    fontSize: 9,
    color: COLORS.textMuted,
  },
  zoneBarTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  zoneBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  zoneTimeText: {
    width: 72,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  coachCard: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  coachHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  coachTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  readinessPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  readinessText: {
    fontSize: 10,
    fontWeight: '800',
  },
  coachBody: {
    gap: 10,
  },
  coachHeadline: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
    lineHeight: 20,
  },
  coachBlock: {
    gap: 2,
  },
  coachBlockLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: COLORS.textSecondary,
  },
  coachBlockText: {
    fontSize: 13,
    color: COLORS.textPrimary,
    lineHeight: 19,
  },
  coachTipBox: {
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    gap: 3,
  },
  coachTipLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  coachEmpty: {
    gap: 10,
  },
  coachEmptyText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  coachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  coachBtnText: {
    fontSize: 13,
    fontWeight: '800',
  },
  coachErrorText: {
    fontSize: 11,
    color: '#FB7185',
  },
});
