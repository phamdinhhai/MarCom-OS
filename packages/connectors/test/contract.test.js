const assert = require('node:assert/strict');
const test = require('node:test');
const { createAdportMetaReader } = require('../ads/adport');
const { bindShopeeReads, createShopeeReader, syncShopeePage } = require('../commerce/shopee');

const scope = { tenantId: 'tenant-a', connectionId: 'connection-a' };

test('Adport SDK discovers approved accounts, lists campaigns and reads exact daily metrics', async () => {
  const day = '2026-12-01';
  const routes = {
    '/v25.0/me/adaccounts': [
      { account_id: '123', currency: 'VND', name: 'Approved', account_status: 1 },
      { account_id: '999', currency: 'USD', name: 'Out of scope' },
    ],
    '/v25.0/act_123/campaigns': [{ id: '456', account_id: '123', name: 'Fixture campaign', status: 'PAUSED' }],
    '/v25.0/456': { id: '456', account_id: '123', name: 'Fixture campaign', status: 'PAUSED' },
    '/v25.0/act_123/insights': [{
      account_id: '123', account_currency: 'VND', date_start: day, date_stop: day,
      spend: '100000000', impressions: '1000', clicks: '80',
      actions: [], action_values: [{ action_type: 'omni_purchase', value: '1234567890' }],
    }],
  };
  const paths = [];
  const reader = await createAdportMetaReader({
    ...scope, accounts: [{ id: '123', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh' }],
  }, 'synthetic', async (input, options) => {
    const url = new URL(input);
    paths.push(url.pathname);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(url.origin, 'https://graph.facebook.com');
    if (url.pathname.endsWith('/insights')) {
      assert.deepEqual(JSON.parse(url.searchParams.get('time_range')), { since: day, until: day });
      assert.equal(url.searchParams.get('level'), 'account');
    }
    assert.ok(routes[url.pathname], url.pathname);
    const result = routes[url.pathname];
    return Response.json(Array.isArray(result) ? { data: result } : result);
  });

  assert.deepEqual(await reader.listAccounts(), [{
    id: '123', name: 'Approved', status: 'ACTIVE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh',
  }]);
  assert.deepEqual(await reader.listCampaigns('act_123'), [
    { id: '456', accountId: '123', name: 'Fixture campaign', status: 'PAUSED' },
  ]);
  assert.deepEqual(await reader.readDaily('123', day), [{
    ...scope, provider: 'meta', sourceName: 'meta', accountId: '123', sourceDate: day,
    sourceTimezone: 'Asia/Ho_Chi_Minh', currency: 'VND', spend: '100000000',
    impressions: '1000', clicks: '80', platformConversions: null, platformValue: '1234567890',
  }]);
  await assert.rejects(reader.listCampaigns('999'), /outside authorized/);
  await assert.rejects(reader.readDaily('123', '2026-02-30'), /calendar date/);
  assert.equal(paths.length, 3);
  assert.equal((await reader.readCampaign('123', '456')).id, '456');
  await assert.rejects(reader.readCampaign('123', '999'), /outside scoped listing/);
  assert.ok(!paths.includes('/v25.0/999'));
  assert.deepEqual(Object.keys(reader), ['listAccounts', 'listCampaigns', 'readCampaign', 'readDaily', 'readCampaignDaily']);
});

test('Adport rejects mismatched daily currency and leaves omitted measurements unknown', async () => {
  const row = { account_id: '123', account_currency: 'USD', date_start: '2026-12-01', date_stop: '2026-12-01' };
  let status = 200;
  const reader = await createAdportMetaReader({
    ...scope, accounts: [{ id: '123', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh' }],
  }, 'synthetic', async () => Response.json({ data: [row] }, { status }));
  await assert.rejects(reader.readDaily('123', row.date_start), /does not match/);
  row.account_currency = 'VND';
  const [mapped] = await reader.readDaily('123', row.date_start);
  assert.equal(mapped.spend, null);
  assert.equal(mapped.platformValue, null);
  status = 403;
  await assert.rejects(reader.readDaily('123', row.date_start), { code: '42501' });
  status = 429;
  await assert.rejects(reader.readDaily('123', row.date_start), { category: 'rate_limit' });
});

test('Shopee uses update windows, resumes a cursor and retains unknown payment status', async () => {
  const through = Math.floor(Date.now() / 1000) - 60;
  const window = { from: through - 50, through };
  const raws = [
    { order_sn: 'paid', order_status: 'COMPLETED', create_time: through - 40,
      pay_time: new Date((through - 30) * 1000), currency: 'VND', total_amount: 500000000,
      item_list: [{ item_id: 3, model_id: 9, model_quantity_purchased: 1 }] },
    { order_sn: 'unpaid', order_status: 'UNPAID', pay_time: new Date(0) },
    { order_sn: 'cancelled', order_status: 'CANCELLED', pay_time: through - 30 },
    { order_sn: 'unknown', order_status: 'UNRECOGNIZED' },
  ];
  const sdk = { order: {
    async getOrderList(params) {
      assert.equal(params.time_range_field, 'update_time');
      assert.equal(params.time_from, window.from);
      assert.equal(params.time_to, window.through);
      if (!params.cursor) return { response: { order_list: raws.slice(0, 2), more: true, next_cursor: 'resume' } };
      assert.equal(params.cursor, 'resume');
      return { response: { order_list: raws.slice(2), more: false } };
    },
    async getOrderDetail(params) {
      assert.equal(params.response_optional_fields, 'item_list,pay_time,total_amount');
      return { response: { order_list: raws.filter(row => params.order_sn_list.includes(row.order_sn)) } };
    },
  } };
  const reader = bindShopeeReads(sdk, { ...scope, shopId: 10 });
  const first = await reader.readOrders(window);
  assert.equal(first.watermark, null);
  assert.equal(first.records[0].sourceOrderTotal, '500000000');
  assert.deepEqual(first.records[0].items, [{ itemId: '3', modelId: '9', quantity: 1 }]);
  assert.equal(first.records[0].eligibleForRevenue, true);
  assert.equal(first.records[1].paidAt, null);
  assert.equal(first.records[1].eligibleForRevenue, false);
  await assert.rejects(reader.readOrders({ ...window, from: window.from + 1 }, first.nextCursor), /another window/);
  const second = await reader.readOrders(window, first.nextCursor);
  assert.equal(second.records[0].eligibleForRevenue, false);
  assert.equal(second.records[1].status, 'unknown');
  assert.equal(second.watermark, new Date(through * 1000).toISOString());
  assert.equal(second.nextCursor, null);
});

test('Shopee paginates refund requests independently of order cursors', async () => {
  const through = Math.floor(Date.now() / 1000) - 60;
  const calls = [];
  const sdk = { returns: { async getReturnList(params) {
    calls.push(params);
    return { response: { return: [{ return_sn: 'ret-' + params.page_no, order_sn: 'paid', refund_amount: 30000000,
      currency: 'VND', status: 'ACCEPTED', update_time: through }], more: params.page_no === 1 } };
  } } };
  const reader = bindShopeeReads(sdk, { ...scope, shopId: 10 });
  const window = { from: through - 50, through };
  const first = await reader.readRefunds(window);
  const second = await reader.readRefunds(window, first.nextCursor);
  assert.deepEqual(calls.map(call => call.page_no), [1, 2]);
  assert.equal(calls[1].update_time_from, window.from);
  assert.equal(first.records[0].requestedRefundAmount, '30000000');
  assert.equal(first.records[0].externalOrderId, 'paid');
  assert.equal(first.watermark, null);
  assert.equal(second.nextCursor, null);
  assert.ok(second.watermark);
});

test('Shopee installed SDK initializes a scoped read surface without network traffic', async () => {
  const reader = await createShopeeReader({ ...scope, shopId: 10 },
    { partnerId: 42, partnerKey: 'synthetic' },
    { async get() { return null; }, async store() {}, async clear() {} });
  assert.deepEqual(Object.keys(reader), ['readShop', 'listProducts', 'readOrder', 'readOrders', 'readRefunds']);
});

test('Shopee sync resumes an inclusive watermark and propagates sink failure', async () => {
  const previous = '2026-11-30T00:00:00.000Z';
  const from = Date.parse(previous) / 1000;
  const through = from + 30;
  const cursor = { resource: 'orders', from, through, marker: 'second' };
  const terminal = new Date(through * 1000).toISOString();
  let reads = 0;
  const reader = { async readOrders(window, continuation) {
    reads++;
    assert.deepEqual(window, { from, through });
    assert.deepEqual(continuation, cursor);
    return { records: [{ externalOrderId: 'first' }], nextCursor: null, watermark: terminal };
  } };
  const job = { from: from - 60, through, cursor: JSON.stringify(cursor), watermark: previous };
  await assert.rejects(syncShopeePage(reader, 'orders', job, async () => {
    throw new Error('Synthetic upsert failure');
  }), /Synthetic upsert failure/);
  const result = await syncShopeePage(reader, 'orders', job, async (rows, checkpoint) => {
    assert.deepEqual(rows, [{ externalOrderId: 'first' }]);
    assert.deepEqual(checkpoint, { cursor: null, watermark: terminal });
  });
  assert.deepEqual(result, { count: 1, hasMore: false });
  assert.equal(reads, 2);
});
