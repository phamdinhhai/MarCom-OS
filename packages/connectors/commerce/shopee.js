const STATUS = new Map([
  ['UNPAID', 'unpaid'], ['PENDING', 'pending'], ['CANCELLED', 'cancelled'],
  ['READY_TO_SHIP', 'paid'], ['PROCESSED', 'paid'], ['SHIPPED', 'fulfilled'],
  ['COMPLETED', 'fulfilled'],
]);
const DAY = 86_400;
const AUTH_TYPES = new Set(['seller', 'supplier', 'user']);
const AUTH_ERRORS = new Set([
  'error_auth', 'error_permission', 'error_sign',
  'invalid_access_token', 'invalid_acceess_token', 'invalid_refresh_token',
]);
const RATE_LIMIT_ERRORS = new Set(['error_rate_limit']);

function text(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Missing Shopee ' + field);
  return value.trim();
}

function validateEndpointUrl(value, field, allowLoopback = true) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid Shopee ' + field);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid Shopee ' + field);
  }
  const loopback = allowLoopback && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('Shopee ' + field + ' requires HTTPS' + (allowLoopback ? ' or loopback fixture HTTP' : ''));
  }
  if (url.username || url.password) throw new TypeError('Shopee ' + field + ' must not contain embedded credentials');
  return url.toString().replace(/\/$/, '');
}

function validateShopId(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new TypeError('Invalid Shopee shop ID');
  return value;
}

function validatePartnerCredentials(credentials) {
  if (!Number.isSafeInteger(credentials?.partnerId) || credentials.partnerId < 1 ||
      typeof credentials.partnerKey !== 'string' || !credentials.partnerKey.trim()) {
    throw new TypeError('Shopee requires partner credentials');
  }
}

function validateShopeeScope(scope) {
  if (!scope?.tenantId || !scope.connectionId || !Number.isSafeInteger(scope.shopId) || scope.shopId < 1) {
    throw new TypeError('A scoped Shopee shop is required');
  }
}

function validateCode(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) {
    throw new TypeError('Invalid Shopee ' + field);
  }
  return value.trim();
}

function classifyShopeeError(error, message = 'Shopee read failed') {
  const failure = new Error(message);
  const apiError = typeof error?.error === 'string' ? error.error : error?.data?.error;
  if (error?.status === 429 || RATE_LIMIT_ERRORS.has(apiError)) failure.category = 'rate_limit';
  if ([401, 403].includes(error?.status) || AUTH_ERRORS.has(apiError)) failure.code = '42501';
  return failure;
}

function utc(value) {
  if (value == null || value === 0) return null;
  if (!(value instanceof Date) && (!Number.isSafeInteger(value) || value < 1)) {
    throw new TypeError('Invalid Shopee timestamp');
  }
  const time = value instanceof Date ? value : new Date(value * 1000);
  // The SDK can convert the sentinel zero payment time to the Unix epoch.
  return time.valueOf() === 0 ? null : time.toISOString();
}

function money(value) {
  if (value == null) return null;
  const number = String(value);
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(number)) throw new TypeError('Invalid Shopee amount');
  return number;
}

function currency(value) {
  if (value == null) return null;
  if (!/^[A-Z]{3}$/.test(value)) throw new TypeError('Invalid Shopee currency');
  return value;
}

function readWindow({ from, through }, cursor, resource) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(through) ||
      from < 1 || through < from || through - from > 7 * DAY ||
      through > Math.floor(Date.now() / 1000)) throw new TypeError('Expected a bounded seven-day window');
  if (cursor && (cursor.from !== from || cursor.through !== through || cursor.resource !== resource)) {
    throw new TypeError('Continuation belongs to another window');
  }
}

function resultData(result) {
  if (result?.error) {
    const error = new Error('Shopee read failed');
    error.error = result.error;
    throw error;
  }
  if (!result?.response) throw new Error('Shopee read failed');
  return result.response;
}

async function call(request) {
  try {
    return resultData(await request());
  } catch (error) {
    throw classifyShopeeError(error, 'Shopee read failed');
  }
}

async function callAuth(request, message) {
  try {
    const result = await request();
    if (result?.error) {
      const error = new Error(message);
      error.error = result.error;
      throw error;
    }
    return result;
  } catch (error) {
    if (error instanceof TypeError) throw error;
    throw classifyShopeeError(error, message);
  }
}

function page(rows, more, continuation, scope) {
  if (typeof more !== 'boolean') throw new TypeError('Missing Shopee pagination status');
  return { records: rows, nextCursor: more ? continuation : null,
    watermark: more ? null : new Date(scope.through * 1000).toISOString() };
}

// The caller owns the database transaction that upserts rows and finishes the leased job.
async function syncShopeePage(reader, resource, job, commitBatch) {
  const read = resource === 'orders' ? reader.readOrders : resource === 'refunds' ? reader.readRefunds : null;
  if (!read) throw new TypeError('Unsupported Shopee sync resource');
  const previous = job.watermark == null ? job.from : Date.parse(job.watermark) / 1000;
  if (!Number.isFinite(previous)) throw new TypeError('Invalid Shopee checkpoint watermark');
  const window = { from: Math.max(job.from, Math.floor(previous)), through: job.through };
  const cursor = job.cursor == null ? null : JSON.parse(job.cursor);
  const result = await read(window, cursor);
  await commitBatch(result.records, {
    cursor: result.nextCursor ? JSON.stringify(result.nextCursor) : null,
    watermark: result.watermark,
  });
  return { count: result.records.length, hasMore: result.nextCursor !== null };
}

function orderRow(order, scope) {
  const sourceStatus = text(order.order_status, 'order_status');
  const status = STATUS.get(sourceStatus) ?? 'unknown';
  const paidAt = utc(order.pay_time);
  const items = order.item_list == null ? null : order.item_list.map(item => ({
    itemId: item.item_id == null ? null : String(item.item_id),
    modelId: item.model_id == null ? null : String(item.model_id),
    quantity: item.model_quantity_purchased ?? null,
  }));

  return {
    ...scope, externalOrderId: text(order.order_sn, 'order_sn'), sourceStatus, status,
    placedAt: utc(order.create_time), updatedAt: utc(order.update_time), paidAt,
    eligibleForRevenue: paidAt !== null && (status === 'paid' || status === 'fulfilled'),
    currency: currency(order.currency), sourceOrderTotal: money(order.total_amount), items,
  };
}

function refundRow(item, scope) {
  return {
    ...scope, externalRefundId: text(item.return_sn, 'return_sn'),
    externalOrderId: text(item.order_sn, 'order_sn'), sourceStatus: text(item.status, 'status'),
    requestedRefundAmount: money(item.refund_amount), currency: currency(item.currency), updatedAt: utc(item.update_time),
  };
}

function bindShopeeReads(sdk, scope) {
  if (!scope?.tenantId || !scope.connectionId || !Number.isSafeInteger(scope.shopId) || scope.shopId < 1) {
    throw new TypeError('A scoped Shopee shop is required');
  }
  const recordScope = { tenantId: scope.tenantId, connectionId: scope.connectionId,
    sourceName: 'shopee', storeId: String(scope.shopId) };

  return Object.freeze({
    async readShop() {
      const row = await call(() => sdk.shop.getShopInfo());
      return { id: recordScope.storeId, name: row.shop_name, status: row.status, region: row.region };
    },
    async listProducts() {
      const page = await call(() => sdk.product.getItemList({ offset: 0, page_size: 25, item_status: 'NORMAL' }));
      const rows = page.item ?? [];
      if (!Array.isArray(rows) || rows.length > 25 || rows.some(row => !Number.isSafeInteger(row.item_id))) {
        throw new TypeError('Unexpected Shopee product page');
      }
      return { rows: rows.map(row => ({ id: String(row.item_id), status: row.item_status })),
        more: page.has_next_page === true };
    },
    async readOrder(id) {
      const detail = await call(() => sdk.order.getOrderDetail({
        order_sn_list: [id], response_optional_fields: 'item_list,pay_time,total_amount',
      }));
      if (!Array.isArray(detail.order_list) || detail.order_list.length > 1 ||
          detail.order_list.some(row => row.order_sn !== id)) throw new TypeError('Unexpected Shopee order details');
      return detail.order_list.length ? orderRow(detail.order_list[0], recordScope) : null;
    },
    async readOrders(window, cursor = null) {
      readWindow(window, cursor, 'orders');
      const marker = cursor?.marker;
      if (cursor && (typeof marker !== 'string' || !marker || marker.length > 4096)) {
        throw new TypeError('Invalid Shopee order cursor');
      }
      const result = await call(() => sdk.order.getOrderList({
        time_range_field: 'update_time', time_from: window.from, time_to: window.through,
        page_size: 50, ...(marker ? { cursor: marker } : {}),
      }));
      if (!Array.isArray(result.order_list) || result.order_list.length > 50) throw new TypeError('Invalid Shopee order page');
      const ids = [...new Set(result.order_list.map(row => text(row.order_sn, 'order_sn')))];
      const details = ids.length ? await call(() => sdk.order.getOrderDetail({
        order_sn_list: ids, response_optional_fields: 'item_list,pay_time,total_amount',
      })) : { order_list: [] };
      if (!Array.isArray(details.order_list) || details.order_list.length !== ids.length ||
          new Set(details.order_list.map(row => row.order_sn)).size !== ids.length ||
          details.order_list.some(row => !ids.includes(row.order_sn))) {
        throw new TypeError('Incomplete or unexpected Shopee order details');
      }
      if (result.more && (typeof result.next_cursor !== 'string' || !result.next_cursor ||
                           result.next_cursor === marker || result.next_cursor.length > 4096)) {
        throw new TypeError('Invalid Shopee order continuation');
      }
      return page(details.order_list.map(row => orderRow(row, recordScope)), result.more,
        { resource: 'orders', from: window.from, through: window.through, marker: result.next_cursor }, window);
    },
    async readRefunds(window, cursor = null) {
      readWindow(window, cursor, 'refunds');
      const marker = cursor?.marker ?? 1;
      if (!Number.isSafeInteger(marker) || marker < 1) throw new TypeError('Invalid Shopee refund page number');
      const result = await call(() => sdk.returns.getReturnList({
        update_time_from: window.from, update_time_to: window.through, page_no: marker, page_size: 50,
      }));
      if (!Array.isArray(result.return) || result.return.length > 50) throw new TypeError('Invalid Shopee return page');
      return page(result.return.map(row => refundRow(row, recordScope)), result.more,
        { resource: 'refunds', from: window.from, through: window.through, marker: marker + 1 }, window);
    },
  });
}

function tokenForShop(token, shopId) {
  const value = token?.response ?? token;
  if (!value || typeof value.access_token !== 'string' || !value.access_token.trim() ||
      typeof value.refresh_token !== 'string' || !value.refresh_token.trim()) {
    throw new TypeError('Shopee auth returned incomplete credentials');
  }
  if (value.shop_id !== shopId) {
    throw new TypeError('Shopee returned credentials outside the scoped shop');
  }
  if (Array.isArray(value.shop_id_list) && !value.shop_id_list.includes(shopId)) {
    throw new TypeError('Shopee returned credentials outside the scoped shop');
  }
  return value;
}

function validateTimeout(timeoutMs) {
  const timeout = timeoutMs ?? 15_000;
  if (!Number.isSafeInteger(timeout) || timeout < 100 || timeout > 30_000) {
    throw new TypeError('Invalid Shopee timeout');
  }
  return timeout;
}

async function createShopeePartnerSdk(credentials, options = {}) {
  validatePartnerCredentials(credentials);
  const baseUrl = validateEndpointUrl(options.baseUrl ?? credentials.baseUrl, 'baseUrl');
  const baseAuthUrl = validateEndpointUrl(options.baseAuthUrl ?? credentials.baseAuthUrl, 'baseAuthUrl');
  const timeoutMs = validateTimeout(options.timeoutMs);
  const { ShopeeSDK } = await import('@congminh1254/shopee-sdk');
  return new ShopeeSDK({
    partner_id: credentials.partnerId,
    partner_key: credentials.partnerKey,
    timeout_ms: timeoutMs,
    ...(baseUrl ? { base_url: baseUrl } : {}),
    ...(baseAuthUrl ? { base_auth_url: baseAuthUrl } : {}),
  });
}

async function createShopeeSdk(credentials, scope, tokenStore, options = {}) {
  validatePartnerCredentials(credentials);
  validateShopeeScope(scope);
  if (!tokenStore?.get || !tokenStore.store || !tokenStore.clear) {
    throw new TypeError('Shopee requires a scoped vault-backed token store');
  }
  const baseUrl = validateEndpointUrl(options.baseUrl ?? credentials.baseUrl, 'baseUrl');
  const baseAuthUrl = validateEndpointUrl(options.baseAuthUrl ?? credentials.baseAuthUrl, 'baseAuthUrl');
  const timeoutMs = validateTimeout(options.timeoutMs);
  const { ShopeeSDK } = await import('@congminh1254/shopee-sdk');
  return new ShopeeSDK({
    partner_id: credentials.partnerId,
    partner_key: credentials.partnerKey,
    shop_id: scope.shopId,
    timeout_ms: timeoutMs,
    ...(baseUrl ? { base_url: baseUrl } : {}),
    ...(baseAuthUrl ? { base_auth_url: baseAuthUrl } : {}),
  }, {
    async get() {
      const token = await tokenStore.get();
      if (token && token.shop_id !== scope.shopId) throw new Error('Shopee credential shop mismatch');
      return token;
    },
    async store(token) {
      return tokenStore.store(tokenForShop(token, scope.shopId));
    },
    clear: () => tokenStore.clear(),
  });
}

async function createShopeeReader(scope, credentials, tokenStore, options = {}) {
  const sdk = await createShopeeSdk(credentials, scope, tokenStore, options);
  return bindShopeeReads(sdk, scope);
}

async function createShopeeAuthorizationUrl(credentials, redirectUri, options = {}) {
  const normalizedRedirect = validateEndpointUrl(redirectUri, 'redirect URI');
  if (!normalizedRedirect) throw new TypeError('Invalid Shopee redirect URI');
  const authType = options.authType ?? 'seller';
  if (!AUTH_TYPES.has(authType)) throw new TypeError('Invalid Shopee authorization type');
  const state = options.state === undefined ? undefined : validateCode(options.state, 'state');
  const sdk = await createShopeePartnerSdk(credentials, options);
  return sdk.getAuthorizationUrl(normalizedRedirect, { auth_type: authType, state });
}

async function exchangeShopeeCode(scope, credentials, code, tokenStore, options = {}) {
  const validatedCode = validateCode(code, 'authorization code');
  const sdk = await createShopeeSdk(credentials, scope, tokenStore, options);
  const token = await callAuth(
    () => sdk.authenticateWithCode(validatedCode, scope.shopId),
    'Shopee token exchange failed',
  );
  return tokenForShop(token, scope.shopId);
}

async function refreshShopeeCredentials(scope, credentials, tokenStore, options = {}) {
  const sdk = await createShopeeSdk(credentials, scope, tokenStore, options);
  const stored = await tokenStore.get();
  if (!stored || stored.shop_id !== scope.shopId || typeof stored.refresh_token !== 'string' || !stored.refresh_token.trim()) {
    throw new TypeError('Shopee refresh requires a stored refresh token bound to this shop');
  }
  const token = await callAuth(
    () => sdk.refreshToken(scope.shopId),
    'Shopee token refresh failed',
  );
  return tokenForShop(token, scope.shopId);
}

function partnerShopRow(row) {
  const shopId = validateShopId(row?.shop_id);
  return {
    id: String(shopId),
    shopId,
    region: typeof row.region === 'string' && row.region.trim() ? row.region.trim() : null,
    authTime: utc(row.auth_time),
    expireTime: utc(row.expire_time),
  };
}

async function discoverShopeeShops(credentials, options = {}) {
  const sdk = options.sdk ?? await createShopeePartnerSdk(credentials, options);
  const allowedShopIds = options.allowedShopIds == null
    ? null
    : new Set([...options.allowedShopIds].map(id => validateShopId(typeof id === 'string' ? Number(id) : id)));
  const pageSize = 50;
  const maxPages = 4;
  const seen = new Set();
  const shops = [];
  for (let pageNo = 1; pageNo <= maxPages; pageNo++) {
    const raw = await callAuth(
      () => sdk.public.getShopsByPartner({ page_no: pageNo, page_size: pageSize }),
      'Shopee read failed',
    );
    const response = raw?.response ?? raw;
    const list = response?.authed_shop_list ?? [];
    if (!Array.isArray(list) || list.length > pageSize) {
      throw new TypeError('Invalid Shopee partner shop page');
    }
    if (typeof response?.more !== 'boolean') {
      throw new TypeError('Missing Shopee partner shop pagination status');
    }
    for (const row of list) {
      const mapped = partnerShopRow(row);
      if (allowedShopIds && !allowedShopIds.has(mapped.shopId)) continue;
      if (!seen.has(mapped.id)) {
        seen.add(mapped.id);
        shops.push(mapped);
      }
    }
    if (!response.more) return shops;
  }
  throw new TypeError('Shopee shop discovery exceeds bounded page limit');
}

module.exports = {
  bindShopeeReads,
  createShopeeReader,
  syncShopeePage,
  createShopeeAuthorizationUrl,
  exchangeShopeeCode,
  refreshShopeeCredentials,
  discoverShopeeShops,
};
