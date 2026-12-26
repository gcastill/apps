export type BoardThemeKey = 'slate' | 'wood' | 'green';

export type MoveGradeKey =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface MoveQualityInfo {
  ply: number;
  grade: MoveGradeKey;
  symbol: string;
  label: string;
  color: string;
  cpLoss: number;
  bestMoveUci?: string | null;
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
