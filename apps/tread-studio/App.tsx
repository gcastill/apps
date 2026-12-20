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
  applyWarmupPreference,
  type CompletedTreadSession,
  type PaceProfile,
  type TreadCoachSettings,
  type TreadWorkout,
} from './src/data/types';
import { ActiveTreadScreen } from './src/screens/ActiveTreadScreen';
import { BuilderScreen } from './src/screens/BuilderScreen';
import { CoachSettingsScreen } from './src/screens/CoachSettingsScreen';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { TodayScreen } from './src/screens/TodayScreen';
import { WorkoutPreviewModal } from './src/screens/WorkoutPreviewModal';
import { configureCoachAudio } from './src/services/treadAudio';
import {
  DEFAULT_PACE_PROFILE,
  DEFAULT_TREAD_SETTINGS,
  loadCustomWorkouts,
  loadPaceProfile,
  loadSessionHistory,
  loadTreadSettings,
  saveCustomWorkouts,
  savePaceProfile,
  saveSessionHistory,
  saveTreadSettings,
} from './src/storage/treadStorage';
import { COLORS } from './src/theme';

type TabKey = 'today' | 'library' | 'build' | 'coach';

export interface TreadCloudBackup {
  profile: PaceProfile;
  settings: TreadCoachSettings;
  customWorkouts: TreadWorkout[];
  history: CompletedTreadSession[];
}

function MainApp() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [profile, setProfile] = useState<PaceProfile>(DEFAULT_PACE_PROFILE);
  const [settings, setSettings] = useState<TreadCoachSettings>(
    DEFAULT_TREAD_SETTINGS
  );
  const [customWorkouts, setCustomWorkouts] = useState<TreadWorkout[]>([]);
  const [history, setHistory] = useState<CompletedTreadSession[]>([]);
  const [localReady, setLocalReady] = useState(false);
  const [previewWorkout, setPreviewWorkout] = useState<TreadWorkout | null>(
    null
  );
  const [activeWorkout, setActiveWorkout] = useState<TreadWorkout | null>(null);

  useEffect(() => {
    configureCoachAudio();
    Promise.all([
      loadPaceProfile(),
      loadTreadSettings(),
      loadCustomWorkouts(),
      loadSessionHistory(),
    ]).then(([loadedProfile, loadedSettings, loadedCustom, loadedHistory]) => {
      setProfile(loadedProfile);
      setSettings(loadedSettings);
      setCustomWorkouts(loadedCustom);
      setHistory(loadedHistory);
      setLocalReady(true);
    });
  }, []);

  const cloudSync = useCloudSync<TreadCloudBackup>({
    appId: 'tread-studio',
    localReady,
    getSnapshot: () => ({ profile, settings, customWorkouts, history }),
    hasLocalData: () => history.length > 0 || customWorkouts.length > 0,
    onRestore: async (payload) => {
      if (payload.profile && typeof payload.profile === 'object') {
        const mergedProfile = { ...DEFAULT_PACE_PROFILE, ...payload.profile };
        setProfile(mergedProfile);
        await savePaceProfile(mergedProfile);
      }
      if (payload.settings && typeof payload.settings === 'object') {
        const mergedSettings = {
          ...DEFAULT_TREAD_SETTINGS,
          ...payload.settings,
        };
        setSettings(mergedSettings);
        await saveTreadSettings(mergedSettings);
      }
      if (Array.isArray(payload.customWorkouts)) {
        setCustomWorkouts(payload.customWorkouts);
        await saveCustomWorkouts(payload.customWorkouts);
      }
      if (Array.isArray(payload.history)) {
        setHistory(payload.history);
        await saveSessionHistory(payload.history);
      }
    },
  });

  const handleUpdateProfile = useCallback((next: PaceProfile) => {
    setProfile(next);
    savePaceProfile(next);
  }, []);

  const handleUpdateSettings = useCallback(
    (partial: Partial<TreadCoachSettings>) => {
      setSettings((prev) => {
        const updated = { ...prev, ...partial };
        saveTreadSettings(updated);
        return updated;
      });
    },
    []
  );

  const handleSaveCustomWorkout = useCallback((workout: TreadWorkout) => {
    setCustomWorkouts((prev) => {
      const updated = [workout, ...prev];
      saveCustomWorkouts(updated);
      return updated;
    });
  }, []);

  const handleDeleteCustomWorkout = useCallback((id: string) => {
    setCustomWorkouts((prev) => {
      const updated = prev.filter((w) => w.id !== id);
      saveCustomWorkouts(updated);
      return updated;
    });
  }, []);

  const handleLogSession = useCallback(
    (session: CompletedTreadSession) => {
      setHistory((prev) => {
        const updated = [session, ...prev];
        saveSessionHistory(updated);
        cloudSync.recordWorkout(
          {
            id: session.id,
            workoutKey: session.workoutId,
            workoutTitle: session.workoutTitle,
            completedAt: session.completedAt,
            durationSec: session.durationSec,
            distanceMiles: session.distanceMiles ?? null,
            metadata: { focus: session.focus, runnerMode: session.runnerMode },
          },
          { profile, settings, customWorkouts, history: updated }
        );
        return updated;
      });
    },
    [cloudSync, customWorkouts, profile, settings]
  );

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    saveSessionHistory([]);
    cloudSync.backupNow({ profile, settings, customWorkouts, history: [] });
  }, [cloudSync, customWorkouts, profile, settings]);

  const handleStartWorkout = useCallback(
    (workout: TreadWorkout, includeWarmupOverride?: boolean) => {
      const useWarmup =
        includeWarmupOverride ?? settings.includeFiveMinWarmup;
      setPreviewWorkout(null);
      setActiveWorkout(applyWarmupPreference(workout, useWarmup));
    },
    [settings.includeFiveMinWarmup]
  );

  const handleSaveAndStart = useCallback(
    (workout: TreadWorkout) => {
      handleSaveCustomWorkout(workout);
      handleStartWorkout(workout);
    },
    [handleSaveCustomWorkout, handleStartWorkout]
  );

  const activeBestDistance = useMemo(() => {
    if (!activeWorkout) return undefined;
    const best = history
      .filter(
        (s) =>
          s.workoutId === activeWorkout.id &&
          typeof s.distanceMiles === 'number'
      )
      .reduce((max, s) => Math.max(max, s.distanceMiles ?? 0), 0);
    return best > 0 ? best : undefined;
  }, [activeWorkout, history]);

  if (!cloudSync.authChecked || !cloudSync.session) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <StatusBar style="light" />
        <AuthGateScreen
          appName="Tread Studio"
          subtitle="HIIT Treadmill Coaching & TV Board"
          iconName="flame"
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
            history={history}
            currentStreak={cloudSync.streak?.currentStreakDays ?? 0}
            includeWarmup={settings.includeFiveMinWarmup}
            onToggleWarmup={(val) =>
              handleUpdateSettings({ includeFiveMinWarmup: val })
            }
            onStartWorkout={handleStartWorkout}
            onPreviewWorkout={setPreviewWorkout}
            onSaveWorkout={handleSaveCustomWorkout}
            onOpenCoach={() => setActiveTab('coach')}
          />
        ) : activeTab === 'library' ? (
          <LibraryScreen
            profile={profile}
            customWorkouts={customWorkouts}
            history={history}
            onSelectWorkout={setPreviewWorkout}
            onDeleteCustomWorkout={handleDeleteCustomWorkout}
            onOpenBuilder={() => setActiveTab('build')}
          />
        ) : activeTab === 'build' ? (
          <BuilderScreen
            onSaveWorkout={handleSaveCustomWorkout}
            onSaveAndStart={handleSaveAndStart}
          />
        ) : (
          <CoachSettingsScreen
            profile={profile}
            settings={settings}
            history={history}
            cloudSync={cloudSync}
            onUpdateProfile={handleUpdateProfile}
            onUpdateSettings={handleUpdateSettings}
            onClearHistory={handleClearHistory}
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
              icon: 'flame',
              iconOutline: 'flame-outline',
            },
            {
              key: 'library',
              label: 'Workouts',
              icon: 'list',
              iconOutline: 'list-outline',
            },
            {
              key: 'build',
              label: 'Build',
              icon: 'add-circle',
              iconOutline: 'add-circle-outline',
            },
            {
              key: 'coach',
              label: 'Paces',
              icon: 'speedometer',
              iconOutline: 'speedometer-outline',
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

      <WorkoutPreviewModal
        workout={previewWorkout}
        profile={profile}
        history={history}
        includeWarmup={settings.includeFiveMinWarmup}
        onToggleWarmup={(val) =>
          handleUpdateSettings({ includeFiveMinWarmup: val })
        }
        onClose={() => setPreviewWorkout(null)}
        onStart={handleStartWorkout}
      />

      <ActiveTreadScreen
        workout={activeWorkout}
        profile={profile}
        settings={settings}
        previousBestDistance={activeBestDistance}
        onUpdateSettings={handleUpdateSettings}
        onLogSession={handleLogSession}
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
