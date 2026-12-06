import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';

const sessionPrincipal = vi.fn();

vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal }));

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG_ID = '99999999-9999-4999-8999-999999999999';
const OA_SECRET_ENV = 'MARCOM_TEST_ZALO_OA_SECRET';
const OA_SECRET_VALUE = 'super-secret-zalo-oa-token-never-echo';

const ORIGINAL_ENV = {
  MARCOM_ZALO_PROFILES: process.env.MARCOM_ZALO_PROFILES,
  [OA_SECRET_ENV]: process.env[OA_SECRET_ENV],
};

let activeClose: (() => Promise<void>) | null = null;

async function startFixtureServer(expectedToken: string): Promise<{ url: string; close: () => Promise<void> }> {
  const server: Server = createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${expectedToken}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'zalo-oa-loopback', oa_name: 'MarCom Internal OA Fixture' }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to start fixture server');
  }
  return {
    url: `http://127.0.0.1:${address.port}/oa/health`,
    close: () => new Promise<void>((resolve, reject) => server.close(err => (err ? reject(err) : resolve()))),
  };
}

function getRequest(query = '') {
  return new Request(`http://localhost:3100/api/marcom/zalo${query}`, {
    method: 'GET',
    headers: { host: 'localhost:3100' },
  });
}

function postRequest(body: unknown, origin = 'http://localhost:3100') {
  return new Request('http://localhost:3100/api/marcom/zalo', {
    method: 'POST',
    headers: {
      origin,
      host: 'localhost:3100',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('/api/marcom/zalo route boundaries', () => {
  beforeEach(() => {
    delete process.env.MARCOM_ZALO_PROFILES;
    delete process.env[OA_SECRET_ENV];
    sessionPrincipal.mockResolvedValue({
      organizationId: ORG_ID,
      userId: '22222222-2222-4222-8222-222222222222',
      role: 'admin',
      scopes: ['tools:read', 'connections:manage'],
    });
  });

  afterEach(async () => {
    sessionPrincipal.mockReset();
    if (activeClose) {
      await activeClose();
      activeClose = null;
    }
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('returns truthful tenant-scoped catalog on GET and blocks viewer role and forbidden query params', async () => {
    const { GET } = await import('@/app/api/marcom/zalo/route');

    const okRes = await GET(getRequest(`?organization_id=${ORG_ID}`));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('cache-control')).toBe('no-store');
    const payload = await okRes.json();
    expect(payload.organizationId).toBe(ORG_ID);
    expect(payload.policy.personalAccountAuthAllowed).toBe(false);
    expect(payload.methods.map((item: { method: { id: string } }) => item.method.id)).toEqual([
      'zalo_oa',
      'zalo_bot',
      'zalocrm_service',
      'zalo_personal_unofficial',
    ]);

    const badQuery = await GET(getRequest('?cookie=stolen'));
    expect(badQuery.status).toBe(400);

    const invalidOrg = await GET(getRequest('?organization_id=not-a-uuid'));
    expect(invalidOrg.status).toBe(400);

    sessionPrincipal.mockResolvedValueOnce({
      organizationId: ORG_ID,
      userId: '33333333-3333-4333-8333-333333333333',
      role: 'viewer',
      scopes: ['tools:read'],
    });
    const viewerDenied = await GET(getRequest());
    expect(viewerDenied.status).toBe(403);
  });

  it('rejects cross-origin POST, oversized body, forbidden personal auth fields, and unsupported_policy method', async () => {
    const { POST } = await import('@/app/api/marcom/zalo/route');

    const crossOrigin = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      operation: 'readiness',
    }, 'https://evil.example'));
    expect(crossOrigin.status).toBe(403);

    for (const forbiddenPayload of [
      { organizationId: ORG_ID, method: 'zalo_oa', operation: 'readiness', cookie: 'abc' },
      { organizationId: ORG_ID, method: 'zalo_oa', operation: 'readiness', qr: 'qr-data' },
      { organizationId: ORG_ID, method: 'zalo_oa', operation: 'readiness', imei: 'imei-123' },
      { organizationId: ORG_ID, method: 'zalo_oa', operation: 'readiness', session: 'sess-1' },
    ]) {
      const rejected = await POST(postRequest(forbiddenPayload));
      expect(rejected.status).toBe(400);
      const data = await rejected.json();
      expect(data.code).toBe('FORBIDDEN_AUTH_FIELD');
    }

    const personalBlocked = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalo_personal_unofficial',
      operation: 'test_connection',
    }));
    expect(personalBlocked.status).toBe(403);
    const personalJson = await personalBlocked.json();
    expect(personalJson.code).toBe('UNSUPPORTED_POLICY');

    const unknownField = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      operation: 'readiness',
      unexpectedField: true,
    }));
    expect(unknownField.status).toBe(400);
  });

  it('enforces member vs admin role boundary, tenant isolation, and secret redaction on loopback fixture probes', async () => {
    const fixture = await startFixtureServer(OA_SECRET_VALUE);
    activeClose = fixture.close;

    process.env[OA_SECRET_ENV] = OA_SECRET_VALUE;
    process.env.MARCOM_ZALO_PROFILES = JSON.stringify([
      {
        id: 'oa-fixture-1',
        organizationId: ORG_ID,
        method: 'zalo_oa',
        label: 'Org OA Loopback',
        provenance: 'fixture',
        endpointUrl: fixture.url,
        credentialEnvVars: [OA_SECRET_ENV],
      },
    ]);

    const { POST } = await import('@/app/api/marcom/zalo/route');

    // Member can query readiness but cannot execute test_connection.
    sessionPrincipal.mockResolvedValueOnce({
      organizationId: ORG_ID,
      userId: '44444444-4444-4444-8444-444444444444',
      role: 'member',
      scopes: ['tools:read'],
    });
    const memberReadiness = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      operation: 'readiness',
    }));
    expect(memberReadiness.status).toBe(200);

    sessionPrincipal.mockResolvedValueOnce({
      organizationId: ORG_ID,
      userId: '44444444-4444-4444-8444-444444444444',
      role: 'member',
      scopes: ['tools:read'],
    });
    const memberTestDenied = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      operation: 'test_connection',
      profileId: 'oa-fixture-1',
    }));
    expect(memberTestDenied.status).toBe(403);

    // Cross-tenant principal cannot probe ORG_ID's profile even if body names ORG_ID.
    sessionPrincipal.mockResolvedValueOnce({
      organizationId: OTHER_ORG_ID,
      userId: '55555555-5555-4555-8555-555555555555',
      role: 'admin',
      scopes: ['tools:read', 'connections:manage'],
    });
    const crossTenant = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      operation: 'test_connection',
      profileId: 'oa-fixture-1',
    }));
    expect(crossTenant.status).toBe(503);

    // Authorized admin succeeds against loopback fixture and never receives secret value.
    const adminProbe = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      operation: 'test_connection',
      profileId: 'oa-fixture-1',
    }));
    expect(adminProbe.status).toBe(200);
    expect(adminProbe.headers.get('cache-control')).toBe('no-store');
    const rawText = await adminProbe.text();
    expect(rawText).not.toContain(OA_SECRET_VALUE);
    expect(JSON.parse(rawText)).toMatchObject({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      profileId: 'oa-fixture-1',
      readiness: 'ready_fixture',
      provenance: 'fixture',
      reachable: true,
      httpStatus: 200,
      serviceName: 'zalo-oa-loopback',
      accountLabel: 'MarCom Internal OA Fixture',
    });

    // ZaloCRM external service remains blocked_compliance.
    const crmBlocked = await POST(postRequest({
      organizationId: ORG_ID,
      method: 'zalocrm_service',
      operation: 'test_connection',
    }));
    expect(crmBlocked.status).toBe(403);
    expect((await crmBlocked.json()).code).toBe('BLOCKED_COMPLIANCE');
  });
});
