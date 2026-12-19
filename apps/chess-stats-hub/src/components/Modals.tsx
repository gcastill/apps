import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { formatDateTime } from '../services/analytics';
import { formatDuration, formatMoveSeconds } from '../services/timeStats';
import { CHESS_COLORS } from '../theme';
import type { ChessGame, ChessPlatform } from '../types';

export function AddAccountModal({
  visible,
  onClose,
  onAdd,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (platform: ChessPlatform, username: string, label: string) => void;
}) {
  const [platform, setPlatform] = useState<ChessPlatform>('chesscom');
  const [username, setUsername] = useState('');
  const [label, setLabel] = useState('');

  const handleSubmit = () => {
    const clean = username.trim();
    if (!clean) return;
    onAdd(platform, clean, label.trim());
    setUsername('');
    setLabel('');
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Add Chess Account</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={CHESS_COLORS.textMuted} />
            </Pressable>
          </View>

          <Text style={styles.fieldLabel}>Platform</Text>
          <View style={styles.platformRow}>
            <Pressable
              onPress={() => setPlatform('chesscom')}
              style={[
                styles.platformBtn,
                platform === 'chesscom' && styles.platformBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.platformBtnText,
                  platform === 'chesscom' && styles.platformBtnTextActive,
                ]}
              >
                Chess.com
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setPlatform('lichess')}
              style={[
                styles.platformBtn,
                platform === 'lichess' && styles.platformBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.platformBtnText,
                  platform === 'lichess' && styles.platformBtnTextActive,
                ]}
              >
                Lichess
              </Text>
            </Pressable>
          </View>

          <Text style={styles.fieldLabel}>Username</Text>
          <TextInput
            value={username}
            onChangeText={setUsername}
            placeholder={
              platform === 'chesscom'
                ? 'e.g. Hikaru or your handle'
                : 'e.g. DrNykterstein or your handle'
            }
            placeholderTextColor={CHESS_COLORS.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Optional Label</Text>
          <TextInput
            value={label}
            onChangeText={setLabel}
            placeholder="e.g. Main, Alt, Speedrun"
            placeholderTextColor={CHESS_COLORS.textMuted}
            style={styles.input}
          />

          <Text style={styles.hintText}>
            Uses public Chess.com and Lichess APIs — no platform password
            needed.
          </Text>

          <View style={styles.actionsRow}>
            <Pressable onPress={onClose} style={styles.cancelBtn}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={handleSubmit}
              disabled={!username.trim()}
              style={[
                styles.primaryBtn,
                !username.trim() && styles.disabledBtn,
              ]}
            >
              <Ionicons name="add-circle" size={16} color="#06120D" />
              <Text style={styles.primaryBtnText}>Add & Sync</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function GameDetailModal({
  game,
  eloDelta,
  zenMode,
  onClose,
}: {
  game: ChessGame | null;
  eloDelta: number;
  zenMode: boolean;
  onClose: () => void;
}) {
  if (!game) return null;

  const badgeColor =
    game.result === 'win'
      ? CHESS_COLORS.emerald
      : game.result === 'loss'
        ? CHESS_COLORS.rose
        : CHESS_COLORS.slate;

  const ts = game.timeStats;

  return (
    <Modal
      visible={Boolean(game)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { maxHeight: '84%' }]}>
          <View style={styles.sheetHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View
                style={[
                  styles.resultPill,
                  { backgroundColor: `${badgeColor}26`, borderColor: badgeColor },
                ]}
              >
                <Text style={[styles.resultPillText, { color: badgeColor }]}>
                  {game.result.toUpperCase()}
                </Text>
              </View>
              <Text style={styles.sheetTitle}>
                vs {game.oppName}
                {!zenMode && game.oppRating ? ` (${game.oppRating})` : ''}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={CHESS_COLORS.textMuted} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.metaSub}>
              {game.platform === 'chesscom' ? 'Chess.com' : 'Lichess'} ·{' '}
              {game.username} · {game.timeClass.toUpperCase()} ({game.timeControl}
              ) · {formatDateTime(game.endTime)}
            </Text>

            <View style={styles.detailGrid}>
              <View style={styles.detailCell}>
                <Text style={styles.detailLabel}>Color</Text>
                <Text style={styles.detailVal}>
                  {game.color === 'white' ? 'White ♔' : 'Black ♚'}
                </Text>
              </View>
              <View style={styles.detailCell}>
                <Text style={styles.detailLabel}>Termination</Text>
                <Text style={styles.detailVal}>{game.termination}</Text>
              </View>
              <View style={styles.detailCell}>
                <Text style={styles.detailLabel}>Moves</Text>
                <Text style={styles.detailVal}>{game.moves ?? '—'}</Text>
              </View>
              <View style={styles.detailCell}>
                <Text style={styles.detailLabel}>
                  {zenMode ? 'Accuracy' : 'My Rating'}
                </Text>
                <Text style={styles.detailVal}>
                  {zenMode
                    ? game.myAccuracy
                      ? `${game.myAccuracy}%`
                      : '—'
                    : game.myRating
                      ? `${game.myRating}${
                          eloDelta !== 0
                            ? ` (${eloDelta > 0 ? '+' : ''}${eloDelta})`
                            : ''
                        }`
                      : '—'}
                </Text>
              </View>
            </View>

            <View style={styles.infoCard}>
              <Text style={styles.detailLabel}>Opening ({game.eco})</Text>
              <Text style={styles.openingTitle}>{game.openingName}</Text>
              {game.myAccuracy !== null && !zenMode && (
                <Text style={styles.accNote}>
                  Game Accuracy: {game.myAccuracy}%
                </Text>
              )}
            </View>

            {ts && (
              <View style={styles.infoCard}>
                <Text style={styles.detailLabel}>Clock & Time Breakdown</Text>
                <View style={styles.clockRow}>
                  <View style={styles.clockStat}>
                    <Text style={styles.clockVal}>
                      {formatDuration(ts.totalSec)}
                    </Text>
                    <Text style={styles.clockLbl}>Total</Text>
                  </View>
                  {ts.myThinkSec !== null && (
                    <View style={styles.clockStat}>
                      <Text
                        style={[
                          styles.clockVal,
                          { color: CHESS_COLORS.emerald },
                        ]}
                      >
                        {formatDuration(ts.myThinkSec)}
                      </Text>
                      <Text style={styles.clockLbl}>My Think</Text>
                    </View>
                  )}
                  {ts.oppWaitSec !== null && (
                    <View style={styles.clockStat}>
                      <Text
                        style={[styles.clockVal, { color: CHESS_COLORS.sky }]}
                      >
                        {formatDuration(ts.oppWaitSec)}
                      </Text>
                      <Text style={styles.clockLbl}>Waiting</Text>
                    </View>
                  )}
                </View>

                {ts.phases && (
                  <View style={styles.phaseRow}>
                    {(['Opening', 'Middlegame', 'Endgame'] as const).map(
                      (phase, idx) => {
                        const moves = ts.phases!.myMoves[idx];
                        const avg =
                          moves > 0 ? ts.phases!.mySec[idx] / moves : 0;
                        return (
                          <View key={phase} style={styles.phaseBox}>
                            <Text style={styles.phaseLbl}>{phase}</Text>
                            <Text style={styles.phaseVal}>
                              {moves > 0 ? `${formatMoveSeconds(avg)}/mv` : '—'}
                            </Text>
                          </View>
                        );
                      }
                    )}
                  </View>
                )}
              </View>
            )}

            {Boolean(game.url) && (
              <Pressable
                onPress={() => Linking.openURL(game.url)}
                style={[styles.primaryBtn, { marginTop: 12, width: '100%' }]}
              >
                <Ionicons name="open-outline" size={16} color="#06120D" />
                <Text style={styles.primaryBtnText}>
                  Open Game on{' '}
                  {game.platform === 'chesscom' ? 'Chess.com' : 'Lichess'}
                </Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 7, 12, 0.78)',
    justifyContent: 'center',
    padding: 18,
  },
  sheet: {
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    padding: 18,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    color: CHESS_COLORS.text,
    fontSize: 17,
    fontWeight: '700',
    flexShrink: 1,
  },
  fieldLabel: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    marginTop: 10,
  },
  platformRow: {
    flexDirection: 'row',
    gap: 10,
  },
  platformBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    alignItems: 'center',
  },
  platformBtnActive: {
    borderColor: CHESS_COLORS.emerald,
    backgroundColor: CHESS_COLORS.emeraldSoft,
  },
  platformBtnText: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  platformBtnTextActive: {
    color: CHESS_COLORS.emerald,
    fontWeight: '700',
  },
  input: {
    backgroundColor: CHESS_COLORS.bg,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: CHESS_COLORS.text,
    fontSize: 14,
  },
  hintText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    marginTop: 10,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: CHESS_COLORS.emerald,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  primaryBtnText: {
    color: '#06120D',
    fontSize: 14,
    fontWeight: '700',
  },
  resultPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  resultPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  metaSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    marginBottom: 14,
  },
  detailGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  detailCell: {
    width: '48%',
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: CHESS_COLORS.borderSubtle,
    padding: 10,
  },
  detailLabel: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 3,
    textTransform: 'uppercase',
  },
  detailVal: {
    color: CHESS_COLORS.text,
    fontSize: 14,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  infoCard: {
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: CHESS_COLORS.borderSubtle,
    padding: 12,
    marginBottom: 10,
  },
  openingTitle: {
    color: CHESS_COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  accNote: {
    color: CHESS_COLORS.emerald,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
  clockRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  clockStat: {
    flex: 1,
  },
  clockVal: {
    color: CHESS_COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  clockLbl: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  phaseRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: CHESS_COLORS.borderSubtle,
  },
  phaseBox: {
    flex: 1,
    alignItems: 'center',
  },
  phaseLbl: {
    color: CHESS_COLORS.textMuted,
    fontSize: 10,
  },
  phaseVal: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
});
