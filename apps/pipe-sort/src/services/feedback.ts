import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { createAudioPlayer, setAudioModeAsync, AudioPlayer } from 'expo-audio';

export type SoundEffect =
  | 'launch'
  | 'drop'
  | 'valve'
  | 'complete'
  | 'win'
  | 'error';

const SOUND_ASSETS: Record<SoundEffect, number> = {
  launch: require('../../assets/sounds/launch.wav'),
  drop: require('../../assets/sounds/drop.wav'),
  valve: require('../../assets/sounds/valve.wav'),
  complete: require('../../assets/sounds/complete.wav'),
  win: require('../../assets/sounds/win.wav'),
  error: require('../../assets/sounds/error.wav'),
};

class FeedbackService {
  private players: Partial<Record<SoundEffect, AudioPlayer>> = {};
  private initialized = false;
  private soundEnabled = true;
  private hapticsEnabled = true;
  private lastDropSoundMs = 0;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
      });
    } catch {
      // Safe fallback on web or restricted environments
    }

    (Object.keys(SOUND_ASSETS) as SoundEffect[]).forEach((key) => {
      try {
        const player = createAudioPlayer(SOUND_ASSETS[key]);
        player.volume = key === 'drop' ? 0.55 : 0.85;
        this.players[key] = player;
      } catch {
        // Ignore if audio player cannot be created on this platform
      }
    });
  }

  setPreferences(soundEnabled: boolean, hapticsEnabled: boolean): void {
    this.soundEnabled = soundEnabled;
    this.hapticsEnabled = hapticsEnabled;
  }

  playSound(effect: SoundEffect): void {
    if (!this.soundEnabled) return;

    const now = Date.now();
    if (effect === 'drop') {
      // Throttle rapid cascade plops so 25 tiny boxes sound like a musical rattle
      if (now - this.lastDropSoundMs < 48) return;
      this.lastDropSoundMs = now;
    }

    const player = this.players[effect];
    if (!player) return;

    try {
      player.seekTo(0);
      player.play();
    } catch {
      // Ignore playback race errors
    }
  }

  triggerHaptic(
    kind: 'launch' | 'drop' | 'valve' | 'complete' | 'win' | 'error'
  ): void {
    if (!this.hapticsEnabled || Platform.OS === 'web') return;

    try {
      switch (kind) {
        case 'launch':
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          break;
        case 'drop':
          Haptics.selectionAsync();
          break;
        case 'valve':
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          break;
        case 'complete':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          break;
        case 'win':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          break;
        case 'error':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          break;
      }
    } catch {
      // Safe fallback on simulators without haptic engine
    }
  }

  dispose(): void {
    (Object.values(this.players) as AudioPlayer[]).forEach((player) => {
      try {
        player.remove();
      } catch {
        // ignore
      }
    });
    this.players = {};
    this.initialized = false;
  }
}

export const feedback = new FeedbackService();
