import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { COLORS } from '../theme';

interface AboutModalProps {
  visible: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ visible, onClose }) => {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>ABOUT THIS APP</Text>
            <Text style={styles.title}>Why I Built Couch to 5K</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={24} color={COLORS.textPrimary} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.callout}>
            <Ionicons name="heart-circle" size={26} color={COLORS.accent} />
            <Text style={styles.calloutText}>
              Built by an indie runner — no recurring subscriptions, no ad
              clutter, and no guilt-tripping streaks.
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Tired of $60/year timer apps</Text>
            <Text style={styles.body}>
              When I started getting back into running, almost every Couch to 5K
              app I tried locked a basic interval timer behind an expensive
              monthly subscription, spammed pop-ups mid-run, or fought with my
              music and watch data.
            </Text>
            <Text style={styles.body}>
              So I built the running coach I actually wanted to use on the
              treadmill and outdoors: clear voice cues that duck your music
              cleanly, Spotify controls right on the workout screen, a live
              Chromecast TV board for treadmill days, and real heart-rate zone
              charts pulled from your watch.
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              Try 2 weeks free. Pay once, own it forever.
            </Text>
            <Text style={styles.body}>
              A 9-week running plan shouldn&apos;t require another monthly bill.
              Weeks 1 and 2 (6 full workouts) are completely free so you can run
              with the app, test it with your headphones and watch, and make sure
              it fits your routine. If you love it, a single one-time unlock
              opens Weeks 3–9 forever.
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Built for real life</Text>
            <Text style={styles.body}>
              Rest days are part of getting stronger — not a reason to lose your
              streak. Recovery walks keep your momentum going on off days, and
              every workout stays focused on showing up consistently.
            </Text>
          </View>

          <View style={styles.footerCard}>
            <Text style={styles.footerTitle}>Have an idea or found a bug?</Text>
            <Text style={styles.footerBody}>
              This app is actively built and improved from real runs. Use the{' '}
              <Text style={{ color: COLORS.textPrimary, fontWeight: '700' }}>
                Feedback &amp; Feature Requests
              </Text>{' '}
              card in Settings — every single message goes straight to me.
            </Text>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? 42 : 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: COLORS.accent,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 18,
    paddingBottom: 42,
  },
  callout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255, 90, 54, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 90, 54, 0.28)',
    borderRadius: 16,
    padding: 14,
  },
  calloutText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  body: {
    fontSize: 14,
    lineHeight: 22,
    color: COLORS.textSecondary,
  },
  footerCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 6,
    marginTop: 4,
  },
  footerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  footerBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
});
