const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');

const workflow = JSON.parse(readFileSync(join(__dirname, 'provider-read-sync.json'), 'utf8'));

test('the n8n export is inactive and delegates one read job to the scoped worker', () => {
  assert.equal(workflow.active, false);
  assert.equal(workflow.settings.timezone, 'UTC');
  const triggers = workflow.nodes.filter(node => node.type === 'n8n-nodes-base.scheduleTrigger');
  const requests = workflow.nodes.filter(node => node.type === 'n8n-nodes-base.httpRequest');
  assert.equal(triggers.length, 1);
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(workflow.connections[triggers[0].name].main[0][0].node, request.name);
  assert.equal(request.parameters.method, 'POST');
  assert.equal(request.parameters.url, "={{ $env.MARCOM_WORKER_ORIGIN + '/internal/provider-jobs/run' }}");
  assert.equal(request.parameters.options.redirect.redirect.followRedirects, false);
  assert.equal(request.parameters.options.timeout, 120000);
  assert.notEqual(request.retryOnFail, true);
});

test('the worker envelope carries scope and keeps credentials out of the export', () => {
  const { parameters } = workflow.nodes.find(node => node.type === 'n8n-nodes-base.httpRequest');
  assert.equal(parameters.authentication, 'genericCredentialType');
  assert.equal(parameters.genericAuthType, 'httpHeaderAuth');
  assert.equal(parameters.sendHeaders, undefined);
  assert.ok(workflow.nodes.every(node => node.credentials === undefined));
  assert.equal(workflow.pinData, undefined);
  assert.match(parameters.jsonBody, /connectionId/);
  assert.match(parameters.jsonBody, /resource/);
  assert.match(parameters.jsonBody, /partitionKey/);
  assert.match(parameters.jsonBody, /windowStart/);
  assert.match(parameters.jsonBody, /windowEnd/);
  assert.match(parameters.jsonBody, /idempotencyKey/);
  assert.doesNotMatch(parameters.jsonBody, /\b(?:tenantId|authorization|accessToken|password|apiKey)\b/i);
});

test('repeated scheduled calls send the same key and closed UTC date', () => {
  const { jsonBody } = workflow.nodes.find(node => node.type === 'n8n-nodes-base.httpRequest').parameters;
  const defaults = {
    MARCOM_SYNC_CONNECTION_ID: '00000000-0000-4000-8000-000000000001',
    MARCOM_SYNC_RESOURCE: 'orders',
    MARCOM_SYNC_PARTITION_KEY: 'default',
  };
  const utc = {
    toUTC() { return this; },
    minus({ days }) {
      assert.equal(days, 1);
      return { toISODate() { return '2026-12-02'; } };
    },
  };
  const scheduled = (configuration = defaults) => JSON.parse(
    runInNewContext(jsonBody.slice(3, -2), { $env: configuration, $now: utc }, { timeout: 500 }),
  );
  const first = scheduled();
  assert.deepEqual(first, {
    connectionId: defaults.MARCOM_SYNC_CONNECTION_ID,
    resource: 'orders',
    partitionKey: 'default',
    windowStart: '2026-12-02',
    windowEnd: '2026-12-02',
    idempotencyKey: 'n8n:00000000-0000-4000-8000-000000000001:orders:default:2026-12-02',
  });
  assert.equal(scheduled().idempotencyKey, first.idempotencyKey);
  assert.notEqual(scheduled({ ...defaults, MARCOM_SYNC_PARTITION_KEY: 'other' }).idempotencyKey, first.idempotencyKey);
});
