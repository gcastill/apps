// ============================================================================
// AI Chess Coach (Gemini via AWS Backend) — Weekly Summary & Per-Game Board Coach
// ============================================================================

import { state } from './state.js';
import {
  fetchSavedWeeklyAiCoach,
  requestGameAiCoach,
  requestWeeklyAiCoach
} from './cloud.js';
import {
  computeSummary,
  escapeHtml,
  getActiveSourceGames,
  getFilteredGames,
  pct,
  refreshIcons,
  showToast
} from './utils.js';
import { getGameTimeStats } from './time-stats.js';
import { jumpToAnalyzerPly, openGameInAnalyzer } from './analyzer-ui.js';

let weeklyBusy = false;
let gameBusy = false;
const gameCoachCache = new Map();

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

  // Tilt detection (consecutive games <= 45 min apart)
  let afterWinG = 0;
  let afterWinW = 0;
  let afterLossG = 0;
  let afterLossW = 0;
  for (let i = 1; i < chrono.length; i++) {
    if (chrono[i].endTime - chrono[i - 1].endTime <= 45 * 60000) {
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
  const model = res?.model || 'gemini-3.5-flash-lite';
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
        <span class="px-2 py-0.5 rounded-full border border-slate-700/80 bg-board-950/70 font-mono text-[10px] text-slate-300">${escapeHtml(model)}</span>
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

function renderGameCoachResult(res) {
  const coaching = res?.coaching || res;
  if (!coaching) return;
  const body = document.getElementById('ai-game-body');
  if (!body) return;

  const tagStyle = {
    blunder: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    mistake: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    inaccuracy: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    turning_point: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
    brilliant: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
  };

  const momentsHtml = (coaching.keyMoments || [])
    .map(
      (m, idx) => `
      <button type="button" data-ai-ply="${Number(m.ply) || 0}" data-ai-moment-idx="${idx}" class="w-full text-left rounded-xl border border-slate-800 hover:border-emerald-500/50 bg-board-950/75 hover:bg-board-900 p-3 transition cursor-pointer space-y-1">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="px-1.5 py-0.5 rounded font-mono text-[11px] font-bold bg-emerald-500/15 text-emerald-300 shrink-0">${escapeHtml(m.moveLabel)}</span>
            <span class="text-xs font-bold text-white truncate">${escapeHtml(m.title)}</span>
          </div>
          <span class="px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase shrink-0 ${tagStyle[m.tag] || tagStyle.turning_point}">${escapeHtml(String(m.tag || '').replace('_', ' '))}</span>
        </div>
        <p class="text-xs text-slate-300 leading-relaxed">${escapeHtml(m.explanation)}</p>
        <p class="text-[11px] text-emerald-300 font-medium">Better idea: ${escapeHtml(m.betterIdea)}</p>
      </button>`
    )
    .join('');

  body.innerHTML = `
    <div class="space-y-3">
      ${buildCoachMetaBar(res, false)}
      <div class="rounded-xl bg-board-950/70 border border-slate-800 p-3 space-y-1">
        <div class="text-xs font-bold text-white">${escapeHtml(coaching.verdict)}</div>
        <p class="text-xs text-slate-400 leading-relaxed">${escapeHtml(coaching.openingReview)}</p>
      </div>
      <div class="space-y-2">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Click any turning point to jump the board</div>
        ${momentsHtml}
      </div>
      <div class="rounded-xl bg-emerald-950/30 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-200">
        <span class="font-bold text-emerald-300">Takeaway:</span> ${escapeHtml(coaching.takeaway)}
      </div>
    </div>
  `;

  body.querySelectorAll('[data-ai-ply]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ply = Number(btn.getAttribute('data-ai-ply'));
      body.querySelectorAll('[data-ai-ply]').forEach((b) => {
        b.classList.toggle('border-emerald-500', b === btn);
        b.classList.toggle('bg-emerald-950/20', b === btn);
      });
      jumpToAnalyzerPly(ply);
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
  body.innerHTML = `
    <p class="text-xs text-slate-400">
      Click <span class="text-emerald-300 font-semibold">Coach This Game</span> for a Gemini breakdown with clickable turning points that jump this board straight to each critical move.
    </p>
  `;
}

export function bindAiCoachEvents(onRenderAll) {
  window.addEventListener('chesshub:analyzer-game-changed', () => {
    resetGameCoachPanel();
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
      body.innerHTML = `<div class="text-xs text-slate-400 py-4 text-center">Gemini is reviewing your recent games, openings, and clock pacing…</div>`;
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

    gameBusy = true;
    const body = document.getElementById('ai-game-body');
    const origHtml = gameBtn.innerHTML;
    gameBtn.disabled = true;
    gameBtn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Coaching...</span>`;
    if (body) {
      body.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">Gemini is stepping through this game to find key turning points…</div>`;
    }
    refreshIcons();

    try {
      const res = await requestGameAiCoach(payload);
      const cacheKey = state.analyzer.selectedGameId || state.analyzer.analysis?.meta?.title || '';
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
      gameBtn.innerHTML = origHtml;
      refreshIcons();
    }
  });
}
