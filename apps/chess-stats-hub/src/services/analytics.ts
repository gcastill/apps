import type {
  ChessFilters,
  ChessGame,
  PieceColor,
  TerminationKind,
  TrackedAccount,
} from '../types';

export function pct(num: number, den: number): number {
  if (!den || den <= 0) return 0;
  return Math.round((num / den) * 1000) / 10;
}

export function formatShortDate(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })} · ${d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}

export function filterGames(
  games: ChessGame[],
  accounts: TrackedAccount[],
  filters: ChessFilters
): ChessGame[] {
  const enabledIds = new Set(accounts.filter((a) => a.enabled).map((a) => a.id));
  const now = Date.now();
  const daysMap: Record<string, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
    '180d': 180,
  };
  const cutoff = daysMap[filters.dateRange]
    ? now - daysMap[filters.dateRange] * 86400000
    : 0;

  return games.filter((g) => {
    if (!enabledIds.has(g.accountId)) return false;
    if (filters.accountId !== 'all' && g.accountId !== filters.accountId)
      return false;
    if (filters.timeClass !== 'all' && g.timeClass !== filters.timeClass)
      return false;
    if (cutoff && g.endTime < cutoff) return false;
    if (filters.color !== 'all' && g.color !== filters.color) return false;
    if (filters.rated === 'rated' && !g.rated) return false;
    if (filters.rated === 'unrated' && g.rated) return false;
    return true;
  });
}

export function buildEloDeltaMap(games: ChessGame[]): Map<string, number> {
  const map = new Map<string, number>();
  const streams = new Map<string, ChessGame[]>();
  for (const g of games) {
    if (!g.rated || !g.myRating) {
      map.set(g.id, 0);
      continue;
    }
    const key = `${g.accountId}::${g.timeClass}`;
    const arr = streams.get(key);
    if (arr) arr.push(g);
    else streams.set(key, [g]);
  }
  for (const list of streams.values()) {
    list.sort((a, b) => a.endTime - b.endTime);
    let prev: number | null = null;
    for (const g of list) {
      if (typeof g.ratingDiff === 'number' && Number.isFinite(g.ratingDiff)) {
        map.set(g.id, g.ratingDiff);
      } else if (prev !== null && g.myRating !== null) {
        const diff = g.myRating - prev;
        map.set(g.id, Math.abs(diff) <= 250 ? diff : 0);
      } else {
        map.set(g.id, 0);
      }
      prev = g.myRating;
    }
  }
  return map;
}

export interface SummaryMetrics {
  total: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  scoreRate: number;
  peakRating: number;
  bestStreak: number;
  currentStreak: number;
  w7: number;
  d7: number;
  l7: number;
  avgAccuracy: number | null;
}

export function computeSummary(games: ChessGame[]): SummaryMetrics {
  const total = games.length;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let peakRating = 0;
  let bestStreak = 0;
  let curStreak = 0;
  let w7 = 0;
  let d7 = 0;
  let l7 = 0;
  let accSum = 0;
  let accCount = 0;
  const sevenDaysAgo = Date.now() - 7 * 86400000;

  const chrono = [...games].sort((a, b) => a.endTime - b.endTime);
  for (const g of chrono) {
    if (g.result === 'win') {
      wins++;
      curStreak++;
      if (curStreak > bestStreak) bestStreak = curStreak;
    } else {
      if (g.result === 'draw') draws++;
      else losses++;
      curStreak = 0;
    }
    if (g.myRating && g.myRating > peakRating) peakRating = g.myRating;
    if (g.endTime >= sevenDaysAgo) {
      if (g.result === 'win') w7++;
      else if (g.result === 'draw') d7++;
      else l7++;
    }
    if (typeof g.myAccuracy === 'number' && Number.isFinite(g.myAccuracy)) {
      accSum += g.myAccuracy;
      accCount++;
    }
  }

  return {
    total,
    wins,
    draws,
    losses,
    winRate: pct(wins, total),
    scoreRate: pct(wins + draws * 0.5, total),
    peakRating,
    bestStreak,
    currentStreak: curStreak,
    w7,
    d7,
    l7,
    avgAccuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : null,
  };
}

export interface RatingSeriesLine {
  accountId: string;
  label: string;
  color: string;
  points: Array<{ x: number; y: number }>;
  latest: number;
  peak: number;
}

export function computeRatingSeries(
  games: ChessGame[],
  accounts: TrackedAccount[]
): RatingSeriesLine[] {
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const byAcc = new Map<string, ChessGame[]>();

  for (const g of games) {
    if (!g.myRating || !g.rated) continue;
    const arr = byAcc.get(g.accountId);
    if (arr) arr.push(g);
    else byAcc.set(g.accountId, [g]);
  }

  const lines: RatingSeriesLine[] = [];
  for (const [accId, list] of byAcc.entries()) {
    list.sort((a, b) => a.endTime - b.endTime);
    // Downsample to at most 40 points per line for silky SVG rendering
    const step = Math.max(1, Math.floor(list.length / 40));
    const sampled: ChessGame[] = [];
    for (let i = 0; i < list.length; i += step) sampled.push(list[i]);
    if (sampled[sampled.length - 1] !== list[list.length - 1]) {
      sampled.push(list[list.length - 1]);
    }
    const acc = accMap.get(accId);
    const points = sampled.map((g) => ({ x: g.endTime, y: g.myRating as number }));
    const peak = Math.max(...list.map((g) => g.myRating as number));
    const latest = list[list.length - 1].myRating as number;
    lines.push({
      accountId: accId,
      label: acc
        ? `${acc.username} (${acc.platform === 'chesscom' ? 'CC' : 'LI'})`
        : accId,
      color: acc?.color || '#10B981',
      points,
      latest,
      peak,
    });
  }

  return lines;
}

export interface WeeklyWdlBucket {
  label: string;
  wins: number;
  draws: number;
  losses: number;
  total: number;
}

export function computeWeeklyWdl(
  games: ChessGame[],
  maxWeeks = 10
): WeeklyWdlBucket[] {
  const buckets = new Map<string, WeeklyWdlBucket & { sortKey: number }>();
  for (const g of games) {
    const d = new Date(g.endTime);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(d.getFullYear(), d.getMonth(), diff);
    monday.setHours(0, 0, 0, 0);
    const key = monday.toISOString().slice(0, 10);
    let b = buckets.get(key);
    if (!b) {
      b = {
        label: monday.toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        }),
        wins: 0,
        draws: 0,
        losses: 0,
        total: 0,
        sortKey: monday.getTime(),
      };
      buckets.set(key, b);
    }
    if (g.result === 'win') b.wins++;
    else if (g.result === 'draw') b.draws++;
    else b.losses++;
    b.total++;
  }
  return Array.from(buckets.values())
    .sort((a, b) => a.sortKey - b.sortKey)
    .slice(-maxWeeks);
}

export interface HeatmapCell {
  dateKey: string;
  games: number;
  wins: number;
  losses: number;
  net: number;
}

export function computeHeatmapCells(
  games: ChessGame[],
  weeks = 12
): HeatmapCell[] {
  const byDay = new Map<string, { games: number; wins: number; losses: number }>();
  for (const g of games) {
    const d = new Date(g.endTime);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(d.getDate()).padStart(2, '0')}`;
    const entry = byDay.get(key) || { games: 0, wins: 0, losses: 0 };
    entry.games++;
    if (g.result === 'win') entry.wins++;
    else if (g.result === 'loss') entry.losses++;
    byDay.set(key, entry);
  }

  const totalDays = weeks * 7;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cells: HeatmapCell[] = [];
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(d.getDate()).padStart(2, '0')}`;
    const stats = byDay.get(key) || { games: 0, wins: 0, losses: 0 };
    cells.push({
      dateKey: key,
      games: stats.games,
      wins: stats.wins,
      losses: stats.losses,
      net: stats.wins - stats.losses,
    });
  }
  return cells;
}

export interface TerminationStat {
  kind: TerminationKind;
  label: string;
  wins: number;
  losses: number;
  draws: number;
  total: number;
}

export function computeTerminations(games: ChessGame[]): TerminationStat[] {
  const labels: Record<TerminationKind, string> = {
    checkmate: 'Checkmate',
    resignation: 'Resignation',
    timeout: 'Timeout',
    draw: 'Draw',
    abandoned: 'Abandoned',
    other: 'Other',
  };
  const map = new Map<TerminationKind, TerminationStat>();
  for (const g of games) {
    let entry = map.get(g.termination);
    if (!entry) {
      entry = {
        kind: g.termination,
        label: labels[g.termination] || 'Other',
        wins: 0,
        losses: 0,
        draws: 0,
        total: 0,
      };
      map.set(g.termination, entry);
    }
    if (g.result === 'win') entry.wins++;
    else if (g.result === 'loss') entry.losses++;
    else entry.draws++;
    entry.total++;
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

export interface OpeningStat {
  key: string;
  eco: string;
  name: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  scoreRate: number;
  net: number;
}

export function computeOpenings(
  games: ChessGame[],
  colorFilter: 'all' | PieceColor = 'all'
): OpeningStat[] {
  const map = new Map<string, OpeningStat>();
  for (const g of games) {
    if (colorFilter !== 'all' && g.color !== colorFilter) continue;
    const shortName = g.openingName.split(':')[0].trim() || g.openingName;
    const key = `${g.eco}::${shortName}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        eco: g.eco || '—',
        name: shortName,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        winRate: 0,
        scoreRate: 0,
        net: 0,
      };
      map.set(key, entry);
    }
    entry.games++;
    if (g.result === 'win') entry.wins++;
    else if (g.result === 'draw') entry.draws++;
    else entry.losses++;
  }
  const list = Array.from(map.values());
  for (const o of list) {
    o.winRate = pct(o.wins, o.games);
    o.scoreRate = pct(o.wins + o.draws * 0.5, o.games);
    o.net = o.wins - o.losses;
  }
  return list;
}

export interface TimeTiltAnalytics {
  totalTrackedSec: number;
  myThinkSec: number;
  oppWaitSec: number;
  clockGamesCount: number;
  avgSecPerMove: number;
  phaseAvgSec: [number, number, number]; // Opening, Mid, End
  afterWin: { games: number; wins: number; winRate: number };
  afterLoss: { games: number; wins: number; winRate: number };
  timeOfDay: Array<{ label: string; games: number; wins: number; winRate: number }>;
  dayOfWeek: Array<{ label: string; games: number; wins: number; winRate: number }>;
}

export function computeTimeAndTilt(games: ChessGame[]): TimeTiltAnalytics {
  let totalTrackedSec = 0;
  let myThinkSec = 0;
  let oppWaitSec = 0;
  let clockGamesCount = 0;
  let totalMyMoves = 0;
  const phaseSec = [0, 0, 0];
  const phaseMoves = [0, 0, 0];

  for (const g of games) {
    const ts = g.timeStats;
    if (!ts) continue;
    totalTrackedSec += ts.totalSec || 0;
    if (ts.source === 'clocks' && ts.myThinkSec !== null && ts.oppWaitSec !== null) {
      clockGamesCount++;
      myThinkSec += ts.myThinkSec;
      oppWaitSec += ts.oppWaitSec;
      totalMyMoves += ts.myMoves;
      if (ts.phases) {
        for (let p = 0; p < 3; p++) {
          phaseSec[p] += ts.phases.mySec[p];
          phaseMoves[p] += ts.phases.myMoves[p];
        }
      }
    }
  }

  // Tilt detection: consecutive games within 45 minutes of each other
  const chrono = [...games].sort((a, b) => a.endTime - b.endTime);
  let afterWinGames = 0;
  let afterWinWins = 0;
  let afterLossGames = 0;
  let afterLossWins = 0;
  for (let i = 1; i < chrono.length; i++) {
    const prev = chrono[i - 1];
    const curr = chrono[i];
    if (curr.endTime - prev.endTime > 45 * 60 * 1000) continue;
    if (prev.result === 'win') {
      afterWinGames++;
      if (curr.result === 'win') afterWinWins++;
    } else if (prev.result === 'loss') {
      afterLossGames++;
      if (curr.result === 'win') afterLossWins++;
    }
  }

  // Time of day blocks
  const todSpecs = [
    { label: 'Early (5–9a)', min: 5, max: 9 },
    { label: 'Morning (9a–12p)', min: 9, max: 12 },
    { label: 'Afternoon (12–5p)', min: 12, max: 17 },
    { label: 'Evening (5–9p)', min: 17, max: 21 },
    { label: 'Late (9p–5a)', min: 21, max: 29 },
  ];
  const todBuckets = todSpecs.map((s) => ({
    label: s.label,
    games: 0,
    wins: 0,
    winRate: 0,
  }));
  const dowLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dowBuckets = dowLabels.map((label) => ({
    label,
    games: 0,
    wins: 0,
    winRate: 0,
  }));

  for (const g of games) {
    const d = new Date(g.endTime);
    const hr = d.getHours();
    const adjHr = hr < 5 ? hr + 24 : hr;
    const todIdx = todSpecs.findIndex((s) => adjHr >= s.min && adjHr < s.max);
    if (todIdx >= 0) {
      todBuckets[todIdx].games++;
      if (g.result === 'win') todBuckets[todIdx].wins++;
    }
    const dow = d.getDay();
    dowBuckets[dow].games++;
    if (g.result === 'win') dowBuckets[dow].wins++;
  }

  for (const b of todBuckets) b.winRate = pct(b.wins, b.games);
  for (const b of dowBuckets) b.winRate = pct(b.wins, b.games);

  return {
    totalTrackedSec,
    myThinkSec,
    oppWaitSec,
    clockGamesCount,
    avgSecPerMove: totalMyMoves > 0 ? myThinkSec / totalMyMoves : 0,
    phaseAvgSec: [
      phaseMoves[0] > 0 ? phaseSec[0] / phaseMoves[0] : 0,
      phaseMoves[1] > 0 ? phaseSec[1] / phaseMoves[1] : 0,
      phaseMoves[2] > 0 ? phaseSec[2] / phaseMoves[2] : 0,
    ],
    afterWin: {
      games: afterWinGames,
      wins: afterWinWins,
      winRate: pct(afterWinWins, afterWinGames),
    },
    afterLoss: {
      games: afterLossGames,
      wins: afterLossWins,
      winRate: pct(afterLossWins, afterLossGames),
    },
    timeOfDay: todBuckets,
    dayOfWeek: dowBuckets,
  };
}
