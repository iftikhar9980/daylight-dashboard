const APP_ORIGIN = 'https://iftikhar9980.github.io';
const APP_URL = 'https://iftikhar9980.github.io/daylight-dashboard/';
const CALENDAR_SCOPE = 'openid email https://www.googleapis.com/auth/calendar.events.owned.readonly';
const SESSION_LIFETIME_SECONDS = 365 * 24 * 60 * 60;
const SESSION_RENEW_WINDOW_SECONDS = 30 * 24 * 60 * 60;

function corsHeaders(request) {
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'Vary': 'Origin'
  });
  if (request.headers.get('Origin') === APP_ORIGIN) headers.set('Access-Control-Allow-Origin', APP_ORIGIN);
  return headers;
}

function json(request, value, status = 200) {
  const headers = corsHeaders(request);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(value), { status, headers });
}

function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function decodeBase64Url(value) {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function encryptionKey(env) {
  const bytes = decodeBase64Url(env.TOKEN_ENCRYPTION_KEY);
  if (bytes.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptToken(env, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(env), new TextEncoder().encode(token));
  return { iv: base64Url(iv), ciphertext: base64Url(new Uint8Array(encrypted)) };
}

async function decryptToken(env, row) {
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decodeBase64Url(row.iv) },
    await encryptionKey(env),
    decodeBase64Url(row.ciphertext)
  );
  return new TextDecoder().decode(decrypted);
}

async function storeRefreshToken(env, token) {
  const encrypted = await encryptToken(env, token);
  await env.DB.prepare(`INSERT INTO google_credentials (id, ciphertext, iv, updated_at)
    VALUES (1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET ciphertext=excluded.ciphertext, iv=excluded.iv, updated_at=excluded.updated_at`)
    .bind(encrypted.ciphertext, encrypted.iv, Date.now()).run();
}

async function storeSession(env) {
  const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  const now = Math.floor(Date.now() / 1000);
  const expires = now + SESSION_LIFETIME_SECONDS;
  await env.DB.prepare('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)')
    .bind(tokenHash, now, expires).run();
  return token;
}

async function authorizeSession(request, env) {
  const origin = request.headers.get('Origin');
  if (origin !== APP_ORIGIN) return { error: json(request, { error: 'This dashboard origin is not allowed.' }, 403) };
  const match = /^Bearer\s+([A-Za-z0-9_-]+)$/.exec(request.headers.get('Authorization') || '');
  if (!match) return { error: json(request, { error: 'Calendar session is missing.' }, 401) };
  const tokenHash = await sha256Hex(match[1]);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(tokenHash, now).first();
  if (!row) return { error: json(request, { error: 'Calendar session expired. Connect Google Calendar again.' }, 401) };
  if (row.expires_at - now < SESSION_RENEW_WINDOW_SECONDS) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(now + SESSION_LIFETIME_SECONDS, tokenHash).run();
  }
  return { tokenHash };
}

function clearStateCookie() {
  return 'oauth_state=; Path=/oauth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

function html(message, status = 400) {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Daylight Calendar</title><main style="font:16px system-ui;max-width:38rem;margin:12vh auto;padding:1.5rem"><h1>Calendar connection</h1><p>${message}</p><p><a href="${APP_URL}">Return to Daylight</a></p></main>`, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
  });
}

async function beginGoogleAuth(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI || !env.ALLOWED_GOOGLE_EMAIL || !env.TOKEN_ENCRYPTION_KEY || !env.DB) return html('The Worker still needs its Google OAuth settings, encryption key, and D1 database binding.', 503);
  const workerOrigin = new URL(request.url).origin;
  const redirect = new URL(env.GOOGLE_REDIRECT_URI);
  if (redirect.origin !== workerOrigin || redirect.pathname !== '/oauth/callback') return html('The configured OAuth callback must use this Worker and end in /oauth/callback.', 500);
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorize.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: CALENDAR_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorize.toString(),
      'Set-Cookie': `oauth_state=${state}; Path=/oauth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer'
    }
  });
}

async function finishGoogleAuth(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state') || '';
  const cookie = request.headers.get('Cookie') || '';
  const cookieState = /(?:^|;\s*)oauth_state=([A-Za-z0-9_-]+)/.exec(cookie)?.[1] || '';
  if (!state || !cookieState || state !== cookieState) return html('The sign-in check expired or did not match. Return to Daylight and try again.');
  if (url.searchParams.has('error')) return html('Google did not approve the calendar connection. Return to Daylight and try again.');
  const code = url.searchParams.get('code');
  if (!code) return html('Google did not return an authorization code.');
  const body = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    grant_type: 'authorization_code'
  });
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body
  });
  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.access_token) return html('Google could not complete authorization. Check the OAuth client and callback URI in Cloudflare and Google Cloud.');
  const identityResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  const identity = await identityResponse.json();
  if (!identityResponse.ok || identity.email_verified !== true || String(identity.email || '').toLowerCase() !== env.ALLOWED_GOOGLE_EMAIL.trim().toLowerCase()) {
    return html('This backend is restricted to its configured Google account. Return to Daylight and confirm the allowed account in Cloudflare. ', 403);
  }
  const oldRow = await env.DB.prepare('SELECT ciphertext, iv FROM google_credentials WHERE id = 1').first();
  const refreshToken = tokens.refresh_token || (oldRow ? await decryptToken(env, oldRow) : '');
  if (!refreshToken) return html('Google did not provide a refresh token. Remove Daylight from your Google Account permissions, then connect again.');
  await storeRefreshToken(env, refreshToken);
  const session = await storeSession(env);
  const response = new Response(null, {
    status: 302,
    headers: {
      Location: `${APP_URL}#calendar_session=${encodeURIComponent(session)}`,
      'Set-Cookie': clearStateCookie(),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer'
    }
  });
  return response;
}

async function refreshGoogleAccessToken(env) {
  const row = await env.DB.prepare('SELECT ciphertext, iv FROM google_credentials WHERE id = 1').first();
  if (!row) throw new Error('Google Calendar has not been connected yet.');
  const refreshToken = await decryptToken(env, row);
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    })
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.access_token) throw new Error('Google authorization expired or was revoked. Connect Google Calendar again.');
  if (tokens.refresh_token) await storeRefreshToken(env, tokens.refresh_token);
  return tokens.access_token;
}

async function getEvents(request, env) {
  const auth = await authorizeSession(request, env);
  if (auth.error) return auth.error;
  const accessToken = await refreshGoogleAccessToken(env);
  const incoming = new URL(request.url);
  const params = new URLSearchParams();
  for (const name of ['timeMin', 'timeMax', 'singleEvents', 'orderBy', 'maxResults', 'pageToken']) {
    const value = incoming.searchParams.get(name);
    if (value) params.set(name, value);
  }
  const googleResponse = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const payload = await googleResponse.json();
  return json(request, googleResponse.ok ? payload : { error: 'Google Calendar could not load events.' }, googleResponse.status);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health' && request.method === 'GET') return json(request, { ok: true, service: 'daylight-calendar' });
    if (url.pathname === '/auth/start' && request.method === 'GET') return beginGoogleAuth(request, env);
    if (url.pathname === '/oauth/callback' && request.method === 'GET') return finishGoogleAuth(request, env);
    if (request.method === 'OPTIONS') {
      if (request.headers.get('Origin') !== APP_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (url.pathname === '/api/events' && request.method === 'GET') {
      if (request.headers.get('Origin') !== APP_ORIGIN) return json(request, { error: 'This dashboard origin is not allowed.' }, 403);
      try { return await getEvents(request, env); }
      catch (error) { const message = error.message || 'Calendar request failed.';const status=/authorization expired|not been connected/i.test(message)?401:502;return json(request, { error: message }, status); }
    }
    if (url.pathname === '/auth/logout' && request.method === 'POST') {
      if (request.headers.get('Origin') !== APP_ORIGIN) return json(request, { error: 'This dashboard origin is not allowed.' }, 403);
      const auth = await authorizeSession(request, env);
      if (auth.error) return auth.error;
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(auth.tokenHash).run();
      return json(request, { ok: true });
    }
    return json(request, { error: 'Not found.' }, 404);
  }
};

