import { Ionicons } from '@expo/vector-icons';
import {
  AboutAndLegalCard,
  AccountSignOutRow,
  AllAppsHistoryCard,
  AppUpdateCard,
  FeedbackCard,
  formatDurationHuman,
  UnifiedStreakCard,
  WeightWorkoutChartCard,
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
  PACE_PRESETS,
  RUNNER_MODE_LABELS,
  type CompletedTreadSession,
  type PaceProfile,
  type RunnerMode,
  type TreadCoachSettings,
} from '../data/types';
import { announceTreadTestCue } from '../services/treadAudio';
import { COLORS, ZONE_STYLES } from '../theme';

interface CoachSettingsScreenProps {
  profile: PaceProfile;
  settings: TreadCoachSettings;
  history: CompletedTreadSession[];
  cloudSync: CloudSyncController<any>;
  onUpdateProfile: (next: PaceProfile) => void;
  onUpdateSettings: (partial: Partial<TreadCoachSettings>) => void;
  onClearHistory: () => void;
}

const MODES: RunnerMode[] = ['power_walker', 'jogger', 'runner'];

function clampRound(val: number, min: number, max: number, step = 0.1): number {
  const clamped = Math.max(min, Math.min(max, val));
  return step < 1 ? Number(clamped.toFixed(1)) : Math.round(clamped);
}

export const CoachSettingsScreen: React.FC<CoachSettingsScreenProps> = ({
  profile,
  settings,
  history,
  cloudSync,
  onUpdateProfile,
  onUpdateSettings,
  onClearHistory,
}) => {
  const handleSelectMode = (mode: RunnerMode) => {
    onUpdateProfile({ ...PACE_PRESETS[mode] });
  };

  const adjustSpeed = (
    field: 'baseSpeed' | 'pushSpeed' | 'allOutSpeed',
    delta: number
  ) => {
    onUpdateProfile({
      ...profile,
      [field]: clampRound(profile[field] + delta, 2.0, 12.0, 0.1),
    });
  };

  const adjustIncline = (
    field: 'flatIncline' | 'pwBaseIncline' | 'pwPushIncline' | 'pwAllOutIncline',
    delta: number
  ) => {
    onUpdateProfile({
      ...profile,
      [field]: clampRound(profile[field] + delta, 0, 15, 1),
    });
  };

  const handleConfirmClear = () => {
    Alert.alert(
      'Clear Workout History?',
      `This removes all ${history.length} logged session${history.length === 1 ? '' : 's'} and challenge PRs.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear History', style: 'destructive', onPress: onClearHistory },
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
        <Text style={styles.title}>Paces &amp; Coach</Text>
        <Text style={styles.subtitle}>
          Set your Base, Push, All-Out speeds and audio cues
        </Text>
      </View>

      {/* Runner Mode & Paces */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Treadmill Profile</Text>
        <View style={styles.modeRow}>
          {MODES.map((m) => {
            const active = profile.mode === m;
            return (
              <Pressable
                key={m}
                style={[styles.modePill, active && styles.modePillActive]}
                onPress={() => handleSelectMode(m)}
              >
                <Text
                  style={[
                    styles.modePillText,
                    active && styles.modePillTextActive,
                  ]}
                >
                  {RUNNER_MODE_LABELS[m]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {(
          [
            {
              key: 'baseSpeed',
              label: 'Base Pace',
              color: ZONE_STYLES.base.color,
              hint: 'Challenging but doable (20–30m feel)',
            },
            {
              key: 'pushSpeed',
              label: 'Push Pace',
              color: ZONE_STYLES.push.color,
              hint: 'Uncomfortable · +1–2 mph above Base',
            },
            {
              key: 'allOutSpeed',
              label: 'All Out',
              color: ZONE_STYLES.allout.color,
              hint: 'Empty the tank · max effort',
            },
          ] as const
        ).map((row) => (
          <View key={row.key} style={[styles.stepperRow, styles.rowBorder]}>
            <View style={styles.rowText}>
              <View style={styles.labelDotRow}>
                <View style={[styles.dot, { backgroundColor: row.color }]} />
                <Text style={styles.rowTitle}>{row.label}</Text>
              </View>
              <Text style={styles.rowSub}>{row.hint}</Text>
            </View>
            <View style={styles.stepper}>
              <Pressable
                style={styles.stepBtn}
                onPress={() => adjustSpeed(row.key, -0.1)}
              >
                <Ionicons name="remove" size={16} color={COLORS.textPrimary} />
              </Pressable>
              <Text style={styles.stepVal}>{profile[row.key].toFixed(1)}</Text>
              <Pressable
                style={styles.stepBtn}
                onPress={() => adjustSpeed(row.key, 0.1)}
              >
                <Ionicons name="add" size={16} color={COLORS.textPrimary} />
              </Pressable>
            </View>
          </View>
        ))}

        {/* Flat road incline */}
        <View
          style={[
            styles.stepperRow,
            profile.mode === 'power_walker' && styles.rowBorder,
          ]}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Flat Road Incline</Text>
            <Text style={styles.rowSub}>OTF standard flat road is 1%</Text>
          </View>
          <View style={styles.stepper}>
            <Pressable
              style={styles.stepBtn}
              onPress={() => adjustIncline('flatIncline', -1)}
            >
              <Ionicons name="remove" size={16} color={COLORS.textPrimary} />
            </Pressable>
            <Text style={styles.stepVal}>{profile.flatIncline}%</Text>
            <Pressable
              style={styles.stepBtn}
              onPress={() => adjustIncline('flatIncline', 1)}
            >
              <Ionicons name="add" size={16} color={COLORS.textPrimary} />
            </Pressable>
          </View>
        </View>

        {/* Power Walker Incline Targets */}
        {profile.mode === 'power_walker' ? (
          <>
            {(
              [
                { key: 'pwBaseIncline', label: 'PW Base Incline' },
                { key: 'pwPushIncline', label: 'PW Push Incline' },
                { key: 'pwAllOutIncline', label: 'PW All-Out Incline' },
              ] as const
            ).map((row, idx) => (
              <View
                key={row.key}
                style={[styles.stepperRow, idx < 2 && styles.rowBorder]}
              >
                <Text style={styles.rowTitle}>{row.label}</Text>
                <View style={styles.stepper}>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => adjustIncline(row.key, -1)}
                  >
                    <Ionicons name="remove" size={16} color={COLORS.textPrimary} />
                  </Pressable>
                  <Text style={styles.stepVal}>{profile[row.key]}%</Text>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => adjustIncline(row.key, 1)}
                  >
                    <Ionicons name="add" size={16} color={COLORS.textPrimary} />
                  </Pressable>
                </View>
              </View>
            ))}
          </>
        ) : null}
      </View>

      {/* Audio & Cue Controls */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Workout &amp; Voice Coach</Text>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>5-Min Warm-up</Text>
            <Text style={styles.rowSub}>
              Starts every treadmill workout with a 5-minute warm-up at 1% incline
            </Text>
          </View>
          <Switch
            value={settings.includeFiveMinWarmup}
            onValueChange={(val) =>
              onUpdateSettings({ includeFiveMinWarmup: val })
            }
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Voice Coach</Text>
            <Text style={styles.rowSub}>
              Calls out Base, Push, All Out, and Walking Recovery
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
            <Text style={styles.rowTitle}>Speak Speed &amp; Incline Targets</Text>
            <Text style={styles.rowSub}>
              Announces your target mph and incline % at each change
            </Text>
          </View>
          <Switch
            value={settings.speakTargetsEnabled}
            onValueChange={(val) =>
              onUpdateSettings({ speakTargetsEnabled: val })
            }
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>3 · 2 · 1 Countdowns</Text>
            <Text style={styles.rowSub}>
              Counts down into Push, All Out, and hill changes
            </Text>
          </View>
          <Switch
            value={settings.countdownEnabled}
            onValueChange={(val) => onUpdateSettings({ countdownEnabled: val })}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Transition Chimes</Text>
            <Text style={styles.rowSub}>
              Rising tone for Push/All Out, calm tone for Base/WR
            </Text>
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
            <Text style={styles.rowTitle}>Halfway Cue</Text>
            <Text style={styles.rowSub}>Announces the session midpoint</Text>
          </View>
          <Switch
            value={settings.halfwayCueEnabled}
            onValueChange={(val) => onUpdateSettings({ halfwayCueEnabled: val })}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Haptics</Text>
            <Text style={styles.rowSub}>Subtle vibrations on transitions</Text>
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
              Keeps speed &amp; incline visible on the treadmill ledge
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
          style={({ pressed }) => [styles.testBtn, pressed && { opacity: 0.8 }]}
          onPress={() => announceTreadTestCue(profile, settings)}
        >
          <Ionicons name="volume-high-outline" size={18} color={COLORS.accent} />
          <Text style={styles.testBtnText}>Test OTF Coach Cue</Text>
        </Pressable>
      </View>

      {/* About & Legal */}
      <AboutAndLegalCard appId="tread-studio" accentColor={COLORS.accent} />

      {/* App Updates */}
      <FeedbackCard appId="tread-studio" appVersion="1.0.0" accentColor={COLORS.accent} />

      <AppUpdateCard accentColor={COLORS.accent} appVersion="1.0.0" />

      {/* Recent History / Challenge Tracker */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>
          Challenge Tracker &amp; Log ({history.length})
        </Text>
        {history.length === 0 ? (
          <Text style={styles.emptyHistory}>
            Finish a workout to log sessions and benchmark distances here.
          </Text>
        ) : (
          <View style={styles.historyList}>
            {history.slice(0, 8).map((s) => (
              <View key={s.id} style={styles.historyRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.historyTitle}>{s.workoutTitle}</Text>
                  <Text style={styles.historyDate}>
                    {new Date(s.completedAt).toLocaleDateString()} ·{' '}
                    {formatDurationHuman(s.durationSec)}
                  </Text>
                </View>
                {typeof s.distanceMiles === 'number' ? (
                  <View style={styles.distBadge}>
                    <Text style={styles.distBadgeText}>
                      {s.distanceMiles.toFixed(2)} mi
                    </Text>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}

        <Pressable
          style={[
            styles.dangerBtn,
            history.length === 0 && styles.dangerBtnDisabled,
          ]}
          disabled={history.length === 0}
          onPress={handleConfirmClear}
        >
          <Ionicons
            name="trash-outline"
            size={17}
            color={history.length === 0 ? COLORS.textMuted : COLORS.danger}
          />
          <Text
            style={[
              styles.dangerBtnText,
              history.length === 0 && { color: COLORS.textMuted },
            ]}
          >
            Clear Logged History
          </Text>
        </Pressable>
      </View>

      {/* Unified All-App Streak & Recovery Days */}
      <UnifiedStreakCard
        streak={cloudSync.streak}
        onUpdateRestDays={cloudSync.updateRestDays}
        accentColor={COLORS.accent}
      />

      {/* Weight & All-App Workout Timeline */}
      <WeightWorkoutChartCard accentColor={COLORS.accent} appId="tread-studio" />

      {/* All-App Activity Feed */}
      <AllAppsHistoryCard accentColor={COLORS.accent} />

      {/* Account Sign Out */}
      <AccountSignOutRow
        email={cloudSync.session?.user.email}
        displayName={cloudSync.session?.user.displayName}
        onSignOut={cloudSync.signOut}
      />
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
    marginBottom: 12,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  modePill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modePillActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  modePillText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textSecondary,
  },
  modePillTextActive: {
    color: COLORS.accent,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    gap: 10,
  },
  labelDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepVal: {
    minWidth: 42,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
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
  emptyHistory: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 14,
  },
  historyList: {
    gap: 10,
    marginBottom: 14,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceElevated,
  },
  historyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  historyDate: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  distBadge: {
    backgroundColor: COLORS.warningSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  distBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.warning,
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
  dangerBtnDisabled: {
    backgroundColor: COLORS.surfaceSubtle,
    borderColor: COLORS.border,
  },
  dangerBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.danger,
  },
});
