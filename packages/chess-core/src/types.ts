export type BoardThemeKey = 'slate' | 'wood' | 'green';

export interface BoardEvalLine {
  multipv: number;
  scoreCp: number | null;
  mate: number | null;
  pv: string[];
  bestMoveUci: string | null;
}

export interface BoardEvalData {
  fen: string;
  depth: number;
  scoreCp: number | null;
  mate: number | null;
  bestMoveUci: string | null;
  lines: BoardEvalLine[];
}

export type SquareHighlightKind =
  | 'selected'
  | 'correct'
  | 'wrong'
  | 'solution'
  | 'hint';

export type TrainerExerciseId = 'board-vision';

export type VisionThemeGroupId =
  | 'hangingPiece'
  | 'fork'
  | 'pinSkewer'
  | 'discoveredAttack'
  | 'capturingDefender'
  | 'trappedPiece';

export interface VisionThemeOption {
  id: VisionThemeGroupId;
  label: string;
  lichessThemes: string[];
}

export type VisionTierId = 1 | 2 | 3 | 4 | 5;

export interface VisionTierConfig {
  id: VisionTierId;
  name: string;
  shortName: string;
  subtitle: string;
  plyDepth: number;
  minRating: number;
  maxRating: number;
  unlockRequirement: {
    previousTierSolves: number;
    minAccuracy: number; // 0..1
  } | null;
}

export interface VisionPuzzle {
  id: string;
  exercise: TrainerExerciseId;
  tier: VisionTierId;
  plyDepth: number;
  rating: number;
  complexity: number;
  startFen: string;
  movesSan: string[];
  solutionUci: string;
  solutionSan: string;
  sideToMove: 'w' | 'b';
  themes: string[];
  pieceCount: number;
  explanation?: string | null;
  source?: string;
}

export interface VisionPlyStats {
  attempts: number;
  solved: number;
  totalElapsedMs: number;
}

export interface VisionTierProgress {
  attempts: number;
  solved: number;
  cleanSolved: number; // solved without hint
}

export interface VisionRecentAttempt {
  puzzleId: string;
  tier: VisionTierId;
  plyDepth: number;
  solved: boolean;
  usedHint: boolean;
  elapsedMs: number;
  ratingDelta: number;
  at: string;
  startFen?: string;
  movesSan?: string[];
  solutionUci?: string;
  solutionSan?: string;
  playedUci?: string;
  sideToMove?: 'w' | 'b';
  explanation?: string | null;
  puzzleRating?: number;
}

export interface VisionPuzzleDepthRecord {
  attempts: number;
  solved: number;
}

export interface VisionTierRating {
  rating: number;
  peakRating: number;
}

export interface VisionProgress {
  rating: number;
  peakRating: number;
  /** Independent Vision Rating per tier ("1".."5" = 1-Ply..5-Ply) */
  tierRatings?: Record<string, VisionTierRating>;
  totalAttempts: number;
  totalSolved: number;
  currentStreak: number;
  bestStreak: number;
  unlockedTier: VisionTierId;
  activeTier: VisionTierId;
  tierStats: Record<string, VisionTierProgress>;
  plyStats: Record<string, VisionPlyStats>;
  /** Per-puzzle mastery keyed by puzzleId -> plyDepth ("1".."5") -> { attempts, solved } */
  puzzleProgress?: Record<string, Record<string, VisionPuzzleDepthRecord>>;
  recentPuzzleIds: string[];
  recentAttempts: VisionRecentAttempt[];
  updatedAt: string;
  resetAt?: string;
}

export interface VisionReplayFrame {
  step: number; // 0 = startFen, 1..movesSan.length = narrated moves, last = solution
  label: string;
  fen: string;
  lastMove: { from: string; to: string } | null;
  isSolution: boolean;
}
