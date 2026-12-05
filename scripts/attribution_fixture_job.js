'use strict';

const { Client } = require('pg');
const { runAttribution } = require('../packages/attribution/runner');

async function main() {
  const db = new Client({ connectionString: process.env.MARCOM_ATTRIBUTION_WORKER_DB, connectionTimeoutMillis: 3000 });
  const [tenantId, connectionId, runId] = process.argv.slice(2);
  if (!tenantId || !connectionId || !runId || !process.env.MARCOM_ATTRIBUTION_WORKER_DB) throw new TypeError('Attribution worker inputs required');
  try {
    await db.connect();
    process.stdout.write(JSON.stringify(await runAttribution(db, { tenantId, connectionId, runId })) + '\n');
  } finally {
    await db.end();
  }
}

main().catch(error => {
  process.stderr.write('Attribution worker failed (' + (error.message || 'unknown') + ')\n');
  process.exitCode = 1;
});
