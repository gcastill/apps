import {
  configureCoachAudio,
  playCoachCue,
  stopCoachSpeech,
} from '@running/workout-core';
import type { PushupCoachSettings } from '../storage/pushupStorage';

export { configureCoachAudio, stopCoachSpeech };

export async function announceSetStart(
  setNumber: number,
  totalSets: number,
  targetReps: number,
  isFinalMax: boolean,
  settings: PushupCoachSettings
): Promise<void> {
  const spoken = isFinalMax
    ? `Final set! Push for at least ${targetReps} pushups — go to max clean reps!`
    : `Set ${setNumber} of ${totalSets}. ${targetReps} pushups. Let's go!`;

  await playCoachCue({
    settings,
    chimeKind: 'run',
    spokenText: spoken,
    speechDelayMs: 320,
  });
}

export async function announceRestStart(
  restSec: number,
  nextSetNumber: number,
  nextTargetReps: number,
  settings: PushupCoachSettings
): Promise<void> {
  await playCoachCue({
    settings,
    chimeKind: 'walk',
    spokenText: `Nice set! Rest for ${restSec} seconds. Set ${nextSetNumber} will be ${nextTargetReps} pushups.`,
    speechDelayMs: 320,
  });
}

export async function announceRestAlmostOver(
  secondsLeft: number,
  settings: PushupCoachSettings
): Promise<void> {
  await playCoachCue({
    settings,
    hapticKind: 'countdown',
    spokenText: String(secondsLeft),
    speechDelayMs: 0,
    speechRate: 1.05,
  });
}

export async function announceQuickRestDone(
  settings: PushupCoachSettings
): Promise<void> {
  await playCoachCue({
    settings,
    chimeKind: 'run',
    spokenText: 'Rest complete! Ready for your next set.',
    speechDelayMs: 320,
  });
}

export async function announceSessionComplete(
  totalReps: number,
  settings: PushupCoachSettings
): Promise<void> {
  await playCoachCue({
    settings,
    chimeKind: 'complete',
    spokenText: `Session complete! Awesome job knocking out ${totalReps} pushups!`,
    speechDelayMs: 460,
  });
}

export async function announcePushupTestCue(
  settings: PushupCoachSettings
): Promise<void> {
  await playCoachCue({
    settings,
    chimeKind: 'run',
    spokenText: 'Rest complete! Drop down for 20 clean pushups.',
    speechDelayMs: 320,
  });
}
