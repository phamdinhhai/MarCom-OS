const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');
const { bindKiotVietReads, discoverKiotVietBranches } = require('../commerce/kiotviet');
const { createTikTokShopReader, refreshTikTokShopCredentials } = require('../commerce/tiktok_shop');

const window = { from: 1796083200, through: 1796169599 };
const scope = { tenantId: 'tenant-a', connectionId: 'connection-a' };
const ORDER_ID = '9007199254740993556';

test('TikTok Shop SDK signs available read calls and continues bounded orders and return pages', async () => {
  const seen = [];
  const shop = { ...scope, storeId: 'shop-1' };
  const reader = await createTikTokShopReader(shop, {
    storeId: shop.storeId, appKey: 'synthetic-app', appSecret: 'synthetic-secret',
    accessToken: 'synthetic-token', shopCipher: 'synthetic-cipher',
  }, async (input, options) => {
    const url = new URL(input);
    const request = [options.method, url.pathname];
    seen.push(request);
    assert.match(url.searchParams.get('sign'), /^[0-9a-f]{64}$/);
    assert.equal(url.searchParams.get('shop_cipher'), 'synthetic-cipher');
    assert.equal(options.redirect, 'error');
    const body = options.body ? JSON.parse(String(options.body)) : undefined;
    if (url.pathname === '/order/202309/orders/search') {
      assert.deepEqual(body, { update_time_ge: window.from, update_time_lt: window.through + 1 });
      const orders = url.searchParams.get('page_token') ? [] : [{ id: ORDER_ID }];
      return Response.json({ code: 0, data: { orders, next_page_token: orders.length ? 'next' : '' } });
    }
    if (url.pathname === '/order/202507/orders') {
      assert.equal(url.searchParams.get('ids'), ORDER_ID);
      return Response.json({ code: 0, data: { orders: [{
        id: ORDER_ID, status: 'COMPLETED', create_time: window.from, update_time: window.through,
        payment: { total_amount: '93000.125', currency: 'VND' }, line_items: [{ id: 'line-1', sku_id: 'sku-1' }],
      }] } });
    }
    assert.equal(url.pathname, '/return_refund/202602/returns/search');
    assert.deepEqual(body, { update_time_ge: window.from, update_time_lt: window.through + 1 });
    return Response.json({ code: 0, data: { return_orders: [{
      return_id: 'return-1', order_id: ORDER_ID, return_status: 'RETURN_OR_REFUND_REQUEST_PENDING',
      update_time: window.through, refund_amount: { currency: 'VND', refund_total: '7500' },
    }] } });
  });

  const first = await reader.readOrders(window);
  assert.equal(first.records[0].externalOrderId, ORDER_ID);
  assert.equal(first.records[0].sourceName, 'tiktok_shop');
  assert.equal(first.records[0].sourceOrderTotal, '93000.125');
  assert.equal(first.records[0].eligibleForRevenue, false);
  assert.equal(first.records[0].items[0].itemId, 'line-1');
  assert.equal(first.nextCursor.marker, 'next');
  assert.deepEqual(await reader.readOrders(window, first.nextCursor), { records: [], nextCursor: null });
  await assert.rejects(reader.readRefunds(window, first.nextCursor), /continuation/);
  const returns = await reader.readRefunds(window);
  assert.equal(returns.records[0].requestedRefundAmount, '7500');
  assert.equal(returns.records[0].externalOrderId, ORDER_ID);
  assert.equal(returns.nextCursor, null);
  assert.deepEqual(seen, [
    ['POST', '/order/202309/orders/search'], ['GET', '/order/202507/orders'],
    ['POST', '/order/202309/orders/search'], ['POST', '/return_refund/202602/returns/search'],
  ]);
});

test('TikTok Shop refresh preserves the scoped credential record and rotates both tokens', async () => {
  const refreshed = await refreshTikTokShopCredentials({ appKey: 'app', appSecret: 'secret', serviceId: 'service', refreshToken: 'old-refresh', accessToken: 'old-access' },
    () => ({ refresh: async token => { assert.equal(token, 'old-refresh'); return { accessToken: 'new-access', refreshToken: 'new-refresh', accessTokenExpireIn: 123, refreshTokenExpireIn: 456 }; } }));
  assert.deepEqual(refreshed, { appKey: 'app', appSecret: 'secret', serviceId: 'service', refreshToken: 'new-refresh', accessToken: 'new-access', accessTokenExpireIn: 123, refreshTokenExpireIn: 456 });
});

test('KiotViet scopes invoice and return reads to the branch and links return IDs to invoice IDs', async () => {
  const base = {
    branchId: 77, status: 3, statusValue: 'Completed', createdDate: '2026-12-01 10:00:00',
    modifiedDate: '2026-12-01 12:00:00', purchaseDate: '2026-12-01 10:30:00',
  };
  const reader = bindKiotVietReads({
    invoices: { async list(params) {
      assert.deepEqual(params.branchIds, [77]);
      assert.equal(params.currentItem, 0);
      return { total: 1, data: [{ ...base, id: ORDER_ID, total: 500000, totalPayment: 500000,
        invoiceDetails: [{ productId: 8, productCode: 'SKU-8', quantity: 2 }] }] };
    } },
    returns: { async list(params) {
      assert.equal(params.lastModifiedFrom, new Date(window.from * 1000).toISOString());
      if (params.currentItem === 0) return { total: 3, data: [
        { ...base, branchId: 99, id: 5, invoiceId: 1 },
        { ...base, id: 6, invoiceId: ORDER_ID, returnTotal: 100000 },
      ] };
      assert.equal(params.currentItem, 2);
      return { total: 3, data: [{ ...base, id: 7, invoiceId: ORDER_ID, returnTotal: null }] };
    } },
  }, { ...scope, storeId: 77, currency: 'VND', sourceTimezone: 'Asia/Ho_Chi_Minh' });
  const invoices = await reader.readOrders(window);
  const invoice = invoices.records[0];
  assert.equal(invoice.externalOrderId, ORDER_ID);
  assert.equal(invoice.sourceOrderTotal, '500000');
  assert.equal(invoice.eligibleForRevenue, false);
  assert.equal(invoice.placedAt, '2026-12-01T03:30:00.000Z');
  assert.equal(invoice.items[0].modelId, 'SKU-8');
  const first = await reader.readRefunds(window);
  assert.equal(first.records.length, 1);
  assert.equal(first.records[0].requestedRefundAmount, '100000');
  assert.equal(first.records[0].externalOrderId, invoice.externalOrderId);
  assert.equal(first.nextCursor.marker, 2);
  const last = await reader.readRefunds(window, first.nextCursor);
  assert.equal(last.records[0].requestedRefundAmount, null);
  assert.equal(last.nextCursor, null);
});

test('published KiotViet SDK obtains a fixture token and calls the invoice and return read endpoints', async t => {
  const { KiotVietClient } = await import('kiotviet-client-sdk');
  const observed = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    observed.push({ path: url.pathname, method: request.method, params: url.search,
      authorization: request.headers.authorization, retailer: request.headers.retailer,
      form: Buffer.concat(chunks).toString() });
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(url.pathname === '/connect/token'
      ? { access_token: 'synthetic-token', expires_in: 3600 }
      : { data: [], total: 0 }));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const client = new KiotVietClient({ clientId: 'fixture-client', clientSecret: 'fixture-secret',
    retailerName: 'fixture-retailer', timeout: 1000, baseUrl, tokenUrl: baseUrl + '/connect/token' });
  const reader = bindKiotVietReads(client, { ...scope, storeId: '77', currency: 'VND' });
  assert.deepEqual(await reader.readOrders(window), { records: [], nextCursor: null });
  assert.deepEqual(await reader.readRefunds(window), { records: [], nextCursor: null });
  assert.deepEqual(observed.map(row => [row.method, row.path]), [
    ['POST', '/connect/token'], ['GET', '/invoices'], ['GET', '/returns'],
  ]);
  assert.equal(new URLSearchParams(observed[0].form).get('scopes'), 'PublicApi.Access');
  assert.equal(observed[1].authorization, 'Bearer synthetic-token');
  assert.equal(observed[1].retailer, 'fixture-retailer');
  assert.equal(new URLSearchParams(observed[1].params).get('branchIds[]'), '77');
});

test('KiotViet discovery uses the SDK branch resource after client-credential authentication', async () => {
  assert.deepEqual(await discoverKiotVietBranches({ clientId: 'fixture-client', clientSecret: 'fixture-secret', retailerName: 'fixture-retailer' }, () => ({ branches: { list: async params => {
    assert.equal(params.pageSize, 100);
    return { data: [{ id: 77, branchName: 'Fixture branch', status: 'Active' }] };
  } } })), [{ id: '77', name: 'Fixture branch', status: 'Active' }]);
});
