import type {
  AccountSummaryStats,
  ChessGame,
  GameResult,
  PieceColor,
  TerminationKind,
  TimeClass,
  TrackedAccount,
} from '../types';
import { parseLichessTimeStats, parsePgnTimeStats } from './timeStats';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(
  url: string,
  options: RequestInit = {},
  maxRetries = 3
): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, options);
    lastRes = res;
    if (res.status !== 429 && res.status < 500) {
      return res;
    }
    if (attempt < maxRetries) {
      await sleep(600 * Math.pow(2, attempt));
    }
  }
  return lastRes as Response;
}

function countMovesFromPgn(pgn: string | undefined): number | null {
  if (!pgn) return null;
  const body = pgn.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ');
  const matches = body.match(/\b(\d+)\.(?!\.)/g);
  if (!matches || matches.length === 0) return null;
  const last = parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(last) && last > 0 ? last : null;
}

function parseOpeningFromChessCom(game: {
  pgn?: string;
  eco?: string;
}): { eco: string; openingName: string } {
  let eco = '';
  let name = '';
  if (game.pgn) {
    const ecoMatch = game.pgn.match(/\[ECO\s+"([^"]+)"\]/);
    if (ecoMatch) eco = ecoMatch[1];
    const urlMatch = game.pgn.match(/\[ECOUrl\s+"([^"]+)"\]/);
    if (urlMatch) {
      const slug = urlMatch[1].split('/openings/')[1] || '';
      if (slug) {
        name = decodeURIComponent(slug)
          .replace(/-/g, ' ')
          .replace(/\b\d+\.\.\.?\s*[a-zA-Z0-9+#=]+/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      }
    }
  }
  if (!name && game.eco && game.eco.includes('/openings/')) {
    const slug = game.eco.split('/openings/')[1] || '';
    name = decodeURIComponent(slug)
      .replace(/-/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return { eco: eco || '—', openingName: name || 'Unclassified Opening' };
}

function mapChessComOutcome(
  myRes: string,
  oppRes: string
): { result: GameResult; termination: TerminationKind } {
  const drawSet = new Set([
    'agreed',
    'repetition',
    'stalemate',
    'insufficient',
    '50move',
    'timevsinsufficient',
  ]);
  if (myRes === 'win') {
    let term: TerminationKind = 'other';
    if (oppRes === 'checkmated') term = 'checkmate';
    else if (oppRes === 'resigned') term = 'resignation';
    else if (oppRes === 'timeout') term = 'timeout';
    else if (oppRes === 'abandoned') term = 'abandoned';
    return { result: 'win', termination: term };
  }
  if (drawSet.has(myRes)) {
    return { result: 'draw', termination: 'draw' };
  }
  let term: TerminationKind = 'other';
  if (myRes === 'checkmated') term = 'checkmate';
  else if (myRes === 'resigned') term = 'resignation';
  else if (myRes === 'timeout') term = 'timeout';
  else if (myRes === 'abandoned') term = 'abandoned';
  return { result: 'loss', termination: term };
}

function archiveUrlToYm(url: string): number {
  const m = String(url).match(/\/(\d{4})\/(\d{2})$/);
  return m ? Number(m[1]) * 100 + Number(m[2]) : 0;
}

export async function fetchChessComAccount(
  acc: TrackedAccount,
  monthsCount: number,
  sinceMs: number | null,
  onProgress?: (progress: string) => void
): Promise<{ stats: AccountSummaryStats; games: ChessGame[] }> {
  const slug = encodeURIComponent(acc.username.trim().toLowerCase());
  const statsRes = await fetchWithRetry(
    `https://api.chess.com/pub/player/${slug}/stats`
  );
  if (statsRes.status === 404) {
    throw new Error(`Account "${acc.username}" not found on Chess.com`);
  }
  if (!statsRes.ok) {
    throw new Error(`Chess.com API error (${statsRes.status})`);
  }
  const statsJson = (await statsRes.json()) as Record<string, any>;

  const archivesRes = await fetchWithRetry(
    `https://api.chess.com/pub/player/${slug}/games/archives`
  );
  if (!archivesRes.ok) {
    throw new Error(`Could not fetch archives (${archivesRes.status})`);
  }
  const archivesJson = (await archivesRes.json()) as { archives?: string[] };
  const archiveUrls = Array.isArray(archivesJson.archives)
    ? archivesJson.archives
    : [];

  let recentUrls: string[];
  if (sinceMs) {
    const d = new Date(Math.max(0, sinceMs - 86400000));
    const minYm = d.getUTCFullYear() * 100 + (d.getUTCMonth() + 1);
    recentUrls = archiveUrls
      .filter((u) => archiveUrlToYm(u) >= minYm)
      .reverse();
    if (recentUrls.length === 0 && archiveUrls.length > 0) {
      recentUrls = [archiveUrls[archiveUrls.length - 1]];
    }
  } else {
    recentUrls =
      monthsCount > 0
        ? archiveUrls.slice(-monthsCount).reverse()
        : [...archiveUrls].reverse();
  }

  const parsedGames: ChessGame[] = [];

  for (let i = 0; i < recentUrls.length; i++) {
    onProgress?.(`${i + 1}/${recentUrls.length} mo`);
    if (i > 0) await sleep(220);
    const monthRes = await fetchWithRetry(recentUrls[i]);
    if (!monthRes.ok) continue;
    const monthJson = (await monthRes.json()) as { games?: any[] };
    const list = Array.isArray(monthJson.games) ? monthJson.games : [];

    for (const g of list) {
      if (g.rules && g.rules !== 'chess') continue;
      if (!g.white || !g.black) continue;
      const endMs = (g.end_time || 0) * 1000;
      if (sinceMs && endMs < sinceMs - 60000) continue;

      const isWhite =
        (g.white.username || '').toLowerCase() === acc.username.toLowerCase();
      const me = isWhite ? g.white : g.black;
      const opp = isWhite ? g.black : g.white;
      const myColor: PieceColor = isWhite ? 'white' : 'black';
      const { result, termination } = mapChessComOutcome(me.result, opp.result);
      const { eco, openingName } = parseOpeningFromChessCom(g);
      const tc: TimeClass = ['rapid', 'blitz', 'bullet', 'daily'].includes(
        g.time_class
      )
        ? g.time_class
        : 'rapid';
      const moveCount = countMovesFromPgn(g.pgn);
      const rawAcc = g.accuracies
        ? isWhite
          ? g.accuracies.white
          : g.accuracies.black
        : null;
      const myAccuracy =
        rawAcc !== undefined &&
        rawAcc !== null &&
        Number.isFinite(Number(rawAcc))
          ? Number(rawAcc)
          : null;
      const timeStats = parsePgnTimeStats(
        g.pgn,
        g.time_control || tc,
        myColor,
        tc
      );

      parsedGames.push({
        id: `cc_${g.uuid || g.url || `${g.end_time}_${parsedGames.length}`}`,
        accountId: acc.id,
        platform: 'chesscom',
        username: acc.username,
        url: g.url || `https://www.chess.com/member/${acc.username}`,
        endTime: endMs,
        timeClass: tc,
        timeControl: g.time_control || tc,
        rated: Boolean(g.rated),
        color: myColor,
        myRating: Number(me.rating) || null,
        oppName: opp.username || 'Opponent',
        oppRating: Number(opp.rating) || null,
        result,
        termination,
        eco,
        openingName,
        moves: moveCount,
        myAccuracy,
        timeStats,
      });
    }
  }

  const stats: AccountSummaryStats = {
    rapid: statsJson.chess_rapid?.last?.rating ?? null,
    rapidBest: statsJson.chess_rapid?.best?.rating ?? null,
    blitz: statsJson.chess_blitz?.last?.rating ?? null,
    bullet: statsJson.chess_bullet?.last?.rating ?? null,
    daily: statsJson.chess_daily?.last?.rating ?? null,
    puzzle: statsJson.tactics?.highest?.rating ?? null,
    puzzleRush: statsJson.puzzle_rush?.best?.score ?? null,
  };

  return { stats, games: parsedGames };
}

function mapLichessTermination(
  status: string,
  result: GameResult
): TerminationKind {
  if (result === 'draw') return 'draw';
  if (status === 'mate') return 'checkmate';
  if (status === 'resign') return 'resignation';
  if (status === 'outoftime' || status === 'timeout') return 'timeout';
  if (status === 'abandoned') return 'abandoned';
  return 'other';
}

export async function fetchLichessAccount(
  acc: TrackedAccount,
  monthsCount: number,
  sinceMs: number | null,
  onProgress?: (progress: string) => void
): Promise<{ stats: AccountSummaryStats; games: ChessGame[] }> {
  const slug = encodeURIComponent(acc.username.trim());
  const userRes = await fetchWithRetry(
    `https://lichess.org/api/user/${slug}`,
    { headers: { Accept: 'application/json' } }
  );
  if (userRes.status === 404) {
    throw new Error(`Account "${acc.username}" not found on Lichess`);
  }
  if (!userRes.ok) {
    throw new Error(`Lichess API error (${userRes.status})`);
  }
  const userJson = (await userRes.json()) as { perfs?: Record<string, any> };

  const effectiveSince = sinceMs
    ? Math.max(0, sinceMs - 60000)
    : monthsCount > 0
      ? Date.now() - monthsCount * 31 * 24 * 60 * 60 * 1000
      : null;
  const sinceParam = effectiveSince ? `since=${effectiveSince}&` : '';
  const maxParam = sinceMs
    ? 'max=500&'
    : monthsCount > 0
      ? `max=${Math.min(1200, monthsCount * 250)}&`
      : 'max=3000&';
  const gamesUrl = `https://lichess.org/api/games/user/${slug}?${sinceParam}${maxParam}opening=true&pgnInJson=false&clocks=true&evals=false`;

  onProgress?.(monthsCount > 0 ? `${monthsCount} mo` : 'all time');

  const gamesRes = await fetchWithRetry(gamesUrl, {
    headers: { Accept: 'application/x-ndjson' },
  });
  if (!gamesRes.ok) {
    throw new Error(`Could not fetch Lichess games (${gamesRes.status})`);
  }

  const rawText = await gamesRes.text();
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const parsedGames: ChessGame[] = [];

  for (const line of lines) {
    let g: any;
    try {
      g = JSON.parse(line);
    } catch {
      continue;
    }
    if (g.variant && g.variant !== 'standard') continue;
    if (g.status === 'aborted' || g.status === 'noStart') continue;

    const whiteId = (
      g.players?.white?.user?.id ||
      g.players?.white?.user?.name ||
      ''
    ).toLowerCase();
    const blackId = (
      g.players?.black?.user?.id ||
      g.players?.black?.user?.name ||
      ''
    ).toLowerCase();
    const targetUser = acc.username.toLowerCase();
    const isWhite =
      whiteId === targetUser ||
      (blackId !== targetUser && Boolean(g.players?.white?.user));
    const me = isWhite ? g.players?.white : g.players?.black;
    const opp = isWhite ? g.players?.black : g.players?.white;
    const myColor: PieceColor = isWhite ? 'white' : 'black';

    let result: GameResult = 'draw';
    if (g.winner) {
      result = g.winner === myColor ? 'win' : 'loss';
    }
    const termination = mapLichessTermination(g.status, result);
    let tc: TimeClass = 'rapid';
    if (g.speed === 'blitz') tc = 'blitz';
    else if (g.speed === 'bullet' || g.speed === 'ultraBullet') tc = 'bullet';
    else if (g.speed === 'correspondence') tc = 'daily';

    const clockStr = g.clock
      ? `${Math.round((g.clock.initial || 0) / 60)}+${g.clock.increment || 0}`
      : tc;
    const timeStats = parseLichessTimeStats(g, myColor, tc);

    parsedGames.push({
      id: `li_${g.id}`,
      accountId: acc.id,
      platform: 'lichess',
      username: acc.username,
      url: `https://lichess.org/${g.id}`,
      endTime: g.lastMoveAt || g.createdAt || Date.now(),
      timeClass: tc,
      timeControl: clockStr,
      rated: Boolean(g.rated),
      color: myColor,
      myRating: Number(me?.rating) || null,
      ratingDiff:
        me?.ratingDiff !== undefined &&
        me?.ratingDiff !== null &&
        Number.isFinite(Number(me.ratingDiff))
          ? Number(me.ratingDiff)
          : null,
      oppName:
        opp?.user?.name ||
        (opp?.aiLevel ? `Stockfish Lv.${opp.aiLevel}` : 'Anonymous'),
      oppRating: Number(opp?.rating) || null,
      result,
      termination,
      eco: g.opening?.eco || '—',
      openingName: g.opening?.name || 'Unclassified Opening',
      moves:
        typeof g.moves === 'string' && g.moves.trim()
          ? Math.ceil(g.moves.trim().split(/\s+/).length / 2)
          : null,
      myAccuracy: null,
      timeStats,
    });
  }

  const perfs = userJson.perfs || {};
  const stats: AccountSummaryStats = {
    rapid: perfs.rapid?.rating ?? null,
    blitz: perfs.blitz?.rating ?? null,
    bullet: perfs.bullet?.rating ?? null,
    daily: perfs.correspondence?.rating ?? null,
    puzzle: perfs.puzzle?.rating ?? null,
  };

  return { stats, games: parsedGames };
}

export function buildSamplePreview(): {
  accounts: TrackedAccount[];
  games: ChessGame[];
} {
  const now = Date.now();
  const day = 86400000;
  const openingsWhite = [
    { eco: 'D00', name: 'Jobava London System' },
    { eco: 'C50', name: 'Italian Game: Giuoco Pianissimo' },
    { eco: 'C51', name: 'Italian Game: Evans Gambit' },
    { eco: 'D02', name: 'Queen Pawn Game: London System' },
    { eco: 'A40', name: 'Englund Gambit Declined' },
  ];
  const openingsBlack = [
    { eco: 'B07', name: 'Pirc Defense' },
    { eco: 'E60', name: "King's Indian Defense" },
    { eco: 'D05', name: 'Colle System Counter' },
    { eco: 'C20', name: "King's Pawn Game" },
    { eco: 'B01', name: 'Scandinavian Defense' },
  ];
  const termsWin: TerminationKind[] = [
    'checkmate',
    'resignation',
    'resignation',
    'timeout',
  ];
  const termsLoss: TerminationKind[] = [
    'resignation',
    'checkmate',
    'timeout',
    'timeout',
  ];

  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const accounts: TrackedAccount[] = [
    {
      id: 'chesscom:sample_player',
      platform: 'chesscom',
      username: 'SamplePlayer',
      label: 'Demo Chess.com',
      color: '#10B981',
      enabled: true,
      status: 'live',
      stats: { rapid: 1142, blitz: 1020, bullet: 945, puzzle: 1680 },
      gamesCount: 90,
    },
    {
      id: 'lichess:sample_player',
      platform: 'lichess',
      username: 'SamplePlayer',
      label: 'Demo Lichess',
      color: '#38BDF8',
      enabled: true,
      status: 'live',
      stats: { rapid: 1465, blitz: 1320, bullet: 1210, puzzle: 1850 },
      gamesCount: 60,
    },
  ];

  const games: ChessGame[] = [];
  const specs = [
    { acc: accounts[0], base: 980, count: 90, spanDays: 120 },
    { acc: accounts[1], base: 1340, count: 60, spanDays: 110 },
  ];

  for (const spec of specs) {
    let rating = spec.base;
    for (let i = 0; i < spec.count; i++) {
      const daysAgo = Math.round(((spec.count - i) / spec.count) * spec.spanDays);
      const hourChoice =
        rand() < 0.42 ? 6 + Math.floor(rand() * 3) : 12 + Math.floor(rand() * 10);
      const ts =
        now - daysAgo * day - (24 - hourChoice) * 3600000 + Math.floor(rand() * 2400000);
      const color: PieceColor = i % 2 === 0 ? 'white' : 'black';
      const r = rand();
      const winThreshold = hourChoice <= 9 ? 0.62 : 0.48;
      const result: GameResult =
        r < winThreshold ? 'win' : r < winThreshold + 0.08 ? 'draw' : 'loss';
      const delta =
        result === 'win'
          ? Math.round(7 + rand() * 5)
          : result === 'loss'
            ? -Math.round(6 + rand() * 5)
            : 0;
      rating += delta;
      const opList = color === 'white' ? openingsWhite : openingsBlack;
      const op = opList[Math.floor(rand() * opList.length)];
      const tc: TimeClass =
        rand() < 0.72 ? 'rapid' : rand() < 0.9 ? 'blitz' : 'bullet';
      const term: TerminationKind =
        result === 'draw'
          ? 'draw'
          : result === 'win'
            ? termsWin[Math.floor(rand() * termsWin.length)]
            : termsLoss[Math.floor(rand() * termsLoss.length)];
      const moveCount = 16 + Math.floor(rand() * 42);
      const basePool = tc === 'rapid' ? 600 : tc === 'blitz' ? 180 : 60;
      const myThinkSec = Math.round(basePool * (0.28 + rand() * 0.44));
      const oppWaitSec = Math.round(basePool * (0.26 + rand() * 0.46));
      const opM = Math.min(10, moveCount);
      const midM = Math.max(0, Math.min(20, moveCount - 10));
      const endM = Math.max(0, moveCount - 30);

      games.push({
        id: `sample_${spec.acc.id}_${i}`,
        accountId: spec.acc.id,
        platform: spec.acc.platform,
        username: spec.acc.username,
        url:
          spec.acc.platform === 'lichess'
            ? 'https://lichess.org'
            : 'https://www.chess.com',
        endTime: ts,
        timeClass: tc,
        timeControl: tc === 'rapid' ? '600' : tc === 'blitz' ? '180+2' : '60',
        rated: true,
        color,
        myRating: rating,
        ratingDiff: delta,
        oppName: `Opponent_${100 + Math.floor(rand() * 899)}`,
        oppRating: rating + Math.round((rand() - 0.5) * 70),
        result,
        termination: term,
        eco: op.eco,
        openingName: op.name,
        moves: moveCount,
        myAccuracy:
          spec.acc.platform === 'chesscom' && rand() < 0.65
            ? Math.round((66 + rand() * 24) * 10) / 10
            : null,
        timeStats: {
          source: 'clocks',
          myThinkSec,
          oppWaitSec,
          totalSec: myThinkSec + oppWaitSec,
          myMoves: moveCount,
          oppMoves: moveCount,
          phases: {
            mySec: [
              Math.round(myThinkSec * 0.18),
              Math.round(myThinkSec * (endM > 0 ? 0.56 : 0.82)),
              endM > 0 ? Math.max(0, Math.round(myThinkSec * 0.26)) : 0,
            ],
            myMoves: [opM, midM, endM],
            oppSec: [
              Math.round(oppWaitSec * 0.2),
              Math.round(oppWaitSec * (endM > 0 ? 0.54 : 0.8)),
              endM > 0 ? Math.max(0, Math.round(oppWaitSec * 0.26)) : 0,
            ],
            oppMoves: [opM, midM, endM],
          },
        },
      });
    }
  }

  return {
    accounts,
    games: games.sort((a, b) => b.endTime - a.endTime),
  };
}
