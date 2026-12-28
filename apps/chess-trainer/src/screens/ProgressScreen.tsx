import { Ionicons } from '@expo/vector-icons';
import {
  buildLichessAnalysisUrl,
  getTierRating,
  VISION_TIERS,
  type VisionProgress,
  type VisionRecentAttempt,
  type VisionTierId,
} from '@gcastill/chess-core';
import React, { useMemo, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export interface ProgressScreenProps {
  progress: VisionProgress;
  tierCounts: Record<string, number>;
  onTrainTier: (tier: VisionTierId) => void;
  onReplayAttempt: (attempt: VisionRecentAttempt) => void;
}

type HistoryFilter = 'all' | 'correct' | 'missed';

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'just now';
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

function formatPlayedUci(uci?: string): string {
  if (!uci || uci.length < 4) return '';
  return `${uci.slice(0, 2)}→${uci.slice(2, 4)}`;
}

export const ProgressScreen: React.FC<ProgressScreenProps> = ({
  progress,
  tierCounts,
  onTrainTier,
  onReplayAttempt,
}) => {
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');

  const accuracy =
    progress.totalAttempts > 0
      ? Math.round((progress.totalSolved / progress.totalAttempts) * 100)
      : 0;

  const totalMissed = Math.max(0, progress.totalAttempts - progress.totalSolved);

  const filteredHistory: VisionRecentAttempt[] = useMemo(() => {
    const items = progress.recentAttempts ?? [];
    if (historyFilter === 'correct') return items.filter((a) => a.solved);
    if (historyFilter === 'missed') return items.filter((a) => !a.solved);
    return items;
  }, [progress.recentAttempts, historyFilter]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      {/* Top KPI Grid */}
      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>T{progress.activeTier} Rating</Text>
          <Text style={[styles.kpiValue, { color: '#10B981' }]}>
            {getTierRating(progress, progress.activeTier).rating}
          </Text>
          <Text style={styles.kpiSub}>
            Peak {getTierRating(progress, progress.activeTier).peakRating}
          </Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Accuracy</Text>
          <Text style={styles.kpiValue}>{accuracy}%</Text>
          <Text style={styles.kpiSub}>
            {progress.totalSolved} ✓ · {totalMissed} ✗
          </Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Best Streak</Text>
          <Text style={[styles.kpiValue, { color: '#F59E0B' }]}>
            {progress.bestStreak}
          </Text>
          <Text style={styles.kpiSub}>Current {progress.currentStreak}</Text>
        </View>
      </View>

      {/* Puzzle History (Correct vs. Missed) */}
      <View style={styles.section}>
        <View style={styles.historyHeaderRow}>
          <Text style={styles.sectionTitle}>Puzzle History</Text>
          <Text style={styles.historyCountText}>
            {(progress.recentAttempts ?? []).length} recent
          </Text>
        </View>

        {/* Correct vs. Incorrect Split Bar */}
        {progress.totalAttempts > 0 ? (
          <View style={styles.splitBarWrap}>
            <View
              style={[
                styles.splitBarCorrect,
                { flex: Math.max(0.01, progress.totalSolved) },
              ]}
            />
            {totalMissed > 0 ? (
              <View
                style={[styles.splitBarMissed, { flex: totalMissed }]}
              />
            ) : null}
          </View>
        ) : null}

        {/* Filter Pills */}
        <View style={styles.filterRow}>
          {(
            [
              {
                key: 'all',
                label: `All (${(progress.recentAttempts ?? []).length})`,
              },
              {
                key: 'correct',
                label: `Correct (${
                  (progress.recentAttempts ?? []).filter((a) => a.solved).length
                })`,
              },
              {
                key: 'missed',
                label: `Missed (${
                  (progress.recentAttempts ?? []).filter((a) => !a.solved)
                    .length
                })`,
              },
            ] as const
          ).map((f) => {
            const active = historyFilter === f.key;
            return (
              <Pressable
                key={f.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setHistoryFilter(f.key)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {filteredHistory.length === 0 ? (
          <View style={styles.emptyHistoryCard}>
            <Ionicons name="time-outline" size={22} color="#64748B" />
            <Text style={styles.emptyHistoryText}>
              {historyFilter === 'all'
                ? 'No puzzles attempted yet. Solve a puzzle in the Train tab to build your history.'
                : `No ${historyFilter} puzzles in recent history yet.`}
            </Text>
          </View>
        ) : (
          <View style={styles.historyList}>
            {filteredHistory.map((item, idx) => {
              const sec = (item.elapsedMs / 1000).toFixed(1);
              const playedText = formatPlayedUci(item.playedUci);
              return (
                <View
                  key={`${item.puzzleId}-${item.at}-${idx}`}
                  style={[
                    styles.historyItem,
                    item.solved
                      ? styles.historyItemCorrect
                      : styles.historyItemMissed,
                  ]}
                >
                  <View style={styles.historyTopRow}>
                    <View style={styles.historyStatusRow}>
                      <Ionicons
                        name={
                          item.solved ? 'checkmark-circle' : 'close-circle'
                        }
                        size={18}
                        color={item.solved ? '#10B981' : '#EF4444'}
                      />
                      <Text
                        style={[
                          styles.historyStatusText,
                          { color: item.solved ? '#34D399' : '#F87171' },
                        ]}
                      >
                        {item.solved ? 'Correct' : 'Missed'}
                      </Text>
                      <View style={styles.historyMetaBadge}>
                        <Text style={styles.historyMetaBadgeText}>
                          T{item.tier} · {item.plyDepth}-ply · #
                          {item.puzzleId.replace(/^lichess_/, '')}
                        </Text>
                      </View>
                      {item.usedHint ? (
                        <View style={styles.hintBadge}>
                          <Text style={styles.hintBadgeText}>Hint</Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.historyRightMeta}>
                      <Text
                        style={[
                          styles.historyDelta,
                          {
                            color:
                              item.ratingDelta >= 0 ? '#34D399' : '#F87171',
                          },
                        ]}
                      >
                        {item.ratingDelta >= 0
                          ? `+${item.ratingDelta}`
                          : item.ratingDelta}
                      </Text>
                      <Text style={styles.historyTime}>
                        {sec}s · {formatRelativeTime(item.at)}
                      </Text>
                    </View>
                  </View>

                  {item.movesSan && item.movesSan.length > 0 ? (
                    <Text style={styles.historyMoves}>
                      Sequence: {item.movesSan.join(' → ')}
                    </Text>
                  ) : null}

                  <Text style={styles.historyAnswerLine}>
                    {item.solved
                      ? item.solutionSan
                        ? `Played ${item.solutionSan}`
                        : `Solved ${item.puzzleId}`
                      : `${
                          playedText ? `You played ${playedText} · ` : ''
                        }Best: ${item.solutionSan ?? item.puzzleId}`}
                  </Text>

                  {!item.solved && item.explanation ? (
                    <Text style={styles.historyExplanation}>
                      {item.explanation}
                    </Text>
                  ) : null}

                  {/* Per-puzzle depth progress + Replay button (only for encountered puzzles) */}
                  <View style={styles.historyFooterRow}>
                    <View style={styles.historyDepthChips}>
                      {Object.entries(
                        progress.puzzleProgress?.[item.puzzleId] ?? {}
                      )
                        .sort((a, b) => Number(a[0]) - Number(b[0]))
                        .map(([plyKey, rec]) => {
                          const ok = rec.solved > 0;
                          return (
                            <View
                              key={plyKey}
                              style={[
                                styles.depthChip,
                                ok
                                  ? styles.depthChipSolved
                                  : styles.depthChipMissed,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.depthChipText,
                                  { color: ok ? '#34D399' : '#F87171' },
                                ]}
                              >
                                {plyKey}p {ok ? '✓' : '✗'}
                              </Text>
                            </View>
                          );
                        })}
                    </View>

                    {item.startFen &&
                    item.movesSan &&
                    item.movesSan.length > 0 &&
                    item.solutionUci ? (
                      <View style={styles.historyActionBtns}>
                        <Pressable
                          style={styles.lichessSmallBtn}
                          onPress={() => {
                            const url = buildLichessAnalysisUrl(
                              item.startFen!,
                              item.sideToMove ?? 'w'
                            );
                            if (
                              Platform.OS === 'web' &&
                              typeof window !== 'undefined'
                            ) {
                              window.open(url, '_blank', 'noopener,noreferrer');
                            } else {
                              Linking.openURL(url).catch(() => {});
                            }
                          }}
                        >
                          <Ionicons
                            name="open-outline"
                            size={13}
                            color="#CBD5E1"
                          />
                          <Text style={styles.lichessSmallText}>Lichess</Text>
                        </Pressable>
                        <Pressable
                          style={styles.replayAttemptBtn}
                          onPress={() => onReplayAttempt(item)}
                        >
                          <Ionicons name="refresh" size={13} color="#38BDF8" />
                          <Text style={styles.replayAttemptText}>Replay</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Tier Progression Ladder */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Board Vision Curriculum</Text>
        <Text style={styles.sectionSub}>
          Master clean solves at ≥70% accuracy to unlock deeper visualization
          tiers.
        </Text>

        {VISION_TIERS.map((tier) => {
          const unlocked = tier.id <= progress.unlockedTier;
          const active = tier.id === progress.activeTier;
          const stats = progress.tierStats[String(tier.id)] ?? {
            attempts: 0,
            solved: 0,
            cleanSolved: 0,
          };
          const acc =
            stats.attempts > 0
              ? Math.round((stats.solved / stats.attempts) * 100)
              : null;

          const nextTier = VISION_TIERS.find((t) => t.id === tier.id + 1);
          const nextReq = nextTier?.unlockRequirement;
          const progressPct = nextReq
            ? Math.min(
                100,
                Math.round(
                  (stats.cleanSolved / nextReq.previousTierSolves) * 100
                )
              )
            : stats.solved > 0
            ? 100
            : 0;

          const availableCount = tierCounts[String(tier.id)] ?? 0;
          const tierRating = getTierRating(progress, tier.id);

          return (
            <View
              key={tier.id}
              style={[
                styles.tierCard,
                active && styles.tierCardActive,
                !unlocked && styles.tierCardLocked,
              ]}
            >
              <View style={styles.tierHeader}>
                <View style={{ flex: 1 }}>
                  <View style={styles.tierTitleRow}>
                    <Ionicons
                      name={unlocked ? 'eye' : 'lock-closed'}
                      size={16}
                      color={
                        active ? '#10B981' : unlocked ? '#94A3B8' : '#475569'
                      }
                    />
                    <Text style={styles.tierName}>{tier.name}</Text>
                    <View style={styles.tierRatingPill}>
                      <Text style={styles.tierRatingPillText}>
                        {stats.attempts > 0 ? tierRating.rating : '1000'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.tierSub}>{tier.subtitle}</Text>
                </View>

                {unlocked ? (
                  <Pressable
                    style={[styles.trainBtn, active && styles.trainBtnActive]}
                    onPress={() => onTrainTier(tier.id)}
                  >
                    <Text
                      style={[
                        styles.trainBtnText,
                        active && styles.trainBtnTextActive,
                      ]}
                    >
                      {active ? 'Active' : 'Train'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.tierMetaRow}>
                <Text style={styles.tierMeta}>
                  {stats.cleanSolved} clean · {stats.solved}/{stats.attempts}{' '}
                  solved{acc !== null ? ` (${acc}%)` : ''}
                </Text>
                <Text style={styles.tierMeta}>{availableCount} puzzles</Text>
              </View>

              {unlocked && nextReq ? (
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${progressPct}%` },
                    ]}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      {/* Accuracy & Speed by Ply Depth */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Performance by Depth</Text>
        <View style={styles.plyCard}>
          {[1, 2, 3, 4, 5].map((ply) => {
            const stat = progress.plyStats[String(ply)];
            const attempts = stat?.attempts ?? 0;
            const solved = stat?.solved ?? 0;
            const pct =
              attempts > 0 ? Math.round((solved / attempts) * 100) : 0;
            const avgSec =
              attempts > 0
                ? (stat.totalElapsedMs / attempts / 1000).toFixed(1)
                : '—';
            return (
              <View key={ply} style={styles.plyRow}>
                <Text style={styles.plyLabel}>{ply}-Ply</Text>
                <View style={styles.plyBarWrap}>
                  <View style={[styles.plyBarFill, { width: `${pct}%` }]} />
                </View>
                <Text style={styles.plyStatText}>
                  {attempts > 0 ? `${pct}% · ${avgSec}s` : 'No data'}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  container: {
    padding: 14,
    paddingBottom: 32,
    gap: 18,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 14,
    padding: 12,
    gap: 2,
  },
  kpiLabel: {
    color: '#94A3B8',
    fontSize: 11.5,
    fontWeight: '700',
  },
  kpiValue: {
    color: '#F8FAFC',
    fontSize: 22,
    fontWeight: '900',
  },
  kpiSub: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
  },
  sectionSub: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 18,
  },
  historyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyCountText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
  splitBarWrap: {
    flexDirection: 'row',
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#1E293B',
    gap: 2,
  },
  splitBarCorrect: {
    backgroundColor: '#10B981',
  },
  splitBarMissed: {
    backgroundColor: '#EF4444',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: '#10B981',
  },
  filterChipText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: '#34D399',
  },
  emptyHistoryCard: {
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 14,
    padding: 18,
    alignItems: 'center',
    gap: 8,
  },
  emptyHistoryText: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  historyList: {
    gap: 8,
  },
  historyItem: {
    backgroundColor: '#111822',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 5,
  },
  historyItemCorrect: {
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  historyItemMissed: {
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  historyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  historyStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  historyStatusText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  historyMetaBadge: {
    backgroundColor: '#1E293B',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  historyMetaBadgeText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '700',
  },
  hintBadge: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  hintBadgeText: {
    color: '#7DD3FC',
    fontSize: 10.5,
    fontWeight: '700',
  },
  historyRightMeta: {
    alignItems: 'flex-end',
  },
  historyDelta: {
    fontSize: 13,
    fontWeight: '800',
  },
  historyTime: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
  },
  historyMoves: {
    color: '#94A3B8',
    fontSize: 12.5,
    fontWeight: '700',
  },
  historyAnswerLine: {
    color: '#F1F5F9',
    fontSize: 13,
    fontWeight: '700',
  },
  historyExplanation: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  historyFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    gap: 8,
  },
  historyDepthChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    flex: 1,
  },
  depthChip: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
  },
  depthChipSolved: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  depthChipMissed: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  depthChipText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  replayAttemptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  replayAttemptText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
  },
  historyActionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  lichessSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  lichessSmallText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  tierCard: {
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  tierCardActive: {
    borderColor: '#10B981',
  },
  tierCardLocked: {
    opacity: 0.6,
  },
  tierHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  tierTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tierName: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  tierRatingPill: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  tierRatingPillText: {
    color: '#34D399',
    fontSize: 11.5,
    fontWeight: '800',
  },
  tierSub: {
    color: '#94A3B8',
    fontSize: 12.5,
    marginTop: 3,
    lineHeight: 17,
  },
  trainBtn: {
    backgroundColor: '#1E293B',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  trainBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  trainBtnText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
  },
  trainBtnTextActive: {
    color: '#34D399',
  },
  tierMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  tierMeta: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: '#1E293B',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#10B981',
    borderRadius: 999,
  },
  plyCard: {
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 14,
    padding: 14,
    gap: 12,
  },
  plyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  plyLabel: {
    width: 44,
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
  },
  plyBarWrap: {
    flex: 1,
    height: 8,
    backgroundColor: '#1E293B',
    borderRadius: 999,
    overflow: 'hidden',
  },
  plyBarFill: {
    height: '100%',
    backgroundColor: '#38BDF8',
    borderRadius: 999,
  },
  plyStatText: {
    width: 88,
    textAlign: 'right',
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
});
