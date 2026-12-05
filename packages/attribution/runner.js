'use strict';

const { attributeRevenue } = require('./contract');

async function runAttribution(db, { tenantId, connectionId, modelVersion = 'last-exact-order-reference-v1', runId }) {
  if (!runId) throw new TypeError('runId is required');
  await db.query('begin');
  try {
    const { rows: [enqueue] } = await db.query(
      'select marcom_private.enqueue_sync_job($1,$2,$3,$4,$5)',
      [tenantId, connectionId, 'attribution', 'fixture', runId]);
    const jobId = enqueue.enqueue_sync_job;
    const { rows: [lease] } = await db.query(
      'select * from marcom_private.claim_scoped_job($1,$2,$3,$4,$5,$6)',
      [tenantId, connectionId, 'attribution', 'fixture', 300, jobId]);
    if (!lease) throw new Error('Attribution job was not claimed');
    const { rows: [{ attribution_inputs_worker: inputs }] } = await db.query(
      'select marcom_private.attribution_inputs_worker($1,$2)', [tenantId, connectionId]);
    const result = attributeRevenue({ orders: inputs.orders, touchpoints: inputs.touchpoints, modelVersion });
    const { rows: [{ persist_attribution_results_worker: changed }] } = await db.query(
      'select marcom_private.persist_attribution_results_worker($1,$2,$3,$4,$5,$6)',
      [tenantId, connectionId, modelVersion, runId, 'VND', JSON.stringify(result.results)]);
    await db.query('select marcom_private.finish_sync_job($1,$2,$3)', [jobId, lease.attempt, 'succeeded']);
    await db.query('commit');
    return { jobId, attempt: lease.attempt, changed: Number(changed), ...result };
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}

module.exports = { runAttribution };
