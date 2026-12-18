import type { TreadZone } from '../theme';
import type {
  FormatClass,
  TreadInterval,
  TreadWorkout,
  WorkoutFocus,
} from './types';

interface RawSeg {
  zone: TreadZone;
  durationSec: number;
  incline?: number;
  label?: string;
  blockName?: string;
  cueNote?: string;
}

function buildWorkout(config: {
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  focus: WorkoutFocus;
  format: FormatClass;
  badge?: string;
  trackDistance?: boolean;
  segments: RawSeg[];
}): TreadWorkout {
  const intervals: TreadInterval[] = config.segments.map((seg, idx) => {
    const defaultLabel =
      seg.zone === 'allout'
        ? 'All Out'
        : seg.zone === 'push'
          ? 'Push'
          : seg.zone === 'base'
            ? 'Base'
            : seg.zone === 'wr'
              ? 'Walking Recovery'
              : seg.zone === 'warmup'
                ? 'Warm-up'
                : 'Cool-down';

    const label =
      seg.label ??
      (typeof seg.incline === 'number' && seg.incline > 1
        ? `${defaultLabel} @ ${seg.incline}%`
        : defaultLabel);

    return {
      id: `${config.id}-${idx}`,
      zone: seg.zone,
      durationSec: seg.durationSec,
      incline: seg.incline,
      label,
      blockName: seg.blockName,
      cueNote: seg.cueNote,
    };
  });

  const totalDurationSec = intervals.reduce((acc, s) => acc + s.durationSec, 0);

  return {
    id: config.id,
    title: config.title,
    subtitle: config.subtitle,
    summary: config.summary,
    focus: config.focus,
    format: config.format,
    badge: config.badge,
    trackDistance: config.trackDistance,
    intervals,
    totalDurationSec,
  };
}

function repeat(segs: RawSeg[], times: number): RawSeg[] {
  const out: RawSeg[] = [];
  for (let i = 0; i < times; i++) {
    out.push(...segs.map((s) => ({ ...s })));
  }
  return out;
}

// 1. Exact Orange Everest template from user's Reddit example
const everestAscent: RawSeg[] = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
].map((inc) => ({
  zone: inc >= 6 ? 'push' : 'base',
  durationSec: 60,
  incline: inc,
  label: `Climb @ ${inc}%`,
  blockName: inc === 15 ? 'Summit · 15%' : 'Ascent (2% → 15%)',
  cueNote: inc === 15 ? 'Summit! Hold steady at 15%' : `Step up to ${inc}%`,
}));

const everestDescent: RawSeg[] = [14, 12, 10, 8, 6, 4, 2, 1].map((inc) => ({
  zone: inc >= 6 ? 'push' : 'base',
  durationSec: 60,
  incline: inc,
  label: `Descent @ ${inc}%`,
  blockName: 'Descent (14% → 1%)',
  cueNote: `Drop to ${inc}% and build speed`,
}));

export const EVEREST_WORKOUT: TreadWorkout = buildWorkout({
  id: 'sig-everest-23',
  title: 'Orange Everest',
  subtitle: '23m Climb · 2% → 15% → 1% + 1m All Out',
  summary:
    'Try to accumulate as much distance as possible! Climb 1% every minute to the 15% summit, drop by 2% each minute on the way down, and finish with a 1-minute All Out.',
  focus: 'signature',
  format: '2g',
  badge: 'Benchmark',
  trackDistance: true,
  segments: [
    ...everestAscent,
    ...everestDescent,
    {
      zone: 'allout',
      durationSec: 60,
      incline: 1,
      label: 'Final All Out',
      blockName: 'Finish Line',
      cueNote: 'Empty the tank — record your distance!',
    },
  ],
});

export const CURATED_WORKOUTS: TreadWorkout[] = [
  EVEREST_WORKOUT,

  // 2G Endurance: 3-Block 2.5-Min Push Template (6m / 6m / 7.5m)
  buildWorkout({
    id: '2g-endurance-3block-push',
    title: '2.5-Min Push Blocks',
    subtitle: '22.5m · 3 Blocks (6m / 6m / 7.5m) · 4 All Outs',
    summary:
      'Three endurance tread blocks built around sustained 2.5-minute Pushes, long Base holds, and crisp 30-second All-Out finishers.',
    focus: 'endurance',
    format: '2g',
    badge: '2G · 3 Blocks',
    segments: [
      // Block 1 — 6 min
      { zone: 'base', durationSec: 180, blockName: 'Block 1 · 6 min' },
      { zone: 'push', durationSec: 150, blockName: 'Block 1 · 6 min' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 1 · 6 min' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Block Transition' },
      // Block 2 — 6 min
      { zone: 'base', durationSec: 90, blockName: 'Block 2 · 6 min' },
      { zone: 'push', durationSec: 150, blockName: 'Block 2 · 6 min' },
      { zone: 'base', durationSec: 90, blockName: 'Block 2 · 6 min' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 2 · 6 min' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Block Transition' },
      // Block 3 — 7.5 min
      { zone: 'push', durationSec: 150, blockName: 'Block 3 · 7.5 min' },
      { zone: 'base', durationSec: 180, blockName: 'Block 3 · 7.5 min' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 3 · 7.5 min' },
      { zone: 'wr', durationSec: 60, incline: 1, label: 'Walk', blockName: 'Block 3 · 7.5 min' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 3 · Finisher' },
    ],
  }),

  // Signature Benchmark: 12-Min Run for Distance
  buildWorkout({
    id: 'sig-rfd-12',
    title: '12-Min Run for Distance',
    subtitle: '12m Benchmark · Negative Split Pacing',
    summary:
      'Classic 12-minute distance benchmark with 2-minute pacing checkpoints so you start controlled and finish fast.',
    focus: 'signature',
    format: '3g',
    badge: 'Benchmark',
    trackDistance: true,
    segments: [
      { zone: 'warmup', durationSec: 120, incline: 1, blockName: 'Warm-up' },
      { zone: 'base', durationSec: 120, incline: 1, label: 'Miles 0–2m · Settled Pace', blockName: '12-Min RFD' },
      { zone: 'push', durationSec: 180, incline: 1, label: '2–5m · Conservative Push', blockName: '12-Min RFD' },
      { zone: 'push', durationSec: 180, incline: 1, label: '5–8m · Hold Strong', blockName: '12-Min RFD' },
      { zone: 'push', durationSec: 180, incline: 1, label: '8–11m · Add 0.2 mph', blockName: '12-Min RFD' },
      { zone: 'allout', durationSec: 60, incline: 1, label: 'Final Minute All Out', blockName: '12-Min RFD' },
      { zone: 'cooldown', durationSec: 120, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // 2G Endurance (23m)
  buildWorkout({
    id: '2g-endurance-pyramid',
    title: 'Rolling Base-to-Push Pyramid',
    subtitle: '23m · 2G Endurance · Active Base Recoveries',
    summary:
      'Build aerobic grit with climbing and descending Push intervals (1m → 2m → 3m → 2m → 1m) separated strictly by active Base recoveries.',
    focus: 'endurance',
    format: '2g',
    badge: '2G · 23m',
    segments: [
      { zone: 'warmup', durationSec: 120, incline: 1, blockName: 'Warm-up' },
      { zone: 'push', durationSec: 60, blockName: 'Block 1 · Ascend' },
      { zone: 'base', durationSec: 60, blockName: 'Block 1 · Ascend' },
      { zone: 'push', durationSec: 120, blockName: 'Block 1 · Ascend' },
      { zone: 'base', durationSec: 60, blockName: 'Block 1 · Ascend' },
      { zone: 'push', durationSec: 180, blockName: 'Block 1 · Peak Push' },
      { zone: 'base', durationSec: 90, blockName: 'Block 1 · Peak Push' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 1 · Peak Push' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Block Transition' },
      { zone: 'push', durationSec: 120, blockName: 'Block 2 · Descend' },
      { zone: 'base', durationSec: 60, blockName: 'Block 2 · Descend' },
      { zone: 'push', durationSec: 90, blockName: 'Block 2 · Descend' },
      { zone: 'base', durationSec: 60, blockName: 'Block 2 · Descend' },
      { zone: 'push', durationSec: 60, blockName: 'Block 2 · Descend' },
      { zone: 'allout', durationSec: 60, blockName: 'Block 2 · Finisher' },
      { zone: 'cooldown', durationSec: 120, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // 2G Strength (23m)
  buildWorkout({
    id: '2g-strength-hills',
    title: 'Triple Hill Climber',
    subtitle: '23m · 2G Strength · 4% → 6% → 8% Inclines',
    summary:
      'Three progressive strength blocks that build glute and leg power at 4%, 6%, and 8% incline before dropping to flat road for snappy All Outs.',
    focus: 'strength',
    format: '2g',
    badge: '2G · 23m',
    segments: [
      { zone: 'warmup', durationSec: 120, incline: 1, blockName: 'Warm-up' },
      { zone: 'push', durationSec: 90, incline: 4, blockName: 'Block 1 · 4% Hills' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 1 · 4% Hills' },
      { zone: 'push', durationSec: 90, incline: 5, blockName: 'Block 1 · 4% Hills' },
      { zone: 'allout', durationSec: 30, incline: 1, label: 'Flat Road All Out', blockName: 'Block 1 · 4% Hills' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Recovery' },
      { zone: 'push', durationSec: 90, incline: 6, blockName: 'Block 2 · 6% Hills' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 2 · 6% Hills' },
      { zone: 'push', durationSec: 90, incline: 7, blockName: 'Block 2 · 6% Hills' },
      { zone: 'allout', durationSec: 30, incline: 1, label: 'Flat Road All Out', blockName: 'Block 2 · 6% Hills' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Recovery' },
      { zone: 'push', durationSec: 60, incline: 8, blockName: 'Block 3 · 8% Summit' },
      { zone: 'base', durationSec: 60, incline: 4, blockName: 'Block 3 · 8% Summit' },
      { zone: 'push', durationSec: 60, incline: 6, blockName: 'Block 3 · 8% Summit' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 3 · 8% Summit' },
      { zone: 'allout', durationSec: 60, incline: 1, label: 'Final All Out', blockName: 'Block 3 · 8% Summit' },
      { zone: 'cooldown', durationSec: 120, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // 2G Power (23m)
  buildWorkout({
    id: '2g-power-sprints',
    title: 'All-Out Sprint Factory',
    subtitle: '23m · 2G Power · 9 All Outs + Crisp Recoveries',
    summary:
      'High-output Power template alternating 30s, 45s, and 60s All Outs with full Walking Recoveries so you can hit top speeds safely.',
    focus: 'power',
    format: '2g',
    badge: '2G · 23m',
    segments: [
      { zone: 'warmup', durationSec: 120, incline: 1, blockName: 'Warm-up' },
      ...repeat(
        [
          { zone: 'push', durationSec: 60, blockName: 'Block 1 · Push to AO' },
          { zone: 'allout', durationSec: 30, blockName: 'Block 1 · Push to AO' },
          { zone: 'wr', durationSec: 60, incline: 1, blockName: 'Block 1 · Push to AO' },
        ],
        3
      ),
      ...repeat(
        [
          { zone: 'allout', durationSec: 45, blockName: 'Block 2 · 45s Sprints' },
          { zone: 'wr', durationSec: 60, incline: 1, blockName: 'Block 2 · 45s Sprints' },
        ],
        3
      ),
      ...repeat(
        [
          { zone: 'allout', durationSec: 30, blockName: 'Block 3 · 30s Blitz' },
          { zone: 'wr', durationSec: 45, incline: 1, blockName: 'Block 3 · 30s Blitz' },
        ],
        3
      ),
      { zone: 'cooldown', durationSec: 120, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // 2G ESP (23m)
  buildWorkout({
    id: '2g-esp-trio',
    title: 'Classic ESP Trio',
    subtitle: '23m · Endurance · Strength · Power',
    summary:
      'The signature three-block OTF experience: Block 1 builds endurance, Block 2 hits 5% inclines, and Block 3 closes with rapid All Outs.',
    focus: 'esp',
    format: '2g',
    badge: '2G · 23m',
    segments: [
      { zone: 'warmup', durationSec: 120, incline: 1, blockName: 'Warm-up' },
      // Block 1: Endurance
      { zone: 'push', durationSec: 120, blockName: 'Block 1 · Endurance' },
      { zone: 'base', durationSec: 60, blockName: 'Block 1 · Endurance' },
      { zone: 'push', durationSec: 90, blockName: 'Block 1 · Endurance' },
      { zone: 'base', durationSec: 60, blockName: 'Block 1 · Endurance' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Transition' },
      // Block 2: Strength
      { zone: 'push', durationSec: 60, incline: 4, blockName: 'Block 2 · Strength' },
      { zone: 'base', durationSec: 60, incline: 2, blockName: 'Block 2 · Strength' },
      { zone: 'push', durationSec: 60, incline: 6, blockName: 'Block 2 · Strength' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 2 · Strength' },
      { zone: 'allout', durationSec: 30, incline: 1, blockName: 'Block 2 · Strength' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Transition' },
      // Block 3: Power
      ...repeat(
        [
          { zone: 'allout', durationSec: 30, blockName: 'Block 3 · Power' },
          { zone: 'wr', durationSec: 45, incline: 1, blockName: 'Block 3 · Power' },
        ],
        3
      ),
      { zone: 'allout', durationSec: 45, blockName: 'Block 3 · Finisher' },
      { zone: 'cooldown', durationSec: 120, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // 3G Express: Power (14m)
  buildWorkout({
    id: '3g-power-14',
    title: '3G Speed Surge',
    subtitle: '14m · 3G Power · Fast & Punchy',
    summary:
      'Short on time? One tight 14-minute 3G block mixing 1-minute Pushes and explosive 30-second All Outs.',
    focus: 'power',
    format: '3g',
    badge: '3G · 14m',
    segments: [
      { zone: 'warmup', durationSec: 90, incline: 1, blockName: 'Warm-up' },
      ...repeat(
        [
          { zone: 'push', durationSec: 60, blockName: 'Block 1 · Speed' },
          { zone: 'base', durationSec: 45, blockName: 'Block 1 · Speed' },
          { zone: 'allout', durationSec: 30, blockName: 'Block 1 · Speed' },
          { zone: 'wr', durationSec: 45, incline: 1, blockName: 'Block 1 · Speed' },
        ],
        3
      ),
      { zone: 'allout', durationSec: 45, blockName: 'Finisher' },
      { zone: 'cooldown', durationSec: 90, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // 3G Express: Strength (14m)
  buildWorkout({
    id: '3g-strength-14',
    title: '3G Rolling Hills',
    subtitle: '14m · 3G Strength · 3% → 7% Climb',
    summary:
      'Two focused incline blocks built for Power Walkers and hill runners alike.',
    focus: 'strength',
    format: '3g',
    badge: '3G · 14m',
    segments: [
      { zone: 'warmup', durationSec: 90, incline: 1, blockName: 'Warm-up' },
      { zone: 'base', durationSec: 60, incline: 3, blockName: 'Hill Block 1' },
      { zone: 'push', durationSec: 60, incline: 5, blockName: 'Hill Block 1' },
      { zone: 'push', durationSec: 60, incline: 7, blockName: 'Hill Block 1' },
      { zone: 'wr', durationSec: 60, incline: 1, blockName: 'Recovery' },
      { zone: 'push', durationSec: 90, incline: 6, blockName: 'Hill Block 2' },
      { zone: 'base', durationSec: 60, incline: 4, blockName: 'Hill Block 2' },
      { zone: 'push', durationSec: 60, incline: 2, blockName: 'Hill Block 2' },
      { zone: 'allout', durationSec: 45, incline: 1, blockName: 'Flat Road Finisher' },
      { zone: 'cooldown', durationSec: 90, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // Tread 50: 35m Distance Builder
  buildWorkout({
    id: 't50-endurance-35',
    title: 'Tread 50 · Distance Builder',
    subtitle: '35m · 4 Progressive Endurance Blocks',
    summary:
      'Extended Tread 50 session with four rhythmic blocks and structured walking recoveries to stack serious miles.',
    focus: 'endurance',
    format: 'tread50',
    badge: 'Tread 50 · 35m',
    trackDistance: true,
    segments: [
      { zone: 'warmup', durationSec: 180, incline: 1, blockName: 'Warm-up' },
      // Block 1 (6.5m)
      { zone: 'base', durationSec: 90, blockName: 'Block 1 · Aerobic Groove' },
      { zone: 'push', durationSec: 120, blockName: 'Block 1 · Aerobic Groove' },
      { zone: 'base', durationSec: 60, blockName: 'Block 1 · Aerobic Groove' },
      { zone: 'push', durationSec: 90, blockName: 'Block 1 · Aerobic Groove' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 1 · Aerobic Groove' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Recovery' },
      // Block 2 (7m)
      { zone: 'push', durationSec: 150, blockName: 'Block 2 · Long Pushes' },
      { zone: 'base', durationSec: 90, blockName: 'Block 2 · Long Pushes' },
      { zone: 'push', durationSec: 150, blockName: 'Block 2 · Long Pushes' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 2 · Long Pushes' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Recovery' },
      // Block 3 (6.5m)
      { zone: 'base', durationSec: 60, incline: 3, blockName: 'Block 3 · Rolling Tempo' },
      { zone: 'push', durationSec: 90, incline: 3, blockName: 'Block 3 · Rolling Tempo' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 3 · Rolling Tempo' },
      { zone: 'push', durationSec: 120, incline: 1, blockName: 'Block 3 · Rolling Tempo' },
      { zone: 'allout', durationSec: 60, incline: 1, blockName: 'Block 3 · Rolling Tempo' },
      { zone: 'wr', durationSec: 90, incline: 1, blockName: 'Recovery' },
      // Block 4 (4.5m)
      { zone: 'push', durationSec: 90, blockName: 'Block 4 · Negative Split' },
      { zone: 'base', durationSec: 60, blockName: 'Block 4 · Negative Split' },
      { zone: 'push', durationSec: 60, blockName: 'Block 4 · Negative Split' },
      { zone: 'allout', durationSec: 60, blockName: 'Block 4 · Finisher' },
      { zone: 'cooldown', durationSec: 180, incline: 1, blockName: 'Cool-down' },
    ],
  }),

  // Tread 50: 45m Full Studio Session
  buildWorkout({
    id: 't50-esp-45',
    title: 'Tread 50 · Full Studio ESP',
    subtitle: '45m · Endurance → Strength → Power → Blitz',
    summary:
      'A complete 45-minute Tread 50 class experience with four themed blocks covering long pushes, climbs, and All-Out finishers.',
    focus: 'esp',
    format: 'tread50',
    badge: 'Tread 50 · 45m',
    trackDistance: true,
    segments: [
      { zone: 'warmup', durationSec: 240, incline: 1, blockName: 'Warm-up' },
      // Block 1: Endurance (8.5m)
      { zone: 'push', durationSec: 150, blockName: 'Block 1 · Endurance' },
      { zone: 'base', durationSec: 90, blockName: 'Block 1 · Endurance' },
      { zone: 'push', durationSec: 150, blockName: 'Block 1 · Endurance' },
      { zone: 'base', durationSec: 90, blockName: 'Block 1 · Endurance' },
      { zone: 'allout', durationSec: 30, blockName: 'Block 1 · Endurance' },
      { zone: 'wr', durationSec: 120, incline: 1, blockName: 'Recovery' },
      // Block 2: Strength (8.5m)
      { zone: 'push', durationSec: 90, incline: 4, blockName: 'Block 2 · Strength' },
      { zone: 'base', durationSec: 60, incline: 2, blockName: 'Block 2 · Strength' },
      { zone: 'push', durationSec: 90, incline: 6, blockName: 'Block 2 · Strength' },
      { zone: 'base', durationSec: 60, incline: 2, blockName: 'Block 2 · Strength' },
      { zone: 'push', durationSec: 90, incline: 8, blockName: 'Block 2 · Strength' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 2 · Strength' },
      { zone: 'allout', durationSec: 60, incline: 1, blockName: 'Block 2 · Strength' },
      { zone: 'wr', durationSec: 120, incline: 1, blockName: 'Recovery' },
      // Block 3: Power (7m)
      ...repeat(
        [
          { zone: 'push', durationSec: 60, blockName: 'Block 3 · Power' },
          { zone: 'allout', durationSec: 30, blockName: 'Block 3 · Power' },
          { zone: 'wr', durationSec: 60, incline: 1, blockName: 'Block 3 · Power' },
        ],
        3
      ),
      { zone: 'wr', durationSec: 60, incline: 1, blockName: 'Recovery' },
      // Block 4: Final ESP Ladder (7m)
      { zone: 'push', durationSec: 90, incline: 3, blockName: 'Block 4 · Finisher' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 4 · Finisher' },
      { zone: 'push', durationSec: 60, incline: 5, blockName: 'Block 4 · Finisher' },
      { zone: 'base', durationSec: 60, incline: 1, blockName: 'Block 4 · Finisher' },
      { zone: 'allout', durationSec: 45, incline: 1, blockName: 'Block 4 · Finisher' },
      { zone: 'wr', durationSec: 45, incline: 1, blockName: 'Block 4 · Finisher' },
      { zone: 'allout', durationSec: 60, incline: 1, blockName: 'Block 4 · Last All Out' },
      { zone: 'cooldown', durationSec: 240, incline: 1, blockName: 'Cool-down' },
    ],
  }),
];
