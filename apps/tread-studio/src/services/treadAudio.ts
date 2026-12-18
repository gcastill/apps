import {
  configureCoachAudio,
  formatDurationSpoken,
  playCoachCue,
  stopCoachSpeech,
  type ChimeKind,
} from '@running/workout-core';
import {
  resolveIntervalTarget,
  type PaceProfile,
  type TreadCoachSettings,
  type TreadInterval,
  type TreadWorkout,
} from '../data/types';
import { ZONE_STYLES } from '../theme';

export { configureCoachAudio, stopCoachSpeech };

function formatSpeedSpoken(mph: number): string {
  return Number.isInteger(mph) ? `${mph} miles per hour` : `${mph.toFixed(1)} miles per hour`;
}

export async function announceTreadInterval(
  interval: TreadInterval,
  profile: PaceProfile,
  settings: TreadCoachSettings
): Promise<void> {
  const isHighIntensity = interval.zone === 'push' || interval.zone === 'allout';
  const chimeKind: ChimeKind = isHighIntensity ? 'run' : 'walk';
  const target = resolveIntervalTarget(interval, profile);
  const durationSpoken = formatDurationSpoken(interval.durationSec);
  const zoneName = ZONE_STYLES[interval.zone].spokenName;

  const isInclineFocused =
    typeof interval.incline === 'number' &&
    interval.incline >= 2 &&
    interval.label.includes('@');

  let spoken = '';
  if (isInclineFocused && interval.zone !== 'allout') {
    spoken = `${interval.incline} percent incline`;
    if (settings.speakTargetsEnabled) {
      spoken += `, ${formatSpeedSpoken(target.speedMph)}`;
    }
    spoken += `, for ${durationSpoken}.`;
  } else {
    spoken = zoneName;
    if (settings.speakTargetsEnabled) {
      if (target.inclinePct > profile.flatIncline) {
        spoken += ` at ${target.inclinePct} percent incline, ${formatSpeedSpoken(target.speedMph)}`;
      } else if (interval.zone !== 'warmup' && interval.zone !== 'cooldown') {
        spoken += `, ${formatSpeedSpoken(target.speedMph)}`;
      }
    }
    spoken += `, for ${durationSpoken}.`;
  }

  if (interval.zone === 'allout') {
    spoken = `All out! ${
      settings.speakTargetsEnabled
        ? `${formatSpeedSpoken(target.speedMph)}${
            target.inclinePct > profile.flatIncline
              ? ` at ${target.inclinePct} percent`
              : ''
          }, `
        : ''
    }for ${durationSpoken}!`;
  }

  await playCoachCue({
    settings,
    chimeKind,
    spokenText: spoken,
    speechDelayMs: 320,
    speechRate: 1.0,
  });
}

export async function announceCountdown(
  secondsLeft: number,
  nextInterval: TreadInterval,
  settings: TreadCoachSettings
): Promise<void> {
  if (!settings.countdownEnabled) return;

  const isBigEffort =
    nextInterval.zone === 'allout' ||
    nextInterval.zone === 'push' ||
    typeof nextInterval.incline === 'number';

  if (!isBigEffort) return;

  await playCoachCue({
    settings,
    hapticKind: 'countdown',
    spokenText: String(secondsLeft),
    speechDelayMs: 0,
    speechRate: 1.08,
  });
}

export async function announceTreadHalfway(
  settings: TreadCoachSettings
): Promise<void> {
  if (!settings.halfwayCueEnabled) return;
  await playCoachCue({
    settings,
    chimeKind: 'halfway',
    spokenText: 'Halfway through this tread session. Stay strong!',
    speechDelayMs: 340,
  });
}

export async function announceTreadComplete(
  workout: TreadWorkout,
  settings: TreadCoachSettings
): Promise<void> {
  const extra = workout.trackDistance
    ? ' Remember to record your distance!'
    : '';
  await playCoachCue({
    settings,
    chimeKind: 'complete',
    spokenText: `Tread block complete! Awesome work finishing ${workout.title}.${extra}`,
    speechDelayMs: 480,
  });
}

export async function announceTreadTestCue(
  profile: PaceProfile,
  settings: TreadCoachSettings
): Promise<void> {
  await playCoachCue({
    settings,
    chimeKind: 'run',
    spokenText: `Push pace, ${formatSpeedSpoken(profile.pushSpeed)} at ${
      profile.mode === 'power_walker' ? profile.pwPushIncline : profile.flatIncline
    } percent incline, for 60 seconds!`,
    speechDelayMs: 320,
  });
}
