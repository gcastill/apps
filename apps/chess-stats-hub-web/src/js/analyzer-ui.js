// ============================================================================
// Pro Game Analyzer UI: Chessground SVG Board + chess.js + Stockfish Eval
// ============================================================================

import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9/+esm';
import { state, savePreferences } from './state.js';
import {
  escapeHtml,
  formatDateShort,
  formatDateTime,
  showToast,
  refreshIcons,
  destroyChart,
  getActiveSourceGames,
  getFilteredGames
} from './utils.js';
import {
  SAMPLE_PGNS,
  analyzePgn,
  analyzeFenPosition,
  applySanLineOnFen,
  getLegalDests,
  tryMoveOnFen,
  uciPvToSan
} from './analyzer.js';
import { StockfishEngine, formatEvalScore, evalToWhitePercent } from './engine.js';

const CAPTURED_GLYPHS = {
  w: { q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
};

let ground = null;
let engine = null;
let hoverSq = null;
let pinnedSq = null;
let chartCacheKey = '';
let boardPointerBound = false;
let replayStepTimer = null;
let exploreLineTimer = null;
let exploreLineSteps = []; // full planned Stockfish continuation when exploring a suggested line
let exploreLineCursor = 0; // number of moves currently applied (0..exploreLineSteps.length)

function cancelCoachPlaybackTimers() {
  if (replayStepTimer) {
    clearTimeout(replayStepTimer);
    replayStepTimer = null;
  }
  if (exploreLineTimer) {
    clearInterval(exploreLineTimer);
    exploreLineTimer = null;
  }
}

function getEngine() {
  if (!engine) {
    engine = new StockfishEngine();
    engine.onStatus = (kind, text) => {
      updateEngineStatusUI(kind, text);
    };
    engine.onUpdate = (evalData) => {
      const activePos = getCurrentPosition();
      if (!activePos || evalData.fen !== activePos.fen) return;
      state.analyzer.lastEval = evalData;
      renderEvalBar(evalData);
      renderEngineLines(evalData);
      updateBoardShapes();
    };
  }
  return engine;
}

function getCurrentPosition() {
  const an = state.analyzer;
  if (!an.analysis) return null;
  if (an.exploreFen) {
    const lastExp = an.exploreMoves[an.exploreMoves.length - 1];
    return analyzeFenPosition(
      an.exploreFen,
      lastExp ? lastExp.from : null,
      lastExp ? lastExp.to : null,
      lastExp ? `Explore: ${lastExp.san}` : 'Exploring'
    );
  }
  return an.analysis.positions[an.ply] || an.analysis.positions[0];
}

function ensureChessground() {
  const boardEl = document.getElementById('analyzer-board');
  if (!boardEl) return null;
  if (!ground) {
    ground = Chessground(boardEl, {
      orientation: state.analyzer.flipped ? 'black' : 'white',
      coordinates: true,
      animation: { enabled: true, duration: 190 },
      highlight: { lastMove: true, check: true },
      movable: {
        free: false,
        showDests: true,
        events: {
          after: (orig, dest) => handleUserBoardMove(orig, dest)
        }
      },
      draggable: { enabled: true, showGhost: true },
      selectable: { enabled: true },
      drawable: {
        enabled: true,
        visible: true,
        eraseOnClick: true
      }
    });
  }

  if (!boardPointerBound) {
    boardPointerBound = true;
    boardEl.addEventListener('mousemove', (e) => {
      if (!ground || e.buttons !== 0) return;
      const key = ground.getKeyAtDomPos([e.clientX, e.clientY]);
      if (key !== hoverSq) {
        hoverSq = key || null;
        if (!pinnedSq) {
          updateSquareInfoReadout(hoverSq);
          updateBoardShapes();
        }
      }
    });
    boardEl.addEventListener('mouseleave', () => {
      if (hoverSq) {
        hoverSq = null;
        if (!pinnedSq) {
          updateSquareInfoReadout(null);
          updateBoardShapes();
        }
      }
    });
    boardEl.addEventListener('click', (e) => {
      if (!ground) return;
      const key = ground.getKeyAtDomPos([e.clientX, e.clientY]);
      if (!key) return;
      pinnedSq = pinnedSq === key ? null : key;
      updateSquareInfoReadout(pinnedSq || hoverSq);
      updateBoardShapes();
    });
  }

  return ground;
}

function handleUserBoardMove(orig, dest) {
  stopAnalyzerPlayback();
  const an = state.analyzer;
  const currentPos = getCurrentPosition();
  if (!currentPos) return;

  // If we're on main line and user plays the exact next move of the game, just advance ply!
  if (!an.exploreFen && an.analysis && an.ply < an.analysis.totalPlies) {
    const nextPos = an.analysis.positions[an.ply + 1];
    if (nextPos && nextPos.from === orig && nextPos.to === dest) {
      an.ply += 1;
      syncAfterPlyChange();
      return;
    }
  }

  const moved = tryMoveOnFen(currentPos.fen, orig, dest, 'q');
  if (!moved) {
    renderAnalyzerBoard();
    return;
  }

  // User dragged their own move — switch to free variation from current point
  exploreLineSteps = [];
  exploreLineCursor = 0;
  an.exploreFen = moved.fen;
  an.exploreMoves.push({ san: moved.san, from: moved.from, to: moved.to, fen: moved.fen });
  pinnedSq = null;
  renderExploreBanner();
  renderAnalyzerBoard();
  triggerEngineForPosition();
}

export function clearExploreMode() {
  const an = state.analyzer;
  cancelCoachPlaybackTimers();
  const hadExplore = Boolean(an.exploreFen) || exploreLineSteps.length > 0;
  exploreLineSteps = [];
  exploreLineCursor = 0;
  an.exploreFen = null;
  an.exploreMoves = [];
  if (!hadExplore) return;
  pinnedSq = null;
  renderExploreBanner();
  renderAnalyzerBoard();
  triggerEngineForPosition();
}

function setExploreLineCursor(nextCursor) {
  const an = state.analyzer;
  if (!exploreLineSteps.length) return;
  const clamped = Math.max(0, Math.min(exploreLineSteps.length, nextCursor));
  exploreLineCursor = clamped;
  an.exploreMoves = exploreLineSteps.slice(0, clamped);
  an.exploreFen = clamped > 0 ? exploreLineSteps[clamped - 1].fen : null;
  pinnedSq = null;
  renderExploreBanner();
  renderAnalyzerBoard();
  triggerEngineForPosition();
}

export function stepExploreLine(delta) {
  if (exploreLineSteps.length > 0) {
    setExploreLineCursor(exploreLineCursor + delta);
    return true;
  }
  if (delta < 0 && state.analyzer.exploreMoves.length > 0) {
    undoExploreMove();
    return true;
  }
  return false;
}

export function undoExploreMove() {
  if (exploreLineSteps.length > 0) {
    setExploreLineCursor(exploreLineCursor - 1);
    return;
  }
  const an = state.analyzer;
  if (!an.exploreMoves.length) {
    clearExploreMode();
    return;
  }
  an.exploreMoves.pop();
  if (an.exploreMoves.length === 0) {
    an.exploreFen = null;
  } else {
    an.exploreFen = an.exploreMoves[an.exploreMoves.length - 1].fen;
  }
  pinnedSq = null;
  renderExploreBanner();
  renderAnalyzerBoard();
  triggerEngineForPosition();
}

function renderExploreBanner() {
  const banner = document.getElementById('an-explore-banner');
  const textEl = document.getElementById('an-explore-moves');
  const prevBtn = document.getElementById('an-explore-prev-btn');
  const nextBtn = document.getElementById('an-explore-next-btn');
  const an = state.analyzer;
  if (!banner) return;

  const hasPlanned = exploreLineSteps.length > 0;
  const hasFree = Boolean(an.exploreFen && an.exploreMoves.length > 0);
  if (!hasPlanned && !hasFree) {
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');

  if (hasPlanned) {
    if (prevBtn) {
      prevBtn.disabled = exploreLineCursor <= 0;
      prevBtn.classList.toggle('opacity-40', exploreLineCursor <= 0);
    }
    if (nextBtn) {
      nextBtn.classList.remove('hidden');
      nextBtn.disabled = exploreLineCursor >= exploreLineSteps.length;
      nextBtn.classList.toggle('opacity-40', exploreLineCursor >= exploreLineSteps.length);
    }
    if (textEl) {
      textEl.innerHTML = exploreLineSteps
        .map((m, idx) => {
          const isCurrent = idx + 1 === exploreLineCursor;
          const isPlayed = idx + 1 < exploreLineCursor;
          const cls = isCurrent
            ? 'bg-amber-500 text-slate-950 font-bold'
            : isPlayed
              ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
              : 'bg-slate-900/70 text-slate-400 hover:text-amber-200 hover:bg-slate-800';
          return `<button type="button" data-explore-step="${idx + 1}" class="px-1.5 py-0.5 rounded text-[11px] transition cursor-pointer ${cls}">${escapeHtml(m.san)}</button>`;
        })
        .join('');
      textEl.querySelectorAll('[data-explore-step]').forEach((btn) => {
        btn.addEventListener('click', () => {
          setExploreLineCursor(Number(btn.getAttribute('data-explore-step')));
        });
      });
    }
  } else {
    if (prevBtn) {
      prevBtn.disabled = false;
      prevBtn.classList.remove('opacity-40');
    }
    if (nextBtn) nextBtn.classList.add('hidden');
    if (textEl) {
      textEl.textContent = an.exploreMoves.map((m) => m.san).join(' ');
    }
  }
}

function getActiveControlMode() {
  const m = state.analyzer.controlMode;
  return m === 'net' || m === 'raw' ? m : 'tactical';
}

function getActiveScopeKey() {
  return state.analyzer.scope === 'nonOwn' ? 'nonOwn' : 'all';
}

function buildCustomHighlightMap(pos) {
  const map = new Map();
  const an = state.analyzer;
  const overlay = an.overlay;
  if (overlay === 'off') return map;

  const mode = getActiveControlMode();
  const scopeKey = getActiveScopeKey();

  for (const [sq, entry] of Object.entries(pos.attacks.bySquare)) {
    const res = entry.control?.[mode]?.[scopeKey];
    if (!res || !res.owner) continue;
    const lvl = Math.max(1, Math.min(3, res.level || 1));

    if (overlay === 'both') {
      map.set(sq, `an-sq-${res.owner}-${lvl}`);
    } else if (overlay === 'white' && res.owner === 'w') {
      map.set(sq, `an-sq-w-${lvl}`);
    } else if (overlay === 'black' && res.owner === 'b') {
      map.set(sq, `an-sq-b-${lvl}`);
    } else if (overlay === 'contested' && res.owner === 'c') {
      map.set(sq, `an-sq-c-${lvl}`);
    }
  }
  return map;
}

function updateBoardShapes() {
  if (!ground) return;
  const an = state.analyzer;
  const pos = getCurrentPosition();
  if (!pos) return;

  const shapes = [];

  // 1. Stockfish best-move arrow (pale green)
  if (an.engineEnabled && an.lastEval && an.lastEval.fen === pos.fen && an.lastEval.bestMoveUci) {
    const uci = an.lastEval.bestMoveUci;
    if (uci.length >= 4) {
      shapes.push({
        orig: uci.slice(0, 2),
        dest: uci.slice(2, 4),
        brush: 'green'
      });
    }
  }

  // 2. Inspected square attacker arrows (blue for White, red for Black)
  const targetSq = pinnedSq || hoverSq;
  if (an.showAttackArrows && targetSq && pos.attacks.bySquare[targetSq]) {
    const info = pos.attacks.bySquare[targetSq];
    const excludeOwn = an.scope === 'nonOwn';
    const occ = info.occ;
    const wList = !excludeOwn || !occ || occ.color !== 'w' ? info.w : [];
    const bList = !excludeOwn || !occ || occ.color !== 'b' ? info.b : [];

    if (pinnedSq) {
      shapes.push({ orig: targetSq, brush: 'yellow' });
    }
    wList.forEach((a) => {
      shapes.push({ orig: a.sq, dest: targetSq, brush: 'blue' });
    });
    bList.forEach((a) => {
      shapes.push({ orig: a.sq, dest: targetSq, brush: 'red' });
    });
  }

  ground.setAutoShapes(shapes);
}

function updateSquareInfoReadout(sq) {
  const infoEl = document.getElementById('analyzer-square-info');
  if (!infoEl) return;
  const pos = getCurrentPosition();
  if (!pos || !sq || !pos.attacks.bySquare[sq]) {
    infoEl.innerHTML = `<span class="text-slate-400">Hover or click any square to inspect control &amp; attacker arrows · Drag pieces to explore variations</span>`;
    return;
  }
  const entry = pos.attacks.bySquare[sq];
  const mode = getActiveControlMode();
  const scopeKey = getActiveScopeKey();
  const ctrl = entry.control?.[mode]?.[scopeKey];

  let verdictBadge = `<span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] mr-2">Uncontrolled</span>`;
  if (ctrl && ctrl.owner === 'w') {
    const why = ctrl.reason ? ` · ${ctrl.reason}` : '';
    verdictBadge = `<span class="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[10px] font-semibold mr-2">White controls${escapeHtml(why)}</span>`;
  } else if (ctrl && ctrl.owner === 'b') {
    const why = ctrl.reason ? ` · ${ctrl.reason}` : '';
    verdictBadge = `<span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-semibold mr-2">Black controls${escapeHtml(why)}</span>`;
  } else if (ctrl && ctrl.owner === 'c') {
    const why = ctrl.reason ? ` · ${ctrl.reason}` : '';
    verdictBadge = `<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-semibold mr-2">Contested${escapeHtml(why)}</span>`;
  }

  const wTxt = entry.w.length ? `White (${entry.w.length}): ${entry.w.map((a) => a.label).join(', ')}` : 'White: none';
  const bTxt = entry.b.length ? `Black (${entry.b.length}): ${entry.b.map((a) => a.label).join(', ')}` : 'Black: none';
  const pinBadge = pinnedSq === sq ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">Pinned</span>` : '';
  infoEl.innerHTML = `<span class="font-bold text-white font-mono mr-1.5">${escapeHtml(sq)}</span>${verdictBadge}<span class="text-sky-300">${escapeHtml(wTxt)}</span> <span class="text-slate-600 mx-1">·</span> <span class="text-rose-300">${escapeHtml(bTxt)}</span>${pinBadge}`;
}

function renderPlayerBars(pos) {
  const an = state.analyzer;
  const players = an.analysis?.meta?.players || { white: 'White', black: 'Black', whiteElo: '', blackElo: '' };
  const zen = state.settings.zenMode;
  const mat = pos.material || { capturedByWhite: [], capturedByBlack: [], materialDiff: 0 };

  const buildBar = (color) => {
    const isWhite = color === 'white';
    const name = isWhite ? players.white : players.black;
    const elo = zen ? '' : isWhite ? players.whiteElo : players.blackElo;
    const captured = isWhite ? mat.capturedByWhite : mat.capturedByBlack;
    const capturedGlyphColor = isWhite ? 'b' : 'w';
    const adv = isWhite ? mat.materialDiff : -mat.materialDiff;
    const isToMove = (isWhite && pos.turn === 'w') || (!isWhite && pos.turn === 'b');

    const capturedHtml = captured
      .map((pt) => `<span class="an-cap-piece">${CAPTURED_GLYPHS[capturedGlyphColor][pt] || ''}</span>`)
      .join('');
    const advBadge = adv > 0 ? `<span class="text-[11px] font-semibold text-emerald-400 ml-1">+${adv}</span>` : '';

    return `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-board-950/80 border ${isToMove ? 'border-emerald-500/40' : 'border-slate-800/80'}">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-3 h-3 rounded-sm shrink-0 ${isWhite ? 'bg-slate-100 border border-slate-400' : 'bg-slate-900 border border-slate-500'}"></span>
          <span class="text-xs font-semibold text-slate-100 truncate">${escapeHtml(name)}</span>
          ${elo ? `<span class="text-[11px] text-slate-400 font-mono">(${escapeHtml(elo)})</span>` : ''}
          ${isToMove ? `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title="To move"></span>` : ''}
        </div>
        <div class="flex items-center gap-0.5 text-xs text-slate-300 shrink-0 leading-none">
          ${capturedHtml}${advBadge}
        </div>
      </div>
    `;
  };

  const topColor = an.flipped ? 'white' : 'black';
  const bottomColor = an.flipped ? 'black' : 'white';
  const topEl = document.getElementById('an-player-top');
  const botEl = document.getElementById('an-player-bottom');
  if (topEl) topEl.innerHTML = buildBar(topColor);
  if (botEl) botEl.innerHTML = buildBar(bottomColor);
}

function applyBoardThemeClass() {
  const wrap = document.getElementById('analyzer-board-shell');
  if (!wrap) return;
  const theme = state.analyzer.boardTheme || 'slate';
  wrap.classList.remove('theme-slate', 'theme-brown', 'theme-green');
  wrap.classList.add(`theme-${theme}`);
}

export function renderAnalyzerBoard() {
  const an = state.analyzer;
  if (!an.analysis) return;

  const pos = getCurrentPosition();
  if (!pos) return;

  applyBoardThemeClass();
  const cg = ensureChessground();
  if (!cg) return;

  const mode = getActiveControlMode();
  const scopeKey = getActiveScopeKey();
  const stats = pos.attacks.summaries?.[mode]?.[scopeKey] || (scopeKey === 'nonOwn' ? pos.attacks.nonOwn : pos.attacks.all);

  // Update Square Control KPIs & labels
  const isRaw = mode === 'raw';
  const wLabelEl = document.getElementById('an-kpi-white-label');
  const bLabelEl = document.getElementById('an-kpi-black-label');
  const cSubEl = document.getElementById('an-kpi-contested-sub');
  if (wLabelEl) wLabelEl.textContent = isRaw ? 'White Attacks' : 'White Control';
  if (bLabelEl) bLabelEl.textContent = isRaw ? 'Black Attacks' : 'Black Control';
  if (cSubEl) {
    cSubEl.textContent = mode === 'tactical' ? 'Equal exchange' : mode === 'net' ? 'Tied attackers' : 'Both sides attack';
  }

  document.getElementById('an-kpi-white').textContent = String(stats.wTotal);
  document.getElementById('an-kpi-white-sub').textContent = `${stats.wEnemyHalf} in Black half`;
  document.getElementById('an-kpi-black').textContent = String(stats.bTotal);
  document.getElementById('an-kpi-black-sub').textContent = `${stats.bEnemyHalf} in White half`;
  document.getElementById('an-kpi-contested').textContent = String(stats.contested);

  const netEl = document.getElementById('an-kpi-net');
  if (stats.net > 0) {
    netEl.textContent = `+${stats.net} W`;
    netEl.className = 'text-lg sm:text-xl font-bold text-sky-400';
  } else if (stats.net < 0) {
    netEl.textContent = `+${Math.abs(stats.net)} B`;
    netEl.className = 'text-lg sm:text-xl font-bold text-rose-400';
  } else {
    netEl.textContent = 'Even';
    netEl.className = 'text-lg sm:text-xl font-bold text-slate-200';
  }
  document.getElementById('an-kpi-center').textContent = `Center: ${stats.wCenter} vs ${stats.bCenter}`;
  document.getElementById('an-ply-label').textContent = an.exploreFen
    ? `${pos.moveLabel}`
    : `${pos.moveLabel} (${an.ply}/${an.analysis.totalPlies})`;

  // Configure Chessground state smoothly
  const turnColor = pos.turn === 'w' ? 'white' : 'black';
  const dests = getLegalDests(pos.fen);
  const customHighlights = buildCustomHighlightMap(pos);

  cg.set({
    fen: pos.fen,
    orientation: an.flipped ? 'black' : 'white',
    turnColor,
    check: pos.inCheck,
    lastMove: pos.from && pos.to ? [pos.from, pos.to] : undefined,
    highlight: {
      lastMove: true,
      check: true,
      custom: customHighlights
    },
    movable: {
      free: false,
      color: turnColor,
      dests,
      showDests: true
    }
  });

  renderPlayerBars(pos);
  updateSquareInfoReadout(pinnedSq || hoverSq);
  updateBoardShapes();
}

function updateEngineStatusUI(kind, text) {
  const badge = document.getElementById('an-engine-status');
  if (!badge) return;
  const styles = {
    loading: 'text-amber-300',
    thinking: 'text-sky-300 animate-pulse-soft',
    ready: 'text-emerald-400',
    off: 'text-slate-500',
    error: 'text-rose-400'
  };
  badge.className = `text-[11px] font-medium ${styles[kind] || 'text-slate-400'}`;
  badge.textContent = text;
}

function renderEvalBar(evalData) {
  const barWhite = document.getElementById('an-eval-white');
  const labelTop = document.getElementById('an-eval-label-top');
  const labelBot = document.getElementById('an-eval-label-bottom');
  const barWrap = document.getElementById('an-eval-bar');
  if (!barWhite || !barWrap) return;

  const an = state.analyzer;
  barWrap.classList.toggle('flex-col', an.flipped);
  barWrap.classList.toggle('flex-col-reverse', !an.flipped);

  if (!an.engineEnabled || !evalData) {
    barWhite.style.height = '50%';
    if (labelTop) labelTop.textContent = '';
    if (labelBot) labelBot.textContent = an.engineEnabled ? '…' : 'OFF';
    return;
  }

  const whitePct = evalToWhitePercent(evalData.scoreCp, evalData.mate);
  barWhite.style.height = `${whitePct.toFixed(1)}%`;

  const scoreStr = formatEvalScore(evalData.scoreCp, evalData.mate);
  const whiteAhead = (evalData.mate !== null ? evalData.mate > 0 : (evalData.scoreCp ?? 0) >= 0);

  // Place score label on the winning side's end of the bar
  const whiteOnBottom = !an.flipped;
  const showOnBottom = (whiteAhead && whiteOnBottom) || (!whiteAhead && !whiteOnBottom);
  if (labelBot) labelBot.textContent = showOnBottom ? scoreStr : '';
  if (labelTop) labelTop.textContent = showOnBottom ? '' : scoreStr;
}

function renderEngineLines(evalData) {
  const container = document.getElementById('an-engine-lines');
  const depthEl = document.getElementById('an-engine-depth');
  if (!container) return;

  const an = state.analyzer;
  if (!an.engineEnabled) {
    if (depthEl) depthEl.textContent = '';
    container.innerHTML = `<div class="text-xs text-slate-500 py-2">Stockfish engine paused — toggle on to evaluate positions &amp; best moves.</div>`;
    return;
  }

  const pos = getCurrentPosition();
  if (pos && (pos.isCheckmate || pos.isDraw)) {
    const endTxt = pos.isCheckmate ? 'Checkmate' : 'Draw';
    if (depthEl) depthEl.textContent = endTxt;
    container.innerHTML = `<div class="text-xs text-slate-300 py-1.5 font-medium">${endTxt} on the board.</div>`;
    return;
  }

  if (!evalData || !evalData.lines || evalData.lines.length === 0) {
    if (depthEl) depthEl.textContent = '';
    container.innerHTML = `<div class="text-xs text-slate-500 py-2">Calculating top lines…</div>`;
    return;
  }

  if (depthEl) depthEl.textContent = `depth ${evalData.depth}`;

  container.innerHTML = evalData.lines
    .map((ln, idx) => {
      const scoreStr = formatEvalScore(ln.scoreCp, ln.mate);
      const isPos = ln.mate !== null ? ln.mate > 0 : (ln.scoreCp ?? 0) >= 0;
      const badgeCls = isPos
        ? 'bg-slate-100 text-slate-950'
        : 'bg-slate-800 text-slate-100 border border-slate-700';
      const sanLine = uciPvToSan(evalData.fen, ln.pv, 7);
      const firstUci = ln.bestMoveUci || '';

      return `
        <button type="button" data-engine-move="${escapeHtml(firstUci)}" class="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-800/70 transition cursor-pointer group ${idx === 0 ? 'bg-slate-800/35' : ''}" title="Click to play this move on the board">
          <span class="px-1.5 py-0.5 rounded text-[11px] font-bold font-mono shrink-0 min-w-[46px] text-center ${badgeCls}">${escapeHtml(scoreStr)}</span>
          <span class="text-xs font-mono text-slate-300 group-hover:text-white truncate">${escapeHtml(sanLine)}</span>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('[data-engine-move]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uci = btn.getAttribute('data-engine-move');
      if (!uci || uci.length < 4) return;
      handleUserBoardMove(uci.slice(0, 2), uci.slice(2, 4));
    });
  });
}

export function triggerEngineForPosition() {
  const an = state.analyzer;
  const pos = getCurrentPosition();
  if (!an.engineEnabled || state.settings.activeTab !== 'analyzer' || !pos) {
    if (engine) engine.stop();
    if (!an.engineEnabled) {
      updateEngineStatusUI('off', 'Off');
      renderEvalBar(null);
      renderEngineLines(null);
      updateBoardShapes();
    }
    return;
  }

  if (pos.isCheckmate) {
    if (engine) engine.stop();
    const mateVal = pos.turn === 'w' ? -1 : 1; // side to move is checkmated
    const terminal = { fen: pos.fen, depth: 0, scoreType: 'mate', scoreCp: null, mate: mateVal, bestMoveUci: null, lines: [] };
    an.lastEval = terminal;
    updateEngineStatusUI('ready', 'Checkmate');
    renderEvalBar(terminal);
    renderEngineLines(terminal);
    updateBoardShapes();
    return;
  }

  if (pos.isDraw) {
    if (engine) engine.stop();
    const terminal = { fen: pos.fen, depth: 0, scoreType: 'cp', scoreCp: 0, mate: null, bestMoveUci: null, lines: [] };
    an.lastEval = terminal;
    updateEngineStatusUI('ready', 'Draw');
    renderEvalBar(terminal);
    renderEngineLines(terminal);
    updateBoardShapes();
    return;
  }

  an.lastEval = null;
  updateBoardShapes();
  getEngine().evaluate(pos.fen, 15);
}

export function renderAnalyzerChart(forceRebuild = false) {
  const canvas = document.getElementById('analyzer-chart');
  const an = state.analyzer;
  if (!canvas || !an.analysis || typeof Chart === 'undefined') return;

  const positions = an.analysis.positions;
  const mode = getActiveControlMode();
  const scopeKey = getActiveScopeKey();
  const metric = an.chartMetric;
  const nextKey = `${an.selectedGameId}::${positions.length}::${mode}::${scopeKey}::${metric}`;
  const getStats = (p) => p.attacks.summaries?.[mode]?.[scopeKey] || p.attacks[scopeKey];

  // Fast path: move the active ply marker in-place with zero flicker!
  if (!forceRebuild && state.charts.analyzer && chartCacheKey === nextKey) {
    const chart = state.charts.analyzer;
    chart.data.datasets.forEach((ds, dsIdx) => {
      ds.pointRadius = positions.map((_, idx) => (idx === an.ply ? 6 : 1.8));
      if (metric === 'net') {
        ds.pointBackgroundColor = positions.map((p, idx) =>
          idx === an.ply ? '#f59e0b' : getStats(p).net >= 0 ? '#38bdf8' : '#f43f5e'
        );
      } else {
        const baseColor = dsIdx === 0 ? '#38bdf8' : '#f43f5e';
        ds.pointBackgroundColor = positions.map((_, idx) => (idx === an.ply ? '#f59e0b' : baseColor));
      }
    });
    chart.update('none');
    return;
  }

  destroyChart('analyzer');
  chartCacheKey = nextKey;
  const labels = positions.map((p) => p.moveLabel);
  const noun = mode === 'raw' ? 'Attacked' : 'Controlled';

  let datasets = [];
  if (metric === 'net') {
    datasets = [
      {
        label: 'Net Control (White − Black)',
        data: positions.map((p) => getStats(p).net),
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.14)',
        fill: true,
        borderWidth: 2,
        pointRadius: positions.map((_, idx) => (idx === an.ply ? 6 : 1.8)),
        pointBackgroundColor: positions.map((p, idx) =>
          idx === an.ply ? '#f59e0b' : getStats(p).net >= 0 ? '#38bdf8' : '#f43f5e'
        ),
        tension: 0.2
      }
    ];
  } else {
    const wKey = metric === 'enemy' ? 'wEnemyHalf' : metric === 'center' ? 'wCenter' : 'wTotal';
    const bKey = metric === 'enemy' ? 'bEnemyHalf' : metric === 'center' ? 'bCenter' : 'bTotal';
    datasets = [
      {
        label: `White ${noun} Squares`,
        data: positions.map((p) => getStats(p)[wKey]),
        borderColor: '#38bdf8',
        backgroundColor: 'rgba(56, 189, 248, 0.12)',
        fill: true,
        borderWidth: 2,
        pointRadius: positions.map((_, idx) => (idx === an.ply ? 6 : 1.8)),
        pointBackgroundColor: positions.map((_, idx) => (idx === an.ply ? '#f59e0b' : '#38bdf8')),
        tension: 0.2
      },
      {
        label: `Black ${noun} Squares`,
        data: positions.map((p) => getStats(p)[bKey]),
        borderColor: '#f43f5e',
        backgroundColor: 'rgba(244, 63, 94, 0.12)',
        fill: true,
        borderWidth: 2,
        pointRadius: positions.map((_, idx) => (idx === an.ply ? 6 : 1.8)),
        pointBackgroundColor: positions.map((_, idx) => (idx === an.ply ? '#f59e0b' : '#f43f5e')),
        tension: 0.2
      }
    ];
  }

  state.charts.analyzer = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        stopAnalyzerPlayback();
        clearExploreModeSilent();
        an.ply = elements[0].index;
        syncAfterPlyChange();
      },
      plugins: {
        legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
        tooltip: { backgroundColor: '#0f172a', borderColor: '#334155', borderWidth: 1 }
      },
      scales: {
        x: { ticks: { color: '#94a3b8', maxTicksLimit: 10, font: { size: 10 } }, grid: { display: false } },
        y: {
          ticks: { color: '#94a3b8', precision: 0 },
          grid: {
            color: (ctx) =>
              metric === 'net' && ctx.tick && ctx.tick.value === 0
                ? 'rgba(226,232,240,0.4)'
                : 'rgba(148,163,184,0.08)'
          }
        }
      }
    }
  });
}

function clearExploreModeSilent() {
  exploreLineSteps = [];
  exploreLineCursor = 0;
  state.analyzer.exploreFen = null;
  state.analyzer.exploreMoves = [];
  pinnedSq = null;
  renderExploreBanner();
}

export function renderAnalyzerMoveList() {
  const el = document.getElementById('analyzer-moves-list');
  const an = state.analyzer;
  if (!el || !an.analysis) return;

  const positions = an.analysis.positions;
  const rows = [];

  for (let i = 1; i < positions.length; i += 2) {
    const wPos = positions[i];
    const bPos = positions[i + 1] || null;
    const moveNum = wPos.moveNumber || Math.ceil(i / 2);

    const wActive = !an.exploreFen && an.ply === wPos.ply;
    const bActive = bPos && !an.exploreFen && an.ply === bPos.ply;

    rows.push(`
      <div class="grid grid-cols-[36px_1fr_1fr] items-center text-xs rounded-md hover:bg-slate-800/30">
        <span class="text-[11px] font-mono text-slate-500 text-right pr-2 select-none">${moveNum}.</span>
        <button type="button" data-an-ply="${wPos.ply}" class="text-left px-2 py-1 rounded font-mono transition cursor-pointer ${wActive ? 'bg-emerald-500/25 text-emerald-200 font-semibold ring-1 ring-emerald-500/40' : 'text-slate-200 hover:bg-slate-800/80'}">${escapeHtml(wPos.san)}</button>
        ${
          bPos
            ? `<button type="button" data-an-ply="${bPos.ply}" class="text-left px-2 py-1 rounded font-mono transition cursor-pointer ${bActive ? 'bg-emerald-500/25 text-emerald-200 font-semibold ring-1 ring-emerald-500/40' : 'text-slate-200 hover:bg-slate-800/80'}">${escapeHtml(bPos.san)}</button>`
            : `<span></span>`
        }
      </div>
    `);
  }

  el.innerHTML =
    rows.length > 0
      ? rows.join('')
      : `<div class="py-4 text-center text-xs text-slate-500">No moves loaded.</div>`;

  el.querySelectorAll('[data-an-ply]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopAnalyzerPlayback();
      clearExploreModeSilent();
      an.ply = Number(btn.getAttribute('data-an-ply')) || 0;
      syncAfterPlyChange();
    });
  });

  // Scroll active move smoothly inside the move-list container only
  const activeBtn = el.querySelector(`[data-an-ply="${an.ply}"]`);
  if (activeBtn) {
    const top = activeBtn.offsetTop - el.offsetTop;
    const targetScroll = top - el.clientHeight / 2 + activeBtn.clientHeight / 2;
    el.scrollTo({ top: Math.max(0, targetScroll), behavior: 'smooth' });
  }
}

function syncAfterPlyChange() {
  pinnedSq = null;
  renderAnalyzerBoard();
  renderAnalyzerChart(false);
  renderAnalyzerMoveList();
  triggerEngineForPosition();
}

export function stepAnalyzerPly(delta) {
  const an = state.analyzer;
  if (!an.analysis) return;
  cancelCoachPlaybackTimers();
  clearExploreModeSilent();
  an.ply = Math.max(0, Math.min(an.analysis.totalPlies, an.ply + delta));
  syncAfterPlyChange();
}

export function jumpToAnalyzerPly(targetPly) {
  const an = state.analyzer;
  if (!an.analysis) return;
  cancelCoachPlaybackTimers();
  stopAnalyzerPlayback();
  clearExploreModeSilent();
  const clamped = Math.max(0, Math.min(an.analysis.totalPlies, Number(targetPly) || 0));
  an.ply = clamped;
  syncAfterPlyChange();
}

/**
 * Jumps to the position right BEFORE `targetPly`, pauses briefly so the user sees
 * the decision position, then animates the move being played (like hitting Next).
 */
export function replayAnalyzerPly(targetPly) {
  const an = state.analyzer;
  if (!an.analysis) return;
  cancelCoachPlaybackTimers();
  stopAnalyzerPlayback();
  clearExploreModeSilent();

  const clamped = Math.max(0, Math.min(an.analysis.totalPlies, Number(targetPly) || 0));
  if (clamped <= 0) {
    an.ply = 0;
    syncAfterPlyChange();
    return;
  }

  an.ply = clamped - 1;
  syncAfterPlyChange();

  replayStepTimer = setTimeout(() => {
    replayStepTimer = null;
    if (!state.analyzer.analysis) return;
    state.analyzer.ply = clamped;
    syncAfterPlyChange();
  }, 480);
}

/**
 * Jumps to `beforePly` (the position before the turning-point move), plays ONLY
 * Stockfish's first recommended move after a short beat, and loads the rest of the
 * line into the interactive Variation banner so the user can step through at their
 * own pace (← / → or clicking any move) and click "Back to Game" to snap back.
 */
export function exploreLineFromPly(beforePly, sanLineText) {
  const an = state.analyzer;
  if (!an.analysis) return;
  cancelCoachPlaybackTimers();
  stopAnalyzerPlayback();
  clearExploreModeSilent();

  const clamped = Math.max(0, Math.min(an.analysis.totalPlies, Number(beforePly) || 0));
  an.ply = clamped;
  syncAfterPlyChange();

  const basePos = an.analysis.positions[clamped];
  if (!basePos) return;
  const steps = applySanLineOnFen(basePos.fen, sanLineText, 6);
  if (steps.length === 0) {
    showToast('Could not replay that variation on this position', 'info');
    return;
  }

  exploreLineSteps = steps;
  exploreLineCursor = 0;
  renderExploreBanner();

  // Pause briefly on the decision position, then animate the 1st recommended move
  replayStepTimer = setTimeout(() => {
    replayStepTimer = null;
    if (exploreLineSteps.length > 0) {
      setExploreLineCursor(1);
    }
  }, 350);
}

export function stopAnalyzerPlayback() {
  cancelCoachPlaybackTimers();
  if (state.analyzer.playTimer) {
    clearInterval(state.analyzer.playTimer);
    state.analyzer.playTimer = null;
  }
  const playBtn = document.getElementById('an-play-btn');
  if (playBtn) playBtn.innerHTML = `<i data-lucide="play" class="w-3.5 h-3.5"></i><span>Play</span>`;
  refreshIcons();
}

export function toggleAnalyzerPlayback() {
  const an = state.analyzer;
  if (!an.analysis) return;
  if (an.playTimer) {
    stopAnalyzerPlayback();
    return;
  }
  clearExploreModeSilent();
  if (an.ply >= an.analysis.totalPlies) an.ply = 0;
  const playBtn = document.getElementById('an-play-btn');
  if (playBtn) playBtn.innerHTML = `<i data-lucide="pause" class="w-3.5 h-3.5"></i><span>Pause</span>`;
  refreshIcons();
  an.playTimer = setInterval(() => {
    if (an.ply >= an.analysis.totalPlies) {
      stopAnalyzerPlayback();
      return;
    }
    stepAnalyzerPly(1);
  }, 850);
}

export function loadPgnIntoAnalyzer(pgnText, title, metaTxt, flipForBlack = false, extraMeta = {}, targetPly = 0) {
  stopAnalyzerPlayback();
  clearExploreModeSilent();
  const analysis = analyzePgn(pgnText, { title, metaTxt, ...extraMeta });
  if (!analysis || analysis.totalPlies === 0) {
    showToast('Could not parse moves from PGN', 'error');
    return;
  }
  state.analyzer.analysis = analysis;
  state.analyzer.ply = Math.max(0, Math.min(analysis.totalPlies, Number(targetPly) || 0));
  state.analyzer.flipped = Boolean(flipForBlack);
  state.analyzer.lastEval = null;
  chartCacheKey = '';
  window.dispatchEvent(new CustomEvent('chesshub:analyzer-game-changed'));
  renderAnalyzerTab();
}

export function openGameInAnalyzer(game, onAfterOpen, targetPly = 0) {
  if (!game || !game.pgn) {
    showToast('Move notation not cached for this game — click Full Resync to backfill', 'info');
    return;
  }
  state.analyzer.selectedGameId = game.id;
  state.settings.activeTab = 'analyzer';
  const title = `${game.username} (${game.color}) vs ${game.oppName} — ${game.openingName}`;
  const meta = `${formatDateTime(game.endTime)} · ${game.timeClass.toUpperCase()} · Result: ${game.result.toUpperCase()} (${game.termination})`;
  const playersMeta =
    game.color === 'white'
      ? { white: game.username, black: game.oppName, whiteElo: game.myRating || '', blackElo: game.oppRating || '' }
      : { white: game.oppName, black: game.username, whiteElo: game.oppRating || '', blackElo: game.myRating || '' };

  const startPly = targetPly > 0 ? Math.max(0, Number(targetPly) - 1) : 0;
  loadPgnIntoAnalyzer(game.pgn, title, meta, game.color === 'black', playersMeta, startPly);
  if (typeof onAfterOpen === 'function') onAfterOpen();
  if (targetPly > 0) {
    replayAnalyzerPly(targetPly);
  }
}

export function populateAnalyzerGameSelect() {
  const sel = document.getElementById('analyzer-game-select');
  if (!sel) return;
  const syncedWithPgn = getFilteredGames()
    .filter((g) => g.pgn && g.pgn.trim().length > 4)
    .slice(0, 60);
  const options = [];
  if (syncedWithPgn.length > 0) {
    options.push(`<optgroup label="Your Games (${syncedWithPgn.length})" class="bg-slate-900">`);
    syncedWithPgn.forEach((g) => {
      const lbl = `${formatDateShort(g.endTime)} · vs ${g.oppName} (${g.result[0].toUpperCase()}) — ${g.openingName.slice(0, 26)}`;
      options.push(`<option value="${escapeHtml(g.id)}" class="bg-slate-900">${escapeHtml(lbl)}</option>`);
    });
    options.push('</optgroup>');
  }
  options.push('<optgroup label="Sample Games" class="bg-slate-900">');
  SAMPLE_PGNS.forEach((s) => {
    options.push(`<option value="${escapeHtml(s.id)}" class="bg-slate-900">${escapeHtml(s.title)}</option>`);
  });
  options.push('</optgroup>');
  sel.innerHTML = options.join('');
  if (state.analyzer.selectedGameId) {
    sel.value = state.analyzer.selectedGameId;
  }
}

export function renderAnalyzerTab() {
  populateAnalyzerGameSelect();
  if (!state.analyzer.analysis) {
    const sample = SAMPLE_PGNS[0];
    state.analyzer.analysis = analyzePgn(sample.pgn, {
      title: sample.title,
      metaTxt: 'Built-in sample game · Select any of your synced games above or paste a PGN'
    });
    state.analyzer.ply = 0;
  }

  const meta = state.analyzer.analysis.meta || {};
  document.getElementById('analyzer-game-title').textContent = meta.title || 'Game Analyzer';
  document.getElementById('analyzer-game-meta').textContent = meta.metaTxt || '';

  document.querySelectorAll('.an-overlay-btn').forEach((b) => {
    const active = b.getAttribute('data-overlay') === state.analyzer.overlay;
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });
  document.querySelectorAll('.an-metric-btn').forEach((b) => {
    const active = b.getAttribute('data-an-metric') === state.analyzer.chartMetric;
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });

  const themeSel = document.getElementById('analyzer-theme-select');
  if (themeSel) themeSel.value = state.analyzer.boardTheme || 'slate';

  const modeSel = document.getElementById('analyzer-control-mode-select');
  if (modeSel) modeSel.value = getActiveControlMode();

  const arrowsBtn = document.getElementById('analyzer-arrows-btn');
  if (arrowsBtn) {
    arrowsBtn.classList.toggle('border-emerald-500/40', state.analyzer.showAttackArrows);
    arrowsBtn.classList.toggle('bg-emerald-500/15', state.analyzer.showAttackArrows);
    arrowsBtn.classList.toggle('text-emerald-300', state.analyzer.showAttackArrows);
    arrowsBtn.classList.toggle('border-slate-800', !state.analyzer.showAttackArrows);
    arrowsBtn.classList.toggle('text-slate-400', !state.analyzer.showAttackArrows);
  }

  const engineBtn = document.getElementById('analyzer-engine-btn');
  if (engineBtn) {
    engineBtn.classList.toggle('border-emerald-500/40', state.analyzer.engineEnabled);
    engineBtn.classList.toggle('bg-emerald-500/15', state.analyzer.engineEnabled);
    engineBtn.classList.toggle('text-emerald-300', state.analyzer.engineEnabled);
    engineBtn.classList.toggle('border-slate-700', !state.analyzer.engineEnabled);
    engineBtn.classList.toggle('text-slate-400', !state.analyzer.engineEnabled);
  }

  renderExploreBanner();
  renderAnalyzerBoard();
  renderEvalBar(state.analyzer.lastEval);
  renderEngineLines(state.analyzer.lastEval);
  renderAnalyzerChart(false);
  renderAnalyzerMoveList();
  triggerEngineForPosition();
  refreshIcons();
}

export function bindAnalyzerEvents(onRenderAll) {
  document.getElementById('an-first-btn')?.addEventListener('click', () => {
    stopAnalyzerPlayback();
    stepAnalyzerPly(-9999);
  });
  document.getElementById('an-prev-btn')?.addEventListener('click', () => {
    stopAnalyzerPlayback();
    if (stepExploreLine(-1)) return;
    stepAnalyzerPly(-1);
  });
  document.getElementById('an-next-btn')?.addEventListener('click', () => {
    stopAnalyzerPlayback();
    if (stepExploreLine(1)) return;
    stepAnalyzerPly(1);
  });
  document.getElementById('an-last-btn')?.addEventListener('click', () => {
    stopAnalyzerPlayback();
    stepAnalyzerPly(9999);
  });
  document.getElementById('an-play-btn')?.addEventListener('click', toggleAnalyzerPlayback);

  document.getElementById('an-flip-btn')?.addEventListener('click', () => {
    state.analyzer.flipped = !state.analyzer.flipped;
    renderAnalyzerBoard();
    renderEvalBar(state.analyzer.lastEval);
  });

  document.getElementById('an-explore-prev-btn')?.addEventListener('click', () => stepExploreLine(-1));
  document.getElementById('an-explore-next-btn')?.addEventListener('click', () => stepExploreLine(1));
  document.getElementById('an-explore-reset-btn')?.addEventListener('click', clearExploreMode);

  document.querySelectorAll('.an-overlay-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analyzer.overlay = btn.getAttribute('data-overlay');
      savePreferences();
      renderAnalyzerTab();
    });
  });

  document.getElementById('analyzer-control-mode-select')?.addEventListener('change', (e) => {
    state.analyzer.controlMode = e.target.value;
    savePreferences();
    renderAnalyzerBoard();
    renderAnalyzerChart(true);
  });

  document.getElementById('analyzer-scope-select')?.addEventListener('change', (e) => {
    state.analyzer.scope = e.target.value;
    renderAnalyzerBoard();
    renderAnalyzerChart(true);
  });

  document.getElementById('analyzer-theme-select')?.addEventListener('change', (e) => {
    state.analyzer.boardTheme = e.target.value;
    savePreferences();
    applyBoardThemeClass();
  });

  document.getElementById('analyzer-arrows-btn')?.addEventListener('click', () => {
    state.analyzer.showAttackArrows = !state.analyzer.showAttackArrows;
    renderAnalyzerTab();
  });

  document.getElementById('analyzer-engine-btn')?.addEventListener('click', () => {
    state.analyzer.engineEnabled = !state.analyzer.engineEnabled;
    renderAnalyzerTab();
  });

  document.querySelectorAll('.an-metric-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analyzer.chartMetric = btn.getAttribute('data-an-metric');
      renderAnalyzerTab();
    });
  });

  document.getElementById('analyzer-game-select')?.addEventListener('change', (e) => {
    const val = e.target.value;
    state.analyzer.selectedGameId = val;
    const sample = SAMPLE_PGNS.find((s) => s.id === val);
    if (sample) {
      loadPgnIntoAnalyzer(sample.pgn, sample.title, 'Built-in sample game', false);
      return;
    }
    const game = getActiveSourceGames().find((g) => g.id === val);
    if (game) openGameInAnalyzer(game, onRenderAll);
  });

  const pgnPanel = document.getElementById('analyzer-pgn-panel');
  document.getElementById('analyzer-toggle-pgn-btn')?.addEventListener('click', () => {
    pgnPanel.classList.toggle('hidden');
  });
  document.getElementById('analyzer-cancel-pgn-btn')?.addEventListener('click', () => {
    pgnPanel.classList.add('hidden');
  });
  document.getElementById('analyzer-load-pgn-btn')?.addEventListener('click', () => {
    const txt = document.getElementById('analyzer-pgn-input').value.trim();
    if (!txt) return;
    state.analyzer.selectedGameId = 'custom_pgn';
    loadPgnIntoAnalyzer(txt, 'Custom PGN Analysis', 'Loaded from pasted PGN', false);
    pgnPanel.classList.add('hidden');
    showToast('PGN loaded into analyzer', 'success');
  });

  document.getElementById('an-copy-fen-btn')?.addEventListener('click', async () => {
    const pos = getCurrentPosition();
    if (!pos) return;
    try {
      await navigator.clipboard.writeText(pos.fen);
      showToast('FEN copied to clipboard', 'success');
    } catch (err) {
      showToast(pos.fen, 'info');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (state.settings.activeTab !== 'analyzer' || state.drilldown.open) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      stopAnalyzerPlayback();
      if (stepExploreLine(1)) return;
      stepAnalyzerPly(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stopAnalyzerPlayback();
      if (stepExploreLine(-1)) return;
      stepAnalyzerPly(-1);
    } else if (e.key === 'ArrowUp' || e.key === 'Home') {
      e.preventDefault();
      stopAnalyzerPlayback();
      stepAnalyzerPly(-9999);
    } else if (e.key === 'ArrowDown' || e.key === 'End') {
      e.preventDefault();
      stopAnalyzerPlayback();
      stepAnalyzerPly(9999);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      state.analyzer.flipped = !state.analyzer.flipped;
      renderAnalyzerBoard();
      renderEvalBar(state.analyzer.lastEval);
    } else if (e.key === ' ') {
      e.preventDefault();
      toggleAnalyzerPlayback();
    }
  });
}

export function pauseAnalyzerBackgroundWork() {
  stopAnalyzerPlayback();
  if (engine) engine.stop();
}
