import AsyncStorage from '@react-native-async-storage/async-storage';
import { ACCOUNT_PALETTE } from '../theme';
import type {
  AccountSummaryStats,
  ChessGame,
  ChessPreferences,
  TrackedAccount,
} from '../types';

const PREFS_KEY = 'chess_stats_hub_prefs_v4';
const GAMES_CACHE_KEY = 'chess_stats_hub_games_v4';
const MAX_CACHED_GAMES = 800;

export interface CachedGamesSnapshot {
  games: ChessGame[];
  lastSyncedAt: number | null;
  accountMeta: Record<
    string,
    {
      lastSyncedMs: number | null;
      syncedMonthsWindow: number | null;
      stats: AccountSummaryStats | null;
    }
  >;
}

export const DEFAULT_PREFERENCES: ChessPreferences = {
  accounts: [],
  zenMode: false,
  monthsToFetch: 3,
  ratedFilter: 'rated',
};

export function normalizePreferences(raw: unknown): ChessPreferences {
  if (!raw || typeof raw !== 'object') return DEFAULT_PREFERENCES;
  const obj = raw as Record<string, unknown>;
  const accounts = Array.isArray(obj.accounts)
    ? obj.accounts
        .filter(
          (a): a is Record<string, unknown> =>
            Boolean(a && typeof a === 'object' && (a as any).platform && (a as any).username)
        )
        .map((a, idx) => ({
          id:
            typeof a.id === 'string' && a.id
              ? a.id
              : `${a.platform}:${String(a.username).toLowerCase()}`,
          platform: (a.platform === 'lichess' ? 'lichess' : 'chesscom') as
            | 'chesscom'
            | 'lichess',
          username: String(a.username),
          label: typeof a.label === 'string' ? a.label : '',
          color:
            typeof a.color === 'string' && a.color
              ? a.color
              : ACCOUNT_PALETTE[idx % ACCOUNT_PALETTE.length],
          enabled: a.enabled !== false,
        }))
    : [];

  const months = Number(obj.monthsToFetch);
  const ratedFilter =
    obj.ratedFilter === 'all' || obj.ratedFilter === 'unrated'
      ? obj.ratedFilter
      : 'rated';

  return {
    accounts,
    zenMode: Boolean(obj.zenMode),
    monthsToFetch: Number.isFinite(months) && months >= 0 ? months : 3,
    ratedFilter,
  };
}

export function hydrateAccountsFromPrefs(
  prefs: ChessPreferences
): TrackedAccount[] {
  return prefs.accounts.map((a, idx) => ({
    ...a,
    color: a.color || ACCOUNT_PALETTE[idx % ACCOUNT_PALETTE.length],
    status: 'idle',
    syncProgress: '',
    errorMsg: '',
    lastSyncedMs: null,
    syncedMonthsWindow: null,
    stats: null,
    gamesCount: 0,
  }));
}

export async function loadLocalPreferences(): Promise<ChessPreferences> {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function saveLocalPreferences(
  prefs: ChessPreferences
): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadCachedGames(): Promise<CachedGamesSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(GAMES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedGamesSnapshot;
    if (!Array.isArray(parsed.games)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveCachedGames(
  games: ChessGame[],
  accounts: TrackedAccount[],
  lastSyncedAt: number | null
): Promise<void> {
  const accountMeta: CachedGamesSnapshot['accountMeta'] = {};
  for (const acc of accounts) {
    accountMeta[acc.id] = {
      lastSyncedMs: acc.lastSyncedMs ?? null,
      syncedMonthsWindow: acc.syncedMonthsWindow ?? null,
      stats: acc.stats ?? null,
    };
  }
  const snapshot: CachedGamesSnapshot = {
    games: games.slice(0, MAX_CACHED_GAMES),
    lastSyncedAt,
    accountMeta,
  };
  try {
    await AsyncStorage.setItem(GAMES_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Fallback to smaller subset if storage is constrained
    try {
      await AsyncStorage.setItem(
        GAMES_CACHE_KEY,
        JSON.stringify({ ...snapshot, games: games.slice(0, 250) })
      );
    } catch {
      // Ignore
    }
  }
}

export async function clearAllLocalChessData(): Promise<void> {
  await AsyncStorage.multiRemove([PREFS_KEY, GAMES_CACHE_KEY]).catch(() => {});
}
