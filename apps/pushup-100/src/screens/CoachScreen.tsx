import { Ionicons } from '@expo/vector-icons';
import {
  AccountSignOutRow,
  AppUpdateCard,
  type CloudSyncController,
} from '@running/workout-core';
import React from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  VARIATION_META,
  type PushupVariation,
} from '../data/pushupPlan';
import { announcePushupTestCue } from '../services/pushupAudio';
import type {
  PushupCoachSettings,
  PushupProfile,
} from '../storage/pushupStorage';
import { COLORS } from '../theme';

interface CoachScreenProps {
  profile: PushupProfile;
  settings: PushupCoachSettings;
  planRecommendedGoal: number;
  cloudSync: CloudSyncController<any>;
  onUpdateProfile: (partial: Partial<PushupProfile>) => void;
  onUpdateSettings: (partial: Partial<PushupCoachSettings>) => void;
  onResetAll: () => void;
}

const GOAL_PRESETS: Array<{ label: string; value: number | null }> = [
  { label: 'Auto', value: null },
  { label: '15', value: 15 },
  { label: '30', value: 30 },
  { label: '50', value: 50 },
  { label: '100', value: 100 },
];

const REST_OPTIONS = [45, 60, 90, 120];
const VARIATIONS = Object.keys(VARIATION_META) as PushupVariation[];
const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export const CoachScreen: React.FC<CoachScreenProps> = ({
  profile,
  settings,
  planRecommendedGoal,
  cloudSync,
  onUpdateProfile,
  onUpdateSettings,
  onResetAll,
}) => {
  const restDays = cloudSync.streak?.restDays ?? [];
  const handleToggleRestDay = (dayIdx: number) => {
    const next = restDays.includes(dayIdx)
      ? restDays.filter((d) => d !== dayIdx)
      : [...restDays, dayIdx].sort((a, b) => a - b);
    void cloudSync.updateRestDays(next);
  };

  const handleConfirmReset = () => {
    Alert.alert(
      'Reset All Pushup Data?',
      'This clears your daily logs, streaks, and 6-week plan checkmarks.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset Everything', style: 'destructive', onPress: onResetAll },
      ]
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Text style={styles.title}>Coach &amp; Goals</Text>
        <Text style={styles.subtitle}>
          Dial in your daily target, rest timer, and form style
        </Text>
      </View>

      {/* Daily Goal & Rest */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Daily Target</Text>
        <Text style={styles.hint}>
          Auto tracks your current plan week ({planRecommendedGoal}/day), or set a fixed daily target.
        </Text>
        <View style={styles.chipRow}>
          {GOAL_PRESETS.map((preset) => {
            const active = profile.customDailyGoal === preset.value;
            return (
              <Pressable
                key={preset.label}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => onUpdateProfile({ customDailyGoal: preset.value })}
              >
                <Text
                  style={[styles.chipText, active && styles.chipTextActive]}
                >
                  {preset.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.sectionTitle, { marginTop: 18 }]}>
          Default Rest Between Sets
        </Text>
        <View style={styles.chipRow}>
          {REST_OPTIONS.map((sec) => {
            const active = profile.defaultRestSec === sec;
            return (
              <Pressable
                key={sec}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => onUpdateProfile({ defaultRestSec: sec })}
              >
                <Text
                  style={[styles.chipText, active && styles.chipTextActive]}
                >
                  {sec}s
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Pushup Form Variation */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Pushup Form</Text>
        <View style={styles.variationGrid}>
          {VARIATIONS.map((v) => {
            const active = profile.variation === v;
            return (
              <Pressable
                key={v}
                style={[
                  styles.variationTile,
                  active && styles.variationTileActive,
                ]}
                onPress={() => onUpdateProfile({ variation: v })}
              >
                <Text
                  style={[
                    styles.variationTitle,
                    active && { color: COLORS.accent },
                  ]}
                >
                  {VARIATION_META[v].label}
                </Text>
                <Text style={styles.variationHint} numberOfLines={2}>
                  {VARIATION_META[v].hint}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Audio & Haptics */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Audio &amp; Rest Cues</Text>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Voice Coach</Text>
            <Text style={styles.rowSub}>
              Calls out set targets and counts down 3-2-1 out of rest
            </Text>
          </View>
          <Switch
            value={settings.voiceEnabled}
            onValueChange={(val) => onUpdateSettings({ voiceEnabled: val })}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Transition Chimes</Text>
            <Text style={styles.rowSub}>Audio tone when rest finishes</Text>
          </View>
          <Switch
            value={settings.chimesEnabled}
            onValueChange={(val) => onUpdateSettings({ chimesEnabled: val })}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Haptics</Text>
            <Text style={styles.rowSub}>Vibrate when rest timer ends</Text>
          </View>
          <Switch
            value={settings.hapticsEnabled}
            onValueChange={(val) => onUpdateSettings({ hapticsEnabled: val })}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Keep Screen Awake</Text>
            <Text style={styles.rowSub}>
              Prevents auto-lock during guided sessions
            </Text>
          </View>
          <Switch
            value={settings.keepAwakeEnabled}
            onValueChange={(val) => onUpdateSettings({ keepAwakeEnabled: val })}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <Pressable
          style={styles.testBtn}
          onPress={() => announcePushupTestCue(settings)}
        >
          <Ionicons name="volume-high-outline" size={18} color={COLORS.accent} />
          <Text style={styles.testBtnText}>Test Voice &amp; Chime Cue</Text>
        </Pressable>
      </View>

      {/* Recovery Days (All-App Streak) */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Recovery Days</Text>
        <Text style={styles.hint}>
          Selected days won’t break your unified all-app streak across Pushup 100, C25K, and Tread Studio.
        </Text>
        <View style={styles.chipRow}>
          {DAY_LABELS.map((lbl, idx) => {
            const active = restDays.includes(idx);
            return (
              <Pressable
                key={idx}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => handleToggleRestDay(idx)}
              >
                <Text
                  style={[styles.chipText, active && styles.chipTextActive]}
                >
                  {lbl}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* App Updates */}
      <AppUpdateCard accentColor={COLORS.accent} appVersion="1.0.0" />

      {/* Account Sign Out */}
      <AccountSignOutRow
        email={cloudSync.session?.user.email}
        displayName={cloudSync.session?.user.displayName}
        onSignOut={cloudSync.signOut}
      />

      {/* Danger Zone */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Data</Text>
        <Pressable style={styles.dangerBtn} onPress={handleConfirmReset}>
          <Ionicons name="trash-outline" size={17} color={COLORS.danger} />
          <Text style={styles.dangerBtnText}>Reset All Progress</Text>
        </Pressable>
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
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  hint: {
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
    marginBottom: 12,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.textSecondary,
  },
  chipTextActive: {
    color: COLORS.accent,
  },
  variationGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  variationTile: {
    width: '48%',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  variationTileActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  variationTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  variationHint: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 3,
    lineHeight: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    gap: 12,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  rowSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  testBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  testBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.accent,
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  dangerBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.danger,
  },
});
