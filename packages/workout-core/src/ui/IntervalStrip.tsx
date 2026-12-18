import React from 'react';
import { StyleSheet, View } from 'react-native';
import { COLORS } from './theme';

export interface StripSegment {
  id: string;
  durationSec: number;
  color: string;
}

export interface IntervalStripProps {
  segments: StripSegment[];
  totalDurationSec: number;
  height?: number;
  /** Optional elapsed seconds to highlight completed progress */
  elapsedSec?: number;
  /** Optional active interval index to emphasize */
  activeIndex?: number;
}

export const IntervalStrip: React.FC<IntervalStripProps> = ({
  segments,
  totalDurationSec,
  height = 10,
  elapsedSec,
  activeIndex,
}) => {
  const showProgress = typeof elapsedSec === 'number';
  let cumulative = 0;

  return (
    <View style={[styles.container, { height, borderRadius: height / 2 }]}>
      {segments.map((seg, idx) => {
        const start = cumulative;
        const end = cumulative + seg.durationSec;
        cumulative = end;

        const isActive = activeIndex === idx;

        let fillRatio = 1;
        if (showProgress && elapsedSec !== undefined) {
          if (elapsedSec >= end) {
            fillRatio = 1;
          } else if (elapsedSec <= start) {
            fillRatio = 0;
          } else {
            fillRatio = (elapsedSec - start) / Math.max(1, seg.durationSec);
          }
        }

        return (
          <View
            key={seg.id}
            style={[
              styles.segment,
              {
                flex: seg.durationSec / Math.max(1, totalDurationSec),
                marginRight: idx < segments.length - 1 ? 2 : 0,
                backgroundColor: showProgress ? COLORS.surfaceElevated : seg.color,
                opacity: showProgress ? 1 : 0.92,
                borderWidth: isActive ? 1 : 0,
                borderColor: isActive ? COLORS.white : 'transparent',
              },
            ]}
          >
            {showProgress ? (
              <View
                style={[
                  styles.segmentFill,
                  {
                    width: `${Math.round(fillRatio * 100)}%`,
                    backgroundColor: seg.color,
                  },
                ]}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    width: '100%',
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceSubtle,
  },
  segment: {
    height: '100%',
    overflow: 'hidden',
    borderRadius: 2,
  },
  segmentFill: {
    height: '100%',
  },
});
