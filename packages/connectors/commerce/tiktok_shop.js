const DAY = 86400;
const PAGE_SIZE = 50;
const STATUS = new Map([
  ['UNPAID', 'unpaid'], ['ON_HOLD', 'pending'], ['AWAITING_SHIPMENT', 'paid'],
  ['PARTIALLY_SHIPPING', 'fulfilled'], ['AWAITING_COLLECTION', 'fulfilled'],
  ['IN_TRANSIT', 'fulfilled'], ['DELIVERED', 'fulfilled'], ['COMPLETED', 'fulfilled'],
  ['CANCELLED', 'cancelled'],
]);

function text(value, field) {
  if (typeof value !== 'string' || value.length > 128 || !value.trim()) throw new TypeError('Missing or invalid TikTok Shop ' + field);
  return value.trim();
}

function unix(value) {
  if (value == null || value === 0) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('Invalid TikTok Shop timestamp');
  return new Date(value * 1000).toISOString();
}

function money(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || !/^\d{1,18}(\.\d{1,6})?$/.test(value)) throw new TypeError('Invalid TikTok Shop amount');
  return value;
}

function currency(value) {
  if (value == null) return null;
  if (!/^[A-Z]{3}$/.test(value)) throw new TypeError('Invalid TikTok Shop currency');
  return value;
}

function scope(input) {
  if (!input?.tenantId || !input.connectionId) throw new TypeError('A scoped TikTok Shop is required');
  return { tenantId: input.tenantId, connectionId: input.connectionId,
    sourceName: 'tiktok_shop', storeId: text(input.storeId, 'shop ID') };
}

function range(window, cursor, resource) {
  if (!Number.isSafeInteger(window?.from) || !Number.isSafeInteger(window?.through) ||
      window.from < 1 || window.through < window.from || window.through - window.from >= 7 * DAY ||
      window.through >= Math.floor(Date.now() / 1000)) throw new TypeError('Expected a bounded TikTok Shop window');
  if (cursor && (cursor.resource !== resource || cursor.from !== window.from || cursor.through !== window.through ||
      typeof cursor.marker !== 'string' || !cursor.marker || cursor.marker.length > 4096)) {
    throw new TypeError('Invalid TikTok Shop continuation');
  }
  return { updateTimeGe: window.from, updateTimeLt: window.through + 1 };
}

const AUTH_CODES = new Set([
  105001, 105002, 105003, 105004, 105005, 105006, 105007, 106001, 106002, 106003, 106004,
  36004004, 36004005, 36004006,
]);
const RATE_LIMIT_CODES = new Set([36009002, 36009003, 105022, 105023]);

async function read(request) {
  try {
    const response = await request();
    if (response?.code !== 0 || !response.data) {
      const rejected = new Error('Rejected TikTok Shop response');
      if (Number.isSafeInteger(response?.code)) rejected.code = response.code;
      throw rejected;
    }
    return response.data;
  } catch (err) {
    const error = new Error('TikTok Shop read failed');
    const apiCode = Number.isSafeInteger(err?.code) ? err.code : null;
    if (err?.httpStatus === 429 || (apiCode !== null && RATE_LIMIT_CODES.has(apiCode))) {
      error.category = 'rate_limit';
    }
    if ([401, 403].includes(err?.httpStatus) || (apiCode !== null && AUTH_CODES.has(apiCode))) {
      error.code = '42501';
    }
    throw error;
  }
}

function rows(result, key) {
  // The generated return response omits return_orders on empty pages.
  const list = result[key] ?? [];
  if (!Array.isArray(list) || list.length > PAGE_SIZE) throw new TypeError('Invalid TikTok Shop page');
  return list;
}

function page(records, token, cursor, window, resource) {
  if (token == null || token === '') return { records, nextCursor: null };
  if (typeof token !== 'string' || token.length > 4096 || token === cursor?.marker) {
    throw new TypeError('Invalid TikTok Shop page token');
  }
  return { records, nextCursor: { resource, from: window.from, through: window.through, marker: token } };
}

function orderRow(order, scope) {
  const sourceStatus = text(order.status, 'order status');
  return {
    ...scope, externalOrderId: text(order.id, 'order ID'), sourceStatus,
    status: STATUS.get(sourceStatus) ?? 'unknown',
    placedAt: unix(order.createTime), paidAt: unix(order.paidTime), updatedAt: unix(order.updateTime),
    eligibleForRevenue: false, sourceOrderTotal: money(order.payment?.totalAmount),
    currency: currency(order.payment?.currency),
    items: order.lineItems == null ? null : order.lineItems.map(item => ({
      itemId: item.id == null ? null : text(item.id, 'line item ID'),
      modelId: item.skuId == null ? null : text(item.skuId, 'SKU ID'),
      quantity: item.quantity ?? null,
    })),
  };
}

function refundRow(row, scope) {
  return {
    ...scope, externalRefundId: text(row.returnId, 'return ID'), externalOrderId: text(row.orderId, 'order ID'),
    sourceStatus: text(row.returnStatus, 'return status'),
    requestedRefundAmount: money(row.refundAmount?.refundTotal),
    currency: currency(row.refundAmount?.currency), updatedAt: unix(row.updateTime),
  };
}

function bindTikTokShopReads(client, input) {
  const recordScope = scope(input);
  return Object.freeze({
    async readShop() {
      const data = await read(() => client.authorization.getAuthorizedShops());
      const shop = data.shops?.find(row => row.id === recordScope.storeId && row.cipher === input.shopCipher);
      if (!shop) throw new TypeError('Approved TikTok Shop unavailable');
      return { id: shop.id, name: shop.name, region: shop.region, sellerType: shop.sellerType };
    },
    async readOrder(id) {
      const details = rows(await read(() => client.orders.getOrderDetail({ ids: [id] })), 'orders');
      if (details.length > 1 || details.some(row => row.id !== id)) throw new TypeError('Unexpected TikTok Shop order details');
      return details.length ? orderRow(details[0], recordScope) : null;
    },
    async readOrders(window, cursor = null) {
      const query = range(window, cursor, 'orders');
      const result = await read(() => client.orders.getOrderList({
        pageSize: PAGE_SIZE, sortOrder: 'ASC', sortField: 'update_time',
        pageToken: cursor?.marker, getOrderListRequest: query,
      }));
      const ids = [...new Set(rows(result, 'orders').map(row => text(row.id, 'order ID')))];
      const details = ids.length ? rows(await read(() => client.orders.getOrderDetail({ ids })), 'orders') : [];
      if (details.length !== ids.length || new Set(details.map(row => row.id)).size !== ids.length ||
          details.some(row => !ids.includes(row.id))) throw new TypeError('Unexpected TikTok Shop order details');
      return page(details.map(row => orderRow(row, recordScope)), result.nextPageToken, cursor, window, 'orders');
    },
    async readRefunds(window, cursor = null) {
      const query = range(window, cursor, 'refunds');
      const result = await read(() => client.returnAndRefund.searchReturns({
        pageSize: String(PAGE_SIZE), sortOrder: 'ASC', sortField: 'update_time',
        pageToken: cursor?.marker, searchReturnsRequest: query,
      }));
      return page(rows(result, 'returnOrders').map(row => refundRow(row, recordScope)),
        result.nextPageToken, cursor, window, 'refunds');
    },
  });
}

async function createTikTokShopReader(input, credentials, fetchImpl = fetch) {
  const shop = scope(input);
  if (credentials?.storeId !== shop.storeId ||
      !credentials.appKey || !credentials.appSecret || !credentials.accessToken || !credentials.shopCipher) {
    throw new TypeError('TikTok Shop requires authorized credentials bound to this shop');
  }
  const { TikTokShop } = await import('tiktok-shop-api');
  const client = new TikTokShop({
    appKey: credentials.appKey, appSecret: credentials.appSecret,
    accessToken: credentials.accessToken, shopCipher: credentials.shopCipher, timeoutMs: 15000,
    fetch: (url, options) => fetchImpl(url, { ...options, redirect: 'error' }),
  });
  return bindTikTokShopReads(client, { ...input, shopCipher: credentials.shopCipher });
}

async function refreshTikTokShopCredentials(credentials, authFactory) {
  if (!credentials?.appKey || !credentials.appSecret || !credentials.refreshToken || !credentials.serviceId) {
    throw new TypeError('TikTok Shop refresh requires app credentials, service ID and refresh token');
  }
  const { TikTokShopAuth } = await import('tiktok-shop-api');
  const auth = authFactory ? authFactory() : new TikTokShopAuth({ appKey: credentials.appKey, appSecret: credentials.appSecret, serviceId: credentials.serviceId });
  const tokens = await auth.refresh(credentials.refreshToken);
  if (!tokens?.accessToken || !tokens.refreshToken) throw new TypeError('TikTok Shop refresh returned incomplete credentials');
  return { ...credentials, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
    accessTokenExpireIn: tokens.accessTokenExpireIn, refreshTokenExpireIn: tokens.refreshTokenExpireIn };
}

module.exports = { bindTikTokShopReads, createTikTokShopReader, refreshTikTokShopCredentials };
