// ============================================================================
// AWS Cognito (Google Sign-In via PKCE) + Aurora DSQL Cloud Backup Client
// ============================================================================

const CLOUD_CONFIG = {
  cognitoDomain: 'https://gcastill-apps-auth.auth.us-east-1.amazoncognito.com',
  webClientId: '54tkro12ah8gm3pdq4rrccmma3',
  apiBaseUrl: 'https://z57i5c35f4.execute-api.us-east-1.amazonaws.com',
  appId: 'chess-stats-hub'
};

const SESSION_KEY = 'chess_stats_hub_cloud_session_v1';
const PKCE_VERIFIER_KEY = 'chess_stats_hub_pkce_verifier';
const PKCE_STATE_KEY = 'chess_stats_hub_pkce_state';

let currentSession = null;
let cloudSyncState = 'idle'; // 'idle' | 'syncing' | 'synced' | 'error'
let cloudLastError = '';
let saveTimer = null;
let statusListener = () => {};
let nativeSignInListener = () => {};

function getRedirectUri() {
  return `${window.location.origin}/`;
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomString(byteLen = 32) {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return base64UrlEncode(arr);
}

async function sha256Base64Url(input) {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(hash));
}

function parseJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    if (!part) return {};
    const padded = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    return JSON.parse(json);
  } catch {
    return {};
  }
}

function extractUser(idToken) {
  const claims = parseJwtPayload(idToken);
  return {
    userId: typeof claims.sub === 'string' ? claims.sub : '',
    email: typeof claims.email === 'string' ? claims.email : null,
    displayName: typeof claims.name === 'string' ? claims.name : null
  };
}

function loadSessionFromStorage() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.idToken || !parsed?.user?.userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function persistSession(session) {
  currentSession = session;
  try {
    if (session) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function setCloudStatus(status, errMsg = '') {
  cloudSyncState = status;
  cloudLastError = errMsg;
  statusListener({
    session: currentSession,
    status: cloudSyncState,
    error: cloudLastError
  });
}

export function onCloudStatusChange(fn) {
  statusListener = typeof fn === 'function' ? fn : () => {};
}

export function onNativeSignIn(fn) {
  nativeSignInListener = typeof fn === 'function' ? fn : () => {};
}

if (typeof window !== 'undefined') {
  window.__chessHubReceiveNativeSession = (session, errMsg = '') => {
    if (errMsg) {
      setCloudStatus('error', errMsg);
      nativeSignInListener({ session: null, error: errMsg });
      return;
    }
    if (!session || !session.idToken || !session.user?.userId) return;
    persistSession(session);
    setCloudStatus('synced');
    nativeSignInListener({ session, error: null });
  };
}

export function getCloudSession() {
  return currentSession;
}

export function getCloudStatus() {
  return {
    session: currentSession,
    status: cloudSyncState,
    error: cloudLastError
  };
}

export async function startGoogleSignIn() {
  // Inside our native Expo Android/iOS app, delegate OAuth to Chrome Custom Tabs / ASWebAuthenticationSession
  if (typeof window !== 'undefined' && window.ReactNativeWebView) {
    setCloudStatus('syncing');
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'GOOGLE_SIGN_IN' }));
    return;
  }

  const verifier = generateRandomString(48);
  const challenge = await sha256Base64Url(verifier);
  const oauthState = generateRandomString(24);

  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(PKCE_STATE_KEY, oauthState);

  const params = new URLSearchParams({
    client_id: CLOUD_CONFIG.webClientId,
    response_type: 'code',
    scope: 'openid email profile',
    redirect_uri: getRedirectUri(),
    identity_provider: 'Google',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: oauthState
  });

  window.location.assign(
    `${CLOUD_CONFIG.cognitoDomain}/oauth2/authorize?${params.toString()}`
  );
}

async function exchangeAuthCode(code) {
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);

  if (!verifier) {
    throw new Error('Missing PKCE verifier — please try signing in again.');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLOUD_CONFIG.webClientId,
    code,
    redirect_uri: getRedirectUri(),
    code_verifier: verifier
  });

  const res = await fetch(`${CLOUD_CONFIG.cognitoDomain}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Sign-in token exchange failed (${res.status}) ${txt}`);
  }

  const data = await res.json();
  if (!data.id_token || !data.access_token) {
    throw new Error('Cognito did not return an ID token.');
  }

  const session = {
    accessToken: data.access_token,
    idToken: data.id_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    user: extractUser(data.id_token)
  };

  persistSession(session);
  return session;
}

async function getValidIdToken() {
  if (!currentSession) {
    currentSession = loadSessionFromStorage();
  }
  if (!currentSession) return null;

  const twoMinutes = 2 * 60 * 1000;
  if (Date.now() + twoMinutes < currentSession.expiresAt) {
    return currentSession.idToken;
  }

  if (!currentSession.refreshToken) {
    persistSession(null);
    return null;
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: currentSession.clientId || CLOUD_CONFIG.webClientId,
      refresh_token: currentSession.refreshToken
    });

    const res = await fetch(`${CLOUD_CONFIG.cognitoDomain}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    if (!res.ok) {
      persistSession(null);
      return null;
    }
    const data = await res.json();
    if (!data.id_token || !data.access_token) {
      persistSession(null);
      return null;
    }

    const updated = {
      accessToken: data.access_token,
      idToken: data.id_token,
      refreshToken: data.refresh_token || currentSession.refreshToken,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      clientId: currentSession.clientId || CLOUD_CONFIG.webClientId,
      user: extractUser(data.id_token)
    };
    persistSession(updated);
    return updated.idToken;
  } catch {
    return null;
  }
}

async function authedApiFetch(path, init = {}) {
  const token = await getValidIdToken();
  if (!token) {
    throw new Error('Session expired — please sign in again.');
  }
  const res = await fetch(`${CLOUD_CONFIG.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...(init.headers || {})
    }
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Cloud API error (${res.status})${txt ? `: ${txt.slice(0, 120)}` : ''}`);
  }
  return res.json();
}

export async function fetchCloudBackup() {
  setCloudStatus('syncing');
  try {
    const res = await authedApiFetch(`/backups/${encodeURIComponent(CLOUD_CONFIG.appId)}`, {
      method: 'GET'
    });
    setCloudStatus('synced');
    return res.backup || null;
  } catch (err) {
    setCloudStatus('error', err?.message || 'Cloud sync unavailable');
    throw err;
  }
}

export async function uploadCloudBackup(payload) {
  if (!currentSession) return null;
  setCloudStatus('syncing');
  try {
    const res = await authedApiFetch(`/backups/${encodeURIComponent(CLOUD_CONFIG.appId)}`, {
      method: 'PUT',
      body: JSON.stringify({ schemaVersion: 1, payload })
    });
    setCloudStatus('synced');
    return res;
  } catch (err) {
    setCloudStatus('error', err?.message || 'Failed to save to cloud');
    return null;
  }
}

export function scheduleCloudSave(payload) {
  if (!currentSession) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    uploadCloudBackup(payload);
  }, 600);
}

export async function fetchSavedWeeklyAiCoach() {
  return authedApiFetch('/ai/chess-weekly', {
    method: 'GET'
  });
}

export async function requestWeeklyAiCoach(payload) {
  return authedApiFetch('/ai/chess-weekly', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function fetchSavedGameAiCoach(gameId) {
  if (!gameId) return null;
  return authedApiFetch(`/ai/chess-game?gameId=${encodeURIComponent(gameId)}`, {
    method: 'GET'
  });
}

export async function requestGameAiCoach(payload) {
  return authedApiFetch('/ai/chess-game', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function fetchSavedGameAnalysis(gameId) {
  if (!gameId) return null;
  return authedApiFetch(`/chess/analyze?gameId=${encodeURIComponent(gameId)}`, {
    method: 'GET'
  });
}

export async function requestBackendGameAnalysis(payload) {
  return authedApiFetch('/chess/analyze', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function fetchSavedDailyAiCoach(dateIso) {
  if (!dateIso) return null;
  return authedApiFetch(`/ai/chess-daily?date=${encodeURIComponent(dateIso)}`, {
    method: 'GET'
  });
}

export async function requestDailyAiCoach(payload) {
  return authedApiFetch('/ai/chess-daily', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function fetchSavedRivalAiCoach(opponent) {
  if (!opponent) return null;
  return authedApiFetch(`/ai/chess-rival?opponent=${encodeURIComponent(opponent)}`, {
    method: 'GET'
  });
}

export async function requestRivalAiCoach(payload) {
  return authedApiFetch('/ai/chess-rival', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function signOutCloud() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const session = currentSession || loadSessionFromStorage();
  if (session?.refreshToken) {
    const body = new URLSearchParams({
      token: session.refreshToken,
      client_id: session.clientId || CLOUD_CONFIG.webClientId
    });
    fetch(`${CLOUD_CONFIG.cognitoDomain}/oauth2/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    }).catch(() => {});
  }
  persistSession(null);
  setCloudStatus('idle');
  if (typeof window !== 'undefined' && window.ReactNativeWebView) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'GOOGLE_SIGN_OUT' }));
  }
}

/**
 * Handles Cognito PKCE callback (?code=...) on page load or restores saved session.
 * Returns { session, justSignedIn, authError }.
 */
export async function initCloudAuth() {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const errParam = url.searchParams.get('error');
  const errDesc = url.searchParams.get('error_description');
  const returnedState = url.searchParams.get('state');

  if (code || errParam) {
    // Clean OAuth parameters from address bar
    url.searchParams.delete('code');
    url.searchParams.delete('state');
    url.searchParams.delete('error');
    url.searchParams.delete('error_description');
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
  }

  if (errParam) {
    setCloudStatus('error', errDesc || errParam);
    return { session: null, justSignedIn: false, authError: errDesc || errParam };
  }

  if (code) {
    const expectedState = sessionStorage.getItem(PKCE_STATE_KEY);
    if (expectedState && returnedState && expectedState !== returnedState) {
      setCloudStatus('error', 'OAuth state mismatch — please try again.');
      return { session: null, justSignedIn: false, authError: 'OAuth state mismatch' };
    }
    try {
      setCloudStatus('syncing');
      const session = await exchangeAuthCode(code);
      setCloudStatus('synced');
      return { session, justSignedIn: true, authError: null };
    } catch (err) {
      setCloudStatus('error', err?.message || 'Google sign-in failed');
      return { session: null, justSignedIn: false, authError: err?.message || 'Google sign-in failed' };
    }
  }

  const saved = loadSessionFromStorage();
  if (saved) {
    currentSession = saved;
    const token = await getValidIdToken();
    if (token) {
      setCloudStatus('synced');
      return { session: currentSession, justSignedIn: false, authError: null };
    }
  }

  setCloudStatus('idle');
  return { session: null, justSignedIn: false, authError: null };
}
