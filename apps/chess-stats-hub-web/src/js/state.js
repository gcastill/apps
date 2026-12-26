// ============================================================================
// Application State, Preferences (localStorage) & Game Cache (IndexedDB)
// ============================================================================

// No hardcoded accounts — each signed-in user adds & syncs their own Chess.com / Lichess handles
export const DEFAULT_ACCOUNTS = [];

export const ACCOUNT_PALETTE = ['#10b981', '#38bdf8', '#f59e0b', '#a78bfa', '#fb7185', '#2dd4bf'];
const STORAGE_KEY = 'chess_stats_hub_v3';
const IDB_NAME = 'chess_stats_hub_db';
const IDB_STORE = 'kv';

export const state = {
  accounts: [],
  liveGames: [],
  importedGames: [],
  sampleGames: [],
  archiveCache: new Map(), // caches immutable past Chess.com monthly archives
  isSampleMode: false,
  syncing: false,
  lastSyncedAt: null,
  wdlDisplayBuckets: [],
  wdlZoomRange: null, // { startMs, endMs }
  drilldown: { open: false, title: '', subtitle: '', games: [], resultFilter: 'all', search: '' },
  chartRefsData: {
    ratingDates: [],
    ratingAccountIds: [],
    openingsTop: [],
    todBlocks: [],
    sessionBuckets: [],
    dowBuckets: [],
    phaseBuckets: [],
    afterWinGames: [],
    afterLossGames: [],
    bestTimeGames: [],
    bestTimeLabel: '',
    timeSpentBuckets: [],
    daily14Buckets: [],
    volumeTierBuckets: [],
    paceWinBuckets: [],
    todayGames: [],
    yesterdayGames: [],
    longestGames: [],
    clockGames: []
  },
  filters: {
    accountId: 'all',
    timeClass: 'all',
    dateRange: 'all',
    color: 'all',
    rated: 'rated',
    openingSearch: '',
    openingSort: 'games',
    gameSearch: ''
  },
  settings: {
    monthsToFetch: 3,
    zenMode: false,
    activeTab: 'today',
    wdlPeriod: 'week',
    wdlMode: 'count',
    wdlMinGames: 1,
    heatmapSpan: 26,
    heatmapMode: 'elo',
    leakColor: 'white',
    leakMinGames: 3,
    timeSpentPeriod: 'day',
    gamePage: 1,
    pageSize: 25
  },
  analyzer: {
    analysis: null,
    ply: 0,
    flipped: false,
    overlay:
      typeof window !== 'undefined' &&
      (window.innerWidth < 1024 ||
        document.documentElement.classList.contains('native-app-mode'))
        ? 'off'
        : 'both',            // 'both' | 'white' | 'black' | 'contested' | 'off'
    mobileSubTab: 'none',    // 'none' | 'moves' | 'engine' | 'coach' | 'control'
    controlMode: 'tactical', // 'tactical' | 'net' | 'raw'
    scope: 'all',            // 'all' | 'nonOwn'
    showAttackArrows: true,  // hover/click square draws SVG attacker arrows on Chessground
    engineEnabled: true,     // client-side Stockfish WASM evaluation & best-move arrow
    boardTheme: 'slate',     // 'slate' | 'brown' | 'green'
    chartMetric: 'total',    // 'total' | 'enemy' | 'center' | 'net'
    playTimer: null,
    selectedGameId: 'sample_jobava',
    // Interactive "what-if" exploration branch
    exploreFen: null,
    exploreMoves: [],        // [{ san, from, to, fen }]
    inspectedSquare: null,   // currently inspected square name (e.g. 'd4')
    lastEval: null           // { depth, lines: [...], bestMoveUci, scoreCp, mate }
  },
  charts: {}
};

// Registered app-level callbacks to avoid circular module imports
export const callbacks = {
  renderAll: () => {},
  renderAccountsGrid: () => {},
  openGameInAnalyzer: () => {},
  onPreferencesSaved: () => {}
};

function openCacheDb() {
  return new Promise((resolve) => {
    try {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

async function idbGet(key) {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

async function idbSet(key, val) {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (err) {
      resolve();
    }
  });
}

export async function loadPersistedGames() {
  const cached = await idbGet('synced_snapshot_v1');
  if (!cached || !Array.isArray(cached.games)) return false;
  state.liveGames = cached.games;
  state.lastSyncedAt = cached.lastSyncedAt || null;
  const meta = cached.accountMeta || {};
  state.accounts.forEach((acc) => {
    const m = meta[acc.id];
    if (m) {
      acc.lastSyncedMs = m.lastSyncedMs || null;
      acc.syncedMonthsWindow = m.syncedMonthsWindow !== undefined ? m.syncedMonthsWindow : null;
      acc.stats = m.stats || acc.stats;
      const count = state.liveGames.filter((g) => g.accountId === acc.id).length;
      acc.gamesCount = count;
      if (acc.lastSyncedMs) acc.status = 'live';
    }
  });
  return state.liveGames.length > 0;
}

export async function savePersistedGames() {
  const accountMeta = {};
  state.accounts.forEach((acc) => {
    accountMeta[acc.id] = {
      lastSyncedMs: acc.lastSyncedMs || null,
      syncedMonthsWindow: acc.syncedMonthsWindow !== undefined ? acc.syncedMonthsWindow : null,
      stats: acc.stats || null
    };
  });
  await idbSet('synced_snapshot_v1', {
    games: state.liveGames,
    lastSyncedAt: state.lastSyncedAt,
    accountMeta
  });
}

export function exportPreferencesPayload() {
  return {
    accounts: state.accounts.map((a) => ({
      id: a.id,
      platform: a.platform,
      username: a.username,
      label: a.label,
      color: a.color,
      enabled: a.enabled
    })),
    zenMode: state.settings.zenMode,
    monthsToFetch: state.settings.monthsToFetch,
    wdlPeriod: state.settings.wdlPeriod,
    wdlMode: state.settings.wdlMode,
    wdlMinGames: state.settings.wdlMinGames,
    ratedFilter: state.filters.rated,
    boardTheme: state.analyzer.boardTheme,
    analyzerOverlay: state.analyzer.overlay,
    controlMode: state.analyzer.controlMode
  };
}

export function applyPreferencesPayload(parsed, isLegacy = false) {
  if (!parsed || typeof parsed !== 'object') return;
  if (Array.isArray(parsed.accounts)) {
    state.accounts = parsed.accounts
      .filter((a) => a && a.platform && a.username)
      .map((a, idx) => ({
        id: a.id || `${a.platform}:${String(a.username).toLowerCase()}`,
        platform: a.platform,
        username: String(a.username),
        label: a.label || '',
        color: a.color || ACCOUNT_PALETTE[idx % ACCOUNT_PALETTE.length],
        enabled: a.enabled !== false,
        status: 'idle',
        errorMsg: '',
        stats: null,
        gamesCount: 0
      }));
  }
  if (typeof parsed.zenMode === 'boolean') {
    state.settings.zenMode = parsed.zenMode;
  }
  if (!isLegacy && parsed.monthsToFetch !== undefined && parsed.monthsToFetch !== null) {
    const m = Number(parsed.monthsToFetch);
    state.settings.monthsToFetch = Number.isFinite(m) && m >= 0 ? m : 3;
  }
  if (['day', 'week', 'month', 'year'].includes(parsed.wdlPeriod)) {
    state.settings.wdlPeriod = parsed.wdlPeriod;
  }
  if (['count', 'pct', 'elo'].includes(parsed.wdlMode)) {
    state.settings.wdlMode = parsed.wdlMode;
  }
  if (parsed.wdlMinGames !== undefined && parsed.wdlMinGames !== null) {
    const mg = parseInt(parsed.wdlMinGames, 10);
    state.settings.wdlMinGames = Number.isFinite(mg) && mg >= 1 ? mg : 1;
  }
  if (!isLegacy && ['rated', 'all', 'unrated'].includes(parsed.ratedFilter)) {
    state.filters.rated = parsed.ratedFilter;
  }
  if (['slate', 'brown', 'green'].includes(parsed.boardTheme)) {
    state.analyzer.boardTheme = parsed.boardTheme;
  }
  if (['both', 'white', 'black', 'contested', 'off'].includes(parsed.analyzerOverlay)) {
    state.analyzer.overlay = parsed.analyzerOverlay;
  }
  if (['tactical', 'net', 'raw'].includes(parsed.controlMode)) {
    state.analyzer.controlMode = parsed.controlMode;
  }
}

export function loadSavedPreferences() {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem('chess_stats_hub_v2') ||
      localStorage.getItem('chess_stats_hub_v1');
    const isLegacy = !localStorage.getItem(STORAGE_KEY);
    if (raw) {
      applyPreferencesPayload(JSON.parse(raw), isLegacy);
    }
  } catch (err) {
    // Ignore storage errors in sandboxed environments
  }
}

export function savePreferences(options = {}) {
  const payload = exportPreferencesPayload();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    // Ignore storage errors
  }
  if (!options.skipCloud) {
    callbacks.onPreferencesSaved(payload);
  }
}

export async function clearLocalUserData() {
  state.accounts = [];
  state.liveGames = [];
  state.lastSyncedAt = null;
  state.archiveCache.clear();
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('chess_stats_hub_v2');
    localStorage.removeItem('chess_stats_hub_v1');
  } catch {
    // Ignore
  }
  await idbSet('synced_snapshot_v1', { games: [], lastSyncedAt: null, accountMeta: {} });
}
