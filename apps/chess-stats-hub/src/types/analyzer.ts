export type BoardThemeKey = 'slate' | 'wood' | 'green';

export type MoveGradeKey =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface MoveQualityInfo {
  ply?: number;
  grade: MoveGradeKey;
  symbol: string;
  label: string;
  color: string;
  cpLoss: number;
  bestMoveUci?: string | null;
  bestMoveSan?: string | null;
  bestLineSan?: string;
  evalBefore?: string;
  evalAfter?: string;
}

export interface PlyEvalPoint {
  ply: number;
  scoreCp: number | null;
  mate: number | null;
  bestMoveUci: string | null;
  pv: string[];
}

export interface GameAnalysisSummary {
  whiteAccuracy: number;
  blackAccuracy: number;
  counts: {
    white: Record<MoveGradeKey, number>;
    black: Record<MoveGradeKey, number>;
  };
  bookPlies: number;
  depth: number;
  totalPlies: number;
}

export interface CoachKeyMoment {
  ply: number;
  moveLabel: string;
  tag: 'blunder' | 'mistake' | 'inaccuracy' | 'turning_point' | 'brilliant';
  title: string;
  explanation: string;
  betterIdea: string;
  betterLineSan?: string;
}

export interface GameCoachResponse {
  verdict: string;
  openingReview: string;
  keyMoments: CoachKeyMoment[];
  takeaway: string;
}

export interface StoredGameAnalysis {
  gameId: string;
  grades: Record<number, MoveQualityInfo>;
  evals: PlyEvalPoint[];
  summary: GameAnalysisSummary;
  coaching: GameCoachResponse | null;
  analyzedAt: string;
  engine: string;
}

export interface NativeReviewProgress {
  done: number;
  total: number;
}

export interface NativeAnalyzerGame {
  id: string;
  pgn: string;
  white: string;
  black: string;
  whiteElo?: string | number;
  blackElo?: string | number;
  flipped?: boolean;
  timeClass?: string;
  result?: string;
  termination?: string;
  openingName?: string;
  endTime?: number;
  targetPly?: number;
}

export interface NativeEvalLine {
  multipv: number;
  scoreCp: number | null;
  mate: number | null;
  pv: string[];
  bestMoveUci: string | null;
}

export interface NativeEvalData {
  fen: string;
  depth: number;
  scoreCp: number | null;
  mate: number | null;
  bestMoveUci: string | null;
  lines: NativeEvalLine[];
}

export interface ExploreStep {
  san: string;
  from: string;
  to: string;
  fen: string;
}
