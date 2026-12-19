import type {
  BaseWorkout,
  BaseWorkoutInterval,
  CoachSettings,
} from '@running/workout-core';
import type { TreadZone } from '../theme';

export type RunnerMode = 'power_walker' | 'jogger' | 'runner';

export type WorkoutFocus =
  | 'endurance'
  | 'strength'
  | 'power'
  | 'esp'
  | 'signature'
  | 'custom';

export type FormatClass = '3g' | '2g' | 'tread50' | 'custom';

export interface PaceProfile {
  mode: RunnerMode;
  walkSpeed: number; // mph (e.g. 3.0)
  baseSpeed: number; // mph
  pushSpeed: number; // mph
  allOutSpeed: number; // mph
  flatIncline: number; // % (OTF flat road = 1%)
  /** Used by Power Walkers when an interval doesn't explicitly specify an incline */
  pwBaseIncline: number; // %
  pwPushIncline: number; // %
  pwAllOutIncline: number; // %
}

export const PACE_PRESETS: Record<RunnerMode, PaceProfile> = {
  power_walker: {
    mode: 'power_walker',
    walkSpeed: 3.0,
    baseSpeed: 3.8,
    pushSpeed: 4.0,
    allOutSpeed: 4.2,
    flatIncline: 1,
    pwBaseIncline: 2,
    pwPushIncline: 6,
    pwAllOutIncline: 10,
  },
  jogger: {
    mode: 'jogger',
    walkSpeed: 3.0,
    baseSpeed: 4.8,
    pushSpeed: 5.8,
    allOutSpeed: 6.8,
    flatIncline: 1,
    pwBaseIncline: 2,
    pwPushIncline: 6,
    pwAllOutIncline: 10,
  },
  runner: {
    mode: 'runner',
    walkSpeed: 3.0,
    baseSpeed: 6.0,
    pushSpeed: 7.2,
    allOutSpeed: 8.5,
    flatIncline: 1,
    pwBaseIncline: 2,
    pwPushIncline: 6,
    pwAllOutIncline: 10,
  },
};

export interface TreadCoachSettings extends CoachSettings {
  countdownEnabled: boolean; // 3-2-1 voice countdown before transitions
  speakTargetsEnabled: boolean; // Announce mph & incline % targets
  includeFiveMinWarmup: boolean; // Prepend a 5-min warm-up before every workout
}

export interface TreadInterval extends BaseWorkoutInterval {
  zone: TreadZone;
  /** Explicit incline % override (e.g. Everest 2%..15% or Strength 6%) */
  incline?: number;
  /** Optional speed adjustment relative to zone pace (e.g. +0.3 mph) */
  speedDelta?: number;
  /** Block header label, e.g. "Block 1" or "Climb to Peak" */
  blockName?: string;
  /** Optional coaching cue shown on screen */
  cueNote?: string;
}

export interface TreadWorkout extends BaseWorkout<TreadInterval> {
  subtitle: string;
  summary: string;
  focus: WorkoutFocus;
  format: FormatClass;
  badge?: string;
  trackDistance?: boolean;
  isCustom?: boolean;
  createdAt?: string;
}

export interface CompletedTreadSession {
  id: string;
  workoutId: string;
  workoutTitle: string;
  focus: WorkoutFocus;
  completedAt: string; // ISO
  durationSec: number;
  distanceMiles?: number;
  runnerMode: RunnerMode;
}

export interface ResolvedTarget {
  speedMph: number;
  inclinePct: number;
  speedLabel: string;
  inclineLabel: string;
}

export function resolveIntervalTarget(
  interval: TreadInterval,
  profile: PaceProfile
): ResolvedTarget {
  let speedMph = profile.baseSpeed;
  let defaultIncline = profile.flatIncline;

  switch (interval.zone) {
    case 'warmup':
      speedMph = Math.max(3.0, Number((profile.baseSpeed - 0.8).toFixed(1)));
      defaultIncline = profile.flatIncline;
      break;
    case 'wr':
      speedMph = profile.walkSpeed;
      defaultIncline = profile.flatIncline;
      break;
    case 'cooldown':
      speedMph = profile.walkSpeed;
      defaultIncline = profile.flatIncline;
      break;
    case 'base':
      speedMph = profile.baseSpeed;
      defaultIncline =
        profile.mode === 'power_walker'
          ? profile.pwBaseIncline
          : profile.flatIncline;
      break;
    case 'push':
      speedMph = profile.pushSpeed;
      defaultIncline =
        profile.mode === 'power_walker'
          ? profile.pwPushIncline
          : profile.flatIncline;
      break;
    case 'allout':
      speedMph = profile.allOutSpeed;
      defaultIncline =
        profile.mode === 'power_walker'
          ? profile.pwAllOutIncline
          : profile.flatIncline;
      break;
  }

  if (typeof interval.speedDelta === 'number') {
    speedMph = Math.max(2.0, Number((speedMph + interval.speedDelta).toFixed(1)));
  }

  const inclinePct =
    typeof interval.incline === 'number' ? interval.incline : defaultIncline;

  return {
    speedMph,
    inclinePct,
    speedLabel: `${speedMph.toFixed(1)} mph`,
    inclineLabel: `${inclinePct}%`,
  };
}

export function estimateWorkoutDistanceMiles(
  workout: TreadWorkout,
  profile: PaceProfile
): number {
  const miles = workout.intervals.reduce((acc, seg) => {
    const target = resolveIntervalTarget(seg, profile);
    return acc + (target.speedMph * seg.durationSec) / 3600;
  }, 0);
  return Number(miles.toFixed(2));
}

export function getHighIntensitySeconds(workout: TreadWorkout): number {
  return workout.intervals
    .filter((i) => i.zone === 'push' || i.zone === 'allout')
    .reduce((acc, i) => acc + i.durationSec, 0);
}

export function getPeakIncline(
  workout: TreadWorkout,
  profile: PaceProfile
): number {
  return workout.intervals.reduce((max, seg) => {
    const target = resolveIntervalTarget(seg, profile);
    return Math.max(max, target.inclinePct);
  }, profile.flatIncline);
}

export const FIVE_MIN_WARMUP_SECONDS = 300;

/**
 * Normalizes a workout's leading warm-up according to the user's 5-min warm-up toggle.
 * Strips any existing leading warm-up segments first so we never double up warm-ups.
 */
export function applyWarmupPreference(
  workout: TreadWorkout,
  includeFiveMinWarmup: boolean
): TreadWorkout {
  let firstNonWarmupIdx = 0;
  while (
    firstNonWarmupIdx < workout.intervals.length &&
    workout.intervals[firstNonWarmupIdx].zone === 'warmup'
  ) {
    firstNonWarmupIdx += 1;
  }

  const coreIntervals = workout.intervals.slice(firstNonWarmupIdx);
  // Guard against a custom workout that only has warm-up segments
  const baseIntervals =
    coreIntervals.length > 0 ? coreIntervals : workout.intervals;

  const intervals: TreadInterval[] = includeFiveMinWarmup
    ? [
        {
          id: `${workout.id}-warmup-5m`,
          zone: 'warmup',
          durationSec: FIVE_MIN_WARMUP_SECONDS,
          incline: 1,
          label: '5-Min Warm-up',
          blockName: 'Warm-up · 5 min',
          cueNote: 'Easy walk into a light jog to get loose',
        },
        ...baseIntervals,
      ]
    : baseIntervals;

  const totalDurationSec = intervals.reduce((acc, s) => acc + s.durationSec, 0);

  return {
    ...workout,
    intervals,
    totalDurationSec,
  };
}

export const FOCUS_META: Record<
  WorkoutFocus,
  { label: string; color: string; softBg: string }
> = {
  endurance: {
    label: 'Endurance',
    color: '#22C55E',
    softBg: 'rgba(34, 197, 94, 0.16)',
  },
  strength: {
    label: 'Strength',
    color: '#F59E0B',
    softBg: 'rgba(245, 158, 11, 0.16)',
  },
  power: {
    label: 'Power',
    color: '#EF4444',
    softBg: 'rgba(239, 68, 68, 0.16)',
  },
  esp: {
    label: 'ESP',
    color: '#FF6B1A',
    softBg: 'rgba(255, 107, 26, 0.18)',
  },
  signature: {
    label: 'Signature',
    color: '#A855F7',
    softBg: 'rgba(168, 85, 247, 0.18)',
  },
  custom: {
    label: 'Custom',
    color: '#38BDF8',
    softBg: 'rgba(56, 189, 248, 0.16)',
  },
};

export const RUNNER_MODE_LABELS: Record<RunnerMode, string> = {
  power_walker: 'Power Walker',
  jogger: 'Jogger',
  runner: 'Runner',
};
