import { IntervalStrip as CoreIntervalStrip } from '@running/workout-core';
import React, { useMemo } from 'react';
import type { WorkoutInterval } from '../data/c25kPlan';
import { PHASE_STYLES } from '../theme';

interface IntervalStripProps {
  intervals: WorkoutInterval[];
  totalDurationSec: number;
  height?: number;
  elapsedSec?: number;
  activeIndex?: number;
}

export const IntervalStrip: React.FC<IntervalStripProps> = ({
  intervals,
  totalDurationSec,
  height,
  elapsedSec,
  activeIndex,
}) => {
  const segments = useMemo(
    () =>
      intervals.map((seg) => ({
        id: seg.id,
        durationSec: seg.durationSec,
        color: PHASE_STYLES[seg.type].color,
      })),
    [intervals]
  );

  return (
    <CoreIntervalStrip
      segments={segments}
      totalDurationSec={totalDurationSec}
      height={height}
      elapsedSec={elapsedSec}
      activeIndex={activeIndex}
    />
  );
};
