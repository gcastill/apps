import {
  DEFAULT_COACH_SETTINGS,
  loadJson,
  loadMergedJson,
  saveJson,
} from '@running/workout-core';
import {
  PACE_PRESETS,
  type CompletedTreadSession,
  type PaceProfile,
  type TreadCoachSettings,
  type TreadWorkout,
} from '../data/types';

const PACE_KEY = '@tread-studio/pace_profile_v1';
const SETTINGS_KEY = '@tread-studio/coach_settings_v1';
const CUSTOM_WORKOUTS_KEY = '@tread-studio/custom_workouts_v1';
const HISTORY_KEY = '@tread-studio/history_v1';

export const DEFAULT_TREAD_SETTINGS: TreadCoachSettings = {
  ...DEFAULT_COACH_SETTINGS,
  countdownEnabled: true,
  speakTargetsEnabled: true,
  includeFiveMinWarmup: true,
};

export const DEFAULT_PACE_PROFILE: PaceProfile = PACE_PRESETS.jogger;

export function loadPaceProfile(): Promise<PaceProfile> {
  return loadMergedJson<PaceProfile>(PACE_KEY, DEFAULT_PACE_PROFILE);
}

export function savePaceProfile(profile: PaceProfile): Promise<void> {
  return saveJson(PACE_KEY, profile);
}

export function loadTreadSettings(): Promise<TreadCoachSettings> {
  return loadMergedJson<TreadCoachSettings>(
    SETTINGS_KEY,
    DEFAULT_TREAD_SETTINGS
  );
}

export function saveTreadSettings(settings: TreadCoachSettings): Promise<void> {
  return saveJson(SETTINGS_KEY, settings);
}

export function loadCustomWorkouts(): Promise<TreadWorkout[]> {
  return loadJson<TreadWorkout[]>(CUSTOM_WORKOUTS_KEY, []);
}

export function saveCustomWorkouts(workouts: TreadWorkout[]): Promise<void> {
  return saveJson(CUSTOM_WORKOUTS_KEY, workouts);
}

export function loadSessionHistory(): Promise<CompletedTreadSession[]> {
  return loadJson<CompletedTreadSession[]>(HISTORY_KEY, []);
}

export function saveSessionHistory(
  history: CompletedTreadSession[]
): Promise<void> {
  return saveJson(HISTORY_KEY, history);
}
