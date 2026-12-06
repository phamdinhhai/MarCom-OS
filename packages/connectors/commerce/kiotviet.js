const DAY = 86400;
const PAGE_SIZE = 50;
const INVOICE_STATUS = new Map([[1, 'pending'], [2, 'pending'], [3, 'fulfilled'], [4, 'cancelled']]);

function id(value, field) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[1-9]\d{0,127}$/.test(value)) return value;
  throw new TypeError('Invalid KiotViet ' + field);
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

function scope(input) {
  if (!input?.tenantId || !input.connectionId) throw new TypeError('A scoped KiotViet branch is required');
  const storeId = id(input.storeId, 'branch ID');
  if (!Number.isSafeInteger(Number(storeId))) throw new TypeError('KiotViet branch ID cannot be sent safely');
  if (input.currency !== 'VND') throw new TypeError('KiotViet requires VND authorized currency');
  return { tenantId: input.tenantId, connectionId: input.connectionId, sourceName: 'kiotviet', storeId, currency: input.currency };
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

async function read(request) {
  try {
    return await request();
  } catch (err) {
    const error = new Error('KiotViet read failed');
    if (err?.name === 'RateLimitError' || err?.status === 429) error.category = 'rate_limit';
    if (['AuthenticationError', 'ForbiddenError'].includes(err?.name) || [401, 403].includes(err?.status)) error.code = '42501';
    throw error;
  }
}

function bindKiotVietReads(client, input) {
  const recordScope = scope(input);
  const timeZone = input.sourceTimezone;
  return Object.freeze({
    async readOrders(window, cursor = null) {
      const params = { ...range(window, cursor, 'orders'), branchIds: [Number(recordScope.storeId)] };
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

async function createKiotVietReader(input, credentials) {
  const branch = scope(input);
  if (credentials?.storeId !== branch.storeId || !credentials.clientId || !credentials.clientSecret ||
      !credentials.retailerName) {
    throw new TypeError('KiotViet requires authorized retailer credentials bound to this branch');
  }
  const { KiotVietClient } = await import('kiotviet-client-sdk');
  const client = new KiotVietClient({
    clientId: credentials.clientId, clientSecret: credentials.clientSecret,
    retailerName: credentials.retailerName, timeout: 15000,
  });
  return bindKiotVietReads(client, input);
}

async function discoverKiotVietBranches(credentials, clientFactory) {
  if (!credentials?.clientId || !credentials.clientSecret || !credentials.retailerName) {
    throw new TypeError('KiotViet requires authorized retailer credentials for branch discovery');
  }
  const { KiotVietClient } = await import('kiotviet-client-sdk');
  const client = clientFactory ? clientFactory() : new KiotVietClient({ clientId: credentials.clientId, clientSecret: credentials.clientSecret,
    retailerName: credentials.retailerName, timeout: 15000 });
  const response = await client.branches.list({ pageSize: 100 });
  if (!Array.isArray(response?.data)) throw new TypeError('Invalid KiotViet branch response');
  return response.data.map(branch => ({ id: id(branch.id ?? branch.branchId, 'branch ID'), name: branch.branchName ?? branch.name ?? null,
    status: branch.status ?? null }));
}

module.exports = { bindKiotVietReads, createKiotVietReader, discoverKiotVietBranches };
