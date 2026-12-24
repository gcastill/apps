import type {
  PreAuthenticationTriggerEvent,
  PreSignUpTriggerEvent,
  PreTokenGenerationTriggerEvent,
} from 'aws-lambda';

type AuthGateTriggerEvent =
  | PreSignUpTriggerEvent
  | PreAuthenticationTriggerEvent
  | PreTokenGenerationTriggerEvent;

/**
 * Fitness apps (Couch to 5K, Tread Studio, Pushup 100) are open to public Google Sign-In.
 * Chess Stats Hub remains gated to `/gcastill-apps/allowed-emails` inside the API handler.
 */
export async function handler(
  event: AuthGateTriggerEvent
): Promise<AuthGateTriggerEvent> {
  return event;
}
