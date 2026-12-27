import { Ionicons } from '@expo/vector-icons';
import {
  AppUpdateCard,
  loadAuthSession,
  signInWithGoogle,
  signOutCloud,
  type StoredAuthSession,
} from '@gcastill/app-core';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewNavigation,
} from 'react-native-webview';
import { NativeAnalyzerScreen } from './src/components/NativeAnalyzerScreen';
import {
  clearCachedAnalysis,
  getCachedAnalysis,
  saveCachedAnalysis,
} from './src/services/reviewCache';
import type {
  NativeAnalyzerGame,
  NativeEvalData,
  StoredGameAnalysis,
} from './src/types/analyzer';

const APP_ORIGIN = 'https://chess-stats-hub.twistedmixes.workers.dev';
const APP_URL = `${APP_ORIGIN}/?app=1`;
const WEB_SESSION_STORAGE_KEY = 'chess_stats_hub_cloud_session_v1';

type WebTabKey = 'today' | 'overview' | 'coach' | 'openings' | 'timetilt' | 'games' | 'vs' | 'analyzer';

interface ConnectedAccountSummary {
  id: string;
  platform: 'chesscom' | 'lichess' | string;
  username: string;
  enabled: boolean;
  gamesCount: number;
  status: string;
}

interface NativeUiState {
  authenticated: boolean;
  activeTab: WebTabKey;
  zenMode: boolean;
  syncing: boolean;
  monthsToFetch: number;
  userLabel: string;
  accounts: ConnectedAccountSummary[];
}

function buildPreloadSessionScript(session: StoredAuthSession | null): string {
  const sessionBlock = session
    ? `localStorage.setItem(${JSON.stringify(WEB_SESSION_STORAGE_KEY)}, ${JSON.stringify(JSON.stringify(session))});`
    : '';
  return `
    (function() {
      try {
        document.documentElement.classList.add('native-app-mode');
        ${sessionBlock}
      } catch (e) {}
    })();
    true;
  `;
}

const TABS: Array<{
  key: WebTabKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { key: 'today', label: 'Today', icon: 'today' },
  { key: 'overview', label: 'Overview', icon: 'stats-chart' },
  { key: 'openings', label: 'Openings', icon: 'book' },
  { key: 'vs', label: 'Vs', icon: 'people' },
  { key: 'games', label: 'Games', icon: 'list' },
  { key: 'analyzer', label: 'Analyzer', icon: 'grid' },
];

const MONTH_OPTIONS = [
  { value: 1, label: '1 mo' },
  { value: 3, label: '3 mo' },
  { value: 6, label: '6 mo' },
  { value: 12, label: '12 mo' },
  { value: 0, label: 'All time' },
];

function ChessStatsHubShell() {
  const webViewRef = useRef<WebView<{}> | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [initialSession, setInitialSession] = useState<StoredAuthSession | null>(
    null
  );
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [webViewKey, setWebViewKey] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [nativeAnalyzerGame, setNativeAnalyzerGame] =
    useState<NativeAnalyzerGame | null>(null);
  const [nativeEvalData, setNativeEvalData] = useState<NativeEvalData | null>(
    null
  );
  const [nativeAnalysis, setNativeAnalysis] =
    useState<StoredGameAnalysis | null>(null);
  const [nativeAnalyzing, setNativeAnalyzing] = useState(false);
  const [nativeAnalysisError, setNativeAnalysisError] = useState<string | null>(
    null
  );
  const activeReviewGameIdRef = useRef<string | null>(null);

  const [uiState, setUiState] = useState<NativeUiState>({
    authenticated: false,
    activeTab: 'today',
    zenMode: false,
    syncing: false,
    monthsToFetch: 3,
    userLabel: '',
    accounts: [],
  });

  useEffect(() => {
    let active = true;
    loadAuthSession()
      .then((saved) => {
        if (!active) return;
        setInitialSession(saved);
        if (saved) {
          setUiState((prev) => ({
            ...prev,
            authenticated: true,
            userLabel: saved.user.displayName || saved.user.email || '',
          }));
        }
        setHydrated(true);
      })
      .catch(() => {
        if (active) setHydrated(true);
      });

    if (Updates.isEnabled) {
      Updates.checkForUpdateAsync()
        .then((res) => (res.isAvailable ? Updates.fetchUpdateAsync() : null))
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack, menuOpen]);

  const preloadScript = useMemo(
    () => buildPreloadSessionScript(initialSession),
    [initialSession]
  );

  const callBridge = useCallback((expression: string) => {
    const js = `
      (function() {
        try {
          if (window.__chessHubBridge) {
            ${expression}
          }
        } catch (e) {}
      })();
      true;
    `;
    webViewRef.current?.injectJavaScript(js);
  }, []);

  const deliverNativeSession = useCallback(
    (session: StoredAuthSession | null, errorMsg = '') => {
      const js = `
        (function() {
          if (typeof window.__chessHubReceiveNativeSession === 'function') {
            window.__chessHubReceiveNativeSession(${JSON.stringify(session)}, ${JSON.stringify(errorMsg)});
          }
        })();
        true;
      `;
      webViewRef.current?.injectJavaScript(js);
    },
    []
  );

  const handleMessage = useCallback(
    async (event: WebViewMessageEvent) => {
      let msg: Record<string, unknown> | null = null;
      try {
        msg = JSON.parse(event.nativeEvent.data) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg?.type === 'UI_STATE') {
        setUiState((prev) => ({
          authenticated:
            typeof msg?.authenticated === 'boolean'
              ? msg.authenticated
              : prev.authenticated,
          activeTab:
            typeof msg?.activeTab === 'string' &&
            ['today', 'overview', 'coach', 'openings', 'timetilt', 'games', 'vs', 'analyzer'].includes(
              msg.activeTab
            )
              ? (msg.activeTab as WebTabKey)
              : prev.activeTab,
          zenMode:
            typeof msg?.zenMode === 'boolean' ? msg.zenMode : prev.zenMode,
          syncing:
            typeof msg?.syncing === 'boolean' ? msg.syncing : prev.syncing,
          monthsToFetch:
            typeof msg?.monthsToFetch === 'number'
              ? msg.monthsToFetch
              : prev.monthsToFetch,
          userLabel:
            typeof msg?.userLabel === 'string' ? msg.userLabel : prev.userLabel,
          accounts: Array.isArray(msg?.accounts)
            ? (msg.accounts as ConnectedAccountSummary[])
            : prev.accounts,
        }));
      } else if (msg?.type === 'GOOGLE_SIGN_IN') {
        try {
          const session = await signInWithGoogle('chess-stats-hub');
          setInitialSession(session);
          deliverNativeSession(session, '');
        } catch (err) {
          const errMsg =
            err instanceof Error ? err.message : 'Google sign-in failed.';
          deliverNativeSession(null, errMsg);
        }
      } else if (msg?.type === 'OPEN_NATIVE_ANALYZER' && msg?.game) {
        const nextGame = msg.game as NativeAnalyzerGame;
        activeReviewGameIdRef.current = nextGame.id;
        setNativeEvalData(null);
        setNativeAnalysis(null);
        setNativeAnalyzing(false);
        setNativeAnalysisError(null);
        setNativeAnalyzerGame(nextGame);
        // Zero backend calls on open — hydrate only from on-device cache if previously analyzed
        getCachedAnalysis(nextGame.id).then((cached) => {
          if (cached && activeReviewGameIdRef.current === nextGame.id) {
            setNativeAnalysis(cached);
          }
        });
      } else if (msg?.type === 'NATIVE_EVAL' && msg?.evalData) {
        setNativeEvalData(msg.evalData as NativeEvalData);
      } else if (msg?.type === 'NATIVE_BACKEND_ANALYSIS_DONE') {
        const analysis = (msg.analysis as StoredGameAnalysis | null) || null;
        const doneGameId =
          typeof msg.gameId === 'string' && msg.gameId
            ? msg.gameId
            : activeReviewGameIdRef.current;
        if (doneGameId && analysis) {
          saveCachedAnalysis(doneGameId, analysis);
        }
        if (
          !doneGameId ||
          !activeReviewGameIdRef.current ||
          doneGameId === activeReviewGameIdRef.current
        ) {
          setNativeAnalysis(analysis);
          setNativeAnalyzing(false);
          setNativeAnalysisError(null);
        }
      } else if (msg?.type === 'NATIVE_BACKEND_ANALYSIS_ERROR') {
        const errGameId =
          typeof msg.gameId === 'string' && msg.gameId
            ? msg.gameId
            : activeReviewGameIdRef.current;
        if (
          !errGameId ||
          !activeReviewGameIdRef.current ||
          errGameId === activeReviewGameIdRef.current
        ) {
          setNativeAnalyzing(false);
          setNativeAnalysisError(
            typeof msg.error === 'string'
              ? msg.error
              : 'Could not analyze game.'
          );
        }
      } else if (msg?.type === 'GOOGLE_SIGN_OUT') {
        await signOutCloud();
        setInitialSession(null);
        setUiState((prev) => ({ ...prev, authenticated: false, userLabel: '' }));
      }
    },
    [deliverNativeSession]
  );

  const handleRequestNativeEval = useCallback(
    (fen: string, depth = 15) => {
      callBridge(
        `window.__chessHubBridge.evalNativeFen(${JSON.stringify(fen)}, ${depth});`
      );
    },
    [callBridge]
  );

  const handleStopNativeEval = useCallback(() => {
    callBridge('window.__chessHubBridge.stopNativeEval();');
  }, [callBridge]);

  const handleRequestBackendAnalysis = useCallback(
    async (game: NativeAnalyzerGame, force = false) => {
      if (!force) {
        const cached = await getCachedAnalysis(game.id);
        if (cached) {
          if (activeReviewGameIdRef.current === game.id) {
            setNativeAnalysis(cached);
            setNativeAnalyzing(false);
            setNativeAnalysisError(null);
          }
          return;
        }
      } else {
        await clearCachedAnalysis(game.id);
        if (activeReviewGameIdRef.current === game.id) {
          setNativeAnalysis(null);
        }
      }
      if (activeReviewGameIdRef.current !== game.id) return;
      setNativeAnalyzing(true);
      setNativeAnalysisError(null);
      const payload = {
        gameId: game.id,
        pgn: game.pgn,
        white: game.white,
        black: game.black,
        whiteElo: game.whiteElo ? Number(game.whiteElo) : undefined,
        blackElo: game.blackElo ? Number(game.blackElo) : undefined,
        userColor: game.flipped ? 'black' : 'white',
        result: game.result,
        timeClass: game.timeClass,
        openingName: game.openingName,
        force,
      };
      callBridge(
        `window.__chessHubBridge.analyzeGameOnBackend(${JSON.stringify(payload)});`
      );
    },
    [callBridge]
  );

  const handleCloseNativeAnalyzer = useCallback(() => {
    activeReviewGameIdRef.current = null;
    callBridge('window.__chessHubBridge.stopNativeEval();');
    setNativeAnalyzerGame(null);
    setNativeEvalData(null);
    setNativeAnalysis(null);
    setNativeAnalyzing(false);
    setNativeAnalysisError(null);
  }, [callBridge]);

  const handleShouldStartLoad = useCallback((req: WebViewNavigation) => {
    const url = req.url || '';
    if (
      url.startsWith(APP_ORIGIN) ||
      url.startsWith('about:') ||
      url.startsWith('blob:') ||
      url.startsWith('data:')
    ) {
      return true;
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      Linking.openURL(url).catch(() => {});
      return false;
    }
    return true;
  }, []);

  const handleRetry = () => {
    setLoadError(null);
    setLoading(true);
    setWebViewKey((k) => k + 1);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <StatusBar style="light" />

      {/* Native Top Bar (visible once signed in) */}
      {hydrated && !loadError && uiState.authenticated && (
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <Image
              source={require('./assets/logo.png')}
              style={styles.topLogo}
            />
            <View>
              <Text style={styles.brandTitle}>Chess Stats Hub</Text>
              {Boolean(uiState.userLabel) && (
                <Text style={styles.brandSub} numberOfLines={1}>
                  {uiState.userLabel}
                </Text>
              )}
            </View>
          </View>

          <View style={styles.topActions}>
            <Pressable
              onPress={() =>
                callBridge("window.__chessHubBridge.switchTab('coach');")
              }
              style={[
                styles.iconBtn,
                uiState.activeTab === 'coach' && styles.iconBtnActive,
              ]}
              accessibilityLabel="Coach Insights"
            >
              <Ionicons
                name="sparkles"
                size={16}
                color={uiState.activeTab === 'coach' ? '#10B981' : '#CBD5E1'}
              />
            </Pressable>

            <Pressable
              onPress={() => callBridge('window.__chessHubBridge.toggleZen();')}
              style={[
                styles.iconBtn,
                uiState.zenMode && styles.iconBtnActive,
              ]}
              accessibilityLabel="Toggle Zen Mode"
            >
              <Ionicons
                name={uiState.zenMode ? 'eye-off' : 'eye-outline'}
                size={17}
                color={uiState.zenMode ? '#10B981' : '#CBD5E1'}
              />
            </Pressable>

            <Pressable
              onPress={() =>
                callBridge('window.__chessHubBridge.openAddAccount();')
              }
              style={styles.iconBtn}
              accessibilityLabel="Add Chess Account"
            >
              <Ionicons name="person-add-outline" size={17} color="#CBD5E1" />
            </Pressable>

            <Pressable
              onPress={() => callBridge('window.__chessHubBridge.syncLive();')}
              disabled={uiState.syncing}
              style={[styles.syncBtn, uiState.syncing && { opacity: 0.7 }]}
            >
              {uiState.syncing ? (
                <ActivityIndicator size="small" color="#06120D" />
              ) : (
                <Ionicons name="refresh" size={15} color="#06120D" />
              )}
              <Text style={styles.syncBtnText}>
                {uiState.syncing ? 'Syncing' : 'Sync'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setMenuOpen(true)}
              style={styles.iconBtn}
              accessibilityLabel="More Options"
            >
              <Ionicons name="ellipsis-vertical" size={17} color="#CBD5E1" />
            </Pressable>
          </View>
        </View>
      )}

      {/* Main WebView / Loading / Offline Surface */}
      {!hydrated ? (
        <View style={styles.center}>
          <Image source={require('./assets/logo.png')} style={styles.logo} />
          <ActivityIndicator
            size="large"
            color="#10B981"
            style={{ marginTop: 18 }}
          />
        </View>
      ) : loadError ? (
        <View style={styles.center}>
          <Image source={require('./assets/logo.png')} style={styles.logo} />
          <Text style={styles.errTitle}>Unable to Connect</Text>
          <Text style={styles.errSub}>{loadError}</Text>
          <Pressable style={styles.retryBtn} onPress={handleRetry}>
            <Ionicons name="refresh" size={16} color="#06120D" />
            <Text style={styles.retryBtnText}>Try Again</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.webWrap}>
          <WebView<{}>
            key={webViewKey}
            ref={webViewRef}
            source={{ uri: APP_URL }}
            style={styles.webview}
            injectedJavaScriptBeforeContentLoaded={preloadScript}
            onMessage={(e) => void handleMessage(e)}
            onShouldStartLoadWithRequest={handleShouldStartLoad}
            onNavigationStateChange={(nav) => setCanGoBack(nav.canGoBack)}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => setLoading(false)}
            onError={(e) => {
              setLoading(false);
              setLoadError(
                e.nativeEvent.description ||
                  'Please check your internet connection and try again.'
              );
            }}
            javaScriptEnabled
            domStorageEnabled
            allowFileAccess
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            pullToRefreshEnabled
            allowsBackForwardNavigationGestures
            setSupportMultipleWindows={false}
          />
          {loading && (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <Image source={require('./assets/logo.png')} style={styles.logo} />
              <ActivityIndicator
                size="small"
                color="#10B981"
                style={{ marginTop: 14 }}
              />
            </View>
          )}
        </View>
      )}

      {/* Native Bottom Tab Bar (visible once signed in) */}
      {hydrated && !loadError && uiState.authenticated && (
        <View style={styles.tabBar}>
          {TABS.map((t) => {
            const active = uiState.activeTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => {
                  setUiState((prev) => ({ ...prev, activeTab: t.key }));
                  callBridge(
                    `window.__chessHubBridge.switchTab(${JSON.stringify(t.key)});`
                  );
                }}
                style={styles.tabItem}
              >
                <Ionicons
                  name={t.icon}
                  size={20}
                  color={active ? '#10B981' : '#8B9BB2'}
                />
                <Text
                  style={[styles.tabLabel, active && styles.tabLabelActive]}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Native Options & Updates Sheet */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setMenuOpen(false)}
        >
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Settings &amp; Sync</Text>
              <Pressable onPress={() => setMenuOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#8B9BB2" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.accountsHeaderRow}>
                <Text style={styles.sectionLbl}>Connected Accounts</Text>
                <Pressable
                  onPress={() => {
                    setMenuOpen(false);
                    callBridge('window.__chessHubBridge.openAddAccount();');
                  }}
                  style={styles.addAccMiniBtn}
                >
                  <Ionicons name="add" size={14} color="#10B981" />
                  <Text style={styles.addAccMiniText}>Add</Text>
                </Pressable>
              </View>

              {uiState.accounts.length === 0 ? (
                <Text style={styles.noAccText}>
                  No accounts linked yet. Tap Add to connect Chess.com or Lichess.
                </Text>
              ) : (
                <View style={styles.accountsList}>
                  {uiState.accounts.map((acc) => (
                    <View key={acc.id} style={styles.accountRow}>
                      <Pressable
                        style={styles.accountInfo}
                        onPress={() =>
                          callBridge(
                            `window.__chessHubBridge.toggleAccount(${JSON.stringify(acc.id)});`
                          )
                        }
                      >
                        <Ionicons
                          name={acc.enabled ? 'checkbox' : 'square-outline'}
                          size={18}
                          color={acc.enabled ? '#10B981' : '#64748B'}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.accountName} numberOfLines={1}>
                            {acc.username}
                          </Text>
                          <Text style={styles.accountMeta}>
                            {acc.platform === 'chesscom' ? 'Chess.com' : 'Lichess'} ·{' '}
                            {acc.gamesCount} game{acc.gamesCount === 1 ? '' : 's'}
                          </Text>
                        </View>
                      </Pressable>
                      <Pressable
                        hitSlop={8}
                        onPress={() =>
                          Alert.alert(
                            'Remove Account?',
                            `Remove ${acc.username} (${acc.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})?`,
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Remove',
                                style: 'destructive',
                                onPress: () =>
                                  callBridge(
                                    `window.__chessHubBridge.removeAccount(${JSON.stringify(acc.id)});`
                                  ),
                              },
                            ]
                          )
                        }
                        style={styles.removeAccBtn}
                      >
                        <Ionicons name="trash-outline" size={15} color="#FB7185" />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              <Text style={styles.sectionLbl}>History Fetch Window</Text>
              <View style={styles.pillRow}>
                {MONTH_OPTIONS.map((opt) => {
                  const active = uiState.monthsToFetch === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => {
                        setUiState((prev) => ({
                          ...prev,
                          monthsToFetch: opt.value,
                        }));
                        callBridge(
                          `window.__chessHubBridge.setMonths(${opt.value});`
                        );
                      }}
                      style={[styles.pill, active && styles.pillActive]}
                    >
                      <Text
                        style={[
                          styles.pillText,
                          active && styles.pillTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.sheetActions}>
                <Pressable
                  style={styles.sheetBtn}
                  onPress={() => {
                    setMenuOpen(false);
                    callBridge('window.__chessHubBridge.fullResync();');
                  }}
                >
                  <Ionicons name="reload" size={16} color="#CBD5E1" />
                  <Text style={styles.sheetBtnText}>Full Resync</Text>
                </Pressable>

                <Pressable
                  style={[styles.sheetBtn, styles.signOutBtn]}
                  onPress={() => {
                    setMenuOpen(false);
                    callBridge('window.__chessHubBridge.signOut();');
                  }}
                >
                  <Ionicons name="log-out-outline" size={16} color="#FB7185" />
                  <Text style={[styles.sheetBtnText, { color: '#FB7185' }]}>
                    Sign Out
                  </Text>
                </Pressable>
              </View>

              <View style={{ marginTop: 14 }}>
                <AppUpdateCard accentColor="#10B981" />
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Full-Screen Native Dismissible Game Analyzer Page */}
      <NativeAnalyzerScreen
        game={nativeAnalyzerGame}
        evalData={nativeEvalData}
        analysis={nativeAnalysis}
        analyzing={nativeAnalyzing}
        analysisError={nativeAnalysisError}
        onRequestEval={handleRequestNativeEval}
        onStopEval={handleStopNativeEval}
        onRequestAnalysis={handleRequestBackendAnalysis}
        onClose={handleCloseNativeAnalyzer}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ChessStatsHubShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#0B0F14',
    borderBottomWidth: 1,
    borderBottomColor: '#1B2636',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
    marginRight: 8,
  },
  topLogo: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  brandTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  brandSub: {
    color: '#8B9BB2',
    fontSize: 11,
    maxWidth: 150,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#243144',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    borderColor: '#10B981',
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#10B981',
    paddingHorizontal: 10,
    height: 34,
    borderRadius: 9,
  },
  syncBtnText: {
    color: '#06120D',
    fontSize: 12,
    fontWeight: '800',
  },
  webWrap: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  webview: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#0B0F14',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  errTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 16,
  },
  errSub: {
    color: '#8B9BB2',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 20,
    maxWidth: 300,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#10B981',
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 11,
  },
  retryBtnText: {
    color: '#06120D',
    fontSize: 14,
    fontWeight: '700',
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#1B2636',
    backgroundColor: '#111822',
    paddingTop: 7,
    paddingBottom: 5,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    color: '#8B9BB2',
    fontSize: 10,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: '#10B981',
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 7, 12, 0.78)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#111822',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderColor: '#243144',
    padding: 18,
    maxHeight: '82%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
  },
  sectionLbl: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginBottom: 14,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: '#161F2C',
    borderWidth: 1,
    borderColor: '#243144',
  },
  pillActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: '#10B981',
  },
  pillText: {
    color: '#8B9BB2',
    fontSize: 12,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#10B981',
    fontWeight: '700',
  },
  sheetActions: {
    flexDirection: 'row',
    gap: 10,
  },
  sheetBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#161F2C',
    borderWidth: 1,
    borderColor: '#243144',
    paddingVertical: 11,
    borderRadius: 11,
  },
  signOutBtn: {
    borderColor: 'rgba(251, 113, 133, 0.35)',
  },
  sheetBtnText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
  },
  accountsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  addAccMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  addAccMiniText: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '700',
  },
  noAccText: {
    color: '#8B9BB2',
    fontSize: 12,
    marginBottom: 14,
  },
  accountsList: {
    gap: 8,
    marginBottom: 14,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#161F2C',
    borderWidth: 1,
    borderColor: '#243144',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 8,
  },
  accountInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  accountName: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  accountMeta: {
    color: '#8B9BB2',
    fontSize: 11,
    marginTop: 1,
  },
  removeAccBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(251, 113, 133, 0.12)',
  },
});
