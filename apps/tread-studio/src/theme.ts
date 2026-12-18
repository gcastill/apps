import { COLORS as CORE_COLORS } from '@running/workout-core';

export const COLORS = {
  ...CORE_COLORS,
  accent: '#FF6B1A',
  accentSoft: 'rgba(255, 107, 26, 0.18)',
} as const;

export type TreadZone =
  | 'warmup'
  | 'wr'
  | 'base'
  | 'push'
  | 'allout'
  | 'cooldown';

export const ZONE_STYLES: Record<
  TreadZone,
  {
    label: string;
    shortLabel: string;
    color: string;
    softBg: string;
    glowBg: string;
    spokenName: string;
  }
> = {
  warmup: {
    label: 'WARM UP',
    shortLabel: 'Warm-up',
    color: '#94A3B8',
    softBg: 'rgba(148, 163, 184, 0.16)',
    glowBg: '#121824',
    spokenName: 'Warm up',
  },
  wr: {
    label: 'WALKING RECOVERY',
    shortLabel: 'WR',
    color: '#38BDF8',
    softBg: 'rgba(56, 189, 248, 0.16)',
    glowBg: '#0C1A29',
    spokenName: 'Walking recovery',
  },
  base: {
    label: 'BASE',
    shortLabel: 'Base',
    color: '#22C55E',
    softBg: 'rgba(34, 197, 94, 0.16)',
    glowBg: '#0C1F16',
    spokenName: 'Base pace',
  },
  push: {
    label: 'PUSH',
    shortLabel: 'Push',
    color: '#FF6B1A',
    softBg: 'rgba(255, 107, 26, 0.20)',
    glowBg: '#26150B',
    spokenName: 'Push pace',
  },
  allout: {
    label: 'ALL OUT',
    shortLabel: 'All Out',
    color: '#EF4444',
    softBg: 'rgba(239, 68, 68, 0.20)',
    glowBg: '#290E12',
    spokenName: 'All out',
  },
  cooldown: {
    label: 'COOL DOWN',
    shortLabel: 'Cool-down',
    color: '#818CF8',
    softBg: 'rgba(129, 140, 248, 0.16)',
    glowBg: '#13142B',
    spokenName: 'Cool down',
  },
};
