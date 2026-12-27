// ============================================================================
// Vs / Rivals Tab — Head-to-Head Record Against Frequent Opponents + AI Scouting
// ============================================================================

import { state, callbacks } from './state.js';
import { getCloudSession, requestRivalAiCoach } from './cloud.js';
import {
  escapeHtml,
  formatDateShort,
  getFilteredGames,
  pct,
  refreshIcons,
  showToast
} from './utils.js';
import { openGameInAnalyzer } from './analyzer-ui.js';

const RIVAL_CACHE_KEY = 'chess_stats_hub_rival_coach_v3';
let selectedOppKey = null;
let vsSearch = '';
let vsMinGames = 2;
let vsSort = 'games'; // 'games' | 'recent' | 'best' | 'toughest'
let rivalBusy = false;
let bound = false;

function loadRivalCache() {
  try {
    const raw = localStorage.getItem(RIVAL_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getCachedRivalReport(oppKey) {
  if (!oppKey) return null;
  const store = loadRivalCache();
  return store[oppKey] || null;
}

function saveCachedRivalReport(oppKey, report) {
  if (!oppKey || !report) return;
  const store = loadRivalCache();
  store[oppKey] = report;
  try {
    localStorage.setItem(RIVAL_CACHE_KEY, JSON.stringify(store));
  } catch {}
}

function extractPliesFromPgn(pgn, maxPlies = 60) {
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
      moveLabel: `${Math.floor(idx / 2) + 1}${idx % 2 === 0 ? '.' : '...'} ${san}`,
      san
    }));
}

function buildRivalsList(games) {
  const map = new Map();
  for (const g of games) {
    const rawName = (g.oppName || '').trim();
    if (!rawName) continue;
    const key = rawName.toLowerCase();
    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        name: rawName,
        platforms: new Set(),
        games: [],
        wins: 0,
        draws: 0,
        losses: 0,
        whiteW: 0,
        whiteD: 0,
        whiteL: 0,
        blackW: 0,
        blackD: 0,
        blackL: 0,
        latestTime: 0,
        latestOppRating: null
      };
      map.set(key, entry);
    }
    entry.games.push(g);
    if (g.platform) entry.platforms.add(g.platform);
    if (g.result === 'win') entry.wins++;
    else if (g.result === 'draw') entry.draws++;
    else entry.losses++;

    if (g.color === 'white') {
      if (g.result === 'win') entry.whiteW++;
      else if (g.result === 'draw') entry.whiteD++;
      else entry.whiteL++;
    } else {
      if (g.result === 'win') entry.blackW++;
      else if (g.result === 'draw') entry.blackD++;
      else entry.blackL++;
    }

    if ((g.endTime || 0) >= entry.latestTime) {
      entry.latestTime = g.endTime || 0;
      entry.name = rawName;
      if (g.oppRating) entry.latestOppRating = g.oppRating;
    }
  }

  const list = [];
  for (const r of map.values()) {
    r.games.sort((a, b) => (b.endTime || 0) - (a.endTime || 0));
    r.total = r.games.length;
    r.scorePct = r.total > 0 ? ((r.wins + 0.5 * r.draws) / r.total) * 100 : 0;
    // Current streak vs this opponent
    let streakType = r.games[0]?.result || null;
    let streakLen = 0;
    for (const g of r.games) {
      if (g.result === streakType) streakLen++;
      else break;
    }
    r.streakType = streakType;
    r.streakLen = streakLen;
    list.push(r);
  }
  return list;
}

function buildRivalAiPayload(rival) {
  const openingsMap = new Map();
  const termMap = { userWins: {}, userLosses: {} };
  for (const g of rival.games) {
    const userColor = g.color === 'black' ? 'black' : 'white';
    const opponentColor = userColor === 'white' ? 'black' : 'white';
    const opKey = `${userColor}:${g.openingName || 'Unknown'}`;
    const cur = openingsMap.get(opKey) || {
      userColor,
      opponentColor,
      opening: g.openingName || 'Unknown',
      userWins: 0,
      draws: 0,
      userLosses: 0
    };
    if (g.result === 'win') cur.userWins++;
    else if (g.result === 'draw') cur.draws++;
    else cur.userLosses++;
    openingsMap.set(opKey, cur);

    if (g.result === 'win') {
      const t = g.termination || 'other';
      termMap.userWins[t] = (termMap.userWins[t] || 0) + 1;
    } else if (g.result === 'loss') {
      const t = g.termination || 'other';
      termMap.userLosses[t] = (termMap.userLosses[t] || 0) + 1;
    }
  }

  const topOpenings = Array.from(openingsMap.values())
    .sort((a, b) => b.userWins + b.draws + b.userLosses - (a.userWins + a.draws + a.userLosses))
    .slice(0, 8);

  // Prioritize losses (up to 6) + recent wins/draws (up to 4) so the AI always sees the exact games that cost the user
  const lossGames = rival.games.filter((g) => g.result === 'loss').slice(0, 6);
  const otherGames = rival.games.filter((g) => g.result !== 'loss').slice(0, Math.max(4, 10 - lossGames.length));
  const selectedForAi = [...lossGames, ...otherGames].slice(0, 10);

  const sampleGames = selectedForAi.map((g) => {
    const userColor = g.color === 'black' ? 'black' : 'white';
    const opponentColor = userColor === 'white' ? 'black' : 'white';
    return {
      gameId: g.id,
      date: formatDateShort(g.endTime),
      userColor,
      opponentColor,
      whitePlayer: userColor === 'white' ? 'USER' : rival.name,
      blackPlayer: userColor === 'black' ? 'USER' : rival.name,
      userResult: g.result,
      termination: g.termination,
      timeClass: g.timeClass,
      opening: g.openingName,
      userRating: g.myRating,
      opponentRating: g.oppRating,
      movesCount: g.moves,
      plies: extractPliesFromPgn(g.pgn, 50)
    };
  });

  return {
    opponent: rival.name,
    totalGames: rival.total,
    userRecordVsOpponent: {
      userWins: rival.wins,
      draws: rival.draws,
      userLosses: rival.losses,
      userScorePct: Math.round(rival.scorePct * 10) / 10
    },
    userAsWhite: { userWins: rival.whiteW, draws: rival.whiteD, userLosses: rival.whiteL },
    userAsBlack: { userWins: rival.blackW, draws: rival.blackD, userLosses: rival.blackL },
    currentStreak: rival.streakType ? `${rival.streakType[0].toUpperCase()}${rival.streakLen}` : '',
    terminations: termMap,
    topOpenings,
    recentGames: sampleGames
  };
}

function renderRivalScoutingBody(rival, savedReport) {
  const bodyEl = document.getElementById('vs-ai-body');
  const btnEl = document.getElementById('vs-ai-btn');
  if (!bodyEl) return;

  const coaching = savedReport?.coaching || null;
  if (!coaching) {
    if (btnEl) {
      btnEl.innerHTML = `<i data-lucide="sparkles" class="w-3.5 h-3.5"></i><span>AI Scouting Report</span>`;
      btnEl.className =
        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer';
    }
    bodyEl.innerHTML = `
      <p class="text-xs text-slate-400">
        Click <span class="text-emerald-300 font-semibold">AI Scouting Report</span> to analyze your ${rival.total} game${rival.total === 1 ? '' : 's'} vs <strong class="text-slate-200">${escapeHtml(rival.name)}</strong> for recurring habits, leaks, and a White/Black game plan.
      </p>
    `;
    refreshIcons();
    return;
  }

  if (btnEl) {
    btnEl.innerHTML = `<i data-lucide="rotate-ccw" class="w-3 h-3"></i><span>Refresh</span>`;
    btnEl.className =
      'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-board-950 hover:bg-slate-800 text-slate-300 border border-slate-700 transition cursor-pointer';
  }

  const habitsHtml = (coaching.opponentHabits || [])
    .map((h) => `<li class="text-xs text-slate-300 leading-relaxed">• ${escapeHtml(h)}</li>`)
    .join('');
  const leaksHtml = (coaching.yourLeaks || [])
    .map((l) => `<li class="text-xs text-slate-300 leading-relaxed">• ${escapeHtml(l)}</li>`)
    .join('');

  const gamesById = new Map(rival.games.map((g) => [g.id, g]));
  const examplesHtml = (coaching.keyExamples || [])
    .map((ex) => {
      const hasJump = Boolean(ex.gameId && gamesById.has(ex.gameId));
      return `
        <div ${hasJump ? `data-vs-jump-game="${escapeHtml(ex.gameId)}" data-vs-jump-ply="${Number(ex.ply) || 0}" role="button" tabindex="0"` : ''} class="rounded-xl border border-slate-800 ${hasJump ? 'hover:border-emerald-500/50 cursor-pointer' : ''} bg-board-950/80 p-2.5 space-y-1 transition">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-white">${escapeHtml(ex.title)}</span>
            ${ex.moveLabel ? `<span class="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-emerald-500/15 text-emerald-300 shrink-0">${escapeHtml(ex.moveLabel)}</span>` : ''}
          </div>
          <p class="text-xs text-slate-300 leading-relaxed">${escapeHtml(ex.note)}</p>
        </div>
      `;
    })
    .join('');

  bodyEl.innerHTML = `
    <div class="space-y-3">
      <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3 space-y-1">
        <div class="text-xs font-bold text-emerald-300">${escapeHtml(coaching.headline)}</div>
        <p class="text-xs text-slate-300 leading-relaxed">${escapeHtml(coaching.verdict)}</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3 space-y-1.5">
          <div class="text-[10px] font-bold uppercase tracking-wider text-sky-400">Opponent Tendencies</div>
          <ul class="space-y-1">${habitsHtml}</ul>
        </div>
        <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3 space-y-1.5">
          <div class="text-[10px] font-bold uppercase tracking-wider text-rose-400">Your Leaks in This Matchup</div>
          <ul class="space-y-1">${leaksHtml}</ul>
        </div>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <div class="rounded-xl bg-emerald-950/20 border border-emerald-500/25 p-3 space-y-1">
          <div class="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Game Plan as White</div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(coaching.gamePlanWhite)}</p>
        </div>
        <div class="rounded-xl bg-emerald-950/20 border border-emerald-500/25 p-3 space-y-1">
          <div class="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Game Plan as Black</div>
          <p class="text-xs text-slate-200 leading-relaxed">${escapeHtml(coaching.gamePlanBlack)}</p>
        </div>
      </div>
      ${examplesHtml ? `<div class="space-y-1.5"><div class="text-[10px] font-bold uppercase tracking-wider text-rose-400">Key Moments That Cost You Games (Click to open on board)</div>${examplesHtml}</div>` : ''}
    </div>
  `;

  bodyEl.querySelectorAll('[data-vs-jump-game]').forEach((card) => {
    card.addEventListener('click', () => {
      const gid = card.getAttribute('data-vs-jump-game');
      const ply = Number(card.getAttribute('data-vs-jump-ply')) || 0;
      const g = gamesById.get(gid);
      if (g) openGameInAnalyzer(g, callbacks.renderAll, ply);
    });
  });

  refreshIcons();
}

function renderRivalDetail(rival) {
  const detailEl = document.getElementById('vs-detail-panel');
  if (!detailEl) return;

  if (!rival) {
    detailEl.innerHTML = `
      <div class="glass-card rounded-2xl p-8 text-center space-y-2">
        <i data-lucide="swords" class="w-8 h-8 text-slate-600 mx-auto"></i>
        <div class="text-sm font-semibold text-slate-300">Select an opponent</div>
        <p class="text-xs text-slate-500">Pick any rival on the left to inspect your head-to-head record, openings, and AI scouting report.</p>
      </div>
    `;
    refreshIcons();
    return;
  }

  const zen = state.settings.zenMode;
  const whiteGames = rival.games.filter((g) => g.color === 'white');
  const blackGames = rival.games.filter((g) => g.color === 'black');
  const whiteTotal = whiteGames.length;
  const blackTotal = blackGames.length;
  const whiteScorePct = whiteTotal > 0 ? ((rival.whiteW + 0.5 * rival.whiteD) / whiteTotal) * 100 : 0;
  const blackScorePct = blackTotal > 0 ? ((rival.blackW + 0.5 * rival.blackD) / blackTotal) * 100 : 0;

  const summarizeEndings = (list, resType) => {
    const counts = {};
    for (const g of list) {
      if (g.result !== resType) continue;
      const t = g.termination || 'other';
      counts[t] = (counts[t] || 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${v} ${k}`)
      .join(' · ');
  };

  const buildColorSplitCard = (label, isWhite, list, w, d, l, scorePct) => {
    const tot = list.length;
    const winW = pct(w, tot);
    const drawW = pct(d, tot);
    const lossW = Math.max(0, 100 - winW - drawW);
    const winRate = tot > 0 ? Math.round((w / tot) * 100) : 0;
    const avgMoves =
      tot > 0
        ? Math.round(list.reduce((s, g) => s + (Number(g.moves) || 0), 0) / tot)
        : 0;
    const winEnds = summarizeEndings(list, 'win');
    const lossEnds = summarizeEndings(list, 'loss');
    return `
      <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="w-3 h-3 rounded-sm shrink-0 ${isWhite ? 'bg-slate-100 border border-slate-400' : 'bg-slate-900 border border-slate-500'}"></span>
            <span class="text-xs font-bold text-white">${label}</span>
            <span class="text-[11px] font-mono text-slate-400">(${tot} game${tot === 1 ? '' : 's'})</span>
          </div>
          <span class="text-xs font-mono font-bold ${tot === 0 ? 'text-slate-500' : scorePct >= 50 ? 'text-emerald-400' : 'text-rose-400'}">
            ${tot > 0 ? `${winRate}% win · ${scorePct.toFixed(0)}% score` : '—'}
          </span>
        </div>
        <div class="flex items-center justify-between text-xs font-mono">
          <span><strong class="text-emerald-400">${w}W</strong> · <span class="text-slate-400">${d}D</span> · <strong class="text-rose-400">${l}L</strong></span>
          ${avgMoves > 0 ? `<span class="text-[11px] text-slate-400">avg ${avgMoves} moves</span>` : ''}
        </div>
        <div class="h-2 w-full rounded-full overflow-hidden flex bg-slate-800">
          ${tot > 0 ? `<div class="bg-emerald-500" style="width:${winW}%"></div><div class="bg-slate-500" style="width:${drawW}%"></div><div class="bg-rose-500" style="width:${lossW}%"></div>` : ''}
        </div>
        ${winEnds || lossEnds ? `
        <div class="text-[11px] text-slate-400 space-y-0.5 pt-0.5">
          ${winEnds ? `<div><span class="text-emerald-400 font-semibold">Wins:</span> ${escapeHtml(winEnds)}</div>` : ''}
          ${lossEnds ? `<div><span class="text-rose-400 font-semibold">Losses:</span> ${escapeHtml(lossEnds)}</div>` : ''}
        </div>` : ''}
      </div>
    `;
  };

  const colorSplitHtml = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      ${buildColorSplitCard('Playing as White', true, whiteGames, rival.whiteW, rival.whiteD, rival.whiteL, whiteScorePct)}
      ${buildColorSplitCard('Playing as Black', false, blackGames, rival.blackW, rival.blackD, rival.blackL, blackScorePct)}
    </div>
  `;

  // Openings breakdown
  const opMap = new Map();
  for (const g of rival.games) {
    const k = `${g.color}::${g.openingName || 'Unknown'}`;
    const row = opMap.get(k) || { color: g.color, name: g.openingName || 'Unknown', w: 0, d: 0, l: 0 };
    if (g.result === 'win') row.w++;
    else if (g.result === 'draw') row.d++;
    else row.l++;
    opMap.set(k, row);
  }
  const topOps = Array.from(opMap.values())
    .sort((a, b) => b.w + b.d + b.l - (a.w + a.d + a.l))
    .slice(0, 6);

  const opsHtml = topOps
    .map((o) => {
      const tot = o.w + o.d + o.l;
      const wp = Math.round(((o.w + 0.5 * o.d) / tot) * 100);
      return `
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-slate-800/60 last:border-0 text-xs">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-2.5 h-2.5 rounded-sm shrink-0 ${o.color === 'white' ? 'bg-slate-100 border border-slate-400' : 'bg-slate-900 border border-slate-500'}"></span>
            <span class="text-slate-200 truncate">${escapeHtml(o.name)}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0 font-mono text-[11px]">
            <span class="text-emerald-400">${o.w}W</span>
            <span class="text-slate-400">${o.d}D</span>
            <span class="text-rose-400">${o.l}L</span>
            <span class="text-slate-300 w-9 text-right">${wp}%</span>
          </div>
        </div>
      `;
    })
    .join('');

  const gamesHtml = rival.games
    .slice(0, 30)
    .map((g) => {
      const resCls =
        g.result === 'win'
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          : g.result === 'draw'
            ? 'bg-slate-700/40 text-slate-300 border-slate-600'
            : 'bg-rose-500/15 text-rose-300 border-rose-500/35';
      return `
        <button type="button" data-vs-open-game="${escapeHtml(g.id)}" class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-board-950/75 hover:bg-slate-800/70 border border-slate-800/80 hover:border-emerald-500/40 transition cursor-pointer text-left">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-2.5 h-2.5 rounded-sm shrink-0 ${g.color === 'white' ? 'bg-slate-100 border border-slate-400' : 'bg-slate-900 border border-slate-500'}"></span>
            <div class="min-w-0">
              <div class="text-xs font-medium text-slate-200 truncate">${escapeHtml(g.openingName || 'Unknown Opening')}</div>
              <div class="text-[11px] text-slate-400">${formatDateShort(g.endTime)} · ${escapeHtml((g.timeClass || '').toUpperCase())} · ${escapeHtml(g.termination || '')}</div>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            ${!zen && g.oppRating ? `<span class="text-[11px] font-mono text-slate-400">${escapeHtml(String(g.oppRating))}</span>` : ''}
            <span class="px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${resCls}">${escapeHtml(g.result)}</span>
          </div>
        </button>
      `;
    })
    .join('');

  const streakBadge =
    rival.streakLen >= 2
      ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold font-mono ${
          rival.streakType === 'win'
            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
            : rival.streakType === 'loss'
              ? 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
              : 'bg-slate-700/40 text-slate-300 border border-slate-600'
        }">${rival.streakType[0].toUpperCase()}${rival.streakLen} streak</span>`
      : '';

  detailEl.innerHTML = `
    <div class="space-y-4">
      <!-- Matchup Header & KPIs -->
      <div class="glass-card rounded-2xl p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-300 font-bold text-sm">
              ${escapeHtml(rival.name.slice(0, 2).toUpperCase())}
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h3 class="text-base font-bold text-white">vs ${escapeHtml(rival.name)}</h3>
                ${!zen && rival.latestOppRating ? `<span class="text-xs font-mono text-slate-400">(${rival.latestOppRating})</span>` : ''}
              </div>
              <div class="text-xs text-slate-400">${rival.total} game${rival.total === 1 ? '' : 's'} · Last played ${formatDateShort(rival.latestTime)}</div>
            </div>
          </div>
          ${streakBadge}
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="rounded-xl bg-board-950/75 border border-slate-800 p-2.5">
            <div class="text-[10px] uppercase tracking-wider text-slate-400">Overall Record</div>
            <div class="text-base font-bold font-mono text-white mt-0.5"><span class="text-emerald-400">${rival.wins}</span>-<span class="text-slate-400">${rival.draws}</span>-<span class="text-rose-400">${rival.losses}</span></div>
          </div>
          <div class="rounded-xl bg-board-950/75 border border-slate-800 p-2.5">
            <div class="text-[10px] uppercase tracking-wider text-slate-400">Overall Score</div>
            <div class="text-base font-bold font-mono ${rival.scorePct >= 50 ? 'text-emerald-400' : 'text-rose-400'} mt-0.5">${rival.scorePct.toFixed(1)}%</div>
          </div>
          <div class="rounded-xl bg-board-950/75 border border-slate-800 p-2.5">
            <div class="text-[10px] uppercase tracking-wider text-slate-400">Wins as White</div>
            <div class="text-base font-bold font-mono text-slate-100 mt-0.5">${rival.whiteW}<span class="text-xs font-normal text-slate-400"> / ${whiteTotal} (${whiteTotal > 0 ? Math.round((rival.whiteW / whiteTotal) * 100) : 0}%)</span></div>
          </div>
          <div class="rounded-xl bg-board-950/75 border border-slate-800 p-2.5">
            <div class="text-[10px] uppercase tracking-wider text-slate-400">Wins as Black</div>
            <div class="text-base font-bold font-mono text-slate-100 mt-0.5">${rival.blackW}<span class="text-xs font-normal text-slate-400"> / ${blackTotal} (${blackTotal > 0 ? Math.round((rival.blackW / blackTotal) * 100) : 0}%)</span></div>
          </div>
        </div>

        ${colorSplitHtml}
      </div>

      <!-- AI Scouting Report Card -->
      <div class="glass-card rounded-2xl p-4 space-y-3 border border-emerald-500/25">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <i data-lucide="sparkles" class="w-4 h-4 text-emerald-400"></i>
            <h4 class="text-sm font-semibold text-white">AI Scouting Report</h4>
          </div>
          <button id="vs-ai-btn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer">
            <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
            <span>AI Scouting Report</span>
          </button>
        </div>
        <div id="vs-ai-body"></div>
      </div>

      <!-- Openings Played Against This Opponent -->
      ${topOps.length > 0 ? `
      <div class="glass-card rounded-2xl p-4 space-y-2">
        <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Openings vs ${escapeHtml(rival.name)}</h4>
        <div>${opsHtml}</div>
      </div>` : ''}

      <!-- Game History -->
      <div class="glass-card rounded-2xl p-4 space-y-2.5">
        <div class="flex items-center justify-between">
          <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Head-to-Head Games (${rival.games.length})</h4>
          <span class="text-[11px] text-slate-500">Click any game to view</span>
        </div>
        <div class="space-y-1.5 max-h-80 overflow-y-auto scrollbar-thin pr-1">${gamesHtml}</div>
      </div>
    </div>
  `;

  // Hydrate saved AI report from localStorage (zero backend calls on view!)
  const cached = getCachedRivalReport(rival.key);
  renderRivalScoutingBody(rival, cached);

  // Bind AI Scouting button
  const aiBtn = document.getElementById('vs-ai-btn');
  aiBtn?.addEventListener('click', async () => {
    if (rivalBusy) return;
    if (!getCloudSession()) {
      showToast('Sign in with Google to generate AI scouting reports', 'info');
      return;
    }
    const forceRefresh = Boolean(getCachedRivalReport(rival.key));
    rivalBusy = true;
    aiBtn.disabled = true;
    aiBtn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Scouting…</span>`;
    const bodyEl = document.getElementById('vs-ai-body');
    if (bodyEl) {
      bodyEl.innerHTML = `<div class="text-xs text-slate-400 py-4 text-center">Analyzing your ${rival.total} games vs ${escapeHtml(rival.name)}…</div>`;
    }
    refreshIcons();

    try {
      const payload = buildRivalAiPayload(rival);
      const res = await requestRivalAiCoach({ ...payload, forceRefresh });
      saveCachedRivalReport(rival.key, res);
      renderRivalScoutingBody(rival, res);
      showToast(res?.cached ? 'Loaded saved scouting report' : 'AI scouting report ready!', 'success');
    } catch (err) {
      const msg = err?.message || 'Unable to generate scouting report';
      if (bodyEl) {
        bodyEl.innerHTML = `<div class="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-xl p-3">${escapeHtml(msg)}</div>`;
      }
      showToast(msg, 'error');
    } finally {
      rivalBusy = false;
      const b = document.getElementById('vs-ai-btn');
      if (b) b.disabled = false;
    }
  });

  // Bind game click -> Game View
  const gamesById = new Map(rival.games.map((g) => [g.id, g]));
  detailEl.querySelectorAll('[data-vs-open-game]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gid = btn.getAttribute('data-vs-open-game');
      const g = gamesById.get(gid);
      if (g) openGameInAnalyzer(g, callbacks.renderAll);
    });
  });

  refreshIcons();
}

function bindVsControls() {
  if (bound) return;
  bound = true;

  document.getElementById('vs-search-input')?.addEventListener('input', (e) => {
    vsSearch = e.target.value || '';
    renderVsTab();
  });
  document.getElementById('vs-min-games-select')?.addEventListener('change', (e) => {
    vsMinGames = parseInt(e.target.value, 10) || 1;
    renderVsTab();
  });
  document.getElementById('vs-sort-select')?.addEventListener('change', (e) => {
    vsSort = e.target.value || 'games';
    renderVsTab();
  });
}

export function renderVsTab() {
  bindVsControls();
  const listEl = document.getElementById('vs-rivals-list');
  const countEl = document.getElementById('vs-rivals-count');
  if (!listEl) return;

  const games = getFilteredGames();
  const allRivals = buildRivalsList(games);
  const q = vsSearch.trim().toLowerCase();

  let filtered = allRivals.filter((r) => r.total >= vsMinGames);
  if (q) {
    filtered = allRivals.filter((r) => r.name.toLowerCase().includes(q));
  }

  filtered.sort((a, b) => {
    if (vsSort === 'recent') return b.latestTime - a.latestTime;
    if (vsSort === 'best') return b.scorePct - a.scorePct || b.total - a.total;
    if (vsSort === 'toughest') return a.scorePct - b.scorePct || b.total - a.total;
    return b.total - a.total || b.latestTime - a.latestTime;
  });

  if (countEl) {
    countEl.textContent = `${filtered.length} opponent${filtered.length === 1 ? '' : 's'}`;
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="py-8 text-center text-xs text-slate-500">
        No opponents match ${q ? `"${escapeHtml(vsSearch)}"` : `${vsMinGames}+ games`}. Try lowering the minimum games filter.
      </div>
    `;
    renderRivalDetail(null);
    return;
  }

  if (!selectedOppKey || !filtered.some((r) => r.key === selectedOppKey)) {
    selectedOppKey = filtered[0].key;
  }

  const activeRival = filtered.find((r) => r.key === selectedOppKey) || filtered[0];

  listEl.innerHTML = filtered
    .slice(0, 80)
    .map((r) => {
      const isSelected = r.key === activeRival.key;
      const winW = pct(r.wins, r.total);
      const drawW = pct(r.draws, r.total);
      const lossW = Math.max(0, 100 - winW - drawW);
      return `
        <button type="button" data-vs-opp="${escapeHtml(r.key)}" class="w-full text-left rounded-xl p-3 border transition cursor-pointer space-y-1.5 ${
          isSelected
            ? 'bg-emerald-500/12 border-emerald-500/50'
            : 'bg-board-950/75 border-slate-800/80 hover:border-slate-700'
        }">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-white truncate">${escapeHtml(r.name)}</span>
            <span class="text-[11px] font-mono font-semibold text-slate-300 shrink-0">${r.total} games</span>
          </div>
          <div class="flex items-center justify-between text-[11px] font-mono">
            <span><span class="text-emerald-400">${r.wins}W</span> · <span class="text-slate-400">${r.draws}D</span> · <span class="text-rose-400">${r.losses}L</span></span>
            <span class="${r.scorePct >= 50 ? 'text-emerald-300' : 'text-rose-300'} font-bold">${r.scorePct.toFixed(0)}%</span>
          </div>
          <div class="h-1.5 w-full rounded-full overflow-hidden flex bg-slate-800">
            <div class="bg-emerald-500" style="width:${winW}%"></div>
            <div class="bg-slate-500" style="width:${drawW}%"></div>
            <div class="bg-rose-500" style="width:${lossW}%"></div>
          </div>
        </button>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-vs-opp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedOppKey = btn.getAttribute('data-vs-opp');
      renderVsTab();
    });
  });

  renderRivalDetail(activeRival);
}
