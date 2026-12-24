import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export interface NowPlayingInfo {
  title: string;
  artist: string;
  isPlaying: boolean;
  packageName?: string;
}

interface WorkoutMediaControlsNativeModule {
  playPause: () => boolean;
  nextTrack: () => boolean;
  previousTrack: () => boolean;
  volumeUp?: () => boolean;
  volumeDown?: () => boolean;
  isMusicActive: () => boolean;
  hasNotificationAccess?: () => boolean;
  openNotificationAccessSettings?: () => boolean;
  getNowPlaying?: () => NowPlayingInfo | null;
  openMediaApp?: (preferredPackage?: string | null) => boolean;
}

const nativeModule =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<WorkoutMediaControlsNativeModule>(
        'WorkoutMediaControls'
      )
    : null;

export function isMediaControlsSupported(): boolean {
  return Platform.OS === 'android' && nativeModule !== null;
}

export function mediaPlayPause(): boolean {
  try {
    return nativeModule?.playPause() ?? false;
  } catch {
    return false;
  }
}

export function mediaNextTrack(): boolean {
  try {
    return nativeModule?.nextTrack() ?? false;
  } catch {
    return false;
  }
}

export function mediaPreviousTrack(): boolean {
  try {
    return nativeModule?.previousTrack() ?? false;
  } catch {
    return false;
  }
}

export function mediaVolumeUp(): boolean {
  try {
    return nativeModule?.volumeUp?.() ?? false;
  } catch {
    return false;
  }
}

export function mediaVolumeDown(): boolean {
  try {
    return nativeModule?.volumeDown?.() ?? false;
  } catch {
    return false;
  }
}

export function isMediaMusicActive(): boolean {
  try {
    return nativeModule?.isMusicActive() ?? false;
  } catch {
    return false;
  }
}

export function hasMediaNotificationAccess(): boolean {
  try {
    return nativeModule?.hasNotificationAccess?.() ?? false;
  } catch {
    return false;
  }
}

export function openMediaNotificationAccessSettings(): boolean {
  try {
    return nativeModule?.openNotificationAccessSettings?.() ?? false;
  } catch {
    return false;
  }
}

export function getNowPlaying(): NowPlayingInfo | null {
  try {
    return nativeModule?.getNowPlaying?.() ?? null;
  } catch {
    return null;
  }
}

export function openMediaApp(preferredPackage?: string | null): boolean {
  try {
    return nativeModule?.openMediaApp?.(preferredPackage ?? null) ?? false;
  } catch {
    return false;
  }
}
