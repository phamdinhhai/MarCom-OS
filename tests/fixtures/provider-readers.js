const { createServer } = require('node:http');
const { createAdportMetaReader } = require('../../packages/connectors/ads/adport');
const { createGoogleReader } = require('../../packages/connectors/ads/google');
const { createTikTokReader } = require('../../packages/connectors/ads/tiktok');
const { bindShopeeReads } = require('../../packages/connectors/commerce/shopee');
const { createTikTokShopReader } = require('../../packages/connectors/commerce/tiktok_shop');
const { bindKiotVietReads } = require('../../packages/connectors/commerce/kiotviet');
const { DAY, googleFixture, tikTokFixture } = require('../../packages/connectors/test/fixtures/ads-coverage');

const DAY_START = Date.parse(DAY + 'T00:00:00Z') / 1000;
const SYNTHETIC = 'synthetic';

async function shopeeFixture(scope, shopId, cleanup) {
  const { ShopeeSDK } = await import('@congminh1254/shopee-sdk');
  const orders = [
    { order_sn: 'order-001', order_status: 'COMPLETED', currency: 'VND', total_amount: 876543,
      create_time: DAY_START + 200, update_time: DAY_START + 300, pay_time: DAY_START + 220,
      item_list: [{ item_id: 661, model_id: 2, model_quantity_purchased: 3 }] },
    { order_sn: 'shopee-fixture-unpaid', order_status: 'UNPAID', currency: 'VND',
      create_time: DAY_START + 100, update_time: DAY_START + 320, pay_time: 0 },
  ];
  const returns = [
    { return_sn: 'shopee-fixture-return-1', order_sn: 'order-001', status: 'PROCESSING',
      currency: 'VND', refund_amount: 54321, update_time: DAY_START + 360 },
    { return_sn: 'shopee-fixture-return-2', order_sn: 'order-001', status: 'COMPLETED',
      currency: 'VND', update_time: DAY_START + 380 },
  ];
  const api = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const query = url.searchParams;
    let data;
    if (request.method === 'GET' && query.get('shop_id') === String(shopId) && query.has('sign')) {
      if (url.pathname.endsWith('/order/get_order_list') && query.get('time_range_field') === 'update_time') {
        const next = query.get('cursor') === 'fixture-next';
        data = { order_list: [{ order_sn: orders[next ? 1 : 0].order_sn }], more: !next,
          next_cursor: next ? '' : 'fixture-next' };
      } else if (url.pathname.endsWith('/order/get_order_detail')) {
        const ids = (query.get('order_sn_list') ?? '').split(',');
        data = { order_list: orders.filter(order => ids.includes(order.order_sn)) };
      } else if (url.pathname.endsWith('/shop/get_shop_info')) {
        data = { shop_name: 'Fixture Shopee shop', region: 'VN', status: 'NORMAL' };
      } else if (url.pathname.endsWith('/product/get_item_list') && query.get('page_size') === '25') {
        data = { item: [{ item_id: 661, item_status: 'NORMAL' }], has_next_page: false };
      } else if (url.pathname.endsWith('/returns/get_return_list')) {
        const next = query.get('page_no') === '2';
        data = { return: [returns[next ? 1 : 0]], more: !next };
      }
    }
    response.writeHead(data ? 200 : 400, { 'content-type': 'application/json' });
    response.end(JSON.stringify(data ? { error: '', response: data } : { error: 'fixture_route_mismatch' }));
  });
  await new Promise((resolve, reject) => {
    api.once('error', reject);
    api.listen(0, '127.0.0.1', resolve);
  });
  cleanup.push(() => new Promise(resolve => api.close(resolve)));
  const sdk = new ShopeeSDK({
    partner_id: 42, partner_key: SYNTHETIC, shop_id: shopId,
    base_url: 'http://127.0.0.1:' + api.address().port + '/api/v2', timeout_ms: 3000,
  }, {
    async get() {
      return { shop_id: shopId, access_token: SYNTHETIC, refresh_token: SYNTHETIC };
    },
    async store() { throw new Error('Unexpected fixture token refresh'); },
    async clear() { throw new Error('Unexpected fixture token clear'); },
  });
  return bindShopeeReads(sdk, { ...scope, shopId });
}

function metaFixture(a) {
  return async (input, options) => {
    const url = new URL(input);
    if (options.method !== 'GET') throw new Error('Unexpected Meta fixture mutation');
    const id = a.asset_id;
    let data;
    if (url.pathname.endsWith('/me/adaccounts')) {
      data = [{ account_id: id, name: 'Fixture Meta account', currency: a.currency, account_status: 1 }];
    } else if (url.pathname.endsWith('/act_' + id + '/campaigns')) {
      data = [{ id: '8877', account_id: id, name: 'Fixture Meta campaign', status: 'PAUSED' }];
    } else if (url.pathname.endsWith('/8877')) {
      return Response.json({ id: '8877', account_id: id, name: 'Fixture Meta campaign', status: 'PAUSED' });
    } else if (url.pathname.endsWith('/act_' + id + '/insights')) {
      const range = JSON.parse(url.searchParams.get('time_range'));
      if (range.since !== DAY || range.until !== DAY) throw new Error('Unexpected Meta fixture date');
      if (url.searchParams.get('level') === 'campaign') {
        return Response.json({ data: [{ account_id: id, account_currency: a.currency,
          date_start: DAY, date_stop: DAY, campaign_id: '8877', campaign_name: 'Fixture Meta campaign',
          spend: '72000', impressions: '800', clicks: '20' }] });
      }
      data = [{ account_id: id, account_currency: a.currency, date_start: DAY, date_stop: DAY,
        spend: '321000.25', impressions: '1100', action_values: [{ action_type: 'omni_purchase', value: '654000' }] }];
    }
    if (!data) throw new Error('Unexpected Meta fixture endpoint');
    return Response.json({ data });
  };
}

function tikTokShopTransport(input, options) {
  const route = new URL(input);
  if (!route.searchParams.has('sign')) throw new Error('Unsigned TikTok Shop fixture request');
  const orderId = '9007199254740993556';
  if (route.pathname === '/authorization/202309/shops' && options.method === 'GET') {
    return Response.json({ code: 0, data: { shops: [
      { id: 'other-shop', cipher: 'out-of-scope' },
      { id: 'fixture-shop', cipher: 'synthetic', name: 'Fixture TikTok Shop', region: 'VN' },
    ] } });
  }
  if (route.pathname === '/order/202309/orders/search' && options.method === 'POST') {
    return Response.json({ code: 0, data: { orders: [{ id: orderId }] } });
  }
  if (route.pathname === '/product/202309/products/search' && options.method === 'POST') {
    return Response.json({ code: 0, data: { products: [{ id: 'fixture-product-1', title: 'Fixture TikTok Product', status: 'AVAILABLE' }] } });
  }
  if (route.pathname === '/order/202507/orders' && options.method === 'GET') {
    return Response.json({ code: 0, data: { orders: [{
      id: orderId, status: 'COMPLETED', create_time: DAY_START + 50, update_time: DAY_START + 200,
      payment: { total_amount: '93000.125', currency: 'VND' },
      line_items: [{ id: 'fixture-item-1', sku_id: 'fixture-sku-1' }],
    }] } });
  }
  if (route.pathname === '/return_refund/202602/returns/search' && options.method === 'POST') {
    return Response.json({ code: 0, data: { return_orders: [{
      return_id: 'tiktok-shop-fixture-return', order_id: orderId,
      return_status: 'RETURN_OR_REFUND_REQUEST_PENDING', update_time: DAY_START + 300,
      refund_amount: { currency: 'VND', refund_total: '7500' },
    }] } });
  }
  throw new Error('Unexpected TikTok Shop fixture route');
}

function kiotVietFixture(scope, asset) {
  const branchId = Number(asset.asset_id);
  const branch = { branchId, status: 3, statusValue: 'Completed',
    createdDate: DAY + ' 11:00:00', modifiedDate: DAY + ' 13:00:00' };
  const invoice = { ...branch, id: '731', total: 268000,
    invoiceDetails: [{ productId: 8, productCode: 'FIXTURE-SKU', quantity: 2 }] };
  return bindKiotVietReads({
    branches: { list: async () => ({
      total: 2, data: [
        { id: branchId, branchName: 'Fixture KiotViet Branch', branchCode: 'KV-77',
          isActive: true, isMain: true, retailerId: 5001 },
        { id: branchId + 1, branchName: 'Secondary KiotViet Branch', branchCode: 'KV-78',
          isActive: true, isMain: false, retailerId: 5001 },
      ],
    }) },
    products: { list: async () => ({
      total: 2, data: [
        { id: 8, code: 'FIXTURE-SKU', name: 'Fixture KiotViet Item', isActive: true,
          inventories: [{ branchId, onHand: 12 }] },
        { id: 9, code: 'OTHER-BRANCH-SKU', name: 'Other Branch Item', isActive: true,
          inventories: [{ branchId: branchId + 1, onHand: 5 }] },
      ],
    }) },
    invoices: {
      list: async ({ branchIds }) => ({
        total: 1, data: [{ ...invoice, branchId: branchIds[0] }],
      }),
      getById: async (id) => {
        if (String(id) === '731') return invoice;
        const error = new Error('Not found');
        error.name = 'NotFoundError';
        error.status = 404;
        throw error;
      },
    },
    returns: { list: async () => ({ total: 1, data: [{ ...branch, id: '732', invoiceId: '731', returnTotal: 18000 }] }) },
  }, { ...scope, storeId: asset.asset_id, currency: asset.currency, sourceTimezone: asset.source_timezone });
}

async function providerFixture(a, cleanup) {
  if (a.source_type !== 'provider_fixture') throw new TypeError('Fixture transport requires a fixture asset');
  const scope = { tenantId: a.tenant_id, connectionId: a.connection_id,
    accounts: [{ id: a.asset_id, currency: a.currency, timezone: a.source_timezone }] };
  switch (a.provider) {
    case 'meta': return createAdportMetaReader(scope, SYNTHETIC, metaFixture(a));
    case 'google': return createGoogleReader(scope, {
      clientId: SYNTHETIC, clientSecret: SYNTHETIC, refreshToken: SYNTHETIC, developerToken: SYNTHETIC,
    }, googleFixture([], a.asset_id, SYNTHETIC));
    case 'tiktok': return createTikTokReader(scope, {
      appId: SYNTHETIC, secret: SYNTHETIC, accessToken: SYNTHETIC,
    }, tikTokFixture([], a.asset_id));
    case 'shopee': return shopeeFixture(scope, Number(a.asset_id), cleanup);
    case 'tiktok_shop': return createTikTokShopReader({ ...scope, storeId: a.asset_id }, {
      storeId: a.asset_id, appKey: SYNTHETIC, appSecret: SYNTHETIC, accessToken: SYNTHETIC, shopCipher: SYNTHETIC,
    }, tikTokShopTransport);
    case 'kiotviet': return kiotVietFixture(scope, a);
    default: throw new TypeError('Fixture reader unavailable for this provider');
  }
}

module.exports = { providerFixture, DAY };
