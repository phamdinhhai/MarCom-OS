'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createTikTokReader } = require('../ads/tiktok');
const { bindShopeeReads } = require('../commerce/shopee');
const { createTikTokShopReader } = require('../commerce/tiktok_shop');

const SCOPE = { tenantId: 'tenant-a', connectionId: 'connection-a' };
const WINDOW = { from: 1796083200, through: 1796169599 };

test('Shopee classifies API-level auth and rate-limit errors returned over HTTP 200 and sanitizes details', async () => {
  const secretToken = 'secret-shopee-token-999';
  const makeReader = (responseOrThrow) => bindShopeeReads({
    order: {
      async getOrderList() {
        return responseOrThrow();
      },
    },
  }, { ...SCOPE, shopId: 10 });

  for (const apiError of ['error_auth', 'error_permission', 'error_sign', 'invalid_access_token', 'invalid_acceess_token']) {
    // Business error returned in resolved HTTP 200 envelope
    const envelopeReader = makeReader(() => ({
      error: apiError,
      message: 'Token rejected ' + secretToken,
      request_id: 'req-123',
    }));
    await assert.rejects(
      envelopeReader.readOrders(WINDOW),
      (err) => {
        assert.equal(err.message, 'Shopee read failed');
        assert.equal(err.code, '42501');
        assert.equal(err.category, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'Shopee envelope ' + apiError,
    );

    // Business error thrown by ShopeeSDK ShopeeApiError over HTTP 200
    const thrownReader = makeReader(() => {
      const sdkErr = new Error('API Error: 200 - ' + secretToken);
      sdkErr.status = 200;
      sdkErr.error = apiError;
      sdkErr.data = { error: apiError, message: secretToken };
      throw sdkErr;
    });
    await assert.rejects(
      thrownReader.readOrders(WINDOW),
      (err) => {
        assert.equal(err.message, 'Shopee read failed');
        assert.equal(err.code, '42501');
        assert.equal(err.category, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'Shopee SDK error ' + apiError,
    );
  }

  // Rate limit over HTTP 200 (envelope and thrown SDK error)
  const rateEnvelopeReader = makeReader(() => ({
    error: 'error_rate_limit',
    message: 'Rate limit hit for ' + secretToken,
  }));
  await assert.rejects(
    rateEnvelopeReader.readOrders(WINDOW),
    (err) => {
      assert.equal(err.message, 'Shopee read failed');
      assert.equal(err.category, 'rate_limit');
      assert.equal(err.code, undefined);
      assert.ok(!err.message.includes(secretToken));
      return true;
    },
  );

  // Negative case: non-auth, non-rate-limit business error stays transient (no 42501 or rate_limit)
  const transientReader = makeReader(() => ({
    error: 'error_system_busy',
    message: 'Upstream busy ' + secretToken,
  }));
  await assert.rejects(
    transientReader.readOrders(WINDOW),
    (err) => {
      assert.equal(err.message, 'Shopee read failed');
      assert.equal(err.code, undefined);
      assert.equal(err.category, undefined);
      assert.ok(!err.message.includes(secretToken));
      return true;
    },
  );
});

test('TikTok Shop classifies API-level auth and rate-limit codes over HTTP 200 and sanitizes details', async () => {
  const secretToken = 'secret-tts-token-888';
  const makeReader = (envelope) => createTikTokShopReader(
    { ...SCOPE, storeId: 'shop-1' },
    {
      storeId: 'shop-1',
      appKey: 'synthetic-app',
      appSecret: 'synthetic-secret',
      accessToken: secretToken,
      shopCipher: 'synthetic-cipher',
    },
    async () => Response.json(envelope, { status: 200 }),
  );

  for (const code of [105001, 105002, 105003, 106001, 36004004]) {
    const reader = await makeReader({
      code,
      message: 'Auth failed for ' + secretToken,
      request_id: 'tts-req-1',
    });
    await assert.rejects(
      reader.readOrders(WINDOW),
      (err) => {
        assert.equal(err.message, 'TikTok Shop read failed');
        assert.equal(err.code, '42501');
        assert.equal(err.category, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'TikTok Shop auth code ' + code,
    );
  }

  for (const code of [36009002, 36009003, 105022]) {
    const reader = await makeReader({
      code,
      message: 'QPS limit exceeded for ' + secretToken,
      request_id: 'tts-req-2',
    });
    await assert.rejects(
      reader.readOrders(WINDOW),
      (err) => {
        assert.equal(err.message, 'TikTok Shop read failed');
        assert.equal(err.category, 'rate_limit');
        assert.equal(err.code, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'TikTok Shop rate-limit code ' + code,
    );
  }

  // Negative case: other business error over HTTP 200 stays unclassified/transient
  const transientReader = await makeReader({
    code: 500000,
    message: 'Internal error ' + secretToken,
    request_id: 'tts-req-3',
  });
  await assert.rejects(
    transientReader.readOrders(WINDOW),
    (err) => {
      assert.equal(err.message, 'TikTok Shop read failed');
      assert.equal(err.code, undefined);
      assert.equal(err.category, undefined);
      assert.ok(!err.message.includes(secretToken));
      return true;
    },
  );
});

test('TikTok Ads classifies API-level auth and rate-limit codes over HTTP 200 and sanitizes details', async () => {
  const secretToken = 'secret-tiktok-ads-token-777';
  const makeReader = (envelope) => createTikTokReader(
    { ...SCOPE, accounts: [{ id: '1001', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh' }] },
    { appId: 'fixture', secret: 'fixture-secret', accessToken: secretToken },
    async () => Response.json(envelope, { status: 200 }),
  );

  for (const code of [40001, 40102, 40104, 40105]) {
    const reader = await makeReader({
      code,
      message: 'Invalid token ' + secretToken,
      request_id: 'tt-ads-req-1',
    });
    await assert.rejects(
      reader.listAccounts(),
      (err) => {
        assert.equal(err.message, 'Adport TikTok read failed');
        assert.equal(err.code, '42501');
        assert.equal(err.category, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'TikTok Ads auth code ' + code,
    );
  }

  for (const code of [40100, 40133]) {
    const reader = await makeReader({
      code,
      message: 'Rate limit exceeded ' + secretToken,
      request_id: 'tt-ads-req-2',
    });
    await assert.rejects(
      reader.listAccounts(),
      (err) => {
        assert.equal(err.message, 'Adport TikTok read failed');
        assert.equal(err.category, 'rate_limit');
        assert.equal(err.code, undefined);
        assert.ok(!err.message.includes(secretToken));
        return true;
      },
      'TikTok Ads rate-limit code ' + code,
    );
  }

  // Negative case: generic server/business error over HTTP 200 stays transient
  const transientReader = await makeReader({
    code: 50001,
    message: 'System error ' + secretToken,
    request_id: 'tt-ads-req-3',
  });
  await assert.rejects(
    transientReader.listAccounts(),
    (err) => {
      assert.equal(err.message, 'Adport TikTok read failed');
      assert.equal(err.code, undefined);
      assert.equal(err.category, undefined);
      assert.ok(!err.message.includes(secretToken));
      return true;
    },
  );
});
