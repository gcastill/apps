import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  PUSHUP_TRACKS,
  recommendLevelFromMaxReps,
  type FitnessLevel,
  type PushupWorkoutDay,
} from '../data/pushupPlan';
import type {
  CompletedPlanDaysMap,
  PushupProfile,
} from '../storage/pushupStorage';
import { COLORS } from '../theme';

interface ProgramScreenProps {
  profile: PushupProfile;
  nextWorkoutId: string;
  completedDays: CompletedPlanDaysMap;
  onSelectLevel: (level: FitnessLevel) => void;
  onLogMaxTest: (reps: number, recommended: FitnessLevel) => void;
  onStartWorkout: (workout: PushupWorkoutDay) => void;
  onToggleDayComplete: (dayId: string) => void;
}

const LEVELS: FitnessLevel[] = ['beginner', 'starter', 'builder', 'crusher'];

export const ProgramScreen: React.FC<ProgramScreenProps> = ({
  profile,
  nextWorkoutId,
  completedDays,
  onSelectLevel,
  onLogMaxTest,
  onStartWorkout,
  onToggleDayComplete,
}) => {
  const [maxInput, setMaxInput] = useState('');
  const track = PUSHUP_TRACKS[profile.level];

  const handleSaveMaxTest = () => {
    const reps = parseInt(maxInput, 10);
    if (Number.isNaN(reps) || reps < 0) {
      Alert.alert(
        'Enter a number',
        'Type how many clean standard pushups you can do in 1 unbroken set (0 is totally fine!).'
      );
      return;
    }
    const rec = recommendLevelFromMaxReps(reps);
    onLogMaxTest(reps, rec);
    setMaxInput('');
    Alert.alert(
      'Placement Updated!',
      `Logged ${reps} max reps and placed you on the ${PUSHUP_TRACKS[rec].title} track (${PUSHUP_TRACKS[rec].subtitle}).`
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Text style={styles.title}>{track.weeks.length}-Week Plan</Text>
        <Text style={styles.subtitle}>{track.subtitle}</Text>
      </View>

      {/* Level Switcher (2x2 grid) */}
      <View style={styles.levelGrid}>
        {LEVELS.map((lvl) => {
          const item = PUSHUP_TRACKS[lvl];
          const active = profile.level === lvl;
          return (
            <Pressable
              key={lvl}
              style={[styles.levelCard, active && styles.levelCardActive]}
              onPress={() => onSelectLevel(lvl)}
            >
              <Text
                style={[styles.levelTitle, active && styles.levelTitleActive]}
              >
                {item.title}
              </Text>
              <Text style={styles.levelRange}>{item.testRange}</Text>
              <Text style={styles.levelWeeks}>{item.weeks.length} wks</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Max-Rep Placement Test */}
      <View style={styles.testCard}>
        <View style={styles.testHeader}>
          <Ionicons name="fitness-outline" size={18} color={COLORS.accent} />
          <Text style={styles.testTitle}>Initial Max-Rep Test</Text>
          {profile.maxRepTestBest ? (
            <Text style={styles.testBest}>Best: {profile.maxRepTestBest}</Text>
          ) : null}
        </View>
        <Text style={styles.testHint}>
          Do 1 unbroken set of clean pushups to failure and enter your count to auto-pick your track.
        </Text>
        <View style={styles.testInputRow}>
          <TextInput
            style={styles.testInput}
            keyboardType="number-pad"
            placeholder="e.g. 14"
            placeholderTextColor={COLORS.textMuted}
            value={maxInput}
            onChangeText={setMaxInput}
          />
          <Pressable style={styles.testSaveBtn} onPress={handleSaveMaxTest}>
            <Text style={styles.testSaveText}>Set Level</Text>
          </Pressable>
        </View>
      </View>

      {/* 6 Weeks */}
      {track.weeks.map((week) => {
        const doneCount = week.days.filter((d) => Boolean(completedDays[d.id])).length;
        return (
          <View key={week.week} style={styles.weekSection}>
            <View style={styles.weekHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.weekEyebrow}>
                  WEEK {week.week} · GOAL {week.dailyGoal}/DAY
                </Text>
                <Text style={styles.weekHeadline}>{week.headline}</Text>
              </View>
              <View
                style={[
                  styles.weekProgressPill,
                  doneCount === 3 && styles.weekProgressPillDone,
                ]}
              >
                <Text
                  style={[
                    styles.weekProgressText,
                    doneCount === 3 && { color: COLORS.accent },
                  ]}
                >
                  {doneCount}/3
                </Text>
              </View>
            </View>
            <Text style={styles.weekDesc}>{week.description}</Text>
            {week.suggestedForm ? (
              <Text style={styles.suggestedFormText}>
                Recommended form: {week.suggestedForm}
              </Text>
            ) : null}

            <View style={styles.daysStack}>
              {week.days.map((day) => {
                const isDone = Boolean(completedDays[day.id]);
                const isNext = day.id === nextWorkoutId;

                return (
                  <Pressable
                    key={day.id}
                    style={({ pressed }) => [
                      styles.dayCard,
                      isNext && styles.dayCardNext,
                      pressed && { opacity: 0.86 },
                    ]}
                    onPress={() => onStartWorkout(day)}
                  >
                    <View style={styles.dayTopRow}>
                      <View style={styles.dayTitleGroup}>
                        <Text style={styles.dayTitle}>Day {day.day}</Text>
                        {isNext ? (
                          <View style={styles.nextPill}>
                            <Text style={styles.nextPillText}>NEXT</Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={styles.dayRight}>
                        <Text style={styles.dayTotal}>{day.totalReps}+ reps</Text>
                        <Pressable
                          hitSlop={10}
                          onPress={(e) => {
                            e.stopPropagation();
                            onToggleDayComplete(day.id);
                          }}
                          style={[
                            styles.checkBtn,
                            isDone && styles.checkBtnDone,
                          ]}
                        >
                          <Ionicons
                            name={isDone ? 'checkmark' : 'ellipse-outline'}
                            size={15}
                            color={isDone ? COLORS.white : COLORS.textMuted}
                          />
                        </Pressable>
                      </View>
                    </View>

                    <Text style={styles.setsString}>
                      Sets:{' '}
                      {day.sets
                        .map((s, idx) =>
                          idx === day.sets.length - 1 && day.finalSetIsMax
                            ? `${s}+`
                            : `${s}`
                        )
                        .join(' · ')}{' '}
                      ({day.restSec}s rest)
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 38,
    gap: 16,
  },
  header: {
    marginBottom: 2,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  levelGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  levelCard: {
    width: '48.5%',
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  levelCardActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  levelTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  levelTitleActive: {
    color: COLORS.accent,
  },
  levelRange: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  levelWeeks: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 4,
    fontWeight: '700',
  },
  suggestedFormText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.rest,
    marginTop: -2,
  },
  testCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  testHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  testTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
    flex: 1,
  },
  testBest: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.gold,
  },
  testHint: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 6,
    lineHeight: 17,
  },
  testInputRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  testInput: {
    flex: 1,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  testSaveBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  testSaveText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.white,
  },
  weekSection: {
    gap: 8,
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: COLORS.accent,
  },
  weekHeadline: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  weekDesc: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  weekProgressPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  weekProgressPillDone: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  weekProgressText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textSecondary,
  },
  daysStack: {
    gap: 9,
    marginTop: 2,
  },
  dayCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dayCardNext: {
    borderColor: COLORS.accent,
  },
  dayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dayTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  nextPill: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  nextPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: COLORS.accent,
  },
  dayRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dayTotal: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  checkBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  checkBtnDone: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  setsString: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 6,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
