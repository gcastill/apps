// ============================================================================
// Dashboard Views: Accounts Grid, Filter Pills, Openings, Time & Tilt, Game Log
// ============================================================================

import { state, callbacks, savePreferences } from './state.js';
import { getCloudSession, startGoogleSignIn } from './cloud.js';
import {
  escapeHtml,
  pct,
  formatDateShort,
  formatDateTime,
  showToast,
  refreshIcons,
  destroyChart,
  shouldDrilldownFromChart,
  getActiveSourceGames,
  buildEloDeltaMap,
  getFilteredGames
} from './utils.js';
import { openDrilldown } from './drilldown.js';
import { getGameTimeStats, getBreakBetweenGamesMs, formatDuration, formatMoveSeconds } from './time-stats.js';
import { renderStopInsightsSection } from './stop-insights.js';

export function renderAccountsGrid() {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle(
      'has-connected-accounts',
      state.accounts.length > 0 && !state.isSampleMode
    );
  }
  const grid = document.getElementById('accounts-grid');
  if (!grid) return;

  if (state.accounts.length === 0 && !state.isSampleMode) {
    const cloudSession = getCloudSession();
    grid.innerHTML = `
      <div class="col-span-full glass-card rounded-2xl p-6 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1">
          <div class="text-base font-bold text-white">Track your Chess.com &amp; Lichess accounts</div>
          <p class="text-xs sm:text-sm text-slate-400">
            ${
              cloudSession
                ? `Signed in as <span class="text-emerald-300 font-medium">${escapeHtml(cloudSession.user.email || cloudSession.user.displayName || 'Google user')}</span>. Add any Chess.com or Lichess username to start syncing your stats.`
                : 'Add any Chess.com or Lichess username to analyze ratings, openings, tilt, and games. Sign in with Google to save your accounts across devices.'
            }
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <button type="button" data-action="open-add-account" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer">
            <i data-lucide="user-plus" class="w-4 h-4"></i>
            <span>Add Account</span>
          </button>
          ${
            cloudSession
              ? ''
              : `
                <button type="button" data-action="cloud-sign-in" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-700 bg-board-900 hover:bg-slate-800 text-slate-100 transition cursor-pointer">
                  <i data-lucide="cloud" class="w-4 h-4 text-sky-400"></i>
                  <span>Sign in with Google</span>
                </button>
              `
          }
        </div>
      </div>
    `;
    grid.querySelector('[data-action="open-add-account"]')?.addEventListener('click', () => {
      document.getElementById('add-account-btn')?.click();
    });
    grid.querySelector('[data-action="cloud-sign-in"]')?.addEventListener('click', () => {
      startGoogleSignIn();
    });
    const syncedEl = document.getElementById('last-synced-label');
    if (syncedEl) syncedEl.textContent = 'No accounts added yet';
    refreshIcons();
    return;
  }

  const sourceGames = state.isSampleMode ? state.sampleGames : state.liveGames;
  grid.innerHTML = state.accounts
    .map((acc) => {
      const accGames = sourceGames.filter((g) => g.accountId === acc.id);
      const wins = accGames.filter((g) => g.result === 'win').length;
      const wr = accGames.length ? `${pct(wins, accGames.length)}%` : '—';
      const platformBadge =
        acc.platform === 'chesscom'
          ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">Chess.com</span>'
          : '<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/25">Lichess</span>';

      let statusBadge = '<span class="text-[11px] text-slate-500">Idle</span>';
      if (state.isSampleMode) {
        statusBadge = '<span class="text-[11px] text-amber-400">Sample</span>';
      } else if (acc.status === 'loading') {
        const prog = acc.syncProgress ? ` (${escapeHtml(acc.syncProgress)})` : '';
        statusBadge = `<span class="text-[11px] text-sky-400 animate-pulse-soft">Syncing${prog}…</span>`;
      } else if (acc.status === 'live') {
        const oldestMs = accGames.length ? Math.min(...accGames.map((g) => g.endTime)) : null;
        const sinceTxt = oldestMs ? ` · ${accGames.length} games since ${formatDateShort(oldestMs)}` : ` · ${accGames.length} games`;
        const skipTxt = acc.skippedMonths ? ` (${acc.skippedMonths} mo skipped)` : '';
        statusBadge = `<span class="text-[11px] text-emerald-400 flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block"></span>Live${escapeHtml(sinceTxt + skipTxt)}</span>`;
      } else if (acc.status === 'error') {
        statusBadge = `<span class="text-[11px] text-rose-400" title="${escapeHtml(acc.errorMsg)}">Offline / Error</span>`;
      }

      const ratingStr = (val) => (state.settings.zenMode ? '•••' : val ? String(val) : '—');
      const rapid = ratingStr(acc.stats?.rapid);
      const blitz = ratingStr(acc.stats?.blitz);
      const puzzle = ratingStr(acc.stats?.puzzle);

      return `
        <div data-action="inspect-acc" data-id="${escapeHtml(acc.id)}" class="glass-card interactive-card rounded-2xl p-3.5 flex flex-col justify-between gap-3 ${acc.enabled ? '' : 'opacity-50'}">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color: ${acc.color}"></span>
                <span class="font-semibold text-sm text-white truncate">${escapeHtml(acc.username)}</span>
                ${acc.label ? `<span class="text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded">${escapeHtml(acc.label)}</span>` : ''}
              </div>
              <div class="flex items-center gap-2 mt-1.5">
                ${platformBadge}
                ${statusBadge}
              </div>
            </div>
            <div class="flex items-center gap-1">
              <button type="button" data-action="toggle-acc" data-id="${escapeHtml(acc.id)}" class="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer" title="${acc.enabled ? 'Disable account' : 'Enable account'}">
                <i data-lucide="${acc.enabled ? 'eye' : 'eye-off'}" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-action="remove-acc" data-id="${escapeHtml(acc.id)}" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer" title="Remove account">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>

          ${
            acc.status === 'error' && !state.isSampleMode
              ? `<div class="text-[11px] text-rose-300/90 bg-rose-950/40 border border-rose-500/20 rounded-lg px-2.5 py-1.5 truncate" title="${escapeHtml(acc.errorMsg)}">${escapeHtml(acc.errorMsg)}</div>`
              : `
                <div class="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-800/80 text-center">
                  <div>
                    <div class="text-[10px] text-slate-500 uppercase">Rapid</div>
                    <div class="text-xs font-semibold text-slate-200">${rapid}</div>
                  </div>
                  <div>
                    <div class="text-[10px] text-slate-500 uppercase">Blitz</div>
                    <div class="text-xs font-semibold text-slate-200">${blitz}</div>
                  </div>
                  <div>
                    <div class="text-[10px] text-slate-500 uppercase">Puzzle</div>
                    <div class="text-xs font-semibold text-slate-200">${puzzle}</div>
                  </div>
                  <div>
                    <div class="text-[10px] text-slate-500 uppercase">Win %</div>
                    <div class="text-xs font-semibold text-emerald-400">${wr}</div>
                  </div>
                </div>
              `
          }
        </div>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-action="inspect-acc"]').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      const id = card.getAttribute('data-id');
      const target = state.accounts.find((a) => a.id === id);
      if (!target) return;
      const accFiltered = getFilteredGames().filter((g) => g.accountId === id);
      openDrilldown(`${target.username} (${target.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})`, accFiltered);
    });
  });

  grid.querySelectorAll('[data-action="toggle-acc"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-id');
      const target = state.accounts.find((a) => a.id === id);
      if (!target) return;
      target.enabled = !target.enabled;
      if (!target.enabled && state.filters.accountId === id) {
        state.filters.accountId = 'all';
      }
      savePreferences();
      callbacks.renderAll();
    });
  });

  grid.querySelectorAll('[data-action="remove-acc"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-id');
      state.accounts = state.accounts.filter((a) => a.id !== id);
      state.liveGames = state.liveGames.filter((g) => g.accountId !== id);
      if (state.filters.accountId === id) state.filters.accountId = 'all';
      savePreferences();
      callbacks.renderAll();
      showToast('Account removed', 'info');
    });
  });

  const syncedEl = document.getElementById('last-synced-label');
  if (syncedEl) {
    syncedEl.textContent = state.isSampleMode
      ? 'Sample preview active'
      : state.lastSyncedAt
        ? `Synced ${new Date(state.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : 'Ready to sync';
  }

  const sampleBtn = document.getElementById('toggle-sample-btn');
  if (sampleBtn) {
    sampleBtn.textContent = state.isSampleMode ? 'Exit Sample Mode' : 'Preview Sample Data';
  }

  refreshIcons();
}

export function renderAccountFilterPills() {
  const wrap = document.getElementById('account-filter-pills');
  if (!wrap) return;
  const pills = [{ id: 'all', label: 'All Accounts', color: null }];
  state.accounts
    .filter((a) => a.enabled)
    .forEach((a) => {
      pills.push({
        id: a.id,
        label: `${a.username} (${a.platform === 'chesscom' ? 'CC' : 'Li'})`,
        color: a.color
      });
    });
  if (state.importedGames.length > 0) {
    pills.push({ id: 'pgn:imported', label: `Imported PGN (${state.importedGames.length})`, color: '#c084fc' });
  }

  wrap.innerHTML = pills
    .map((p) => {
      const active = state.filters.accountId === p.id;
      return `
        <button type="button" data-acc-pill="${escapeHtml(p.id)}" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition cursor-pointer border ${active ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-semibold' : 'bg-board-950/70 text-slate-300 border-slate-800 hover:border-slate-600'}">
          ${p.color ? `<span class="w-2 h-2 rounded-full" style="background:${p.color}"></span>` : ''}
          <span>${escapeHtml(p.label)}</span>
        </button>
      `;
    })
    .join('');

  wrap.querySelectorAll('[data-acc-pill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.accountId = btn.getAttribute('data-acc-pill');
      state.settings.gamePage = 1;
      callbacks.renderAll();
    });
  });
}

export function renderOpeningLeakFinder(games) {
  const strengthsEl = document.getElementById('opening-strengths-list');
  const leaksEl = document.getElementById('opening-leaks-list');
  if (!strengthsEl || !leaksEl) return;

  const colorFilter = state.settings.leakColor || 'white';
  const minG = Math.max(2, parseInt(state.settings.leakMinGames, 10) || 3);

  document.querySelectorAll('.leak-color-btn').forEach((b) => {
    const active = b.getAttribute('data-leak-color') === colorFilter;
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });
  const minSel = document.getElementById('leak-min-games');
  if (minSel && Number(minSel.value) !== minG) minSel.value = String(minG);

  const scoped = colorFilter === 'all' ? games : games.filter((g) => g.color === colorFilter);
  const eloMap = buildEloDeltaMap(getActiveSourceGames());
  const map = new Map();

  scoped.forEach((g) => {
    const key = g.openingName || 'Unclassified Opening';
    if (key === 'Unclassified Opening') return;
    if (!map.has(key)) map.set(key, { name: key, eco: g.eco || '—', games: 0, w: 0, d: 0, l: 0, eloNet: 0, list: [] });
    const e = map.get(key);
    e.games++;
    e.list.push(g);
    e.eloNet += eloMap.get(g.id) || 0;
    if (g.result === 'win') e.w++;
    else if (g.result === 'draw') e.d++;
    else e.l++;
  });

  const qualifying = Array.from(map.values())
    .filter((r) => r.games >= minG)
    .map((r) => ({ ...r, scorePct: pct(r.w + r.d * 0.5, r.games) }));

  const renderList = (el, items, kind) => {
    if (items.length === 0) {
      el.innerHTML = `<div class="text-xs text-slate-500 py-4 text-center">Play at least ${minG} games in an opening${colorFilter === 'all' ? '' : ' as ' + colorFilter} to surface ${kind}.</div>`;
      return;
    }
    el.innerHTML = items
      .map((r, idx) => {
        const eloBadge =
          !state.settings.zenMode && r.eloNet !== 0
            ? `<span class="text-[11px] font-semibold ${r.eloNet > 0 ? 'text-emerald-400' : 'text-rose-400'}">${r.eloNet > 0 ? '+' : ''}${r.eloNet} ELO</span>`
            : '';
        const scoreColor = kind === 'strengths' ? 'text-emerald-300' : 'text-rose-300';
        return `
          <button type="button" data-leak-kind="${kind}" data-leak-idx="${idx}" class="w-full text-left rounded-lg bg-board-950/75 hover:bg-slate-800/80 border border-slate-800 hover:border-slate-600 px-3 py-2.5 transition cursor-pointer flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs font-semibold text-slate-100 truncate">${escapeHtml(r.name)}</div>
              <div class="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                <span class="font-mono text-slate-500">${escapeHtml(r.eco)}</span>
                <span>${r.games} games (${r.w}W-${r.d}D-${r.l}L)</span>
                ${eloBadge}
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-sm font-bold ${scoreColor}">${r.scorePct}%</div>
              <div class="text-[10px] text-slate-500">score</div>
            </div>
          </button>
        `;
      })
      .join('');

    el.querySelectorAll('[data-leak-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = items[Number(btn.getAttribute('data-leak-idx'))];
        if (!item) return;
        const colTxt = colorFilter === 'all' ? '' : ` as ${colorFilter[0].toUpperCase() + colorFilter.slice(1)}`;
        openDrilldown(`${item.name}${colTxt}`, item.list, kind === 'leaks' ? 'loss' : 'all');
      });
    });
  };

  const strengths = [...qualifying].sort((a, b) => b.scorePct - a.scorePct || b.eloNet - a.eloNet || b.games - a.games).slice(0, 3);
  const leaks = [...qualifying].sort((a, b) => a.scorePct - b.scorePct || a.eloNet - b.eloNet || b.games - a.games).slice(0, 3);

  renderList(strengthsEl, strengths, 'strengths');
  renderList(leaksEl, leaks, 'leaks');
  refreshIcons();
}

export function renderOpeningsTab(games) {
  renderOpeningLeakFinder(games);
  const map = new Map();
  games.forEach((g) => {
    const key = g.openingName || 'Unclassified Opening';
    if (!map.has(key)) map.set(key, { name: key, eco: g.eco || '—', games: 0, w: 0, d: 0, l: 0, list: [] });
    const entry = map.get(key);
    entry.games++;
    entry.list.push(g);
    if (g.result === 'win') entry.w++;
    else if (g.result === 'draw') entry.d++;
    else entry.l++;
  });

  const q = state.filters.openingSearch.trim().toLowerCase();
  let rows = Array.from(map.values()).map((r) => ({
    ...r,
    winPct: pct(r.w, r.games),
    drawPct: pct(r.d, r.games),
    lossPct: pct(r.l, r.games)
  }));

  if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q) || r.eco.toLowerCase().includes(q));

  if (state.filters.openingSort === 'winrate_desc') {
    rows.sort((a, b) => b.winPct - a.winPct || b.games - a.games);
  } else if (state.filters.openingSort === 'winrate_asc') {
    rows.sort((a, b) => a.winPct - b.winPct || b.games - a.games);
  } else {
    rows.sort((a, b) => b.games - a.games || b.winPct - a.winPct);
  }

  const countLabel = document.getElementById('openings-count-label');
  if (countLabel) countLabel.textContent = `${rows.length} opening${rows.length === 1 ? '' : 's'}`;

  destroyChart('openings');
  const canvas = document.getElementById('openings-chart');
  if (canvas && typeof Chart !== 'undefined') {
    const top = rows.slice(0, 8);
    state.chartRefsData.openingsTop = top;
    state.charts.openings = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: top.length ? top.map((r) => (r.name.length > 28 ? r.name.slice(0, 27) + '…' : r.name) + ` (${r.games})`) : ['No Games'],
        datasets: [
          { label: 'Win %', data: top.map((r) => r.winPct), backgroundColor: '#10b981', borderRadius: 3 },
          { label: 'Draw %', data: top.map((r) => r.drawPct), backgroundColor: '#64748b', borderRadius: 3 },
          { label: 'Loss %', data: top.map((r) => r.lossPct), backgroundColor: '#f43f5e', borderRadius: 3 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: 'y',
        onClick: (evt, elements) => {
          if (!elements || elements.length === 0) return;
          const el = elements[0];
          if (!shouldDrilldownFromChart('openings', `${el.index}:${el.datasetIndex}`, evt)) return;
          const op = state.chartRefsData.openingsTop[el.index];
          if (!op) return;
          const resMap = ['win', 'draw', 'loss'];
          openDrilldown(`${op.name} (${op.eco})`, op.list, resMap[el.datasetIndex] || 'all');
        },
        plugins: { legend: { labels: { color: '#cbd5e1', font: { size: 11 } } } },
        scales: {
          x: { stacked: true, max: 100, ticks: { color: '#94a3b8', callback: (v) => v + '%' }, grid: { color: 'rgba(148,163,184,0.08)' } },
          y: { stacked: true, ticks: { color: '#e2e8f0', font: { size: 11 } }, grid: { display: false } }
        }
      }
    });
  }

  const tbody = document.getElementById('openings-table-body');
  if (!tbody) return;
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-500">No openings match your current filters.</td></tr>`;
    return;
  }
  const shownOpenings = rows.slice(0, 60);
  tbody.innerHTML = shownOpenings
    .map(
      (r, idx) => `
        <tr data-opening-idx="${idx}" class="hover:bg-slate-800/60 transition cursor-pointer">
          <td class="py-2.5 px-4 font-medium text-slate-200 hover:text-emerald-300">${escapeHtml(r.name)}</td>
          <td class="py-2.5 px-3 text-slate-400 font-mono text-xs">${escapeHtml(r.eco)}</td>
          <td class="py-2.5 px-3 text-right text-slate-200 font-semibold">${r.games}</td>
          <td class="py-2.5 px-3 text-right text-emerald-400 font-medium">${r.winPct}%</td>
          <td class="py-2.5 px-3 text-right text-slate-400">${r.drawPct}%</td>
          <td class="py-2.5 px-3 text-right text-rose-400">${r.lossPct}%</td>
          <td class="py-2.5 px-4">
            <div class="w-full h-2 rounded-full overflow-hidden flex bg-slate-800">
              <div style="width:${r.winPct}%" class="bg-emerald-500"></div>
              <div style="width:${r.drawPct}%" class="bg-slate-500"></div>
              <div style="width:${r.lossPct}%" class="bg-rose-500"></div>
            </div>
          </td>
        </tr>
      `
    )
    .join('');

  tbody.querySelectorAll('[data-opening-idx]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const op = shownOpenings[Number(tr.getAttribute('data-opening-idx'))];
      if (op) openDrilldown(`${op.name} (${op.eco})`, op.list);
    });
  });
}

function getTimeBucket(ms, period) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  const pad = (n) => String(n).padStart(2, '0');
  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  if (period === 'month') {
    return { key: `${y}-${pad(m + 1)}`, label: `${monthShort[m]} ${String(y).slice(2)}` };
  }
  if (period === 'week') {
    const dow = (d.getDay() + 6) % 7;
    const monday = new Date(y, m, day - dow);
    return {
      key: `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`,
      label: `${monthShort[monday.getMonth()]} ${monday.getDate()}`
    };
  }
  return { key: `${y}-${pad(m + 1)}-${pad(day)}`, label: `${monthShort[m]} ${day}` };
}

export function renderTimeSpentSection(games) {
  const period = state.settings.timeSpentPeriod || 'week';
  document.querySelectorAll('.ts-period-btn').forEach((b) => {
    const active = b.getAttribute('data-ts-period') === period;
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });

  const liveGames = games.filter((g) => g.timeClass !== 'daily');
  const dailySkipped = games.length - liveGames.length;

  let totalSecAll = 0;
  let totalWithTime = 0;
  let totalThinkSec = 0;
  let totalWaitSec = 0;
  let totalClockGames = 0;
  let totalMyMoves = 0;
  let totalOppMoves = 0;
  let missingClockLichess = 0;

  const byFormat = { rapid: 0, blitz: 0, bullet: 0 };
  const phaseMySec = [0, 0, 0];
  const phaseMyMoves = [0, 0, 0];
  const phaseOppSec = [0, 0, 0];
  const phaseOppMoves = [0, 0, 0];

  let longestGame = null;
  let longestSec = 0;
  const withTimeList = [];
  const clockGamesList = [];
  const bucketsMap = new Map();

  liveGames.forEach((g) => {
    const ts = getGameTimeStats(g);
    if (!ts || !ts.totalSec || ts.totalSec <= 0) {
      if (g.platform === 'lichess') missingClockLichess++;
      return;
    }

    totalWithTime++;
    totalSecAll += ts.totalSec;
    withTimeList.push({ game: g, ts });
    if (byFormat[g.timeClass] !== undefined) {
      byFormat[g.timeClass] += ts.totalSec;
    }
    if (ts.totalSec > longestSec) {
      longestSec = ts.totalSec;
      longestGame = g;
    }

    const { key, label } = getTimeBucket(g.endTime, period);
    if (!bucketsMap.has(key)) {
      bucketsMap.set(key, { key, label, thinkSec: 0, waitSec: 0, wallOnlySec: 0, games: [] });
    }
    const bk = bucketsMap.get(key);
    bk.games.push(g);

    if (ts.source === 'clocks') {
      totalClockGames++;
      totalThinkSec += ts.myThinkSec || 0;
      totalWaitSec += ts.oppWaitSec || 0;
      totalMyMoves += ts.myMoves || 0;
      totalOppMoves += ts.oppMoves || 0;
      clockGamesList.push({ game: g, ts });
      bk.thinkSec += ts.myThinkSec || 0;
      bk.waitSec += ts.oppWaitSec || 0;

      if (ts.phases) {
        for (let i = 0; i < 3; i++) {
          phaseMySec[i] += ts.phases.mySec[i] || 0;
          phaseMyMoves[i] += ts.phases.myMoves[i] || 0;
          phaseOppSec[i] += ts.phases.oppSec[i] || 0;
          phaseOppMoves[i] += ts.phases.oppMoves[i] || 0;
        }
      }
    } else {
      bk.wallOnlySec += ts.totalSec;
    }
  });

  state.chartRefsData.longestGames = [...withTimeList].sort((a, b) => b.ts.totalSec - a.ts.totalSec).map((x) => x.game);
  state.chartRefsData.clockGames = clockGamesList;

  // Coverage note & format pills
  const noteEl = document.getElementById('ts-coverage-note');
  if (noteEl) {
    if (totalWithTime === 0) {
      noteEl.textContent = 'No live clock data in current filter — sync live games or click Full Resync to pull clock timestamps.';
    } else {
      const parts = [`Active clock time across ${totalWithTime} live game${totalWithTime === 1 ? '' : 's'}`];
      if (totalClockGames < totalWithTime) parts.push(`${totalClockGames} with per-move split`);
      if (dailySkipped > 0) parts.push(`${dailySkipped} daily excluded`);
      if (missingClockLichess > 0) parts.push(`${missingClockLichess} older Lichess game${missingClockLichess === 1 ? '' : 's'} missing clocks — click Full Resync to backfill`);
      noteEl.textContent = parts.join(' · ');
    }
  }

  const pillsEl = document.getElementById('ts-format-pills');
  if (pillsEl) {
    const fmtItems = [
      { key: 'rapid', label: 'Rapid', cls: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
      { key: 'blitz', label: 'Blitz', cls: 'text-sky-300 border-sky-500/30 bg-sky-500/10' },
      { key: 'bullet', label: 'Bullet', cls: 'text-amber-300 border-amber-500/30 bg-amber-500/10' }
    ].filter((f) => byFormat[f.key] > 0);
    pillsEl.innerHTML = fmtItems
      .map((f) => `<span class="px-2 py-0.5 rounded-md border font-medium ${f.cls}">${f.label}: ${formatDuration(byFormat[f.key])}</span>`)
      .join('');
  }

  // Update 4 KPI cards
  const clockTotalSec = totalThinkSec + totalWaitSec;
  const thinkPct = clockTotalSec > 0 ? pct(totalThinkSec, clockTotalSec) : 0;
  const waitPct = clockTotalSec > 0 ? pct(totalWaitSec, clockTotalSec) : 0;
  const avgGameSec = totalWithTime > 0 ? totalSecAll / totalWithTime : 0;
  const avgMyMove = totalMyMoves > 0 ? totalThinkSec / totalMyMoves : 0;
  const avgOppMove = totalOppMoves > 0 ? totalWaitSec / totalOppMoves : 0;

  document.getElementById('ts-total-time').textContent = totalWithTime ? formatDuration(totalSecAll) : '—';
  document.getElementById('ts-total-sub').textContent = totalWithTime
    ? `${totalWithTime} live games · avg ${formatDuration(avgGameSec)}/game`
    : 'No live games with clock data';

  document.getElementById('ts-think-time').textContent = totalClockGames ? formatDuration(totalThinkSec) : '—';
  document.getElementById('ts-think-sub').textContent = totalClockGames
    ? `${thinkPct}% of time · avg ${formatMoveSeconds(avgMyMove)}/move`
    : 'Requires per-move clocks';

  document.getElementById('ts-wait-time').textContent = totalClockGames ? formatDuration(totalWaitSec) : '—';
  document.getElementById('ts-wait-sub').textContent = totalClockGames
    ? `${waitPct}% of time · avg ${formatMoveSeconds(avgOppMove)}/move`
    : 'Requires per-move clocks';

  document.getElementById('ts-longest-time').textContent = longestGame ? formatDuration(longestSec) : '—';
  document.getElementById('ts-longest-sub').textContent = longestGame
    ? `vs ${longestGame.oppName} (${longestGame.timeClass})`
    : '—';

  // Split bar
  const splitThinkLbl = document.getElementById('ts-split-think-label');
  const splitWaitLbl = document.getElementById('ts-split-wait-label');
  const splitPaceLbl = document.getElementById('ts-split-pace-label');
  const splitThinkBar = document.getElementById('ts-split-think-bar');
  const splitWaitBar = document.getElementById('ts-split-wait-bar');

  if (totalClockGames > 0 && clockTotalSec > 0) {
    if (splitThinkLbl) splitThinkLbl.textContent = `Thinking (You): ${thinkPct}% (${formatDuration(totalThinkSec)})`;
    if (splitWaitLbl) splitWaitLbl.textContent = `Waiting (Opp): ${waitPct}% (${formatDuration(totalWaitSec)})`;
    if (splitThinkBar) splitThinkBar.style.width = `${thinkPct}%`;
    if (splitWaitBar) splitWaitBar.style.width = `${100 - thinkPct}%`;
    if (splitPaceLbl && avgMyMove > 0 && avgOppMove > 0) {
      const diff = avgMyMove - avgOppMove;
      if (Math.abs(diff) < 0.3) splitPaceLbl.textContent = 'Even pace vs. opponents';
      else if (diff < 0) splitPaceLbl.textContent = `You play ${Math.abs(diff).toFixed(1)}s/move faster than opponents`;
      else splitPaceLbl.textContent = `You think ${diff.toFixed(1)}s/move longer than opponents`;
    }
  } else {
    if (splitThinkLbl) splitThinkLbl.textContent = 'Thinking: —';
    if (splitWaitLbl) splitWaitLbl.textContent = 'Waiting: —';
    if (splitPaceLbl) splitPaceLbl.textContent = '';
    if (splitThinkBar) splitThinkBar.style.width = '50%';
    if (splitWaitBar) splitWaitBar.style.width = '50%';
  }

  if (typeof Chart === 'undefined') return;

  // Build exact local calendar-day map for Today vs. Yesterday & Last 14 Days
  const toLocalDayKey = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayDataMap = new Map();

  withTimeList.forEach(({ game, ts }) => {
    if (!game.endTime) return;
    const dk = toLocalDayKey(new Date(game.endTime));
    if (!dayDataMap.has(dk)) {
      dayDataMap.set(dk, { key: dk, thinkSec: 0, waitSec: 0, wallOnlySec: 0, totalSec: 0, games: [] });
    }
    const entry = dayDataMap.get(dk);
    entry.games.push(game);
    entry.totalSec += ts.totalSec;
    if (ts.source === 'clocks') {
      entry.thinkSec += ts.myThinkSec || 0;
      entry.waitSec += ts.oppWaitSec || 0;
    } else {
      entry.wallOnlySec += ts.totalSec;
    }
  });

  const todayDate = new Date();
  todayDate.setHours(0, 0, 0, 0);
  const daily14 = [];
  for (let offset = 13; offset >= 0; offset--) {
    const d = new Date(todayDate);
    d.setDate(todayDate.getDate() - offset);
    const dk = toLocalDayKey(d);
    const hit = dayDataMap.get(dk);
    const label = offset === 0 ? 'Today' : offset === 1 ? 'Yest' : `${monthShort[d.getMonth()]} ${d.getDate()}`;
    const fullLabel =
      offset === 0
        ? 'Today'
        : offset === 1
          ? 'Yesterday'
          : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    daily14.push({
      key: dk,
      label,
      fullLabel,
      thinkSec: hit ? hit.thinkSec : 0,
      waitSec: hit ? hit.waitSec : 0,
      wallOnlySec: hit ? hit.wallOnlySec : 0,
      totalSec: hit ? hit.totalSec : 0,
      games: hit ? hit.games : []
    });
  }

  const yesterdayBucket = daily14[12];
  const todayBucket = daily14[13];
  state.chartRefsData.daily14Buckets = daily14;
  state.chartRefsData.todayGames = todayBucket.games;
  state.chartRefsData.yesterdayGames = yesterdayBucket.games;

  // Populate Today vs. Yesterday mini cards & delta pill
  const formatDaySub = (bk) => {
    const n = bk.games.length;
    if (n === 0) return '0 games';
    if (bk.thinkSec > 0 || bk.waitSec > 0) {
      return `${n} game${n === 1 ? '' : 's'} · ${formatDuration(bk.thinkSec)} think / ${formatDuration(bk.waitSec)} wait`;
    }
    return `${n} game${n === 1 ? '' : 's'}`;
  };

  const todayValEl = document.getElementById('ts-today-val');
  const todaySubEl = document.getElementById('ts-today-sub');
  const yestValEl = document.getElementById('ts-yesterday-val');
  const yestSubEl = document.getElementById('ts-yesterday-sub');
  const deltaPillEl = document.getElementById('ts-ty-delta-pill');

  if (todayValEl) todayValEl.textContent = todayBucket.totalSec > 0 ? formatDuration(todayBucket.totalSec) : '0m';
  if (todaySubEl) todaySubEl.textContent = formatDaySub(todayBucket);
  if (yestValEl) yestValEl.textContent = yesterdayBucket.totalSec > 0 ? formatDuration(yesterdayBucket.totalSec) : '0m';
  if (yestSubEl) yestSubEl.textContent = formatDaySub(yesterdayBucket);

  if (deltaPillEl) {
    const diffSec = todayBucket.totalSec - yesterdayBucket.totalSec;
    if (todayBucket.totalSec === 0 && yesterdayBucket.totalSec === 0) {
      deltaPillEl.textContent = 'No games today or yesterday';
      deltaPillEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-400 border border-slate-700';
    } else if (Math.abs(diffSec) < 30) {
      deltaPillEl.textContent = 'Same as yesterday';
      deltaPillEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-200 border border-slate-700';
    } else if (diffSec > 0) {
      deltaPillEl.textContent = `+${formatDuration(diffSec)} vs yesterday`;
      deltaPillEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
    } else {
      deltaPillEl.textContent = `−${formatDuration(Math.abs(diffSec))} vs yesterday`;
      deltaPillEl.className = 'px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30';
    }
  }

  // 14-day summary pills
  const total14Sec = daily14.reduce((s, b) => s + b.totalSec, 0);
  const active14Days = daily14.filter((b) => b.totalSec > 0).length;
  const avg14El = document.getElementById('ts-14d-avg-pill');
  const active14El = document.getElementById('ts-14d-active-pill');
  if (avg14El) avg14El.textContent = `Avg: ${formatDuration(total14Sec / 14)}/day`;
  if (active14El) active14El.textContent = `${active14Days}/14 active days`;

  // Chart A: Today vs. Yesterday Comparison Bar Graph
  destroyChart('todayYesterday');
  const tyCanvas = document.getElementById('today-yesterday-chart');
  if (tyCanvas) {
    const tyBuckets = [yesterdayBucket, todayBucket];
    const toMins = (sec) => Math.round((sec / 60) * 10) / 10;
    const tyDatasets = [
      {
        label: 'Thinking (min)',
        data: tyBuckets.map((b) => toMins(b.thinkSec)),
        backgroundColor: '#38bdf8',
        borderRadius: 5,
        barPercentage: 0.55
      },
      {
        label: 'Waiting (min)',
        data: tyBuckets.map((b) => toMins(b.waitSec)),
        backgroundColor: '#f59e0b',
        borderRadius: 5,
        barPercentage: 0.55
      }
    ];
    if (tyBuckets.some((b) => b.wallOnlySec > 0)) {
      tyDatasets.push({
        label: 'Other Live (min)',
        data: tyBuckets.map((b) => toMins(b.wallOnlySec)),
        backgroundColor: '#64748b',
        borderRadius: 5,
        barPercentage: 0.55
      });
    }

    state.charts.todayYesterday = new Chart(tyCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: ['Yesterday', 'Today'],
        datasets: tyDatasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        onClick: (evt, elements) => {
          if (!elements || elements.length === 0) return;
          const idx = elements[0].index;
          if (!shouldDrilldownFromChart('todayYesterday', idx, evt)) return;
          const bk = tyBuckets[idx];
          if (bk && bk.games.length > 0) {
            openDrilldown(`${bk.fullLabel}'s Live Games`, bk.games, 'all');
          }
        },
        plugins: {
          legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              afterBody: (items) => {
                const bk = tyBuckets[items[0]?.dataIndex];
                if (!bk) return '';
                return `Total: ${formatDuration(bk.totalSec)} (${bk.games.length} game${bk.games.length === 1 ? '' : 's'})`;
              }
            }
          }
        },
        scales: {
          x: { stacked: true, ticks: { color: '#e2e8f0', font: { size: 12, weight: '600' } }, grid: { display: false } },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { color: '#94a3b8', callback: (v) => `${v}m` },
            grid: { color: 'rgba(148,163,184,0.08)' }
          }
        }
      }
    });
  }

  // Chart B: Daily Time Spent vs. Win % (Last 14 Days)
  destroyChart('daily14');
  const d14Canvas = document.getElementById('daily-14d-chart');
  if (d14Canvas) {
    const toMins = (sec) => Math.round((sec / 60) * 10) / 10;
    const d14WinRates = daily14.map((b) => {
      if (b.games.length === 0) return null;
      const w = b.games.filter((g) => g.result === 'win').length;
      return pct(w, b.games.length);
    });
    const d14Datasets = [
      {
        label: 'Thinking (min)',
        data: daily14.map((b) => toMins(b.thinkSec)),
        backgroundColor: '#38bdf8',
        borderRadius: 4,
        yAxisID: 'y',
        order: 2
      },
      {
        label: 'Waiting (min)',
        data: daily14.map((b) => toMins(b.waitSec)),
        backgroundColor: '#f59e0b',
        borderRadius: 4,
        yAxisID: 'y',
        order: 2
      }
    ];
    if (daily14.some((b) => b.wallOnlySec > 0)) {
      d14Datasets.push({
        label: 'Other Live (min)',
        data: daily14.map((b) => toMins(b.wallOnlySec)),
        backgroundColor: '#64748b',
        borderRadius: 4,
        yAxisID: 'y',
        order: 2
      });
    }
    d14Datasets.push({
      label: 'Win %',
      type: 'line',
      data: d14WinRates,
      borderColor: '#10b981',
      backgroundColor: '#10b981',
      borderWidth: 2.2,
      pointRadius: 3.5,
      pointHoverRadius: 5.5,
      tension: 0.25,
      spanGaps: true,
      yAxisID: 'y1',
      order: 1
    });

    state.charts.daily14 = new Chart(d14Canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: daily14.map((b) => b.label),
        datasets: d14Datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        onClick: (evt, elements) => {
          if (!elements || elements.length === 0) return;
          const idx = elements[0].index;
          if (!shouldDrilldownFromChart('daily14', idx, evt)) return;
          const bk = state.chartRefsData.daily14Buckets[idx];
          if (bk && bk.games.length > 0) {
            openDrilldown(`Time Spent — ${bk.fullLabel}`, bk.games, 'all');
          }
        },
        plugins: {
          legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              title: (items) => daily14[items[0]?.dataIndex]?.fullLabel || '',
              label: (ctx) => {
                if (ctx.dataset.yAxisID === 'y1') {
                  return ctx.parsed.y === null ? 'Win %: —' : `Win %: ${ctx.parsed.y}%`;
                }
                return `${ctx.dataset.label}: ${ctx.parsed.y}m`;
              },
              afterBody: (items) => {
                const bk = daily14[items[0]?.dataIndex];
                if (!bk) return '';
                if (bk.games.length === 0) return 'Rest day (0 games)';
                const w = bk.games.filter((g) => g.result === 'win').length;
                const d = bk.games.filter((g) => g.result === 'draw').length;
                const l = bk.games.filter((g) => g.result === 'loss').length;
                return `Total: ${formatDuration(bk.totalSec)} · ${bk.games.length} games (${w}W-${d}D-${l}L)`;
              }
            }
          }
        },
        scales: {
          x: {
            stacked: true,
            ticks: { color: '#94a3b8', font: { size: 10 }, maxRotation: 45 },
            grid: { display: false }
          },
          y: {
            position: 'left',
            stacked: true,
            beginAtZero: true,
            ticks: { color: '#94a3b8', callback: (v) => `${v}m` },
            grid: { color: 'rgba(148,163,184,0.08)' }
          },
          y1: {
            position: 'right',
            min: 0,
            max: 100,
            ticks: { color: '#34d399', callback: (v) => `${v}%` },
            grid: { display: false }
          }
        }
      }
    });
  }

  const eloMap = buildEloDeltaMap(getActiveSourceGames());

  // Chart C: Daily Playtime Sweet Spot vs. Win % (<30m, 30-60m, 1-2h, 2h+)
  destroyChart('timeVolumeWin');
  const volTiers = [
    { label: 'Light (<30m)', min: 0, max: 1800, days: 0, games: [], w: 0, d: 0, l: 0, eloNet: 0 },
    { label: 'Focused (30–60m)', min: 1800, max: 3600, days: 0, games: [], w: 0, d: 0, l: 0, eloNet: 0 },
    { label: 'Heavy (1–2h)', min: 3600, max: 7200, days: 0, games: [], w: 0, d: 0, l: 0, eloNet: 0 },
    { label: 'Marathon (2h+)', min: 7200, max: Infinity, days: 0, games: [], w: 0, d: 0, l: 0, eloNet: 0 }
  ];

  dayDataMap.forEach((dayEntry) => {
    if (!dayEntry.totalSec || dayEntry.games.length === 0) return;
    const tier = volTiers.find((t) => dayEntry.totalSec >= t.min && dayEntry.totalSec < t.max);
    if (!tier) return;
    tier.days++;
    dayEntry.games.forEach((g) => {
      tier.games.push(g);
      tier.eloNet += eloMap.get(g.id) || 0;
      if (g.result === 'win') tier.w++;
      else if (g.result === 'draw') tier.d++;
      else tier.l++;
    });
  });

  state.chartRefsData.volumeTierBuckets = volTiers;

  const sweetBadge = document.getElementById('ts-sweet-spot-badge');
  if (sweetBadge) {
    const qualified = volTiers.filter((t) => t.games.length >= 5);
    if (qualified.length > 0) {
      const best = [...qualified].sort((a, b) => pct(b.w, b.games.length) - pct(a.w, a.games.length))[0];
      sweetBadge.textContent = `Sweet spot: ${best.label} (${pct(best.w, best.games.length)}% Win)`;
      sweetBadge.classList.remove('hidden');
    } else {
      sweetBadge.classList.add('hidden');
    }
  }

  const volCanvas = document.getElementById('time-volume-win-chart');
  if (volCanvas) {
    const volWinPcts = volTiers.map((t) => pct(t.w, t.games.length));
    const volColors = volTiers.map((t, i) => {
      if (t.games.length === 0) return '#334155';
      const wr = volWinPcts[i];
      if (wr >= 55) return '#10b981';
      if (wr >= 47) return '#38bdf8';
      return '#f43f5e';
    });

    state.charts.timeVolumeWin = new Chart(volCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: volTiers.map((t) => `${t.label} (${t.days}d)`),
        datasets: [
          {
            label: 'Win %',
            data: volWinPcts,
            backgroundColor: volColors,
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (evt, elements) => {
          if (!elements || elements.length === 0) return;
          const idx = elements[0].index;
          if (!shouldDrilldownFromChart('timeVolumeWin', idx, evt)) return;
          const t = state.chartRefsData.volumeTierBuckets[idx];
          if (t && t.games.length > 0) {
            openDrilldown(`Daily Playtime: ${t.label} (${t.days} days)`, t.games, 'all');
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              label: (ctx) => `Win %: ${ctx.parsed.y}%`,
              afterBody: (items) => {
                const t = volTiers[items[0]?.dataIndex];
                if (!t || t.games.length === 0) return 'No active days in this tier';
                const lines = [
                  `Days: ${t.days} · Games: ${t.games.length} (${t.w}W-${t.d}D-${t.l}L)`,
                  `Score (W + ½D): ${pct(t.w + t.d * 0.5, t.games.length)}%`
                ];
                if (!state.settings.zenMode) {
                  lines.push(`Net ELO: ${t.eloNet >= 0 ? '+' : ''}${t.eloNet}`);
                }
                return lines;
              }
            }
          }
        },
        scales: {
          x: { ticks: { color: '#e2e8f0', font: { size: 10 } }, grid: { display: false } },
          y: {
            min: 0,
            max: 100,
            ticks: { color: '#94a3b8', callback: (v) => `${v}%` },
            grid: {
              color: (ctx) => (ctx.tick && ctx.tick.value === 50 ? 'rgba(226,232,240,0.3)' : 'rgba(148,163,184,0.08)')
            }
          }
        }
      }
    });
  }

  // Chart D: Thinking Pace vs. Win Rate (Played Faster / Even / Thought Longer)
  destroyChart('timePaceWin');
  const paceBuckets = [
    { label: 'Played Faster (<45%)', test: (share) => share < 0.45, games: [], w: 0, d: 0, l: 0, mySec: 0, myMoves: 0, eloNet: 0 },
    { label: 'Even Pace (45–55%)', test: (share) => share >= 0.45 && share <= 0.55, games: [], w: 0, d: 0, l: 0, mySec: 0, myMoves: 0, eloNet: 0 },
    { label: 'Thought Longer (>55%)', test: (share) => share > 0.55, games: [], w: 0, d: 0, l: 0, mySec: 0, myMoves: 0, eloNet: 0 }
  ];

  let winThinkSec = 0;
  let winMoves = 0;
  let lossThinkSec = 0;
  let lossMoves = 0;

  clockGamesList.forEach(({ game, ts }) => {
    const tot = (ts.myThinkSec || 0) + (ts.oppWaitSec || 0);
    if (tot <= 0) return;
    const share = (ts.myThinkSec || 0) / tot;
    const pb = paceBuckets.find((b) => b.test(share));
    if (pb) {
      pb.games.push(game);
      pb.mySec += ts.myThinkSec || 0;
      pb.myMoves += ts.myMoves || 0;
      pb.eloNet += eloMap.get(game.id) || 0;
      if (game.result === 'win') pb.w++;
      else if (game.result === 'draw') pb.d++;
      else pb.l++;
    }
    if (game.result === 'win') {
      winThinkSec += ts.myThinkSec || 0;
      winMoves += ts.myMoves || 0;
    } else if (game.result === 'loss') {
      lossThinkSec += ts.myThinkSec || 0;
      lossMoves += ts.myMoves || 0;
    }
  });

  state.chartRefsData.paceWinBuckets = paceBuckets;

  const wlPaceEl = document.getElementById('ts-wl-pace-pill');
  if (wlPaceEl) {
    if (winMoves > 0 && lossMoves > 0) {
      const winAvg = (winThinkSec / winMoves).toFixed(1);
      const lossAvg = (lossThinkSec / lossMoves).toFixed(1);
      wlPaceEl.textContent = `Wins: ${winAvg}s/mv · Losses: ${lossAvg}s/mv`;
    } else {
      wlPaceEl.textContent = 'Wins vs Losses: —';
    }
  }

  const paceCanvas = document.getElementById('time-pace-win-chart');
  if (paceCanvas) {
    const paceWinPcts = paceBuckets.map((b) => pct(b.w, b.games.length));
    const paceColors = paceBuckets.map((b, i) => {
      if (b.games.length === 0) return '#334155';
      const wr = paceWinPcts[i];
      if (wr >= 55) return '#10b981';
      if (wr >= 47) return '#38bdf8';
      return '#f43f5e';
    });

    state.charts.timePaceWin = new Chart(paceCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: paceBuckets.map((b) => `${b.label} (${b.games.length})`),
        datasets: [
          {
            label: 'Win %',
            data: paceWinPcts,
            backgroundColor: paceColors,
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (evt, elements) => {
          if (!elements || elements.length === 0) return;
          const idx = elements[0].index;
          if (!shouldDrilldownFromChart('timePaceWin', idx, evt)) return;
          const b = state.chartRefsData.paceWinBuckets[idx];
          if (b && b.games.length > 0) {
            openDrilldown(`Clock Pace: ${b.label}`, b.games, 'all');
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              label: (ctx) => `Win %: ${ctx.parsed.y}%`,
              afterBody: (items) => {
                const b = paceBuckets[items[0]?.dataIndex];
                if (!b || b.games.length === 0) return 'No games in this bucket';
                const avgMv = b.myMoves > 0 ? `${(b.mySec / b.myMoves).toFixed(1)}s/move` : '—';
                const lines = [
                  `Games: ${b.games.length} (${b.w}W-${b.d}D-${b.l}L)`,
                  `Your avg pace: ${avgMv}`
                ];
                if (!state.settings.zenMode) {
                  lines.push(`Net ELO: ${b.eloNet >= 0 ? '+' : ''}${b.eloNet}`);
                }
                return lines;
              }
            }
          }
        },
        scales: {
          x: { ticks: { color: '#e2e8f0', font: { size: 10 } }, grid: { display: false } },
          y: {
            min: 0,
            max: 100,
            ticks: { color: '#94a3b8', callback: (v) => `${v}%` },
            grid: {
              color: (ctx) => (ctx.tick && ctx.tick.value === 50 ? 'rgba(226,232,240,0.3)' : 'rgba(148,163,184,0.08)')
            }
          }
        }
      }
    });
  }

  // Chart 1: Time Spent Over Time (Thinking vs Waiting)
  destroyChart('timeSpent');
  const sortedBuckets = Array.from(bucketsMap.values()).sort((a, b) => a.key.localeCompare(b.key));
  state.chartRefsData.timeSpentBuckets = sortedBuckets;

  const tsCanvas = document.getElementById('time-spent-chart');
  if (tsCanvas) {
    const maxBucketSec = sortedBuckets.reduce((m, b) => Math.max(m, b.thinkSec + b.waitSec + b.wallOnlySec), 0);
    const useHours = maxBucketSec >= 7200;
    const div = useHours ? 3600 : 60;
    const unit = useHours ? 'h' : 'm';
    const roundVal = (sec) => Math.round((sec / div) * 10) / 10;

    const datasets = [
      {
        label: `Thinking (${unit})`,
        data: sortedBuckets.map((b) => roundVal(b.thinkSec)),
        backgroundColor: '#38bdf8',
        borderRadius: 3
      },
      {
        label: `Waiting (${unit})`,
        data: sortedBuckets.map((b) => roundVal(b.waitSec)),
        backgroundColor: '#f59e0b',
        borderRadius: 3
      }
    ];
    if (sortedBuckets.some((b) => b.wallOnlySec > 0)) {
      datasets.push({
        label: `Other Live (${unit})`,
        data: sortedBuckets.map((b) => roundVal(b.wallOnlySec)),
        backgroundColor: '#64748b',
        borderRadius: 3
      });
    }

    state.charts.timeSpent = new Chart(tsCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: sortedBuckets.length ? sortedBuckets.map((b) => b.label) : ['No Data'],
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        onClick: (evt, elements) => {
          if (!elements || elements.length === 0) return;
          const idx = elements[0].index;
          if (!shouldDrilldownFromChart('timeSpent', idx, evt)) return;
          const bk = state.chartRefsData.timeSpentBuckets[idx];
          if (!bk) return;
          const lbl = period === 'week' ? `Week of ${bk.label}` : bk.label;
          openDrilldown(`Time Spent — ${lbl}`, bk.games, 'all');
        },
        plugins: {
          legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              afterBody: (items) => {
                const idx = items[0]?.dataIndex;
                const bk = sortedBuckets[idx];
                if (!bk) return '';
                const tot = bk.thinkSec + bk.waitSec + bk.wallOnlySec;
                return `Total: ${formatDuration(tot)} across ${bk.games.length} game${bk.games.length === 1 ? '' : 's'}`;
              }
            }
          }
        },
        scales: {
          x: { stacked: true, ticks: { color: '#94a3b8', maxTicksLimit: 12, font: { size: 10 } }, grid: { display: false } },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { color: '#94a3b8', callback: (v) => `${v}${unit}` },
            grid: { color: 'rgba(148,163,184,0.08)' }
          }
        }
      }
    });
  }

  // Chart 2: Thinking Pace by Game Phase (sec/move — You vs Opponent)
  destroyChart('timePhase');
  const tpCanvas = document.getElementById('time-phase-chart');
  if (tpCanvas) {
    const avgArr = (secs, counts) => secs.map((s, i) => (counts[i] > 0 ? Math.round((s / counts[i]) * 10) / 10 : 0));
    const myPhaseAvg = avgArr(phaseMySec, phaseMyMoves);
    const oppPhaseAvg = avgArr(phaseOppSec, phaseOppMoves);

    state.charts.timePhase = new Chart(tpCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: [
          `Opening (1–10)`,
          `Middlegame (11–30)`,
          `Endgame (31+)`
        ],
        datasets: [
          { label: 'You (sec/move)', data: myPhaseAvg, backgroundColor: '#38bdf8', borderRadius: 6 },
          { label: 'Opponent (sec/move)', data: oppPhaseAvg, backgroundColor: '#f59e0b', borderRadius: 6 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}s`
            }
          }
        },
        scales: {
          x: { ticks: { color: '#e2e8f0', font: { size: 11 } }, grid: { display: false } },
          y: {
            beginAtZero: true,
            ticks: { color: '#94a3b8', callback: (v) => `${v}s` },
            grid: { color: 'rgba(148,163,184,0.08)' }
          }
        }
      }
    });
  }

  refreshIcons();
}

export function renderTimeTiltTab(games) {
  renderStopInsightsSection(games);
  renderTimeSpentSection(games);
  const chrono = [...games].sort((a, b) => a.endTime - b.endTime);

  const blocks = [
    { label: 'Early (4–8 AM)', test: (h) => h >= 4 && h < 8, g: 0, w: 0, list: [] },
    { label: 'Morning (8–12 PM)', test: (h) => h >= 8 && h < 12, g: 0, w: 0, list: [] },
    { label: 'Afternoon (12–5 PM)', test: (h) => h >= 12 && h < 17, g: 0, w: 0, list: [] },
    { label: 'Evening (5–9 PM)', test: (h) => h >= 17 && h < 21, g: 0, w: 0, list: [] },
    { label: 'Late (9 PM–4 AM)', test: (h) => h >= 21 || h < 4, g: 0, w: 0, list: [] }
  ];

  const dowNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dow = dowNames.map((name) => ({ name, g: 0, w: 0, list: [] }));

  const sessionBuckets = [
    { label: 'Game 1', g: 0, w: 0, list: [] },
    { label: 'Game 2', g: 0, w: 0, list: [] },
    { label: 'Game 3', g: 0, w: 0, list: [] },
    { label: 'Game 4+', g: 0, w: 0, list: [] }
  ];
  const afterWinGames = [];
  const afterLossGames = [];
  let afterWinWins = 0;
  let afterLossWins = 0;
  let sessionIdx = 0;
  let prevGame = null;
  const SESSION_GAP_MS = 45 * 60 * 1000;

  chrono.forEach((g) => {
    const d = new Date(g.endTime);
    const h = d.getHours();
    const b = blocks.find((bl) => bl.test(h));
    if (b) {
      b.g++;
      b.list.push(g);
      if (g.result === 'win') b.w++;
    }
    const dw = dow[d.getDay()];
    if (dw) {
      dw.g++;
      dw.list.push(g);
      if (g.result === 'win') dw.w++;
    }

    if (prevGame && getBreakBetweenGamesMs(prevGame, g) <= SESSION_GAP_MS) {
      sessionIdx++;
      if (prevGame.result === 'win') {
        afterWinGames.push(g);
        if (g.result === 'win') afterWinWins++;
      } else if (prevGame.result === 'loss') {
        afterLossGames.push(g);
        if (g.result === 'win') afterLossWins++;
      }
    } else {
      sessionIdx = 0;
    }
    const sb = sessionBuckets[Math.min(sessionIdx, 3)];
    sb.g++;
    sb.list.push(g);
    if (g.result === 'win') sb.w++;
    prevGame = g;
  });

  state.chartRefsData.todBlocks = blocks;
  state.chartRefsData.sessionBuckets = sessionBuckets;
  state.chartRefsData.dowBuckets = dow;
  state.chartRefsData.afterWinGames = afterWinGames;
  state.chartRefsData.afterLossGames = afterLossGames;

  const afterWinTotal = afterWinGames.length;
  const afterLossTotal = afterLossGames.length;
  document.getElementById('tilt-after-win').textContent = afterWinTotal ? `${pct(afterWinWins, afterWinTotal)}%` : '—';
  document.getElementById('tilt-after-win-sub').textContent = `${afterWinWins}/${afterWinTotal} games after a win`;
  document.getElementById('tilt-after-loss').textContent = afterLossTotal ? `${pct(afterLossWins, afterLossTotal)}%` : '—';
  document.getElementById('tilt-after-loss-sub').textContent = `${afterLossWins}/${afterLossTotal} games after a loss`;

  const qualifyingBlocks = blocks.filter((b) => b.g >= 3);
  if (qualifyingBlocks.length > 0) {
    const best = [...qualifyingBlocks].sort((a, b) => pct(b.w, b.g) - pct(a.w, a.g))[0];
    state.chartRefsData.bestTimeGames = best.list;
    state.chartRefsData.bestTimeLabel = best.label;
    document.getElementById('best-time-slot').textContent = best.label.split(' ')[0];
    document.getElementById('best-time-sub').textContent = `${pct(best.w, best.g)}% win rate across ${best.g} games`;
  } else {
    state.chartRefsData.bestTimeGames = [];
    state.chartRefsData.bestTimeLabel = '';
    document.getElementById('best-time-slot').textContent = '—';
    document.getElementById('best-time-sub').textContent = 'Need at least 3 games in a slot';
  }

  if (typeof Chart === 'undefined') return;

  destroyChart('tod');
  state.charts.tod = new Chart(document.getElementById('tod-chart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: blocks.map((b) => b.label),
      datasets: [
        { label: 'Win %', data: blocks.map((b) => pct(b.w, b.g)), backgroundColor: '#10b981', borderRadius: 6, yAxisID: 'y' },
        { label: 'Games', data: blocks.map((b) => b.g), type: 'line', borderColor: '#38bdf8', backgroundColor: '#38bdf8', tension: 0.3, yAxisID: 'y1' }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const idx = elements[0].index;
        if (!shouldDrilldownFromChart('tod', idx, evt)) return;
        const b = state.chartRefsData.todBlocks[idx];
        if (b) openDrilldown(`Time of Day: ${b.label}`, b.list);
      },
      plugins: { legend: { labels: { color: '#cbd5e1', font: { size: 11 } } } },
      scales: {
        x: { ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { display: false } },
        y: { position: 'left', max: 100, ticks: { color: '#94a3b8', callback: (v) => v + '%' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y1: { position: 'right', ticks: { color: '#38bdf8' }, grid: { display: false } }
      }
    }
  });

  destroyChart('session');
  state.charts.session = new Chart(document.getElementById('session-chart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: sessionBuckets.map((b) => `${b.label} (${b.g})`),
      datasets: [
        {
          label: 'Win %',
          data: sessionBuckets.map((b) => pct(b.w, b.g)),
          backgroundColor: ['#10b981', '#34d399', '#f59e0b', '#f43f5e'],
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const idx = elements[0].index;
        if (!shouldDrilldownFromChart('session', idx, evt)) return;
        const sb = state.chartRefsData.sessionBuckets[idx];
        if (sb) openDrilldown(`Session ${sb.label}`, sb.list);
      },
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#e2e8f0' }, grid: { display: false } },
        y: { max: 100, ticks: { color: '#94a3b8', callback: (v) => v + '%' }, grid: { color: 'rgba(148,163,184,0.08)' } }
      }
    }
  });

  destroyChart('dow');
  state.charts.dow = new Chart(document.getElementById('dow-chart').getContext('2d'), {
    type: 'bar',
    data: {
      labels: dow.map((d) => d.name),
      datasets: [
        { label: 'Win %', data: dow.map((d) => pct(d.w, d.g)), backgroundColor: '#10b981', borderRadius: 6, yAxisID: 'y' },
        { label: 'Games', data: dow.map((d) => d.g), type: 'line', borderColor: '#f59e0b', backgroundColor: '#f59e0b', tension: 0.3, yAxisID: 'y1' }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const idx = elements[0].index;
        if (!shouldDrilldownFromChart('dow', idx, evt)) return;
        const d = state.chartRefsData.dowBuckets[idx];
        if (d) openDrilldown(`Played on ${d.name}`, d.list);
      },
      plugins: { legend: { labels: { color: '#cbd5e1', font: { size: 11 } } } },
      scales: {
        x: { ticks: { color: '#e2e8f0' }, grid: { display: false } },
        y: { position: 'left', max: 100, ticks: { color: '#94a3b8', callback: (v) => v + '%' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y1: { position: 'right', ticks: { color: '#f59e0b' }, grid: { display: false } }
      }
    }
  });
}

export function renderGamesTab(games) {
  const q = state.filters.gameSearch.trim().toLowerCase();
  const searched = q
    ? games.filter(
        (g) =>
          (g.oppName || '').toLowerCase().includes(q) ||
          (g.openingName || '').toLowerCase().includes(q) ||
          (g.termination || '').toLowerCase().includes(q) ||
          (g.username || '').toLowerCase().includes(q)
      )
    : games;

  const total = searched.length;
  const pageSize = state.settings.pageSize;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (state.settings.gamePage > totalPages) state.settings.gamePage = totalPages;
  const start = (state.settings.gamePage - 1) * pageSize;
  const pageRows = searched.slice(start, start + pageSize);

  const tbody = document.getElementById('games-table-body');
  if (tbody) {
    if (pageRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-8 text-center text-slate-500">No games found for the current filters.</td></tr>`;
    } else {
      tbody.innerHTML = pageRows
        .map((g) => {
          const resBadge =
            g.result === 'win'
              ? '<span class="px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-500/15 text-emerald-300">Win</span>'
              : g.result === 'draw'
                ? '<span class="px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-500/20 text-slate-300">Draw</span>'
                : '<span class="px-2 py-0.5 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-300">Loss</span>';

          const oppRatingTxt = !state.settings.zenMode && g.oppRating ? ` <span class="text-slate-500">(${g.oppRating})</span>` : '';
          const myRatingTxt = !state.settings.zenMode && g.myRating ? ` <span class="text-slate-500">(${g.myRating})</span>` : '';
          const colorDot =
            g.color === 'white'
              ? '<span class="inline-block w-2.5 h-2.5 rounded-full bg-slate-100 border border-slate-400 mr-1.5"></span>White'
              : '<span class="inline-block w-2.5 h-2.5 rounded-full bg-slate-900 border border-slate-500 mr-1.5"></span>Black';

          return `
            <tr class="hover:bg-slate-800/40 transition">
              <td class="py-2.5 px-4 text-slate-400 whitespace-nowrap">${escapeHtml(formatDateTime(g.endTime))}</td>
              <td class="py-2.5 px-3 whitespace-nowrap">
                <span class="font-medium text-slate-200">${escapeHtml(g.username)}</span>${myRatingTxt}
                <span class="ml-1 text-[10px] uppercase text-slate-500">${g.platform === 'chesscom' ? 'CC' : 'Li'}</span>
              </td>
              <td class="py-2.5 px-3 whitespace-nowrap text-slate-300">${colorDot}</td>
              <td class="py-2.5 px-3 text-slate-200">${escapeHtml(g.oppName)}${oppRatingTxt}</td>
              <td class="py-2.5 px-3 capitalize text-slate-400">${escapeHtml(g.timeClass)}</td>
              <td class="py-2.5 px-3 text-slate-300 max-w-xs truncate" title="${escapeHtml(g.openingName)}">${escapeHtml(g.openingName)}</td>
              <td class="py-2.5 px-3 whitespace-nowrap">
                ${resBadge}
                <span class="text-[11px] text-slate-500 capitalize ml-1">${escapeHtml(g.termination)}</span>
              </td>
              <td class="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                ${g.pgn ? `<button type="button" data-log-analyze="${escapeHtml(g.id)}" class="text-sky-400 hover:text-sky-300 font-medium text-xs cursor-pointer">Analyze</button>` : ''}
                ${g.url ? `<a href="${escapeHtml(g.url)}" target="_blank" rel="noopener noreferrer" class="text-emerald-400 hover:text-emerald-300 font-medium text-xs">Open ↗</a>` : '<span class="text-slate-600">—</span>'}
              </td>
            </tr>
          `;
        })
        .join('');

      tbody.querySelectorAll('[data-log-analyze]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const gid = btn.getAttribute('data-log-analyze');
          const target = pageRows.find((x) => x.id === gid);
          if (target) callbacks.openGameInAnalyzer(target);
        });
      });
    }
  }

  const info = document.getElementById('games-page-info');
  if (info) {
    info.textContent = total ? `Showing ${start + 1}–${Math.min(start + pageSize, total)} of ${total}` : 'Showing 0 of 0';
  }
  document.getElementById('prev-page-btn').disabled = state.settings.gamePage <= 1;
  document.getElementById('next-page-btn').disabled = state.settings.gamePage >= totalPages;
}
