import {
  DEFAULT_COACH_SETTINGS,
  loadJson,
  loadMergedJson,
  saveJson,
  type CoachSettings,
} from '@running/workout-core';
import {
  getDateKey,
  type FitnessLevel,
  type PushupVariation,
} from '../data/pushupPlan';

const PROFILE_KEY = '@pushup100/profile_v1';
const SETTINGS_KEY = '@pushup100/settings_v1';
const LOGS_KEY = '@pushup100/daily_logs_v1';
const COMPLETED_DAYS_KEY = '@pushup100/completed_days_v1';

export interface PushupProfile {
  level: FitnessLevel;
  /** If set, overrides the current week's recommended daily goal (e.g. jump straight to 100) */
  customDailyGoal: number | null;
  defaultRestSec: number;
  variation: PushupVariation;
  maxRepTestBest: number | null;
}

export const DEFAULT_PUSHUP_PROFILE: PushupProfile = {
  level: 'beginner',
  customDailyGoal: null,
  defaultRestSec: 90,
  variation: 'incline',
  maxRepTestBest: null,
};

export type PushupCoachSettings = CoachSettings;
export const DEFAULT_PUSHUP_SETTINGS: PushupCoachSettings = {
  ...DEFAULT_COACH_SETTINGS,
  halfwayCueEnabled: false,
};

export interface PushupSetEntry {
  id: string;
  reps: number;
  loggedAt: string; // ISO timestamp
  variation: PushupVariation;
  source: 'quick' | 'guided' | 'test';
  workoutTitle?: string;
}

export interface DailyPushupLog {
  dateKey: string; // YYYY-MM-DD
  goalAtTime: number;
  entries: PushupSetEntry[];
}

export type DailyLogsMap = Record<string, DailyPushupLog>;
export type CompletedPlanDaysMap = Record<string, string>; // workoutDayId -> completed ISO

export function loadPushupProfile(): Promise<PushupProfile> {
  return loadMergedJson<PushupProfile>(PROFILE_KEY, DEFAULT_PUSHUP_PROFILE);
}

export function savePushupProfile(profile: PushupProfile): Promise<void> {
  return saveJson(PROFILE_KEY, profile);
}

export function loadPushupSettings(): Promise<PushupCoachSettings> {
  return loadMergedJson<PushupCoachSettings>(
    SETTINGS_KEY,
    DEFAULT_PUSHUP_SETTINGS
  );
}

export function savePushupSettings(settings: PushupCoachSettings): Promise<void> {
  return saveJson(SETTINGS_KEY, settings);
}

export function loadDailyLogs(): Promise<DailyLogsMap> {
  return loadJson<DailyLogsMap>(LOGS_KEY, {});
}

export function saveDailyLogs(logs: DailyLogsMap): Promise<void> {
  return saveJson(LOGS_KEY, logs);
}

export function loadCompletedPlanDays(): Promise<CompletedPlanDaysMap> {
  return loadJson<CompletedPlanDaysMap>(COMPLETED_DAYS_KEY, {});
}

export function saveCompletedPlanDays(
  map: CompletedPlanDaysMap
): Promise<void> {
  return saveJson(COMPLETED_DAYS_KEY, map);
}

export function getDayTotalReps(log?: DailyPushupLog): number {
  if (!log) return 0;
  return log.entries.reduce((acc, e) => acc + e.reps, 0);
}

export function computeStreaks(logs: DailyLogsMap): {
  currentStreak: number;
  bestStreak: number;
  totalPushups: number;
  daysAt100Plus: number;
} {
  let totalPushups = 0;
  let daysAt100Plus = 0;
  const hitDates = new Set<string>();

  for (const [dateKey, log] of Object.entries(logs)) {
    const reps = getDayTotalReps(log);
    totalPushups += reps;
    if (reps >= 100) daysAt100Plus++;
    if (reps >= Math.max(1, log.goalAtTime)) {
      hitDates.add(dateKey);
    }
  }

  // Current streak: count backwards from today (or yesterday if today not finished yet)
  let currentStreak = 0;
  const cursor = new Date();
  const todayKey = getDateKey(cursor);
  if (!hitDates.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (hitDates.has(getDateKey(cursor))) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Best streak across sorted hitDates
  const sorted = Array.from(hitDates).sort();
  let bestStreak = 0;
  let running = 0;
  let prevTime: number | null = null;

  for (const key of sorted) {
    const [y, m, d] = key.split('-').map(Number);
    const t = new Date(y, m - 1, d).getTime();
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
      running++;
    } else {
      running = 1;
    }
    bestStreak = Math.max(bestStreak, running);
    prevTime = t;
  }

  return { currentStreak, bestStreak, totalPushups, daysAt100Plus };
}
