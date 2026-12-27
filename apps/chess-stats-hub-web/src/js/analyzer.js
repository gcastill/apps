// ============================================================================
// Chess Rules, PGN/FEN Parser, Material & Square-Control Engine (via chess.js)
// Supports Raw Attacks, Net Count Majority, and Tactical SEE (with X-rays)
// ============================================================================

import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1/+esm';

export const SAMPLE_PGNS = [
  {
    id: 'sample_jobava',
    title: 'Jobava London System (Sample)',
    pgn: `[Event "Sample — Jobava London"]
[White "twistedmixes"]
[Black "ClubOpponent"]
[WhiteElo "1150"]
[BlackElo "1120"]
[Result "1-0"]

1. d4 d5 2. Nc3 Nf6 3. Bf4 e6 4. e3 Bd6 5. Bg3 O-O 6. Bd3 c5 7. dxc5 Bxc5 8. Nf3 Nc6 9. O-O a6 10. e4 d4 11. Ne2 Re8 12. e5 Nd7 13. Nexd4 Nxd4 14. Nxd4 Bxd4 15. Bxh7+ Kxh7 16. Qxd4 Kg8 17. Rad1 Qc7 18. c3 b5 19. Rfe1 Bb7 20. Qxd7 1-0`
  },
  {
    id: 'sample_italian',
    title: 'Italian Game: Giuoco Pianissimo (Sample)',
    pgn: `[Event "Sample — Italian Game"]
[White "twistedmixes"]
[Black "TacticalPlayer"]
[WhiteElo "1180"]
[BlackElo "1165"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. c3 d6 6. O-O a6 7. Bb3 Ba7 8. Nbd2 O-O 9. h3 h6 10. Re1 Re8 11. Nf1 Be6 12. Ng3 Qd7 13. d4 exd4 14. cxd4 Bxb3 15. axb3 d5 16. e5 Ne4 17. Be3 Nxg3 18. fxg3 Ne7 19. g4 Rac8 20. Qd2 1-0`
  },
  {
    id: 'sample_pirc',
    title: 'Pirc Defense Counterattack (Sample)',
    pgn: `[Event "Sample — Pirc Defense"]
[White "AggressivePlayer"]
[Black "twistedmixes"]
[WhiteElo "1210"]
[BlackElo "1195"]
[Result "0-1"]

1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. f4 Bg7 5. Nf3 O-O 6. Bd3 Na6 7. O-O c5 8. d5 Nc7 9. a4 b6 10. Qe1 e6 11. dxe6 fxe6 12. Qh4 d5 13. e5 Nd7 14. Qh3 c4 15. Be2 Nc5 16. Be3 Bb7 17. Nd4 Qe7 18. Ncb5 Nxb5 19. Nxb5 Ne4 20. Bf3 a6 0-1`
  }
];

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const CENTER_SET = new Set(['d4', 'e4', 'd5', 'e5']);
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const SEE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE_ORDER = ['q', 'r', 'b', 'n', 'p'];
const START_COUNTS = { q: 1, r: 2, b: 2, n: 2, p: 8 };

const KNIGHT_JUMPS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1]
];
const DIAG_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTHO_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export function sqName(r, c) {
  return FILES[c] + String(8 - r);
}

export function parseSq(name) {
  if (!name || name.length !== 2) return null;
  const c = FILES.indexOf(name[0]);
  const r = 8 - parseInt(name[1], 10);
  if (c < 0 || r < 0 || r > 7) return null;
  return [r, c];
}

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function pieceAttacksFromGrid(grid, r, c, piece) {
  const squares = [];
  const type = piece.type.toUpperCase();
  const color = piece.color;

  if (type === 'P') {
    const dir = color === 'w' ? -1 : 1;
    if (inBounds(r + dir, c - 1)) squares.push([r + dir, c - 1]);
    if (inBounds(r + dir, c + 1)) squares.push([r + dir, c + 1]);
    return squares;
  }

  if (type === 'N') {
    for (const [dr, dc] of KNIGHT_JUMPS) {
      if (inBounds(r + dr, c + dc)) squares.push([r + dr, c + dc]);
    }
    return squares;
  }

  if (type === 'K') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        if (inBounds(r + dr, c + dc)) squares.push([r + dr, c + dc]);
      }
    }
    return squares;
  }

  const dirs = [];
  if (type === 'B' || type === 'Q') dirs.push(...DIAG_DIRS);
  if (type === 'R' || type === 'Q') dirs.push(...ORTHO_DIRS);

  for (const [dr, dc] of dirs) {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      squares.push([nr, nc]);
      if (grid[nr][nc]) break;
      nr += dr;
      nc += dc;
    }
  }
  return squares;
}

// Find the least-valuable direct attacker of `color` on (tr, tc) given mutable board state
function findLeastValuableAttacker(simBoard, tr, tc, color) {
  let best = null;

  // 1. Pawns (value 1)
  const pawnFromR = color === 'w' ? tr + 1 : tr - 1;
  if (inBounds(pawnFromR, tc - 1)) {
    const p = simBoard[pawnFromR][tc - 1];
    if (p && p.color === color && p.type === 'p') return { r: pawnFromR, c: tc - 1, type: 'p', val: 1 };
  }
  if (inBounds(pawnFromR, tc + 1)) {
    const p = simBoard[pawnFromR][tc + 1];
    if (p && p.color === color && p.type === 'p') return { r: pawnFromR, c: tc + 1, type: 'p', val: 1 };
  }

  // 2. Knights (value 3)
  for (const [dr, dc] of KNIGHT_JUMPS) {
    const nr = tr + dr;
    const nc = tc + dc;
    if (!inBounds(nr, nc)) continue;
    const p = simBoard[nr][nc];
    if (p && p.color === color && p.type === 'n') return { r: nr, c: nc, type: 'n', val: 3 };
  }

  // 3. Diagonal sliders (B = 3, Q = 9)
  for (const [dr, dc] of DIAG_DIRS) {
    let nr = tr + dr;
    let nc = tc + dc;
    while (inBounds(nr, nc)) {
      const p = simBoard[nr][nc];
      if (p) {
        if (p.color === color && (p.type === 'b' || p.type === 'q')) {
          const val = SEE_VALUES[p.type];
          if (!best || val < best.val) best = { r: nr, c: nc, type: p.type, val };
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  if (best && best.val <= 3) return best;

  // 4. Orthogonal sliders (R = 5, Q = 9)
  for (const [dr, dc] of ORTHO_DIRS) {
    let nr = tr + dr;
    let nc = tc + dc;
    while (inBounds(nr, nc)) {
      const p = simBoard[nr][nc];
      if (p) {
        if (p.color === color && (p.type === 'r' || p.type === 'q')) {
          const val = SEE_VALUES[p.type];
          if (!best || val < best.val) best = { r: nr, c: nc, type: p.type, val };
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  if (best && best.val <= 9) return best;

  // 5. King (value 100)
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = tr + dr;
      const nc = tc + dc;
      if (!inBounds(nr, nc)) continue;
      const p = simBoard[nr][nc];
      if (p && p.color === color && p.type === 'k') {
        return { r: nr, c: nc, type: 'k', val: 100 };
      }
    }
  }

  return best;
}

// Exact Static Exchange Evaluation (SEE) on (tr, tc) with automatic X-ray discovery.
// Returns { raw, standPat } where `raw` is the net score if `firstSide` MUST make the initial capture
// of a piece worth `targetVal` on (tr, tc), and subsequent captures are optional (minimax stand-pat).
function runSee(board, tr, tc, firstSide, targetVal) {
  const sim = board.map((row) => row.slice());
  const first = findLeastValuableAttacker(sim, tr, tc, firstSide);
  if (!first) return { canCapture: false, raw: 0, standPat: 0 };

  const gains = [targetVal];
  let currentPieceVal = first.val;
  sim[first.r][first.c] = null;
  // Removing the attacker automatically unlocks any X-ray battery behind it!
  sim[tr][tc] = { color: firstSide, type: first.type };

  let side = firstSide === 'w' ? 'b' : 'w';
  let depth = 1;
  while (depth < 16) {
    const next = findLeastValuableAttacker(sim, tr, tc, side);
    if (!next) break;
    gains.push(currentPieceVal - gains[depth - 1]);
    currentPieceVal = next.val;
    sim[next.r][next.c] = null;
    sim[tr][tc] = { color: side, type: next.type };
    side = side === 'w' ? 'b' : 'w';
    depth++;
  }

  // Minimax backward pass: each player after move 0 can choose to stand pat
  for (let d = gains.length - 1; d >= 1; d--) {
    gains[d - 1] = -Math.max(-gains[d - 1], gains[d]);
  }

  const raw = gains[0];
  return { canCapture: true, raw, standPat: Math.max(0, raw) };
}

// Evaluate tactical control (SEE) for a single square:
// Returns { owner: 'w'|'b'|'c'|null, level: 1|2|3, reason: string }
function evaluateTacticalSquare(board, r, c, wDirect, bDirect, excludeOwn) {
  const occ = board[r][c];
  const wCount = !excludeOwn || !occ || occ.color !== 'w' ? wDirect.length : 0;
  const bCount = !excludeOwn || !occ || occ.color !== 'b' ? bDirect.length : 0;

  if (wCount === 0 && bCount === 0) {
    return { owner: null, level: 0, reason: '' };
  }
  if (wCount > 0 && bCount === 0) {
    return { owner: 'w', level: Math.min(3, wCount), reason: 'unopposed' };
  }
  if (bCount > 0 && wCount === 0) {
    return { owner: 'b', level: Math.min(3, bCount), reason: 'unopposed' };
  }

  // Occupied square with both sides involved (when excludeOwn is false, or enemy vs own defender)
  if (occ) {
    const enemy = occ.color === 'w' ? 'b' : 'w';
    const occVal = SEE_VALUES[occ.type] || 1;
    const enemySee = runSee(board, r, c, enemy, occVal);
    if (enemySee.raw > 0) {
      const lvl = enemySee.raw >= 5 ? 3 : enemySee.raw >= 3 ? 2 : 1;
      return {
        owner: enemy,
        level: lvl,
        reason: `wins material (+${enemySee.raw})`
      };
    }
    if (enemySee.raw === 0) {
      return { owner: 'c', level: Math.min(3, Math.ceil((wCount + bCount) / 2)), reason: 'equal trade' };
    }
    // Enemy loses material if they capture -> occupant's side tactically holds the square
    if (excludeOwn) {
      // Friendly occupied excluded in nonOwn scope, and enemy loses the trade
      return { owner: null, level: 0, reason: 'defended' };
    }
    const defMargin = Math.abs(enemySee.raw);
    const lvl = defMargin >= 5 ? 3 : defMargin >= 2 ? 2 : 1;
    return {
      owner: occ.color,
      level: lvl,
      reason: `safely defended (${occ.color === 'w' ? 'Black' : 'White'} loses ${defMargin})`
    };
  }

  // Empty square contested by both sides: compare SEE across canonical piece values (P=1, N/B=3, R=5, Q=9)
  for (const probeVal of [1, 3, 5, 9]) {
    const wRes = runSee(board, r, c, 'w', probeVal);
    const bRes = runSee(board, r, c, 'b', probeVal);
    const diff = wRes.standPat - bRes.standPat;
    if (diff !== 0) {
      const winner = diff > 0 ? 'w' : 'b';
      const absDiff = Math.abs(diff);
      const lvl = absDiff >= 4 ? 3 : absDiff >= 2 ? 2 : 1;
      return {
        owner: winner,
        level: lvl,
        reason: `wins exchange (+${absDiff})`
      };
    }
  }

  // Tie-break by raw exchange margin on a minor piece if both standPat were 0
  const wTie = runSee(board, r, c, 'w', 3);
  const bTie = runSee(board, r, c, 'b', 3);
  if (wTie.raw !== bTie.raw) {
    const winner = wTie.raw > bTie.raw ? 'w' : 'b';
    return { owner: winner, level: 1, reason: 'better attacker value' };
  }

  return { owner: 'c', level: Math.min(3, Math.ceil((wCount + bCount) / 2)), reason: 'equal exchange' };
}

function evaluateNetCountSquare(occ, wDirect, bDirect, excludeOwn) {
  const wCount = !excludeOwn || !occ || occ.color !== 'w' ? wDirect.length : 0;
  const bCount = !excludeOwn || !occ || occ.color !== 'b' ? bDirect.length : 0;
  if (wCount === 0 && bCount === 0) return { owner: null, level: 0, reason: '' };
  if (wCount > bCount) {
    const margin = wCount - bCount;
    return { owner: 'w', level: Math.min(3, margin), reason: `${wCount} vs ${bCount}` };
  }
  if (bCount > wCount) {
    const margin = bCount - wCount;
    return { owner: 'b', level: Math.min(3, margin), reason: `${bCount} vs ${wCount}` };
  }
  return { owner: 'c', level: Math.min(3, wCount), reason: `tied ${wCount} vs ${bCount}` };
}

function evaluateRawAttackSquare(occ, wDirect, bDirect, excludeOwn) {
  const wCount = !excludeOwn || !occ || occ.color !== 'w' ? wDirect.length : 0;
  const bCount = !excludeOwn || !occ || occ.color !== 'b' ? bDirect.length : 0;
  if (wCount > 0 && bCount > 0) {
    return { owner: 'c', level: Math.min(3, Math.ceil((wCount + bCount) / 2)), reason: `both attack (${wCount}·${bCount})` };
  }
  if (wCount > 0) return { owner: 'w', level: Math.min(3, wCount), reason: `${wCount} attacker${wCount > 1 ? 's' : ''}` };
  if (bCount > 0) return { owner: 'b', level: Math.min(3, bCount), reason: `${bCount} attacker${bCount > 1 ? 's' : ''}` };
  return { owner: null, level: 0, reason: '' };
}

export function computeAttackMapFromChess(chess) {
  const board = chess.board();
  const bySquare = {};
  const grid = Array.from({ length: 8 }, () =>
    Array.from({ length: 8 }, () => ({ w: [], b: [] }))
  );

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const fromSq = sqName(r, c);
      const upper = p.type.toUpperCase();
      const label = `${upper === 'P' ? '' : upper}${fromSq}`;
      const attackerObj = { sq: fromSq, type: p.type, label };
      const att = pieceAttacksFromGrid(board, r, c, p);
      for (const [ar, ac] of att) {
        grid[ar][ac][p.color].push(attackerObj);
      }
    }
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = sqName(r, c);
      const occ = board[r][c];
      const wDirect = grid[r][c].w;
      const bDirect = grid[r][c].b;

      bySquare[sq] = {
        w: wDirect,
        b: bDirect,
        occ,
        control: {
          tactical: {
            all: evaluateTacticalSquare(board, r, c, wDirect, bDirect, false),
            nonOwn: evaluateTacticalSquare(board, r, c, wDirect, bDirect, true)
          },
          net: {
            all: evaluateNetCountSquare(occ, wDirect, bDirect, false),
            nonOwn: evaluateNetCountSquare(occ, wDirect, bDirect, true)
          },
          raw: {
            all: evaluateRawAttackSquare(occ, wDirect, bDirect, false),
            nonOwn: evaluateRawAttackSquare(occ, wDirect, bDirect, true)
          }
        }
      };
    }
  }

  const summarizeMode = (mode, scopeKey) => {
    let wTotal = 0;
    let bTotal = 0;
    let contested = 0;
    let wEnemyHalf = 0;
    let bEnemyHalf = 0;
    let wCenter = 0;
    let bCenter = 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = sqName(r, c);
        const entry = bySquare[sq];
        const res = entry.control[mode][scopeKey];

        if (mode === 'raw') {
          // Preserve raw attack count semantics (both sides count contested squares in their total)
          const excludeOwn = scopeKey === 'nonOwn';
          const occ = entry.occ;
          const wAtt = entry.w.length > 0 && (!excludeOwn || !occ || occ.color !== 'w');
          const bAtt = entry.b.length > 0 && (!excludeOwn || !occ || occ.color !== 'b');
          if (wAtt) {
            wTotal++;
            if (r <= 3) wEnemyHalf++;
            if (CENTER_SET.has(sq)) wCenter++;
          }
          if (bAtt) {
            bTotal++;
            if (r >= 4) bEnemyHalf++;
            if (CENTER_SET.has(sq)) bCenter++;
          }
          if (wAtt && bAtt) contested++;
        } else {
          if (res.owner === 'w') {
            wTotal++;
            if (r <= 3) wEnemyHalf++;
            if (CENTER_SET.has(sq)) wCenter++;
          } else if (res.owner === 'b') {
            bTotal++;
            if (r >= 4) bEnemyHalf++;
            if (CENTER_SET.has(sq)) bCenter++;
          } else if (res.owner === 'c') {
            contested++;
          }
        }
      }
    }

    return {
      wTotal,
      bTotal,
      contested,
      net: wTotal - bTotal,
      wEnemyHalf,
      bEnemyHalf,
      wCenter,
      bCenter
    };
  };

  const summaries = {
    tactical: {
      all: summarizeMode('tactical', 'all'),
      nonOwn: summarizeMode('tactical', 'nonOwn')
    },
    net: {
      all: summarizeMode('net', 'all'),
      nonOwn: summarizeMode('net', 'nonOwn')
    },
    raw: {
      all: summarizeMode('raw', 'all'),
      nonOwn: summarizeMode('raw', 'nonOwn')
    }
  };

  return {
    grid,
    bySquare,
    summaries,
    // Legacy aliases pointing to raw summaries
    all: summaries.raw.all,
    nonOwn: summaries.raw.nonOwn
  };
}

export function computeMaterialFromChess(chess) {
  const board = chess.board();
  const onBoard = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 }
  };
  let wScore = 0;
  let bScore = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (!cell || cell.type === 'k') continue;
      onBoard[cell.color][cell.type] = (onBoard[cell.color][cell.type] || 0) + 1;
      const val = PIECE_VALUES[cell.type] || 0;
      if (cell.color === 'w') wScore += val;
      else bScore += val;
    }
  }

  const capturedByWhite = [];
  const capturedByBlack = [];
  for (const pt of PIECE_ORDER) {
    const missingB = Math.max(0, START_COUNTS[pt] - (onBoard.b[pt] || 0));
    const missingW = Math.max(0, START_COUNTS[pt] - (onBoard.w[pt] || 0));
    for (let i = 0; i < missingB; i++) capturedByWhite.push(pt);
    for (let i = 0; i < missingW; i++) capturedByBlack.push(pt);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    materialDiff: wScore - bScore
  };
}

export function getLegalDests(fen) {
  const dests = new Map();
  try {
    const chess = new Chess(fen);
    const moves = chess.moves({ verbose: true });
    for (const m of moves) {
      if (!dests.has(m.from)) dests.set(m.from, []);
      dests.get(m.from).push(m.to);
    }
  } catch (err) {
    // Return empty map on invalid FEN
  }
  return dests;
}

export function tryMoveOnFen(fen, from, to, promotion = 'q') {
  try {
    const chess = new Chess(fen);
    const move = chess.move({ from, to, promotion });
    if (!move) return null;
    return {
      san: move.san,
      from: move.from,
      to: move.to,
      fen: chess.fen(),
      turn: chess.turn(),
      inCheck: chess.inCheck(),
      isCheckmate: chess.isCheckmate(),
      isDraw: chess.isDraw(),
      material: computeMaterialFromChess(chess),
      attacks: computeAttackMapFromChess(chess)
    };
  } catch (err) {
    return null;
  }
}

export function analyzeFenPosition(fen, lastFrom = null, lastTo = null, label = 'Exploring') {
  const chess = new Chess(fen);
  return {
    fen: chess.fen(),
    turn: chess.turn(),
    from: lastFrom,
    to: lastTo,
    moveLabel: label,
    inCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
    isDraw: chess.isDraw(),
    material: computeMaterialFromChess(chess),
    attacks: computeAttackMapFromChess(chess)
  };
}

export function applySanLineOnFen(fen, sanLineText, maxPlies = 6) {
  if (!fen || !sanLineText || typeof sanLineText !== 'string') return [];
  const tokens = sanLineText
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/[!?]+/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, maxPlies);
  const steps = [];
  try {
    const chess = new Chess(fen);
    for (const tok of tokens) {
      let moved = null;
      try {
        moved = chess.move(tok);
      } catch {
        moved = null;
      }
      if (!moved) break;
      steps.push({
        san: moved.san,
        from: moved.from,
        to: moved.to,
        fen: chess.fen()
      });
    }
  } catch {
    return steps;
  }
  return steps;
}

export function uciPvToSan(fen, uciMoves, maxPlies = 8) {
  if (!fen || !Array.isArray(uciMoves) || uciMoves.length === 0) return '';
  try {
    const chess = new Chess(fen);
    const parts = [];
    const limit = Math.min(uciMoves.length, maxPlies);
    for (let i = 0; i < limit; i++) {
      const uci = uciMoves[i];
      if (!uci || uci.length < 4) break;
      const moveNum = chess.moveNumber();
      const turn = chess.turn();
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length >= 5 ? uci[4] : undefined;
      const moved = chess.move({ from, to, promotion });
      if (!moved) break;
      if (turn === 'w') {
        parts.push(`${moveNum}. ${moved.san}`);
      } else if (i === 0) {
        parts.push(`${moveNum}... ${moved.san}`);
      } else {
        parts.push(moved.san);
      }
    }
    return parts.join(' ');
  } catch (err) {
    return uciMoves.slice(0, maxPlies).join(' ');
  }
}

export function extractSanTokens(pgnText) {
  if (!pgnText || typeof pgnText !== 'string') return [];
  let text = pgnText
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ');

  let prev;
  do {
    prev = text;
    text = text.replace(/\([^()]*\)/g, ' ');
  } while (text !== prev);

  text = text
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, ' ');

  return text.trim().split(/\s+/).filter(Boolean);
}

function parsePgnHeaders(pgnText) {
  const headers = {};
  if (!pgnText || typeof pgnText !== 'string') return headers;
  const re = /\[([A-Za-z0-9_]+)\s+"([^"]*)"\]/g;
  let m;
  while ((m = re.exec(pgnText)) !== null) {
    headers[m[1]] = m[2];
  }
  return headers;
}

function parseClockToSeconds(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.trim().split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      return h * 3600 + m * 60 + s;
    }
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) {
      return m * 60 + s;
    }
  }
  return null;
}

function formatClockDisplay(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return null;
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(Math.floor(secs)).padStart(2, '0')}`;
  }
  if (clamped < 20) {
    return `0:${secs.toFixed(1).padStart(4, '0')}`;
  }
  return `${mins}:${String(Math.floor(secs)).padStart(2, '0')}`;
}

function extractBaseSecondsFromHeaders(headers) {
  const tc = headers?.TimeControl;
  if (!tc || typeof tc !== 'string') return null;
  const m = tc.match(/^(\d+)/);
  if (!m) return null;
  const base = Number(m[1]);
  return Number.isFinite(base) && base > 0 ? base : null;
}

function extractClkSequenceFromPgn(pgnText) {
  if (!pgnText || typeof pgnText !== 'string') return [];
  const clocks = [];
  const re = /\[%clk\s+([0-9:.]+)\]/g;
  let m;
  while ((m = re.exec(pgnText)) !== null) {
    clocks.push(parseClockToSeconds(m[1]));
  }
  return clocks;
}

export function analyzePgn(pgnText, meta = {}) {
  const rawHeaders = parsePgnHeaders(pgnText);
  const loader = new Chess();
  let verboseMoves = [];
  let startFen = rawHeaders.FEN || undefined;

  try {
    loader.loadPgn(pgnText);
    verboseMoves = loader.history({ verbose: true });
    const parsedHeaders = loader.header ? loader.header() : {};
    if (parsedHeaders.FEN) startFen = parsedHeaders.FEN;
  } catch (err) {
    verboseMoves = [];
  }

  if (verboseMoves.length === 0) {
    const fallback = startFen ? new Chess(startFen) : new Chess();
    const tokens = extractSanTokens(pgnText);
    for (const tok of tokens) {
      try {
        const res = fallback.move(tok);
        if (!res) break;
      } catch (e) {
        break;
      }
    }
    verboseMoves = fallback.history({ verbose: true });
  }

  const baseSec = extractBaseSecondsFromHeaders(rawHeaders);
  const clkSeq = extractClkSequenceFromPgn(pgnText);
  let curWhiteSec = baseSec ?? (clkSeq[0] ?? null);
  let curBlackSec = baseSec ?? (clkSeq[1] ?? curWhiteSec);

  const replay = startFen ? new Chess(startFen) : new Chess();
  const startMoveNum = replay.moveNumber();
  const positions = [
    {
      ply: 0,
      moveNumber: startMoveNum,
      moveLabel: 'Start',
      san: '',
      turnJustMoved: null,
      turn: replay.turn(),
      from: null,
      to: null,
      fen: replay.fen(),
      inCheck: replay.inCheck(),
      isCheckmate: replay.isCheckmate(),
      isDraw: replay.isDraw(),
      whiteClock: formatClockDisplay(curWhiteSec),
      blackClock: formatClockDisplay(curBlackSec),
      whiteClockSec: curWhiteSec,
      blackClockSec: curBlackSec,
      material: computeMaterialFromChess(replay),
      attacks: computeAttackMapFromChess(replay)
    }
  ];

  for (let i = 0; i < verboseMoves.length; i++) {
    const mv = verboseMoves[i];
    const moveNum = replay.moveNumber();
    const turnJustMoved = replay.turn();
    const applied = replay.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    if (!applied) break;

    const clkAtPly = i < clkSeq.length ? clkSeq[i] : null;
    if (clkAtPly !== null) {
      if (turnJustMoved === 'w') curWhiteSec = clkAtPly;
      else curBlackSec = clkAtPly;
    }

    positions.push({
      ply: i + 1,
      moveNumber: moveNum,
      moveLabel: turnJustMoved === 'w' ? `${moveNum}. ${applied.san}` : `${moveNum}... ${applied.san}`,
      san: applied.san,
      turnJustMoved,
      turn: replay.turn(),
      from: applied.from,
      to: applied.to,
      fen: replay.fen(),
      inCheck: replay.inCheck(),
      isCheckmate: replay.isCheckmate(),
      isDraw: replay.isDraw(),
      whiteClock: formatClockDisplay(curWhiteSec),
      blackClock: formatClockDisplay(curBlackSec),
      whiteClockSec: curWhiteSec,
      blackClockSec: curBlackSec,
      material: computeMaterialFromChess(replay),
      attacks: computeAttackMapFromChess(replay)
    });
  }

  const players = {
    white: meta.white || rawHeaders.White || 'White',
    black: meta.black || rawHeaders.Black || 'Black',
    whiteElo: meta.whiteElo || rawHeaders.WhiteElo || '',
    blackElo: meta.blackElo || rawHeaders.BlackElo || '',
    result: meta.result || rawHeaders.Result || ''
  };

  return {
    meta: { ...meta, players, headers: rawHeaders },
    totalPlies: positions.length - 1,
    positions
  };
}
