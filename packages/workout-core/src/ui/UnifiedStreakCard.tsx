import { Ionicons } from '@expo/vector-icons';
import type { UnifiedStreakSummary } from '@gcastill/app-core';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS } from './theme';

export interface UnifiedStreakCardProps {
  streak: UnifiedStreakSummary | null;
  onUpdateRestDays: (restDays: number[]) => void | Promise<void>;
  accentColor?: string;
}

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export const UnifiedStreakCard: React.FC<UnifiedStreakCardProps> = ({
  streak,
  onUpdateRestDays,
  accentColor = COLORS.accent,
}) => {
  const restDays = streak?.restDays ?? [];

  const handleToggleDay = (dayIdx: number) => {
    const next = restDays.includes(dayIdx)
      ? restDays.filter((d) => d !== dayIdx)
      : [...restDays, dayIdx].sort((a, b) => a - b);
    // Prevent selecting all 7 days as recovery days
    if (next.length >= 7) return;
    void onUpdateRestDays(next);
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="flame" size={18} color={accentColor} />
          <Text style={styles.title}>All-App Streak &amp; Recovery</Text>
        </View>
      </View>

      <View style={styles.statsBox}>
        <View style={styles.statCol}>
          <Text style={[styles.statNum, { color: accentColor }]}>
            {streak?.currentStreakDays ?? 0}d
          </Text>
          <Text style={styles.statLbl}>Current</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.statCol}>
          <Text style={styles.statNum}>{streak?.longestStreakDays ?? 0}d</Text>
          <Text style={styles.statLbl}>Best</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.statCol}>
          <Text style={[styles.statNum, { color: COLORS.success }]}>
            {streak?.totalWorkouts ?? 0}
          </Text>
          <Text style={styles.statLbl}>Workouts</Text>
        </View>
      </View>

      <View style={styles.restHeader}>
        <Text style={styles.restTitle}>Recovery Days</Text>
        <Text style={styles.restHint}>Won’t break your streak</Text>
      </View>

      <View style={styles.dayRow}>
        {DAY_LABELS.map((lbl, idx) => {
          const active = restDays.includes(idx);
          return (
            <Pressable
              key={idx}
              onPress={() => handleToggleDay(idx)}
              style={[
                styles.dayChip,
                active && {
                  backgroundColor: `${accentColor}26`,
                  borderColor: accentColor,
                },
              ]}
            >
              <Text
                style={[
                  styles.dayChipText,
                  active && { color: accentColor },
                ]}
              >
                {lbl}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  statsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
  },
  statNum: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  statLbl: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  divider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border,
  },
  restHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  restTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  restHint: {
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  dayRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dayChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dayChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
});
