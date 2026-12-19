// ============================================================================
// Interactive Game History Drill-Down Drawer
// ============================================================================

import { state, callbacks } from './state.js';
import {
  escapeHtml,
  pct,
  formatDateTime,
  refreshIcons,
  getActiveSourceGames,
  buildEloDeltaMap
} from './utils.js';
import { getGameTimeStats, formatDuration } from './time-stats.js';

let drilldownOpenedAt = 0;
let drilldownGuardBound = false;

function ensureDrilldownClickGuard() {
  if (drilldownGuardBound) return;
  const overlay = document.getElementById('drilldown-overlay');
  if (!overlay) return;
  drilldownGuardBound = true;

  // Swallow delayed synthetic mobile "ghost clicks" right after the drawer opens
  // so lifting a finger off a chart bar can never click through into Chess.com links.
  const blockGhostClick = (e) => {
    if (Date.now() - drilldownOpenedAt < 450) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  overlay.addEventListener('click', blockGhostClick, true);
  overlay.addEventListener('touchend', blockGhostClick, true);
}

export function openDrilldown(title, games, initialResult = 'all', preserveOrder = false) {
  ensureDrilldownClickGuard();
  drilldownOpenedAt = Date.now();
  state.drilldown = {
    open: true,
    title,
    games: preserveOrder ? [...games] : [...games].sort((a, b) => b.endTime - a.endTime),
    resultFilter: initialResult,
    search: ''
  };
  const searchInput = document.getElementById('drilldown-search-input');
  if (searchInput) searchInput.value = '';
  renderDrilldown();
  const overlay = document.getElementById('drilldown-overlay');
  if (overlay) overlay.classList.remove('hidden');
  refreshIcons();
}

export function closeDrilldown() {
  state.drilldown.open = false;
  const overlay = document.getElementById('drilldown-overlay');
  if (overlay) overlay.classList.add('hidden');
}

export function getDrilldownFilteredGames() {
  const dd = state.drilldown;
  const q = (dd.search || '').trim().toLowerCase();
  return dd.games.filter((g) => {
    if (dd.resultFilter !== 'all' && g.result !== dd.resultFilter) return false;
    if (q) {
      const hay = `${g.oppName} ${g.openingName} ${g.termination} ${g.username} ${g.eco}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function renderDrilldown() {
  const dd = state.drilldown;
  const all = dd.games;
  const w = all.filter((g) => g.result === 'win').length;
  const d = all.filter((g) => g.result === 'draw').length;
  const l = all.filter((g) => g.result === 'loss').length;

  document.getElementById('drilldown-title').textContent = dd.title;
  document.getElementById('drilldown-subtitle').textContent =
    `${all.length} game${all.length === 1 ? '' : 's'} · ${w}W · ${d}D · ${l}L (${pct(w, all.length)}% Win)`;

  document.querySelectorAll('.dd-res-btn').forEach((btn) => {
    const active = btn.getAttribute('data-dd-res') === dd.resultFilter;
    btn.classList.toggle('pill-active', active);
    btn.classList.toggle('text-slate-300', !active);
  });

  const rows = getDrilldownFilteredGames();
  const listEl = document.getElementById('drilldown-list');
  if (!listEl) return;

  if (rows.length === 0) {
    listEl.innerHTML = `<div class="py-12 text-center text-sm text-slate-500">No games match this selection.</div>`;
    return;
  }

  const eloMap = buildEloDeltaMap(getActiveSourceGames());
  listEl.innerHTML =
    rows
      .slice(0, 250)
      .map((g) => {
        const dElo = eloMap.get(g.id) || 0;
        const eloBadge =
          !state.settings.zenMode && g.rated && dElo !== 0
            ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${dElo > 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}">${dElo > 0 ? '+' : ''}${dElo}</span>`
            : '';
        const resBadge =
          g.result === 'win'
            ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-300">Win</span>'
            : g.result === 'draw'
              ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-500/20 text-slate-300">Draw</span>'
              : '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500/15 text-rose-300">Loss</span>';
        const myRatingTxt = !state.settings.zenMode && g.myRating ? ` (${g.myRating})` : '';
        const oppRatingTxt = !state.settings.zenMode && g.oppRating ? ` (${g.oppRating})` : '';
        const colorBadge =
          g.color === 'white'
            ? '<span class="inline-block w-2.5 h-2.5 rounded-full bg-slate-100 border border-slate-400"></span>'
            : '<span class="inline-block w-2.5 h-2.5 rounded-full bg-slate-900 border border-slate-500"></span>';

        const ts = getGameTimeStats(g);
        const timeBadge =
          ts && ts.totalSec > 0
            ? ts.source === 'clocks'
              ? `<span class="text-slate-600">·</span><span class="text-sky-300/90" title="Total: ${formatDuration(ts.totalSec)} (Thinking: ${formatDuration(ts.myThinkSec)}, Waiting: ${formatDuration(ts.oppWaitSec)})">${formatDuration(ts.totalSec)} (${formatDuration(ts.myThinkSec)} think / ${formatDuration(ts.oppWaitSec)} wait)</span>`
              : `<span class="text-slate-600">·</span><span class="text-slate-400" title="Wall-clock duration">${formatDuration(ts.totalSec)}</span>`
            : '';

        return `
          <div class="py-3 flex items-center justify-between gap-3 hover:bg-slate-800/30 -mx-2 px-2 rounded-lg transition">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2 text-xs">
                ${resBadge}
                ${eloBadge}
                <span class="text-slate-400 capitalize">${escapeHtml(g.termination)}</span>
                <span class="text-slate-600">·</span>
                <span class="text-slate-400">${escapeHtml(formatDateTime(g.endTime))}</span>
                <span class="text-slate-600">·</span>
                <span class="capitalize text-slate-400">${escapeHtml(g.timeClass)}${g.rated ? '' : ' (Unrated)'}</span>
                ${timeBadge}
              </div>
              <div class="flex items-center gap-2 text-sm text-slate-200">
                ${colorBadge}
                <span class="font-medium truncate">${escapeHtml(g.username)}${escapeHtml(myRatingTxt)}</span>
                <span class="text-slate-500 text-xs">vs</span>
                <span class="font-medium truncate">${escapeHtml(g.oppName)}${escapeHtml(oppRatingTxt)}</span>
                <span class="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">${g.platform === 'chesscom' ? 'CC' : 'Li'}</span>
              </div>
              <div class="text-xs text-slate-400 truncate" title="${escapeHtml(g.openingName)}">
                <span class="font-mono text-[11px] text-slate-500 mr-1.5">${escapeHtml(g.eco)}</span>${escapeHtml(g.openingName)}
              </div>
            </div>
            <div class="shrink-0 flex items-center gap-1.5">
              ${g.pgn ? `<button type="button" data-analyze-gid="${escapeHtml(g.id)}" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border border-sky-500/30 transition cursor-pointer">Analyze</button>` : ''}
              ${g.url ? `<a href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 transition">Review ↗</a>` : ''}
            </div>
          </div>
        `;
      })
      .join('') +
    (rows.length > 250
      ? `<div class="py-3 text-center text-xs text-slate-500">Showing latest 250 of ${rows.length} games. Use search or CSV export for the full list.</div>`
      : '');

  listEl.querySelectorAll('[data-analyze-gid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gid = btn.getAttribute('data-analyze-gid');
      const target = rows.find((x) => x.id === gid);
      if (target) {
        closeDrilldown();
        callbacks.openGameInAnalyzer(target);
      }
    });
  });
}
