// ============================================================================
// Local Browser Cache for Backend Stockfish + AI Game Analyses (Zero Backend Calls on View)
// ============================================================================

const STORAGE_KEY = 'chess_stats_hub_game_analysis_v1';
const MAX_CACHED_GAMES = 100;

let memCache = null;

function loadCache() {
  if (memCache) return memCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    memCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    memCache = {};
  }
  return memCache;
}

function persistCache(store) {
  const entries = Object.entries(store);
  if (entries.length > MAX_CACHED_GAMES) {
    entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
    const pruned = {};
    for (let i = 0; i < MAX_CACHED_GAMES; i++) {
      pruned[entries[i][0]] = entries[i][1];
    }
    store = pruned;
  }
  memCache = store;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore localStorage quota errors
  }
}

export function getCachedWebAnalysis(gameId) {
  if (!gameId) return null;
  const store = loadCache();
  const entry = store[gameId];
  if (!entry || !entry.analysis) return null;
  entry.updatedAt = Date.now();
  return entry.analysis;
}

export function saveCachedWebAnalysis(gameId, analysis) {
  if (!gameId || !analysis) return;
  const store = loadCache();
  store[gameId] = {
    analysis,
    updatedAt: Date.now()
  };
  persistCache(store);
}
