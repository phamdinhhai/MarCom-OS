const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:http');
const path = require('node:path');
const test = require('node:test');
const {
  createKiotVietConnection,
  createKiotVietReader,
  evaluateKiotVietReadiness,
} = require('../commerce/kiotviet');

const DAY = '2026-12-01';
const WINDOW = { from: 1796083200, through: 1796169599 };
const BASE_SCOPE = {
  tenantId: 'tenant-a',
  connectionId: 'connection-kv-1',
  currency: 'VND',
  sourceTimezone: 'Asia/Ho_Chi_Minh',
};

function createFixtureKiotVietServer(state) {
  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');
    state.requests.push({
      method: request.method,
      path: url.pathname,
      search: url.search,
      authorization: request.headers.authorization ?? null,
      retailer: request.headers.retailer ?? null,
      body,
    });

    response.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/connect/token') {
      if (state.rejectToken) {
        response.statusCode = 401;
        response.end(JSON.stringify({ error: 'invalid_client', error_description: 'Client credentials rejected' }));
        return;
      }
      state.tokenCalls++;
      response.end(JSON.stringify({ access_token: 'synthetic-token-' + state.tokenCalls, expires_in: 3600 }));
      return;
    }

    if (state.rejectApiStatus) {
      response.statusCode = state.rejectApiStatus;
      response.end(JSON.stringify({ responseStatus: { message: 'Upstream rejected request' } }));
      return;
    }

    if (request.headers.authorization !== 'Bearer synthetic-token-' + state.tokenCalls ||
        request.headers.retailer !== 'fixture-retailer') {
      response.statusCode = 401;
      response.end(JSON.stringify({ responseStatus: { message: 'Missing or invalid KiotViet auth headers' } }));
      return;
    }

    if (url.pathname === '/branches') {
      const currentItem = Number(url.searchParams.get('currentItem') ?? '0');
      const allBranches = [
        { id: 77, branchName: 'Main Hanoi Branch', branchCode: 'HN-01', isActive: true, isMain: true, retailerId: 5001 },
        { id: 78, branchName: 'HCMC Branch', branchCode: 'HCM-02', isActive: true, isMain: false, retailerId: 5001 },
        { id: 79, branchName: 'Archived Branch', branchCode: 'OLD-03', isActive: false, isMain: false, retailerId: 5001 },
      ];
      const slice = currentItem === 0 ? allBranches.slice(0, 2) : allBranches.slice(2);
      response.end(JSON.stringify({ total: allBranches.length, data: slice }));
      return;
    }

    if (url.pathname === '/products') {
      response.end(JSON.stringify({
        total: 3,
        data: [
          { id: 8, code: 'SKU-8', name: 'Fixture Coffee', isActive: true, inventories: [{ branchId: 77, onHand: 14 }] },
          { id: 9, code: 'SKU-9', name: 'Fixture Tea', isActive: true, inventories: [{ branchId: 78, onHand: 5 }] },
          { id: 10, code: 'SKU-10', name: 'Fixture Cup', isActive: true },
        ],
      }));
      return;
    }

    if (url.pathname === '/invoices') {
      response.end(JSON.stringify({
        total: 1,
        data: [{
          id: 731, branchId: 77, status: 3, statusValue: 'Completed',
          createdDate: DAY + ' 10:00:00', modifiedDate: DAY + ' 12:00:00', purchaseDate: DAY + ' 10:30:00',
          total: 268000, totalPayment: 268000,
          invoiceDetails: [{ productId: 8, productCode: 'SKU-8', quantity: 2 }],
        }],
      }));
      return;
    }

    if (url.pathname === '/invoices/731') {
      response.end(JSON.stringify({
        id: 731, branchId: 77, status: 3, statusValue: 'Completed',
        createdDate: DAY + ' 10:00:00', modifiedDate: DAY + ' 12:00:00', purchaseDate: DAY + ' 10:30:00',
        total: 268000, totalPayment: 268000,
        invoiceDetails: [{ productId: 8, productCode: 'SKU-8', quantity: 2 }],
      }));
      return;
    }

    if (url.pathname === '/invoices/888') {
      response.end(JSON.stringify({
        id: 888, branchId: 78, status: 3, statusValue: 'Completed',
        createdDate: DAY + ' 10:00:00', modifiedDate: DAY + ' 12:00:00',
        total: 120000, totalPayment: 120000,
      }));
      return;
    }

    if (url.pathname === '/invoices/999') {
      response.statusCode = 404;
      response.end(JSON.stringify({ responseStatus: { message: 'Invoice not found' } }));
      return;
    }

    if (url.pathname === '/returns') {
      response.end(JSON.stringify({
        total: 2,
        data: [
          { id: 732, invoiceId: 731, branchId: 77, status: 1, statusValue: 'Completed',
            createdDate: DAY + ' 13:00:00', modifiedDate: DAY + ' 13:15:00', returnTotal: 18000 },
          { id: 733, invoiceId: 888, branchId: 78, status: 1, statusValue: 'Completed',
            createdDate: DAY + ' 13:00:00', modifiedDate: DAY + ' 13:15:00', returnTotal: 25000 },
        ],
      }));
      return;
    }

    response.statusCode = 404;
    response.end(JSON.stringify({ responseStatus: { message: 'Unknown fixture route' } }));
  });
}

test('KiotViet readiness evaluates configuration, pending, branch selection, expiry and revocation without leaking secrets', () => {
  const now = Date.parse('2026-12-06T00:00:00.000Z');
  const creds = { clientId: 'fixture-client', clientSecret: 'fixture-secret-value', retailerName: 'fixture-retailer' };

  const missingCreds = evaluateKiotVietReadiness(BASE_SCOPE, { retailerName: 'fixture-retailer' }, { now: () => now });
  assert.equal(missingCreds.ready, false);
  assert.equal(missingCreds.state, 'configuration_required');
  assert.deepEqual(missingCreds.missing, ['credentials.clientId', 'credentials.clientSecret']);
  assert.ok(!JSON.stringify(missingCreds).includes('fixture-secret-value'));

  const pending = evaluateKiotVietReadiness({ ...BASE_SCOPE, status: 'pending', storeId: '77' }, creds, { now: () => now });
  assert.equal(pending.ready, false);
  assert.equal(pending.state, 'pending_activation');

  const needsBranch = evaluateKiotVietReadiness({ ...BASE_SCOPE, status: 'active' }, creds, { now: () => now });
  assert.equal(needsBranch.ready, false);
  assert.equal(needsBranch.state, 'branch_selection_required');

  const expired = evaluateKiotVietReadiness(
    { ...BASE_SCOPE, status: 'active', storeId: '77', expiresAt: '2026-12-05T23:59:59.000Z' },
    creds,
    { now: () => now },
  );
  assert.equal(expired.ready, false);
  assert.equal(expired.state, 'expired');

  const revoked = evaluateKiotVietReadiness(
    { ...BASE_SCOPE, status: 'revoked', storeId: '77', revokedAt: '2026-12-05T12:00:00.000Z' },
    creds,
    { now: () => now },
  );
  assert.equal(revoked.ready, false);
  assert.equal(revoked.state, 'revoked');

  const ready = evaluateKiotVietReadiness(
    { ...BASE_SCOPE, status: 'active', storeId: '77', expiresAt: '2026-12-07T00:00:00.000Z' },
    creds,
    { now: () => now },
  );
  assert.equal(ready.ready, true);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.selectedBranchId, '77');
  assert.equal(ready.retailerName, 'fixture-retailer');
  assert.ok(!JSON.stringify(ready).includes('fixture-secret-value'));
});

test('KiotViet connection lifecycle covers discovery, branch selection, test connection, direct reads and revocation over published SDK', async t => {
  const state = { requests: [], tokenCalls: 0, rejectToken: false, rejectApiStatus: null };
  const server = createFixtureKiotVietServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  let currentMs = Date.parse('2026-12-06T00:00:00.000Z');
  const connection = createKiotVietConnection(
    { ...BASE_SCOPE, status: 'active', expiresAt: '2026-12-07T00:00:00.000Z' },
    { clientId: 'fixture-client', clientSecret: 'fixture-secret', retailerName: 'fixture-retailer' },
    { baseUrl, tokenUrl: baseUrl + '/connect/token', timeout: 2000, now: () => currentMs },
  );

  assert.equal(connection.readiness().state, 'branch_selection_required');
  await assert.rejects(connection.testConnection(), /Select a KiotViet branch/);

  const discovered = await connection.discoverBranches();
  assert.equal(discovered.provider, 'kiotviet');
  assert.deepEqual(discovered.branches.map(b => [b.id, b.status, b.isMain]), [
    ['77', 'ACTIVE', true],
    ['78', 'ACTIVE', false],
    ['79', 'INACTIVE', false],
  ]);

  await assert.rejects(connection.selectBranch('79'), /inactive/);
  await assert.rejects(connection.selectBranch('999'), /not authorized/);

  const selected = await connection.selectBranch(77);
  assert.equal(selected.branch.id, '77');
  assert.equal(selected.branch.code, 'HN-01');
  assert.equal(connection.readiness().ready, true);

  const tested = await connection.testConnection();
  assert.equal(tested.health, 'Reachable');
  assert.equal(tested.branch.id, '77');
  assert.equal(tested.checkedAt, '2026-12-06T00:00:00.000Z');
  assert.equal(connection.readiness().lastVerifiedAt, '2026-12-06T00:00:00.000Z');

  const reader = await connection.openReader();
  assert.deepEqual(Object.keys(reader), ['listBranches', 'readShop', 'listProducts', 'readOrder', 'readOrders', 'readRefunds']);
  assert.equal((await reader.readShop()).name, 'Main Hanoi Branch');
  const products = await reader.listProducts();
  assert.deepEqual(products, {
    rows: [
      { id: '8', code: 'SKU-8', name: 'Fixture Coffee', status: 'ACTIVE', branchId: '77', onHand: 14 },
      { id: '10', code: 'SKU-10', name: 'Fixture Cup', status: 'ACTIVE' },
    ],
    more: false,
  });
  const invoice = await reader.readOrder('731');
  assert.equal(invoice.externalOrderId, '731');
  assert.equal(invoice.sourceOrderTotal, '268000');
  assert.equal(invoice.eligibleForRevenue, false);
  assert.equal(await reader.readOrder('999'), null);
  await assert.rejects(reader.readOrder('888'), /outside authorized branch/);

  const orders = await reader.readOrders(WINDOW);
  assert.equal(orders.records.length, 1);
  assert.equal(orders.records[0].externalOrderId, '731');
  const refunds = await reader.readRefunds(WINDOW);
  assert.equal(refunds.records.length, 1);
  assert.equal(refunds.records[0].externalRefundId, '732');

  // Token was fetched once and reused across lifecycle & direct read calls.
  assert.equal(state.tokenCalls, 1);

  // Revocation blocks both the connection and any previously opened reader without extra network calls.
  const requestsBeforeRevoke = state.requests.length;
  const revoked = connection.revoke('2026-12-06T01:00:00.000Z');
  assert.equal(revoked.state, 'revoked');
  assert.equal(revoked.ready, false);
  await assert.rejects(connection.discoverBranches(), { code: '42501' });
  await assert.rejects(connection.testConnection(), { code: '42501' });
  await assert.rejects(reader.readShop(), { code: '42501' });
  await assert.rejects(reader.readOrders(WINDOW), { code: '42501' });
  assert.equal(state.requests.length, requestsBeforeRevoke);
});

test('KiotViet enforces expiry, auth failure and rate-limit error categories and rejects non-HTTPS non-loopback endpoints', async t => {
  const state = { requests: [], tokenCalls: 0, rejectToken: false, rejectApiStatus: null };
  const server = createFixtureKiotVietServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  await assert.rejects(
    createKiotVietReader(
      { ...BASE_SCOPE, storeId: '77' },
      { storeId: '77', clientId: 'a', clientSecret: 'b', retailerName: 'fixture-retailer' },
      { baseUrl: 'http://example.com/api' },
    ),
    /HTTPS or loopback/,
  );

  let currentMs = Date.parse('2026-12-06T00:00:00.000Z');
  const expiring = createKiotVietConnection(
    { ...BASE_SCOPE, storeId: '77', status: 'active', expiresAt: '2026-12-06T00:05:00.000Z' },
    { clientId: 'fixture-client', clientSecret: 'fixture-secret', retailerName: 'fixture-retailer' },
    { baseUrl, tokenUrl: baseUrl + '/connect/token', timeout: 2000, now: () => currentMs },
  );
  const reader = await expiring.openReader();
  assert.equal((await reader.readShop()).id, '77');

  currentMs = Date.parse('2026-12-06T00:05:00.000Z');
  assert.equal(expiring.readiness().state, 'expired');
  await assert.rejects(expiring.testConnection(), { code: '42501' });
  await assert.rejects(reader.listProducts(), { code: '42501' });

  // Upstream 401 token rejection maps to permission failure (42501).
  state.rejectToken = true;
  const authDenied = createKiotVietConnection(
    { ...BASE_SCOPE, storeId: '77', status: 'active' },
    { clientId: 'bad-client', clientSecret: 'bad-secret', retailerName: 'fixture-retailer' },
    { baseUrl, tokenUrl: baseUrl + '/connect/token', timeout: 2000 },
  );
  await assert.rejects(authDenied.testConnection(), { code: '42501' });

  // Upstream 429 maps to rate_limit category.
  state.rejectToken = false;
  state.rejectApiStatus = 429;
  const rateLimited = createKiotVietConnection(
    { ...BASE_SCOPE, storeId: '77', status: 'active' },
    { clientId: 'fixture-client', clientSecret: 'fixture-secret', retailerName: 'fixture-retailer' },
    { baseUrl, tokenUrl: baseUrl + '/connect/token', timeout: 2000 },
  );
  await assert.rejects(rateLimited.testConnection(), { category: 'rate_limit' });
});

test('KiotViet direct-read dispatch via scripts/provider_operation.js supports discover, test, products, order and orders', () => {
  const script = path.resolve(__dirname, '../../../scripts/provider_operation.js');
  const asset = {
    tenant_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    connection_id: '00000000-0000-0000-0000-000000001006',
    provider: 'kiotviet',
    asset_id: '77',
    currency: 'VND',
    source_timezone: 'Asia/Ho_Chi_Minh',
    source_type: 'provider_fixture',
  };

  function runDirect(operation, recordId = '') {
    const result = spawnSync(process.execPath, [script], {
      input: JSON.stringify({ asset, operation, day: DAY, recordId }),
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  }

  const discovered = runDirect('discover');
  assert.equal(discovered.provenance, 'Provider fixture');
  assert.equal(discovered.rows[0].id, '77');
  assert.equal(discovered.rows[0].code, 'KV-77');

  const tested = runDirect('test');
  assert.equal(tested.health, 'Reachable');
  assert.equal(tested.rows[0].id, '77');

  const products = runDirect('products');
  assert.deepEqual(products.rows, [
    { id: '8', code: 'FIXTURE-SKU', name: 'Fixture KiotViet Item', status: 'ACTIVE', branchId: '77', onHand: 12 },
  ]);

  const order = runDirect('order', '731');
  assert.equal(order.rows.length, 1);
  assert.equal(order.rows[0].id, '731');
  assert.equal(order.rows[0].reportedOrderValue, '268000');
  assert.equal(order.rows[0].paidRevenue, null);
  assert.equal(order.rows[0].settledRevenue, null);

  const missingOrder = runDirect('order', '999');
  assert.deepEqual(missingOrder.rows, []);

  const orders = runDirect('orders');
  assert.equal(orders.rows.length, 1);
  assert.equal(orders.rows[0].id, '731');
});
