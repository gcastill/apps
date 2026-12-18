export { COLORS } from '@running/workout-core';

export type IntervalType = 'warmup' | 'run' | 'walk' | 'cooldown';

export const PHASE_STYLES: Record<
  IntervalType,
  {
    label: string;
    shortLabel: string;
    color: string;
    softBg: string;
    glowBg: string;
    cueAction: string;
  }
> = {
  warmup: {
    label: 'WARM UP',
    shortLabel: 'Warm-up',
    color: '#F59E0B',
    softBg: 'rgba(245, 158, 11, 0.16)',
    glowBg: '#1F180D',
    cueAction: 'Start your brisk warm-up walk',
  },
  run: {
    label: 'RUN',
    shortLabel: 'Run',
    color: '#FF5A36',
    softBg: 'rgba(255, 90, 54, 0.18)',
    glowBg: '#241214',
    cueAction: 'Start jogging',
  },
  walk: {
    label: 'WALK',
    shortLabel: 'Walk',
    color: '#10B981',
    softBg: 'rgba(16, 185, 129, 0.16)',
    glowBg: '#0C1E1B',
    cueAction: 'Slow down to a walk',
  },
  cooldown: {
    label: 'COOL DOWN',
    shortLabel: 'Cool-down',
    color: '#38BDF8',
    softBg: 'rgba(56, 189, 248, 0.16)',
    glowBg: '#0D1B2A',
    cueAction: 'Great work! Time for your cool-down walk',
  },
};
