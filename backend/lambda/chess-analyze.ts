import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyResultV2,
} from 'aws-lambda';
import { Chess, type Square } from 'chess.js';
import { isEmailAllowed } from './allowlist';
import { query } from './db';
import {
  GEMINI_MODEL,
  generateGameChessCoach,
  type GameCoachResponse,
} from './gemini';

const MAX_NEW_ANALYSES_PER_24H = 40;
const MAX_PLIES_TO_SCAN = 160;

interface AuthUser {
  userId: string;
  email: string | null;
  displayName: string | null;
}

interface AiInsightRow {
  insight_key: string;
  kind: string;
  model: string;
  payload: unknown;
  created_at: string;
}

export type MoveGrade =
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
  grade: MoveGrade;
  symbol: string;
  label: string;
  color: string;
  cpLoss: number;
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
    white: Record<MoveGrade, number>;
    black: Record<MoveGrade, number>;
  };
  bookPlies: number;
  depth: number;
  totalPlies: number;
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

const GRADE_STYLE: Record<
  MoveGrade,
  { symbol: string; label: string; color: string }
> = {
  book: { symbol: '📖', label: 'Book', color: '#FCD34D' },
  brilliant: { symbol: '!!', label: 'Brilliant', color: '#22D3EE' },
  great: { symbol: '!', label: 'Great', color: '#38BDF8' },
  best: { symbol: '★', label: 'Best', color: '#34D399' },
  good: { symbol: '', label: 'Good', color: '#94A3B8' },
  inaccuracy: { symbol: '?!', label: 'Inaccuracy', color: '#38BDF8' },
  mistake: { symbol: '?', label: 'Mistake', color: '#FBBF24' },
  miss: { symbol: '✕', label: 'Miss', color: '#A78BFA' },
  blunder: { symbol: '??', label: 'Blunder', color: '#FB7185' },
};

function jsonResponse(
  statusCode: number,
  body: unknown
): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

function getAuthUser(
  event: APIGatewayProxyEventV2WithJWTAuthorizer
): AuthUser | null {
  const claims = event.requestContext.authorizer?.jwt?.claims;
  if (!claims || typeof claims.sub !== 'string' || !claims.sub) {
    return null;
  }
  return {
    userId: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : null,
    displayName: typeof claims.name === 'string' ? claims.name : null,
  };
}

function parseJsonBody<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function upsertUser(user: AuthUser): Promise<void> {
  await query(
    `INSERT INTO users (user_id, email, display_name, created_at, updated_at)
     VALUES ($1, $2, $3, NOW(), NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       email = COALESCE(EXCLUDED.email, users.email),
       display_name = COALESCE(EXCLUDED.display_name, users.display_name),
       updated_at = NOW()`,
    [user.userId, user.email, user.displayName]
  );
}

function resolveStockfishScriptPath(): string {
  const candidates = [
    path.join(__dirname, 'stockfish', 'stockfish-19-lite-single.js'),
    path.join(__dirname, 'stockfish-19-lite-single.js'),
    path.join(
      __dirname,
      '..',
      'node_modules',
      'stockfish',
      'bin',
      'stockfish-19-lite-single.js'
    ),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Stockfish engine script not found in Lambda bundle.');
}

interface RawEvalResult {
  scoreCp: number | null;
  mate: number | null;
  bestMoveUci: string | null;
  pv: string[];
}

class StockfishRunner {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private lineBuffer = '';
  private listeners: Array<(line: string) => void> = [];
  private ready = false;

  async init(): Promise<void> {
    if (this.proc && this.ready && !this.proc.killed) return;
    this.dispose();

    const sfScript = resolveStockfishScriptPath();
    this.proc = spawn(process.execPath, [sfScript], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.lineBuffer = '';
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk: string) => {
      this.lineBuffer += chunk;
      let idx = this.lineBuffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.lineBuffer.slice(0, idx).trim();
        this.lineBuffer = this.lineBuffer.slice(idx + 1);
        if (line) {
          for (const fn of [...this.listeners]) {
            fn(line);
          }
        }
        idx = this.lineBuffer.indexOf('\n');
      }
    });
    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
    });

    await this.waitFor('uci', (line) => line === 'uciok', 5000);
    this.send('setoption name Hash value 32');
    this.send('setoption name Threads value 1');
    await this.waitFor('isready', (line) => line === 'readyok', 5000);
    this.ready = true;
  }

  private send(cmd: string): void {
    if (!this.proc || this.proc.killed) {
      throw new Error('Stockfish process is not running.');
    }
    this.proc.stdin.write(`${cmd}\n`);
  }

  private waitFor(
    cmd: string,
    predicate: (line: string) => boolean,
    timeoutMs: number
  ): Promise<string[]> {
    return new Promise((resolve, reject) => {
      const collected: string[] = [];
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Stockfish timed out waiting for response to: ${cmd}`));
      }, timeoutMs);

      const onLine = (line: string) => {
        collected.push(line);
        if (predicate(line)) {
          cleanup();
          resolve(collected);
        }
      };

      const cleanup = () => {
        clearTimeout(timer);
        this.listeners = this.listeners.filter((l) => l !== onLine);
      };

      this.listeners.push(onLine);
      try {
        this.send(cmd);
      } catch (err) {
        cleanup();
        reject(err);
      }
    });
  }

  async newGame(): Promise<void> {
    await this.init();
    this.send('ucinewgame');
    await this.waitFor('isready', (line) => line === 'readyok', 3000);
  }

  async evaluateFen(fen: string, depth: number): Promise<RawEvalResult> {
    await this.init();
    const sideToMove = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    this.send(`position fen ${fen}`);

    let scoreCp: number | null = null;
    let mate: number | null = null;
    let pv: string[] = [];
    let bestMoveUci: string | null = null;

    const lines = await this.waitFor(
      `go depth ${depth}`,
      (line) => line.startsWith('bestmove '),
      4000
    );

    for (const line of lines) {
      if (line.startsWith('info ') && line.includes(' score ')) {
        const cpMatch = line.match(/\bscore cp (-?\d+)/);
        const mateMatch = line.match(/\bscore mate (-?\d+)/);
        const pvMatch = line.match(/\bpv (.+)$/);
        if (cpMatch) {
          const raw = Number(cpMatch[1]);
          scoreCp = sideToMove === 'b' ? -raw : raw;
          mate = null;
        } else if (mateMatch) {
          const raw = Number(mateMatch[1]);
          mate = sideToMove === 'b' ? -raw : raw;
          scoreCp = null;
        }
        if (pvMatch) {
          pv = pvMatch[1].trim().split(/\s+/).slice(0, 8);
        }
      } else if (line.startsWith('bestmove ')) {
        const tok = line.split(/\s+/)[1];
        bestMoveUci = tok && tok !== '(none)' ? tok : null;
      }
    }

    return { scoreCp, mate, bestMoveUci, pv };
  }

  dispose(): void {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.write('quit\n');
        this.proc.kill();
      } catch {
        // ignore
      }
    }
    this.proc = null;
    this.ready = false;
    this.listeners = [];
  }
}

let sharedEngine: StockfishRunner | null = null;

function getSharedEngine(): StockfishRunner {
  if (!sharedEngine) {
    sharedEngine = new StockfishRunner();
  }
  return sharedEngine;
}

function formatEvalWhite(scoreCp: number | null, mate: number | null): string {
  if (mate !== null) {
    return mate > 0 ? `#${mate}` : `-#${Math.abs(mate)}`;
  }
  if (scoreCp === null) return '0.0';
  const pawns = scoreCp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function uciPvToSan(fen: string, pv: string[], maxMoves = 5): string {
  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return '';
  }
  const out: string[] = [];
  for (let i = 0; i < Math.min(pv.length, maxMoves); i++) {
    const uci = pv[i];
    if (!uci || uci.length < 4) break;
    try {
      const m = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci.length >= 5 ? uci[4] : 'q',
      });
      if (!m) break;
      out.push(m.san);
    } catch {
      break;
    }
  }
  return out.join(' ');
}

function computeBoardFacts(fen: string): {
  whiteKingSq: string;
  blackKingSq: string;
  whiteCanStillCastle: boolean;
  blackCanStillCastle: boolean;
  whiteAlreadyCastled: boolean;
  blackAlreadyCastled: boolean;
  materialDiffWhite: number;
} {
  const chess = new Chess();
  chess.load(fen);
  const parts = fen.split(' ');
  const castling = parts[2] || '-';
  const whiteCanStillCastle = castling.includes('K') || castling.includes('Q');
  const blackCanStillCastle = castling.includes('k') || castling.includes('q');

  let whiteKingSq = 'e1';
  let blackKingSq = 'e8';
  let materialDiffWhite = 0;
  const val: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      if (sq.type === 'k') {
        if (sq.color === 'w') whiteKingSq = sq.square;
        else blackKingSq = sq.square;
      } else {
        materialDiffWhite += sq.color === 'w' ? val[sq.type] : -val[sq.type];
      }
    }
  }

  return {
    whiteKingSq,
    blackKingSq,
    whiteCanStillCastle,
    blackCanStillCastle,
    whiteAlreadyCastled:
      !whiteCanStillCastle && (whiteKingSq === 'g1' || whiteKingSq === 'c1'),
    blackAlreadyCastled:
      !blackCanStillCastle && (blackKingSq === 'g8' || blackKingSq === 'c8'),
    materialDiffWhite,
  };
}

function cpToWinPct(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function evalToMoverCp(
  side: 'white' | 'black',
  scoreCp: number | null,
  mate: number | null
): number {
  const sign = side === 'white' ? 1 : -1;
  if (mate !== null) {
    return mate * sign > 0 ? 1200 : -1200;
  }
  return Math.max(-1000, Math.min(1000, (scoreCp ?? 0) * sign));
}

function emptyGradeCounts(): Record<MoveGrade, number> {
  return {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

export async function analyzeChessGame(input: {
  gameId: string;
  pgn: string;
  white?: string;
  black?: string;
  whiteElo?: number;
  blackElo?: number;
  userColor?: 'white' | 'black';
  result?: string;
  timeClass?: string;
  openingName?: string;
  includeAiCoach?: boolean;
}): Promise<StoredGameAnalysis> {
  const chess = new Chess();
  chess.loadPgn(input.pgn);
  const history = chess.history({ verbose: true });

  const replay = new Chess();
  const fens: string[] = [replay.fen()];
  const moves: Array<{
    ply: number;
    moveNumber: number;
    side: 'white' | 'black';
    san: string;
    uci: string;
    moveLabel: string;
  }> = [];

  for (let i = 0; i < Math.min(history.length, MAX_PLIES_TO_SCAN); i++) {
    const m = history[i];
    replay.move(m);
    const ply = i + 1;
    const moveNumber = Math.floor(i / 2) + 1;
    const side: 'white' | 'black' = i % 2 === 0 ? 'white' : 'black';
    fens.push(replay.fen());
    moves.push({
      ply,
      moveNumber,
      side,
      san: m.san,
      uci: `${m.from}${m.to}${m.promotion || ''}`,
      moveLabel: side === 'white' ? `${moveNumber}. ${m.san}` : `${moveNumber}... ${m.san}`,
    });
  }

  const totalPlies = moves.length;
  const depth = totalPlies <= 70 ? 12 : totalPlies <= 110 ? 11 : 10;

  const engine = getSharedEngine();
  await engine.newGame();

  const evals: PlyEvalPoint[] = [];
  for (let i = 0; i < fens.length; i++) {
    const res = await engine.evaluateFen(fens[i], depth);
    evals.push({
      ply: i,
      scoreCp: res.scoreCp,
      mate: res.mate,
      bestMoveUci: res.bestMoveUci,
      pv: res.pv,
    });
  }

  const grades: Record<number, MoveQualityInfo> = {};
  const counts = {
    white: emptyGradeCounts(),
    black: emptyGradeCounts(),
  };
  const whiteAccSamples: number[] = [];
  const blackAccSamples: number[] = [];
  let bookPlies = 0;
  let stillInBook = true;

  interface CandidateTurningPoint {
    ply: number;
    moveLabel: string;
    side: 'white' | 'black';
    grade: MoveGrade;
    cpLoss: number;
    evalBeforeWhite: string;
    evalAfterWhite: string;
    bestMoveSan: string | null;
    bestLineSan: string;
    score: number;
    fenBefore: string;
    fenAfter: string;
  }

  const candidates: CandidateTurningPoint[] = [];

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const before = evals[i];
    const after = evals[i + 1];

    const beforeMover = evalToMoverCp(move.side, before.scoreCp, before.mate);
    const afterMover = evalToMoverCp(move.side, after.scoreCp, after.mate);
    const cpLoss = Math.max(0, Math.round(beforeMover - afterMover));
    const playedWasBest = Boolean(
      before.bestMoveUci && before.bestMoveUci === move.uci
    );

    // Book move heuristic: opening phase (up to ply 10) while position stays sound
    const isBook =
      stillInBook &&
      move.ply <= 10 &&
      cpLoss <= 45 &&
      after.mate === null &&
      Math.abs(after.scoreCp ?? 0) <= 180;
    if (isBook) {
      bookPlies = move.ply;
    } else {
      stillInBook = false;
    }

    let grade: MoveGrade;
    if (isBook) {
      grade = 'book';
    } else if (
      playedWasBest &&
      beforeMover >= -50 &&
      beforeMover <= 300 &&
      Math.abs(beforeMover - afterMover) <= 20 &&
      move.ply > 12 &&
      before.pv.length >= 2 &&
      move.san.includes('x')
    ) {
      grade = 'great';
    } else if (playedWasBest || cpLoss <= 15) {
      grade = 'best';
    } else if (cpLoss <= 55) {
      grade = 'good';
    } else if (beforeMover >= 250 && cpLoss >= 150 && afterMover >= -50) {
      grade = 'miss';
    } else if (
      cpLoss > 220 ||
      (after.mate !== null &&
        after.mate * (move.side === 'white' ? 1 : -1) < 0 &&
        !(
          before.mate !== null &&
          before.mate * (move.side === 'white' ? 1 : -1) < 0
        ))
    ) {
      grade = 'blunder';
    } else if (cpLoss > 115) {
      grade = 'mistake';
    } else {
      grade = 'inaccuracy';
    }

    const bestLineSan =
      before.pv.length > 0 ? uciPvToSan(fens[i], before.pv, 5) : '';
    const bestMoveSan = bestLineSan ? bestLineSan.split(' ')[0] : null;
    const evalBeforeWhite = formatEvalWhite(before.scoreCp, before.mate);
    const evalAfterWhite = formatEvalWhite(after.scoreCp, after.mate);

    const style = GRADE_STYLE[grade];
    grades[move.ply] = {
      grade,
      symbol: style.symbol,
      label: style.label,
      color: style.color,
      cpLoss,
      bestMoveSan,
      bestLineSan,
      evalBefore: evalBeforeWhite,
      evalAfter: evalAfterWhite,
    };
    counts[move.side][grade] += 1;

    // Lichess-style win% accuracy sample
    const wpBefore = cpToWinPct(beforeMover);
    const wpAfter = cpToWinPct(afterMover);
    const wpDiff = Math.max(0, wpBefore - wpAfter);
    const moveAcc = Math.max(
      0,
      Math.min(100, 103.1668 * Math.exp(-0.04354 * wpDiff) - 3.1669)
    );
    if (move.side === 'white') whiteAccSamples.push(moveAcc);
    else blackAccSamples.push(moveAcc);

    if (
      !isBook &&
      (grade === 'blunder' ||
        grade === 'miss' ||
        grade === 'mistake' ||
        (grade === 'inaccuracy' && cpLoss >= 80))
    ) {
      const userBonus =
        input.userColor && move.side === input.userColor ? 1.25 : 1.0;
      const gradeWeight =
        grade === 'blunder'
          ? 300
          : grade === 'miss'
          ? 240
          : grade === 'mistake'
          ? 170
          : 90;
      candidates.push({
        ply: move.ply,
        moveLabel: move.moveLabel,
        side: move.side,
        grade,
        cpLoss,
        evalBeforeWhite,
        evalAfterWhite,
        bestMoveSan,
        bestLineSan,
        score: (gradeWeight + cpLoss) * userBonus,
        fenBefore: fens[i],
        fenAfter: fens[i + 1],
      });
    }
  }

  const avg = (arr: number[]) =>
    arr.length === 0
      ? 100
      : Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;

  const summary: GameAnalysisSummary = {
    whiteAccuracy: avg(whiteAccSamples),
    blackAccuracy: avg(blackAccSamples),
    counts,
    bookPlies,
    depth,
    totalPlies,
  };

  // Pick top 5 turning points spaced out chronologically for Gemini AI Coach
  const topTurningPoints = candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .sort((a, b) => a.ply - b.ply)
    .map((tp) => ({
      ply: tp.ply,
      moveLabel: tp.moveLabel,
      side: tp.side,
      grade: tp.grade,
      cpLoss: tp.cpLoss,
      evalBeforeWhite: tp.evalBeforeWhite,
      evalAfterWhite: tp.evalAfterWhite,
      bestMoveSan: tp.bestMoveSan,
      bestLineSan: tp.bestLineSan,
      boardFactsBefore: computeBoardFacts(tp.fenBefore),
      boardFactsAfter: computeBoardFacts(tp.fenAfter),
    }));

  let coaching: GameCoachResponse | null = null;
  if (input.includeAiCoach !== false && totalPlies >= 6) {
    try {
      coaching = await generateGameChessCoach({
        gameId: input.gameId,
        white: input.white || 'White',
        black: input.black || 'Black',
        whiteElo: input.whiteElo,
        blackElo: input.blackElo,
        userColor: input.userColor || 'white',
        result: input.result || '',
        timeClass: input.timeClass || '',
        openingName: input.openingName || '',
        engineSummary: summary,
        engineTurningPoints: topTurningPoints,
        moves: moves.map((m) => m.moveLabel).join(' '),
      });
    } catch (err) {
      console.warn('Gemini key-moments coaching failed (returning Stockfish grades):', err);
      coaching = null;
    }
  }

  return {
    gameId: input.gameId,
    grades,
    evals,
    summary,
    coaching,
    analyzedAt: new Date().toISOString(),
    engine: `stockfish-19-lite-d${depth}`,
  };
}

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer
): Promise<APIGatewayProxyResultV2> {
  try {
    const method = event.requestContext.http.method.toUpperCase();
    const rawPath = event.rawPath;

    const user = getAuthUser(event);
    if (!user) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }

    const allowed = await isEmailAllowed(user.email);
    if (!allowed) {
      return jsonResponse(403, { error: 'Account is not in the allowlist.' });
    }

    // GET /chess/analyze?gameId=... — Instant lookup of persisted analysis (0 Stockfish, 0 Gemini)
    if (method === 'GET' && rawPath === '/chess/analyze') {
      const rawGameId = event.queryStringParameters?.gameId?.trim().slice(0, 120);
      if (!rawGameId) {
        return jsonResponse(400, { error: 'Missing gameId query parameter' });
      }
      const insightKey = `analysis:v1:${rawGameId}`;
      const existing = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = $2`,
        [user.userId, insightKey]
      );
      if (existing.rows.length === 0) {
        return jsonResponse(200, { analysis: null, cached: false });
      }
      const row = existing.rows[0];
      return jsonResponse(200, {
        analysis: row.payload as StoredGameAnalysis,
        cached: true,
        model: row.model,
        createdAt: row.created_at,
      });
    }

    // POST /chess/analyze — Explicit on-demand Stockfish + AI key moments review
    if (method === 'POST' && rawPath === '/chess/analyze') {
      const body = parseJsonBody<{
        gameId?: string;
        pgn?: string;
        white?: string;
        black?: string;
        whiteElo?: number;
        blackElo?: number;
        userColor?: 'white' | 'black';
        result?: string;
        timeClass?: string;
        openingName?: string;
        force?: boolean;
      }>(event.body);

      if (!body || !body.gameId || !body.pgn) {
        return jsonResponse(400, {
          error: 'Missing required fields: gameId and pgn',
        });
      }

      const gameId = body.gameId.trim().slice(0, 120);
      const insightKey = `analysis:v1:${gameId}`;

      if (!body.force) {
        const existing = await query<AiInsightRow>(
          `SELECT insight_key, kind, model, payload, created_at
           FROM ai_insights
           WHERE user_id = $1 AND insight_key = $2`,
          [user.userId, insightKey]
        );
        if (existing.rows.length > 0) {
          const row = existing.rows[0];
          return jsonResponse(200, {
            analysis: row.payload as StoredGameAnalysis,
            cached: true,
            model: row.model,
            createdAt: row.created_at,
          });
        }
      }

      const recentCountRes = await query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM ai_insights
         WHERE user_id = $1
           AND kind = 'chess_analysis'
           AND created_at >= NOW() - INTERVAL '24 hours'`,
        [user.userId]
      );
      const recentCount = Number(recentCountRes.rows[0]?.cnt ?? 0);
      if (recentCount >= MAX_NEW_ANALYSES_PER_24H) {
        return jsonResponse(429, {
          error: `Daily game analysis limit reached (${MAX_NEW_ANALYSES_PER_24H}/day). Already-analyzed games remain available anytime.`,
        });
      }

      const analysis = await analyzeChessGame({
        gameId,
        pgn: body.pgn,
        white: body.white,
        black: body.black,
        whiteElo: body.whiteElo,
        blackElo: body.blackElo,
        userColor: body.userColor,
        result: body.result,
        timeClass: body.timeClass,
        openingName: body.openingName,
        includeAiCoach: true,
      });

      await upsertUser(user);
      const modelLabel = `${analysis.engine}+${GEMINI_MODEL}`;
      const saved = await query<{ created_at: string }>(
        `INSERT INTO ai_insights (user_id, insight_key, kind, model, payload, created_at)
         VALUES ($1, $2, 'chess_analysis', $3, $4::jsonb, NOW())
         ON CONFLICT (user_id, insight_key) DO UPDATE SET
           model = EXCLUDED.model,
           payload = EXCLUDED.payload,
           created_at = NOW()
         RETURNING created_at`,
        [user.userId, insightKey, modelLabel, JSON.stringify(analysis)]
      );

      return jsonResponse(200, {
        analysis,
        cached: false,
        model: modelLabel,
        createdAt: saved.rows[0]?.created_at ?? analysis.analyzedAt,
      });
    }

    return jsonResponse(404, { error: 'Not found' });
  } catch (err) {
    console.error('ChessAnalyzeHandler error:', err);
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
}
