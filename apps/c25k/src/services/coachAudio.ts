import { Alert } from 'react-native';
import {
  configureCoachAudio,
  formatDurationSpoken,
  playCoachCue,
  stopCoachSpeech,
  type ChimeKind,
} from '@running/workout-core';
import type { WorkoutDay, WorkoutInterval } from '../data/c25kPlan';
import type { UserSettings } from '../storage/progressStorage';
import { PHASE_STYLES } from '../theme';

export { configureCoachAudio, stopCoachSpeech };

export async function announceInterval(
  interval: WorkoutInterval,
  settings: UserSettings
): Promise<void> {
  const chimeKind: ChimeKind = interval.type === 'run' ? 'run' : 'walk';
  const durationSpoken = formatDurationSpoken(interval.durationSec);
  await playCoachCue({
    settings,
    chimeKind,
    spokenText: `${PHASE_STYLES[interval.type].cueAction} for ${durationSpoken}.`,
    speechDelayMs: 360,
  });
}

export async function announceHalfway(settings: UserSettings): Promise<void> {
  if (!settings.halfwayCueEnabled) return;
  await playCoachCue({
    settings,
    chimeKind: 'halfway',
    spokenText: 'You are halfway through your workout. Keep going!',
    speechDelayMs: 340,
  });
}

export async function announceWorkoutComplete(
  workout: WorkoutDay,
  settings: UserSettings
): Promise<void> {
  await playCoachCue({
    settings,
    chimeKind: 'complete',
    spokenText: `Workout complete! Fantastic job finishing Week ${workout.week}, Day ${workout.day}.`,
    speechDelayMs: 520,
  });
}

export async function announceTestCue(settings: UserSettings): Promise<void> {
  if (!settings.voiceEnabled) {
    Alert.alert('Voice Coach is Off', 'Turn on the Voice Coach switch above to hear spoken cues.');
  }
  await playCoachCue({
    settings,
    chimeKind: 'run',
    spokenText: 'Start jogging for 60 seconds. You got this!',
    speechDelayMs: 360,
    onSpeechError: (err) => {
      Alert.alert('Voice Coach Error', err);
    },
  });
}
