'use strict';

const crypto = require('node:crypto');
const { readTransport, readFailure } = require('./read-contract');

const METRICS = ['account_id', 'account_currency', 'date_start', 'date_stop', 'spend', 'impressions', 'clicks',
  'actions', 'action_values'];

const GRAPH_ORIGIN = 'https://graph.facebook.com';
const GRAPH_ID_RE = /^\d{1,32}$/;
const MAX_ENTITY_ROWS = 100;
const MAX_WEBHOOK_BYTES = 262_144;
const SHA256_SIG_RE = /^sha256=([0-9a-fA-F]{64})$/;

// Official Meta Graph API error codes mapped to MarCom error categories without leaking upstream details.
// 190: invalid/expired OAuth access token; 10/200-299: permission denied; 102: session error;
// 4/17/32/613/80000/80001/80002/80004: application/user/page/ad-account rate limit.
const META_AUTH_ERROR_CODES = new Set([10, 102, 190, 200, 294]);
const META_RATE_LIMIT_ERROR_CODES = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80004]);

const ALLOWED_WEBHOOK_OBJECTS = new Set(['page', 'instagram', 'ad_account']);

function accountId(value) {
  const id = String(value ?? '').replace(/^act_/, '');
  if (!/^\d+$/.test(id)) throw new TypeError('Invalid Meta account ID');
  return id;
}

function entityId(value, label) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!GRAPH_ID_RE.test(raw)) throw new TypeError('Invalid Meta ' + label + ' ID');
  return raw;
}

function optionalText(value, max = 512) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
}

function metric(value, whole = false) {
  if (value == null) return null;
  const decimal = String(value);
  if (!(whole ? /^\d{1,19}$/ : /^\d{1,18}(\.\d{1,6})?$/).test(decimal)) {
    throw new TypeError('Invalid Meta metric');
  }
  if (whole && BigInt(decimal) > 9223372036854775807n) throw new TypeError('Invalid Meta count');
  return decimal;
}

function purchase(rows) {
  if (rows == null) return null;
  if (!Array.isArray(rows)) throw new TypeError('Invalid Meta action metric');
  const purchases = rows.filter(row => row.action_type === 'omni_purchase');
  if (purchases.length > 1) throw new TypeError('Ambiguous Meta purchase metric');
  return metric(purchases[0]?.value);
}

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(day + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === day;
}

function mapMetaDaily(row, scope, account, day) {
  if (!validDay(day) || row.date_start !== day || row.date_stop !== day ||
      accountId(row.account_id) !== account.id || !/^[A-Z]{3}$/.test(row.account_currency) ||
      row.account_currency !== account.currency) {
    throw new TypeError('Meta report does not match the authorized account and day');
  }
  return {
    tenantId: scope.tenantId,
    connectionId: scope.connectionId,
    provider: 'meta',
    sourceName: 'meta',
    accountId: account.id,
    sourceDate: day,
    sourceTimezone: account.timezone,
    currency: account.currency,
    spend: metric(row.spend),
    impressions: metric(row.impressions, true),
    clicks: metric(row.clicks, true),
    platformConversions: purchase(row.actions),
    platformValue: purchase(row.action_values),
  };
}

function classifyMetaFailure(error) {
  const apiError = error?.details?.error;
  const code = Number.isSafeInteger(apiError?.code) ? apiError.code : null;
  if (code !== null) {
    if (META_RATE_LIMIT_ERROR_CODES.has(code)) {
      return readFailure('Meta', { category: 'rate_limit' });
    }
    if (META_AUTH_ERROR_CODES.has(code) || (code >= 200 && code <= 299)) {
      return readFailure('Meta', { code: '42501' });
    }
  }
  return readFailure('Meta', error);
}

function assertValidCredentials(credentials) {
  if (typeof credentials === 'string') {
    if (!credentials.trim()) throw new TypeError('A scoped Meta read connection is required');
    return { accessToken: credentials };
  }
  if (!credentials || typeof credentials !== 'object' || typeof credentials.accessToken !== 'string' || !credentials.accessToken.trim()) {
    throw new TypeError('A scoped Meta read connection is required');
  }
  const hasAppId = credentials.appId != null && credentials.appId !== '';
  const hasAppSecret = credentials.appSecret != null && credentials.appSecret !== '';
  if (hasAppId !== hasAppSecret) {
    throw new TypeError('Meta appId and appSecret must be provided together');
  }
  if (hasAppId) {
    if (typeof credentials.appId !== 'string' || !GRAPH_ID_RE.test(credentials.appId.trim())) {
      throw new TypeError('Invalid Meta appId');
    }
    if (typeof credentials.appSecret !== 'string' || !credentials.appSecret.trim()) {
      throw new TypeError('Invalid Meta appSecret');
    }
    return {
      accessToken: credentials.accessToken,
      appId: credentials.appId.trim(),
      appSecret: credentials.appSecret,
    };
  }
  return { accessToken: credentials.accessToken };
}

function parseScopedIds(values, label) {
  if (values == null) return new Set();
  if (!Array.isArray(values)) throw new TypeError('Invalid Meta scoped ' + label + ' list');
  const ids = new Set();
  for (const item of values) {
    const raw = typeof item === 'object' && item !== null ? item.id : item;
    ids.add(entityId(raw, label));
  }
  return ids;
}

function parseScope(scope) {
  if (!scope?.tenantId || !scope.connectionId || !Array.isArray(scope.accounts) || !scope.accounts.length) {
    throw new TypeError('A scoped Meta read connection is required');
  }
  const trusted = { tenantId: scope.tenantId, connectionId: scope.connectionId };
  const accounts = new Map();
  for (const account of scope.accounts) {
    const id = accountId(account.id);
    if (!/^[A-Z]{3}$/.test(account.currency) || typeof account.timezone !== 'string' || !account.timezone || accounts.has(id)) {
      throw new TypeError('Account currency and timezone are required');
    }
    new Intl.DateTimeFormat('en', { timeZone: account.timezone });
    accounts.set(id, { id, currency: account.currency, timezone: account.timezone });
  }
  const pageIds = parseScopedIds(scope.pageIds, 'page');
  const instagramAccountIds = parseScopedIds(scope.instagramAccountIds, 'instagram account');
  return { trusted, accounts, pageIds, instagramAccountIds };
}

/**
 * Inspect a Meta access token via Graph /debug_token using server-side app credentials.
 * Never returns raw tokens, app secrets, or upstream error payloads.
 */
async function inspectMetaToken(scope, credentials, fetchImpl = fetch) {
  const { trusted } = parseScope(scope);
  const creds = assertValidCredentials(credentials);
  if (!creds.appId || !creds.appSecret) {
    throw new TypeError('Meta token inspection requires appId and appSecret');
  }
  const { MetaGraphClient, DEFAULT_GRAPH_VERSION } = await import('@adport/provider-meta');
  let requests = 0;
  const client = new MetaGraphClient(creds, DEFAULT_GRAPH_VERSION, (input, options = {}) => {
    const url = new URL(input);
    if (url.origin !== GRAPH_ORIGIN || url.username || url.password ||
        url.pathname !== '/' + DEFAULT_GRAPH_VERSION + '/debug_token' ||
        (options.method ?? 'GET') !== 'GET' || ++requests > 1) {
      throw new Error('Meta request outside read scope or request budget');
    }
    return readTransport(fetchImpl, input, options, true);
  });
  let result;
  try {
    result = await client.debugToken();
  } catch (error) {
    throw classifyMetaFailure(error);
  }
  if (!result || typeof result.isValid !== 'boolean') {
    throw readFailure('Meta', new TypeError('Meta token inspection returned no status'));
  }
  const expiresAt = Number.isSafeInteger(result.expiresAt) && result.expiresAt > 0
    ? new Date(result.expiresAt * 1000).toISOString()
    : null;
  const scopes = Array.isArray(result.scopes)
    ? [...new Set(result.scopes.filter(s => typeof s === 'string' && /^[a-z0-9_.:-]+$/i.test(s)))].sort()
    : [];
  return {
    tenantId: trusted.tenantId,
    connectionId: trusted.connectionId,
    provider: 'meta',
    isValid: result.isValid,
    expiresAt,
    neverExpires: result.expiresAt === 0,
    scopes,
  };
}

/**
 * Exchange a short-lived Meta user token for a long-lived token via Graph /oauth/access_token.
 * Strictly read-credential lifecycle only; never logs or leaks secrets in thrown errors.
 */
async function exchangeMetaLongLivedToken(scope, credentials, fetchImpl = fetch) {
  const { trusted } = parseScope(scope);
  const creds = assertValidCredentials(credentials);
  if (!creds.appId || !creds.appSecret) {
    throw new TypeError('Meta token exchange requires appId and appSecret');
  }
  const { DEFAULT_GRAPH_VERSION } = await import('@adport/provider-meta');
  const url = new URL(GRAPH_ORIGIN + '/' + DEFAULT_GRAPH_VERSION + '/oauth/access_token');
  url.searchParams.set('grant_type', 'fb_exchange_token');
  url.searchParams.set('client_id', creds.appId);
  url.searchParams.set('client_secret', creds.appSecret);
  url.searchParams.set('fb_exchange_token', creds.accessToken);

  let payload;
  try {
    const response = await readTransport(fetchImpl, url.toString(), { method: 'GET' }, true);
    const raw = await response.text();
    payload = raw ? JSON.parse(raw) : {};
    if (!response.ok || payload?.error) {
      throw classifyMetaFailure({ details: payload });
    }
  } catch (error) {
    if (error?.message === 'Adport Meta read failed') throw error;
    throw classifyMetaFailure(error);
  }

  if (typeof payload?.access_token !== 'string' || !payload.access_token.trim()) {
    throw readFailure('Meta', new TypeError('Meta token exchange returned no access token'));
  }
  const expiresInSeconds = Number.isSafeInteger(payload.expires_in) && payload.expires_in > 0
    ? payload.expires_in
    : null;
  return {
    tenantId: trusted.tenantId,
    connectionId: trusted.connectionId,
    provider: 'meta',
    accessToken: payload.access_token,
    tokenType: optionalText(payload.token_type, 32) ?? 'bearer',
    expiresInSeconds,
    expiresAt: expiresInSeconds !== null ? new Date(Date.now() + expiresInSeconds * 1000).toISOString() : null,
  };
}

function verifyMetaWebhookSignature(rawBody, signatureHeader, appSecret) {
  if (typeof appSecret !== 'string' || !appSecret.trim()) {
    throw new TypeError('Meta webhook appSecret is required');
  }
  const buffer = Buffer.isBuffer(rawBody)
    ? rawBody
    : (typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : null);
  if (!buffer || buffer.length === 0 || buffer.length > MAX_WEBHOOK_BYTES) {
    throw new TypeError('Meta webhook payload size is invalid');
  }
  if (typeof signatureHeader !== 'string') {
    const err = new Error('Missing Meta webhook signature');
    err.code = '42501';
    throw err;
  }
  const match = signatureHeader.trim().match(SHA256_SIG_RE);
  if (!match) {
    const err = new Error('Malformed Meta webhook signature');
    err.code = '42501';
    throw err;
  }
  const expectedHex = crypto.createHmac('sha256', appSecret).update(buffer).digest('hex');
  const expected = Buffer.from(expectedHex, 'hex');
  const provided = Buffer.from(match[1].toLowerCase(), 'hex');
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    const err = new Error('Invalid Meta webhook signature');
    err.code = '42501';
    throw err;
  }
  return buffer;
}

/**
 * Verify X-Hub-Signature-256 HMAC and normalize Meta Ads/Pages/Instagram webhook entries
 * strictly against an authorized tenant/connection asset allowlist.
 * Unlisted assets are rejected fail-closed so cross-tenant events cannot leak across tenants.
 */
function normalizeMetaWebhookEvent(scope, rawBody, signatureHeader, appSecret) {
  const { trusted, accounts, pageIds, instagramAccountIds } = parseScope(scope);
  const buffer = verifyMetaWebhookSignature(rawBody, signatureHeader, appSecret);

  let payload;
  try {
    payload = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new TypeError('Invalid Meta webhook JSON payload');
  }
  if (!payload || typeof payload !== 'object' || !ALLOWED_WEBHOOK_OBJECTS.has(payload.object) ||
      !Array.isArray(payload.entry) || payload.entry.length === 0 || payload.entry.length > 50) {
    throw new TypeError('Unsupported Meta webhook envelope');
  }

  const objectType = payload.object;
  const events = [];
  for (const entry of payload.entry) {
    if (!entry || typeof entry !== 'object') throw new TypeError('Invalid Meta webhook entry');
    const rawId = objectType === 'ad_account' ? accountId(entry.id) : entityId(entry.id, objectType);
    const allowed = objectType === 'ad_account'
      ? accounts.has(rawId)
      : objectType === 'page'
        ? pageIds.has(rawId)
        : instagramAccountIds.has(rawId);
    if (!allowed) {
      const err = new Error('Meta webhook asset outside authorized tenant scope');
      err.code = '42501';
      throw err;
    }

    const entryTime = Number.isSafeInteger(entry.time) && entry.time > 0
      ? new Date(entry.time * 1000).toISOString()
      : null;
    if (!entryTime) throw new TypeError('Invalid Meta webhook entry timestamp');

    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    if (changes.length === 0 || changes.length > 50) {
      throw new TypeError('Invalid Meta webhook changes list');
    }
    for (let idx = 0; idx < changes.length; idx++) {
      const change = changes[idx];
      const field = optionalText(change?.field, 64);
      if (!field || !/^[a-z0-9_]+$/i.test(field)) {
        throw new TypeError('Invalid Meta webhook change field');
      }
      const value = change.value && typeof change.value === 'object' ? change.value : {};
      const itemId = optionalText(value.leadgen_id ?? value.comment_id ?? value.media_id ?? value.post_id ?? value.id ?? '', 64);
      const dedupBasis = `${trusted.tenantId}:${trusted.connectionId}:${objectType}:${rawId}:${entry.time}:${field}:${itemId ?? idx}`;
      const eventId = crypto.createHash('sha256').update(dedupBasis).digest('hex');
      events.push({
        tenantId: trusted.tenantId,
        connectionId: trusted.connectionId,
        provider: 'meta',
        objectType,
        assetId: rawId,
        field,
        eventTime: entryTime,
        externalItemId: itemId,
        idempotencyKey: eventId,
      });
    }
  }
  return events;
}

async function createMetaRuntime(scope, accessTokenOrCredentials, fetchImpl = fetch) {
  const { trusted, accounts, pageIds, instagramAccountIds } = parseScope(scope);
  const creds = assertValidCredentials(accessTokenOrCredentials);
  const { MetaAdsProvider, MetaGraphClient, DEFAULT_GRAPH_VERSION } = await import('@adport/provider-meta');

  function makeClient(allowedPaths, maxRequests = 10, authEndpoint = false) {
    const allowedSet = new Set(Array.isArray(allowedPaths) ? allowedPaths : [allowedPaths]);
    let requests = 0;
    return new MetaGraphClient(creds, DEFAULT_GRAPH_VERSION, (input, options = {}) => {
      const url = new URL(input);
      const prefix = '/' + DEFAULT_GRAPH_VERSION + '/';
      const relPath = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
      if (url.origin !== GRAPH_ORIGIN || url.username || url.password ||
          !allowedSet.has(relPath) ||
          (options.method ?? 'GET') !== 'GET' || ++requests > maxRequests) {
        throw new Error('Meta request outside read scope or request budget');
      }
      return readTransport(fetchImpl, input, options, authEndpoint);
    });
  }

  function provider(allowedPaths, options = {}) {
    const client = makeClient(allowedPaths, options.maxRequests ?? 10, options.authEndpoint ?? false);
    return new MetaAdsProvider(client, options.selectedPageIds);
  }

  function selected(id) {
    const account = accounts.get(accountId(id));
    if (!account) throw new Error('Account outside authorized connection scope');
    return account;
  }

  function selectedPage(id) {
    const pid = entityId(id, 'page');
    if (!pageIds.has(pid)) throw new Error('Meta Page outside authorized connection scope');
    return pid;
  }

  function selectedInstagram(id) {
    const igId = entityId(id, 'instagram account');
    if (!instagramAccountIds.has(igId)) throw new Error('Instagram account outside authorized connection scope');
    return igId;
  }

  async function read(operation) {
    try {
      return await operation();
    } catch (error) {
      throw classifyMetaFailure(error);
    }
  }

  return { trusted, accounts, pageIds, creds, makeClient, provider, selected, selectedPage, selectedInstagram, read };
}

// Called by a server worker with a vault-resolved read credential and an allowlisted account scope.
async function createAdportMetaReader(scope, accessTokenOrCredentials, fetchImpl = fetch) {
  const { trusted, accounts, provider, selected, read } = await createMetaRuntime(scope, accessTokenOrCredentials, fetchImpl);

  return Object.freeze({
    async listAccounts() {
      const rows = await read(() => provider('me/adaccounts').listAccounts());
      return rows.map(row => ({ ...row, id: accountId(row.id) }))
        .filter(row => accounts.has(row.id) && row.currency === accounts.get(row.id).currency)
        .map(row => ({ id: row.id, name: row.name, status: row.status, ...accounts.get(row.id) }));
    },
    async listCampaigns(id) {
      const account = selected(id);
      const result = await read(() => provider('act_' + account.id + '/campaigns')
        .listCampaigns({ account_id: account.id, limit: MAX_ENTITY_ROWS }));
      return result.campaigns.map(row => ({ id: row.id, accountId: account.id, name: row.name, status: row.status }));
    },
    async readCampaign(id, campaignId) {
      const account = selected(id);
      if (!GRAPH_ID_RE.test(campaignId)) throw new TypeError('Invalid Meta campaign ID');
      const reader = provider('act_' + account.id + '/campaigns');
      const listing = await read(() => reader.listCampaigns({ account_id: account.id, limit: MAX_ENTITY_ROWS }));
      if (!listing.campaigns.some(row => row.id === campaignId)) throw new Error('Campaign outside scoped listing');
      const item = await read(() => provider(campaignId).getCampaign({ account_id: account.id, campaign_id: campaignId }));
      if (item.id !== campaignId) throw new TypeError('Unexpected Meta campaign');
      return { id: item.id, name: item.name, status: item.status, objective: item.objective };
    },
    async readDaily(id, day) {
      const account = selected(id);
      if (!validDay(day)) throw new TypeError('Expected a calendar date in YYYY-MM-DD format');
      const rows = await read(() => provider('act_' + account.id + '/insights').insights({
        account_id: account.id, level: 'account', fields: METRICS, limit: 2,
        time_range: { since: day, until: day },
      }));
      if (rows.length > 1) throw new TypeError('Meta returned more than one account/day row');
      return rows.map(row => mapMetaDaily(row, trusted, account, day));
    },
    async readCampaignDaily(id, day) {
      const account = selected(id);
      if (!validDay(day)) throw new TypeError('Expected a completed reporting day');
      const rows = await read(() => provider('act_' + account.id + '/insights').insights({
        account_id: account.id, level: 'campaign',
        fields: [...METRICS, 'campaign_id', 'campaign_name'], limit: MAX_ENTITY_ROWS + 1,
        time_range: { since: day, until: day },
      }));
      if (rows.length > MAX_ENTITY_ROWS) throw new TypeError('Campaign report exceeds the 100 row limit');
      const seen = new Set();
      return rows.map(row => {
        if (typeof row.campaign_id !== 'string' || !GRAPH_ID_RE.test(row.campaign_id) || seen.has(row.campaign_id)) {
          throw new TypeError('Invalid campaign report grain');
        }
        seen.add(row.campaign_id);
        return { ...mapMetaDaily(row, trusted, account, day), campaignId: row.campaign_id,
          name: typeof row.campaign_name === 'string' ? row.campaign_name : null };
      });
    },
  });
}

/**
 * Extended read-only Meta Ads (adset/ad discovery & daily insights), Pages, and Instagram
 * reader built on @adport/provider-meta with identical tenant/asset allowlist and fail-closed guards.
 */
async function createAdportMetaExtendedReader(scope, accessTokenOrCredentials, fetchImpl = fetch) {
  const { trusted, pageIds, creds, makeClient, provider, selected, selectedPage, selectedInstagram, read } =
    await createMetaRuntime(scope, accessTokenOrCredentials, fetchImpl);

  return Object.freeze({
    async listAdSets(id, campaignId = null) {
      const account = selected(id);
      const filterCampaignId = campaignId == null ? null : entityId(campaignId, 'campaign');
      const rows = await read(() => provider('act_' + account.id + '/adsets').apiRead({
        account_id: account.id,
        edge: 'adsets',
        fields: ['id', 'account_id', 'campaign_id', 'name', 'status', 'effective_status', 'daily_budget', 'lifetime_budget'],
        limit: MAX_ENTITY_ROWS + 1,
      }));
      if (!Array.isArray(rows) || rows.length > MAX_ENTITY_ROWS) {
        throw new TypeError('Ad set listing exceeds the 100 row limit');
      }
      const seen = new Set();
      const mapped = [];
      for (const row of rows) {
        const adSetId = entityId(row?.id, 'adset');
        const rowCampaignId = entityId(row?.campaign_id, 'campaign');
        if (row?.account_id != null && accountId(row.account_id) !== account.id) {
          throw new TypeError('Meta returned an ad set outside the authorized account');
        }
        if (seen.has(adSetId)) throw new TypeError('Duplicate Meta ad set ID');
        seen.add(adSetId);
        if (filterCampaignId && rowCampaignId !== filterCampaignId) continue;
        mapped.push({
          id: adSetId,
          accountId: account.id,
          campaignId: rowCampaignId,
          name: optionalText(row?.name, 256),
          status: optionalText(row?.status, 64),
          effectiveStatus: optionalText(row?.effective_status, 64),
          dailyBudgetMinor: metric(row?.daily_budget, true),
          lifetimeBudgetMinor: metric(row?.lifetime_budget, true),
        });
      }
      return mapped;
    },

    async listAds(id, adSetId = null) {
      const account = selected(id);
      const filterAdSetId = adSetId == null ? null : entityId(adSetId, 'adset');
      const rows = await read(() => provider('act_' + account.id + '/ads').apiRead({
        account_id: account.id,
        edge: 'ads',
        fields: ['id', 'account_id', 'campaign_id', 'adset_id', 'name', 'status', 'effective_status'],
        limit: MAX_ENTITY_ROWS + 1,
      }));
      if (!Array.isArray(rows) || rows.length > MAX_ENTITY_ROWS) {
        throw new TypeError('Ad listing exceeds the 100 row limit');
      }
      const seen = new Set();
      const mapped = [];
      for (const row of rows) {
        const adId = entityId(row?.id, 'ad');
        const rowCampaignId = entityId(row?.campaign_id, 'campaign');
        const rowAdSetId = entityId(row?.adset_id, 'adset');
        if (row?.account_id != null && accountId(row.account_id) !== account.id) {
          throw new TypeError('Meta returned an ad outside the authorized account');
        }
        if (seen.has(adId)) throw new TypeError('Duplicate Meta ad ID');
        seen.add(adId);
        if (filterAdSetId && rowAdSetId !== filterAdSetId) continue;
        mapped.push({
          id: adId,
          accountId: account.id,
          campaignId: rowCampaignId,
          adSetId: rowAdSetId,
          name: optionalText(row?.name, 256),
          status: optionalText(row?.status, 64),
          effectiveStatus: optionalText(row?.effective_status, 64),
        });
      }
      return mapped;
    },

    async readAdSetDaily(id, day) {
      const account = selected(id);
      if (!validDay(day)) throw new TypeError('Expected a completed reporting day');
      const rows = await read(() => provider('act_' + account.id + '/insights').insights({
        account_id: account.id,
        level: 'adset',
        fields: [...METRICS, 'campaign_id', 'campaign_name', 'adset_id', 'adset_name'],
        limit: MAX_ENTITY_ROWS + 1,
        time_range: { since: day, until: day },
      }));
      if (rows.length > MAX_ENTITY_ROWS) throw new TypeError('Ad set report exceeds the 100 row limit');
      const seen = new Set();
      return rows.map(row => {
        if (typeof row.adset_id !== 'string' || !GRAPH_ID_RE.test(row.adset_id) ||
            typeof row.campaign_id !== 'string' || !GRAPH_ID_RE.test(row.campaign_id) ||
            seen.has(row.adset_id)) {
          throw new TypeError('Invalid adset report grain');
        }
        seen.add(row.adset_id);
        return {
          ...mapMetaDaily(row, trusted, account, day),
          campaignId: row.campaign_id,
          campaignName: typeof row.campaign_name === 'string' ? row.campaign_name : null,
          adSetId: row.adset_id,
          name: typeof row.adset_name === 'string' ? row.adset_name : null,
        };
      });
    },

    async readAdDaily(id, day) {
      const account = selected(id);
      if (!validDay(day)) throw new TypeError('Expected a completed reporting day');
      const rows = await read(() => provider('act_' + account.id + '/insights').insights({
        account_id: account.id,
        level: 'ad',
        fields: [...METRICS, 'campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'ad_name'],
        limit: MAX_ENTITY_ROWS + 1,
        time_range: { since: day, until: day },
      }));
      if (rows.length > MAX_ENTITY_ROWS) throw new TypeError('Ad report exceeds the 100 row limit');
      const seen = new Set();
      return rows.map(row => {
        if (typeof row.ad_id !== 'string' || !GRAPH_ID_RE.test(row.ad_id) ||
            typeof row.adset_id !== 'string' || !GRAPH_ID_RE.test(row.adset_id) ||
            typeof row.campaign_id !== 'string' || !GRAPH_ID_RE.test(row.campaign_id) ||
            seen.has(row.ad_id)) {
          throw new TypeError('Invalid ad report grain');
        }
        seen.add(row.ad_id);
        return {
          ...mapMetaDaily(row, trusted, account, day),
          campaignId: row.campaign_id,
          campaignName: typeof row.campaign_name === 'string' ? row.campaign_name : null,
          adSetId: row.adset_id,
          adSetName: typeof row.adset_name === 'string' ? row.adset_name : null,
          adId: row.ad_id,
          name: typeof row.ad_name === 'string' ? row.ad_name : null,
        };
      });
    },

    async listPages() {
      if (pageIds.size === 0) return [];
      const rows = await read(() => provider('me/accounts', { selectedPageIds: pageIds }).listPages());
      return rows
        .filter(row => pageIds.has(row.id))
        .map(row => ({
          tenantId: trusted.tenantId,
          connectionId: trusted.connectionId,
          provider: 'meta',
          id: row.id,
          name: row.name,
          category: row.category ?? null,
          tasks: Array.isArray(row.tasks) ? row.tasks.filter(t => typeof t === 'string') : [],
        }));
    },

    async readPageEngagement(pageId, postLimit = 25) {
      const pid = selectedPage(pageId);
      if (!Number.isSafeInteger(postLimit) || postLimit < 1 || postLimit > 100) {
        throw new TypeError('Meta Page post limit must be an integer between 1 and 100');
      }
      const result = await read(() => provider(['me/accounts', pid, pid + '/posts'], { selectedPageIds: pageIds })
        .pageEngagement({ page_id: pid, post_limit: postLimit }));
      if (result.page?.id && String(result.page.id) !== pid) {
        throw new TypeError('Meta returned unexpected Page metadata');
      }
      return {
        tenantId: trusted.tenantId,
        connectionId: trusted.connectionId,
        provider: 'meta',
        page: {
          id: pid,
          name: optionalText(result.page?.name, 256),
          category: optionalText(result.page?.category, 128),
          fanCount: Number.isSafeInteger(result.page?.fan_count) ? result.page.fan_count : null,
          followersCount: Number.isSafeInteger(result.page?.followers_count) ? result.page.followers_count : null,
          talkingAboutCount: Number.isSafeInteger(result.page?.talking_about_count) ? result.page.talking_about_count : null,
        },
        posts: (result.posts ?? []).map(post => ({
          id: optionalText(post.id, 128),
          message: optionalText(post.message, 512),
          createdTime: optionalText(post.created_time, 64),
          permalinkUrl: optionalText(post.permalink_url, 512),
          shares: Number.isSafeInteger(post.shares) ? post.shares : null,
          likes: Number.isSafeInteger(post.likes) ? post.likes : null,
          comments: Number.isSafeInteger(post.comments) ? post.comments : null,
        })),
      };
    },

    async readInstagramProfile(igAccountId) {
      const igId = selectedInstagram(igAccountId);
      const client = makeClient(igId, 2);
      const profile = await read(() => client.get(igId, {
        fields: 'id,username,name,followers_count,follows_count,media_count',
      }));
      if (entityId(profile?.id, 'instagram account') !== igId) {
        throw new TypeError('Meta returned unexpected Instagram account metadata');
      }
      return {
        tenantId: trusted.tenantId,
        connectionId: trusted.connectionId,
        provider: 'meta',
        id: igId,
        username: optionalText(profile.username, 128),
        name: optionalText(profile.name, 256),
        followersCount: Number.isSafeInteger(profile.followers_count) ? profile.followers_count : null,
        followsCount: Number.isSafeInteger(profile.follows_count) ? profile.follows_count : null,
        mediaCount: Number.isSafeInteger(profile.media_count) ? profile.media_count : null,
      };
    },

    async readInstagramMedia(igAccountId, limit = 25) {
      const igId = selectedInstagram(igAccountId);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new TypeError('Instagram media limit must be an integer between 1 and 100');
      }
      const client = makeClient(igId + '/media', 4);
      const rows = await read(() => client.getPaged(igId + '/media', {
        fields: 'id,media_type,permalink,timestamp,like_count,comments_count',
        limit: String(Math.min(limit, 50)),
      }, limit));
      const seen = new Set();
      return rows.map(row => {
        const mediaId = entityId(row?.id, 'instagram media');
        if (seen.has(mediaId)) throw new TypeError('Duplicate Instagram media ID');
        seen.add(mediaId);
        return {
          tenantId: trusted.tenantId,
          connectionId: trusted.connectionId,
          provider: 'meta',
          instagramAccountId: igId,
          id: mediaId,
          mediaType: optionalText(row?.media_type, 32),
          permalink: optionalText(row?.permalink, 512),
          timestamp: optionalText(row?.timestamp, 64),
          likeCount: Number.isSafeInteger(row?.like_count) ? row.like_count : null,
          commentsCount: Number.isSafeInteger(row?.comments_count) ? row.comments_count : null,
        };
      });
    },

    async inspectToken() {
      return inspectMetaToken(scope, creds, fetchImpl);
    },
  });
}

module.exports = {
  createAdportMetaReader,
  createAdportMetaExtendedReader,
  inspectMetaToken,
  exchangeMetaLongLivedToken,
  verifyMetaWebhookSignature,
  normalizeMetaWebhookEvent,
};
