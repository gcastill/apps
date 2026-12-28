import { getValidIdToken, type AuthUserProfile } from './auth';
import { CLOUD_CONFIG, type CloudAppId } from './config';

export interface UnifiedStreakSummary {
  currentStreakDays: number;
  longestStreakDays: number;
  totalActiveDays: number;
  totalWorkouts: number;
  restDays: number[]; // 0 = Sun ... 6 = Sat
  lastWorkoutDate: string | null;
  recentDates: string[];
}

export interface CloudBackupRecord<T = unknown> {
  schemaVersion: number;
  payload: T;
  updatedAt: string;
}

export interface LogCloudWorkoutInput {
  id: string;
  appId: CloudAppId;
  workoutKey: string;
  workoutTitle: string;
  completedAt: string;
  localDate?: string;
  durationSec: number;
  runningSec?: number | null;
  reps?: number | null;
  distanceMiles?: number | null;
  metadata?: unknown;
}

export function getLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function authedFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const token = await getValidIdToken();
  if (!token) {
    throw new Error('Not signed in — please sign in with Google again.');
  }

  const res = await fetch(`${CLOUD_CONFIG.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Cloud request failed (${res.status})${text ? `: ${text.slice(0, 120)}` : ''}`
    );
  }

  return (await res.json()) as T;
}

export function fetchCloudMe(): Promise<{
  user: AuthUserProfile;
  streak: UnifiedStreakSummary;
}> {
  const today = encodeURIComponent(getLocalDateIso());
  return authedFetch(`/me?today=${today}`, { method: 'GET' });
}

export async function fetchCloudBackup<T>(
  appId: CloudAppId
): Promise<CloudBackupRecord<T> | null> {
  const res = await authedFetch<{
    appId: string;
    backup: CloudBackupRecord<T> | null;
  }>(`/backups/${encodeURIComponent(appId)}`, { method: 'GET' });
  return res.backup;
}

export function uploadCloudBackup<T>(
  appId: CloudAppId,
  payload: T,
  schemaVersion = 1
): Promise<{ appId: string; schemaVersion: number; updatedAt: string }> {
  return authedFetch(`/backups/${encodeURIComponent(appId)}`, {
    method: 'PUT',
    body: JSON.stringify({ schemaVersion, payload }),
  });
}

export function updateCloudRestDays(
  restDays: number[]
): Promise<{ restDays: number[]; streak: UnifiedStreakSummary }> {
  const today = encodeURIComponent(getLocalDateIso());
  return authedFetch(`/me/rest-days?today=${today}`, {
    method: 'PUT',
    body: JSON.stringify({ restDays }),
  });
}

export interface WeightEntryRecord {
  localDate: string;
  weightLbs: number;
  source: string;
  recordedAt: string;
  isBootstrap?: boolean;
}

export interface TimelineWorkoutRecord {
  localDate: string;
  appId: string;
  workoutTitle: string;
  durationSec: number;
  reps: number | null;
}

export interface WeightTimelineResponse {
  days: number;
  firstWorkoutDate?: string | null;
  weights: WeightEntryRecord[];
  workouts: TimelineWorkoutRecord[];
}

export function fetchWeightTimeline(
  days = 90
): Promise<WeightTimelineResponse> {
  return authedFetch(`/health/weight?days=${encodeURIComponent(String(days))}`, {
    method: 'GET',
  });
}

export function uploadWeightEntries(
  entries: Array<{
    localDate: string;
    weightLbs: number;
    source?: string;
    recordedAt?: string;
  }>
): Promise<{ savedCount: number }> {
  return authedFetch('/health/weight', {
    method: 'POST',
    body: JSON.stringify({ entries }),
  });
}

export interface CloudWorkoutItem {
  id: string;
  app_id: string;
  workout_key: string;
  workout_title: string;
  completed_at: string;
  local_date: string;
  duration_sec: number;
  running_sec: number | null;
  reps: number | null;
  distance_miles: number | null;
  metadata?: Record<string, unknown> | null;
}

export function fetchCloudWorkouts(
  limit = 50
): Promise<{ workouts: CloudWorkoutItem[]; streak: UnifiedStreakSummary }> {
  const today = encodeURIComponent(getLocalDateIso());
  return authedFetch(
    `/workouts?limit=${encodeURIComponent(String(limit))}&today=${today}`,
    { method: 'GET' }
  );
}

export function logCloudWorkout(
  input: LogCloudWorkoutInput
): Promise<{ saved: boolean; id: string; streak: UnifiedStreakSummary }> {
  const today = encodeURIComponent(getLocalDateIso());
  return authedFetch(`/workouts?today=${today}`, {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      localDate:
        input.localDate ?? getLocalDateIso(new Date(input.completedAt)),
    }),
  });
}

export function deleteCloudWorkout(
  id: string
): Promise<{ deleted: boolean; id: string; streak: UnifiedStreakSummary }> {
  const today = encodeURIComponent(getLocalDateIso());
  return authedFetch(`/workouts/${encodeURIComponent(id)}?today=${today}`, {
    method: 'DELETE',
  });
}

export interface GarminHrPoint {
  /** Elapsed seconds since session startTime */
  t: number;
  bpm: number;
}

export interface GarminSessionInput {
  externalId: string;
  title: string;
  exerciseType: number;
  startTime: string;
  endTime: string;
  localDate: string;
  durationSec: number;
  distanceMiles?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  calories?: number | null;
  dataOrigin?: string | null;
  hrSeries?: GarminHrPoint[] | null;
}

export interface GarminLinkedMetrics {
  externalId: string;
  title: string;
  exerciseType: number;
  startTime: string;
  endTime: string;
  durationSec: number;
  distanceMiles: number | null;
  avgHr: number | null;
  maxHr: number | null;
  calories: number | null;
  paceSecPerMile: number | null;
  dataOrigin: string;
  hrSeries?: GarminHrPoint[] | null;
}

export function syncGarminWorkouts(input: {
  sessions: GarminSessionInput[];
  linkToWorkouts: boolean;
  importStandalone: boolean;
}): Promise<{
  linkedCount: number;
  importedCount: number;
  streak: UnifiedStreakSummary;
}> {
  const today = encodeURIComponent(getLocalDateIso());
  return authedFetch(`/health/garmin-sync?today=${today}`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function clearStandaloneGarminWorkouts(): Promise<{
  cleared: boolean;
  streak: UnifiedStreakSummary;
}> {
  const today = encodeURIComponent(getLocalDateIso());
  return authedFetch(`/health/garmin-standalone?today=${today}`, {
    method: 'DELETE',
  });
}

export interface WorkoutCoachInsight {
  readinessTag: string;
  headline: string;
  effortSummary: string;
  recoveryInsight: string;
  nextSessionTip: string;
}

export function fetchWorkoutCoach(workoutId: string): Promise<{
  coaching: WorkoutCoachInsight | null;
  cached: boolean;
  createdAt?: string;
}> {
  return authedFetch(
    `/ai/workout-coach?workoutId=${encodeURIComponent(workoutId)}`,
    { method: 'GET' }
  );
}

export function generateWorkoutCoachInsight(workoutId: string): Promise<{
  coaching: WorkoutCoachInsight;
  cached: boolean;
  createdAt: string;
}> {
  return authedFetch('/ai/workout-coach', {
    method: 'POST',
    body: JSON.stringify({ workoutId }),
  });
}

export type FeedbackCategory = 'feature' | 'bug' | 'feedback';
export type FeedbackStatus = 'new' | 'planned' | 'done' | 'archived';

export interface FeedbackItemRecord {
  id: string;
  appId: CloudAppId;
  category: FeedbackCategory;
  title: string;
  message: string;
  status: FeedbackStatus;
  appVersion?: string | null;
  platform?: string | null;
  createdAt: string;
  updatedAt: string;
  userEmail?: string | null;
  userName?: string | null;
}

export interface SubmitFeedbackInput {
  appId: CloudAppId;
  category: FeedbackCategory;
  title: string;
  message: string;
  appVersion?: string;
  platform?: string;
}

export function submitFeedback(
  input: SubmitFeedbackInput
): Promise<FeedbackItemRecord> {
  return authedFetch('/feedback', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function fetchFeedbackList(): Promise<{
  isAdmin: boolean;
  items: FeedbackItemRecord[];
}> {
  return authedFetch('/feedback', { method: 'GET' });
}

export function updateFeedbackStatus(
  id: string,
  status: FeedbackStatus
): Promise<{ updated: boolean; id: string; status: FeedbackStatus }> {
  return authedFetch(`/feedback/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function deleteFeedbackItem(
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return authedFetch(`/feedback/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function deleteCloudAccount(): Promise<{
  deleted: boolean;
  userId: string;
}> {
  return authedFetch('/me', { method: 'DELETE' });
}

// ============================================================================
// Chess Trainer Cloud API
// ============================================================================

export interface CloudTrainerPuzzle {
  id: string;
  exercise: string;
  tier: number;
  plyDepth: number;
  rating: number;
  complexity: number;
  startFen: string;
  movesSan: string[];
  solutionUci: string;
  solutionSan: string;
  sideToMove: 'w' | 'b';
  themes: string[];
  pieceCount: number;
  explanation?: string | null;
  source?: string;
}

export interface FetchTrainerPuzzlesParams {
  exercise?: string;
  tier?: number;
  ply?: number;
  targetRating?: number;
  themes?: string[];
  limit?: number;
  excludeIds?: string[];
}

export function fetchTrainerPuzzles(
  params: FetchTrainerPuzzlesParams = {}
): Promise<{
  exercise: string;
  totalMatching: number;
  puzzles: CloudTrainerPuzzle[];
}> {
  const qs = new URLSearchParams();
  qs.set('exercise', params.exercise ?? 'board-vision');
  if (params.tier !== undefined) qs.set('tier', String(params.tier));
  if (params.ply !== undefined) qs.set('ply', String(params.ply));
  if (params.targetRating !== undefined) {
    qs.set('targetRating', String(Math.round(params.targetRating)));
  }
  if (params.themes && params.themes.length > 0) {
    qs.set('themes', params.themes.join(','));
  }
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.excludeIds && params.excludeIds.length > 0) {
    qs.set('exclude', params.excludeIds.slice(0, 60).join(','));
  }
  return authedFetch(`/trainer/puzzles?${qs.toString()}`, { method: 'GET' });
}

export function fetchTrainerProgress<T = unknown>(
  exercise = 'board-vision'
): Promise<{
  exercise: string;
  progress: T | null;
  rating: number | null;
  updatedAt: string | null;
  tierCounts: Record<string, number>;
}> {
  return authedFetch(
    `/trainer/progress?exercise=${encodeURIComponent(exercise)}`,
    { method: 'GET' }
  );
}

export function saveTrainerProgress<T = unknown>(input: {
  exercise?: string;
  rating: number;
  progress: T;
}): Promise<{ saved: boolean; exercise: string; updatedAt: string }> {
  return authedFetch('/trainer/progress', {
    method: 'PUT',
    body: JSON.stringify({
      exercise: input.exercise ?? 'board-vision',
      rating: input.rating,
      progress: input.progress,
    }),
  });
}

export function resetTrainerProgress(
  exercise = 'board-vision'
): Promise<{ reset: boolean; exercise: string }> {
  return authedFetch(
    `/trainer/progress?exercise=${encodeURIComponent(exercise)}`,
    { method: 'DELETE' }
  );
}

export function recordTrainerAttempt<T = unknown>(input: {
  exercise?: string;
  puzzleId: string;
  tier: number;
  plyDepth: number;
  solved: boolean;
  usedHint: boolean;
  elapsedMs: number;
  ratingBefore: number;
  ratingAfter: number;
  playedUci?: string;
  progress: T;
}): Promise<{ saved: boolean; attemptId: string; updatedAt: string }> {
  return authedFetch('/trainer/attempts', {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      exercise: input.exercise ?? 'board-vision',
    }),
  });
}
