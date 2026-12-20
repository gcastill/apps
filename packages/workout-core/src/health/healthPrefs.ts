import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFS_KEY = 'health_connect_garmin_prefs_v1';

export interface GarminSyncPrefs {
  /** Link Garmin HR, distance, pace & calories onto matching C25K / Tread / Pushup workouts */
  linkGarminMetrics: boolean;
  /** Import unmatched Garmin workouts as standalone entries in All-App Activity & streaks */
  importStandaloneGarmin: boolean;
}

export const DEFAULT_GARMIN_SYNC_PREFS: GarminSyncPrefs = {
  linkGarminMetrics: true,
  importStandaloneGarmin: true,
};

export async function loadGarminSyncPrefs(): Promise<GarminSyncPrefs> {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_GARMIN_SYNC_PREFS };
    const parsed = JSON.parse(raw) as Partial<GarminSyncPrefs>;
    return {
      linkGarminMetrics:
        typeof parsed.linkGarminMetrics === 'boolean'
          ? parsed.linkGarminMetrics
          : DEFAULT_GARMIN_SYNC_PREFS.linkGarminMetrics,
      importStandaloneGarmin:
        typeof parsed.importStandaloneGarmin === 'boolean'
          ? parsed.importStandaloneGarmin
          : DEFAULT_GARMIN_SYNC_PREFS.importStandaloneGarmin,
    };
  } catch {
    return { ...DEFAULT_GARMIN_SYNC_PREFS };
  }
}

export async function saveGarminSyncPrefs(
  prefs: GarminSyncPrefs
): Promise<GarminSyncPrefs> {
  try {
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Non-fatal
  }
  return prefs;
}
