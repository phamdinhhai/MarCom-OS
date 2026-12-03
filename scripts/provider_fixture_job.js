const { Client } = require('pg');
const { runProviderJob } = require('../packages/worker/provider-jobs');
const { providerFixture, DAY } = require('../tests/fixtures/provider-readers');

async function main() {
  const fixtureDb = process.env.MARCOM_FIXTURE_WORKER_DB;
  if (!fixtureDb || new URL(fixtureDb).hostname !== '127.0.0.1') {
    throw new TypeError('Disposable loopback worker database required');
  }
  const [tenantId, connectionId, resource, partitionKey, idempotencyKey, option] = process.argv.slice(2);
  if (![tenantId, connectionId, resource, partitionKey, idempotencyKey].every(Boolean)) {
    throw new TypeError('Expected a scoped fixture job');
  }
  const db = new Client({ connectionString: fixtureDb, connectionTimeoutMillis: 3000 });
  const cleanup = [];
  try {
    await db.connect();
    const result = await runProviderJob(db, { tenantId, connectionId, resource, partitionKey },
      { windowStart: DAY, windowEnd: DAY, idempotencyKey, replay: option === '--replay' },
      asset => providerFixture(asset, cleanup));
    process.stdout.write(JSON.stringify(result) + '\n');
  } finally {
    await Promise.all(cleanup.map(close => close()));
    await db.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write('Fixture provider job failed (' + (error.category ?? 'unavailable') + ')\n');
    process.exitCode = 1;
  });
}
