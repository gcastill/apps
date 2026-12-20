import {
  getLocalDateIso,
  uploadWeightEntries,
  type FitnessAppId,
} from '@gcastill/app-core';
import { Platform } from 'react-native';

export interface HealthConnectSyncResult {
  ok: boolean;
  syncedCount: number;
  latestWeightLbs: number | null;
  error?: string;
}

type HealthConnectModule = typeof import('react-native-health-connect');

function loadHealthConnectModule(): HealthConnectModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-health-connect') as HealthConnectModule;
  } catch {
    return null;
  }
}

export function isHealthConnectPlatformSupported(): boolean {
  return Platform.OS === 'android' && loadHealthConnectModule() !== null;
}

/**
 * Prompts for Health Connect Weight (read) + ExerciseSession (write) permissions
 * on Android, reads the last `days` days of body weight measurements, and syncs
 * them to the shared cloud backend.
 */
export async function syncWeightFromHealthConnect(
  days = 90
): Promise<HealthConnectSyncResult> {
  if (Platform.OS !== 'android') {
    return {
      ok: false,
      syncedCount: 0,
      latestWeightLbs: null,
      error: 'Google Health Connect is available on Android devices.',
    };
  }

  const hc = loadHealthConnectModule();
  if (!hc) {
    return {
      ok: false,
      syncedCount: 0,
      latestWeightLbs: null,
      error: 'Install the latest Android APK build to enable Health Connect.',
    };
  }

  try {
    const initialized = await hc.initialize();
    if (!initialized) {
      return {
        ok: false,
        syncedCount: 0,
        latestWeightLbs: null,
        error:
          'Google Health Connect is not available on this device. Install or enable it in Android Settings.',
      };
    }

    const granted = await hc.requestPermission([
      { accessType: 'read', recordType: 'Weight' },
      { accessType: 'write', recordType: 'ExerciseSession' },
    ]);

    const hasWeightRead = granted.some(
      (p) => p.recordType === 'Weight' && p.accessType === 'read'
    );
    if (!hasWeightRead) {
      return {
        ok: false,
        syncedCount: 0,
        latestWeightLbs: null,
        error: 'Weight read permission was not granted in Health Connect.',
      };
    }

    const endTime = new Date().toISOString();
    const startTime = new Date(Date.now() - days * 86_400_000).toISOString();
    const res = await hc.readRecords('Weight', {
      timeRangeFilter: {
        operator: 'between',
        startTime,
        endTime,
      },
    });

    const records = Array.isArray(res?.records) ? res.records : [];
    // Keep latest weight reading per local day
    const byDate = new Map<
      string,
      { localDate: string; weightLbs: number; recordedAt: string; source: string }
    >();

    for (const rec of records) {
      const timeStr = rec.time;
      const w = rec.weight;
      if (!timeStr || !w) continue;
      const lbs =
        typeof w.inPounds === 'number' && Number.isFinite(w.inPounds)
          ? w.inPounds
          : typeof w.inKilograms === 'number' && Number.isFinite(w.inKilograms)
            ? w.inKilograms * 2.2046226218
            : NaN;
      if (!Number.isFinite(lbs) || lbs < 40 || lbs > 700) continue;

      const localDate = getLocalDateIso(new Date(timeStr));
      const existing = byDate.get(localDate);
      if (!existing || existing.recordedAt < timeStr) {
        byDate.set(localDate, {
          localDate,
          weightLbs: Math.round(lbs * 10) / 10,
          recordedAt: timeStr,
          source: 'health_connect',
        });
      }
    }

    const entries = Array.from(byDate.values()).sort((a, b) =>
      a.localDate.localeCompare(b.localDate)
    );

    if (entries.length > 0) {
      await uploadWeightEntries(entries);
    }

    const latest =
      entries.length > 0 ? entries[entries.length - 1].weightLbs : null;
    return {
      ok: true,
      syncedCount: entries.length,
      latestWeightLbs: latest,
    };
  } catch (err) {
    return {
      ok: false,
      syncedCount: 0,
      latestWeightLbs: null,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to sync with Google Health Connect.',
    };
  }
}

/**
 * Silent background weight sync: if Health Connect Weight read permission was
 * already granted, pulls recent weigh-ins and uploads them without showing any prompt.
 * Returns true if permission is granted (whether or not new entries were found).
 */
export async function autoSyncWeightIfGranted(days = 90): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const hc = loadHealthConnectModule();
  if (!hc) return false;
  try {
    const initialized = await hc.initialize();
    if (!initialized) return false;
    const granted = await hc.getGrantedPermissions();
    const hasWeightRead = granted.some(
      (p) => p.recordType === 'Weight' && p.accessType === 'read'
    );
    if (!hasWeightRead) return false;

    const endTime = new Date().toISOString();
    const startTime = new Date(Date.now() - days * 86_400_000).toISOString();
    const res = await hc.readRecords('Weight', {
      timeRangeFilter: { operator: 'between', startTime, endTime },
    });
    const records = Array.isArray(res?.records) ? res.records : [];
    const byDate = new Map<
      string,
      { localDate: string; weightLbs: number; recordedAt: string; source: string }
    >();
    for (const rec of records) {
      const timeStr = rec.time;
      const w = rec.weight;
      if (!timeStr || !w) continue;
      const lbs =
        typeof w.inPounds === 'number' && Number.isFinite(w.inPounds)
          ? w.inPounds
          : typeof w.inKilograms === 'number' && Number.isFinite(w.inKilograms)
            ? w.inKilograms * 2.2046226218
            : NaN;
      if (!Number.isFinite(lbs) || lbs < 40 || lbs > 700) continue;
      const localDate = getLocalDateIso(new Date(timeStr));
      const existing = byDate.get(localDate);
      if (!existing || existing.recordedAt < timeStr) {
        byDate.set(localDate, {
          localDate,
          weightLbs: Math.round(lbs * 10) / 10,
          recordedAt: timeStr,
          source: 'health_connect',
        });
      }
    }
    const entries = Array.from(byDate.values()).sort((a, b) =>
      a.localDate.localeCompare(b.localDate)
    );
    if (entries.length > 0) {
      await uploadWeightEntries(entries);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Best-effort write of a completed workout session to Android Health Connect.
 * Never throws or blocks normal workout saving.
 */
export async function writeWorkoutToHealthConnect(input: {
  appId: FitnessAppId;
  title: string;
  startTime: string;
  endTime: string;
}): Promise<void> {
  if (Platform.OS !== 'android') return;
  const hc = loadHealthConnectModule();
  if (!hc) return;

  try {
    const initialized = await hc.initialize();
    if (!initialized) return;

    const granted = await hc.getGrantedPermissions();
    const canWrite = granted.some(
      (p) => p.recordType === 'ExerciseSession' && p.accessType === 'write'
    );
    if (!canWrite) return;

    // ExerciseType: 56 = RUNNING, 57 = RUNNING_TREADMILL, 13 = CALISTHENICS
    const exerciseType =
      input.appId === 'c25k'
        ? 56
        : input.appId === 'tread-studio'
          ? 57
          : 13;

    await hc.insertRecords([
      {
        recordType: 'ExerciseSession',
        startTime: input.startTime,
        endTime: input.endTime,
        exerciseType,
        title: input.title,
      },
    ]);
  } catch {
    // Non-fatal: cloud backup and local logs still succeed
  }
}
