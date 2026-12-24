import { Ionicons } from '@expo/vector-icons';
import {
  AccountSignOutRow,
  AppUpdateCard,
  FeedbackCard,
  UnifiedStreakCard,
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
import { announceTestCue } from '../services/coachAudio';
import type { UserSettings } from '../storage/progressStorage';
import {
  UNLOCK_DISPLAY_PRICE,
  type EntitlementState,
} from '../services/entitlements';
import { COLORS } from '../theme';

interface SettingsScreenProps {
  settings: UserSettings;
  completedCount: number;
  cloudSync: CloudSyncController<any>;
  entitlement: EntitlementState;
  onTogglePreviewFreeTier: (enabled: boolean) => void;
  onOpenUnlock: () => void;
  onOpenAbout: () => void;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onResetProgress: () => void;
}

const TIPS = [
  {
    icon: 'chatbubble-ellipses-outline' as const,
    title: 'Keep a conversational pace',
    body: 'If you are gasping for air, slow down! C25K builds aerobic endurance, not sprint speed.',
  },
  {
    icon: 'calendar-outline' as const,
    title: 'Take rest days seriously',
    body: 'Run 3 days per week with at least one rest day in between so joints and muscles adapt safely.',
  },
  {
    icon: 'repeat-outline' as const,
    title: 'Repeating a day is a win',
    body: 'If a workout feels tough, repeat it before moving on. Consistency beats rushing the calendar.',
  },
  {
    icon: 'musical-notes-outline' as const,
    title: 'Bring your playlist or podcast',
    body: 'Voice prompts and chimes duck your background audio gently so you never miss a transition.',
  },
];

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  completedCount,
  cloudSync,
  entitlement,
  onTogglePreviewFreeTier,
  onOpenUnlock,
  onOpenAbout,
  onUpdateSettings,
  onResetProgress,
}) => {
  const handleConfirmReset = () => {
    Alert.alert(
      'Reset All Progress?',
      `This will clear all ${completedCount} completed workout${completedCount === 1 ? '' : 's'} and restart from Week 1, Day 1.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset Progress',
          style: 'destructive',
          onPress: onResetProgress,
        },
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
        <Text style={styles.title}>Coach &amp; Settings</Text>
        <Text style={styles.subtitle}>Customize your audio cues and running preferences</Text>
      </View>

      {/* Audio & Haptics Settings */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Workout Cues</Text>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Voice Coach</Text>
            <Text style={styles.rowSub}>Speaks every run, walk, warm-up, and cool-down cue</Text>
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
            <Text style={styles.rowSub}>Rising tone for Run, calm tone for Walk</Text>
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
            <Text style={styles.rowSub}>Announces when you reach the midpoint of your run</Text>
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
            <Text style={styles.rowTitle}>Haptic Vibrations</Text>
            <Text style={styles.rowSub}>Vibrate on interval changes when holding your phone</Text>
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
            <Text style={styles.rowSub}>Prevent auto-lock while the workout timer is running</Text>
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
          onPress={() => announceTestCue(settings)}
        >
          <Ionicons name="volume-high-outline" size={18} color={COLORS.accent} />
          <Text style={styles.testBtnText}>Test Voice &amp; Chime Cue</Text>
        </Pressable>
      </View>

      {/* Beginner Tips */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Couch to 5K Tips</Text>
        <View style={styles.tipsList}>
          {TIPS.map((tip) => (
            <View key={tip.title} style={styles.tipItem}>
              <View style={styles.tipIconWrap}>
                <Ionicons name={tip.icon} size={18} color={COLORS.info} />
              </View>
              <View style={styles.tipTextWrap}>
                <Text style={styles.tipTitle}>{tip.title}</Text>
                <Text style={styles.tipBody}>{tip.body}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Unified All-App Streak & Recovery Days */}
      <UnifiedStreakCard
        streak={cloudSync.streak}
        onUpdateRestDays={cloudSync.updateRestDays}
        accentColor={COLORS.accent}
      />

      {/* About & One-Time Unlock */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Program Access &amp; Story</Text>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>
              {entitlement.previewFreeTier || !entitlement.isUnlocked
                ? 'Free Trial (Weeks 1–2)'
                : 'Full 9-Week Plan Unlocked'}
            </Text>
            <Text style={styles.rowSub}>
              {entitlement.previewFreeTier || !entitlement.isUnlocked
                ? `Unlock Weeks 3–9 forever with a one-time ${UNLOCK_DISPLAY_PRICE} purchase — no subscription.`
                : 'All 27 workouts unlocked forever. No subscriptions.'}
            </Text>
          </View>
          {(entitlement.previewFreeTier || !entitlement.isUnlocked) && (
            <Pressable
              onPress={onOpenUnlock}
              style={({ pressed }) => [
                styles.unlockPillBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.unlockPillBtnText}>Unlock</Text>
            </Pressable>
          )}
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Preview Free Tier (Weeks 1–2)</Text>
            <Text style={styles.rowSub}>
              Test the locked Weeks 3–9 paywall experience locally
            </Text>
          </View>
          <Switch
            value={entitlement.previewFreeTier}
            onValueChange={onTogglePreviewFreeTier}
            trackColor={{ false: COLORS.border, true: COLORS.accent }}
            thumbColor={COLORS.white}
          />
        </View>

        <Pressable
          style={({ pressed }) => [styles.aboutBtn, pressed && { opacity: 0.8 }]}
          onPress={onOpenAbout}
        >
          <Ionicons name="heart-outline" size={18} color={COLORS.accent} />
          <Text style={styles.aboutBtnText}>Why I Built This App</Text>
          <Ionicons
            name="chevron-forward"
            size={16}
            color={COLORS.textMuted}
            style={{ marginLeft: 'auto' }}
          />
        </Pressable>
      </View>

      {/* App Updates */}
      <FeedbackCard appId="c25k" appVersion="1.0.0" accentColor={COLORS.accent} />

      <AppUpdateCard accentColor={COLORS.accent} appVersion="1.0.0" />

      {/* Account Sign Out */}
      <AccountSignOutRow
        email={cloudSync.session?.user.email}
        displayName={cloudSync.session?.user.displayName}
        onSignOut={cloudSync.signOut}
      />

      {/* Progress Management */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Program Data</Text>
        <Text style={styles.dataHint}>
          You have completed {completedCount} of 27 workouts.
        </Text>
        <Pressable
          style={({ pressed }) => [
            styles.dangerBtn,
            completedCount === 0 && styles.dangerBtnDisabled,
            pressed && completedCount > 0 && { opacity: 0.8 },
          ]}
          disabled={completedCount === 0}
          onPress={handleConfirmReset}
        >
          <Ionicons
            name="trash-outline"
            size={18}
            color={completedCount === 0 ? COLORS.textMuted : COLORS.danger}
          />
          <Text
            style={[
              styles.dangerBtnText,
              completedCount === 0 && styles.dangerBtnTextDisabled,
            ]}
          >
            Reset All Progress
          </Text>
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
    paddingBottom: 36,
    gap: 16,
  },
  header: {
    marginBottom: 4,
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
    marginBottom: 10,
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
  unlockPillBtn: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  unlockPillBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.white,
  },
  aboutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
  },
  aboutBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  tipsList: {
    gap: 14,
    marginTop: 4,
  },
  tipItem: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  tipIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.infoSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  tipTextWrap: {
    flex: 1,
  },
  tipTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  tipBody: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  dataHint: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 12,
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
  dangerBtnTextDisabled: {
    color: COLORS.textMuted,
  },
  restRow: {
    flexDirection: 'row',
    gap: 8,
  },
  restChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  restChipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  restChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  restChipTextActive: {
    color: COLORS.accent,
  },
});
