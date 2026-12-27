import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MoveQualityInfo } from '../types/analyzer';

const STORAGE_KEY = '@chess-stats-hub/native-review-cache/v1';
const MAX_CACHED_GAMES = 150;

interface CachedReviewEntry {
  grades: Record<number, MoveQualityInfo>;
  updatedAt: number;
}

type ReviewCacheStore = Record<string, CachedReviewEntry>;

let memoryCache: ReviewCacheStore | null = null;
let loadPromise: Promise<ReviewCacheStore> | null = null;

async function loadStore(): Promise<ReviewCacheStore> {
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
          memoryCache = parsed as ReviewCacheStore;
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

function pruneStore(store: ReviewCacheStore): ReviewCacheStore {
  const entries = Object.entries(store);
  if (entries.length <= MAX_CACHED_GAMES) return store;
  entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
  const next: ReviewCacheStore = {};
  for (let i = 0; i < MAX_CACHED_GAMES; i++) {
    const [id, entry] = entries[i];
    next[id] = entry;
  }
  return next;
}

async function persistStore(store: ReviewCacheStore): Promise<void> {
  const pruned = pruneStore(store);
  memoryCache = pruned;
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function getCachedReview(
  gameId: string
): Promise<Record<number, MoveQualityInfo> | null> {
  if (!gameId) return null;
  const store = await loadStore();
  const entry = store[gameId];
  if (!entry || !entry.grades || Object.keys(entry.grades).length === 0) {
    return null;
  }
  entry.updatedAt = Date.now();
  return entry.grades;
}

export async function saveCachedReview(
  gameId: string,
  grades: Record<number, MoveQualityInfo>
): Promise<void> {
  if (!gameId || !grades || Object.keys(grades).length === 0) return;
  const store = await loadStore();
  store[gameId] = {
    grades,
    updatedAt: Date.now(),
  };
  await persistStore(store);
}

export async function clearCachedReview(gameId: string): Promise<void> {
  if (!gameId) return;
  const store = await loadStore();
  if (store[gameId]) {
    delete store[gameId];
    await persistStore(store);
  }
}
