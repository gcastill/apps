import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export interface AuthGateScreenProps {
  appName: string;
  subtitle: string;
  iconName: keyof typeof Ionicons.glyphMap;
  accentColor: string;
  checking: boolean;
  signingIn: boolean;
  errorMessage?: string | null;
  onSignIn: () => void;
}

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  appName,
  subtitle,
  iconName,
  accentColor,
  checking,
  signingIn,
  errorMessage,
  onSignIn,
}) => {
  return (
    <View style={styles.root}>
      <View style={styles.card}>
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: `${accentColor}22`,
              borderColor: `${accentColor}55`,
            },
          ]}
        >
          <Ionicons name={iconName} size={34} color={accentColor} />
        </View>

        <Text style={styles.title}>{appName}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>

        {checking ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={accentColor} />
            <Text style={styles.loadingText}>Checking session...</Text>
          </View>
        ) : (
          <>
            <Text style={styles.body}>
              Sign in with Google to access your workouts and automatically keep
              your progress synced across devices.
            </Text>

            <Pressable
              style={({ pressed }) => [
                styles.signInBtn,
                { backgroundColor: accentColor },
                signingIn && { opacity: 0.7 },
                pressed && !signingIn && { opacity: 0.88 },
              ]}
              disabled={signingIn}
              onPress={onSignIn}
            >
              {signingIn ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="logo-google" size={18} color="#FFFFFF" />
              )}
              <Text style={styles.signInText}>
                {signingIn ? 'Signing in...' : 'Continue with Google'}
              </Text>
            </Pressable>

            {errorMessage ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color="#FB7185" />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0B101B',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#111827',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#1F2A3E',
    padding: 26,
    alignItems: 'center',
  },
  iconWrap: {
    width: 68,
    height: 68,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: '#F8FAFC',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 4,
  },
  loadingBox: {
    marginTop: 28,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: '#94A3B8',
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
    color: '#CBD5E1',
    textAlign: 'center',
    marginTop: 18,
    marginBottom: 22,
  },
  signInBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: 14,
  },
  signInText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  errorBox: {
    marginTop: 14,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(251, 113, 133, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#FDA4AF',
    lineHeight: 17,
  },
});
