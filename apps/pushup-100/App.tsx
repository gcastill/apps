import { Ionicons } from '@expo/vector-icons';
import { AuthGateScreen, useCloudSync } from '@running/workout-core';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  getDateKey,
  PUSHUP_TRACKS,
  type FitnessLevel,
  type PushupWorkoutDay,
} from './src/data/pushupPlan';
import { ActiveSessionScreen } from './src/screens/ActiveSessionScreen';
import { CoachScreen } from './src/screens/CoachScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { ProgramScreen } from './src/screens/ProgramScreen';
import { TodayScreen } from './src/screens/TodayScreen';
import { configureCoachAudio } from './src/services/pushupAudio';
import {
  computeStreaks,
  DEFAULT_PUSHUP_PROFILE,
  DEFAULT_PUSHUP_SETTINGS,
  loadCompletedPlanDays,
  loadDailyLogs,
  loadPushupProfile,
  loadPushupSettings,
  saveCompletedPlanDays,
  saveDailyLogs,
  savePushupProfile,
  savePushupSettings,
  type CompletedPlanDaysMap,
  type DailyLogsMap,
  type PushupCoachSettings,
  type PushupProfile,
  type PushupSetEntry,
} from './src/storage/pushupStorage';
import { COLORS } from './src/theme';

type TabKey = 'today' | 'plan' | 'history' | 'coach';

export interface PushupCloudBackup {
  profile: PushupProfile;
  settings: PushupCoachSettings;
  logs: DailyLogsMap;
  completedDays: CompletedPlanDaysMap;
}

function MainApp() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [profile, setProfile] = useState<PushupProfile>(DEFAULT_PUSHUP_PROFILE);
  const [settings, setSettings] = useState<PushupCoachSettings>(
    DEFAULT_PUSHUP_SETTINGS
  );
  const [logs, setLogs] = useState<DailyLogsMap>({});
  const [completedDays, setCompletedDays] = useState<CompletedPlanDaysMap>({});
  const [localReady, setLocalReady] = useState(false);
  const [activeWorkout, setActiveWorkout] = useState<PushupWorkoutDay | null>(
    null
  );

  useEffect(() => {
    configureCoachAudio();
    Promise.all([
      loadPushupProfile(),
      loadPushupSettings(),
      loadDailyLogs(),
      loadCompletedPlanDays(),
    ]).then(([p, s, l, c]) => {
      setProfile(p);
      setSettings(s);
      setLogs(l);
      setCompletedDays(c);
      setLocalReady(true);
    });
  }, []);

  const cloudSync = useCloudSync<PushupCloudBackup>({
    appId: 'pushup-100',
    localReady,
    getSnapshot: () => ({ profile, settings, logs, completedDays }),
    hasLocalData: () =>
      Object.keys(logs).length > 0 || Object.keys(completedDays).length > 0,
    onRestore: async (payload) => {
      if (payload.profile && typeof payload.profile === 'object') {
        const mergedProfile = { ...DEFAULT_PUSHUP_PROFILE, ...payload.profile };
        setProfile(mergedProfile);
        await savePushupProfile(mergedProfile);
      }
      if (payload.settings && typeof payload.settings === 'object') {
        const mergedSettings = {
          ...DEFAULT_PUSHUP_SETTINGS,
          ...payload.settings,
        };
        setSettings(mergedSettings);
        await savePushupSettings(mergedSettings);
      }
      if (payload.logs && typeof payload.logs === 'object') {
        setLogs(payload.logs);
        await saveDailyLogs(payload.logs);
      }
      if (payload.completedDays && typeof payload.completedDays === 'object') {
        setCompletedDays(payload.completedDays);
        await saveCompletedPlanDays(payload.completedDays);
      }
    },
  });

  const track = PUSHUP_TRACKS[profile.level];
  const allDays = useMemo(() => track.weeks.flatMap((w) => w.days), [track]);

  const nextWorkout = useMemo(() => {
    const firstIncomplete = allDays.find((d) => !completedDays[d.id]);
    return firstIncomplete ?? allDays[allDays.length - 1];
  }, [allDays, completedDays]);

  const planRecommendedGoal = useMemo(() => {
    const wk = track.weeks.find((w) => w.week === nextWorkout.week);
    return wk?.dailyGoal ?? 100;
  }, [nextWorkout.week, track.weeks]);

  const dailyGoal = profile.customDailyGoal ?? planRecommendedGoal;
  const todayKey = getDateKey();
  const todayLog = logs[todayKey];

  const { currentStreak: localStreak } = useMemo(() => computeStreaks(logs), [logs]);
  const currentStreak = cloudSync.streak?.currentStreakDays ?? localStreak;

  const handleUpdateProfile = useCallback((partial: Partial<PushupProfile>) => {
    setProfile((prev) => {
      const updated = { ...prev, ...partial };
      savePushupProfile(updated);
      return updated;
    });
  }, []);

  const handleUpdateSettings = useCallback(
    (partial: Partial<PushupCoachSettings>) => {
      setSettings((prev) => {
        const updated = { ...prev, ...partial };
        savePushupSettings(updated);
        return updated;
      });
    },
    []
  );

  const appendEntriesToday = useCallback(
    (
      newEntries: PushupSetEntry[],
      nextCompletedDays?: CompletedPlanDaysMap,
      sessionTitle?: string,
      durationSec = 0
    ) => {
      const key = getDateKey();
      const totalReps = newEntries.reduce((sum, e) => sum + e.reps, 0);
      const now = newEntries[0]?.loggedAt ?? new Date().toISOString();
      const cleanedTitle =
        sessionTitle ??
        newEntries[0]?.workoutTitle?.replace(/\s*·\s*Set\s+\d+$/i, '') ??
        `${totalReps} Pushups`;
      setLogs((prev) => {
        const existing = prev[key];
        const updated: DailyLogsMap = {
          ...prev,
          [key]: {
            dateKey: key,
            goalAtTime: dailyGoal,
            entries: [...(existing?.entries ?? []), ...newEntries],
          },
        };
        saveDailyLogs(updated);
        cloudSync.recordWorkout(
          {
            id: `pushups-${key}-${Date.now()}`,
            workoutKey: cleanedTitle,
            workoutTitle: cleanedTitle,
            completedAt: now,
            localDate: key,
            durationSec,
            reps: totalReps,
          },
          {
            profile,
            settings,
            logs: updated,
            completedDays: nextCompletedDays ?? completedDays,
          }
        );
        return updated;
      });
    },
    [cloudSync, completedDays, dailyGoal, profile, settings]
  );

  const handleQuickLogReps = useCallback(
    (reps: number) => {
      appendEntriesToday([
        {
          id: `set-${Date.now()}`,
          reps,
          loggedAt: new Date().toISOString(),
          variation: profile.variation,
          source: 'quick',
        },
      ]);
    },
    [appendEntriesToday, profile.variation]
  );

  const handleDeleteDayEntry = useCallback(
    (dateKey: string, entryId: string) => {
      setLogs((prev) => {
        const existing = prev[dateKey];
        if (!existing) return prev;
        const remaining = existing.entries.filter((e) => e.id !== entryId);
        const updated: DailyLogsMap = { ...prev };
        if (remaining.length === 0) {
          delete updated[dateKey];
        } else {
          updated[dateKey] = { ...existing, entries: remaining };
        }
        saveDailyLogs(updated);
        void cloudSync.backupNow({
          profile,
          settings,
          logs: updated,
          completedDays,
        });
        return updated;
      });
    },
    [cloudSync, completedDays, profile, settings]
  );

  const handleEditDayEntry = useCallback(
    (dateKey: string, entryId: string, newReps: number) => {
      const cleanReps = Math.max(1, Math.min(500, Math.round(newReps)));
      setLogs((prev) => {
        const existing = prev[dateKey];
        if (!existing) return prev;
        const updated: DailyLogsMap = {
          ...prev,
          [dateKey]: {
            ...existing,
            entries: existing.entries.map((e) =>
              e.id === entryId ? { ...e, reps: cleanReps } : e
            ),
          },
        };
        saveDailyLogs(updated);
        void cloudSync.backupNow({
          profile,
          settings,
          logs: updated,
          completedDays,
        });
        return updated;
      });
    },
    [cloudSync, completedDays, profile, settings]
  );

  const handleDeleteDayLog = useCallback(
    (dateKey: string) => {
      setLogs((prev) => {
        if (!prev[dateKey]) return prev;
        const updated: DailyLogsMap = { ...prev };
        delete updated[dateKey];
        saveDailyLogs(updated);
        void cloudSync.backupNow({
          profile,
          settings,
          logs: updated,
          completedDays,
        });
        return updated;
      });
    },
    [cloudSync, completedDays, profile, settings]
  );

  const handleDeleteTodayEntry = useCallback(
    (entryId: string) => {
      handleDeleteDayEntry(getDateKey(), entryId);
    },
    [handleDeleteDayEntry]
  );

  const handleCompleteSession = useCallback(
    (workout: PushupWorkoutDay, completedSets: number[], durationSec = 0) => {
      const now = new Date().toISOString();
      const entries: PushupSetEntry[] = completedSets.map((reps, i) => ({
        id: `guided-${Date.now()}-${i}`,
        reps,
        loggedAt: now,
        variation: profile.variation,
        source: 'guided',
        workoutTitle: `${workout.title} · Set ${i + 1}`,
      }));

      let nextCompletedDays = completedDays;
      if (completedSets.length >= workout.sets.length) {
        nextCompletedDays = { ...completedDays, [workout.id]: now };
        setCompletedDays(nextCompletedDays);
        saveCompletedPlanDays(nextCompletedDays);
      }
      appendEntriesToday(entries, nextCompletedDays, workout.title, durationSec);
    },
    [appendEntriesToday, completedDays, profile.variation]
  );

  const handleToggleDayComplete = useCallback((dayId: string) => {
    setCompletedDays((prev) => {
      const updated = { ...prev };
      if (updated[dayId]) {
        delete updated[dayId];
      } else {
        updated[dayId] = new Date().toISOString();
      }
      saveCompletedPlanDays(updated);
      return updated;
    });
  }, []);

  const handleLogMaxTest = useCallback(
    (reps: number, recommended: FitnessLevel) => {
      handleUpdateProfile({
        level: recommended,
        maxRepTestBest: Math.max(reps, profile.maxRepTestBest ?? 0),
        variation: reps < 5 ? 'incline' : profile.variation,
      });
      if (reps > 0) {
        appendEntriesToday([
          {
            id: `test-${Date.now()}`,
            reps,
            loggedAt: new Date().toISOString(),
            variation: profile.variation,
            source: 'test',
            workoutTitle: 'Max-Rep Test',
          },
        ]);
      }
    },
    [appendEntriesToday, handleUpdateProfile, profile.maxRepTestBest, profile.variation]
  );

  const handleResetAll = useCallback(() => {
    setLogs({});
    setCompletedDays({});
    saveDailyLogs({});
    saveCompletedPlanDays({});
  }, []);

  if (!cloudSync.authChecked || !cloudSync.session) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <StatusBar style="light" />
        <AuthGateScreen
          appName="Pushup 100"
          subtitle="6-Week Progressive Strength Trainer"
          iconName="barbell"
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
          <TodayScreen
            profile={profile}
            settings={settings}
            dailyGoal={dailyGoal}
            todayLog={todayLog}
            nextWorkout={nextWorkout}
            currentStreak={currentStreak}
            onQuickLogReps={handleQuickLogReps}
            onDeleteEntry={handleDeleteTodayEntry}
            onStartGuidedSession={setActiveWorkout}
            onOpenProgram={() => setActiveTab('plan')}
          />
        ) : activeTab === 'plan' ? (
          <ProgramScreen
            profile={profile}
            nextWorkoutId={nextWorkout.id}
            completedDays={completedDays}
            onSelectLevel={(level) => handleUpdateProfile({ level })}
            onLogMaxTest={handleLogMaxTest}
            onStartWorkout={setActiveWorkout}
            onToggleDayComplete={handleToggleDayComplete}
          />
        ) : activeTab === 'history' ? (
          <HistoryScreen
            logs={logs}
            currentDailyGoal={dailyGoal}
            unifiedStreak={cloudSync.streak}
            onEditEntry={handleEditDayEntry}
            onDeleteEntry={handleDeleteDayEntry}
            onDeleteDay={handleDeleteDayLog}
          />
        ) : (
          <CoachScreen
            profile={profile}
            settings={settings}
            planRecommendedGoal={planRecommendedGoal}
            cloudSync={cloudSync}
            onUpdateProfile={handleUpdateProfile}
            onUpdateSettings={handleUpdateSettings}
            onResetAll={handleResetAll}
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
        {(
          [
            {
              key: 'today',
              label: 'Today',
              icon: 'barbell',
              iconOutline: 'barbell-outline',
            },
            {
              key: 'plan',
              label: 'Plan',
              icon: 'calendar',
              iconOutline: 'calendar-outline',
            },
            {
              key: 'history',
              label: 'History',
              icon: 'stats-chart',
              iconOutline: 'stats-chart-outline',
            },
            {
              key: 'coach',
              label: 'Coach',
              icon: 'settings',
              iconOutline: 'settings-outline',
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={styles.tabItem}
              onPress={() => setActiveTab(tab.key)}
            >
              <Ionicons
                name={active ? tab.icon : tab.iconOutline}
                size={22}
                color={active ? COLORS.accent : COLORS.textMuted}
              />
              <Text
                style={[styles.tabLabel, active && styles.tabLabelActive]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ActiveSessionScreen
        workout={activeWorkout}
        profile={profile}
        settings={settings}
        onCompleteSession={handleCompleteSession}
        onClose={() => setActiveWorkout(null)}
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
