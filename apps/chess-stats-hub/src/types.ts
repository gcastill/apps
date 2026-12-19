export type ChessPlatform = 'chesscom' | 'lichess';
export type TimeClass = 'rapid' | 'blitz' | 'bullet' | 'daily';
export type PieceColor = 'white' | 'black';
export type GameResult = 'win' | 'draw' | 'loss';
export type TerminationKind =
  | 'checkmate'
  | 'resignation'
  | 'timeout'
  | 'abandoned'
  | 'draw'
  | 'other';

export interface AccountSummaryStats {
  rapid: number | null;
  rapidBest?: number | null;
  blitz: number | null;
  bullet: number | null;
  daily?: number | null;
  puzzle: number | null;
  puzzleRush?: number | null;
}

export interface TrackedAccount {
  id: string;
  platform: ChessPlatform;
  username: string;
  label: string;
  color: string;
  enabled: boolean;
  status?: 'idle' | 'loading' | 'live' | 'error';
  syncProgress?: string;
  errorMsg?: string;
  lastSyncedMs?: number | null;
  syncedMonthsWindow?: number | null;
  stats?: AccountSummaryStats | null;
  gamesCount?: number;
}

export interface GamePhaseStats {
  mySec: [number, number, number];
  myMoves: [number, number, number];
  oppSec: [number, number, number];
  oppMoves: [number, number, number];
}

export interface GameTimeStats {
  source: 'clocks' | 'wallclock';
  myThinkSec: number | null;
  oppWaitSec: number | null;
  totalSec: number;
  myMoves: number;
  oppMoves: number;
  phases: GamePhaseStats | null;
}

export interface ChessGame {
  id: string;
  accountId: string;
  platform: ChessPlatform;
  username: string;
  url: string;
  endTime: number;
  timeClass: TimeClass;
  timeControl: string;
  rated: boolean;
  color: PieceColor;
  myRating: number | null;
  ratingDiff?: number | null;
  oppName: string;
  oppRating: number | null;
  result: GameResult;
  termination: TerminationKind;
  eco: string;
  openingName: string;
  moves: number | null;
  myAccuracy: number | null;
  timeStats: GameTimeStats | null;
}

export type DateRangeFilter = 'all' | '7d' | '30d' | '90d' | '180d';
export type RatedFilter = 'rated' | 'all' | 'unrated';

export interface ChessFilters {
  accountId: string; // 'all' or account.id
  timeClass: 'all' | TimeClass;
  dateRange: DateRangeFilter;
  color: 'all' | PieceColor;
  rated: RatedFilter;
}

export interface ChessPreferences {
  accounts: Array<{
    id: string;
    platform: ChessPlatform;
    username: string;
    label: string;
    color: string;
    enabled: boolean;
  }>;
  zenMode: boolean;
  monthsToFetch: number;
  ratedFilter: RatedFilter;
}

export type TabKey = 'overview' | 'openings' | 'timetilt' | 'games' | 'accounts';
