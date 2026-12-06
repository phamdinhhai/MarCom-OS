import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sessionPrincipal = vi.fn();

vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal }));

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KIOTVIET_CONN_ID = '00000000-0000-0000-0000-000000001006';

const ORIGINAL_ENV = {
  MARCOM_ANALYTICS_ORIGIN: process.env.MARCOM_ANALYTICS_ORIGIN,
  MARCOM_REPORTING_TOKEN: process.env.MARCOM_REPORTING_TOKEN,
  MARCOM_REPORTING_TENANT_MAP: process.env.MARCOM_REPORTING_TENANT_MAP,
  MARCOM_DIRECT_READ_TOKEN: process.env.MARCOM_DIRECT_READ_TOKEN,
};

function post(body: unknown, origin = 'http://localhost:3100') {
  return new Request('http://localhost:3100/api/marcom/connections/action', {
    method: 'POST',
    headers: {
      origin,
      host: 'localhost:3100',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/marcom/connections/action', () => {
  beforeEach(() => {
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';
    process.env.MARCOM_REPORTING_TOKEN = 'reporting-secret';
    process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ [ORG_ID]: TENANT_ID });
    process.env.MARCOM_DIRECT_READ_TOKEN = 'marcom-user-jwt';
    sessionPrincipal.mockResolvedValue({
      organizationId: ORG_ID,
      userId: '22222222-2222-4222-8222-222222222222',
      role: 'admin',
      scopes: ['tools:read', 'connections:manage'],
    });
  });

  afterEach(() => {
    sessionPrincipal.mockReset();
    vi.unstubAllGlobals();
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('rejects cross-origin requests and viewer role', async () => {
    const { POST } = await import('@/app/api/marcom/connections/action/route');
    const badOrigin = await POST(post({
      organizationId: ORG_ID,
      provider: 'kiotviet',
      connectionId: KIOTVIET_CONN_ID,
      assetId: '77',
      operation: 'test',
    }, 'https://evil.example'));
    expect(badOrigin.status).toBe(403);

    sessionPrincipal.mockResolvedValueOnce({
      organizationId: ORG_ID,
      userId: '33333333-3333-4333-8333-333333333333',
      role: 'viewer',
      scopes: ['tools:read'],
    });
    const viewerDenied = await POST(post({
      organizationId: ORG_ID,
      provider: 'kiotviet',
      connectionId: KIOTVIET_CONN_ID,
      assetId: '77',
      operation: 'test',
    }));
    expect(viewerDenied.status).toBe(403);
  });

  it('denies disconnect for non-admin editors and returns 503 when direct-read token is unconfigured', async () => {
    const { POST } = await import('@/app/api/marcom/connections/action/route');
    sessionPrincipal.mockResolvedValueOnce({
      organizationId: ORG_ID,
      userId: '22222222-2222-4222-8222-222222222222',
      role: 'editor',
      scopes: ['tools:read'],
    });
    const editorDisconnect = await POST(post({
      organizationId: ORG_ID,
      provider: 'kiotviet',
      connectionId: KIOTVIET_CONN_ID,
      assetId: '77',
      operation: 'disconnect',
    }));
    expect(editorDisconnect.status).toBe(403);

    delete process.env.MARCOM_DIRECT_READ_TOKEN;
    const missingToken = await POST(post({
      organizationId: ORG_ID,
      provider: 'kiotviet',
      connectionId: KIOTVIET_CONN_ID,
      assetId: '77',
      operation: 'test',
    }));
    expect(missingToken.status).toBe(503);
  });

  it('executes scoped KiotViet fixture reads server-side and keeps tokens out of responses', async () => {
    const { POST } = await import('@/app/api/marcom/connections/action/route');
    const seenUrls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      seenUrls.push(new URL(request.url).pathname);
      if (request.url.endsWith('/healthz')) {
        return Response.json({ service: 'marcom-analytics', status: 'ok', contract: 'reporting-v1' });
      }
      if (request.url.includes('/reporting/connections')) {
        expect(request.headers.get('authorization')).toBe('Bearer reporting-secret');
        expect(request.url).toContain(`tenant=${TENANT_ID}`);
        return Response.json({
          tenant: TENANT_ID,
          role: 'admin',
          connections: [{
            id: KIOTVIET_CONN_ID,
            provider: 'kiotviet',
            status: 'active',
            expired: false,
            revoked: false,
            expires_at: null,
            scopes: [],
            assets: [{
              asset_id: '77',
              source_type: 'provider_fixture',
              currency: 'VND',
              source_timezone: 'Asia/Ho_Chi_Minh',
              live_read_verified_at: null,
              sync: [],
            }],
          }],
        });
      }
      if (request.url.endsWith('/login')) {
        return new Response('', {
          status: 303,
          headers: { 'set-cookie': 'marcom_session=session-xyz; Path=/; HttpOnly' },
        });
      }
      if (request.url.endsWith('/provider-direct-read')) {
        const form = new URLSearchParams(await request.text());
        expect(form.get('tenant')).toBe(TENANT_ID);
        expect(form.get('connection')).toBe(KIOTVIET_CONN_ID);
        expect(form.get('asset')).toBe('77');
        expect(form.get('operation')).toBe('products');
        return Response.json({
          provenance: 'Provider fixture',
          rows: [{ id: '8', code: 'FIXTURE-SKU', name: 'Fixture KiotViet Item' }],
          more: false,
        });
      }
      if (request.url.endsWith('/logout')) {
        return new Response('', { status: 303 });
      }
      throw new Error('Unexpected URL: ' + request.url);
    }));

    const response = await POST(post({
      organizationId: ORG_ID,
      provider: 'kiotviet',
      connectionId: KIOTVIET_CONN_ID,
      assetId: '77',
      operation: 'products',
    }));
    expect(response.status).toBe(200);
    const bodyText = await response.text();
    expect(bodyText).not.toContain('reporting-secret');
    expect(bodyText).not.toContain('marcom-user-jwt');
    expect(JSON.parse(bodyText)).toEqual({
      provenance: 'Provider fixture',
      rows: [{ id: '8', code: 'FIXTURE-SKU', name: 'Fixture KiotViet Item' }],
      more: false,
    });
    expect(seenUrls).toEqual(['/healthz', '/reporting/connections', '/login', '/provider-direct-read', '/logout']);
  });

  it('refuses execution when the health payload omits connection id or targets a revoked/live connection', async () => {
    const { POST } = await import('@/app/api/marcom/connections/action/route');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/healthz')) {
        return Response.json({ service: 'marcom-analytics', status: 'ok', contract: 'reporting-v1' });
      }
      return Response.json({
        tenant: TENANT_ID,
        role: 'admin',
        connections: [{
          provider: 'kiotviet',
          status: 'active',
          expired: false,
          revoked: false,
          expires_at: null,
          scopes: [],
          assets: [{
            asset_id: '77',
            source_type: 'provider_fixture',
            currency: 'VND',
            source_timezone: 'Asia/Ho_Chi_Minh',
            live_read_verified_at: null,
            sync: [],
          }],
        }],
      });
    }));

    const noIdResponse = await POST(post({
      organizationId: ORG_ID,
      provider: 'kiotviet',
      assetId: '77',
      operation: 'test',
    }));
    expect(noIdResponse.status).toBe(503);
  });

  it('rejects live assets, revoked status without boolean flag, and expired timestamps', async () => {
    const { POST } = await import('@/app/api/marcom/connections/action/route');
    for (const connection of [
      {
        id: KIOTVIET_CONN_ID,
        provider: 'kiotviet',
        status: 'active',
        expired: false,
        revoked: false,
        expires_at: null,
        scopes: [],
        assets: [{ asset_id: '77', source_type: 'live', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh', live_read_verified_at: '2026-12-05T00:00:00Z', sync: [] }],
      },
      {
        id: KIOTVIET_CONN_ID,
        provider: 'kiotviet',
        status: 'revoked',
        expired: false,
        revoked: false,
        expires_at: null,
        scopes: [],
        assets: [{ asset_id: '77', source_type: 'provider_fixture', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh', live_read_verified_at: null, sync: [] }],
      },
      {
        id: KIOTVIET_CONN_ID,
        provider: 'kiotviet',
        status: 'active',
        expired: false,
        revoked: false,
        expires_at: '2020-01-01T00:00:00Z',
        scopes: [],
        assets: [{ asset_id: '77', source_type: 'provider_fixture', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh', live_read_verified_at: null, sync: [] }],
      },
    ]) {
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/healthz')) {
          return Response.json({ service: 'marcom-analytics', status: 'ok', contract: 'reporting-v1' });
        }
        return Response.json({ tenant: TENANT_ID, role: 'admin', connections: [connection] });
      }));
      const res = await POST(post({
        organizationId: ORG_ID,
        provider: 'kiotviet',
        connectionId: KIOTVIET_CONN_ID,
        assetId: '77',
        operation: 'test',
      }));
      expect(res.status).toBe(403);
    }
  });
});
