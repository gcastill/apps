import { Ionicons } from '@expo/vector-icons';
import {
  AuthGateScreen,
  setAnalyticsUser,
  trackEvent,
  useCloudSync,
} from '@running/workout-core';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { AboutModal } from './src/components/AboutModal';
import { UnlockModal } from './src/components/UnlockModal';
import { ALL_WORKOUTS, type WorkoutDay } from './src/data/c25kPlan';
import { ActiveWorkoutScreen } from './src/screens/ActiveWorkoutScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import {
  OpenActivityModal,
  type OpenActivityKind,
} from './src/screens/OpenActivityModal';
import { PlanScreen } from './src/screens/PlanScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { WorkoutPreviewModal } from './src/screens/WorkoutPreviewModal';
import { configureCoachAudio } from './src/services/coachAudio';
import {
  grantLocalUnlock,
  initPurchases,
  isWeekAccessible,
  loadEntitlementState,
  setPreviewFreeTier,
  type EntitlementState,
} from './src/services/entitlements';
import {
  DEFAULT_SETTINGS,
  loadCompletedWorkouts,
  loadSettings,
  saveCompletedWorkouts,
  saveSettings,
  type CompletedWorkoutsMap,
  type UserSettings,
} from './src/storage/progressStorage';
import { COLORS } from './src/theme';

type TabKey = 'today' | 'plan' | 'history' | 'settings';

export interface C25kCloudBackup {
  completedMap: CompletedWorkoutsMap;
  settings: UserSettings;
}

function MainApp() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [completedMap, setCompletedMap] = useState<CompletedWorkoutsMap>({});
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [localReady, setLocalReady] = useState(false);
  const [previewWorkout, setPreviewWorkout] = useState<WorkoutDay | null>(null);
  const [activeWorkout, setActiveWorkout] = useState<WorkoutDay | null>(null);
  const [openActivityKind, setOpenActivityKind] =
    useState<OpenActivityKind | null>(null);
  const [entitlement, setEntitlement] = useState<EntitlementState>({
    isUnlocked: false,
    previewFreeTier: false,
  });
  const [unlockModalWeek, setUnlockModalWeek] = useState<number | null>(null);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);

  useEffect(() => {
    void loadEntitlementState().then(setEntitlement);
  }, []);

  useEffect(() => {
    configureCoachAudio();
    Promise.all([loadCompletedWorkouts(), loadSettings()]).then(
      ([loadedCompleted, loadedSettings]) => {
        setCompletedMap(loadedCompleted);
        setSettings(loadedSettings);
        setLocalReady(true);
      }
    );
  }, []);

  const cloudSync = useCloudSync<C25kCloudBackup>({
    appId: 'c25k',
    localReady,
    getSnapshot: () => ({ completedMap, settings }),
    hasLocalData: () => Object.keys(completedMap).length > 0,
    onRestore: async (payload) => {
      if (payload.completedMap && typeof payload.completedMap === 'object') {
        setCompletedMap(payload.completedMap);
        await saveCompletedWorkouts(payload.completedMap);
      }
      if (payload.settings && typeof payload.settings === 'object') {
        const merged = { ...DEFAULT_SETTINGS, ...payload.settings };
        setSettings(merged);
        await saveSettings(merged);
      }
    },
  });

  const nextWorkout = useMemo(() => {
    const firstIncomplete = ALL_WORKOUTS.find((w) => !completedMap[w.id]);
    return firstIncomplete ?? ALL_WORKOUTS[ALL_WORKOUTS.length - 1];
  }, [completedMap]);

  const completedCount = useMemo(
    () => ALL_WORKOUTS.filter((w) => Boolean(completedMap[w.id])).length,
    [completedMap]
  );

  const handleUpdateSettings = useCallback((partial: Partial<UserSettings>) => {
    setSettings((prev) => {
      const updated = { ...prev, ...partial };
      saveSettings(updated);
      return updated;
    });
  }, []);

  const handleMarkWorkoutCompleted = useCallback(
    (workout: WorkoutDay) => {
      const now = new Date().toISOString();
      // Open Walks / Free Runs add to unified streak & history without advancing the 9-week plan
      if (workout.id.startsWith('open-')) {
        void cloudSync.recordWorkout({
          id: `${workout.id}-${Date.now()}`,
          workoutKey: workout.id,
          workoutTitle: workout.title,
          completedAt: now,
          durationSec: workout.totalDurationSec,
          runningSec: workout.runDurationSec > 0 ? workout.runDurationSec : null,
        });
        return;
      }

      setCompletedMap((prev) => {
        const existing = prev[workout.id];
        const updated: CompletedWorkoutsMap = {
          ...prev,
          [workout.id]: {
            completedAt: now,
            timesCompleted: (existing?.timesCompleted ?? 0) + 1,
          },
        };
        saveCompletedWorkouts(updated);
        cloudSync.recordWorkout(
          {
            id: `${workout.id}-${Date.now()}`,
            workoutKey: workout.id,
            workoutTitle: `W${workout.week}D${workout.day} · ${workout.title}`,
            completedAt: now,
            durationSec: workout.totalDurationSec,
            runningSec: workout.runDurationSec,
          },
          { completedMap: updated, settings }
        );
        return updated;
      });
    },
    [cloudSync, settings]
  );

  const handleToggleComplete = useCallback(
    (workoutId: string) => {
      const now = new Date().toISOString();
      const workout = ALL_WORKOUTS.find((w) => w.id === workoutId);
      setCompletedMap((prev) => {
        const updated = { ...prev };
        const wasCompleted = Boolean(updated[workoutId]);
        if (wasCompleted) {
          delete updated[workoutId];
        } else {
          updated[workoutId] = {
            completedAt: now,
            timesCompleted: 1,
          };
        }
        saveCompletedWorkouts(updated);
        if (!wasCompleted && workout) {
          cloudSync.recordWorkout(
            {
              id: `${workout.id}-${Date.now()}`,
              workoutKey: workout.id,
              workoutTitle: `W${workout.week}D${workout.day} · ${workout.title}`,
              completedAt: now,
              durationSec: workout.totalDurationSec,
              runningSec: workout.runDurationSec,
            },
            { completedMap: updated, settings }
          );
        } else {
          cloudSync.backupNow({ completedMap: updated, settings });
        }
        return updated;
      });
    },
    [cloudSync, settings]
  );

  const handleResetProgress = useCallback(() => {
    setCompletedMap({});
    saveCompletedWorkouts({});
    cloudSync.backupNow({ completedMap: {}, settings });
  }, [cloudSync, settings]);

  useEffect(() => {
    const uid = cloudSync.session?.user?.userId ?? null;
    setAnalyticsUser(uid);
    void initPurchases(uid).then((liveUnlocked) => {
      if (liveUnlocked !== null) {
        setEntitlement((prev) => ({ ...prev, isUnlocked: liveUnlocked }));
      }
    });
  }, [cloudSync.session?.user?.userId]);

  const handleStartWorkout = useCallback(
    (workout: WorkoutDay) => {
      if (!isWeekAccessible(workout.week, entitlement)) {
        trackEvent('paywall_viewed', { source: 'start_workout', week: workout.week });
        setUnlockModalWeek(workout.week);
        setUnlockModalOpen(true);
        return;
      }
      trackEvent('workout_started', {
        app: 'c25k',
        workout_id: workout.id,
        week: workout.week,
        day: workout.day,
      });
      setPreviewWorkout(null);
      setActiveWorkout(workout);
    },
    [entitlement]
  );

  const handleSelectWorkout = useCallback(
    (workout: WorkoutDay) => {
      if (!isWeekAccessible(workout.week, entitlement)) {
        trackEvent('paywall_viewed', { source: 'plan_tab', week: workout.week });
        setUnlockModalWeek(workout.week);
        setUnlockModalOpen(true);
        return;
      }
      setPreviewWorkout(workout);
    },
    [entitlement]
  );

  const handleTogglePreviewFreeTier = useCallback((enabled: boolean) => {
    setEntitlement((prev) => ({ ...prev, previewFreeTier: enabled }));
    void setPreviewFreeTier(enabled);
  }, []);

  const handleFinishOpenActivity = useCallback(
    (kind: OpenActivityKind, elapsedSec: number) => {
      setOpenActivityKind(null);
      const now = new Date().toISOString();
      const durationSec = Math.max(60, Math.round(elapsedSec));
      const mins = Math.max(1, Math.round(durationSec / 60));
      const isRun = kind === 'run';
      void cloudSync.recordWorkout({
        id: `open-${kind}-${Date.now()}`,
        workoutKey: `open-${kind}`,
        workoutTitle: isRun
          ? `Free Run (${mins}m)`
          : `Recovery Walk (${mins}m)`,
        completedAt: now,
        durationSec,
        runningSec: isRun ? durationSec : null,
      });
    },
    [cloudSync]
  );

  const handleQuickLogOpenActivity = useCallback(
    async (kind: 'walk' | 'run', minutes: number) => {
      const now = new Date().toISOString();
      const durationSec = Math.max(60, Math.round(minutes * 60));
      const isRun = kind === 'run';
      await cloudSync.recordWorkout({
        id: `open-${kind}-${Date.now()}`,
        workoutKey: `open-${kind}`,
        workoutTitle: isRun
          ? `Free Run (${minutes}m)`
          : `Recovery Walk (${minutes}m)`,
        completedAt: now,
        durationSec,
        runningSec: isRun ? durationSec : null,
      });
    },
    [cloudSync]
  );

  if (!cloudSync.authChecked || !cloudSync.session) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <StatusBar style="light" />
        <AuthGateScreen
          appName="Couch to 5K"
          subtitle="9-Week Guided Running Coach"
          iconName="walk"
          accentColor={COLORS.accent}
          checking={!cloudSync.authChecked}
          signingIn={cloudSync.status === 'syncing'}
          errorMessage={cloudSync.errorMessage}
          onSignIn={() => void cloudSync.signIn()}
        />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="light" />

      <View style={styles.screenArea}>
        {activeTab === 'today' ? (
          <HomeScreen
            nextWorkout={nextWorkout}
            completedMap={completedMap}
            settings={settings}
            currentStreak={cloudSync.streak?.currentStreakDays ?? 0}
            onStartWorkout={handleStartWorkout}
            onStartOpenActivity={setOpenActivityKind}
            onQuickLogOpenActivity={handleQuickLogOpenActivity}
            onPreviewWorkout={setPreviewWorkout}
            onUpdateSettings={handleUpdateSettings}
            onOpenPlan={() => setActiveTab('plan')}
          />
        ) : activeTab === 'plan' ? (
          <PlanScreen
            nextWorkoutId={nextWorkout.id}
            completedMap={completedMap}
            isWeekUnlocked={(week) => isWeekAccessible(week, entitlement)}
            onRequestUnlock={(week) => {
              setUnlockModalWeek(week);
              setUnlockModalOpen(true);
            }}
            onSelectWorkout={handleSelectWorkout}
            onToggleComplete={handleToggleComplete}
          />
        ) : activeTab === 'history' ? (
          <HistoryScreen
            completedMap={completedMap}
            unifiedStreak={cloudSync.streak}
            onSelectWorkout={setPreviewWorkout}
            onRemoveCompletedWorkout={(workoutId) => {
              setCompletedMap((prev) => {
                if (!prev[workoutId]) return prev;
                const updated = { ...prev };
                delete updated[workoutId];
                saveCompletedWorkouts(updated);
                void cloudSync.backupNow({ completedMap: updated, settings });
                return updated;
              });
            }}
          />
        ) : (
          <SettingsScreen
            settings={settings}
            completedCount={completedCount}
            cloudSync={cloudSync}
            entitlement={entitlement}
            onTogglePreviewFreeTier={handleTogglePreviewFreeTier}
            onOpenUnlock={() => {
              setUnlockModalWeek(null);
              setUnlockModalOpen(true);
            }}
            onOpenAbout={() => setAboutModalOpen(true)}
            onUpdateSettings={handleUpdateSettings}
            onResetProgress={handleResetProgress}
          />
        )}
      </View>

      {/* Bottom Tab Bar */}
      <View
        style={[
          styles.tabBar,
          { paddingBottom: Math.max(10, insets.bottom) },
        ]}
      >
        <Pressable
          style={styles.tabItem}
          onPress={() => setActiveTab('today')}
        >
          <Ionicons
            name={activeTab === 'today' ? 'flash' : 'flash-outline'}
            size={22}
            color={activeTab === 'today' ? COLORS.accent : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              activeTab === 'today' && styles.tabLabelActive,
            ]}
          >
            Today
          </Text>
        </Pressable>

        <Pressable
          style={styles.tabItem}
          onPress={() => setActiveTab('plan')}
        >
          <Ionicons
            name={activeTab === 'plan' ? 'calendar' : 'calendar-outline'}
            size={22}
            color={activeTab === 'plan' ? COLORS.accent : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              activeTab === 'plan' && styles.tabLabelActive,
            ]}
          >
            Plan
          </Text>
        </Pressable>

        <Pressable
          style={styles.tabItem}
          onPress={() => setActiveTab('history')}
        >
          <Ionicons
            name={activeTab === 'history' ? 'stats-chart' : 'stats-chart-outline'}
            size={22}
            color={activeTab === 'history' ? COLORS.accent : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              activeTab === 'history' && styles.tabLabelActive,
            ]}
          >
            History
          </Text>
        </Pressable>

        <Pressable
          style={styles.tabItem}
          onPress={() => setActiveTab('settings')}
        >
          <Ionicons
            name={activeTab === 'settings' ? 'settings' : 'settings-outline'}
            size={22}
            color={activeTab === 'settings' ? COLORS.accent : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              activeTab === 'settings' && styles.tabLabelActive,
            ]}
          >
            Coach
          </Text>
        </Pressable>
      </View>

      <WorkoutPreviewModal
        workout={previewWorkout}
        isCompleted={previewWorkout ? Boolean(completedMap[previewWorkout.id]) : false}
        onClose={() => setPreviewWorkout(null)}
        onStart={handleStartWorkout}
        onToggleComplete={handleToggleComplete}
      />

      <ActiveWorkoutScreen
        workout={activeWorkout}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onWorkoutComplete={handleMarkWorkoutCompleted}
        onClose={() => setActiveWorkout(null)}
      />

      <OpenActivityModal
        kind={openActivityKind}
        keepAwakeEnabled={settings.keepAwakeEnabled}
        onFinishAndSave={handleFinishOpenActivity}
        onClose={() => setOpenActivityKind(null)}
      />

      <UnlockModal
        visible={unlockModalOpen}
        lockedWeek={unlockModalWeek}
        onClose={() => setUnlockModalOpen(false)}
        onOpenAbout={() => setAboutModalOpen(true)}
        onUnlocked={() => {
          setEntitlement({ isUnlocked: true, previewFreeTier: false });
          void grantLocalUnlock();
        }}
      />

      <AboutModal
        visible={aboutModalOpen}
        onClose={() => setAboutModalOpen(false)}
      />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  screenArea: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  tabLabelActive: {
    color: COLORS.accent,
  },
});
