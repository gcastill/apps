import { Ionicons } from '@expo/vector-icons';
import {
  AccountSignOutRow,
  AppUpdateCard,
  type AuthUserProfile,
} from '@gcastill/app-core';
import {
  VISION_THEME_OPTIONS,
  type BoardThemeKey,
  type VisionThemeGroupId,
} from '@gcastill/chess-core';
import React from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import type { TrainerPrefs } from '../services/trainerService';

export interface SettingsScreenProps {
  user: AuthUserProfile | null;
  prefs: TrainerPrefs;
  lastSyncedAt: string | null;
  syncing: boolean;
  onUpdatePrefs: (next: TrainerPrefs) => void;
  onSyncNow: () => void;
  onResetProgress: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const BOARD_THEME_OPTIONS: Array<{ key: BoardThemeKey; label: string; swatch: string }> = [
  { key: 'green', label: 'Tournament Green', swatch: '#769656' },
  { key: 'wood', label: 'Classic Wood', swatch: '#B58863' },
  { key: 'slate', label: 'Midnight Slate', swatch: '#5A606B' },
];

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  user,
  prefs,
  lastSyncedAt,
  syncing,
  onUpdatePrefs,
  onSyncNow,
  onResetProgress,
  onSignOut,
}) => {
  const handleConfirmReset = () => {
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        window.confirm(
          'Reset all Board Vision progress, rating, streak, and history back to Tier 1?'
        )
      ) {
        onResetProgress();
      }
      return;
    }
    Alert.alert(
      'Reset All Progress?',
      'This clears your Vision Rating, streaks, unlocked tiers, and puzzle history across devices.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            onResetProgress();
          },
        },
      ]
    );
  };
  const toggleTheme = (id: VisionThemeGroupId) => {
    const current = prefs.selectedThemes ?? ['hangingPiece'];
    const exists = current.includes(id);
    if (exists) {
      if (current.length <= 1) return; // keep at least 1 theme active
      onUpdatePrefs({
        ...prefs,
        selectedThemes: current.filter((t) => t !== id),
      });
    } else {
      onUpdatePrefs({
        ...prefs,
        selectedThemes: [...current, id],
      });
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      {/* Puzzle Themes */}
      <View style={styles.card}>
        <View style={styles.themeHeaderRow}>
          <Text style={styles.cardTitle}>Puzzle Themes</Text>
          <View style={styles.presetRow}>
            <Pressable
              style={styles.presetBtn}
              onPress={() =>
                onUpdatePrefs({ ...prefs, selectedThemes: ['hangingPiece'] })
              }
            >
              <Text style={styles.presetBtnText}>Hanging Only</Text>
            </Pressable>
            <Pressable
              style={styles.presetBtn}
              onPress={() =>
                onUpdatePrefs({
                  ...prefs,
                  selectedThemes: VISION_THEME_OPTIONS.map((o) => o.id),
                })
              }
            >
              <Text style={styles.presetBtnText}>All Tactics</Text>
            </Pressable>
          </View>
        </View>
        <Text style={styles.cardSub}>
          Choose which tactical motifs appear in your training queue.
        </Text>
        <View style={styles.themeRow}>
          {VISION_THEME_OPTIONS.map((opt) => {
            const active = (prefs.selectedThemes ?? ['hangingPiece']).includes(
              opt.id
            );
            return (
              <Pressable
                key={opt.id}
                style={[styles.themeChip, active && styles.themeChipActive]}
                onPress={() => toggleTheme(opt.id)}
              >
                <Ionicons
                  name={active ? 'checkmark-circle' : 'ellipse-outline'}
                  size={15}
                  color={active ? '#34D399' : '#64748B'}
                />
                <Text
                  style={[
                    styles.themeLabel,
                    active && styles.themeLabelActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.divider} />

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Show Theme Upfront</Text>
            <Text style={styles.cardSub}>
              Display the tactical motif (e.g. Fork, Pin) before you solve. Turn
              off for realistic game-like calculation.
            </Text>
          </View>
          <Switch
            value={Boolean(prefs.showThemeHint)}
            onValueChange={(v) =>
              onUpdatePrefs({ ...prefs, showThemeHint: v })
            }
            trackColor={{ false: '#1E293B', true: '#10B981' }}
            thumbColor="#F8FAFC"
          />
        </View>
      </View>

      {/* Board Theme */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Board Theme</Text>
        <View style={styles.themeRow}>
          {BOARD_THEME_OPTIONS.map((opt) => {
            const active = prefs.boardTheme === opt.key;
            return (
              <Pressable
                key={opt.key}
                style={[styles.themeChip, active && styles.themeChipActive]}
                onPress={() =>
                  onUpdatePrefs({ ...prefs, boardTheme: opt.key })
                }
              >
                <View
                  style={[styles.swatch, { backgroundColor: opt.swatch }]}
                />
                <Text
                  style={[
                    styles.themeLabel,
                    active && styles.themeLabelActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Difficulty Toggle */}
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Flipped Board Challenge</Text>
            <Text style={styles.cardSub}>
              View positions from the opponent’s perspective for extra
              visualization difficulty.
            </Text>
          </View>
          <Switch
            value={prefs.flippedChallenge}
            onValueChange={(v) =>
              onUpdatePrefs({ ...prefs, flippedChallenge: v })
            }
            trackColor={{ false: '#1E293B', true: '#10B981' }}
            thumbColor="#F8FAFC"
          />
        </View>
      </View>

      {/* Cloud Sync */}
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Cloud Sync</Text>
            <Text style={styles.cardSub}>
              {lastSyncedAt
                ? `Last synced: ${new Date(lastSyncedAt).toLocaleTimeString()}`
                : 'Synced automatically after every puzzle.'}
            </Text>
          </View>
          <Pressable
            style={styles.syncBtn}
            disabled={syncing}
            onPress={onSyncNow}
          >
            <Ionicons name="refresh" size={15} color="#38BDF8" />
            <Text style={styles.syncBtnText}>
              {syncing ? 'Syncing…' : 'Sync'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Reset Progress */}
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Reset Training Progress</Text>
            <Text style={styles.cardSub}>
              Reset Vision Rating to 1000, clear puzzle history, and restart from
              Tier 1.
            </Text>
          </View>
          <Pressable style={styles.dangerBtn} onPress={handleConfirmReset}>
            <Ionicons name="trash-outline" size={15} color="#F87171" />
            <Text style={styles.dangerBtnText}>Reset</Text>
          </Pressable>
        </View>
      </View>

      {/* OTA Updates & Account */}
      <AppUpdateCard accentColor="#10B981" />

      <AccountSignOutRow
        email={user?.email}
        displayName={user?.displayName}
        onSignOut={onSignOut}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  container: {
    padding: 14,
    paddingBottom: 32,
    gap: 14,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  cardSub: {
    color: '#94A3B8',
    fontSize: 12.5,
    marginTop: 2,
    lineHeight: 17,
  },
  themeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  themeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 6,
  },
  presetBtn: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  presetBtnText: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: '#1E293B',
    marginVertical: 4,
  },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0B0F14',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  themeChipActive: {
    borderColor: '#10B981',
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 4,
  },
  themeLabel: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
  },
  themeLabelActive: {
    color: '#34D399',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  syncBtnText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '700',
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dangerBtnText: {
    color: '#F87171',
    fontSize: 13,
    fontWeight: '700',
  },
});
