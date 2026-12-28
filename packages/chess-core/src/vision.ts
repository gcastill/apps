import { Chess } from 'chess.js';
import type {
  VisionProgress,
  VisionPuzzle,
  VisionReplayFrame,
  VisionThemeGroupId,
  VisionThemeOption,
  VisionTierConfig,
  VisionTierId,
} from './types';

export const VISION_THEME_OPTIONS: readonly VisionThemeOption[] = [
  {
    id: 'hangingPiece',
    label: 'Hanging Pieces',
    lichessThemes: ['hangingPiece'],
  },
  {
    id: 'fork',
    label: 'Forks',
    lichessThemes: ['fork'],
  },
  {
    id: 'pinSkewer',
    label: 'Pins & Skewers',
    lichessThemes: ['pin', 'skewer'],
  },
  {
    id: 'discoveredAttack',
    label: 'Discovered Attacks',
    lichessThemes: ['discoveredAttack'],
  },
  {
    id: 'capturingDefender',
    label: 'Capturing Defender',
    lichessThemes: ['capturingDefender'],
  },
  {
    id: 'trappedPiece',
    label: 'Trapped Pieces',
    lichessThemes: ['trappedPiece'],
  },
] as const;

export const DEFAULT_VISION_THEMES: VisionThemeGroupId[] = ['hangingPiece'];

export function expandThemeGroupsToLichess(
  groups: VisionThemeGroupId[]
): string[] {
  const out = new Set<string>();
  const active = groups.length > 0 ? groups : DEFAULT_VISION_THEMES;
  for (const id of active) {
    const opt = VISION_THEME_OPTIONS.find((o) => o.id === id);
    if (opt) {
      for (const t of opt.lichessThemes) out.add(t);
    }
  }
  return Array.from(out);
}

const DISPLAY_THEME_MAP: Record<string, string> = {
  hangingPiece: 'Hanging Piece',
  fork: 'Fork',
  pin: 'Pin',
  skewer: 'Skewer',
  discoveredAttack: 'Discovered Attack',
  capturingDefender: 'Capturing Defender',
  trappedPiece: 'Trapped Piece',
};

export function getDisplayThemeBadges(themes: string[]): string[] {
  const labels = themes
    .map((t) => DISPLAY_THEME_MAP[t])
    .filter((v): v is string => Boolean(v));
  return Array.from(new Set(labels)).slice(0, 2);
}

export const VISION_TIERS: readonly VisionTierConfig[] = [
  {
    id: 1,
    name: 'Tier 1 · 1-Ply',
    shortName: '1-Ply',
    subtitle: 'Track 1 move in your head and punish the blunder.',
    plyDepth: 1,
    minRating: 600,
    maxRating: 2250,
    unlockRequirement: null,
  },
  {
    id: 2,
    name: 'Tier 2 · 2-Ply',
    shortName: '2-Ply',
    subtitle: 'Track 2 half-moves blind before finding the winning move.',
    plyDepth: 2,
    minRating: 600,
    maxRating: 2250,
    unlockRequirement: { previousTierSolves: 4, minAccuracy: 0.7 },
  },
  {
    id: 3,
    name: 'Tier 3 · 3-Ply',
    shortName: '3-Ply',
    subtitle: 'Hold 3 half-moves in your head and spot the punishment.',
    plyDepth: 3,
    minRating: 600,
    maxRating: 2250,
    unlockRequirement: { previousTierSolves: 5, minAccuracy: 0.7 },
  },
  {
    id: 4,
    name: 'Tier 4 · 4-Ply',
    shortName: '4-Ply',
    subtitle: 'Deep 4-ply visualization across evolving positions.',
    plyDepth: 4,
    minRating: 600,
    maxRating: 2250,
    unlockRequirement: { previousTierSolves: 6, minAccuracy: 0.75 },
  },
  {
    id: 5,
    name: 'Tier 5 · 5-Ply',
    shortName: '5-Ply',
    subtitle: 'Master-level 5 half-moves blind before the winning strike.',
    plyDepth: 5,
    minRating: 600,
    maxRating: 2250,
    unlockRequirement: { previousTierSolves: 6, minAccuracy: 0.75 },
  },
] as const;

export function getVisionTierConfig(tier: VisionTierId): VisionTierConfig {
  return VISION_TIERS.find((t) => t.id === tier) ?? VISION_TIERS[0];
}

export function getTierRating(
  progress: VisionProgress,
  tier: VisionTierId
): { rating: number; peakRating: number } {
  const rec = progress.tierRatings?.[String(tier)];
  if (rec && Number.isFinite(rec.rating)) {
    return rec;
  }
  return { rating: 1000, peakRating: 1000 };
}

export function createEmptyVisionProgress(): VisionProgress {
  return {
    rating: 1000,
    peakRating: 1000,
    tierRatings: {
      '1': { rating: 1000, peakRating: 1000 },
      '2': { rating: 1000, peakRating: 1000 },
      '3': { rating: 1000, peakRating: 1000 },
      '4': { rating: 1000, peakRating: 1000 },
      '5': { rating: 1000, peakRating: 1000 },
    },
    totalAttempts: 0,
    totalSolved: 0,
    currentStreak: 0,
    bestStreak: 0,
    unlockedTier: 1,
    activeTier: 1,
    tierStats: {},
    plyStats: {},
    puzzleProgress: {},
    recentPuzzleIds: [],
    recentAttempts: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Slices a puzzle that stores a deeper pre-blunder window (e.g. 4 plies)
 * down to any target ply depth (1..movesSan.length) by advancing the startFen.
 * This allows the exact same Lichess puzzle to appear in Tier 1 (1-ply),
 * Tier 2 (2-ply), Tier 3/4 (3-ply), or Tier 5 (4-ply).
 */
export function sliceVisionPuzzleToPly(
  puzzle: VisionPuzzle,
  targetPly: number,
  targetTier: VisionTierId
): VisionPuzzle {
  const clampedPly = Math.max(1, Math.min(targetPly, puzzle.movesSan.length));
  const skip = puzzle.movesSan.length - clampedPly;
  if (skip <= 0 && puzzle.tier === targetTier && puzzle.plyDepth === clampedPly) {
    return puzzle;
  }

  const chess = new Chess();
  chess.load(puzzle.startFen);
  for (let i = 0; i < skip; i++) {
    chess.move(puzzle.movesSan[i]);
  }
  const slicedStartFen = chess.fen();
  const slicedMoves = puzzle.movesSan.slice(skip);

  return {
    ...puzzle,
    tier: targetTier,
    plyDepth: slicedMoves.length,
    startFen: slicedStartFen,
    movesSan: slicedMoves,
    explanation: `After ${slicedMoves.join(' ')}, ${puzzle.solutionSan} punishes the blunder.`,
  };
}

/**
 * Formats move pills with proper chess move numbering from startFen.
 * Example: if Black moves first on move 4, produces ["4...d6", "5. Bc3", "5...Bf5"].
 */
export function formatVisionMovePills(
  startFen: string,
  movesSan: string[]
): Array<{ index: number; color: 'w' | 'b'; moveNumber: number; san: string; label: string }> {
  const chess = new Chess();
  try {
    chess.load(startFen);
  } catch {
    return movesSan.map((san, idx) => ({
      index: idx,
      color: idx % 2 === 0 ? 'w' : 'b',
      moveNumber: Math.floor(idx / 2) + 1,
      san,
      label: san,
    }));
  }

  const pills: Array<{
    index: number;
    color: 'w' | 'b';
    moveNumber: number;
    san: string;
    label: string;
  }> = [];

  let fullMove = Number(startFen.split(' ')[5] ?? '1') || 1;
  let turn: 'w' | 'b' = chess.turn();

  for (let i = 0; i < movesSan.length; i++) {
    const san = movesSan[i];
    const label = turn === 'w' ? `${fullMove}. ${san}` : `${fullMove}...${san}`;
    pills.push({
      index: i,
      color: turn,
      moveNumber: fullMove,
      san,
      label,
    });
    if (turn === 'b') {
      fullMove += 1;
      turn = 'w';
    } else {
      turn = 'b';
    }
  }

  return pills;
}

/**
 * Steps the board forward by `revealedCount` moves (0 = frozen start position).
 */
export function buildLichessAnalysisUrl(
  fen: string,
  color: 'w' | 'b' = 'w'
): string {
  const encodedFen = fen.trim().replace(/ /g, '_');
  const side = color === 'b' ? 'black' : 'white';
  return `https://lichess.org/analysis/${encodedFen}?color=${side}`;
}

export function getVisionBoardStateAtStep(
  startFen: string,
  movesSan: string[],
  revealedCount: number
): { fen: string; lastMove: { from: string; to: string } | null } {
  const chess = new Chess();
  chess.load(startFen);
  const clamped = Math.max(0, Math.min(revealedCount, movesSan.length));
  let lastMove: { from: string; to: string } | null = null;
  for (let i = 0; i < clamped; i++) {
    const applied = chess.move(movesSan[i]);
    if (!applied) break;
    lastMove = { from: applied.from, to: applied.to };
  }
  return { fen: chess.fen(), lastMove };
}

/**
 * Builds every replay frame: [Start, Move 1, ..., Move N, Solution].
 */
export function buildVisionReplayFrames(puzzle: VisionPuzzle): VisionReplayFrame[] {
  const chess = new Chess();
  chess.load(puzzle.startFen);
  const pills = formatVisionMovePills(puzzle.startFen, puzzle.movesSan);

  const frames: VisionReplayFrame[] = [
    {
      step: 0,
      label: 'Start',
      fen: chess.fen(),
      lastMove: null,
      isSolution: false,
    },
  ];

  for (let i = 0; i < puzzle.movesSan.length; i++) {
    const applied = chess.move(puzzle.movesSan[i]);
    if (!applied) break;
    frames.push({
      step: i + 1,
      label: pills[i]?.label ?? puzzle.movesSan[i],
      fen: chess.fen(),
      lastMove: { from: applied.from, to: applied.to },
      isSolution: false,
    });
  }

  const solFrom = puzzle.solutionUci.slice(0, 2);
  const solTo = puzzle.solutionUci.slice(2, 4);
  const solPromo = puzzle.solutionUci.length >= 5 ? puzzle.solutionUci[4] : undefined;
  const solMove = chess.move({
    from: solFrom,
    to: solTo,
    ...(solPromo ? { promotion: solPromo } : {}),
  });

  if (solMove) {
    frames.push({
      step: frames.length,
      label: `Win: ${solMove.san}`,
      fen: chess.fen(),
      lastMove: { from: solMove.from, to: solMove.to },
      isSolution: true,
    });
  }

  return frames;
}

export function validateVisionMove(
  puzzle: VisionPuzzle,
  fromSquare: string,
  toSquare: string
): {
  correct: boolean;
  expectedFrom: string;
  expectedTo: string;
  playedUci: string;
  isLegalInFinalPos: boolean;
} {
  const expectedFrom = puzzle.solutionUci.slice(0, 2).toLowerCase();
  const expectedTo = puzzle.solutionUci.slice(2, 4).toLowerCase();
  const f = fromSquare.toLowerCase();
  const t = toSquare.toLowerCase();

  let isLegalInFinalPos = false;
  try {
    const chess = new Chess();
    chess.load(puzzle.startFen);
    for (const san of puzzle.movesSan) {
      chess.move(san);
    }
    const legal = chess.moves({ verbose: true });
    isLegalInFinalPos = legal.some((m) => m.from === f && m.to === t);
  } catch {
    isLegalInFinalPos = false;
  }

  return {
    correct: f === expectedFrom && t === expectedTo,
    expectedFrom,
    expectedTo,
    playedUci: `${f}${t}`,
    isLegalInFinalPos,
  };
}

export function computeVisionRatingDelta(
  playerRating: number,
  puzzleRating: number,
  solved: boolean,
  usedHint: boolean
): number {
  const expected = 1 / (1 + Math.pow(10, (puzzleRating - playerRating) / 400));
  const k = 28;
  const score = solved ? (usedHint ? 0.65 : 1) : 0;
  let delta = Math.round(k * (score - expected));
  if (solved && !usedHint && delta < 4) delta = 4;
  if (solved && usedHint && delta < 1) delta = 1;
  if (!solved && delta > -4) delta = -4;
  return delta;
}

export function computeUnlockedTier(
  tierStats: Record<string, { attempts: number; solved: number; cleanSolved: number }>,
  currentUnlocked: VisionTierId
): VisionTierId {
  let unlocked: VisionTierId = currentUnlocked;
  for (const tier of VISION_TIERS) {
    if (tier.id <= unlocked) continue;
    const req = tier.unlockRequirement;
    if (!req) {
      unlocked = tier.id;
      continue;
    }
    const prevKey = String(tier.id - 1);
    const prev = tierStats[prevKey];
    if (!prev || prev.cleanSolved < req.previousTierSolves) break;
    const acc = prev.attempts > 0 ? prev.solved / prev.attempts : 0;
    if (acc >= req.minAccuracy) {
      unlocked = tier.id;
    } else {
      break;
    }
  }
  return unlocked;
}

export function applyAttemptToProgress(
  prev: VisionProgress,
  attempt: {
    puzzleId: string;
    tier: VisionTierId;
    plyDepth: number;
    puzzleRating: number;
    solved: boolean;
    usedHint: boolean;
    elapsedMs: number;
    startFen?: string;
    movesSan?: string[];
    solutionUci?: string;
    solutionSan?: string;
    playedUci?: string;
    sideToMove?: 'w' | 'b';
    explanation?: string | null;
  }
): { next: VisionProgress; ratingDelta: number; newlyUnlockedTier: VisionTierId | null } {
  const tierKey = String(attempt.tier);
  const currentTierRating = getTierRating(prev, attempt.tier);
  const ratingDelta = computeVisionRatingDelta(
    currentTierRating.rating,
    attempt.puzzleRating,
    attempt.solved,
    attempt.usedHint
  );
  const nextTierRating = Math.max(
    400,
    Math.min(2800, currentTierRating.rating + ratingDelta)
  );
  const nextTierRatings = {
    ...(prev.tierRatings ?? {}),
    [tierKey]: {
      rating: nextTierRating,
      peakRating: Math.max(currentTierRating.peakRating, nextTierRating),
    },
  };

  const prevTier = prev.tierStats[tierKey] ?? {
    attempts: 0,
    solved: 0,
    cleanSolved: 0,
  };
  const nextTierStats = {
    ...prev.tierStats,
    [tierKey]: {
      attempts: prevTier.attempts + 1,
      solved: prevTier.solved + (attempt.solved ? 1 : 0),
      cleanSolved:
        prevTier.cleanSolved + (attempt.solved && !attempt.usedHint ? 1 : 0),
    },
  };

  const plyKey = String(attempt.plyDepth);
  const prevPly = prev.plyStats[plyKey] ?? {
    attempts: 0,
    solved: 0,
    totalElapsedMs: 0,
  };
  const nextPlyStats = {
    ...prev.plyStats,
    [plyKey]: {
      attempts: prevPly.attempts + 1,
      solved: prevPly.solved + (attempt.solved ? 1 : 0),
      totalElapsedMs: prevPly.totalElapsedMs + Math.max(0, attempt.elapsedMs),
    },
  };

  const nextStreak = attempt.solved ? prev.currentStreak + 1 : 0;
  const unlockedTier = computeUnlockedTier(nextTierStats, prev.unlockedTier);
  const newlyUnlockedTier =
    unlockedTier > prev.unlockedTier ? unlockedTier : null;

  // Track per-puzzle progress across ply depths (e.g. lichess_00008 -> { "1": {..}, "3": {..} })
  const prevPuzzleMap = prev.puzzleProgress ?? {};
  const prevForPuzzle = prevPuzzleMap[attempt.puzzleId] ?? {};
  const prevForPly = prevForPuzzle[plyKey] ?? { attempts: 0, solved: 0 };
  const nextPuzzleProgress = {
    ...prevPuzzleMap,
    [attempt.puzzleId]: {
      ...prevForPuzzle,
      [plyKey]: {
        attempts: prevForPly.attempts + 1,
        solved: prevForPly.solved + (attempt.solved ? 1 : 0),
      },
    },
  };

  // Track recent puzzle+tier keys so a puzzle seen in Tier 1 can still appear in Tier 2+
  const seenKey = `${attempt.puzzleId}@t${attempt.tier}`;
  const recentPuzzleIds = [
    seenKey,
    ...prev.recentPuzzleIds.filter((id) => id !== seenKey && id !== attempt.puzzleId),
  ].slice(0, 80);

  const now = new Date().toISOString();
  const recentAttempts = [
    {
      puzzleId: attempt.puzzleId,
      tier: attempt.tier,
      plyDepth: attempt.plyDepth,
      solved: attempt.solved,
      usedHint: attempt.usedHint,
      elapsedMs: attempt.elapsedMs,
      ratingDelta,
      at: now,
      startFen: attempt.startFen,
      movesSan: attempt.movesSan,
      solutionUci: attempt.solutionUci,
      solutionSan: attempt.solutionSan,
      playedUci: attempt.playedUci,
      sideToMove: attempt.sideToMove,
      explanation: attempt.explanation ?? null,
      puzzleRating: attempt.puzzleRating,
    },
    ...prev.recentAttempts,
  ].slice(0, 60);

  const next: VisionProgress = {
    rating: nextTierRating,
    peakRating: Math.max(prev.peakRating, nextTierRating),
    tierRatings: nextTierRatings,
    totalAttempts: prev.totalAttempts + 1,
    totalSolved: prev.totalSolved + (attempt.solved ? 1 : 0),
    currentStreak: nextStreak,
    bestStreak: Math.max(prev.bestStreak, nextStreak),
    unlockedTier,
    activeTier: prev.activeTier,
    tierStats: nextTierStats,
    plyStats: nextPlyStats,
    puzzleProgress: nextPuzzleProgress,
    recentPuzzleIds,
    recentAttempts,
    updatedAt: now,
  };

  return { next, ratingDelta, newlyUnlockedTier };
}
