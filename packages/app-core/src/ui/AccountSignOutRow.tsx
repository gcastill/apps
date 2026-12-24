import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { deleteCloudAccount } from '../cloud/api';

export interface AccountSignOutRowProps {
  email?: string | null;
  displayName?: string | null;
  onSignOut: () => void | Promise<void>;
}

export const AccountSignOutRow: React.FC<AccountSignOutRowProps> = ({
  email,
  displayName,
  onSignOut,
}) => {
  const label = email || displayName || 'Signed In';
  const [deleting, setDeleting] = useState(false);

  const handleSignOut = () => {
    Alert.alert(
      'Sign Out?',
      'You will need to sign in with Google again to use the app.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: () => {
            void onSignOut();
          },
        },
      ]
    );
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account & All Data?',
      'This permanently deletes your cloud workouts, backups, weigh-ins, coaching history, and feedback across all apps. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Final Confirmation',
              'Are you sure you want to permanently delete your account and all cloud data?',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete Permanently',
                  style: 'destructive',
                  onPress: async () => {
                    setDeleting(true);
                    try {
                      await deleteCloudAccount();
                      await onSignOut();
                      Alert.alert(
                        'Account Deleted',
                        'Your cloud account and all associated data have been permanently deleted.'
                      );
                    } catch (err) {
                      Alert.alert(
                        'Deletion Failed',
                        err instanceof Error
                          ? err.message
                          : 'Could not delete account. Please try again.'
                      );
                    } finally {
                      setDeleting(false);
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.info}>
          <Text style={styles.eyebrow}>Account</Text>
          <Text style={styles.email} numberOfLines={1}>
            {label}
          </Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.btn, pressed && { opacity: 0.8 }]}
          onPress={handleSignOut}
          disabled={deleting}
        >
          <Ionicons name="log-out-outline" size={16} color="#FB7185" />
          <Text style={styles.btnText}>Sign Out</Text>
        </Pressable>
      </View>

      <Pressable
        style={({ pressed }) => [
          styles.deleteRow,
          pressed && { opacity: 0.75 },
        ]}
        onPress={handleDeleteAccount}
        disabled={deleting}
      >
        {deleting ? (
          <ActivityIndicator size="small" color="#FB7185" />
        ) : (
          <Ionicons name="trash-outline" size={14} color="#FB7185" />
        )}
        <Text style={styles.deleteText}>
          {deleting ? 'Deleting account…' : 'Delete Account & Cloud Data'}
        </Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: 12,
    backgroundColor: '#111822',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#243144',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  info: {
    flex: 1,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: '#8B9BB2',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  email: {
    fontSize: 13,
    fontWeight: '600',
    color: '#F8FAFC',
    marginTop: 2,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(251, 113, 133, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
  },
  btnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FB7185',
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  deleteText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FB7185',
  },
});
