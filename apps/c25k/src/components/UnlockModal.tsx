import { Ionicons } from '@expo/vector-icons';
import { trackEvent } from '@running/workout-core';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  fetchUnlockPriceString,
  FREE_MAX_WEEK,
  purchaseFullUnlock,
  restoreFullUnlock,
  UNLOCK_DISPLAY_PRICE,
} from '../services/entitlements';
import { COLORS } from '../theme';

interface UnlockModalProps {
  visible: boolean;
  lockedWeek?: number | null;
  onClose: () => void;
  onOpenAbout: () => void;
  onUnlocked: () => void;
}

const BENEFITS = [
  {
    icon: 'calendar-outline' as const,
    text: 'All 9 weeks (27 guided workouts) from first jog to full 5K',
  },
  {
    icon: 'heart-outline' as const,
    text: 'Watch & Health Connect heart-rate zone charts & time-in-zone',
  },
  {
    icon: 'tv-outline' as const,
    text: 'Live Chromecast TV board + built-in Spotify playback controls',
  },
  {
    icon: 'sparkles-outline' as const,
    text: 'Post-workout coach insights & flexible recovery-day streaks',
  },
  {
    icon: 'shield-checkmark-outline' as const,
    text: 'Zero subscriptions, zero ads — pay once, keep it forever',
  },
];

export const UnlockModal: React.FC<UnlockModalProps> = ({
  visible,
  lockedWeek,
  onClose,
  onOpenAbout,
  onUnlocked,
}) => {
  const [busy, setBusy] = useState(false);
  const [displayPrice, setDisplayPrice] = useState(UNLOCK_DISPLAY_PRICE);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void fetchUnlockPriceString().then((price) => {
      if (active) setDisplayPrice(price);
    });
    return () => {
      active = false;
    };
  }, [visible]);

  const handlePurchase = async () => {
    trackEvent('unlock_tapped', { locked_week: lockedWeek ?? 0 });
    setBusy(true);
    try {
      const res = await purchaseFullUnlock();
      if (res.ok) {
        trackEvent('unlock_purchased', { locked_week: lockedWeek ?? 0 });
        onUnlocked();
        onClose();
      } else if (!res.cancelled) {
        Alert.alert('One-Time Unlock', res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    setBusy(true);
    try {
      const res = await restoreFullUnlock();
      if (res.ok) {
        onUnlocked();
        onClose();
      } else {
        Alert.alert('Restore Purchase', res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.topRow}>
            <View style={styles.noSubBadge}>
              <Ionicons name="infinite" size={14} color={COLORS.accent} />
              <Text style={styles.noSubText}>ONE-TIME UNLOCK · NO SUBSCRIPTION</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={COLORS.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            <Text style={styles.title}>
              {lockedWeek
                ? `Unlock Week ${lockedWeek} & the Full 9-Week Plan`
                : 'Unlock the Full 9-Week Program'}
            </Text>
            <Text style={styles.subtitle}>
              Weeks 1 &amp; {FREE_MAX_WEEK} are completely free so you can try 6
              full workouts at your own pace. Ready to finish the 5K? Unlock
              Weeks 3–9 forever with a single one-time payment.
            </Text>

            <View style={styles.benefitList}>
              {BENEFITS.map((b) => (
                <View key={b.text} style={styles.benefitRow}>
                  <View style={styles.benefitIcon}>
                    <Ionicons name={b.icon} size={16} color={COLORS.accent} />
                  </View>
                  <Text style={styles.benefitText}>{b.text}</Text>
                </View>
              ))}
            </View>

            <Pressable
              onPress={() => {
                onClose();
                onOpenAbout();
              }}
              style={({ pressed }) => [
                styles.storyLink,
                pressed && { opacity: 0.75 },
              ]}
            >
              <Ionicons
                name="person-circle-outline"
                size={18}
                color={COLORS.info}
              />
              <Text style={styles.storyLinkText}>
                Why I built this without a subscription →
              </Text>
            </Pressable>
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              onPress={() => void handlePurchase()}
              disabled={busy}
              style={({ pressed }) => [
                styles.unlockBtn,
                pressed && { opacity: 0.88 },
                busy && { opacity: 0.6 },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <>
                  <Ionicons name="lock-open" size={18} color={COLORS.white} />
                  <Text style={styles.unlockBtnText}>
                    Unlock Forever · {displayPrice}
                  </Text>
                </>
              )}
            </Pressable>

            <Pressable
              onPress={() => void handleRestore()}
              disabled={busy}
              style={styles.restoreBtn}
            >
              <Text style={styles.restoreBtnText}>Already unlocked? Restore Purchase</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.82)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: '88%',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  noSubBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 90, 54, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 90, 54, 0.35)',
  },
  noSubText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: COLORS.accent,
  },
  body: {
    gap: 14,
    paddingBottom: 12,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textPrimary,
    lineHeight: 28,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
  },
  benefitList: {
    gap: 10,
    marginTop: 4,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  benefitIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: 'rgba(255, 90, 54, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefitText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  storyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(56, 189, 248, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
  },
  storyLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.info,
  },
  footer: {
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderColor: COLORS.border,
  },
  unlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    paddingVertical: 15,
    borderRadius: 14,
  },
  unlockBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.white,
  },
  restoreBtn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  restoreBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
});
