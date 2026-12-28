import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

const SPOTIFY_CLIENT_ID = 'c1dd9e01eea04ae98f5cbbd065ade734';
const SPOTIFY_AUTH_ENDPOINT = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_ENDPOINT = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const SPOTIFY_SCOPES = [
  'user-read-currently-playing',
  'user-read-playback-state',
  'user-modify-playback-state',
].join(' ');

const STORAGE_KEY = 'workout_spotify_tokens_v1';

export type SpotifyAppScheme = 'c25k' | 'treadstudio' | 'pushup100';

export interface SpotifyTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
}

export interface SpotifyNowPlaying {
  title: string;
  artist: string;
  albumArtUrl?: string | null;
  isPlaying: boolean;
  packageName: 'com.spotify.music';
}

export interface SpotifyControlError {
  status: number;
  reason?: string;
  message?: string;
}

let cachedTokens: SpotifyTokens | null | undefined = undefined;
let latestNowPlaying: SpotifyNowPlaying | null = null;
let lastDeviceId: string | null = null;
let lastVolumePercent: number | null = null;
let lastControlError: SpotifyControlError | null = null;
const spotifyListeners = new Set<() => void>();

function notifySpotifyListeners() {
  spotifyListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  });
}

export function subscribeSpotifyState(listener: () => void): () => void {
  spotifyListeners.add(listener);
  return () => {
    spotifyListeners.delete(listener);
  };
}

export function getCachedSpotifyNowPlaying(): SpotifyNowPlaying | null {
  return latestNowPlaying;
}

export function getLastSpotifyControlError(): SpotifyControlError | null {
  return lastControlError;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triplet = (a << 16) | (b << 8) | c;
    out += chars[(triplet >> 18) & 63];
    out += chars[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? chars[(triplet >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? chars[triplet & 63] : '=';
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generatePkce(): Promise<{
  verifier: string;
  challenge: string;
}> {
  const randomBytes = await Crypto.getRandomBytesAsync(48);
  const verifier = bytesToBase64Url(randomBytes);
  const digestBase64 = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 }
  );
  const challenge = digestBase64
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { verifier, challenge };
}

async function loadTokens(): Promise<SpotifyTokens | null> {
  if (cachedTokens !== undefined) return cachedTokens;
  if (Platform.OS === 'web') {
    cachedTokens = null;
    return null;
  }
  try {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY);
    if (!raw) {
      cachedTokens = null;
      return null;
    }
    const parsed = JSON.parse(raw) as SpotifyTokens;
    if (parsed?.accessToken && parsed?.refreshToken) {
      cachedTokens = parsed;
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  cachedTokens = null;
  return null;
}

async function saveTokens(tokens: SpotifyTokens | null): Promise<void> {
  cachedTokens = tokens;
  if (Platform.OS === 'web') return;
  try {
    if (!tokens) {
      await SecureStore.deleteItemAsync(STORAGE_KEY);
    } else {
      await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(tokens));
    }
  } catch {
    // Ignore storage write errors
  }
  notifySpotifyListeners();
}

export async function isSpotifyConnected(): Promise<boolean> {
  const tokens = await loadTokens();
  return Boolean(tokens?.refreshToken);
}

export async function disconnectSpotify(): Promise<void> {
  latestNowPlaying = null;
  lastDeviceId = null;
  lastVolumePercent = null;
  lastControlError = null;
  await saveTokens(null);
}

async function refreshAccessToken(
  current: SpotifyTokens
): Promise<SpotifyTokens | null> {
  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: current.refreshToken,
      client_id: SPOTIFY_CLIENT_ID,
    }).toString();

    const res = await fetch(SPOTIFY_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) {
        await disconnectSpotify();
      }
      return null;
    }
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    const next: SpotifyTokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || current.refreshToken,
      expiresAt: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 60) * 1000,
    };
    await saveTokens(next);
    return next;
  } catch {
    return null;
  }
}

async function getValidAccessToken(forceRefresh = false): Promise<string | null> {
  const tokens = await loadTokens();
  if (!tokens) return null;
  if (!forceRefresh && Date.now() < tokens.expiresAt) {
    return tokens.accessToken;
  }
  const refreshed = await refreshAccessToken(tokens);
  return refreshed?.accessToken ?? null;
}

async function resolveTargetDeviceId(token: string): Promise<string | null> {
  try {
    const devRes = await fetch(`${SPOTIFY_API_BASE}/me/player/devices`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    if (!devRes.ok) return lastDeviceId;
    const devJson = (await devRes.json()) as {
      devices?: Array<{
        id?: string | null;
        is_active?: boolean;
        is_restricted?: boolean;
        type?: string;
        volume_percent?: number | null;
      }>;
    };
    const usable = (devJson.devices ?? []).filter(
      (d) => d.id && !d.is_restricted
    );
    const target =
      usable.find((d) => d.is_active) ??
      usable.find((d) => d.type === 'Smartphone') ??
      usable[0];
    if (target?.id) {
      lastDeviceId = target.id;
      if (typeof target.volume_percent === 'number') {
        lastVolumePercent = target.volume_percent;
      }
      return target.id;
    }
  } catch {
    // Ignore device lookup failure
  }
  return lastDeviceId;
}

async function parseSpotifyError(res: Response): Promise<SpotifyControlError> {
  try {
    const raw = await res.text();
    try {
      const json = JSON.parse(raw) as {
        error?: { status?: number; message?: string; reason?: string };
      };
      return {
        status: res.status,
        reason: json?.error?.reason,
        message: json?.error?.message || (raw ? raw.slice(0, 160) : undefined),
      };
    } catch {
      return {
        status: res.status,
        message: raw ? raw.slice(0, 160) : undefined,
      };
    }
  } catch {
    return { status: res.status };
  }
}

function appendDeviceId(url: string, deviceId: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}device_id=${encodeURIComponent(deviceId)}`;
}

async function spotifyPlayerCommand(
  path: string,
  method: 'PUT' | 'POST'
): Promise<boolean> {
  lastControlError = null;
  let token = await getValidAccessToken();
  if (!token) {
    lastControlError = { status: 401, reason: 'NOT_CONNECTED' };
    return false;
  }

  const baseUrl = `${SPOTIFY_API_BASE}${path}`;
  const send = (authToken: string, deviceId?: string | null) =>
    fetch(deviceId ? appendDeviceId(baseUrl, deviceId) : baseUrl, {
      method,
      headers: { authorization: `Bearer ${authToken}` },
    });

  try {
    let res = await send(token);

    // Refresh token once on 401 and retry
    if (res.status === 401) {
      const refreshed = await getValidAccessToken(true);
      if (!refreshed) {
        lastControlError = { status: 401, reason: 'TOKEN_EXPIRED' };
        return false;
      }
      token = refreshed;
      res = await send(token);
    }

    if (res.ok) return true;

    // On 404 (no active device on iOS / backgrounded Spotify), look up a usable device and retry with device_id
    if (res.status === 404) {
      const deviceId = await resolveTargetDeviceId(token);
      if (deviceId) {
        const retryRes = await send(token, deviceId);
        if (retryRes.ok) return true;
        lastControlError = await parseSpotifyError(retryRes);
        return false;
      }
    }

    const parsedErr = await parseSpotifyError(res);
    if (
      res.status === 403 &&
      (parsedErr.message ?? '').toLowerCase().includes('not registered')
    ) {
      await disconnectSpotify();
      lastControlError = {
        status: 403,
        reason: 'DEV_MODE_BLOCKED',
        message: parsedErr.message,
      };
      return false;
    }

    lastControlError = parsedErr;
    return false;
  } catch (err) {
    lastControlError = {
      status: 0,
      reason: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : undefined,
    };
    return false;
  }
}

export async function connectSpotify(
  scheme: SpotifyAppScheme
): Promise<{ ok: boolean; error?: string }> {
  if (Platform.OS === 'web') {
    return { ok: false, error: 'Spotify connect is available on mobile.' };
  }
  const redirectUri = `${scheme}://spotify`;
  const { verifier, challenge } = await generatePkce();
  const state = bytesToBase64Url(await Crypto.getRandomBytesAsync(16));

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: SPOTIFY_CLIENT_ID,
    scope: SPOTIFY_SCOPES,
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
  });

  const authUrl = `${SPOTIFY_AUTH_ENDPOINT}?${params.toString()}`;
  const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);

  if (result.type !== 'success' || !result.url) {
    return { ok: false, error: 'Spotify sign-in was cancelled.' };
  }

  const parsedUrl = new URL(result.url);
  const returnedError = parsedUrl.searchParams.get('error');
  if (returnedError) {
    return { ok: false, error: `Spotify error: ${returnedError}` };
  }
  const code = parsedUrl.searchParams.get('code');
  const returnedState = parsedUrl.searchParams.get('state');
  if (!code || returnedState !== state) {
    return { ok: false, error: 'Invalid Spotify authorization response.' };
  }

  const tokenBody = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: SPOTIFY_CLIENT_ID,
    code_verifier: verifier,
  }).toString();

  const tokenRes = await fetch(SPOTIFY_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: tokenBody,
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    return {
      ok: false,
      error: `Could not connect Spotify (${tokenRes.status})${errText ? `: ${errText.slice(0, 80)}` : ''}`,
    };
  }

  const data = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token || !data.refresh_token) {
    return { ok: false, error: 'Incomplete Spotify token response.' };
  }

  // Verify the Spotify account is allowed to use the Web API before marking as connected
  try {
    const meRes = await fetch(`${SPOTIFY_API_BASE}/me`, {
      method: 'GET',
      headers: { authorization: `Bearer ${data.access_token}` },
    });
    if (meRes.status === 403) {
      await disconnectSpotify();
      return {
        ok: false,
        error:
          'Spotify Connect is currently limited to approved test accounts. You can still control music directly from your phone or headphones.',
      };
    }
  } catch {
    // Ignore transient network errors during verification
  }

  await saveTokens({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 60) * 1000,
  });

  await fetchSpotifyNowPlaying();
  return { ok: true };
}

export async function fetchSpotifyNowPlaying(): Promise<SpotifyNowPlaying | null> {
  let token = await getValidAccessToken();
  if (!token) {
    latestNowPlaying = null;
    return null;
  }
  try {
    // Use /me/player so we also receive active device.id and volume_percent for reliable iOS controls
    let res = await fetch(`${SPOTIFY_API_BASE}/me/player`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      const refreshed = await getValidAccessToken(true);
      if (!refreshed) return latestNowPlaying;
      token = refreshed;
      res = await fetch(`${SPOTIFY_API_BASE}/me/player`, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
      });
    }
    if (res.status === 204) {
      latestNowPlaying = null;
      return null;
    }
    if (res.status === 403) {
      const errBody = await res.text().catch(() => '');
      if (errBody.toLowerCase().includes('not registered')) {
        await disconnectSpotify();
        return null;
      }
      return latestNowPlaying;
    }
    if (!res.ok) return latestNowPlaying;

    const json = (await res.json()) as {
      is_playing?: boolean;
      device?: {
        id?: string | null;
        is_restricted?: boolean;
        volume_percent?: number | null;
      } | null;
      item?: {
        name?: string;
        artists?: Array<{ name?: string }>;
        album?: { images?: Array<{ url?: string }> };
      } | null;
    };

    if (json.device?.id && !json.device.is_restricted) {
      lastDeviceId = json.device.id;
    }
    if (typeof json.device?.volume_percent === 'number') {
      lastVolumePercent = json.device.volume_percent;
    }

    const title = json.item?.name?.trim();
    if (!title) {
      latestNowPlaying = null;
      return null;
    }

    const artist = (json.item?.artists ?? [])
      .map((a) => a.name)
      .filter(Boolean)
      .join(', ');
    const images = json.item?.album?.images ?? [];
    // Pick medium/small square art if available (index 1 or last)
    const albumArtUrl =
      images[images.length - 1]?.url ?? images[0]?.url ?? null;

    latestNowPlaying = {
      title,
      artist,
      albumArtUrl,
      isPlaying: Boolean(json.is_playing),
      packageName: 'com.spotify.music',
    };
    return latestNowPlaying;
  } catch {
    return latestNowPlaying;
  }
}

export async function spotifyNextTrack(): Promise<boolean> {
  return spotifyPlayerCommand('/me/player/next', 'POST');
}

export async function spotifyPreviousTrack(): Promise<boolean> {
  return spotifyPlayerCommand('/me/player/previous', 'POST');
}

export async function spotifyPlayPause(
  currentlyPlaying: boolean
): Promise<boolean> {
  const path = currentlyPlaying ? '/me/player/pause' : '/me/player/play';
  const ok = await spotifyPlayerCommand(path, 'PUT');
  if (ok && latestNowPlaying) {
    latestNowPlaying = { ...latestNowPlaying, isPlaying: !currentlyPlaying };
    notifySpotifyListeners();
  }
  return ok;
}

export async function spotifyAdjustVolume(
  deltaPercent: number
): Promise<boolean> {
  if (lastVolumePercent === null) {
    await fetchSpotifyNowPlaying();
  }
  const current = lastVolumePercent ?? 70;
  const next = Math.max(0, Math.min(100, Math.round(current + deltaPercent)));
  const ok = await spotifyPlayerCommand(
    `/me/player/volume?volume_percent=${next}`,
    'PUT'
  );
  if (ok) {
    lastVolumePercent = next;
  }
  return ok;
}
