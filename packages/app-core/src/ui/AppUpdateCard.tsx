import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const UI = {
  surface: '#111822',
  surfaceSubtle: '#161F2C',
  border: '#243144',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#8B9BB2',
  accent: '#10B981',
  success: '#22C55E',
  successSoft: 'rgba(34, 197, 94, 0.16)',
  danger: '#FB7185',
  dangerSoft: 'rgba(251, 113, 133, 0.16)',
  white: '#FFFFFF',
} as const;

export interface AppUpdateCardProps {
  accentColor?: string;
  appVersion?: string;
}

type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'ready'
  | 'uptodate'
  | 'dev'
  | 'error';

export const AppUpdateCard: React.FC<AppUpdateCardProps> = ({
  accentColor = UI.accent,
  appVersion = '1.0.0',
}) => {
  const [status, setStatus] = useState<UpdateStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);

  const channelLabel = Updates.channel || 'standalone';
  const shortUpdateId = Updates.updateId
    ? Updates.updateId.slice(0, 8)
    : 'embedded';

  const handleCheck = async () => {
    if (!Updates.isEnabled) {
      setStatus('dev');
      setMessage(
        'Dev mode active — OTA updates run automatically in installed builds.'
      );
      return;
    }

    try {
      setStatus('checking');
      setMessage('Checking Expo for new updates...');
      const result = await Updates.checkForUpdateAsync();

      if (!result.isAvailable) {
        setStatus('uptodate');
        setMessage('You are running the latest version.');
        return;
      }

      setStatus('downloading');
      setMessage('Update found! Downloading...');
      await Updates.fetchUpdateAsync();
      setStatus('ready');
      setMessage('Update downloaded and ready to apply.');

      Alert.alert(
        'Update Ready',
        'A new update has been downloaded. Restart the app now to apply it?',
        [
          { text: 'Later', style: 'cancel' },
          {
            text: 'Restart Now',
            onPress: () => {
              Updates.reloadAsync().catch(() => {});
            },
          },
        ]
      );
    } catch (err) {
      setStatus('error');
      const detail =
        err instanceof Error ? err.message : 'Unable to reach update server.';
      setMessage(detail);
    }
  };

  const handleReload = () => {
    Updates.reloadAsync().catch(() => {});
  };

  const busy = status === 'checking' || status === 'downloading';

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>App Updates</Text>
        <View style={styles.versionPill}>
          <Text style={styles.versionPillText}>
            v{appVersion} · {channelLabel}
          </Text>
        </View>
      </View>

      <Text style={styles.metaText}>
        Build: {shortUpdateId}
        {Updates.createdAt
          ? ` · Updated ${new Date(Updates.createdAt).toLocaleDateString()}`
          : ''}
      </Text>

      {message ? (
        <View
          style={[
            styles.statusBanner,
            status === 'uptodate' && { backgroundColor: UI.successSoft },
            status === 'ready' && { backgroundColor: `${accentColor}26` },
            status === 'error' && { backgroundColor: UI.dangerSoft },
          ]}
        >
          <Ionicons
            name={
              status === 'uptodate'
                ? 'checkmark-circle'
                : status === 'ready'
                  ? 'sparkles'
                  : status === 'error'
                    ? 'alert-circle'
                    : 'information-circle'
            }
            size={16}
            color={
              status === 'uptodate'
                ? UI.success
                : status === 'ready'
                  ? accentColor
                  : status === 'error'
                    ? UI.danger
                    : UI.textSecondary
            }
          />
          <Text style={styles.statusText}>{message}</Text>
        </View>
      ) : null}

      {status === 'ready' ? (
        <Pressable
          style={[styles.primaryBtn, { backgroundColor: accentColor }]}
          onPress={handleReload}
        >
          <Ionicons name="refresh" size={18} color={UI.white} />
          <Text style={styles.primaryBtnText}>Restart &amp; Apply Update</Text>
        </Pressable>
      ) : (
        <Pressable
          style={({ pressed }) => [
            styles.checkBtn,
            {
              backgroundColor: `${accentColor}1E`,
              borderColor: accentColor,
            },
            busy && { opacity: 0.7 },
            pressed && !busy && { opacity: 0.85 },
          ]}
          disabled={busy}
          onPress={handleCheck}
        >
          {busy ? (
            <ActivityIndicator size="small" color={accentColor} />
          ) : (
            <Ionicons
              name="cloud-download-outline"
              size={18}
              color={accentColor}
            />
          )}
          <Text style={[styles.checkBtnText, { color: accentColor }]}>
            {status === 'checking'
              ? 'Checking...'
              : status === 'downloading'
                ? 'Downloading...'
                : 'Check for Updates'}
          </Text>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: UI.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: UI.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: UI.textPrimary,
  },
  versionPill: {
    backgroundColor: UI.surfaceSubtle,
    borderWidth: 1,
    borderColor: UI.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  versionPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: UI.textSecondary,
  },
  metaText: {
    fontSize: 12,
    color: UI.textMuted,
    marginTop: 6,
    fontVariant: ['tabular-nums'],
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: UI.surfaceSubtle,
  },
  statusText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: UI.textPrimary,
    lineHeight: 18,
  },
  checkBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  checkBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  primaryBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: UI.white,
  },
});
