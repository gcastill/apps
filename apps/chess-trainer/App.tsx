import { Ionicons } from '@expo/vector-icons';
import {
  AuthGateScreen,
  loadAuthSession,
  signInWithGoogle,
  signOutCloud,
  type StoredAuthSession,
} from '@gcastill/app-core';
import {
  applyAttemptToProgress,
  createEmptyVisionProgress,
  DEFAULT_VISION_THEMES,
  getTierRating,
  type VisionProgress,
  type VisionPuzzle,
  type VisionRecentAttempt,
  type VisionThemeGroupId,
  type VisionTierId,
} from '@gcastill/chess-core';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { BoardVisionScreen } from './src/screens/BoardVisionScreen';
import { ProgressScreen } from './src/screens/ProgressScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import {
  loadPuzzlesFromBackend,
  loadTrainerPrefs,
  resetAllProgress,
  saveTrainerPrefs,
  syncActiveTierToCloud,
  syncAttemptToCloud,
  syncProgressFromCloud,
  type TrainerPrefs,
} from './src/services/trainerService';

type TabKey = 'train' | 'progress' | 'settings';

export default function App() {
  const [session, setSession] = useState<StoredAuthSession | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>('train');
  const [prefs, setPrefs] = useState<TrainerPrefs>({
    boardTheme: 'green',
    flippedChallenge: false,
    selectedThemes: DEFAULT_VISION_THEMES,
    showThemeHint: false,
  });
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const [progress, setProgress] = useState<VisionProgress>(
    createEmptyVisionProgress()
  );
  const [tierCounts, setTierCounts] = useState<Record<string, number>>({});
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [syncingAttempt, setSyncingAttempt] = useState(false);

  const [queue, setQueue] = useState<VisionPuzzle[]>([]);
  const [loadingPuzzles, setLoadingPuzzles] = useState(false);
  const [puzzleError, setPuzzleError] = useState<string | null>(null);

  const progressRef = useRef(progress);
  progressRef.current = progress;

  // 1. Check persisted Cognito session + local prefs on launch
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [savedSession, savedPrefs] = await Promise.all([
          loadAuthSession(),
          loadTrainerPrefs(),
        ]);
        if (!mounted) return;
        setSession(savedSession);
        setPrefs(savedPrefs);
      } finally {
        if (mounted) setCheckingAuth(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const fetchBatchForTier = useCallback(
    async (
      tier: VisionTierId,
      excludeIds: string[],
      targetRating?: number,
      selectedThemes?: VisionThemeGroupId[]
    ) => {
      setLoadingPuzzles(true);
      setPuzzleError(null);
      try {
        const rating =
          targetRating ?? getTierRating(progressRef.current, tier).rating;
        const puzzles = await loadPuzzlesFromBackend({
          tier,
          targetRating: rating,
          selectedThemes: selectedThemes ?? prefsRef.current.selectedThemes,
          limit: 12,
          excludeIds,
        });
        setQueue(puzzles);
      } catch (err) {
        setPuzzleError(
          err instanceof Error ? err.message : 'Failed to load puzzles.'
        );
      } finally {
        setLoadingPuzzles(false);
      }
    },
    []
  );

  const refreshCloudState = useCallback(async () => {
    setSyncingCloud(true);
    try {
      const { progress: synced, tierCounts: counts } =
        await syncProgressFromCloud();
      setProgress(synced);
      setTierCounts(counts);
      setLastSyncedAt(new Date().toISOString());
      await fetchBatchForTier(
        synced.activeTier,
        synced.recentPuzzleIds,
        getTierRating(synced, synced.activeTier).rating
      );
    } catch (err) {
      setPuzzleError(
        err instanceof Error ? err.message : 'Cloud sync failed.'
      );
    } finally {
      setSyncingCloud(false);
    }
  }, [fetchBatchForTier]);

  // 2. Sync progress & load puzzles as soon as user is authenticated
  useEffect(() => {
    if (!session) return;
    refreshCloudState();
  }, [session, refreshCloudState]);

  const handleSignIn = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const next = await signInWithGoogle('chess-trainer');
      setSession(next);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Sign-in was cancelled or failed.'
      );
    } finally {
      setSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutCloud();
    setSession(null);
    setQueue([]);
    setProgress(createEmptyVisionProgress());
  }, []);

  const handleSelectTier = useCallback(
    (tier: VisionTierId) => {
      const next: VisionProgress = {
        ...progressRef.current,
        activeTier: tier,
        updatedAt: new Date().toISOString(),
      };
      setProgress(next);
      setQueue([]);
      syncActiveTierToCloud(next).catch(() => {});
      fetchBatchForTier(tier, next.recentPuzzleIds);
    },
    [fetchBatchForTier]
  );

  const handleCompleteAttempt = useCallback(
    (result: {
      puzzle: VisionPuzzle;
      solved: boolean;
      usedHint: boolean;
      elapsedMs: number;
      playedUci: string;
    }) => {
      const prev = progressRef.current;
      const { next, ratingDelta, newlyUnlockedTier } = applyAttemptToProgress(
        prev,
        {
          puzzleId: result.puzzle.id,
          tier: result.puzzle.tier,
          plyDepth: result.puzzle.plyDepth,
          puzzleRating: result.puzzle.rating,
          solved: result.solved,
          usedHint: result.usedHint,
          elapsedMs: result.elapsedMs,
          startFen: result.puzzle.startFen,
          movesSan: result.puzzle.movesSan,
          solutionUci: result.puzzle.solutionUci,
          solutionSan: result.puzzle.solutionSan,
          playedUci: result.playedUci,
          sideToMove: result.puzzle.sideToMove,
          explanation: result.puzzle.explanation,
        }
      );

      const ratingBefore = getTierRating(prev, result.puzzle.tier).rating;
      setProgress(next);
      setSyncingAttempt(true);
      syncAttemptToCloud({
        puzzle: result.puzzle,
        solved: result.solved,
        usedHint: result.usedHint,
        elapsedMs: result.elapsedMs,
        ratingBefore,
        playedUci: result.playedUci,
        nextProgress: next,
      })
        .then(() => {
          setLastSyncedAt(new Date().toISOString());
        })
        .catch(() => {
          // Local cache already saved; next cloud sync will reconcile
        })
        .finally(() => {
          setSyncingAttempt(false);
        });

      return { ratingDelta, newlyUnlockedTier };
    },
    []
  );

  const handleNextPuzzle = useCallback(() => {
    setQueue((prevQueue) => {
      const rest = prevQueue.slice(1);
      if (rest.length <= 2) {
        const current = progressRef.current;
        const exclude = [
          ...current.recentPuzzleIds,
          ...rest.map((p) => p.id),
        ];
        loadPuzzlesFromBackend({
          tier: current.activeTier,
          targetRating: getTierRating(current, current.activeTier).rating,
          selectedThemes: prefsRef.current.selectedThemes,
          limit: 12,
          excludeIds: exclude,
        })
          .then((more) => {
            setQueue((q) => {
              const existing = new Set(q.map((p) => p.id));
              return [...q, ...more.filter((p) => !existing.has(p.id))];
            });
          })
          .catch(() => {});
      }
      return rest;
    });
  }, []);

  const handleReplayAttempt = useCallback((attempt: VisionRecentAttempt) => {
    if (!attempt.startFen || !attempt.movesSan || !attempt.solutionUci) return;
    const replayPuzzle: VisionPuzzle = {
      id: attempt.puzzleId,
      exercise: 'board-vision',
      tier: attempt.tier,
      plyDepth: attempt.plyDepth,
      rating: attempt.puzzleRating ?? 1200,
      complexity: attempt.tier,
      startFen: attempt.startFen,
      movesSan: attempt.movesSan,
      solutionUci: attempt.solutionUci,
      solutionSan: attempt.solutionSan ?? attempt.solutionUci,
      sideToMove: attempt.sideToMove ?? 'w',
      themes: [],
      pieceCount: 0,
      explanation: attempt.explanation ?? null,
      source: 'lichess-rewound',
    };
    setQueue((prev) => [replayPuzzle, ...prev.filter((p) => p.id !== replayPuzzle.id)]);
    setActiveTab('train');
  }, []);

  const handleUpdatePrefs = useCallback(
    (next: TrainerPrefs) => {
      const prevKey = [...(prefsRef.current.selectedThemes ?? [])]
        .sort()
        .join(',');
      const nextKey = [...(next.selectedThemes ?? [])].sort().join(',');
      setPrefs(next);
      saveTrainerPrefs(next);
      if (prevKey !== nextKey) {
        setQueue([]);
        fetchBatchForTier(
          progressRef.current.activeTier,
          progressRef.current.recentPuzzleIds,
          undefined,
          next.selectedThemes
        );
      }
    },
    [fetchBatchForTier]
  );

  const handleResetProgress = useCallback(async () => {
    setSyncingCloud(true);
    try {
      const fresh = await resetAllProgress();
      setProgress(fresh);
      setQueue([]);
      setLastSyncedAt(new Date().toISOString());
      await fetchBatchForTier(1, []);
    } finally {
      setSyncingCloud(false);
    }
  }, [fetchBatchForTier]);

  if (!session) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <AuthGateScreen
          appName="Chess Trainer"
          subtitle="Build board vision, track moves in your head, and stop hanging pieces."
          iconName="eye"
          accentColor="#10B981"
          checking={checkingAuth}
          signingIn={signingIn}
          errorMessage={authError}
          onSignIn={handleSignIn}
        />
      </SafeAreaProvider>
    );
  }

  const currentPuzzle = queue[0] ?? null;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <StatusBar style="light" />

        {/* Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brandIcon}>
              <Ionicons name="eye" size={18} color="#10B981" />
            </View>
            <View>
              <Text style={styles.brandTitle}>Chess Trainer</Text>
              <Text style={styles.brandSub}>Board Vision · Don’t Hang</Text>
            </View>
          </View>
        </View>

        {/* Active Screen */}
        <View style={styles.body}>
          {activeTab === 'train' ? (
            <BoardVisionScreen
              puzzle={currentPuzzle}
              loading={loadingPuzzles}
              error={puzzleError}
              progress={progress}
              boardTheme={prefs.boardTheme}
              flippedChallenge={prefs.flippedChallenge}
              showThemeHint={prefs.showThemeHint}
              syncingAttempt={syncingAttempt}
              onRetryLoad={() =>
                fetchBatchForTier(progress.activeTier, progress.recentPuzzleIds)
              }
              onSelectTier={handleSelectTier}
              onCompleteAttempt={handleCompleteAttempt}
              onNextPuzzle={handleNextPuzzle}
            />
          ) : activeTab === 'progress' ? (
            <ProgressScreen
              progress={progress}
              tierCounts={tierCounts}
              onTrainTier={(tier) => {
                handleSelectTier(tier);
                setActiveTab('train');
              }}
              onReplayAttempt={handleReplayAttempt}
            />
          ) : (
            <SettingsScreen
              user={session.user}
              prefs={prefs}
              lastSyncedAt={lastSyncedAt}
              syncing={syncingCloud}
              onUpdatePrefs={handleUpdatePrefs}
              onSyncNow={refreshCloudState}
              onResetProgress={handleResetProgress}
              onSignOut={handleSignOut}
            />
          )}
        </View>

        {/* Bottom Tab Bar */}
        <View style={styles.tabBar}>
          {(
            [
              { key: 'train', label: 'Train', icon: 'eye' },
              { key: 'progress', label: 'Progress', icon: 'stats-chart' },
              { key: 'settings', label: 'Settings', icon: 'settings-outline' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                style={styles.tabItem}
                onPress={() => setActiveTab(tab.key)}
              >
                <Ionicons
                  name={tab.icon}
                  size={21}
                  color={active ? '#10B981' : '#64748B'}
                />
                <Text
                  style={[styles.tabLabel, active && styles.tabLabelActive]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
  },
  brandSub: {
    color: '#64748B',
    fontSize: 11.5,
    fontWeight: '600',
  },
  body: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    backgroundColor: '#0D131C',
    paddingTop: 8,
    paddingBottom: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
  },
  tabLabelActive: {
    color: '#10B981',
  },
});
