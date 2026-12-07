const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');

const {
  GRAPH_ORIGIN,
  GRAPH_VERSION,
  REQUIRED_READ_SCOPES,
  MetaSocialError,
  evaluateMetaSocialReadiness,
  classifyMetaGraphError,
  createMetaSocialReader,
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
  createMetaWebhookProcessor,
} = require('../social/meta_social');

const SCOPE = {
  tenantId: 'tenant-marcom',
  connectionId: 'conn-meta-social-1',
  graphVersion: 'v25.0',
  grantedScopes: [...REQUIRED_READ_SCOPES],
  pages: [
    {
      pageId: '100200300400',
      instagramBusinessAccountId: '17841400001234567',
      timezone: 'Asia/Ho_Chi_Minh',
    },
  ],
};

function signRawBody(rawBody, secret) {
  const buf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  return 'sha256=' + crypto.createHmac('sha256', secret).update(buf).digest('hex');
}

test('readiness evaluates required scopes, vault refs, v25 graph version and rejects raw secrets or write scopes', () => {
  const ready = evaluateMetaSocialReadiness({
    ...SCOPE,
    vaultRefs: {
      accessTokenRef: 'vault://tenants/tenant-marcom/meta_social/access_token',
      appSecretRef: 'vault://tenants/tenant-marcom/meta_social/app_secret',
      webhookVerifyTokenRef: 'vault://tenants/tenant-marcom/meta_social/verify_token',
    },
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.graphOrigin, GRAPH_ORIGIN);
  assert.equal(ready.graphVersion, GRAPH_VERSION);
  assert.deepEqual(ready.missingScopes, []);
  assert.deepEqual(ready.forbiddenScopes, []);
  assert.deepEqual(ready.missingVaultRefs, []);
  assert.deepEqual(ready.invalidVaultRefs, []);

  const blocked = evaluateMetaSocialReadiness({
    tenantId: 'tenant-marcom',
    connectionId: 'conn-meta-social-1',
    graphVersion: 'v21.0',
    pages: [{ pageId: '100200300400' }],
    grantedScopes: ['pages_show_list', 'pages_manage_posts'],
    vaultRefs: {
      accessTokenRef: 'plain-secret-not-a-vault-ref',
    },
    accessToken: 'raw-token-disallowed',
  });
  assert.equal(blocked.ready, false);
  assert.equal(blocked.status, 'blocked');
  assert.ok(blocked.reasons.includes('unsupported_graph_version'));
  assert.ok(blocked.reasons.includes('missing_required_scopes'));
  assert.ok(blocked.reasons.includes('forbidden_write_scope_present'));
  assert.ok(blocked.reasons.includes('missing_vault_refs'));
  assert.ok(blocked.reasons.includes('invalid_vault_ref_format'));
  assert.ok(blocked.reasons.includes('raw_secret_disallowed_in_readiness'));
  assert.deepEqual(blocked.forbiddenScopes, ['pages_manage_posts']);
});

test('GET-only v25 Graph reader reads allowlisted Pages, IG profile, media, account and media insights', async () => {
  const calls = [];
  const fixtures = {
    '/v25.0/me/accounts': {
      data: [
        {
          id: '100200300400',
          name: 'MarCom Official',
          category: 'Retail',
          fan_count: 1500,
          followers_count: 1820,
          instagram_business_account: { id: '17841400001234567', username: 'marcom_official' },
        },
        {
          id: '999999999999',
          name: 'Unauthorized Page',
          category: 'Other',
          fan_count: 50,
        },
      ],
    },
    '/v25.0/100200300400': {
      id: '100200300400',
      name: 'MarCom Official',
      category: 'Retail',
      fan_count: 1500,
      followers_count: null,
      instagram_business_account: { id: '17841400001234567', username: 'marcom_official' },
    },
    '/v25.0/100200300400/insights': {
      data: [
        {
          name: 'page_impressions_unique',
          period: 'day',
          values: [{ value: 420, end_time: '2026-12-01T08:00:00+0000' }],
        },
        {
          name: 'page_post_engagements',
          period: 'day',
          values: [{ value: null, end_time: '2026-12-01T08:00:00+0000' }],
        },
      ],
    },
    '/v25.0/17841400001234567': {
      id: '17841400001234567',
      username: 'marcom_official',
      name: 'MarCom IG',
      account_type: 'BUSINESS',
      followers_count: 9500,
      follows_count: 120,
      media_count: 88,
    },
    '/v25.0/17841400001234567/media': {
      data: [
        {
          id: '18000111222333444',
          media_type: 'IMAGE',
          media_product_type: 'FEED',
          permalink: 'https://www.instagram.com/p/fixture1/',
          timestamp: '2026-12-01T10:15:00+0000',
          like_count: 310,
          comments_count: 14,
        },
      ],
      paging: { cursors: { after: 'cursor-page-2' }, next: 'https://graph.facebook.com/v25.0/17841400001234567/media?after=cursor-page-2' },
    },
    '/v25.0/17841400001234567/insights': {
      data: [
        {
          name: 'reach',
          period: 'day',
          values: [{ value: 1250, end_time: '2026-12-01T08:00:00+0000' }],
        },
      ],
    },
    '/v25.0/18000111222333444': {
      id: '18000111222333444',
      owner: { id: '17841400001234567' },
    },
    '/v25.0/18000111222333444/insights': {
      data: [
        { name: 'reach', period: 'lifetime', values: [{ value: 890 }] },
        { name: 'saved', period: 'lifetime', values: [{ value: 42 }] },
      ],
    },
  };

  const reader = createMetaSocialReader(SCOPE, { accessToken: 'synthetic-bearer-token' }, async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.ok(url.pathname.startsWith('/v25.0/'));
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, 'Bearer synthetic-bearer-token');
    assert.equal(url.searchParams.get('access_token'), null);
    calls.push(url.pathname);
    const body = fixtures[url.pathname];
    assert.ok(body, `Unexpected path ${url.pathname}`);
    return Response.json(body);
  });

  const pages = await reader.listPages();
  assert.equal(pages.length, 1);
  assert.equal(pages[0].pageId, '100200300400');
  assert.equal(pages[0].instagramBusinessAccountId, '17841400001234567');

  const page = await reader.readPage('100200300400');
  assert.equal(page.fanCount, '1500');
  assert.equal(page.followersCount, null);

  const pageInsights = await reader.readPageInsights('100200300400', {
    since: '2026-12-01',
    until: '2026-12-01',
    metrics: ['page_impressions_unique', 'page_post_engagements', 'page_views_total'],
  });
  assert.equal(pageInsights.metrics[0].values[0].value, '420');
  assert.equal(pageInsights.metrics[1].values[0].value, null);
  assert.deepEqual(pageInsights.metrics[2].values, []);

  const igProfile = await reader.readInstagramProfile('17841400001234567');
  assert.equal(igProfile.username, 'marcom_official');
  assert.equal(igProfile.followersCount, '9500');

  const mediaPage = await reader.listInstagramMedia('17841400001234567', { limit: 10 });
  assert.equal(mediaPage.records.length, 1);
  assert.equal(mediaPage.records[0].mediaId, '18000111222333444');
  assert.equal(mediaPage.records[0].publishedAt, '2026-12-01T10:15:00.000Z');
  assert.equal(mediaPage.nextCursor, 'cursor-page-2');

  const igAccountInsights = await reader.readInstagramAccountInsights('17841400001234567', {
    since: '2026-12-01',
    until: '2026-12-01',
    metrics: ['reach', 'views'],
  });
  assert.equal(igAccountInsights.metrics[0].values[0].value, '1250');
  assert.deepEqual(igAccountInsights.metrics[1].values, []);

  const mediaInsights = await reader.readInstagramMediaInsights('17841400001234567', '18000111222333444', {
    metrics: ['reach', 'saved'],
  });
  assert.equal(mediaInsights.metrics[0].values[0].value, '890');
  assert.equal(mediaInsights.metrics[1].values[0].value, '42');
  assert.equal(reader.requestCount, calls.length);
  assert.deepEqual(Object.keys(reader), [
    'requestCount',
    'listPages',
    'readPage',
    'readPageInsights',
    'readInstagramProfile',
    'listInstagramMedia',
    'readInstagramAccountInsights',
    'readInstagramMediaInsights',
  ]);
});

test('reader enforces scope allowlist, owner check, request budget, and classifies Graph errors', async () => {
  let fetched = 0;
  const reader = createMetaSocialReader(
    SCOPE,
    { accessToken: 'synthetic-token' },
    async (input) => {
      fetched++;
      const url = new URL(input);
      if (url.pathname === '/v25.0/18000999888777666') {
        return Response.json({ id: '18000999888777666', owner: { id: '99999999999999999' } });
      }
      return Response.json({ data: [] });
    },
    { maxTotalRequests: 2 },
  );

  await assert.rejects(
    reader.readPage('999999999999'),
    err => err instanceof MetaSocialError && err.category === 'scope_error' && err.code === '42501',
  );
  await assert.rejects(
    reader.readInstagramProfile('99999999999999999'),
    err => err instanceof MetaSocialError && err.category === 'scope_error' && err.code === '42501',
  );
  await assert.rejects(
    reader.readPageInsights('100200300400', { since: '2026-12-01', until: '2026-12-01', metrics: ['not_allowed_metric'] }),
    err => err instanceof MetaSocialError && err.category === 'scope_error' && err.code === '42501',
  );
  assert.equal(fetched, 0);

  await assert.rejects(
    reader.readInstagramMediaInsights('17841400001234567', '18000999888777666'),
    err => err instanceof MetaSocialError && err.category === 'scope_error' && err.code === '42501',
  );
  assert.equal(fetched, 1);

  await reader.listPages();
  assert.equal(fetched, 2);

  await assert.rejects(
    reader.listPages(),
    err => err instanceof MetaSocialError && err.category === 'budget_exceeded' && err.retryable === false,
  );
  assert.equal(fetched, 2);

  assert.throws(
    () => createMetaSocialReader({ ...SCOPE, grantedScopes: [...REQUIRED_READ_SCOPES, 'instagram_content_publish'] }, { accessToken: 't' }, async () => Response.json({})),
    err => err instanceof MetaSocialError && err.category === 'scope_error' && err.code === '42501',
  );

  const authErr = classifyMetaGraphError({ status: 401, graphError: { code: 190 } });
  assert.equal(authErr.category, 'auth_error');
  assert.equal(authErr.code, '42501');
  assert.equal(authErr.retryable, false);

  const scopeErr = classifyMetaGraphError({ status: 403, graphError: { code: 200 } });
  assert.equal(scopeErr.category, 'scope_error');
  assert.equal(scopeErr.code, '42501');

  const rateErr = classifyMetaGraphError({ status: 400, graphError: { code: 613 } });
  assert.equal(rateErr.category, 'rate_limit');
  assert.equal(rateErr.retryable, true);

  const upstreamErr = classifyMetaGraphError({ status: 503, graphError: { code: 2 } });
  assert.equal(upstreamErr.category, 'transient_upstream');
  assert.equal(upstreamErr.retryable, true);

  const badReqErr = classifyMetaGraphError({ status: 400, graphError: { code: 100 } });
  assert.equal(badReqErr.category, 'invalid_request');
  assert.equal(badReqErr.retryable, false);
});

test('webhook verifies hub.challenge and raw-body X-Hub-Signature-256 HMAC', () => {
  const verifyToken = 'synthetic-verify-token-v1';
  const appSecret = 'synthetic-app-secret-v1';

  const okChallenge = verifyMetaWebhookChallenge(
    { 'hub.mode': 'subscribe', 'hub.verify_token': verifyToken, 'hub.challenge': '1158201444' },
    verifyToken,
  );
  assert.equal(okChallenge.verified, true);
  assert.equal(okChallenge.status, 200);
  assert.equal(okChallenge.challenge, '1158201444');

  const badToken = verifyMetaWebhookChallenge(
    { 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong-token', 'hub.challenge': '1158201444' },
    verifyToken,
  );
  assert.equal(badToken.verified, false);
  assert.equal(badToken.status, 403);
  assert.equal(badToken.reason, 'verify_token_mismatch');

  const badChallenge = verifyMetaWebhookChallenge(
    { 'hub.mode': 'subscribe', 'hub.verify_token': verifyToken, 'hub.challenge': '<script>alert(1)</script>' },
    verifyToken,
  );
  assert.equal(badChallenge.verified, false);
  assert.equal(badChallenge.status, 400);
  assert.equal(badChallenge.reason, 'invalid_hub_challenge');

  const rawBytes = Buffer.from('{"object":"page","entry":[{"id":"100200300400","time":1796601600,"changes":[]}]}', 'utf8');
  const validSig = signRawBody(rawBytes, appSecret);
  assert.equal(verifyMetaWebhookSignature(rawBytes, validSig, appSecret).verified, true);

  // Whitespace mutation on raw body invalidates HMAC even if JSON semantics match
  const reserialized = Buffer.from('{ "object": "page", "entry": [ { "id": "100200300400", "time": 1796601600, "changes": [] } ] }', 'utf8');
  const mutatedCheck = verifyMetaWebhookSignature(reserialized, validSig, appSecret);
  assert.equal(mutatedCheck.verified, false);
  assert.equal(mutatedCheck.reason, 'signature_mismatch');

  assert.equal(verifyMetaWebhookSignature(rawBytes, 'sha1=deadbeef', appSecret).reason, 'malformed_signature');
  assert.equal(verifyMetaWebhookSignature(rawBytes, null, appSecret).reason, 'missing_signature');
});

test('webhook processor enforces replay window, deduplication, allowlist, and PII-safe normalization', () => {
  const fixedNowMs = Date.parse('2026-12-07T00:00:00.000Z');
  const fixedNowSec = Math.floor(fixedNowMs / 1000);
  const appSecret = 'synthetic-webhook-secret';
  const verifyToken = 'synthetic-webhook-verify';

  const processor = createMetaWebhookProcessor(
    SCOPE,
    { appSecret, webhookVerifyToken: verifyToken, piiHashSalt: 'synthetic-tenant-salt' },
    { now: () => fixedNowMs, maxEventAgeSeconds: 300, maxFutureSkewSeconds: 60 },
  );

  const payload = {
    object: 'page',
    entry: [
      {
        id: '100200300400',
        time: fixedNowSec - 20,
        changes: [
          {
            field: 'feed',
            value: {
              item: 'comment',
              verb: 'add',
              post_id: '100200300400_555666777',
              comment_id: '555666777_888999',
              from: { id: '200030004000', name: 'Nguyen Van A' },
              message: 'Phone 0901234567 email user@example.com',
            },
          },
          {
            field: 'messages',
            value: { message: 'Private DM should be rejected by allowlist' },
          },
        ],
      },
      {
        id: '999999999999',
        time: fixedNowSec - 10,
        changes: [{ field: 'feed', value: { item: 'post', verb: 'add', post_id: '999_1' } }],
      },
      {
        id: '100200300400',
        time: fixedNowSec - 600,
        changes: [{ field: 'feed', value: { item: 'post', verb: 'add', post_id: '100200300400_old' } }],
      },
    ],
  };

  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const headers = { 'X-Hub-Signature-256': signRawBody(rawBody, appSecret) };

  const first = processor.processDelivery({ rawBody, headers });
  assert.equal(first.verified, true);
  assert.equal(first.status, 200);
  assert.equal(first.accepted.length, 1);
  assert.equal(first.duplicates.length, 0);
  assert.equal(first.rejected.length, 3);
  assert.deepEqual(first.rejected.map(r => r.reason), [
    'unallowlisted_field',
    'unallowlisted_asset',
    'replay_window_expired',
  ]);

  const normalized = first.accepted[0];
  assert.equal(normalized.tenantId, SCOPE.tenantId);
  assert.equal(normalized.connectionId, SCOPE.connectionId);
  assert.equal(normalized.assetId, '100200300400');
  assert.equal(normalized.field, 'feed');
  assert.equal(normalized.item, 'comment');
  assert.equal(normalized.verb, 'add');
  assert.equal(normalized.targetId, '100200300400_555666777');
  assert.equal(normalized.objectId, '555666777_888999');
  assert.equal(normalized.piiRedacted, true);
  assert.match(normalized.actorHash, /^[0-9a-f]{32}$/);

  // Ensure raw PII (sender name, raw sender id, free-text message, phone, email) never appears in normalized output
  const serialized = JSON.stringify(normalized);
  assert.ok(!serialized.includes('Nguyen Van A'));
  assert.ok(!serialized.includes('200030004000'));
  assert.ok(!serialized.includes('0901234567'));
  assert.ok(!serialized.includes('user@example.com'));

  // Exact replay within window is deduplicated
  const replay = processor.processDelivery({ rawBody, headers });
  assert.equal(replay.verified, true);
  assert.equal(replay.accepted.length, 0);
  assert.equal(replay.duplicates.length, 1);
  assert.equal(replay.duplicates[0].eventId, normalized.eventId);

  // Instagram story_insights normalization retains numeric metrics and leaves absent metrics null
  const igPayload = {
    object: 'instagram',
    entry: [
      {
        id: '17841400001234567',
        time: fixedNowSec - 5,
        changes: [
          {
            field: 'story_insights',
            value: {
              media_id: '18000555666777888',
              impressions: 540,
              reach: 480,
              replies: 3,
            },
          },
        ],
      },
    ],
  };
  const igRaw = Buffer.from(JSON.stringify(igPayload), 'utf8');
  const igRes = processor.processDelivery({
    rawBody: igRaw,
    headers: { 'x-hub-signature-256': signRawBody(igRaw, appSecret) },
  });
  assert.equal(igRes.status, 200);
  assert.equal(igRes.accepted.length, 1);
  assert.deepEqual(igRes.accepted[0].metrics, {
    impressions: '540',
    reach: '480',
    replies: '3',
    exits: null,
    taps_forward: null,
    taps_back: null,
  });

  // Invalid signature is rejected with 401 before payload parsing
  const badSigRes = processor.processDelivery({
    rawBody: igRaw,
    headers: { 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) },
  });
  assert.equal(badSigRes.verified, false);
  assert.equal(badSigRes.status, 401);
  assert.equal(badSigRes.reason, 'signature_mismatch');
});
