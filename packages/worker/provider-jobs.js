function daySeconds(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) throw new TypeError('Invalid provider job date');
  const time = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(time.valueOf()) || time.toISOString().slice(0, 10) !== day) {
    throw new TypeError('Invalid provider job date');
  }
  return time.valueOf() / 1000;
}

function dailyRecord(row, a) {
  if (row.tenantId !== a.tenant_id || row.connectionId !== a.connection_id ||
      row.provider !== a.provider || row.accountId !== a.asset_id) {
    throw new TypeError('Ads row outside the leased asset');
  }
  return {
    asset_id: row.accountId, source_date: row.sourceDate, source_timezone: row.sourceTimezone,
    currency: row.currency, spend: row.spend, impressions: row.impressions, clicks: row.clicks,
    platform_conversions: row.platformConversions, platform_value: row.platformValue,
  };
}

async function readAds(reader, a, start, end) {
  const accounts = await reader.listAccounts();
  const account = accounts.find(row => row.id === a.asset_id);
  if (!account || account.currency !== a.currency || account.timezone !== a.source_timezone) {
    throw new TypeError('Discovered account does not match the leased asset');
  }
  const campaigns = await reader.listCampaigns(a.asset_id);
  const daily = [];
  for (let day = start; day <= end; day += 86400) {
    const date = new Date(day * 1000).toISOString().slice(0, 10);
    for (const row of await reader.readDaily(a.asset_id, date)) daily.push(dailyRecord(row, a));
  }
  const records = [{ asset_id: a.asset_id, kind: 'account', external_id: account.id,
    source_label: account.name, source_status: account.status, currency: account.currency }];
  for (const row of campaigns) {
    if (row.accountId !== a.asset_id) throw new TypeError('Campaign outside the leased asset');
    records.push({ asset_id: a.asset_id, kind: 'campaign', external_id: row.id,
      source_label: row.name, source_status: row.status, currency: a.currency });
  }
  return { daily, records };
}

function commerceRecord(row, a, kind) {
  if (row.tenantId !== a.tenant_id || row.connectionId !== a.connection_id ||
      row.sourceName !== a.provider || row.storeId !== a.asset_id) {
    throw new TypeError('Commerce row outside the leased asset');
  }
  const order = kind === 'order';
  return {
    asset_id: a.asset_id, kind, external_id: order ? row.externalOrderId : row.externalRefundId,
    external_order_id: order ? null : row.externalOrderId, source_status: row.sourceStatus,
    currency: row.currency, source_total: order ? row.sourceOrderTotal : row.requestedRefundAmount,
    placed_at: order ? row.placedAt : null, paid_at: order ? row.paidAt : null,
    source_updated_at: row.updatedAt, items: order ? row.items : null,
  };
}

const MAX_COMMERCE_PAGES = 5;
const MAX_CURSOR_LENGTH = 16384;

function parseCommerceCursor(raw, expectedResource, start, through) {
  if (raw == null) return null;
  if (typeof raw !== 'string' || !raw || raw.length > MAX_CURSOR_LENGTH) {
    throw new TypeError('Invalid provider continuation cursor');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TypeError('Invalid provider continuation cursor');
  }
  return validateCommerceCursor(parsed, expectedResource, start, through);
}

function validateCommerceCursor(cursor, expectedResource, start, through) {
  if (cursor == null || typeof cursor !== 'object' || Array.isArray(cursor)) {
    throw new TypeError('Invalid provider continuation cursor');
  }
  if (cursor.resource !== expectedResource || cursor.from !== start || cursor.through !== through) {
    throw new TypeError('Provider continuation does not match the leased window or resource');
  }
  const marker = cursor.marker;
  const validMarker = (typeof marker === 'string' && marker.length > 0 && marker.length <= 4096) ||
    (Number.isSafeInteger(marker) && marker >= 1);
  if (!validMarker) {
    throw new TypeError('Invalid provider continuation marker');
  }
  const serialized = JSON.stringify(cursor);
  if (serialized.length > MAX_CURSOR_LENGTH) {
    throw new TypeError('Provider continuation exceeds size limit');
  }
  return cursor;
}

function serializeCommerceCursor(cursor, expectedResource, start, through) {
  validateCommerceCursor(cursor, expectedResource, start, through);
  return JSON.stringify(cursor);
}

async function readCommerce(reader, a, start, through, initialCursor = null) {
  const kind = a.resource === 'provider.orders' ? 'order' : 'refund';
  const cursorResource = kind === 'order' ? 'orders' : 'refunds';
  const method = kind === 'order' ? 'readOrders' : 'readRefunds';
  const records = new Map();
  const seenCursors = new Set();
  let cursor = parseCommerceCursor(initialCursor, cursorResource, start, through);
  if (cursor !== null) {
    seenCursors.add(JSON.stringify(cursor));
  }
  for (let index = 0; index < MAX_COMMERCE_PAGES; index++) {
    const page = await reader[method]({ from: start, through }, cursor);
    for (const row of page.records) {
      const mapped = commerceRecord(row, a, kind);
      const prior = records.get(mapped.external_id);
      if (!prior || (mapped.source_updated_at ?? '') >= (prior.source_updated_at ?? '')) {
        records.set(mapped.external_id, mapped);
      }
    }
    if (page.nextCursor === null) {
      return { daily: [], records: [...records.values()], nextCursor: null };
    }
    const key = serializeCommerceCursor(page.nextCursor, cursorResource, start, through);
    if (seenCursors.has(key)) throw new TypeError('Repeated provider continuation');
    seenCursors.add(key);
    cursor = page.nextCursor;
  }
  return {
    daily: [],
    records: [...records.values()],
    nextCursor: serializeCommerceCursor(cursor, cursorResource, start, through),
  };
}

// db is a dedicated connected pg.Client. No raw provider payload or credential is persisted.
async function runProviderJob(db, scope, window, makeReader) {
  const { tenantId, connectionId, resource, partitionKey } = scope;
  const { windowStart, windowEnd, idempotencyKey, replay = false } = window;
  const start = daySeconds(windowStart);
  const end = daySeconds(windowEnd);
  const through = end + 86399;
  if (end < start || end - start > 6 * 86400 ||
      !['provider.ads', 'provider.orders', 'provider.refunds'].includes(resource) ||
      through >= Math.floor(Date.now() / 1000) ||
      typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 512) {
    throw new TypeError('Expected a bounded provider job over completed calendar dates');
  }

  const dimensions = [tenantId, connectionId, resource, partitionKey];
  const { rows: [{ job_id: jobId }] } = await db.query(
    'select marcom_private.enqueue_sync_job($1,$2,$3,$4,$5,$6,$7) as job_id',
    [...dimensions, idempotencyKey, windowStart, windowEnd],
  );
  if (replay) {
    await db.query('select marcom_private.replay_sync_job($1)', [jobId]);
  }

  const { rows: [job] } = await db.query('select * from marcom_private.claim_provider_job($1)', [jobId]);
  if (!job) return { jobId, status: 'no_claim', changed: 0 };

  try {
    const result = await db.query('select * from marcom_private.provider_job_asset($1,$2)', [jobId, job.attempt]);
    const asset = result.rows[0];
    const reader = await makeReader(asset);
    const prior = job.watermark?.valueOf() / 1000;
    const incrementalStart = prior < through ? Math.max(start, Math.floor(prior)) : start;
    const batch = resource === 'provider.ads'
      ? { ...(await readAds(reader, asset, start, end)), nextCursor: null }
      : await readCommerce(reader, asset, incrementalStart, through, job.cursor ?? null);
    const nextCursor = batch.nextCursor ?? null;
    // Backfill/replay of an earlier complete window must not move the durable watermark backward.
    // When bounded page budget is reached with a continuation cursor, persist null watermark.
    const watermark = nextCursor === null
      ? new Date(Math.max(through * 1000, job.watermark?.valueOf() ?? 0))
      : null;
    const done = await db.query(
      'select marcom_private.finish_provider_sync($1,$2,$3,$4,$5,$6) as changed',
      [jobId, job.attempt, JSON.stringify(batch.daily), JSON.stringify(batch.records), nextCursor, watermark],
    );
    return {
      jobId,
      status: 'succeeded',
      changed: done.rows[0].changed,
      hasMore: nextCursor !== null,
      cursor: nextCursor,
    };
  } catch (error) {
    const category = error.code === '42501' ? 'permission' : error instanceof TypeError ||
      ['22023', '23502', '23503', '23514', '21000'].includes(error.code) ? 'schema' :
      error.category === 'rate_limit' ? 'rate_limit' : 'transient';
    try {
      await db.query('select marcom_private.finish_sync_job($1,$2,$3,$4)',
        [jobId, job.attempt, 'failed', category]);
    } catch {
      // Revoked connections and stale leases cannot mutate job state.
    }
    const failure = new Error('Provider job failed (' + category + ')');
    failure.category = category;
    throw failure;
  }
}

module.exports = { runProviderJob };
