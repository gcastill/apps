import { Ionicons } from '@expo/vector-icons';
import {
  buildLichessAnalysisUrl,
  buildVisionReplayFrames,
  ChessBoard,
  formatVisionMovePills,
  getDisplayThemeBadges,
  getTierRating,
  getVisionBoardStateAtStep,
  getVisionTierConfig,
  validateVisionMove,
  VISION_TIERS,
  type BoardThemeKey,
  type SquareHighlightKind,
  type VisionProgress,
  type VisionPuzzle,
  type VisionReplayFrame,
  type VisionTierId,
} from '@gcastill/chess-core';
import * as Haptics from 'expo-haptics';
import {
  activateKeepAwakeAsync,
  deactivateKeepAwake,
} from 'expo-keep-awake';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export interface BoardVisionScreenProps {
  puzzle: VisionPuzzle | null;
  loading: boolean;
  error: string | null;
  progress: VisionProgress;
  boardTheme: BoardThemeKey;
  flippedChallenge: boolean;
  showThemeHint: boolean;
  syncingAttempt: boolean;
  onRetryLoad: () => void;
  onSelectTier: (tier: VisionTierId) => void;
  onCompleteAttempt: (result: {
    puzzle: VisionPuzzle;
    solved: boolean;
    usedHint: boolean;
    elapsedMs: number;
    playedUci: string;
  }) => { ratingDelta: number; newlyUnlockedTier: VisionTierId | null };
  onNextPuzzle: () => void;
}

interface AnswerFeedback {
  solved: boolean;
  revealedSolution?: boolean;
  usedHint: boolean;
  playedFrom: string;
  playedTo: string;
  expectedFrom: string;
  expectedTo: string;
  ratingDelta: number;
  newlyUnlockedTier: VisionTierId | null;
}

interface WrongAttemptNotice {
  from: string;
  to: string;
  ratingDelta: number | null;
}

export const BoardVisionScreen: React.FC<BoardVisionScreenProps> = ({
  puzzle,
  loading,
  error,
  progress,
  boardTheme,
  flippedChallenge,
  showThemeHint,
  syncingAttempt,
  onRetryLoad,
  onSelectTier,
  onCompleteAttempt,
  onNextPuzzle,
}) => {
  const [selectedFrom, setSelectedFrom] = useState<string | null>(null);
  const [revealedCount, setRevealedCount] = useState(0);
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [wrongNotice, setWrongNotice] = useState<WrongAttemptNotice | null>(null);
  const [recordedOutcome, setRecordedOutcome] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [autoPlaying, setAutoPlaying] = useState(false);

  const startedAtRef = useRef<number>(Date.now());
  const puzzleId = puzzle?.id ?? null;

  // Keep the screen awake while actively viewing a puzzle (native + web Wake Lock API)
  useEffect(() => {
    if (!puzzleId) return;
    let cancelled = false;
    let webSentinel: { release?: () => Promise<void> } | null = null;

    if (Platform.OS === 'web') {
      const requestWebWakeLock = async () => {
        try {
          const nav = navigator as Navigator & {
            wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
          };
          if (!nav.wakeLock || cancelled) return;
          webSentinel = await nav.wakeLock.request('screen');
        } catch {
          // Wake Lock may be unsupported or blocked by battery saver
        }
      };
      requestWebWakeLock();
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          requestWebWakeLock();
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return () => {
        cancelled = true;
        document.removeEventListener('visibilitychange', onVisibility);
        webSentinel?.release?.().catch(() => {});
      };
    }

    activateKeepAwakeAsync('chess-trainer-puzzle').catch(() => {});
    const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return () => {
      deactivateKeepAwake('chess-trainer-puzzle').catch(() => {});
    };
  }, [puzzleId]);

  // Reset per-puzzle state whenever a new puzzle arrives
  useEffect(() => {
    setSelectedFrom(null);
    setRevealedCount(0);
    setFeedback(null);
    setWrongNotice(null);
    setRecordedOutcome(false);
    setReplayIndex(0);
    setAutoPlaying(false);
    startedAtRef.current = Date.now();
  }, [puzzleId]);

  const movePills = useMemo(() => {
    if (!puzzle) return [];
    return formatVisionMovePills(puzzle.startFen, puzzle.movesSan);
  }, [puzzle]);

  const moveGroups = useMemo(() => {
    const groups: Array<{
      moveNumber: number;
      items: typeof movePills;
    }> = [];
    for (const pill of movePills) {
      const last = groups[groups.length - 1];
      if (last && last.moveNumber === pill.moveNumber) {
        last.items.push(pill);
      } else {
        groups.push({ moveNumber: pill.moveNumber, items: [pill] });
      }
    }
    return groups;
  }, [movePills]);

  const replayFrames: VisionReplayFrame[] = useMemo(() => {
    if (!puzzle) return [];
    return buildVisionReplayFrames(puzzle);
  }, [puzzle]);

  // Auto-play replay stepper after answering: step through the rewound moves,
  // pause briefly right before the winning move so the target is visible, then
  // execute the winning move onto the board.
  const preSolutionIndex = Math.max(0, replayFrames.length - 2);
  const lastFrameIndex = Math.max(0, replayFrames.length - 1);

  useEffect(() => {
    if (!feedback || !autoPlaying || replayFrames.length === 0) return;
    if (replayIndex >= lastFrameIndex) {
      setAutoPlaying(false);
      return;
    }
    const delayMs = replayIndex === preSolutionIndex ? 950 : 600;
    const timer = setTimeout(() => {
      setReplayIndex((idx) => Math.min(lastFrameIndex, idx + 1));
    }, delayMs);
    const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return () => clearTimeout(timer);
  }, [feedback, autoPlaying, replayIndex, replayFrames.length, preSolutionIndex, lastFrameIndex]);

  const boardState = useMemo(() => {
    if (!puzzle) return { fen: '8/8/8/8/8/8/8/8 w - - 0 1', lastMove: null };
    if (feedback && replayFrames.length > 0) {
      const frame = replayFrames[Math.min(replayIndex, replayFrames.length - 1)];
      return { fen: frame.fen, lastMove: frame.lastMove };
    }
    return getVisionBoardStateAtStep(
      puzzle.startFen,
      puzzle.movesSan,
      revealedCount
    );
  }, [puzzle, feedback, replayFrames, replayIndex, revealedCount]);

  const squareHighlights = useMemo(() => {
    const map: Partial<Record<string, SquareHighlightKind>> = {};
    if (selectedFrom && !feedback) {
      map[selectedFrom] = 'selected';
    }
    // Brief wrong-move highlight while still letting the user retry (no solution spoiler!)
    if (wrongNotice && !feedback) {
      map[wrongNotice.from] = 'wrong';
      map[wrongNotice.to] = 'wrong';
    }
    // Highlight the winning move only AFTER solved or explicitly revealing solution
    if (feedback && replayIndex <= preSolutionIndex) {
      if (feedback.solved) {
        map[feedback.expectedFrom] = 'correct';
        map[feedback.expectedTo] = 'correct';
      } else if (feedback.revealedSolution) {
        map[feedback.expectedFrom] = 'solution';
        map[feedback.expectedTo] = 'solution';
      }
    }
    return map;
  }, [selectedFrom, wrongNotice, feedback, replayIndex, preSolutionIndex]);

  const handleResetPuzzle = useCallback(() => {
    setSelectedFrom(null);
    setRevealedCount(0);
    setWrongNotice(null);
    setFeedback(null);
    setReplayIndex(0);
    setAutoPlaying(false);
  }, []);

  const handleShowSolution = useCallback(() => {
    if (!puzzle || feedback) return;
    let delta = 0;
    let unlocked: VisionTierId | null = null;
    if (!recordedOutcome) {
      const elapsedMs = Date.now() - startedAtRef.current;
      const res = onCompleteAttempt({
        puzzle,
        solved: false,
        usedHint: true,
        elapsedMs,
        playedUci: wrongNotice ? `${wrongNotice.from}${wrongNotice.to}` : '',
      });
      delta = res.ratingDelta;
      unlocked = res.newlyUnlockedTier;
      setRecordedOutcome(true);
    }
    setWrongNotice(null);
    setSelectedFrom(null);
    setFeedback({
      solved: false,
      revealedSolution: true,
      usedHint: true,
      playedFrom: wrongNotice?.from ?? '',
      playedTo: wrongNotice?.to ?? '',
      expectedFrom: puzzle.solutionUci.slice(0, 2),
      expectedTo: puzzle.solutionUci.slice(2, 4),
      ratingDelta: delta,
      newlyUnlockedTier: unlocked,
    });
    setReplayIndex(0);
    setAutoPlaying(true);
  }, [puzzle, feedback, recordedOutcome, onCompleteAttempt, wrongNotice]);

  const handleSquarePress = useCallback(
    (sq: string) => {
      if (!puzzle || feedback) return;

      if (!selectedFrom) {
        setWrongNotice(null);
        setSelectedFrom(sq);
        if (Platform.OS !== 'web') {
          Haptics.selectionAsync().catch(() => {});
        }
        return;
      }

      if (selectedFrom === sq) {
        setSelectedFrom(null);
        return;
      }

      const elapsedMs = Date.now() - startedAtRef.current;
      const check = validateVisionMove(puzzle, selectedFrom, sq);
      const usedHint = revealedCount > 0;

      if (!check.correct) {
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Error
          ).catch(() => {});
        }
        let delta: number | null = null;
        if (!recordedOutcome) {
          const res = onCompleteAttempt({
            puzzle,
            solved: false,
            usedHint,
            elapsedMs,
            playedUci: check.playedUci,
          });
          delta = res.ratingDelta;
          setRecordedOutcome(true);
        }
        setSelectedFrom(null);
        setWrongNotice({ from: selectedFrom, to: sq, ratingDelta: delta });
        return;
      }

      let ratingDelta = 0;
      let newlyUnlockedTier: VisionTierId | null = null;
      if (!recordedOutcome) {
        const res = onCompleteAttempt({
          puzzle,
          solved: true,
          usedHint,
          elapsedMs,
          playedUci: check.playedUci,
        });
        ratingDelta = res.ratingDelta;
        newlyUnlockedTier = res.newlyUnlockedTier;
        setRecordedOutcome(true);
      }

      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
      }

      setWrongNotice(null);
      setFeedback({
        solved: true,
        usedHint,
        playedFrom: selectedFrom,
        playedTo: sq,
        expectedFrom: check.expectedFrom,
        expectedTo: check.expectedTo,
        ratingDelta,
        newlyUnlockedTier,
      });
      setSelectedFrom(null);
      setReplayIndex(0);
      setAutoPlaying(true);
    },
    [puzzle, feedback, selectedFrom, revealedCount, recordedOutcome, onCompleteAttempt]
  );

  const handleOpenLichess = useCallback(() => {
    if (!puzzle) return;
    const url = buildLichessAnalysisUrl(puzzle.startFen, puzzle.sideToMove);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      Linking.openURL(url).catch(() => {});
    }
  }, [puzzle]);

  const handleRevealStep = useCallback(() => {
    if (!puzzle || feedback) return;
    setRevealedCount((c) => Math.min(puzzle.movesSan.length, c + 1));
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  }, [puzzle, feedback]);

  const activeTierCfg = getVisionTierConfig(progress.activeTier);
  const activeTierRating = getTierRating(progress, progress.activeTier);
  const flipped = puzzle
    ? flippedChallenge
      ? puzzle.sideToMove === 'w'
      : puzzle.sideToMove === 'b'
    : false;

  const sideLabel = puzzle?.sideToMove === 'b' ? 'Black' : 'White';
  const canRevealMore =
    Boolean(puzzle) && !feedback && revealedCount < (puzzle?.movesSan.length ?? 0);

  const puzzleHistoryMap = puzzle
    ? progress.puzzleProgress?.[puzzle.id] ?? null
    : null;
  const attemptedPlies = puzzleHistoryMap
    ? Object.keys(puzzleHistoryMap)
        .map(Number)
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b)
    : [];

  const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      {/* Top HUD: Rating, Streak, Tier Selector */}
      <View style={styles.hudRow}>
        <View style={styles.hudPill}>
          <Ionicons name="eye-outline" size={15} color="#10B981" />
          <Text style={styles.hudValue}>{activeTierRating.rating}</Text>
          <Text style={styles.hudLabel}>{activeTierCfg.shortName}</Text>
        </View>

        <View style={styles.hudPill}>
          <Ionicons name="flame" size={15} color="#F59E0B" />
          <Text style={styles.hudValue}>{progress.currentStreak}</Text>
          <Text style={styles.hudLabel}>Streak</Text>
        </View>

        <View style={styles.hudPill}>
          <Ionicons
            name={syncingAttempt ? 'cloud-upload-outline' : 'cloud-done-outline'}
            size={15}
            color="#38BDF8"
          />
          <Text style={styles.hudLabel}>
            {syncingAttempt ? 'Syncing…' : 'Synced'}
          </Text>
        </View>
      </View>

      {/* Tier Quick-Switcher Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tierStrip}
      >
        {VISION_TIERS.map((tier) => {
          const unlocked = tier.id <= progress.unlockedTier;
          const active = tier.id === progress.activeTier;
          const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return (
            <Pressable
              key={tier.id}
              disabled={!unlocked}
              onPress={() => onSelectTier(tier.id)}
              style={[
                styles.tierChip,
                active && styles.tierChipActive,
                !unlocked && styles.tierChipLocked,
              ]}
            >
              {!unlocked && (
                <Ionicons
                  name="lock-closed"
                  size={11}
                  color="#64748B"
                  style={{ marginRight: 4 }}
                />
              )}
              <Text
                style={[
                  styles.tierChipText,
                  active && styles.tierChipTextActive,
                  !unlocked && styles.tierChipTextLocked,
                ]}
              >
                T{tier.id} · {tier.shortName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Main Content */}
      {loading && !puzzle ? (
        <View style={styles.stateCard}>
          <ActivityIndicator size="large" color="#10B981" />
          <Text style={styles.stateTitle}>Loading {activeTierCfg.name}…</Text>
          <Text style={styles.stateBody}>
            Fetching verified puzzles from your cloud backend.
          </Text>
        </View>
      ) : error && !puzzle ? (
        <View style={styles.stateCard}>
          <Ionicons name="cloud-offline-outline" size={34} color="#F59E0B" />
          <Text style={styles.stateTitle}>Couldn’t load puzzles</Text>
          <Text style={styles.stateBody}>{error}</Text>
          <Pressable style={styles.primaryBtn} onPress={onRetryLoad}>
            <Text style={styles.primaryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : !puzzle ? (
        <View style={styles.stateCard}>
          <Ionicons name="albums-outline" size={34} color="#38BDF8" />
          <Text style={styles.stateTitle}>No puzzles in this tier yet</Text>
          <Text style={styles.stateBody}>
            Run the backend puzzle seeder (`npm run seed-trainer`) to populate
            Aurora DSQL, then tap Retry.
          </Text>
          <Pressable style={styles.primaryBtn} onPress={onRetryLoad}>
            <Text style={styles.primaryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {/* Sequence Prompt Card */}
          <View style={styles.promptCard}>
            <View style={styles.promptHeader}>
              <View style={styles.sideBadge}>
                <View
                  style={[
                    styles.sideDot,
                    {
                      backgroundColor:
                        puzzle.sideToMove === 'w' ? '#F8FAFC' : '#1E293B',
                      borderColor:
                        puzzle.sideToMove === 'w' ? '#94A3B8' : '#64748B',
                    },
                  ]}
                />
                <Text style={styles.sideBadgeText}>
                  {sideLabel} to win material
                </Text>
              </View>
              <View style={styles.plyBadge}>
                <Text style={styles.plyBadgeText}>
                  {puzzle.plyDepth}-ply · {puzzle.rating} · #
                  {puzzle.id.replace(/^lichess_/, '')}
                </Text>
              </View>
            </View>

            {/* Theme badges: shown upfront only if enabled in Settings, or always after solving */}
            {shouldShowThemes ? (
              <View style={styles.themeBadgeRow}>
                {themeBadges.map((label) => (
                  <View key={label} style={styles.themeBadgePill}>
                    <Text style={styles.themeBadgeText}>{label}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Read-only per-puzzle progress across plies (only shown if encountered before) */}
            {attemptedPlies.length > 0 && puzzleHistoryMap ? (
              <View style={styles.puzzleProgRow}>
                <Text style={styles.puzzleProgLabel}>Your history on this puzzle:</Text>
                {attemptedPlies.map((ply) => {
                  const rec = puzzleHistoryMap[String(ply)];
                  const solvedAny = (rec?.solved ?? 0) > 0;
                  const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return (
                    <View
                      key={ply}
                      style={[
                        styles.puzzleProgPill,
                        solvedAny
                          ? styles.puzzleProgPillSolved
                          : styles.puzzleProgPillMissed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.puzzleProgPillText,
                          { color: solvedAny ? '#34D399' : '#F87171' },
                        ]}
                      >
                        {ply}-ply {solvedAny ? '✓' : '✗'} ({rec?.solved ?? 0}/{rec?.attempts ?? 0})
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Move Pills Grouped Per Move Number (e.g. [11. Qxd4 c5] → [12. Qd2 Bb7]) */}
            <View style={styles.movesRow}>
              {moveGroups.map((group, gIdx) => {
                const first = group.items[0];
                const prefix =
                  first.color === 'w'
                    ? `${group.moveNumber}.`
                    : `${group.moveNumber}...`;
                const anyRevealed = group.items.some((p) =>
                  feedback ? replayIndex >= p.index + 1 : p.index < revealedCount
                );
                const anyCurrent = group.items.some(
                  (p) => feedback && replayIndex === p.index + 1
                );

                const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return (
                  <React.Fragment key={`${group.moveNumber}-${gIdx}`}>
                    <View
                      style={[
                        styles.movePill,
                        anyRevealed && styles.movePillRevealed,
                        anyCurrent && styles.movePillCurrent,
                      ]}
                    >
                      <Text style={styles.moveNumText}>{prefix}</Text>
                      {group.items.map((pill) => {
                        const isRevealed = feedback
                          ? replayIndex >= pill.index + 1
                          : pill.index < revealedCount;
                        const isCurrent =
                          feedback && replayIndex === pill.index + 1;
                        const themeBadges = puzzle ? getDisplayThemeBadges(puzzle.themes) : [];
  const shouldShowThemes = Boolean(showThemeHint || feedback) && themeBadges.length > 0;

  return (
                          <View
                            key={`${pill.index}-${pill.san}`}
                            style={[
                              styles.moveSanChip,
                              isRevealed && styles.moveSanChipRevealed,
                              isCurrent && styles.moveSanChipCurrent,
                            ]}
                          >
                            <Text
                              style={[
                                styles.moveSanText,
                                isRevealed && styles.moveSanTextRevealed,
                              ]}
                            >
                              {pill.san}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                    {gIdx < moveGroups.length - 1 && (
                      <Ionicons
                        name="arrow-forward"
                        size={13}
                        color="#475569"
                        style={{ marginHorizontal: 1 }}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </View>

            {!feedback ? (
              <Text style={styles.instructionText}>
                {selectedFrom
                  ? `Start square ${selectedFrom.toUpperCase()} selected — tap destination square`
                  : 'Visualize the moves above, then tap Start square → End square.'}
              </Text>
            ) : null}
          </View>

          {/* Shared ChessBoard */}
          <View style={styles.boardWrap}>
            <ChessBoard
              fen={boardState.fen}
              flipped={flipped}
              theme={boardTheme}
              lastMove={boardState.lastMove}
              selectedSquare={!feedback ? selectedFrom : null}
              squareHighlights={squareHighlights}
              showEvalBar={false}
              horizontalPadding={24}
              maxBoardSize={520}
              onSquarePress={handleSquarePress}
            />
          </View>

          {/* Pre-Answer Controls */}
          {!feedback ? (
            <View style={{ width: '100%', maxWidth: 520, gap: 10 }}>
              {wrongNotice ? (
                <View style={styles.wrongBanner}>
                  <View style={styles.wrongBannerLeft}>
                    <Ionicons name="close-circle" size={18} color="#EF4444" />
                    <Text style={styles.wrongBannerText}>
                      Not quite ({wrongNotice.from}→{wrongNotice.to}) — try again
                    </Text>
                  </View>
                  <Pressable
                    style={styles.showSolBtn}
                    onPress={handleShowSolution}
                  >
                    <Text style={styles.showSolText}>Show Solution</Text>
                  </Pressable>
                </View>
              ) : null}

              <View style={styles.subtleActionRow}>
                {selectedFrom || revealedCount > 0 || wrongNotice ? (
                  <Pressable
                    style={styles.subtleResetBtn}
                    onPress={handleResetPuzzle}
                  >
                    <Ionicons name="refresh" size={13} color="#94A3B8" />
                    <Text style={styles.subtleBtnText}>Reset</Text>
                  </Pressable>
                ) : (
                  <View />
                )}

                <Pressable
                  style={[
                    styles.subtleHintBtn,
                    !canRevealMore && styles.btnDisabled,
                  ]}
                  disabled={!canRevealMore}
                  onPress={handleRevealStep}
                >
                  <Ionicons
                    name="footsteps-outline"
                    size={13}
                    color={canRevealMore ? '#94A3B8' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.subtleBtnText,
                      !canRevealMore && styles.btnDisabledText,
                    ]}
                  >
                    Reveal 1 move ({revealedCount}/{puzzle.movesSan.length})
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            /* Post-Answer Feedback + Interactive Replay Stepper */
            <View
              style={[
                styles.feedbackCard,
                feedback.solved
                  ? styles.feedbackCardCorrect
                  : styles.feedbackCardWrong,
              ]}
            >
              <View style={styles.feedbackTopRow}>
                <View style={styles.feedbackTitleRow}>
                  <Ionicons
                    name={
                      feedback.solved ? 'checkmark-circle' : 'bulb-outline'
                    }
                    size={22}
                    color={feedback.solved ? '#10B981' : '#F59E0B'}
                  />
                  <Text style={styles.feedbackTitle}>
                    {feedback.solved
                      ? `Correct! ${puzzle.solutionSan}`
                      : `Solution: ${puzzle.solutionSan}`}
                  </Text>
                </View>
                {feedback.ratingDelta !== 0 ? (
                  <View
                    style={[
                      styles.deltaBadge,
                      {
                        backgroundColor:
                          feedback.ratingDelta >= 0
                            ? 'rgba(16, 185, 129, 0.18)'
                            : 'rgba(239, 68, 68, 0.18)',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.deltaText,
                        {
                          color:
                            feedback.ratingDelta >= 0 ? '#34D399' : '#F87171',
                        },
                      ]}
                    >
                      {feedback.ratingDelta >= 0
                        ? `+${feedback.ratingDelta}`
                        : feedback.ratingDelta}
                    </Text>
                  </View>
                ) : null}
              </View>

              {puzzle.explanation ? (
                <Text style={styles.explanationText}>{puzzle.explanation}</Text>
              ) : null}

              {feedback.newlyUnlockedTier ? (
                <View style={styles.unlockBanner}>
                  <Ionicons name="trophy" size={16} color="#FBBF24" />
                  <Text style={styles.unlockText}>
                    Tier {feedback.newlyUnlockedTier} unlocked! Tap T
                    {feedback.newlyUnlockedTier} above when ready.
                  </Text>
                </View>
              ) : null}

              {/* Replay Stepper */}
              <View style={styles.replayBar}>
                <Text style={styles.replayLabel}>
                  Replay: {replayFrames[replayIndex]?.label ?? 'Start'} (
                  {replayIndex}/{Math.max(0, replayFrames.length - 1)})
                </Text>
                <View style={styles.replayControls}>
                  <Pressable
                    style={styles.resetPillBtn}
                    onPress={handleResetPuzzle}
                  >
                    <Ionicons name="refresh" size={14} color="#E2E8F0" />
                    <Text style={styles.resetPillText}>Reset</Text>
                  </Pressable>
                  <Pressable
                    style={styles.iconBtn}
                    onPress={() => {
                      setAutoPlaying(false);
                      setReplayIndex((i) => Math.max(0, i - 1));
                    }}
                  >
                    <Ionicons name="chevron-back" size={18} color="#E2E8F0" />
                  </Pressable>
                  <Pressable
                    style={styles.iconBtn}
                    onPress={() => {
                      setAutoPlaying(false);
                      setReplayIndex((i) =>
                        Math.min(replayFrames.length - 1, i + 1)
                      );
                    }}
                  >
                    <Ionicons name="chevron-forward" size={18} color="#E2E8F0" />
                  </Pressable>
                  <Pressable
                    style={styles.iconBtn}
                    onPress={() => {
                      setAutoPlaying(false);
                      setReplayIndex(replayFrames.length - 1);
                    }}
                  >
                    <Ionicons
                      name="play-skip-forward"
                      size={16}
                      color="#10B981"
                    />
                  </Pressable>
                </View>
              </View>

              <View style={styles.postActionsRow}>
                <Pressable
                  style={styles.lichessBtn}
                  onPress={handleOpenLichess}
                >
                  <Ionicons name="open-outline" size={16} color="#E2E8F0" />
                  <Text style={styles.lichessBtnText}>Lichess</Text>
                </Pressable>
                <Pressable
                  style={[styles.primaryBtn, { flex: 1 }]}
                  onPress={onNextPuzzle}
                >
                  <Text style={styles.primaryBtnText}>Next Puzzle</Text>
                  <Ionicons name="arrow-forward" size={17} color="#06281E" />
                </Pressable>
              </View>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  container: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 28,
    alignItems: 'center',
    gap: 10,
  },
  hudRow: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  hudPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  hudValue: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  hudLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  tierStrip: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 2,
  },
  tierChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  tierChipActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: '#10B981',
  },
  tierChipLocked: {
    opacity: 0.55,
  },
  tierChipText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  tierChipTextActive: {
    color: '#34D399',
  },
  tierChipTextLocked: {
    color: '#64748B',
  },
  promptCard: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  promptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sideBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sideDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
  },
  sideBadgeText: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  plyBadge: {
    backgroundColor: '#1E293B',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  plyBadgeText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
  },
  themeBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  themeBadgePill: {
    backgroundColor: 'rgba(139, 92, 246, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.35)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  themeBadgeText: {
    color: '#C4B5FD',
    fontSize: 11,
    fontWeight: '700',
  },
  puzzleProgRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  puzzleProgLabel: {
    color: '#64748B',
    fontSize: 11.5,
    fontWeight: '600',
  },
  puzzleProgPill: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
  },
  puzzleProgPillSolved: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  puzzleProgPillMissed: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  puzzleProgPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  movesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  movePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1B2536',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  movePillRevealed: {
    borderColor: '#38BDF8',
  },
  movePillCurrent: {
    borderColor: '#10B981',
  },
  moveNumText: {
    color: '#94A3B8',
    fontSize: 13.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  moveSanChip: {
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  moveSanChipRevealed: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
  },
  moveSanChipCurrent: {
    backgroundColor: 'rgba(16, 185, 129, 0.24)',
  },
  moveSanText: {
    color: '#F1F5F9',
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  moveSanTextRevealed: {
    color: '#7DD3FC',
  },
  instructionText: {
    color: '#94A3B8',
    fontSize: 12.5,
    fontWeight: '500',
  },
  boardWrap: {
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  subtleActionRow: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingHorizontal: 2,
  },
  subtleHintBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(17, 24, 34, 0.7)',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 11,
  },
  subtleResetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(17, 24, 34, 0.7)',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 11,
  },
  subtleBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  btnDisabled: {
    opacity: 0.4,
  },
  btnDisabledText: {
    color: '#475569',
  },
  wrongBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  wrongBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  wrongBannerText: {
    color: '#FCA5A5',
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  showSolBtn: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  showSolText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  feedbackCard: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  feedbackCardCorrect: {
    borderColor: 'rgba(16, 185, 129, 0.55)',
  },
  feedbackCardWrong: {
    borderColor: 'rgba(239, 68, 68, 0.55)',
  },
  feedbackTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  feedbackTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  feedbackTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
    flexShrink: 1,
  },
  deltaBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  deltaText: {
    fontSize: 14,
    fontWeight: '800',
  },
  explanationText: {
    color: '#CBD5E1',
    fontSize: 13.5,
    lineHeight: 19,
  },
  unlockBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(251, 191, 36, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.45)',
    borderRadius: 10,
    padding: 10,
  },
  unlockText: {
    color: '#FDE68A',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  replayBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0B0F14',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  replayLabel: {
    color: '#94A3B8',
    fontSize: 12.5,
    fontWeight: '700',
    flex: 1,
  },
  replayControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#111822',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#1E293B',
    marginRight: 2,
  },
  resetPillText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#10B981',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 18,
  },
  primaryBtnText: {
    color: '#06281E',
    fontSize: 15,
    fontWeight: '800',
  },
  postActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lichessBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  lichessBtnText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
  },
  stateCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    marginTop: 24,
  },
  stateTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  stateBody: {
    color: '#94A3B8',
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
});
