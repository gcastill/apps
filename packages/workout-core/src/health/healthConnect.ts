import {
  fetchCloudWorkouts,
  getLocalDateIso,
  syncGarminWorkouts,
  uploadWeightEntries,
  type FitnessAppId,
  type GarminHrPoint,
  type GarminSessionInput,
} from '@gcastill/app-core';
import { Platform } from 'react-native';
import { loadGarminSyncPrefs } from './healthPrefs';

export interface HealthConnectSyncResult {
  ok: boolean;
  syncedCount: number;
  syncedWorkoutsCount?: number;
  garminLinkedCount?: number;
  garminImportedCount?: number;
  latestWeightLbs: number | null;
  error?: string;
}

const healthSyncListeners = new Set<() => void>();

export function subscribeHealthSyncComplete(listener: () => void): () => void {
  healthSyncListeners.add(listener);
  return () => {
    healthSyncListeners.delete(listener);
  };
}

export function notifyHealthSyncComplete(): void {
  healthSyncListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  });
}

const OWN_ANDROID_PACKAGES = new Set([
  'com.c25k.runner',
  'com.twistedmixes.couchto5k',
  'com.pushup100.trainer',
  'com.treadstudio.hiit',
]);

const EXERCISE_TYPE_LABELS: Record<number, string> = {
  8: 'Cycling',
  9: 'Stationary Bike',
  10: 'Boot Camp',
  13: 'Calisthenics',
  25: 'Elliptical',
  37: 'Hiking',
  56: 'Running',
  57: 'Treadmill Run',
  70: 'Strength Training',
  74: 'Swimming',
  79: 'Walking',
  81: 'Weightlifting',
  83: 'Yoga',
};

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
  days = 90,
  appId?: FitnessAppId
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
      { accessType: 'read', recordType: 'ExerciseSession' },
      { accessType: 'read', recordType: 'HeartRate' },
      { accessType: 'read', recordType: 'Distance' },
      { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
      { accessType: 'read', recordType: 'TotalCaloriesBurned' },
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
    const syncedWorkoutsCount = appId
      ? await syncWorkoutsToHealthConnect(appId)
      : 0;
    const garminRes = await syncGarminWorkoutsFromHealthConnect(days);
    return {
      ok: true,
      syncedCount: entries.length,
      syncedWorkoutsCount,
      garminLinkedCount: garminRes.linkedCount,
      garminImportedCount: garminRes.importedCount,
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
export async function autoSyncWeightIfGranted(
  days = 90,
  appId?: FitnessAppId
): Promise<boolean> {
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
    const hasGarminRead =
      granted.some(
        (p) => p.recordType === 'ExerciseSession' && p.accessType === 'read'
      ) &&
      granted.some(
        (p) => p.recordType === 'HeartRate' && p.accessType === 'read'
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
    if (appId) {
      void syncWorkoutsToHealthConnect(appId);
    }
    if (hasGarminRead) {
      void syncGarminWorkoutsFromHealthConnect(days);
    }
    return hasWeightRead && hasGarminRead;
  } catch {
    return false;
  }
}

function exerciseTypeForApp(appId: FitnessAppId): number {
  // ExerciseType: 56 = RUNNING, 57 = RUNNING_TREADMILL, 13 = CALISTHENICS
  return appId === 'c25k' ? 56 : appId === 'tread-studio' ? 57 : 13;
}

/**
 * Best-effort write of a completed workout session to Android Health Connect.
 * Uses `clientRecordId` so repeated writes of the same workout are deduplicated.
 * Never throws or blocks normal workout saving.
 */
export async function writeWorkoutToHealthConnect(input: {
  id?: string;
  appId: FitnessAppId;
  title: string;
  notes?: string;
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

    await hc.insertRecords([
      {
        recordType: 'ExerciseSession',
        startTime: input.startTime,
        endTime: input.endTime,
        exerciseType: exerciseTypeForApp(input.appId),
        title: input.title,
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.id
          ? {
              metadata: {
                clientRecordId: input.id,
                clientRecordVersion: 1,
              },
            }
          : {}),
      },
    ]);
  } catch {
    // Non-fatal: cloud backup and local logs still succeed
  }
}

/**
 * Idempotently pushes recent cloud workouts for `appId` to Android Health Connect.
 * Each app only writes its own workouts so Health Connect attributes the right
 * source app and never duplicates sessions across apps.
 */
export async function syncWorkoutsToHealthConnect(
  appId: FitnessAppId
): Promise<number> {
  if (Platform.OS !== 'android') return 0;
  const hc = loadHealthConnectModule();
  if (!hc) return 0;

  try {
    const initialized = await hc.initialize();
    if (!initialized) return 0;

    const granted = await hc.getGrantedPermissions();
    const canWrite = granted.some(
      (p) => p.recordType === 'ExerciseSession' && p.accessType === 'write'
    );
    if (!canWrite) return 0;

    const res = await fetchCloudWorkouts(60);
    const ownWorkouts = (res.workouts || []).filter((w) => w.app_id === appId);
    if (ownWorkouts.length === 0) return 0;

    const exerciseType = exerciseTypeForApp(appId);
    const records = ownWorkouts
      .map((w) => {
        const endMs = Date.parse(w.completed_at);
        if (!Number.isFinite(endMs)) return null;
        // Health Connect requires endTime > startTime; default to 5 min for rep-only sessions
        const durMs = Math.max(
          300_000,
          (Number(w.duration_sec) || 300) * 1000
        );
        const notesParts: string[] = [];
        if (w.app_id === 'c25k' && w.running_sec && w.running_sec >= 60) {
          notesParts.push(`${Math.round(w.running_sec / 60)} min running`);
        }
        if (w.reps && w.reps > 0) {
          notesParts.push(`${w.reps} pushups`);
        }
        return {
          recordType: 'ExerciseSession' as const,
          startTime: new Date(endMs - durMs).toISOString(),
          endTime: new Date(endMs).toISOString(),
          exerciseType,
          title: w.workout_title,
          ...(notesParts.length > 0 ? { notes: notesParts.join(' · ') } : {}),
          metadata: {
            clientRecordId: w.id,
            clientRecordVersion: 1,
          },
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (records.length === 0) return 0;
    await hc.insertRecords(records);
    return records.length;
  } catch {
    return 0;
  }
}

/**
 * Reads external watch workouts (e.g. Garmin Connect) from Android Health Connect,
 * enriches each session with Heart Rate, Distance, and Calories from the same time
 * window, and sends them to `/health/garmin-sync` to link onto app workouts and/or
 * import as standalone entries according to user preferences.
 */
export async function syncGarminWorkoutsFromHealthConnect(
  days = 90
): Promise<{ linkedCount: number; importedCount: number }> {
  if (Platform.OS !== 'android') return { linkedCount: 0, importedCount: 0 };
  const hc = loadHealthConnectModule();
  if (!hc) return { linkedCount: 0, importedCount: 0 };

  try {
    const prefs = await loadGarminSyncPrefs();
    if (!prefs.linkGarminMetrics && !prefs.importStandaloneGarmin) {
      return { linkedCount: 0, importedCount: 0 };
    }

    const initialized = await hc.initialize();
    if (!initialized) return { linkedCount: 0, importedCount: 0 };

    const granted = await hc.getGrantedPermissions();
    const hasRead = (recordType: string) =>
      granted.some(
        (p) => p.recordType === recordType && p.accessType === 'read'
      );

    if (!hasRead('ExerciseSession')) {
      return { linkedCount: 0, importedCount: 0 };
    }

    const endTime = new Date().toISOString();
    const startTime = new Date(Date.now() - days * 86_400_000).toISOString();
    const sessionRes = await hc.readRecords('ExerciseSession', {
      timeRangeFilter: { operator: 'between', startTime, endTime },
    });

    const rawSessions = Array.isArray(sessionRes?.records)
      ? sessionRes.records
      : [];

    // Exclude workouts written by our own 3 fitness apps
    const externalSessions = rawSessions.filter((rec) => {
      const origin = rec.metadata?.dataOrigin ?? '';
      return !OWN_ANDROID_PACKAGES.has(origin);
    });

    if (externalSessions.length === 0) {
      return { linkedCount: 0, importedCount: 0 };
    }

    const canReadHr = hasRead('HeartRate');
    const canReadDist = hasRead('Distance');
    const canReadActiveCal = hasRead('ActiveCaloriesBurned');
    const canReadTotalCal = hasRead('TotalCaloriesBurned');

    const enriched: GarminSessionInput[] = [];

    for (const rec of externalSessions.slice(0, 60)) {
      if (!rec.startTime || !rec.endTime) continue;
      const startMs = Date.parse(rec.startTime);
      const endMs = Date.parse(rec.endTime);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
        continue;
      }

      const timeRangeFilter = {
        operator: 'between' as const,
        startTime: rec.startTime,
        endTime: rec.endTime,
      };
      const sessionOrigin = rec.metadata?.dataOrigin;
      const dataOriginFilter = sessionOrigin ? [sessionOrigin] : undefined;

      let avgHr: number | null = null;
      let maxHr: number | null = null;
      let hrSeries: GarminHrPoint[] | null = null;
      if (canReadHr) {
        try {
          const hrAgg = await hc.aggregateRecord({
            recordType: 'HeartRate',
            timeRangeFilter,
            dataOriginFilter,
          });
          if (
            typeof hrAgg?.BPM_AVG === 'number' &&
            Number.isFinite(hrAgg.BPM_AVG) &&
            hrAgg.BPM_AVG > 30 &&
            hrAgg.BPM_AVG < 240
          ) {
            avgHr = Math.round(hrAgg.BPM_AVG);
          }
          if (
            typeof hrAgg?.BPM_MAX === 'number' &&
            Number.isFinite(hrAgg.BPM_MAX) &&
            hrAgg.BPM_MAX > 30 &&
            hrAgg.BPM_MAX < 240
          ) {
            maxHr = Math.round(hrAgg.BPM_MAX);
          }
        } catch {
          // Ignore aggregate HR errors
        }

        // Also read timestamped HR samples to plot HR vs workout intervals
        try {
          const hrRes = await hc.readRecords('HeartRate', {
            timeRangeFilter,
            ...(dataOriginFilter ? { dataOriginFilter } : {}),
          });
          const rawPoints: GarminHrPoint[] = [];
          for (const hrRec of hrRes?.records ?? []) {
            for (const sample of hrRec.samples ?? []) {
              const bpm = Number(sample?.beatsPerMinute);
              const ts = Date.parse(sample?.time ?? '');
              if (
                Number.isFinite(bpm) &&
                bpm > 30 &&
                bpm < 240 &&
                Number.isFinite(ts) &&
                ts >= startMs &&
                ts <= endMs
              ) {
                rawPoints.push({
                  t: Math.round((ts - startMs) / 1000),
                  bpm: Math.round(bpm),
                });
              }
            }
          }
          if (rawPoints.length > 0) {
            rawPoints.sort((a, b) => a.t - b.t);
            // Downsample to at most 80 evenly-spaced points (averaging within buckets)
            const MAX_POINTS = 80;
            if (rawPoints.length <= MAX_POINTS) {
              hrSeries = rawPoints;
            } else {
              const totalSec = Math.max(1, (endMs - startMs) / 1000);
              const bucketSec = totalSec / MAX_POINTS;
              const buckets = new Map<number, { tSum: number; bpmSum: number; n: number }>();
              for (const pt of rawPoints) {
                const idx = Math.min(MAX_POINTS - 1, Math.floor(pt.t / bucketSec));
                const b = buckets.get(idx) ?? { tSum: 0, bpmSum: 0, n: 0 };
                b.tSum += pt.t;
                b.bpmSum += pt.bpm;
                b.n += 1;
                buckets.set(idx, b);
              }
              hrSeries = Array.from(buckets.entries())
                .sort((a, b) => a[0] - b[0])
                .map(([, b]) => ({
                  t: Math.round(b.tSum / b.n),
                  bpm: Math.round(b.bpmSum / b.n),
                }));
            }
          }
        } catch {
          // Non-fatal: avg/max HR still available
        }
      }

      let distanceMiles: number | null = null;
      if (canReadDist) {
        try {
          const distAgg = await hc.aggregateRecord({
            recordType: 'Distance',
            timeRangeFilter,
            dataOriginFilter,
          });
          const d = distAgg?.DISTANCE;
          const miles =
            typeof d?.inMiles === 'number' && Number.isFinite(d.inMiles)
              ? d.inMiles
              : typeof d?.inMeters === 'number' && Number.isFinite(d.inMeters)
                ? d.inMeters / 1609.344
                : typeof d?.inKilometers === 'number' &&
                    Number.isFinite(d.inKilometers)
                  ? d.inKilometers * 0.621371
                  : 0;
          if (miles >= 0.01) {
            distanceMiles = Math.round(miles * 100) / 100;
          }
        } catch {
          // Ignore individual metric errors
        }
      }

      let calories: number | null = null;
      if (canReadActiveCal) {
        try {
          const calAgg = await hc.aggregateRecord({
            recordType: 'ActiveCaloriesBurned',
            timeRangeFilter,
            dataOriginFilter,
          });
          const e = calAgg?.ACTIVE_CALORIES_TOTAL;
          const kcal =
            typeof e?.inKilocalories === 'number' &&
            Number.isFinite(e.inKilocalories)
              ? e.inKilocalories
              : typeof e?.inCalories === 'number' &&
                  Number.isFinite(e.inCalories)
                ? e.inCalories / 1000
                : 0;
          if (kcal >= 1) {
            calories = Math.round(kcal);
          }
        } catch {
          // Ignore individual metric errors
        }
      }
      if (calories === null && canReadTotalCal) {
        try {
          const calAgg = await hc.aggregateRecord({
            recordType: 'TotalCaloriesBurned',
            timeRangeFilter,
            dataOriginFilter,
          });
          const e = calAgg?.ENERGY_TOTAL;
          const kcal =
            typeof e?.inKilocalories === 'number' &&
            Number.isFinite(e.inKilocalories)
              ? e.inKilocalories
              : typeof e?.inCalories === 'number' &&
                  Number.isFinite(e.inCalories)
                ? e.inCalories / 1000
                : 0;
          if (kcal >= 1) {
            calories = Math.round(kcal);
          }
        } catch {
          // Ignore individual metric errors
        }
      }

      const exerciseType = Number(rec.exerciseType) || 0;
      const title =
        (typeof rec.title === 'string' && rec.title.trim()) ||
        EXERCISE_TYPE_LABELS[exerciseType] ||
        'Garmin Workout';
      const externalId =
        rec.metadata?.id ||
        `${rec.metadata?.dataOrigin ?? 'ext'}-${rec.startTime}`;

      enriched.push({
        externalId,
        title,
        exerciseType,
        startTime: rec.startTime,
        endTime: rec.endTime,
        localDate: getLocalDateIso(new Date(endMs)),
        durationSec: Math.round((endMs - startMs) / 1000),
        distanceMiles,
        avgHr,
        maxHr,
        calories,
        dataOrigin: rec.metadata?.dataOrigin ?? 'garmin',
        hrSeries,
      });
    }

    if (enriched.length === 0) {
      return { linkedCount: 0, importedCount: 0 };
    }

    const syncRes = await syncGarminWorkouts({
      sessions: enriched,
      linkToWorkouts: prefs.linkGarminMetrics,
      importStandalone: prefs.importStandaloneGarmin,
    });
    if (syncRes.linkedCount > 0 || syncRes.importedCount > 0) {
      notifyHealthSyncComplete();
    }
    return {
      linkedCount: syncRes.linkedCount,
      importedCount: syncRes.importedCount,
    };
  } catch {
    return { linkedCount: 0, importedCount: 0 };
  }
}
