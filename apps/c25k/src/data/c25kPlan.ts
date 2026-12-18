import type { BaseWorkout, BaseWorkoutInterval } from '@running/workout-core';
import { IntervalType } from '../theme';

export {
  formatClock,
  formatDurationHuman,
  formatDurationSpoken,
} from '@running/workout-core';

export interface WorkoutInterval extends BaseWorkoutInterval {
  type: IntervalType;
}

export interface WorkoutDay extends BaseWorkout<WorkoutInterval> {
  week: number; // 1..9
  day: number; // 1..3
  subtitle: string;
  summary: string;
  milestone?: string;
  runDurationSec: number;
  walkDurationSec: number;
}

export interface WeekPlan {
  week: number;
  headline: string;
  description: string;
  days: WorkoutDay[];
}

type RawSegment = [IntervalType, number];

function buildIntervals(workoutId: string, mainSegments: RawSegment[]): WorkoutInterval[] {
  const full: RawSegment[] = [
    ['warmup', 300],
    ...mainSegments,
    ['cooldown', 300],
  ];

  return full.map(([type, durationSec], index) => ({
    id: `${workoutId}-${index}`,
    type,
    durationSec,
    label:
      type === 'warmup'
        ? 'Warm-up Walk'
        : type === 'cooldown'
          ? 'Cool-down Walk'
          : type === 'run'
            ? 'Run'
            : 'Walk',
  }));
}

function repeatPattern(pattern: RawSegment[], times: number): RawSegment[] {
  const out: RawSegment[] = [];
  for (let i = 0; i < times; i++) {
    out.push(...pattern);
  }
  return out;
}

function createDay(
  week: number,
  day: number,
  subtitle: string,
  summary: string,
  mainSegments: RawSegment[],
  milestone?: string
): WorkoutDay {
  const id = `w${week}d${day}`;
  const intervals = buildIntervals(id, mainSegments);
  const totalDurationSec = intervals.reduce((acc, seg) => acc + seg.durationSec, 0);
  const runDurationSec = intervals
    .filter((seg) => seg.type === 'run')
    .reduce((acc, seg) => acc + seg.durationSec, 0);
  const walkDurationSec = intervals
    .filter((seg) => seg.type === 'walk')
    .reduce((acc, seg) => acc + seg.durationSec, 0);

  return {
    id,
    week,
    day,
    title: `Week ${week} · Day ${day}`,
    subtitle,
    summary,
    milestone,
    intervals,
    totalDurationSec,
    runDurationSec,
    walkDurationSec,
  };
}

const week1Main = repeatPattern(
  [
    ['run', 60],
    ['walk', 90],
  ],
  8
);

const week2Main = repeatPattern(
  [
    ['run', 90],
    ['walk', 120],
  ],
  6
);

const week3Main = repeatPattern(
  [
    ['run', 90],
    ['walk', 90],
    ['run', 180],
    ['walk', 180],
  ],
  2
);

const week4Main: RawSegment[] = [
  ['run', 180],
  ['walk', 90],
  ['run', 300],
  ['walk', 150],
  ['run', 180],
  ['walk', 90],
  ['run', 300],
];

export const C25K_PLAN: WeekPlan[] = [
  {
    week: 1,
    headline: 'Build the Habit',
    description: 'Short 60-second jogs paired with generous 90-second walks.',
    days: [1, 2, 3].map((day) =>
      createDay(
        1,
        day,
        '60s Run / 90s Walk × 8',
        'Alternate 60 seconds of easy jogging with 90 seconds of walking for 8 rounds.',
        week1Main,
        day === 1 ? 'First Step' : undefined
      )
    ),
  },
  {
    week: 2,
    headline: 'Extend Your Stride',
    description: 'Step up to 90-second jogs with 2-minute recovery walks.',
    days: [1, 2, 3].map((day) =>
      createDay(
        2,
        day,
        '90s Run / 2m Walk × 6',
        'Alternate 90 seconds of jogging with 2 minutes of walking for 6 rounds.',
        week2Main
      )
    ),
  },
  {
    week: 3,
    headline: 'First 3-Minute Runs',
    description: 'Mix 90-second and 3-minute jog intervals as your stamina climbs.',
    days: [1, 2, 3].map((day) =>
      createDay(
        3,
        day,
        '90s & 3m Intervals × 2',
        'Two rounds of: 90s run, 90s walk, 3m run, 3m walk.',
        week3Main
      )
    ),
  },
  {
    week: 4,
    headline: '5-Minute Milestones',
    description: 'Sixteen total minutes of running with shorter recovery breaks.',
    days: [1, 2, 3].map((day) =>
      createDay(
        4,
        day,
        '3m / 5m / 3m / 5m Runs',
        'Run 3m, walk 90s, run 5m, walk 2m 30s, run 3m, walk 90s, run 5m.',
        week4Main
      )
    ),
  },
  {
    week: 5,
    headline: 'The Breakthrough Week',
    description: 'Each workout progresses toward your first 20-minute non-stop run.',
    days: [
      createDay(
        5,
        1,
        '5m Run / 3m Walk × 3',
        'Three 5-minute runs separated by 3-minute walking recoveries.',
        [
          ['run', 300],
          ['walk', 180],
          ['run', 300],
          ['walk', 180],
          ['run', 300],
        ]
      ),
      createDay(
        5,
        2,
        '8m Run / 5m Walk / 8m Run',
        'Two 8-minute runs separated by a 5-minute recovery walk.',
        [
          ['run', 480],
          ['walk', 300],
          ['run', 480],
        ]
      ),
      createDay(
        5,
        3,
        '20m Continuous Run',
        'Jog steadily for 20 minutes without walking breaks. Keep an easy, conversational pace!',
        [['run', 1200]],
        '20-Min Milestone'
      ),
    ],
  },
  {
    week: 6,
    headline: 'Steady Endurance',
    description: 'Two final interval sessions before transitioning to continuous runs.',
    days: [
      createDay(
        6,
        1,
        '5m / 8m / 5m Runs',
        'Run 5m, walk 3m, run 8m, walk 3m, run 5m.',
        [
          ['run', 300],
          ['walk', 180],
          ['run', 480],
          ['walk', 180],
          ['run', 300],
        ]
      ),
      createDay(
        6,
        2,
        '10m Run / 3m Walk / 10m Run',
        'Two 10-minute runs separated by a brief 3-minute walk.',
        [
          ['run', 600],
          ['walk', 180],
          ['run', 600],
        ]
      ),
      createDay(
        6,
        3,
        '22m Continuous Run',
        'No more walking intervals from here on out — 22 minutes of steady running.',
        [['run', 1320]],
        'All Running Ahead'
      ),
    ],
  },
  {
    week: 7,
    headline: '25-Minute Consistency',
    description: 'Build aerobic confidence with three 25-minute continuous runs.',
    days: [1, 2, 3].map((day) =>
      createDay(
        7,
        day,
        '25m Continuous Run',
        'Jog continuously for 25 minutes at a comfortable, sustainable rhythm.',
        [['run', 1500]]
      )
    ),
  },
  {
    week: 8,
    headline: 'Almost There',
    description: 'Push past the 28-minute mark — you are nearly at 5K.',
    days: [1, 2, 3].map((day) =>
      createDay(
        8,
        day,
        '28m Continuous Run',
        'Steady 28-minute run. Focus on relaxed shoulders and smooth breathing.',
        [['run', 1680]]
      )
    ),
  },
  {
    week: 9,
    headline: '5K Graduation',
    description: 'Three full 30-minute runs to complete Couch to 5K!',
    days: [1, 2, 3].map((day) =>
      createDay(
        9,
        day,
        '30m Continuous Run',
        'Run continuously for 30 minutes. Celebrate how far you have come!',
        [['run', 1800]],
        day === 3 ? '5K Graduate' : undefined
      )
    ),
  },
];

export const ALL_WORKOUTS: WorkoutDay[] = C25K_PLAN.flatMap((w) => w.days);

export function getWorkoutById(id: string): WorkoutDay | undefined {
  return ALL_WORKOUTS.find((w) => w.id === id);
}
