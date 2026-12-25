// ============================================================================
// Today / Daily Breakdown Tab + Active Day Switcher + End-of-Day AI Coach
// ============================================================================

import { state, callbacks } from './state.js';
import {
  fetchSavedDailyAiCoach,
  getCloudSession,
  requestDailyAiCoach
} from './cloud.js';
import {
  buildEloDeltaMap,
  escapeHtml,
  getActiveSourceGames,
  pct,
  refreshIcons,
  showToast
} from './utils.js';
import {
  formatDuration,
  getBreakBetweenGamesMs,
  getGameTimeStats
} from './time-stats.js';
import {
  getGameReviewSummary,
  openGameInAnalyzer,
  replayAnalyzerPly,
  reviewGameByPgn,
  scanGameBrilliantsFast
} from './analyzer-ui.js';

const SESSION_GAP_MS = 45 * 60 * 1000;
const dailyCoachCache = new Map(); // dateIso -> { coaching, createdAt, loaded: true }
let selectedDayIso = null;
let dailyBusy = false;
let dayScanState = { running: false, mode: 'fast', doneGames: 0, totalGames: 0, cancelRequested: false };
let bound = false;

export function toLocalIsoDate(dateOrMs) {
  const d = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getTodayIso() {
  return toLocalIsoDate(new Date());
}

function parseLocalIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function shiftLocalIsoDate(iso, deltaDays) {
  const d = parseLocalIsoDate(iso);
  d.setDate(d.getDate() + deltaDays);
  return toLocalIsoDate(d);
}

function formatDayHeading(iso) {
  const today = getTodayIso();
  const yesterday = shiftLocalIsoDate(today, -1);
  const d = parseLocalIsoDate(iso);
  const formatted = d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined
  });
  if (iso === today) return `Today · ${formatted}`;
  if (iso === yesterday) return `Yesterday · ${formatted}`;
  return formatted;
}

function formatClockTime(ms) {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  });
}

function extractPliesFromPgn(pgn, maxPlies = 70) {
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

function getBaseGamesForDailyView() {
  // Respect account, timeClass, color, and rated filters, but NOT dateRange
  // so users can browse any day cleanly using the day switcher.
  const source = getActiveSourceGames();
  const { accountId, timeClass, color, rated } = state.filters;
  return source.filter((g) => {
    if (!g.endTime) return false;
    if (accountId !== 'all' && g.accountId !== accountId) return false;
    if (timeClass !== 'all' && g.timeClass !== timeClass) return false;
    if (color !== 'all' && g.color !== color) return false;
    if (rated === 'rated' && !g.rated) return false;
    if (rated === 'unrated' && g.rated) return false;
    return true;
  });
}

function findMostRecentActiveDay(games, { completedOnly = false } = {}) {
  const today = getTodayIso();
  let best = null;
  for (const g of games) {
    const iso = toLocalIsoDate(g.endTime);
    if (completedOnly && iso >= today) continue;
    if (!best || iso > best) best = iso;
  }
  return best;
}

function buildDailyStats(dayGames, deltaMap) {
  const chrono = [...dayGames].sort((a, b) => a.endTime - b.endTime);
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let netElo = 0;
  let totalSec = 0;
  let accSum = 0;
  let accCount = 0;
  let sessions = 0;
  let afterLossG = 0;
  let afterLossW = 0;
  let afterWinG = 0;
  let afterWinW = 0;

  const byColor = {
    white: { w: 0, d: 0, l: 0, netElo: 0, accSum: 0, accCount: 0, movesSum: 0, movesCount: 0 },
    black: { w: 0, d: 0, l: 0, netElo: 0, accSum: 0, accCount: 0, movesSum: 0, movesCount: 0 }
  };
  const byTimeClass = {};
  const openingsMap = new Map();
  const timeline = [];
  const winTerms = { checkmate: 0, resignation: 0, timeout: 0, other: 0 };
  const lossTerms = { checkmate: 0, resignation: 0, timeout: 0, other: 0 };
  const phases = {
    quick: { label: 'Quick (<20m)', w: 0, d: 0, l: 0 },
    middle: { label: 'Middlegame (20–40m)', w: 0, d: 0, l: 0 },
    endgame: { label: 'Endgame (40+m)', w: 0, d: 0, l: 0 }
  };

  let curWinStreak = 0;
  let bestWinStreak = 0;
  let curLossStreak = 0;
  let worstLossStreak = 0;
  let oppRatingSum = 0;
  let oppRatingCount = 0;
  let bestWinGame = null;

  let prev = null;
  for (const g of chrono) {
    const rk = g.result === 'win' ? 'w' : g.result === 'draw' ? 'd' : 'l';
    if (g.result === 'win') {
      wins++;
      curWinStreak++;
      curLossStreak = 0;
      if (curWinStreak > bestWinStreak) bestWinStreak = curWinStreak;
      const tKey = ['checkmate', 'resignation', 'timeout'].includes(g.termination) ? g.termination : 'other';
      winTerms[tKey]++;
      if (g.oppRating && (!bestWinGame || g.oppRating > (bestWinGame.oppRating || 0))) {
        bestWinGame = g;
      }
    } else if (g.result === 'draw') {
      draws++;
      curWinStreak = 0;
      curLossStreak = 0;
    } else {
      losses++;
      curLossStreak++;
      curWinStreak = 0;
      if (curLossStreak > worstLossStreak) worstLossStreak = curLossStreak;
      const tKey = ['checkmate', 'resignation', 'timeout'].includes(g.termination) ? g.termination : 'other';
      lossTerms[tKey]++;
    }

    const delta = deltaMap.get(g.id) ?? 0;
    netElo += delta;

    const cBucket = byColor[g.color] || byColor.white;
    cBucket[rk]++;
    if (g.rated) cBucket.netElo += delta;
    if (typeof g.myAccuracy === 'number') {
      cBucket.accSum += g.myAccuracy;
      cBucket.accCount++;
    }
    if (typeof g.moves === 'number' && g.moves > 0) {
      cBucket.movesSum += g.moves;
      cBucket.movesCount++;
      const pKey = g.moves < 20 ? 'quick' : g.moves <= 40 ? 'middle' : 'endgame';
      phases[pKey][rk]++;
    }
    if (typeof g.oppRating === 'number' && g.oppRating > 0) {
      oppRatingSum += g.oppRating;
      oppRatingCount++;
    }

    byTimeClass[g.timeClass] = (byTimeClass[g.timeClass] || 0) + 1;

    const ts = getGameTimeStats(g);
    if (ts && Number.isFinite(ts.totalSec)) totalSec += ts.totalSec;
    if (typeof g.myAccuracy === 'number') {
      accSum += g.myAccuracy;
      accCount++;
    }

    const opName = (g.openingName || 'Unknown Opening').split(':')[0].trim();
    const opKey = `${g.color}:${opName}`;
    const opEntry = openingsMap.get(opKey) || {
      color: g.color,
      name: opName,
      eco: g.eco || '',
      w: 0,
      d: 0,
      l: 0,
      g: 0,
      netElo: 0
    };
    opEntry.g++;
    opEntry[rk]++;
    if (g.rated) opEntry.netElo += delta;
    openingsMap.set(opKey, opEntry);

    let breakMs = null;
    let isNewSession = false;
    if (!prev) {
      sessions = 1;
      isNewSession = true;
    } else {
      breakMs = getBreakBetweenGamesMs(prev, g);
      if (breakMs <= SESSION_GAP_MS) {
        if (prev.result === 'loss') {
          afterLossG++;
          if (g.result === 'win') afterLossW++;
        } else if (prev.result === 'win') {
          afterWinG++;
          if (g.result === 'win') afterWinW++;
        }
      } else {
        sessions++;
        isNewSession = true;
      }
    }

    timeline.push({ game: g, delta, ts, breakMs, isNewSession });
    prev = g;
  }

  const ratedChrono = chrono.filter((g) => g.rated && g.myRating);
  const startRating = ratedChrono[0]?.myRating ?? null;
  const endRating = ratedChrono[ratedChrono.length - 1]?.myRating ?? null;
  const openings = [...openingsMap.values()].sort((a, b) => b.g - a.g);

  return {
    chrono,
    timeline,
    total: chrono.length,
    wins,
    draws,
    losses,
    winPct: chrono.length ? pct(wins, chrono.length) : 0,
    netElo,
    startRating,
    endRating,
    totalSec,
    avgAccuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : null,
    sessions,
    afterLossG,
    afterLossW,
    afterWinG,
    afterWinW,
    byColor,
    byTimeClass,
    openings,
    winTerms,
    lossTerms,
    phases,
    bestWinStreak,
    worstLossStreak,
    avgOppRating: oppRatingCount > 0 ? Math.round(oppRatingSum / oppRatingCount) : null,
    bestWinGame
  };
}

function buildDailyCoachPayload(dateIso, stats) {
  const withPgn = stats.chrono.filter((g) => g.pgn && g.pgn.trim().length > 10);
  const losses = withPgn.filter((g) => g.result === 'loss').slice(0, 4);
  const wins = withPgn.filter((g) => g.result === 'win').slice(0, 2);
  const notable = [...losses, ...wins].slice(0, 6);

  return {
    date: dateIso,
    localToday: getTodayIso(),
    dayLabel: formatDayHeading(dateIso),
    totalGames: stats.total,
    record: {
      wins: stats.wins,
      draws: stats.draws,
      losses: stats.losses,
      winPct: stats.winPct
    },
    netElo: stats.netElo,
    ratingRange: { start: stats.startRating, end: stats.endRating },
    totalMinutesPlayed: Math.round(stats.totalSec / 60),
    avgAccuracy: stats.avgAccuracy,
    sessions: stats.sessions,
    tilt: {
      afterWinPct: stats.afterWinG ? pct(stats.afterWinW, stats.afterWinG) : null,
      afterWinGames: stats.afterWinG,
      afterLossPct: stats.afterLossG ? pct(stats.afterLossW, stats.afterLossG) : null,
      afterLossGames: stats.afterLossG
    },
    byColor: stats.byColor,
    byTimeClass: stats.byTimeClass,
    topOpenings: stats.openings.slice(0, 6),
    notableGames: notable.map((g) => ({
      gameId: g.id,
      timeClass: g.timeClass,
      color: g.color,
      result: g.result,
      termination: g.termination,
      myRating: g.myRating,
      oppName: g.oppName,
      oppRating: g.oppRating,
      opening: `${g.eco || ''} ${g.openingName || ''}`.trim(),
      moves: g.moves,
      myAccuracy: g.myAccuracy ?? null,
      plies: extractPliesFromPgn(g.pgn, 64)
    }))
  };
}

function renderDailyCoachHtml(dateIso, stats, lastCompletedIso) {
  const todayIso = getTodayIso();
  const isComplete = dateIso < todayIso;

  if (!isComplete) {
    return `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-1">
          <div class="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-full px-2.5 py-0.5">
            <i data-lucide="clock" class="w-3.5 h-3.5"></i>
            Day in progress
          </div>
          <p class="text-xs sm:text-sm text-slate-300">
            Daily Coach unlocks automatically once today is complete. Switch to any past day to get an end-of-day coaching recap.
          </p>
        </div>
        ${
          lastCompletedIso
            ? `<button type="button" id="daily-jump-completed-btn" data-date="${lastCompletedIso}" class="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition cursor-pointer">
                 <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
                 Review ${escapeHtml(formatDayHeading(lastCompletedIso))}
               </button>`
            : ''
        }
      </div>
    `;
  }

  if (stats.total === 0) {
    return `
      <p class="text-xs sm:text-sm text-slate-400">
        No games matched your current filters on this day, so there is nothing to coach yet.
      </p>
    `;
  }

  const session = getCloudSession();
  if (!session) {
    return `
      <p class="text-xs sm:text-sm text-slate-400">
        Sign in with Google to generate and save your daily chess coaching recap.
      </p>
    `;
  }

  const cached = dailyCoachCache.get(dateIso);
  if (dailyBusy) {
    return `
      <div class="flex items-center gap-2.5 text-xs sm:text-sm text-emerald-300 py-2">
        <i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i>
        <span>Analyzing your games from ${escapeHtml(formatDayHeading(dateIso))}…</span>
      </div>
    `;
  }

  if (!cached || !cached.coaching) {
    return `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-1">
          <div class="text-sm font-semibold text-white">End-of-Day Coach Recap Ready</div>
          <p class="text-xs text-slate-400">
            Get a personalized breakdown of what worked, your main leak, tilt check, and one concrete focus for tomorrow — saved forever once generated.
          </p>
        </div>
        <button type="button" id="daily-coach-generate-btn" class="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer">
          <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
          Generate Daily Coach
        </button>
      </div>
    `;
  }

  const c = cached.coaching;
  const momentsHtml = Array.isArray(c.notableMoments) && c.notableMoments.length > 0
    ? `
      <div class="space-y-2 pt-2 border-t border-slate-800/80">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Key Moments</div>
        <div class="space-y-2">
          ${c.notableMoments
            .map(
              (m) => `
              <div class="rounded-xl bg-board-950/70 border border-slate-800 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div class="space-y-0.5 min-w-0">
                  <div class="text-xs font-semibold text-white">${escapeHtml(m.title || 'Key Moment')}</div>
                  <div class="text-xs text-slate-300 leading-relaxed">${escapeHtml(m.note || '')}</div>
                </div>
                ${
                  m.gameId
                    ? `<button type="button" class="daily-moment-jump shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 transition cursor-pointer" data-game-id="${escapeHtml(m.gameId)}" data-ply="${Number(m.ply) || 0}">
                         <i data-lucide="grid-3x3" class="w-3 h-3"></i>
                         ${escapeHtml(m.moveLabel || 'Inspect')}
                       </button>`
                    : ''
                }
              </div>`
            )
            .join('')}
        </div>
      </div>
    `
    : '';

  return `
    <div class="space-y-3">
      <div class="flex items-start justify-between gap-2">
        <div>
          <div class="text-sm sm:text-base font-bold text-white">${escapeHtml(c.headline || 'Daily Recap')}</div>
          <p class="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">${escapeHtml(c.summary || '')}</p>
        </div>
        <span class="shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Saved</span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div class="rounded-xl bg-emerald-500/5 border border-emerald-500/20 p-3">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 mb-1">What Worked</div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(c.whatWorked || '')}</p>
        </div>
        <div class="rounded-xl bg-rose-500/5 border border-rose-500/20 p-3">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-rose-400 mb-1">Main Leak</div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(c.mainLeak || '')}</p>
        </div>
        <div class="rounded-xl bg-amber-500/5 border border-amber-500/20 p-3">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-amber-300 mb-1">Pace &amp; Tilt</div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(c.tiltNote || '')}</p>
        </div>
        <div class="rounded-xl bg-sky-500/5 border border-sky-500/20 p-3">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-sky-300 mb-1">Next Session Focus</div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(c.tomorrowFocus || '')}</p>
        </div>
      </div>

      ${momentsHtml}
    </div>
  `;
}

async function ensureSavedDailyCoachLoaded(dateIso) {
  if (dateIso >= getTodayIso()) return;
  if (dailyCoachCache.has(dateIso)) return;
  if (!getCloudSession()) return;

  dailyCoachCache.set(dateIso, { coaching: null, loaded: true });
  try {
    const res = await fetchSavedDailyAiCoach(dateIso);
    if (res?.coaching) {
      dailyCoachCache.set(dateIso, {
        coaching: res.coaching,
        createdAt: res.createdAt || null,
        loaded: true
      });
      if (state.settings.activeTab === 'today' && selectedDayIso === dateIso) {
        renderTodayTab();
      }
    }
  } catch {
    // Allow retry if network failed
    dailyCoachCache.delete(dateIso);
  }
}

async function generateDailyCoachForSelectedDay() {
  if (dailyBusy || !selectedDayIso) return;
  const dateIso = selectedDayIso;
  if (dateIso >= getTodayIso()) {
    showToast('Daily Coach is available once the day is complete.', 'info');
    return;
  }

  const allGames = getBaseGamesForDailyView();
  const deltaMap = buildEloDeltaMap(getActiveSourceGames());
  const dayGames = allGames.filter((g) => toLocalIsoDate(g.endTime) === dateIso);
  if (dayGames.length === 0) return;

  const stats = buildDailyStats(dayGames, deltaMap);
  const payload = buildDailyCoachPayload(dateIso, stats);

  dailyBusy = true;
  renderTodayTab();
  try {
    const res = await requestDailyAiCoach(payload);
    if (res?.coaching) {
      dailyCoachCache.set(dateIso, {
        coaching: res.coaching,
        createdAt: res.createdAt || new Date().toISOString(),
        loaded: true
      });
      showToast(res.cached ? 'Loaded saved daily coaching' : 'Daily coaching ready!', 'success');
    } else {
      showToast('Could not generate daily coaching.', 'error');
    }
  } catch (err) {
    showToast(err?.message || 'Failed to generate daily coaching', 'error');
  } finally {
    dailyBusy = false;
    renderTodayTab();
  }
}

export function setSelectedDayIso(iso) {
  const today = getTodayIso();
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    selectedDayIso = today;
  } else {
    selectedDayIso = iso > today ? today : iso;
  }
  renderTodayTab();
}

export function bindTodayTabEvents() {
  if (bound) return;
  bound = true;

  document.getElementById('today-prev-day-btn')?.addEventListener('click', () => {
    const cur = selectedDayIso || getTodayIso();
    setSelectedDayIso(shiftLocalIsoDate(cur, -1));
  });

  document.getElementById('today-next-day-btn')?.addEventListener('click', () => {
    const cur = selectedDayIso || getTodayIso();
    const next = shiftLocalIsoDate(cur, 1);
    if (next <= getTodayIso()) setSelectedDayIso(next);
  });

  document.getElementById('today-date-input')?.addEventListener('change', (e) => {
    if (e.target.value) setSelectedDayIso(e.target.value);
  });

  document.getElementById('today-jump-today-btn')?.addEventListener('click', () => {
    setSelectedDayIso(getTodayIso());
  });

  document.getElementById('tab-today')?.addEventListener('click', (e) => {
    const genBtn = e.target.closest('#daily-coach-generate-btn');
    if (genBtn) {
      void generateDailyCoachForSelectedDay();
      return;
    }

    const jumpDateBtn = e.target.closest('#daily-jump-completed-btn, #today-jump-last-active-btn');
    if (jumpDateBtn) {
      const targetDate = jumpDateBtn.getAttribute('data-date');
      if (targetDate) setSelectedDayIso(targetDate);
      return;
    }

    const momentBtn = e.target.closest('.daily-moment-jump');
    if (momentBtn) {
      const gid = momentBtn.getAttribute('data-game-id');
      const ply = parseInt(momentBtn.getAttribute('data-ply') || '0', 10);
      const game = getActiveSourceGames().find((g) => g.id === gid);
      if (game) {
        openGameInAnalyzer(game, callbacks.renderAll);
        if (ply > 0) {
          setTimeout(() => replayAnalyzerPly(ply), 80);
        }
      }
      return;
    }

  const analyzeBtn = e.target.closest('.daily-analyze-game-btn');
    if (analyzeBtn) {
      const gid = analyzeBtn.getAttribute('data-game-id');
      const game = getActiveSourceGames().find((g) => g.id === gid);
      if (game) {
        openGameInAnalyzer(game, callbacks.renderAll);
      }
      return;
    }

    const fastScanBtn = e.target.closest('#daily-scan-fast-btn');
    if (fastScanBtn) {
      void scanSelectedDayGames('fast');
      return;
    }

    const fullScanBtn = e.target.closest('#daily-scan-moves-btn');
    if (fullScanBtn) {
      void scanSelectedDayGames('full');
      return;
    }

    const cancelScanBtn = e.target.closest('#daily-scan-cancel-btn');
    if (cancelScanBtn && dayScanState.running) {
      dayScanState.cancelRequested = true;
      renderTodayTab();
    }
  });
}

async function scanSelectedDayGames(mode = 'fast') {
  if (dayScanState.running || !selectedDayIso) return;
  const allGames = getBaseGamesForDailyView();
  const dayGames = allGames.filter(
    (g) => toLocalIsoDate(g.endTime) === selectedDayIso && g.pgn && g.pgn.trim().length > 10
  );
  const targets = dayGames.filter((g) => {
    const rev = getGameReviewSummary(g.id);
    if (!rev) return true;
    return mode === 'full' && Boolean(rev.fastOnly);
  });
  if (targets.length === 0) {
    showToast('All games on this day are already analyzed!', 'info');
    return;
  }

  dayScanState = {
    running: true,
    mode,
    doneGames: 0,
    totalGames: targets.length,
    cancelRequested: false
  };
  renderTodayTab();

  const concurrency = mode === 'fast' ? 4 : 3;
  let nextIdx = 0;
  let completed = 0;

  const runWorker = async () => {
    while (nextIdx < targets.length && !dayScanState.cancelRequested) {
      const g = targets[nextIdx++];
      const res =
        mode === 'fast'
          ? await scanGameBrilliantsFast(g, { depth: 11 })
          : await reviewGameByPgn(g, { depth: 10 });
      if (res) completed++;
      dayScanState.doneGames++;
      const label = document.getElementById('daily-scan-progress-text');
      if (label) {
        label.textContent =
          mode === 'fast'
            ? `Fast Brilliant scan: ${dayScanState.doneGames}/${targets.length} games`
            : `Full scan: ${dayScanState.doneGames}/${targets.length} games`;
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => runWorker()));
    if (dayScanState.cancelRequested) {
      showToast(`Stopped after scanning ${completed} game${completed === 1 ? '' : 's'}`, 'info');
    } else if (completed > 0) {
      showToast(
        mode === 'fast'
          ? `Fast Brilliant scan finished (${completed} game${completed === 1 ? '' : 's'})!`
          : `Full Stockfish scan finished (${completed} game${completed === 1 ? '' : 's'})!`,
        'success'
      );
    } else {
      showToast('Stockfish could not analyze these games right now', 'error');
    }
  } finally {
    dayScanState = { running: false, mode: 'fast', doneGames: 0, totalGames: 0, cancelRequested: false };
    renderTodayTab();
  }
}

export function renderTodayTab() {
  const container = document.getElementById('tab-today');
  if (!container) return;

  const todayIso = getTodayIso();
  if (!selectedDayIso) selectedDayIso = todayIso;
  if (selectedDayIso > todayIso) selectedDayIso = todayIso;

  const allGames = getBaseGamesForDailyView();
  const deltaMap = buildEloDeltaMap(getActiveSourceGames());
  const dayGames = allGames.filter((g) => toLocalIsoDate(g.endTime) === selectedDayIso);
  const stats = buildDailyStats(dayGames, deltaMap);
  const lastActiveIso = findMostRecentActiveDay(allGames);
  const lastCompletedIso = findMostRecentActiveDay(allGames, { completedOnly: true });

  // Header & Date Controls
  const headingEl = document.getElementById('today-day-heading');
  const dateInput = document.getElementById('today-date-input');
  const nextBtn = document.getElementById('today-next-day-btn');
  const jumpTodayBtn = document.getElementById('today-jump-today-btn');

  if (headingEl) headingEl.textContent = formatDayHeading(selectedDayIso);
  if (dateInput) {
    dateInput.max = todayIso;
    if (dateInput.value !== selectedDayIso) dateInput.value = selectedDayIso;
  }
  if (nextBtn) {
    const isToday = selectedDayIso >= todayIso;
    nextBtn.disabled = isToday;
    nextBtn.classList.toggle('opacity-40', isToday);
    nextBtn.classList.toggle('cursor-not-allowed', isToday);
  }
  if (jumpTodayBtn) {
    jumpTodayBtn.classList.toggle('hidden', selectedDayIso === todayIso);
  }

  // KPI Cards
  const recordEl = document.getElementById('today-kpi-record');
  const recordSubEl = document.getElementById('today-kpi-record-sub');
  const eloEl = document.getElementById('today-kpi-elo');
  const eloSubEl = document.getElementById('today-kpi-elo-sub');
  const timeEl = document.getElementById('today-kpi-time');
  const timeSubEl = document.getElementById('today-kpi-time-sub');
  const tiltEl = document.getElementById('today-kpi-tilt');
  const tiltSubEl = document.getElementById('today-kpi-tilt-sub');

  if (recordEl) recordEl.textContent = stats.total ? `${stats.wins}–${stats.draws}–${stats.losses}` : '0–0–0';
  if (recordSubEl) {
    recordSubEl.textContent = stats.total
      ? `${stats.winPct}% win rate · ${stats.total} game${stats.total === 1 ? '' : 's'}`
      : 'No games played';
  }

  if (eloEl && eloSubEl) {
    if (state.settings.zenMode) {
      eloEl.textContent = 'Zen';
      eloEl.className = 'text-2xl sm:text-3xl font-bold text-slate-300';
      eloSubEl.textContent = 'Ratings hidden';
    } else if (!stats.total) {
      eloEl.textContent = '—';
      eloEl.className = 'text-2xl sm:text-3xl font-bold text-slate-400';
      eloSubEl.textContent = 'No rated games';
    } else {
      const sign = stats.netElo > 0 ? '+' : '';
      eloEl.textContent = `${sign}${stats.netElo}`;
      eloEl.className = `text-2xl sm:text-3xl font-bold ${
        stats.netElo > 0 ? 'text-emerald-400' : stats.netElo < 0 ? 'text-rose-400' : 'text-slate-200'
      }`;
      eloSubEl.textContent =
        stats.startRating && stats.endRating
          ? `${stats.startRating} → ${stats.endRating}`
          : 'Unrated / mixed';
    }
  }

  if (timeEl) timeEl.textContent = stats.totalSec > 0 ? formatDuration(stats.totalSec) : '—';
  if (timeSubEl) {
    timeSubEl.textContent =
      stats.avgAccuracy !== null
        ? `Avg accuracy ${stats.avgAccuracy}%`
        : stats.total > 0
          ? `${stats.byColor.white.w + stats.byColor.white.d + stats.byColor.white.l}W / ${stats.byColor.black.w + stats.byColor.black.d + stats.byColor.black.l}B`
          : 'Time at the board';
  }

  if (tiltEl && tiltSubEl) {
    if (stats.afterLossG > 0) {
      const afterLossPct = pct(stats.afterLossW, stats.afterLossG);
      tiltEl.textContent = `${afterLossPct}%`;
      tiltSubEl.textContent = `After loss (${stats.afterLossW}/${stats.afterLossG}) · ${stats.sessions} sess`;
    } else {
      tiltEl.textContent = stats.sessions ? `${stats.sessions}` : '0';
      tiltSubEl.textContent = stats.sessions === 1 ? '1 session · no tilt streak' : `${stats.sessions} sessions`;
    }
  }

  // Daily Coach Card
  const coachBody = document.getElementById('today-daily-coach-body');
  if (coachBody) {
    coachBody.innerHTML = renderDailyCoachHtml(selectedDayIso, stats, lastCompletedIso);
  }
  if (selectedDayIso < todayIso && stats.total > 0) {
    void ensureSavedDailyCoachLoaded(selectedDayIso);
  }

  // Deep Daily Breakdown (White vs Black, Terminations, Phases, Momentum, Openings)
  const breakdownEl = document.getElementById('today-breakdown-strip');
  if (breakdownEl) {
    if (!stats.total) {
      breakdownEl.classList.add('hidden');
    } else {
      breakdownEl.classList.remove('hidden');
      const zen = Boolean(state.settings.zenMode);

      const renderColorCard = (side, label, dotClass) => {
        const c = stats.byColor[side];
        const total = c.w + c.d + c.l;
        const winP = total ? pct(c.w, total) : 0;
        const drawP = total ? pct(c.d, total) : 0;
        const lossP = total ? Math.max(0, 100 - winP - drawP) : 0;
        const avgAcc = c.accCount > 0 ? `${Math.round((c.accSum / c.accCount) * 10) / 10}%` : null;
        const avgMoves = c.movesCount > 0 ? Math.round(c.movesSum / c.movesCount) : null;
        const eloSign = c.netElo > 0 ? '+' : '';
        const eloColor = c.netElo > 0 ? 'text-emerald-400' : c.netElo < 0 ? 'text-rose-400' : 'text-slate-400';

        return `
          <div class="rounded-xl bg-board-950/70 border border-slate-800/90 p-3.5 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="w-3 h-3 rounded-full ${dotClass}"></span>
                <span class="text-sm font-bold text-white">${label}</span>
                <span class="text-xs text-slate-400">${total} game${total === 1 ? '' : 's'}</span>
              </div>
              <div class="flex items-center gap-2">
                ${
                  !zen && total > 0
                    ? `<span class="text-xs font-bold ${eloColor}">${eloSign}${c.netElo} Elo</span>`
                    : ''
                }
                <span class="text-sm font-bold ${winP >= 55 ? 'text-emerald-400' : winP <= 40 && total > 0 ? 'text-rose-400' : 'text-slate-200'}">${total ? `${winP}%` : '—'}</span>
              </div>
            </div>

            <div class="h-2 w-full rounded-full bg-slate-800/90 overflow-hidden flex">
              ${total ? `
                <div class="bg-emerald-500 h-full" style="width:${winP}%"></div>
                <div class="bg-slate-400 h-full" style="width:${drawP}%"></div>
                <div class="bg-rose-500 h-full" style="width:${lossP}%"></div>
              ` : ''}
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span class="font-semibold text-slate-200">${c.w}W – ${c.d}D – ${c.l}L</span>
              <div class="flex items-center gap-2">
                ${avgAcc ? `<span>Acc ${avgAcc}</span>` : ''}
                ${avgMoves ? `<span>Avg ${avgMoves} moves</span>` : ''}
              </div>
            </div>
          </div>
        `;
      };

      const renderTermPills = (terms, tone) => {
        const items = [
          ['Checkmate', terms.checkmate],
          ['Resign', terms.resignation],
          ['Timeout', terms.timeout],
          ['Other', terms.other]
        ].filter(([, n]) => n > 0);
        if (!items.length) return '<span class="text-xs text-slate-500">None</span>';
        const pillCls =
          tone === 'win'
            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
            : 'bg-rose-500/10 border-rose-500/25 text-rose-300';
        return items
          .map(
            ([lbl, n]) =>
              `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium ${pillCls}">${lbl} <strong class="font-bold">${n}</strong></span>`
          )
          .join('');
      };

      const phaseRows = ['quick', 'middle', 'endgame']
        .map((k) => {
          const p = stats.phases[k];
          const t = p.w + p.d + p.l;
          if (!t) return '';
          const wp = pct(p.w, t);
          return `
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="text-slate-300">${p.label}</span>
              <div class="flex items-center gap-2">
                <span class="text-slate-400">${p.w}-${p.d}-${p.l}</span>
                <span class="w-9 text-right font-semibold ${wp >= 55 ? 'text-emerald-400' : wp <= 40 ? 'text-rose-400' : 'text-slate-200'}">${wp}%</span>
              </div>
            </div>
          `;
        })
        .filter(Boolean)
        .join('');

      const openingRows = stats.openings
        .slice(0, 6)
        .map((op) => {
          const wp = op.g ? pct(op.w, op.g) : 0;
          const eloBadge =
            !zen && op.netElo !== 0
              ? `<span class="text-[11px] font-semibold ${op.netElo > 0 ? 'text-emerald-400' : 'text-rose-400'}">${op.netElo > 0 ? '+' : ''}${op.netElo}</span>`
              : '';
          return `
            <div class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-board-950/70 border border-slate-800 text-xs text-slate-200">
              <span class="w-2 h-2 rounded-full shrink-0 ${op.color === 'white' ? 'bg-white' : 'bg-slate-600 border border-slate-400'}"></span>
              <span class="truncate max-w-[150px]">${escapeHtml(op.name)}</span>
              <span class="text-slate-400 font-semibold">${op.w}-${op.d}-${op.l}</span>
              <span class="text-[11px] ${wp >= 55 ? 'text-emerald-400' : wp <= 40 ? 'text-rose-400' : 'text-slate-400'}">(${wp}%)</span>
              ${eloBadge}
            </div>
          `;
        })
        .join('');

      const afterWinPct = stats.afterWinG ? `${pct(stats.afterWinW, stats.afterWinG)}% (${stats.afterWinW}/${stats.afterWinG})` : '—';
      const afterLossPct = stats.afterLossG ? `${pct(stats.afterLossW, stats.afterLossG)}% (${stats.afterLossW}/${stats.afterLossG})` : '—';

      // Aggregate Stockfish move quality counts across reviewed games for this day (player's own moves)
      const moveTotals = { brilliant: 0, great: 0, best: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 };
      let brilliantScannedCount = 0;
      let fullReviewedCount = 0;
      let scannableCount = 0;
      for (const g of stats.chrono) {
        if (g.pgn && g.pgn.trim().length > 10) scannableCount++;
        const rev = getGameReviewSummary(g.id);
        const sideCounts = rev?.countsBySide?.[g.color];
        if (sideCounts) {
          brilliantScannedCount++;
          moveTotals.brilliant += sideCounts.brilliant || 0;
          if (!rev.fastOnly) {
            fullReviewedCount++;
            moveTotals.great += sideCounts.great || 0;
            moveTotals.best += sideCounts.best || 0;
            moveTotals.inaccuracy += sideCounts.inaccuracy || 0;
            moveTotals.mistake += sideCounts.mistake || 0;
            moveTotals.miss += sideCounts.miss || 0;
            moveTotals.blunder += sideCounts.blunder || 0;
          }
        }
      }
      const unfastCount = Math.max(0, scannableCount - brilliantScannedCount);
      const unfullCount = Math.max(0, scannableCount - fullReviewedCount);

      const moveQualityTiles = [
        { key: 'brilliant', sym: '!!', label: 'Brilliant', cls: 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200', ready: brilliantScannedCount > 0 },
        { key: 'great', sym: '!', label: 'Great', cls: 'bg-blue-500/15 border-blue-400/35 text-blue-200', ready: fullReviewedCount > 0 },
        { key: 'best', sym: '★', label: 'Best', cls: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300', ready: fullReviewedCount > 0 },
        { key: 'inaccuracy', sym: '?!', label: 'Inacc.', cls: 'bg-sky-500/10 border-sky-500/25 text-sky-300', ready: fullReviewedCount > 0 },
        { key: 'mistake', sym: '?', label: 'Mistakes', cls: 'bg-amber-500/10 border-amber-500/25 text-amber-300', ready: fullReviewedCount > 0 },
        { key: 'blunder', sym: '??', label: 'Blunders', cls: 'bg-rose-500/15 border-rose-500/30 text-rose-300', ready: fullReviewedCount > 0 }
      ]
        .map(
          (t) => `
          <div class="rounded-xl border px-2.5 py-2 text-center ${t.cls}">
            <div class="text-base font-extrabold leading-tight">${t.ready ? moveTotals[t.key] : '—'}</div>
            <div class="text-[10px] font-semibold opacity-90 mt-0.5">${t.sym} ${t.label}</div>
          </div>`
        )
        .join('');

      const scanActionHtml = dayScanState.running
        ? `<div class="flex items-center gap-2">
             <span id="daily-scan-progress-text" class="text-[11px] font-mono text-cyan-300">
               ${dayScanState.mode === 'fast' ? 'Fast Brilliant scan' : 'Full scan'}: ${dayScanState.doneGames}/${dayScanState.totalGames} games
             </span>
             <button type="button" id="daily-scan-cancel-btn" class="px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer">
               ${dayScanState.cancelRequested ? 'Stopping…' : 'Stop'}
             </button>
           </div>`
        : `<div class="flex flex-wrap items-center gap-2">
             ${
               unfastCount > 0
                 ? `<button type="button" id="daily-scan-fast-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/35 transition cursor-pointer">
                      <i data-lucide="zap" class="w-3.5 h-3.5"></i>
                      Fast Brilliant Scan (${unfastCount})
                    </button>`
                 : ''
             }
             ${
               unfullCount > 0
                 ? `<button type="button" id="daily-scan-moves-btn" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer">
                      <i data-lucide="cpu" class="w-3.5 h-3.5"></i>
                      Full Scan (${unfullCount})
                    </button>`
                 : `<span class="text-[11px] font-semibold text-emerald-400">All ${fullReviewedCount} games fully scanned</span>`
             }
           </div>`;

      breakdownEl.innerHTML = `
        <!-- White vs Black -->
        <div class="glass-card rounded-2xl p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-bold text-white">White vs Black</h3>
            <span class="text-[11px] text-slate-400">Win / Draw / Loss split</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${renderColorCard('white', 'As White', 'bg-white border border-slate-300')}
            ${renderColorCard('black', 'As Black', 'bg-slate-700 border border-slate-400')}
          </div>
        </div>

        <!-- Move Quality (Stockfish Brilliant / Great / Blunders) -->
        <div class="glass-card rounded-2xl p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-bold text-white">Move Quality (Your Moves)</h3>
              <p class="text-[11px] text-slate-400">${brilliantScannedCount}/${scannableCount} checked for !! · ${fullReviewedCount}/${scannableCount} full scan · cached locally</p>
            </div>
            ${scanActionHtml}
          </div>
          <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
            ${moveQualityTiles}
          </div>
        </div>

        <!-- How Games Ended & Game Length -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="glass-card rounded-2xl p-4 space-y-3">
            <h3 class="text-sm font-bold text-white">How Games Ended</h3>
            <div class="space-y-2.5">
              <div class="space-y-1">
                <div class="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">Wins (${stats.wins})</div>
                <div class="flex flex-wrap gap-1.5">${renderTermPills(stats.winTerms, 'win')}</div>
              </div>
              <div class="space-y-1">
                <div class="text-[11px] font-semibold uppercase tracking-wider text-rose-400">Losses (${stats.losses})</div>
                <div class="flex flex-wrap gap-1.5">${renderTermPills(stats.lossTerms, 'loss')}</div>
              </div>
            </div>
          </div>

          <div class="glass-card rounded-2xl p-4 space-y-3">
            <h3 class="text-sm font-bold text-white">Phase &amp; Momentum</h3>
            <div class="space-y-2">
              ${phaseRows || '<p class="text-xs text-slate-500">Move counts unavailable</p>'}
            </div>
            <div class="pt-2.5 border-t border-slate-800/80 grid grid-cols-2 gap-2 text-[11px]">
              <div class="rounded-lg bg-board-950/60 border border-slate-800/80 px-2.5 py-1.5">
                <div class="text-slate-400">Streaks</div>
                <div class="text-slate-200 font-semibold mt-0.5">${stats.bestWinStreak}W best · ${stats.worstLossStreak}L worst</div>
              </div>
              <div class="rounded-lg bg-board-950/60 border border-slate-800/80 px-2.5 py-1.5">
                <div class="text-slate-400">Momentum (≤45m)</div>
                <div class="text-slate-200 font-semibold mt-0.5">W→ ${afterWinPct} · L→ ${afterLossPct}</div>
              </div>
            </div>
            ${
              !zen && (stats.avgOppRating || stats.bestWinGame)
                ? `<div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
                     ${stats.avgOppRating ? `<span>Avg opponent: <strong class="text-slate-200">${stats.avgOppRating}</strong></span>` : ''}
                     ${
                       stats.bestWinGame
                         ? `<button type="button" class="daily-analyze-game-btn inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-semibold cursor-pointer" data-game-id="${escapeHtml(stats.bestWinGame.id)}">
                              Best win: ${escapeHtml(stats.bestWinGame.oppName)} (${stats.bestWinGame.oppRating}) →
                            </button>`
                         : ''
                     }
                   </div>`
                : ''
            }
          </div>
        </div>

        <!-- Top Openings -->
        ${
          openingRows
            ? `<div class="glass-card rounded-2xl p-4 space-y-2.5">
                 <div class="flex items-center justify-between">
                   <h3 class="text-sm font-bold text-white">Openings Today</h3>
                   <span class="text-[11px] text-slate-400">Color · W-D-L · Win%${zen ? '' : ' · Net Elo'}</span>
                 </div>
                 <div class="flex flex-wrap gap-2">${openingRows}</div>
               </div>`
            : ''
        }
      `;
    }
  }

  // Chronological Game Timeline
  const listEl = document.getElementById('today-games-list');
  if (listEl) {
    if (!stats.total) {
      listEl.innerHTML = `
        <div class="text-center py-8 space-y-3">
          <p class="text-sm text-slate-400">No games recorded on ${escapeHtml(formatDayHeading(selectedDayIso))}.</p>
          ${
            lastActiveIso && lastActiveIso !== selectedDayIso
              ? `<button type="button" id="today-jump-last-active-btn" data-date="${lastActiveIso}" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition cursor-pointer">
                   <i data-lucide="calendar-clock" class="w-3.5 h-3.5"></i>
                   Jump to last active day (${escapeHtml(formatDayHeading(lastActiveIso))})
                 </button>`
              : ''
          }
        </div>
      `;
    } else {
      const descTimeline = [...stats.timeline].reverse();
      listEl.innerHTML = descTimeline
        .map(({ game: g, delta, ts, breakMs, isNewSession }, idx) => {
          const resBadge =
            g.result === 'win'
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : g.result === 'draw'
                ? 'bg-slate-500/15 text-slate-300 border-slate-500/30'
                : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
          const deltaText =
            state.settings.zenMode || !g.rated
              ? ''
              : `<span class="text-xs font-semibold ${delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-rose-400' : 'text-slate-400'}">${delta > 0 ? '+' : ''}${delta}</span>`;
          const gameRev = getGameReviewSummary(g.id)?.countsBySide?.[g.color] || null;
          const gameMoveBadges = gameRev
            ? [
                gameRev.brilliant > 0
                  ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40">!! ${gameRev.brilliant}</span>`
                  : '',
                gameRev.great > 0
                  ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-500/20 text-blue-200 border border-blue-400/40">! ${gameRev.great}</span>`
                  : '',
                gameRev.blunder > 0
                  ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/35">?? ${gameRev.blunder}</span>`
                  : ''
              ]
                .filter(Boolean)
                .join('')
            : '';
          // In descending order, a session break divider sits right below the first game of a newer session
          const dividerAfter =
            idx < descTimeline.length - 1 && isNewSession && breakMs !== null
              ? `<div class="flex items-center gap-2 py-1 text-[11px] text-slate-500">
                   <div class="h-px flex-1 bg-slate-800"></div>
                   <span>New session · ${formatDuration(Math.round(breakMs / 1000))} break</span>
                   <div class="h-px flex-1 bg-slate-800"></div>
                 </div>`
              : '';
          return `
            <div class="rounded-xl bg-board-950/70 border border-slate-800/90 p-3 flex items-center justify-between gap-3">
              <div class="min-w-0 space-y-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0 ${g.color === 'white' ? 'bg-white border border-slate-300' : 'bg-slate-700 border border-slate-400'}" title="${g.color === 'white' ? 'Played White' : 'Played Black'}"></span>
                  <span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold uppercase border ${resBadge}">${escapeHtml(g.result)}</span>
                  ${deltaText}
                  <span class="text-xs font-semibold text-white truncate">vs ${escapeHtml(g.oppName || 'Opponent')}</span>
                  ${!state.settings.zenMode && g.oppRating ? `<span class="text-[11px] text-slate-400">(${g.oppRating})</span>` : ''}
                  ${gameMoveBadges}
                </div>
                <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                  <span>${escapeHtml(formatClockTime(g.endTime))}</span>
                  <span>·</span>
                  <span class="uppercase">${escapeHtml(g.timeClass)}</span>
                  ${g.termination && g.termination !== 'draw' && g.termination !== 'other' ? `<span>·</span><span class="capitalize">${escapeHtml(g.termination)}</span>` : ''}
                  <span>·</span>
                  <span class="truncate max-w-[180px]">${escapeHtml((g.openingName || '').split(':')[0] || 'Opening')}</span>
                  ${ts?.totalSec ? `<span>· ${formatDuration(ts.totalSec)}</span>` : ''}
                  ${typeof g.myAccuracy === 'number' ? `<span>· ${g.myAccuracy}% acc</span>` : ''}
                </div>
              </div>
              <button type="button" class="daily-analyze-game-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer" data-game-id="${escapeHtml(g.id)}">
                <i data-lucide="grid-3x3" class="w-3.5 h-3.5"></i>
                Analyze
              </button>
            </div>
            ${dividerAfter}
          `;
        })
        .join('');
    }
  }

  refreshIcons();
}
