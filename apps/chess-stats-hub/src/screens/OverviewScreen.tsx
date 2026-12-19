import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ActivityHeatmap,
  RatingTrendChart,
  WdlBar,
  WeeklyWdlChart,
} from '../components/SvgCharts';
import {
  computeHeatmapCells,
  computeRatingSeries,
  computeSummary,
  computeTerminations,
  computeWeeklyWdl,
} from '../services/analytics';
import { CHESS_COLORS } from '../theme';
import type {
  ChessFilters,
  ChessGame,
  DateRangeFilter,
  TimeClass,
  TrackedAccount,
} from '../types';

export function OverviewScreen({
  accounts,
  games,
  filters,
  zenMode,
  isSampleMode,
  onChangeFilters,
  onOpenAddAccount,
  onLoadSample,
  onSyncLive,
}: {
  accounts: TrackedAccount[];
  games: ChessGame[];
  filters: ChessFilters;
  zenMode: boolean;
  isSampleMode: boolean;
  onChangeFilters: (next: Partial<ChessFilters>) => void;
  onOpenAddAccount: () => void;
  onLoadSample: () => void;
  onSyncLive: () => void;
}) {
  const summary = useMemo(() => computeSummary(games), [games]);
  const ratingSeries = useMemo(
    () => computeRatingSeries(games, accounts),
    [games, accounts]
  );
  const weeklyWdl = useMemo(() => computeWeeklyWdl(games, 10), [games]);
  const heatmap = useMemo(() => computeHeatmapCells(games, 12), [games]);
  const terminations = useMemo(() => computeTerminations(games), [games]);

  if (accounts.length === 0 && !isSampleMode) {
    return (
      <ScrollView
        contentContainerStyle={styles.emptyWrap}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.onboardingCard}>
          <View style={styles.onboardingIcon}>
            <Ionicons name="trophy" size={28} color={CHESS_COLORS.emerald} />
          </View>
          <Text style={styles.onboardingTitle}>
            Track Your Chess.com & Lichess Stats
          </Text>
          <Text style={styles.onboardingSub}>
            Add one or more Chess.com or Lichess usernames to unify your rating
            trends, openings, clock pacing, and tilt analytics. Sign in with
            Google in the Accounts tab to sync your tracked accounts across
            devices.
          </Text>
          <View style={styles.onboardingBtns}>
            <Pressable style={styles.primaryBtn} onPress={onOpenAddAccount}>
              <Ionicons name="person-add" size={16} color="#06120D" />
              <Text style={styles.primaryBtnText}>Add Chess Account</Text>
            </Pressable>
            <Pressable style={styles.secondaryBtn} onPress={onLoadSample}>
              <Ionicons
                name="sparkles"
                size={15}
                color={CHESS_COLORS.textSecondary}
              />
              <Text style={styles.secondaryBtnText}>Preview Sample Data</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    );
  }

  const timeOptions: Array<{ key: 'all' | TimeClass; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'rapid', label: 'Rapid' },
    { key: 'blitz', label: 'Blitz' },
    { key: 'bullet', label: 'Bullet' },
    { key: 'daily', label: 'Daily' },
  ];

  const rangeOptions: Array<{ key: DateRangeFilter; label: string }> = [
    { key: '7d', label: '7D' },
    { key: '30d', label: '30D' },
    { key: '90d', label: '90D' },
    { key: 'all', label: 'All' },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      {isSampleMode && (
        <View style={styles.sampleBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sampleTitle}>Sample Preview Mode</Text>
            <Text style={styles.sampleSub}>
              Showing demo games. Add your own account to view live stats.
            </Text>
          </View>
          <Pressable
            style={styles.sampleBtn}
            onPress={accounts.length > 0 ? onSyncLive : onOpenAddAccount}
          >
            <Text style={styles.sampleBtnText}>
              {accounts.length > 0 ? 'Sync Live' : 'Add Account'}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Accounts Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.accountsStrip}
      >
        {accounts.map((acc) => (
          <Pressable
            key={acc.id}
            onPress={() =>
              onChangeFilters({
                accountId: filters.accountId === acc.id ? 'all' : acc.id,
              })
            }
            style={[
              styles.accMiniCard,
              filters.accountId === acc.id && {
                borderColor: acc.color,
                backgroundColor: CHESS_COLORS.surfaceElevated,
              },
            ]}
          >
            <View style={styles.accMiniTop}>
              <View style={[styles.dot, { backgroundColor: acc.color }]} />
              <Text style={styles.accMiniName} numberOfLines={1}>
                {acc.username}
              </Text>
              <Text style={styles.accPlatformBadge}>
                {acc.platform === 'chesscom' ? 'CC' : 'LI'}
              </Text>
            </View>
            <Text style={styles.accMiniRatings}>
              {zenMode
                ? `${acc.gamesCount ?? 0} games`
                : `R ${acc.stats?.rapid ?? '—'} · B ${acc.stats?.blitz ?? '—'} · Bu ${acc.stats?.bullet ?? '—'}`}
            </Text>
            {acc.status === 'loading' && (
              <Text style={styles.accSyncNote}>
                Syncing {acc.syncProgress || '...'}
              </Text>
            )}
            {acc.status === 'error' && (
              <Text style={styles.accErrNote} numberOfLines={1}>
                {acc.errorMsg || 'Sync failed'}
              </Text>
            )}
          </Pressable>
        ))}
        <Pressable style={styles.addMiniCard} onPress={onOpenAddAccount}>
          <Ionicons name="add" size={20} color={CHESS_COLORS.emerald} />
          <Text style={styles.addMiniText}>Add</Text>
        </Pressable>
      </ScrollView>

      {/* Filters Row */}
      <View style={styles.filterCard}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {timeOptions.map((opt) => (
            <Pressable
              key={opt.key}
              onPress={() => onChangeFilters({ timeClass: opt.key })}
              style={[
                styles.chip,
                filters.timeClass === opt.key && styles.chipActive,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  filters.timeClass === opt.key && styles.chipTextActive,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
          <View style={styles.chipDivider} />
          {rangeOptions.map((opt) => (
            <Pressable
              key={opt.key}
              onPress={() => onChangeFilters({ dateRange: opt.key })}
              style={[
                styles.chip,
                filters.dateRange === opt.key && styles.chipActiveSky,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  filters.dateRange === opt.key && styles.chipTextActiveSky,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
          <View style={styles.chipDivider} />
          {(['all', 'white', 'black'] as const).map((col) => (
            <Pressable
              key={col}
              onPress={() => onChangeFilters({ color: col })}
              style={[
                styles.chip,
                filters.color === col && styles.chipActive,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  filters.color === col && styles.chipTextActive,
                ]}
              >
                {col === 'all' ? 'Both' : col === 'white' ? '♔ White' : '♚ Black'}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {/* KPI Grid */}
      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Games</Text>
          <Text style={styles.kpiVal}>{summary.total}</Text>
          <Text style={styles.kpiSub}>
            7d: {summary.w7}W-{summary.d7}D-{summary.l7}L
          </Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Win Rate</Text>
          <Text style={[styles.kpiVal, { color: CHESS_COLORS.emerald }]}>
            {summary.winRate}%
          </Text>
          <Text style={styles.kpiSub}>Score {summary.scoreRate}%</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>
            {zenMode ? 'Avg Accuracy' : 'Peak Rating'}
          </Text>
          <Text style={[styles.kpiVal, { color: CHESS_COLORS.sky }]}>
            {zenMode
              ? summary.avgAccuracy !== null
                ? `${summary.avgAccuracy}%`
                : '—'
              : summary.peakRating || '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {zenMode
              ? 'Zen Mode On'
              : summary.avgAccuracy !== null
                ? `Acc ${summary.avgAccuracy}%`
                : 'Rated peak'}
          </Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Win Streak</Text>
          <Text style={[styles.kpiVal, { color: CHESS_COLORS.amber }]}>
            {summary.bestStreak}
          </Text>
          <Text style={styles.kpiSub}>Current: {summary.currentStreak}</Text>
        </View>
      </View>

      {/* W/D/L Summary Bar */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Record Split</Text>
          <Text style={styles.cardMeta}>
            {summary.wins}W · {summary.draws}D · {summary.losses}L
          </Text>
        </View>
        <WdlBar
          wins={summary.wins}
          draws={summary.draws}
          losses={summary.losses}
        />
      </View>

      {/* Rating Trend Chart */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Rating Progression</Text>
          <Text style={styles.cardMeta}>Rated games</Text>
        </View>
        <RatingTrendChart series={ratingSeries} zenMode={zenMode} />
      </View>

      {/* Weekly W/D/L */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Weekly Volume & Results</Text>
          <Text style={styles.cardMeta}>Last {weeklyWdl.length} weeks</Text>
        </View>
        <WeeklyWdlChart buckets={weeklyWdl} />
      </View>

      {/* Activity Heatmap */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>12-Week Activity Heatmap</Text>
          <Text style={styles.cardMeta}>Daily net W-L</Text>
        </View>
        <ActivityHeatmap cells={heatmap} />
      </View>

      {/* Termination Breakdown */}
      {terminations.length > 0 && (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>How Games End</Text>
            <Text style={styles.cardMeta}>Wins vs Losses</Text>
          </View>
          {terminations.map((t) => (
            <View key={t.kind} style={styles.termRow}>
              <View style={styles.termTop}>
                <Text style={styles.termLabel}>{t.label}</Text>
                <Text style={styles.termCount}>
                  {t.wins}W · {t.draws}D · {t.losses}L ({t.total})
                </Text>
              </View>
              <WdlBar wins={t.wins} draws={t.draws} losses={t.losses} />
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 14,
    paddingBottom: 32,
    gap: 12,
  },
  emptyWrap: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 18,
  },
  onboardingCard: {
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    padding: 22,
    alignItems: 'center',
  },
  onboardingIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: CHESS_COLORS.emeraldSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  onboardingTitle: {
    color: CHESS_COLORS.text,
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  onboardingSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 20,
  },
  onboardingBtns: {
    width: '100%',
    gap: 10,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: CHESS_COLORS.emerald,
    paddingVertical: 13,
    borderRadius: 12,
  },
  primaryBtnText: {
    color: '#06120D',
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    paddingVertical: 12,
    borderRadius: 12,
  },
  secondaryBtnText: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  sampleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: CHESS_COLORS.amberSoft,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.4)',
    borderRadius: 14,
    padding: 12,
  },
  sampleTitle: {
    color: CHESS_COLORS.amber,
    fontSize: 13,
    fontWeight: '700',
  },
  sampleSub: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  sampleBtn: {
    backgroundColor: CHESS_COLORS.emerald,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  sampleBtnText: {
    color: '#06120D',
    fontSize: 12,
    fontWeight: '700',
  },
  accountsStrip: {
    gap: 8,
    paddingRight: 4,
  },
  accMiniCard: {
    backgroundColor: CHESS_COLORS.surface,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 155,
  },
  accMiniTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  accMiniName: {
    color: CHESS_COLORS.text,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  accPlatformBadge: {
    color: CHESS_COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
    backgroundColor: CHESS_COLORS.surfaceHover,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  accMiniRatings: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  accSyncNote: {
    color: CHESS_COLORS.sky,
    fontSize: 10,
    marginTop: 3,
  },
  accErrNote: {
    color: CHESS_COLORS.rose,
    fontSize: 10,
    marginTop: 3,
  },
  addMiniCard: {
    backgroundColor: CHESS_COLORS.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: CHESS_COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMiniText: {
    color: CHESS_COLORS.emerald,
    fontSize: 11,
    fontWeight: '700',
  },
  filterCard: {
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: CHESS_COLORS.borderSubtle,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  chipActive: {
    backgroundColor: CHESS_COLORS.emeraldSoft,
    borderColor: CHESS_COLORS.emerald,
  },
  chipActiveSky: {
    backgroundColor: CHESS_COLORS.skySoft,
    borderColor: CHESS_COLORS.sky,
  },
  chipText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextActive: {
    color: CHESS_COLORS.emerald,
    fontWeight: '700',
  },
  chipTextActiveSky: {
    color: CHESS_COLORS.sky,
    fontWeight: '700',
  },
  chipDivider: {
    width: 1,
    height: 18,
    backgroundColor: CHESS_COLORS.border,
    marginHorizontal: 2,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.3%',
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    padding: 13,
  },
  kpiLabel: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  kpiVal: {
    color: CHESS_COLORS.text,
    fontSize: 24,
    fontWeight: '800',
    marginTop: 4,
  },
  kpiSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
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
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardTitle: {
    color: CHESS_COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  cardMeta: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  termRow: {
    marginBottom: 10,
  },
  termTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  termLabel: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  termCount: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
});
