import { Ionicons } from '@expo/vector-icons';
import type { FitnessAppId } from '@gcastill/app-core';
import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { COLORS } from './theme';

export const FITNESS_SITE_BASE_URL =
  'https://fitness-apps.twistedmixes.workers.dev';
export const TERMS_OF_USE_URL = `${FITNESS_SITE_BASE_URL}/terms.html`;
export const PRIVACY_POLICY_URL = `${FITNESS_SITE_BASE_URL}/privacy.html`;

interface AboutSection {
  title: string;
  paragraphs: string[];
}

interface AppAboutContent {
  title: string;
  callout: string;
  sections: AboutSection[];
}

const ABOUT_CONTENT: Record<FitnessAppId, AppAboutContent> = {
  c25k: {
    title: 'Why I Built Couch to 5K',
    callout:
      'Built by an indie runner — no recurring subscriptions, no ad clutter, and no guilt-tripping streaks.',
    sections: [
      {
        title: 'Tired of $60/year timer apps',
        paragraphs: [
          'When I started getting back into running, almost every Couch to 5K app I tried locked a basic interval timer behind an expensive monthly subscription, spammed pop-ups mid-run, or fought with my music and watch data.',
          'So I built the running coach I actually wanted to use on the treadmill and outdoors: clear voice cues that duck your music cleanly, Spotify controls right on the workout screen, a live Chromecast TV board for treadmill days, and real heart-rate zone charts pulled from your watch.',
        ],
      },
      {
        title: 'Try 2 weeks free. Pay once, own it forever.',
        paragraphs: [
          "A 9-week running plan shouldn't require another monthly bill. Weeks 1 and 2 (6 full workouts) are completely free so you can run with the app, test it with your headphones and watch, and make sure it fits your routine. If you love it, a single one-time unlock opens Weeks 3–9 forever.",
        ],
      },
      {
        title: 'Built for real life',
        paragraphs: [
          'Rest days are part of getting stronger — not a reason to lose your streak. Recovery walks keep your momentum going on off days, and every workout stays focused on showing up consistently.',
        ],
      },
    ],
  },
  'tread-studio': {
    title: 'Why I Built Tread Studio',
    callout:
      'Built by an indie runner — studio-style treadmill coaching without recurring subscriptions or ad clutter.',
    sections: [
      {
        title: 'Studio energy on your own treadmill',
        paragraphs: [
          'I loved the structure of Base, Push, and All-Out treadmill blocks, but I wanted a fast, reliable coach I could run at home or at any gym without paying another monthly app subscription.',
          'Tread Studio gives you customizable Power Walker, Jogger, and Runner paces, curated templates and benchmarks, a daily workout generator, voice cues that duck your music cleanly, Spotify controls, and a live Chromecast TV board.',
        ],
      },
      {
        title: 'Built for real life',
        paragraphs: [
          'Your workouts sync cleanly across all your fitness apps, with watch heart-rate zone charts and a unified streak that respects scheduled recovery days instead of punishing you for resting.',
        ],
      },
    ],
  },
  'pushup-100': {
    title: 'Why I Built Pushup 100',
    callout:
      'Built by an indie developer — a focused 6-week pushup progression with no subscriptions and no ad clutter.',
    sections: [
      {
        title: 'Simple, consistent strength building',
        paragraphs: [
          'Most bodyweight workout apps bury a simple progression behind noisy feeds, pop-ups, and $60/year paywalls. I wanted a clean companion that makes it effortless to hit a few sets throughout the day and steadily build toward 100 pushups a day.',
          'Pushup 100 combines a structured 6-week ramp, grease-the-groove daily logging, audio/haptic rest timers, form variations, and cloud sync so your streak stays connected with your running workouts.',
        ],
      },
      {
        title: 'Built for real life',
        paragraphs: [
          'Progress comes from showing up consistently, not burning out. Adjust your form variation, rest timer, or daily target anytime — and take recovery days without breaking your momentum.',
        ],
      },
    ],
  },
};

async function openExternalUrl(url: string, label: string): Promise<void> {
  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      Alert.alert('Unable to Open Link', `Could not open ${label}.`);
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert('Unable to Open Link', `Could not open ${label}.`);
  }
}

export interface AboutAppModalProps {
  appId: FitnessAppId;
  visible: boolean;
  onClose: () => void;
  accentColor?: string;
}

export const AboutAppModal: React.FC<AboutAppModalProps> = ({
  appId,
  visible,
  onClose,
  accentColor = COLORS.accent,
}) => {
  const content = ABOUT_CONTENT[appId];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.modalRoot}>
        <View style={styles.modalHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: accentColor }]}>
              ABOUT THIS APP
            </Text>
            <Text style={styles.modalTitle}>{content.title}</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={24} color={COLORS.textPrimary} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.modalScroll}
          contentContainerStyle={styles.modalContent}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.callout,
              {
                borderColor: accentColor,
              },
            ]}
          >
            <Ionicons name="heart-circle" size={26} color={accentColor} />
            <Text style={styles.calloutText}>{content.callout}</Text>
          </View>

          {content.sections.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text style={styles.modalSectionTitle}>{section.title}</Text>
              {section.paragraphs.map((paragraph, idx) => (
                <Text key={idx} style={styles.body}>
                  {paragraph}
                </Text>
              ))}
            </View>
          ))}

          <View style={styles.footerCard}>
            <Text style={styles.footerTitle}>Have an idea or found a bug?</Text>
            <Text style={styles.footerBody}>
              This app is actively built and improved from real workouts. Use
              the{' '}
              <Text style={{ color: COLORS.textPrimary, fontWeight: '700' }}>
                Feedback &amp; Feature Requests
              </Text>{' '}
              card in Settings — every single message goes straight to me.
            </Text>
          </View>

          <View style={styles.modalLegalRow}>
            <Pressable
              style={({ pressed }) => [
                styles.modalLegalBtn,
                pressed && { opacity: 0.75 },
              ]}
              onPress={() => openExternalUrl(TERMS_OF_USE_URL, 'Terms of Use')}
            >
              <Ionicons
                name="document-text-outline"
                size={15}
                color={COLORS.info}
              />
              <Text style={styles.modalLegalText}>Terms of Use</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.modalLegalBtn,
                pressed && { opacity: 0.75 },
              ]}
              onPress={() =>
                openExternalUrl(PRIVACY_POLICY_URL, 'Privacy Policy')
              }
            >
              <Ionicons
                name="shield-checkmark-outline"
                size={15}
                color={COLORS.info}
              />
              <Text style={styles.modalLegalText}>Privacy Policy</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
};

export interface AboutAndLegalCardProps {
  appId: FitnessAppId;
  accentColor?: string;
  onOpenAbout?: () => void;
}

export const AboutAndLegalCard: React.FC<AboutAndLegalCardProps> = ({
  appId,
  accentColor = COLORS.accent,
  onOpenAbout,
}) => {
  const [internalAboutOpen, setInternalAboutOpen] = useState(false);

  const handleOpenAbout = () => {
    if (onOpenAbout) {
      onOpenAbout();
    } else {
      setInternalAboutOpen(true);
    }
  };

  return (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>About &amp; Legal</Text>

        <Pressable
          style={({ pressed }) => [
            styles.linkRow,
            styles.linkRowBorder,
            pressed && { opacity: 0.75 },
          ]}
          onPress={handleOpenAbout}
        >
          <Ionicons name="heart-outline" size={18} color={accentColor} />
          <Text style={styles.linkText}>Why I Built This App</Text>
          <Ionicons
            name="chevron-forward"
            size={16}
            color={COLORS.textMuted}
            style={{ marginLeft: 'auto' }}
          />
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.linkRow,
            styles.linkRowBorder,
            pressed && { opacity: 0.75 },
          ]}
          onPress={() => openExternalUrl(TERMS_OF_USE_URL, 'Terms of Use')}
        >
          <Ionicons
            name="document-text-outline"
            size={18}
            color={COLORS.textSecondary}
          />
          <Text style={styles.linkText}>
            Terms of Use &amp; Health Disclaimer
          </Text>
          <Ionicons
            name="open-outline"
            size={15}
            color={COLORS.textMuted}
            style={{ marginLeft: 'auto' }}
          />
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.linkRow,
            pressed && { opacity: 0.75 },
          ]}
          onPress={() => openExternalUrl(PRIVACY_POLICY_URL, 'Privacy Policy')}
        >
          <Ionicons
            name="shield-checkmark-outline"
            size={18}
            color={COLORS.textSecondary}
          />
          <Text style={styles.linkText}>Privacy Policy</Text>
          <Ionicons
            name="open-outline"
            size={15}
            color={COLORS.textMuted}
            style={{ marginLeft: 'auto' }}
          />
        </Pressable>

        <Text style={styles.disclaimerNote}>
          Exercise voluntarily and at your own risk. Consult a physician before
          starting any new fitness program.
        </Text>
      </View>

      {!onOpenAbout ? (
        <AboutAppModal
          appId={appId}
          visible={internalAboutOpen}
          onClose={() => setInternalAboutOpen(false)}
          accentColor={accentColor}
        />
      ) : null}
    </>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  linkRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  linkText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  disclaimerNote: {
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textMuted,
    marginTop: 8,
  },
  modalRoot: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? 42 : 20,
  },
  modalHeader: {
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
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  modalScroll: {
    flex: 1,
  },
  modalContent: {
    padding: 20,
    gap: 18,
    paddingBottom: 42,
  },
  callout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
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
  modalSectionTitle: {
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
  modalLegalRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalLegalBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalLegalText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.info,
  },
});
