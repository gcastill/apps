import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import * as Updates from 'expo-updates';
import { GameBoard } from './src/components/GameBoard';
import { generateLevel } from './src/game/levelGenerator';
import {
  getPipeLoad,
  getStarRating,
  handleTubeTap,
  isPerfectScore,
  stepSimulation,
} from './src/game/engine';
import { COLOR_PALETTE, ColorId, GameState, PIPE_CAPACITY } from './src/game/types';
import { feedback } from './src/services/feedback';
import {
  DEFAULT_PROGRESS,
  loadProgress,
  SavedProgress,
  saveProgress,
} from './src/services/storage';

const COLOR_EMOJI: Record<ColorId, string> = {
  coral: '🟥',
  cyan: '🟦',
  amber: '🟨',
  violet: '🟪',
  emerald: '🟩',
  rose: '🟧',
  sky: '🩵',
  lime: '🍏',
};

function buildShareText(
  state: GameState,
  starRating: number,
  perfect: boolean,
  timeMs: number
): string {
  const starLine = perfect
    ? '🏆 🌟🌟🌟 PERFECT'
    : starRating === 3
    ? '🥈 ⭐⭐⭐'
    : `${'⭐'.repeat(starRating)}${'☆'.repeat(3 - starRating)}`;

  const trucksRow =
    state.dispatchOrder.length > 0
      ? state.dispatchOrder.map((c) => COLOR_EMOJI[c]).join('')
      : '🟩'.repeat(state.config.numColors);

  const baysText =
    state.openedCount === 0
      ? '0 empty bays'
      : `${state.openedCount} empty ${state.openedCount === 1 ? 'bay' : 'bays'}`;

  return [
    `🚚 Chroma Loop #${state.level}`,
    starLine,
    `🚚 ${trucksRow}`,
    `⏱ ${formatTime(timeMs)} · ${state.moves} moves · ${baysText}`,
  ].join('\n');
}

function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function App() {
  const [progress, setProgress] = useState<SavedProgress>(DEFAULT_PROGRESS);
  const progressRef = useRef<SavedProgress>(DEFAULT_PROGRESS);
  const gameRef = useRef<GameState>(generateLevel(1));
  const [renderTick, setRenderTick] = useState(0);
  const [showWinModal, setShowWinModal] = useState(false);
  const [showLevelsModal, setShowLevelsModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showStarsModal, setShowStarsModal] = useState(false);
  const [countdownStep, setCountdownStep] = useState<3 | 2 | 1 | 'GO' | null>(3);
  const countdownRef = useRef<3 | 2 | 1 | 'GO' | null>(3);
  const pausedRef = useRef(false);
  const elapsedPlayMsRef = useRef(0);
  const [winTimeMs, setWinTimeMs] = useState(0);
  const [isNewBestTime, setIsNewBestTime] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [jumpLevelInput, setJumpLevelInput] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setStatusMessage(null), 1800);
  }, []);

  const persistProgress = useCallback((next: SavedProgress) => {
    progressRef.current = next;
    setProgress(next);
    feedback.setPreferences(next.soundEnabled, next.hapticsEnabled);
    saveProgress(next);
  }, []);

  const clearCountdownTimers = useCallback(() => {
    for (const id of countdownTimersRef.current) {
      clearTimeout(id);
    }
    countdownTimersRef.current = [];
  }, []);

  const triggerCountdown = useCallback(() => {
    clearCountdownTimers();
    elapsedPlayMsRef.current = 0;
    countdownRef.current = 3;
    setCountdownStep(3);
    feedback.playSound('valve');
    feedback.triggerHaptic('drop');

    const t1 = setTimeout(() => {
      countdownRef.current = 2;
      setCountdownStep(2);
      feedback.playSound('valve');
      feedback.triggerHaptic('drop');
    }, 550);

    const t2 = setTimeout(() => {
      countdownRef.current = 1;
      setCountdownStep(1);
      feedback.playSound('valve');
      feedback.triggerHaptic('drop');
    }, 1100);

    const t3 = setTimeout(() => {
      countdownRef.current = 'GO';
      setCountdownStep('GO');
      feedback.playSound('launch');
      feedback.triggerHaptic('valve');
    }, 1650);

    const t4 = setTimeout(() => {
      countdownRef.current = null;
      setCountdownStep(null);
    }, 2050);

    countdownTimersRef.current = [t1, t2, t3, t4];
  }, [clearCountdownTimers]);

  // Keep pause ref synced whenever a modal is open
  useEffect(() => {
    pausedRef.current =
      showWinModal || showLevelsModal || showSettingsModal || showStarsModal;
  }, [showWinModal, showLevelsModal, showSettingsModal, showStarsModal]);

  const startLevel = useCallback(
    (levelNum: number) => {
      gameRef.current = generateLevel(levelNum);
      setShowWinModal(false);
      setShowLevelsModal(false);
      setIsNewBestTime(false);
      triggerCountdown();
      setRenderTick((t) => t + 1);
      const next: SavedProgress = {
        ...progressRef.current,
        currentLevel: levelNum,
      };
      persistProgress(next);
    },
    [persistProgress, triggerCountdown]
  );

  // Initialize audio, lock portrait orientation, & load saved progress
  useEffect(() => {
    let mounted = true;
    if (Platform.OS !== 'web') {
      try {
        // Lazy-require so OTA updates don't crash older binaries lacking ExpoScreenOrientation
        const ScreenOrientation = require('expo-screen-orientation');
        ScreenOrientation.lockAsync(
          ScreenOrientation.OrientationLock.PORTRAIT_UP
        ).catch(() => {
          // Safe fallback if OS rejects orientation lock
        });
      } catch {
        // Native module unavailable in this binary — skip orientation lock
      }
    }
    feedback.init();
    loadProgress().then((saved) => {
      if (!mounted) return;
      progressRef.current = saved;
      setProgress(saved);
      feedback.setPreferences(saved.soundEnabled, saved.hapticsEnabled);
      gameRef.current = generateLevel(saved.currentLevel);
      triggerCountdown();
      setRenderTick((t) => t + 1);
    });
    return () => {
      mounted = false;
      clearCountdownTimers();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      feedback.dispose();
    };
  }, [clearCountdownTimers, triggerCountdown]);

  // Main 60fps requestAnimationFrame simulation loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const isCountingDown =
        countdownRef.current === 3 ||
        countdownRef.current === 2 ||
        countdownRef.current === 1;

      if (
        !isCountingDown &&
        !pausedRef.current &&
        gameRef.current.status === 'playing'
      ) {
        elapsedPlayMsRef.current += Math.min(0.05, Math.max(0, dt)) * 1000;
      }

      stepSimulation(gameRef.current, dt, {
        onDrop: () => {
          feedback.playSound('drop');
          feedback.triggerHaptic('drop');
        },
        onTubeComplete: () => {
          feedback.playSound('complete');
          feedback.triggerHaptic('complete');
        },
        onGateUnlock: () => {
          feedback.playSound('valve');
          feedback.triggerHaptic('valve');
          showToast('Holding bay unlocked!');
        },
        onLevelWin: (level, moves) => {
          feedback.playSound('win');
          feedback.triggerHaptic('win');
          const cur = progressRef.current;
          const prevBest = cur.bestMovesByLevel[level];
          const prevStars = cur.bestStarsByLevel[level] ?? 0;
          const prevTimeMs = cur.bestTimeMsByLevel[level];
          const finalTimeMs = Math.max(1000, Math.round(elapsedPlayMsRef.current));
          const earnedStars = getStarRating(gameRef.current);
          const earnedPerfect = isPerfectScore(gameRef.current);
          setWinTimeMs(finalTimeMs);
          setIsNewBestTime(prevTimeMs === undefined || finalTimeMs < prevTimeMs);
          const updated: SavedProgress = {
            ...cur,
            highestUnlockedLevel: Math.max(cur.highestUnlockedLevel, level + 1),
            bestMovesByLevel: {
              ...cur.bestMovesByLevel,
              [level]: prevBest ? Math.min(prevBest, moves) : moves,
            },
            bestStarsByLevel: {
              ...cur.bestStarsByLevel,
              [level]: Math.max(prevStars, earnedStars),
            },
            bestTimeMsByLevel: {
              ...cur.bestTimeMsByLevel,
              [level]: prevTimeMs
                ? Math.min(prevTimeMs, finalTimeMs)
                : finalTimeMs,
            },
            perfectLevels: {
              ...cur.perfectLevels,
              [level]: Boolean(cur.perfectLevels[level] || earnedPerfect),
            },
          };
          persistProgress(updated);
          setShowWinModal(true);
        },
      });

      setRenderTick((t) => (t + 1) % 1000000);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [persistProgress]);

  const onTapTube = useCallback(
    (tubeId: number) => {
      if (
        countdownRef.current === 3 ||
        countdownRef.current === 2 ||
        countdownRef.current === 1
      ) {
        return;
      }
      const res = handleTubeTap(gameRef.current, tubeId);
      if (res.type === 'launched') {
        feedback.playSound('launch');
        feedback.triggerHaptic('launch');
      } else if (res.type === 'valve') {
        feedback.playSound('valve');
        feedback.triggerHaptic('valve');
        if (res.starLost) {
          showToast('Empty truck opened (−1 ★)');
        }
      } else if (res.type === 'error') {
        feedback.playSound('error');
        feedback.triggerHaptic('error');
        if (res.reason === 'pipe_full') {
          showToast('Conveyor is full! Open an empty truck to catch crates.');
        } else if (res.reason === 'locked') {
          showToast('Truck dispatched (100/100)!');
        } else if (res.reason === 'sole_anchor') {
          showToast('Last color in truck — no matching bay to receive it!');
        } else if (res.reason === 'gated' && res.gate) {
          if (res.gate.type === 'color') {
            const colorName = COLOR_PALETTE[res.gate.requiredColor].name;
            showToast(`Locked until ${colorName} truck departs!`);
          } else {
            const rem = Math.max(
              1,
              res.gate.required - gameRef.current.dispatchOrder.length
            );
            showToast(
              `Holding bay — send ${rem} more ${rem === 1 ? 'truck' : 'trucks'} to unlock!`
            );
          }
        }
      }
      setRenderTick((t) => t + 1);
    },
    [showToast]
  );

  const onRestart = useCallback(() => {
    gameRef.current = generateLevel(gameRef.current.level);
    setShowWinModal(false);
    setIsNewBestTime(false);
    triggerCountdown();
    setRenderTick((t) => t + 1);
  }, [triggerCountdown]);

  const toggleSound = useCallback(() => {
    const cur = progressRef.current;
    persistProgress({ ...cur, soundEnabled: !cur.soundEnabled });
  }, [persistProgress]);

  const toggleHaptics = useCallback(() => {
    const cur = progressRef.current;
    persistProgress({ ...cur, hapticsEnabled: !cur.hapticsEnabled });
  }, [persistProgress]);

  const handleShareResult = useCallback(async () => {
    const curState = gameRef.current;
    const message = buildShareText(
      curState,
      getStarRating(curState),
      isPerfectScore(curState),
      winTimeMs
    );
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(message);
        showToast('Result copied to clipboard!');
      } else {
        await Share.share({ message });
      }
    } catch {
      // User dismissed share sheet
    }
  }, [showToast, winTimeMs]);

  const handleCheckForUpdates = useCallback(async () => {
    if (checkingUpdate) return;
    if (Platform.OS === 'web' || !Updates.isEnabled) {
      setUpdateStatus('OTA updates are only available in installed mobile builds.');
      return;
    }
    setCheckingUpdate(true);
    setUpdateStatus('Checking for updates...');
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        setUpdateStatus("You're on the latest version!");
        setCheckingUpdate(false);
        return;
      }
      setUpdateStatus('Downloading update...');
      await Updates.fetchUpdateAsync();
      setUpdateStatus('Reloading app...');
      await Updates.reloadAsync();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to check for updates.';
      setUpdateStatus(`Update check failed: ${message}`);
      setCheckingUpdate(false);
    }
  }, [checkingUpdate]);

  const state = gameRef.current;
  const pipeLoad = getPipeLoad(state);
  const pipeLoadPct = Math.min(100, Math.round((pipeLoad / PIPE_CAPACITY) * 100));
  const solvedCount = state.tubes.filter((t) => t.locked).length;
  const totalColors = state.config.numColors;

  const starRating = getStarRating(state);
  const perfectNow = isPerfectScore(state);
  const { perfectMoves, threeStarMaxMoves, twoStarMaxMoves } = state;
  const activeStarColor = perfectNow
    ? '#FBBF24'
    : starRating === 3
    ? '#E2E8F0'
    : '#CBD5E1';

  return (
    <LinearGradient
      colors={['#080C18', '#0F172A', '#131C35']}
      style={styles.root}
    >
      <StatusBar style="light" />
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.responsiveShell}>
        {/* Top Navigation & HUD */}
        <View style={styles.header}>
          <View>
            <Text style={styles.brandTitle}>CHROMA LOOP</Text>
            <Pressable
              onPress={() => setShowLevelsModal(true)}
              style={styles.levelBadge}
            >
              <Text style={styles.levelBadgeText}>
                LEVEL {state.level} · {state.config.difficultyLabel.toUpperCase()} ▾
              </Text>
            </Pressable>
          </View>

          <View style={styles.headerRight}>
            <Pressable
              onPress={() => setShowStarsModal(true)}
              hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
              style={({ pressed }) => [
                styles.statChip,
                styles.starChipInteractive,
                perfectNow
                  ? styles.starChipGoldBorder
                  : styles.starChipSilverBorder,
                pressed && styles.controlBtnPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="View star rating breakdown"
            >
              <Text style={styles.statLabel}>
                {perfectNow ? 'GOLD ⓘ' : 'STARS ⓘ'}
              </Text>
              <Text style={[styles.starsHudValue, { color: activeStarColor }]}>
                {'★'.repeat(starRating)}
                <Text style={styles.starsHudEmpty}>
                  {'☆'.repeat(3 - starRating)}
                </Text>
              </Text>
            </Pressable>
            <View style={styles.statChip}>
              <Text style={styles.statLabel}>MOVES</Text>
              <Text style={styles.statValue}>{state.moves}</Text>
            </View>
            <View style={styles.statChip}>
              <Text style={styles.statLabel}>TRUCKS</Text>
              <Text style={styles.statValue}>
                {solvedCount}/{totalColors}
              </Text>
            </View>
          </View>
        </View>

        {/* Pipe Load Bar + Audio/Haptics Toggles */}
        <View style={styles.subBar}>
          <View style={styles.pipeMeterBox}>
            <View style={styles.pipeMeterHeader}>
              <Text style={styles.pipeMeterLabel}>CONVEYOR</Text>
              <Text
                style={[
                  styles.pipeMeterCount,
                  pipeLoadPct >= 80 && styles.pipeMeterWarn,
                ]}
              >
                {pipeLoad} / {PIPE_CAPACITY} crates
              </Text>
            </View>
            <View style={styles.pipeMeterTrack}>
              <View
                style={[
                  styles.pipeMeterFill,
                  {
                    width: `${pipeLoadPct}%`,
                    backgroundColor:
                      pipeLoadPct >= 80
                        ? '#F97316'
                        : pipeLoadPct > 0
                        ? '#38BDF8'
                        : '#334155',
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.timerChip}>
            <Text style={styles.timerLabel}>TIME</Text>
            <Text style={styles.timerValue}>
              {formatTime(elapsedPlayMsRef.current)}
            </Text>
          </View>

          <Pressable
            onPress={() => {
              setUpdateStatus(null);
              setShowSettingsModal(true);
            }}
            style={({ pressed }) => [
              styles.iconPill,
              pressed && styles.controlBtnPressed,
            ]}
            accessibilityLabel="Open settings"
          >
            <Text style={styles.iconPillText}>⚙</Text>
          </Pressable>
        </View>

        {/* Move List Banner / Toast */}
        <View style={styles.bannerSlot}>
          {statusMessage ? (
            <View style={styles.toastPill}>
              <Text style={styles.toastText}>{statusMessage}</Text>
            </View>
          ) : (
            <Pressable
              onPress={() => setShowStarsModal(true)}
              style={styles.moveListPill}
              accessibilityRole="button"
              accessibilityLabel="Level move goals"
            >
              <Text style={styles.moveListGold}>★ Perfect ≤{perfectMoves}m</Text>
              <Text style={styles.moveListSep}>·</Text>
              <Text style={styles.moveListSilver}>
                ★★★ ≤{threeStarMaxMoves}m
              </Text>
              <Text style={styles.moveListSep}>·</Text>
              <Text style={styles.moveListMuted}>★★ ≤{twoStarMaxMoves}m</Text>
            </Pressable>
          )}
        </View>

        {/* Main Interactive Rotating Conveyor + Trucks Canvas */}
        <View style={styles.boardWrap}>
          <GameBoard
            gameState={state}
            renderTick={renderTick}
            onTapTube={onTapTube}
          />
          {countdownStep !== null && (
            <View
              style={styles.countdownOverlay}
              pointerEvents={countdownStep === 'GO' ? 'none' : 'auto'}
            >
              <View style={styles.countdownBadge}>
                <Text style={styles.countdownLevelText}>
                  LEVEL {state.level}
                </Text>
                <Text
                  style={[
                    styles.countdownNumber,
                    countdownStep === 'GO' && styles.countdownGo,
                  ]}
                >
                  {countdownStep === 'GO' ? 'GO!' : countdownStep}
                </Text>
                <Text style={styles.countdownGoalText}>
                  ★ Perfect ≤ {perfectMoves} moves
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Bottom Controls */}
        <View style={styles.controlsBar}>
          <Pressable
            onPress={onRestart}
            style={({ pressed }) => [
              styles.controlBtn,
              pressed && styles.controlBtnPressed,
            ]}
          >
            <Text style={styles.controlBtnText}>↺ Restart Level</Text>
          </Pressable>
        </View>
        </View>

        {/* Level Complete Modal */}
        <Modal
          visible={showWinModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowWinModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text
                style={[
                  styles.modalEyebrow,
                  perfectNow && styles.modalEyebrowPerfect,
                ]}
              >
                {perfectNow
                  ? `LEVEL ${state.level} · PERFECT SCORE!`
                  : `LEVEL ${state.level} CLEARED`}
              </Text>
              <Text style={[styles.modalStars, { color: activeStarColor }]}>
                {'★'.repeat(starRating)}
                <Text style={styles.starsHudEmpty}>
                  {'☆'.repeat(3 - starRating)}
                </Text>
              </Text>
              <Text style={styles.modalSubtitle}>
                All {totalColors} trucks ({totalColors * 100} crates) dispatched
                in {state.moves} moves · {formatTime(winTimeMs)}
              </Text>
              {isNewBestTime ? (
                <View style={styles.newBestPill}>
                  <Text style={styles.newBestText}>⏱ NEW BEST TIME!</Text>
                </View>
              ) : null}

              <Pressable
                onPress={handleShareResult}
                style={({ pressed }) => [
                  styles.shareBtn,
                  pressed && styles.controlBtnPressed,
                ]}
              >
                <Text style={styles.shareBtnText}>📤 Share Result</Text>
              </Pressable>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={onRestart}
                  style={[styles.modalBtn, styles.modalBtnSecondary]}
                >
                  <Text style={styles.modalBtnSecondaryText}>Replay</Text>
                </Pressable>
                <Pressable
                  onPress={() => startLevel(state.level + 1)}
                  style={[styles.modalBtn, styles.modalBtnPrimary]}
                >
                  <Text style={styles.modalBtnPrimaryText}>
                    Level {state.level + 1} →
                  </Text>
                </Pressable>
              </View>

              <Pressable
                onPress={() => {
                  setShowWinModal(false);
                  setShowLevelsModal(true);
                }}
                style={({ pressed }) => [
                  styles.selectLevelBtn,
                  pressed && styles.controlBtnPressed,
                ]}
              >
                <Text style={styles.selectLevelBtnText}>Select Level</Text>
              </Pressable>
            </View>
          </View>
        </Modal>

        {/* Level Picker Modal */}
        <Modal
          visible={showLevelsModal}
          transparent
          animationType="slide"
          onRequestClose={() => setShowLevelsModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, styles.levelsCard]}>
              <View style={styles.levelsHeader}>
                <View style={styles.levelsTitleRow}>
                  <Text style={styles.levelsTitle}>Select Level</Text>
                  <Text style={styles.totalStarsBadge}>
                    ★{' '}
                    {Object.values(progress.bestStarsByLevel).reduce(
                      (sum, s) => sum + s,
                      0
                    )}
                  </Text>
                </View>
                <Pressable onPress={() => setShowLevelsModal(false)}>
                  <Text style={styles.levelsClose}>✕</Text>
                </Pressable>
              </View>
              <View style={styles.jumpRow}>
                <TextInput
                  value={jumpLevelInput}
                  onChangeText={setJumpLevelInput}
                  placeholder="Jump to level (e.g. 100)"
                  placeholderTextColor="#64748B"
                  keyboardType="number-pad"
                  returnKeyType="go"
                  onSubmitEditing={() => {
                    const parsed = parseInt(jumpLevelInput, 10);
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      setJumpLevelInput('');
                      startLevel(parsed);
                    }
                  }}
                  style={styles.jumpInput}
                />
                <Pressable
                  onPress={() => {
                    const parsed = parseInt(jumpLevelInput, 10);
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      setJumpLevelInput('');
                      startLevel(parsed);
                    }
                  }}
                  style={styles.jumpBtn}
                >
                  <Text style={styles.jumpBtnText}>Go</Text>
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.levelsGrid}>
                {Array.from(
                  { length: Math.max(15, progress.highestUnlockedLevel + 3) },
                  (_, idx) => idx + 1
                ).map((lvl) => {
                  const unlocked = lvl <= progress.highestUnlockedLevel;
                  const active = lvl === state.level;
                  const best = progress.bestMovesByLevel[lvl];
                  const bestTimeMs = progress.bestTimeMsByLevel[lvl];
                  const bestStars = progress.bestStarsByLevel[lvl];
                  const isLvlPerfect = Boolean(progress.perfectLevels[lvl]);
                  const hasCleared = best !== undefined || bestStars !== undefined;
                  const starsToShow = isLvlPerfect ? 3 : bestStars ?? 0;
                  const tileStarColor = isLvlPerfect
                    ? '#FBBF24'
                    : starsToShow === 3
                    ? '#E2E8F0'
                    : '#CBD5E1';
                  return (
                    <Pressable
                      key={lvl}
                      disabled={!unlocked}
                      onPress={() => startLevel(lvl)}
                      style={[
                        styles.levelTile,
                        isLvlPerfect && styles.levelTilePerfect,
                        active && styles.levelTileActive,
                        !unlocked && styles.levelTileLocked,
                      ]}
                    >
                      <Text
                        style={[
                          styles.levelTileNum,
                          !unlocked && styles.levelTileLockedText,
                        ]}
                      >
                        {unlocked ? lvl : '🔒'}
                      </Text>
                      {unlocked && hasCleared ? (
                        <Text
                          style={[
                            styles.levelTileStars,
                            { color: tileStarColor },
                          ]}
                        >
                          {'★'.repeat(starsToShow)}
                          <Text style={styles.starsHudEmpty}>
                            {'☆'.repeat(3 - starsToShow)}
                          </Text>
                        </Text>
                      ) : null}
                      {best || bestTimeMs ? (
                        <Text style={styles.levelTileBest}>
                          {best ? `${best}m` : ''}
                          {best && bestTimeMs ? ' · ' : ''}
                          {bestTimeMs ? formatTime(bestTimeMs) : ''}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* Star Breakdown Modal */}
        <Modal
          visible={showStarsModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowStarsModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, styles.settingsCard]}>
              <View style={styles.levelsHeader}>
                <Text style={styles.levelsTitle}>
                  Level {state.level} Star Goals
                </Text>
                <Pressable onPress={() => setShowStarsModal(false)}>
                  <Text style={styles.levelsClose}>✕</Text>
                </Pressable>
              </View>

              <Text style={styles.starsModalSummary}>
                Now: {state.moves} {state.moves === 1 ? 'move' : 'moves'} ·{' '}
                {state.openedCount} empty{' '}
                {state.openedCount === 1 ? 'truck' : 'trucks'} opened. Opening
                each empty truck removes 1 star.
              </Text>

              {[
                {
                  key: 'perfect',
                  stars: 3,
                  color: '#FBBF24',
                  title: `Perfect: ${perfectMoves} moves or fewer`,
                  detail: 'Gold stars · 0 empty trucks opened',
                  isCurrent: perfectNow,
                  isLost: !perfectNow,
                },
                {
                  key: 'three',
                  stars: 3,
                  color: '#E2E8F0',
                  title: `3 Stars: ${perfectMoves + 1}–${threeStarMaxMoves} moves`,
                  detail: 'Silver stars · 0 empty trucks opened',
                  isCurrent: !perfectNow && starRating === 3,
                  isLost: starRating < 3,
                },
                {
                  key: 'two',
                  stars: 2,
                  color: '#CBD5E1',
                  title: `2 Stars: ${threeStarMaxMoves + 1}–${twoStarMaxMoves} moves`,
                  detail: `Or ${threeStarMaxMoves} moves or fewer with 1 empty truck opened`,
                  isCurrent: starRating === 2,
                  isLost: starRating < 2,
                },
                {
                  key: 'one',
                  stars: 1,
                  color: '#94A3B8',
                  title: `1 Star: ${twoStarMaxMoves + 1}+ moves`,
                  detail: 'Or 2 empty trucks opened',
                  isCurrent: starRating === 1,
                  isLost: starRating < 1,
                },
              ].map((tier) => (
                <View
                  key={tier.key}
                  style={[
                    styles.starTierRow,
                    tier.isCurrent &&
                      (tier.key === 'perfect'
                        ? styles.starTierRowCurrent
                        : styles.starTierRowCurrentSilver),
                    tier.isLost && styles.starTierRowLost,
                  ]}
                >
                  <Text style={[styles.starTierIcons, { color: tier.color }]}>
                    {'★'.repeat(tier.stars)}
                    <Text style={styles.starsHudEmpty}>
                      {'☆'.repeat(3 - tier.stars)}
                    </Text>
                  </Text>
                  <View style={styles.starTierTextCol}>
                    <Text style={styles.starTierTitle}>{tier.title}</Text>
                    <Text style={styles.starTierDetail}>{tier.detail}</Text>
                  </View>
                  {tier.isCurrent ? (
                    <View
                      style={[
                        styles.starTierBadge,
                        tier.key !== 'perfect' && styles.starTierBadgeSilver,
                      ]}
                    >
                      <Text
                        style={[
                          styles.starTierBadgeText,
                          tier.key !== 'perfect' &&
                            styles.starTierBadgeTextSilver,
                        ]}
                      >
                        NOW
                      </Text>
                    </View>
                  ) : null}
                </View>
              ))}

              <Pressable
                onPress={() => setShowStarsModal(false)}
                style={[styles.updateBtn, styles.starsDoneBtn]}
              >
                <Text style={styles.updateBtnText}>Got it</Text>
              </Pressable>
            </View>
          </View>
        </Modal>

        {/* Settings Modal */}
        <Modal
          visible={showSettingsModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowSettingsModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, styles.settingsCard]}>
              <View style={styles.levelsHeader}>
                <Text style={styles.levelsTitle}>Settings</Text>
                <Pressable onPress={() => setShowSettingsModal(false)}>
                  <Text style={styles.levelsClose}>✕</Text>
                </Pressable>
              </View>

              <View style={styles.settingRow}>
                <View>
                  <Text style={styles.settingTitle}>Sound Effects</Text>
                  <Text style={styles.settingSub}>
                    Pop, drop, and completion chimes
                  </Text>
                </View>
                <Switch
                  value={progress.soundEnabled}
                  onValueChange={toggleSound}
                  trackColor={{ false: '#334155', true: '#0284C7' }}
                  thumbColor={progress.soundEnabled ? '#38BDF8' : '#94A3B8'}
                />
              </View>

              {Platform.OS !== 'web' && (
                <View style={styles.settingRow}>
                  <View>
                    <Text style={styles.settingTitle}>Haptics</Text>
                    <Text style={styles.settingSub}>
                      Tactile vibration on taps and drops
                    </Text>
                  </View>
                  <Switch
                    value={progress.hapticsEnabled}
                    onValueChange={toggleHaptics}
                    trackColor={{ false: '#334155', true: '#0284C7' }}
                    thumbColor={progress.hapticsEnabled ? '#38BDF8' : '#94A3B8'}
                  />
                </View>
              )}

              <View style={styles.settingDivider} />

              <Pressable
                onPress={handleCheckForUpdates}
                disabled={checkingUpdate}
                style={({ pressed }) => [
                  styles.updateBtn,
                  (pressed || checkingUpdate) && styles.controlBtnPressed,
                ]}
              >
                {checkingUpdate ? (
                  <ActivityIndicator size="small" color="#082F49" />
                ) : (
                  <Text style={styles.updateBtnText}>↻ Check for Updates</Text>
                )}
              </Pressable>

              {updateStatus ? (
                <Text style={styles.updateStatusText}>{updateStatus}</Text>
              ) : null}

              <Text style={styles.versionMeta}>
                Chroma Loop v{Updates.runtimeVersion ?? '1.0.0'}
                {Updates.updateId ? ` · ${Updates.updateId.slice(0, 8)}` : ''}
              </Text>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 44 : 8,
    paddingBottom: 12,
    alignItems: 'center',
  },
  responsiveShell: {
    flex: 1,
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  brandTitle: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 1.6,
  },
  levelBadge: {
    marginTop: 4,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderColor: 'rgba(56, 189, 248, 0.4)',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  levelBadgeText: {
    color: '#7DD3FC',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  headerRight: {
    flexDirection: 'row',
    gap: 6,
  },
  statChip: {
    backgroundColor: 'rgba(30, 41, 59, 0.85)',
    borderColor: 'rgba(148, 163, 184, 0.2)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    minWidth: 52,
  },
  starChipInteractive: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    minWidth: 68,
  },
  starChipGoldBorder: {
    borderColor: 'rgba(251, 191, 36, 0.55)',
  },
  starChipSilverBorder: {
    borderColor: 'rgba(226, 232, 240, 0.42)',
  },
  statLabel: {
    color: '#94A3B8',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  statValue: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
    marginTop: 1,
  },
  starsHudValue: {
    color: '#FBBF24',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 1,
  },
  starsHudEmpty: {
    color: '#475569',
  },
  subBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  pipeMeterBox: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderColor: 'rgba(148, 163, 184, 0.2)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  pipeMeterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  pipeMeterLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  pipeMeterCount: {
    color: '#CBD5E1',
    fontSize: 10,
    fontWeight: '700',
  },
  pipeMeterWarn: {
    color: '#FB923C',
  },
  pipeMeterTrack: {
    height: 6,
    backgroundColor: '#1E293B',
    borderRadius: 999,
    overflow: 'hidden',
  },
  pipeMeterFill: {
    height: '100%',
    borderRadius: 999,
  },
  iconPill: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(30, 41, 59, 0.95)',
    borderColor: 'rgba(148, 163, 184, 0.45)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillMuted: {
    opacity: 0.5,
  },
  iconPillText: {
    color: '#F8FAFC',
    fontSize: 21,
    lineHeight: 24,
  },
  timerChip: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 58,
  },
  timerLabel: {
    color: '#94A3B8',
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  timerValue: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  boardWrap: {
    flex: 1,
    width: '100%',
    position: 'relative',
  },
  countdownOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(8, 12, 24, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  countdownBadge: {
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderColor: 'rgba(56, 189, 248, 0.5)',
    borderWidth: 1.5,
    borderRadius: 24,
    paddingHorizontal: 32,
    paddingVertical: 20,
    alignItems: 'center',
    minWidth: 190,
  },
  countdownLevelText: {
    color: '#7DD3FC',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1.8,
  },
  countdownNumber: {
    color: '#F8FAFC',
    fontSize: 64,
    fontWeight: '900',
    lineHeight: 72,
    marginVertical: 4,
  },
  countdownGo: {
    color: '#34D399',
  },
  countdownGoalText: {
    color: '#FBBF24',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  newBestPill: {
    backgroundColor: 'rgba(52, 211, 153, 0.16)',
    borderColor: 'rgba(52, 211, 153, 0.45)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginTop: -12,
    marginBottom: 16,
  },
  newBestText: {
    color: '#6EE7B7',
    fontSize: 11.5,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  shareBtn: {
    width: '100%',
    backgroundColor: 'rgba(52, 211, 153, 0.18)',
    borderColor: 'rgba(52, 211, 153, 0.5)',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 10,
  },
  shareBtnText: {
    color: '#6EE7B7',
    fontSize: 14,
    fontWeight: '800',
  },
  selectLevelBtn: {
    width: '100%',
    marginTop: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  selectLevelBtnText: {
    color: '#CBD5E1',
    fontSize: 13.5,
    fontWeight: '700',
  },
  bannerSlot: {
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  hintText: {
    color: '#94A3B8',
    fontSize: 11.5,
    textAlign: 'center',
    lineHeight: 16,
    paddingHorizontal: 8,
  },
  moveListPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderColor: 'rgba(148, 163, 184, 0.24)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  moveListGold: {
    color: '#FBBF24',
    fontSize: 11,
    fontWeight: '800',
  },
  moveListSilver: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '700',
  },
  moveListMuted: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
  },
  moveListSep: {
    color: '#475569',
    fontSize: 11,
    fontWeight: '700',
  },
  toastPill: {
    backgroundColor: 'rgba(249, 115, 22, 0.2)',
    borderColor: 'rgba(249, 115, 22, 0.5)',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  toastText: {
    color: '#FDBA74',
    fontSize: 11.5,
    fontWeight: '700',
  },
  controlsBar: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  controlBtn: {
    flex: 1,
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    borderColor: 'rgba(148, 163, 184, 0.25)',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlBtnPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.98 }],
  },
  controlBtnText: {
    color: '#F8FAFC',
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 7, 15, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#131C35',
    borderColor: 'rgba(148, 163, 184, 0.3)',
    borderWidth: 1,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
  },
  modalEyebrow: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1.6,
  },
  modalEyebrowPerfect: {
    color: '#FBBF24',
  },
  modalStars: {
    color: '#FBBF24',
    fontSize: 38,
    marginVertical: 10,
    letterSpacing: 6,
  },
  modalSubtitle: {
    color: '#CBD5E1',
    fontSize: 14.5,
    textAlign: 'center',
    marginBottom: 22,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  modalBtnSecondary: {
    backgroundColor: '#1E293B',
    borderColor: 'rgba(148, 163, 184, 0.25)',
    borderWidth: 1,
  },
  modalBtnSecondaryText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
  },
  modalBtnPrimary: {
    backgroundColor: '#38BDF8',
  },
  modalBtnPrimaryText: {
    color: '#082F49',
    fontSize: 14,
    fontWeight: '900',
  },
  levelsCard: {
    maxHeight: '72%',
    alignItems: 'stretch',
  },
  levelsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  levelsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  levelsTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '900',
  },
  totalStarsBadge: {
    color: '#FBBF24',
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: 'rgba(251, 191, 36, 0.14)',
    borderColor: 'rgba(251, 191, 36, 0.4)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  levelsClose: {
    color: '#94A3B8',
    fontSize: 18,
    fontWeight: '700',
    paddingHorizontal: 6,
  },
  jumpRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  jumpInput: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderColor: 'rgba(148, 163, 184, 0.3)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
  },
  jumpBtn: {
    backgroundColor: '#38BDF8',
    borderRadius: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jumpBtnText: {
    color: '#082F49',
    fontSize: 14,
    fontWeight: '900',
  },
  levelsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  levelTile: {
    width: 72,
    height: 74,
    borderRadius: 14,
    backgroundColor: '#1E293B',
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelTileActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.24)',
    borderColor: '#38BDF8',
    borderWidth: 2,
  },
  levelTilePerfect: {
    borderColor: 'rgba(251, 191, 36, 0.6)',
  },
  levelTileLocked: {
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    borderColor: 'rgba(71, 85, 105, 0.35)',
  },
  levelTileNum: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
  },
  levelTileLockedText: {
    fontSize: 15,
    opacity: 0.55,
  },
  levelTileStars: {
    color: '#FBBF24',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginTop: 1,
  },
  levelTileBest: {
    color: '#34D399',
    fontSize: 9.5,
    fontWeight: '700',
    marginTop: 1,
  },
  settingsCard: {
    alignItems: 'stretch',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  settingTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  settingSub: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  settingDivider: {
    height: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.18)',
    marginVertical: 12,
  },
  updateBtn: {
    backgroundColor: '#38BDF8',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  updateBtnText: {
    color: '#082F49',
    fontSize: 14,
    fontWeight: '900',
  },
  updateStatusText: {
    color: '#7DD3FC',
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 10,
  },
  versionMeta: {
    color: '#64748B',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 14,
  },
  starsModalSummary: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
  },
  starTierRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
  },
  starTierRowCurrent: {
    backgroundColor: 'rgba(251, 191, 36, 0.12)',
    borderColor: 'rgba(251, 191, 36, 0.55)',
  },
  starTierRowCurrentSilver: {
    backgroundColor: 'rgba(226, 232, 240, 0.1)',
    borderColor: 'rgba(226, 232, 240, 0.45)',
  },
  starTierRowLost: {
    opacity: 0.48,
  },
  starTierIcons: {
    color: '#FBBF24',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1,
    minWidth: 52,
  },
  starTierTextCol: {
    flex: 1,
  },
  starTierTitle: {
    color: '#F8FAFC',
    fontSize: 13.5,
    fontWeight: '800',
  },
  starTierDetail: {
    color: '#94A3B8',
    fontSize: 11.5,
    marginTop: 2,
  },
  starTierBadge: {
    backgroundColor: 'rgba(251, 191, 36, 0.22)',
    borderColor: 'rgba(251, 191, 36, 0.5)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  starTierBadgeSilver: {
    backgroundColor: 'rgba(226, 232, 240, 0.18)',
    borderColor: 'rgba(226, 232, 240, 0.45)',
  },
  starTierBadgeText: {
    color: '#FDE047',
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  starTierBadgeTextSilver: {
    color: '#F8FAFC',
  },
  starsDoneBtn: {
    marginTop: 8,
  },
});
