const DAY = 86400;
const PAGE_SIZE = 50;
const PRODUCT_PAGE_SIZE = 25;
const INVOICE_STATUS = new Map([[1, 'pending'], [2, 'pending'], [3, 'fulfilled'], [4, 'cancelled']]);
const CONNECTION_STATUSES = new Set(['pending', 'active', 'revoked']);

function id(value, field) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[1-9]\d{0,127}$/.test(value)) return value;
  throw new TypeError('Invalid KiotViet ' + field);
}

function text(value, field, max = 128) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new TypeError('Invalid KiotViet ' + field);
  }
  return value.trim();
}

function optionalText(value, max = 128) {
  if (value == null) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

function status(value, label) {
  const text = typeof label === 'string' && label.trim() ? label.trim() : String(value ?? '');
  if (!text || text.length > 128) throw new TypeError('Invalid KiotViet status');
  return text;
}

function amount(value) {
  if (value == null) return null;
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) {
    throw new TypeError('KiotViet amount exceeds safe numeric range');
  }
  const text = String(value);
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(text)) throw new TypeError('Invalid KiotViet amount');
  return text;
}

function timestamp(value, timeZone) {
  if (value == null) return null;
  if (typeof value !== 'string') throw new TypeError('Invalid KiotViet timestamp');
  const iso = value.replace(' ', 'T');
  const hasOffset = /(Z|[+-]\d{2}:\d{2})$/.test(iso);
  // The provider can send local time. Use the authorized retailer's Vietnam timezone explicitly.
  if (!hasOffset && timeZone !== 'Asia/Ho_Chi_Minh') throw new TypeError('KiotViet timestamp has no authorized timezone');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)?$/.test(iso)) {
    throw new TypeError('Invalid KiotViet timestamp');
  }
  const date = new Date(hasOffset ? iso : iso + '+07:00');
  if (!Number.isFinite(date.valueOf())) throw new TypeError('Invalid KiotViet timestamp');
  return date.toISOString();
}

function parseInstant(value, field) {
  if (value == null) return null;
  if (value instanceof Date) {
    if (!Number.isFinite(value.valueOf())) throw new TypeError('Invalid KiotViet ' + field);
    return value.valueOf();
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new TypeError('Invalid KiotViet ' + field);
}

function nowMs(clock) {
  const value = typeof clock === 'function' ? clock() : Date.now();
  const ms = value instanceof Date ? value.valueOf() : value;
  if (!Number.isFinite(ms)) throw new TypeError('Invalid KiotViet clock');
  return ms;
}

function validateEndpointUrl(value, field) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Invalid KiotViet ' + field);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Invalid KiotViet ' + field);
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('KiotViet ' + field + ' requires HTTPS or loopback fixture HTTP');
  }
  if (url.username || url.password) throw new TypeError('KiotViet ' + field + ' must not contain embedded credentials');
  return url.toString().replace(/\/$/, '');
}

function scope(input) {
  if (!input?.tenantId || !input.connectionId) throw new TypeError('A scoped KiotViet branch is required');
  const storeId = id(input.storeId, 'branch ID');
  if (!Number.isSafeInteger(Number(storeId))) throw new TypeError('KiotViet branch ID cannot be sent safely');
  if (input.currency !== 'VND') throw new TypeError('KiotViet requires VND authorized currency');
  return { tenantId: input.tenantId, connectionId: input.connectionId, sourceName: 'kiotviet', storeId, currency: input.currency };
}

function branchRow(branch) {
  const branchId = id(branch?.id, 'branch ID');
  const name = optionalText(branch.branchName ?? branch.name) ?? ('Branch ' + branchId);
  return {
    id: branchId,
    name,
    code: optionalText(branch.branchCode ?? branch.code),
    status: branch.isActive === false ? 'INACTIVE' : 'ACTIVE',
    isMain: branch.isMain === true,
    retailerId: branch.retailerId == null ? null : id(branch.retailerId, 'retailer ID'),
    currency: 'VND',
    timezone: 'Asia/Ho_Chi_Minh',
  };
}

function productRow(product, branchId) {
  const productId = id(product?.id, 'product ID');
  const statusLabel = product.isDeleted ? 'DELETED' : product.isActive === false ? 'INACTIVE' : 'ACTIVE';
  const branchInventory = Array.isArray(product.inventories)
    ? product.inventories.find(entry => entry?.branchId != null && id(entry.branchId, 'inventory branch ID') === branchId)
    : null;
  return {
    id: productId,
    code: optionalText(product.code),
    name: optionalText(product.name ?? product.fullName),
    status: statusLabel,
    ...(branchInventory ? { branchId, onHand: branchInventory.onHand ?? null } : {}),
  };
}

function invoiceRow(invoice, scope, timeZone) {
  return {
    ...scope, externalOrderId: id(invoice.id, 'invoice ID'), sourceStatus: status(invoice.status, invoice.statusValue),
    status: INVOICE_STATUS.get(invoice.status) ?? 'unknown',
    placedAt: timestamp(invoice.purchaseDate ?? invoice.createdDate, timeZone), paidAt: null,
    updatedAt: timestamp(invoice.modifiedDate ?? invoice.createdDate, timeZone),
    eligibleForRevenue: false, sourceOrderTotal: amount(invoice.total), sourcePaidTotal: amount(invoice.totalPayment),
    items: invoice.invoiceDetails == null ? null : invoice.invoiceDetails.map(item => ({
      itemId: item.productId == null ? null : id(item.productId, 'item ID'),
      modelId: typeof item.productCode === 'string' && item.productCode.length <= 128 ? item.productCode : null,
      quantity: item.quantity ?? null,
    })),
  };
}

function refundRow(item, scope, timeZone) {
  return {
    ...scope, externalRefundId: id(item.id, 'return ID'), externalOrderId: id(item.invoiceId, 'linked invoice ID'),
    sourceStatus: status(item.status, item.statusValue), requestedRefundAmount: amount(item.returnTotal),
    updatedAt: timestamp(item.modifiedDate ?? item.createdDate, timeZone),
  };
}

function range(window, cursor, resource) {
  if (!Number.isSafeInteger(window?.from) || !Number.isSafeInteger(window?.through) ||
      window.from < 1 || window.through < window.from || window.through - window.from >= 7 * DAY ||
      window.through >= Math.floor(Date.now() / 1000)) throw new TypeError('Expected a bounded KiotViet window');
  if (cursor && (cursor.resource !== resource || cursor.from !== window.from || cursor.through !== window.through ||
      !Number.isSafeInteger(cursor.marker) || cursor.marker < 1 || cursor.marker > 200)) {
    throw new TypeError('Invalid KiotViet continuation');
  }
  return { lastModifiedFrom: new Date(window.from * 1000).toISOString(),
    pageSize: PAGE_SIZE, currentItem: cursor?.marker ?? 0, orderBy: 'modifiedDate', orderDirection: 'ASC' };
}

function page(response, params, window, resource, map, branch) {
  const { total, data } = response ?? {};
  if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(data) || data.length > PAGE_SIZE) {
    throw new TypeError('Invalid KiotViet page');
  }
  const next = params.currentItem + data.length;
  if (!data.length && params.currentItem < total) throw new TypeError('Unexpected empty KiotViet page');
  const records = data.filter(row => id(row.branchId, 'record branch ID') === branch)
    .map(map)
    .filter(row => {
      if (row.updatedAt == null) throw new TypeError('KiotViet record has unknown update time');
      const seconds = Date.parse(row.updatedAt) / 1000;
      return seconds >= window.from && seconds < window.through + 1;
    });
  return { records, nextCursor: next < total
    ? { resource, from: window.from, through: window.through, marker: next } : null };
}

function mapKiotVietError(err) {
  const error = new Error('KiotViet read failed');
  const root = err?.responseBody instanceof Error ? err.responseBody : err;
  const code = root?.statusCode ?? root?.status ?? err?.statusCode ?? err?.status;
  const name = root?.name ?? err?.name;
  if (name === 'RateLimitError' || code === 429) error.category = 'rate_limit';
  if (['AuthenticationError', 'ForbiddenError'].includes(name) || [401, 403].includes(code)) {
    error.code = '42501';
  }
  return error;
}

async function read(request) {
  try {
    return await request();
  } catch (err) {
    throw mapKiotVietError(err);
  }
}

function permissionDenied(reason) {
  const error = new Error(reason);
  error.code = '42501';
  return error;
}

function evaluateKiotVietReadiness(connection, credentials, options = {}) {
  const missing = [];
  if (!connection?.tenantId) missing.push('tenantId');
  if (!connection?.connectionId) missing.push('connectionId');
  if (connection?.currency != null && connection.currency !== 'VND') missing.push('currency:VND');
  if (connection?.sourceTimezone != null && connection.sourceTimezone !== 'Asia/Ho_Chi_Minh') {
    missing.push('sourceTimezone:Asia/Ho_Chi_Minh');
  }
  const requiredCreds = ['clientId', 'clientSecret', 'retailerName'];
  for (const field of requiredCreds) {
    if (typeof credentials?.[field] !== 'string' || !credentials[field].trim()) {
      missing.push('credentials.' + field);
    }
  }
  const statusValue = connection?.status ?? 'active';
  if (!CONNECTION_STATUSES.has(statusValue)) {
    return Object.freeze({
      provider: 'kiotviet',
      ready: false,
      state: 'invalid_status',
      missing,
      selectedBranchId: null,
      retailerName: optionalText(credentials?.retailerName),
      expiresAt: null,
      revokedAt: null,
    });
  }
  let selectedBranchId = null;
  if (connection?.storeId != null) {
    try {
      const normalized = id(connection.storeId, 'branch ID');
      if (Number.isSafeInteger(Number(normalized))) selectedBranchId = normalized;
      else missing.push('storeId');
    } catch {
      missing.push('storeId');
    }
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

  let state = 'ready';
  if (statusValue === 'revoked' || revokedAt !== null) state = 'revoked';
  else if (expiresAt !== null && expiresAt <= now) state = 'expired';
  else if (missing.length > 0) state = 'configuration_required';
  else if (statusValue === 'pending') state = 'pending_activation';
  else if (selectedBranchId === null) state = 'branch_selection_required';

  return Object.freeze({
    provider: 'kiotviet',
    ready: state === 'ready',
    state,
    missing: Object.freeze(missing),
    selectedBranchId,
    retailerName: optionalText(credentials?.retailerName),
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    revokedAt: revokedAt === null ? null : new Date(revokedAt).toISOString(),
  });
}

function assertLifecycleActive(connection, clock) {
  if (!connection) return;
  const statusValue = connection.status ?? 'active';
  if (!CONNECTION_STATUSES.has(statusValue)) throw permissionDenied('KiotViet connection has invalid status');
  const revokedAt = parseInstant(connection.revokedAt, 'revokedAt');
  if (statusValue === 'revoked' || revokedAt !== null) {
    throw permissionDenied('KiotViet connection has been revoked');
  }
  const expiresAt = parseInstant(connection.expiresAt, 'expiresAt');
  if (expiresAt !== null && expiresAt <= nowMs(clock)) {
    throw permissionDenied('KiotViet connection has expired');
  }
  if (statusValue !== 'active') {
    throw permissionDenied('KiotViet connection is not active');
  }
}

async function discoverKiotVietBranches(client, legacyClientFactory) {
  // Preserve the historical test/adapter contract while the connection lifecycle
  // uses the bounded SDK client surface below.
  if (client?.clientId && client?.clientSecret && client?.retailerName && typeof legacyClientFactory === 'function') {
    const legacyClient = legacyClientFactory();
    const response = await legacyClient.branches.list({ pageSize: 100 });
    if (!Array.isArray(response?.data)) throw new TypeError('Invalid KiotViet branch response');
    return response.data.map(branch => ({
      id: id(branch.id ?? branch.branchId, 'branch ID'),
      name: branch.branchName ?? branch.name ?? null,
      status: branch.status ?? null,
    }));
  }
  const seen = new Set();
  const branches = [];
  let currentItem = 0;
  for (let index = 0; index < 4; index++) {
    const response = await read(() => client.branches.list({ pageSize: PAGE_SIZE, currentItem }));
    const { total, data } = response ?? {};
    if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(data) || data.length > PAGE_SIZE) {
      throw new TypeError('Invalid KiotViet branch page');
    }
    if (!data.length && currentItem < total) throw new TypeError('Unexpected empty KiotViet branch page');
    for (const row of data) {
      const mapped = branchRow(row);
      if (!seen.has(mapped.id)) {
        seen.add(mapped.id);
        branches.push(mapped);
      }
    }
    currentItem += data.length;
    if (currentItem >= total || !data.length) return branches;
  }
  throw new TypeError('KiotViet branch listing exceeds bounded discovery limit');
}

function bindKiotVietReads(client, input) {
  const recordScope = scope(input);
  const timeZone = input.sourceTimezone;
  const branchId = Number(recordScope.storeId);

  return Object.freeze({
    async listBranches() {
      return discoverKiotVietBranches(client);
    },
    async readShop() {
      const branches = await discoverKiotVietBranches(client);
      const match = branches.find(row => row.id === recordScope.storeId);
      if (!match) throw new TypeError('Approved KiotViet branch unavailable');
      return match;
    },
    async listProducts() {
      const response = await read(() => client.products.list({
        pageSize: PRODUCT_PAGE_SIZE, currentItem: 0, isActive: true, includeInventory: true,
      }));
      const { total, data } = response ?? {};
      if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(data) || data.length > PRODUCT_PAGE_SIZE) {
        throw new TypeError('Invalid KiotViet product page');
      }
      const scoped = data.filter(product => {
        if (!Array.isArray(product?.inventories)) return true;
        return product.inventories.some(entry => entry?.branchId != null && id(entry.branchId, 'inventory branch ID') === recordScope.storeId);
      });
      return {
        rows: scoped.map(product => productRow(product, recordScope.storeId)),
        more: data.length < total,
      };
    },
    async readOrder(invoiceId) {
      const targetId = id(invoiceId, 'invoice ID');
      if (!Number.isSafeInteger(Number(targetId))) throw new TypeError('KiotViet invoice ID cannot be sent safely');
      let invoice;
      try {
        invoice = await client.invoices.getById(Number(targetId));
      } catch (err) {
        const code = err?.statusCode ?? err?.status;
        if (err?.name === 'NotFoundError' || code === 404) return null;
        throw mapKiotVietError(err);
      }
      if (!invoice || id(invoice.id, 'invoice ID') !== targetId) {
        throw new TypeError('Unexpected KiotViet invoice details');
      }
      if (id(invoice.branchId, 'record branch ID') !== recordScope.storeId) {
        throw new TypeError('KiotViet invoice outside authorized branch');
      }
      return invoiceRow(invoice, recordScope, timeZone);
    },
    async readOrders(window, cursor = null) {
      const params = { ...range(window, cursor, 'orders'), branchIds: [branchId] };
      const response = await read(() => client.invoices.list(params));
      return page(response, params, window, 'orders', row => invoiceRow(row, recordScope, timeZone), recordScope.storeId);
    },
    async readRefunds(window, cursor = null) {
      const params = range(window, cursor, 'refunds');
      // Return list does not expose a branch parameter in this SDK version.
      const response = await read(() => client.returns.list(params));
      return page(response, params, window, 'refunds', row => refundRow(row, recordScope, timeZone), recordScope.storeId);
    },
  });
}

async function createKiotVietClient(credentials, options = {}) {
  const clientId = text(credentials?.clientId, 'clientId', 256);
  const clientSecret = text(credentials?.clientSecret, 'clientSecret', 256);
  const retailerName = text(credentials?.retailerName, 'retailerName', 128);
  const baseUrl = validateEndpointUrl(options.baseUrl ?? credentials?.baseUrl, 'baseUrl');
  const tokenUrl = validateEndpointUrl(options.tokenUrl ?? credentials?.tokenUrl, 'tokenUrl');
  const timeout = options.timeout ?? 15000;
  if (!Number.isSafeInteger(timeout) || timeout < 100 || timeout > 30000) {
    throw new TypeError('Invalid KiotViet timeout');
  }
  const { KiotVietClient } = await import('kiotviet-client-sdk');
  return new KiotVietClient({
    clientId, clientSecret, retailerName, timeout,
    ...(baseUrl ? { baseUrl } : {}),
    ...(tokenUrl ? { tokenUrl } : {}),
  });
}

async function createKiotVietReader(input, credentials, options = {}) {
  const branch = scope(input);
  if (credentials?.storeId != null && id(credentials.storeId, 'branch ID') !== branch.storeId) {
    throw new TypeError('KiotViet requires authorized retailer credentials bound to this branch');
  }
  if (!credentials?.storeId || !credentials.clientId || !credentials.clientSecret || !credentials.retailerName) {
    throw new TypeError('KiotViet requires authorized retailer credentials bound to this branch');
  }
  const client = options.client ?? await createKiotVietClient(credentials, options);
  return bindKiotVietReads(client, input);
}

function createKiotVietConnection(initialConnection, credentials, options = {}) {
  if (!initialConnection?.tenantId || !initialConnection?.connectionId) {
    throw new TypeError('A tenant-scoped KiotViet connection is required');
  }
  const clock = options.now ?? (() => Date.now());
  const state = {
    tenantId: text(initialConnection.tenantId, 'tenantId', 128),
    connectionId: text(initialConnection.connectionId, 'connectionId', 128),
    storeId: initialConnection.storeId == null ? null : id(initialConnection.storeId, 'branch ID'),
    currency: initialConnection.currency ?? 'VND',
    sourceTimezone: initialConnection.sourceTimezone ?? 'Asia/Ho_Chi_Minh',
    status: initialConnection.status ?? 'active',
    expiresAt: initialConnection.expiresAt ?? null,
    revokedAt: initialConnection.revokedAt ?? null,
  };
  let cachedClient = options.client ?? null;
  let lastVerifiedAt = null;

  async function resolveClient() {
    assertLifecycleActive(state, clock);
    if (cachedClient) return cachedClient;
    cachedClient = await createKiotVietClient(credentials, options);
    return cachedClient;
  }

  function clearClientToken(client) {
    if (client?.tokenManager) {
      client.tokenManager._accessToken = null;
      client.tokenManager._tokenExpiresAt = null;
    }
  }

  function snapshot() {
    const readiness = evaluateKiotVietReadiness(state, credentials, { now: clock });
    return Object.freeze({
      tenantId: state.tenantId,
      connectionId: state.connectionId,
      provider: 'kiotviet',
      status: state.status,
      state: readiness.state,
      ready: readiness.ready,
      missing: readiness.missing,
      selectedBranchId: state.storeId,
      retailerName: readiness.retailerName,
      currency: state.currency,
      sourceTimezone: state.sourceTimezone,
      expiresAt: readiness.expiresAt,
      revokedAt: readiness.revokedAt,
      lastVerifiedAt,
    });
  }

  return Object.freeze({
    readiness: snapshot,
    async discoverBranches() {
      const client = await resolveClient();
      const branches = await discoverKiotVietBranches(client);
      return {
        tenantId: state.tenantId,
        connectionId: state.connectionId,
        provider: 'kiotviet',
        branches,
      };
    },
    async selectBranch(branchId) {
      const requested = id(branchId, 'branch ID');
      const client = await resolveClient();
      const branches = await discoverKiotVietBranches(client);
      const match = branches.find(row => row.id === requested);
      if (!match) throw new TypeError('Requested KiotViet branch is not authorized');
      if (match.status !== 'ACTIVE') throw new TypeError('Requested KiotViet branch is inactive');
      state.storeId = match.id;
      return Object.freeze({
        tenantId: state.tenantId,
        connectionId: state.connectionId,
        provider: 'kiotviet',
        branch: match,
      });
    },
    async testConnection() {
      const client = await resolveClient();
      if (!state.storeId) throw new TypeError('Select a KiotViet branch before testing the connection');
      const reader = bindKiotVietReads(client, state);
      const branch = await reader.readShop();
      if (branch.status !== 'ACTIVE') throw new TypeError('Selected KiotViet branch is inactive');
      const checkedAt = new Date(nowMs(clock)).toISOString();
      lastVerifiedAt = checkedAt;
      return Object.freeze({
        provider: 'kiotviet',
        health: 'Reachable',
        checkedAt,
        branch,
      });
    },
    async openReader() {
      const client = await resolveClient();
      if (!state.storeId) throw new TypeError('Select a KiotViet branch before reading KiotViet data');
      const baseReader = bindKiotVietReads(client, state);
      return Object.freeze({
        listBranches: async () => { assertLifecycleActive(state, clock); return baseReader.listBranches(); },
        readShop: async () => { assertLifecycleActive(state, clock); return baseReader.readShop(); },
        listProducts: async () => { assertLifecycleActive(state, clock); return baseReader.listProducts(); },
        readOrder: async (invoiceId) => { assertLifecycleActive(state, clock); return baseReader.readOrder(invoiceId); },
        readOrders: async (window, cursor) => { assertLifecycleActive(state, clock); return baseReader.readOrders(window, cursor); },
        readRefunds: async (window, cursor) => { assertLifecycleActive(state, clock); return baseReader.readRefunds(window, cursor); },
      });
    },
    revoke(at) {
      const timestampMs = at === undefined ? nowMs(clock) : parseInstant(at, 'revokedAt');
      state.status = 'revoked';
      state.revokedAt = new Date(timestampMs).toISOString();
      clearClientToken(cachedClient);
      cachedClient = null;
      return snapshot();
    },
  });
}

module.exports = {
  bindKiotVietReads,
  createKiotVietReader,
  evaluateKiotVietReadiness,
  createKiotVietConnection,
  discoverKiotVietBranches,
};
