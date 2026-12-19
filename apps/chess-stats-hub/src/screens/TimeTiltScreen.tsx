import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { computeTimeAndTilt } from '../services/analytics';
import { formatDuration, formatMoveSeconds } from '../services/timeStats';
import { CHESS_COLORS } from '../theme';
import type { ChessGame } from '../types';

export function TimeTiltScreen({ games }: { games: ChessGame[] }) {
  const stats = useMemo(() => computeTimeAndTilt(games), [games]);
  const thinkPct =
    stats.myThinkSec + stats.oppWaitSec > 0
      ? Math.round(
          (stats.myThinkSec / (stats.myThinkSec + stats.oppWaitSec)) * 100
        )
      : 50;

  const tiltDelta = Math.round(
    (stats.afterLoss.winRate - stats.afterWin.winRate) * 10
  ) / 10;

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      {/* Time Spent Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Time at the Board</Text>
          <Text style={styles.cardMeta}>
            {stats.clockGamesCount} clocked games
          </Text>
        </View>

        <View style={styles.statRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>
              {formatDuration(stats.totalTrackedSec)}
            </Text>
            <Text style={styles.statLbl}>Total Played</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: CHESS_COLORS.emerald }]}>
              {formatDuration(stats.myThinkSec)}
            </Text>
            <Text style={styles.statLbl}>Thinking ({thinkPct}%)</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: CHESS_COLORS.sky }]}>
              {formatMoveSeconds(stats.avgSecPerMove)}
            </Text>
            <Text style={styles.statLbl}>Avg / Move</Text>
          </View>
        </View>

        {/* Think vs Wait Bar */}
        <View style={styles.splitTrack}>
          <View
            style={{
              flex: Math.max(1, stats.myThinkSec),
              backgroundColor: CHESS_COLORS.emerald,
            }}
          />
          <View
            style={{
              flex: Math.max(1, stats.oppWaitSec),
              backgroundColor: CHESS_COLORS.sky,
            }}
          />
        </View>
        <View style={styles.splitLabels}>
          <Text style={styles.splitTxt}>
            My Thinking: {formatDuration(stats.myThinkSec)}
          </Text>
          <Text style={styles.splitTxt}>
            Waiting: {formatDuration(stats.oppWaitSec)}
          </Text>
        </View>

        {/* Phase Pacing */}
        <View style={styles.phaseGrid}>
          {(
            [
              { label: 'Opening (1–10)', sec: stats.phaseAvgSec[0] },
              { label: 'Middlegame (11–30)', sec: stats.phaseAvgSec[1] },
              { label: 'Endgame (31+)', sec: stats.phaseAvgSec[2] },
            ] as const
          ).map((p) => (
            <View key={p.label} style={styles.phaseCell}>
              <Text style={styles.phaseLbl}>{p.label}</Text>
              <Text style={styles.phaseVal}>
                {formatMoveSeconds(p.sec)}
                {p.sec > 0 ? '/mv' : ''}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Tilt Detector */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Tilt Detector</Text>
          <Text style={styles.cardMeta}>Games within 45 min</Text>
        </View>

        <View style={styles.tiltGrid}>
          <View style={styles.tiltBox}>
            <Text style={styles.tiltLbl}>After a Win</Text>
            <Text style={[styles.tiltVal, { color: CHESS_COLORS.emerald }]}>
              {stats.afterWin.games > 0 ? `${stats.afterWin.winRate}%` : '—'}
            </Text>
            <Text style={styles.tiltSub}>
              {stats.afterWin.wins}/{stats.afterWin.games} won
            </Text>
          </View>
          <View style={styles.tiltBox}>
            <Text style={styles.tiltLbl}>After a Loss</Text>
            <Text
              style={[
                styles.tiltVal,
                {
                  color:
                    stats.afterLoss.games > 0 && tiltDelta <= -8
                      ? CHESS_COLORS.rose
                      : CHESS_COLORS.sky,
                },
              ]}
            >
              {stats.afterLoss.games > 0 ? `${stats.afterLoss.winRate}%` : '—'}
            </Text>
            <Text style={styles.tiltSub}>
              {stats.afterLoss.wins}/{stats.afterLoss.games} won
            </Text>
          </View>
        </View>

        {stats.afterWin.games >= 3 && stats.afterLoss.games >= 3 && (
          <Text style={styles.tiltInsight}>
            {tiltDelta <= -8
              ? `Heads up: your win rate drops ${Math.abs(tiltDelta)}% immediately after a loss. Try a 5-minute break after tough losses!`
              : tiltDelta >= 5
                ? `Strong bounce-back! You score +${tiltDelta}% higher right after a loss.`
                : 'Steady composure — your results stay consistent after both wins and losses.'}
          </Text>
        )}
      </View>

      {/* Time of Day */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Performance by Time of Day</Text>
          <Text style={styles.cardMeta}>Local time</Text>
        </View>
        {stats.timeOfDay.map((b) => (
          <View key={b.label} style={styles.barRow}>
            <View style={styles.barTop}>
              <Text style={styles.barLabel}>{b.label}</Text>
              <Text style={styles.barMeta}>
                {b.games > 0 ? `${b.winRate}% (${b.games})` : 'No games'}
              </Text>
            </View>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${Math.min(100, b.winRate)}%`,
                    backgroundColor:
                      b.winRate >= 55
                        ? CHESS_COLORS.emerald
                        : b.winRate >= 45
                          ? CHESS_COLORS.sky
                          : CHESS_COLORS.rose,
                  },
                ]}
              />
            </View>
          </View>
        ))}
      </View>

      {/* Day of Week */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Performance by Day of Week</Text>
          <Text style={styles.cardMeta}>Win %</Text>
        </View>
        {stats.dayOfWeek.map((b) => (
          <View key={b.label} style={styles.barRow}>
            <View style={styles.barTop}>
              <Text style={styles.barLabel}>{b.label}</Text>
              <Text style={styles.barMeta}>
                {b.games > 0 ? `${b.winRate}% (${b.games})` : '—'}
              </Text>
            </View>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${Math.min(100, b.winRate)}%`,
                    backgroundColor:
                      b.winRate >= 55
                        ? CHESS_COLORS.emerald
                        : b.winRate >= 45
                          ? CHESS_COLORS.amber
                          : CHESS_COLORS.rose,
                  },
                ]}
              />
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 14,
    paddingBottom: 32,
    gap: 12,
  },
  card: {
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    padding: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardTitle: {
    color: CHESS_COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  cardMeta: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  statBox: {
    flex: 1,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderRadius: 12,
    padding: 10,
  },
  statVal: {
    color: CHESS_COLORS.text,
    fontSize: 16,
    fontWeight: '800',
  },
  statLbl: {
    color: CHESS_COLORS.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  splitTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    flexDirection: 'row',
    backgroundColor: CHESS_COLORS.surfaceHover,
  },
  splitLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 5,
    marginBottom: 12,
  },
  splitTxt: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  phaseGrid: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: CHESS_COLORS.borderSubtle,
  },
  phaseCell: {
    flex: 1,
    alignItems: 'center',
  },
  phaseLbl: {
    color: CHESS_COLORS.textMuted,
    fontSize: 10,
    textAlign: 'center',
  },
  phaseVal: {
    color: CHESS_COLORS.text,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 3,
  },
  tiltGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  tiltBox: {
    flex: 1,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
  },
  tiltLbl: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  tiltVal: {
    fontSize: 24,
    fontWeight: '800',
    marginTop: 4,
  },
  tiltSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  tiltInsight: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: CHESS_COLORS.borderSubtle,
  },
  barRow: {
    marginBottom: 10,
  },
  barTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  barLabel: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  barMeta: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  barTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: CHESS_COLORS.surfaceHover,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
});
