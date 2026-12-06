'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { runProviderJob } = require('./provider-jobs');

const DAY = '2026-12-01';
const START = Date.parse(DAY + 'T00:00:00Z') / 1000;
const THROUGH = START + 86399;

const BASE_SCOPE = {
  tenantId: '00000000-0000-4000-8000-000000000010',
  connectionId: '00000000-0000-4000-8000-000000000020',
  resource: 'provider.orders',
  partitionKey: '10',
};

function makeAsset(overrides = {}) {
  return {
    tenant_id: BASE_SCOPE.tenantId,
    connection_id: BASE_SCOPE.connectionId,
    provider: 'shopee',
    asset_id: BASE_SCOPE.partitionKey,
    currency: 'VND',
    source_timezone: 'Asia/Ho_Chi_Minh',
    source_type: 'provider_fixture',
    resource: BASE_SCOPE.resource,
    ...overrides,
  };
}

function makeOrder(id, updatedAt = '2026-12-01T12:00:00.000Z', overrides = {}) {
  return {
    tenantId: BASE_SCOPE.tenantId,
    connectionId: BASE_SCOPE.connectionId,
    sourceName: 'shopee',
    storeId: BASE_SCOPE.partitionKey,
    externalOrderId: id,
    sourceStatus: 'COMPLETED',
    currency: 'VND',
    sourceOrderTotal: '150000',
    placedAt: '2026-12-01T10:00:00.000Z',
    paidAt: '2026-12-01T10:05:00.000Z',
    updatedAt,
    items: [{ itemId: 'item-1', modelId: 'model-1', quantity: 1 }],
    ...overrides,
  };
}

function makeRefund(id, orderId, updatedAt = '2026-12-01T12:00:00.000Z', overrides = {}) {
  return {
    tenantId: BASE_SCOPE.tenantId,
    connectionId: BASE_SCOPE.connectionId,
    sourceName: 'shopee',
    storeId: BASE_SCOPE.partitionKey,
    externalRefundId: id,
    externalOrderId: orderId,
    sourceStatus: 'ACCEPTED',
    currency: 'VND',
    requestedRefundAmount: '25000',
    updatedAt,
    ...overrides,
  };
}

// Simulates the SQL contract of finish_provider_sync / claim_provider_job / finish_sync_job.
function createFakeDb(options = {}) {
  const checkpoint = {
    cursor: options.initialCursor ?? null,
    watermark: options.initialWatermark ?? null,
  };
  const asset = makeAsset(options.asset);
  const finishCalls = [];
  const failedCalls = [];
  let jobCounter = 0;

  return {
    checkpoint,
    finishCalls,
    failedCalls,
    async query(sql, params) {
      if (sql.includes('enqueue_sync_job')) {
        jobCounter += 1;
        return { rows: [{ job_id: 'job-' + jobCounter }] };
      }
      if (sql.includes('replay_sync_job')) {
        return { rows: [] };
      }
      if (sql.includes('claim_provider_job')) {
        return {
          rows: [{
            job_id: params[0],
            attempt: 1,
            window_start: DAY,
            window_end: DAY,
            cursor: checkpoint.cursor,
            watermark: checkpoint.watermark,
          }],
        };
      }
      if (sql.includes('provider_job_asset')) {
        return { rows: [asset] };
      }
      if (sql.includes('finish_provider_sync')) {
        const [jobId, attempt, dailyJson, recordsJson, nextCursor, nextWatermark] = params;
        // Enforce the SQL contract from 20261203000600_provider_persistence.sql:
        // expected_watermark is NULL when p_cursor IS NOT NULL, and non-null otherwise.
        if (nextCursor !== null && nextWatermark !== null) {
          const err = new Error('Provider watermark does not match the job window');
          err.code = '22023';
          throw err;
        }
        if (nextCursor === null && !(nextWatermark instanceof Date)) {
          const err = new Error('Provider watermark does not match the job window');
          err.code = '22023';
          throw err;
        }
        if (nextCursor !== null && nextCursor.length > 16384) {
          const err = new Error('Provider batch exceeds scope or size limits');
          err.code = '22023';
          throw err;
        }
        const daily = JSON.parse(dailyJson);
        const records = JSON.parse(recordsJson);
        checkpoint.cursor = nextCursor;
        if (nextWatermark !== null) {
          checkpoint.watermark = nextWatermark;
        }
        finishCalls.push({ jobId, attempt, daily, records, cursor: nextCursor, watermark: nextWatermark });
        return { rows: [{ changed: daily.length + records.length }] };
      }
      if (sql.includes('finish_sync_job')) {
        failedCalls.push({ jobId: params[0], attempt: params[1], status: params[2], category: params[3] });
        return { rows: [] };
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
  };
}

test('commerce sync persists continuation cursor with null watermark when 5-page budget is reached, then resumes to completion', async () => {
  const db = createFakeDb();
  const seenCursors = [];
  const totalPages = 7;

  const reader = {
    async readOrders(window, cursor) {
      assert.deepEqual(window, { from: START, through: THROUGH });
      seenCursors.push(cursor);
      const pageNum = cursor ? Number(cursor.marker.replace('page-', '')) : 1;
      const hasMore = pageNum < totalPages;
      return {
        records: [makeOrder('ord-' + pageNum)],
        nextCursor: hasMore
          ? { resource: 'orders', from: START, through: THROUGH, marker: 'page-' + (pageNum + 1) }
          : null,
      };
    },
  };

  // Run 1: reads pages 1..5, hits budget, persists cursor for page-6 and null watermark.
  const first = await runProviderJob(
    db,
    BASE_SCOPE,
    { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'orders-run-1' },
    async () => reader,
  );
  assert.equal(first.status, 'succeeded');
  assert.equal(first.changed, 5);
  assert.equal(first.hasMore, true);
  assert.equal(
    first.cursor,
    JSON.stringify({ resource: 'orders', from: START, through: THROUGH, marker: 'page-6' }),
  );
  assert.equal(db.failedCalls.length, 0);
  assert.equal(db.finishCalls.length, 1);
  assert.equal(db.finishCalls[0].watermark, null);
  assert.equal(db.finishCalls[0].cursor, first.cursor);
  assert.deepEqual(
    db.finishCalls[0].records.map(r => r.external_id),
    ['ord-1', 'ord-2', 'ord-3', 'ord-4', 'ord-5'],
  );
  assert.equal(db.checkpoint.watermark, null);
  assert.equal(db.checkpoint.cursor, first.cursor);

  // Run 2: claims persisted cursor (page-6), reads pages 6..7, clears cursor and advances watermark.
  const second = await runProviderJob(
    db,
    BASE_SCOPE,
    { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'orders-run-2' },
    async () => reader,
  );
  assert.equal(second.status, 'succeeded');
  assert.equal(second.changed, 2);
  assert.equal(second.hasMore, false);
  assert.equal(second.cursor, null);
  assert.equal(db.finishCalls.length, 2);
  assert.equal(db.finishCalls[1].cursor, null);
  assert.equal(db.finishCalls[1].watermark.toISOString(), new Date(THROUGH * 1000).toISOString());
  assert.deepEqual(
    db.finishCalls[1].records.map(r => r.external_id),
    ['ord-6', 'ord-7'],
  );
  assert.equal(db.checkpoint.cursor, null);
  assert.equal(db.checkpoint.watermark.toISOString(), new Date(THROUGH * 1000).toISOString());
  assert.deepEqual(
    seenCursors.map(c => (c ? c.marker : null)),
    [null, 'page-2', 'page-3', 'page-4', 'page-5', 'page-6', 'page-7'],
  );
});

test('commerce refund resume supports numeric page markers and preserves prior watermark until window completes', async () => {
  const priorWatermark = new Date((START - 10) * 1000);
  const initialCursor = JSON.stringify({ resource: 'refunds', from: START, through: THROUGH, marker: 6 });
  const db = createFakeDb({
    initialCursor,
    initialWatermark: priorWatermark,
    asset: { resource: 'provider.refunds' },
  });
  const scope = { ...BASE_SCOPE, resource: 'provider.refunds' };
  const observedMarkers = [];

  const reader = {
    async readRefunds(window, cursor) {
      assert.deepEqual(window, { from: START, through: THROUGH });
      observedMarkers.push(cursor.marker);
      const next = cursor.marker + 1;
      return {
        records: [makeRefund('ret-' + cursor.marker, 'ord-' + cursor.marker)],
        nextCursor: next <= 7 ? { resource: 'refunds', from: START, through: THROUGH, marker: next } : null,
      };
    },
  };

  const result = await runProviderJob(
    db,
    scope,
    { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'refunds-resume-1' },
    async () => reader,
  );
  assert.equal(result.status, 'succeeded');
  assert.equal(result.hasMore, false);
  assert.equal(result.cursor, null);
  assert.deepEqual(observedMarkers, [6, 7]);
  assert.equal(db.finishCalls[0].cursor, null);
  assert.equal(db.finishCalls[0].watermark.toISOString(), new Date(THROUGH * 1000).toISOString());
});

test('rejects claimed cursor with mismatched resource, window, malformed JSON or invalid marker as schema failure', async () => {
  const cases = [
    {
      name: 'mismatched resource',
      cursor: JSON.stringify({ resource: 'refunds', from: START, through: THROUGH, marker: 'p2' }),
    },
    {
      name: 'mismatched window from',
      cursor: JSON.stringify({ resource: 'orders', from: START + 1, through: THROUGH, marker: 'p2' }),
    },
    {
      name: 'mismatched window through',
      cursor: JSON.stringify({ resource: 'orders', from: START, through: THROUGH - 1, marker: 'p2' }),
    },
    {
      name: 'malformed JSON',
      cursor: '{not-valid-json',
    },
    {
      name: 'empty marker',
      cursor: JSON.stringify({ resource: 'orders', from: START, through: THROUGH, marker: '' }),
    },
    {
      name: 'non-positive numeric marker',
      cursor: JSON.stringify({ resource: 'orders', from: START, through: THROUGH, marker: 0 }),
    },
  ];

  for (const tc of cases) {
    const db = createFakeDb({ initialCursor: tc.cursor });
    let readCalled = false;
    await assert.rejects(
      runProviderJob(
        db,
        BASE_SCOPE,
        { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'bad-cursor-' + tc.name },
        async () => ({
          async readOrders() {
            readCalled = true;
            return { records: [], nextCursor: null };
          },
        }),
      ),
      { category: 'schema', message: 'Provider job failed (schema)' },
      tc.name,
    );
    assert.equal(readCalled, false, tc.name + ' should fail before calling reader');
    assert.equal(db.finishCalls.length, 0, tc.name + ' should not call finish_provider_sync');
    assert.equal(db.failedCalls.length, 1, tc.name + ' should record failed job');
    assert.equal(db.failedCalls[0].category, 'schema', tc.name);
  }
});

test('rejects repeated or mismatched nextCursor returned by provider reader as schema failure', async () => {
  // Provider returns the same cursor as the claimed initial cursor.
  const claimedCursor = JSON.stringify({ resource: 'orders', from: START, through: THROUGH, marker: 'page-2' });
  const dbRepeat = createFakeDb({ initialCursor: claimedCursor });
  await assert.rejects(
    runProviderJob(
      dbRepeat,
      BASE_SCOPE,
      { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'repeat-claimed-cursor' },
      async () => ({
        async readOrders() {
          return {
            records: [makeOrder('ord-2')],
            nextCursor: { resource: 'orders', from: START, through: THROUGH, marker: 'page-2' },
          };
        },
      }),
    ),
    { category: 'schema' },
  );
  assert.equal(dbRepeat.failedCalls[0].category, 'schema');

  // Provider returns a nextCursor belonging to a different resource/window.
  const dbWrongWindow = createFakeDb();
  await assert.rejects(
    runProviderJob(
      dbWrongWindow,
      BASE_SCOPE,
      { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'wrong-next-cursor' },
      async () => ({
        async readOrders() {
          return {
            records: [makeOrder('ord-1')],
            nextCursor: { resource: 'refunds', from: START, through: THROUGH, marker: 'page-2' },
          };
        },
      }),
    ),
    { category: 'schema' },
  );
  assert.equal(dbWrongWindow.failedCalls[0].category, 'schema');
});

test('worker classifies connector permission and rate_limit errors without leaking raw provider messages', async () => {
  const dbAuth = createFakeDb();
  await assert.rejects(
    runProviderJob(
      dbAuth,
      BASE_SCOPE,
      { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'auth-fail' },
      async () => ({
        async readOrders() {
          const err = new Error('Shopee read failed');
          err.code = '42501';
          throw err;
        },
      }),
    ),
    { category: 'permission', message: 'Provider job failed (permission)' },
  );
  assert.equal(dbAuth.failedCalls[0].category, 'permission');

  const dbRate = createFakeDb();
  await assert.rejects(
    runProviderJob(
      dbRate,
      BASE_SCOPE,
      { windowStart: DAY, windowEnd: DAY, idempotencyKey: 'rate-fail' },
      async () => ({
        async readOrders() {
          const err = new Error('TikTok Shop read failed');
          err.category = 'rate_limit';
          throw err;
        },
      }),
    ),
    { category: 'rate_limit', message: 'Provider job failed (rate_limit)' },
  );
  assert.equal(dbRate.failedCalls[0].category, 'rate_limit');
});
