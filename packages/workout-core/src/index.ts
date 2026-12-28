export {
  recordNonFatalError,
  setAnalyticsUser,
  trackEvent,
} from './analytics/analytics';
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
  AccountSignOutRow,
  AppUpdateCard,
  AuthGateScreen,
  CLOUD_CONFIG,
  clearStandaloneGarminWorkouts,
  deleteCloudWorkout,
  fetchCloudBackup,
  fetchCloudMe,
  fetchCloudWorkouts,
  fetchWeightTimeline,
  fetchWorkoutCoach,
  generateWorkoutCoachInsight,
  getLocalDateIso,
  getValidIdToken,
  loadAuthSession,
  logCloudWorkout,
  saveAuthSession,
  signInWithGoogle,
  signOutCloud,
  syncGarminWorkouts,
  updateCloudRestDays,
  uploadCloudBackup,
  uploadWeightEntries,
  type AccountSignOutRowProps,
  type AppUpdateCardProps,
  type AuthGateScreenProps,
  type AuthUserProfile,
  type CloudAppId,
  type CloudBackupRecord,
  type CloudWorkoutItem,
  type FitnessAppId,
  type GarminHrPoint,
  type GarminLinkedMetrics,
  type GarminSessionInput,
  type LogCloudWorkoutInput,
  type StoredAuthSession,
  type TimelineWorkoutRecord,
  type UnifiedStreakSummary,
  type WeightEntryRecord,
  type WeightTimelineResponse,
  type WorkoutCoachInsight,
} from '@gcastill/app-core';
export {
  autoSyncWeightIfGranted,
  isHealthConnectPlatformSupported,
  syncGarminWorkoutsFromHealthConnect,
  syncWeightFromHealthConnect,
  syncWorkoutsToHealthConnect,
  writeWorkoutToHealthConnect,
  type HealthConnectSyncResult,
} from './health/healthConnect';
export {
  DEFAULT_GARMIN_SYNC_PREFS,
  loadGarminSyncPrefs,
  saveGarminSyncPrefs,
  type GarminSyncPrefs,
} from './health/healthPrefs';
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
export { CircularTimer, type CircularTimerProps } from './ui/CircularTimer';
export { CloudSyncCard, type CloudSyncCardProps } from './ui/CloudSyncCard';
export {
  UnifiedStreakCard,
  type UnifiedStreakCardProps,
} from './ui/UnifiedStreakCard';
export {
  AllAppsHistoryCard,
  type AllAppsHistoryCardProps,
} from './ui/AllAppsHistoryCard';
export {
  WeightWorkoutChartCard,
  type WeightWorkoutChartCardProps,
} from './ui/WeightWorkoutChartCard';
export {
  WorkoutDetailModal,
  type WorkoutDetailModalProps,
} from './ui/WorkoutDetailModal';
export {
  IntervalStrip,
  type IntervalStripProps,
  type StripSegment,
} from './ui/IntervalStrip';
export {
  dispatchRemoteMediaAction,
  getNowPlaying,
  hasMediaNotificationAccess,
  isMediaControlsSupported,
  isMediaMusicActive,
  mediaNextTrack,
  mediaPlayPause,
  mediaPreviousTrack,
  mediaVolumeDown,
  mediaVolumeUp,
  openMediaApp,
  openMediaNotificationAccessSettings,
  type NowPlayingInfo,
} from './media/mediaControls';
export {
  connectSpotify,
  disconnectSpotify,
  fetchSpotifyNowPlaying,
  getCachedSpotifyNowPlaying,
  getLastSpotifyControlError,
  isSpotifyConnected,
  spotifyAdjustVolume,
  spotifyNextTrack,
  spotifyPlayPause,
  spotifyPreviousTrack,
  type SpotifyAppScheme,
  type SpotifyControlError,
  type SpotifyNowPlaying,
} from './media/spotifyAuth';
export {
  MediaControlsBar,
  type MediaControlsBarProps,
} from './ui/MediaControlsBar';
export { FeedbackCard, type FeedbackCardProps } from './ui/FeedbackCard';
export {
  AboutAndLegalCard,
  AboutAppModal,
  FITNESS_SITE_BASE_URL,
  PRIVACY_POLICY_URL,
  TERMS_OF_USE_URL,
  type AboutAndLegalCardProps,
  type AboutAppModalProps,
} from './ui/AboutAndLegalCard';
export { COLORS } from './ui/theme';
export {
  DEFAULT_COACH_SETTINGS,
  type BaseWorkout,
  type BaseWorkoutInterval,
  type CoachSettings,
  type CompletedWorkoutRecord,
  type CompletedWorkoutsMap,
} from './types';
