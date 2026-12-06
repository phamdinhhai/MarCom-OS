'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');

const {
  PANCAKE_POS_CAPABILITY_CONTRACT,
  evaluatePancakeReadiness,
  createPancakePosReader,
  redactPancakeUrl,
  classifyPancakeError,
} = require('../commerce/pancake');

const TENANT_ID = 'tenant-a';
const CONNECTION_ID = 'connection-pancake-1';
const SHOP_ID = '999999999';
const CREDENTIAL_REF = 'vault:tenants/tenant-a/pancake/shop-999999999';
const API_KEY = 'fixture-pancake-pos-api-key-secret-001';
const FIXED_NOW_MS = Date.parse('2026-12-06T12:00:00.000Z');
const WINDOW = {
  from: Math.floor(Date.parse('2026-12-01T00:00:00.000Z') / 1000),
  through: Math.floor(Date.parse('2026-12-01T23:59:59.000Z') / 1000),
};

const BASE_SCOPE = {
  tenantId: TENANT_ID,
  connectionId: CONNECTION_ID,
  storeId: SHOP_ID,
  currency: 'VND',
  sourceTimezone: 'Asia/Ho_Chi_Minh',
  credentialRef: CREDENTIAL_REF,
};

function createFixturePancakeServer(state) {
  return createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    state.requests.push({
      method: request.method,
      path: url.pathname,
      search: url.search,
      apiKey: url.searchParams.get('api_key'),
    });

    response.setHeader('Content-Type', 'application/json');

    if (state.forceResponse) {
      response.statusCode = state.forceResponse.status;
      response.end(JSON.stringify(state.forceResponse.body));
      return;
    }

    if (url.searchParams.get('api_key') !== state.apiKey) {
      response.statusCode = 403;
      response.end(JSON.stringify({
        success: false,
        error_code: 105,
        message: 'api_key is invalid: ' + (url.searchParams.get('api_key') ?? ''),
      }));
      return;
    }

    const prefix = '/api/v1/shops/' + SHOP_ID;

    if (url.pathname === prefix + '/shop' && request.method === 'GET') {
      response.end(JSON.stringify({
        success: true,
        data: {
          id: state.returnedShopId ?? Number(SHOP_ID),
          name: 'Fixture Pancake POS Shop',
          currency: 'VND',
          is_active: true,
        },
      }));
      return;
    }

    if (url.pathname === prefix + '/products' && request.method === 'GET') {
      const pageNumber = Number(url.searchParams.get('page_number') ?? '1');
      if (pageNumber === 1) {
        response.end(JSON.stringify({
          success: true,
          page_number: 1,
          page_size: 25,
          total_entries: 3,
          total_pages: 2,
          data: [
            {
              id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
              custom_id: 'SKU-A',
              display_id: 104,
              name: 'Fixture Product A',
              type: 'product',
              is_removed: false,
              variations: [
                { id: 'ffff3333-ffff-ffff-ffff-ffffffffffff', remain_quantity: 5 },
                { id: 'ffff3334-ffff-ffff-ffff-ffffffffffff', remain_quantity: 7 },
              ],
            },
            {
              id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
              custom_id: 'SKU-B',
              display_id: 105,
              name: 'Fixture Product B',
              type: 'combo',
              is_removed: true,
              variations: [],
            },
          ],
        }));
        return;
      }
      response.end(JSON.stringify({
        success: true,
        page_number: 2,
        page_size: 25,
        total_entries: 3,
        total_pages: 2,
        data: [
          {
            id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            display_id: 106,
            name: 'Fixture Product C',
            type: 'product',
            variations: [{ id: 'ffff4444-ffff-ffff-ffff-ffffffffffff', remain_quantity: 20 }],
          },
        ],
      }));
      return;
    }

    if (url.pathname === prefix + '/orders/480' && request.method === 'GET') {
      response.end(JSON.stringify({
        success: true,
        data: {
          id: 480,
          shop_id: state.returnedOrderShopId ?? Number(SHOP_ID),
          status: 16,
          status_name: 'paid',
          order_currency: state.returnedOrderCurrency ?? 'VND',
          total_price: 3725000,
          total_price_after_sub_discount: 3905000,
          prepaid: 500000,
          transfer_money: 3405000,
          cash: 0,
          bill_full_name: 'Nguyen Van A PII',
          bill_phone_number: '0901234567',
          bill_email: 'buyer@example.com',
          shipping_address: { full_name: 'Nguyen Van A PII', phone_number: '0901234567', address: '123 Secret St' },
          customer: { id: 'cust-1', name: 'Nguyen Van A PII', phone_numbers: ['0901234567'] },
          inserted_at: '2026-12-01T10:04:38.590469',
          updated_at: '2026-12-01T11:04:39.135433',
          paid_at: '2026-12-01T11:00:00',
          items: [
            {
              product_id: 'dddd1111-dddd-dddd-dddd-dddddddddddd',
              variation_id: 'ffff1111-ffff-ffff-ffff-ffffffffffff',
              quantity: 2,
              variation_info: { display_id: 'SKU001', barcode: 'SKU001' },
            },
          ],
        },
      }));
      return;
    }

    if (url.pathname === prefix + '/orders/999' && request.method === 'GET') {
      response.statusCode = 404;
      response.end(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } }));
      return;
    }

    if (url.pathname === prefix + '/orders' && request.method === 'GET') {
      const pageNumber = Number(url.searchParams.get('page_number') ?? '1');
      if (pageNumber === 1) {
        response.end(JSON.stringify({
          success: true,
          page_number: 1,
          page_size: 50,
          total_entries: 3,
          total_pages: 2,
          data: [
            {
              id: 480,
              shop_id: Number(SHOP_ID),
              status: 3,
              status_name: 'delivered',
              order_currency: 'VND',
              total_price: 250000,
              total_price_after_sub_discount: 240000,
              prepaid: 240000,
              bill_full_name: 'Sensitive Buyer Name',
              bill_phone_number: '0909998888',
              inserted_at: '2026-12-01T09:00:00',
              updated_at: '2026-12-01T10:00:00',
              items: [
                {
                  product_id: 'dddd1111-dddd-dddd-dddd-dddddddddddd',
                  variation_id: 'ffff1111-ffff-ffff-ffff-ffffffffffff',
                  quantity: 1,
                  variation_info: { display_id: 'SKU001' },
                },
              ],
            },
            {
              // Outside window (next day in UTC) — must be filtered out deterministically.
              id: 481,
              shop_id: Number(SHOP_ID),
              status: 0,
              status_name: 'new',
              order_currency: 'VND',
              total_price: 100000,
              inserted_at: '2026-12-02T10:00:00Z',
              updated_at: '2026-12-02T10:00:00Z',
              items: [],
            },
          ],
        }));
        return;
      }
      response.end(JSON.stringify({
        success: true,
        page_number: 2,
        page_size: 50,
        total_entries: 3,
        total_pages: 2,
        data: [
          {
            id: 482,
            shop_id: Number(SHOP_ID),
            status: 999, // Unknown status code must stay 'unknown'.
            status_name: 'custom_hold',
            order_currency: 'VND',
            total_price: 500000,
            inserted_at: '2026-12-01T15:00:00+07:00',
            updated_at: '2026-12-01T16:00:00+07:00',
            items: null,
          },
        ],
      }));
      return;
    }

    if (url.pathname === prefix + '/order-returns' && request.method === 'GET') {
      const pageNumber = Number(url.searchParams.get('page_number') ?? '1');
      if (pageNumber === 1) {
        response.end(JSON.stringify({
          success: true,
          page_number: 1,
          page_size: 50,
          total_entries: 2,
          total_pages: 2,
          data: [
            {
              id: 'ret-1001',
              shop_id: Number(SHOP_ID),
              order_id_to_returned: 480,
              status: 1,
              status_name: 'returned',
              return_total: 50000,
              inserted_at: '2026-12-01T12:00:00',
              updated_at: '2026-12-01T12:30:00',
            },
          ],
        }));
        return;
      }
      response.end(JSON.stringify({
        success: true,
        page_number: 2,
        page_size: 50,
        total_entries: 2,
        total_pages: 2,
        data: [
          {
            id: 'ret-1002',
            shop_id: Number(SHOP_ID),
            order_id: 482,
            status: 2,
            status_name: 'partial_return',
            refund_amount: null,
            inserted_at: '2026-12-01T14:00:00Z',
            updated_at: '2026-12-01T14:15:00Z',
          },
        ],
      }));
      return;
    }

    response.statusCode = 404;
    response.end(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Unknown route' } }));
  });
}

test('Pancake capability contract declares read-only POS v1 scope, MIT reference pin, and BLOCKED_EXTERNAL live status', () => {
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.provider, 'pancake');
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.surface, 'pos_api_v1_readonly');
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.localOfficialSdkInstalled, false);
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.writeOperationsEnabled, false);
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.liveStatus, 'BLOCKED_EXTERNAL');
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.canonicalOrigin, 'https://pos.pages.fm');
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.referenceSource.license, 'MIT');
  assert.equal(PANCAKE_POS_CAPABILITY_CONTRACT.referenceSource.commit, 'c9a67faf0a58f48aaf24ef702455ddaac84054a5');
  assert.equal(
    redactPancakeUrl('https://pos.pages.fm/api/v1/shops/999/orders?api_key=' + API_KEY + '&page_number=1'),
    'https://pos.pages.fm/api/v1/shops/999/orders?api_key=***&page_number=1',
  );
});

test('Pancake readiness evaluates missing config, pending, expired, revoked, fixture-ready, live BLOCKED_EXTERNAL, and rejects inline secrets', () => {
  assert.throws(
    () => evaluatePancakeReadiness({ ...BASE_SCOPE, apiKey: API_KEY }, { hasApiKey: true }, { now: () => FIXED_NOW_MS }),
    /credentialRef instead of inline secret/,
  );

  const missing = evaluatePancakeReadiness({ tenantId: TENANT_ID }, {}, { now: () => FIXED_NOW_MS });
  assert.equal(missing.ready, false);
  assert.equal(missing.state, 'NOT_CONFIGURED');
  assert.ok(missing.missing.includes('connectionId'));
  assert.ok(missing.missing.includes('credentialRef'));
  assert.ok(missing.missing.includes('storeId'));
  assert.ok(missing.missing.includes('vault.apiKey'));

  const pending = evaluatePancakeReadiness(
    { ...BASE_SCOPE, status: 'pending', provenance: 'fixture' },
    { hasApiKey: true, fixtureBaseUrl: 'http://127.0.0.1:4190/api/v1' },
    { now: () => FIXED_NOW_MS },
  );
  assert.equal(pending.state, 'PENDING_ACTIVATION');
  assert.equal(pending.ready, false);

  const expired = evaluatePancakeReadiness(
    { ...BASE_SCOPE, status: 'active', expiresAt: '2026-12-06T11:59:59.000Z' },
    { hasApiKey: true },
    { now: () => FIXED_NOW_MS },
  );
  assert.equal(expired.state, 'EXPIRED');

  const revoked = evaluatePancakeReadiness(
    { ...BASE_SCOPE, status: 'revoked', revokedAt: '2026-12-05T00:00:00.000Z' },
    { hasApiKey: true },
    { now: () => FIXED_NOW_MS },
  );
  assert.equal(revoked.state, 'REVOKED');

  const fixtureReady = evaluatePancakeReadiness(
    { ...BASE_SCOPE, status: 'active', provenance: 'fixture' },
    { hasApiKey: true, fixtureBaseUrl: 'http://127.0.0.1:4190/api/v1' },
    { now: () => FIXED_NOW_MS },
  );
  assert.equal(fixtureReady.ready, true);
  assert.equal(fixtureReady.state, 'READY_FIXTURE');
  assert.equal(fixtureReady.code, 'OK');

  const liveBlocked = evaluatePancakeReadiness(
    { ...BASE_SCOPE, status: 'active', provenance: 'live' },
    { hasApiKey: true },
    { now: () => FIXED_NOW_MS },
  );
  assert.equal(liveBlocked.ready, false);
  assert.equal(liveBlocked.state, 'BLOCKED_EXTERNAL');
  assert.equal(liveBlocked.code, 'BLOCKED_EXTERNAL');
  assert.ok(liveBlocked.blockers.includes('no_local_official_pancake_sdk_installed'));
});

test('Pancake reader executes bounded read-only shop, products, order, orders, and returns over local loopback fixture without leaking PII', async t => {
  const state = { apiKey: API_KEY, requests: [] };
  const server = createFixturePancakeServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/api/v1';

  const reader = createPancakePosReader(
    BASE_SCOPE,
    { credentialRef: CREDENTIAL_REF, apiKey: API_KEY },
    { baseUrl, now: () => FIXED_NOW_MS, maxRequests: 15 },
  );

  // Shop discovery
  const shop = await reader.readShop();
  assert.deepEqual(shop, {
    id: SHOP_ID,
    name: 'Fixture Pancake POS Shop',
    status: 'ACTIVE',
    currency: 'VND',
    timezone: 'Asia/Ho_Chi_Minh',
  });

  // Paginated products
  const productsPage1 = await reader.listProducts(1);
  assert.equal(productsPage1.rows.length, 2);
  assert.equal(productsPage1.rows[0].code, 'SKU-A');
  assert.equal(productsPage1.rows[0].remainQuantity, 12);
  assert.equal(productsPage1.rows[1].status, 'DELETED');
  assert.equal(productsPage1.rows[1].remainQuantity, null);
  assert.equal(productsPage1.more, true);
  assert.equal(productsPage1.nextPage, 2);

  const productsPage2 = await reader.listProducts(2);
  assert.equal(productsPage2.rows.length, 1);
  assert.equal(productsPage2.rows[0].code, '106');
  assert.equal(productsPage2.more, false);
  assert.equal(productsPage2.nextPage, null);

  // Single order detail + PII stripping + 404 => null
  const order = await reader.readOrder(480);
  assert.equal(order.externalOrderId, '480');
  assert.equal(order.sourceName, 'pancake');
  assert.equal(order.status, 'paid');
  assert.equal(order.eligibleForRevenue, false);
  assert.equal(order.sourceOrderTotal, '3905000');
  assert.equal(order.sourcePaidTotal, '3905000');
  assert.equal(order.placedAt, '2026-12-01T03:04:38.590Z');
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].sku, 'SKU001');
  const serializedOrder = JSON.stringify(order);
  assert.ok(!serializedOrder.includes('Nguyen Van A'));
  assert.ok(!serializedOrder.includes('0901234567'));
  assert.ok(!serializedOrder.includes('buyer@example.com'));
  assert.ok(!serializedOrder.includes('123 Secret St'));

  assert.equal(await reader.readOrder(999), null);

  // Bounded order pages + cursor continuation + unknown status preservation
  const ordersPage1 = await reader.readOrders(WINDOW);
  assert.equal(ordersPage1.records.length, 1);
  assert.equal(ordersPage1.records[0].externalOrderId, '480');
  assert.equal(ordersPage1.records[0].status, 'fulfilled');
  assert.equal(ordersPage1.records[0].eligibleForRevenue, false);
  assert.ok(!JSON.stringify(ordersPage1.records[0]).includes('0909998888'));
  assert.deepEqual(ordersPage1.nextCursor, {
    resource: 'orders',
    from: WINDOW.from,
    through: WINDOW.through,
    marker: 2,
  });

  // Cross-resource cursor must be rejected
  await assert.rejects(reader.readRefunds(WINDOW, ordersPage1.nextCursor), /Invalid Pancake continuation/);

  const ordersPage2 = await reader.readOrders(WINDOW, ordersPage1.nextCursor);
  assert.equal(ordersPage2.records.length, 1);
  assert.equal(ordersPage2.records[0].externalOrderId, '482');
  assert.equal(ordersPage2.records[0].status, 'unknown');
  assert.equal(ordersPage2.records[0].sourcePaidTotal, null);
  assert.equal(ordersPage2.records[0].items, null);
  assert.equal(ordersPage2.nextCursor, null);

  // Bounded returns pages
  const returnsPage1 = await reader.readRefunds(WINDOW);
  assert.equal(returnsPage1.records.length, 1);
  assert.equal(returnsPage1.records[0].externalRefundId, 'ret-1001');
  assert.equal(returnsPage1.records[0].externalOrderId, '480');
  assert.equal(returnsPage1.records[0].requestedRefundAmount, '50000');
  assert.equal(returnsPage1.nextCursor.marker, 2);

  const returnsPage2 = await reader.readRefunds(WINDOW, returnsPage1.nextCursor);
  assert.equal(returnsPage2.records.length, 1);
  assert.equal(returnsPage2.records[0].externalRefundId, 'ret-1002');
  assert.equal(returnsPage2.records[0].requestedRefundAmount, null);
  assert.equal(returnsPage2.nextCursor, null);

  // All upstream requests strictly GET (read-only)
  assert.ok(state.requests.length >= 9);
  assert.ok(state.requests.every(req => req.method === 'GET'));
});

test('Pancake reader blocks live canonical network by default, rejects untrusted hosts, enforces scope/budget, and sanitizes auth/rate-limit errors', async t => {
  // Default canonical live origin fails closed with BLOCKED_EXTERNAL
  assert.throws(
    () => createPancakePosReader(BASE_SCOPE, { credentialRef: CREDENTIAL_REF, apiKey: API_KEY }),
    err => err.code === 'BLOCKED_EXTERNAL',
  );

  // Untrusted host or insecure remote HTTP rejected
  assert.throws(
    () => createPancakePosReader(
      BASE_SCOPE,
      { credentialRef: CREDENTIAL_REF, apiKey: API_KEY },
      { baseUrl: 'https://evil.example.com/api/v1' },
    ),
    /outside official allowlist/,
  );
  assert.throws(
    () => createPancakePosReader(
      BASE_SCOPE,
      { credentialRef: CREDENTIAL_REF, apiKey: API_KEY },
      { baseUrl: 'http://pos.pages.fm/api/v1' },
    ),
    /requires HTTPS/,
  );

  // Mismatched credentialRef rejected
  assert.throws(
    () => createPancakePosReader(
      BASE_SCOPE,
      { credentialRef: 'vault:tenants/tenant-b/pancake/other', apiKey: API_KEY },
      { baseUrl: 'http://127.0.0.1:4190/api/v1' },
    ),
    /must match connection credentialRef/,
  );

  const state = { apiKey: API_KEY, requests: [] };
  const server = createFixturePancakeServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/api/v1';

  // Invalid api_key (HTTP 403 + error_code 105) => code '42501', never leaks api_key
  const badKeyReader = createPancakePosReader(
    BASE_SCOPE,
    { credentialRef: CREDENTIAL_REF, apiKey: 'leaked-bad-key-xyz' },
    { baseUrl, now: () => FIXED_NOW_MS },
  );
  await assert.rejects(
    badKeyReader.readShop(),
    err => {
      assert.equal(err.message, 'Pancake POS read failed');
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes('leaked-bad-key-xyz'));
      return true;
    },
  );

  // HTTP 200 envelope with success:false and error_code 105 => code '42501'
  state.forceResponse = { status: 200, body: { success: false, error_code: 105, message: API_KEY } };
  const envelopeReader = createPancakePosReader(
    BASE_SCOPE,
    { credentialRef: CREDENTIAL_REF, apiKey: API_KEY },
    { baseUrl, now: () => FIXED_NOW_MS },
  );
  await assert.rejects(
    envelopeReader.readOrders(WINDOW),
    err => err.code === '42501' && !err.message.includes(API_KEY),
  );

  // HTTP 429 => category 'rate_limit'
  state.forceResponse = { status: 429, body: { success: false, message: 'Too many requests ' + API_KEY } };
  await assert.rejects(
    envelopeReader.readOrders(WINDOW),
    err => err.category === 'rate_limit' && err.code === undefined && !err.message.includes(API_KEY),
  );
  state.forceResponse = null;

  // Cross-shop response tampering rejected
  state.returnedOrderShopId = 123456;
  await assert.rejects(envelopeReader.readOrder(480), /outside authorized shop/);
  state.returnedOrderShopId = null;

  // Currency mismatch rejected
  state.returnedOrderCurrency = 'USD';
  await assert.rejects(envelopeReader.readOrder(480), /currency mismatch/);
  state.returnedOrderCurrency = null;

  // Naive timestamp rejected when sourceTimezone is UTC
  const utcReader = createPancakePosReader(
    { ...BASE_SCOPE, sourceTimezone: 'UTC' },
    { credentialRef: CREDENTIAL_REF, apiKey: API_KEY },
    { baseUrl, now: () => FIXED_NOW_MS },
  );
  await assert.rejects(utcReader.readOrder(480), /no authorized timezone/);

  // Window > 7 days rejected
  await assert.rejects(
    envelopeReader.readOrders({ from: WINDOW.from, through: WINDOW.from + 8 * 86_400 }),
    /seven-day window/,
  );

  // Bounded request budget enforced
  const budgetedReader = createPancakePosReader(
    BASE_SCOPE,
    { credentialRef: CREDENTIAL_REF, apiKey: API_KEY },
    { baseUrl, now: () => FIXED_NOW_MS, maxRequests: 1 },
  );
  await budgetedReader.readShop();
  await assert.rejects(budgetedReader.readShop(), /bounded request budget/);

  // Direct error classifier checks
  const transient = classifyPancakeError({ httpStatus: 503 });
  assert.equal(transient.code, undefined);
  assert.equal(transient.category, undefined);
});
