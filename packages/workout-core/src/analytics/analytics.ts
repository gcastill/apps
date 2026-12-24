import { Platform } from 'react-native';

/**
 * Lightweight, zero-crash analytics & error-reporting wrapper.
 * Automatically delegates to `@react-native-firebase/analytics` and
 * `@react-native-firebase/crashlytics` once Firebase is added to the native build
 * (`google-services.json` / `GoogleService-Info.plist`), and safely no-ops otherwise.
 */

type AnalyticsParams = Record<string, string | number | boolean | null | undefined>;

let analyticsInstance: {
  logEvent: (name: string, params?: Record<string, unknown>) => Promise<void>;
  setUserId?: (id: string | null) => Promise<void>;
} | null | undefined = undefined;

let crashlyticsInstance: {
  recordError: (err: Error, jsErrorName?: string) => void;
  setUserId?: (id: string) => Promise<null | void>;
} | null | undefined = undefined;

function getFirebaseAnalytics() {
  if (Platform.OS === 'web') return null;
  if (analyticsInstance !== undefined) return analyticsInstance;
  try {
    // Dynamic require so preview builds without native Firebase still bundle cleanly
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-firebase/analytics');
    const fn = mod?.default ?? mod;
    analyticsInstance = typeof fn === 'function' ? fn() : null;
  } catch {
    analyticsInstance = null;
  }
  return analyticsInstance;
}

function getFirebaseCrashlytics() {
  if (Platform.OS === 'web') return null;
  if (crashlyticsInstance !== undefined) return crashlyticsInstance;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-firebase/crashlytics');
    const fn = mod?.default ?? mod;
    crashlyticsInstance = typeof fn === 'function' ? fn() : null;
  } catch {
    crashlyticsInstance = null;
  }
  return crashlyticsInstance;
}

export function trackEvent(name: string, params?: AnalyticsParams): void {
  try {
    const analytics = getFirebaseAnalytics();
    if (!analytics) return;
    const clean: Record<string, string | number | boolean> = {};
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== null && v !== undefined) clean[k] = v;
      }
    }
    void analytics.logEvent(name, clean).catch(() => {});
  } catch {
    // Never let analytics disrupt workout flows
  }
}

export function setAnalyticsUser(userId: string | null): void {
  try {
    const analytics = getFirebaseAnalytics();
    if (analytics?.setUserId) {
      void analytics.setUserId(userId).catch(() => {});
    }
    const crashlytics = getFirebaseCrashlytics();
    if (userId && crashlytics?.setUserId) {
      void crashlytics.setUserId(userId).catch(() => {});
    }
  } catch {
    // Ignore
  }
}

export function recordNonFatalError(err: unknown, context?: string): void {
  try {
    const crashlytics = getFirebaseCrashlytics();
    if (!crashlytics) return;
    const errorObj = err instanceof Error ? err : new Error(String(err));
    crashlytics.recordError(errorObj, context);
  } catch {
    // Ignore
  }
}
