export interface BaseWorkoutInterval {
  id: string;
  durationSec: number;
  label: string;
}

export interface BaseWorkout<
  TInterval extends BaseWorkoutInterval = BaseWorkoutInterval,
> {
  id: string;
  title: string;
  intervals: TInterval[];
  totalDurationSec: number;
}

export interface CoachSettings {
  voiceEnabled: boolean;
  chimesEnabled: boolean;
  halfwayCueEnabled: boolean;
  hapticsEnabled: boolean;
  keepAwakeEnabled: boolean;
}

export const DEFAULT_COACH_SETTINGS: CoachSettings = {
  voiceEnabled: true,
  chimesEnabled: true,
  halfwayCueEnabled: true,
  hapticsEnabled: true,
  keepAwakeEnabled: true,
};

export interface CompletedWorkoutRecord {
  completedAt: string; // ISO date string
  timesCompleted: number;
}

export type CompletedWorkoutsMap = Record<string, CompletedWorkoutRecord>;
