import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export const FREE_MAX_WEEK = 2;
export const UNLOCK_PRODUCT_ID = 'c25k_full_unlock';
export const UNLOCK_ENTITLEMENT_ID = 'couch_to_5k_unlocked';
export const UNLOCK_DISPLAY_PRICE = '$4.99';

const REVENUECAT_ANDROID_API_KEY =
  process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ??
  'goog_ypzyLOygHcNFLCnZNxDbMFfmcPe';
const REVENUECAT_IOS_API_KEY =
  process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '';

const STORAGE_KEY_PRO = 'c25k_pro_unlocked_v2';
const STORAGE_KEY_PREVIEW_LOCKED = 'c25k_preview_free_tier_v1';

export interface EntitlementState {
  /** Whether the user has unlocked Weeks 3–9 via one-time purchase. */
  isUnlocked: boolean;
  /** Developer/owner preview toggle to experience the free-tier Week 1–2 paywall locally. */
  previewFreeTier: boolean;
}

export interface PurchaseResult {
  ok: boolean;
  cancelled?: boolean;
  message: string;
}

type PurchasesModule = typeof import('react-native-purchases');
type PurchasesDefault = PurchasesModule['default'];
type CustomerInfo = import('react-native-purchases').CustomerInfo;
type PurchasesPackage = import('react-native-purchases').PurchasesPackage;

let purchasesConfigured = false;
let currentAppUserId: string | null = null;

function getPurchasesSdk(): PurchasesDefault | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-purchases') as PurchasesModule;
    return mod?.default ?? null;
  } catch {
    return null;
  }
}

function getApiKeyForPlatform(): string {
  if (Platform.OS === 'android') return REVENUECAT_ANDROID_API_KEY;
  if (Platform.OS === 'ios') return REVENUECAT_IOS_API_KEY;
  return '';
}

function hasActiveEntitlement(info: CustomerInfo | null | undefined): boolean {
  return Boolean(info?.entitlements?.active?.[UNLOCK_ENTITLEMENT_ID]);
}

async function persistUnlockFlag(unlocked: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY_PRO, unlocked ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function isWeekAccessible(
  week: number,
  entitlement: EntitlementState
): boolean {
  if (week <= FREE_MAX_WEEK) return true;
  if (entitlement.previewFreeTier) return false;
  return entitlement.isUnlocked;
}

/**
 * Configures RevenueCat (once) and syncs the signed-in user ID.
 * Returns the live unlocked boolean if RevenueCat is available, or null if offline/unlinked.
 */
export async function initPurchases(
  userId?: string | null
): Promise<boolean | null> {
  const Purchases = getPurchasesSdk();
  const apiKey = getApiKeyForPlatform();
  if (!Purchases || !apiKey) return null;

  try {
    if (!purchasesConfigured) {
      Purchases.configure({
        apiKey,
        appUserID: userId ?? undefined,
      });
      purchasesConfigured = true;
      currentAppUserId = userId ?? null;
    } else if (userId && userId !== currentAppUserId) {
      await Purchases.logIn(userId);
      currentAppUserId = userId;
    }

    const info = await Purchases.getCustomerInfo();
    const active = hasActiveEntitlement(info);
    await persistUnlockFlag(active);
    return active;
  } catch {
    return null;
  }
}

export async function loadEntitlementState(): Promise<EntitlementState> {
  try {
    const [rawPro, rawPreview] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEY_PRO),
      AsyncStorage.getItem(STORAGE_KEY_PREVIEW_LOCKED),
    ]);
    const previewFreeTier = rawPreview === 'true';
    const isUnlocked = rawPro === 'true';
    return { isUnlocked, previewFreeTier };
  } catch {
    return { isUnlocked: false, previewFreeTier: false };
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

async function resolveUnlockPackage(): Promise<PurchasesPackage | null> {
  const Purchases = getPurchasesSdk();
  if (!Purchases) return null;
  if (!purchasesConfigured) {
    await initPurchases(currentAppUserId);
  }
  if (!purchasesConfigured) return null;

  const offerings = await Purchases.getOfferings();
  const current = offerings.current;
  if (!current) return null;

  if (current.lifetime) return current.lifetime;
  const exact = current.availablePackages.find(
    (p) => p.product.identifier === UNLOCK_PRODUCT_ID
  );
  return exact ?? current.availablePackages[0] ?? null;
}

export async function fetchUnlockPriceString(): Promise<string> {
  try {
    const pkg = await resolveUnlockPackage();
    return pkg?.product?.priceString ?? UNLOCK_DISPLAY_PRICE;
  } catch {
    return UNLOCK_DISPLAY_PRICE;
  }
}

export async function purchaseFullUnlock(): Promise<PurchaseResult> {
  const Purchases = getPurchasesSdk();
  if (!Purchases) {
    return {
      ok: false,
      message:
        'In-app purchases require the latest store build. Please update the app from Google Play.',
    };
  }

  try {
    const pkg = await resolveUnlockPackage();
    if (!pkg) {
      return {
        ok: false,
        message:
          'Unable to load the unlock offer from Google Play right now. Please check your connection and try again.',
      };
    }

    const { customerInfo } = await Purchases.purchasePackage(pkg);
    if (hasActiveEntitlement(customerInfo)) {
      await grantLocalUnlock();
      return {
        ok: true,
        message: 'Weeks 3–9 unlocked! Thanks for supporting indie software.',
      };
    }

    return {
      ok: false,
      message:
        'Your purchase completed, but the unlock has not synced yet. Tap "Restore Purchase" in a moment.',
    };
  } catch (err: unknown) {
    const e = err as { userCancelled?: boolean; message?: string };
    if (e?.userCancelled) {
      return { ok: false, cancelled: true, message: '' };
    }
    return {
      ok: false,
      message:
        e?.message ||
        'Could not complete the purchase right now. Please try again.',
    };
  }
}

export async function restoreFullUnlock(): Promise<PurchaseResult> {
  const Purchases = getPurchasesSdk();
  if (!Purchases) {
    return {
      ok: false,
      message:
        'Restore purchases requires the latest store build. Please update the app from Google Play.',
    };
  }

  try {
    if (!purchasesConfigured) {
      await initPurchases(currentAppUserId);
    }
    const customerInfo = await Purchases.restorePurchases();
    if (hasActiveEntitlement(customerInfo)) {
      await grantLocalUnlock();
      return {
        ok: true,
        message: 'Your full unlock has been restored!',
      };
    }
    return {
      ok: false,
      message:
        'No previous unlock purchase was found on this Google Play account.',
    };
  } catch (err: unknown) {
    const e = err as { message?: string };
    return {
      ok: false,
      message:
        e?.message ||
        'Unable to restore purchases right now. Please try again.',
    };
  }
}
