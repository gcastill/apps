export interface UnifiedStreakSummary {
  currentStreakDays: number;
  longestStreakDays: number;
  totalActiveDays: number;
  totalWorkouts: number;
  restDays: number[]; // 0 = Sun ... 6 = Sat
  lastWorkoutDate: string | null;
  recentDates: string[];
}

export const DEFAULT_REST_DAYS: number[] = [0]; // Sunday

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** 0 = Sunday ... 6 = Saturday for a UTC day number (1970-01-01 was Thursday = 4) */
function dayOfWeekFromDayNumber(dayNum: number): number {
  return (((dayNum + 4) % 7) + 7) % 7;
}

export function sanitizeRestDays(input: unknown): number[] {
  if (!Array.isArray(input)) return [...DEFAULT_REST_DAYS];
  const set = new Set<number>();
  for (const item of input) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 6) {
      set.add(item);
    }
  }
  // Never allow all 7 days to be rest days
  if (set.size >= 7) return [...DEFAULT_REST_DAYS];
  return Array.from(set).sort((a, b) => a - b);
}

function allDaysAreRest(
  startDayExclusive: number,
  endDayExclusive: number,
  restSet: ReadonlySet<number>
): boolean {
  for (let d = startDayExclusive + 1; d < endDayExclusive; d += 1) {
    if (!restSet.has(dayOfWeekFromDayNumber(d))) {
      return false;
    }
  }
  return true;
}

/**
 * Computes a unified cross-app streak across all fitness apps.
 * Configured weekly rest days bridge gaps without breaking the streak;
 * working out on a rest day still counts as a bonus active day.
 */
export function computeUnifiedStreak(
  localDates: readonly string[],
  totalWorkouts: number,
  todayIso: string,
  restDays: readonly number[] = DEFAULT_REST_DAYS
): UnifiedStreakSummary {
  const cleanRestDays = sanitizeRestDays(restDays);
  const restSet = new Set(cleanRestDays);

  const validDates = Array.from(
    new Set(localDates.filter((d) => DATE_RE.test(d)))
  ).sort();

  if (validDates.length === 0) {
    return {
      currentStreakDays: 0,
      longestStreakDays: 0,
      totalActiveDays: 0,
      totalWorkouts,
      restDays: cleanRestDays,
      lastWorkoutDate: null,
      recentDates: [],
    };
  }

  let longestStreak = 0;
  let currentRun = 0;
  let prevDay: number | null = null;

  for (const iso of validDates) {
    const dayNum = parseDayNumber(iso);
    if (prevDay === null) {
      currentRun = 1;
    } else if (
      dayNum === prevDay + 1 ||
      allDaysAreRest(prevDay, dayNum, restSet)
    ) {
      currentRun += 1;
    } else {
      currentRun = 1;
    }

    if (currentRun > longestStreak) {
      longestStreak = currentRun;
    }
    prevDay = dayNum;
  }

  const lastDate = validDates[validDates.length - 1];
  const lastDayNum = parseDayNumber(lastDate);
  const todayNum = DATE_RE.test(todayIso)
    ? parseDayNumber(todayIso)
    : parseDayNumber(new Date().toISOString().slice(0, 10));

  // Streak is alive if you worked out today, or every day strictly between lastWorkoutDate and today is a rest day
  // (meaning today is your next due workout day, or today itself is a rest day)
  const isAlive =
    lastDayNum >= todayNum || allDaysAreRest(lastDayNum, todayNum, restSet);

  return {
    currentStreakDays: isAlive ? currentRun : 0,
    longestStreakDays: longestStreak,
    totalActiveDays: validDates.length,
    totalWorkouts,
    restDays: cleanRestDays,
    lastWorkoutDate: lastDate,
    recentDates: validDates.slice(-14),
  };
}
