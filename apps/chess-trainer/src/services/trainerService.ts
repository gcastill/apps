import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  fetchTrainerProgress,
  fetchTrainerPuzzles,
  recordTrainerAttempt,
  resetTrainerProgress,
  saveTrainerProgress,
  type CloudTrainerPuzzle,
} from '@gcastill/app-core';
import {
  createEmptyVisionProgress,
  DEFAULT_VISION_THEMES,
  expandThemeGroupsToLichess,
  getVisionTierConfig,
  sliceVisionPuzzleToPly,
  type BoardThemeKey,
  type VisionProgress,
  type VisionPuzzle,
  type VisionThemeGroupId,
  type VisionTierId,
} from '@gcastill/chess-core';

const PROGRESS_CACHE_KEY = 'chess_trainer_vision_progress_v1';
const PREFS_KEY = 'chess_trainer_prefs_v1';

export interface TrainerPrefs {
  boardTheme: BoardThemeKey;
  flippedChallenge: boolean;
  selectedThemes: VisionThemeGroupId[];
  showThemeHint: boolean;
}

const DEFAULT_PREFS: TrainerPrefs = {
  boardTheme: 'green',
  flippedChallenge: false,
  selectedThemes: DEFAULT_VISION_THEMES,
  showThemeHint: false,
};

export async function loadTrainerPrefs(): Promise<TrainerPrefs> {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<TrainerPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function saveTrainerPrefs(prefs: TrainerPrefs): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage failures
  }
}

export async function loadCachedProgress(): Promise<VisionProgress> {
  try {
    const raw = await AsyncStorage.getItem(PROGRESS_CACHE_KEY);
    if (!raw) return createEmptyVisionProgress();
    return {
      ...createEmptyVisionProgress(),
      ...(JSON.parse(raw) as Partial<VisionProgress>),
    };
  } catch {
    return createEmptyVisionProgress();
  }
}

export async function cacheProgressLocally(
  progress: VisionProgress
): Promise<void> {
  try {
    await AsyncStorage.setItem(PROGRESS_CACHE_KEY, JSON.stringify(progress));
  } catch {
    // ignore storage failures
  }
}

function toVisionPuzzle(raw: CloudTrainerPuzzle): VisionPuzzle {
  const tier = Math.max(1, Math.min(5, Math.round(raw.tier))) as VisionTierId;
  return {
    id: raw.id,
    exercise: 'board-vision',
    tier,
    plyDepth: raw.plyDepth,
    rating: raw.rating,
    complexity: raw.complexity,
    startFen: raw.startFen,
    movesSan: raw.movesSan,
    solutionUci: raw.solutionUci,
    solutionSan: raw.solutionSan,
    sideToMove: raw.sideToMove,
    themes: raw.themes,
    pieceCount: raw.pieceCount,
    explanation: raw.explanation,
    source: raw.source,
  };
}

export async function syncProgressFromCloud(): Promise<{
  progress: VisionProgress;
  tierCounts: Record<string, number>;
}> {
  const local = await loadCachedProgress();
  const res = await fetchTrainerProgress<VisionProgress>('board-vision');
  const cloud = res.progress
    ? { ...createEmptyVisionProgress(), ...res.progress }
    : null;

  if (!cloud) {
    // Seed cloud with local progress if user already has attempts locally
    if (local.totalAttempts > 0) {
      await saveTrainerProgress({
        exercise: 'board-vision',
        rating: local.rating,
        progress: local,
      }).catch(() => {});
    }
    return { progress: local, tierCounts: res.tierCounts };
  }

  // If cloud was explicitly reset more recently than local cache, honor the reset
  const cloudWasReset =
    Boolean(cloud.resetAt) && cloud.resetAt! >= (local.updatedAt || '');

  // Pick whichever snapshot has more attempts (or newer timestamp)
  const useCloud =
    cloudWasReset ||
    cloud.totalAttempts > local.totalAttempts ||
    (cloud.totalAttempts === local.totalAttempts &&
      cloud.updatedAt >= local.updatedAt);

  const chosen = useCloud ? cloud : local;
  await cacheProgressLocally(chosen);
  if (!useCloud && local.totalAttempts > cloud.totalAttempts) {
    await saveTrainerProgress({
      exercise: 'board-vision',
      rating: local.rating,
      progress: local,
    }).catch(() => {});
  }

  return { progress: chosen, tierCounts: res.tierCounts };
}

export async function resetAllProgress(): Promise<VisionProgress> {
  const fresh: VisionProgress = {
    ...createEmptyVisionProgress(),
    resetAt: new Date().toISOString(),
  };
  await cacheProgressLocally(fresh);
  await resetTrainerProgress('board-vision').catch(() => {});
  await saveTrainerProgress({
    exercise: 'board-vision',
    rating: fresh.rating,
    progress: fresh,
  }).catch(() => {});
  return fresh;
}

export async function loadPuzzlesFromBackend(params: {
  tier?: VisionTierId;
  ply?: number;
  targetRating?: number;
  selectedThemes?: VisionThemeGroupId[];
  limit?: number;
  excludeIds?: string[];
}): Promise<VisionPuzzle[]> {
  const targetTier: VisionTierId = params.tier ?? 1;
  const targetPly = params.ply ?? getVisionTierConfig(targetTier).plyDepth;
  const lichessThemes = expandThemeGroupsToLichess(
    params.selectedThemes ?? DEFAULT_VISION_THEMES
  );
  const res = await fetchTrainerPuzzles({
    exercise: 'board-vision',
    tier: targetTier,
    ply: params.ply,
    targetRating: params.targetRating,
    themes: lichessThemes,
    limit: params.limit ?? 12,
    excludeIds: params.excludeIds,
  });
  return res.puzzles.map((raw) =>
    sliceVisionPuzzleToPly(toVisionPuzzle(raw), targetPly, targetTier)
  );
}

export async function syncAttemptToCloud(input: {
  puzzle: VisionPuzzle;
  solved: boolean;
  usedHint: boolean;
  elapsedMs: number;
  ratingBefore: number;
  playedUci?: string;
  nextProgress: VisionProgress;
}): Promise<void> {
  await cacheProgressLocally(input.nextProgress);
  await recordTrainerAttempt({
    exercise: 'board-vision',
    puzzleId: input.puzzle.id,
    tier: input.puzzle.tier,
    plyDepth: input.puzzle.plyDepth,
    solved: input.solved,
    usedHint: input.usedHint,
    elapsedMs: input.elapsedMs,
    ratingBefore: input.ratingBefore,
    ratingAfter: input.nextProgress.rating,
    playedUci: input.playedUci,
    progress: input.nextProgress,
  });
}

export async function syncActiveTierToCloud(
  nextProgress: VisionProgress
): Promise<void> {
  await cacheProgressLocally(nextProgress);
  await saveTrainerProgress({
    exercise: 'board-vision',
    rating: nextProgress.rating,
    progress: nextProgress,
  });
}
