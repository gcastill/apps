import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { WdlBar } from '../components/SvgCharts';
import { computeOpenings } from '../services/analytics';
import { CHESS_COLORS } from '../theme';
import type { ChessGame, PieceColor } from '../types';

export function OpeningsScreen({ games }: { games: ChessGame[] }) {
  const [color, setColor] = useState<'all' | PieceColor>('all');
  const [sortBy, setSortBy] = useState<'games' | 'winRate' | 'leaks'>('games');
  const [search, setSearch] = useState('');

  const allOpenings = useMemo(
    () => computeOpenings(games, color),
    [games, color]
  );

  const leaks = useMemo(() => {
    return allOpenings
      .filter((o) => o.games >= 3 && o.winRate < 48)
      .sort((a, b) => a.winRate - b.winRate || b.games - a.games)
      .slice(0, 3);
  }, [allOpenings]);

  const displayed = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = q
      ? allOpenings.filter(
          (o) =>
            o.name.toLowerCase().includes(q) || o.eco.toLowerCase().includes(q)
        )
      : [...allOpenings];

    if (sortBy === 'games') {
      list.sort((a, b) => b.games - a.games);
    } else if (sortBy === 'winRate') {
      list.sort((a, b) => b.winRate - a.winRate || b.games - a.games);
    } else {
      list.sort((a, b) => a.winRate - b.winRate || b.games - a.games);
    }
    return list.slice(0, 40);
  }, [allOpenings, search, sortBy]);

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      {/* Controls */}
      <View style={styles.controlsCard}>
        <View style={styles.segRow}>
          {(['all', 'white', 'black'] as const).map((c) => (
            <Pressable
              key={c}
              onPress={() => setColor(c)}
              style={[styles.segBtn, color === c && styles.segBtnActive]}
            >
              <Text
                style={[styles.segText, color === c && styles.segTextActive]}
              >
                {c === 'all' ? 'All Colors' : c === 'white' ? '♔ White' : '♚ Black'}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.searchRow}>
          <Ionicons name="search" size={16} color={CHESS_COLORS.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Filter opening name or ECO..."
            placeholderTextColor={CHESS_COLORS.textMuted}
            style={styles.searchInput}
          />
        </View>

        <View style={styles.sortRow}>
          <Text style={styles.sortLabel}>Sort:</Text>
          {(
            [
              { k: 'games', l: 'Most Played' },
              { k: 'winRate', l: 'Best Win %' },
              { k: 'leaks', l: 'Biggest Leaks' },
            ] as const
          ).map((opt) => (
            <Pressable
              key={opt.k}
              onPress={() => setSortBy(opt.k)}
              style={[
                styles.sortChip,
                sortBy === opt.k && styles.sortChipActive,
              ]}
            >
              <Text
                style={[
                  styles.sortChipText,
                  sortBy === opt.k && styles.sortChipTextActive,
                ]}
              >
                {opt.l}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Opening Leak Finder */}
      {leaks.length > 0 && (
        <View style={styles.leakCard}>
          <View style={styles.leakHeader}>
            <Ionicons name="alert-circle" size={18} color={CHESS_COLORS.rose} />
            <Text style={styles.leakTitle}>Opening Leak Finder</Text>
          </View>
          <Text style={styles.leakSub}>
            Frequent openings (3+ games) scoring below 48% — highest ROI to
            review:
          </Text>
          {leaks.map((o) => (
            <View key={o.key} style={styles.leakRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.openingName} numberOfLines={1}>
                  {o.name}
                </Text>
                <Text style={styles.openingMeta}>
                  {o.eco} · {o.games} games ({o.wins}W-{o.draws}D-{o.losses}L)
                </Text>
              </View>
              <Text style={[styles.rateBadge, { color: CHESS_COLORS.rose }]}>
                {o.winRate}%
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Repertoire List */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Opening Repertoire</Text>
          <Text style={styles.cardMeta}>{allOpenings.length} openings</Text>
        </View>

        {displayed.length === 0 ? (
          <Text style={styles.emptyText}>
            No openings match your current filters.
          </Text>
        ) : (
          displayed.map((o) => (
            <View key={o.key} style={styles.openingRow}>
              <View style={styles.openingTop}>
                <View style={styles.ecoBadge}>
                  <Text style={styles.ecoText}>{o.eco}</Text>
                </View>
                <Text style={styles.openingName} numberOfLines={1}>
                  {o.name}
                </Text>
                <Text
                  style={[
                    styles.rateBadge,
                    {
                      color:
                        o.winRate >= 55
                          ? CHESS_COLORS.emerald
                          : o.winRate < 45
                            ? CHESS_COLORS.rose
                            : CHESS_COLORS.textSecondary,
                    },
                  ]}
                >
                  {o.winRate}%
                </Text>
              </View>
              <View style={styles.openingSubRow}>
                <Text style={styles.openingMeta}>
                  {o.games} games · {o.wins}W-{o.draws}D-{o.losses}L
                </Text>
                <Text style={styles.openingMeta}>
                  Score {o.scoreRate}%
                </Text>
              </View>
              <WdlBar wins={o.wins} draws={o.draws} losses={o.losses} />
            </View>
          ))
        )}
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
  controlsCard: {
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    padding: 12,
    gap: 10,
  },
  segRow: {
    flexDirection: 'row',
    gap: 8,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segBtnActive: {
    backgroundColor: CHESS_COLORS.emeraldSoft,
    borderColor: CHESS_COLORS.emerald,
  },
  segText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  segTextActive: {
    color: CHESS_COLORS.emerald,
    fontWeight: '700',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: CHESS_COLORS.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    color: CHESS_COLORS.text,
    fontSize: 13,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  sortLabel: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  sortChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: CHESS_COLORS.surfaceElevated,
  },
  sortChipActive: {
    backgroundColor: CHESS_COLORS.skySoft,
  },
  sortChipText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  sortChipTextActive: {
    color: CHESS_COLORS.sky,
    fontWeight: '700',
  },
  leakCard: {
    backgroundColor: 'rgba(251, 113, 133, 0.08)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
    padding: 14,
  },
  leakHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  leakTitle: {
    color: CHESS_COLORS.rose,
    fontSize: 14,
    fontWeight: '700',
  },
  leakSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    marginBottom: 10,
  },
  leakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: 'rgba(251, 113, 133, 0.18)',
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
  },
  openingRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: CHESS_COLORS.borderSubtle,
    gap: 5,
  },
  openingTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ecoBadge: {
    backgroundColor: CHESS_COLORS.surfaceHover,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  ecoText: {
    color: CHESS_COLORS.sky,
    fontSize: 11,
    fontWeight: '700',
  },
  openingName: {
    color: CHESS_COLORS.text,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  rateBadge: {
    fontSize: 13,
    fontWeight: '800',
  },
  openingSubRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  openingMeta: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  emptyText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 18,
  },
});
