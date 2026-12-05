'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEvent, dedupeEvents, attributeRevenue } = require('./contract');
const { runAttribution } = require('./runner');

const context = { tenantId: 'tenant-a', connectionId: 'crm-1' };

test('normalizes source-scoped events and rejects timestamps without timezone', () => {
  const event = normalizeEvent({ ...context, schemaVersion: '1.0.0', eventId: 'touch-1', eventType: 'touchpoint',
    occurredAt: '2026-12-04T08:00:00+07:00', referenceId: 'utm-1', source: 'crm', orderReference: 'order-1' }, context);
  assert.equal(event.occurredAt, '2026-12-04T01:00:00.000Z');
  assert.throws(() => normalizeEvent({ ...event, occurredAt: '2026-12-04T08:00:00' }, context), /timezone/);
  assert.throws(() => normalizeEvent({ ...event, tenantId: 'tenant-b' }, context), /scope/);
});

test('deduplicates identical replay and rejects conflicting event payloads', () => {
  const event = normalizeEvent({ ...context, schemaVersion: '1.0.0', eventId: 'lead-1', eventType: 'lead',
    occurredAt: '2026-12-04T01:00:00Z', referenceId: 'lead-native-1' }, context);
  assert.equal(dedupeEvents([event, event]).length, 1);
  assert.throws(() => dedupeEvents([event, { ...event, referenceId: 'different' }]), /Conflicting/);
});

test('allocates exact order references once and preserves unmatched revenue', () => {
  const result = attributeRevenue({
    orders: [
      { canonicalOrderId: 'canonical-1', sourceOrderReference: 'order-1', eligibleNetRevenue: 100 },
      { canonicalOrderId: 'canonical-1', sourceOrderReference: 'mirror-order-1', eligibleNetRevenue: 100 },
      { canonicalOrderId: 'canonical-2', sourceOrderReference: 'order-2', eligibleNetRevenue: 50 },
    ],
    touchpoints: [{ eventId: 'touch-1', orderReference: 'order-1', occurredAt: '2026-12-04T01:00:00Z' }],
  });
  assert.equal(result.allocatedRevenue, 100);
  assert.equal(result.unattributedRevenue, 50);
  assert.equal(result.results.length, 2);
  assert.equal(result.results[1].evidence, 'unmatched');
});

test('runs attribution through the existing leased job and persists balanced results', async () => {
  const calls = [];
  const db = { async query(sql) {
    calls.push(sql);
    if (sql === 'begin' || sql === 'commit' || sql === 'rollback') return { rows: [] };
    if (sql.includes('enqueue_sync_job')) return { rows: [{ enqueue_sync_job: 'job-1' }] };
    if (sql.includes('claim_scoped_job')) return { rows: [{ job_id: 'job-1', attempt: 1 }] };
    if (sql.includes('attribution_inputs_worker')) return { rows: [{ attribution_inputs_worker: {
      orders: [{ canonicalOrderId: 'order-1', sourceOrderReference: 'order-1', eligibleNetRevenue: '100', currency: 'VND' },
        { canonicalOrderId: 'order-2', sourceOrderReference: 'order-2', eligibleNetRevenue: '50', currency: 'VND' }],
      touchpoints: [{ eventId: 'touch-1', orderReference: 'order-1', occurredAt: '2026-12-01T01:00:00Z' }],
    } }] };
    if (sql.includes('persist_attribution_results_worker')) return { rows: [{ persist_attribution_results_worker: 2 }] };
    if (sql.includes('finish_sync_job')) return { rows: [] };
    throw new Error('Unexpected SQL');
  } };
  const result = await runAttribution(db, { tenantId: 'tenant-a', connectionId: 'crm-1', runId: 'run-1' });
  assert.equal(result.changed, 2);
  assert.equal(result.allocatedRevenue, 100);
  assert.equal(result.unattributedRevenue, 50);
  assert.equal(calls.filter(sql => sql === 'begin').length, 1);
  assert.ok(calls.includes('commit'));
});

test('rolls back attribution execution when durable persistence fails', async () => {
  const calls = [];
  const db = { async query(sql) {
    calls.push(sql);
    if (sql === 'begin') return { rows: [] };
    if (sql === 'rollback') return { rows: [] };
    if (sql.includes('enqueue_sync_job')) return { rows: [{ enqueue_sync_job: 'job-1' }] };
    if (sql.includes('claim_scoped_job')) return { rows: [{ job_id: 'job-1', attempt: 1 }] };
    if (sql.includes('attribution_inputs_worker')) return { rows: [{ attribution_inputs_worker: { orders: [], touchpoints: [] } }] };
    if (sql.includes('persist_attribution_results_worker')) throw new Error('sink failure');
    throw new Error('Unexpected SQL');
  } };
  await assert.rejects(runAttribution(db, { tenantId: 'tenant-a', connectionId: 'crm-1', runId: 'run-2' }), /sink failure/);
  assert.ok(calls.includes('rollback'));
});
