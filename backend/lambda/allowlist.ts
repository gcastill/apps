import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

const PARAM_NAME =
  process.env.ALLOWED_EMAILS_PARAM || '/gcastill-apps/allowed-emails';
const CACHE_TTL_MS = 60_000;

const ssm = new SSMClient({});
let cachedEmails: Set<string> | null = null;
let cachedPrimaryAdminEmail: string | null = null;
let cacheExpiresAt = 0;

export async function getAllowedEmails(): Promise<Set<string>> {
  const now = Date.now();
  if (cachedEmails && now < cacheExpiresAt) {
    return cachedEmails;
  }

  const res = await ssm.send(
    new GetParameterCommand({
      Name: PARAM_NAME,
      WithDecryption: false,
    })
  );
  const raw = res.Parameter?.Value ?? '';
  const list = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  cachedPrimaryAdminEmail = list[0] ?? null;
  cachedEmails = new Set(list);
  cacheExpiresAt = now + CACHE_TTL_MS;
  return cachedEmails;
}

export async function isEmailAllowed(
  email: string | null | undefined
): Promise<boolean> {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const allowed = await getAllowedEmails();
  return allowed.has(normalized);
}

export async function isAdminEmail(
  email: string | null | undefined
): Promise<boolean> {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  await getAllowedEmails();
  return Boolean(cachedPrimaryAdminEmail && normalized === cachedPrimaryAdminEmail);
}
