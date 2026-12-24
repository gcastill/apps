import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

interface WorkoutMediaControlsNativeModule {
  playPause: () => boolean;
  nextTrack: () => boolean;
  previousTrack: () => boolean;
  isMusicActive: () => boolean;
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

export function isMediaMusicActive(): boolean {
  try {
    return nativeModule?.isMusicActive() ?? false;
  } catch {
    return false;
  }
}
