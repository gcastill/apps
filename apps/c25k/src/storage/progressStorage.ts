import {
  DEFAULT_COACH_SETTINGS,
  loadJson,
  loadMergedJson,
  saveJson,
  type CoachSettings,
  type CompletedWorkoutRecord,
  type CompletedWorkoutsMap,
} from '@running/workout-core';

const PROGRESS_KEY = '@c25k/completed_workouts_v1';
const SETTINGS_KEY = '@c25k/settings_v1';

export type { CompletedWorkoutRecord, CompletedWorkoutsMap };
export type UserSettings = CoachSettings;
export const DEFAULT_SETTINGS: UserSettings = DEFAULT_COACH_SETTINGS;

export function loadCompletedWorkouts(): Promise<CompletedWorkoutsMap> {
  return loadJson<CompletedWorkoutsMap>(PROGRESS_KEY, {});
}

export function saveCompletedWorkouts(map: CompletedWorkoutsMap): Promise<void> {
  return saveJson(PROGRESS_KEY, map);
}

export function loadSettings(): Promise<UserSettings> {
  return loadMergedJson<UserSettings>(SETTINGS_KEY, DEFAULT_SETTINGS);
}

export function saveSettings(settings: UserSettings): Promise<void> {
  return saveJson(SETTINGS_KEY, settings);
}
