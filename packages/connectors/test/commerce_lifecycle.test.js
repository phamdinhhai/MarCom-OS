'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');

const {
  createShopeeAuthorizationUrl,
  createShopeeReader,
  discoverShopeeShops,
  exchangeShopeeCode,
  refreshShopeeCredentials,
} = require('../commerce/shopee');
const {
  createTikTokShopAuthorizationUrl,
  createTikTokShopReader,
  discoverTikTokShopShops,
  exchangeTikTokShopCode,
  refreshTikTokShopCredentials,
} = require('../commerce/tiktok_shop');

const TENANT_SCOPE = { tenantId: 'tenant-a', connectionId: 'connection-commerce-1' };

function shopeeSign(partnerKey, parts) {
  return crypto.createHmac('sha256', partnerKey).update(parts.join('')).digest('hex');
}

function createFixtureShopeeServer(state) {
  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const body = rawBody ? JSON.parse(rawBody) : null;

    const partnerId = url.searchParams.get('partner_id');
    const timestamp = url.searchParams.get('timestamp');
    const sign = url.searchParams.get('sign');
    const accessToken = url.searchParams.get('access_token');
    const shopId = url.searchParams.get('shop_id');

    state.requests.push({
      method: request.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      body,
    });

    const signParts = accessToken
      ? [partnerId, url.pathname, timestamp, accessToken, shopId]
      : [partnerId, url.pathname, timestamp];
    const expectedSign = shopeeSign(state.partnerKey, signParts);

    response.setHeader('Content-Type', 'application/json');
    if (sign !== expectedSign) {
      response.statusCode = 403;
      response.end(JSON.stringify({ error: 'error_sign', message: 'Invalid signature for ' + state.partnerKey }));
      return;
    }

    if (state.forceError) {
      response.statusCode = state.forceError.status ?? 200;
      response.end(JSON.stringify({
        error: state.forceError.error,
        message: state.forceError.message ?? 'Forced error',
        request_id: 'shopee-req-err',
      }));
      return;
    }

    if (url.pathname === '/api/v2/auth/token/get' && request.method === 'POST') {
      if (body?.code === 'bad-code') {
        response.statusCode = 200;
        response.end(JSON.stringify({ error: 'error_auth', message: 'Invalid code ' + body.code }));
        return;
      }
      if (body?.code === 'wrong-shop-code') {
        response.end(JSON.stringify({
          error: '',
          access_token: 'shopee-access-wrong',
          refresh_token: 'shopee-refresh-wrong',
          expire_in: 14400,
          shop_id_list: [999],
        }));
        return;
      }
      response.end(JSON.stringify({
        error: '',
        access_token: 'shopee-access-v1',
        refresh_token: 'shopee-refresh-v1',
        expire_in: 14400,
        shop_id_list: [body.shop_id],
      }));
      return;
    }

    if (url.pathname === '/api/v2/auth/access_token/get' && request.method === 'POST') {
      if (body?.refresh_token !== state.validRefreshToken) {
        response.statusCode = 200;
        response.end(JSON.stringify({
          error: 'invalid_refresh_token',
          message: 'Expired refresh token ' + body?.refresh_token,
        }));
        return;
      }
      state.validRefreshToken = 'shopee-refresh-v2';
      response.end(JSON.stringify({
        error: '',
        partner_id: body.partner_id,
        shop_id: body.shop_id,
        access_token: 'shopee-access-v2',
        refresh_token: 'shopee-refresh-v2',
        expire_in: 14400,
      }));
      return;
    }

    if (url.pathname === '/api/v2/public/get_shops_by_partner' && request.method === 'GET') {
      const pageNo = Number(url.searchParams.get('page_no') ?? '1');
      if (state.exceedShopPages) {
        response.end(JSON.stringify({
          error: '',
          authed_shop_list: [{ shop_id: 100 + pageNo, region: 'VN', auth_time: 1796000000, expire_time: 1827536000 }],
          more: true,
        }));
        return;
      }
      if (pageNo === 1) {
        response.end(JSON.stringify({
          error: '',
          authed_shop_list: [
            { shop_id: 10, region: 'VN', auth_time: 1796000000, expire_time: 1827536000 },
            { shop_id: 20, region: 'SG', auth_time: 1796000100, expire_time: 1827536100 },
          ],
          more: true,
        }));
        return;
      }
      response.end(JSON.stringify({
        error: '',
        authed_shop_list: [
          { shop_id: 10, region: 'VN', auth_time: 1796000000, expire_time: 1827536000 },
          { shop_id: 30, region: 'VN', auth_time: 1796000200, expire_time: 1827536200 },
        ],
        more: false,
      }));
      return;
    }

    if (url.pathname === '/api/v2/shop/get_shop_info' && request.method === 'GET') {
      response.end(JSON.stringify({
        error: '',
        response: { shop_name: 'Shopee VN Flagship', status: 'NORMAL', region: 'VN' },
      }));
      return;
    }

    if (url.pathname === '/api/v2/product/get_item_list' && request.method === 'GET') {
      response.end(JSON.stringify({
        error: '',
        response: { item: [{ item_id: 661, item_status: 'NORMAL' }], has_next_page: false },
      }));
      return;
    }

    response.statusCode = 404;
    response.end(JSON.stringify({ error: 'error_not_found', message: 'Unknown fixture route' }));
  });
}

test('Shopee lifecycle builds authorization URL, exchanges code, rotates refresh token, discovers shops and reads scoped data', async t => {
  const state = {
    partnerKey: 'synthetic-shopee-partner-key',
    validRefreshToken: 'shopee-refresh-v1',
    requests: [],
    forceError: null,
    exceedShopPages: false,
  };
  const server = createFixtureShopeeServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/api/v2';

  const credentials = { partnerId: 42, partnerKey: state.partnerKey };
  const scope = { ...TENANT_SCOPE, shopId: 10 };

  const authUrl = new URL(await createShopeeAuthorizationUrl(
    credentials,
    'https://app.marcom.internal/oauth/shopee/callback',
    { state: 'csrf-state-123' },
  ));
  assert.equal(authUrl.origin, 'https://open.shopee.com');
  assert.equal(authUrl.pathname, '/auth');
  assert.equal(authUrl.searchParams.get('partner_id'), '42');
  assert.equal(authUrl.searchParams.get('auth_type'), 'seller');
  assert.equal(authUrl.searchParams.get('redirect_uri'), 'https://app.marcom.internal/oauth/shopee/callback');
  assert.equal(authUrl.searchParams.get('response_type'), 'code');
  assert.equal(authUrl.searchParams.get('state'), 'csrf-state-123');

  let storedToken = null;
  let storeCalls = 0;
  const tokenStore = {
    async get() { return storedToken; },
    async store(token) { storeCalls++; storedToken = token; },
    async clear() { storedToken = null; },
  };

  const exchanged = await exchangeShopeeCode(scope, credentials, 'auth-code-1', tokenStore, { baseUrl });
  assert.equal(exchanged.access_token, 'shopee-access-v1');
  assert.equal(exchanged.refresh_token, 'shopee-refresh-v1');
  assert.equal(exchanged.shop_id, 10);
  assert.equal(storeCalls, 1);
  assert.equal(storedToken.access_token, 'shopee-access-v1');

  const refreshed = await refreshShopeeCredentials(scope, credentials, tokenStore, { baseUrl });
  assert.equal(refreshed.access_token, 'shopee-access-v2');
  assert.equal(refreshed.refresh_token, 'shopee-refresh-v2');
  assert.equal(refreshed.shop_id, 10);
  assert.equal(storeCalls, 2);

  // Partner shop discovery paginates, deduplicates, and filters to allowedShopIds when scoped.
  const allShops = await discoverShopeeShops(credentials, { baseUrl });
  assert.deepEqual(allShops.map(s => [s.id, s.region]), [
    ['10', 'VN'],
    ['20', 'SG'],
    ['30', 'VN'],
  ]);
  assert.equal(allShops[0].authTime, new Date(1796000000 * 1000).toISOString());

  const scopedShops = await discoverShopeeShops(credentials, { baseUrl, allowedShopIds: [10] });
  assert.deepEqual(scopedShops.map(s => s.id), ['10']);

  // Scoped reader uses the rotated token over the published SDK transport.
  const reader = await createShopeeReader(scope, credentials, tokenStore, { baseUrl });
  assert.deepEqual(await reader.readShop(), {
    id: '10',
    name: 'Shopee VN Flagship',
    status: 'NORMAL',
    region: 'VN',
  });
  assert.deepEqual(await reader.listProducts(), {
    rows: [{ id: '661', status: 'NORMAL' }],
    more: false,
  });
  const shopInfoReq = state.requests.find(r => r.path === '/api/v2/shop/get_shop_info');
  assert.equal(shopInfoReq.query.access_token, 'shopee-access-v2');
  assert.equal(shopInfoReq.query.shop_id, '10');
});

test('Shopee lifecycle rejects unsafe endpoints, mismatched shops, missing tokens, and classifies auth/rate-limit failures cleanly', async t => {
  const state = {
    partnerKey: 'synthetic-shopee-secret-never-leak',
    validRefreshToken: 'shopee-refresh-v1',
    requests: [],
    forceError: null,
    exceedShopPages: false,
  };
  const server = createFixtureShopeeServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/api/v2';

  const credentials = { partnerId: 42, partnerKey: state.partnerKey };
  const scope = { ...TENANT_SCOPE, shopId: 10 };

  await assert.rejects(
    createShopeeAuthorizationUrl(credentials, 'http://untrusted.example/callback'),
    /HTTPS or loopback/,
  );
  await assert.rejects(
    createShopeeAuthorizationUrl(credentials, 'https://app.marcom.internal/cb', { authType: 'admin' }),
    /authorization type/,
  );
  await assert.rejects(
    discoverShopeeShops(credentials, { baseUrl: 'http://untrusted.example/api/v2' }),
    /HTTPS or loopback/,
  );

  // Wrong shop returned in shop_id_list during code exchange must be rejected before storing.
  let stored = null;
  const store = {
    async get() { return stored; },
    async store(token) { stored = token; },
    async clear() { stored = null; },
  };
  await assert.rejects(
    exchangeShopeeCode(scope, credentials, 'wrong-shop-code', store, { baseUrl }),
    /outside the scoped shop/,
  );
  assert.equal(stored, null);

  // Invalid code returns 42501 without leaking secret/code.
  await assert.rejects(
    exchangeShopeeCode(scope, credentials, 'bad-code', store, { baseUrl }),
    err => {
      assert.equal(err.message, 'Shopee token exchange failed');
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes('bad-code'));
      assert.ok(!err.message.includes(state.partnerKey));
      return true;
    },
  );

  // Refresh requires a stored token bound to the exact shop.
  await assert.rejects(
    refreshShopeeCredentials(scope, credentials, store, { baseUrl }),
    /stored refresh token bound to this shop/,
  );
  stored = { shop_id: 99, access_token: 'other', refresh_token: 'other-refresh' };
  await assert.rejects(
    refreshShopeeCredentials(scope, credentials, store, { baseUrl }),
    /stored refresh token bound to this shop/,
  );

  // Expired/invalid refresh token classifies as 42501 without leaking the token.
  stored = { shop_id: 10, access_token: 'old', refresh_token: 'stale-secret-refresh-token' };
  await assert.rejects(
    refreshShopeeCredentials(scope, credentials, store, { baseUrl }),
    err => {
      assert.equal(err.message, 'Shopee token refresh failed');
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes('stale-secret-refresh-token'));
      return true;
    },
  );

  // Rate-limited shop discovery maps to rate_limit category.
  state.forceError = { status: 200, error: 'error_rate_limit', message: 'Slow down ' + state.partnerKey };
  await assert.rejects(
    discoverShopeeShops(credentials, { baseUrl }),
    err => {
      assert.equal(err.message, 'Shopee read failed');
      assert.equal(err.category, 'rate_limit');
      assert.ok(!err.message.includes(state.partnerKey));
      return true;
    },
  );
  state.forceError = null;

  // Bounded shop discovery stops if upstream claims endless pages.
  state.exceedShopPages = true;
  await assert.rejects(
    discoverShopeeShops(credentials, { baseUrl }),
    /bounded page limit/,
  );
});

test('TikTok Shop lifecycle builds auth URL, exchanges code, discovers shops, refreshes tokens and lists scoped products', async () => {
  const credentials = {
    appKey: 'tts-app-key',
    appSecret: 'tts-app-secret-never-leak',
    serviceId: '7391000000000000001',
  };

  const authUrl = new URL(await createTikTokShopAuthorizationUrl(credentials, {
    type: 'seller',
    region: 'row',
    state: 'tts-state-456',
  }));
  assert.equal(authUrl.origin, 'https://services.tiktokshop.com');
  assert.equal(authUrl.pathname, '/open/authorize');
  assert.equal(authUrl.searchParams.get('service_id'), credentials.serviceId);
  assert.equal(authUrl.searchParams.get('state'), 'tts-state-456');

  const seenAuth = [];
  const exchanged = await exchangeTikTokShopCode(credentials, 'tts-code-1', {
    fetch: async (url, init) => {
      const parsed = new URL(url);
      seenAuth.push([init.method, parsed.pathname, parsed.searchParams.get('grant_type'), init.redirect]);
      assert.equal(init.redirect, 'error');
      assert.equal(parsed.searchParams.get('app_key'), credentials.appKey);
      assert.equal(parsed.searchParams.get('app_secret'), credentials.appSecret);
      assert.equal(parsed.searchParams.get('auth_code'), 'tts-code-1');
      return Response.json({
        code: 0,
        message: 'Success',
        request_id: 'tts-auth-1',
        data: {
          access_token: 'tts-access-v1',
          access_token_expire_in: 1796200000,
          refresh_token: 'tts-refresh-v1',
          refresh_token_expire_in: 1798800000,
          open_id: 'open-1',
          seller_name: 'Flagship Seller',
          seller_base_region: 'VN',
          granted_scopes: ['seller.order.info', 'seller.product.basic'],
        },
      });
    },
  });
  assert.equal(exchanged.accessToken, 'tts-access-v1');
  assert.equal(exchanged.refreshToken, 'tts-refresh-v1');
  assert.equal(exchanged.sellerBaseRegion, 'VN');
  assert.deepEqual(exchanged.grantedScopes, ['seller.order.info', 'seller.product.basic']);
  assert.deepEqual(seenAuth, [['GET', '/api/v2/token/get', 'authorized_code', 'error']]);

  const seenApi = [];
  const apiFetch = async (url, init) => {
    const parsed = new URL(url);
    seenApi.push([init.method, parsed.pathname, parsed.searchParams.get('shop_cipher'), init.redirect]);
    assert.equal(init.redirect, 'error');
    assert.match(parsed.searchParams.get('sign'), /^[0-9a-f]{64}$/);

    if (parsed.pathname === '/authorization/202309/shops') {
      assert.equal(parsed.searchParams.get('shop_cipher'), null);
      return Response.json({
        code: 0,
        data: {
          shops: [
            { id: 'shop-1', name: 'VN Main Shop', region: 'VN', seller_type: 'LOCAL', cipher: 'cipher-1', code: 'VN01' },
            { id: 'shop-2', name: 'Out Of Scope Shop', region: 'SG', seller_type: 'CROSS_BORDER', cipher: 'cipher-2', code: 'SG02' },
          ],
        },
      });
    }
    if (parsed.pathname === '/product/202502/products/search') {
      assert.equal(parsed.searchParams.get('shop_cipher'), 'cipher-1');
      assert.equal(parsed.searchParams.get('page_size'), '25');
      return Response.json({
        code: 0,
        data: {
          total_count: 2,
          next_page_token: 'prod-page-2',
          products: [
            { id: '1729400000000000001', title: 'Fixture Coffee', status: 'ACTIVATE' },
          ],
        },
      });
    }
    throw new Error('Unexpected TikTok Shop URL: ' + parsed.pathname);
  };

  const allShops = await discoverTikTokShopShops(exchanged, apiFetch);
  assert.deepEqual(allShops.map(s => [s.id, s.cipher, s.code]), [
    ['shop-1', 'cipher-1', 'VN01'],
    ['shop-2', 'cipher-2', 'SG02'],
  ]);
  const scopedShops = await discoverTikTokShopShops(exchanged, apiFetch, { allowedStoreIds: ['shop-1'] });
  assert.deepEqual(scopedShops.map(s => s.id), ['shop-1']);

  // Refresh over fixture fetch transport via options object.
  const refreshed = await refreshTikTokShopCredentials(exchanged, {
    fetch: async (url, init) => {
      const parsed = new URL(url);
      assert.equal(init.redirect, 'error');
      assert.equal(parsed.pathname, '/api/v2/token/refresh');
      assert.equal(parsed.searchParams.get('refresh_token'), 'tts-refresh-v1');
      return Response.json({
        code: 0,
        message: 'Success',
        request_id: 'tts-refresh-1',
        data: {
          access_token: 'tts-access-v2',
          access_token_expire_in: 1796300000,
          refresh_token: 'tts-refresh-v2',
          refresh_token_expire_in: 1798900000,
        },
      });
    },
  });
  assert.equal(refreshed.accessToken, 'tts-access-v2');
  assert.equal(refreshed.refreshToken, 'tts-refresh-v2');

  // Bind reader to selected shop-1 and list products + read shop.
  const reader = await createTikTokShopReader(
    { ...TENANT_SCOPE, storeId: 'shop-1' },
    { ...refreshed, storeId: 'shop-1', shopCipher: 'cipher-1' },
    apiFetch,
  );
  assert.deepEqual(Object.keys(reader), ['readShop', 'listProducts', 'readOrder', 'readOrders', 'readRefunds']);
  assert.deepEqual(await reader.readShop(), {
    id: 'shop-1',
    name: 'VN Main Shop',
    region: 'VN',
    sellerType: 'LOCAL',
  });
  assert.deepEqual(await reader.listProducts(), {
    rows: [{ id: '1729400000000000001', title: 'Fixture Coffee', status: 'ACTIVATE' }],
    more: true,
  });
  assert.deepEqual(seenApi, [
    ['GET', '/authorization/202309/shops', null, 'error'],
    ['GET', '/authorization/202309/shops', null, 'error'],
    ['GET', '/authorization/202309/shops', null, 'error'],
    ['POST', '/product/202502/products/search', 'cipher-1', 'error'],
  ]);
});

test('TikTok Shop lifecycle validates auth inputs, rejects unsafe endpoints, and classifies auth/rate-limit errors cleanly', async () => {
  const credentials = {
    appKey: 'tts-app-key',
    appSecret: 'tts-secret-value-never-leak',
    serviceId: '7391000000000000001',
  };

  await assert.rejects(
    createTikTokShopAuthorizationUrl({ appKey: 'a', appSecret: 'b' }, { type: 'seller', region: 'row' }),
    /serviceId/,
  );
  await assert.rejects(
    createTikTokShopAuthorizationUrl(credentials, { type: 'invalid', region: 'row' }),
    /authorization type/,
  );
  await assert.rejects(
    createTikTokShopAuthorizationUrl(credentials, { type: 'seller', region: 'eu' }),
    /authorization region/,
  );
  await assert.rejects(
    discoverTikTokShopShops({ ...credentials, accessToken: 'tok' }, fetch, { baseUrl: 'http://untrusted.example' }),
    /HTTPS or loopback/,
  );
  await assert.rejects(
    discoverTikTokShopShops({ ...credentials, accessToken: 'tok' }, fetch, { baseUrl: 'https://open-api.tiktokglobalshop.com/prefix' }),
    /origin without path/,
  );
  await assert.rejects(
    exchangeTikTokShopCode(credentials, '   '),
    /authorization code/,
  );

  // Auth rejection over HTTP 200 during code exchange classifies as 42501 without leaking secrets.
  await assert.rejects(
    exchangeTikTokShopCode(credentials, 'bad-tts-code', {
      fetch: async () => Response.json({
        code: 105002,
        message: 'Invalid auth_code for ' + credentials.appSecret,
        request_id: 'tts-err-1',
      }),
    }),
    err => {
      assert.equal(err.message, 'TikTok Shop token exchange failed');
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes(credentials.appSecret));
      return true;
    },
  );

  // Rate-limit rejection during refresh classifies as rate_limit without leaking secrets.
  await assert.rejects(
    refreshTikTokShopCredentials({ ...credentials, refreshToken: 'secret-refresh' }, {
      fetch: async () => Response.json({
        code: 36009002,
        message: 'QPS exceeded for secret-refresh',
        request_id: 'tts-err-2',
      }),
    }),
    err => {
      assert.equal(err.message, 'TikTok Shop token refresh failed');
      assert.equal(err.category, 'rate_limit');
      assert.ok(!err.message.includes('secret-refresh'));
      return true;
    },
  );

  // Oversized product page rejected as schema TypeError.
  const oversizedReader = await createTikTokShopReader(
    { ...TENANT_SCOPE, storeId: 'shop-1' },
    { ...credentials, storeId: 'shop-1', accessToken: 'tok', shopCipher: 'cipher-1' },
    async () => Response.json({
      code: 0,
      data: {
        products: Array.from({ length: 26 }, (_, i) => ({ id: String(i + 1), title: 'P' + i, status: 'ACTIVATE' })),
      },
    }),
  );
  await assert.rejects(oversizedReader.listProducts(), /Invalid TikTok Shop page/);
});
