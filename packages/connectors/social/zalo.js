'use strict';

const crypto = require('node:crypto');

// Official Zalo Official Account (OA) v2/v3 & Bot API read-only contract.
// Uses documented official REST endpoints only; never personal cookies, QR scraping,
// or unofficial reverse-engineered transports (e.g. zca-js).
// No local official Zalo SDK is installed in this repository; live connectivity remains
// BLOCKED_EXTERNAL until an approved Zalo Developer App, OA admin consent, granted OA/Bot
// scopes, server-side vault credentials, and live verification are provided by the owner.

const ZALO_OAUTH_AUTHORIZE_ORIGIN = 'https://oauth.zaloapp.com';
const ZALO_OAUTH_TOKEN_ORIGIN = 'https://oauth.zaloapp.com';
const ZALO_OPENAPI_ORIGIN = 'https://openapi.zalo.me';
const ZALO_BOT_API_ORIGIN = 'https://bot-api.zapps.me';

const ZALO_OAUTH_AUTHORIZE_PATH = '/v4/oa/permission';
const ZALO_OAUTH_TOKEN_PATH = '/v4/oa/access_token';
const ZALO_OA_PROFILE_PATH = '/v2.0/oa/getoa';
const ZALO_OA_FOLLOWERS_PATH = '/v3.0/oa/user/getlist';
const ZALO_OA_USER_DETAIL_PATH = '/v3.0/oa/user/detail';
const ZALO_OA_QUOTA_PATH = '/v2.0/oa/quota/message';
const ZALO_BOT_GET_ME_PATH = '/getMe';

const ZALO_MODES = new Set(['oa_official', 'bot_official']);
const CONNECTION_STATUSES = new Set(['pending', 'active', 'revoked']);
const SAFE_CREDENTIAL_REF_RE = /^(vault|env|secret):[A-Za-z0-9][A-Za-z0-9_./:-]{1,127}$/;
const OA_ID_RE = /^\d{4,32}$/;
const APP_ID_RE = /^\d{4,32}$/;
const USER_ID_RE = /^\d{4,32}$/;
const STATE_RE = /^[A-Za-z0-9._~-]{16,256}$/;
const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const SECRET_TOKEN_HEADER_RE = /^[A-Za-z0-9_-]{8,256}$/;
const EVENT_NAME_RE = /^[a-z0-9_.-]{1,64}$/;
const HEX_SHA256_RE = /^(?:mac=)?([0-9a-fA-F]{64})$/;

const MAX_WEBHOOK_BYTES = 262_144;
const DEFAULT_REPLAY_WINDOW_SECONDS = 300;
const MAX_FOLLOWER_COUNT = 50;
const MAX_FOLLOWER_OFFSET = 500;
const DEFAULT_TIMEOUT_MS = 15_000;

// Official Zalo OA API error codes mapped to MarCom error categories without leaking upstream details.
// -216: invalid/expired access token, -217: invalid refresh token, -221/-222/-223: permission/app/OA scope denied,
// -213: app not authorized for OA, -209/-230: quota/rate limit.
const ZALO_AUTH_ERROR_CODES = new Set([-213, -216, -217, -219, -221, -222, -223, -224, -226, 401, 403]);
const ZALO_RATE_LIMIT_ERROR_CODES = new Set([-209, -230, -231, -320, 429]);

const ALLOWED_OA_WEBHOOK_EVENTS = new Set([
  'follow',
  'unfollow',
  'user_send_text',
  'user_send_image',
  'user_send_link',
  'user_send_audio',
  'user_send_video',
  'user_send_sticker',
  'user_send_location',
  'user_send_file',
  'user_received_message',
  'user_seen_message',
  'oa_send_text',
  'user_submit_info',
]);

const ALLOWED_BOT_WEBHOOK_EVENTS = new Set([
  'message.text.received',
  'message.image.received',
  'message.sticker.received',
  'message.unsupported.received',
]);

const OFFICIAL_ZALO_CAPABILITY_CONTRACT = Object.freeze({
  provider: 'zalo',
  apiSurface: 'official_oa_and_bot_rest_readonly',
  localOfficialSdkInstalled: false,
  unofficialTransportsForbidden: Object.freeze(['zca-js', 'openzca', 'personal-cookie-session', 'qr-browser-scrape']),
  readOnlyOperations: Object.freeze([
    'readiness',
    'oauth_authorize_url',
    'oauth_code_exchange',
    'oauth_token_refresh',
    'discover_oa_profile',
    'list_followers',
    'read_follower_profile',
    'discover_bot_profile',
    'verify_oa_webhook',
    'verify_bot_webhook',
  ]),
  writeOperationsEnabled: false,
  canonicalOrigins: Object.freeze({
    oauthAuthorize: ZALO_OAUTH_AUTHORIZE_ORIGIN,
    oauthToken: ZALO_OAUTH_TOKEN_ORIGIN,
    openApi: ZALO_OPENAPI_ORIGIN,
    botApi: ZALO_BOT_API_ORIGIN,
  }),
  liveStatus: 'BLOCKED_EXTERNAL',
  externalBlockers: Object.freeze([
    'no_local_official_zalo_sdk_installed',
    'owner_zalo_developer_app_and_oa_admin_authorization_required',
    'server_side_vault_credentials_and_live_verification_required',
  ]),
});

function requireText(value, field, max = 128) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new TypeError('Invalid Zalo ' + field);
  }
  const trimmed = value.trim();
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new TypeError('Invalid Zalo ' + field);
  }
  return trimmed;
}

function optionalText(value, max = 256) {
  if (value == null || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
}

function validateId(value, pattern, field) {
  const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof raw !== 'string' || !pattern.test(raw.trim())) {
    throw new TypeError('Invalid Zalo ' + field);
  }
  return raw.trim();
}

function validateCredentialRef(value, field = 'credentialRef') {
  if (typeof value !== 'string' || !SAFE_CREDENTIAL_REF_RE.test(value.trim())) {
    throw new TypeError('Invalid Zalo ' + field + ' (must be a server-side vault/env/secret pointer)');
  }
  return value.trim();
}

function validateOriginUrl(value, field, allowLoopback = true) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid Zalo ' + field);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid Zalo ' + field);
  }
  const loopback = allowLoopback && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('Zalo ' + field + ' requires HTTPS' + (allowLoopback ? ' or loopback fixture HTTP' : ''));
  }
  if (url.username || url.password) {
    throw new TypeError('Zalo ' + field + ' must not contain embedded credentials');
  }
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new TypeError('Zalo ' + field + ' must be an origin without path, query, or hash');
  }
  return url.origin;
}

function validateRedirectUri(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid Zalo redirect URI');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid Zalo redirect URI');
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('Zalo redirect URI requires HTTPS or loopback fixture HTTP');
  }
  if (url.username || url.password || url.hash) {
    throw new TypeError('Zalo redirect URI must not contain embedded credentials or fragment');
  }
  return url.toString();
}

function validateTimeout(timeoutMs) {
  const timeout = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeout) || timeout < 100 || timeout > 30_000) {
    throw new TypeError('Invalid Zalo timeout');
  }
  return timeout;
}

function parseInstant(value, field) {
  if (value == null) return null;
  if (value instanceof Date) {
    if (!Number.isFinite(value.valueOf())) throw new TypeError('Invalid Zalo ' + field);
    return value.valueOf();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new TypeError('Invalid Zalo ' + field);
}

function nowMs(clock) {
  const value = typeof clock === 'function' ? clock() : Date.now();
  const ms = value instanceof Date ? value.valueOf() : value;
  if (!Number.isFinite(ms)) throw new TypeError('Invalid Zalo clock');
  return ms;
}

function isLoopbackOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  } catch {
    return false;
  }
}

function assertNoUnofficialTransportConfig(input) {
  if (!input || typeof input !== 'object') return;
  const forbiddenKeys = ['cookie', 'cookies', 'imei', 'userAgent', 'zcaSession', 'qrSession', 'personalCookie'];
  for (const key of forbiddenKeys) {
    if (input[key] !== undefined && input[key] !== null) {
      throw new TypeError('Unofficial Zalo personal cookie/session fields are prohibited');
    }
  }
  if (typeof input.transport === 'string' && /zca|cookie|qr|personal/i.test(input.transport)) {
    throw new TypeError('Unofficial Zalo personal transport is prohibited');
  }
}

function assertNoInlineSecretsInConnection(connection) {
  if (!connection || typeof connection !== 'object') return;
  const secretKeys = ['accessToken', 'refreshToken', 'appSecret', 'oaSecretKey', 'botToken', 'webhookSecretToken'];
  for (const key of secretKeys) {
    if (connection[key] !== undefined && connection[key] !== null) {
      throw new TypeError('Zalo connection metadata must use credentialRef instead of inline secret ' + key);
    }
  }
}

function computePkceChallenge(codeVerifier) {
  if (typeof codeVerifier !== 'string' || !PKCE_VERIFIER_RE.test(codeVerifier)) {
    throw new TypeError('Invalid Zalo PKCE code_verifier (43-128 RFC 7636 characters required)');
  }
  return crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
}

function classifyZaloError(err, message = 'Zalo read failed') {
  const error = new Error(message);
  const httpStatus = Number.isSafeInteger(err?.httpStatus)
    ? err.httpStatus
    : Number.isSafeInteger(err?.status)
      ? err.status
      : null;
  const apiCode = Number.isSafeInteger(err?.apiCode) ? err.apiCode : null;

  if (httpStatus === 429 || (apiCode !== null && ZALO_RATE_LIMIT_ERROR_CODES.has(apiCode))) {
    error.category = 'rate_limit';
  }
  if (httpStatus === 401 || httpStatus === 403 || (apiCode !== null && ZALO_AUTH_ERROR_CODES.has(apiCode))) {
    error.code = '42501';
  }
  return error;
}

function validateScope(input) {
  assertNoUnofficialTransportConfig(input);
  assertNoInlineSecretsInConnection(input);
  const tenantId = requireText(input?.tenantId, 'tenantId', 128);
  const connectionId = requireText(input?.connectionId, 'connectionId', 128);
  const mode = input?.mode ?? 'oa_official';
  if (!ZALO_MODES.has(mode)) throw new TypeError('Invalid Zalo mode');

  if (mode === 'oa_official') {
    const appId = validateId(input?.appId, APP_ID_RE, 'appId');
    const oaId = validateId(input?.oaId, OA_ID_RE, 'oaId');
    const credentialRef = validateCredentialRef(input?.credentialRef, 'credentialRef');
    return Object.freeze({
      tenantId,
      connectionId,
      provider: 'zalo',
      sourceName: 'zalo_oa',
      mode,
      appId,
      oaId,
      credentialRef,
    });
  }

  const botId = requireText(input?.botId, 'botId', 64);
  const credentialRef = validateCredentialRef(input?.credentialRef, 'credentialRef');
  return Object.freeze({
    tenantId,
    connectionId,
    provider: 'zalo',
    sourceName: 'zalo_bot',
    mode,
    botId,
    credentialRef,
  });
}

function evaluateZaloReadiness(connection, config = {}, options = {}) {
  assertNoUnofficialTransportConfig(connection);
  assertNoUnofficialTransportConfig(config);
  assertNoInlineSecretsInConnection(connection);
  assertNoInlineSecretsInConnection(config);

  const mode = connection?.mode ?? 'oa_official';
  if (!ZALO_MODES.has(mode)) {
    return Object.freeze({
      provider: 'zalo',
      mode: String(mode),
      ready: false,
      state: 'INVALID_CONFIG',
      code: 'INVALID_CONFIG',
      provenance: 'unconfigured',
      localOfficialSdkInstalled: false,
      missing: Object.freeze(['mode']),
      blockers: Object.freeze(['unsupported_zalo_mode']),
      credentialRef: null,
      oaId: null,
      botId: null,
      expiresAt: null,
      revokedAt: null,
    });
  }

  const missing = [];
  const blockers = [];

  if (!optionalText(connection?.tenantId, 128)) missing.push('tenantId');
  if (!optionalText(connection?.connectionId, 128)) missing.push('connectionId');

  let credentialRef = null;
  if (typeof connection?.credentialRef === 'string' && SAFE_CREDENTIAL_REF_RE.test(connection.credentialRef.trim())) {
    credentialRef = connection.credentialRef.trim();
  } else {
    missing.push('credentialRef');
  }

  let oaId = null;
  let botId = null;
  if (mode === 'oa_official') {
    if (connection?.appId == null || !APP_ID_RE.test(String(connection.appId).trim())) {
      missing.push('appId');
    }
    if (connection?.oaId != null) {
      if (OA_ID_RE.test(String(connection.oaId).trim())) oaId = String(connection.oaId).trim();
      else missing.push('oaId');
    }
    if (!optionalText(config?.redirectUri, 512)) {
      missing.push('config.redirectUri');
    } else {
      try {
        validateRedirectUri(config.redirectUri);
      } catch {
        missing.push('config.redirectUri');
      }
    }
    if (config?.hasAppSecret !== true) missing.push('vault.appSecret');
    if (config?.hasAccessToken !== true) missing.push('vault.accessToken');
    if (config?.hasWebhookSecret !== true && config?.webhookEnabled === true) {
      missing.push('vault.webhookSecret');
    }
  } else {
    if (optionalText(connection?.botId, 64)) botId = optionalText(connection.botId, 64);
    else missing.push('botId');
    if (config?.hasBotToken !== true) missing.push('vault.botToken');
    if (config?.hasWebhookSecretToken !== true && config?.webhookEnabled === true) {
      missing.push('vault.webhookSecretToken');
    }
  }

  const statusValue = connection?.status ?? 'active';
  if (!CONNECTION_STATUSES.has(statusValue)) {
    return Object.freeze({
      provider: 'zalo',
      mode,
      ready: false,
      state: 'INVALID_STATUS',
      code: 'INVALID_STATUS',
      provenance: 'unconfigured',
      localOfficialSdkInstalled: false,
      missing: Object.freeze(missing),
      blockers: Object.freeze(['invalid_connection_status']),
      credentialRef,
      oaId,
      botId,
      expiresAt: null,
      revokedAt: null,
    });
  }

  const now = nowMs(options.now);
  let revokedAt = null;
  let expiresAt = null;
  try {
    revokedAt = parseInstant(connection?.revokedAt, 'revokedAt');
    expiresAt = parseInstant(connection?.expiresAt, 'expiresAt');
  } catch {
    missing.push('lifecycleTimestamp');
  }

  const provenance = connection?.provenance === 'fixture' ? 'fixture' : 'live';
  const liveVerified = connection?.liveVerified === true;
  const fixtureEndpointConfigured = typeof config?.fixtureOrigin === 'string' && isLoopbackOrigin(config.fixtureOrigin);

  let state = 'BLOCKED_EXTERNAL';
  let code = 'BLOCKED_EXTERNAL';

  if (statusValue === 'revoked' || revokedAt !== null) {
    state = 'REVOKED';
    code = 'REVOKED';
    blockers.push('connection_revoked');
  } else if (expiresAt !== null && expiresAt <= now) {
    state = 'EXPIRED';
    code = 'EXPIRED';
    blockers.push('credential_expired');
  } else if (missing.length > 0) {
    state = 'NOT_CONFIGURED';
    code = 'NOT_CONFIGURED';
    blockers.push('missing_server_side_configuration');
  } else if (statusValue === 'pending') {
    state = 'PENDING_ACTIVATION';
    code = 'PENDING_ACTIVATION';
    blockers.push('connection_pending_activation');
  } else if (mode === 'oa_official' && oaId === null) {
    state = 'OA_SELECTION_REQUIRED';
    code = 'OA_SELECTION_REQUIRED';
    blockers.push('oa_selection_required');
  } else if (provenance === 'fixture' && fixtureEndpointConfigured) {
    state = 'READY_FIXTURE';
    code = 'OK';
  } else {
    // Live connectivity is fail-closed BLOCKED_EXTERNAL unless owner-authorized live verification
    // has been completed and no official local SDK runtime gap remains.
    state = 'BLOCKED_EXTERNAL';
    code = 'BLOCKED_EXTERNAL';
    blockers.push('no_local_official_zalo_sdk_installed');
    if (!liveVerified) {
      blockers.push('live_official_zalo_authorization_unverified');
    }
    if (provenance === 'live') {
      blockers.push('owner_zalo_app_and_oa_admin_grant_required');
    }
  }

  return Object.freeze({
    provider: 'zalo',
    mode,
    ready: state === 'READY_FIXTURE',
    state,
    code,
    provenance,
    localOfficialSdkInstalled: false,
    missing: Object.freeze(missing),
    blockers: Object.freeze(blockers),
    credentialRef,
    oaId,
    botId,
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    revokedAt: revokedAt === null ? null : new Date(revokedAt).toISOString(),
  });
}

function createZaloOAuthAuthorizationUrl(config, options = {}) {
  assertNoUnofficialTransportConfig(config);
  assertNoUnofficialTransportConfig(options);

  const appId = validateId(config?.appId, APP_ID_RE, 'appId');
  const redirectUri = validateRedirectUri(config?.redirectUri);
  const codeVerifier = options.codeVerifier ?? config?.codeVerifier;
  const codeChallenge = computePkceChallenge(codeVerifier);
  const state = options.state === undefined ? undefined : requireText(options.state, 'state', 256);
  if (state !== undefined && !STATE_RE.test(state)) {
    throw new TypeError('Invalid Zalo OAuth state');
  }

  const origin = validateOriginUrl(options.oauthOrigin ?? config?.oauthOrigin, 'oauthOrigin') ?? ZALO_OAUTH_AUTHORIZE_ORIGIN;
  assertAllowedHost(origin, ZALO_OAUTH_AUTHORIZE_ORIGIN, options.allowLoopbackFixture !== false);
  const url = new URL(ZALO_OAUTH_AUTHORIZE_PATH, origin);
  url.searchParams.set('app_id', appId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('code_challenge', codeChallenge);
  if (state !== undefined) url.searchParams.set('state', state);

  return Object.freeze({
    url: url.toString(),
    codeChallenge,
    codeChallengeMethod: 'S256',
    state: state ?? null,
  });
}

async function safeJsonFetch(fetchImpl, url, options, timeoutMs, message) {
  let response;
  try {
    response = await fetchImpl(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw classifyZaloError(err, message);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const err = new Error(message);
    err.httpStatus = response.status;
    if (Number.isSafeInteger(body?.error)) err.apiCode = body.error;
    throw classifyZaloError(err, message);
  }

  if (!body || typeof body !== 'object') {
    throw new Error(message);
  }

  return body;
}

function assertAllowedHost(origin, canonicalOrigin, allowLoopbackFixture) {
  if (origin === canonicalOrigin) return;
  if (allowLoopbackFixture && isLoopbackOrigin(origin)) return;
  throw new TypeError('Zalo endpoint origin is outside official allowlist');
}

function validateTokenPayload(body, mode) {
  if (body.error !== undefined && body.error !== 0) {
    const err = new Error('Zalo OAuth token request failed');
    if (Number.isSafeInteger(body.error)) err.apiCode = body.error;
    throw classifyZaloError(err, 'Zalo OAuth token request failed');
  }
  const accessToken = requireText(body.access_token, 'access_token', 4096);
  const refreshToken = requireText(body.refresh_token, 'refresh_token', 4096);
  const expiresInRaw = typeof body.expires_in === 'string' ? Number(body.expires_in) : body.expires_in;
  if (!Number.isSafeInteger(expiresInRaw) || expiresInRaw < 1 || expiresInRaw > 365 * 86_400) {
    throw new TypeError('Invalid Zalo token expires_in');
  }
  return Object.freeze({
    accessToken,
    refreshToken,
    expiresIn: expiresInRaw,
    grantType: mode,
  });
}

async function exchangeZaloOaCode(config, credentials, code, codeVerifier, options = {}) {
  assertNoUnofficialTransportConfig(config);
  assertNoUnofficialTransportConfig(credentials);

  const appId = validateId(config?.appId, APP_ID_RE, 'appId');
  const credentialRef = validateCredentialRef(config?.credentialRef, 'credentialRef');
  const secretKey = requireText(credentials?.appSecret, 'appSecret', 512);
  const authCode = requireText(code, 'authorization code', 4096);
  if (typeof codeVerifier !== 'string' || !PKCE_VERIFIER_RE.test(codeVerifier)) {
    throw new TypeError('Invalid Zalo PKCE code_verifier');
  }

  const origin = validateOriginUrl(options.oauthOrigin ?? config?.oauthOrigin, 'oauthOrigin') ?? ZALO_OAUTH_TOKEN_ORIGIN;
  assertAllowedHost(origin, ZALO_OAUTH_TOKEN_ORIGIN, options.allowLoopbackFixture !== false);
  if (origin === ZALO_OAUTH_TOKEN_ORIGIN && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live official Zalo OAuth calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }
  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;

  const form = new URLSearchParams({
    code: authCode,
    app_id: appId,
    grant_type: 'authorization_code',
    code_verifier: codeVerifier,
  });

  const body = await safeJsonFetch(
    fetchImpl,
    origin + ZALO_OAUTH_TOKEN_PATH,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        secret_key: secretKey,
      },
      body: form.toString(),
    },
    timeoutMs,
    'Zalo OAuth token exchange failed',
  );

  const token = validateTokenPayload(body, 'authorization_code');
  return Object.freeze({ ...token, appId, credentialRef });
}

async function refreshZaloOaToken(config, credentials, options = {}) {
  assertNoUnofficialTransportConfig(config);
  assertNoUnofficialTransportConfig(credentials);

  const appId = validateId(config?.appId, APP_ID_RE, 'appId');
  const credentialRef = validateCredentialRef(config?.credentialRef, 'credentialRef');
  const secretKey = requireText(credentials?.appSecret, 'appSecret', 512);
  const refreshToken = requireText(credentials?.refreshToken, 'refreshToken', 4096);

  const origin = validateOriginUrl(options.oauthOrigin ?? config?.oauthOrigin, 'oauthOrigin') ?? ZALO_OAUTH_TOKEN_ORIGIN;
  assertAllowedHost(origin, ZALO_OAUTH_TOKEN_ORIGIN, options.allowLoopbackFixture !== false);
  if (origin === ZALO_OAUTH_TOKEN_ORIGIN && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live official Zalo OAuth calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }
  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;

  const form = new URLSearchParams({
    refresh_token: refreshToken,
    app_id: appId,
    grant_type: 'refresh_token',
  });

  const body = await safeJsonFetch(
    fetchImpl,
    origin + ZALO_OAUTH_TOKEN_PATH,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        secret_key: secretKey,
      },
      body: form.toString(),
    },
    timeoutMs,
    'Zalo OAuth token refresh failed',
  );

  const token = validateTokenPayload(body, 'refresh_token');
  return Object.freeze({ ...token, appId, credentialRef });
}

function unwrapOaResponse(body, message) {
  if (body?.error !== 0) {
    const err = new Error(message);
    if (Number.isSafeInteger(body?.error)) err.apiCode = body.error;
    throw classifyZaloError(err, message);
  }
  if (!body.data || typeof body.data !== 'object') {
    throw new TypeError('Invalid Zalo OA response payload');
  }
  return body.data;
}

function mapOaProfile(data, expectedOaId) {
  const oaId = validateId(data?.oa_id, OA_ID_RE, 'oa_id');
  if (expectedOaId && oaId !== expectedOaId) {
    throw new TypeError('Zalo OA profile does not match authorized oaId');
  }
  return Object.freeze({
    oaId,
    name: optionalText(data.name, 256) ?? ('OA ' + oaId),
    description: optionalText(data.description, 512),
    isVerified: data.is_verified === true,
    oaType: Number.isSafeInteger(data.oa_type) ? data.oa_type : null,
    oaAlias: optionalText(data.oa_alias, 128),
    cateName: optionalText(data.cate_name, 128),
    numFollower: Number.isSafeInteger(data.num_follower) && data.num_follower >= 0 ? data.num_follower : null,
    packageName: optionalText(data.package_name, 64),
    packageValidThroughDate: optionalText(data.package_valid_through_date, 64),
  });
}

function mapFollowerProfile(data, expectedUserId) {
  const userId = validateId(data?.user_id, USER_ID_RE, 'user_id');
  if (expectedUserId && userId !== expectedUserId) {
    throw new TypeError('Zalo follower detail does not match requested user_id');
  }
  return Object.freeze({
    userId,
    userIdByApp: data.user_id_by_app == null ? null : validateId(data.user_id_by_app, USER_ID_RE, 'user_id_by_app'),
    displayName: optionalText(data.display_name, 256),
    userIsFollower: typeof data.user_is_follower === 'boolean' ? data.user_is_follower : null,
    userLastInteractionDate: optionalText(data.user_last_interaction_date, 64),
    tags: Array.isArray(data.tags_and_notes_info?.tag_names)
      ? Object.freeze(data.tags_and_notes_info.tag_names.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim()).slice(0, 50))
      : Object.freeze([]),
  });
}

function mapBotProfile(body, expectedBotId) {
  if (body?.ok !== true || !body.result || typeof body.result !== 'object') {
    const err = new Error('Zalo Bot API read failed');
    if (Number.isSafeInteger(body?.error_code)) err.apiCode = body.error_code;
    throw classifyZaloError(err, 'Zalo Bot API read failed');
  }
  const result = body.result;
  const botId = requireText(String(result.id ?? ''), 'bot id', 64);
  if (expectedBotId && botId !== expectedBotId) {
    throw new TypeError('Zalo Bot profile does not match authorized botId');
  }
  return Object.freeze({
    botId,
    accountName: optionalText(result.account_name ?? result.name, 256),
    accountType: optionalText(result.account_type, 64),
    canJoinGroups: typeof result.can_join_groups === 'boolean' ? result.can_join_groups : null,
  });
}

function createZaloOaReader(scopeInput, credentials, options = {}) {
  const scope = validateScope({ ...scopeInput, mode: 'oa_official' });
  assertNoUnofficialTransportConfig(credentials);

  if (!credentials?.credentialRef || credentials.credentialRef !== scope.credentialRef) {
    throw new TypeError('Zalo OA credentials must match connection credentialRef');
  }
  const accessToken = requireText(credentials.accessToken, 'accessToken', 4096);
  const origin = validateOriginUrl(options.openApiOrigin ?? credentials.openApiOrigin, 'openApiOrigin') ?? ZALO_OPENAPI_ORIGIN;
  const allowLoopbackFixture = options.allowLoopbackFixture !== false;
  assertAllowedHost(origin, ZALO_OPENAPI_ORIGIN, allowLoopbackFixture);

  if (origin === ZALO_OPENAPI_ORIGIN && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live official Zalo OA calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }

  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;
  let requestCount = 0;
  const maxRequests = Number.isSafeInteger(options.maxRequests) && options.maxRequests >= 1 && options.maxRequests <= 20
    ? options.maxRequests
    : 10;

  async function oaGet(path, queryParams = null) {
    if (++requestCount > maxRequests) {
      throw new TypeError('Zalo OA read exceeded bounded request budget');
    }
    const url = new URL(path, origin);
    if (queryParams) {
      for (const [key, val] of Object.entries(queryParams)) {
        if (val !== undefined && val !== null) url.searchParams.set(key, String(val));
      }
    }
    const body = await safeJsonFetch(
      fetchImpl,
      url.toString(),
      {
        method: 'GET',
        headers: {
          access_token: accessToken,
          accept: 'application/json',
        },
      },
      timeoutMs,
      'Zalo OA read failed',
    );
    return unwrapOaResponse(body, 'Zalo OA read failed');
  }

  return Object.freeze({
    scope,
    async discoverProfile() {
      const data = await oaGet(ZALO_OA_PROFILE_PATH);
      return Object.freeze({
        ...scope,
        provenance: isLoopbackOrigin(origin) ? 'zalo_oa_fixture' : 'zalo_oa_live',
        profile: mapOaProfile(data, scope.oaId),
      });
    },
    async listFollowers({ offset = 0, count = 25, tagName = null } = {}) {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > MAX_FOLLOWER_OFFSET) {
        throw new TypeError('Invalid Zalo follower offset');
      }
      if (!Number.isSafeInteger(count) || count < 1 || count > MAX_FOLLOWER_COUNT) {
        throw new TypeError('Invalid Zalo follower page count');
      }
      const queryObj = { offset, count };
      if (tagName !== null && tagName !== undefined) {
        queryObj.tag_name = requireText(tagName, 'tag_name', 64);
      }
      const data = await oaGet(ZALO_OA_FOLLOWERS_PATH, { data: JSON.stringify(queryObj) });
      const total = data.total ?? 0;
      const users = data.users ?? [];
      if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(users) || users.length > count) {
        throw new TypeError('Invalid Zalo follower list page');
      }
      const ids = users.map(row => validateId(row?.user_id, USER_ID_RE, 'user_id'));
      const nextOffset = offset + ids.length;
      return Object.freeze({
        ...scope,
        provenance: isLoopbackOrigin(origin) ? 'zalo_oa_fixture' : 'zalo_oa_live',
        total,
        followerIds: Object.freeze(ids),
        nextOffset: nextOffset < total && nextOffset <= MAX_FOLLOWER_OFFSET ? nextOffset : null,
      });
    },
    async readFollowerProfile(userId) {
      const normalized = validateId(userId, USER_ID_RE, 'user_id');
      const data = await oaGet(ZALO_OA_USER_DETAIL_PATH, { data: JSON.stringify({ user_id: normalized }) });
      return Object.freeze({
        ...scope,
        provenance: isLoopbackOrigin(origin) ? 'zalo_oa_fixture' : 'zalo_oa_live',
        follower: mapFollowerProfile(data, normalized),
      });
    },
    async readMessageQuota() {
      const data = await oaGet(ZALO_OA_QUOTA_PATH);
      return Object.freeze({
        ...scope,
        provenance: isLoopbackOrigin(origin) ? 'zalo_oa_fixture' : 'zalo_oa_live',
        quota: Object.freeze({
          remainingQuota: Number.isSafeInteger(data.remain) ? data.remain : null,
          totalQuota: Number.isSafeInteger(data.total) ? data.total : null,
          quotaType: optionalText(data.type, 64),
        }),
      });
    },
  });
}

function createZaloBotReader(scopeInput, credentials, options = {}) {
  const scope = validateScope({ ...scopeInput, mode: 'bot_official' });
  assertNoUnofficialTransportConfig(credentials);

  if (!credentials?.credentialRef || credentials.credentialRef !== scope.credentialRef) {
    throw new TypeError('Zalo Bot credentials must match connection credentialRef');
  }
  const botToken = requireText(credentials.botToken, 'botToken', 512);
  if (/[\s/?#]/.test(botToken)) {
    throw new TypeError('Invalid Zalo botToken format');
  }
  const origin = validateOriginUrl(options.botApiOrigin ?? credentials.botApiOrigin, 'botApiOrigin') ?? ZALO_BOT_API_ORIGIN;
  const allowLoopbackFixture = options.allowLoopbackFixture !== false;
  assertAllowedHost(origin, ZALO_BOT_API_ORIGIN, allowLoopbackFixture);

  if (origin === ZALO_BOT_API_ORIGIN && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live official Zalo Bot API calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }

  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;
  let requestCount = 0;
  const maxRequests = Number.isSafeInteger(options.maxRequests) && options.maxRequests >= 1 && options.maxRequests <= 10
    ? options.maxRequests
    : 5;

  return Object.freeze({
    scope,
    async discoverBot() {
      if (++requestCount > maxRequests) {
        throw new TypeError('Zalo Bot read exceeded bounded request budget');
      }
      // Official Zalo Bot Platform REST pattern: https://bot-api.zapps.me/bot<BOT_TOKEN>/getMe
      // Token is only bound server-side and never included in returned objects or error messages.
      const url = new URL('/bot' + encodeURIComponent(botToken) + ZALO_BOT_GET_ME_PATH, origin);
      const body = await safeJsonFetch(
        fetchImpl,
        url.toString(),
        {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: '{}',
        },
        timeoutMs,
        'Zalo Bot API read failed',
      );
      return Object.freeze({
        ...scope,
        provenance: isLoopbackOrigin(origin) ? 'zalo_bot_fixture' : 'zalo_bot_live',
        bot: mapBotProfile(body, scope.botId),
      });
    },
  });
}

// Official Zalo OA Webhook signature:
// X-ZEvent-Signature: mac=<sha256_hex(appId + rawBody + timestamp + oaSecretKey)>
// Verified strictly with constant-time comparison over exact raw UTF-8 body bytes.
function computeZaloOaWebhookSignature(appId, rawBody, timestamp, oaSecretKey) {
  const validAppId = validateId(appId, APP_ID_RE, 'appId');
  const rawText = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  if (typeof rawText !== 'string') throw new TypeError('Invalid Zalo webhook rawBody');
  const tsText = typeof timestamp === 'number' && Number.isSafeInteger(timestamp)
    ? String(timestamp)
    : requireText(String(timestamp ?? ''), 'timestamp', 32);
  const secret = requireText(oaSecretKey, 'oaSecretKey', 512);
  const digest = crypto.createHash('sha256')
    .update(validAppId + rawText + tsText + secret, 'utf8')
    .digest('hex');
  return 'mac=' + digest;
}

function timingSafeHexEqual(expectedHex, actualHex) {
  const left = Buffer.from(expectedHex.toLowerCase(), 'ascii');
  const right = Buffer.from(actualHex.toLowerCase(), 'ascii');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function verifyZaloOaWebhookSignature(appId, rawBody, timestamp, oaSecretKey, suppliedSignature) {
  if (typeof suppliedSignature !== 'string') return false;
  const match = HEX_SHA256_RE.exec(suppliedSignature.trim());
  if (!match) return false;
  try {
    const expected = computeZaloOaWebhookSignature(appId, rawBody, timestamp, oaSecretKey);
    const expectedHex = expected.slice(4);
    return timingSafeHexEqual(expectedHex, match[1]);
  } catch {
    return false;
  }
}

function normalizeEpochMs(rawTimestamp) {
  const text = typeof rawTimestamp === 'number' && Number.isSafeInteger(rawTimestamp)
    ? String(rawTimestamp)
    : typeof rawTimestamp === 'string' && /^\d{10,13}$/.test(rawTimestamp.trim())
      ? rawTimestamp.trim()
      : null;
  if (!text) throw new TypeError('Invalid Zalo webhook timestamp');
  const numeric = Number(text);
  if (!Number.isSafeInteger(numeric) || numeric < 1) throw new TypeError('Invalid Zalo webhook timestamp');
  // Zalo OA webhook timestamps are milliseconds (13 digits); tolerate seconds (10 digits) explicitly.
  return { rawText: text, epochMs: text.length === 10 ? numeric * 1000 : numeric };
}

function verifyAndParseZaloOaWebhookEvent(rawBodyInput, suppliedSignature, route, options = {}) {
  const rawBuffer = Buffer.isBuffer(rawBodyInput)
    ? rawBodyInput
    : typeof rawBodyInput === 'string'
      ? Buffer.from(rawBodyInput, 'utf8')
      : null;
  if (!rawBuffer || rawBuffer.length === 0 || rawBuffer.length > MAX_WEBHOOK_BYTES) {
    throw new TypeError('Invalid Zalo webhook payload size');
  }
  const tenantId = requireText(route?.tenantId, 'tenantId', 128);
  const connectionId = requireText(route?.connectionId, 'connectionId', 128);
  const expectedAppId = validateId(route?.appId, APP_ID_RE, 'appId');
  const expectedOaId = validateId(route?.oaId, OA_ID_RE, 'oaId');
  const oaSecretKey = requireText(route?.oaSecretKey, 'oaSecretKey', 512);

  let payload;
  try {
    payload = JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    throw new TypeError('Invalid Zalo webhook JSON');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Invalid Zalo webhook payload');
  }

  const payloadAppId = validateId(payload.app_id, APP_ID_RE, 'app_id');
  if (payloadAppId !== expectedAppId) {
    const denied = new Error('Zalo webhook app_id mismatch');
    denied.code = '42501';
    throw denied;
  }

  const { rawText: tsRawText, epochMs } = normalizeEpochMs(payload.timestamp);
  if (!verifyZaloOaWebhookSignature(expectedAppId, rawBuffer, tsRawText, oaSecretKey, suppliedSignature)) {
    const denied = new Error('Zalo webhook signature verification failed');
    denied.code = '42501';
    throw denied;
  }

  const replayWindowSec = Number.isSafeInteger(options.replayWindowSeconds) && options.replayWindowSeconds > 0
    ? options.replayWindowSeconds
    : DEFAULT_REPLAY_WINDOW_SECONDS;
  const currentMs = nowMs(options.now);
  if (Math.abs(currentMs - epochMs) > replayWindowSec * 1000) {
    throw new TypeError('Zalo webhook timestamp outside replay window');
  }

  const eventName = requireText(payload.event_name, 'event_name', 64);
  if (!EVENT_NAME_RE.test(eventName) || !ALLOWED_OA_WEBHOOK_EVENTS.has(eventName)) {
    throw new TypeError('Unsupported Zalo OA webhook event');
  }

  const oaIdFromEvent = payload.oa_id ?? payload.recipient?.id ?? payload.sender?.id;
  const resolvedOaId = validateId(oaIdFromEvent, OA_ID_RE, 'oa_id');
  if (resolvedOaId !== expectedOaId) {
    const denied = new Error('Zalo webhook OA scope mismatch');
    denied.code = '42501';
    throw denied;
  }

  const senderId = payload.sender?.id != null ? validateId(payload.sender.id, USER_ID_RE, 'sender.id') : null;
  const followerId = payload.follower?.id != null ? validateId(payload.follower.id, USER_ID_RE, 'follower.id') : null;
  const msgId = optionalText(payload.message?.msg_id, 128);
  const payloadHash = crypto.createHash('sha256').update(rawBuffer).digest('hex');
  const dedupKey = msgId
    ? `zalo_oa:${expectedOaId}:${eventName}:${msgId}`
    : `zalo_oa:${expectedOaId}:${eventName}:${tsRawText}:${payloadHash.slice(0, 16)}`;

  return Object.freeze({
    tenantId,
    connectionId,
    provider: 'zalo',
    sourceName: 'zalo_oa',
    appId: expectedAppId,
    oaId: expectedOaId,
    eventName,
    eventTime: new Date(epochMs).toISOString(),
    actorUserId: followerId ?? (senderId !== expectedOaId ? senderId : null),
    messageId: msgId,
    dedupKey,
    payloadSha256: payloadHash,
  });
}

// Official Zalo Bot Webhook validation:
// Header `X-Bot-Api-Secret-Token` validated with constant-time comparison against server-side secret token.
function verifyAndParseZaloBotWebhookEvent(rawBodyInput, suppliedSecretToken, route) {
  const rawBuffer = Buffer.isBuffer(rawBodyInput)
    ? rawBodyInput
    : typeof rawBodyInput === 'string'
      ? Buffer.from(rawBodyInput, 'utf8')
      : null;
  if (!rawBuffer || rawBuffer.length === 0 || rawBuffer.length > MAX_WEBHOOK_BYTES) {
    throw new TypeError('Invalid Zalo Bot webhook payload size');
  }
  const tenantId = requireText(route?.tenantId, 'tenantId', 128);
  const connectionId = requireText(route?.connectionId, 'connectionId', 128);
  const expectedBotId = requireText(route?.botId, 'botId', 64);
  const expectedSecretToken = requireText(route?.webhookSecretToken, 'webhookSecretToken', 256);
  if (!SECRET_TOKEN_HEADER_RE.test(expectedSecretToken)) {
    throw new TypeError('Invalid Zalo Bot webhookSecretToken format');
  }

  const supplied = typeof suppliedSecretToken === 'string' ? suppliedSecretToken.trim() : '';
  const left = Buffer.from(expectedSecretToken, 'utf8');
  const right = Buffer.from(supplied, 'utf8');
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    const denied = new Error('Zalo Bot webhook secret token verification failed');
    denied.code = '42501';
    throw denied;
  }

  let payload;
  try {
    payload = JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    throw new TypeError('Invalid Zalo Bot webhook JSON');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Invalid Zalo Bot webhook payload');
  }

  const eventName = requireText(payload.event_name, 'event_name', 64);
  if (!ALLOWED_BOT_WEBHOOK_EVENTS.has(eventName)) {
    throw new TypeError('Unsupported Zalo Bot webhook event');
  }

  const message = payload.message;
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    throw new TypeError('Missing Zalo Bot webhook message');
  }
  const messageId = requireText(String(message.message_id ?? ''), 'message_id', 128);
  const chatId = requireText(String(message.chat?.id ?? ''), 'chat.id', 128);
  const senderId = message.from?.id != null ? requireText(String(message.from.id), 'from.id', 128) : null;
  const dateMs = message.date != null ? normalizeEpochMs(message.date).epochMs : null;
  const payloadHash = crypto.createHash('sha256').update(rawBuffer).digest('hex');

  return Object.freeze({
    tenantId,
    connectionId,
    provider: 'zalo',
    sourceName: 'zalo_bot',
    botId: expectedBotId,
    eventName,
    eventTime: dateMs === null ? null : new Date(dateMs).toISOString(),
    chatId,
    senderId,
    messageId,
    dedupKey: `zalo_bot:${expectedBotId}:${eventName}:${messageId}`,
    payloadSha256: payloadHash,
  });
}

module.exports = {
  OFFICIAL_ZALO_CAPABILITY_CONTRACT,
  ALLOWED_OA_WEBHOOK_EVENTS,
  ALLOWED_BOT_WEBHOOK_EVENTS,
  computePkceChallenge,
  evaluateZaloReadiness,
  createZaloOAuthAuthorizationUrl,
  exchangeZaloOaCode,
  refreshZaloOaToken,
  createZaloOaReader,
  createZaloBotReader,
  computeZaloOaWebhookSignature,
  verifyZaloOaWebhookSignature,
  verifyAndParseZaloOaWebhookEvent,
  verifyAndParseZaloBotWebhookEvent,
};
