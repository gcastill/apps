import { useCallback, useEffect, useRef, useState } from 'react';
import {
  subscribeHealthSyncComplete,
  syncWorkoutsToHealthConnect,
  writeWorkoutToHealthConnect,
} from '../health/healthConnect';
import {
  fetchCloudBackup,
  fetchCloudMe,
  loadAuthSession,
  logCloudWorkout,
  signInWithGoogle,
  signOutCloud,
  updateCloudRestDays,
  uploadCloudBackup,
  type FitnessAppId,
  type LogCloudWorkoutInput,
  type StoredAuthSession,
  type UnifiedStreakSummary,
} from '@gcastill/app-core';

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface UseCloudSyncOptions<T> {
  appId: FitnessAppId;
  /** Returns the current full local state to back up */
  getSnapshot: () => T;
  /** True once initial AsyncStorage hydration has finished */
  localReady: boolean;
  /** True if the device already has any local progress worth backing up */
  hasLocalData: () => boolean;
  /** Called when restoring a cloud backup onto this device */
  onRestore: (payload: T) => void | Promise<void>;
}

export interface CloudSyncController<T> {
  authChecked: boolean;
  session: StoredAuthSession | null;
  streak: UnifiedStreakSummary | null;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  backupNow: (overrideSnapshot?: T) => Promise<boolean>;
  restoreFromCloud: () => Promise<boolean>;
  updateRestDays: (restDays: number[]) => Promise<void>;
  recordWorkout: (
    input: Omit<LogCloudWorkoutInput, 'appId'>,
    snapshotAfterWorkout?: T
  ) => Promise<void>;
}

export function useCloudSync<T>({
  appId,
  getSnapshot,
  localReady,
  hasLocalData,
  onRestore,
}: UseCloudSyncOptions<T>): CloudSyncController<T> {
  const [authChecked, setAuthChecked] = useState(false);
  const [session, setSession] = useState<StoredAuthSession | null>(null);
  const [streak, setStreak] = useState<UnifiedStreakSummary | null>(null);
  const [status, setStatus] = useState<CloudSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const getSnapshotRef = useRef(getSnapshot);
  const hasLocalDataRef = useRef(hasLocalData);
  const onRestoreRef = useRef(onRestore);
  getSnapshotRef.current = getSnapshot;
  hasLocalDataRef.current = hasLocalData;
  onRestoreRef.current = onRestore;

  const initialHydrateRanRef = useRef(false);

  const syncWithCloudOnSession = useCallback(
    async (activeSession: StoredAuthSession) => {
      setStatus('syncing');
      setErrorMessage(null);
      try {
        const [me, backup] = await Promise.all([
          fetchCloudMe(),
          fetchCloudBackup<T>(appId),
        ]);
        setStreak(me.streak);

        // Best-effort idempotent push of this app's workouts to Android Health Connect
        void syncWorkoutsToHealthConnect(appId);

        // If this phone is blank and cloud has a backup, auto-restore it!
        if (backup && !hasLocalDataRef.current()) {
          await onRestoreRef.current(backup.payload);
          setLastSyncedAt(backup.updatedAt);
          setStatus('synced');
          return;
        }

        // If device has local data and cloud has no backup yet, seed cloud automatically!
        if (!backup && hasLocalDataRef.current()) {
          const saved = await uploadCloudBackup(
            appId,
            getSnapshotRef.current()
          );
          setLastSyncedAt(saved.updatedAt);
          setStatus('synced');
          return;
        }

        if (backup) {
          setLastSyncedAt(backup.updatedAt);
        }
        setStatus('synced');
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to reach cloud backup.';
        // If user was removed from SSM allowlist (403), sign out to re-gate
        if (msg.includes('(403)')) {
          await signOutCloud();
          setSession(null);
          setStreak(null);
          setStatus('error');
          setErrorMessage('Access is restricted to authorized accounts.');
          return;
        }
        // Keep session intact if offline — just surface soft error
        setStatus('error');
        setErrorMessage(msg);
        if (!activeSession.user.userId) setSession(null);
      }
    },
    [appId]
  );

  // Load saved session once local AsyncStorage hydration completes
  useEffect(() => {
    if (!localReady || initialHydrateRanRef.current) return;
    initialHydrateRanRef.current = true;

    loadAuthSession()
      .then((loaded) => {
        if (loaded) {
          setSession(loaded);
          syncWithCloudOnSession(loaded);
        }
      })
      .finally(() => {
        setAuthChecked(true);
      });
  }, [localReady, syncWithCloudOnSession]);

  // Refresh unified streak whenever workouts are edited, deleted, or synced
  useEffect(() => {
    return subscribeHealthSyncComplete(() => {
      void loadAuthSession().then((active) => {
        if (!active) return;
        void fetchCloudMe()
          .then((me) => setStreak(me.streak))
          .catch(() => {});
      });
    });
  }, []);

  const signIn = useCallback(async () => {
    setStatus('syncing');
    setErrorMessage(null);
    try {
      const next = await signInWithGoogle(appId);
      setSession(next);
      await syncWithCloudOnSession(next);
    } catch (err) {
      setStatus('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Google sign-in failed.'
      );
    }
  }, [appId, syncWithCloudOnSession]);

  const signOut = useCallback(async () => {
    await signOutCloud();
    setSession(null);
    setStreak(null);
    setLastSyncedAt(null);
    setStatus('idle');
    setErrorMessage(null);
  }, []);

  const backupNow = useCallback(
    async (overrideSnapshot?: T): Promise<boolean> => {
      const currentSession = await loadAuthSession();
      if (!currentSession) return false;
      setStatus('syncing');
      setErrorMessage(null);
      try {
        const payload = overrideSnapshot ?? getSnapshotRef.current();
        const saved = await uploadCloudBackup(appId, payload);
        setLastSyncedAt(saved.updatedAt);
        setStatus('synced');
        return true;
      } catch (err) {
        setStatus('error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Backup failed — saved locally.'
        );
        return false;
      }
    },
    [appId]
  );

  const restoreFromCloud = useCallback(async (): Promise<boolean> => {
    const currentSession = await loadAuthSession();
    if (!currentSession) return false;
    setStatus('syncing');
    setErrorMessage(null);
    try {
      const [me, backup] = await Promise.all([
        fetchCloudMe(),
        fetchCloudBackup<T>(appId),
      ]);
      setStreak(me.streak);
      if (!backup) {
        setStatus('synced');
        setErrorMessage('No cloud backup found yet for this app.');
        return false;
      }
      await onRestoreRef.current(backup.payload);
      setLastSyncedAt(backup.updatedAt);
      setStatus('synced');
      return true;
    } catch (err) {
      setStatus('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not restore cloud backup.'
      );
      return false;
    }
  }, [appId]);

  const updateRestDays = useCallback(async (restDays: number[]) => {
    const clean = Array.from(
      new Set(restDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
    if (clean.length >= 7) return;

    // Optimistically update restDays in UI
    setStreak((prev) => (prev ? { ...prev, restDays: clean } : prev));

    const currentSession = await loadAuthSession();
    if (!currentSession) return;
    setStatus('syncing');
    setErrorMessage(null);
    try {
      const res = await updateCloudRestDays(clean);
      setStreak(res.streak);
      setStatus('synced');
    } catch (err) {
      setStatus('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not update rest days.'
      );
    }
  }, []);

  const recordWorkout = useCallback(
    async (
      input: Omit<LogCloudWorkoutInput, 'appId'>,
      snapshotAfterWorkout?: T
    ) => {
      const currentSession = await loadAuthSession();
      if (!currentSession) return;
      setStatus('syncing');
      setErrorMessage(null);
      try {
        const [workoutRes, backupRes] = await Promise.all([
          logCloudWorkout({ ...input, appId }),
          uploadCloudBackup(
            appId,
            snapshotAfterWorkout ?? getSnapshotRef.current()
          ),
        ]);
        setStreak(workoutRes.streak);
        setLastSyncedAt(backupRes.updatedAt);
        setStatus('synced');

        // Best-effort write to Android Health Connect if permission was granted
        const endMs = Date.parse(input.completedAt) || Date.now();
        const durMs = Math.max(300_000, (input.durationSec || 300) * 1000);
        const notesParts: string[] = [];
        if (appId === 'c25k' && input.runningSec && input.runningSec >= 60) {
          notesParts.push(`${Math.round(input.runningSec / 60)} min running`);
        }
        if (input.reps && input.reps > 0) {
          notesParts.push(`${input.reps} pushups`);
        }
        void writeWorkoutToHealthConnect({
          id: input.id,
          appId,
          title: input.workoutTitle,
          notes: notesParts.length > 0 ? notesParts.join(' · ') : undefined,
          startTime: new Date(endMs - durMs).toISOString(),
          endTime: new Date(endMs).toISOString(),
        });
      } catch (err) {
        setStatus('error');
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Saved locally — will sync when back online.'
        );
      }
    },
    [appId]
  );

  return {
    authChecked,
    session,
    streak,
    status,
    lastSyncedAt,
    errorMessage,
    signIn,
    signOut,
    backupNow,
    restoreFromCloud,
    updateRestDays,
    recordWorkout,
  };
}
