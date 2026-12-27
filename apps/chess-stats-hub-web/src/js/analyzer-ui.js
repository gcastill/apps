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
import {
  StockfishEngine,
  formatEvalScore,
  evalToWhitePercent,
  scanGameWithStockfish
} from './engine.js';
import { detectBookPlyDepthAsync } from './opening-book.js';
import { getCloudSession, requestBackendGameAnalysis } from './cloud.js';
import { getCachedWebAnalysis, saveCachedWebAnalysis } from './analysis-cache.js';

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
let exploreLineSteps = []; // full variation steps (user-played or Stockfish line)
let exploreLineCursor = 0; // number of variation moves currently applied (0..exploreLineSteps.length)
let exploreBaselineEval = null; // game position eval captured right before branching into a What-If move
let reviewBusy = false;

const GRADE_META = {
  book: { symbol: '📖', label: 'Book', badgeCls: 'text-amber-300/85', pillCls: 'bg-amber-500/10 text-amber-300 border-amber-500/25' },
  best: { symbol: '★', label: 'Best', badgeCls: 'text-emerald-400', pillCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  good: { symbol: '✓', label: 'Good', badgeCls: 'text-slate-400', pillCls: 'bg-slate-700/40 text-slate-300 border-slate-700' },
  inaccuracy: { symbol: '?!', label: 'Inaccuracy', badgeCls: 'text-sky-400 font-bold', pillCls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' },
  mistake: { symbol: '?', label: 'Mistake', badgeCls: 'text-amber-400 font-bold', pillCls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  miss: { symbol: '✕', label: 'Miss', badgeCls: 'text-violet-400 font-bold', pillCls: 'bg-violet-500/15 text-violet-300 border-violet-500/35' },
  blunder: { symbol: '??', label: 'Blunder', badgeCls: 'text-rose-400 font-bold', pillCls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' }
};

export function classifyMoveFromEval({ side, cpBeforeWhite, cpAfterWhite, mateBefore, mateAfter, playedWasBest, isBook = false }) {
  const sign = side === 'white' ? 1 : -1;
  const beforeMover =
    mateBefore !== null && mateBefore !== undefined
      ? mateBefore * sign > 0 ? 1200 : -1200
      : Math.max(-1000, Math.min(1000, (cpBeforeWhite ?? 0) * sign));
  const afterMover =
    mateAfter !== null && mateAfter !== undefined
      ? mateAfter * sign > 0 ? 1200 : -1200
      : Math.max(-1000, Math.min(1000, (cpAfterWhite ?? 0) * sign));
  const cpLoss = Math.max(0, Math.round(beforeMover - afterMover));

  if (isBook && cpLoss <= 90) return { grade: 'book', cpLoss, ...GRADE_META.book };
  if (playedWasBest || cpLoss <= 15) return { grade: 'best', cpLoss, ...GRADE_META.best };
  if (cpLoss <= 55) return { grade: 'good', cpLoss, ...GRADE_META.good };
  // Missed a clear winning blow/mate without dropping into a losing position
  if (beforeMover >= 250 && cpLoss >= 150 && afterMover >= -50) {
    return { grade: 'miss', cpLoss, ...GRADE_META.miss };
  }
  if (cpLoss > 220 || (mateAfter !== null && mateAfter !== undefined && mateAfter * sign < 0 && !(mateBefore !== null && mateBefore !== undefined && mateBefore * sign < 0))) {
    return { grade: 'blunder', cpLoss, ...GRADE_META.blunder };
  }
  if (cpLoss > 115) return { grade: 'mistake', cpLoss, ...GRADE_META.mistake };
  return { grade: 'inaccuracy', cpLoss, ...GRADE_META.inaccuracy };
}

export function applyGameReviewDiagnostics(diagnostics) {
  if (!Array.isArray(diagnostics)) return;
  const map = {};
  for (const d of diagnostics) {
    if (!d || typeof d.ply !== 'number') continue;
    map[d.ply] = {
      ply: d.ply,
      moveLabel: d.moveLabel || '',
      grade: d.grade,
      symbol: d.symbol,
      label: d.label,
      badgeCls: d.badgeCls,
      pillCls: d.pillCls,
      cpLoss: d.cpLoss ?? 0,
      evalBeforeWhite: d.evalBeforeWhite || '',
      evalAfterWhite: d.evalAfterWhite || '',
      bestMoveSan: d.bestMoveSan || null,
      bestLineSan: d.bestLineSan || ''
    };
  }
  state.analyzer.reviewByPly = map;
  renderReviewSummary();
  renderBestLineBar();
  renderBoardCoachStrip();
  renderAnalyzerMoveList();
}

export function applyBackendGameAnalysis(analysis) {
  if (!analysis || !analysis.grades) return;
  const positions = state.analyzer.analysis?.positions || [];
  const diagnostics = [];
  for (const [plyStr, g] of Object.entries(analysis.grades)) {
    const ply = Number(plyStr);
    if (!Number.isFinite(ply) || !g) continue;
    const pos = positions[ply];
    const side = ply % 2 === 1 ? 'white' : 'black';
    const meta = GRADE_META[g.grade] || GRADE_META.good;
    diagnostics.push({
      ply,
      moveLabel:
        pos?.moveLabel ||
        `${Math.floor((ply - 1) / 2) + 1}${side === 'white' ? '.' : '...'} ${pos?.san || ''}`,
      grade: g.grade,
      symbol: g.symbol ?? meta.symbol,
      label: g.label ?? meta.label,
      badgeCls: meta.badgeCls,
      pillCls: meta.pillCls,
      cpLoss: g.cpLoss ?? 0,
      evalBeforeWhite: g.evalBefore || '',
      evalAfterWhite: g.evalAfter || '',
      bestMoveSan: g.bestMoveSan || null,
      bestLineSan: g.bestLineSan || ''
    });
  }
  applyGameReviewDiagnostics(diagnostics);
  if (analysis.coaching?.keyMoments) {
    setAnalyzerCoachMoments(analysis.coaching.keyMoments);
  }
}

export function setAnalyzerCoachMoments(moments) {
  state.analyzer.coachMoments = Array.isArray(moments)
    ? [...moments].sort((a, b) => (Number(a?.ply) || 0) - (Number(b?.ply) || 0))
    : [];
  renderBoardCoachStrip();
  renderAnalyzerMoveList();
}

function renderBoardCoachStrip() {
  const el = document.getElementById('an-board-coach-strip');
  if (!el) return;
  const an = state.analyzer;
  const moments = Array.isArray(an.coachMoments) ? an.coachMoments : [];
  const rev = !an.exploreFen ? an.reviewByPly?.[an.ply] : null;

  // Match exact ply, OR if user clicked "Explore this line" from beforePly = m.ply - 1
  const exactIdx = moments.findIndex((m) => Number(m.ply) === an.ply);
  const exploreIdx =
    exactIdx === -1 && an.exploreFen
      ? moments.findIndex((m) => Number(m.ply) - 1 === an.ply)
      : -1;
  const activeIdx = exactIdx !== -1 ? exactIdx : exploreIdx;

  const tagStyle = {
    blunder: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    mistake: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    inaccuracy: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    turning_point: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
    brilliant: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
  };

  if (activeIdx !== -1) {
    const m = moments[activeIdx];
    const ply = Number(m.ply) || 0;
    const lineSan = typeof m.betterLineSan === 'string' ? m.betterLineSan.trim() : '';
    const hasPrev = activeIdx > 0;
    const hasNext = activeIdx < moments.length - 1;

    el.className = 'rounded-xl border border-emerald-500/35 bg-board-950/90 p-3 space-y-1.5';
    el.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="px-1.5 py-0.5 rounded font-mono text-[11px] font-bold bg-emerald-500/15 text-emerald-300 shrink-0">${escapeHtml(m.moveLabel)}</span>
          <span class="px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase shrink-0 ${tagStyle[m.tag] || tagStyle.turning_point}">${escapeHtml(String(m.tag || '').replace('_', ' '))}</span>
          <span class="text-xs font-bold text-white truncate">${escapeHtml(m.title)}</span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-strip-jump="${hasPrev ? Number(moments[activeIdx - 1].ply) : ''}" ${hasPrev ? '' : 'disabled'} class="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer ${hasPrev ? '' : 'opacity-35'}">←</button>
          <span class="text-[10px] font-mono text-slate-400 px-0.5">${activeIdx + 1}/${moments.length}</span>
          <button type="button" data-strip-jump="${hasNext ? Number(moments[activeIdx + 1].ply) : ''}" ${hasNext ? '' : 'disabled'} class="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer ${hasNext ? '' : 'opacity-35'}">→</button>
        </div>
      </div>
      <p class="text-xs text-slate-300 leading-relaxed">${escapeHtml(m.explanation)}</p>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <p class="text-[11px] text-emerald-300 font-medium leading-relaxed flex-1 min-w-[180px]">Better idea: ${escapeHtml(m.betterIdea)}</p>
        ${
          lineSan
            ? `<button type="button" data-strip-explore-ply="${Math.max(0, ply - 1)}" data-strip-explore-line="${escapeHtml(lineSan)}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 transition cursor-pointer shrink-0">
                <i data-lucide="git-branch" class="w-3 h-3"></i>
                <span>Explore line</span>
              </button>`
            : ''
        }
      </div>
    `;
  } else if (rev && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(rev.grade) && rev.bestLineSan) {
    el.className = 'rounded-xl border border-slate-700/80 bg-board-950/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2';
    el.innerHTML = `
      <div class="min-w-0 flex-1 space-y-0.5">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="px-1.5 py-0.5 rounded border text-[10px] font-bold ${rev.pillCls}">${rev.symbol} ${escapeHtml(rev.label)}</span>
          <span class="text-xs text-slate-200 font-semibold">${escapeHtml(rev.moveLabel)}</span>
          ${rev.evalBeforeWhite && rev.evalAfterWhite ? `<span class="text-[11px] font-mono text-slate-400">(${escapeHtml(rev.evalBeforeWhite)} → ${escapeHtml(rev.evalAfterWhite)})</span>` : ''}
        </div>
        <div class="text-[11px] font-mono text-emerald-300 truncate">Best: ${escapeHtml(rev.bestLineSan)}</div>
      </div>
      <button type="button" data-strip-explore-ply="${Math.max(0, rev.ply - 1)}" data-strip-explore-line="${escapeHtml(rev.bestLineSan)}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 transition cursor-pointer shrink-0">
        <i data-lucide="git-branch" class="w-3 h-3"></i>
        <span>Explore best</span>
      </button>
    `;
  } else if (moments.length > 0) {
    const nextMoment = moments.find((m) => Number(m.ply) > an.ply) || moments[0];
    const prevMoment = [...moments].reverse().find((m) => Number(m.ply) < an.ply) || null;
    el.className = 'rounded-xl border border-slate-800 bg-board-950/70 px-3 py-2 flex items-center justify-between gap-2 text-xs';
    el.innerHTML = `
      <div class="flex items-center gap-1.5 text-slate-300 min-w-0">
        <i data-lucide="sparkles" class="w-3.5 h-3.5 text-emerald-400 shrink-0"></i>
        <span class="truncate">${moments.length} coached turning points</span>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        ${
          prevMoment
            ? `<button type="button" data-strip-jump="${Number(prevMoment.ply)}" class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer">← ${escapeHtml(prevMoment.moveLabel)}</button>`
            : ''
        }
        <button type="button" data-strip-jump="${Number(nextMoment.ply)}" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 cursor-pointer">Next: ${escapeHtml(nextMoment.moveLabel)} →</button>
      </div>
    `;
  } else {
    el.className = 'hidden';
    el.innerHTML = '';
    return;
  }

  el.querySelectorAll('[data-strip-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.getAttribute('data-strip-jump'));
      if (target > 0) replayAnalyzerPly(target);
    });
  });

  el.querySelectorAll('[data-strip-explore-line]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const beforePly = Number(btn.getAttribute('data-strip-explore-ply'));
      const lineSan = btn.getAttribute('data-strip-explore-line') || '';
      exploreLineFromPly(beforePly, lineSan);
    });
  });

  refreshIcons();
}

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
      // On mobile/uncluttered mode (when heatmap overlay is off), don't hijack piece taps with attacker arrows
      if (state.analyzer.overlay === 'off') return;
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

  // Capture the game position's Stockfish eval right before branching into a What-If variation
  if (!an.exploreFen && an.lastEval) {
    exploreBaselineEval = { ...an.lastEval };
  }

  // Append user's move into unified variation steps (truncating any undone tail so ← / → works seamlessly)
  const step = { san: moved.san, from: moved.from, to: moved.to, fen: moved.fen };
  exploreLineSteps = exploreLineSteps.slice(0, exploreLineCursor);
  exploreLineSteps.push(step);
  exploreLineCursor = exploreLineSteps.length;
  an.exploreMoves = exploreLineSteps.slice(0, exploreLineCursor);
  an.exploreFen = step.fen;
  pinnedSq = null;
  renderExploreBanner();
  renderAnalyzerBoard();
  renderAnalyzerMoveList();
  renderBestLineBar();
  renderBoardCoachStrip();
  triggerEngineForPosition();
}

export function clearExploreMode() {
  const an = state.analyzer;
  cancelCoachPlaybackTimers();
  const hadExplore = Boolean(an.exploreFen) || exploreLineSteps.length > 0;
  exploreLineSteps = [];
  exploreLineCursor = 0;
  exploreBaselineEval = null;
  an.exploreFen = null;
  an.exploreMoves = [];
  if (!hadExplore) return;
  pinnedSq = null;
  renderExploreBanner();
  renderAnalyzerBoard();
  renderAnalyzerMoveList();
  renderBestLineBar();
  renderBoardCoachStrip();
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
  renderAnalyzerMoveList();
  renderBestLineBar();
  renderBoardCoachStrip();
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
    const clockStr = isWhite ? pos.whiteClock : pos.blackClock;
    const clockSec = isWhite ? pos.whiteClockSec : pos.blackClockSec;
    const isLow = clockSec !== null && clockSec !== undefined && clockSec < 60;
    const clockBadge = clockStr
      ? `<span class="ml-2 px-2 py-0.5 rounded-md font-mono text-xs font-bold border ${
          isLow
            ? 'bg-rose-500/20 border-rose-500/45 text-rose-300'
            : isToMove
              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
              : 'bg-slate-900/90 border-slate-700/80 text-slate-300'
        }">${escapeHtml(clockStr)}</span>`
      : '';

    return `
      <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-board-950/80 border ${isToMove ? 'border-emerald-500/40' : 'border-slate-800/80'}">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-3 h-3 rounded-sm shrink-0 ${isWhite ? 'bg-slate-100 border border-slate-400' : 'bg-slate-900 border border-slate-500'}"></span>
          <span class="text-xs font-semibold text-slate-100 truncate">${escapeHtml(name)}</span>
          ${elo ? `<span class="text-[11px] text-slate-400 font-mono">(${escapeHtml(elo)})</span>` : ''}
          ${isToMove ? `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title="To move"></span>` : ''}
        </div>
        <div class="flex items-center gap-0.5 text-xs text-slate-300 shrink-0 leading-none">
          ${capturedHtml}${advBadge}${clockBadge}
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
  const preferred = state.analyzer.boardTheme || 'slate';
  // Classic tournament green & white automatically when square-control overlays are turned off
  const theme = state.analyzer.overlay === 'off' && preferred === 'slate' ? 'green' : preferred;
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
  const baselineTick = document.getElementById('an-eval-baseline');
  const quickBadge = document.getElementById('an-quick-eval-badge');
  const impactEl = document.getElementById('an-explore-impact');
  if (!barWhite || !barWrap) return;

  const an = state.analyzer;
  barWrap.classList.toggle('flex-col', an.flipped);
  barWrap.classList.toggle('flex-col-reverse', !an.flipped);

  if (!an.engineEnabled || !evalData) {
    barWhite.style.height = '50%';
    if (labelTop) labelTop.textContent = '';
    if (labelBot) labelBot.textContent = an.engineEnabled ? '…' : 'OFF';
    if (baselineTick) baselineTick.classList.add('hidden');
    if (quickBadge) quickBadge.textContent = an.engineEnabled ? '…' : 'OFF';
    if (impactEl) impactEl.textContent = an.exploreFen ? 'Evaluating…' : '';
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

  // Update compact quick-eval badge under the board
  if (quickBadge) {
    quickBadge.textContent = scoreStr;
    quickBadge.className = whiteAhead
      ? 'px-1.5 py-0.5 rounded font-mono font-bold bg-slate-100 text-slate-950 shrink-0'
      : 'px-1.5 py-0.5 rounded font-mono font-bold bg-slate-800 text-slate-100 border border-slate-700 shrink-0';
  }

  // Show visual baseline tick on the eval bar + exact eval delta when testing hypothetical moves!
  if (an.exploreFen && exploreBaselineEval) {
    const basePct = evalToWhitePercent(
      exploreBaselineEval.scoreCp,
      exploreBaselineEval.mate
    );
    if (baselineTick) {
      baselineTick.classList.remove('hidden');
      if (an.flipped) {
        baselineTick.style.bottom = '';
        baselineTick.style.top = `${basePct.toFixed(1)}%`;
      } else {
        baselineTick.style.top = '';
        baselineTick.style.bottom = `${basePct.toFixed(1)}%`;
      }
    }
    if (impactEl) {
      const baseStr = formatEvalScore(
        exploreBaselineEval.scoreCp,
        exploreBaselineEval.mate
      );
      let deltaStr = '';
      let deltaCls = 'text-slate-300';
      if (
        exploreBaselineEval.mate === null &&
        evalData.mate === null &&
        typeof exploreBaselineEval.scoreCp === 'number' &&
        typeof evalData.scoreCp === 'number'
      ) {
        const diffPawns = (evalData.scoreCp - exploreBaselineEval.scoreCp) / 100;
        const sign = diffPawns >= 0 ? '+' : '';
        deltaStr = ` (${sign}${diffPawns.toFixed(1)})`;
        deltaCls =
          Math.abs(diffPawns) < 0.2
            ? 'text-slate-300'
            : diffPawns > 0
            ? 'text-emerald-300'
            : 'text-rose-300';
      }
      impactEl.className = `text-[11px] font-mono font-semibold truncate ${deltaCls}`;
      impactEl.textContent = `${baseStr} → ${scoreStr}${deltaStr}`;
    }
  } else {
    if (baselineTick) baselineTick.classList.add('hidden');
    if (impactEl) impactEl.textContent = an.exploreFen ? scoreStr : '';
  }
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

  const quickBestEl = document.getElementById('an-quick-best-line');
  if (quickBestEl && evalData.lines[0]) {
    const topSan = uciPvToSan(evalData.fen, evalData.lines[0].pv, 4);
    quickBestEl.textContent = topSan ? `Best: ${topSan}` : 'Evaluating…';
  }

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
        <button type="button" data-engine-line="${escapeHtml(sanLine)}" class="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-800/70 transition cursor-pointer group ${idx === 0 ? 'bg-slate-800/35' : ''}" title="Click to explore this engine line step-by-step on the board">
          <span class="px-1.5 py-0.5 rounded text-[11px] font-bold font-mono shrink-0 min-w-[46px] text-center ${badgeCls}">${escapeHtml(scoreStr)}</span>
          <span class="text-xs font-mono text-slate-300 group-hover:text-white truncate">${escapeHtml(sanLine)}</span>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('[data-engine-line]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sanLine = btn.getAttribute('data-engine-line') || '';
      if (!sanLine) return;
      const pos = getCurrentPosition();
      if (!pos) return;
      const steps = applySanLineOnFen(pos.fen, sanLine, 6);
      if (steps.length === 0) return;
      stopAnalyzerPlayback();
      const prefix = exploreLineSteps.slice(0, exploreLineCursor);
      exploreLineSteps = [...prefix, ...steps];
      setExploreLineCursor(prefix.length + 1);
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

function renderReviewSummary() {
  const el = document.getElementById('an-review-summary');
  if (!el) return;
  const revMap = state.analyzer.reviewByPly || {};
  const entries = Object.values(revMap);
  if (entries.length === 0) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  const counts = { book: 0, best: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 };
  for (const e of entries) {
    if (e.grade in counts) counts[e.grade]++;
  }
  const pills = [
    ['book', 'Book'],
    ['best', 'Best'],
    ['inaccuracy', 'Inacc.'],
    ['mistake', 'Mistakes'],
    ['miss', 'Misses'],
    ['blunder', 'Blunders']
  ]
    .filter(([k]) => counts[k] > 0)
    .map(([k, lbl]) => {
      const meta = GRADE_META[k];
      return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-medium ${meta.pillCls}"><span>${meta.symbol}</span><span>${counts[k]} ${lbl}</span></span>`;
    });
  el.innerHTML = pills.join('');
  el.classList.toggle('hidden', pills.length === 0);
}

function renderBestLineBar() {
  const el = document.getElementById('an-best-line-bar');
  if (!el) return;
  const an = state.analyzer;
  const rev = !an.exploreFen ? an.reviewByPly?.[an.ply] : null;
  if (!rev || !['inaccuracy', 'mistake', 'miss', 'blunder'].includes(rev.grade) || !rev.bestLineSan) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="min-w-0 flex-1 space-y-0.5">
      <div class="flex items-center gap-1.5 flex-wrap">
        <span class="px-1.5 py-0.5 rounded border text-[10px] font-bold ${rev.pillCls}">${rev.symbol} ${escapeHtml(rev.label)}</span>
        <span class="text-slate-300 font-semibold">${escapeHtml(rev.moveLabel)}</span>
        ${rev.evalBeforeWhite && rev.evalAfterWhite ? `<span class="text-[11px] font-mono text-slate-400">(${escapeHtml(rev.evalBeforeWhite)} → ${escapeHtml(rev.evalAfterWhite)})</span>` : ''}
      </div>
      <div class="text-[11px] font-mono text-emerald-300 truncate">Best: ${escapeHtml(rev.bestLineSan)}</div>
    </div>
    <button type="button" id="an-best-line-explore-btn" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 transition cursor-pointer shrink-0">
      <i data-lucide="git-branch" class="w-3 h-3"></i>
      <span>Explore best line</span>
    </button>
  `;
  el.querySelector('#an-best-line-explore-btn')?.addEventListener('click', () => {
    exploreLineFromPly(Math.max(0, rev.ply - 1), rev.bestLineSan);
  });
  refreshIcons();
}

async function runMoveListReview() {
  if (reviewBusy) return;
  const an = state.analyzer;
  if (!an.analysis || !Array.isArray(an.analysis.positions) || an.analysis.positions.length < 2) {
    showToast('Load a game first to review moves', 'info');
    return;
  }
  const btn = document.getElementById('an-review-moves-btn');
  const origHtml = btn ? btn.innerHTML : '';
  reviewBusy = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Reviewing…</span>`;
    refreshIcons();
  }
  try {
    const selectedId = state.analyzer.selectedGameId;
    const syncedGame = selectedId
      ? getActiveSourceGames().find((g) => g.id === selectedId)
      : null;

    // Prefer backend Stockfish 19 + AI Key Moments Lambda when signed in on a real game
    if (getCloudSession() && syncedGame && syncedGame.pgn) {
      if (btn) {
        btn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Analyzing…</span>`;
        refreshIcons();
      }
      const res = await requestBackendGameAnalysis({
        gameId: syncedGame.id,
        pgn: syncedGame.pgn,
        white: syncedGame.color === 'white' ? syncedGame.username : syncedGame.oppName,
        black: syncedGame.color === 'white' ? syncedGame.oppName : syncedGame.username,
        whiteElo: syncedGame.color === 'white' ? syncedGame.myRating : syncedGame.oppRating,
        blackElo: syncedGame.color === 'white' ? syncedGame.oppRating : syncedGame.myRating,
        userColor: syncedGame.color || 'white',
        result: syncedGame.result || '',
        timeClass: syncedGame.timeClass || '',
        openingName: syncedGame.openingName || ''
      });
      if (res?.analysis) {
        saveCachedWebAnalysis(syncedGame.id, res.analysis);
        applyBackendGameAnalysis(res.analysis);
        window.dispatchEvent(
          new CustomEvent('chesshub:backend-analysis-ready', {
            detail: { gameId: syncedGame.id, analysis: res.analysis, cached: Boolean(res.cached) }
          })
        );
        showToast(
          res.cached
            ? 'Loaded saved cloud Stockfish + AI analysis'
            : 'Stockfish + AI analysis complete — saved to cloud',
          'success'
        );
        return;
      }
    }

    const positions = an.analysis.positions.slice(0, 101);
    const fens = positions.map((p) => p.fen);
    const evals = await scanGameWithStockfish(fens, {
      depth: 10,
      onProgress: (done, total) => {
        if (btn) {
          btn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Review ${done}/${total}</span>`;
        }
      }
    });
    if (!evals || evals.length !== fens.length) {
      showToast('Stockfish engine unavailable right now', 'error');
      return;
    }
    const bookDepth = await detectBookPlyDepthAsync(positions);
    const diagnostics = [];
    for (let i = 1; i < positions.length; i++) {
      const pos = positions[i];
      const prevPos = positions[i - 1];
      const side = i % 2 === 1 ? 'white' : 'black';
      const evBefore = evals[i - 1];
      const evAfter = evals[i];
      const bestLineSan = evBefore?.pv?.length ? uciPvToSan(prevPos.fen, evBefore.pv, 6) : '';
      const bestMoveSan = bestLineSan
        ? bestLineSan.replace(/^\d+\.(\.\.)?\s*/, '').split(/\s+/)[0] || null
        : null;
      const playedWasBest = Boolean(
        bestMoveSan && pos.san && bestMoveSan.replace(/[+#]/g, '') === pos.san.replace(/[+#]/g, '')
      );
      const cls = classifyMoveFromEval({
        side,
        cpBeforeWhite: evBefore.scoreCp,
        cpAfterWhite: evAfter.scoreCp,
        mateBefore: evBefore.mate,
        mateAfter: evAfter.mate,
        playedWasBest,
        isBook: i <= bookDepth
      });
      diagnostics.push({
        ply: i,
        moveLabel: pos.moveLabel || `${Math.floor((i - 1) / 2) + 1}${side === 'white' ? '.' : '...'} ${pos.san}`,
        ...cls,
        evalBeforeWhite: formatEvalScore(evBefore.scoreCp, evBefore.mate),
        evalAfterWhite: formatEvalScore(evAfter.scoreCp, evAfter.mate),
        bestMoveSan,
        bestLineSan
      });
    }
    applyGameReviewDiagnostics(diagnostics);
    showToast('Move review complete — click any flagged move to explore the best line', 'success');
  } finally {
    reviewBusy = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
      refreshIcons();
    }
  }
}

export function renderAnalyzerMoveList() {
  const el = document.getElementById('analyzer-moves-list');
  const an = state.analyzer;
  if (!el || !an.analysis) return;

  const positions = an.analysis.positions;
  const revMap = an.reviewByPly || {};
  const momentMap = {};
  (an.coachMoments || []).forEach((m) => {
    if (m && typeof m.ply === 'number') momentMap[m.ply] = m;
  });
  const momentAccent = {
    blunder: { border: 'border-l-2 border-rose-400', bg: 'bg-rose-500/10', dot: 'text-rose-400' },
    mistake: { border: 'border-l-2 border-amber-400', bg: 'bg-amber-500/10', dot: 'text-amber-400' },
    inaccuracy: { border: 'border-l-2 border-sky-400', bg: 'bg-sky-500/10', dot: 'text-sky-400' },
    turning_point: { border: 'border-l-2 border-violet-400', bg: 'bg-violet-500/10', dot: 'text-violet-400' },
    brilliant: { border: 'border-l-2 border-emerald-400', bg: 'bg-emerald-500/10', dot: 'text-emerald-400' }
  };
  const rows = [];

  const buildInlineVariationRow = () => {
    if (exploreLineSteps.length === 0) return '';
    const pills = exploreLineSteps
      .map((m, idx) => {
        const isCurrent = idx + 1 === exploreLineCursor;
        const isPlayed = idx + 1 < exploreLineCursor;
        const cls = isCurrent
          ? 'bg-amber-500 text-slate-950 font-bold'
          : isPlayed
            ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
            : 'bg-slate-900/80 text-slate-400 hover:text-amber-200';
        return `<button type="button" data-ml-explore-step="${idx + 1}" class="px-1.5 py-0.5 rounded font-mono text-[11px] transition cursor-pointer ${cls}">${escapeHtml(m.san)}</button>`;
      })
      .join('');
    return `
      <div class="ml-3 my-1 pl-2.5 py-1.5 pr-2 rounded-lg border-l-2 border-amber-500 bg-amber-950/25 flex flex-wrap items-center gap-1 text-[11px]">
        <span class="text-amber-400 font-semibold mr-1">↳ Line:</span>
        ${pills}
        <button type="button" data-ml-explore-back="1" class="ml-auto text-[10px] text-amber-300 hover:text-amber-200 underline underline-offset-2 cursor-pointer">Back</button>
      </div>
    `;
  };

  if (exploreLineSteps.length > 0 && an.ply === 0) {
    rows.push(buildInlineVariationRow());
  }

  const renderMoveBtn = (pos, isActive) => {
    const rev = revMap[pos.ply];
    const moment = momentMap[pos.ply];
    const mStyle = moment ? momentAccent[moment.tag] || momentAccent.turning_point : null;
    const gradeBadge =
      rev && rev.grade !== 'good'
        ? `<span class="text-[10px] shrink-0 ${rev.badgeCls}" title="${escapeHtml(rev.label)}">${rev.symbol}</span>`
        : '';
    const insightBadge = moment
      ? `<span class="text-[10px] font-bold shrink-0 ${mStyle.dot}" title="AI Insight: ${escapeHtml(moment.title || '')}">✦</span>`
      : '';
    const badges =
      gradeBadge || insightBadge
        ? `<span class="inline-flex items-center gap-1 ml-1 shrink-0">${gradeBadge}${insightBadge}</span>`
        : '';
    const stateCls = isActive
      ? 'bg-emerald-500/25 text-emerald-200 font-semibold ring-1 ring-emerald-500/40'
      : moment
        ? `${mStyle.border} ${mStyle.bg} text-slate-100 hover:bg-slate-800/80`
        : 'text-slate-200 hover:bg-slate-800/80';
    return `<button type="button" data-an-ply="${pos.ply}" class="flex items-center justify-between gap-1 text-left px-2 py-1 rounded font-mono transition cursor-pointer ${stateCls}"><span class="truncate">${escapeHtml(pos.san)}</span>${badges}</button>`;
  };

  for (let i = 1; i < positions.length; i += 2) {
    const wPos = positions[i];
    const bPos = positions[i + 1] || null;
    const moveNum = wPos.moveNumber || Math.ceil(i / 2);

    const wActive = !an.exploreFen && an.ply === wPos.ply;
    const bActive = bPos && !an.exploreFen && an.ply === bPos.ply;

    rows.push(`
      <div class="grid grid-cols-[36px_1fr_1fr] items-center text-xs rounded-md hover:bg-slate-800/30">
        <span class="text-[11px] font-mono text-slate-500 text-right pr-2 select-none">${moveNum}.</span>
        ${renderMoveBtn(wPos, wActive)}
        ${bPos ? renderMoveBtn(bPos, bActive) : `<span></span>`}
      </div>
    `);

    if (exploreLineSteps.length > 0 && (an.ply === wPos.ply || (bPos && an.ply === bPos.ply))) {
      rows.push(buildInlineVariationRow());
    }
  }

  el.innerHTML =
    rows.length > 0
      ? rows.join('')
      : `<div class="py-4 text-center text-xs text-slate-500">No moves loaded.</div>`;

  window.dispatchEvent(new CustomEvent('chesshub:analyzer-ply-changed', { detail: { ply: an.ply } }));

  el.querySelectorAll('[data-an-ply]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopAnalyzerPlayback();
      clearExploreModeSilent();
      an.ply = Number(btn.getAttribute('data-an-ply')) || 0;
      syncAfterPlyChange();
    });
  });

  // Lichess-style single-line horizontal move tape on mobile
  const tapeEl = document.getElementById('an-mobile-move-tape');
  if (tapeEl) {
    const tapeParts = [];
    for (let i = 1; i < positions.length; i += 2) {
      const wPos = positions[i];
      const bPos = positions[i + 1] || null;
      const moveNum = wPos.moveNumber || Math.ceil(i / 2);
      const wActive = !an.exploreFen && an.ply === wPos.ply;
      const bActive = bPos && !an.exploreFen && an.ply === bPos.ply;
      tapeParts.push(
        `<span class="text-slate-500 pl-1.5 pr-0.5 select-none">${moveNum}.</span>`
      );
      tapeParts.push(
        `<button type="button" data-tape-ply="${wPos.ply}" class="px-1.5 py-0.5 rounded transition cursor-pointer ${wActive ? 'bg-amber-500/20 text-amber-300 font-bold' : 'text-slate-300 hover:text-white'}">${escapeHtml(wPos.san)}</button>`
      );
      if (bPos) {
        tapeParts.push(
          `<button type="button" data-tape-ply="${bPos.ply}" class="px-1.5 py-0.5 rounded transition cursor-pointer ${bActive ? 'bg-amber-500/20 text-amber-300 font-bold' : 'text-slate-300 hover:text-white'}">${escapeHtml(bPos.san)}</button>`
        );
      }
    }
    tapeEl.innerHTML =
      tapeParts.length > 0
        ? tapeParts.join('')
        : `<span class="text-slate-500 px-1">Start position</span>`;

    tapeEl.querySelectorAll('[data-tape-ply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopAnalyzerPlayback();
        clearExploreModeSilent();
        an.ply = Number(btn.getAttribute('data-tape-ply')) || 0;
        syncAfterPlyChange();
      });
    });

    const activeTapeBtn = tapeEl.querySelector(
      `[data-tape-ply="${an.ply}"]`
    );
    if (activeTapeBtn && !an.exploreFen) {
      activeTapeBtn.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }

  el.querySelectorAll('[data-ml-explore-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setExploreLineCursor(Number(btn.getAttribute('data-ml-explore-step')));
    });
  });

  el.querySelector('[data-ml-explore-back]')?.addEventListener('click', () => {
    clearExploreMode();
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
  renderBestLineBar();
  renderBoardCoachStrip();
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
  state.analyzer.reviewByPly = {};
  state.analyzer.coachMoments = [];
  chartCacheKey = '';
  window.dispatchEvent(new CustomEvent('chesshub:analyzer-game-changed'));
  renderAnalyzerTab();
}

export function openGameInAnalyzer(game, onAfterOpen, targetPly = 0) {
  if (!game || !game.pgn) {
    showToast('Move notation not cached for this game — click Full Resync to backfill', 'info');
    return;
  }

  // Inside the native Expo mobile app, open the full-screen native Analyzer page
  // (dismissible with ←) instead of switching tabs inside the WebView!
  if (typeof window !== 'undefined' && window.ReactNativeWebView) {
    const playersMeta =
      game.color === 'white'
        ? { white: game.username, black: game.oppName, whiteElo: game.myRating || '', blackElo: game.oppRating || '' }
        : { white: game.oppName, black: game.username, whiteElo: game.oppRating || '', blackElo: game.myRating || '' };
    try {
      window.ReactNativeWebView.postMessage(
        JSON.stringify({
          type: 'OPEN_NATIVE_ANALYZER',
          game: {
            id: game.id,
            pgn: game.pgn,
            white: playersMeta.white,
            black: playersMeta.black,
            whiteElo: playersMeta.whiteElo,
            blackElo: playersMeta.blackElo,
            flipped: game.color === 'black',
            timeClass: game.timeClass || '',
            result: game.result || '',
            termination: game.termination || '',
            openingName: game.openingName || '',
            endTime: game.endTime || 0,
            targetPly: targetPly > 0 ? Number(targetPly) : 0
          }
        })
      );
      return;
    } catch (e) {
      // Fallback to web analyzer if postMessage fails
    }
  }

  state.analyzer.selectedGameId = game.id;
  state.settings.activeTab = 'analyzer';
  const title = `${game.username} (${game.color}) vs ${game.oppName} — ${game.openingName}`;
  const meta = `${formatDateTime(game.endTime)} · ${game.timeClass.toUpperCase()} · Result: ${game.result.toUpperCase()} (${game.termination})`;
  const playersMeta =
    game.color === 'white'
      ? { white: game.username, black: game.oppName, whiteElo: game.myRating || '', blackElo: game.oppRating || '' }
      : { white: game.oppName, black: game.username, whiteElo: game.oppRating || '', blackElo: game.myRating || '' };

  // Reflect the active game in the browser URL (?game=<id>) so links & Back button work cleanly
  if (typeof window !== 'undefined' && !window.ReactNativeWebView) {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('game') !== game.id) {
        url.searchParams.set('game', game.id);
        window.history.pushState({ gameId: game.id }, '', url.toString());
      }
      document.title = `${game.username} vs ${game.oppName} · Chess Stats Hub`;
    } catch {}
  }

  const startPly = targetPly > 0 ? Math.max(0, Number(targetPly) - 1) : 0;
  loadPgnIntoAnalyzer(game.pgn, title, meta, game.color === 'black', playersMeta, startPly);
  // Hydrate instantly from local browser cache if previously analyzed (zero backend calls on view!)
  const cachedLocal = getCachedWebAnalysis(game.id);
  if (cachedLocal) {
    applyBackendGameAnalysis(cachedLocal);
  }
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
  renderReviewSummary();
  renderBestLineBar();
  renderBoardCoachStrip();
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
  document.getElementById('an-review-moves-btn')?.addEventListener('click', runMoveListReview);

  document.querySelectorAll('.an-overlay-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analyzer.overlay = btn.getAttribute('data-overlay');
      savePreferences();
      renderAnalyzerTab();
    });
  });

  document.getElementById('an-back-btn')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('chesshub:exit-analyzer'));
  });

  document.getElementById('an-desktop-overlay-btn')?.addEventListener('click', () => {
    const root = document.getElementById('tab-analyzer');
    const btn = document.getElementById('an-desktop-overlay-btn');
    if (!root) return;
    const next = root.getAttribute('data-show-overlay') !== 'true';
    root.setAttribute('data-show-overlay', next ? 'true' : 'false');
    if (btn) {
      btn.classList.toggle('border-emerald-500/40', next);
      btn.classList.toggle('bg-emerald-500/15', next);
      btn.classList.toggle('text-emerald-300', next);
    }
    if (next) {
      setTimeout(() => renderAnalyzerChart(true), 30);
    }
  });

  document.getElementById('analyzer-tools-toggle-btn')?.addEventListener('click', () => {
    document.getElementById('analyzer-extra-tools')?.classList.toggle('hidden');
  });

  // Mobile Lichess-style toggleable bottom bar (tapping active tab closes drawer back to pure board)
  const analyzerRoot = document.getElementById('tab-analyzer');
  const subtabBtns = document.querySelectorAll('.an-subtab-btn');
  const setMobileSubTab = (key) => {
    const nextKey = state.analyzer.mobileSubTab === key ? 'none' : key;
    state.analyzer.mobileSubTab = nextKey;
    if (analyzerRoot) analyzerRoot.setAttribute('data-mobile-subtab', nextKey);
    subtabBtns.forEach((b) => {
      b.setAttribute(
        'aria-selected',
        b.getAttribute('data-an-subtab') === nextKey ? 'true' : 'false'
      );
    });
    if (nextKey === 'control') {
      setTimeout(() => renderAnalyzerChart(true), 30);
    }
  };
  subtabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-an-subtab');
      if (key) setMobileSubTab(key);
    });
  });

  document.getElementById('an-mobile-prev-btn')?.addEventListener('click', () => {
    stopAnalyzerPlayback();
    if (stepExploreLine(-1)) return;
    stepAnalyzerPly(-1);
  });
  document.getElementById('an-mobile-next-btn')?.addEventListener('click', () => {
    stopAnalyzerPlayback();
    if (stepExploreLine(1)) return;
    stepAnalyzerPly(1);
  });
  document.getElementById('an-mobile-flip-btn')?.addEventListener('click', () => {
    state.analyzer.flipped = !state.analyzer.flipped;
    renderAnalyzerBoard();
    renderEvalBar(state.analyzer.lastEval);
  });
  document.getElementById('an-mobile-control-btn')?.addEventListener('click', () => {
    setMobileSubTab('control');
    document.getElementById('analyzer-extra-tools')?.classList.add('hidden');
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
