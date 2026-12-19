export interface UnifiedStreakSummary {
  currentStreakDays: number;
  longestStreakDays: number;
  totalActiveDays: number;
  totalWorkouts: number;
  workoutsTowardNextRecovery: number;
  earnedRecoveryDaysAvailable: number;
  lastWorkoutDate: string | null;
  recentDates: string[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * Computes a unified cross-app streak where every 6 active workout days
 * earns 1 automatic Recovery Day that can bridge a single-day rest gap.
 */
export function computeUnifiedStreak(
  localDates: readonly string[],
  totalWorkouts: number,
  todayIso: string
): UnifiedStreakSummary {
  const validDates = Array.from(
    new Set(localDates.filter((d) => DATE_RE.test(d)))
  ).sort();

  if (validDates.length === 0) {
    return {
      currentStreakDays: 0,
      longestStreakDays: 0,
      totalActiveDays: 0,
      totalWorkouts,
      workoutsTowardNextRecovery: 0,
      earnedRecoveryDaysAvailable: 0,
      lastWorkoutDate: null,
      recentDates: [],
    };
  }

  let longestStreak = 0;
  let runActiveDays = 0;
  let runTotalDays = 0;
  let recoveryBank = 0;
  let prevDay: number | null = null;

  for (const iso of validDates) {
    const dayNum = parseDayNumber(iso);
    if (prevDay === null) {
      runActiveDays = 1;
      runTotalDays = 1;
      recoveryBank = 0;
    } else {
      const gap = dayNum - prevDay - 1;
      if (gap === 0) {
        runActiveDays += 1;
        runTotalDays += 1;
        if (runActiveDays % 6 === 0) {
          recoveryBank += 1;
        }
      } else if (gap === 1 && recoveryBank > 0) {
        // Earned recovery day bridges a 1-day rest gap!
        recoveryBank -= 1;
        runActiveDays += 1;
        runTotalDays += 2; // 1 recovery day + 1 active day
        if (runActiveDays % 6 === 0) {
          recoveryBank += 1;
        }
      } else {
        runActiveDays = 1;
        runTotalDays = 1;
        recoveryBank = 0;
      }
    }
    if (runTotalDays > longestStreak) {
      longestStreak = runTotalDays;
    }
    prevDay = dayNum;
  }

  const lastDate = validDates[validDates.length - 1];
  const todayNum = DATE_RE.test(todayIso)
    ? parseDayNumber(todayIso)
    : parseDayNumber(new Date().toISOString().slice(0, 10));
  const daysSinceLast = todayNum - parseDayNumber(lastDate);

  // Streak stays alive today (0 days ago), yesterday (1 day ago), or 2 days ago if a recovery day is banked
  const isAlive =
    daysSinceLast <= 1 || (daysSinceLast === 2 && recoveryBank > 0);

  return {
    currentStreakDays: isAlive ? runTotalDays : 0,
    longestStreakDays: longestStreak,
    totalActiveDays: validDates.length,
    totalWorkouts,
    workoutsTowardNextRecovery: isAlive ? runActiveDays % 6 : 0,
    earnedRecoveryDaysAvailable: isAlive ? recoveryBank : 0,
    lastWorkoutDate: lastDate,
    recentDates: validDates.slice(-14),
  };
}
