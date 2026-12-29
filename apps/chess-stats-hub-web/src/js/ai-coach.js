// ============================================================================
// AI Chess Coach — Weekly Briefing & Stockfish-Grounded Per-Game Board Coach
// ============================================================================

import { state } from './state.js';
import {
  fetchSavedGameAiCoach,
  fetchSavedWeeklyAiCoach,
  getCloudSession,
  requestBackendGameAnalysis,
  requestGameAiCoach,
  requestWeeklyAiCoach
} from './cloud.js';
import { getCachedWebAnalysis, saveCachedWebAnalysis } from './analysis-cache.js';
import {
  computeSummary,
  escapeHtml,
  getActiveSourceGames,
  getFilteredGames,
  pct,
  refreshIcons,
  showToast
} from './utils.js';
import { getGameTimeStats, getBreakBetweenGamesMs } from './time-stats.js';
import { analyzeStopInsights } from './stop-insights.js';
import {
  applyBackendGameAnalysis,
  applyGameReviewDiagnostics,
  classifyMoveFromEval,
  exploreLineFromPly,
  openGameInAnalyzer,
  replayAnalyzerPly,
  setAnalyzerCoachMoments
} from './analyzer-ui.js';
import { formatEvalScore, scanGameWithStockfish } from './engine.js';
import { uciPvToSan } from './analyzer.js';
import { detectBookPlyDepthAsync } from './opening-book.js';

let weeklyBusy = false;
let gameBusy = false;
const gameCoachCache = new Map();
let activeCoachRes = null;

function extractNumberedPliesFromPgn(pgn, maxPlies = 80) {
  if (!pgn || typeof pgn !== 'string') return [];
  const cleaned = pgn
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, ' ')
    .replace(/\b\d+\.(\.\.)?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(' ')
    .filter((tok) => tok && !/^\$\d+$/.test(tok))
    .slice(0, maxPlies)
    .map((san, idx) => ({
      ply: idx + 1,
      moveNum: Math.floor(idx / 2) + 1,
      side: idx % 2 === 0 ? 'W' : 'B',
      san
    }));
}

function buildWeeklyPayload() {
  const filtered = getFilteredGames();
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400000;
  const recent7 = filtered.filter((g) => g.endTime >= sevenDaysAgo);
  const pool = recent7.length >= 3 ? recent7 : filtered.slice(0, 60);
  const windowLabel =
    recent7.length >= 3
      ? `Last 7 days (${recent7.length} games)`
      : `Recent ${pool.length} filtered games`;

  const chrono = [...pool].sort((a, b) => a.endTime - b.endTime);
  const summary = computeSummary(pool);

  const byColor = { white: { w: 0, d: 0, l: 0 }, black: { w: 0, d: 0, l: 0 } };
  const byTermLoss = {};
  const byOpening = {};
  const hourBuckets = {
    'Early (5-9a)': { g: 0, w: 0 },
    'Morning (9a-12p)': { g: 0, w: 0 },
    'Afternoon (12-5p)': { g: 0, w: 0 },
    'Evening (5-9p)': { g: 0, w: 0 },
    'Late (9p-5a)': { g: 0, w: 0 }
  };

  let accSum = 0;
  let accCount = 0;
  for (const g of chrono) {
    const rk = g.result === 'win' ? 'w' : g.result === 'draw' ? 'd' : 'l';
    byColor[g.color][rk]++;
    if (g.result === 'loss') {
      byTermLoss[g.termination] = (byTermLoss[g.termination] || 0) + 1;
    }
    const opKey = `${g.color} | ${g.eco} ${g.openingName.split(':')[0]}`;
    byOpening[opKey] = byOpening[opKey] || { g: 0, w: 0, d: 0, l: 0 };
    byOpening[opKey].g++;
    byOpening[opKey][rk]++;

    const h = new Date(g.endTime).getHours();
    const blk =
      h >= 5 && h < 9
        ? 'Early (5-9a)'
        : h >= 9 && h < 12
          ? 'Morning (9a-12p)'
          : h >= 12 && h < 17
            ? 'Afternoon (12-5p)'
            : h >= 17 && h < 21
              ? 'Evening (5-9p)'
              : 'Late (9p-5a)';
    hourBuckets[blk].g++;
    if (g.result === 'win') hourBuckets[blk].w++;

    if (typeof g.myAccuracy === 'number') {
      accSum += g.myAccuracy;
      accCount++;
    }
  }

  // Tilt detection (consecutive games with <= 45 min break between previous end and next start)
  let afterWinG = 0;
  let afterWinW = 0;
  let afterLossG = 0;
  let afterLossW = 0;
  for (let i = 1; i < chrono.length; i++) {
    if (getBreakBetweenGamesMs(chrono[i - 1], chrono[i]) <= 45 * 60000) {
      if (chrono[i - 1].result === 'win') {
        afterWinG++;
        if (chrono[i].result === 'win') afterWinW++;
      } else if (chrono[i - 1].result === 'loss') {
        afterLossG++;
        if (chrono[i].result === 'win') afterLossW++;
      }
    }
  }

  // Pick up to 8 most instructive games with PGN (short losses, timeouts, plus 1-2 recent wins)
  const withPgn = [...pool].filter((g) => g.pgn && g.pgn.trim().length > 10);
  const shortLosses = withPgn
    .filter((g) => g.result === 'loss' && g.moves && g.moves <= 24)
    .slice(0, 5);
  const otherLosses = withPgn
    .filter((g) => g.result === 'loss' && !shortLosses.includes(g))
    .slice(0, 2);
  const sampleWins = withPgn.filter((g) => g.result === 'win').slice(0, 2);
  const notable = [...shortLosses, ...otherLosses, ...sampleWins].slice(0, 8);

  const ratedChrono = chrono.filter((g) => g.rated && g.myRating);
  const ratingStart = ratedChrono[0]?.myRating ?? null;
  const ratingEnd = ratedChrono[ratedChrono.length - 1]?.myRating ?? null;
  const stopIns = analyzeStopInsights(pool);

  return {
    windowLabel,
    totalGames: summary.total,
    record: { wins: summary.wins, draws: summary.draws, losses: summary.losses, winPct: summary.winRate },
    ratingTrajectory: { start: ratingStart, end: ratingEnd, peak: summary.peakRating },
    avgAccuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : null,
    byColor,
    lossTerminations: byTermLoss,
    timeOfDay: hourBuckets,
    tilt: {
      afterWinPct: pct(afterWinW, afterWinG),
      afterWinGames: afterWinG,
      afterLossPct: pct(afterLossW, afterLossG),
      afterLossGames: afterLossG
    },
    stopRules: {
      primaryLeak: stopIns.profile.primaryLeak,
      stopLossThreshold: stopIns.rules.stopLossThreshold,
      fatigueGameCap: stopIns.rules.fatigueGameCap,
      fatigueTimeCapMin: stopIns.rules.fatigueTimeCapMin,
      overplayedSessions: stopIns.auditSummary.overplayedSessionCount,
      overplayedGames: stopIns.auditSummary.overplayedGameCount,
      overplayedElo: stopIns.auditSummary.overplayedElo
    },
    topOpenings: Object.entries(byOpening)
      .sort((a, b) => b[1].g - a[1].g)
      .slice(0, 10)
      .map(([opening, st]) => ({ opening, ...st })),
    notableGames: notable.map((g) => {
      const ts = getGameTimeStats(g);
      return {
        gameId: g.id,
        color: g.color,
        result: g.result,
        termination: g.termination,
        timeClass: g.timeClass,
        oppName: g.oppName,
        myRating: g.myRating,
        oppRating: g.oppRating,
        eco: g.eco,
        opening: g.openingName,
        moves: g.moves,
        accuracy: g.myAccuracy,
        myThinkSec: ts?.myThinkSec ?? null,
        oppWaitSec: ts?.oppWaitSec ?? null,
        plies: extractNumberedPliesFromPgn(g.pgn, 48)
      };
    })
  };
}

function formatCoachTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function buildCoachMetaBar(res, isWeekly = false) {
  const savedLabel = res?.cached ? 'Saved in Cloud' : 'Freshly generated';
  const badgeClass = res?.cached
    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  const createdStr = formatCoachTimestamp(res?.createdAt);
  const nextRefreshMs = res?.nextRefreshAt ? new Date(res.nextRefreshAt).getTime() : 0;
  const cooldownNote =
    isWeekly && nextRefreshMs > Date.now()
      ? `<span class="text-slate-400">Next refresh: ${escapeHtml(formatCoachTimestamp(res.nextRefreshAt))}</span>`
      : '';

  return `
    <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="px-2 py-0.5 rounded-full border font-medium ${badgeClass}">${savedLabel}</span>
        ${createdStr ? `<span>${escapeHtml(createdStr)}</span>` : ''}
      </div>
      ${cooldownNote}
    </div>
  `;
}

function renderWeeklyCoachResult(res, onRenderAll) {
  const coaching = res?.coaching || res;
  if (!coaching) return;
  const body = document.getElementById('ai-weekly-body');
  if (!body) return;

  const allGamesById = new Map(getActiveSourceGames().map((g) => [g.id, g]));
  const sevStyle = {
    high: 'border-rose-500/35 bg-rose-950/25 text-rose-200',
    medium: 'border-amber-500/35 bg-amber-950/25 text-amber-200',
    strength: 'border-emerald-500/35 bg-emerald-950/25 text-emerald-200'
  };
  const sevBadge = {
    high: 'bg-rose-500/20 text-rose-300',
    medium: 'bg-amber-500/20 text-amber-300',
    strength: 'bg-emerald-500/20 text-emerald-300'
  };

  const patternsHtml = (coaching.patterns || [])
    .map((p, idx) => {
      const linkedGame = p.gameId ? allGamesById.get(p.gameId) : null;
      const jumpBtn = linkedGame
        ? `<button type="button" data-ai-jump-idx="${idx}" class="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 transition cursor-pointer">
            <i data-lucide="play" class="w-3 h-3"></i>
            <span>Step through ${escapeHtml(p.moveLabel || 'position')} vs ${escapeHtml(linkedGame.oppName)} →</span>
          </button>`
        : '';

      return `
        <div class="rounded-xl border p-3.5 space-y-1.5 ${sevStyle[p.severity] || sevStyle.medium}">
          <div class="flex items-center justify-between gap-2">
            <h5 class="text-xs sm:text-sm font-bold text-white">${escapeHtml(p.title)}</h5>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${sevBadge[p.severity] || sevBadge.medium}">${escapeHtml(p.severity)}</span>
          </div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(p.explanation)}</p>
          <p class="text-xs text-emerald-300 font-medium">Fix: ${escapeHtml(p.fix)}</p>
          ${jumpBtn}
        </div>
      `;
    })
    .join('');

  const planHtml = (coaching.studyPlan || [])
    .map(
      (item, i) => `
      <li class="flex items-start gap-2 text-xs text-slate-200">
        <span class="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">${i + 1}</span>
        <span>${escapeHtml(item)}</span>
      </li>`
    )
    .join('');

  body.innerHTML = `
    <div class="space-y-4">
      ${buildCoachMetaBar(res, true)}
      <div class="rounded-xl bg-board-950/70 border border-slate-800 p-3.5">
        <div class="text-sm sm:text-base font-bold text-white">${escapeHtml(coaching.headline)}</div>
        <p class="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">${escapeHtml(coaching.summary)}</p>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">${patternsHtml}</div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="rounded-xl bg-board-950/70 border border-slate-800 p-3.5 space-y-1.5">
          <div class="text-xs font-semibold uppercase tracking-wider text-sky-400">Clock &amp; Mental Game</div>
          <p class="text-xs text-slate-300 leading-relaxed">${escapeHtml(coaching.clockAndMental)}</p>
        </div>
        <div class="rounded-xl bg-board-950/70 border border-slate-800 p-3.5 space-y-2">
          <div class="text-xs font-semibold uppercase tracking-wider text-emerald-400">This Week's Study Plan</div>
          <ol class="space-y-1.5">${planHtml}</ol>
        </div>
      </div>
    </div>
  `;

  body.querySelectorAll('[data-ai-jump-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-ai-jump-idx'));
      const pattern = coaching.patterns?.[idx];
      const game = pattern?.gameId ? allGamesById.get(pattern.gameId) : null;
      if (!game) return;
      openGameInAnalyzer(game, onRenderAll, pattern.ply || 0);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  refreshIcons();
}

export async function loadSavedWeeklyCoach(onRenderAll) {
  try {
    const res = await fetchSavedWeeklyAiCoach();
    if (res?.coaching) {
      renderWeeklyCoachResult(res, onRenderAll);
    }
  } catch {
    // Ignore when offline or no saved summary yet
  }
}

const PIECE_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };

function extractFenFacts(fen, whiteCastled, blackCastled) {
  if (!fen || typeof fen !== 'string') return null;
  const parts = fen.split(' ');
  const board = parts[0] || '';
  const castling = parts[2] || '-';
  const ranks = board.split('/');
  let whiteKingSq = null;
  let blackKingSq = null;
  let materialWhite = 0;

  for (let r = 0; r < ranks.length; r++) {
    let file = 0;
    for (const ch of ranks[r]) {
      if (ch >= '1' && ch <= '8') {
        file += Number(ch);
      } else {
        const sq = `${String.fromCharCode(97 + file)}${8 - r}`;
        const lower = ch.toLowerCase();
        if (ch === 'K') whiteKingSq = sq;
        else if (ch === 'k') blackKingSq = sq;
        const val = PIECE_VAL[lower] || 0;
        if (val) materialWhite += ch === lower ? -val : val;
        file++;
      }
    }
  }

  return {
    whiteKingSq,
    blackKingSq,
    whiteAlreadyCastled: Boolean(whiteCastled),
    blackAlreadyCastled: Boolean(blackCastled),
    whiteCanStillCastle: castling.includes('K') || castling.includes('Q'),
    blackCanStillCastle: castling.includes('k') || castling.includes('q'),
    materialDiffWhite: materialWhite
  };
}

function evalToComparableCp(ev) {
  if (!ev) return 0;
  if (ev.mate !== null && ev.mate !== undefined) {
    return ev.mate > 0 ? 1200 : -1200;
  }
  return Math.max(-1000, Math.min(1000, ev.scoreCp ?? 0));
}

async function enrichPayloadWithStockfish(payload, positions, onProgress) {
  const maxPositions = Math.min(positions.length, 101); // up to 100 plies
  const slice = positions.slice(0, maxPositions);
  const fens = slice.map((p) => p.fen).filter(Boolean);
  if (fens.length < 2) return payload;

  const evals = await scanGameWithStockfish(fens, { depth: 10, onProgress });
  if (!evals || evals.length !== fens.length) return payload;

  const bookDepth = await detectBookPlyDepthAsync(slice);
  let whiteCastled = false;
  let blackCastled = false;
  const moveDiagnostics = [];

  for (let i = 1; i < slice.length; i++) {
    const pos = slice[i];
    const prevPos = slice[i - 1];
    const san = pos.san || '';
    const side = i % 2 === 1 ? 'white' : 'black';

    const beforeFacts = extractFenFacts(prevPos.fen, whiteCastled, blackCastled);
    if (san.startsWith('O-O')) {
      if (side === 'white') whiteCastled = true;
      else blackCastled = true;
    }
    const afterFacts = extractFenFacts(pos.fen, whiteCastled, blackCastled);

    const evBefore = evals[i - 1];
    const evAfter = evals[i];
    const cpBefore = evalToComparableCp(evBefore);
    const cpAfter = evalToComparableCp(evAfter);
    // Positive cpLoss means the mover's position got worse
    const cpLoss = side === 'white' ? cpBefore - cpAfter : cpAfter - cpBefore;
    const bestLineSan = evBefore?.pv?.length ? uciPvToSan(prevPos.fen, evBefore.pv, 5) : '';
    const bestMoveSan = bestLineSan
      ? bestLineSan.replace(/^\d+\.(\.\.)?\s*/, '').split(/\s+/)[0] || null
      : null;
    const playedWasBest = Boolean(bestMoveSan && san && bestMoveSan.replace(/[+#]/g, '') === san.replace(/[+#]/g, ''));

    const cls = classifyMoveFromEval({
      side,
      cpBeforeWhite: evBefore.scoreCp,
      cpAfterWhite: evAfter.scoreCp,
      mateBefore: evBefore.mate,
      mateAfter: evAfter.mate,
      playedWasBest,
      isBook: i <= bookDepth
    });

    moveDiagnostics.push({
      ply: i,
      moveLabel: `${Math.floor((i - 1) / 2) + 1}${side === 'white' ? '.' : '...'} ${san}`,
      side,
      san,
      ...cls,
      evalBeforeWhite: formatEvalScore(evBefore.scoreCp, evBefore.mate),
      evalAfterWhite: formatEvalScore(evAfter.scoreCp, evAfter.mate),
      playedWasBest,
      bestMoveSan,
      bestLineSan,
      fenBefore: prevPos.fen,
      fenAfter: pos.fen,
      boardFactsBefore: beforeFacts,
      boardFactsAfter: afterFacts
    });
  }

  // Pick top 8 engine-verified turning points (ignoring book moves & sound opening choices like 1. d4 vs 1. e4)
  const playerColor = payload.playerColor === 'black' ? 'black' : 'white';
  const scored = moveDiagnostics
    .filter((m) => m.grade !== 'book' && !(m.ply <= 4 && m.cpLoss < 120) && m.cpLoss >= 75 && !m.playedWasBest)
    .map((m) => ({
      ...m,
      priority: m.cpLoss * (m.side === playerColor ? 1.25 : 1.0)
    }))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 8)
    .sort((a, b) => a.ply - b.ply)
    .map(({ priority: _p, ...rest }) => rest);

  // Pass 2: refine the top turning points at depth 14 so Stockfish's recommended line is genuinely strong
  if (scored.length > 0) {
    const refineFens = scored.map((m) => m.fenBefore);
    const refined = await scanGameWithStockfish(refineFens, {
      depth: 14,
      onProgress: (done, total) => {
        if (typeof onProgress === 'function') {
          onProgress(done, total, 'Refining key positions at depth 14');
        }
      }
    });
    if (refined && refined.length === scored.length) {
      for (let k = 0; k < scored.length; k++) {
        const rev = refined[k];
        if (!rev?.pv?.length) continue;
        const refinedLineSan = uciPvToSan(scored[k].fenBefore, rev.pv, 6);
        const refinedBestMove = refinedLineSan
          ? refinedLineSan.replace(/^\d+\.(\.\.)?\s*/, '').split(/\s+/)[0] || null
          : null;
        if (refinedLineSan) {
          scored[k].bestLineSan = refinedLineSan;
          scored[k].bestMoveSan = refinedBestMove;
          scored[k].evalBeforeWhite = formatEvalScore(rev.scoreCp, rev.mate);
        }
      }
    }
  }

  // Populate Move List classifications & best lines automatically from the same Stockfish scan
  applyGameReviewDiagnostics(moveDiagnostics);

  const playerMoves = moveDiagnostics.filter((m) => m.side === playerColor);
  const blunders = playerMoves.filter((m) => m.cpLoss >= 250).length;
  const mistakes = playerMoves.filter((m) => m.cpLoss >= 120 && m.cpLoss < 250).length;
  const avgCpLoss =
    playerMoves.length > 0
      ? Math.round(playerMoves.reduce((s, m) => s + m.cpLoss, 0) / playerMoves.length)
      : 0;

  return {
    ...payload,
    stockfishGrounded: true,
    engineSummary: {
      depth: 14,
      bookPlies: bookDepth,
      playerAvgCpLoss: avgCpLoss,
      playerBlunders: blunders,
      playerMistakes: mistakes,
      whiteCastledInGame: whiteCastled,
      blackCastledInGame: blackCastled
    },
    engineTurningPoints: scored
  };
}

function buildCurrentGamePayload() {
  const an = state.analyzer;
  if (!an.analysis || !Array.isArray(an.analysis.positions)) return null;

  const matchedGame = getActiveSourceGames().find((g) => g.id === an.selectedGameId) || null;
  const plies = an.analysis.positions.slice(1).map((pos, idx) => ({
    ply: idx + 1,
    moveNum: Math.floor(idx / 2) + 1,
    side: idx % 2 === 0 ? 'W' : 'B',
    san: pos.san || ''
  }));

  const ts = matchedGame ? getGameTimeStats(matchedGame) : null;
  return {
    gameId: matchedGame?.id || an.selectedGameId || '',
    title: an.analysis.meta?.title || 'Chess Game',
    meta: an.analysis.meta?.metaTxt || '',
    playerColor: matchedGame?.color || (an.flipped ? 'black' : 'white'),
    result: matchedGame?.result || 'unknown',
    termination: matchedGame?.termination || 'unknown',
    myRating: matchedGame?.myRating ?? null,
    oppRating: matchedGame?.oppRating ?? null,
    opening: matchedGame?.openingName || '',
    accuracy: matchedGame?.myAccuracy ?? null,
    timeControl: matchedGame?.timeControl || '',
    myThinkSec: ts?.myThinkSec ?? null,
    oppWaitSec: ts?.oppWaitSec ?? null,
    plies
  };
}

function updateAnalyzeBtnState(analyzed) {
  const btn = document.getElementById('ai-game-btn');
  if (!btn) return;
  if (analyzed) {
    btn.dataset.analyzed = 'true';
    btn.classList.add('hidden');
  } else {
    btn.dataset.analyzed = 'false';
    btn.classList.remove('hidden');
    btn.innerHTML = `<i data-lucide="sparkles" class="w-3.5 h-3.5"></i><span>Analyze Game</span>`;
    refreshIcons();
  }
}

function renderGameCoachResult(res) {
  const coaching = res?.coaching || res;
  if (!coaching) return;
  activeCoachRes = res;
  updateAnalyzeBtnState(true);
  setAnalyzerCoachMoments(coaching.keyMoments || []);
  renderContextualCoachPanel();
}

function renderContextualCoachPanel() {
  const body = document.getElementById('ai-game-body');
  if (!body || !activeCoachRes) return;
  const coaching = activeCoachRes?.coaching || activeCoachRes;
  if (!coaching) return;

  const an = state.analyzer;
  const curPly = Number(an.ply) || 0;
  const totalPlies = Math.max(0, (an.analysis?.positions?.length || 1) - 1);
  const moments = [...(coaching.keyMoments || [])].sort(
    (a, b) => (Number(a.ply) || 0) - (Number(b.ply) || 0)
  );
  const exactIdx = moments.findIndex((m) => Number(m.ply) === curPly);
  const activeMoment = exactIdx >= 0 ? moments[exactIdx] : null;
  const prevMoment = [...moments].reverse().find((m) => Number(m.ply) < curPly) || null;
  const nextMoment = moments.find((m) => Number(m.ply) > curPly) || null;
  const curRev = an.reviewByPly?.[curPly] || null;

  const tagStyle = {
    blunder: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    mistake: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    inaccuracy: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    turning_point: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
    brilliant: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
  };

  // Compact navigation header (Accuracy + Prev/Next Insight jump buttons)
  const summary = activeCoachRes?.summary || null;
  const accHtml = summary
    ? `<span class="text-[11px] font-mono text-slate-300">W <strong class="text-emerald-300">${Number(summary.whiteAccuracy).toFixed(1)}%</strong> · B <strong class="text-emerald-300">${Number(summary.blackAccuracy).toFixed(1)}%</strong></span>`
    : `<span class="text-[11px] text-slate-400">${moments.length} AI insight${moments.length === 1 ? '' : 's'}</span>`;

  const navBtns =
    moments.length > 0
      ? `<div class="flex items-center gap-1.5 shrink-0">
          <button type="button" data-coach-jump="${prevMoment ? prevMoment.ply : ''}" ${prevMoment ? '' : 'disabled'} class="px-2 py-1 rounded-md text-[11px] font-semibold bg-board-950 border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition" title="${prevMoment ? `Jump to ${escapeHtml(prevMoment.moveLabel)}` : 'No earlier insight'}">← Prev</button>
          <button type="button" data-coach-jump="${nextMoment ? nextMoment.ply : ''}" ${nextMoment ? '' : 'disabled'} class="px-2 py-1 rounded-md text-[11px] font-semibold bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition" title="${nextMoment ? `Jump to ${escapeHtml(nextMoment.moveLabel)}` : 'No later insight'}">Next ✦ →</button>
        </div>`
      : '';

  let mainContent = '';
  if (activeMoment) {
    const ply = Number(activeMoment.ply) || 0;
    const lineSan = typeof activeMoment.betterLineSan === 'string' ? activeMoment.betterLineSan.trim() : '';
    const exploreBtn = lineSan
      ? `<button type="button" data-ai-explore-ply="${Math.max(0, ply - 1)}" data-ai-explore-line="${escapeHtml(lineSan)}" class="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 transition cursor-pointer">
          <i data-lucide="git-branch" class="w-3 h-3"></i>
          <span>Explore best line (${escapeHtml(lineSan)})</span>
        </button>`
      : '';
    mainContent = `
      <div class="rounded-xl border border-emerald-500/45 bg-emerald-950/20 p-3 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="px-1.5 py-0.5 rounded font-mono text-[11px] font-bold bg-emerald-500/20 text-emerald-300 shrink-0">${escapeHtml(activeMoment.moveLabel)}</span>
            <span class="text-xs font-bold text-white truncate">${escapeHtml(activeMoment.title)}</span>
          </div>
          <span class="px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase shrink-0 ${tagStyle[activeMoment.tag] || tagStyle.turning_point}">${escapeHtml(String(activeMoment.tag || '').replace('_', ' '))}</span>
        </div>
        <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(activeMoment.explanation)}</p>
        <p class="text-[11px] text-emerald-300 font-medium leading-relaxed">Better idea: ${escapeHtml(activeMoment.betterIdea)}</p>
        ${exploreBtn}
      </div>
    `;
  } else if (curPly === 0) {
    mainContent = `
      <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3 space-y-1.5">
        <div class="text-xs font-bold text-white">${escapeHtml(coaching.verdict)}</div>
        ${coaching.openingReview ? `<p class="text-xs text-slate-400 leading-relaxed">${escapeHtml(coaching.openingReview)}</p>` : ''}
        ${nextMoment ? `<button type="button" data-coach-jump="${nextMoment.ply}" class="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 transition cursor-pointer">Jump to 1st insight (${escapeHtml(nextMoment.moveLabel)}) →</button>` : ''}
      </div>
    `;
  } else if (totalPlies > 0 && curPly >= totalPlies && coaching.takeaway) {
    mainContent = `
      <div class="rounded-xl bg-emerald-950/25 border border-emerald-500/30 p-3 space-y-1">
        <div class="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Game Takeaway</div>
        <p class="text-xs text-emerald-100 leading-relaxed">${escapeHtml(coaching.takeaway)}</p>
      </div>
    `;
  } else {
    const revLine = curRev
      ? `<div class="flex flex-wrap items-center gap-2">
          <span class="px-1.5 py-0.5 rounded border text-[10px] font-bold ${curRev.pillCls}">${curRev.symbol} ${escapeHtml(curRev.label)}</span>
          <span class="text-xs font-mono font-semibold text-slate-200">${escapeHtml(curRev.moveLabel)}</span>
          ${curRev.evalBeforeWhite && curRev.evalAfterWhite ? `<span class="text-[11px] font-mono text-slate-400">${escapeHtml(curRev.evalBeforeWhite)} → ${escapeHtml(curRev.evalAfterWhite)}</span>` : ''}
        </div>
        ${curRev.bestLineSan && curRev.grade !== 'book' && curRev.grade !== 'best' ? `<div class="text-[11px] font-mono text-emerald-300 truncate">Best: ${escapeHtml(curRev.bestLineSan)}</div>` : ''}`
      : `<div class="text-xs text-slate-400">Step through moves or click any <span class="text-emerald-300 font-semibold">✦</span> move in the list for AI coaching.</div>`;

    mainContent = `
      <div class="rounded-xl bg-board-950/75 border border-slate-800 p-2.5 space-y-1">
        ${revLine}
        ${nextMoment ? `<div class="text-[11px] text-slate-400 pt-0.5">Next insight at <button type="button" data-coach-jump="${nextMoment.ply}" class="text-emerald-300 hover:underline font-mono font-semibold cursor-pointer">${escapeHtml(nextMoment.moveLabel)} (${escapeHtml(nextMoment.title)})</button></div>` : ''}
      </div>
    `;
  }

  body.innerHTML = `
    <div class="space-y-2">
      <div class="flex items-center justify-between gap-2">
        ${accHtml}
        ${navBtns}
      </div>
      ${mainContent}
    </div>
  `;

  body.querySelectorAll('[data-coach-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ply = Number(btn.getAttribute('data-coach-jump'));
      if (Number.isFinite(ply) && ply > 0) {
        replayAnalyzerPly(ply);
      }
    });
  });

  body.querySelectorAll('[data-ai-explore-line]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const beforePly = Number(btn.getAttribute('data-ai-explore-ply'));
      const lineSan = btn.getAttribute('data-ai-explore-line') || '';
      exploreLineFromPly(beforePly, lineSan);
    });
  });

  refreshIcons();
}

export function resetGameCoachPanel() {
  const body = document.getElementById('ai-game-body');
  if (!body) return;
  const cacheKey = state.analyzer.selectedGameId || state.analyzer.analysis?.meta?.title || '';
  if (cacheKey && gameCoachCache.has(cacheKey)) {
    renderGameCoachResult(gameCoachCache.get(cacheKey));
    return;
  }
  const localAnalysis = cacheKey ? getCachedWebAnalysis(cacheKey) : null;
  if (localAnalysis?.coaching) {
    const wrapped = {
      coaching: localAnalysis.coaching,
      summary: localAnalysis.summary || null,
      cached: true,
      createdAt: localAnalysis.analyzedAt
    };
    gameCoachCache.set(cacheKey, wrapped);
    renderGameCoachResult(wrapped);
    return;
  }
  activeCoachRes = null;
  updateAnalyzeBtnState(false);
  setAnalyzerCoachMoments([]);
  body.innerHTML = `
    <p class="text-xs text-slate-400">
      Click <span class="text-emerald-300 font-semibold">Analyze Game</span> for Stockfish accuracy, move badges, and step-by-step AI insights on key moments.
    </p>
  `;
}

export function bindAiCoachEvents(onRenderAll) {
  window.addEventListener('chesshub:analyzer-game-changed', () => {
    resetGameCoachPanel();
  });

  window.addEventListener('chesshub:analyzer-ply-changed', () => {
    if (activeCoachRes) {
      renderContextualCoachPanel();
    }
  });

  window.addEventListener('chesshub:backend-analysis-ready', (ev) => {
    const { gameId, analysis, cached } = ev.detail || {};
    if (!gameId || !analysis?.coaching) return;
    const wrapped = {
      coaching: analysis.coaching,
      summary: analysis.summary || null,
      cached: Boolean(cached),
      createdAt: analysis.analyzedAt
    };
    gameCoachCache.set(gameId, wrapped);
    if (state.analyzer.selectedGameId === gameId) {
      renderGameCoachResult(wrapped);
    }
  });

  const weeklyBtn = document.getElementById('ai-weekly-btn');
  weeklyBtn?.addEventListener('click', async () => {
    if (weeklyBusy) return;
    const filtered = getFilteredGames();
    if (filtered.length === 0) {
      showToast('Sync at least one chess account before running the AI Coach', 'info');
      return;
    }

    weeklyBusy = true;
    const body = document.getElementById('ai-weekly-body');
    const origHtml = weeklyBtn.innerHTML;
    weeklyBtn.disabled = true;
    weeklyBtn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Analyzing...</span>`;
    if (body) {
      body.innerHTML = `<div class="text-xs text-slate-400 py-4 text-center">Reviewing your recent games, openings, and clock pacing…</div>`;
    }
    refreshIcons();

    try {
      const payload = buildWeeklyPayload();
      const res = await requestWeeklyAiCoach(payload);
      renderWeeklyCoachResult(res, onRenderAll);
      if (res?.cooldownActive) {
        showToast('Showing your saved weekly summary (refreshes every 24h)', 'info');
      }
    } catch (err) {
      const msg = err?.message || 'Unable to generate AI weekly summary';
      if (body) {
        body.innerHTML = `<div class="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-xl p-3">${escapeHtml(msg)}</div>`;
      }
      showToast(msg, 'error');
    } finally {
      weeklyBusy = false;
      weeklyBtn.disabled = false;
      weeklyBtn.innerHTML = origHtml;
      refreshIcons();
    }
  });

  const gameBtn = document.getElementById('ai-game-btn');
  gameBtn?.addEventListener('click', async () => {
    if (gameBusy) return;
    const payload = buildCurrentGamePayload();
    if (!payload || payload.plies.length === 0) {
      showToast('Load a game in the board analyzer first', 'info');
      return;
    }

    const forceReanalyze = gameBtn.dataset.analyzed === 'true';
    gameBusy = true;
    const body = document.getElementById('ai-game-body');
    gameBtn.disabled = true;
    gameBtn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>${forceReanalyze ? 'Re-analyzing…' : 'Analyzing…'}</span>`;
    if (body) {
      body.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">${forceReanalyze ? 'Running fresh Stockfish 19 + AI Coach…' : 'Checking saved analysis…'}</div>`;
    }
    refreshIcons();

    try {
      const cacheKey = state.analyzer.selectedGameId || state.analyzer.analysis?.meta?.title || '';
      const syncedGame = state.analyzer.selectedGameId
        ? getActiveSourceGames().find((g) => g.id === state.analyzer.selectedGameId)
        : null;
      let res = null;

      // Use unified backend Stockfish 19 + AI Key Moments Lambda (shared Aurora DSQL cache with mobile!)
      if (getCloudSession() && syncedGame && syncedGame.pgn) {
        if (body) {
          body.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">Running Stockfish 19 + AI Coach on backend…</div>`;
        }
        const backendRes = await requestBackendGameAnalysis({
          gameId: syncedGame.id,
          pgn: syncedGame.pgn,
          white: syncedGame.color === 'white' ? syncedGame.username : syncedGame.oppName,
          black: syncedGame.color === 'white' ? syncedGame.oppName : syncedGame.username,
          whiteElo: syncedGame.color === 'white' ? syncedGame.myRating : syncedGame.oppRating,
          blackElo: syncedGame.color === 'white' ? syncedGame.oppRating : syncedGame.myRating,
          userColor: syncedGame.color || 'white',
          result: syncedGame.result || '',
          timeClass: syncedGame.timeClass || '',
          openingName: syncedGame.openingName || '',
          force: forceReanalyze
        });
        if (backendRes?.analysis) {
          saveCachedWebAnalysis(syncedGame.id, backendRes.analysis);
          applyBackendGameAnalysis(backendRes.analysis);
          if (backendRes.analysis.coaching) {
            res = {
              coaching: backendRes.analysis.coaching,
              summary: backendRes.analysis.summary || null,
              cached: Boolean(backendRes.cached),
              createdAt: backendRes.analysis.analyzedAt
            };
          }
        }
      }

      if (!res && payload.gameId) {
        const saved = await fetchSavedGameAiCoach(payload.gameId).catch(() => null);
        if (saved?.coaching) {
          res = saved;
        }
      }

      if (!res) {
        const positions = state.analyzer.analysis?.positions || [];
        const enriched = await enrichPayloadWithStockfish(payload, positions, (done, total, stage) => {
          if (body) {
            const label = stage || 'Scanning game with Stockfish';
            body.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">${escapeHtml(label)} (${done}/${total})…</div>`;
          }
        });
        if (body) {
          body.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">Writing Stockfish-grounded coaching breakdown…</div>`;
        }
        res = await requestGameAiCoach(enriched);
      }

      if (cacheKey) gameCoachCache.set(cacheKey, res);
      renderGameCoachResult(res);
      if (res?.cached) {
        showToast('Loaded saved AI breakdown for this game', 'info');
      }
    } catch (err) {
      const msg = err?.message || 'Unable to coach this game right now';
      if (body) {
        body.innerHTML = `<div class="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-xl p-3">${escapeHtml(msg)}</div>`;
      }
      showToast(msg, 'error');
    } finally {
      gameBusy = false;
      gameBtn.disabled = false;
      updateAnalyzeBtnState(Boolean(activeCoachRes));
    }
  });
}
