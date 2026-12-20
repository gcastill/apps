import { Ionicons } from '@expo/vector-icons';
import { formatDurationHuman } from '@running/workout-core';
import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { TreadIntervalStrip } from '../components/TreadIntervalStrip';
import {
  generateDailyWorkout,
  type GeneratorDuration,
  type GeneratorFocus,
} from '../data/generator';
import { EVEREST_WORKOUT } from '../data/templates';
import {
  applyWarmupPreference,
  estimateWorkoutDistanceMiles,
  FOCUS_META,
  getHighIntensitySeconds,
  getPeakIncline,
  RUNNER_MODE_LABELS,
  type CompletedTreadSession,
  type PaceProfile,
  type TreadWorkout,
} from '../data/types';
import { TreadCastButton } from '../services/treadCast';
import { COLORS, ZONE_STYLES } from '../theme';

interface TodayScreenProps {
  profile: PaceProfile;
  history: CompletedTreadSession[];
  currentStreak: number;
  includeWarmup: boolean;
  onToggleWarmup: (val: boolean) => void;
  onStartWorkout: (workout: TreadWorkout) => void;
  onPreviewWorkout: (workout: TreadWorkout) => void;
  onSaveWorkout: (workout: TreadWorkout) => void;
  onOpenCoach: () => void;
}

const FOCUS_OPTIONS: Array<{ key: GeneratorFocus; label: string }> = [
  { key: 'esp', label: 'ESP' },
  { key: 'endurance', label: 'Endurance' },
  { key: 'strength', label: 'Strength' },
  { key: 'power', label: 'Power' },
];

const DURATION_OPTIONS: GeneratorDuration[] = [14, 23, 35, 45];

export const TodayScreen: React.FC<TodayScreenProps> = ({
  profile,
  history,
  currentStreak,
  includeWarmup,
  onToggleWarmup,
  onStartWorkout,
  onPreviewWorkout,
  onSaveWorkout,
  onOpenCoach,
}) => {
  const [focus, setFocus] = useState<GeneratorFocus>('esp');
  const [duration, setDuration] = useState<GeneratorDuration>(23);
  const [seed, setSeed] = useState<number>(() => {
    const today = new Date();
    return today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  });
  const [justSavedId, setJustSavedId] = useState<string | null>(null);

  const rawDailyWorkout = generateDailyWorkout(focus, duration, seed);
  const dailyWorkout = applyWarmupPreference(rawDailyWorkout, includeWarmup);
  const estMiles = estimateWorkoutDistanceMiles(dailyWorkout, profile);
  const highIntensitySec = getHighIntensitySeconds(dailyWorkout);
  const peakIncline = getPeakIncline(dailyWorkout, profile);

  const everestPr = history
    .filter((s) => s.workoutId === EVEREST_WORKOUT.id && typeof s.distanceMiles === 'number')
    .reduce((best, s) => Math.max(best, s.distanceMiles ?? 0), 0);

  const totalSessions = history.length;
  const totalMiles = history.reduce((acc, s) => acc + (s.distanceMiles ?? 0), 0);

  const handleShuffle = () => {
    setSeed((prev) => prev + 13);
    setJustSavedId(null);
  };

  const handleSaveGenerated = () => {
    onSaveWorkout({
      ...rawDailyWorkout,
      id: `saved-${Date.now()}`,
      isCustom: true,
      badge: 'Saved Mix',
      createdAt: new Date().toISOString(),
    });
    setJustSavedId(rawDailyWorkout.id);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>TREAD STUDIO</Text>
          <Text style={styles.greeting}>Hit the tread</Text>
        </View>
        <View style={styles.headerActions}>
          <TreadCastButton size={19} />
          <Pressable style={styles.modeChip} onPress={onOpenCoach}>
            <Ionicons name="flame" size={15} color={COLORS.accent} />
            <Text style={styles.modeChipText}>
              {currentStreak}d · {RUNNER_MODE_LABELS[profile.mode]}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Daily Template Generator Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <View style={styles.dailyBadge}>
            <Ionicons name="flame" size={12} color={COLORS.accent} />
            <Text style={styles.dailyBadgeText}>DAILY TEMPLATE</Text>
          </View>
          <Pressable
            style={({ pressed }) => [styles.shuffleBtn, pressed && { opacity: 0.75 }]}
            onPress={handleShuffle}
          >
            <Ionicons name="shuffle" size={15} color={COLORS.textPrimary} />
            <Text style={styles.shuffleText}>Shuffle</Text>
          </Pressable>
        </View>

        {/* Focus selector */}
        <View style={styles.pillGroup}>
          {FOCUS_OPTIONS.map((opt) => {
            const active = focus === opt.key;
            return (
              <Pressable
                key={opt.key}
                style={[styles.choicePill, active && styles.choicePillActive]}
                onPress={() => {
                  setFocus(opt.key);
                  setJustSavedId(null);
                }}
              >
                <Text
                  style={[
                    styles.choicePillText,
                    active && styles.choicePillTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Duration selector */}
        <View style={styles.pillGroup}>
          {DURATION_OPTIONS.map((mins) => {
            const active = duration === mins;
            return (
              <Pressable
                key={mins}
                style={[styles.durPill, active && styles.durPillActive]}
                onPress={() => {
                  setDuration(mins);
                  setJustSavedId(null);
                }}
              >
                <Text
                  style={[styles.durPillText, active && styles.durPillTextActive]}
                >
                  {mins} min
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.heroTitle}>{dailyWorkout.title}</Text>
        <Text style={styles.heroSubtitle}>{dailyWorkout.subtitle}</Text>

        {/* Interval Strip */}
        <View style={styles.stripBlock}>
          <TreadIntervalStrip
            intervals={dailyWorkout.intervals}
            totalDurationSec={dailyWorkout.totalDurationSec}
            height={12}
          />
          <View style={styles.legendRow}>
            {(['wr', 'base', 'push', 'allout'] as const).map((z) => (
              <View key={z} style={styles.legendItem}>
                <View
                  style={[styles.legendDot, { backgroundColor: ZONE_STYLES[z].color }]}
                />
                <Text style={styles.legendText}>{ZONE_STYLES[z].shortLabel}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Quick Stats */}
        <View style={styles.statRow}>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>
              {formatDurationHuman(highIntensitySec)}
            </Text>
            <Text style={styles.statLabel}>Push + AO</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={[styles.statValue, { color: COLORS.accent }]}>
              ~{estMiles.toFixed(1)} mi
            </Text>
            <Text style={styles.statLabel}>Est. Dist</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={[styles.statValue, { color: COLORS.warning }]}>
              {peakIncline}%
            </Text>
            <Text style={styles.statLabel}>Peak Inc</Text>
          </View>
        </View>

        {/* 5-Min Warm-up quick toggle */}
        <View style={styles.warmupToggleRow}>
          <View style={styles.warmupToggleLeft}>
            <Ionicons
              name="walk-outline"
              size={16}
              color={ZONE_STYLES.warmup.color}
            />
            <Text style={styles.warmupToggleLabel}>
              5-Min Warm-up
              <Text style={styles.warmupToggleHint}>
                {includeWarmup
                  ? ` · ${formatDurationHuman(dailyWorkout.totalDurationSec)} total`
                  : ' · Off'}
              </Text>
            </Text>
          </View>
          <Switch
            value={includeWarmup}
            onValueChange={onToggleWarmup}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        {/* CTAs */}
        <Pressable
          style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.88 }]}
          onPress={() => onStartWorkout(dailyWorkout)}
        >
          <Ionicons name="play" size={20} color={COLORS.white} />
          <Text style={styles.primaryBtnText}>Start Workout</Text>
        </Pressable>

        <View style={styles.secondaryRow}>
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => onPreviewWorkout(rawDailyWorkout)}
          >
            <Ionicons name="list-outline" size={16} color={COLORS.textSecondary} />
            <Text style={styles.secondaryBtnText}>Preview Blocks</Text>
          </Pressable>
          <View style={styles.secondarySep} />
          <Pressable
            style={styles.secondaryBtn}
            onPress={handleSaveGenerated}
            disabled={justSavedId === dailyWorkout.id}
          >
            <Ionicons
              name={justSavedId === dailyWorkout.id ? 'checkmark-circle' : 'bookmark-outline'}
              size={16}
              color={justSavedId === dailyWorkout.id ? COLORS.success : COLORS.textSecondary}
            />
            <Text
              style={[
                styles.secondaryBtnText,
                justSavedId === dailyWorkout.id && { color: COLORS.success },
              ]}
            >
              {justSavedId === dailyWorkout.id ? 'Saved!' : 'Save Mix'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Signature Spotlight: Orange Everest */}
      <Pressable
        style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
        onPress={() => onPreviewWorkout(EVEREST_WORKOUT)}
      >
        <View style={styles.cardHeader}>
          <View style={styles.sigBadge}>
            <Ionicons name="trophy" size={12} color={FOCUS_META.signature.color} />
            <Text style={styles.sigBadgeText}>SIGNATURE BENCHMARK</Text>
          </View>
          {everestPr > 0 ? (
            <Text style={styles.prText}>PR: {everestPr.toFixed(2)} mi</Text>
          ) : (
            <Text style={styles.prHint}>23 min</Text>
          )}
        </View>

        <Text style={styles.spotlightTitle}>{EVEREST_WORKOUT.title}</Text>
        <Text style={styles.spotlightSub}>{EVEREST_WORKOUT.subtitle}</Text>

        <View style={{ marginTop: 12 }}>
          <TreadIntervalStrip
            intervals={EVEREST_WORKOUT.intervals}
            totalDurationSec={EVEREST_WORKOUT.totalDurationSec}
            height={8}
          />
        </View>
      </Pressable>

      {/* Your Pace Card */}
      <Pressable style={styles.card} onPress={onOpenCoach}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Your Tread Paces</Text>
          <Text style={styles.linkText}>Edit Paces</Text>
        </View>
        <View style={styles.paceGrid}>
          <View style={[styles.paceTile, { borderColor: ZONE_STYLES.base.color }]}>
            <Text style={[styles.paceZone, { color: ZONE_STYLES.base.color }]}>BASE</Text>
            <Text style={styles.paceVal}>{profile.baseSpeed.toFixed(1)}</Text>
            <Text style={styles.paceUnit}>
              mph · {profile.mode === 'power_walker' ? `${profile.pwBaseIncline}%` : `${profile.flatIncline}%`}
            </Text>
          </View>
          <View style={[styles.paceTile, { borderColor: ZONE_STYLES.push.color }]}>
            <Text style={[styles.paceZone, { color: ZONE_STYLES.push.color }]}>PUSH</Text>
            <Text style={styles.paceVal}>{profile.pushSpeed.toFixed(1)}</Text>
            <Text style={styles.paceUnit}>
              mph · {profile.mode === 'power_walker' ? `${profile.pwPushIncline}%` : `${profile.flatIncline}%`}
            </Text>
          </View>
          <View style={[styles.paceTile, { borderColor: ZONE_STYLES.allout.color }]}>
            <Text style={[styles.paceZone, { color: ZONE_STYLES.allout.color }]}>ALL OUT</Text>
            <Text style={styles.paceVal}>{profile.allOutSpeed.toFixed(1)}</Text>
            <Text style={styles.paceUnit}>
              mph · {profile.mode === 'power_walker' ? `${profile.pwAllOutIncline}%` : `${profile.flatIncline}%`}
            </Text>
          </View>
        </View>

        {totalSessions > 0 ? (
          <View style={styles.historyFootnote}>
            <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
            <Text style={styles.historyFootnoteText}>
              {totalSessions} session{totalSessions === 1 ? '' : 's'} logged
              {totalMiles > 0 ? ` · ${totalMiles.toFixed(2)} tracked miles` : ''}
            </Text>
          </View>
        ) : null}
      </Pressable>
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
    paddingBottom: 32,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
    gap: 10,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.4,
    color: COLORS.accent,
  },
  greeting: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  modeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  modeChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  heroCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  dailyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  dailyBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: COLORS.accent,
  },
  shuffleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  shuffleText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  pillGroup: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 8,
  },
  choicePill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  choicePillActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  choicePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  choicePillTextActive: {
    color: COLORS.accent,
  },
  durPill: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  durPillActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.textPrimary,
  },
  durPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  durPillTextActive: {
    color: COLORS.textPrimary,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 10,
  },
  heroSubtitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accent,
    marginTop: 3,
  },
  stripBlock: {
    marginTop: 14,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 9,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    paddingVertical: 12,
    marginTop: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 26,
    backgroundColor: COLORS.border,
  },
  statValue: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  statLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  warmupToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  warmupToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  warmupToggleLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  warmupToggleHint: {
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  primaryBtn: {
    marginTop: 12,
    backgroundColor: COLORS.accent,
    borderRadius: 16,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.white,
  },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  secondarySep: {
    width: 1,
    height: 18,
    backgroundColor: COLORS.border,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accent,
  },
  sigBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: FOCUS_META.signature.softBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  sigBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: FOCUS_META.signature.color,
  },
  prText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.warning,
  },
  prHint: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  spotlightTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  spotlightSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 3,
    fontWeight: '600',
  },
  paceGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  paceTile: {
    flex: 1,
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
  },
  paceZone: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  paceVal: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  paceUnit: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  historyFootnote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  historyFootnoteText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
});
