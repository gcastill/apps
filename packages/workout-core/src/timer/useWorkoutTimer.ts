import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { configureCoachAudio, stopCoachSpeech } from '../audio/coachAudio';
import type { BaseWorkout, BaseWorkoutInterval } from '../types';

export interface WorkoutTimerOptions<
  TWorkout extends BaseWorkout<BaseWorkoutInterval>,
  TInterval extends BaseWorkoutInterval = TWorkout['intervals'][number],
> {
  keepAwakeEnabled: boolean;
  keepAwakeTag?: string;
  /** Optional integer seconds remaining in an interval at which to fire onCountdownTick (e.g. [3, 2, 1]) */
  countdownSeconds?: number[];
  onIntervalStart?: (
    interval: TInterval,
    index: number,
    nextInterval: TInterval | null
  ) => void;
  onCountdownTick?: (secondsLeft: number, nextInterval: TInterval) => void;
  onHalfway?: () => void;
  onWorkoutComplete?: (workout: TWorkout) => void;
}

export interface WorkoutTimerState<TInterval extends BaseWorkoutInterval> {
  elapsedSec: number;
  isRunning: boolean;
  hasStarted: boolean;
  isFinished: boolean;
  currentIndex: number;
  currentInterval: TInterval;
  nextInterval: TInterval | null;
  intervalElapsedSec: number;
  intervalRemainingSec: number;
  intervalProgress: number; // 0..1
  totalRemainingSec: number;
  totalProgress: number; // 0..1
  play: () => void;
  pause: () => void;
  togglePlayPause: () => void;
  skipNext: () => void;
  skipPrevious: () => void;
  jumpToIndex: (targetIndex: number) => void;
  reset: () => void;
}

interface IntervalBounds {
  startSec: number;
  endSec: number;
}

export function useWorkoutTimer<
  TWorkout extends BaseWorkout<BaseWorkoutInterval>,
  TInterval extends BaseWorkoutInterval = TWorkout['intervals'][number],
>(
  workout: TWorkout,
  options: WorkoutTimerOptions<TWorkout, TInterval>
): WorkoutTimerState<TInterval> {
  const {
    keepAwakeEnabled,
    keepAwakeTag = 'workout-core-active',
    countdownSeconds,
  } = options;

  const [elapsedSec, setElapsedSec] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [isFinished, setIsFinished] = useState(false);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const elapsedRef = useRef(0);
  const lastTickAtRef = useRef<number | null>(null);
  const lastAnnouncedIndexRef = useRef<number>(-1);
  const halfwayAnnouncedRef = useRef<boolean>(false);
  const completedAnnouncedRef = useRef<boolean>(false);
  const firedCountdownsRef = useRef<Set<string>>(new Set());

  const bounds: IntervalBounds[] = useMemo(() => {
    let cursor = 0;
    return workout.intervals.map((seg) => {
      const startSec = cursor;
      cursor += seg.durationSec;
      return { startSec, endSec: cursor };
    });
  }, [workout]);

  const totalDurationSec = workout.totalDurationSec;
  const halfwaySec = totalDurationSec / 2;

  const findIndexForElapsed = useCallback(
    (sec: number): number => {
      for (let i = 0; i < bounds.length; i++) {
        if (sec < bounds[i].endSec) {
          return i;
        }
      }
      return Math.max(0, bounds.length - 1);
    },
    [bounds]
  );

  // Reset if workout changes
  useEffect(() => {
    stopCoachSpeech();
    elapsedRef.current = 0;
    lastTickAtRef.current = null;
    lastAnnouncedIndexRef.current = -1;
    halfwayAnnouncedRef.current = false;
    completedAnnouncedRef.current = false;
    firedCountdownsRef.current.clear();
    setElapsedSec(0);
    setIsRunning(false);
    setHasStarted(false);
    setIsFinished(false);
  }, [workout.id]);

  // Keep screen awake while actively running
  useEffect(() => {
    if (isRunning && keepAwakeEnabled) {
      activateKeepAwakeAsync(keepAwakeTag).catch(() => {});
    } else {
      deactivateKeepAwake(keepAwakeTag).catch(() => {});
    }
    return () => {
      deactivateKeepAwake(keepAwakeTag).catch(() => {});
    };
  }, [isRunning, keepAwakeEnabled, keepAwakeTag]);

  // Stop speech when unmounting active workout
  useEffect(() => {
    return () => {
      stopCoachSpeech();
    };
  }, []);

  const syncElapsed = useCallback(() => {
    if (lastTickAtRef.current === null) return;
    const now = Date.now();
    const deltaSec = Math.max(0, (now - lastTickAtRef.current) / 1000);
    lastTickAtRef.current = now;

    const prevElapsed = elapsedRef.current;
    const nextElapsed = Math.min(totalDurationSec, prevElapsed + deltaSec);
    elapsedRef.current = nextElapsed;
    setElapsedSec(nextElapsed);

    // Check workout completion
    if (nextElapsed >= totalDurationSec) {
      setIsRunning(false);
      setIsFinished(true);
      lastTickAtRef.current = null;
      if (!completedAnnouncedRef.current) {
        completedAnnouncedRef.current = true;
        optionsRef.current.onWorkoutComplete?.(workout);
      }
      return;
    }

    // Check interval transitions
    const nextIndex = findIndexForElapsed(nextElapsed);
    if (nextIndex !== lastAnnouncedIndexRef.current) {
      lastAnnouncedIndexRef.current = nextIndex;
      const upcoming =
        nextIndex + 1 < workout.intervals.length
          ? (workout.intervals[nextIndex + 1] as TInterval)
          : null;
      optionsRef.current.onIntervalStart?.(
        workout.intervals[nextIndex] as TInterval,
        nextIndex,
        upcoming
      );
      return;
    }

    // Check optional countdown ticks before the NEXT interval
    const countdownMarks = optionsRef.current.countdownSeconds;
    if (
      countdownMarks &&
      countdownMarks.length > 0 &&
      nextIndex + 1 < workout.intervals.length &&
      workout.intervals[nextIndex].durationSec >= 10
    ) {
      const remaining = bounds[nextIndex].endSec - nextElapsed;
      for (const mark of countdownMarks) {
        const key = `${nextIndex}:${mark}`;
        if (
          remaining <= mark &&
          remaining > mark - 0.85 &&
          !firedCountdownsRef.current.has(key)
        ) {
          firedCountdownsRef.current.add(key);
          optionsRef.current.onCountdownTick?.(
            mark,
            workout.intervals[nextIndex + 1] as TInterval
          );
          break;
        }
      }
    }

    // Check halfway milestone (only if not colliding with an interval boundary)
    if (
      !halfwayAnnouncedRef.current &&
      prevElapsed < halfwaySec &&
      nextElapsed >= halfwaySec
    ) {
      halfwayAnnouncedRef.current = true;
      const distToBoundary = Math.min(
        Math.abs(nextElapsed - bounds[nextIndex].startSec),
        Math.abs(bounds[nextIndex].endSec - nextElapsed)
      );
      if (distToBoundary > 4) {
        optionsRef.current.onHalfway?.();
      }
    }
  }, [bounds, findIndexForElapsed, halfwaySec, totalDurationSec, workout]);

  // Main high-frequency tick loop
  useEffect(() => {
    if (!isRunning) {
      lastTickAtRef.current = null;
      return;
    }
    lastTickAtRef.current = Date.now();
    const id = setInterval(syncElapsed, 200);
    return () => clearInterval(id);
  }, [isRunning, syncElapsed]);

  // Sync immediately when returning from background
  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (state: AppStateStatus) => {
        if (state === 'active' && isRunning) {
          syncElapsed();
        }
      }
    );
    return () => subscription.remove();
  }, [isRunning, syncElapsed]);

  const play = useCallback(() => {
    if (isFinished) return;
    configureCoachAudio();
    setHasStarted(true);
    setIsRunning(true);
    lastTickAtRef.current = Date.now();

    const idx = findIndexForElapsed(elapsedRef.current);
    if (lastAnnouncedIndexRef.current === -1) {
      lastAnnouncedIndexRef.current = idx;
      const upcoming =
        idx + 1 < workout.intervals.length
          ? (workout.intervals[idx + 1] as TInterval)
          : null;
      optionsRef.current.onIntervalStart?.(
        workout.intervals[idx] as TInterval,
        idx,
        upcoming
      );
    }
  }, [findIndexForElapsed, isFinished, workout.intervals]);

  const pause = useCallback(() => {
    syncElapsed();
    setIsRunning(false);
    lastTickAtRef.current = null;
  }, [syncElapsed]);

  const togglePlayPause = useCallback(() => {
    if (isRunning) {
      pause();
    } else {
      play();
    }
  }, [isRunning, pause, play]);

  const jumpToIndex = useCallback(
    (targetIndex: number) => {
      const clamped = Math.max(0, Math.min(bounds.length - 1, targetIndex));
      const newElapsed = bounds[clamped].startSec;
      elapsedRef.current = newElapsed;
      lastTickAtRef.current = isRunning ? Date.now() : null;
      setElapsedSec(newElapsed);
      setIsFinished(false);
      completedAnnouncedRef.current = false;
      halfwayAnnouncedRef.current = newElapsed >= halfwaySec;
      lastAnnouncedIndexRef.current = clamped;

      // Clear countdown marks for the target interval and anything after it
      if (countdownSeconds) {
        for (const existingKey of Array.from(firedCountdownsRef.current)) {
          const [idxStr] = existingKey.split(':');
          if (Number(idxStr) >= clamped) {
            firedCountdownsRef.current.delete(existingKey);
          }
        }
      }

      if (hasStarted || isRunning) {
        const upcoming =
          clamped + 1 < workout.intervals.length
            ? (workout.intervals[clamped + 1] as TInterval)
            : null;
        optionsRef.current.onIntervalStart?.(
          workout.intervals[clamped] as TInterval,
          clamped,
          upcoming
        );
      }
    },
    [bounds, countdownSeconds, halfwaySec, hasStarted, isRunning, workout.intervals]
  );

  const skipNext = useCallback(() => {
    const currentIdx = findIndexForElapsed(elapsedRef.current);
    if (currentIdx + 1 < bounds.length) {
      jumpToIndex(currentIdx + 1);
    } else {
      elapsedRef.current = totalDurationSec;
      setElapsedSec(totalDurationSec);
      setIsRunning(false);
      setIsFinished(true);
      lastTickAtRef.current = null;
      if (!completedAnnouncedRef.current) {
        completedAnnouncedRef.current = true;
        optionsRef.current.onWorkoutComplete?.(workout);
      }
    }
  }, [bounds.length, findIndexForElapsed, jumpToIndex, totalDurationSec, workout]);

  const skipPrevious = useCallback(() => {
    const currentIdx = findIndexForElapsed(elapsedRef.current);
    const intervalElapsed = elapsedRef.current - bounds[currentIdx].startSec;
    if (intervalElapsed > 3 || currentIdx === 0) {
      jumpToIndex(currentIdx);
    } else {
      jumpToIndex(currentIdx - 1);
    }
  }, [bounds, findIndexForElapsed, jumpToIndex]);

  const reset = useCallback(() => {
    stopCoachSpeech();
    elapsedRef.current = 0;
    lastTickAtRef.current = null;
    lastAnnouncedIndexRef.current = -1;
    halfwayAnnouncedRef.current = false;
    completedAnnouncedRef.current = false;
    firedCountdownsRef.current.clear();
    setElapsedSec(0);
    setIsRunning(false);
    setHasStarted(false);
    setIsFinished(false);
  }, []);

  const currentIndex = findIndexForElapsed(elapsedSec);
  const currentInterval = workout.intervals[currentIndex] as TInterval;
  const nextInterval =
    currentIndex + 1 < workout.intervals.length
      ? (workout.intervals[currentIndex + 1] as TInterval)
      : null;

  const currentBounds = bounds[currentIndex];
  const intervalElapsedSec = Math.max(0, elapsedSec - currentBounds.startSec);
  const intervalRemainingSec = Math.max(0, currentBounds.endSec - elapsedSec);
  const intervalProgress = Math.min(
    1,
    Math.max(0, intervalElapsedSec / Math.max(1, currentInterval.durationSec))
  );
  const totalRemainingSec = Math.max(0, totalDurationSec - elapsedSec);
  const totalProgress = Math.min(
    1,
    Math.max(0, elapsedSec / Math.max(1, totalDurationSec))
  );

  return {
    elapsedSec,
    isRunning,
    hasStarted,
    isFinished,
    currentIndex,
    currentInterval,
    nextInterval,
    intervalElapsedSec,
    intervalRemainingSec,
    intervalProgress,
    totalRemainingSec,
    totalProgress,
    play,
    pause,
    togglePlayPause,
    skipNext,
    skipPrevious,
    jumpToIndex,
    reset,
  };
}
