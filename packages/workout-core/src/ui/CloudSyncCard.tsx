import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { CloudSyncController } from '../cloud/useCloudSync';
import { COLORS } from './theme';

export interface CloudSyncCardProps<T = unknown> {
  sync: CloudSyncController<T>;
  accentColor?: string;
}

const WEEKDAYS: ReadonlyArray<{ readonly day: number; readonly short: string }> = [
  { day: 0, short: 'S' },
  { day: 1, short: 'M' },
  { day: 2, short: 'T' },
  { day: 3, short: 'W' },
  { day: 4, short: 'T' },
  { day: 5, short: 'F' },
  { day: 6, short: 'S' },
];

export function CloudSyncCard<T>({
  sync,
  accentColor = COLORS.accent,
}: CloudSyncCardProps<T>) {
  const {
    session,
    streak,
    status,
    lastSyncedAt,
    errorMessage,
    signIn,
    signOut,
    backupNow,
    restoreFromCloud,
    updateRestDays,
  } = sync;

  const busy = status === 'syncing';
  const activeRestDays = streak?.restDays ?? [0];

  const handleToggleRestDay = (day: number) => {
    const exists = activeRestDays.includes(day);
    const next = exists
      ? activeRestDays.filter((d) => d !== day)
      : [...activeRestDays, day];
    if (next.length >= 7) return; // Must keep at least 1 workout day per week
    updateRestDays(next);
  };

  const handleRestorePress = () => {
    Alert.alert(
      'Restore from Cloud?',
      'This replaces this phone’s local progress with your latest saved AWS cloud backup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          onPress: () => {
            restoreFromCloud();
          },
        },
      ]
    );
  };

  const handleSignOutPress = () => {
    Alert.alert(
      'Sign Out of Cloud Backup?',
      'Your local progress stays on this device, but workouts will stop syncing to AWS until you sign back in.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: () => {
            signOut();
          },
        },
      ]
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons
            name={session ? 'cloud-done-outline' : 'cloud-outline'}
            size={18}
            color={session ? COLORS.success : accentColor}
          />
          <Text style={styles.sectionTitle}>Cloud Backup &amp; Streak</Text>
        </View>
        {session ? (
          <View
            style={[
              styles.statusPill,
              status === 'error'
                ? { backgroundColor: COLORS.dangerSoft }
                : { backgroundColor: COLORS.successSoft },
            ]}
          >
            <Text
              style={[
                styles.statusPillText,
                {
                  color:
                    status === 'error' ? COLORS.danger : COLORS.success,
                },
              ]}
            >
              {busy
                ? 'Syncing...'
                : status === 'error'
                  ? 'Offline'
                  : 'Connected'}
            </Text>
          </View>
        ) : null}
      </View>

      {!session ? (
        <>
          <Text style={styles.bodyText}>
            Sign in with Google to back up your progress to AWS and track one
            unified streak across Couch to 5K, Pushup 100, and Tread Studio.
          </Text>

          {errorMessage ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={COLORS.danger} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          <Pressable
            style={({ pressed }) => [
              styles.googleBtn,
              { backgroundColor: accentColor },
              busy && { opacity: 0.7 },
              pressed && !busy && { opacity: 0.88 },
            ]}
            disabled={busy}
            onPress={signIn}
          >
            {busy ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <Ionicons name="logo-google" size={17} color={COLORS.white} />
            )}
            <Text style={styles.googleBtnText}>
              {busy ? 'Signing in...' : 'Continue with Google'}
            </Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.accountText}>
            {session.user.displayName
              ? `${session.user.displayName} · `
              : ''}
            {session.user.email ?? 'Signed in with Google'}
          </Text>
          {lastSyncedAt ? (
            <Text style={styles.metaText}>
              Last backup: {new Date(lastSyncedAt).toLocaleString()}
            </Text>
          ) : null}

          {streak ? (
            <>
              <View style={styles.streakBox}>
                <View style={styles.streakStat}>
                  <Text style={[styles.streakNum, { color: accentColor }]}>
                    {streak.currentStreakDays}d
                  </Text>
                  <Text style={styles.streakLabel}>All-App Streak</Text>
                </View>
                <View style={styles.streakDivider} />
                <View style={styles.streakStat}>
                  <Text style={styles.streakNum}>
                    {streak.longestStreakDays}d
                  </Text>
                  <Text style={styles.streakLabel}>Best Streak</Text>
                </View>
                <View style={styles.streakDivider} />
                <View style={styles.streakStat}>
                  <Text style={[styles.streakNum, { color: COLORS.success }]}>
                    {streak.totalWorkouts}
                  </Text>
                  <Text style={styles.streakLabel}>Workouts</Text>
                </View>
              </View>

              <View style={styles.restSection}>
                <View style={styles.restHeader}>
                  <Text style={styles.restTitle}>Scheduled Rest Days</Text>
                  <Text style={styles.restHint}>Won’t break your streak</Text>
                </View>
                <View style={styles.restRow}>
                  {WEEKDAYS.map((w) => {
                    const isRest = activeRestDays.includes(w.day);
                    return (
                      <Pressable
                        key={w.day}
                        style={[
                          styles.dayPill,
                          isRest && {
                            backgroundColor: `${accentColor}26`,
                            borderColor: accentColor,
                          },
                        ]}
                        onPress={() => handleToggleRestDay(w.day)}
                      >
                        <Text
                          style={[
                            styles.dayPillText,
                            isRest && { color: accentColor },
                          ]}
                        >
                          {w.short}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </>
          ) : null}

          {errorMessage ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={COLORS.danger} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          <View style={styles.actionRow}>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryBtn,
                { borderColor: accentColor, backgroundColor: `${accentColor}1E` },
                busy && { opacity: 0.6 },
                pressed && !busy && { opacity: 0.85 },
              ]}
              disabled={busy}
              onPress={() => backupNow()}
            >
              {busy ? (
                <ActivityIndicator size="small" color={accentColor} />
              ) : (
                <Ionicons
                  name="cloud-upload-outline"
                  size={16}
                  color={accentColor}
                />
              )}
              <Text style={[styles.secondaryBtnText, { color: accentColor }]}>
                Back Up Now
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.secondaryBtn,
                styles.neutralBtn,
                busy && { opacity: 0.6 },
                pressed && !busy && { opacity: 0.85 },
              ]}
              disabled={busy}
              onPress={handleRestorePress}
            >
              <Ionicons
                name="cloud-download-outline"
                size={16}
                color={COLORS.textPrimary}
              />
              <Text
                style={[styles.secondaryBtnText, { color: COLORS.textPrimary }]}
              >
                Restore
              </Text>
            </Pressable>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.signOutBtn,
              pressed && { opacity: 0.7 },
            ]}
            onPress={handleSignOutPress}
          >
            <Text style={styles.signOutText}>Sign Out</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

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
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  bodyText: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
    marginTop: 8,
  },
  accountText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 8,
  },
  metaText: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 3,
  },
  streakBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
    marginTop: 12,
  },
  streakStat: {
    flex: 1,
    alignItems: 'center',
  },
  streakDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border,
  },
  streakNum: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  streakLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  restSection: {
    marginTop: 12,
  },
  restHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  restTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  restHint: {
    fontSize: 11,
    color: COLORS.textMuted,
    fontWeight: '600',
  },
  restRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dayPill: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textSecondary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: COLORS.dangerSoft,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textPrimary,
    lineHeight: 17,
  },
  googleBtn: {
    marginTop: 14,
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  googleBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.white,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  neutralBtn: {
    backgroundColor: COLORS.surfaceSubtle,
    borderColor: COLORS.border,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
  },
  signOutBtn: {
    alignSelf: 'center',
    marginTop: 12,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  signOutText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
});
