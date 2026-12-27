import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StoredGameAnalysis } from '../types/analyzer';

const STORAGE_KEY = '@chess-stats-hub/native-analysis-cache/v2';
const MAX_CACHED_GAMES = 150;

interface CachedAnalysisEntry {
  analysis: StoredGameAnalysis;
  updatedAt: number;
}

type AnalysisCacheStore = Record<string, CachedAnalysisEntry>;

let memoryCache: AnalysisCacheStore | null = null;
let loadPromise: Promise<AnalysisCacheStore> | null = null;

async function loadStore(): Promise<AnalysisCacheStore> {
  if (memoryCache) return memoryCache;
  if (!loadPromise) {
    loadPromise = AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) {
          memoryCache = {};
          return memoryCache;
        }
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          memoryCache = parsed as AnalysisCacheStore;
        } else {
          memoryCache = {};
        }
        return memoryCache;
      })
      .catch(() => {
        memoryCache = {};
        return memoryCache;
      });
  }
  return loadPromise;
}

function pruneStore(store: AnalysisCacheStore): AnalysisCacheStore {
  const entries = Object.entries(store);
  if (entries.length <= MAX_CACHED_GAMES) return store;
  entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
  const next: AnalysisCacheStore = {};
  for (let i = 0; i < MAX_CACHED_GAMES; i++) {
    const [id, entry] = entries[i];
    next[id] = entry;
  }
  return next;
}

async function persistStore(store: AnalysisCacheStore): Promise<void> {
  const pruned = pruneStore(store);
  memoryCache = pruned;
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function getCachedAnalysis(
  gameId: string
): Promise<StoredGameAnalysis | null> {
  if (!gameId) return null;
  const store = await loadStore();
  const entry = store[gameId];
  if (!entry || !entry.analysis) return null;
  entry.updatedAt = Date.now();
  return entry.analysis;
}

export async function saveCachedAnalysis(
  gameId: string,
  analysis: StoredGameAnalysis
): Promise<void> {
  if (!gameId || !analysis) return;
  const store = await loadStore();
  store[gameId] = {
    analysis,
    updatedAt: Date.now(),
  };
  await persistStore(store);
}

export async function clearCachedAnalysis(gameId: string): Promise<void> {
  if (!gameId) return;
  const store = await loadStore();
  if (store[gameId]) {
    delete store[gameId];
    await persistStore(store);
  }
}
