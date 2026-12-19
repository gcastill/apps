import { Ionicons } from '@expo/vector-icons';
import {
  AppUpdateCard,
  type StoredAuthSession,
} from '@running/workout-core';
import React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { CHESS_COLORS } from '../theme';
import type { RatedFilter, TrackedAccount } from '../types';

export function AccountsCloudScreen({
  session,
  cloudStatus,
  cloudError,
  onSignInGoogle,
  onSignOutGoogle,
  onSyncCloudNow,
  accounts,
  syncing,
  zenMode,
  monthsToFetch,
  ratedFilter,
  lastSyncedAt,
  onToggleZen,
  onChangeMonths,
  onChangeRated,
  onToggleAccount,
  onRemoveAccount,
  onOpenAddAccount,
  onSyncLive,
  onFullResync,
  onLoadSample,
  onClearLocal,
}: {
  session: StoredAuthSession | null;
  cloudStatus: 'idle' | 'syncing' | 'synced' | 'error';
  cloudError: string | null;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  onSyncCloudNow: () => void;
  accounts: TrackedAccount[];
  syncing: boolean;
  zenMode: boolean;
  monthsToFetch: number;
  ratedFilter: RatedFilter;
  lastSyncedAt: number | null;
  onToggleZen: (v: boolean) => void;
  onChangeMonths: (m: number) => void;
  onChangeRated: (r: RatedFilter) => void;
  onToggleAccount: (id: string) => void;
  onRemoveAccount: (id: string) => void;
  onOpenAddAccount: () => void;
  onSyncLive: () => void;
  onFullResync: () => void;
  onLoadSample: () => void;
  onClearLocal: () => void;
}) {
  const monthOptions = [
    { value: 1, label: '1 mo' },
    { value: 3, label: '3 mo' },
    { value: 6, label: '6 mo' },
    { value: 12, label: '12 mo' },
    { value: 0, label: 'All' },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      {/* AWS Cloud Account Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="cloud-done" size={18} color={CHESS_COLORS.sky} />
            <Text style={styles.cardTitle}>Cloud Sync (AWS)</Text>
          </View>
          {cloudStatus === 'syncing' && (
            <ActivityIndicator size="small" color={CHESS_COLORS.sky} />
          )}
        </View>

        {!session ? (
          <>
            <Text style={styles.bodyText}>
              Sign in with Google to save your tracked Chess.com & Lichess
              accounts and preferences in the cloud across your phone and web.
            </Text>
            <Pressable style={styles.googleBtn} onPress={onSignInGoogle}>
              <Ionicons name="logo-google" size={16} color="#06120D" />
              <Text style={styles.googleBtnText}>Continue with Google</Text>
            </Pressable>
          </>
        ) : (
          <>
            <View style={styles.userRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.userName}>
                  {session.user.displayName || session.user.email || 'Signed In'}
                </Text>
                {session.user.email && (
                  <Text style={styles.userEmail}>{session.user.email}</Text>
                )}
              </View>
              <View style={styles.syncedPill}>
                <Text style={styles.syncedPillText}>
                  {cloudStatus === 'error' ? 'Error' : 'Synced'}
                </Text>
              </View>
            </View>
            <View style={styles.btnRow}>
              <Pressable style={styles.secondaryBtn} onPress={onSyncCloudNow}>
                <Ionicons name="sync" size={15} color={CHESS_COLORS.sky} />
                <Text style={styles.secondaryBtnText}>Sync Cloud</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={onSignOutGoogle}>
                <Ionicons
                  name="log-out-outline"
                  size={15}
                  color={CHESS_COLORS.rose}
                />
                <Text
                  style={[styles.secondaryBtnText, { color: CHESS_COLORS.rose }]}
                >
                  Sign Out
                </Text>
              </Pressable>
            </View>
          </>
        )}

        {Boolean(cloudError) && (
          <Text style={styles.errText}>{cloudError}</Text>
        )}
      </View>

      {/* Tracked Chess Accounts */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>
            Tracked Accounts ({accounts.length})
          </Text>
          <Pressable style={styles.smallAddBtn} onPress={onOpenAddAccount}>
            <Ionicons name="add" size={15} color="#06120D" />
            <Text style={styles.smallAddText}>Add</Text>
          </Pressable>
        </View>

        {accounts.length === 0 ? (
          <Text style={styles.bodyText}>
            No accounts added yet. Tap Add to link a Chess.com or Lichess
            username.
          </Text>
        ) : (
          accounts.map((acc) => (
            <View key={acc.id} style={styles.accRow}>
              <View style={[styles.accDot, { backgroundColor: acc.color }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.accName}>
                  {acc.username}{' '}
                  <Text style={styles.accTag}>
                    ({acc.platform === 'chesscom' ? 'Chess.com' : 'Lichess'})
                  </Text>
                </Text>
                <Text style={styles.accSub}>
                  {acc.label ? `${acc.label} · ` : ''}
                  {acc.gamesCount ?? 0} games
                  {acc.status === 'error' && acc.errorMsg
                    ? ` · ${acc.errorMsg}`
                    : ''}
                </Text>
              </View>
              <Switch
                value={acc.enabled}
                onValueChange={() => onToggleAccount(acc.id)}
                trackColor={{
                  false: CHESS_COLORS.surfaceHover,
                  true: CHESS_COLORS.emeraldSoft,
                }}
                thumbColor={
                  acc.enabled ? CHESS_COLORS.emerald : CHESS_COLORS.textMuted
                }
              />
              <Pressable
                onPress={() => onRemoveAccount(acc.id)}
                hitSlop={8}
                style={styles.trashBtn}
              >
                <Ionicons
                  name="trash-outline"
                  size={17}
                  color={CHESS_COLORS.rose}
                />
              </Pressable>
            </View>
          ))
        )}

        <View style={[styles.btnRow, { marginTop: 12 }]}>
          <Pressable
            style={[styles.primaryBtn, syncing && { opacity: 0.6 }]}
            onPress={onSyncLive}
            disabled={syncing || accounts.length === 0}
          >
            <Ionicons name="refresh" size={15} color="#06120D" />
            <Text style={styles.primaryBtnText}>
              {syncing ? 'Syncing...' : 'Sync Live'}
            </Text>
          </Pressable>
          <Pressable
            style={styles.secondaryBtn}
            onPress={onFullResync}
            disabled={syncing || accounts.length === 0}
          >
            <Ionicons
              name="reload"
              size={15}
              color={CHESS_COLORS.textSecondary}
            />
            <Text style={styles.secondaryBtnText}>Full Resync</Text>
          </Pressable>
        </View>
        {lastSyncedAt && (
          <Text style={styles.syncFoot}>
            Last synced: {new Date(lastSyncedAt).toLocaleString()}
          </Text>
        )}
      </View>

      {/* Preferences */}
      <View style={styles.card}>
        <Text style={[styles.cardTitle, { marginBottom: 12 }]}>
          Preferences
        </Text>

        <View style={styles.prefRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.prefTitle}>Zen Mode</Text>
            <Text style={styles.prefSub}>
              Hide ELO ratings to focus on openings & process
            </Text>
          </View>
          <Switch
            value={zenMode}
            onValueChange={onToggleZen}
            trackColor={{
              false: CHESS_COLORS.surfaceHover,
              true: CHESS_COLORS.emeraldSoft,
            }}
            thumbColor={zenMode ? CHESS_COLORS.emerald : CHESS_COLORS.textMuted}
          />
        </View>

        <Text style={styles.prefSectionLbl}>History Window</Text>
        <View style={styles.pillRow}>
          {monthOptions.map((opt) => (
            <Pressable
              key={opt.value}
              onPress={() => onChangeMonths(opt.value)}
              style={[
                styles.pill,
                monthsToFetch === opt.value && styles.pillActive,
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  monthsToFetch === opt.value && styles.pillTextActive,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.prefSectionLbl}>Default Rated Filter</Text>
        <View style={styles.pillRow}>
          {(['rated', 'all', 'unrated'] as const).map((r) => (
            <Pressable
              key={r}
              onPress={() => onChangeRated(r)}
              style={[styles.pill, ratedFilter === r && styles.pillActive]}
            >
              <Text
                style={[
                  styles.pillText,
                  ratedFilter === r && styles.pillTextActive,
                ]}
              >
                {r.charAt(0).toUpperCase() + r.slice(1)}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={[styles.btnRow, { marginTop: 14 }]}>
          <Pressable style={styles.secondaryBtn} onPress={onLoadSample}>
            <Ionicons name="sparkles" size={14} color={CHESS_COLORS.amber} />
            <Text style={styles.secondaryBtnText}>Sample Preview</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={onClearLocal}>
            <Ionicons
              name="trash-bin-outline"
              size={14}
              color={CHESS_COLORS.rose}
            />
            <Text
              style={[styles.secondaryBtnText, { color: CHESS_COLORS.rose }]}
            >
              Clear Cache
            </Text>
          </Pressable>
        </View>
      </View>

      {/* OTA App Update Card (native builds) */}
      {Platform.OS !== 'web' && (
        <AppUpdateCard accentColor={CHESS_COLORS.emerald} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 14,
    paddingBottom: 36,
    gap: 12,
  },
  card: {
    backgroundColor: CHESS_COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    padding: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardTitle: {
    color: CHESS_COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  bodyText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 12,
  },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: CHESS_COLORS.sky,
    paddingVertical: 12,
    borderRadius: 11,
  },
  googleBtnText: {
    color: '#06120D',
    fontSize: 14,
    fontWeight: '700',
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  userName: {
    color: CHESS_COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  userEmail: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
  },
  syncedPill: {
    backgroundColor: CHESS_COLORS.emeraldSoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  syncedPillText: {
    color: CHESS_COLORS.emerald,
    fontSize: 11,
    fontWeight: '700',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: CHESS_COLORS.emerald,
    paddingVertical: 11,
    borderRadius: 10,
  },
  primaryBtnText: {
    color: '#06120D',
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: CHESS_COLORS.border,
    paddingVertical: 10,
    borderRadius: 10,
  },
  secondaryBtnText: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  errText: {
    color: CHESS_COLORS.rose,
    fontSize: 12,
    marginTop: 8,
  },
  smallAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: CHESS_COLORS.emerald,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  smallAddText: {
    color: '#06120D',
    fontSize: 12,
    fontWeight: '700',
  },
  accRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: CHESS_COLORS.borderSubtle,
  },
  accDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  accName: {
    color: CHESS_COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  accTag: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '500',
  },
  accSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  trashBtn: {
    padding: 4,
  },
  syncFoot: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    marginTop: 8,
    textAlign: 'center',
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  prefTitle: {
    color: CHESS_COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  prefSub: {
    color: CHESS_COLORS.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  prefSectionLbl: {
    color: CHESS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 7,
    marginTop: 6,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: CHESS_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: CHESS_COLORS.borderSubtle,
  },
  pillActive: {
    backgroundColor: CHESS_COLORS.emeraldSoft,
    borderColor: CHESS_COLORS.emerald,
  },
  pillText: {
    color: CHESS_COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  pillTextActive: {
    color: CHESS_COLORS.emerald,
    fontWeight: '700',
  },
});
