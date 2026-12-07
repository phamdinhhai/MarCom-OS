const { readFileSync } = require('node:fs');
const { createAdportMetaReader } = require('../packages/connectors/ads/adport');
const { createGoogleReader } = require('../packages/connectors/ads/google');
const { createTikTokReader } = require('../packages/connectors/ads/tiktok');
const { createShopeeReader } = require('../packages/connectors/commerce/shopee');
const { createTikTokShopReader } = require('../packages/connectors/commerce/tiktok_shop');
const { createKiotVietReader } = require('../packages/connectors/commerce/kiotviet');
const { runProviderJob } = require('../packages/worker/provider-jobs');

async function openReader(asset, credentials, cleanup) {
  if (asset.source_type === 'provider_fixture') {
    return require('../tests/fixtures/provider-readers').providerFixture(asset, cleanup);
  }
  const { tenant_id: tenantId, connection_id: connectionId, asset_id: id,
    currency, source_timezone: timezone } = asset;
  const scope = { tenantId, connectionId, storeId: id, accounts: [{ id, currency, timezone }],
    currency, sourceTimezone: timezone };
  switch (asset.provider) {
    case 'meta': return createAdportMetaReader(scope, credentials.accessToken);
    case 'google': return createGoogleReader(scope, credentials);
    case 'tiktok': return createTikTokReader(scope, credentials);
    case 'shopee': {
      const shopId = Number(id);
      return createShopeeReader({ ...scope, shopId }, credentials, {
        get: async () => ({ shop_id: shopId, access_token: credentials.accessToken }),
        store: async () => { throw new Error('Rotate pilot credential in secret storage'); },
        clear: async () => { throw new Error('Rotate pilot credential in secret storage'); },
      });
    }
    case 'tiktok_shop': return createTikTokShopReader(scope, { ...credentials, storeId: id });
    case 'kiotviet': return createKiotVietReader(scope, { ...credentials, storeId: id });
    default: throw new TypeError('Unsupported provider');
  }
}

function displayOrder(row) {
  return { id: row.externalOrderId, status: row.sourceStatus, currency: row.currency,
    reportedOrderValue: row.sourceOrderTotal, paymentRecordedAt: row.paidAt,
    paidRevenue: null, netSales: null, settledRevenue: null, items: row.items };
}

async function directRead(reader, asset, { operation, day, recordId }) {
  const id = asset.asset_id;
  if (operation === 'products') return reader.listProducts();
  if (operation === 'order') {
    const row = await reader.readOrder(recordId);
    return { rows: row ? [displayOrder(row)] : [] };
  }
  if (operation === 'campaign') return { rows: [await reader.readCampaign(id, recordId)] };
  if (operation === 'campaigns') return { rows: await reader.listCampaigns(id) };
  if (operation === 'performance') {
    return { rows: (await reader.readDaily(id, day)).map(({ tenantId, connectionId, ...row }) => row) };
  }
  if (operation === 'campaign_performance') {
    return { rows: (await reader.readCampaignDaily(id, day)).map(({ tenantId, connectionId, ...row }) => row) };
  }
  if (reader.listAccounts) {
    const accounts = await reader.listAccounts();
    const account = accounts.find(row => row.id === id && row.currency === asset.currency &&
      row.timezone === asset.source_timezone);
    if (!account) throw new Error('Approved account unavailable');
    return { rows: [account] };
  }
  if ((operation === 'test' || operation === 'discover') && reader.readShop) {
    return { rows: [await reader.readShop()] };
  }
  const from = Date.parse(day + 'T00:00:00Z') / 1000;
  const page = await reader.readOrders({ from, through: from + 86399 });
  if (operation === 'test') {
    return { rows: [{ id, status: 'Order endpoint reachable for configured asset' }] };
  }
  return { rows: page.records.map(displayOrder), more: page.nextCursor !== null };
}

async function sync(asset, request, cleanup) {
  const { Client } = require('pg');
  const db = new Client({ connectionString: request.workerDb, connectionTimeoutMillis: 3000 });
  try {
    await db.connect();
    return await runProviderJob(db, {
      tenantId: asset.tenant_id, connectionId: asset.connection_id,
      partitionKey: asset.asset_id, resource: request.resource,
    }, { windowStart: request.day, windowEnd: request.day, idempotencyKey: request.key }, leased => {
      for (const key of ['tenant_id', 'connection_id', 'asset_id', 'source_type', 'provider', 'currency', 'source_timezone']) {
        if (leased[key] !== asset[key]) throw new TypeError('Approved asset changed');
      }
      return openReader(leased, request.credentials, cleanup);
    });
  } finally {
    await db.end();
  }
}

async function main() {
  const request = JSON.parse(readFileSync(0, 'utf8'));
  const { asset, operation } = request;
  const cleanup = [];
  try {
    const result = operation === 'sync' ? await sync(asset, request, cleanup)
      : await directRead(await openReader(asset, request.credentials, cleanup), asset, request);
    process.stdout.write(JSON.stringify({ ...result, checkedAt: new Date().toISOString(),
      health: operation === 'test' ? 'Reachable' : undefined,
      provenance: asset.source_type === 'provider_fixture' ? 'Provider fixture' : 'Authorized live response' }));
  } finally {
    await Promise.all(cleanup.map(close => close()));
  }
}

const ERROR_CATEGORIES = new Set(['auth', 'permission', 'rate_limit', 'schema', 'transient', 'validation']);

function errorCategory(error) {
  if (error && ERROR_CATEGORIES.has(error.category)) return error.category;
  if (error?.code === '42501') return 'permission';
  if (error instanceof TypeError) return 'validation';
  return 'transient';
}

main().catch((error) => {
  process.stderr.write(JSON.stringify({ category: errorCategory(error) }));
  process.exitCode = 1;
});
