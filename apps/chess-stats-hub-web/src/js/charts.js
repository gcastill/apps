// ============================================================================
// Overview Charts, Calendar Heatmap, Phase Insights & WDL Drag-to-Zoom
// ============================================================================

import { state } from './state.js';
import {
  escapeHtml,
  pct,
  formatDateShort,
  refreshIcons,
  destroyChart,
  isTouchInteraction,
  shouldDrilldownFromChart,
  getActiveSourceGames,
  buildEloDeltaMap,
  getFilteredGames,
  computeSummary
} from './utils.js';
import { openDrilldown } from './drilldown.js';
import { renderCheckmatePatternsSection } from './checkmate-patterns.js';

let wdlZoomBound = false;

export function bindWdlZoomEvents() {
  if (wdlZoomBound) return;
  wdlZoomBound = true;

  const resetZoom = () => {
    if (!state.wdlZoomRange) return;
    state.wdlZoomRange = null;
    renderWdlPeriodChart(getFilteredGames());
  };
  document.getElementById('wdl-reset-zoom-btn')?.addEventListener('click', resetZoom);

  const wdlCanvas = document.getElementById('wdl-period-chart');
  const dragBox = document.getElementById('wdl-drag-selection');
  const dragLabel = document.getElementById('wdl-drag-label');
  if (!wdlCanvas || !dragBox) return;

  let dragState = null;

  function getBarIndexFromClientX(clientX) {
    const chart = state.charts.wdlPeriod;
    const buckets = state.wdlDisplayBuckets;
    if (!chart || !chart.chartArea || !buckets || buckets.length === 0) return null;
    const rect = wdlCanvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const area = chart.chartArea;
    const clampedX = Math.max(area.left, Math.min(area.right, x));
    let idx = chart.scales.x.getValueForPixel(clampedX);
    if (!Number.isFinite(idx)) {
      const ratio = (clampedX - area.left) / Math.max(1, area.right - area.left);
      idx = Math.round(ratio * (buckets.length - 1));
    }
    idx = Math.max(0, Math.min(buckets.length - 1, Math.round(idx)));
    return { idx, x: clampedX, area };
  }

  function startDrag(clientX, clientY, isTouch = false) {
    const info = getBarIndexFromClientX(clientX);
    if (!info || state.wdlDisplayBuckets.length === 0) return;
    dragState = {
      startX: info.x,
      currentX: info.x,
      startClientX: clientX,
      startClientY: clientY,
      startIdx: info.idx,
      currentIdx: info.idx,
      area: info.area,
      isTouch,
      cancelled: false,
      dragging: false
    };
  }

  function moveDrag(clientX, clientY) {
    if (!dragState || dragState.cancelled) return;
    const dx = Math.abs(clientX - dragState.startClientX);
    const dy = Math.abs(clientY - dragState.startClientY);

    // If user is scrolling vertically on touch, cancel chart drag/tap immediately
    if (!dragState.dragging && dy > 10 && dy >= dx) {
      dragState.cancelled = true;
      dragBox.classList.add('hidden');
      return;
    }

    const info = getBarIndexFromClientX(clientX);
    if (!info) return;
    dragState.currentX = info.x;
    dragState.currentIdx = info.idx;

    if (!dragState.dragging && dx >= 10 && state.wdlDisplayBuckets.length >= 2) {
      dragState.dragging = true;
      dragBox.style.top = `${dragState.area.top}px`;
      dragBox.style.height = `${Math.max(0, dragState.area.bottom - dragState.area.top)}px`;
      dragBox.classList.remove('hidden');
    }

    if (dragState.dragging) {
      const left = Math.min(dragState.startX, dragState.currentX);
      const width = Math.max(2, Math.abs(dragState.currentX - dragState.startX));
      dragBox.style.left = `${left}px`;
      dragBox.style.width = `${width}px`;

      const lo = Math.min(dragState.startIdx, dragState.currentIdx);
      const hi = Math.max(dragState.startIdx, dragState.currentIdx);
      const bLo = state.wdlDisplayBuckets[lo];
      const bHi = state.wdlDisplayBuckets[hi];
      if (bLo && bHi && dragLabel) {
        dragLabel.textContent = lo === hi ? bLo.label : `${bLo.label} – ${bHi.label}`;
      }
    }
  }

  function endDrag(evt) {
    if (!dragState) return;
    const ds = dragState;
    dragState = null;
    dragBox.classList.add('hidden');
    if (ds.cancelled) return;

    const movedPx = Math.abs(ds.currentX - ds.startX);
    if (!ds.dragging || movedPx < 10) {
      const b = state.wdlDisplayBuckets[ds.startIdx];
      if (b && b.games) {
        const tapEvt = ds.isTouch ? { native: { pointerType: 'touch' } } : evt;
        if (!shouldDrilldownFromChart('wdlPeriod', b.key, tapEvt)) return;
        let initialRes = 'all';
        const chart = state.charts.wdlPeriod;
        if (chart && evt && !ds.isTouch && state.settings.wdlMode !== 'elo') {
          const hits = chart.getElementsAtEventForMode(evt, 'nearest', { intersect: true }, true);
          if (hits && hits.length > 0) {
            const resMap = ['win', 'draw', 'loss'];
            initialRes = resMap[hits[0].datasetIndex] || 'all';
          }
        }
        const periodLabel = state.settings.wdlPeriod === 'week' ? `Week of ${b.label}` : b.label;
        openDrilldown(`${periodLabel} — W/D/L Breakdown`, b.games, initialRes);
      }
      return;
    }
    const lo = Math.min(ds.startIdx, ds.currentIdx);
    const hi = Math.max(ds.startIdx, ds.currentIdx);
    const bLo = state.wdlDisplayBuckets[lo];
    const bHi = state.wdlDisplayBuckets[hi];
    if (!bLo || !bHi) return;

    state.wdlZoomRange = { startMs: bLo.minMs, endMs: bHi.maxMs };
    renderWdlPeriodChart(getFilteredGames());
    refreshIcons();
  }

  wdlCanvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || isTouchInteraction(e)) return;
    startDrag(e.clientX, e.clientY, false);
  });
  window.addEventListener('mousemove', (e) => {
    if (dragState && !dragState.isTouch) moveDrag(e.clientX, e.clientY);
  });
  window.addEventListener('mouseup', (e) => {
    if (dragState && !dragState.isTouch) endDrag(e);
  });
  wdlCanvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) startDrag(e.touches[0].clientX, e.touches[0].clientY, true);
  }, { passive: true });
  wdlCanvas.addEventListener('touchmove', (e) => {
    if (dragState && dragState.isTouch && e.touches.length === 1) {
      moveDrag(e.touches[0].clientX, e.touches[0].clientY);
    }
  }, { passive: true });
  wdlCanvas.addEventListener('touchend', () => {
    if (dragState && dragState.isTouch) endDrag();
  });
  wdlCanvas.addEventListener('touchcancel', () => {
    dragState = null;
    dragBox.classList.add('hidden');
  });
  wdlCanvas.addEventListener('dblclick', resetZoom);
}

export function renderOverview(games) {
  const s = computeSummary(games);
  document.getElementById('kpi-total-games').textContent = String(s.total);
  document.getElementById('kpi-wdl-sub').textContent = `${s.wins}W · ${s.draws}D · ${s.losses}L`;
  document.getElementById('kpi-win-rate').textContent = s.total ? `${s.winRate}%` : '—';
  document.getElementById('kpi-score-rate').textContent = s.total ? `Score (W + ½D): ${s.scoreRate}%` : 'Score (W + ½D): —';

  const peakEl = document.getElementById('kpi-peak-rating');
  const peakSub = document.getElementById('kpi-rating-sub');
  if (state.settings.zenMode) {
    peakEl.textContent = 'Zen';
    peakSub.textContent = 'Ratings hidden';
  } else {
    peakEl.textContent = s.peakRating ? String(s.peakRating) : '—';
    peakSub.textContent = s.peakRating ? 'Highest in filtered games' : 'No rated games loaded';
  }

  const total7 = s.w7 + s.d7 + s.l7;
  document.getElementById('kpi-7d-record').textContent = total7 ? `${s.w7}-${s.l7}-${s.d7}` : '0-0-0';
  document.getElementById('kpi-streak-sub').textContent = `Best win streak: ${s.bestStreak}`;

  const zenOverlay = document.getElementById('rating-chart-zen-overlay');
  const chartWrap = document.getElementById('rating-chart-wrap');
  if (state.settings.zenMode) {
    zenOverlay.classList.remove('hidden');
    chartWrap.classList.add('hidden');
    destroyChart('rating');
  } else {
    zenOverlay.classList.add('hidden');
    chartWrap.classList.remove('hidden');
    renderRatingChart(games);
  }

  renderWdlPeriodChart(games);
  renderHeatmap();
  renderColorChart(games);
  renderCheckmatePatternsSection(games);
  renderTerminationChart(games);
  renderPhaseInsights(games);
}

export function renderHeatmap() {
  const games = getFilteredGames({ ignoreDateRange: true });
  const container = document.getElementById('heatmap-grid-container');
  const legendEl = document.getElementById('heatmap-legend');
  const subEl = document.getElementById('heatmap-subtitle');
  if (!container) return;

  const weeks = state.settings.heatmapSpan === 52 ? 52 : 26;
  const mode = state.settings.zenMode ? 'volume' : state.settings.heatmapMode || 'elo';

  document.querySelectorAll('.hm-span-btn').forEach((b) => {
    const active = Number(b.getAttribute('data-hm-span')) === weeks;
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });
  document.querySelectorAll('.hm-mode-btn').forEach((b) => {
    const active = b.getAttribute('data-hm-mode') === (state.settings.heatmapMode || 'elo');
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });

  const eloMap = buildEloDeltaMap(getActiveSourceGames());
  const toLocalKey = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dayMap = new Map();

  games.forEach((g) => {
    if (!g.endTime) return;
    const k = toLocalKey(new Date(g.endTime));
    if (!dayMap.has(k)) dayMap.set(k, { key: k, games: [], w: 0, d: 0, l: 0, elo: 0 });
    const cell = dayMap.get(k);
    cell.games.push(g);
    cell.elo += eloMap.get(g.id) || 0;
    if (g.result === 'win') cell.w++;
    else if (g.result === 'draw') cell.d++;
    else cell.l++;
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endSat = new Date(today);
  endSat.setDate(today.getDate() + (6 - today.getDay()));
  const startSun = new Date(endSat);
  startSun.setDate(endSat.getDate() - (weeks * 7 - 1));

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const columns = [];
  const monthHeaders = [];
  let activeDaysCount = 0;
  let lastMonthSeen = -1;

  for (let w = 0; w < weeks; w++) {
    const colDays = [];
    const colStart = new Date(startSun);
    colStart.setDate(startSun.getDate() + w * 7);
    const m = colStart.getMonth();
    if (m !== lastMonthSeen) {
      monthHeaders.push({ col: w, label: monthNames[m] });
      lastMonthSeen = m;
    }
    for (let r = 0; r < 7; r++) {
      const d = new Date(startSun);
      d.setDate(startSun.getDate() + w * 7 + r);
      const isFuture = d > today;
      const k = toLocalKey(d);
      const data = dayMap.get(k) || null;
      if (data && !isFuture) activeDaysCount++;
      colDays.push({ date: d, key: k, isFuture, data });
    }
    columns.push(colDays);
  }

  const cellColor = (cell) => {
    if (cell.isFuture) return 'bg-transparent border-transparent';
    if (!cell.data) return 'bg-slate-900/90 border-slate-800/80';
    if (mode === 'volume') {
      const n = cell.data.games.length;
      if (n >= 7) return 'bg-emerald-400 border-emerald-300/60';
      if (n >= 4) return 'bg-emerald-500/85 border-emerald-400/50';
      if (n >= 2) return 'bg-emerald-700/80 border-emerald-600/50';
      return 'bg-emerald-900/80 border-emerald-800/60';
    }
    const e = cell.data.elo;
    if (e >= 20) return 'bg-emerald-400 border-emerald-300/60';
    if (e >= 8) return 'bg-emerald-500/80 border-emerald-400/50';
    if (e > 0) return 'bg-emerald-800/85 border-emerald-700/60';
    if (e === 0) return 'bg-slate-600/80 border-slate-500/50';
    if (e > -8) return 'bg-rose-900/85 border-rose-700/60';
    if (e > -20) return 'bg-rose-600/85 border-rose-500/60';
    return 'bg-rose-500 border-rose-400/70';
  };

  const monthHeaderRow = columns
    .map((_, idx) => {
      const found = monthHeaders.find((mh) => mh.col === idx);
      return `<div class="w-3.5 text-[10px] text-slate-500 leading-none">${found ? found.label : ''}</div>`;
    })
    .join('');

  const dowLabels = ['', 'Mon', '', 'Wed', '', 'Fri', ''];
  const rowsHtml = [0, 1, 2, 3, 4, 5, 6]
    .map((r) => {
      const cellsHtml = columns
        .map((col) => {
          const cell = col[r];
          const cls = cellColor(cell);
          if (!cell.data || cell.isFuture) {
            const dt = cell.isFuture
              ? ''
              : cell.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
            return `<div class="w-3.5 h-3.5 rounded-[3px] border ${cls}" title="${dt ? escapeHtml(dt + ': 0 games') : ''}"></div>`;
          }
          const dt = cell.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
          const eloTxt = state.settings.zenMode ? '' : ` · ${cell.data.elo >= 0 ? '+' : ''}${cell.data.elo} ELO`;
          const tip = `${dt}: ${cell.data.games.length} game${cell.data.games.length === 1 ? '' : 's'} (${cell.data.w}W · ${cell.data.d}D · ${cell.data.l}L)${eloTxt}`;
          return `<button type="button" data-hm-day="${cell.key}" class="w-3.5 h-3.5 rounded-[3px] border ${cls} hover:ring-2 hover:ring-white/80 transition cursor-pointer" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}"></button>`;
        })
        .join('');
      return `
        <div class="flex items-center gap-1">
          <div class="w-7 text-[10px] text-slate-500 text-right pr-1 select-none">${dowLabels[r]}</div>
          <div class="flex items-center gap-1">${cellsHtml}</div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="space-y-1">
      <div class="flex items-center gap-1">
        <div class="w-7"></div>
        <div class="flex items-center gap-1">${monthHeaderRow}</div>
      </div>
      ${rowsHtml}
    </div>
  `;

  container.querySelectorAll('[data-hm-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.getAttribute('data-hm-day');
      const entry = dayMap.get(k);
      if (!entry) return;
      const label = new Date(k + 'T12:00:00').toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
      openDrilldown(`Games on ${label}`, entry.games, 'all');
    });
  });

  if (subEl) {
    const modeLabel = mode === 'volume' ? 'game volume' : 'daily net ELO Δ';
    subEl.textContent = `${activeDaysCount} active day${activeDaysCount === 1 ? '' : 's'} in last ${weeks} weeks (${modeLabel}) · Click any active square to inspect`;
  }

  if (legendEl) {
    if (mode === 'volume') {
      legendEl.innerHTML = `
        <span>${state.settings.zenMode ? 'Zen Mode active — showing daily game volume' : 'Shaded by games played per day'}</span>
        <div class="flex items-center gap-1.5">
          <span>Less</span>
          <span class="w-3 h-3 rounded-[2px] bg-slate-900 border border-slate-800 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-emerald-900/80 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-emerald-700/80 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-emerald-500/85 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-emerald-400 inline-block"></span>
          <span>More</span>
        </div>
      `;
    } else {
      legendEl.innerHTML = `
        <span>Shaded by daily Net ELO Δ across filtered games</span>
        <div class="flex items-center gap-1.5">
          <span class="text-rose-400">-20+</span>
          <span class="w-3 h-3 rounded-[2px] bg-rose-500 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-rose-600/85 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-rose-900/85 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-slate-600/80 inline-block" title="0 ELO"></span>
          <span class="w-3 h-3 rounded-[2px] bg-emerald-800/85 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-emerald-500/80 inline-block"></span>
          <span class="w-3 h-3 rounded-[2px] bg-emerald-400 inline-block"></span>
          <span class="text-emerald-400">+20+</span>
        </div>
      `;
    }
  }
}

export function renderPhaseInsights(games) {
  destroyChart('phase');
  const canvas = document.getElementById('phase-chart');
  const avgMovesEl = document.getElementById('phase-avg-moves-pill');
  const avgAccEl = document.getElementById('phase-avg-acc-pill');
  const subEl = document.getElementById('phase-subtitle');

  const buckets = [
    { label: 'Opening / Short (<25 moves)', test: (m) => m < 25, list: [] },
    { label: 'Middlegame (25–45 moves)', test: (m) => m >= 25 && m <= 45, list: [] },
    { label: 'Endgame (45+ moves)', test: (m) => m > 45, list: [] }
  ];

  let movesSum = 0;
  let movesCount = 0;
  let accSum = 0;
  let accCount = 0;

  games.forEach((g) => {
    if (typeof g.moves === 'number' && g.moves > 0) {
      movesSum += g.moves;
      movesCount++;
      const b = buckets.find((bk) => bk.test(g.moves));
      if (b) b.list.push(g);
    }
    if (typeof g.myAccuracy === 'number' && Number.isFinite(g.myAccuracy)) {
      accSum += g.myAccuracy;
      accCount++;
    }
  });

  state.chartRefsData.phaseBuckets = buckets;

  if (avgMovesEl) {
    avgMovesEl.textContent = movesCount ? `Avg length: ${(movesSum / movesCount).toFixed(1)} moves` : 'Avg length: —';
  }
  if (avgAccEl) {
    avgAccEl.textContent = accCount ? `Avg accuracy: ${(accSum / accCount).toFixed(1)}% (${accCount} analyzed)` : 'Avg accuracy: —';
  }
  if (subEl) {
    if (games.length > 0 && movesCount === 0) {
      subEl.textContent = 'Move counts not cached on older synced games yet — click Full Resync to populate phase stats.';
    } else {
      subEl.textContent = `Win / Draw / Loss rate across ${movesCount} games with move data · Click any bar to inspect`;
    }
  }

  if (!canvas || typeof Chart === 'undefined') return;

  const calc = (arr) => ({
    w: pct(arr.filter((g) => g.result === 'win').length, arr.length),
    d: pct(arr.filter((g) => g.result === 'draw').length, arr.length),
    l: pct(arr.filter((g) => g.result === 'loss').length, arr.length)
  });
  const stats = buckets.map((b) => calc(b.list));

  state.charts.phase = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: buckets.map((b) => `${b.label} (${b.list.length})`),
      datasets: [
        { label: 'Win %', data: stats.map((s) => s.w), backgroundColor: '#10b981', borderRadius: 4 },
        { label: 'Draw %', data: stats.map((s) => s.d), backgroundColor: '#64748b', borderRadius: 4 },
        { label: 'Loss %', data: stats.map((s) => s.l), backgroundColor: '#f43f5e', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y',
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const el = elements[0];
        if (!shouldDrilldownFromChart('phase', `${el.index}:${el.datasetIndex}`, evt)) return;
        const b = state.chartRefsData.phaseBuckets[el.index];
        if (!b) return;
        const resMap = ['win', 'draw', 'loss'];
        openDrilldown(b.label, b.list, resMap[el.datasetIndex] || 'all');
      },
      plugins: {
        legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.x}%` } }
      },
      scales: {
        x: { stacked: true, max: 100, ticks: { color: '#94a3b8', callback: (v) => v + '%' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { stacked: true, ticks: { color: '#e2e8f0', font: { size: 11, weight: '500' } }, grid: { display: false } }
      }
    }
  });
}

function getPeriodBucket(ms, period) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  const pad = (n) => String(n).padStart(2, '0');
  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  if (period === 'year') return { key: `${y}`, label: `${y}` };
  if (period === 'month') return { key: `${y}-${pad(m + 1)}`, label: `${monthShort[m]} ${String(y).slice(2)}` };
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

export function renderWdlPeriodChart(games) {
  destroyChart('wdlPeriod');
  const canvas = document.getElementById('wdl-period-chart');
  const summaryEl = document.getElementById('wdl-period-summary');
  const period = state.settings.wdlPeriod || 'week';
  const mode = state.settings.wdlMode || 'count';
  const minGames = Math.max(1, parseInt(state.settings.wdlMinGames, 10) || 1);

  document.querySelectorAll('.wdl-period-btn').forEach((b) => {
    const active = b.getAttribute('data-wdl-period') === period;
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });
  document.querySelectorAll('.wdl-mode-btn').forEach((b) => {
    const active = b.getAttribute('data-wdl-mode') === mode;
    b.classList.toggle('pill-active', active);
    b.classList.toggle('text-slate-300', !active);
  });
  const minInput = document.getElementById('wdl-min-games-input');
  if (minInput && Number(minInput.value) !== minGames) {
    minInput.value = String(minGames);
  }

  const zoom = state.wdlZoomRange;
  const scopedGames = zoom ? games.filter((g) => g.endTime >= zoom.startMs && g.endTime <= zoom.endMs) : games;

  const resetZoomBtn = document.getElementById('wdl-reset-zoom-btn');
  const zoomBadge = document.getElementById('wdl-zoom-badge');
  if (resetZoomBtn) resetZoomBtn.classList.toggle('hidden', !zoom);
  if (zoomBadge) {
    if (zoom) {
      zoomBadge.textContent = `Zoomed: ${formatDateShort(zoom.startMs)} – ${formatDateShort(zoom.endMs)}`;
      zoomBadge.classList.remove('hidden');
    } else {
      zoomBadge.classList.add('hidden');
    }
  }

  const eloMap = buildEloDeltaMap(getActiveSourceGames());
  const buckets = new Map();
  const chrono = [...scopedGames].sort((a, b) => a.endTime - b.endTime);
  chrono.forEach((g) => {
    if (!g.endTime) return;
    const { key, label } = getPeriodBucket(g.endTime, period);
    if (!buckets.has(key)) {
      buckets.set(key, { key, label, w: 0, d: 0, l: 0, total: 0, eloNet: 0, byAccElo: {}, minMs: g.endTime, maxMs: g.endTime, games: [] });
    }
    const b = buckets.get(key);
    b.total++;
    b.games.push(g);
    const dElo = eloMap.get(g.id) || 0;
    b.eloNet += dElo;
    const accKey = `${g.username} (${g.platform === 'chesscom' ? 'CC' : 'Li'})`;
    b.byAccElo[accKey] = (b.byAccElo[accKey] || 0) + dElo;
    if (g.endTime < b.minMs) b.minMs = g.endTime;
    if (g.endTime > b.maxMs) b.maxMs = g.endTime;
    if (g.result === 'win') b.w++;
    else if (g.result === 'draw') b.d++;
    else b.l++;
  });

  const sorted = Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
  const displayBuckets = sorted.filter((b) => b.total >= minGames);
  state.wdlDisplayBuckets = displayBuckets;
  const hiddenCount = sorted.length - displayBuckets.length;

  const isElo = mode === 'elo';
  const isPct = mode === 'pct';

  if (summaryEl) {
    const periodWord = period === 'day' ? 'days' : period === 'week' ? 'weeks' : period === 'month' ? 'months' : 'years';
    if (sorted.length === 0) {
      summaryEl.textContent = zoom ? 'No games in zoomed range' : 'No games in current filter';
    } else if (displayBuckets.length === 0) {
      summaryEl.textContent = `No ${periodWord} with at least ${minGames} game${minGames === 1 ? '' : 's'} (${sorted.length} hidden)`;
    } else {
      const shownGames = displayBuckets.reduce((acc, b) => acc + b.total, 0);
      const firstMs = chrono[0]?.endTime;
      const lastMs = chrono[chrono.length - 1]?.endTime;
      const spanTxt = firstMs && lastMs ? `${formatDateShort(firstMs)} – ${formatDateShort(lastMs)} · ` : '';
      const hiddenTxt = hiddenCount > 0 ? ` (${hiddenCount} hidden with <${minGames})` : '';
      if (isElo) {
        const totalElo = displayBuckets.reduce((acc, b) => acc + b.eloNet, 0);
        const netStr = state.settings.zenMode ? 'Hidden (Zen)' : `${totalElo >= 0 ? '+' : ''}${totalElo} ELO`;
        summaryEl.textContent = `${spanTxt}Net: ${netStr} across ${displayBuckets.length} ${periodWord}${hiddenTxt}`;
      } else {
        const avg = (shownGames / displayBuckets.length).toFixed(1);
        summaryEl.textContent = `${spanTxt}${displayBuckets.length} ${periodWord}${hiddenTxt} · avg ${avg} games/${period}`;
      }
    }
  }

  if (!canvas || typeof Chart === 'undefined') return;
  const labels = displayBuckets.length ? displayBuckets.map((b) => b.label) : ['No Data'];

  if (isElo) {
    const eloData = displayBuckets.map((b) => (state.settings.zenMode ? 0 : b.eloNet));
    const barColors = eloData.map((v) => (v > 0 ? '#10b981' : v < 0 ? '#f43f5e' : '#64748b'));

    state.charts.wdlPeriod = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [{ label: 'Net ELO Δ', data: eloData, backgroundColor: barColors, borderRadius: 4 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              label: (ctx) => {
                if (state.settings.zenMode) return 'ELO Δ hidden (Zen Mode)';
                const v = ctx.parsed.y || 0;
                return `Net ELO: ${v > 0 ? '+' : ''}${v}`;
              },
              afterBody: (items) => {
                const idx = items[0]?.dataIndex;
                const b = displayBuckets[idx];
                if (!b) return '';
                const lines = [`Games: ${b.total} (${b.w}W · ${b.d}D · ${b.l}L)`];
                if (!state.settings.zenMode) {
                  const accEntries = Object.entries(b.byAccElo).filter(([, v]) => v !== 0);
                  if (accEntries.length > 1) {
                    accEntries.forEach(([name, v]) => lines.push(`  ${name}: ${v > 0 ? '+' : ''}${v}`));
                  }
                }
                return lines;
              }
            }
          }
        },
        scales: {
          x: { ticks: { color: '#94a3b8', maxRotation: 45, autoSkip: true, maxTicksLimit: 18 }, grid: { display: false } },
          y: {
            ticks: { color: '#94a3b8', precision: 0, callback: (v) => (v > 0 ? `+${v}` : String(v)) },
            grid: {
              color: (ctx) => (ctx.tick && ctx.tick.value === 0 ? 'rgba(226, 232, 240, 0.38)' : 'rgba(148,163,184,0.08)'),
              lineWidth: (ctx) => (ctx.tick && ctx.tick.value === 0 ? 1.5 : 1)
            }
          }
        }
      }
    });
  } else {
    const wData = displayBuckets.map((b) => (isPct ? pct(b.w, b.total) : b.w));
    const dData = displayBuckets.map((b) => (isPct ? pct(b.d, b.total) : b.d));
    const lData = displayBuckets.map((b) => (isPct ? pct(b.l, b.total) : b.l));

    state.charts.wdlPeriod = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Wins', data: wData, backgroundColor: '#10b981', borderRadius: 3 },
          { label: 'Draws', data: dData, backgroundColor: '#64748b', borderRadius: 3 },
          { label: 'Losses', data: lData, backgroundColor: '#f43f5e', borderRadius: 3 }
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
              afterBody: (items) => {
                const idx = items[0]?.dataIndex;
                const b = displayBuckets[idx];
                if (!b) return '';
                return `Total: ${b.total} (${b.w}W · ${b.d}D · ${b.l}L) — ${pct(b.w, b.total)}% Win`;
              },
              label: (ctx) => `${ctx.dataset.label}: ${isPct ? ctx.parsed.y + '%' : ctx.parsed.y}`
            }
          }
        },
        scales: {
          x: { stacked: true, ticks: { color: '#94a3b8', maxRotation: 45, autoSkip: true, maxTicksLimit: 18 }, grid: { display: false } },
          y: {
            stacked: true,
            max: isPct ? 100 : undefined,
            beginAtZero: true,
            ticks: { color: '#94a3b8', precision: 0, callback: (v) => (isPct ? v + '%' : v) },
            grid: { color: 'rgba(148,163,184,0.08)' }
          }
        }
      }
    });
  }
}

export function renderRatingChart(games) {
  destroyChart('rating');
  const canvas = document.getElementById('rating-chart');
  if (!canvas || typeof Chart === 'undefined') return;

  const ratedGames = games.filter((g) => g.myRating && g.endTime).sort((a, b) => a.endTime - b.endTime);
  const noteEl = document.getElementById('rating-chart-note');
  if (noteEl) {
    noteEl.textContent = ratedGames.length ? `${ratedGames.length} rated data points` : 'No rated games in current filter';
  }

  const byAccount = new Map();
  ratedGames.forEach((g) => {
    if (!byAccount.has(g.accountId)) byAccount.set(g.accountId, []);
    byAccount.get(g.accountId).push(g);
  });

  const toLocalIso = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const dateKeysSet = new Set();
  ratedGames.forEach((g) => dateKeysSet.add(toLocalIso(g.endTime)));
  const sortedDates = Array.from(dateKeysSet).sort();
  const labels = sortedDates.map((iso) => {
    const [, m, d] = iso.split('-');
    return `${Number(m)}/${Number(d)}`;
  });

  const datasets = [];
  const accountIdsOrder = [];
  byAccount.forEach((accGames, accId) => {
    accountIdsOrder.push(accId);
    const accObj = state.accounts.find((a) => a.id === accId);
    const label = accObj
      ? `${accObj.username} (${accObj.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})`
      : 'Imported PGN';
    const color = accObj ? accObj.color : '#c084fc';

    const dayLatest = new Map();
    accGames.forEach((g) => dayLatest.set(toLocalIso(g.endTime), g.myRating));

    datasets.push({
      label,
      data: sortedDates.map((iso) => dayLatest.get(iso) ?? null),
      borderColor: color,
      backgroundColor: color + '22',
      borderWidth: 2.2,
      pointRadius: sortedDates.length > 45 ? 1.5 : 3,
      pointHoverRadius: 5,
      tension: 0.25,
      spanGaps: true
    });
  });

  state.chartRefsData.ratingDates = sortedDates;
  state.chartRefsData.ratingAccountIds = accountIdsOrder;

  state.charts.rating = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: { labels: labels.length ? labels : ['No Data'], datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const el = elements[0];
        const iso = state.chartRefsData.ratingDates[el.index];
        const accId = state.chartRefsData.ratingAccountIds[el.datasetIndex];
        if (!iso) return;
        if (!shouldDrilldownFromChart('rating', `${iso}:${accId || ''}`, evt)) return;
        const matching = ratedGames.filter((g) => toLocalIso(g.endTime) === iso && (!accId || g.accountId === accId));
        const accObj = state.accounts.find((a) => a.id === accId);
        const accLabel = accObj ? ` · ${accObj.username}` : '';
        openDrilldown(`Games on ${iso}${accLabel}`, matching);
      },
      plugins: {
        legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
        tooltip: { backgroundColor: '#0f172a', borderColor: '#334155', borderWidth: 1 }
      },
      scales: {
        x: { ticks: { color: '#94a3b8', maxTicksLimit: 12 }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,0.08)' } }
      }
    }
  });
}

export function renderColorChart(games) {
  destroyChart('color');
  const canvas = document.getElementById('color-chart');
  if (!canvas || typeof Chart === 'undefined') return;

  const wGames = games.filter((g) => g.color === 'white');
  const bGames = games.filter((g) => g.color === 'black');
  const calc = (arr) => ({
    w: pct(arr.filter((g) => g.result === 'win').length, arr.length),
    d: pct(arr.filter((g) => g.result === 'draw').length, arr.length),
    l: pct(arr.filter((g) => g.result === 'loss').length, arr.length)
  });
  const ws = calc(wGames);
  const bs = calc(bGames);

  state.charts.color = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: [`White (${wGames.length})`, `Black (${bGames.length})`],
      datasets: [
        { label: 'Win %', data: [ws.w, bs.w], backgroundColor: '#10b981', borderRadius: 4 },
        { label: 'Draw %', data: [ws.d, bs.d], backgroundColor: '#64748b', borderRadius: 4 },
        { label: 'Loss %', data: [ws.l, bs.l], backgroundColor: '#f43f5e', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y',
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const el = elements[0];
        if (!shouldDrilldownFromChart('color', `${el.index}:${el.datasetIndex}`, evt)) return;
        const isWhiteBar = el.index === 0;
        const resMap = ['win', 'draw', 'loss'];
        openDrilldown(`Games as ${isWhiteBar ? 'White' : 'Black'}`, isWhiteBar ? wGames : bGames, resMap[el.datasetIndex] || 'all');
      },
      plugins: {
        legend: { labels: { color: '#cbd5e1', font: { size: 11 } } },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.x}%` } }
      },
      scales: {
        x: { stacked: true, max: 100, ticks: { color: '#94a3b8', callback: (v) => v + '%' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { stacked: true, ticks: { color: '#e2e8f0', font: { weight: '600' } }, grid: { display: false } }
      }
    }
  });
}

export function renderTerminationChart(games) {
  destroyChart('termination');
  const canvas = document.getElementById('termination-chart');
  if (!canvas || typeof Chart === 'undefined') return;

  const categories = [
    { key: 'checkmate', label: 'Checkmate', winTitle: 'Wins by Checkmate', lossTitle: 'Lost by Checkmate' },
    { key: 'resignation', label: 'Resignation', winTitle: 'Wins by Opponent Resignation', lossTitle: 'Lost by Resignation' },
    { key: 'timeout', label: 'Timeout / Flag', winTitle: 'Wins on Time (Flagged Opponent)', lossTitle: 'Lost on Time (Flagged)' },
    { key: 'other', label: 'Abandoned / Other', winTitle: 'Wins by Abandonment / Other', lossTitle: 'Losses by Abandonment / Other' },
    { key: 'draw', label: 'Draw / Stalemate', winTitle: 'Draws', lossTitle: 'Draws' }
  ];

  const winCounts = { checkmate: 0, resignation: 0, timeout: 0, other: 0, draw: 0 };
  const lossCounts = { checkmate: 0, resignation: 0, timeout: 0, other: 0, draw: 0 };
  const drawCounts = { checkmate: 0, resignation: 0, timeout: 0, other: 0, draw: 0 };
  let totalWins = 0;
  let totalLosses = 0;

  const normalizeTerm = (g) => {
    if (g.result === 'draw') return 'draw';
    return ['checkmate', 'resignation', 'timeout'].includes(g.termination) ? g.termination : 'other';
  };

  games.forEach((g) => {
    const k = normalizeTerm(g);
    if (g.result === 'win') {
      winCounts[k]++;
      totalWins++;
    } else if (g.result === 'loss') {
      lossCounts[k]++;
      totalLosses++;
    } else {
      drawCounts.draw++;
    }
  });

  const pill = document.getElementById('timeout-loss-pill');
  if (pill) {
    if (totalLosses > 0 && lossCounts.timeout > 0) {
      pill.textContent = `${pct(lossCounts.timeout, totalLosses)}% of losses on time (${lossCounts.timeout})`;
      pill.classList.remove('hidden');
    } else {
      pill.classList.add('hidden');
    }
  }

  state.charts.termination = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: categories.map((c) => c.label),
      datasets: [
        { label: 'Wins', data: categories.map((c) => winCounts[c.key]), backgroundColor: '#10b981', borderRadius: 4 },
        { label: 'Losses', data: categories.map((c) => lossCounts[c.key]), backgroundColor: '#f43f5e', borderRadius: 4 },
        { label: 'Draws', data: categories.map((c) => drawCounts[c.key]), backgroundColor: '#64748b', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y',
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const el = elements[0];
        if (!shouldDrilldownFromChart('termination', `${el.index}:${el.datasetIndex}`, evt)) return;
        const cat = categories[el.index];
        if (!cat) return;
        if (cat.key === 'draw' || el.datasetIndex === 2) {
          openDrilldown('Draws & Stalemates', games.filter((g) => g.result === 'draw'), 'draw');
          return;
        }
        const wantResult = el.datasetIndex === 0 ? 'win' : 'loss';
        const matching = games.filter((g) => g.result === wantResult && normalizeTerm(g) === cat.key);
        openDrilldown(wantResult === 'win' ? cat.winTitle : cat.lossTitle, matching, wantResult);
      },
      plugins: {
        legend: { labels: { color: '#cbd5e1', font: { size: 11 }, boxWidth: 12 } },
        tooltip: {
          backgroundColor: '#0f172a',
          borderColor: '#334155',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed.x || 0;
              if (ctx.datasetIndex === 0) return `Wins: ${v} (${pct(v, totalWins)}% of all wins)`;
              if (ctx.datasetIndex === 1) return `Losses: ${v} (${pct(v, totalLosses)}% of all losses)`;
              return `Draws: ${v} (${pct(v, games.length)}% of all games)`;
            }
          }
        }
      },
      scales: {
        x: { beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { ticks: { color: '#e2e8f0', font: { size: 11, weight: '500' } }, grid: { display: false } }
      }
    }
  });
}
