// ============================================================================
// Shared Utilities, Filtering, Metrics & CSV Export
// ============================================================================

import { state } from './state.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function pct(num, den) {
  if (!den || den <= 0) return 0;
  return Math.round((num / den) * 1000) / 10;
}

export function formatDateShort(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
}

export function formatDateTime(ms) {
  const d = new Date(ms);
  return (
    d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
    ' ' +
    d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  );
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const colors = {
    success: 'border-emerald-500/40 bg-emerald-950/95 text-emerald-200',
    error: 'border-rose-500/40 bg-rose-950/95 text-rose-200',
    info: 'border-slate-700 bg-slate-900/95 text-slate-200'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-3.5 py-2.5 rounded-xl border text-xs font-medium shadow-xl transition-all ${colors[type] || colors.info}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 250);
  }, 3200);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

export function destroyChart(key) {
  if (state.charts[key]) {
    state.charts[key].destroy();
    delete state.charts[key];
  }
}

// Track recent touch activity so mobile taps highlight chart tooltips first
// instead of immediately firing drill-downs (and risking ghost clickthroughs).
let lastTouchMs = 0;
let armedChartTap = null; // { chartKey, itemKey, at }
let showedMobileTapHint = false;

if (typeof window !== 'undefined') {
  window.addEventListener(
    'touchstart',
    () => {
      lastTouchMs = Date.now();
    },
    { passive: true, capture: true }
  );
}

export function isTouchInteraction(evt) {
  const native = evt && evt.native ? evt.native : evt;
  if (native) {
    if (native.pointerType === 'touch' || native.pointerType === 'pen') return true;
    if (typeof native.type === 'string' && native.type.startsWith('touch')) return true;
    if (native.pointerType === 'mouse') return false;
  }
  if (Date.now() - lastTouchMs < 1200) return true;
  if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    return true;
  }
  return false;
}

// On desktop mouse: returns true immediately (single-click drills down).
// On touch/mobile: 1st tap highlights the bar & shows tooltip; 2nd tap on the same bar drills down.
export function shouldDrilldownFromChart(chartKey, itemKey, evt) {
  if (!isTouchInteraction(evt)) {
    armedChartTap = null;
    return true;
  }
  const now = Date.now();
  const keyStr = String(itemKey ?? '');
  if (
    armedChartTap &&
    armedChartTap.chartKey === chartKey &&
    armedChartTap.itemKey === keyStr &&
    now - armedChartTap.at >= 180 &&
    now - armedChartTap.at <= 8000
  ) {
    armedChartTap = null;
    return true;
  }
  armedChartTap = { chartKey, itemKey: keyStr, at: now };
  if (!showedMobileTapHint) {
    showedMobileTapHint = true;
    showToast('Tap the same bar again to open its games', 'info');
  }
  return false;
}

export function getActiveSourceGames() {
  const base = state.isSampleMode ? state.sampleGames : state.liveGames;
  const enabledIds = new Set(state.accounts.filter((a) => a.enabled).map((a) => a.id));
  const filteredBase = base.filter((g) => enabledIds.has(g.accountId));
  return [...filteredBase, ...state.importedGames].sort((a, b) => b.endTime - a.endTime);
}

export function buildEloDeltaMap(allGames) {
  const map = new Map();
  const streams = new Map();
  allGames.forEach((g) => {
    if (!g.rated || !g.myRating) {
      map.set(g.id, 0);
      return;
    }
    const sk = `${g.accountId}::${g.timeClass}`;
    if (!streams.has(sk)) streams.set(sk, []);
    streams.get(sk).push(g);
  });

  streams.forEach((list) => {
    list.sort((a, b) => a.endTime - b.endTime);
    let prevRating = null;
    list.forEach((g) => {
      if (typeof g.ratingDiff === 'number' && Number.isFinite(g.ratingDiff)) {
        map.set(g.id, g.ratingDiff);
      } else if (prevRating !== null) {
        const diff = g.myRating - prevRating;
        map.set(g.id, Math.abs(diff) <= 250 ? diff : 0);
      } else {
        map.set(g.id, 0);
      }
      prevRating = g.myRating;
    });
  });
  return map;
}

export function getFilteredGames({ ignoreDateRange = false } = {}) {
  const all = getActiveSourceGames();
  const now = Date.now();
  const rangeDays = { '7d': 7, '30d': 30, '90d': 90, '180d': 180 };
  const dateRangeCutoff =
    !ignoreDateRange && rangeDays[state.filters.dateRange]
      ? now - rangeDays[state.filters.dateRange] * 86400000
      : 0;
  const historyMonths = state.settings.monthsToFetch;
  const historyCutoff =
    !ignoreDateRange && historyMonths > 0
      ? now - historyMonths * 31 * 86400000
      : 0;
  const cutoff = Math.max(dateRangeCutoff, historyCutoff);

  return all.filter((g) => {
    if (state.filters.accountId !== 'all' && g.accountId !== state.filters.accountId) return false;
    if (state.filters.timeClass !== 'all' && g.timeClass !== state.filters.timeClass) return false;
    if (cutoff && g.endTime < cutoff) return false;
    if (state.filters.color !== 'all' && g.color !== state.filters.color) return false;
    if (state.filters.rated === 'rated' && !g.rated) return false;
    if (state.filters.rated === 'unrated' && g.rated) return false;
    return true;
  });
}

export function computeSummary(games) {
  const total = games.length;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let peakRating = 0;
  let bestStreak = 0;
  let curStreak = 0;
  const sevenDaysAgo = Date.now() - 7 * 86400000;
  let w7 = 0;
  let d7 = 0;
  let l7 = 0;

  const chrono = [...games].sort((a, b) => a.endTime - b.endTime);
  for (const g of chrono) {
    if (g.result === 'win') {
      wins++;
      curStreak++;
      if (curStreak > bestStreak) bestStreak = curStreak;
    } else {
      if (g.result === 'draw') draws++;
      else losses++;
      curStreak = 0;
    }
    if (g.myRating && g.myRating > peakRating) peakRating = g.myRating;
    if (g.endTime >= sevenDaysAgo) {
      if (g.result === 'win') w7++;
      else if (g.result === 'draw') d7++;
      else l7++;
    }
  }

  const winRate = pct(wins, total);
  const scoreRate = pct(wins + draws * 0.5, total);
  return { total, wins, draws, losses, winRate, scoreRate, peakRating, bestStreak, w7, d7, l7 };
}

export function exportFilteredCsv(customGames = null, suffix = '') {
  const games = Array.isArray(customGames) ? customGames : getFilteredGames();
  if (games.length === 0) {
    showToast('No games to export', 'info');
    return;
  }
  const headers = [
    'Date', 'Platform', 'Account', 'Color', 'MyRating', 'Opponent', 'OppRating',
    'TimeClass', 'Rated', 'Result', 'Termination', 'ECO', 'Opening', 'URL'
  ];
  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.join(',')];
  games.forEach((g) => {
    lines.push(
      [
        new Date(g.endTime).toISOString(),
        g.platform,
        g.username,
        g.color,
        state.settings.zenMode ? '' : g.myRating || '',
        g.oppName,
        state.settings.zenMode ? '' : g.oppRating || '',
        g.timeClass,
        g.rated,
        g.result,
        g.termination,
        g.eco,
        g.openingName,
        g.url
      ]
        .map(csvEscape)
        .join(',')
    );
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const cleanSuffix = suffix ? `-${suffix.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}` : '';
  a.download = `chess-stats${cleanSuffix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`Exported ${games.length} games to CSV`, 'success');
}
