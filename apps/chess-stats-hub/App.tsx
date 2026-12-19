import { Ionicons } from '@expo/vector-icons';
import {
  fetchCloudBackup,
  loadAuthSession,
  signInWithGoogle,
  signOutCloud,
  uploadCloudBackup,
  type StoredAuthSession,
} from '@running/workout-core';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';
import { AddAccountModal, GameDetailModal } from './src/components/Modals';
import { AccountsCloudScreen } from './src/screens/AccountsCloudScreen';
import { GamesScreen } from './src/screens/GamesScreen';
import { OpeningsScreen } from './src/screens/OpeningsScreen';
import { OverviewScreen } from './src/screens/OverviewScreen';
import { TimeTiltScreen } from './src/screens/TimeTiltScreen';
import { buildEloDeltaMap, filterGames } from './src/services/analytics';
import {
  buildSamplePreview,
  fetchChessComAccount,
  fetchLichessAccount,
} from './src/services/chessApi';
import {
  clearAllLocalChessData,
  hydrateAccountsFromPrefs,
  loadCachedGames,
  loadLocalPreferences,
  normalizePreferences,
  saveCachedGames,
  saveLocalPreferences,
} from './src/services/storage';
import { ACCOUNT_PALETTE, CHESS_COLORS } from './src/theme';
import type {
  ChessFilters,
  ChessGame,
  ChessPlatform,
  ChessPreferences,
  RatedFilter,
  TabKey,
  TrackedAccount,
} from './src/types';

function ChessStatsHubApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [accounts, setAccounts] = useState<TrackedAccount[]>([]);
  const [liveGames, setLiveGames] = useState<ChessGame[]>([]);
  const [sampleData, setSampleData] = useState<{
    accounts: TrackedAccount[];
    games: ChessGame[];
  } | null>(null);
  const [isSampleMode, setIsSampleMode] = useState(false);

  const [zenMode, setZenMode] = useState(false);
  const [monthsToFetch, setMonthsToFetch] = useState(3);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [filters, setFilters] = useState<ChessFilters>({
    accountId: 'all',
    timeClass: 'all',
    dateRange: 'all',
    color: 'all',
    rated: 'rated',
  });

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedGame, setSelectedGame] = useState<ChessGame | null>(null);

  // Cloud auth & sync state
  const [session, setSession] = useState<StoredAuthSession | null>(null);
  const [cloudStatus, setCloudStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'error'
  >('idle');
  const [cloudError, setCloudError] = useState<string | null>(null);

  const accountsRef = useRef<TrackedAccount[]>([]);
  accountsRef.current = accounts;
  const liveGamesRef = useRef<ChessGame[]>([]);
  liveGamesRef.current = liveGames;
  const sessionRef = useRef<StoredAuthSession | null>(null);
  sessionRef.current = session;
  const cloudSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const buildPrefsSnapshot = useCallback(
    (
      nextAccounts: TrackedAccount[],
      nextZen: boolean,
      nextMonths: number,
      nextRated: RatedFilter
    ): ChessPreferences => ({
      accounts: nextAccounts.map((a) => ({
        id: a.id,
        platform: a.platform,
        username: a.username,
        label: a.label,
        color: a.color,
        enabled: a.enabled,
      })),
      zenMode: nextZen,
      monthsToFetch: nextMonths,
      ratedFilter: nextRated,
    }),
    []
  );

  const persistPrefs = useCallback(
    (
      nextAccounts: TrackedAccount[],
      nextZen: boolean,
      nextMonths: number,
      nextRated: RatedFilter,
      skipCloud = false
    ) => {
      const payload = buildPrefsSnapshot(
        nextAccounts,
        nextZen,
        nextMonths,
        nextRated
      );
      void saveLocalPreferences(payload);
      if (!skipCloud && sessionRef.current) {
        if (cloudSaveTimerRef.current) {
          clearTimeout(cloudSaveTimerRef.current);
        }
        cloudSaveTimerRef.current = setTimeout(async () => {
          setCloudStatus('syncing');
          try {
            await uploadCloudBackup('chess-stats-hub', payload, 1);
            setCloudStatus('synced');
            setCloudError(null);
          } catch (err) {
            setCloudStatus('error');
            setCloudError(
              err instanceof Error ? err.message : 'Cloud backup failed'
            );
          }
        }, 600);
      }
    },
    [buildPrefsSnapshot]
  );

  const syncLiveAccounts = useCallback(
    async (
      targetAccounts?: TrackedAccount[],
      options?: { forceFull?: boolean; monthsOverride?: number }
    ) => {
      const list = targetAccounts ?? accountsRef.current;
      const enabled = list.filter((a) => a.enabled);
      if (enabled.length === 0) return;

      const forceFull = Boolean(options?.forceFull);
      const reqMonths = options?.monthsOverride ?? monthsToFetch;

      setSyncing(true);
      setIsSampleMode(false);
      const syncStartedAt = Date.now();

      const updatedAccounts: TrackedAccount[] = list.map((a) =>
        a.enabled
          ? { ...a, status: 'loading', syncProgress: '', errorMsg: '' }
          : a
      );
      setAccounts(updatedAccounts);

      const gameMap = new Map<string, ChessGame>();
      if (!forceFull) {
        for (const g of liveGamesRef.current) gameMap.set(g.id, g);
      } else {
        const enabledIds = new Set(enabled.map((a) => a.id));
        for (const g of liveGamesRef.current) {
          if (!enabledIds.has(g.accountId)) gameMap.set(g.id, g);
        }
      }

      let successCount = 0;
      let addedCount = 0;

      for (let i = 0; i < updatedAccounts.length; i++) {
        const acc = updatedAccounts[i];
        if (!acc.enabled) continue;

        const prevWindow = acc.syncedMonthsWindow;
        const windowCovered =
          prevWindow === 0 ||
          (reqMonths > 0 &&
            prevWindow !== null &&
            prevWindow !== undefined &&
            reqMonths <= prevWindow);
        const canDelta = !forceFull && Boolean(acc.lastSyncedMs) && windowCovered;
        const sinceMs = canDelta ? acc.lastSyncedMs ?? null : null;

        try {
          const onProgress = (progress: string) => {
            updatedAccounts[i] = { ...updatedAccounts[i], syncProgress: progress };
            setAccounts([...updatedAccounts]);
          };

          const res =
            acc.platform === 'chesscom'
              ? await fetchChessComAccount(acc, reqMonths, sinceMs, onProgress)
              : await fetchLichessAccount(acc, reqMonths, sinceMs, onProgress);

          if (!canDelta) {
            for (const [gid, gobj] of gameMap.entries()) {
              if (gobj.accountId === acc.id) gameMap.delete(gid);
            }
          }

          for (const g of res.games) {
            if (!gameMap.has(g.id)) addedCount++;
            gameMap.set(g.id, g);
          }

          const accGameCount = Array.from(gameMap.values()).filter(
            (g) => g.accountId === acc.id
          ).length;

          updatedAccounts[i] = {
            ...acc,
            stats: res.stats,
            lastSyncedMs: syncStartedAt,
            syncedMonthsWindow: canDelta ? prevWindow : reqMonths,
            gamesCount: accGameCount,
            status: 'live',
            syncProgress: '',
            errorMsg: '',
          };
          successCount++;
        } catch (err) {
          updatedAccounts[i] = {
            ...acc,
            status: 'error',
            syncProgress: '',
            errorMsg:
              err instanceof Error ? err.message : 'Unable to reach API',
          };
        }
        setAccounts([...updatedAccounts]);
      }

      const sorted = Array.from(gameMap.values()).sort(
        (a, b) => b.endTime - a.endTime
      );
      setLiveGames(sorted);
      if (successCount > 0) {
        setLastSyncedAt(syncStartedAt);
        await saveCachedGames(sorted, updatedAccounts, syncStartedAt);
        showToast(
          addedCount > 0
            ? `Synced ${addedCount} new game${addedCount === 1 ? '' : 's'}`
            : `Up to date (${sorted.length} games)`
        );
      } else {
        showToast('Could not reach Chess.com or Lichess right now');
      }
      setSyncing(false);
    },
    [monthsToFetch, showToast]
  );

  const pullOrPushCloud = useCallback(
    async (
      currentAccounts: TrackedAccount[],
      currentZen: boolean,
      currentMonths: number,
      currentRated: RatedFilter
    ) => {
      setCloudStatus('syncing');
      setCloudError(null);
      try {
        const remote = await fetchCloudBackup<ChessPreferences>(
          'chess-stats-hub'
        );
        if (remote?.payload) {
          const normalized = normalizePreferences(remote.payload);
          if (normalized.accounts.length > 0) {
            const hydrated = hydrateAccountsFromPrefs(normalized);
            setAccounts(hydrated);
            setZenMode(normalized.zenMode);
            setMonthsToFetch(normalized.monthsToFetch);
            setFilters((f) => ({ ...f, rated: normalized.ratedFilter }));
            await saveLocalPreferences(normalized);
            setCloudStatus('synced');
            showToast(
              `Loaded ${hydrated.length} tracked account${
                hydrated.length === 1 ? '' : 's'
              } from cloud`
            );
            void syncLiveAccounts(hydrated, {
              monthsOverride: normalized.monthsToFetch,
            });
            return;
          }
        }
        // Push local preferences if cloud is empty and we have local accounts
        if (currentAccounts.length > 0) {
          const payload = buildPrefsSnapshot(
            currentAccounts,
            currentZen,
            currentMonths,
            currentRated
          );
          await uploadCloudBackup('chess-stats-hub', payload, 1);
        }
        setCloudStatus('synced');
      } catch (err) {
        setCloudStatus('error');
        setCloudError(
          err instanceof Error ? err.message : 'Cloud sync failed'
        );
      }
    },
    [buildPrefsSnapshot, showToast, syncLiveAccounts]
  );

  // Initial load from AsyncStorage + restore Cognito session
  useEffect(() => {
    let active = true;
    (async () => {
      const [prefs, cached, savedSession] = await Promise.all([
        loadLocalPreferences(),
        loadCachedGames(),
        loadAuthSession(),
      ]);
      if (!active) return;

      const hydrated = hydrateAccountsFromPrefs(prefs);
      if (cached) {
        for (const acc of hydrated) {
          const meta = cached.accountMeta?.[acc.id];
          if (meta) {
            acc.lastSyncedMs = meta.lastSyncedMs;
            acc.syncedMonthsWindow = meta.syncedMonthsWindow;
            acc.stats = meta.stats;
            acc.gamesCount = cached.games.filter(
              (g) => g.accountId === acc.id
            ).length;
            if (meta.lastSyncedMs) acc.status = 'live';
          }
        }
        setLiveGames(cached.games);
        setLastSyncedAt(cached.lastSyncedAt);
      }

      setAccounts(hydrated);
      setZenMode(prefs.zenMode);
      setMonthsToFetch(prefs.monthsToFetch);
      setFilters((f) => ({ ...f, rated: prefs.ratedFilter }));

      if (savedSession) {
        setSession(savedSession);
        sessionRef.current = savedSession;
        void pullOrPushCloud(
          hydrated,
          prefs.zenMode,
          prefs.monthsToFetch,
          prefs.ratedFilter
        );
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSignInGoogle = useCallback(async () => {
    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const nextSession = await signInWithGoogle('chess-stats-hub');
      setSession(nextSession);
      sessionRef.current = nextSession;
      await pullOrPushCloud(
        accountsRef.current,
        zenMode,
        monthsToFetch,
        filters.rated
      );
    } catch (err) {
      setCloudStatus('error');
      setCloudError(
        err instanceof Error ? err.message : 'Google sign-in failed'
      );
    }
  }, [filters.rated, monthsToFetch, pullOrPushCloud, zenMode]);

  const handleSignOutGoogle = useCallback(async () => {
    await signOutCloud();
    setSession(null);
    sessionRef.current = null;
    setCloudStatus('idle');
    setCloudError(null);
    showToast('Signed out');
  }, [showToast]);

  const handleAddAccount = useCallback(
    (platform: ChessPlatform, username: string, label: string) => {
      const id = `${platform}:${username.toLowerCase()}`;
      if (accountsRef.current.some((a) => a.id === id)) {
        showToast(`${username} is already tracked`);
        return;
      }
      const nextAcc: TrackedAccount = {
        id,
        platform,
        username,
        label,
        color:
          ACCOUNT_PALETTE[accountsRef.current.length % ACCOUNT_PALETTE.length],
        enabled: true,
        status: 'idle',
      };
      const nextList = [...accountsRef.current, nextAcc];
      setAccounts(nextList);
      setIsSampleMode(false);
      persistPrefs(nextList, zenMode, monthsToFetch, filters.rated);
      void syncLiveAccounts(nextList);
    },
    [filters.rated, monthsToFetch, persistPrefs, showToast, syncLiveAccounts, zenMode]
  );

  const handleToggleAccount = useCallback(
    (id: string) => {
      const nextList = accountsRef.current.map((a) =>
        a.id === id ? { ...a, enabled: !a.enabled } : a
      );
      setAccounts(nextList);
      persistPrefs(nextList, zenMode, monthsToFetch, filters.rated);
    },
    [filters.rated, monthsToFetch, persistPrefs, zenMode]
  );

  const handleRemoveAccount = useCallback(
    (id: string) => {
      const nextList = accountsRef.current.filter((a) => a.id !== id);
      const nextGames = liveGamesRef.current.filter((g) => g.accountId !== id);
      setAccounts(nextList);
      setLiveGames(nextGames);
      if (filters.accountId === id) {
        setFilters((f) => ({ ...f, accountId: 'all' }));
      }
      persistPrefs(nextList, zenMode, monthsToFetch, filters.rated);
      void saveCachedGames(nextGames, nextList, lastSyncedAt);
    },
    [filters.accountId, filters.rated, lastSyncedAt, monthsToFetch, persistPrefs, zenMode]
  );

  const handleToggleZen = useCallback(
    (val: boolean) => {
      setZenMode(val);
      persistPrefs(accountsRef.current, val, monthsToFetch, filters.rated);
    },
    [filters.rated, monthsToFetch, persistPrefs]
  );

  const handleChangeMonths = useCallback(
    (m: number) => {
      setMonthsToFetch(m);
      persistPrefs(accountsRef.current, zenMode, m, filters.rated);
    },
    [filters.rated, persistPrefs, zenMode]
  );

  const handleChangeRated = useCallback(
    (r: RatedFilter) => {
      setFilters((f) => ({ ...f, rated: r }));
      persistPrefs(accountsRef.current, zenMode, monthsToFetch, r);
    },
    [monthsToFetch, persistPrefs, zenMode]
  );

  const handleLoadSample = useCallback(() => {
    const preview = sampleData ?? buildSamplePreview();
    setSampleData(preview);
    setIsSampleMode(true);
    setActiveTab('overview');
    showToast('Loaded sample preview data');
  }, [sampleData, showToast]);

  const handleClearLocal = useCallback(() => {
    const doClear = async () => {
      await clearAllLocalChessData();
      setAccounts([]);
      setLiveGames([]);
      setLastSyncedAt(null);
      setIsSampleMode(false);
      showToast('Local cache cleared');
    };
    if (Platform.OS === 'web') {
      void doClear();
    } else {
      Alert.alert(
        'Clear Local Cache?',
        'This removes cached games and local settings on this device. Cloud-saved accounts stay safe in AWS.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Clear', style: 'destructive', onPress: () => void doClear() },
        ]
      );
    }
  }, [showToast]);

  const displayedAccounts = isSampleMode
    ? sampleData?.accounts ?? []
    : accounts;
  const sourceGames = isSampleMode ? sampleData?.games ?? [] : liveGames;

  const filteredGames = useMemo(
    () => filterGames(sourceGames, displayedAccounts, filters),
    [sourceGames, displayedAccounts, filters]
  );

  const eloDeltaMap = useMemo(
    () => buildEloDeltaMap(sourceGames),
    [sourceGames]
  );

  const tabs: Array<{
    key: TabKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }> = [
    { key: 'overview', label: 'Overview', icon: 'stats-chart' },
    { key: 'openings', label: 'Openings', icon: 'book' },
    { key: 'timetilt', label: 'Time & Tilt', icon: 'timer' },
    { key: 'games', label: 'Games', icon: 'list' },
    { key: 'accounts', label: 'Accounts', icon: 'person-circle' },
  ];

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <StatusBar style="light" />
      <View style={styles.frame}>
        {/* Top Bar */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <Image
              source={require('./assets/logo.png')}
              style={styles.logo}
            />
            <View>
              <Text style={styles.brandTitle}>Chess Stats Hub</Text>
              <Text style={styles.brandSub}>
                {filteredGames.length} game
                {filteredGames.length === 1 ? '' : 's'} ·{' '}
                {session ? 'Cloud Synced' : 'Local Mode'}
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            <Pressable
              onPress={() => handleToggleZen(!zenMode)}
              style={[styles.iconBtn, zenMode && styles.iconBtnActive]}
              accessibilityLabel="Toggle Zen Mode"
            >
              <Ionicons
                name={zenMode ? 'eye-off' : 'eye-outline'}
                size={17}
                color={zenMode ? CHESS_COLORS.emerald : CHESS_COLORS.textSecondary}
              />
            </Pressable>

            <Pressable
              onPress={() => setAddModalOpen(true)}
              style={styles.iconBtn}
              accessibilityLabel="Add Account"
            >
              <Ionicons
                name="person-add-outline"
                size={17}
                color={CHESS_COLORS.textSecondary}
              />
            </Pressable>

            <Pressable
              onPress={() => void syncLiveAccounts()}
              disabled={syncing || accounts.length === 0}
              style={[
                styles.syncBtn,
                (syncing || accounts.length === 0) && { opacity: 0.5 },
              ]}
            >
              {syncing ? (
                <ActivityIndicator size="small" color="#06120D" />
              ) : (
                <Ionicons name="refresh" size={15} color="#06120D" />
              )}
              <Text style={styles.syncBtnText}>
                {syncing ? 'Syncing' : 'Sync'}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Active Screen */}
        <View style={styles.body}>
          {activeTab === 'overview' && (
            <OverviewScreen
              accounts={displayedAccounts}
              games={filteredGames}
              filters={filters}
              zenMode={zenMode}
              isSampleMode={isSampleMode}
              onChangeFilters={(patch) =>
                setFilters((prev) => ({ ...prev, ...patch }))
              }
              onOpenAddAccount={() => setAddModalOpen(true)}
              onLoadSample={handleLoadSample}
              onSyncLive={() => void syncLiveAccounts()}
            />
          )}
          {activeTab === 'openings' && (
            <OpeningsScreen games={filteredGames} />
          )}
          {activeTab === 'timetilt' && (
            <TimeTiltScreen games={filteredGames} />
          )}
          {activeTab === 'games' && (
            <GamesScreen
              games={filteredGames}
              eloDeltaMap={eloDeltaMap}
              zenMode={zenMode}
              onSelectGame={setSelectedGame}
            />
          )}
          {activeTab === 'accounts' && (
            <AccountsCloudScreen
              session={session}
              cloudStatus={cloudStatus}
              cloudError={cloudError}
              onSignInGoogle={() => void handleSignInGoogle()}
              onSignOutGoogle={() => void handleSignOutGoogle()}
              onSyncCloudNow={() =>
                void pullOrPushCloud(
                  accounts,
                  zenMode,
                  monthsToFetch,
                  filters.rated
                )
              }
              accounts={accounts}
              syncing={syncing}
              zenMode={zenMode}
              monthsToFetch={monthsToFetch}
              ratedFilter={filters.rated}
              lastSyncedAt={lastSyncedAt}
              onToggleZen={handleToggleZen}
              onChangeMonths={handleChangeMonths}
              onChangeRated={handleChangeRated}
              onToggleAccount={handleToggleAccount}
              onRemoveAccount={handleRemoveAccount}
              onOpenAddAccount={() => setAddModalOpen(true)}
              onSyncLive={() => void syncLiveAccounts()}
              onFullResync={() =>
                void syncLiveAccounts(undefined, { forceFull: true })
              }
              onLoadSample={handleLoadSample}
              onClearLocal={handleClearLocal}
            />
          )}
        </View>

        {/* Toast */}
        {Boolean(toast) && (
          <View style={styles.toast} pointerEvents="none">
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )}

        {/* Bottom Tab Bar */}
        <View style={styles.tabBar}>
          {tabs.map((t) => {
            const isActive = activeTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setActiveTab(t.key)}
                style={styles.tabItem}
              >
                <Ionicons
                  name={t.icon}
                  size={20}
                  color={isActive ? CHESS_COLORS.emerald : CHESS_COLORS.textMuted}
                />
                <Text
                  style={[styles.tabLabel, isActive && styles.tabLabelActive]}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <AddAccountModal
        visible={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAdd={handleAddAccount}
      />

      <GameDetailModal
        game={selectedGame}
        eloDelta={selectedGame ? eloDeltaMap.get(selectedGame.id) ?? 0 : 0}
        zenMode={zenMode}
        onClose={() => setSelectedGame(null)}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ChessStatsHubApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: CHESS_COLORS.bg,
  },
  frame: {
    flex: 1,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: CHESS_COLORS.borderSubtle,
    backgroundColor: CHESS_COLORS.bg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logo: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  brandTitle: {
    color: CHESS_COLORS.text,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  brandSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: CHESS_COLORS.surface,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    borderColor: CHESS_COLORS.emerald,
    backgroundColor: CHESS_COLORS.emeraldSoft,
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: CHESS_COLORS.emerald,
    paddingHorizontal: 11,
    height: 34,
    borderRadius: 9,
  },
  syncBtnText: {
    color: '#06120D',
    fontSize: 12,
    fontWeight: '800',
  },
  body: {
    flex: 1,
  },
  toast: {
    position: 'absolute',
    bottom: 74,
    alignSelf: 'center',
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: CHESS_COLORS.emerald,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  toastText: {
    color: CHESS_COLORS.text,
    fontSize: 12,
    fontWeight: '600',
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: CHESS_COLORS.borderSubtle,
    backgroundColor: CHESS_COLORS.surface,
    paddingTop: 8,
    paddingBottom: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    color: CHESS_COLORS.textMuted,
    fontSize: 10,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: CHESS_COLORS.emerald,
    fontWeight: '700',
  },
});
