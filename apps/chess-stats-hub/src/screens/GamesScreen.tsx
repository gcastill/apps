import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { formatShortDate } from '../services/analytics';
import { CHESS_COLORS } from '../theme';
import type { ChessGame, GameResult } from '../types';

export function GamesScreen({
  games,
  eloDeltaMap,
  zenMode,
  onSelectGame,
}: {
  games: ChessGame[];
  eloDeltaMap: Map<string, number>;
  zenMode: boolean;
  onSelectGame: (game: ChessGame) => void;
}) {
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | GameResult>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (resultFilter !== 'all' && g.result !== resultFilter) return false;
      if (!q) return true;
      return (
        g.oppName.toLowerCase().includes(q) ||
        g.openingName.toLowerCase().includes(q) ||
        g.eco.toLowerCase().includes(q) ||
        g.username.toLowerCase().includes(q)
      );
    });
  }, [games, search, resultFilter]);

  return (
    <View style={styles.container}>
      <View style={styles.headerBox}>
        <View style={styles.searchRow}>
          <Ionicons name="search" size={16} color={CHESS_COLORS.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search opponent, opening, ECO..."
            placeholderTextColor={CHESS_COLORS.textMuted}
            style={styles.searchInput}
          />
          {search.length > 0 && (
            <Pressable onPress={() => setSearch('')}>
              <Ionicons
                name="close-circle"
                size={16}
                color={CHESS_COLORS.textMuted}
              />
            </Pressable>
          )}
        </View>

        <View style={styles.filterRow}>
          {(['all', 'win', 'draw', 'loss'] as const).map((r) => (
            <Pressable
              key={r}
              onPress={() => setResultFilter(r)}
              style={[
                styles.filterChip,
                resultFilter === r && styles.filterChipActive,
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  resultFilter === r && styles.filterTextActive,
                ]}
              >
                {r === 'all'
                  ? `All (${games.length})`
                  : r.charAt(0).toUpperCase() + r.slice(1)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <FlatList
        data={filtered.slice(0, 150)}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            No games found matching your filters.
          </Text>
        }
        renderItem={({ item: g }) => {
          const delta = eloDeltaMap.get(g.id) ?? 0;
          const badgeColor =
            g.result === 'win'
              ? CHESS_COLORS.emerald
              : g.result === 'loss'
                ? CHESS_COLORS.rose
                : CHESS_COLORS.slate;
          return (
            <Pressable
              style={styles.gameRow}
              onPress={() => onSelectGame(g)}
            >
              <View
                style={[
                  styles.resBadge,
                  { backgroundColor: `${badgeColor}22`, borderColor: badgeColor },
                ]}
              >
                <Text style={[styles.resBadgeText, { color: badgeColor }]}>
                  {g.result === 'win' ? 'W' : g.result === 'loss' ? 'L' : 'D'}
                </Text>
              </View>

              <View style={styles.gameMain}>
                <View style={styles.gameTop}>
                  <Text style={styles.oppText} numberOfLines={1}>
                    {g.color === 'white' ? '♔' : '♚'} vs {g.oppName}
                    {!zenMode && g.oppRating ? ` (${g.oppRating})` : ''}
                  </Text>
                  <Text style={styles.dateText}>
                    {formatShortDate(g.endTime)}
                  </Text>
                </View>

                <Text style={styles.openingText} numberOfLines={1}>
                  {g.eco} · {g.openingName}
                </Text>

                <View style={styles.metaRow}>
                  <Text style={styles.metaText}>
                    {g.platform === 'chesscom' ? 'Chess.com' : 'Lichess'} ·{' '}
                    {g.timeClass} · {g.termination}
                  </Text>
                  {!zenMode && delta !== 0 && (
                    <Text
                      style={[
                        styles.deltaText,
                        {
                          color:
                            delta > 0 ? CHESS_COLORS.emerald : CHESS_COLORS.rose,
                        },
                      ]}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </Text>
                  )}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBox: {
    padding: 14,
    paddingBottom: 8,
    gap: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    color: CHESS_COLORS.text,
    fontSize: 13,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: CHESS_COLORS.surface,
    borderWidth: 1,
    borderColor: CHESS_COLORS.borderSubtle,
  },
  filterChipActive: {
    backgroundColor: CHESS_COLORS.emeraldSoft,
    borderColor: CHESS_COLORS.emerald,
  },
  filterText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  filterTextActive: {
    color: CHESS_COLORS.emerald,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 28,
    gap: 8,
  },
  gameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    padding: 12,
  },
  resBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resBadgeText: {
    fontSize: 14,
    fontWeight: '800',
  },
  gameMain: {
    flex: 1,
    gap: 3,
  },
  gameTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  oppText: {
    color: CHESS_COLORS.text,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  dateText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  openingText: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metaText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    textTransform: 'capitalize',
  },
  deltaText: {
    fontSize: 12,
    fontWeight: '800',
  },
  emptyText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 32,
  },
});
