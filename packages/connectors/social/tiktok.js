'use strict';

const crypto = require('node:crypto');

// Official TikTok Display API v2 & Login Kit (Social / Organic) read-only contract.
// Uses documented official REST endpoints only; never browser cookies, sessionid scraping,
// unofficial mobile APIs, or Content Posting / write endpoints.
// No local official TikTok Display API SDK is installed in this repository; live connectivity
// remains fail-closed BLOCKED_EXTERNAL until an approved TikTok Developer App with Login Kit
// & Display API scopes (user.info.basic, user.info.profile, user.info.stats, video.list),
// server-side vault credentials, and owner-authorized live verification are provided.

const TIKTOK_OAUTH_AUTHORIZE_ORIGIN = 'https://www.tiktok.com';
const TIKTOK_OPEN_API_ORIGIN = 'https://open.tiktokapis.com';

const TIKTOK_OAUTH_AUTHORIZE_PATH = '/v2/auth/authorize/';
const TIKTOK_OAUTH_TOKEN_PATH = '/v2/oauth/token/';
const TIKTOK_USER_INFO_PATH = '/v2/user/info/';
const TIKTOK_VIDEO_LIST_PATH = '/v2/video/list/';
const TIKTOK_VIDEO_QUERY_PATH = '/v2/video/query/';

const CONNECTION_STATUSES = new Set(['pending', 'active', 'revoked']);
const SAFE_CREDENTIAL_REF_RE = /^(vault|env|secret):[A-Za-z0-9][A-Za-z0-9_./:-]{1,127}$/;
const CLIENT_KEY_RE = /^[A-Za-z0-9_-]{4,128}$/;
const OPEN_ID_RE = /^[A-Za-z0-9._:-]{4,128}$/;
const VIDEO_ID_RE = /^\d{1,32}$/;
const STATE_RE = /^[A-Za-z0-9._~-]{16,256}$/;
const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const EVENT_NAME_RE = /^[a-z0-9_.-]{1,64}$/;
const HEX_SHA256_RE = /^[0-9a-fA-F]{64}$/;
const TIMESTAMP_SEC_RE = /^\d{9,12}$/;

const MAX_WEBHOOK_BYTES = 262_144;
const DEFAULT_REPLAY_WINDOW_SECONDS = 300;
const MAX_VIDEO_PAGE_COUNT = 20;
const MAX_VIDEO_QUERY_IDS = 20;
const DEFAULT_TIMEOUT_MS = 15_000;

const ALLOWED_READ_SCOPES = new Set([
  'user.info.basic',
  'user.info.profile',
  'user.info.stats',
  'video.list',
]);

const ALLOWED_PROFILE_FIELDS = new Set([
  'open_id',
  'union_id',
  'avatar_url',
  'avatar_url_100',
  'avatar_large_url',
  'display_name',
  'bio_description',
  'profile_deep_link',
  'is_verified',
  'username',
  'follower_count',
  'following_count',
  'likes_count',
  'video_count',
]);

const DEFAULT_PROFILE_FIELDS = Object.freeze([
  'open_id',
  'union_id',
  'display_name',
  'username',
  'avatar_url',
  'is_verified',
  'follower_count',
  'following_count',
  'likes_count',
  'video_count',
]);

const ALLOWED_VIDEO_FIELDS = new Set([
  'id',
  'create_time',
  'cover_image_url',
  'share_url',
  'video_description',
  'duration',
  'height',
  'width',
  'title',
  'embed_html',
  'embed_link',
  'like_count',
  'comment_count',
  'share_count',
  'view_count',
]);

const DEFAULT_VIDEO_FIELDS = Object.freeze([
  'id',
  'create_time',
  'title',
  'video_description',
  'duration',
  'share_url',
  'cover_image_url',
  'like_count',
  'comment_count',
  'share_count',
  'view_count',
]);

// Official TikTok Open API v2 error codes mapped to MarCom error categories without leaking upstream details.
const TIKTOK_AUTH_ERROR_CODES = new Set([
  'access_token_invalid',
  'access_token_expired',
  'invalid_grant',
  'invalid_client',
  'unauthorized_client',
  'scope_not_authorized',
  'scope_permission_missed',
  'permission_denied',
  'user_has_no_permission',
  'invalid_token',
  401,
  403,
]);

const TIKTOK_RATE_LIMIT_ERROR_CODES = new Set([
  'rate_limit_exceeded',
  'spam_risk_too_many_requests',
  'too_many_requests',
  'quota_exceeded',
  429,
]);

// Allowlisted TikTok Developer Webhook events for organic/social lifecycle & status notifications.
const ALLOWED_TIKTOK_SOCIAL_WEBHOOK_EVENTS = new Set([
  'authorization.removed',
  'post.publish.complete',
  'post.publish.failed',
  'post.publish.publicly_available',
  'post.publish.no_longer_publicly_available',
  'post.publish.inbox_delivered',
]);

const OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT = Object.freeze({
  provider: 'tiktok_social',
  apiSurface: 'official_display_api_v2_readonly',
  localOfficialSdkInstalled: false,
  unofficialTransportsForbidden: Object.freeze([
    'tiktok-cookie-session',
    'sessionid-scrape',
    'unofficial-mobile-api',
    'headless-browser-scrape',
  ]),
  readOnlyScopes: Object.freeze(Array.from(ALLOWED_READ_SCOPES)),
  readOnlyOperations: Object.freeze([
    'readiness',
    'oauth_authorize_url',
    'oauth_code_exchange',
    'oauth_token_refresh',
    'read_profile',
    'list_videos',
    'query_videos',
    'verify_webhook',
  ]),
  writeOperationsEnabled: false,
  canonicalOrigins: Object.freeze({
    oauthAuthorize: TIKTOK_OAUTH_AUTHORIZE_ORIGIN,
    openApi: TIKTOK_OPEN_API_ORIGIN,
  }),
  liveStatus: 'BLOCKED_EXTERNAL',
  externalBlockers: Object.freeze([
    'no_local_official_tiktok_social_sdk_installed',
    'owner_tiktok_developer_app_and_display_api_review_required',
    'server_side_vault_credentials_and_live_verification_required',
  ]),
});

function requireText(value, field, max = 128) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new TypeError('Invalid TikTok Social ' + field);
  }
  const trimmed = value.trim();
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new TypeError('Invalid TikTok Social ' + field);
  }
  return trimmed;
}

function optionalText(value, max = 512) {
  if (value == null || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
}

function optionalNonNegativeInt(value) {
  if (value == null) return null;
  if (Number.isSafeInteger(value) && value >= 0) return value;
  return null;
}

function validateId(value, pattern, field) {
  const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof raw !== 'string' || !pattern.test(raw.trim())) {
    throw new TypeError('Invalid TikTok Social ' + field);
  }
  return raw.trim();
}

function validateCredentialRef(value, field = 'credentialRef') {
  if (typeof value !== 'string' || !SAFE_CREDENTIAL_REF_RE.test(value.trim())) {
    throw new TypeError('Invalid TikTok Social ' + field + ' (must be a server-side vault/env/secret pointer)');
  }
  return value.trim();
}

function isLoopbackOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  } catch {
    return false;
  }
}

function validateOriginUrl(value, field, allowLoopback = true) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid TikTok Social ' + field);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid TikTok Social ' + field);
  }
  const loopback = allowLoopback && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('TikTok Social ' + field + ' requires HTTPS' + (allowLoopback ? ' or loopback fixture HTTP' : ''));
  }
  if (url.username || url.password) {
    throw new TypeError('TikTok Social ' + field + ' must not contain embedded credentials');
  }
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new TypeError('TikTok Social ' + field + ' must be an origin without path, query, or hash');
  }
  return url.origin;
}

function assertAllowedHost(origin, canonicalOrigin, allowLoopbackFixture) {
  if (origin === canonicalOrigin) return;
  if (allowLoopbackFixture && isLoopbackOrigin(origin)) return;
  throw new TypeError('TikTok Social endpoint origin is outside official allowlist');
}

function validateRedirectUri(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid TikTok Social redirect URI');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid TikTok Social redirect URI');
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('TikTok Social redirect URI requires HTTPS or loopback fixture HTTP');
  }
  if (url.username || url.password || url.hash) {
    throw new TypeError('TikTok Social redirect URI must not contain embedded credentials or fragment');
  }
  return url.toString();
}

function validateTimeout(timeoutMs) {
  const timeout = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeout) || timeout < 100 || timeout > 30_000) {
    throw new TypeError('Invalid TikTok Social timeout');
  }
  return timeout;
}

function parseInstant(value, field) {
  if (value == null) return null;
  if (value instanceof Date) {
    if (!Number.isFinite(value.valueOf())) throw new TypeError('Invalid TikTok Social ' + field);
    return value.valueOf();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new TypeError('Invalid TikTok Social ' + field);
}

function nowMs(clock) {
  const value = typeof clock === 'function' ? clock() : Date.now();
  const ms = value instanceof Date ? value.valueOf() : value;
  if (!Number.isFinite(ms)) throw new TypeError('Invalid TikTok Social clock');
  return ms;
}

function assertNoUnofficialTransportConfig(input) {
  if (!input || typeof input !== 'object') return;
  const forbiddenKeys = ['cookie', 'cookies', 'sessionId', 'sessionid', 'ttwid', 'msToken', 'deviceId', 'browserSession'];
  for (const key of forbiddenKeys) {
    if (input[key] !== undefined && input[key] !== null) {
      throw new TypeError('Unofficial TikTok cookie/session fields are prohibited');
    }
  }
  if (typeof input.transport === 'string' && /cookie|sessionid|scrape|playwright|puppeteer|unofficial/i.test(input.transport)) {
    throw new TypeError('Unofficial TikTok transport is prohibited');
  }
}

function assertNoInlineSecretsInConnection(connection) {
  if (!connection || typeof connection !== 'object') return;
  const secretKeys = ['accessToken', 'refreshToken', 'clientSecret', 'webhookSecret'];
  for (const key of secretKeys) {
    if (connection[key] !== undefined && connection[key] !== null) {
      throw new TypeError('TikTok Social connection metadata must use credentialRef instead of inline secret ' + key);
    }
  }
}

function normalizeReadScopes(scopesInput) {
  const list = scopesInput == null
    ? ['user.info.basic', 'user.info.stats', 'video.list']
    : Array.isArray(scopesInput)
      ? scopesInput
      : typeof scopesInput === 'string'
        ? scopesInput.split(',').map(s => s.trim()).filter(Boolean)
        : null;
  if (!list || list.length === 0) {
    throw new TypeError('Invalid TikTok Social OAuth scopes');
  }
  const normalized = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== 'string' || !ALLOWED_READ_SCOPES.has(item.trim())) {
      throw new TypeError('TikTok Social OAuth scope is outside read-only allowlist');
    }
    const scope = item.trim();
    if (!seen.has(scope)) {
      seen.add(scope);
      normalized.push(scope);
    }
  }
  return Object.freeze(normalized);
}

function normalizeFields(fieldsInput, allowedSet, defaults, fieldName) {
  if (fieldsInput == null) return defaults;
  if (!Array.isArray(fieldsInput) || fieldsInput.length === 0 || fieldsInput.length > allowedSet.size) {
    throw new TypeError('Invalid TikTok Social ' + fieldName);
  }
  const normalized = [];
  const seen = new Set();
  for (const item of fieldsInput) {
    if (typeof item !== 'string' || !allowedSet.has(item.trim())) {
      throw new TypeError('TikTok Social ' + fieldName + ' contains disallowed field');
    }
    const val = item.trim();
    if (!seen.has(val)) {
      seen.add(val);
      normalized.push(val);
    }
  }
  return Object.freeze(normalized);
}

function generatePkceVerifier(byteLength = 48) {
  if (!Number.isSafeInteger(byteLength) || byteLength < 32 || byteLength > 96) {
    throw new TypeError('Invalid TikTok Social PKCE byteLength (32-96 bytes required)');
  }
  return crypto.randomBytes(byteLength).toString('base64url');
}

function computePkceChallenge(codeVerifier) {
  if (typeof codeVerifier !== 'string' || !PKCE_VERIFIER_RE.test(codeVerifier)) {
    throw new TypeError('Invalid TikTok Social PKCE code_verifier (43-128 RFC 7636 characters required)');
  }
  return crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
}

function extractApiErrorCode(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.error && typeof body.error === 'object' && typeof body.error.code === 'string') {
    return body.error.code.trim().toLowerCase();
  }
  if (typeof body.error === 'string' && body.error.trim()) {
    return body.error.trim().toLowerCase();
  }
  if (Number.isSafeInteger(body.error?.code)) {
    return body.error.code;
  }
  return null;
}

function classifyTikTokSocialError(err, message = 'TikTok Social read failed') {
  const error = new Error(message);
  const httpStatus = Number.isSafeInteger(err?.httpStatus)
    ? err.httpStatus
    : Number.isSafeInteger(err?.status)
      ? err.status
      : null;
  const apiCode = err?.apiCode ?? null;

  if (httpStatus === 429 || (apiCode !== null && TIKTOK_RATE_LIMIT_ERROR_CODES.has(apiCode))) {
    error.category = 'rate_limit';
  }
  if (httpStatus === 401 || httpStatus === 403 || (apiCode !== null && TIKTOK_AUTH_ERROR_CODES.has(apiCode))) {
    error.code = '42501';
  }
  return error;
}

function validateScope(input) {
  assertNoUnofficialTransportConfig(input);
  assertNoInlineSecretsInConnection(input);

  const tenantId = requireText(input?.tenantId, 'tenantId', 128);
  const connectionId = requireText(input?.connectionId, 'connectionId', 128);
  const clientKey = validateId(input?.clientKey, CLIENT_KEY_RE, 'clientKey');
  const openId = validateId(input?.openId, OPEN_ID_RE, 'openId');
  const credentialRef = validateCredentialRef(input?.credentialRef, 'credentialRef');

  return Object.freeze({
    tenantId,
    connectionId,
    provider: 'tiktok_social',
    sourceName: 'tiktok_social',
    clientKey,
    openId,
    credentialRef,
  });
}

function evaluateTikTokSocialReadiness(connection, config = {}, options = {}) {
  assertNoUnofficialTransportConfig(connection);
  assertNoUnofficialTransportConfig(config);
  assertNoInlineSecretsInConnection(connection);
  assertNoInlineSecretsInConnection(config);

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

  let clientKey = null;
  if (typeof connection?.clientKey === 'string' && CLIENT_KEY_RE.test(connection.clientKey.trim())) {
    clientKey = connection.clientKey.trim();
  } else {
    missing.push('clientKey');
  }

  let openId = null;
  if (connection?.openId != null) {
    if (typeof connection.openId === 'string' && OPEN_ID_RE.test(connection.openId.trim())) {
      openId = connection.openId.trim();
    } else {
      missing.push('openId');
    }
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

  if (config?.hasClientSecret !== true) missing.push('vault.clientSecret');
  if (config?.hasAccessToken !== true) missing.push('vault.accessToken');
  if (config?.webhookEnabled === true && config?.hasWebhookSecret !== true) {
    missing.push('vault.webhookSecret');
  }

  const statusValue = connection?.status ?? 'active';
  if (!CONNECTION_STATUSES.has(statusValue)) {
    return Object.freeze({
      provider: 'tiktok_social',
      ready: false,
      state: 'INVALID_STATUS',
      code: 'INVALID_STATUS',
      provenance: 'unconfigured',
      localOfficialSdkInstalled: false,
      missing: Object.freeze(missing),
      blockers: Object.freeze(['invalid_connection_status']),
      credentialRef,
      clientKey,
      openId,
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
  } else if (openId === null) {
    state = 'ACCOUNT_SELECTION_REQUIRED';
    code = 'ACCOUNT_SELECTION_REQUIRED';
    blockers.push('open_id_selection_required');
  } else if (provenance === 'fixture' && fixtureEndpointConfigured) {
    state = 'READY_FIXTURE';
    code = 'OK';
  } else {
    state = 'BLOCKED_EXTERNAL';
    code = 'BLOCKED_EXTERNAL';
    blockers.push('no_local_official_tiktok_social_sdk_installed');
    if (!liveVerified) {
      blockers.push('live_official_tiktok_social_authorization_unverified');
    }
    if (provenance === 'live') {
      blockers.push('owner_tiktok_developer_app_and_display_api_review_required');
    }
  }

  return Object.freeze({
    provider: 'tiktok_social',
    ready: state === 'READY_FIXTURE',
    state,
    code,
    provenance,
    localOfficialSdkInstalled: false,
    missing: Object.freeze(missing),
    blockers: Object.freeze(blockers),
    credentialRef,
    clientKey,
    openId,
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    revokedAt: revokedAt === null ? null : new Date(revokedAt).toISOString(),
  });
}

function createTikTokSocialOAuthAuthorizationUrl(config, options = {}) {
  assertNoUnofficialTransportConfig(config);
  assertNoUnofficialTransportConfig(options);

  const clientKey = validateId(config?.clientKey, CLIENT_KEY_RE, 'clientKey');
  const redirectUri = validateRedirectUri(config?.redirectUri);
  const scopes = normalizeReadScopes(options.scopes ?? config?.scopes);
  const codeVerifier = options.codeVerifier ?? config?.codeVerifier;
  const codeChallenge = computePkceChallenge(codeVerifier);
  const state = requireText(options.state ?? config?.state, 'state', 256);
  if (!STATE_RE.test(state)) {
    throw new TypeError('Invalid TikTok Social OAuth state');
  }

  const origin = validateOriginUrl(options.oauthOrigin ?? config?.oauthOrigin, 'oauthOrigin') ?? TIKTOK_OAUTH_AUTHORIZE_ORIGIN;
  assertAllowedHost(origin, TIKTOK_OAUTH_AUTHORIZE_ORIGIN, options.allowLoopbackFixture !== false);

  const url = new URL(TIKTOK_OAUTH_AUTHORIZE_PATH, origin);
  url.searchParams.set('client_key', clientKey);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', scopes.join(','));
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return Object.freeze({
    url: url.toString(),
    scopes,
    codeChallenge,
    codeChallengeMethod: 'S256',
    state,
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
    throw classifyTikTokSocialError(err, message);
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
    const apiCode = extractApiErrorCode(body);
    if (apiCode !== null) err.apiCode = apiCode;
    throw classifyTikTokSocialError(err, message);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error(message);
  }

  return body;
}

function validateTokenPayload(body, grantType) {
  const apiCode = extractApiErrorCode(body);
  if (apiCode !== null && apiCode !== 'ok') {
    const err = new Error('TikTok Social OAuth token request failed');
    err.apiCode = apiCode;
    throw classifyTikTokSocialError(err, 'TikTok Social OAuth token request failed');
  }
  const accessToken = requireText(body.access_token, 'access_token', 4096);
  const refreshToken = optionalText(body.refresh_token, 4096);
  const openId = validateId(body.open_id, OPEN_ID_RE, 'open_id');
  const expiresInRaw = typeof body.expires_in === 'string' ? Number(body.expires_in) : body.expires_in;
  if (!Number.isSafeInteger(expiresInRaw) || expiresInRaw < 1 || expiresInRaw > 365 * 86_400) {
    throw new TypeError('Invalid TikTok Social token expires_in');
  }
  const refreshExpiresInRaw = body.refresh_expires_in == null
    ? null
    : typeof body.refresh_expires_in === 'string'
      ? Number(body.refresh_expires_in)
      : body.refresh_expires_in;
  if (refreshExpiresInRaw !== null && (!Number.isSafeInteger(refreshExpiresInRaw) || refreshExpiresInRaw < 1 || refreshExpiresInRaw > 365 * 86_400)) {
    throw new TypeError('Invalid TikTok Social token refresh_expires_in');
  }
  const grantedScopes = typeof body.scope === 'string' && body.scope.trim()
    ? Object.freeze(body.scope.split(',').map(s => s.trim()).filter(s => ALLOWED_READ_SCOPES.has(s)))
    : Object.freeze([]);

  return Object.freeze({
    openId,
    accessToken,
    refreshToken,
    expiresIn: expiresInRaw,
    refreshExpiresIn: refreshExpiresInRaw,
    tokenType: optionalText(body.token_type, 32) ?? 'Bearer',
    grantedScopes,
    grantType,
  });
}

async function exchangeTikTokSocialCode(config, credentials, code, codeVerifier, options = {}) {
  assertNoUnofficialTransportConfig(config);
  assertNoUnofficialTransportConfig(credentials);

  const clientKey = validateId(config?.clientKey, CLIENT_KEY_RE, 'clientKey');
  const credentialRef = validateCredentialRef(config?.credentialRef, 'credentialRef');
  const redirectUri = validateRedirectUri(config?.redirectUri);
  const clientSecret = requireText(credentials?.clientSecret, 'clientSecret', 512);
  const authCode = requireText(code, 'authorization code', 4096);
  if (typeof codeVerifier !== 'string' || !PKCE_VERIFIER_RE.test(codeVerifier)) {
    throw new TypeError('Invalid TikTok Social PKCE code_verifier');
  }

  const origin = validateOriginUrl(options.openApiOrigin ?? config?.openApiOrigin, 'openApiOrigin') ?? TIKTOK_OPEN_API_ORIGIN;
  assertAllowedHost(origin, TIKTOK_OPEN_API_ORIGIN, options.allowLoopbackFixture !== false);
  if (origin === TIKTOK_OPEN_API_ORIGIN && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live official TikTok Social OAuth calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }

  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;
  const form = new URLSearchParams({
    client_key: clientKey,
    client_secret: clientSecret,
    code: authCode,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });

  const body = await safeJsonFetch(
    fetchImpl,
    origin + TIKTOK_OAUTH_TOKEN_PATH,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: form.toString(),
    },
    timeoutMs,
    'TikTok Social OAuth token exchange failed',
  );

  const token = validateTokenPayload(body, 'authorization_code');
  return Object.freeze({ ...token, clientKey, credentialRef });
}

async function refreshTikTokSocialToken(config, credentials, options = {}) {
  assertNoUnofficialTransportConfig(config);
  assertNoUnofficialTransportConfig(credentials);

  const clientKey = validateId(config?.clientKey, CLIENT_KEY_RE, 'clientKey');
  const credentialRef = validateCredentialRef(config?.credentialRef, 'credentialRef');
  const clientSecret = requireText(credentials?.clientSecret, 'clientSecret', 512);
  const refreshToken = requireText(credentials?.refreshToken, 'refreshToken', 4096);

  const origin = validateOriginUrl(options.openApiOrigin ?? config?.openApiOrigin, 'openApiOrigin') ?? TIKTOK_OPEN_API_ORIGIN;
  assertAllowedHost(origin, TIKTOK_OPEN_API_ORIGIN, options.allowLoopbackFixture !== false);
  if (origin === TIKTOK_OPEN_API_ORIGIN && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live official TikTok Social OAuth calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }

  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;
  const form = new URLSearchParams({
    client_key: clientKey,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const body = await safeJsonFetch(
    fetchImpl,
    origin + TIKTOK_OAUTH_TOKEN_PATH,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: form.toString(),
    },
    timeoutMs,
    'TikTok Social OAuth token refresh failed',
  );

  const token = validateTokenPayload(body, 'refresh_token');
  return Object.freeze({ ...token, clientKey, credentialRef });
}

function unwrapDisplayApiResponse(body, message) {
  const apiCode = extractApiErrorCode(body);
  if (apiCode !== 'ok') {
    const err = new Error(message);
    if (apiCode !== null) err.apiCode = apiCode;
    throw classifyTikTokSocialError(err, message);
  }
  if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    throw new TypeError('Invalid TikTok Social API response payload');
  }
  return body.data;
}

function mapProfile(user, expectedOpenId) {
  if (!user || typeof user !== 'object' || Array.isArray(user)) {
    throw new TypeError('Missing TikTok Social user profile');
  }
  const openId = validateId(user.open_id, OPEN_ID_RE, 'open_id');
  if (expectedOpenId && openId !== expectedOpenId) {
    throw new TypeError('TikTok Social profile does not match authorized openId');
  }
  return Object.freeze({
    openId,
    unionId: optionalText(user.union_id, 128),
    displayName: optionalText(user.display_name, 256),
    username: optionalText(user.username, 128),
    avatarUrl: optionalText(user.avatar_url, 1024),
    bioDescription: optionalText(user.bio_description, 1024),
    profileDeepLink: optionalText(user.profile_deep_link, 1024),
    isVerified: typeof user.is_verified === 'boolean' ? user.is_verified : null,
    followerCount: optionalNonNegativeInt(user.follower_count),
    followingCount: optionalNonNegativeInt(user.following_count),
    likesCount: optionalNonNegativeInt(user.likes_count),
    videoCount: optionalNonNegativeInt(user.video_count),
  });
}

function mapVideo(video) {
  if (!video || typeof video !== 'object' || Array.isArray(video)) {
    throw new TypeError('Invalid TikTok Social video item');
  }
  const id = validateId(video.id, VIDEO_ID_RE, 'video.id');
  const createTimeSec = optionalNonNegativeInt(video.create_time);
  return Object.freeze({
    id,
    createTime: createTimeSec === null ? null : new Date(createTimeSec * 1000).toISOString(),
    title: optionalText(video.title, 256),
    description: optionalText(video.video_description, 2048),
    durationSeconds: optionalNonNegativeInt(video.duration),
    width: optionalNonNegativeInt(video.width),
    height: optionalNonNegativeInt(video.height),
    shareUrl: optionalText(video.share_url, 1024),
    coverImageUrl: optionalText(video.cover_image_url, 1024),
    embedLink: optionalText(video.embed_link, 1024),
    likeCount: optionalNonNegativeInt(video.like_count),
    commentCount: optionalNonNegativeInt(video.comment_count),
    shareCount: optionalNonNegativeInt(video.share_count),
    viewCount: optionalNonNegativeInt(video.view_count),
  });
}

function createTikTokSocialReader(scopeInput, credentials, options = {}) {
  const scope = validateScope(scopeInput);
  assertNoUnofficialTransportConfig(credentials);

  if (!credentials?.credentialRef || credentials.credentialRef !== scope.credentialRef) {
    throw new TypeError('TikTok Social credentials must match connection credentialRef');
  }
  const accessToken = requireText(credentials.accessToken, 'accessToken', 4096);
  const origin = validateOriginUrl(options.openApiOrigin ?? credentials.openApiOrigin, 'openApiOrigin') ?? TIKTOK_OPEN_API_ORIGIN;
  const allowLoopbackFixture = options.allowLoopbackFixture !== false;
  assertAllowedHost(origin, TIKTOK_OPEN_API_ORIGIN, allowLoopbackFixture);

  if (origin === TIKTOK_OPEN_API_ORIGIN && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live official TikTok Social API calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }

  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;
  let requestCount = 0;
  const maxRequests = Number.isSafeInteger(options.maxRequests) && options.maxRequests >= 1 && options.maxRequests <= 20
    ? options.maxRequests
    : 10;

  async function apiRequest(method, path, { queryParams = null, jsonBody = null } = {}) {
    if (++requestCount > maxRequests) {
      throw new TypeError('TikTok Social read exceeded bounded request budget');
    }
    const url = new URL(path, origin);
    if (queryParams) {
      for (const [key, val] of Object.entries(queryParams)) {
        if (val !== undefined && val !== null) url.searchParams.set(key, String(val));
      }
    }
    const headers = {
      authorization: 'Bearer ' + accessToken,
      accept: 'application/json',
    };
    const fetchOpts = { method, headers };
    if (jsonBody !== null) {
      headers['content-type'] = 'application/json';
      fetchOpts.body = JSON.stringify(jsonBody);
    }
    const body = await safeJsonFetch(
      fetchImpl,
      url.toString(),
      fetchOpts,
      timeoutMs,
      'TikTok Social read failed',
    );
    return unwrapDisplayApiResponse(body, 'TikTok Social read failed');
  }

  const provenance = isLoopbackOrigin(origin) ? 'tiktok_social_fixture' : 'tiktok_social_live';

  return Object.freeze({
    scope,
    async readProfile({ fields = null } = {}) {
      const requestedFields = normalizeFields(fields, ALLOWED_PROFILE_FIELDS, DEFAULT_PROFILE_FIELDS, 'profile fields');
      const finalFields = requestedFields.includes('open_id') ? requestedFields : Object.freeze(['open_id', ...requestedFields]);
      const data = await apiRequest('GET', TIKTOK_USER_INFO_PATH, {
        queryParams: { fields: finalFields.join(',') },
      });
      return Object.freeze({
        ...scope,
        provenance,
        profile: mapProfile(data.user, scope.openId),
      });
    },
    async listVideos({ cursor = null, maxCount = 20, fields = null } = {}) {
      if (!Number.isSafeInteger(maxCount) || maxCount < 1 || maxCount > MAX_VIDEO_PAGE_COUNT) {
        throw new TypeError('Invalid TikTok Social video maxCount (1-20 required)');
      }
      if (cursor !== null && cursor !== undefined) {
        if (!Number.isSafeInteger(cursor) || cursor < 0) {
          throw new TypeError('Invalid TikTok Social video cursor');
        }
      }
      const requestedFields = normalizeFields(fields, ALLOWED_VIDEO_FIELDS, DEFAULT_VIDEO_FIELDS, 'video fields');
      const finalFields = requestedFields.includes('id') ? requestedFields : Object.freeze(['id', ...requestedFields]);
      const payload = { max_count: maxCount };
      if (cursor !== null && cursor !== undefined) payload.cursor = cursor;

      const data = await apiRequest('POST', TIKTOK_VIDEO_LIST_PATH, {
        queryParams: { fields: finalFields.join(',') },
        jsonBody: payload,
      });
      const videosRaw = data.videos ?? [];
      if (!Array.isArray(videosRaw) || videosRaw.length > maxCount) {
        throw new TypeError('Invalid TikTok Social video list page');
      }
      const hasMore = data.has_more === true;
      const nextCursor = hasMore && Number.isSafeInteger(data.cursor) && data.cursor >= 0 ? data.cursor : null;
      return Object.freeze({
        ...scope,
        provenance,
        videos: Object.freeze(videosRaw.map(mapVideo)),
        hasMore,
        nextCursor,
      });
    },
    async queryVideos({ videoIds, fields = null } = {}) {
      if (!Array.isArray(videoIds) || videoIds.length === 0 || videoIds.length > MAX_VIDEO_QUERY_IDS) {
        throw new TypeError('Invalid TikTok Social videoIds (1-20 video IDs required)');
      }
      const normalizedIds = [];
      const seen = new Set();
      for (const rawId of videoIds) {
        const id = validateId(rawId, VIDEO_ID_RE, 'videoId');
        if (!seen.has(id)) {
          seen.add(id);
          normalizedIds.push(id);
        }
      }
      const requestedFields = normalizeFields(fields, ALLOWED_VIDEO_FIELDS, DEFAULT_VIDEO_FIELDS, 'video fields');
      const finalFields = requestedFields.includes('id') ? requestedFields : Object.freeze(['id', ...requestedFields]);

      const data = await apiRequest('POST', TIKTOK_VIDEO_QUERY_PATH, {
        queryParams: { fields: finalFields.join(',') },
        jsonBody: { filters: { video_ids: normalizedIds } },
      });
      const videosRaw = data.videos ?? [];
      if (!Array.isArray(videosRaw) || videosRaw.length > normalizedIds.length) {
        throw new TypeError('Invalid TikTok Social video query response');
      }
      const allowedSet = new Set(normalizedIds);
      const mapped = videosRaw.map((row) => {
        const item = mapVideo(row);
        if (!allowedSet.has(item.id)) {
          throw new TypeError('TikTok Social video query returned unrequested video ID');
        }
        return item;
      });
      return Object.freeze({
        ...scope,
        provenance,
        videos: Object.freeze(mapped),
      });
    },
  });
}

// Official TikTok Developer Webhook signature:
// Header `TikTok-Signature`: `t=<unix_seconds>,s=<hmac_sha256_hex>`
// Signed payload: `${t}.${rawBody}` using client_secret (HMAC-SHA256 hex), constant-time verified.
function computeTikTokWebhookSignature(rawBody, timestampSec, clientSecret) {
  const rawBuffer = Buffer.isBuffer(rawBody)
    ? rawBody
    : typeof rawBody === 'string'
      ? Buffer.from(rawBody, 'utf8')
      : null;
  if (!rawBuffer) throw new TypeError('Invalid TikTok Social webhook rawBody');

  const tsText = typeof timestampSec === 'number' && Number.isSafeInteger(timestampSec)
    ? String(timestampSec)
    : typeof timestampSec === 'string'
      ? timestampSec.trim()
      : '';
  if (!TIMESTAMP_SEC_RE.test(tsText)) {
    throw new TypeError('Invalid TikTok Social webhook timestamp');
  }
  const secret = requireText(clientSecret, 'clientSecret', 512);
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(tsText + '.', 'utf8');
  hmac.update(rawBuffer);
  return `t=${tsText},s=${hmac.digest('hex')}`;
}

function parseTikTokSignatureHeader(headerValue) {
  if (typeof headerValue !== 'string' || !headerValue.trim() || headerValue.length > 512) {
    return null;
  }
  let timestampText = null;
  let signatureHex = null;
  const parts = headerValue.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) return null;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key === 't') {
      if (timestampText !== null || !TIMESTAMP_SEC_RE.test(val)) return null;
      timestampText = val;
    } else if (key === 's') {
      if (signatureHex !== null || !HEX_SHA256_RE.test(val)) return null;
      signatureHex = val;
    } else {
      return null;
    }
  }
  if (!timestampText || !signatureHex) return null;
  const epochSec = Number(timestampText);
  if (!Number.isSafeInteger(epochSec) || epochSec < 1) return null;
  return { timestampText, epochMs: epochSec * 1000, signatureHex };
}

function timingSafeHexEqual(expectedHex, actualHex) {
  const left = Buffer.from(expectedHex.toLowerCase(), 'ascii');
  const right = Buffer.from(actualHex.toLowerCase(), 'ascii');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function verifyTikTokWebhookSignature(rawBody, signatureHeader, clientSecret) {
  const parsed = parseTikTokSignatureHeader(signatureHeader);
  if (!parsed) return false;
  try {
    const expectedHeader = computeTikTokWebhookSignature(rawBody, parsed.timestampText, clientSecret);
    const expectedParsed = parseTikTokSignatureHeader(expectedHeader);
    if (!expectedParsed) return false;
    return timingSafeHexEqual(expectedParsed.signatureHex, parsed.signatureHex);
  } catch {
    return false;
  }
}

function verifyAndParseTikTokSocialWebhookEvent(rawBodyInput, signatureHeader, route, options = {}) {
  const rawBuffer = Buffer.isBuffer(rawBodyInput)
    ? rawBodyInput
    : typeof rawBodyInput === 'string'
      ? Buffer.from(rawBodyInput, 'utf8')
      : null;
  if (!rawBuffer || rawBuffer.length === 0 || rawBuffer.length > MAX_WEBHOOK_BYTES) {
    throw new TypeError('Invalid TikTok Social webhook payload size');
  }

  const tenantId = requireText(route?.tenantId, 'tenantId', 128);
  const connectionId = requireText(route?.connectionId, 'connectionId', 128);
  const expectedClientKey = validateId(route?.clientKey, CLIENT_KEY_RE, 'clientKey');
  const expectedOpenId = route?.openId == null ? null : validateId(route.openId, OPEN_ID_RE, 'openId');
  const clientSecret = requireText(route?.clientSecret, 'clientSecret', 512);

  const parsedHeader = parseTikTokSignatureHeader(signatureHeader);
  if (!parsedHeader || !verifyTikTokWebhookSignature(rawBuffer, signatureHeader, clientSecret)) {
    const denied = new Error('TikTok Social webhook signature verification failed');
    denied.code = '42501';
    throw denied;
  }

  const replayWindowSec = Number.isSafeInteger(options.replayWindowSeconds) && options.replayWindowSeconds > 0
    ? options.replayWindowSeconds
    : DEFAULT_REPLAY_WINDOW_SECONDS;
  const currentMs = nowMs(options.now);
  if (Math.abs(currentMs - parsedHeader.epochMs) > replayWindowSec * 1000) {
    throw new TypeError('TikTok Social webhook timestamp outside replay window');
  }

  let payload;
  try {
    payload = JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    throw new TypeError('Invalid TikTok Social webhook JSON');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Invalid TikTok Social webhook payload');
  }

  const payloadClientKey = validateId(payload.client_key, CLIENT_KEY_RE, 'client_key');
  if (payloadClientKey !== expectedClientKey) {
    const denied = new Error('TikTok Social webhook client_key mismatch');
    denied.code = '42501';
    throw denied;
  }

  const eventName = requireText(payload.event, 'event', 64);
  if (!EVENT_NAME_RE.test(eventName) || !ALLOWED_TIKTOK_SOCIAL_WEBHOOK_EVENTS.has(eventName)) {
    throw new TypeError('Unsupported TikTok Social webhook event');
  }

  const userOpenId = payload.user_openid == null ? null : validateId(payload.user_openid, OPEN_ID_RE, 'user_openid');
  if (expectedOpenId && userOpenId !== expectedOpenId) {
    const denied = new Error('TikTok Social webhook user_openid scope mismatch');
    denied.code = '42501';
    throw denied;
  }

  const createTimeSec = optionalNonNegativeInt(payload.create_time);
  const eventTimeMs = createTimeSec !== null ? createTimeSec * 1000 : parsedHeader.epochMs;
  const payloadHash = crypto.createHash('sha256').update(rawBuffer).digest('hex');
  const dedupKey = `tiktok_social:${expectedClientKey}:${userOpenId ?? 'app'}:${eventName}:${parsedHeader.timestampText}:${payloadHash.slice(0, 16)}`;

  return Object.freeze({
    tenantId,
    connectionId,
    provider: 'tiktok_social',
    sourceName: 'tiktok_social',
    clientKey: expectedClientKey,
    openId: userOpenId,
    eventName,
    eventTime: new Date(eventTimeMs).toISOString(),
    signatureTime: new Date(parsedHeader.epochMs).toISOString(),
    dedupKey,
    payloadSha256: payloadHash,
  });
}

module.exports = {
  OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT,
  ALLOWED_READ_SCOPES,
  ALLOWED_PROFILE_FIELDS,
  ALLOWED_VIDEO_FIELDS,
  ALLOWED_TIKTOK_SOCIAL_WEBHOOK_EVENTS,
  generatePkceVerifier,
  computePkceChallenge,
  evaluateTikTokSocialReadiness,
  createTikTokSocialOAuthAuthorizationUrl,
  exchangeTikTokSocialCode,
  refreshTikTokSocialToken,
  createTikTokSocialReader,
  computeTikTokWebhookSignature,
  verifyTikTokWebhookSignature,
  verifyAndParseTikTokSocialWebhookEvent,
};
