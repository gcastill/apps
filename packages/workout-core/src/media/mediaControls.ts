import { requireOptionalNativeModule } from 'expo-modules-core';
import { Linking, Platform } from 'react-native';
import {
  fetchSpotifyNowPlaying,
  getCachedSpotifyNowPlaying,
  isSpotifyConnected,
  spotifyAdjustVolume,
  spotifyNextTrack,
  spotifyPlayPause,
  spotifyPreviousTrack,
} from './spotifyAuth';

export interface NowPlayingInfo {
  title: string;
  artist: string;
  albumArtUrl?: string | null;
  isPlaying: boolean;
  packageName?: string;
}

interface WorkoutMediaControlsNativeModule {
  playPause?: () => boolean;
  nextTrack?: () => boolean;
  previousTrack?: () => boolean;
  volumeUp?: () => boolean;
  volumeDown?: () => boolean;
  isMusicActive?: () => boolean;
  hasNotificationAccess?: () => boolean;
  openNotificationAccessSettings?: () => boolean;
  getNowPlaying?: () => NowPlayingInfo | null;
  openMediaApp?: (preferredPackage?: string | null) => boolean;
}

const nativeModule =
  Platform.OS === 'android' || Platform.OS === 'ios'
    ? requireOptionalNativeModule<WorkoutMediaControlsNativeModule>(
        'WorkoutMediaControls'
      )
    : null;

export function isMediaControlsSupported(): boolean {
  return Platform.OS === 'android' && nativeModule !== null;
}

export function mediaPlayPause(): boolean {
  try {
    return nativeModule?.playPause?.() ?? false;
  } catch {
    return false;
  }
}

export function mediaNextTrack(): boolean {
  try {
    return nativeModule?.nextTrack?.() ?? false;
  } catch {
    return false;
  }
}

export function mediaPreviousTrack(): boolean {
  try {
    return nativeModule?.previousTrack?.() ?? false;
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
    return nativeModule?.isMusicActive?.() ?? false;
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
  const spotify = getCachedSpotifyNowPlaying();
  if (spotify) return spotify;
  try {
    return nativeModule?.getNowPlaying?.() ?? null;
  } catch {
    return null;
  }
}

export function openMediaApp(preferredPackage?: string | null): boolean {
  try {
    if (Platform.OS === 'android' && nativeModule?.openMediaApp) {
      return nativeModule.openMediaApp(preferredPackage ?? null);
    }
    void Linking.openURL('spotify://').catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function dispatchRemoteMediaAction(action: string): Promise<void> {
  const spotify = await isSpotifyConnected();

  if (action === 'volumeUp') {
    const ok = mediaVolumeUp();
    if (!ok && spotify) {
      await spotifyAdjustVolume(10);
    }
    return;
  }
  if (action === 'volumeDown') {
    const ok = mediaVolumeDown();
    if (!ok && spotify) {
      await spotifyAdjustVolume(-10);
    }
    return;
  }

  if (action === 'next') {
    const ok = spotify ? await spotifyNextTrack() : false;
    if (!ok) mediaNextTrack();
  } else if (action === 'previous') {
    const ok = spotify ? await spotifyPreviousTrack() : false;
    if (!ok) mediaPreviousTrack();
  } else if (action === 'playPause') {
    if (spotify) {
      // Fetch live playback state first so we never toggle with a stale cache
      const live = await fetchSpotifyNowPlaying();
      const wasPlaying =
        live ? live.isPlaying : (getCachedSpotifyNowPlaying()?.isPlaying ?? isMediaMusicActive());
      const ok = await spotifyPlayPause(wasPlaying);
      if (!ok) mediaPlayPause();
    } else {
      mediaPlayPause();
    }
  }

  if (spotify) {
    setTimeout(() => {
      void fetchSpotifyNowPlaying();
    }, 450);
  }
}
