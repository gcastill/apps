import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { CLOUD_CONFIG, type FitnessAppId } from './config';

WebBrowser.maybeCompleteAuthSession();

const SESSION_STORAGE_KEY = 'gcastill_apps_auth_session_v1';

export interface AuthUserProfile {
  userId: string;
  email: string | null;
  displayName: string | null;
}

export interface StoredAuthSession {
  accessToken: string;
  idToken: string;
  refreshToken: string | null;
  expiresAt: number; // epoch ms
  clientId: string;
  user: AuthUserProfile;
}

const DISCOVERY: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: `${CLOUD_CONFIG.cognitoDomain}/oauth2/authorize`,
  tokenEndpoint: `${CLOUD_CONFIG.cognitoDomain}/oauth2/token`,
  revocationEndpoint: `${CLOUD_CONFIG.cognitoDomain}/oauth2/revoke`,
};

function decodeBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLen);

  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let output = '';
  let i = 0;
  while (i < base64.length) {
    const enc1 = chars.indexOf(base64.charAt(i++));
    const enc2 = chars.indexOf(base64.charAt(i++));
    const enc3 = chars.indexOf(base64.charAt(i++));
    const enc4 = chars.indexOf(base64.charAt(i++));
    const chr1 = (enc1 << 2) | (enc2 >> 4);
    const chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
    const chr3 = ((enc3 & 3) << 6) | enc4;
    output += String.fromCharCode(chr1);
    if (enc3 !== 64 && enc3 !== -1) output += String.fromCharCode(chr2);
    if (enc4 !== 64 && enc4 !== -1) output += String.fromCharCode(chr3);
  }
  return output;
}

function parseJwtPayload(token: string): Record<string, unknown> {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return {};
    return JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function extractUserFromIdToken(idToken: string): AuthUserProfile {
  const claims = parseJwtPayload(idToken);
  return {
    userId: typeof claims.sub === 'string' ? claims.sub : '',
    email: typeof claims.email === 'string' ? claims.email : null,
    displayName: typeof claims.name === 'string' ? claims.name : null,
  };
}

async function readStoredRaw(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return AsyncStorage.getItem(SESSION_STORAGE_KEY);
  }
  try {
    return await SecureStore.getItemAsync(SESSION_STORAGE_KEY);
  } catch {
    return AsyncStorage.getItem(SESSION_STORAGE_KEY);
  }
}

async function writeStoredRaw(value: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(SESSION_STORAGE_KEY, value);
    return;
  }
  try {
    await SecureStore.setItemAsync(SESSION_STORAGE_KEY, value);
  } catch {
    await AsyncStorage.setItem(SESSION_STORAGE_KEY, value);
  }
}

async function deleteStoredRaw(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY).catch(() => {});
  await AsyncStorage.removeItem(SESSION_STORAGE_KEY).catch(() => {});
}

export async function loadAuthSession(): Promise<StoredAuthSession | null> {
  const raw = await readStoredRaw();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredAuthSession;
    if (!parsed.idToken || !parsed.user?.userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveAuthSession(
  session: StoredAuthSession
): Promise<void> {
  await writeStoredRaw(JSON.stringify(session));
}

export async function signInWithGoogle(
  appId: FitnessAppId
): Promise<StoredAuthSession> {
  const isWeb = Platform.OS === 'web';
  const clientId = isWeb
    ? CLOUD_CONFIG.webClientId
    : CLOUD_CONFIG.mobileClientId;

  const redirectUri = isWeb
    ? AuthSession.makeRedirectUri()
    : AuthSession.makeRedirectUri({
        scheme: CLOUD_CONFIG.appSchemes[appId],
        path: 'auth',
      });

  const request = new AuthSession.AuthRequest({
    clientId,
    redirectUri,
    responseType: AuthSession.ResponseType.Code,
    scopes: ['openid', 'email', 'profile'],
    usePKCE: true,
    extraParams: {
      identity_provider: 'Google',
    },
  });

  await request.makeAuthUrlAsync(DISCOVERY);
  const result = await request.promptAsync(DISCOVERY);

  if (result.type === 'cancel' || result.type === 'dismiss') {
    throw new Error('Sign-in was cancelled.');
  }
  if (result.type !== 'success' || !result.params.code) {
    const desc =
      result.type === 'error'
        ? result.error?.message || result.params?.error_description
        : undefined;
    throw new Error(desc || 'Google sign-in did not complete.');
  }

  const tokenRes = await AuthSession.exchangeCodeAsync(
    {
      clientId,
      code: result.params.code,
      redirectUri,
      extraParams: request.codeVerifier
        ? { code_verifier: request.codeVerifier }
        : undefined,
    },
    DISCOVERY
  );

  if (!tokenRes.idToken || !tokenRes.accessToken) {
    throw new Error('Cognito did not return an ID token.');
  }

  const expiresInSec = tokenRes.expiresIn ?? 3600;
  const session: StoredAuthSession = {
    accessToken: tokenRes.accessToken,
    idToken: tokenRes.idToken,
    refreshToken: tokenRes.refreshToken ?? null,
    expiresAt: Date.now() + expiresInSec * 1000,
    clientId,
    user: extractUserFromIdToken(tokenRes.idToken),
  };

  await saveAuthSession(session);
  return session;
}

/**
 * Returns a fresh Cognito ID token (which carries sub, email, and name claims),
 * automatically refreshing via the stored refresh token when near expiry.
 */
export async function getValidIdToken(): Promise<string | null> {
  const session = await loadAuthSession();
  if (!session) return null;

  const twoMinutes = 2 * 60 * 1000;
  if (Date.now() + twoMinutes < session.expiresAt) {
    return session.idToken;
  }

  if (!session.refreshToken) {
    return null;
  }

  try {
    const refreshed = await AuthSession.refreshAsync(
      {
        clientId: session.clientId,
        refreshToken: session.refreshToken,
      },
      DISCOVERY
    );

    if (!refreshed.idToken || !refreshed.accessToken) {
      return null;
    }

    const updated: StoredAuthSession = {
      accessToken: refreshed.accessToken,
      idToken: refreshed.idToken,
      refreshToken: refreshed.refreshToken ?? session.refreshToken,
      expiresAt: Date.now() + (refreshed.expiresIn ?? 3600) * 1000,
      clientId: session.clientId,
      user: extractUserFromIdToken(refreshed.idToken),
    };
    await saveAuthSession(updated);
    return updated.idToken;
  } catch {
    return null;
  }
}

export async function signOutCloud(): Promise<void> {
  const session = await loadAuthSession();
  if (session?.refreshToken) {
    await AuthSession.revokeAsync(
      {
        clientId: session.clientId,
        token: session.refreshToken,
      },
      DISCOVERY
    ).catch(() => {});
  }
  await deleteStoredRaw();
}
