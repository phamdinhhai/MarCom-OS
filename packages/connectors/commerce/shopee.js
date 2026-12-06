const STATUS = new Map([
  ['UNPAID', 'unpaid'], ['PENDING', 'pending'], ['CANCELLED', 'cancelled'],
  ['READY_TO_SHIP', 'paid'], ['PROCESSED', 'paid'], ['SHIPPED', 'fulfilled'],
  ['COMPLETED', 'fulfilled'],
]);
const DAY = 86_400;

function text(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Missing Shopee ' + field);
  return value.trim();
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

const AUTH_ERRORS = new Set([
  'error_auth', 'error_permission', 'error_sign',
  'invalid_access_token', 'invalid_acceess_token', 'invalid_refresh_token',
]);
const RATE_LIMIT_ERRORS = new Set(['error_rate_limit']);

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
    const failure = new Error('Shopee read failed');
    const apiError = typeof error?.error === 'string' ? error.error : error?.data?.error;
    if (error?.status === 429 || RATE_LIMIT_ERRORS.has(apiError)) failure.category = 'rate_limit';
    if ([401, 403].includes(error?.status) || AUTH_ERRORS.has(apiError)) failure.code = '42501';
    throw failure;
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

async function createShopeeReader(scope, credentials, tokenStore) {
  if (!scope?.tenantId || !scope.connectionId || !Number.isSafeInteger(scope.shopId) || scope.shopId < 1) {
    throw new TypeError('A scoped Shopee shop is required');
  }
  if (!tokenStore?.get || !tokenStore.store || !tokenStore.clear ||
      !Number.isSafeInteger(credentials?.partnerId) || credentials.partnerId < 1 || !credentials.partnerKey) {
    throw new TypeError('Shopee requires a scoped vault-backed token store');
  }
  const { ShopeeSDK } = await import('@congminh1254/shopee-sdk');
  const sdk = new ShopeeSDK({
    partner_id: credentials.partnerId, partner_key: credentials.partnerKey,
    shop_id: scope.shopId, timeout_ms: 15_000,
  }, {
    async get() {
      const token = await tokenStore.get();
      if (token && token.shop_id !== scope.shopId) throw new Error('Shopee credential shop mismatch');
      return token;
    },
    async store(token) {
      if (token.shop_id !== scope.shopId) throw new Error('Shopee credential shop mismatch');
      return tokenStore.store(token);
    },
    clear: () => tokenStore.clear(),
  });
  return bindShopeeReads(sdk, scope);
}

module.exports = { bindShopeeReads, createShopeeReader, syncShopeePage };
