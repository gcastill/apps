import AsyncStorage from '@react-native-async-storage/async-storage';

export const FREE_MAX_WEEK = 2;
export const UNLOCK_PRODUCT_ID = 'c25k_full_unlock';
export const UNLOCK_DISPLAY_PRICE = '$4.99';

const STORAGE_KEY_PRO = 'c25k_pro_unlocked_v1';
const STORAGE_KEY_PREVIEW_LOCKED = 'c25k_preview_free_tier_v1';

export interface EntitlementState {
  /** Whether the user has unlocked Weeks 3–9 (via purchase or early-access tester grant). */
  isUnlocked: boolean;
  /** Developer/owner preview toggle to experience the free-tier Week 1–2 paywall locally. */
  previewFreeTier: boolean;
}

export function isWeekAccessible(
  week: number,
  entitlement: EntitlementState
): boolean {
  if (week <= FREE_MAX_WEEK) return true;
  if (entitlement.previewFreeTier) return false;
  return entitlement.isUnlocked;
}

export async function loadEntitlementState(): Promise<EntitlementState> {
  try {
    const [rawPro, rawPreview] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEY_PRO),
      AsyncStorage.getItem(STORAGE_KEY_PREVIEW_LOCKED),
    ]);
    // During pre-Play-Store preview builds, signed-in allowlisted testers default to unlocked
    // unless they toggle "Preview Free Tier" in Settings to test the Week 3–9 unlock flow.
    const isUnlocked = rawPro === null ? true : rawPro === 'true';
    const previewFreeTier = rawPreview === 'true';
    return { isUnlocked, previewFreeTier };
  } catch {
    return { isUnlocked: true, previewFreeTier: false };
  }
}

export async function setPreviewFreeTier(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(
      STORAGE_KEY_PREVIEW_LOCKED,
      enabled ? 'true' : 'false'
    );
  } catch {
    // Ignore storage errors
  }
}

export async function grantLocalUnlock(): Promise<void> {
  try {
    await Promise.all([
      AsyncStorage.setItem(STORAGE_KEY_PRO, 'true'),
      AsyncStorage.setItem(STORAGE_KEY_PREVIEW_LOCKED, 'false'),
    ]);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Placeholder hook for Google Play Billing / RevenueCat (`react-native-purchases`).
 * Once the Play Console one-time product (`c25k_full_unlock`) is created, wire
 * `Purchases.purchasePackage(...)` here so receipts validate automatically.
 */
export async function purchaseFullUnlock(): Promise<{
  ok: boolean;
  message: string;
}> {
  return {
    ok: false,
    message:
      'Google Play Billing activates once this app is published to the Play Store testing track. As an early tester, turn off "Preview Free Tier" in Settings to unlock all 9 weeks.',
  };
}

export async function restoreFullUnlock(): Promise<{
  ok: boolean;
  message: string;
}> {
  return {
    ok: false,
    message:
      'Restore Purchases will automatically sync your Google Play receipt once the Play Store listing is live.',
  };
}
