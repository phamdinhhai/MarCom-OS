'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');

const {
  createAdportMetaReader,
  createAdportMetaExtendedReader,
  inspectMetaToken,
  exchangeMetaLongLivedToken,
  verifyMetaWebhookSignature,
  normalizeMetaWebhookEvent,
} = require('../ads/adport');

const DAY = '2026-12-01';
const TZ = 'Asia/Ho_Chi_Minh';
const BASE_SCOPE = {
  tenantId: 'tenant-meta-a',
  connectionId: 'conn-meta-a',
  accounts: [{ id: '123', currency: 'VND', timezone: TZ }],
  pageIds: ['555001'],
  instagramAccountIds: ['17841400001'],
};

function signWebhook(body, secret) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

test('Meta extended reader covers adset/ad discovery and daily reporting parity with tenant/currency enforcement', async () => {
  const requests = [];
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    requests.push({ path: url.pathname, method: options.method, level: url.searchParams.get('level') });
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(url.origin, 'https://graph.facebook.com');

    if (url.pathname === '/v25.0/act_123/adsets') {
      return Response.json({
        data: [
          {
            id: '7001',
            account_id: '123',
            campaign_id: '456',
            name: 'AdSet Alpha',
            status: 'ACTIVE',
            effective_status: 'ACTIVE',
            daily_budget: '500000',
          },
          {
            id: '7002',
            account_id: '123',
            campaign_id: '457',
            name: 'AdSet Beta',
            status: 'PAUSED',
            effective_status: 'PAUSED',
            lifetime_budget: '2000000',
          },
        ],
      });
    }
    if (url.pathname === '/v25.0/act_123/ads') {
      return Response.json({
        data: [
          {
            id: '8001',
            account_id: '123',
            campaign_id: '456',
            adset_id: '7001',
            name: 'Ad Creative 1',
            status: 'ACTIVE',
            effective_status: 'ACTIVE',
          },
          {
            id: '8002',
            account_id: '123',
            campaign_id: '457',
            adset_id: '7002',
            name: 'Ad Creative 2',
            status: 'PAUSED',
            effective_status: 'PAUSED',
          },
        ],
      });
    }
    if (url.pathname === '/v25.0/act_123/insights') {
      const level = url.searchParams.get('level');
      assert.deepEqual(JSON.parse(url.searchParams.get('time_range')), { since: DAY, until: DAY });
      if (level === 'adset') {
        return Response.json({
          data: [{
            account_id: '123',
            account_currency: 'VND',
            date_start: DAY,
            date_stop: DAY,
            campaign_id: '456',
            campaign_name: 'Campaign A',
            adset_id: '7001',
            adset_name: 'AdSet Alpha',
            spend: '45000.5',
            impressions: '2500',
            clicks: '40',
            actions: [{ action_type: 'omni_purchase', value: '3' }],
            action_values: [{ action_type: 'omni_purchase', value: '900000' }],
          }],
        });
      }
      if (level === 'ad') {
        return Response.json({
          data: [{
            account_id: '123',
            account_currency: 'VND',
            date_start: DAY,
            date_stop: DAY,
            campaign_id: '456',
            campaign_name: 'Campaign A',
            adset_id: '7001',
            adset_name: 'AdSet Alpha',
            ad_id: '8001',
            ad_name: 'Ad Creative 1',
            spend: '12000',
            impressions: '700',
            actions: [],
          }],
        });
      }
    }
    throw new Error('Unexpected route: ' + url.pathname);
  };

  const reader = await createAdportMetaExtendedReader(BASE_SCOPE, 'synthetic-meta-token', fetchImpl);

  const filteredAdSets = await reader.listAdSets('act_123', '456');
  assert.deepEqual(filteredAdSets, [{
    id: '7001',
    accountId: '123',
    campaignId: '456',
    name: 'AdSet Alpha',
    status: 'ACTIVE',
    effectiveStatus: 'ACTIVE',
    dailyBudgetMinor: '500000',
    lifetimeBudgetMinor: null,
  }]);

  const filteredAds = await reader.listAds('123', '7001');
  assert.deepEqual(filteredAds, [{
    id: '8001',
    accountId: '123',
    campaignId: '456',
    adSetId: '7001',
    name: 'Ad Creative 1',
    status: 'ACTIVE',
    effectiveStatus: 'ACTIVE',
  }]);

  const adSetDaily = await reader.readAdSetDaily('123', DAY);
  assert.deepEqual(adSetDaily, [{
    tenantId: 'tenant-meta-a',
    connectionId: 'conn-meta-a',
    provider: 'meta',
    sourceName: 'meta',
    accountId: '123',
    sourceDate: DAY,
    sourceTimezone: TZ,
    currency: 'VND',
    spend: '45000.5',
    impressions: '2500',
    clicks: '40',
    platformConversions: '3',
    platformValue: '900000',
    campaignId: '456',
    campaignName: 'Campaign A',
    adSetId: '7001',
    name: 'AdSet Alpha',
  }]);

  const adDaily = await reader.readAdDaily('123', DAY);
  assert.deepEqual(adDaily, [{
    tenantId: 'tenant-meta-a',
    connectionId: 'conn-meta-a',
    provider: 'meta',
    sourceName: 'meta',
    accountId: '123',
    sourceDate: DAY,
    sourceTimezone: TZ,
    currency: 'VND',
    spend: '12000',
    impressions: '700',
    clicks: null,
    platformConversions: null,
    platformValue: null,
    campaignId: '456',
    campaignName: 'Campaign A',
    adSetId: '7001',
    adSetName: 'AdSet Alpha',
    adId: '8001',
    name: 'Ad Creative 1',
  }]);

  const callsBeforeDenied = requests.length;
  await assert.rejects(reader.listAdSets('999'), /outside authorized/);
  await assert.rejects(reader.listAds('999'), /outside authorized/);
  await assert.rejects(reader.readAdSetDaily('999', DAY), /outside authorized/);
  await assert.rejects(reader.readAdDaily('123', '2026-02-30'), /completed reporting day/);
  assert.equal(requests.length, callsBeforeDenied);
});

test('Meta extended reader rejects duplicate grains, cross-account rows, and mismatched currency on adset/ad insights', async () => {
  let reply = {
    data: [
      { id: '7001', account_id: '999', campaign_id: '456', name: 'Cross Account' },
    ],
  };
  const reader = await createAdportMetaExtendedReader(BASE_SCOPE, 'synthetic-meta-token', async () => Response.json(reply));
  await assert.rejects(reader.listAdSets('123'), /outside the authorized account/);

  reply = {
    data: [
      {
        account_id: '123', account_currency: 'VND', date_start: DAY, date_stop: DAY,
        campaign_id: '456', adset_id: '7001', spend: '10',
      },
      {
        account_id: '123', account_currency: 'VND', date_start: DAY, date_stop: DAY,
        campaign_id: '456', adset_id: '7001', spend: '20',
      },
    ],
  };
  await assert.rejects(reader.readAdSetDaily('123', DAY), /Invalid adset report grain/);

  reply = {
    data: [{
      account_id: '123', account_currency: 'USD', date_start: DAY, date_stop: DAY,
      campaign_id: '456', adset_id: '7001', ad_id: '8001', spend: '10',
    }],
  };
  await assert.rejects(reader.readAdDaily('123', DAY), /does not match/);
});

test('Meta extended reader enforces allowlist on Pages and Instagram profile/media reads without leaking out-of-scope assets', async () => {
  const visited = [];
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    visited.push(url.pathname);
    assert.equal(options.method, 'GET');

    if (url.pathname === '/v25.0/me/accounts') {
      return Response.json({
        data: [
          { id: '555001', name: 'Approved Page', category: 'Retail', tasks: ['ANALYZE', 'ADVERTISE'] },
          { id: '555999', name: 'Other Tenant Page', category: 'Retail', tasks: ['ANALYZE'] },
        ],
      });
    }
    if (url.pathname === '/v25.0/555001') {
      return Response.json({
        id: '555001',
        name: 'Approved Page',
        category: 'Retail',
        fan_count: 1200,
        followers_count: 1450,
        talking_about_count: 85,
      });
    }
    if (url.pathname === '/v25.0/555001/posts') {
      return Response.json({
        data: [{
          id: '555001_100',
          message: 'Launch update',
          created_time: '2026-12-01T08:00:00+0000',
          permalink_url: 'https://facebook.com/555001/posts/100',
          shares: { count: 4 },
          likes: { summary: { total_count: 30 } },
          comments: { summary: { total_count: 5 } },
        }],
      });
    }
    if (url.pathname === '/v25.0/17841400001') {
      return Response.json({
        id: '17841400001',
        username: 'marcom_vn',
        name: 'MarCom Official',
        followers_count: 8400,
        follows_count: 120,
        media_count: 42,
      });
    }
    if (url.pathname === '/v25.0/17841400001/media') {
      return Response.json({
        data: [{
          id: '18000000001',
          media_type: 'IMAGE',
          permalink: 'https://instagram.com/p/fixture1/',
          timestamp: '2026-12-01T09:00:00+0000',
          like_count: 95,
          comments_count: 7,
        }],
      });
    }
    throw new Error('Unexpected Graph route: ' + url.pathname);
  };

  const reader = await createAdportMetaExtendedReader(BASE_SCOPE, 'synthetic-meta-token', fetchImpl);

  assert.deepEqual(await reader.listPages(), [{
    tenantId: 'tenant-meta-a',
    connectionId: 'conn-meta-a',
    provider: 'meta',
    id: '555001',
    name: 'Approved Page',
    category: 'Retail',
    tasks: ['ANALYZE', 'ADVERTISE'],
  }]);

  const engagement = await reader.readPageEngagement('555001', 10);
  assert.equal(engagement.page.id, '555001');
  assert.equal(engagement.page.followersCount, 1450);
  assert.equal(engagement.posts.length, 1);
  assert.equal(engagement.posts[0].likes, 30);

  const igProfile = await reader.readInstagramProfile('17841400001');
  assert.deepEqual(igProfile, {
    tenantId: 'tenant-meta-a',
    connectionId: 'conn-meta-a',
    provider: 'meta',
    id: '17841400001',
    username: 'marcom_vn',
    name: 'MarCom Official',
    followersCount: 8400,
    followsCount: 120,
    mediaCount: 42,
  });

  const igMedia = await reader.readInstagramMedia('17841400001', 10);
  assert.deepEqual(igMedia, [{
    tenantId: 'tenant-meta-a',
    connectionId: 'conn-meta-a',
    provider: 'meta',
    instagramAccountId: '17841400001',
    id: '18000000001',
    mediaType: 'IMAGE',
    permalink: 'https://instagram.com/p/fixture1/',
    timestamp: '2026-12-01T09:00:00+0000',
    likeCount: 95,
    commentsCount: 7,
  }]);

  const callsBeforeDenied = visited.length;
  await assert.rejects(reader.readPageEngagement('555999', 10), /outside authorized/);
  await assert.rejects(reader.readInstagramProfile('17841499999'), /outside authorized/);
  await assert.rejects(reader.readInstagramMedia('17841499999', 10), /outside authorized/);
  await assert.rejects(reader.readPageEngagement('555001', 101), /between 1 and 100/);
  await assert.rejects(reader.readInstagramMedia('17841400001', 0), /between 1 and 100/);
  assert.equal(visited.length, callsBeforeDenied);

  // Empty pageIds scope returns [] with zero network traffic.
  let calledWhenEmpty = false;
  const noPageReader = await createAdportMetaExtendedReader(
    { tenantId: 'tenant-meta-a', connectionId: 'conn-meta-a', accounts: BASE_SCOPE.accounts },
    'synthetic-meta-token',
    async () => { calledWhenEmpty = true; return Response.json({ data: [] }); },
  );
  assert.deepEqual(await noPageReader.listPages(), []);
  assert.equal(calledWhenEmpty, false);
});

test('Meta token lifecycle inspects expiry/scopes via /debug_token and exchanges long-lived tokens without leaking secrets', async () => {
  const secretToken = 'EAAG-secret-short-lived-token';
  const secretAppSecret = 'app-secret-never-leak-999';
  const creds = { accessToken: secretToken, appId: '987654321', appSecret: secretAppSecret };

  const inspected = await inspectMetaToken(BASE_SCOPE, creds, async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(url.pathname, '/v25.0/debug_token');
    assert.equal(options.method, 'GET');
    assert.equal(url.searchParams.get('input_token'), secretToken);
    assert.equal(url.searchParams.get('access_token'), '987654321|' + secretAppSecret);
    return Response.json({
      data: {
        is_valid: true,
        expires_at: 1800000000,
        scopes: ['ads_read', 'pages_show_list', 'ads_read'],
      },
    });
  });
  assert.deepEqual(inspected, {
    tenantId: 'tenant-meta-a',
    connectionId: 'conn-meta-a',
    provider: 'meta',
    isValid: true,
    expiresAt: new Date(1800000000 * 1000).toISOString(),
    neverExpires: false,
    scopes: ['ads_read', 'pages_show_list'],
  });

  const exchanged = await exchangeMetaLongLivedToken(BASE_SCOPE, creds, async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(url.pathname, '/v25.0/oauth/access_token');
    assert.equal(options.method, 'GET');
    assert.equal(url.searchParams.get('grant_type'), 'fb_exchange_token');
    assert.equal(url.searchParams.get('client_id'), '987654321');
    assert.equal(url.searchParams.get('client_secret'), secretAppSecret);
    assert.equal(url.searchParams.get('fb_exchange_token'), secretToken);
    return Response.json({
      access_token: 'EAAG-long-lived-v2',
      token_type: 'bearer',
      expires_in: 5184000,
    });
  });
  assert.equal(exchanged.tenantId, 'tenant-meta-a');
  assert.equal(exchanged.connectionId, 'conn-meta-a');
  assert.equal(exchanged.provider, 'meta');
  assert.equal(exchanged.accessToken, 'EAAG-long-lived-v2');
  assert.equal(exchanged.expiresInSeconds, 5184000);
  assert.ok(typeof exchanged.expiresAt === 'string');

  // Negative cases: missing app credentials, rejected token exchange, no secret leaked.
  await assert.rejects(
    inspectMetaToken(BASE_SCOPE, { accessToken: secretToken }, async () => Response.json({})),
    /requires appId and appSecret/,
  );
  await assert.rejects(
    exchangeMetaLongLivedToken(BASE_SCOPE, creds, async () => Response.json(
      { error: { code: 190, message: 'Expired ' + secretToken + ' ' + secretAppSecret } },
      { status: 400 },
    )),
    (err) => {
      assert.equal(err.code, '42501');
      assert.equal(err.message, 'Adport Meta read failed');
      assert.ok(!err.message.includes(secretToken));
      assert.ok(!err.message.includes(secretAppSecret));
      return true;
    },
  );
});

test('Meta reader classifies Graph API auth (190/200) and rate-limit (4/17/613/80004) errors over HTTP 400 without leaking tokens', async () => {
  const secretToken = 'EAAG-do-not-leak-token';
  for (const code of [10, 102, 190, 200, 294]) {
    const reader = await createAdportMetaReader(BASE_SCOPE, secretToken, async () => Response.json(
      { error: { code, message: 'Auth rejected for ' + secretToken, fbtrace_id: 'trace-1' } },
      { status: 400 },
    ));
    await assert.rejects(
      reader.listAccounts(),
      (err) => {
        assert.equal(err.message, 'Adport Meta read failed');
        assert.equal(err.code, '42501');
        assert.equal(err.category, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'Meta auth code ' + code,
    );
  }

  for (const code of [4, 17, 32, 613, 80000, 80004]) {
    const reader = await createAdportMetaReader(BASE_SCOPE, secretToken, async () => Response.json(
      { error: { code, message: 'Rate limited for ' + secretToken, fbtrace_id: 'trace-2' } },
      { status: 400 },
    ));
    await assert.rejects(
      reader.listAccounts(),
      (err) => {
        assert.equal(err.message, 'Adport Meta read failed');
        assert.equal(err.category, 'rate_limit');
        assert.equal(err.code, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'Meta rate-limit code ' + code,
    );
  }
});

test('Meta webhook verification validates X-Hub-Signature-256 and enforces tenant/asset allowlist with deterministic idempotency keys', () => {
  const appSecret = 'meta-webhook-secret-fixture';
  const pagePayload = JSON.stringify({
    object: 'page',
    entry: [{
      id: '555001',
      time: 1796112000,
      changes: [{
        field: 'leadgen',
        value: { leadgen_id: '99887766', page_id: '555001' },
      }],
    }],
  });
  const sig = signWebhook(pagePayload, appSecret);

  const normalized = normalizeMetaWebhookEvent(BASE_SCOPE, pagePayload, sig, appSecret);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].tenantId, 'tenant-meta-a');
  assert.equal(normalized[0].connectionId, 'conn-meta-a');
  assert.equal(normalized[0].provider, 'meta');
  assert.equal(normalized[0].objectType, 'page');
  assert.equal(normalized[0].assetId, '555001');
  assert.equal(normalized[0].field, 'leadgen');
  assert.equal(normalized[0].externalItemId, '99887766');
  assert.equal(normalized[0].eventTime, new Date(1796112000 * 1000).toISOString());

  // Deterministic replay produces the identical idempotency key.
  const replayed = normalizeMetaWebhookEvent(BASE_SCOPE, pagePayload, sig, appSecret);
  assert.equal(replayed[0].idempotencyKey, normalized[0].idempotencyKey);

  // Ad account and Instagram webhook objects normalize under their own allowlists.
  const adPayload = JSON.stringify({
    object: 'ad_account',
    entry: [{
      id: 'act_123',
      time: 1796112060,
      changes: [{ field: 'in_process_ad_objects', value: { id: '456' } }],
    }],
  });
  const adEvents = normalizeMetaWebhookEvent(BASE_SCOPE, adPayload, signWebhook(adPayload, appSecret), appSecret);
  assert.equal(adEvents[0].objectType, 'ad_account');
  assert.equal(adEvents[0].assetId, '123');

  const igPayload = JSON.stringify({
    object: 'instagram',
    entry: [{
      id: '17841400001',
      time: 1796112120,
      changes: [{ field: 'comments', value: { comment_id: '179999001' } }],
    }],
  });
  const igEvents = normalizeMetaWebhookEvent(BASE_SCOPE, igPayload, signWebhook(igPayload, appSecret), appSecret);
  assert.equal(igEvents[0].objectType, 'instagram');
  assert.equal(igEvents[0].assetId, '17841400001');
  assert.equal(igEvents[0].externalItemId, '179999001');

  // Negative cases: missing/bad signature, wrong secret, cross-tenant asset, unsupported object.
  assert.throws(() => verifyMetaWebhookSignature(pagePayload, undefined, appSecret), { code: '42501' });
  assert.throws(() => verifyMetaWebhookSignature(pagePayload, 'sha256=deadbeef', appSecret), { code: '42501' });
  assert.throws(() => normalizeMetaWebhookEvent(BASE_SCOPE, pagePayload, signWebhook(pagePayload, 'wrong-secret'), appSecret), { code: '42501' });

  const foreignPage = JSON.stringify({
    object: 'page',
    entry: [{ id: '555999', time: 1796112000, changes: [{ field: 'leadgen', value: { leadgen_id: '1' } }] }],
  });
  assert.throws(
    () => normalizeMetaWebhookEvent(BASE_SCOPE, foreignPage, signWebhook(foreignPage, appSecret), appSecret),
    { code: '42501' },
  );

  const unsupportedObject = JSON.stringify({
    object: 'user',
    entry: [{ id: '123', time: 1796112000, changes: [{ field: 'email', value: {} }] }],
  });
  assert.throws(
    () => normalizeMetaWebhookEvent(BASE_SCOPE, unsupportedObject, signWebhook(unsupportedObject, appSecret), appSecret),
    /Unsupported Meta webhook envelope/,
  );
});
