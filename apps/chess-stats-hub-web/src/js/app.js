// ============================================================================
// Chess Stats Hub — Application Entry Point & Top-Level Event Orchestration
// ============================================================================

import {
  ACCOUNT_PALETTE,
  state,
  callbacks,
  applyPreferencesPayload,
  clearLocalUserData,
  exportPreferencesPayload,
  loadPersistedGames,
  loadSavedPreferences,
  savePreferences
} from './state.js';
import {
  fetchCloudBackup,
  getCloudSession,
  initCloudAuth,
  onCloudStatusChange,
  onNativeSignIn,
  scheduleCloudSave,
  signOutCloud,
  startGoogleSignIn,
  requestBackendGameAnalysis,
  uploadCloudBackup
} from './cloud.js';
import {
  escapeHtml,
  showToast,
  refreshIcons,
  getActiveSourceGames,
  getFilteredGames,
  exportFilteredCsv
} from './utils.js';
import { StockfishEngine, scanGameWithStockfish } from './engine.js';
import { detectBookPlyDepthAsync } from './opening-book.js';
import {
  syncAllAccounts,
  enableSampleMode,
  hideStatusBanner,
  parsePgnText
} from './api.js';
import {
  openDrilldown,
  closeDrilldown,
  getDrilldownFilteredGames,
  renderDrilldown
} from './drilldown.js';
import {
  bindWdlZoomEvents,
  renderOverview,
  renderHeatmap,
  renderWdlPeriodChart
} from './charts.js';
import {
  renderAccountsGrid,
  renderAccountFilterPills,
  renderOpeningLeakFinder,
  renderOpeningsTab,
  renderTimeSpentSection,
  renderTimeTiltTab,
  renderGamesTab
} from './views.js';
import {
  renderAnalyzerTab,
  openGameInAnalyzer,
  bindAnalyzerEvents,
  pauseAnalyzerBackgroundWork
} from './analyzer-ui.js';
import { bindAiCoachEvents, loadSavedWeeklyCoach } from './ai-coach.js';
import { bindTodayTabEvents, renderTodayTab } from './daily-view.js';
import { renderVsTab } from './vs-view.js?v=3';

function notifyNativeUiState() {
  if (typeof window === 'undefined' || !window.ReactNativeWebView) return;
  const session = getCloudSession();
  const gate = document.getElementById('auth-gate');
  const authenticated = Boolean(session) && Boolean(gate?.classList.contains('hidden'));
  window.ReactNativeWebView.postMessage(
    JSON.stringify({
      type: 'UI_STATE',
      authenticated,
      activeTab: state.settings.activeTab,
      zenMode: Boolean(state.settings.zenMode),
      syncing: Boolean(state.syncing),
      monthsToFetch: state.settings.monthsToFetch,
      userLabel: session?.user?.displayName || session?.user?.email || '',
      accounts: state.accounts.map((a) => ({
        id: a.id,
        platform: a.platform,
        username: a.username,
        enabled: Boolean(a.enabled),
        gamesCount: a.gamesCount || 0,
        status: a.status || 'idle'
      }))
    })
  );
}

let lastDashboardTab = 'today';

function clearGameUrlParam(push = true) {
  if (typeof window === 'undefined' || window.ReactNativeWebView) return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('game')) {
      url.searchParams.delete('game');
      if (push) {
        window.history.pushState({}, '', url.toString());
      } else {
        window.history.replaceState({}, '', url.toString());
      }
    }
    document.title = 'Chess Stats Hub — Cross-Account Analytics';
  } catch {}
}

function exitAnalyzerToDashboard(pushHistory = true) {
  state.settings.activeTab = lastDashboardTab || 'today';
  clearGameUrlParam(pushHistory);
  renderAll();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function openGameFromUrlIfPresent() {
  if (typeof window === 'undefined' || window.ReactNativeWebView) return false;
  const gameId = new URLSearchParams(window.location.search).get('game');
  if (!gameId) return false;
  const target = getActiveSourceGames().find((g) => g.id === gameId);
  if (!target) return false;
  openGameInAnalyzer(target, renderAll);
  return true;
}

function renderAll() {
  renderAccountsGrid();
  renderAccountFilterPills();

  const games = getFilteredGames();
  const badge = document.getElementById('filtered-count-badge');
  if (badge) {
    badge.textContent = `${games.length} game${games.length === 1 ? '' : 's'} matching filters`;
  }

  const zenBtn = document.getElementById('zen-toggle-btn');
  const zenLabel = document.getElementById('zen-toggle-label');
  if (zenBtn && zenLabel) {
    zenBtn.classList.toggle('border-emerald-500/60', state.settings.zenMode);
    zenBtn.classList.toggle('text-emerald-300', state.settings.zenMode);
    zenLabel.textContent = state.settings.zenMode ? 'Zen: On' : 'Zen Mode';
  }

  const tabs = ['today', 'overview', 'coach', 'openings', 'timetilt', 'games', 'vs', 'analyzer'];
  tabs.forEach((t) => {
    const panel = document.getElementById(`tab-${t}`);
    if (panel) panel.classList.toggle('hidden', state.settings.activeTab !== t);
  });
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.setAttribute('aria-selected', btn.getAttribute('data-tab') === state.settings.activeTab ? 'true' : 'false');
  });

  const isAnalyzer = state.settings.activeTab === 'analyzer';
  if (!isAnalyzer) {
    lastDashboardTab = state.settings.activeTab;
    pauseAnalyzerBackgroundWork();
  }
  document.documentElement.classList.toggle('web-game-focus', isAnalyzer);
  if (isAnalyzer) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  if (state.settings.activeTab === 'today') renderTodayTab();
  else if (state.settings.activeTab === 'overview') renderOverview(games);
  else if (state.settings.activeTab === 'openings') renderOpeningsTab(games);
  else if (state.settings.activeTab === 'timetilt') renderTimeTiltTab(games);
  else if (state.settings.activeTab === 'games') renderGamesTab(games);
  else if (state.settings.activeTab === 'vs') renderVsTab();
  else if (state.settings.activeTab === 'analyzer') renderAnalyzerTab();

  notifyNativeUiState();
}

// Wire shared module callbacks
callbacks.renderAll = renderAll;
callbacks.renderAccountsGrid = renderAccountsGrid;
callbacks.openGameInAnalyzer = (game) => openGameInAnalyzer(game, renderAll);
callbacks.onPreferencesSaved = (payload) => scheduleCloudSave(payload);

function setAuthGateVisible(showGate, errorText = '') {
  const gate = document.getElementById('auth-gate');
  const header = document.getElementById('app-header');
  const main = document.getElementById('app-main');
  const errEl = document.getElementById('auth-gate-error');
  const btn = document.getElementById('auth-gate-signin-btn');
  const btnLabel = document.getElementById('auth-gate-btn-label');

  if (gate) gate.classList.toggle('hidden', !showGate);
  if (header) header.classList.toggle('hidden', showGate);
  if (main) main.classList.toggle('hidden', showGate);
  if (btn) btn.disabled = false;
  if (btnLabel) btnLabel.textContent = 'Continue with Google';

  if (errEl) {
    if (errorText) {
      errEl.textContent = errorText;
      errEl.classList.remove('hidden');
    } else {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  }
  notifyNativeUiState();
}

function renderCloudAuthControl({ session, status, error }) {
  const slot = document.getElementById('cloud-auth-slot');
  if (!slot) return;

  if (!session) {
    slot.innerHTML = `
      <button id="cloud-signin-btn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 transition cursor-pointer" title="Sign in with Google to sync your tracked chess accounts">
        <i data-lucide="cloud" class="w-3.5 h-3.5"></i>
        <span>Sign in</span>
      </button>
    `;
    slot.querySelector('#cloud-signin-btn')?.addEventListener('click', () => {
      startGoogleSignIn();
    });
    refreshIcons();
    return;
  }

  const label = session.user.displayName || session.user.email || 'Account';
  const shortLabel = label.length > 18 ? `${label.slice(0, 16)}…` : label;
  const dotClass =
    status === 'syncing'
      ? 'bg-sky-400 animate-pulse'
      : status === 'error'
        ? 'bg-rose-400'
        : 'bg-emerald-400';
  const titleText =
    status === 'error'
      ? `Cloud sync error: ${error || 'Offline'}`
      : `Cloud backup active for ${session.user.email || label}`;

  slot.innerHTML = `
    <div class="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg text-xs border border-slate-700/80 bg-board-900" title="${escapeHtml(titleText)}">
      <span class="w-2 h-2 rounded-full ${dotClass}"></span>
      <span class="text-slate-200 font-medium hidden sm:inline">${escapeHtml(shortLabel)}</span>
      <button id="cloud-signout-btn" type="button" class="px-2 py-0.5 rounded text-[11px] text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer" title="Sign out">
        Sign out
      </button>
    </div>
  `;
  slot.querySelector('#cloud-signout-btn')?.addEventListener('click', async () => {
    await signOutCloud();
    await clearLocalUserData();
    setAuthGateVisible(true);
    showToast('Signed out — local data cleared', 'info');
  });
  refreshIcons();
}

function syncFormControlsFromState() {
  const monthsSel = document.getElementById('months-select');
  if (monthsSel) monthsSel.value = String(state.settings.monthsToFetch);
  const ratedSel = document.getElementById('rated-filter-select');
  if (ratedSel) ratedSel.value = state.filters.rated;
}

function bindEvents() {
  bindWdlZoomEvents();
  bindAnalyzerEvents(renderAll);
  bindAiCoachEvents(renderAll);
  bindTodayTabEvents();

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.activeTab = btn.getAttribute('data-tab');
      renderAll();
    });
  });

  // Time class buttons
  document.querySelectorAll('.tc-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.timeClass = btn.getAttribute('data-timeclass');
      document.querySelectorAll('.tc-btn').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('pill-active', active);
        b.classList.toggle('text-slate-300', !active);
      });
      state.settings.gamePage = 1;
      renderAll();
    });
  });

  // Filter dropdowns
  document.getElementById('date-range-select').addEventListener('change', (e) => {
    state.filters.dateRange = e.target.value;
    state.settings.gamePage = 1;
    renderAll();
  });
  document.getElementById('color-filter-select').addEventListener('change', (e) => {
    state.filters.color = e.target.value;
    state.settings.gamePage = 1;
    renderAll();
  });
  const ratedSel = document.getElementById('rated-filter-select');
  ratedSel.value = state.filters.rated;
  ratedSel.addEventListener('change', (e) => {
    state.filters.rated = e.target.value;
    state.settings.gamePage = 1;
    savePreferences();
    renderAll();
  });

  // Reset filters
  document.getElementById('reset-filters-btn').addEventListener('click', () => {
    state.filters = {
      accountId: 'all',
      timeClass: 'all',
      dateRange: 'all',
      color: 'all',
      rated: 'rated',
      openingSearch: '',
      openingSort: 'games',
      gameSearch: ''
    };
    document.getElementById('date-range-select').value = 'all';
    document.getElementById('color-filter-select').value = 'all';
    document.getElementById('rated-filter-select').value = 'rated';
    savePreferences();
    document.getElementById('opening-search-input').value = '';
    document.getElementById('opening-sort-select').value = 'games';
    document.getElementById('game-search-input').value = '';
    document.querySelectorAll('.tc-btn').forEach((b) => {
      const active = b.getAttribute('data-timeclass') === 'all';
      b.classList.toggle('pill-active', active);
      b.classList.toggle('text-slate-300', !active);
    });
    state.wdlZoomRange = null;
    state.settings.gamePage = 1;
    renderAll();
  });

  // Months selector
  const monthsSel = document.getElementById('months-select');
  monthsSel.value = String(state.settings.monthsToFetch);
  monthsSel.addEventListener('change', (e) => {
    const val = Number(e.target.value);
    state.settings.monthsToFetch = Number.isFinite(val) && val >= 0 ? val : 3;
    savePreferences();
    renderAll();
    syncAllAccounts({ forceFull: false });
  });

  // W/D/L Over Time granularity & mode buttons
  document.querySelectorAll('.wdl-period-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.wdlPeriod = btn.getAttribute('data-wdl-period');
      savePreferences();
      renderWdlPeriodChart(getFilteredGames());
    });
  });
  document.querySelectorAll('.wdl-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.wdlMode = btn.getAttribute('data-wdl-mode');
      savePreferences();
      renderWdlPeriodChart(getFilteredGames());
    });
  });
  const minGamesInput = document.getElementById('wdl-min-games-input');
  minGamesInput.value = String(state.settings.wdlMinGames || 1);
  minGamesInput.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    state.settings.wdlMinGames = Number.isFinite(val) && val >= 1 ? val : 1;
    savePreferences();
    renderWdlPeriodChart(getFilteredGames());
  });

  // Zen Mode
  document.getElementById('zen-toggle-btn').addEventListener('click', () => {
    state.settings.zenMode = !state.settings.zenMode;
    savePreferences();
    renderAll();
    showToast(state.settings.zenMode ? 'Zen Mode enabled — ratings hidden' : 'Zen Mode disabled', 'info');
  });

  // Sync buttons
  document.getElementById('sync-all-btn').addEventListener('click', () => syncAllAccounts({ forceFull: false }));
  document.getElementById('full-resync-btn').addEventListener('click', () => syncAllAccounts({ forceFull: true }));

  // Sample Preview toggle
  document.getElementById('toggle-sample-btn').addEventListener('click', () => {
    if (state.isSampleMode) {
      state.isSampleMode = false;
      hideStatusBanner();
      renderAll();
    } else {
      enableSampleMode();
    }
  });

  // Openings controls
  document.getElementById('opening-search-input').addEventListener('input', (e) => {
    state.filters.openingSearch = e.target.value;
    renderOpeningsTab(getFilteredGames());
  });
  document.getElementById('opening-sort-select').addEventListener('change', (e) => {
    state.filters.openingSort = e.target.value;
    renderOpeningsTab(getFilteredGames());
  });

  // Game log controls
  document.getElementById('game-search-input').addEventListener('input', (e) => {
    state.filters.gameSearch = e.target.value;
    state.settings.gamePage = 1;
    renderGamesTab(getFilteredGames());
  });
  document.getElementById('prev-page-btn').addEventListener('click', () => {
    if (state.settings.gamePage > 1) {
      state.settings.gamePage--;
      renderGamesTab(getFilteredGames());
    }
  });
  document.getElementById('next-page-btn').addEventListener('click', () => {
    state.settings.gamePage++;
    renderGamesTab(getFilteredGames());
  });

  // Heatmap controls
  document.querySelectorAll('.hm-span-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.heatmapSpan = Number(btn.getAttribute('data-hm-span')) || 26;
      renderHeatmap();
    });
  });
  document.querySelectorAll('.hm-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.heatmapMode = btn.getAttribute('data-hm-mode');
      renderHeatmap();
    });
  });

  // Opening Leak Finder controls
  document.querySelectorAll('.leak-color-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.leakColor = btn.getAttribute('data-leak-color');
      renderOpeningLeakFinder(getFilteredGames());
    });
  });
  document.getElementById('leak-min-games').addEventListener('change', (e) => {
    state.settings.leakMinGames = parseInt(e.target.value, 10) || 3;
    renderOpeningLeakFinder(getFilteredGames());
  });

  // Overview KPI Card drill-downs
  document.getElementById('kpi-card-total').addEventListener('click', () => {
    openDrilldown('All Filtered Games', getFilteredGames(), 'all');
  });
  document.getElementById('kpi-card-winrate').addEventListener('click', () => {
    openDrilldown('Overall Win Rate Breakdown', getFilteredGames(), 'win');
  });
  document.getElementById('kpi-card-peak').addEventListener('click', () => {
    const rated = getFilteredGames()
      .filter((g) => g.myRating)
      .sort((a, b) => (b.myRating || 0) - (a.myRating || 0));
    openDrilldown('Highest-Rated Games', rated, 'all');
  });
  document.getElementById('kpi-card-7d').addEventListener('click', () => {
    const cutoff = Date.now() - 7 * 86400000;
    const recent = getFilteredGames().filter((g) => g.endTime >= cutoff);
    openDrilldown('Last 7 Days', recent, 'all');
  });

  // Time Spent Playing Chess controls & card drill-downs
  document.querySelectorAll('.ts-period-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.timeSpentPeriod = btn.getAttribute('data-ts-period');
      renderTimeSpentSection(getFilteredGames());
    });
  });
  document.getElementById('ts-card-total')?.addEventListener('click', () => {
    openDrilldown('Live Games — Sorted by Longest Duration', state.chartRefsData.longestGames || [], 'all', true);
  });
  document.getElementById('ts-card-longest')?.addEventListener('click', () => {
    openDrilldown('Longest Live Games', state.chartRefsData.longestGames || [], 'all', true);
  });
  document.getElementById('ts-card-think')?.addEventListener('click', () => {
    const sorted = [...(state.chartRefsData.clockGames || [])]
      .sort((a, b) => (b.ts.myThinkSec || 0) - (a.ts.myThinkSec || 0))
      .map((x) => x.game);
    openDrilldown('Most Time Spent Thinking (Your Clock)', sorted, 'all', true);
  });
  document.getElementById('ts-card-wait')?.addEventListener('click', () => {
    const sorted = [...(state.chartRefsData.clockGames || [])]
      .sort((a, b) => (b.ts.oppWaitSec || 0) - (a.ts.oppWaitSec || 0))
      .map((x) => x.game);
    openDrilldown('Most Time Spent Waiting (Opponent Clock)', sorted, 'all', true);
  });
  document.getElementById('ts-today-mini-card')?.addEventListener('click', () => {
    openDrilldown("Today's Live Games", state.chartRefsData.todayGames || [], 'all');
  });
  document.getElementById('ts-yesterday-mini-card')?.addEventListener('click', () => {
    openDrilldown("Yesterday's Live Games", state.chartRefsData.yesterdayGames || [], 'all');
  });

  // Time & Tilt Card drill-downs
  document.getElementById('tilt-card-after-win').addEventListener('click', () => {
    openDrilldown('Games Played Right After a Win (<45m break)', state.chartRefsData.afterWinGames || [], 'all');
  });
  document.getElementById('tilt-card-after-loss').addEventListener('click', () => {
    openDrilldown('Games Played Right After a Loss — Tilt Check (<45m break)', state.chartRefsData.afterLossGames || [], 'all');
  });
  document.getElementById('tilt-card-best-time').addEventListener('click', () => {
    const lbl = state.chartRefsData.bestTimeLabel || 'Best Time of Day';
    openDrilldown(`Best Time Slot: ${lbl}`, state.chartRefsData.bestTimeGames || [], 'all');
  });

  // Drill-down drawer controls
  document.getElementById('close-drilldown-btn').addEventListener('click', closeDrilldown);
  document.getElementById('drilldown-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'drilldown-overlay') closeDrilldown();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.drilldown.open) closeDrilldown();
  });
  document.querySelectorAll('.dd-res-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.drilldown.resultFilter = btn.getAttribute('data-dd-res');
      renderDrilldown();
    });
  });
  document.getElementById('drilldown-search-input').addEventListener('input', (e) => {
    state.drilldown.search = e.target.value;
    renderDrilldown();
  });
  document.getElementById('drilldown-export-btn').addEventListener('click', () => {
    exportFilteredCsv(getDrilldownFilteredGames(), state.drilldown.title || 'drilldown');
  });

  // Export CSV
  document.getElementById('export-csv-btn').addEventListener('click', () => exportFilteredCsv());

  // PGN File Import
  document.getElementById('pgn-file-input').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    let added = 0;
    for (const file of files) {
      try {
        const txt = await file.text();
        const parsed = parsePgnText(txt, file.name);
        state.importedGames.push(...parsed);
        added += parsed.length;
      } catch (err) {
        showToast(`Could not read ${file.name}`, 'error');
      }
    }
    e.target.value = '';
    if (added > 0) {
      showToast(`Imported ${added} games from PGN`, 'success');
      renderAll();
    } else {
      showToast('No completed games found in PGN file', 'info');
    }
  });

  // Add Account Modal
  const modal = document.getElementById('add-account-modal');
  const closeModal = () => modal.classList.add('hidden');
  document.getElementById('add-account-btn').addEventListener('click', () => {
    modal.classList.remove('hidden');
    document.getElementById('new-username').focus();
  });
  document.getElementById('close-modal-btn').addEventListener('click', closeModal);
  document.getElementById('cancel-modal-btn').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  document.getElementById('add-account-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const platform = document.getElementById('new-platform').value;
    const username = document.getElementById('new-username').value.trim();
    const label = document.getElementById('new-label').value.trim();
    if (!username) return;

    const id = `${platform}:${username.toLowerCase()}`;
    if (state.accounts.some((a) => a.id === id)) {
      showToast('That account is already added', 'info');
      closeModal();
      return;
    }

    state.accounts.push({
      id,
      platform,
      username,
      label,
      color: ACCOUNT_PALETTE[state.accounts.length % ACCOUNT_PALETTE.length],
      enabled: true,
      status: 'idle',
      errorMsg: '',
      stats: null,
      gamesCount: 0
    });
    savePreferences();
    document.getElementById('new-username').value = '';
    document.getElementById('new-label').value = '';
    closeModal();
    syncAllAccounts();
  });
}

async function enterAuthenticatedApp(session, justSignedIn = false) {
  setAuthGateVisible(false);
  try {
    const backup = await fetchCloudBackup();
    if (backup?.payload) {
      applyPreferencesPayload(backup.payload);
      savePreferences({ skipCloud: true });
      syncFormControlsFromState();
      if (justSignedIn) {
        showToast(
          `Signed in as ${session.user.email || session.user.displayName} — loaded cloud accounts`,
          'success'
        );
      }
    } else if (state.accounts.length > 0) {
      await uploadCloudBackup(exportPreferencesPayload());
      if (justSignedIn) {
        showToast('Signed in — synced your tracked accounts', 'success');
      }
    } else if (justSignedIn) {
      showToast(
        `Signed in as ${session.user.email || session.user.displayName} — add your first account!`,
        'success'
      );
    }
  } catch (err) {
    const msg = err?.message || '';
    if (msg.includes('(403)')) {
      await signOutCloud();
      setAuthGateVisible(
        true,
        'Access to Chess Stats Hub is restricted to invited accounts.'
      );
      return;
    }
    // Offline fallback: stay on local cache
  }

  await loadPersistedGames();
  const openedFromUrl = openGameFromUrlIfPresent();
  if (!openedFromUrl) {
    renderAll();
  }
  refreshIcons();
  loadSavedWeeklyCoach(renderAll);
  if (state.accounts.length > 0) {
    syncAllAccounts({ forceFull: false }).then(() => {
      if (!openedFromUrl) {
        openGameFromUrlIfPresent();
      }
    });
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('chesshub:exit-analyzer', () => {
    exitAnalyzerToDashboard(true);
  });

  window.addEventListener('popstate', () => {
    const gameId = new URLSearchParams(window.location.search).get('game');
    if (gameId) {
      const target = getActiveSourceGames().find((g) => g.id === gameId);
      if (target) {
        openGameInAnalyzer(target, renderAll);
        return;
      }
    }
    if (state.settings.activeTab === 'analyzer') {
      exitAnalyzerToDashboard(false);
    }
  });
}

window.addEventListener('DOMContentLoaded', async () => {
  loadSavedPreferences();
  onCloudStatusChange(renderCloudAuthControl);

  const gateBtn = document.getElementById('auth-gate-signin-btn');
  const gateBtnLabel = document.getElementById('auth-gate-btn-label');
  gateBtn?.addEventListener('click', () => {
    if (gateBtn) gateBtn.disabled = true;
    if (gateBtnLabel) gateBtnLabel.textContent = 'Opening Google Sign-In...';
    startGoogleSignIn();
  });

  onNativeSignIn(async ({ session, error }) => {
    if (error) {
      setAuthGateVisible(true, error);
      showToast(`Google sign-in: ${error}`, 'error');
      return;
    }
    if (!session) return;
    await enterAuthenticatedApp(session, true);
  });
  bindEvents();

  const auth = await initCloudAuth();
  renderCloudAuthControl({
    session: auth.session,
    status: auth.session ? 'synced' : auth.authError ? 'error' : 'idle',
    error: auth.authError || ''
  });

  if (!auth.session) {
    setAuthGateVisible(true, auth.authError || '');
    refreshIcons();
    return;
  }

  await enterAuthenticatedApp(auth.session, auth.justSignedIn);
});

if (typeof window !== 'undefined') {
  let nativeSfEngine = null;
  function getNativeSfEngine() {
    if (!nativeSfEngine) {
      nativeSfEngine = new StockfishEngine();
      nativeSfEngine.onUpdate = (evalData) => {
        if (window.ReactNativeWebView) {
          try {
            window.ReactNativeWebView.postMessage(
              JSON.stringify({ type: 'NATIVE_EVAL', evalData })
            );
          } catch (e) {}
        }
      };
    }
    return nativeSfEngine;
  }

  let nativeReviewRunId = 0;

  window.__chessHubBridge = {
    evalNativeFen(fen, depth = 15) {
      if (!fen) return;
      getNativeSfEngine().evaluate(fen, depth);
    },
    stopNativeEval() {
      if (nativeSfEngine) nativeSfEngine.stop();
    },
    async reviewNativeGame(gameId, fens, movesUci) {
      if (!Array.isArray(fens) || fens.length < 2) return;
      const runId = ++nativeReviewRunId;
      const cappedFens = fens.slice(0, 121);
      const evals = await scanGameWithStockfish(cappedFens, {
        depth: 10,
        onProgress: (done, total) => {
          if (runId !== nativeReviewRunId || !window.ReactNativeWebView) return;
          try {
            window.ReactNativeWebView.postMessage(
              JSON.stringify({
                type: 'NATIVE_REVIEW_PROGRESS',
                gameId,
                done,
                total
              })
            );
          } catch (e) {}
        }
      });
      if (runId !== nativeReviewRunId || !evals || evals.length !== cappedFens.length) return;

      // Detect opening book moves using the Lichess Masters + local opening book
      let bookDepth = 0;
      try {
        const bookPositions = cappedFens.map((fen, idx) => ({
          fen,
          san: Array.isArray(movesUci) ? movesUci[idx] || '' : ''
        }));
        bookDepth = await detectBookPlyDepthAsync(bookPositions);
      } catch (e) {
        bookDepth = 0;
      }
      if (runId !== nativeReviewRunId) return;

      const toMoverCp = (ev, isWhite) => {
        if (!ev) return 0;
        if (ev.mate !== null && ev.mate !== undefined) {
          const val = ev.mate > 0 ? 10000 - Math.abs(ev.mate) * 10 : -10000 + Math.abs(ev.mate) * 10;
          return isWhite ? val : -val;
        }
        const cp = typeof ev.scoreCp === 'number' ? ev.scoreCp : 0;
        return isWhite ? cp : -cp;
      };

      const grades = {};
      for (let i = 1; i < cappedFens.length; i++) {
        const isWhite = i % 2 === 1;
        const evBefore = evals[i - 1];
        const evAfter = evals[i];
        const beforeCp = toMoverCp(evBefore, isWhite);
        const afterCp = toMoverCp(evAfter, isWhite);
        const cpLoss = Math.max(0, beforeCp - afterCp);
        const playedUci = Array.isArray(movesUci) ? movesUci[i] : null;
        const bestUci = evBefore?.bestMoveUci || null;
        const isBest = Boolean(playedUci && bestUci && playedUci.slice(0, 4) === bestUci.slice(0, 4));

        let grade = 'good';
        let symbol = '';
        let label = 'Good';
        let color = '#94A3B8';

        if (i <= bookDepth && cpLoss < 180) {
          grade = 'book';
          symbol = '📖';
          label = 'Book';
          color = '#D6B88D';
        } else if (cpLoss >= 220 || (beforeCp > -300 && afterCp <= -8000)) {
          grade = 'blunder';
          symbol = '??';
          label = 'Blunder';
          color = '#FB7185';
        } else if (cpLoss >= 120) {
          grade = 'mistake';
          symbol = '?';
          label = 'Mistake';
          color = '#FB923C';
        } else if (cpLoss >= 70) {
          grade = 'inaccuracy';
          symbol = '?!';
          label = 'Inaccuracy';
          color = '#FBBF24';
        } else if (isBest || cpLoss <= 15) {
          if (beforeCp < 120 && afterCp - beforeCp >= 120) {
            grade = 'great';
            symbol = '!';
            label = 'Great';
            color = '#38BDF8';
          } else {
            grade = 'best';
            symbol = '★';
            label = 'Best';
            color = '#34D399';
          }
        }

        grades[i] = {
          ply: i,
          grade,
          symbol,
          label,
          color,
          cpLoss: Math.round(cpLoss),
          bestMoveUci: bestUci
        };
      }

      if (window.ReactNativeWebView) {
        try {
          window.ReactNativeWebView.postMessage(
            JSON.stringify({
              type: 'NATIVE_REVIEW_DONE',
              gameId,
              grades
            })
          );
        } catch (e) {}
      }
    },
    async analyzeGameOnBackend(payload) {
      const gameId = payload?.gameId || '';
      try {
        const res = await requestBackendGameAnalysis(payload);
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(
            JSON.stringify({
              type: 'NATIVE_BACKEND_ANALYSIS_DONE',
              gameId,
              analysis: res?.analysis || null,
              cached: Boolean(res?.cached)
            })
          );
        }
      } catch (err) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(
            JSON.stringify({
              type: 'NATIVE_BACKEND_ANALYSIS_ERROR',
              gameId,
              error: err?.message || 'Backend analysis failed.'
            })
          );
        }
      }
    },
    switchTab(tab) {
      if (!['today', 'overview', 'coach', 'openings', 'timetilt', 'games', 'vs', 'analyzer'].includes(tab)) return;
      state.settings.activeTab = tab;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'instant' });
    },
    openAddAccount() {
      document.getElementById('add-account-btn')?.click();
    },
    toggleAccount(id) {
      const acc = state.accounts.find((a) => a.id === id);
      if (!acc) return;
      acc.enabled = !acc.enabled;
      savePreferences();
      renderAll();
    },
    removeAccount(id) {
      const idx = state.accounts.findIndex((a) => a.id === id);
      if (idx === -1) return;
      state.accounts.splice(idx, 1);
      state.liveGames = state.liveGames.filter((g) => g.accountId !== id);
      savePreferences();
      renderAll();
    },
    toggleZen() {
      document.getElementById('zen-toggle-btn')?.click();
      notifyNativeUiState();
    },
    syncLive() {
      syncAllAccounts({ forceFull: false });
      notifyNativeUiState();
    },
    fullResync() {
      syncAllAccounts({ forceFull: true });
      notifyNativeUiState();
    },
    setMonths(months) {
      const sel = document.getElementById('months-select');
      if (sel) {
        sel.value = String(months);
        sel.dispatchEvent(new Event('change'));
      }
      notifyNativeUiState();
    },
    async signOut() {
      await signOutCloud();
      await clearLocalUserData();
      setAuthGateVisible(true);
      showToast('Signed out — local data cleared', 'info');
    }
  };
}
