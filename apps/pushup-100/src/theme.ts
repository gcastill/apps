import { COLORS as CORE_COLORS } from '@running/workout-core';

export const COLORS = {
  ...CORE_COLORS,
  accent: '#22C55E',
  accentSoft: 'rgba(34, 197, 94, 0.16)',
  rest: '#38BDF8',
  restSoft: 'rgba(56, 189, 248, 0.16)',
  gold: '#F59E0B',
  goldSoft: 'rgba(245, 158, 11, 0.16)',
} as const;
