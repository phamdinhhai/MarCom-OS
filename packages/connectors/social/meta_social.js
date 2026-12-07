const crypto = require('node:crypto');

const PROVIDER = 'meta_social';
const GRAPH_ORIGIN = 'https://graph.facebook.com';
const GRAPH_VERSION = 'v25.0';

const REQUIRED_READ_SCOPES = Object.freeze([
  'pages_show_list',
  'pages_read_engagement',
  'instagram_basic',
  'instagram_manage_insights',
]);

const FORBIDDEN_WRITE_SCOPES = Object.freeze([
  'pages_manage_posts',
  'pages_manage_engagement',
  'pages_manage_metadata',
  'pages_messaging',
  'instagram_content_publish',
  'instagram_manage_comments',
  'instagram_manage_messages',
  'ads_management',
]);

const DEFAULT_PAGE_INSIGHT_METRICS = Object.freeze([
  'page_impressions_unique',
  'page_post_engagements',
  'page_views_total',
  'page_follows',
]);

const ALLOWED_PAGE_INSIGHT_METRICS = new Set([
  ...DEFAULT_PAGE_INSIGHT_METRICS,
  'page_daily_follows_unique',
  'page_media_view',
]);

const DEFAULT_IG_ACCOUNT_INSIGHT_METRICS = Object.freeze([
  'reach',
  'views',
  'profile_views',
  'accounts_engaged',
  'total_interactions',
]);

const ALLOWED_IG_ACCOUNT_INSIGHT_METRICS = new Set([
  ...DEFAULT_IG_ACCOUNT_INSIGHT_METRICS,
  'impressions',
  'follows_and_unfollows',
]);

const DEFAULT_IG_MEDIA_INSIGHT_METRICS = Object.freeze([
  'reach',
  'views',
  'likes',
  'comments',
  'shares',
  'saved',
  'total_interactions',
]);

const ALLOWED_IG_MEDIA_INSIGHT_METRICS = new Set([
  ...DEFAULT_IG_MEDIA_INSIGHT_METRICS,
  'impressions',
  'plays',
]);

const ALLOWED_PAGE_PERIODS = new Set(['day', 'week', 'days_28']);
const ALLOWED_IG_ACCOUNT_PERIODS = new Set(['day']);

const ALLOWED_WEBHOOK_FIELDS = Object.freeze({
  page: Object.freeze(['feed', 'ratings', 'mention', 'page_about_story']),
  instagram: Object.freeze(['comments', 'mentions', 'story_insights', 'live_comments']),
});

const ALLOWED_STORY_INSIGHT_METRICS = Object.freeze([
  'impressions',
  'reach',
  'replies',
  'exits',
  'taps_forward',
  'taps_back',
]);

const RATE_LIMIT_GRAPH_CODES = new Set([4, 17, 32, 613, 80001, 80004]);
const AUTH_GRAPH_CODES = new Set([102, 190]);
const TRANSIENT_GRAPH_CODES = new Set([1, 2]);

const VAULT_REF_PATTERN = /^(vault|kms|secrets?):\/\/[A-Za-z0-9._/:-]{3,256}$/;
const META_ID_PATTERN = /^\d{1,32}$/;
const SAFE_OBJECT_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const GRAPH_VERSION_PATTERN = /^v25\.\d+$/;
const HUB_CHALLENGE_PATTERN = /^[A-Za-z0-9._-]{1,256}$/;
const SIGNATURE_256_PATTERN = /^sha256=([0-9a-f]{64})$/i;

const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024;
const MAX_WEBHOOK_ENTRIES = 50;
const MAX_WEBHOOK_CHANGES_PER_ENTRY = 100;

class MetaSocialError extends Error {
  constructor(message, { category, code = null, retryable = false, status = null, graphCode = null } = {}) {
    super(message);
    this.name = 'MetaSocialError';
    this.provider = PROVIDER;
    this.category = category ?? 'contract_violation';
    if (code) this.code = code;
    this.retryable = Boolean(retryable);
    if (status != null) this.status = status;
    if (graphCode != null) this.graphCode = graphCode;
  }
}

function nonEmptyText(value, field, maxLen = 128) {
  if (typeof value !== 'string') throw new TypeError(`Missing or invalid ${field}`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) throw new TypeError(`Missing or invalid ${field}`);
  return trimmed;
}

function metaId(value, field = 'Meta ID') {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TypeError(`Invalid ${field}`);
  }
  const text = String(value ?? '').trim();
  if (!META_ID_PATTERN.test(text)) throw new TypeError(`Invalid ${field}`);
  return text;
}

function optionalSafeId(value) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  return SAFE_OBJECT_ID_PATTERN.test(text) ? text : null;
}

function validateGraphVersion(version = GRAPH_VERSION) {
  if (typeof version !== 'string' || !GRAPH_VERSION_PATTERN.test(version)) {
    throw new TypeError('Meta Graph version must be v25.x (e.g. v25.0)');
  }
  return version;
}

function validateTimezone(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || !value || /^[+-]/.test(value)) {
    throw new TypeError('IANA timezone required');
  }
  return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
}

function validateCalendarDay(value, field = 'date') {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError(`Expected ${field} in YYYY-MM-DD format`);
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`Invalid calendar ${field}`);
  }
  return parsed;
}

function validateDateRange(since, until, maxDays = 31) {
  const start = validateCalendarDay(since, 'since');
  const end = validateCalendarDay(until, 'until');
  if (end.valueOf() < start.valueOf()) {
    throw new TypeError('Insight date range must satisfy since <= until');
  }
  const days = Math.floor((end.valueOf() - start.valueOf()) / 86_400_000) + 1;
  if (days > maxDays) {
    throw new TypeError(`Insight date range cannot exceed ${maxDays} days`);
  }
  return { since, until };
}

function normalizeCount(value) {
  if (value == null) return null;
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new MetaSocialError('Invalid Meta integer metric', { category: 'contract_violation' });
  }
  const text = String(value);
  if (!/^\d{1,19}$/.test(text) || BigInt(text) > 9223372036854775807n) {
    throw new MetaSocialError('Invalid Meta integer metric', { category: 'contract_violation' });
  }
  return text;
}

function normalizeMetricValue(value) {
  if (value == null) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new MetaSocialError('Invalid Meta insight metric value', { category: 'contract_violation' });
    }
    return String(value);
  }
  if (typeof value === 'string') {
    if (!/^\d{1,18}(\.\d{1,6})?$/.test(value)) {
      throw new MetaSocialError('Invalid Meta insight metric value', { category: 'contract_violation' });
    }
    return value;
  }
  throw new MetaSocialError('Invalid Meta insight metric value', { category: 'contract_violation' });
}

function normalizeIsoTimestamp(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new MetaSocialError('Missing Meta timestamp', { category: 'contract_violation' });
  }
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    throw new MetaSocialError('Meta timestamp must include timezone', { category: 'contract_violation' });
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new MetaSocialError('Invalid Meta timestamp', { category: 'contract_violation' });
  }
  return new Date(parsed).toISOString();
}

function isVaultRef(value) {
  return typeof value === 'string' && VAULT_REF_PATTERN.test(value) && !value.includes('..');
}

function normalizeScope(scope) {
  if (!scope || typeof scope !== 'object') {
    throw new TypeError('A scoped Meta social connection is required');
  }
  const tenantId = nonEmptyText(scope.tenantId, 'tenantId');
  const connectionId = nonEmptyText(scope.connectionId, 'connectionId');
  const graphVersion = validateGraphVersion(scope.graphVersion ?? GRAPH_VERSION);

  if (!Array.isArray(scope.pages) || scope.pages.length === 0) {
    throw new TypeError('At least one allowlisted Meta Page is required');
  }

  const pagesById = new Map();
  const igToPage = new Map();

  for (const entry of scope.pages) {
    if (!entry || typeof entry !== 'object') {
      throw new TypeError('Invalid allowlisted Meta Page entry');
    }
    const pageId = metaId(entry.pageId, 'pageId');
    if (pagesById.has(pageId)) {
      throw new TypeError('Duplicate allowlisted Meta pageId');
    }
    const instagramBusinessAccountId = entry.instagramBusinessAccountId == null
      ? null
      : metaId(entry.instagramBusinessAccountId, 'instagramBusinessAccountId');
    if (instagramBusinessAccountId && igToPage.has(instagramBusinessAccountId)) {
      throw new TypeError('Duplicate allowlisted Instagram Business account ID');
    }
    const timezone = validateTimezone(entry.timezone ?? null);
    const record = Object.freeze({ pageId, instagramBusinessAccountId, timezone });
    pagesById.set(pageId, record);
    if (instagramBusinessAccountId) {
      igToPage.set(instagramBusinessAccountId, record);
    }
  }

  const grantedScopes = Array.isArray(scope.grantedScopes)
    ? [...new Set(scope.grantedScopes.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean))]
    : [];

  return Object.freeze({
    tenantId,
    connectionId,
    graphVersion,
    pagesById,
    igToPage,
    grantedScopes: Object.freeze(grantedScopes),
  });
}

function evaluateMetaSocialReadiness(config = {}) {
  const reasons = [];
  const webhooksEnabled = config.webhooksEnabled !== false;

  let tenantId = null;
  let connectionId = null;
  try {
    tenantId = nonEmptyText(config.tenantId, 'tenantId');
  } catch {
    reasons.push('missing_tenant_id');
  }
  try {
    connectionId = nonEmptyText(config.connectionId, 'connectionId');
  } catch {
    reasons.push('missing_connection_id');
  }

  let graphVersion = GRAPH_VERSION;
  try {
    graphVersion = validateGraphVersion(config.graphVersion ?? GRAPH_VERSION);
  } catch {
    graphVersion = String(config.graphVersion ?? '');
    reasons.push('unsupported_graph_version');
  }

  const allowlistedPageIds = [];
  const allowlistedIgAccountIds = [];
  if (!Array.isArray(config.pages) || config.pages.length === 0) {
    reasons.push('missing_allowlisted_pages');
  } else {
    const seenPages = new Set();
    const seenIg = new Set();
    let invalidAsset = false;
    for (const entry of config.pages) {
      try {
        const pid = metaId(entry?.pageId, 'pageId');
        if (seenPages.has(pid)) invalidAsset = true;
        seenPages.add(pid);
        allowlistedPageIds.push(pid);
        if (entry?.instagramBusinessAccountId != null) {
          const igId = metaId(entry.instagramBusinessAccountId, 'instagramBusinessAccountId');
          if (seenIg.has(igId)) invalidAsset = true;
          seenIg.add(igId);
          allowlistedIgAccountIds.push(igId);
        }
        if (entry?.timezone != null) validateTimezone(entry.timezone);
      } catch {
        invalidAsset = true;
      }
    }
    if (invalidAsset) reasons.push('invalid_allowlisted_assets');
  }

  const grantedScopes = Array.isArray(config.grantedScopes)
    ? [...new Set(config.grantedScopes.filter(s => typeof s === 'string').map(s => s.trim()).filter(Boolean))]
    : [];
  const grantedSet = new Set(grantedScopes);
  const missingScopes = REQUIRED_READ_SCOPES.filter(scope => !grantedSet.has(scope));
  const forbiddenScopes = FORBIDDEN_WRITE_SCOPES.filter(scope => grantedSet.has(scope));
  if (missingScopes.length > 0) reasons.push('missing_required_scopes');
  if (forbiddenScopes.length > 0) reasons.push('forbidden_write_scope_present');

  const requiredVaultRefs = webhooksEnabled
    ? ['accessTokenRef', 'appSecretRef', 'webhookVerifyTokenRef']
    : ['accessTokenRef'];
  const vaultRefs = config.vaultRefs && typeof config.vaultRefs === 'object' ? config.vaultRefs : {};
  const presentVaultRefs = [];
  const missingVaultRefs = [];
  const invalidVaultRefs = [];

  for (const key of requiredVaultRefs) {
    const value = vaultRefs[key];
    if (value == null || value === '') {
      missingVaultRefs.push(key);
    } else if (!isVaultRef(value)) {
      invalidVaultRefs.push(key);
    } else {
      presentVaultRefs.push(key);
    }
  }

  if (missingVaultRefs.length > 0) reasons.push('missing_vault_refs');
  if (invalidVaultRefs.length > 0) reasons.push('invalid_vault_ref_format');

  if (config.credentials || config.accessToken || config.appSecret || config.webhookVerifyToken) {
    reasons.push('raw_secret_disallowed_in_readiness');
  }

  const ready = reasons.length === 0;
  return Object.freeze({
    provider: PROVIDER,
    mode: 'read_only',
    graphOrigin: GRAPH_ORIGIN,
    graphVersion,
    ready,
    status: ready ? 'ready' : 'blocked',
    tenantId,
    connectionId,
    allowlistedPageIds: Object.freeze(allowlistedPageIds),
    allowlistedIgAccountIds: Object.freeze(allowlistedIgAccountIds),
    requiredScopes: REQUIRED_READ_SCOPES,
    grantedScopes: Object.freeze(grantedScopes),
    missingScopes: Object.freeze(missingScopes),
    forbiddenScopes: Object.freeze(forbiddenScopes),
    requiredVaultRefs: Object.freeze(requiredVaultRefs),
    presentVaultRefs: Object.freeze(presentVaultRefs),
    missingVaultRefs: Object.freeze(missingVaultRefs),
    invalidVaultRefs: Object.freeze(invalidVaultRefs),
    reasons: Object.freeze(reasons),
  });
}

function classifyMetaGraphError({ status = null, graphError = null, cause = null } = {}) {
  if (cause instanceof MetaSocialError) return cause;

  const graphCode = Number.isInteger(graphError?.code) ? graphError.code : null;

  if (status === 429 || (graphCode !== null && RATE_LIMIT_GRAPH_CODES.has(graphCode))) {
    return new MetaSocialError('Meta Graph rate limit exceeded', {
      category: 'rate_limit',
      retryable: true,
      status,
      graphCode,
    });
  }

  if (graphCode !== null && (graphCode === 10 || (graphCode >= 200 && graphCode <= 299))) {
    return new MetaSocialError('Meta Graph permission scope rejected', {
      category: 'scope_error',
      code: '42501',
      retryable: false,
      status,
      graphCode,
    });
  }

  if (status === 401 || status === 403 || (graphCode !== null && AUTH_GRAPH_CODES.has(graphCode))) {
    return new MetaSocialError('Meta Graph authentication rejected', {
      category: 'auth_error',
      code: '42501',
      retryable: false,
      status,
      graphCode,
    });
  }

  if (
    (status !== null && status >= 500) ||
    (graphCode !== null && TRANSIENT_GRAPH_CODES.has(graphCode)) ||
    cause?.name === 'TimeoutError' ||
    cause?.name === 'AbortError'
  ) {
    return new MetaSocialError('Meta Graph temporary upstream error', {
      category: 'transient_upstream',
      retryable: true,
      status,
      graphCode,
    });
  }

  if (status === 400 || status === 404 || graphCode === 100 || graphCode === 803) {
    return new MetaSocialError('Meta Graph rejected invalid read request', {
      category: 'invalid_request',
      retryable: false,
      status,
      graphCode,
    });
  }

  return new MetaSocialError('Meta Graph read failed', {
    category: 'contract_violation',
    retryable: false,
    status,
    graphCode,
  });
}

function assertScopesGranted(grantedSet, requiredScopes) {
  const missing = requiredScopes.filter(scope => !grantedSet.has(scope));
  if (missing.length > 0) {
    throw new MetaSocialError(`Missing required Meta read scope: ${missing.join(', ')}`, {
      category: 'scope_error',
      code: '42501',
      retryable: false,
    });
  }
}

function assertAllowedMetrics(requested, allowedSet, fallback, label) {
  const list = requested == null ? [...fallback] : requested;
  if (!Array.isArray(list) || list.length === 0 || list.length > 20) {
    throw new TypeError(`Invalid ${label} metrics list`);
  }
  const unique = [...new Set(list)];
  for (const name of unique) {
    if (typeof name !== 'string' || !allowedSet.has(name)) {
      throw new MetaSocialError(`Disallowed ${label} metric`, {
        category: 'scope_error',
        code: '42501',
        retryable: false,
      });
    }
  }
  return unique;
}

function normalizePageRecord(row, trusted, scopedPage) {
  if (!row || typeof row !== 'object' || metaId(row.id, 'page id') !== scopedPage.pageId) {
    throw new MetaSocialError('Meta Page payload does not match authorized page', {
      category: 'contract_violation',
    });
  }
  const returnedIgId = row.instagram_business_account?.id == null
    ? null
    : metaId(row.instagram_business_account.id, 'instagram_business_account.id');

  if (scopedPage.instagramBusinessAccountId && returnedIgId && returnedIgId !== scopedPage.instagramBusinessAccountId) {
    throw new MetaSocialError('Meta Page linked Instagram Business account mismatch', {
      category: 'scope_error',
      code: '42501',
    });
  }

  return Object.freeze({
    tenantId: trusted.tenantId,
    connectionId: trusted.connectionId,
    provider: PROVIDER,
    pageId: scopedPage.pageId,
    name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null,
    category: typeof row.category === 'string' && row.category.trim() ? row.category.trim() : null,
    fanCount: normalizeCount(row.fan_count),
    followersCount: normalizeCount(row.followers_count),
    instagramBusinessAccountId: scopedPage.instagramBusinessAccountId ? returnedIgId : null,
    instagramUsername: scopedPage.instagramBusinessAccountId && typeof row.instagram_business_account?.username === 'string'
      ? row.instagram_business_account.username.trim() || null
      : null,
  });
}

function normalizeInsightRows(rows, allowedMetrics) {
  if (!Array.isArray(rows)) {
    throw new MetaSocialError('Missing Meta insights data array', { category: 'contract_violation' });
  }
  const allowed = new Set(allowedMetrics);
  const byMetric = new Map();

  for (const entry of rows) {
    if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string' || !allowed.has(entry.name)) {
      throw new MetaSocialError('Unexpected Meta insight metric in response', { category: 'contract_violation' });
    }
    const values = Array.isArray(entry.values)
      ? entry.values.map(point => Object.freeze({
        endTime: point?.end_time == null ? null : normalizeIsoTimestamp(point.end_time),
        value: normalizeMetricValue(point?.value),
      }))
      : [Object.freeze({ endTime: null, value: normalizeMetricValue(entry.total_value?.value) })];

    byMetric.set(entry.name, Object.freeze({
      name: entry.name,
      period: typeof entry.period === 'string' ? entry.period : null,
      values: Object.freeze(values),
    }));
  }

  return Object.freeze(
    allowedMetrics.map(name => byMetric.get(name) ?? Object.freeze({
      name,
      period: null,
      values: Object.freeze([]),
    })),
  );
}

function createMetaSocialReader(scopeInput, credentials, fetchImpl = fetch, options = {}) {
  const scope = normalizeScope(scopeInput);

  if (!credentials || typeof credentials.accessToken !== 'string' || !credentials.accessToken.trim()) {
    throw new TypeError('Meta social reader requires a vault-resolved access token');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('A fetch implementation is required');
  }

  const grantedSet = new Set(scope.grantedScopes);
  const forbidden = FORBIDDEN_WRITE_SCOPES.filter(s => grantedSet.has(s));
  if (forbidden.length > 0) {
    throw new MetaSocialError('Read-only Meta social reader rejects write scopes', {
      category: 'scope_error',
      code: '42501',
    });
  }

  const maxRequestsPerCall = options.maxRequestsPerCall ?? 5;
  const maxTotalRequests = options.maxTotalRequests ?? 50;
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (!Number.isSafeInteger(maxRequestsPerCall) || maxRequestsPerCall < 1 || maxRequestsPerCall > 10) {
    throw new TypeError('maxRequestsPerCall must be an integer between 1 and 10');
  }
  if (!Number.isSafeInteger(maxTotalRequests) || maxTotalRequests < 1 || maxTotalRequests > 200) {
    throw new TypeError('maxTotalRequests must be an integer between 1 and 200');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000) {
    throw new TypeError('timeoutMs must be an integer between 100 and 30000');
  }

  const trusted = Object.freeze({
    tenantId: scope.tenantId,
    connectionId: scope.connectionId,
  });

  let totalRequests = 0;

  function createCallBudget() {
    let callRequests = 0;
    return async function graphGet(expectedPath, params = {}) {
      if (typeof expectedPath !== 'string' || !expectedPath || expectedPath.includes('..') || expectedPath.startsWith('/')) {
        throw new MetaSocialError('Invalid Meta Graph resource path', { category: 'scope_error', code: '42501' });
      }
      if (++callRequests > maxRequestsPerCall || ++totalRequests > maxTotalRequests) {
        throw new MetaSocialError('Meta Graph read request budget exceeded', {
          category: 'budget_exceeded',
          retryable: false,
        });
      }

      const url = new URL(`/${scope.graphVersion}/${expectedPath}`, GRAPH_ORIGIN);
      for (const [key, value] of Object.entries(params)) {
        if (value == null) continue;
        if (key === 'access_token') {
          throw new MetaSocialError('Access token must not be passed in URL query', {
            category: 'scope_error',
            code: '42501',
          });
        }
        url.searchParams.set(key, String(value));
      }

      if (
        url.origin !== GRAPH_ORIGIN ||
        url.username ||
        url.password ||
        url.hash ||
        url.pathname !== `/${scope.graphVersion}/${expectedPath}`
      ) {
        throw new MetaSocialError('Meta Graph request outside origin/version scope', {
          category: 'scope_error',
          code: '42501',
        });
      }

      let response;
      try {
        response = await fetchImpl(url.toString(), {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${credentials.accessToken.trim()}`,
            Accept: 'application/json',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (cause) {
        throw classifyMetaGraphError({ cause });
      }

      let body;
      try {
        body = await response.json();
      } catch (cause) {
        if (!response.ok) {
          throw classifyMetaGraphError({ status: response.status, cause });
        }
        throw new MetaSocialError('Meta Graph returned non-JSON response', {
          category: 'contract_violation',
          status: response.status,
        });
      }

      if (!response.ok || body?.error) {
        throw classifyMetaGraphError({
          status: response.status,
          graphError: body?.error ?? null,
        });
      }

      return body;
    };
  }

  function requirePage(id) {
    const pageId = metaId(id, 'pageId');
    const page = scope.pagesById.get(pageId);
    if (!page) {
      throw new MetaSocialError('Meta Page outside authorized connection scope', {
        category: 'scope_error',
        code: '42501',
      });
    }
    return page;
  }

  function requireIgAccount(id) {
    const igId = metaId(id, 'instagramBusinessAccountId');
    const page = scope.igToPage.get(igId);
    if (!page) {
      throw new MetaSocialError('Instagram Business account outside authorized connection scope', {
        category: 'scope_error',
        code: '42501',
      });
    }
    return { igId, page };
  }

  return Object.freeze({
    get requestCount() {
      return totalRequests;
    },

    async listPages({ maxPages = 3 } = {}) {
      assertScopesGranted(grantedSet, ['pages_show_list']);
      if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > maxRequestsPerCall) {
        throw new TypeError('Invalid maxPages budget');
      }
      const graphGet = createCallBudget();
      const found = [];
      const seenPageIds = new Set();
      let after = null;

      for (let pageNo = 1; pageNo <= maxPages; pageNo++) {
        const body = await graphGet('me/accounts', {
          fields: 'id,name,category,fan_count,followers_count,instagram_business_account{id,username}',
          limit: 25,
          ...(after ? { after } : {}),
        });
        if (!Array.isArray(body.data) || body.data.length > 25) {
          throw new MetaSocialError('Invalid Meta Pages listing page', { category: 'contract_violation' });
        }
        for (const row of body.data) {
          const id = metaId(row?.id, 'page id');
          const scopedPage = scope.pagesById.get(id);
          if (!scopedPage || seenPageIds.has(id)) continue;
          seenPageIds.add(id);
          found.push(normalizePageRecord(row, trusted, scopedPage));
        }

        const nextAfter = body.paging?.cursors?.after ?? null;
        const hasNext = Boolean(body.paging?.next && nextAfter);
        if (!hasNext) break;
        if (typeof nextAfter !== 'string' || nextAfter.length > 1024 || nextAfter === after) {
          throw new MetaSocialError('Invalid Meta pagination cursor', { category: 'contract_violation' });
        }
        after = nextAfter;
      }

      return Object.freeze(found);
    },

    async readPage(pageId) {
      assertScopesGranted(grantedSet, ['pages_show_list', 'pages_read_engagement']);
      const scopedPage = requirePage(pageId);
      const graphGet = createCallBudget();
      const body = await graphGet(scopedPage.pageId, {
        fields: 'id,name,category,fan_count,followers_count,instagram_business_account{id,username}',
      });
      return normalizePageRecord(body, trusted, scopedPage);
    },

    async readPageInsights(pageId, { since, until, period = 'day', metrics = DEFAULT_PAGE_INSIGHT_METRICS } = {}) {
      assertScopesGranted(grantedSet, ['pages_show_list', 'pages_read_engagement']);
      const scopedPage = requirePage(pageId);
      const range = validateDateRange(since, until, 31);
      if (!ALLOWED_PAGE_PERIODS.has(period)) {
        throw new TypeError('Unsupported Meta Page insights period');
      }
      const allowedMetrics = assertAllowedMetrics(metrics, ALLOWED_PAGE_INSIGHT_METRICS, DEFAULT_PAGE_INSIGHT_METRICS, 'Page insight');
      const graphGet = createCallBudget();
      const body = await graphGet(`${scopedPage.pageId}/insights`, {
        metric: allowedMetrics.join(','),
        period,
        since: range.since,
        until: range.until,
      });
      return Object.freeze({
        ...trusted,
        provider: PROVIDER,
        pageId: scopedPage.pageId,
        period,
        since: range.since,
        until: range.until,
        metrics: normalizeInsightRows(body.data, allowedMetrics),
      });
    },

    async readInstagramProfile(igAccountId) {
      assertScopesGranted(grantedSet, ['instagram_basic']);
      const { igId, page } = requireIgAccount(igAccountId);
      const graphGet = createCallBudget();
      const body = await graphGet(igId, {
        fields: 'id,username,name,followers_count,follows_count,media_count,account_type',
      });
      if (!body || metaId(body.id, 'Instagram profile id') !== igId) {
        throw new MetaSocialError('Instagram profile does not match authorized account', {
          category: 'contract_violation',
        });
      }
      return Object.freeze({
        ...trusted,
        provider: PROVIDER,
        pageId: page.pageId,
        instagramBusinessAccountId: igId,
        username: typeof body.username === 'string' && body.username.trim() ? body.username.trim() : null,
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null,
        accountType: typeof body.account_type === 'string' && body.account_type.trim() ? body.account_type.trim() : null,
        followersCount: normalizeCount(body.followers_count),
        followsCount: normalizeCount(body.follows_count),
        mediaCount: normalizeCount(body.media_count),
      });
    },

    async listInstagramMedia(igAccountId, { limit = 25, after = null } = {}) {
      assertScopesGranted(grantedSet, ['instagram_basic']);
      const { igId, page } = requireIgAccount(igAccountId);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
        throw new TypeError('Instagram media limit must be between 1 and 50');
      }
      if (after != null && (typeof after !== 'string' || !after || after.length > 1024)) {
        throw new TypeError('Invalid Instagram media pagination cursor');
      }
      const graphGet = createCallBudget();
      const body = await graphGet(`${igId}/media`, {
        fields: 'id,media_type,media_product_type,permalink,timestamp,like_count,comments_count',
        limit,
        ...(after ? { after } : {}),
      });
      if (!Array.isArray(body.data) || body.data.length > limit) {
        throw new MetaSocialError('Invalid Instagram media page', { category: 'contract_violation' });
      }
      const records = body.data.map(item => Object.freeze({
        ...trusted,
        provider: PROVIDER,
        pageId: page.pageId,
        instagramBusinessAccountId: igId,
        mediaId: metaId(item?.id, 'mediaId'),
        mediaType: typeof item.media_type === 'string' ? item.media_type : null,
        mediaProductType: typeof item.media_product_type === 'string' ? item.media_product_type : null,
        permalink: typeof item.permalink === 'string' && item.permalink.startsWith('https://') ? item.permalink : null,
        publishedAt: item.timestamp == null ? null : normalizeIsoTimestamp(item.timestamp),
        likeCount: normalizeCount(item.like_count),
        commentsCount: normalizeCount(item.comments_count),
      }));

      const nextAfter = body.paging?.cursors?.after ?? null;
      const hasNext = Boolean(body.paging?.next && nextAfter);
      if (hasNext && (typeof nextAfter !== 'string' || nextAfter.length > 1024 || nextAfter === after)) {
        throw new MetaSocialError('Invalid Instagram media continuation cursor', { category: 'contract_violation' });
      }

      return Object.freeze({
        records: Object.freeze(records),
        nextCursor: hasNext ? nextAfter : null,
      });
    },

    async readInstagramAccountInsights(igAccountId, { since, until, period = 'day', metrics = DEFAULT_IG_ACCOUNT_INSIGHT_METRICS } = {}) {
      assertScopesGranted(grantedSet, ['instagram_basic', 'instagram_manage_insights']);
      const { igId, page } = requireIgAccount(igAccountId);
      const range = validateDateRange(since, until, 30);
      if (!ALLOWED_IG_ACCOUNT_PERIODS.has(period)) {
        throw new TypeError('Unsupported Instagram account insights period');
      }
      const allowedMetrics = assertAllowedMetrics(metrics, ALLOWED_IG_ACCOUNT_INSIGHT_METRICS, DEFAULT_IG_ACCOUNT_INSIGHT_METRICS, 'Instagram account insight');
      const graphGet = createCallBudget();
      const body = await graphGet(`${igId}/insights`, {
        metric: allowedMetrics.join(','),
        period,
        since: range.since,
        until: range.until,
      });
      return Object.freeze({
        ...trusted,
        provider: PROVIDER,
        pageId: page.pageId,
        instagramBusinessAccountId: igId,
        period,
        since: range.since,
        until: range.until,
        metrics: normalizeInsightRows(body.data, allowedMetrics),
      });
    },

    async readInstagramMediaInsights(igAccountId, mediaIdInput, { metrics = DEFAULT_IG_MEDIA_INSIGHT_METRICS } = {}) {
      assertScopesGranted(grantedSet, ['instagram_basic', 'instagram_manage_insights']);
      const { igId, page } = requireIgAccount(igAccountId);
      const mediaId = metaId(mediaIdInput, 'mediaId');
      const allowedMetrics = assertAllowedMetrics(metrics, ALLOWED_IG_MEDIA_INSIGHT_METRICS, DEFAULT_IG_MEDIA_INSIGHT_METRICS, 'Instagram media insight');
      const graphGet = createCallBudget();

      const ownerCheck = await graphGet(mediaId, { fields: 'id,owner{id}' });
      if (!ownerCheck || metaId(ownerCheck.id, 'mediaId') !== mediaId || metaId(ownerCheck.owner?.id, 'owner.id') !== igId) {
        throw new MetaSocialError('Instagram media does not belong to authorized account', {
          category: 'scope_error',
          code: '42501',
        });
      }

      const body = await graphGet(`${mediaId}/insights`, {
        metric: allowedMetrics.join(','),
      });
      return Object.freeze({
        ...trusted,
        provider: PROVIDER,
        pageId: page.pageId,
        instagramBusinessAccountId: igId,
        mediaId,
        metrics: normalizeInsightRows(body.data, allowedMetrics),
      });
    },
  });
}

function constantTimeStringEqual(left, right) {
  const leftDigest = crypto.createHash('sha256').update(String(left), 'utf8').digest();
  const rightDigest = crypto.createHash('sha256').update(String(right), 'utf8').digest();
  return crypto.timingSafeEqual(leftDigest, rightDigest);
}

function readQueryParam(query, key) {
  if (query instanceof URLSearchParams) return query.get(key);
  if (typeof query === 'string') return new URLSearchParams(query).get(key);
  if (query && typeof query === 'object') {
    const val = query[key];
    return Array.isArray(val) ? val[0] : val;
  }
  return null;
}

function verifyMetaWebhookChallenge(query, expectedVerifyToken) {
  const expected = nonEmptyText(expectedVerifyToken, 'expectedVerifyToken', 512);
  const mode = readQueryParam(query, 'hub.mode');
  const token = readQueryParam(query, 'hub.verify_token');
  const challenge = readQueryParam(query, 'hub.challenge');

  if (mode !== 'subscribe') {
    return Object.freeze({ verified: false, status: 400, reason: 'invalid_hub_mode' });
  }
  if (typeof challenge !== 'string' || !HUB_CHALLENGE_PATTERN.test(challenge)) {
    return Object.freeze({ verified: false, status: 400, reason: 'invalid_hub_challenge' });
  }
  if (typeof token !== 'string' || !token || !constantTimeStringEqual(token, expected)) {
    return Object.freeze({ verified: false, status: 403, reason: 'verify_token_mismatch' });
  }
  return Object.freeze({
    verified: true,
    status: 200,
    challenge,
    contentType: 'text/plain; charset=utf-8',
  });
}

function toRawBuffer(rawBody) {
  if (Buffer.isBuffer(rawBody)) return rawBody;
  if (rawBody instanceof Uint8Array) return Buffer.from(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength);
  if (typeof rawBody === 'string') return Buffer.from(rawBody, 'utf8');
  throw new TypeError('Raw request body Buffer, Uint8Array, or UTF-8 string is required');
}

function verifyMetaWebhookSignature(rawBody, signatureHeader, appSecret) {
  const secret = nonEmptyText(appSecret, 'appSecret', 512);
  const rawBuffer = toRawBuffer(rawBody);

  if (typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
    return Object.freeze({ verified: false, reason: 'missing_signature' });
  }
  const match = SIGNATURE_256_PATTERN.exec(signatureHeader.trim());
  if (!match) {
    return Object.freeze({ verified: false, reason: 'malformed_signature' });
  }

  const provided = Buffer.from(match[1], 'hex');
  const expected = crypto.createHmac('sha256', secret).update(rawBuffer).digest();
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return Object.freeze({ verified: false, reason: 'signature_mismatch' });
  }
  return Object.freeze({ verified: true, algorithm: 'sha256' });
}

function readHeader(headers, name) {
  if (!headers) return null;
  const target = name.toLowerCase();
  if (typeof headers.get === 'function') return headers.get(target);
  if (typeof headers === 'object') {
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === target) {
        return Array.isArray(value) ? value[0] : value;
      }
    }
  }
  return null;
}

function parseEntryUnixSeconds(value) {
  if (!Number.isSafeInteger(value) || value < 1_000_000_000) return null;
  if (value >= 1_000_000_000_000 && value <= 9_999_999_999_999) {
    return Math.floor(value / 1000);
  }
  if (value <= 9_999_999_999) return value;
  return null;
}

function createBoundedDedupStore({ maxEntries = 10_000 } = {}) {
  const entries = new Map();
  return {
    has(key, nowMs) {
      const expiresAt = entries.get(key);
      if (expiresAt == null) return false;
      if (expiresAt <= nowMs) {
        entries.delete(key);
        return false;
      }
      return true;
    },
    add(key, expiresAtMs, nowMs) {
      if (entries.size >= maxEntries) {
        for (const [storedKey, exp] of entries) {
          if (exp <= nowMs || entries.size >= maxEntries) {
            entries.delete(storedKey);
          }
          if (entries.size < maxEntries) break;
        }
      }
      entries.set(key, expiresAtMs);
    },
    get size() {
      return entries.size;
    },
  };
}

function extractSafeStoryMetrics(value) {
  const metrics = {};
  let hasAny = false;
  for (const key of ALLOWED_STORY_INSIGHT_METRICS) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      hasAny = true;
      metrics[key] = value[key] == null ? null : normalizeCount(value[key]);
    } else {
      metrics[key] = null;
    }
  }
  return hasAny ? Object.freeze(metrics) : null;
}

function pseudonymizeActor(fromId, piiHashSalt, tenantId) {
  if (fromId == null || fromId === '') return null;
  const cleanId = optionalSafeId(fromId);
  if (!cleanId) return null;
  return crypto
    .createHmac('sha256', piiHashSalt)
    .update(`${tenantId}:meta_actor:${cleanId}`)
    .digest('hex')
    .slice(0, 32);
}

function createMetaWebhookProcessor(scopeInput, secrets, options = {}) {
  const scope = normalizeScope(scopeInput);
  const appSecret = nonEmptyText(secrets?.appSecret, 'appSecret', 512);
  const verifyToken = nonEmptyText(secrets?.webhookVerifyToken, 'webhookVerifyToken', 512);
  const piiHashSalt = nonEmptyText(secrets?.piiHashSalt ?? appSecret, 'piiHashSalt', 512);

  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const maxEventAgeSeconds = options.maxEventAgeSeconds ?? 300;
  const maxFutureSkewSeconds = options.maxFutureSkewSeconds ?? 60;
  const dedupTtlSeconds = options.dedupTtlSeconds ?? 86_400;
  const dedupStore = options.dedupStore ?? createBoundedDedupStore({ maxEntries: options.maxDedupEntries ?? 10_000 });

  const allowedFields = {
    page: new Set(options.allowedPageFields ?? ALLOWED_WEBHOOK_FIELDS.page),
    instagram: new Set(options.allowedInstagramFields ?? ALLOWED_WEBHOOK_FIELDS.instagram),
  };

  return Object.freeze({
    verifyChallenge(query) {
      return verifyMetaWebhookChallenge(query, verifyToken);
    },

    verifySignature(rawBody, signatureHeader) {
      return verifyMetaWebhookSignature(rawBody, signatureHeader, appSecret);
    },

    processDelivery({ rawBody, headers }) {
      const rawBuffer = toRawBuffer(rawBody);
      if (rawBuffer.byteLength === 0 || rawBuffer.byteLength > MAX_WEBHOOK_BODY_BYTES) {
        return Object.freeze({
          verified: false,
          status: 400,
          reason: 'invalid_body_size',
          accepted: Object.freeze([]),
          duplicates: Object.freeze([]),
          rejected: Object.freeze([]),
        });
      }

      const signatureHeader = readHeader(headers, 'x-hub-signature-256');
      const sigResult = verifyMetaWebhookSignature(rawBuffer, signatureHeader, appSecret);
      if (!sigResult.verified) {
        return Object.freeze({
          verified: false,
          status: 401,
          reason: sigResult.reason,
          accepted: Object.freeze([]),
          duplicates: Object.freeze([]),
          rejected: Object.freeze([]),
        });
      }

      let payload;
      try {
        payload = JSON.parse(rawBuffer.toString('utf8'));
      } catch {
        return Object.freeze({
          verified: true,
          status: 400,
          reason: 'invalid_json',
          accepted: Object.freeze([]),
          duplicates: Object.freeze([]),
          rejected: Object.freeze([]),
        });
      }

      const objectType = payload?.object;
      if (objectType !== 'page' && objectType !== 'instagram') {
        return Object.freeze({
          verified: true,
          status: 400,
          reason: 'unsupported_webhook_object',
          accepted: Object.freeze([]),
          duplicates: Object.freeze([]),
          rejected: Object.freeze([]),
        });
      }

      if (!Array.isArray(payload.entry) || payload.entry.length > MAX_WEBHOOK_ENTRIES) {
        return Object.freeze({
          verified: true,
          status: 400,
          reason: 'invalid_entry_batch',
          accepted: Object.freeze([]),
          duplicates: Object.freeze([]),
          rejected: Object.freeze([]),
        });
      }

      const nowMs = now();
      const nowSec = Math.floor(nowMs / 1000);
      const receivedAt = new Date(nowMs).toISOString();
      const accepted = [];
      const duplicates = [];
      const rejected = [];

      for (const entry of payload.entry) {
        const entryId = typeof entry?.id === 'string' || typeof entry?.id === 'number'
          ? String(entry.id).trim()
          : '';
        const isAllowlisted = objectType === 'page'
          ? META_ID_PATTERN.test(entryId) && scope.pagesById.has(entryId)
          : META_ID_PATTERN.test(entryId) && scope.igToPage.has(entryId);

        if (!isAllowlisted) {
          rejected.push(Object.freeze({ reason: 'unallowlisted_asset', object: objectType, assetId: optionalSafeId(entryId) }));
          continue;
        }

        const entrySeconds = parseEntryUnixSeconds(entry.time);
        if (entrySeconds === null) {
          rejected.push(Object.freeze({ reason: 'invalid_timestamp', object: objectType, assetId: entryId }));
          continue;
        }
        if (nowSec - entrySeconds > maxEventAgeSeconds) {
          rejected.push(Object.freeze({ reason: 'replay_window_expired', object: objectType, assetId: entryId }));
          continue;
        }
        if (entrySeconds - nowSec > maxFutureSkewSeconds) {
          rejected.push(Object.freeze({ reason: 'future_timestamp_skew', object: objectType, assetId: entryId }));
          continue;
        }

        const changes = Array.isArray(entry.changes) ? entry.changes : null;
        if (!changes || changes.length > MAX_WEBHOOK_CHANGES_PER_ENTRY) {
          rejected.push(Object.freeze({ reason: 'invalid_changes_batch', object: objectType, assetId: entryId }));
          continue;
        }

        const occurredAt = new Date(entrySeconds * 1000).toISOString();

        for (const change of changes) {
          const field = typeof change?.field === 'string' ? change.field.trim() : '';
          if (!allowedFields[objectType].has(field)) {
            rejected.push(Object.freeze({
              reason: 'unallowlisted_field',
              object: objectType,
              assetId: entryId,
              field: field || null,
            }));
            continue;
          }

          const val = change.value && typeof change.value === 'object' ? change.value : {};
          const item = typeof val.item === 'string' && SAFE_OBJECT_ID_PATTERN.test(val.item) ? val.item : null;
          const verb = typeof val.verb === 'string' && SAFE_OBJECT_ID_PATTERN.test(val.verb) ? val.verb : null;
          const targetId = optionalSafeId(val.post_id ?? val.media_id ?? val.parent_id ?? val.media?.id);
          const objectId = optionalSafeId(val.comment_id ?? val.reaction_id ?? val.story_id ?? val.id);
          const actorHash = pseudonymizeActor(val.from?.id ?? val.sender_id, piiHashSalt, scope.tenantId);

          let metrics = null;
          if (field === 'story_insights') {
            try {
              metrics = extractSafeStoryMetrics(val);
            } catch {
              rejected.push(Object.freeze({ reason: 'invalid_story_metrics', object: objectType, assetId: entryId, field }));
              continue;
            }
          }

          const dedupMaterial = JSON.stringify([
            scope.tenantId,
            scope.connectionId,
            objectType,
            entryId,
            field,
            entrySeconds,
            item,
            verb,
            targetId,
            objectId,
            actorHash,
            metrics,
          ]);
          const eventId = crypto.createHash('sha256').update(dedupMaterial).digest('hex');

          if (dedupStore.has(eventId, nowMs)) {
            duplicates.push(Object.freeze({ eventId, reason: 'duplicate_event', object: objectType, assetId: entryId, field }));
            continue;
          }

          dedupStore.add(eventId, nowMs + dedupTtlSeconds * 1000, nowMs);
          accepted.push(Object.freeze({
            eventId,
            tenantId: scope.tenantId,
            connectionId: scope.connectionId,
            provider: PROVIDER,
            object: objectType,
            assetId: entryId,
            field,
            item,
            verb,
            targetId,
            objectId,
            actorHash,
            occurredAt,
            receivedAt,
            metrics,
            piiRedacted: true,
          }));
        }
      }

      return Object.freeze({
        verified: true,
        status: 200,
        accepted: Object.freeze(accepted),
        duplicates: Object.freeze(duplicates),
        rejected: Object.freeze(rejected),
      });
    },
  });
}

module.exports = {
  PROVIDER,
  GRAPH_ORIGIN,
  GRAPH_VERSION,
  REQUIRED_READ_SCOPES,
  FORBIDDEN_WRITE_SCOPES,
  DEFAULT_PAGE_INSIGHT_METRICS,
  DEFAULT_IG_ACCOUNT_INSIGHT_METRICS,
  DEFAULT_IG_MEDIA_INSIGHT_METRICS,
  ALLOWED_WEBHOOK_FIELDS,
  MetaSocialError,
  evaluateMetaSocialReadiness,
  classifyMetaGraphError,
  createMetaSocialReader,
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
  createMetaWebhookProcessor,
};
