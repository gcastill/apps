/**
 * Seeds real, Stockfish-verified Lichess puzzles with TRUE pre-blunder rewinding
 * by batch-fetching full game PGNs from Lichess (`POST /api/games/export/_ids`).
 *
 * For every puzzle:
 *   - Rewinds (plyDepth - 1) half-moves BEFORE the puzzle's FEN (using the real game PGN)
 *   - Shows the real lead-up moves ending with the opponent's blunder `Moves[0]`
 *   - Asks for `Moves[1]` — Lichess's Stockfish-verified unique winning punishment!
 *
 * Tiers:
 *   - Tier 1 (1-ply): 0 rewind + [M0] -> M1  (hangingPiece / oneMove, rating 600–1150, capture)
 *   - Tier 2 (2-ply): 1 rewind + [M0] -> M1  (hangingPiece / crushing, rating 850–1300, capture)
 *   - Tier 3 (3-ply): 2 rewind + [M0] -> M1  (hangingPiece / crushing, rating 1050–1450)
 *   - Tier 4 (3-ply): 2 rewind + [M0] -> M1  (tactical: fork/pin/skewer/discoveredAttack, rating 1450–1850)
 *   - Tier 5 (4-ply): 3 rewind + [M0] -> M1  (deep vision, rating 1500–2200)
 *
 * Usage:
 *   DSQL_ENDPOINT=<id>.dsql.us-east-1.on.aws AWS_PROFILE=dev npm run seed-trainer -- \
 *     --lichess-csv /tmp/lichess_puzzles_sample.csv --per-tier 50 --replace-all
 */

import * as fs from 'node:fs';
import * as readline from 'node:readline';
import { DsqlSigner } from '@aws-sdk/dsql-signer';
import { Chess } from 'chess.js';
import { Client } from 'pg';

interface CandidatePuzzle {
  puzzleId: string;
  gameId: string;
  fen: string;
  uciMoves: string[];
  rating: number;
  themes: string[];
  tier: 1 | 2 | 3 | 4 | 5;
  plyDepth: number;
  bucketKey: string;
}

interface VerifiedPuzzleRow {
  id: string;
  exercise: 'board-vision';
  maxPly: number;
  rating: number;
  startFen: string;
  movesSan: string[];
  solutionUci: string;
  solutionSan: string;
  sideToMove: 'w' | 'b';
  themes: string[];
  pieceCount: number;
  explanation: string;
  source: 'lichess-rewound';
}

const THEME_LABELS: Record<string, string> = {
  hangingPiece: 'hanging piece',
  capturingDefender: 'capturing the defender',
  trappedPiece: 'trapped piece',
  fork: 'fork',
  pin: 'pin',
  skewer: 'skewer',
  discoveredAttack: 'discovered attack',
  deflection: 'deflection',
  attraction: 'attraction',
  intermezzo: 'intermezzo',
  xRayAttack: 'x-ray attack',
  crushing: 'winning material',
  advantage: 'tactical advantage',
};

function countPieces(chess: Chess): number {
  let count = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq) count += 1;
    }
  }
  return count;
}

function formatThemeSummary(themes: string[]): string {
  const labels = themes
    .map((t) => THEME_LABELS[t])
    .filter((v): v is string => Boolean(v));
  const unique = Array.from(new Set(labels)).slice(0, 2);
  return unique.length > 0 ? unique.join(', ') : 'tactics';
}

function extractGameId(gameUrl: string): string | null {
  // e.g. https://lichess.org/game/787zsVup/black#48 or https://lichess.org/787zsVup#48
  const m = gameUrl.match(/lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})/);
  return m ? m[1] : null;
}

function fenPlacementKey(fen: string): string {
  // Compare board placement + side to move + castling rights (robust against halfmove clock differences)
  return fen.split(' ').slice(0, 3).join(' ');
}

function applyUciMove(chess: Chess, uci: string) {
  return chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    ...(uci.length >= 5 ? { promotion: uci[4] } : {}),
  });
}

const THEME_QUOTAS: Array<{
  key: string;
  match: (themes: string[], capturesPiece: boolean) => boolean;
  target: number;
}> = [
  {
    key: 'hangingPiece',
    match: (t, cap) => t.includes('hangingPiece') && cap,
    target: 100,
  },
  { key: 'fork', match: (t) => t.includes('fork'), target: 50 },
  {
    key: 'pinSkewer',
    match: (t) => t.includes('pin') || t.includes('skewer'),
    target: 50,
  },
  {
    key: 'discoveredAttack',
    match: (t) => t.includes('discoveredAttack'),
    target: 50,
  },
  {
    key: 'capturingDefender',
    match: (t) => t.includes('capturingDefender'),
    target: 50,
  },
  {
    key: 'trappedPiece',
    match: (t) => t.includes('trappedPiece'),
    target: 50,
  },
];

function ratingToBand(rating: number): 1 | 2 | 3 | 4 | 5 | null {
  if (rating < 600 || rating > 2250) return null;
  if (rating < 1000) return 1;
  if (rating < 1250) return 2;
  if (rating < 1500) return 3;
  if (rating < 1800) return 4;
  return 5;
}

async function collectCandidates(
  csvPath: string,
  scaleFactor = 1
): Promise<{ candidates: CandidatePuzzle[]; targets: Record<string, number> }> {
  const buckets: Record<string, CandidatePuzzle[]> = {};
  const targets: Record<string, number> = {};
  const overTargets: Record<string, number> = {};

  for (const q of THEME_QUOTAS) {
    const finalTarget = Math.max(10, Math.round(q.target * scaleFactor));
    buckets[q.key] = [];
    targets[q.key] = finalTarget;
    overTargets[q.key] = Math.ceil(finalTarget * 1.35);
  }

  // Also cap each Elo band inside each theme bucket so every theme spans 600–2250 evenly
  const bandCounts: Record<string, Record<number, number>> = {};
  for (const q of THEME_QUOTAS) {
    bandCounts[q.key] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  }

  const rl = readline.createInterface({
    input: fs.createReadStream(csvPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  let isHeader = true;
  for await (const line of rl) {
    if (isHeader) {
      isHeader = false;
      continue;
    }

    const allFull = THEME_QUOTAS.every(
      (q) => buckets[q.key].length >= overTargets[q.key]
    );
    if (allFull) break;

    const cols = line.split(',');
    if (cols.length < 9) continue;

    const [
      puzzleId,
      fen,
      movesStr,
      ratingStr,
      ,
      popularityStr,
      nbPlaysStr,
      themesStr,
      gameUrl,
    ] = cols;

    const popularity = Number(popularityStr) || 0;
    const nbPlays = Number(nbPlaysStr) || 0;
    if (popularity < 85 || nbPlays < 200) continue;

    const themes = themesStr.split(' ').filter(Boolean);
    const isExcludedTheme =
      themes.includes('defensiveMove') ||
      themes.includes('quietMove') ||
      themes.includes('mateIn1') ||
      themes.includes('mateIn2') ||
      themes.includes('mateIn3') ||
      themes.includes('promotion');
    if (isExcludedTheme) continue;

    const rating = Number(ratingStr) || 1200;
    const band = ratingToBand(rating);
    if (!band) continue;

    const gameId = extractGameId(gameUrl);
    if (!gameId) continue;

    const uciMoves = movesStr.split(' ').filter(Boolean);
    if (uciMoves.length < 2) continue;

    const PIECE_CAPTURES = new Set(['n', 'b', 'r', 'q']);
    let capturesPiece = false;
    try {
      const check = new Chess();
      check.load(fen);
      if (!applyUciMove(check, uciMoves[0])) continue;
      const sol = applyUciMove(check, uciMoves[1]);
      if (!sol) continue;
      capturesPiece = Boolean(sol.captured && PIECE_CAPTURES.has(sol.captured));
    } catch {
      continue;
    }

    // Assign puzzle to the first matching theme bucket that still needs this Elo band
    let chosenKey: string | null = null;
    for (const q of THEME_QUOTAS) {
      if (buckets[q.key].length >= overTargets[q.key]) continue;
      if (!q.match(themes, capturesPiece)) continue;
      const maxPerBand = Math.ceil(overTargets[q.key] / 4);
      if (bandCounts[q.key][band] >= maxPerBand) continue;
      chosenKey = q.key;
      break;
    }

    if (!chosenKey) continue;

    bandCounts[chosenKey][band] += 1;
    buckets[chosenKey].push({
      puzzleId,
      gameId,
      fen,
      uciMoves,
      rating,
      themes,
      tier: band,
      plyDepth: 5,
      bucketKey: chosenKey,
    });
  }

  const all: CandidatePuzzle[] = [];
  for (const q of THEME_QUOTAS) {
    all.push(...buckets[q.key]);
  }
  return { candidates: all, targets };
}

async function fetchLichessGamesBatch(
  gameIds: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = Array.from(new Set(gameIds));
  const chunkSize = 250; // Lichess supports up to 300 IDs per request

  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const res = await fetch(
      'https://lichess.org/api/games/export/_ids?moves=true&tags=false&clocks=false&evals=false&opening=false',
      {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          accept: 'application/x-ndjson',
        },
        body: chunk.join(','),
      }
    );

    if (!res.ok) {
      throw new Error(
        `Lichess batch export failed (${res.status}): ${await res.text()}`
      );
    }

    const text = await res.text();
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const obj = JSON.parse(trimmed) as { id?: string; moves?: string };
        if (obj.id && obj.moves) {
          map.set(obj.id, obj.moves);
        }
      } catch {
        continue;
      }
    }
  }

  return map;
}

function buildRewoundPuzzle(
  cand: CandidatePuzzle,
  gameMovesStr: string | undefined
): VerifiedPuzzleRow | null {
  try {
    // Tier 1 (1-ply): no pre-FEN rewind needed — startFen is FEN, movesSan = [M0], solution = M1
    if (cand.plyDepth === 1) {
      const chess = new Chess();
      chess.load(cand.fen);
      const startFen = chess.fen();
      const pieceCount = countPieces(chess);
      const m0 = applyUciMove(chess, cand.uciMoves[0]);
      if (!m0) return null;
      const sideToMove = chess.turn();
      const sol = applyUciMove(chess, cand.uciMoves[1]);
      if (!sol) return null;
      const themeText = formatThemeSummary(cand.themes);

      return {
        id: `lichess_${cand.puzzleId}`,
        exercise: 'board-vision',
        maxPly: 1,
        rating: cand.rating,
        startFen,
        movesSan: [m0.san],
        solutionUci: `${sol.from}${sol.to}${sol.promotion ?? ''}`,
        solutionSan: sol.san,
        sideToMove,
        themes: cand.themes.slice(0, 4),
        pieceCount,
        explanation: `After ${m0.san}, ${sol.san} wins material (${themeText}).`,
        source: 'lichess-rewound',
      };
    }

    // Tiers 2–5: replay the full Lichess game to find the exact ply matching cand.fen,
    // then rewind (plyDepth - 1) plies BEFORE cand.fen!
    if (!gameMovesStr) return null;
    const allGameMoves = gameMovesStr.split(/\s+/).filter(Boolean);
    const targetKey = fenPlacementKey(cand.fen);

    const replay = new Chess();
    const fens: string[] = [replay.fen()];
    const sans: string[] = [];
    let matchIndex = -1;

    if (fenPlacementKey(fens[0]) === targetKey) {
      matchIndex = 0;
    } else {
      for (let i = 0; i < allGameMoves.length; i++) {
        const applied = replay.move(allGameMoves[i]);
        if (!applied) break;
        sans.push(applied.san);
        const currentFen = replay.fen();
        fens.push(currentFen);
        if (fenPlacementKey(currentFen) === targetKey) {
          matchIndex = i + 1;
          break;
        }
      }
    }

    const rewindPlies = cand.plyDepth - 1;
    if (matchIndex < rewindPlies) return null;

    const startIdx = matchIndex - rewindPlies;
    const startFen = fens[startIdx];
    const leadUpSan = sans.slice(startIdx, matchIndex);

    // Verify full sequence [leadUpSan..., M0] -> M1 from startFen
    const verify = new Chess();
    verify.load(startFen);
    const pieceCount = countPieces(verify);
    const movesSan: string[] = [];

    for (const san of leadUpSan) {
      const m = verify.move(san);
      if (!m) return null;
      movesSan.push(m.san);
    }

    const blunder = applyUciMove(verify, cand.uciMoves[0]);
    if (!blunder) return null;
    movesSan.push(blunder.san);

    const sideToMove = verify.turn();
    const sol = applyUciMove(verify, cand.uciMoves[1]);
    if (!sol) return null;

    const themeText = formatThemeSummary(cand.themes);
    return {
      id: `lichess_${cand.puzzleId}`,
      exercise: 'board-vision',
      maxPly: movesSan.length,
      rating: cand.rating,
      startFen,
      movesSan,
      solutionUci: `${sol.from}${sol.to}${sol.promotion ?? ''}`,
      solutionSan: sol.san,
      sideToMove,
      themes: cand.themes.slice(0, 4),
      pieceCount,
      explanation: `After ${movesSan.join(' ')}, ${sol.san} punishes the blunder (${themeText}).`,
      source: 'lichess-rewound',
    };
  } catch {
    return null;
  }
}

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const replaceAll = args.includes('--replace-all');
  const csvIdx = args.indexOf('--lichess-csv');
  const csvPath = csvIdx >= 0 ? args[csvIdx + 1] : null;
  const perTierIdx = args.indexOf('--per-tier');
  const perTier = perTierIdx >= 0 ? Number(args[perTierIdx + 1]) || 50 : 50;

  if (!csvPath) {
    throw new Error(
      'Missing --lichess-csv <path>. Download a slice from https://database.lichess.org/lichess_db_puzzle.csv.zst'
    );
  }

  console.log(`Scanning ${csvPath} for multi-theme 5-ply puzzles...`);
  const { candidates, targets } = await collectCandidates(csvPath, perTier / 50);
  const needGameIds = candidates
    .filter((c) => c.plyDepth > 1)
    .map((c) => c.gameId);

  console.log(
    `Fetching full PGNs for ${new Set(needGameIds).size} Lichess games in batch...`
  );
  const gameMovesMap = await fetchLichessGamesBatch(needGameIds);
  console.log(`Received ${gameMovesMap.size} full Lichess games.`);

  const counts: Record<string, number> = {};
  const rows: VerifiedPuzzleRow[] = [];

  for (const cand of candidates) {
    const curr = counts[cand.bucketKey] ?? 0;
    if (curr >= (targets[cand.bucketKey] ?? 50)) continue;
    const built = buildRewoundPuzzle(cand, gameMovesMap.get(cand.gameId));
    if (!built) continue;
    rows.push(built);
    counts[cand.bucketKey] = curr + 1;
  }

  console.log(
    `Built ${rows.length} multi-theme 5-ply pre-blunder Lichess puzzles:`,
    counts
  );
  console.log('Sample puzzle:', rows[0]);

  if (dryRun) {
    console.log('Dry run complete.');
    return;
  }

  const endpoint = process.env.DSQL_ENDPOINT;
  if (!endpoint) {
    throw new Error(
      'Set DSQL_ENDPOINT (e.g. DSQL_ENDPOINT=<id>.dsql.us-east-1.on.aws AWS_PROFILE=dev npm run seed-trainer -- --lichess-csv ...)'
    );
  }

  const region = process.env.AWS_REGION || 'us-east-1';
  const profile = process.env.AWS_PROFILE || 'dev';
  const signer = new DsqlSigner({ hostname: endpoint, region, profile });
  const password = await signer.getDbConnectAdminAuthToken();

  const client = new Client({
    host: endpoint,
    port: 5432,
    database: 'postgres',
    user: 'admin',
    password,
    ssl: { rejectUnauthorized: true },
  });

  await client.connect();
  try {
    if (replaceAll) {
      const del = await client.query(
        `DELETE FROM trainer_puzzles WHERE exercise = 'board-vision'`
      );
      console.log(`Cleared ${del.rowCount ?? 0} previous board-vision puzzles.`);
    }

    let inserted = 0;
    for (const r of rows) {
      await client.query(
        `INSERT INTO trainer_puzzles (
           id, exercise, max_ply, rating, start_fen,
           moves_san, solution_uci, solution_san, side_to_move, themes,
           piece_count, explanation, source, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10::jsonb, $11, $12, $13, NOW())
         ON CONFLICT (id) DO UPDATE SET
           max_ply = EXCLUDED.max_ply,
           rating = EXCLUDED.rating,
           start_fen = EXCLUDED.start_fen,
           moves_san = EXCLUDED.moves_san,
           solution_uci = EXCLUDED.solution_uci,
           solution_san = EXCLUDED.solution_san,
           side_to_move = EXCLUDED.side_to_move,
           themes = EXCLUDED.themes,
           piece_count = EXCLUDED.piece_count,
           explanation = EXCLUDED.explanation,
           source = EXCLUDED.source`,
        [
          r.id,
          r.exercise,
          r.maxPly,
          r.rating,
          r.startFen,
          JSON.stringify(r.movesSan),
          r.solutionUci,
          r.solutionSan,
          r.sideToMove,
          JSON.stringify(r.themes),
          r.pieceCount,
          r.explanation,
          r.source,
        ]
      );
      inserted += 1;
    }
    console.log(
      `Upserted ${inserted} true pre-blunder rewound Lichess puzzles into trainer_puzzles.`
    );
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('Seeder failed:', err);
  process.exit(1);
});
