export type FitnessLevel = 'beginner' | 'starter' | 'builder' | 'crusher';

export type PushupVariation =
  | 'wall'
  | 'incline'
  | 'knee'
  | 'standard'
  | 'wide'
  | 'diamond'
  | 'decline';

export const VARIATION_META: Record<
  PushupVariation,
  { label: string; hint: string }
> = {
  wall: { label: 'Wall', hint: 'Easiest start — standing pushups against a wall' },
  incline: { label: 'Incline', hint: 'Hands on counter, stairs, or bench' },
  knee: { label: 'Knee', hint: 'Modified knees-down form on the floor' },
  standard: { label: 'Standard', hint: 'Classic chest-to-floor form' },
  wide: { label: 'Wide Grip', hint: 'Extra chest focus' },
  diamond: { label: 'Diamond', hint: 'Close grip for triceps' },
  decline: { label: 'Decline', hint: 'Feet elevated for upper chest' },
};

export interface PushupWorkoutDay {
  id: string; // e.g., "beginner-w1d1"
  week: number;
  day: number; // 1..3
  title: string;
  sets: number[]; // Target reps for each set; final set is "min+"
  totalReps: number;
  restSec: number;
  finalSetIsMax: boolean;
}

export interface PushupWeekPlan {
  week: number;
  headline: string;
  dailyGoal: number; // Daily target reps (ramping up to 100!)
  restSec: number;
  description: string;
  suggestedForm?: string;
  days: PushupWorkoutDay[];
}

export interface LevelTrack {
  level: FitnessLevel;
  title: string;
  subtitle: string;
  testRange: string;
  weeks: PushupWeekPlan[];
}

interface RawWeekDef {
  week: number;
  headline: string;
  dailyGoal: number;
  restSec: number;
  description: string;
  suggestedForm?: string;
  daySets: [number[], number[], number[]];
}

function buildTrack(
  level: FitnessLevel,
  title: string,
  subtitle: string,
  testRange: string,
  defs: RawWeekDef[]
): LevelTrack {
  return {
    level,
    title,
    subtitle,
    testRange,
    weeks: defs.map((def) => ({
      week: def.week,
      headline: def.headline,
      dailyGoal: def.dailyGoal,
      restSec: def.restSec,
      description: def.description,
      suggestedForm: def.suggestedForm,
      days: def.daySets.map((sets, idx) => {
        const day = idx + 1;
        return {
          id: `${level}-w${def.week}d${day}`,
          week: def.week,
          day,
          title: `Week ${def.week} · Day ${day}`,
          sets,
          totalReps: sets.reduce((a, b) => a + b, 0),
          restSec: def.restSec,
          finalSetIsMax: true,
        };
      }),
    })),
  };
}

export const PUSHUP_TRACKS: Record<FitnessLevel, LevelTrack> = {
  beginner: buildTrack(
    'beginner',
    'Beginner',
    '10-week gentle ramp: 10 → 100/day',
    '0 – 4 max reps',
    [
      {
        week: 1,
        headline: 'Just Start Moving',
        dailyGoal: 10,
        restSec: 90,
        suggestedForm: 'Wall, Incline, or Knee',
        description:
          'Tiny 2-rep sets with full 90s rests. Use Wall, Counter Incline, or Knee pushups so every rep feels crisp.',
        daySets: [
          [2, 2, 2, 2, 2],
          [2, 2, 2, 2, 3],
          [3, 2, 2, 2, 3],
        ],
      },
      {
        week: 2,
        headline: 'Groove the Pattern',
        dailyGoal: 15,
        restSec: 90,
        suggestedForm: 'Incline or Knee',
        description:
          'Fifteen total reps across 5 easy sets — or split into 3 tiny mini-sets during the day.',
        daySets: [
          [3, 3, 3, 3, 3],
          [3, 3, 3, 3, 4],
          [4, 4, 3, 3, 4],
        ],
      },
      {
        week: 3,
        headline: 'First 20+ Days',
        dailyGoal: 22,
        restSec: 90,
        suggestedForm: 'Low Incline or Knee',
        description:
          'Lower your incline slightly or mix in a few floor reps on your fresh early sets.',
        daySets: [
          [4, 5, 4, 4, 5],
          [5, 5, 4, 4, 5],
          [5, 5, 5, 4, 5],
        ],
      },
      {
        week: 4,
        headline: 'Steady 30s',
        dailyGoal: 30,
        restSec: 90,
        suggestedForm: 'Knee or Standard',
        description:
          'Thirty reps/day feels natural now. Focus on slow, controlled lowering and strong core.',
        daySets: [
          [6, 6, 6, 6, 6],
          [6, 7, 6, 6, 6],
          [7, 7, 6, 6, 7],
        ],
      },
      {
        week: 5,
        headline: 'Building to 40',
        dailyGoal: 40,
        restSec: 90,
        description:
          'Eight-rep sets build real chest and tricep endurance without burning out your joints.',
        daySets: [
          [8, 8, 8, 8, 8],
          [8, 9, 8, 8, 9],
          [9, 9, 8, 8, 9],
        ],
      },
      {
        week: 6,
        headline: 'Halfway to 100!',
        dailyGoal: 50,
        restSec: 90,
        description:
          'Major milestone: 50 pushups a day across 5 sets of 10 (or spread across the day).',
        daySets: [
          [10, 10, 10, 10, 10],
          [11, 10, 10, 10, 11],
          [11, 11, 10, 10, 12],
        ],
      },
      {
        week: 7,
        headline: 'Breaking 60',
        dailyGoal: 62,
        restSec: 90,
        description:
          'Step into double-digit sets every round with generous 90-second recovery.',
        daySets: [
          [12, 13, 12, 12, 13],
          [13, 13, 12, 12, 14],
          [14, 14, 12, 12, 14],
        ],
      },
      {
        week: 8,
        headline: 'Three-Quarters There',
        dailyGoal: 75,
        restSec: 90,
        description:
          'Seventy-five reps/day — remember you can always knock out half in the morning and half at night.',
        daySets: [
          [15, 15, 15, 15, 15],
          [16, 16, 15, 14, 16],
          [16, 17, 15, 15, 16],
        ],
      },
      {
        week: 9,
        headline: 'Almost 100',
        dailyGoal: 88,
        restSec: 90,
        description:
          'One step away from the 100 Club. Keep your elbows ~45° and stay smooth.',
        daySets: [
          [18, 18, 17, 17, 18],
          [18, 19, 18, 17, 18],
          [19, 19, 18, 18, 18],
        ],
      },
      {
        week: 10,
        headline: '100 Pushups a Day!',
        dailyGoal: 100,
        restSec: 90,
        description:
          'You made it! Five clean sets of 20 — or grease the groove all day to lock in 100.',
        daySets: [
          [20, 20, 20, 20, 20],
          [22, 20, 20, 18, 20],
          [22, 22, 20, 18, 18],
        ],
      },
    ]
  ),

  starter: buildTrack(
    'starter',
    'Starter',
    '8-week steady ramp: 20 → 100/day',
    '5 – 10 max reps',
    [
      {
        week: 1,
        headline: 'Clean 20 Base',
        dailyGoal: 20,
        restSec: 90,
        description: 'Start light with crisp 4-rep sets so your joints adapt smoothly.',
        daySets: [
          [4, 4, 4, 4, 4],
          [5, 5, 4, 4, 5],
          [5, 5, 5, 4, 6],
        ],
      },
      {
        week: 2,
        headline: 'Build to 30',
        dailyGoal: 30,
        restSec: 90,
        description: 'Consistent 30-rep days with full 90-second rests.',
        daySets: [
          [6, 6, 6, 6, 6],
          [7, 7, 6, 6, 7],
          [7, 8, 6, 6, 8],
        ],
      },
      {
        week: 3,
        headline: '40-Rep Groove',
        dailyGoal: 40,
        restSec: 75,
        description: 'Eight reps per set — solid form from first rep to last.',
        daySets: [
          [8, 8, 8, 8, 8],
          [9, 9, 8, 8, 9],
          [10, 9, 8, 8, 9],
        ],
      },
      {
        week: 4,
        headline: 'Halfway Milestone (50)',
        dailyGoal: 50,
        restSec: 75,
        description: 'Five sets of 10 pushups — halfway to 100/day!',
        daySets: [
          [10, 10, 10, 10, 10],
          [11, 11, 10, 10, 11],
          [12, 12, 10, 10, 12],
        ],
      },
      {
        week: 5,
        headline: '65-Rep Surge',
        dailyGoal: 65,
        restSec: 75,
        description: 'Push into mid-teen opening sets with steady recoveries.',
        daySets: [
          [13, 14, 12, 12, 14],
          [14, 14, 13, 12, 15],
          [15, 15, 13, 13, 15],
        ],
      },
      {
        week: 6,
        headline: '75-Rep Consistency',
        dailyGoal: 75,
        restSec: 90,
        description: 'Three-quarters of the way to 100 — split across the day anytime.',
        daySets: [
          [15, 16, 15, 14, 15],
          [16, 16, 15, 15, 16],
          [17, 17, 15, 15, 16],
        ],
      },
      {
        week: 7,
        headline: '90-Rep Threshold',
        dailyGoal: 90,
        restSec: 90,
        description: 'Big 18–20 rep sets knocking right on 100.',
        daySets: [
          [18, 19, 18, 17, 18],
          [19, 20, 18, 17, 18],
          [20, 20, 18, 18, 18],
        ],
      },
      {
        week: 8,
        headline: '100 Pushups a Day',
        dailyGoal: 100,
        restSec: 90,
        description: 'Graduate to 100 pushups/day in 5 clean sets — or split across the day!',
        daySets: [
          [20, 20, 20, 20, 20],
          [22, 22, 18, 18, 20],
          [25, 22, 18, 15, 20],
        ],
      },
    ]
  ),

  builder: buildTrack(
    'builder',
    'Builder',
    '6-week ramp: 40 → 100/day',
    '11 – 20 max reps',
    [
      {
        week: 1,
        headline: 'Solid 40 Base',
        dailyGoal: 40,
        restSec: 60,
        description: 'Start with crisp 40-rep days to groove daily consistency.',
        daySets: [
          [8, 10, 7, 7, 8],
          [9, 10, 8, 8, 10],
          [10, 11, 8, 8, 11],
        ],
      },
      {
        week: 2,
        headline: 'Climbing to 55',
        dailyGoal: 55,
        restSec: 60,
        description: 'Step up set sizes while keeping 60-second rests.',
        daySets: [
          [11, 13, 10, 10, 11],
          [12, 13, 10, 10, 13],
          [13, 14, 11, 11, 13],
        ],
      },
      {
        week: 3,
        headline: '70-Rep Rhythm',
        dailyGoal: 70,
        restSec: 75,
        description: 'Strong mid-set endurance to hold form under fatigue.',
        daySets: [
          [15, 16, 13, 13, 13],
          [15, 17, 13, 13, 15],
          [16, 17, 14, 14, 15],
        ],
      },
      {
        week: 4,
        headline: '80-Rep Push',
        dailyGoal: 80,
        restSec: 75,
        description: 'Within one set of the 100 mark every session.',
        daySets: [
          [17, 18, 15, 15, 15],
          [18, 19, 15, 15, 16],
          [19, 19, 16, 16, 17],
        ],
      },
      {
        week: 5,
        headline: '90 & Breaking 100',
        dailyGoal: 90,
        restSec: 90,
        description: 'Strong 20-rep opening sets with a big max finisher.',
        daySets: [
          [19, 20, 17, 17, 17],
          [20, 21, 18, 17, 18],
          [21, 21, 18, 18, 19],
        ],
      },
      {
        week: 6,
        headline: '100 Pushups a Day',
        dailyGoal: 100,
        restSec: 90,
        description: 'Own 100 pushups/day in 5 clean sets and build an unstoppable streak.',
        daySets: [
          [22, 22, 20, 18, 18],
          [25, 22, 20, 18, 15],
          [25, 25, 20, 15, 15],
        ],
      },
    ]
  ),

  crusher: buildTrack(
    'crusher',
    'Crusher',
    '6-week density: 65 → 100 in 2–3 sets',
    '21+ max reps',
    [
      {
        week: 1,
        headline: '65-Rep Launch',
        dailyGoal: 65,
        restSec: 60,
        description: 'Dial in volume fast with 15+ rep sets.',
        daySets: [
          [14, 15, 12, 12, 12],
          [15, 17, 13, 12, 14],
          [17, 17, 14, 13, 15],
        ],
      },
      {
        week: 2,
        headline: '80-Rep Groove',
        dailyGoal: 80,
        restSec: 60,
        description: 'High-density sets with crisp 60-second rests.',
        daySets: [
          [18, 18, 15, 14, 15],
          [19, 19, 16, 15, 16],
          [20, 20, 16, 16, 16],
        ],
      },
      {
        week: 3,
        headline: 'First 100-Rep Days',
        dailyGoal: 100,
        restSec: 75,
        description: 'Cross the 100-pushup threshold across 5 disciplined sets.',
        daySets: [
          [22, 22, 18, 18, 20],
          [24, 22, 18, 18, 20],
          [25, 23, 18, 16, 20],
        ],
      },
      {
        week: 4,
        headline: '100 in 4 Sets',
        dailyGoal: 100,
        restSec: 75,
        description: 'Condense 100 pushups into 4 strong sets.',
        daySets: [
          [26, 26, 24, 24],
          [28, 26, 24, 22],
          [30, 26, 22, 22],
        ],
      },
      {
        week: 5,
        headline: '100 in 3 Sets',
        dailyGoal: 100,
        restSec: 90,
        description: 'Big unbroken sets: push into the 35+ rep zone.',
        daySets: [
          [35, 35, 30],
          [38, 34, 28],
          [40, 32, 28],
        ],
      },
      {
        week: 6,
        headline: '100-Day Mastery',
        dailyGoal: 100,
        restSec: 90,
        description: 'Two massive sets or 100+ daily streak mastery.',
        daySets: [
          [45, 35, 20],
          [50, 30, 20],
          [50, 50],
        ],
      },
    ]
  ),
};

export function recommendLevelFromMaxReps(maxReps: number): FitnessLevel {
  if (maxReps >= 21) return 'crusher';
  if (maxReps >= 11) return 'builder';
  if (maxReps >= 5) return 'starter';
  return 'beginner';
}

export function getQuickLogAmounts(dailyGoal: number): number[] {
  if (dailyGoal <= 25) return [1, 2, 3, 5, 10];
  if (dailyGoal <= 60) return [3, 5, 10, 15, 20];
  return [5, 10, 15, 20, 25];
}

export function getDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getRecentDateKeys(count: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - i);
    keys.push(getDateKey(dt));
  }
  return keys;
}
