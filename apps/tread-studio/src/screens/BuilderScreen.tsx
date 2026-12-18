import { Ionicons } from '@expo/vector-icons';
import { formatDurationHuman } from '@running/workout-core';
import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { TreadIntervalStrip } from '../components/TreadIntervalStrip';
import type { TreadInterval, TreadWorkout } from '../data/types';
import { COLORS, ZONE_STYLES, type TreadZone } from '../theme';

interface BuilderScreenProps {
  onSaveWorkout: (workout: TreadWorkout) => void;
  onSaveAndStart: (workout: TreadWorkout) => void;
}

const MANUAL_ZONES: TreadZone[] = [
  'warmup',
  'base',
  'push',
  'allout',
  'wr',
  'cooldown',
];
const QUICK_DURATIONS = [30, 45, 60, 90, 120, 150, 180];

export const BuilderScreen: React.FC<BuilderScreenProps> = ({
  onSaveWorkout,
  onSaveAndStart,
}) => {
  const [title, setTitle] = useState('');
  const [trackDistance, setTrackDistance] = useState(false);
  const [draftZone, setDraftZone] = useState<TreadZone>('push');
  const [draftDurationSec, setDraftDurationSec] = useState(60);
  const [draftIncline, setDraftIncline] = useState(1);
  const [intervals, setIntervals] = useState<TreadInterval[]>([
    { id: 'init-0', zone: 'warmup', durationSec: 120, incline: 1, label: 'Warm-up' },
    { id: 'init-1', zone: 'push', durationSec: 90, incline: 1, label: 'Push' },
    { id: 'init-2', zone: 'base', durationSec: 60, incline: 1, label: 'Base' },
    { id: 'init-3', zone: 'allout', durationSec: 30, incline: 1, label: 'All Out' },
    { id: 'init-4', zone: 'wr', durationSec: 60, incline: 1, label: 'Walking Recovery' },
  ]);

  const buildWorkout = (): TreadWorkout => {
    const id = `custom-${Date.now()}`;
    const totalDurationSec = intervals.reduce((acc, s) => acc + s.durationSec, 0);
    const maxInc = intervals.reduce((m, s) => Math.max(m, s.incline ?? 1), 1);

    return {
      id,
      title: title.trim() || `Custom Tread (${formatDurationHuman(totalDurationSec)})`,
      subtitle: `${intervals.length} intervals · ${formatDurationHuman(totalDurationSec)}${
        maxInc > 1 ? ` · Peak ${maxInc}%` : ''
      }`,
      summary: 'Custom treadmill interval workout.',
      focus: 'custom',
      format: 'custom',
      badge: trackDistance ? 'Challenge' : 'Custom',
      trackDistance,
      isCustom: true,
      createdAt: new Date().toISOString(),
      intervals: intervals.map((item, idx) => ({
        ...item,
        id: `${id}-${idx}`,
      })),
      totalDurationSec,
    };
  };

  const handleAddInterval = () => {
    const zoneLabel = ZONE_STYLES[draftZone].shortLabel;
    const label =
      draftIncline > 1 ? `${zoneLabel} @ ${draftIncline}%` : zoneLabel;
    setIntervals((prev) => [
      ...prev,
      {
        id: `m-${Date.now()}-${prev.length}`,
        zone: draftZone,
        durationSec: draftDurationSec,
        incline: draftIncline,
        label,
      },
    ]);
  };

  const handleRemoveInterval = (idx: number) => {
    setIntervals((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = (startImmediately: boolean) => {
    if (intervals.length === 0) {
      Alert.alert('Add an interval', 'Add at least one interval before saving.');
      return;
    }
    const workout = buildWorkout();
    if (startImmediately) {
      onSaveAndStart(workout);
    } else {
      onSaveWorkout(workout);
      Alert.alert('Saved!', `"${workout.title}" was added to your Workouts library.`);
    }
  };

  const totalSec = intervals.reduce((acc, s) => acc + s.durationSec, 0);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Text style={styles.title}>Custom Builder</Text>
        <Text style={styles.subtitle}>
          Stack Base, Push, All-Out, and incline intervals
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Workout Name</Text>
        <TextInput
          style={styles.titleInput}
          placeholder="e.g. Saturday Hill Sprints"
          placeholderTextColor={COLORS.textMuted}
          value={title}
          onChangeText={setTitle}
        />

        <View style={[styles.toggleRow, { marginTop: 6 }]}>
          <Text style={styles.toggleLabel}>Distance Challenge Tracker</Text>
          <Switch
            value={trackDistance}
            onValueChange={setTrackDistance}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Add Interval</Text>

        <View style={styles.zoneGrid}>
          {MANUAL_ZONES.map((z) => {
            const active = draftZone === z;
            const styleMeta = ZONE_STYLES[z];
            return (
              <Pressable
                key={z}
                style={[
                  styles.zoneChip,
                  active && {
                    backgroundColor: styleMeta.softBg,
                    borderColor: styleMeta.color,
                  },
                ]}
                onPress={() => setDraftZone(z)}
              >
                <View
                  style={[styles.zoneDot, { backgroundColor: styleMeta.color }]}
                />
                <Text
                  style={[
                    styles.zoneChipText,
                    active && { color: COLORS.textPrimary },
                  ]}
                >
                  {styleMeta.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.subFieldLabel}>Duration</Text>
        <View style={styles.durGrid}>
          {QUICK_DURATIONS.map((sec) => {
            const active = draftDurationSec === sec;
            return (
              <Pressable
                key={sec}
                style={[styles.durBtn, active && styles.durBtnActive]}
                onPress={() => setDraftDurationSec(sec)}
              >
                <Text
                  style={[
                    styles.durBtnText,
                    active && styles.durBtnTextActive,
                  ]}
                >
                  {formatDurationHuman(sec)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.inclineStepperRow}>
          <View>
            <Text style={styles.subFieldLabel}>Incline Override</Text>
            <Text style={styles.inclineHint}>1% is OTF flat road</Text>
          </View>
          <View style={styles.stepper}>
            <Pressable
              style={styles.stepBtn}
              onPress={() => setDraftIncline((v) => Math.max(0, v - 1))}
            >
              <Ionicons name="remove" size={18} color={COLORS.textPrimary} />
            </Pressable>
            <Text style={styles.stepVal}>{draftIncline}%</Text>
            <Pressable
              style={styles.stepBtn}
              onPress={() => setDraftIncline((v) => Math.min(15, v + 1))}
            >
              <Ionicons name="add" size={18} color={COLORS.textPrimary} />
            </Pressable>
          </View>
        </View>

        <Pressable style={styles.addIntervalBtn} onPress={handleAddInterval}>
          <Ionicons name="add-circle-outline" size={18} color={COLORS.accent} />
          <Text style={styles.addIntervalText}>
            Add {ZONE_STYLES[draftZone].shortLabel} ({formatDurationHuman(draftDurationSec)} @ {draftIncline}%)
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <View style={styles.previewHeader}>
          <Text style={styles.sectionTitle}>Intervals ({intervals.length})</Text>
          <Text style={styles.previewDurationText}>
            {formatDurationHuman(totalSec)}
          </Text>
        </View>

        {intervals.length > 0 ? (
          <View style={{ marginVertical: 10 }}>
            <TreadIntervalStrip
              intervals={intervals}
              totalDurationSec={Math.max(1, totalSec)}
              height={10}
            />
          </View>
        ) : null}

        <View style={styles.intervalList}>
          {intervals.map((seg, idx) => {
            const z = ZONE_STYLES[seg.zone];
            return (
              <View key={seg.id} style={styles.intervalRow}>
                <View style={styles.intervalRowLeft}>
                  <Text style={styles.rowNum}>{idx + 1}</Text>
                  <View style={[styles.zoneDot, { backgroundColor: z.color }]} />
                  <Text style={styles.intervalLabel}>{seg.label}</Text>
                </View>
                <View style={styles.intervalRowRight}>
                  <Text style={styles.intervalMeta}>
                    {formatDurationHuman(seg.durationSec)}
                  </Text>
                  <Pressable
                    hitSlop={8}
                    onPress={() => handleRemoveInterval(idx)}
                  >
                    <Ionicons
                      name="close-circle"
                      size={18}
                      color={COLORS.textMuted}
                    />
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.actionRow}>
          <Pressable
            style={styles.saveOnlyBtn}
            onPress={() => handleSave(false)}
          >
            <Ionicons name="bookmark-outline" size={17} color={COLORS.textPrimary} />
            <Text style={styles.saveOnlyText}>Save</Text>
          </Pressable>
          <Pressable
            style={styles.saveStartBtn}
            onPress={() => handleSave(true)}
          >
            <Ionicons name="play" size={17} color={COLORS.white} />
            <Text style={styles.saveStartText}>Save &amp; Start</Text>
          </Pressable>
        </View>
      </View>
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
    paddingBottom: 40,
    gap: 14,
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
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  titleInput: {
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginTop: 8,
    marginBottom: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  toggleLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  zoneGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  zoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  zoneDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  zoneChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  subFieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    marginTop: 14,
    marginBottom: 8,
  },
  durGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  durBtn: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  durBtnActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  durBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  durBtnTextActive: {
    color: COLORS.accent,
  },
  inclineStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  inclineHint: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: -4,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepVal: {
    minWidth: 44,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  addIntervalBtn: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  addIntervalText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.accent,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewDurationText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  intervalList: {
    gap: 8,
    marginTop: 6,
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceElevated,
  },
  intervalRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  rowNum: {
    width: 20,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
    fontVariant: ['tabular-nums'],
  },
  intervalLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  intervalRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  intervalMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  saveOnlyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  saveOnlyText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  saveStartBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: COLORS.accent,
  },
  saveStartText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.white,
  },
});
