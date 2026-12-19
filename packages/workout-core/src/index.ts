export {
  configureCoachAudio,
  playChime,
  playCoachCue,
  speakText,
  stopCoachSpeech,
  triggerHaptic,
  type ChimeKind,
  type CoachCueOptions,
  type HapticKind,
} from './audio/coachAudio';
export {
  fetchCloudBackup,
  fetchCloudMe,
  getLocalDateIso,
  logCloudWorkout,
  updateCloudRestDays,
  uploadCloudBackup,
  type CloudBackupRecord,
  type LogCloudWorkoutInput,
  type UnifiedStreakSummary,
} from './cloud/api';
export {
  getValidIdToken,
  loadAuthSession,
  saveAuthSession,
  signInWithGoogle,
  signOutCloud,
  type AuthUserProfile,
  type StoredAuthSession,
} from './cloud/auth';
export {
  CLOUD_CONFIG,
  type CloudAppId,
  type FitnessAppId,
} from './cloud/config';
export {
  useCloudSync,
  type CloudSyncController,
  type CloudSyncStatus,
  type UseCloudSyncOptions,
} from './cloud/useCloudSync';
export {
  formatClock,
  formatDurationHuman,
  formatDurationSpoken,
} from './format';
export { loadJson, loadMergedJson, saveJson } from './storage/storage';
export {
  useWorkoutTimer,
  type WorkoutTimerOptions,
  type WorkoutTimerState,
} from './timer/useWorkoutTimer';
export { AppUpdateCard, type AppUpdateCardProps } from './ui/AppUpdateCard';
export { CircularTimer, type CircularTimerProps } from './ui/CircularTimer';
export { CloudSyncCard, type CloudSyncCardProps } from './ui/CloudSyncCard';
export {
  IntervalStrip,
  type IntervalStripProps,
  type StripSegment,
} from './ui/IntervalStrip';
export { COLORS } from './ui/theme';
export {
  DEFAULT_COACH_SETTINGS,
  type BaseWorkout,
  type BaseWorkoutInterval,
  type CoachSettings,
  type CompletedWorkoutRecord,
  type CompletedWorkoutsMap,
} from './types';
