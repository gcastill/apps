import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { COLORS } from './theme';

export interface CircularTimerProps {
  size?: number;
  strokeWidth?: number;
  progress: number; // 0..1
  accentColor: string;
  phaseLabel: string;
  timeText: string;
  subLabel: string;
  detailText?: string;
}

export const CircularTimer: React.FC<CircularTimerProps> = ({
  size = 264,
  strokeWidth = 14,
  progress,
  accentColor,
  phaseLabel,
  timeText,
  subLabel,
  detailText,
}) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedProgress = Math.min(1, Math.max(0, progress));
  const strokeDashoffset = circumference * (1 - clampedProgress);
  const center = size / 2;

  return (
    <View style={[styles.wrapper, { width: size, height: size }]}>
      <Svg width={size} height={size} style={styles.svg}>
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={COLORS.surfaceElevated}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={accentColor}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          transform={`rotate(-90 ${center} ${center})`}
        />
      </Svg>

      <View style={styles.centerContent}>
        <View style={[styles.phasePill, { backgroundColor: `${accentColor}26` }]}>
          <View style={[styles.phaseDot, { backgroundColor: accentColor }]} />
          <Text style={[styles.phaseText, { color: accentColor }]}>{phaseLabel}</Text>
        </View>

        <Text style={styles.clockText} adjustsFontSizeToFit numberOfLines={1}>
          {timeText}
        </Text>

        {detailText ? (
          <Text
            style={[styles.detailText, { color: accentColor }]}
            numberOfLines={1}
          >
            {detailText}
          </Text>
        ) : null}

        <Text style={styles.subLabel} numberOfLines={1}>
          {subLabel}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  svg: {
    position: 'absolute',
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  phasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 10,
  },
  phaseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 7,
  },
  phaseText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  clockText: {
    fontSize: 58,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
    letterSpacing: -1.5,
  },
  detailText: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: '800',
  },
  subLabel: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
});
