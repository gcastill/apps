import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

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

  const handlePress = () => {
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

  return (
    <View style={styles.card}>
      <View style={styles.info}>
        <Text style={styles.eyebrow}>Account</Text>
        <Text style={styles.email} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [styles.btn, pressed && { opacity: 0.8 }]}
        onPress={handlePress}
      >
        <Ionicons name="log-out-outline" size={16} color="#FB7185" />
        <Text style={styles.btnText}>Sign Out</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#111822',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#243144',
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
});
