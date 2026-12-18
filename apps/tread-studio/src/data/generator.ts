import { formatDurationHuman } from '@running/workout-core';
import type { TreadZone } from '../theme';
import type {
  FormatClass,
  TreadInterval,
  TreadWorkout,
  WorkoutFocus,
} from './types';

export type GeneratorFocus = 'endurance' | 'strength' | 'power' | 'esp';
export type GeneratorDuration = 14 | 23 | 35 | 45;

interface RawPiece {
  zone: TreadZone;
  durationSec: number;
  incline?: number;
  blockName: string;
}

function pick<T>(arr: T[], seed: number): T {
  const idx = Math.abs(seed) % arr.length;
  return arr[idx];
}

function buildEnduranceBlock(
  blockName: string,
  targetSec: number,
  seed: number
): RawPiece[] {
  const out: RawPiece[] = [];
  let acc = 0;
  const pushOptions = [90, 120, 150, 180];
  let step = 0;

  while (acc + 120 < targetSec) {
    const pushSec = pick(pushOptions, seed + step);
    const baseSec = pushSec >= 150 ? 90 : 60;
    if (acc + pushSec + baseSec + 30 > targetSec) break;
    out.push({ zone: 'push', durationSec: pushSec, blockName });
    out.push({ zone: 'base', durationSec: baseSec, blockName });
    acc += pushSec + baseSec;
    step++;
  }

  const remaining = targetSec - acc;
  if (remaining >= 90) {
    out.push({ zone: 'push', durationSec: remaining - 30, blockName });
    out.push({ zone: 'allout', durationSec: 30, blockName });
  } else if (remaining >= 30) {
    out.push({ zone: 'allout', durationSec: remaining, blockName });
  }
  return out;
}

function buildStrengthBlock(
  blockName: string,
  targetSec: number,
  seed: number
): RawPiece[] {
  const out: RawPiece[] = [];
  let acc = 0;
  const hillLadders = [
    [4, 5, 6],
    [3, 5, 7],
    [4, 6, 8],
    [6, 5, 4],
  ];
  const inclines = pick(hillLadders, seed);
  let step = 0;

  while (acc + 120 < targetSec) {
    const inc = inclines[step % inclines.length];
    const climbSec = pick([60, 90], seed + step);
    const recSec = 60;
    if (acc + climbSec + recSec + 30 > targetSec) break;
    out.push({ zone: 'push', durationSec: climbSec, incline: inc, blockName });
    out.push({ zone: 'base', durationSec: recSec, incline: 1, blockName });
    acc += climbSec + recSec;
    step++;
  }

  const remaining = targetSec - acc;
  if (remaining >= 90) {
    out.push({
      zone: 'push',
      durationSec: remaining - 30,
      incline: inclines[0],
      blockName,
    });
    out.push({ zone: 'allout', durationSec: 30, incline: 1, blockName });
  } else if (remaining >= 30) {
    out.push({ zone: 'allout', durationSec: remaining, incline: 1, blockName });
  }
  return out;
}

function buildPowerBlock(
  blockName: string,
  targetSec: number,
  seed: number
): RawPiece[] {
  const out: RawPiece[] = [];
  let acc = 0;
  const pattern = seed % 2 === 0 ? 'push-ao' : 'sprint-repeat';

  while (acc + 90 <= targetSec) {
    if (pattern === 'push-ao' && acc + 150 <= targetSec) {
      out.push({ zone: 'push', durationSec: 60, blockName });
      out.push({ zone: 'allout', durationSec: 30, blockName });
      out.push({ zone: 'wr', durationSec: 60, incline: 1, blockName });
      acc += 150;
    } else {
      const aoSec = pick([30, 45], seed + out.length);
      const wrSec = aoSec === 45 ? 60 : 45;
      if (acc + aoSec + wrSec > targetSec) break;
      out.push({ zone: 'allout', durationSec: aoSec, blockName });
      out.push({ zone: 'wr', durationSec: wrSec, incline: 1, blockName });
      acc += aoSec + wrSec;
    }
  }

  const remaining = targetSec - acc;
  if (remaining >= 30) {
    out.push({ zone: 'allout', durationSec: Math.min(60, remaining), blockName });
  }
  return out;
}

export function generateDailyWorkout(
  focus: GeneratorFocus,
  durationMin: GeneratorDuration,
  seed = Date.now()
): TreadWorkout {
  const warmupSec = durationMin >= 35 ? 180 : durationMin === 14 ? 90 : 120;
  const cooldownSec = warmupSec;
  const wrBetweenBlocks = durationMin === 14 ? 60 : 90;
  const blockCount =
    durationMin === 14 ? 2 : durationMin === 23 ? 3 : durationMin === 35 ? 4 : 4;

  const workingTotalSec =
    durationMin * 60 - warmupSec - cooldownSec - wrBetweenBlocks * (blockCount - 1);
  const perBlockSec = Math.max(
    180,
    Math.round(workingTotalSec / blockCount / 30) * 30
  );

  const pieces: RawPiece[] = [
    { zone: 'warmup', durationSec: warmupSec, incline: 1, blockName: 'Warm-up' },
  ];

  const espOrder: Array<'endurance' | 'strength' | 'power'> = [
    'endurance',
    'strength',
    'power',
    'power',
  ];

  for (let b = 0; b < blockCount; b++) {
    const blockFocus = focus === 'esp' ? espOrder[b % espOrder.length] : focus;
    const focusTitle =
      blockFocus === 'endurance'
        ? 'Endurance'
        : blockFocus === 'strength'
          ? 'Strength'
          : 'Power';
    const blockLabel = `Block ${b + 1} · ${focusTitle}`;

    const blockSegs =
      blockFocus === 'endurance'
        ? buildEnduranceBlock(blockLabel, perBlockSec, seed + b * 7)
        : blockFocus === 'strength'
          ? buildStrengthBlock(blockLabel, perBlockSec, seed + b * 7)
          : buildPowerBlock(blockLabel, perBlockSec, seed + b * 7);

    pieces.push(...blockSegs);

    if (b < blockCount - 1) {
      pieces.push({
        zone: 'wr',
        durationSec: wrBetweenBlocks,
        incline: 1,
        blockName: 'Block Transition',
      });
    }
  }

  pieces.push({
    zone: 'cooldown',
    durationSec: cooldownSec,
    incline: 1,
    blockName: 'Cool-down',
  });

  const id = `gen-${focus}-${durationMin}-${seed}`;
  const intervals: TreadInterval[] = pieces.map((p, idx) => {
    const baseLabel =
      p.zone === 'allout'
        ? 'All Out'
        : p.zone === 'push'
          ? 'Push'
          : p.zone === 'base'
            ? 'Base'
            : p.zone === 'wr'
              ? 'Walking Recovery'
              : p.zone === 'warmup'
                ? 'Warm-up'
                : 'Cool-down';

    return {
      id: `${id}-${idx}`,
      zone: p.zone,
      durationSec: p.durationSec,
      incline: p.incline,
      label:
        typeof p.incline === 'number' && p.incline > 1
          ? `${baseLabel} @ ${p.incline}%`
          : baseLabel,
      blockName: p.blockName,
    };
  });

  const totalDurationSec = intervals.reduce((acc, s) => acc + s.durationSec, 0);
  const format: FormatClass =
    durationMin === 14 ? '3g' : durationMin === 23 ? '2g' : 'tread50';

  const titles: Record<GeneratorFocus, string[]> = {
    endurance: ['Aerobic Engine', 'Rolling Tempo', 'Steady Climb & Flow'],
    strength: ['Incline Grinder', 'Ridge Runner', 'Power Hills'],
    power: ['Speed Ignition', 'Sprint Voltage', 'All-Out Surge'],
    esp: ['Studio ESP Mix', 'Total Tread Mix', 'Triple Threat ESP'],
  };

  const focusName: WorkoutFocus = focus;

  return {
    id,
    title: pick(titles[focus], seed),
    subtitle: `${formatDurationHuman(totalDurationSec)} · ${blockCount} Blocks · ${focus.toUpperCase()}`,
    summary: `Freshly generated ${durationMin}-minute ${focus.toUpperCase()} treadmill template with ${blockCount} coached blocks. Shuffle again anytime or save it to your library.`,
    focus: focusName,
    format,
    badge: 'Daily Shuffle',
    intervals,
    totalDurationSec,
  };
}
