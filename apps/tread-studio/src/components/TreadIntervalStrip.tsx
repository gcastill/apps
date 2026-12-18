import { IntervalStrip as CoreIntervalStrip } from '@running/workout-core';
import React, { useMemo } from 'react';
import type { TreadInterval } from '../data/types';
import { ZONE_STYLES } from '../theme';

interface TreadIntervalStripProps {
  intervals: TreadInterval[];
  totalDurationSec: number;
  height?: number;
  elapsedSec?: number;
  activeIndex?: number;
}

export const TreadIntervalStrip: React.FC<TreadIntervalStripProps> = ({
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
        color: ZONE_STYLES[seg.zone].color,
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
