'use strict';

// Bounded read-only Pancake POS API v1 connector contract.
// Reference local source inspected (MIT, read-only subset only):
//   nguyennguyenit/pancake-pos-mcp @ c9a67faf0a58f48aaf24ef702455ddaac84054a5
//   Canonical base URL: https://pos.pages.fm/api/v1
//   Auth: server-side api_key query param (never embedded in connection metadata, never logged).
//   No local official Pancake npm SDK is installed in this repository; live calls remain
//   fail-closed BLOCKED_EXTERNAL unless allowLiveNetwork === true with owner-verified access.

const PANCAKE_POS_CANONICAL_ORIGIN = 'https://pos.pages.fm';
const PANCAKE_POS_BASE_PATH = '/api/v1';

const DAY = 86_400;
const PAGE_SIZE = 50;
const MAX_PAGE_NUMBER = 20;
const PRODUCT_PAGE_SIZE = 25;
const DEFAULT_TIMEOUT_MS = 15_000;

const CONNECTION_STATUSES = new Set(['pending', 'active', 'revoked']);
const SAFE_CREDENTIAL_REF_RE = /^(vault|env|secret):[A-Za-z0-9][A-Za-z0-9_./:-]{1,127}$/;
const SHOP_ID_RE = /^[1-9]\d{0,31}$/;
const ORDER_ID_RE = /^[1-9]\d{0,31}$/;
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

// Documented Pancake POS order status codes (docs/poscake-api-docs.md).
// Unknown codes always map to 'unknown'; never guessed or promoted to revenue.
const ORDER_STATUS = new Map([
  [0, 'pending'],     // Mới
  [1, 'pending'],     // Đã xác nhận
  [2, 'fulfilled'],   // Đã gửi hàng
  [3, 'fulfilled'],   // Đã nhận
  [4, 'cancelled'],   // Đang trả hàng
  [5, 'cancelled'],   // Đã hoàn
  [6, 'cancelled'],   // Đã hủy
  [8, 'pending'],     // Đang đóng hàng
  [9, 'pending'],     // Chờ chuyển hàng
  [11, 'pending'],    // Chờ hàng
  [12, 'pending'],    // Chờ in
  [13, 'pending'],    // Đã in
  [15, 'fulfilled'],  // Hoàn 1 phần
  [16, 'paid'],       // Đã thu tiền
  [20, 'pending'],    // Đã đặt hàng
]);

// Pancake POS error_code values mapped without leaking upstream message or api_key.
// error_code 105: "api_key is invalid" (commonly returned with HTTP 403 or HTTP 200 envelope).
const AUTH_ERROR_CODES = new Set([105, 401, 403, 'INVALID_API_KEY', 'UNAUTHORIZED', 'FORBIDDEN']);
const RATE_LIMIT_ERROR_CODES = new Set([429, 'RATE_LIMITED', 'TOO_MANY_REQUESTS']);

const PANCAKE_POS_CAPABILITY_CONTRACT = Object.freeze({
  provider: 'pancake',
  surface: 'pos_api_v1_readonly',
  localOfficialSdkInstalled: false,
  referenceSource: Object.freeze({
    repo: 'https://github.com/nguyennguyenit/pancake-pos-mcp',
    commit: 'c9a67faf0a58f48aaf24ef702455ddaac84054a5',
    license: 'MIT',
    adoptedScope: 'read_only_contract_subset',
  }),
  canonicalOrigin: PANCAKE_POS_CANONICAL_ORIGIN,
  canonicalBasePath: PANCAKE_POS_BASE_PATH,
  readOnlyOperations: Object.freeze([
    'readiness',
    'read_shop',
    'list_products',
    'read_order',
    'read_orders',
    'read_refunds',
  ]),
  writeOperationsEnabled: false,
  liveStatus: 'BLOCKED_EXTERNAL',
  externalBlockers: Object.freeze([
    'no_local_official_pancake_sdk_installed',
    'owner_pancake_pos_shop_and_api_key_authorization_required',
    'server_side_vault_credentials_and_live_verification_required',
  ]),
});

function requireText(value, field, max = 128) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new TypeError('Invalid Pancake ' + field);
  }
  const trimmed = value.trim();
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new TypeError('Invalid Pancake ' + field);
  }
  return trimmed;
}

function optionalText(value, max = 256) {
  if (value == null || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
}

function numericId(value, pattern, field) {
  const raw = typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : value;
  if (typeof raw !== 'string' || !pattern.test(raw.trim())) {
    throw new TypeError('Invalid Pancake ' + field);
  }
  return raw.trim();
}

function flexibleId(value, field) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && SAFE_ID_RE.test(value.trim())) return value.trim();
  throw new TypeError('Invalid Pancake ' + field);
}

function validateCredentialRef(value) {
  if (typeof value !== 'string' || !SAFE_CREDENTIAL_REF_RE.test(value.trim())) {
    throw new TypeError('Invalid Pancake credentialRef (must be a server-side vault/env/secret pointer)');
  }
  return value.trim();
}

function assertNoInlineSecrets(input) {
  if (!input || typeof input !== 'object') return;
  const forbidden = ['apiKey', 'api_key', 'accessToken', 'access_token', 'pageAccessToken', 'page_access_token', 'cookie', 'cookies'];
  for (const key of forbidden) {
    if (input[key] !== undefined && input[key] !== null) {
      throw new TypeError('Pancake connection metadata must use credentialRef instead of inline secret ' + key);
    }
  }
}

function isLoopbackOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  } catch {
    return false;
  }
}

function validateBaseUrl(value, field, allowLoopbackFixture = true) {
  if (value == null) return PANCAKE_POS_CANONICAL_ORIGIN + PANCAKE_POS_BASE_PATH;
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid Pancake ' + field);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid Pancake ' + field);
  }
  const loopback = allowLoopbackFixture && isLoopbackOrigin(url.origin);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('Pancake ' + field + ' requires HTTPS or loopback fixture HTTP');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new TypeError('Pancake ' + field + ' must not contain embedded credentials, query, or hash');
  }
  if (url.origin !== PANCAKE_POS_CANONICAL_ORIGIN && !loopback) {
    throw new TypeError('Pancake ' + field + ' origin is outside official allowlist');
  }
  const normalizedPath = url.pathname.replace(/\/+$/, '') || PANCAKE_POS_BASE_PATH;
  if (url.origin === PANCAKE_POS_CANONICAL_ORIGIN && normalizedPath !== PANCAKE_POS_BASE_PATH) {
    throw new TypeError('Pancake canonical baseUrl must target /api/v1');
  }
  return url.origin + normalizedPath;
}

function validateTimeout(timeoutMs) {
  const timeout = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeout) || timeout < 100 || timeout > 30_000) {
    throw new TypeError('Invalid Pancake timeout');
  }
  return timeout;
}

function parseInstant(value, field) {
  if (value == null) return null;
  if (value instanceof Date) {
    if (!Number.isFinite(value.valueOf())) throw new TypeError('Invalid Pancake ' + field);
    return value.valueOf();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new TypeError('Invalid Pancake ' + field);
}

function nowMs(clock) {
  const value = typeof clock === 'function' ? clock() : Date.now();
  const ms = value instanceof Date ? value.valueOf() : value;
  if (!Number.isFinite(ms)) throw new TypeError('Invalid Pancake clock');
  return ms;
}

function amount(value) {
  if (value == null) return null;
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) {
    throw new TypeError('Pancake amount exceeds safe numeric range');
  }
  const raw = String(value);
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(raw)) {
    throw new TypeError('Invalid Pancake amount');
  }
  return raw;
}

function timestamp(value, timeZone) {
  if (value == null) return null;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    const ms = value > 1e12 ? value : value * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof value !== 'string') throw new TypeError('Invalid Pancake timestamp');
  const iso = value.trim().replace(' ', 'T');
  const hasOffset = /(Z|[+-]\d{2}:\d{2})$/.test(iso);
  // Pancake POS timestamps can arrive without an explicit timezone suffix.
  // Only interpret naive timestamps when the authorized shop timezone is explicitly Asia/Ho_Chi_Minh.
  if (!hasOffset && timeZone !== 'Asia/Ho_Chi_Minh') {
    throw new TypeError('Pancake timestamp has no authorized timezone');
  }
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)?$/.test(iso)) {
    throw new TypeError('Invalid Pancake timestamp');
  }
  const parsed = new Date(hasOffset ? iso : iso + '+07:00');
  if (!Number.isFinite(parsed.valueOf())) throw new TypeError('Invalid Pancake timestamp');
  return parsed.toISOString();
}

function statusLabel(code, label) {
  const text = optionalText(label, 128);
  if (text) return text;
  if (code == null || code === '') throw new TypeError('Invalid Pancake status');
  return String(code);
}

function redactPancakeUrl(url) {
  return String(url).replace(/([?&](?:api_key|access_token|page_access_token)=)[^&]+/gi, '$1***');
}

function classifyPancakeError(err, message = 'Pancake POS read failed') {
  const failure = new Error(message);
  const status = Number.isSafeInteger(err?.httpStatus)
    ? err.httpStatus
    : Number.isSafeInteger(err?.status)
      ? err.status
      : null;
  const apiCode = err?.apiCode ?? err?.error_code ?? err?.code ?? null;

  if (status === 429 || (apiCode != null && RATE_LIMIT_ERROR_CODES.has(apiCode))) {
    failure.category = 'rate_limit';
  }
  if (status === 401 || status === 403 || (apiCode != null && AUTH_ERROR_CODES.has(apiCode))) {
    failure.code = '42501';
  }
  return failure;
}

function validateScope(input) {
  assertNoInlineSecrets(input);
  const tenantId = requireText(input?.tenantId, 'tenantId', 128);
  const connectionId = requireText(input?.connectionId, 'connectionId', 128);
  const storeId = numericId(input?.storeId, SHOP_ID_RE, 'shop ID');
  const credentialRef = validateCredentialRef(input?.credentialRef);
  const currency = input?.currency == null ? 'VND' : requireText(input.currency, 'currency', 3);
  if (!CURRENCY_RE.test(currency)) throw new TypeError('Invalid Pancake currency');
  const sourceTimezone = input?.sourceTimezone ?? 'Asia/Ho_Chi_Minh';
  if (sourceTimezone !== 'Asia/Ho_Chi_Minh' && sourceTimezone !== 'UTC') {
    throw new TypeError('Unsupported Pancake sourceTimezone');
  }
  return Object.freeze({
    tenantId,
    connectionId,
    sourceName: 'pancake',
    storeId,
    currency,
    sourceTimezone,
    credentialRef,
  });
}

function evaluatePancakeReadiness(connection, config = {}, options = {}) {
  assertNoInlineSecrets(connection);
  assertNoInlineSecrets(config);

  const missing = [];
  const blockers = [];

  if (!optionalText(connection?.tenantId, 128)) missing.push('tenantId');
  if (!optionalText(connection?.connectionId, 128)) missing.push('connectionId');

  let credentialRef = null;
  if (typeof connection?.credentialRef === 'string' && SAFE_CREDENTIAL_REF_RE.test(connection.credentialRef.trim())) {
    credentialRef = connection.credentialRef.trim();
  } else {
    missing.push('credentialRef');
  }

  let shopId = null;
  if (connection?.storeId != null) {
    try {
      shopId = numericId(connection.storeId, SHOP_ID_RE, 'shop ID');
    } catch {
      missing.push('storeId');
    }
  } else {
    missing.push('storeId');
  }

  if (connection?.currency != null && !CURRENCY_RE.test(String(connection.currency))) {
    missing.push('currency');
  }
  if (connection?.sourceTimezone != null &&
      connection.sourceTimezone !== 'Asia/Ho_Chi_Minh' &&
      connection.sourceTimezone !== 'UTC') {
    missing.push('sourceTimezone');
  }
  if (config?.hasApiKey !== true) {
    missing.push('vault.apiKey');
  }

  const statusValue = connection?.status ?? 'active';
  if (!CONNECTION_STATUSES.has(statusValue)) {
    return Object.freeze({
      provider: 'pancake',
      surface: 'pos_api_v1_readonly',
      ready: false,
      state: 'INVALID_STATUS',
      code: 'INVALID_STATUS',
      provenance: 'unconfigured',
      localOfficialSdkInstalled: false,
      missing: Object.freeze(missing),
      blockers: Object.freeze(['invalid_connection_status']),
      credentialRef,
      shopId,
      expiresAt: null,
      revokedAt: null,
    });
  }

  const now = nowMs(options.now);
  let revokedAt = null;
  let expiresAt = null;
  try {
    revokedAt = parseInstant(connection?.revokedAt, 'revokedAt');
    expiresAt = parseInstant(connection?.expiresAt, 'expiresAt');
  } catch {
    missing.push('lifecycleTimestamp');
  }

  const provenance = connection?.provenance === 'fixture' ? 'fixture' : 'live';
  const fixtureEndpointConfigured = typeof config?.fixtureBaseUrl === 'string' && isLoopbackOrigin(config.fixtureBaseUrl);

  let state = 'BLOCKED_EXTERNAL';
  let code = 'BLOCKED_EXTERNAL';

  if (statusValue === 'revoked' || revokedAt !== null) {
    state = 'REVOKED';
    code = 'REVOKED';
    blockers.push('connection_revoked');
  } else if (expiresAt !== null && expiresAt <= now) {
    state = 'EXPIRED';
    code = 'EXPIRED';
    blockers.push('credential_expired');
  } else if (missing.length > 0) {
    state = 'NOT_CONFIGURED';
    code = 'NOT_CONFIGURED';
    blockers.push('missing_server_side_configuration');
  } else if (statusValue === 'pending') {
    state = 'PENDING_ACTIVATION';
    code = 'PENDING_ACTIVATION';
    blockers.push('connection_pending_activation');
  } else if (provenance === 'fixture' && fixtureEndpointConfigured) {
    state = 'READY_FIXTURE';
    code = 'OK';
  } else {
    state = 'BLOCKED_EXTERNAL';
    code = 'BLOCKED_EXTERNAL';
    blockers.push('no_local_official_pancake_sdk_installed');
    blockers.push('live_pancake_pos_authorization_unverified');
  }

  return Object.freeze({
    provider: 'pancake',
    surface: 'pos_api_v1_readonly',
    ready: state === 'READY_FIXTURE',
    state,
    code,
    provenance,
    localOfficialSdkInstalled: false,
    missing: Object.freeze(missing),
    blockers: Object.freeze(blockers),
    credentialRef,
    shopId,
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    revokedAt: revokedAt === null ? null : new Date(revokedAt).toISOString(),
  });
}

function buildPancakeRequestUrl(baseUrl, shopId, apiKey, resourcePath, queryParams) {
  const cleanBase = baseUrl.replace(/\/+$/, '') + '/';
  const safePath = resourcePath
    .replace(/^\/+/, '')
    .split('/')
    .map(segment => encodeURIComponent(segment))
    .join('/');
  const url = new URL(`shops/${encodeURIComponent(shopId)}/${safePath}`, cleanBase);
  url.searchParams.set('api_key', apiKey);
  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (entry === undefined || entry === null) continue;
          const encoded = Array.isArray(entry) ? JSON.stringify(entry) : String(entry);
          if (encoded !== '') url.searchParams.append(`${key}[]`, encoded);
        }
      } else {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

function validateWindow(window, cursor, resource, clock) {
  const nowSec = Math.floor(nowMs(clock) / 1000);
  if (!Number.isSafeInteger(window?.from) || !Number.isSafeInteger(window?.through) ||
      window.from < 1 || window.through < window.from ||
      window.through - window.from > 7 * DAY ||
      window.through > nowSec) {
    throw new TypeError('Expected a bounded Pancake seven-day window');
  }
  if (cursor) {
    if (cursor.resource !== resource || cursor.from !== window.from || cursor.through !== window.through ||
        !Number.isSafeInteger(cursor.marker) || cursor.marker < 2 || cursor.marker > MAX_PAGE_NUMBER) {
      throw new TypeError('Invalid Pancake continuation');
    }
  }
  return cursor?.marker ?? 1;
}

function mapShopRow(data, expectedShopId, currency, timeZone) {
  const shopId = data?.id == null ? expectedShopId : numericId(data.id, SHOP_ID_RE, 'shop ID');
  if (shopId !== expectedShopId) {
    throw new TypeError('Pancake shop profile does not match authorized shop ID');
  }
  const shopCurrency = optionalText(data?.currency, 3) ?? currency;
  if (!CURRENCY_RE.test(shopCurrency)) throw new TypeError('Invalid Pancake shop currency');
  return Object.freeze({
    id: shopId,
    name: optionalText(data?.name, 256) ?? ('Shop ' + shopId),
    status: data?.is_active === false ? 'INACTIVE' : 'ACTIVE',
    currency: shopCurrency,
    timezone: timeZone,
  });
}

function mapProductRow(product) {
  const productId = flexibleId(product?.id, 'product ID');
  const variations = Array.isArray(product?.variations) ? product.variations : [];
  let remainQuantity = null;
  if (variations.length > 0) {
    let sum = 0;
    let sawNumber = false;
    for (const variation of variations) {
      if (typeof variation?.remain_quantity === 'number' && Number.isFinite(variation.remain_quantity)) {
        sum += variation.remain_quantity;
        sawNumber = true;
      }
    }
    if (sawNumber) remainQuantity = sum;
  }
  return Object.freeze({
    id: productId,
    code: optionalText(product?.custom_id ?? (product?.display_id != null ? String(product.display_id) : null), 128),
    name: optionalText(product?.name, 256),
    type: optionalText(product?.type, 64) ?? 'product',
    status: product?.is_removed === true ? 'DELETED' : 'ACTIVE',
    variationCount: variations.length,
    remainQuantity,
  });
}

function mapOrderRow(order, recordScope) {
  if (!order || typeof order !== 'object') throw new TypeError('Invalid Pancake order');
  if (order.shop_id != null && numericId(order.shop_id, SHOP_ID_RE, 'order shop ID') !== recordScope.storeId) {
    throw new TypeError('Pancake order outside authorized shop');
  }
  const orderCurrency = optionalText(order.order_currency, 3) ?? recordScope.currency;
  if (orderCurrency !== recordScope.currency) {
    throw new TypeError('Pancake order currency mismatch');
  }
  const externalOrderId = numericId(order.id, ORDER_ID_RE, 'order ID');
  const statusCode = typeof order.status === 'number' && Number.isSafeInteger(order.status) ? order.status : null;
  const orderTotalRaw = order.total_price_after_sub_discount ?? order.total_price ?? null;
  const paidRaw = computePaidTotal(order);
  if (order.items != null && !Array.isArray(order.items)) {
    throw new TypeError('Invalid Pancake order items');
  }

  return Object.freeze({
    tenantId: recordScope.tenantId,
    connectionId: recordScope.connectionId,
    sourceName: recordScope.sourceName,
    storeId: recordScope.storeId,
    currency: orderCurrency,
    externalOrderId,
    sourceStatus: statusLabel(order.status, order.status_name),
    status: statusCode !== null && ORDER_STATUS.has(statusCode) ? ORDER_STATUS.get(statusCode) : 'unknown',
    placedAt: timestamp(order.inserted_at, recordScope.sourceTimezone),
    paidAt: timestamp(order.paid_at ?? null, recordScope.sourceTimezone),
    updatedAt: timestamp(order.updated_at ?? order.inserted_at, recordScope.sourceTimezone),
    // Never treat POS order totals as authoritative settled revenue automatically.
    eligibleForRevenue: false,
    sourceOrderTotal: amount(orderTotalRaw),
    sourcePaidTotal: amount(paidRaw),
    // Strip buyer PII (bill_full_name, bill_phone_number, bill_email, shipping_address, customer).
    items: order.items == null ? null : order.items.map(item => Object.freeze({
      itemId: item?.product_id == null ? null : flexibleId(item.product_id, 'item product ID'),
      modelId: item?.variation_id == null ? null : flexibleId(item.variation_id, 'item variation ID'),
      sku: optionalText(item?.variation_info?.display_id ?? item?.variation_info?.barcode, 128),
      quantity: typeof item?.quantity === 'number' && Number.isSafeInteger(item.quantity) ? item.quantity : null,
    })),
  });
}

function computePaidTotal(order) {
  const parts = [
    order.prepaid,
    order.transfer_money,
    order.cash,
    order.charged_by_card,
    order.charged_by_momo,
    order.charged_by_qrpay,
  ].filter(v => v != null);
  if (parts.length === 0) return null;
  let total = 0;
  for (const part of parts) {
    if (typeof part !== 'number' || !Number.isFinite(part) || part < 0) {
      throw new TypeError('Invalid Pancake payment component');
    }
    total += part;
  }
  return total;
}

function mapRefundRow(entry, recordScope) {
  if (!entry || typeof entry !== 'object') throw new TypeError('Invalid Pancake return record');
  if (entry.shop_id != null && numericId(entry.shop_id, SHOP_ID_RE, 'return shop ID') !== recordScope.storeId) {
    throw new TypeError('Pancake return outside authorized shop');
  }
  const externalRefundId = flexibleId(entry.id, 'return ID');
  const linkedOrder = entry.order_id_to_returned ?? entry.order_id;
  const externalOrderId = numericId(linkedOrder, ORDER_ID_RE, 'linked order ID');
  const requestedAmount = entry.refund_amount ?? entry.return_total ?? entry.total_return_amount ?? null;
  return Object.freeze({
    tenantId: recordScope.tenantId,
    connectionId: recordScope.connectionId,
    sourceName: recordScope.sourceName,
    storeId: recordScope.storeId,
    currency: recordScope.currency,
    externalRefundId,
    externalOrderId,
    sourceStatus: statusLabel(entry.status ?? 'returned', entry.status_name),
    requestedRefundAmount: amount(requestedAmount),
    updatedAt: timestamp(entry.updated_at ?? entry.inserted_at, recordScope.sourceTimezone),
  });
}

async function safeJsonGet(fetchImpl, url, timeoutMs) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw classifyPancakeError(err, 'Pancake POS read failed');
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const err = new Error('Pancake POS read failed');
    err.httpStatus = response.status;
    if (body && typeof body === 'object') {
      err.apiCode = body.error_code ?? body.error?.code ?? null;
    }
    const classified = classifyPancakeError(err, 'Pancake POS read failed');
    if (response.status === 404) classified.notFound = true;
    throw classified;
  }

  if (!body || typeof body !== 'object') {
    throw new Error('Pancake POS read failed');
  }

  if (body.success === false) {
    const err = new Error('Pancake POS read failed');
    err.httpStatus = response.status;
    err.apiCode = body.error_code ?? body.error?.code ?? null;
    throw classifyPancakeError(err, 'Pancake POS read failed');
  }

  return body;
}

function parseListEnvelope(body, pageNumber, maxSize, resource) {
  const rows = body?.data;
  if (!Array.isArray(rows) || rows.length > maxSize) {
    throw new TypeError('Invalid Pancake ' + resource + ' page');
  }
  const totalPages = body.total_pages == null ? null : body.total_pages;
  const totalEntries = body.total_entries == null ? null : body.total_entries;
  if (totalPages != null && (!Number.isSafeInteger(totalPages) || totalPages < 0)) {
    throw new TypeError('Invalid Pancake pagination total_pages');
  }
  if (totalEntries != null && (!Number.isSafeInteger(totalEntries) || totalEntries < 0)) {
    throw new TypeError('Invalid Pancake pagination total_entries');
  }
  const hasMore = totalPages != null
    ? pageNumber < totalPages && rows.length > 0
    : totalEntries != null
      ? pageNumber * maxSize < totalEntries && rows.length > 0
      : false;
  return { rows, hasMore };
}

function createPancakePosReader(scopeInput, credentials, options = {}) {
  const recordScope = validateScope(scopeInput);
  if (!credentials?.credentialRef || credentials.credentialRef !== recordScope.credentialRef) {
    throw new TypeError('Pancake credentials must match connection credentialRef');
  }
  const apiKey = requireText(credentials?.apiKey, 'apiKey', 512);
  const allowLoopbackFixture = options.allowLoopbackFixture !== false;
  const baseUrl = validateBaseUrl(options.baseUrl ?? credentials?.baseUrl, 'baseUrl', allowLoopbackFixture);

  const isLiveCanonical = new URL(baseUrl).origin === PANCAKE_POS_CANONICAL_ORIGIN;
  if (isLiveCanonical && options.allowLiveNetwork !== true) {
    const blocked = new Error('Live Pancake POS API calls are BLOCKED_EXTERNAL until owner authorization is verified');
    blocked.code = 'BLOCKED_EXTERNAL';
    throw blocked;
  }

  const timeoutMs = validateTimeout(options.timeoutMs);
  const fetchImpl = options.fetch ?? fetch;
  const clock = options.now ?? (() => Date.now());
  const maxRequests = Number.isSafeInteger(options.maxRequests) && options.maxRequests >= 1 && options.maxRequests <= 20
    ? options.maxRequests
    : 10;
  let requestCount = 0;

  async function posGet(resourcePath, queryParams) {
    if (++requestCount > maxRequests) {
      throw new TypeError('Pancake POS read exceeded bounded request budget');
    }
    const url = buildPancakeRequestUrl(baseUrl, recordScope.storeId, apiKey, resourcePath, queryParams);
    return safeJsonGet(fetchImpl, url, timeoutMs);
  }

  return Object.freeze({
    async readShop() {
      const body = await posGet('shop');
      if (!body.data || typeof body.data !== 'object') {
        throw new TypeError('Invalid Pancake shop response');
      }
      return mapShopRow(body.data, recordScope.storeId, recordScope.currency, recordScope.sourceTimezone);
    },

    async listProducts(pageNumber = 1) {
      if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > MAX_PAGE_NUMBER) {
        throw new TypeError('Invalid Pancake product page_number');
      }
      const body = await posGet('products', { page_number: pageNumber, page_size: PRODUCT_PAGE_SIZE });
      const { rows, hasMore } = parseListEnvelope(body, pageNumber, PRODUCT_PAGE_SIZE, 'product');
      return Object.freeze({
        rows: Object.freeze(rows.map(mapProductRow)),
        more: hasMore,
        nextPage: hasMore && pageNumber < MAX_PAGE_NUMBER ? pageNumber + 1 : null,
      });
    },

    async readOrder(orderId) {
      const targetId = numericId(orderId, ORDER_ID_RE, 'order ID');
      let body;
      try {
        body = await posGet('orders/' + targetId);
      } catch (err) {
        if (err?.notFound === true) return null;
        throw err;
      }
      if (body.data == null) return null;
      const mapped = mapOrderRow(body.data, recordScope);
      if (mapped.externalOrderId !== targetId) {
        throw new TypeError('Unexpected Pancake order details');
      }
      return mapped;
    },

    async readOrders(window, cursor = null) {
      const pageNumber = validateWindow(window, cursor, 'orders', clock);
      const body = await posGet('orders', {
        updateStatus: 'updated_at',
        startDateTime: window.from,
        endDateTime: window.through,
        page_number: pageNumber,
        page_size: PAGE_SIZE,
      });
      const { rows, hasMore } = parseListEnvelope(body, pageNumber, PAGE_SIZE, 'order');
      const records = rows
        .map(row => mapOrderRow(row, recordScope))
        .filter(row => {
          if (row.updatedAt == null) throw new TypeError('Pancake order has unknown update time');
          const seconds = Date.parse(row.updatedAt) / 1000;
          return seconds >= window.from && seconds < window.through + 1;
        });
      const nextCursor = hasMore && pageNumber < MAX_PAGE_NUMBER
        ? { resource: 'orders', from: window.from, through: window.through, marker: pageNumber + 1 }
        : null;
      return Object.freeze({ records: Object.freeze(records), nextCursor });
    },

    async readRefunds(window, cursor = null) {
      const pageNumber = validateWindow(window, cursor, 'refunds', clock);
      const body = await posGet('order-returns', {
        startDateTime: window.from,
        endDateTime: window.through,
        page_number: pageNumber,
        page_size: PAGE_SIZE,
      });
      const { rows, hasMore } = parseListEnvelope(body, pageNumber, PAGE_SIZE, 'return');
      const records = rows
        .map(row => mapRefundRow(row, recordScope))
        .filter(row => {
          if (row.updatedAt == null) throw new TypeError('Pancake return has unknown update time');
          const seconds = Date.parse(row.updatedAt) / 1000;
          return seconds >= window.from && seconds < window.through + 1;
        });
      const nextCursor = hasMore && pageNumber < MAX_PAGE_NUMBER
        ? { resource: 'refunds', from: window.from, through: window.through, marker: pageNumber + 1 }
        : null;
      return Object.freeze({ records: Object.freeze(records), nextCursor });
    },
  });
}

module.exports = {
  PANCAKE_POS_CAPABILITY_CONTRACT,
  evaluatePancakeReadiness,
  createPancakePosReader,
  redactPancakeUrl,
  classifyPancakeError,
};
