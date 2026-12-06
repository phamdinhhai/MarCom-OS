const DAY = 86400;
const PAGE_SIZE = 50;
const PRODUCT_PAGE_SIZE = 25;
const AUTH_TYPES = new Set(['seller', 'partner', 'creator']);
const AUTH_REGIONS = new Set(['us', 'row']);
const STATUS = new Map([
  ['UNPAID', 'unpaid'], ['ON_HOLD', 'pending'], ['AWAITING_SHIPMENT', 'paid'],
  ['PARTIALLY_SHIPPING', 'fulfilled'], ['AWAITING_COLLECTION', 'fulfilled'],
  ['IN_TRANSIT', 'fulfilled'], ['DELIVERED', 'fulfilled'], ['COMPLETED', 'fulfilled'],
  ['CANCELLED', 'cancelled'],
]);

function text(value, field, max = 128) {
  if (typeof value !== 'string' || value.trim().length > max || !value.trim()) {
    throw new TypeError('Missing or invalid TikTok Shop ' + field);
  }
  return value.trim();
}

function optionalText(value, max = 256) {
  if (value == null) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

function validateOriginUrl(value, field) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid TikTok Shop ' + field);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid TikTok Shop ' + field);
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('TikTok Shop ' + field + ' requires HTTPS or loopback fixture HTTP');
  }
  if (url.username || url.password) {
    throw new TypeError('TikTok Shop ' + field + ' must not contain embedded credentials');
  }
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new TypeError('TikTok Shop ' + field + ' must be an origin without path or query');
  }
  return url.origin;
}

function validateSecret(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) {
    throw new TypeError('Missing or invalid TikTok Shop ' + field);
  }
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

function classifyTikTokShopError(err, message = 'TikTok Shop read failed') {
  const error = new Error(message);
  const apiCode = Number.isSafeInteger(err?.code) ? err.code : null;
  if (err?.httpStatus === 429 || (apiCode !== null && RATE_LIMIT_CODES.has(apiCode))) {
    error.category = 'rate_limit';
  }
  if ([401, 403].includes(err?.httpStatus) || (apiCode !== null && AUTH_CODES.has(apiCode))) {
    error.code = '42501';
  }
  return error;
}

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
    throw classifyTikTokShopError(err, 'TikTok Shop read failed');
  }
}

async function callAuth(request, message) {
  try {
    return await request();
  } catch (err) {
    if (err instanceof TypeError) throw err;
    throw classifyTikTokShopError(err, message);
  }
}

function rows(result, key, maxSize = PAGE_SIZE) {
  // The generated return response omits return_orders on empty pages.
  const list = result[key] ?? [];
  if (!Array.isArray(list) || list.length > maxSize) throw new TypeError('Invalid TikTok Shop page');
  return list;
}

function page(records, token, cursor, window, resource) {
  if (token == null || token === '') return { records, nextCursor: null };
  if (typeof token !== 'string' || token.length > 4096 || token === cursor?.marker) {
    throw new TypeError('Invalid TikTok Shop page token');
  }
  return { records, nextCursor: { resource, from: window.from, through: window.through, marker: token } };
}

function productRow(product) {
  return {
    id: text(product?.id, 'product ID'),
    title: optionalText(product.title, 256),
    status: text(product.status, 'product status'),
  };
}

function shopRow(shop) {
  return {
    id: text(shop?.id, 'shop ID'),
    name: optionalText(shop.name, 256),
    region: optionalText(shop.region, 32),
    sellerType: optionalText(shop.sellerType, 64),
    code: optionalText(shop.code, 128),
    cipher: text(shop.cipher, 'shop cipher', 512),
  };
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
    async listProducts() {
      const result = await read(() => client.products.searchProducts({
        pageSize: PRODUCT_PAGE_SIZE,
        searchProductsRequest: {},
      }));
      const list = rows(result, 'products', PRODUCT_PAGE_SIZE);
      return {
        rows: list.map(productRow),
        more: typeof result.nextPageToken === 'string' && result.nextPageToken.length > 0,
      };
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

function safeFetch(fetchImpl = fetch) {
  return (url, options) => fetchImpl(url, { ...options, redirect: 'error' });
}

async function createTikTokShopAuthClient(credentials, options = {}) {
  const appKey = validateSecret(credentials?.appKey, 'appKey');
  const appSecret = validateSecret(credentials?.appSecret, 'appSecret');
  const serviceId = credentials?.serviceId == null ? undefined : validateSecret(credentials.serviceId, 'serviceId');
  const baseUrl = validateOriginUrl(options.baseUrl ?? credentials?.authBaseUrl, 'authBaseUrl');
  const timeoutMs = options.timeoutMs ?? 15000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) {
    throw new TypeError('Invalid TikTok Shop timeout');
  }
  const { TikTokShopAuth } = await import('tiktok-shop-api');
  return new TikTokShopAuth({
    appKey,
    appSecret,
    ...(serviceId ? { serviceId } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    timeoutMs,
    fetch: safeFetch(options.fetch ?? fetch),
  });
}

async function createTikTokShopAuthorizationUrl(credentials, options = {}) {
  const type = options.type ?? 'seller';
  const region = options.region ?? 'row';
  if (!AUTH_TYPES.has(type)) throw new TypeError('Invalid TikTok Shop authorization type');
  if (!AUTH_REGIONS.has(region)) throw new TypeError('Invalid TikTok Shop authorization region');
  if (type !== 'creator' && (!credentials?.serviceId || typeof credentials.serviceId !== 'string' || !credentials.serviceId.trim())) {
    throw new TypeError('TikTok Shop authorization URL requires serviceId');
  }
  const state = options.state === undefined ? undefined : validateSecret(options.state, 'state');
  const auth = await createTikTokShopAuthClient(credentials, options);
  return auth.authorizationUrl({ type, region, state });
}

async function exchangeTikTokShopCode(credentials, code, options = {}) {
  const authCode = validateSecret(code, 'authorization code');
  const auth = typeof options === 'function'
    ? options()
    : options.authFactory
      ? options.authFactory()
      : await createTikTokShopAuthClient(credentials, options);
  const tokens = await callAuth(() => auth.exchangeCode(authCode), 'TikTok Shop token exchange failed');
  if (!tokens?.accessToken || !tokens.refreshToken) {
    throw new TypeError('TikTok Shop code exchange returned incomplete credentials');
  }
  return {
    ...credentials,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    accessTokenExpireIn: tokens.accessTokenExpireIn,
    refreshTokenExpireIn: tokens.refreshTokenExpireIn,
    ...(tokens.openId !== undefined ? { openId: tokens.openId } : {}),
    ...(tokens.sellerName !== undefined ? { sellerName: tokens.sellerName } : {}),
    ...(tokens.sellerBaseRegion !== undefined ? { sellerBaseRegion: tokens.sellerBaseRegion } : {}),
    ...(tokens.grantedScopes !== undefined ? { grantedScopes: tokens.grantedScopes } : {}),
  };
}

async function discoverTikTokShopShops(credentials, fetchImpl = fetch, options = {}) {
  const appKey = validateSecret(credentials?.appKey, 'appKey');
  const appSecret = validateSecret(credentials?.appSecret, 'appSecret');
  const accessToken = validateSecret(credentials?.accessToken, 'accessToken');
  const baseUrl = validateOriginUrl(options.baseUrl ?? credentials?.baseUrl, 'baseUrl');
  const allowedStoreIds = options.allowedStoreIds == null
    ? null
    : new Set([...options.allowedStoreIds].map(id => text(id, 'shop ID')));
  const { TikTokShop } = await import('tiktok-shop-api');
  const client = new TikTokShop({
    appKey,
    appSecret,
    accessToken,
    ...(baseUrl ? { baseUrl } : {}),
    timeoutMs: options.timeoutMs ?? 15000,
    fetch: safeFetch(fetchImpl),
  });
  const data = await read(() => client.authorization.getAuthorizedShops());
  const list = data.shops ?? [];
  if (!Array.isArray(list) || list.length > 200) throw new TypeError('Invalid TikTok Shop shop list');
  const seen = new Set();
  const shops = [];
  for (const row of list) {
    const mapped = shopRow(row);
    if (allowedStoreIds && !allowedStoreIds.has(mapped.id)) continue;
    if (!seen.has(mapped.id)) {
      seen.add(mapped.id);
      shops.push(mapped);
    }
  }
  return shops;
}

async function createTikTokShopReader(input, credentials, fetchImpl = fetch) {
  const shop = scope(input);
  if (credentials?.storeId !== shop.storeId ||
      !credentials.appKey || !credentials.appSecret || !credentials.accessToken || !credentials.shopCipher) {
    throw new TypeError('TikTok Shop requires authorized credentials bound to this shop');
  }
  const baseUrl = validateOriginUrl(credentials.baseUrl, 'baseUrl');
  const { TikTokShop } = await import('tiktok-shop-api');
  const client = new TikTokShop({
    appKey: credentials.appKey, appSecret: credentials.appSecret,
    accessToken: credentials.accessToken, shopCipher: credentials.shopCipher,
    ...(baseUrl ? { baseUrl } : {}),
    timeoutMs: 15000,
    fetch: safeFetch(fetchImpl),
  });
  return bindTikTokShopReads(client, { ...input, shopCipher: credentials.shopCipher });
}

async function refreshTikTokShopCredentials(credentials, authFactory) {
  if (!credentials?.appKey || !credentials.appSecret || !credentials.refreshToken || !credentials.serviceId) {
    throw new TypeError('TikTok Shop refresh requires app credentials, service ID and refresh token');
  }
  const auth = typeof authFactory === 'function'
    ? authFactory()
    : await createTikTokShopAuthClient(credentials, authFactory ?? {});
  const tokens = await callAuth(() => auth.refresh(credentials.refreshToken), 'TikTok Shop token refresh failed');
  if (!tokens?.accessToken || !tokens.refreshToken) throw new TypeError('TikTok Shop refresh returned incomplete credentials');
  return { ...credentials, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
    accessTokenExpireIn: tokens.accessTokenExpireIn, refreshTokenExpireIn: tokens.refreshTokenExpireIn };
}

module.exports = {
  bindTikTokShopReads,
  createTikTokShopReader,
  createTikTokShopAuthorizationUrl,
  exchangeTikTokShopCode,
  refreshTikTokShopCredentials,
  discoverTikTokShopShops,
};
