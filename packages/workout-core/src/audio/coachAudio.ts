import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import type { CoachSettings } from '../types';

export type ChimeKind = 'run' | 'walk' | 'halfway' | 'complete';
export type HapticKind = ChimeKind | 'countdown';

const CHIME_SOURCES: Record<ChimeKind, number> = {
  run: require('../../assets/sounds/chime-run.wav'),
  walk: require('../../assets/sounds/chime-walk.wav'),
  halfway: require('../../assets/sounds/chime-halfway.wav'),
  complete: require('../../assets/sounds/chime-complete.wav'),
};

const players: Partial<Record<ChimeKind, AudioPlayer>> = {};
let audioConfigured = false;
let pendingSpeechTimeout: ReturnType<typeof setTimeout> | null = null;

export async function configureCoachAudio(): Promise<void> {
  if (audioConfigured) return;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'duckOthers',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    });
    audioConfigured = true;
  } catch {
    // Gracefully fall back if audio session setup is unavailable (e.g. web)
  }
}

function getChimePlayer(kind: ChimeKind): AudioPlayer | null {
  try {
    if (!players[kind]) {
      players[kind] = createAudioPlayer(CHIME_SOURCES[kind]);
    }
    return players[kind] ?? null;
  } catch {
    return null;
  }
}

export async function playChime(kind: ChimeKind): Promise<void> {
  try {
    await configureCoachAudio();
    const player = getChimePlayer(kind);
    if (!player) return;
    await player.seekTo(0);
    player.play();
  } catch {
    // Ignore playback errors
  }
}

export async function triggerHaptic(kind: HapticKind): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'run') {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      setTimeout(() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      }, 140);
    } else if (kind === 'complete') {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      }, 200);
    } else if (kind === 'halfway') {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else if (kind === 'countdown') {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  } catch {
    // Ignore haptics errors on unsupported devices
  }
}

export function speakText(text: string, delayMs = 0, rate = 0.98): void {
  if (pendingSpeechTimeout) {
    clearTimeout(pendingSpeechTimeout);
    pendingSpeechTimeout = null;
  }

  const runSpeech = () => {
    try {
      Speech.stop();
      Speech.speak(text, {
        language: 'en-US',
        rate,
        pitch: 1.0,
        useApplicationAudioSession: false,
      });
    } catch {
      // Ignore speech errors
    }
  };

  if (delayMs > 0) {
    pendingSpeechTimeout = setTimeout(() => {
      pendingSpeechTimeout = null;
      runSpeech();
    }, delayMs);
  } else {
    runSpeech();
  }
}

export function stopCoachSpeech(): void {
  if (pendingSpeechTimeout) {
    clearTimeout(pendingSpeechTimeout);
    pendingSpeechTimeout = null;
  }
  try {
    Speech.stop();
  } catch {
    // Ignore
  }
}

export interface CoachCueOptions {
  settings: CoachSettings;
  chimeKind?: ChimeKind;
  hapticKind?: HapticKind;
  spokenText?: string;
  speechDelayMs?: number;
  speechRate?: number;
}

export async function playCoachCue({
  settings,
  chimeKind,
  hapticKind,
  spokenText,
  speechDelayMs = 360,
  speechRate = 0.98,
}: CoachCueOptions): Promise<void> {
  const effectiveHaptic = hapticKind ?? chimeKind;

  if (settings.hapticsEnabled && effectiveHaptic) {
    triggerHaptic(effectiveHaptic);
  }
  if (settings.chimesEnabled && chimeKind) {
    await playChime(chimeKind);
  }
  if (settings.voiceEnabled && spokenText) {
    const delay = settings.chimesEnabled && chimeKind ? speechDelayMs : 0;
    speakText(spokenText, delay, speechRate);
  }
}
