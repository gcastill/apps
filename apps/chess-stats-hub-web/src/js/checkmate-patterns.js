// ============================================================================
// Checkmate Pattern Classifier & Mating Piece Breakdown (via chess.js)
// ============================================================================

import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1/+esm';
import { state } from './state.js';
import { escapeHtml, pct, refreshIcons } from './utils.js';
import { openDrilldown } from './drilldown.js';

const mateCache = new Map(); // gameId -> classification | null

const KNIGHT_DELTAS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1]
];
const DIAG_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTHO_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export const PATTERN_CATALOG = [
  { id: 'smothered', label: 'Smothered Mate', desc: 'Knight mates a king boxed in by its own pieces', icon: 'sparkles', rare: true },
  { id: 'back_rank', label: 'Back-Rank Mate', desc: 'Rook or Queen mates on 1st/8th rank behind own pawns', icon: 'shield-alert', rare: false },
  { id: 'queens_kiss', label: "Queen's Kiss", desc: 'Protected Queen mates directly adjacent to the king', icon: 'crown', rare: false },
  { id: 'ladder', label: 'Ladder / Lawnmower', desc: 'Two heavy pieces drive the king onto the edge', icon: 'rows-3', rare: false },
  { id: 'scholars', label: "Scholar's Mate", desc: 'Early opening Queen + Bishop mate on f7/f2', icon: 'zap', rare: false },
  { id: 'fools', label: "Fool's Mate", desc: 'Ultra-fast opening diagonal mate', icon: 'flame', rare: true },
  { id: 'arabian', label: 'Arabian Mate', desc: 'Rook + Knight trap the king in the corner', icon: 'compass', rare: true },
  { id: 'anastasia', label: "Anastasia's Mate", desc: 'Knight + Rook trap the king on the side file', icon: 'swords', rare: true },
  { id: 'epaulette', label: 'Epaulette Mate', desc: 'King flanked by two of its own pieces on both sides', icon: 'award', rare: true },
  { id: 'dovetail', label: 'Dovetail Mate', desc: 'Diagonal Queen mate with two friendly pieces behind king', icon: 'bird', rare: true },
  { id: 'bodens', label: "Boden's Mate", desc: 'Crisscrossing pair of Bishops trap the king', icon: 'x', rare: true },
  { id: 'hook', label: 'Hook Mate', desc: 'Rook + Knight + Pawn net around the king', icon: 'anchor', rare: true }
];

export const SPECIAL_CATALOG = [
  { id: 'pawn_mate', label: 'Pawn Mate', desc: 'Checkmate delivered by a Pawn' },
  { id: 'promotion_mate', label: 'Promotion Mate', desc: 'Checkmate on the promotion move' },
  { id: 'castling_mate', label: 'Castling Mate', desc: 'Checkmate delivered by O-O or O-O-O' },
  { id: 'double_check_mate', label: 'Double-Check Mate', desc: 'Two pieces give check simultaneously' },
  { id: 'discovered_mate', label: 'Discovered Mate', desc: 'Moving piece uncovers a fatal check from behind' }
];

const PIECE_META = [
  { key: 'q', label: 'Queen', glyph: '♕', color: 'text-emerald-300', bar: 'bg-emerald-500' },
  { key: 'r', label: 'Rook', glyph: '♖', color: 'text-sky-300', bar: 'bg-sky-500' },
  { key: 'b', label: 'Bishop', glyph: '♗', color: 'text-violet-300', bar: 'bg-violet-500' },
  { key: 'n', label: 'Knight', glyph: '♘', color: 'text-amber-300', bar: 'bg-amber-400' },
  { key: 'p', label: 'Pawn', glyph: '♙', color: 'text-rose-300', bar: 'bg-rose-400' }
];

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function sqToRC(sq) {
  if (!sq || sq.length !== 2) return null;
  const c = sq.charCodeAt(0) - 97;
  const r = 8 - parseInt(sq[1], 10);
  return inBounds(r, c) ? [r, c] : null;
}

function findKing(board, color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type === 'k' && p.color === color) return [r, c];
    }
  }
  return null;
}

function getAttackersOfSquare(board, tr, tc, byColor) {
  const attackers = [];
  // Pawns
  const pawnFromRow = byColor === 'w' ? tr + 1 : tr - 1;
  for (const dc of [-1, 1]) {
    const pc = tc + dc;
    if (inBounds(pawnFromRow, pc)) {
      const p = board[pawnFromRow][pc];
      if (p && p.color === byColor && p.type === 'p') {
        attackers.push({ r: pawnFromRow, c: pc, type: 'p' });
      }
    }
  }
  // Knights
  for (const [dr, dc] of KNIGHT_DELTAS) {
    const nr = tr + dr;
    const nc = tc + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === 'n') {
        attackers.push({ r: nr, c: nc, type: 'n' });
      }
    }
  }
  // King
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const kr = tr + dr;
      const kc = tc + dc;
      if (inBounds(kr, kc)) {
        const p = board[kr][kc];
        if (p && p.color === byColor && p.type === 'k') {
          attackers.push({ r: kr, c: kc, type: 'k' });
        }
      }
    }
  }
  // Orthogonal sliders (R, Q)
  for (const [dr, dc] of ORTHO_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === 'r' || p.type === 'q')) {
          attackers.push({ r, c, type: p.type });
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }
  // Diagonal sliders (B, Q)
  for (const [dr, dc] of DIAG_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === 'b' || p.type === 'q')) {
          attackers.push({ r, c, type: p.type });
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }
  return attackers;
}

function loadGameIntoChess(pgnStr) {
  if (!pgnStr || typeof pgnStr !== 'string') return null;
  const trimmed = pgnStr.trim();
  if (!trimmed) return null;

  const chess = new Chess();
  // Try direct PGN load first (works for Chess.com and imported PGNs)
  try {
    chess.loadPgn(trimmed);
    if (chess.history().length > 0) return chess;
  } catch {
    // Fallback for plain SAN move lists (e.g., Lichess `g.moves`) or malformed comments
  }

  chess.reset();
  const cleaned = trimmed
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, ' ')
    .replace(/\b\d+\.(\.\.)?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const tokens = cleaned.split(' ').filter((t) => t && !/^\$\d+$/.test(t));
  for (const san of tokens) {
    try {
      const mv = chess.move(san);
      if (!mv) return null;
    } catch {
      return null;
    }
  }
  return chess.history().length > 0 ? chess : null;
}

export function classifyCheckmateFromPgn(pgnStr) {
  const chess = loadGameIntoChess(pgnStr);
  if (!chess || !chess.isCheckmate()) return null;

  const history = chess.history({ verbose: true });
  if (history.length === 0) return null;

  const lastMove = history[history.length - 1];
  const board = chess.board();
  const matedColor = chess.turn(); // 'w' or 'b'
  const winnerColor = matedColor === 'w' ? 'b' : 'w';
  const kingRC = findKing(board, matedColor);
  const toRC = sqToRC(lastMove.to);
  if (!kingRC || !toRC) return null;

  const [kr, kc] = kingRC;
  const [tr, tc] = toRC;
  const isCastling = lastMove.san.startsWith('O-O');
  const isPromotion = Boolean(lastMove.promotion);
  const movedPiece = isPromotion ? lastMove.promotion : isCastling ? 'r' : lastMove.piece;

  // Determine actual checking pieces on the final board
  const checkers = getAttackersOfSquare(board, kr, kc, winnerColor);
  const isDoubleCheck = checkers.length >= 2;
  const movedGivesCheck = checkers.some((a) => a.r === tr && a.c === tc);
  const isDiscovered = !isCastling && checkers.length >= 1 && !movedGivesCheck;
  const effectiveMatingPiece = movedGivesCheck || isCastling ? movedPiece : checkers[0]?.type || movedPiece;

  const patterns = [];
  const specials = [];

  if (effectiveMatingPiece === 'p') specials.push('pawn_mate');
  if (isPromotion) specials.push('promotion_mate');
  if (isCastling) specials.push('castling_mate');
  if (isDoubleCheck) specials.push('double_check_mate');
  if (isDiscovered) specials.push('discovered_mate');

  // Adjacent squares around the mated king
  const adjSquares = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      if (inBounds(kr + dr, kc + dc)) adjSquares.push([kr + dr, kc + dc]);
    }
  }

  // 1. Smothered Mate: Knight gives checkmate and ALL adjacent squares around king are occupied by own pieces
  if (
    effectiveMatingPiece === 'n' &&
    checkers.length === 1 &&
    adjSquares.every(([r, c]) => board[r][c] && board[r][c].color === matedColor)
  ) {
    patterns.push('smothered');
  }

  // 2. Fool's Mate: <= 6 plies, Queen diagonal mate
  if (history.length <= 6 && effectiveMatingPiece === 'q') {
    patterns.push('fools');
  }

  // 3. Scholar's Mate: <= 10 plies, Queen on f7/f2 supported by Bishop
  if (
    history.length <= 10 &&
    effectiveMatingPiece === 'q' &&
    (lastMove.to === 'f7' || lastMove.to === 'f2') &&
    getAttackersOfSquare(board, tr, tc, winnerColor).some((a) => a.type === 'b')
  ) {
    patterns.push('scholars');
  }

  // 4. Back-Rank Mate: Rook or Queen on mated king's back rank, front squares blocked by own pieces
  const backRank = matedColor === 'w' ? 7 : 0;
  const frontRank = matedColor === 'w' ? 6 : 1;
  if ((effectiveMatingPiece === 'r' || effectiveMatingPiece === 'q') && kr === backRank && tr === backRank) {
    const frontCols = [kc - 1, kc, kc + 1].filter((c) => c >= 0 && c < 8);
    const allFrontBlockedByOwn =
      frontCols.length >= 2 &&
      frontCols.every((c) => board[frontRank][c] && board[frontRank][c].color === matedColor);
    if (allFrontBlockedByOwn) {
      patterns.push('back_rank');
    }
  }

  // 5. Arabian Mate: King in corner, Rook adjacent on edge, Knight at (2,2) diagonally from corner
  const isCorner = (kr === 0 || kr === 7) && (kc === 0 || kc === 7);
  if (isCorner && effectiveMatingPiece === 'r' && Math.abs(tr - kr) + Math.abs(tc - kc) === 1) {
    const nr = kr === 0 ? 2 : 5;
    const nc = kc === 0 ? 2 : 5;
    const kn = board[nr][nc];
    if (kn && kn.color === winnerColor && kn.type === 'n') {
      patterns.push('arabian');
    }
  }

  // 6. Anastasia's Mate: King on a/h file, Rook/Queen mates along that file, own piece blocks inward, enemy Knight covers other inward squares
  if ((kc === 0 || kc === 7) && (effectiveMatingPiece === 'r' || effectiveMatingPiece === 'q') && tc === kc) {
    const inwardC = kc === 0 ? 1 : 6;
    const knightC = kc === 0 ? 3 : 4;
    const blocker = board[kr][inwardC];
    const kn = inBounds(kr, knightC) ? board[kr][knightC] : null;
    if (blocker && blocker.color === matedColor && kn && kn.color === winnerColor && kn.type === 'n') {
      patterns.push('anastasia');
    }
  }

  // 7. Epaulette Mate: King flanked on BOTH horizontal sides by its own pieces, mated orthogonally along its file
  if (
    (effectiveMatingPiece === 'q' || effectiveMatingPiece === 'r') &&
    !patterns.includes('scholars') &&
    !patterns.includes('fools') &&
    kc >= 1 &&
    kc <= 6 &&
    board[kr][kc - 1]?.color === matedColor &&
    board[kr][kc + 1]?.color === matedColor &&
    tc === kc &&
    tr !== kr
  ) {
    patterns.push('epaulette');
  }

  // 8. Dovetail Mate: Queen diagonally adjacent to king, and the two orthogonal squares behind king away from Q are occupied by own pieces
  if (effectiveMatingPiece === 'q' && Math.abs(tr - kr) === 1 && Math.abs(tc - kc) === 1) {
    const drAway = kr - tr; // +1 or -1
    const dcAway = kc - tc; // +1 or -1
    const b1r = kr + drAway;
    const b1c = kc;
    const b2r = kr;
    const b2c = kc + dcAway;
    if (
      inBounds(b1r, b1c) &&
      inBounds(b2r, b2c) &&
      board[b1r][b1c]?.color === matedColor &&
      board[b2r][b2c]?.color === matedColor
    ) {
      patterns.push('dovetail');
    }
  }

  // 9. Boden's Mate: Bishop delivers mate, winner has a second bishop covering adjacent escape squares, king blocked by own pieces
  if (effectiveMatingPiece === 'b') {
    const winnerBishops = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (board[r][c]?.color === winnerColor && board[r][c]?.type === 'b') {
          winnerBishops.push([r, c]);
        }
      }
    }
    if (winnerBishops.length >= 2) {
      const oppColorBishops = new Set(winnerBishops.map(([r, c]) => (r + c) % 2)).size === 2;
      const ownBlockers = adjSquares.filter(([r, c]) => board[r][c]?.color === matedColor).length;
      const otherBishopCoversEscape = adjSquares.some(([r, c]) => {
        if (board[r][c]?.color === matedColor) return false;
        return getAttackersOfSquare(board, r, c, winnerColor).some(
          (a) => a.type === 'b' && (a.r !== tr || a.c !== tc)
        );
      });
      if (oppColorBishops && ownBlockers >= 1 && otherBishopCoversEscape) {
        patterns.push('bodens');
      }
    }
  }

  // 10. Hook Mate: Rook orthogonally adjacent to king, protected by Knight, Knight protected by Pawn
  if (effectiveMatingPiece === 'r' && Math.abs(tr - kr) + Math.abs(tc - kc) === 1 && !patterns.includes('arabian')) {
    const rookDefenders = getAttackersOfSquare(board, tr, tc, winnerColor).filter((a) => a.type === 'n');
    const hasHookKnight = rookDefenders.some((kn) =>
      getAttackersOfSquare(board, kn.r, kn.c, winnerColor).some((p) => p.type === 'p')
    );
    if (hasHookKnight) {
      patterns.push('hook');
    }
  }

  // 11. Ladder / Lawnmower Mate: King on edge, R/Q mates along edge (not back-rank behind pawns), second R/Q cuts off adjacent rank/file
  if (
    (effectiveMatingPiece === 'r' || effectiveMatingPiece === 'q') &&
    !patterns.includes('back_rank') &&
    !patterns.includes('epaulette')
  ) {
    const onEdgeRank = (kr === 0 || kr === 7) && tr === kr;
    const onEdgeFile = (kc === 0 || kc === 7) && tc === kc;
    if (onEdgeRank) {
      const adjRank = kr === 0 ? 1 : 6;
      const hasSecondHeavy = board[adjRank].some(
        (p) => p && p.color === winnerColor && (p.type === 'r' || p.type === 'q')
      );
      if (hasSecondHeavy) patterns.push('ladder');
    } else if (onEdgeFile) {
      const adjFile = kc === 0 ? 1 : 6;
      let hasSecondHeavy = false;
      for (let r = 0; r < 8; r++) {
        const p = board[r][adjFile];
        if (p && p.color === winnerColor && (p.type === 'r' || p.type === 'q')) {
          hasSecondHeavy = true;
          break;
        }
      }
      if (hasSecondHeavy) patterns.push('ladder');
    }
  }

  // 12. Queen's Kiss (Supported Queen Mate): Queen adjacent to king, protected by a friendly piece
  if (
    effectiveMatingPiece === 'q' &&
    Math.abs(tr - kr) <= 1 &&
    Math.abs(tc - kc) <= 1 &&
    !patterns.includes('scholars') &&
    !patterns.includes('dovetail') &&
    !patterns.includes('epaulette') &&
    getAttackersOfSquare(board, tr, tc, winnerColor).length > 0
  ) {
    patterns.push('queens_kiss');
  }

  return {
    matingPiece: effectiveMatingPiece,
    matingSan: lastMove.san,
    ply: history.length,
    patterns,
    specials
  };
}

export function classifyGameCheckmate(game) {
  if (!game || game.termination !== 'checkmate' || !game.pgn) return null;
  if (mateCache.has(game.id)) return mateCache.get(game.id);
  const res = classifyCheckmateFromPgn(game.pgn);
  mateCache.set(game.id, res);
  return res;
}

export function analyzeCheckmates(games, scope = 'delivered') {
  const mateGames = games.filter((g) => {
    if (g.termination !== 'checkmate') return false;
    if (scope === 'delivered') return g.result === 'win';
    if (scope === 'suffered') return g.result === 'loss';
    return g.result === 'win' || g.result === 'loss';
  });

  const byPiece = { q: [], r: [], b: [], n: [], p: [] };
  const byPattern = new Map(PATTERN_CATALOG.map((p) => [p.id, []]));
  const bySpecial = new Map(SPECIAL_CATALOG.map((s) => [s.id, []]));
  let parsedCount = 0;

  for (const g of mateGames) {
    const info = classifyGameCheckmate(g);
    if (!info) continue;
    parsedCount++;
    if (byPiece[info.matingPiece]) byPiece[info.matingPiece].push(g);
    for (const pid of info.patterns) {
      if (byPattern.has(pid)) byPattern.get(pid).push(g);
    }
    for (const sid of info.specials) {
      if (bySpecial.has(sid)) bySpecial.get(sid).push(g);
    }
  }

  return {
    totalMates: mateGames.length,
    parsedCount,
    byPiece,
    byPattern,
    bySpecial
  };
}

export function renderCheckmatePatternsSection(games) {
  const root = document.getElementById('checkmate-patterns-section');
  if (!root) return;

  const scope = state.settings.matePatternScope || 'delivered';
  const analysis = analyzeCheckmates(games, scope);

  const scopeBtns = [
    { id: 'delivered', label: 'Delivered (Wins)' },
    { id: 'suffered', label: 'Suffered (Losses)' },
    { id: 'all', label: 'All Mates' }
  ]
    .map((b) => {
      const active = scope === b.id;
      return `<button type="button" data-mate-scope="${b.id}" class="px-2.5 py-1 rounded-md text-xs transition cursor-pointer ${active ? 'pill-active' : 'text-slate-300 hover:text-white'}">${b.label}</button>`;
    })
    .join('');

  if (analysis.parsedCount === 0) {
    root.innerHTML = `
      <div class="glass-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
              <i data-lucide="crown" class="w-4 h-4 text-amber-400"></i>
              <span>Checkmate Patterns &amp; Mating Pieces</span>
            </h3>
            <p class="text-xs text-slate-400">Detect Smothered, Back-Rank, Arabian, Scholar's, Ladder &amp; other mates from your PGNs</p>
          </div>
          <div class="flex items-center gap-1 bg-board-950/70 p-1 rounded-lg border border-slate-800">${scopeBtns}</div>
        </div>
        <div class="text-xs text-slate-500 py-4 text-center">
          No ${scope === 'delivered' ? 'checkmate wins' : scope === 'suffered' ? 'checkmate losses' : 'checkmates'} with PGN move data in the current filter.
        </div>
      </div>
    `;
    root.querySelectorAll('[data-mate-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.matePatternScope = btn.getAttribute('data-mate-scope');
        renderCheckmatePatternsSection(games);
      });
    });
    refreshIcons();
    return;
  }

  // Mating Piece Strip
  const pieceHtml = PIECE_META.map((pm) => {
    const list = analysis.byPiece[pm.key] || [];
    const p = pct(list.length, analysis.parsedCount);
    return `
      <button type="button" data-mate-piece="${pm.key}" class="rounded-xl bg-board-950/75 hover:bg-slate-800/80 border border-slate-800 hover:border-slate-600 p-2.5 text-left transition cursor-pointer ${list.length === 0 ? 'opacity-50' : ''}">
        <div class="flex items-center justify-between gap-1">
          <span class="text-xs font-semibold ${pm.color}">${pm.glyph} ${pm.label}</span>
          <span class="text-sm font-bold text-white">${list.length}</span>
        </div>
        <div class="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div class="${pm.bar} h-full rounded-full" style="width:${p}%"></div>
        </div>
        <div class="text-[10px] text-slate-500 mt-1">${p}% of mates</div>
      </button>
    `;
  }).join('');

  // Named Patterns (unlocked first sorted by count desc, then locked)
  const patternItems = PATTERN_CATALOG.map((p) => ({
    ...p,
    games: analysis.byPattern.get(p.id) || []
  }));
  const unlocked = patternItems.filter((p) => p.games.length > 0).sort((a, b) => b.games.length - a.games.length);
  const locked = patternItems.filter((p) => p.games.length === 0);

  const unlockedHtml =
    unlocked.length > 0
      ? unlocked
          .map(
            (p) => `
          <button type="button" data-mate-pattern="${p.id}" class="rounded-xl bg-board-950/80 hover:bg-slate-800/80 border ${p.rare ? 'border-amber-500/40 bg-amber-950/15' : 'border-emerald-500/25'} hover:border-emerald-400/60 p-3 text-left transition cursor-pointer flex items-start justify-between gap-2 group">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-bold text-white truncate">${escapeHtml(p.label)}</span>
                ${p.rare ? '<span class="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">Rare</span>' : ''}
              </div>
              <div class="text-[11px] text-slate-400 mt-0.5 leading-snug">${escapeHtml(p.desc)}</div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-lg font-bold ${p.rare ? 'text-amber-300' : 'text-emerald-400'}">${p.games.length}</div>
              <div class="text-[10px] text-slate-500 group-hover:text-emerald-300 transition">View ↗</div>
            </div>
          </button>
        `
          )
          .join('')
      : `<div class="col-span-full text-xs text-slate-500 py-3 text-center">No named tactical checkmate motifs matched in this window yet.</div>`;

  const lockedHtml =
    locked.length > 0
      ? `
        <div class="pt-1">
          <div class="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1.5">Not Yet Spotted in This Filter (0)</div>
          <div class="flex flex-wrap gap-1.5">
            ${locked
              .map(
                (p) =>
                  `<span class="px-2 py-0.5 rounded-md text-[11px] bg-board-950/60 border border-slate-800/80 text-slate-500" title="${escapeHtml(p.desc)}">${escapeHtml(p.label)} · 0</span>`
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  // Special Trophy Mates (only show ones with count > 0, plus a subtle note if none)
  const specialHits = SPECIAL_CATALOG.map((s) => ({ ...s, games: analysis.bySpecial.get(s.id) || [] })).filter(
    (s) => s.games.length > 0
  );
  const specialsHtml =
    specialHits.length > 0
      ? `
        <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Special Mates:</span>
          ${specialHits
            .map(
              (s) => `
              <button type="button" data-mate-special="${s.id}" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border border-sky-500/30 transition cursor-pointer" title="${escapeHtml(s.desc)}">
                <span>${escapeHtml(s.label)}</span>
                <strong class="text-white">${s.games.length}</strong>
              </button>
            `
            )
            .join('')}
        </div>
      `
      : '';

  const scopeWord = scope === 'delivered' ? 'delivered' : scope === 'suffered' ? 'suffered' : 'total';
  root.innerHTML = `
    <div class="glass-card rounded-2xl p-4 sm:p-5 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
            <i data-lucide="crown" class="w-4 h-4 text-amber-400"></i>
            <span>Checkmate Patterns &amp; Mating Pieces</span>
          </h3>
          <p class="text-xs text-slate-400">
            Analyzed ${analysis.parsedCount} ${scopeWord} checkmate${analysis.parsedCount === 1 ? '' : 's'} · Click any card to inspect the games
          </p>
        </div>
        <div class="flex items-center gap-1 bg-board-950/70 p-1 rounded-lg border border-slate-800">${scopeBtns}</div>
      </div>

      <!-- Mating Piece Breakdown -->
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">${pieceHtml}</div>

      <!-- Named Patterns -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">${unlockedHtml}</div>

      ${specialsHtml}
      ${lockedHtml}
    </div>
  `;

  // Event bindings
  root.querySelectorAll('[data-mate-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.matePatternScope = btn.getAttribute('data-mate-scope');
      renderCheckmatePatternsSection(games);
    });
  });

  root.querySelectorAll('[data-mate-piece]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-mate-piece');
      const meta = PIECE_META.find((m) => m.key === key);
      const list = analysis.byPiece[key] || [];
      if (list.length > 0 && meta) {
        openDrilldown(`${meta.label} Checkmates (${scopeWord})`, list, scope === 'delivered' ? 'win' : scope === 'suffered' ? 'loss' : 'all');
      }
    });
  });

  root.querySelectorAll('[data-mate-pattern]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute('data-mate-pattern');
      const meta = PATTERN_CATALOG.find((p) => p.id === pid);
      const list = analysis.byPattern.get(pid) || [];
      if (list.length > 0 && meta) {
        openDrilldown(`${meta.label} (${scopeWord})`, list, scope === 'delivered' ? 'win' : scope === 'suffered' ? 'loss' : 'all');
      }
    });
  });

  root.querySelectorAll('[data-mate-special]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.getAttribute('data-mate-special');
      const meta = SPECIAL_CATALOG.find((s) => s.id === sid);
      const list = analysis.bySpecial.get(sid) || [];
      if (list.length > 0 && meta) {
        openDrilldown(`${meta.label} (${scopeWord})`, list, scope === 'delivered' ? 'win' : scope === 'suffered' ? 'loss' : 'all');
      }
    });
  });

  refreshIcons();
}
