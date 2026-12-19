import type {
  PreAuthenticationTriggerEvent,
  PreSignUpTriggerEvent,
  PreTokenGenerationTriggerEvent,
} from 'aws-lambda';
import { isEmailAllowed } from './allowlist';

type AuthGateTriggerEvent =
  | PreSignUpTriggerEvent
  | PreAuthenticationTriggerEvent
  | PreTokenGenerationTriggerEvent;

export async function handler(
  event: AuthGateTriggerEvent
): Promise<AuthGateTriggerEvent> {
  const email = event.request?.userAttributes?.email;
  const allowed = await isEmailAllowed(email);

  if (!allowed) {
    throw new Error(
      'Access is restricted to authorized accounts. Contact the owner for an invite.'
    );
  }

  return event;
}
