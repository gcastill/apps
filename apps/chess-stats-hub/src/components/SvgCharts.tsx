import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Line,
  Polyline,
  Rect,
  Text as SvgText,
} from 'react-native-svg';
import type {
  HeatmapCell,
  RatingSeriesLine,
  WeeklyWdlBucket,
} from '../services/analytics';
import { CHESS_COLORS } from '../theme';

export function RatingTrendChart({
  series,
  zenMode,
}: {
  series: RatingSeriesLine[];
  zenMode: boolean;
}) {
  if (zenMode) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyTitle}>Zen Mode Active</Text>
        <Text style={styles.emptySub}>
          Ratings are hidden so you can focus on accuracy, openings, and process.
        </Text>
      </View>
    );
  }

  const allPts = series.flatMap((s) => s.points);
  if (allPts.length < 2) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyTitle}>Not enough rated games yet</Text>
        <Text style={styles.emptySub}>
          Sync an account with at least 2 rated games to see your rating trend.
        </Text>
      </View>
    );
  }

  const width = 320;
  const height = 170;
  const padL = 40;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minX = Math.min(...allPts.map((p) => p.x));
  const maxX = Math.max(...allPts.map((p) => p.x));
  const rawMinY = Math.min(...allPts.map((p) => p.y));
  const rawMaxY = Math.max(...allPts.map((p) => p.y));
  const ySpan = Math.max(40, rawMaxY - rawMinY);
  const minY = Math.floor((rawMinY - ySpan * 0.1) / 10) * 10;
  const maxY = Math.ceil((rawMaxY + ySpan * 0.1) / 10) * 10;
  const xSpan = Math.max(1, maxX - minX);

  const mapX = (x: number) => padL + ((x - minX) / xSpan) * plotW;
  const mapY = (y: number) =>
    padT + plotH - ((y - minY) / Math.max(1, maxY - minY)) * plotH;

  const yTicks = [minY, Math.round((minY + maxY) / 2), maxY];

  return (
    <View>
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {yTicks.map((t, idx) => {
          const y = mapY(t);
          return (
            <React.Fragment key={idx}>
              <Line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke={CHESS_COLORS.borderSubtle}
                strokeWidth={1}
              />
              <SvgText
                x={padL - 6}
                y={y + 4}
                fill={CHESS_COLORS.textMuted}
                fontSize={10}
                textAnchor="end"
              >
                {t}
              </SvgText>
            </React.Fragment>
          );
        })}

        {series.map((line) => {
          const ptsStr = line.points
            .map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.y).toFixed(1)}`)
            .join(' ');
          const last = line.points[line.points.length - 1];
          return (
            <React.Fragment key={line.accountId}>
              <Polyline
                points={ptsStr}
                fill="none"
                stroke={line.color}
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {last && (
                <Circle
                  cx={mapX(last.x)}
                  cy={mapY(last.y)}
                  r={4}
                  fill={line.color}
                />
              )}
            </React.Fragment>
          );
        })}
      </Svg>

      <View style={styles.legendRow}>
        {series.map((s) => (
          <View key={s.accountId} style={styles.legendChip}>
            <View style={[styles.legendDot, { backgroundColor: s.color }]} />
            <Text style={styles.legendText}>
              {s.label}: <Text style={styles.legendBold}>{s.latest}</Text> (Peak{' '}
              {s.peak})
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function WeeklyWdlChart({ buckets }: { buckets: WeeklyWdlBucket[] }) {
  if (buckets.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptySub}>No weekly game data yet.</Text>
      </View>
    );
  }

  const width = 320;
  const height = 148;
  const padL = 10;
  const padR = 10;
  const padT = 12;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxTotal = Math.max(1, ...buckets.map((b) => b.total));
  const slotW = plotW / buckets.length;
  const barW = Math.min(24, Math.max(10, slotW * 0.62));

  return (
    <View>
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {buckets.map((b, i) => {
          const x = padL + i * slotW + (slotW - barW) / 2;
          const totalH = (b.total / maxTotal) * plotH;
          const winH = (b.wins / maxTotal) * plotH;
          const drawH = (b.draws / maxTotal) * plotH;
          const lossH = Math.max(0, totalH - winH - drawH);

          const yWin = padT + plotH - winH;
          const yDraw = yWin - drawH;
          const yLoss = yDraw - lossH;

          return (
            <React.Fragment key={b.label + i}>
              {lossH > 0 && (
                <Rect
                  x={x}
                  y={yLoss}
                  width={barW}
                  height={lossH}
                  rx={2}
                  fill={CHESS_COLORS.rose}
                />
              )}
              {drawH > 0 && (
                <Rect
                  x={x}
                  y={yDraw}
                  width={barW}
                  height={drawH}
                  fill={CHESS_COLORS.slate}
                />
              )}
              {winH > 0 && (
                <Rect
                  x={x}
                  y={yWin}
                  width={barW}
                  height={winH}
                  rx={2}
                  fill={CHESS_COLORS.emerald}
                />
              )}
              {(buckets.length <= 6 || i % 2 === 0 || i === buckets.length - 1) && (
                <SvgText
                  x={x + barW / 2}
                  y={height - 6}
                  fill={CHESS_COLORS.textMuted}
                  fontSize={9}
                  textAnchor="middle"
                >
                  {b.label}
                </SvgText>
              )}
            </React.Fragment>
          );
        })}
      </Svg>

      <View style={styles.legendRow}>
        <View style={styles.legendChip}>
          <View style={[styles.legendDot, { backgroundColor: CHESS_COLORS.emerald }]} />
          <Text style={styles.legendText}>Wins</Text>
        </View>
        <View style={styles.legendChip}>
          <View style={[styles.legendDot, { backgroundColor: CHESS_COLORS.slate }]} />
          <Text style={styles.legendText}>Draws</Text>
        </View>
        <View style={styles.legendChip}>
          <View style={[styles.legendDot, { backgroundColor: CHESS_COLORS.rose }]} />
          <Text style={styles.legendText}>Losses</Text>
        </View>
      </View>
    </View>
  );
}

export function ActivityHeatmap({ cells }: { cells: HeatmapCell[] }) {
  const cols = Math.ceil(cells.length / 7);
  const cellSize = 14;
  const gap = 4;
  const width = cols * (cellSize + gap);
  const height = 7 * (cellSize + gap);

  const cellColor = (c: HeatmapCell) => {
    if (c.games === 0) return CHESS_COLORS.surfaceHover;
    if (c.net > 1) return '#10B981';
    if (c.net > 0) return '#059669';
    if (c.net === 0) return '#38BDF8';
    if (c.net === -1) return '#F43F5E';
    return '#E11D48';
  };

  return (
    <View>
      <Svg
        width="100%"
        height={132}
        viewBox={`0 0 ${Math.max(width, 100)} ${height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {cells.map((c, idx) => {
          const col = Math.floor(idx / 7);
          const row = idx % 7;
          return (
            <Rect
              key={c.dateKey}
              x={col * (cellSize + gap)}
              y={row * (cellSize + gap)}
              width={cellSize}
              height={cellSize}
              rx={3}
              fill={cellColor(c)}
            />
          );
        })}
      </Svg>
      <View style={styles.legendRow}>
        <View style={styles.legendChip}>
          <View style={[styles.legendDot, { backgroundColor: CHESS_COLORS.surfaceHover }]} />
          <Text style={styles.legendText}>Rest</Text>
        </View>
        <View style={styles.legendChip}>
          <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
          <Text style={styles.legendText}>Net +</Text>
        </View>
        <View style={styles.legendChip}>
          <View style={[styles.legendDot, { backgroundColor: '#38BDF8' }]} />
          <Text style={styles.legendText}>Even</Text>
        </View>
        <View style={styles.legendChip}>
          <View style={[styles.legendDot, { backgroundColor: '#F43F5E' }]} />
          <Text style={styles.legendText}>Net −</Text>
        </View>
      </View>
    </View>
  );
}

export function WdlBar({
  wins,
  draws,
  losses,
}: {
  wins: number;
  draws: number;
  losses: number;
}) {
  const total = Math.max(1, wins + draws + losses);
  return (
    <View style={styles.wdlTrack}>
      {wins > 0 && (
        <View
          style={{
            flex: wins / total,
            backgroundColor: CHESS_COLORS.emerald,
          }}
        />
      )}
      {draws > 0 && (
        <View
          style={{
            flex: draws / total,
            backgroundColor: CHESS_COLORS.slate,
          }}
        />
      )}
      {losses > 0 && (
        <View
          style={{
            flex: losses / total,
            backgroundColor: CHESS_COLORS.rose,
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  emptyBox: {
    paddingVertical: 22,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 4,
  },
  emptySub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  legendChip: {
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
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  legendBold: {
    color: CHESS_COLORS.text,
    fontWeight: '700',
  },
  wdlTrack: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
    flexDirection: 'row',
    backgroundColor: CHESS_COLORS.surfaceHover,
  },
});
