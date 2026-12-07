import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sessionPrincipal = vi.fn();
vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal }));

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const META_CONN_ID = '00000000-0000-0000-0000-000000001001';

const ORIGINAL_ENV = {
  MARCOM_ANALYTICS_ORIGIN: process.env.MARCOM_ANALYTICS_ORIGIN,
  MARCOM_REPORTING_TOKEN: process.env.MARCOM_REPORTING_TOKEN,
  MARCOM_REPORTING_TENANT_MAP: process.env.MARCOM_REPORTING_TENANT_MAP,
};

function post(body: unknown, origin = 'http://localhost:3110') {
  return new Request('http://localhost:3110/api/marcom/engine/action', {
    method: 'POST',
    headers: {
      origin,
      host: 'localhost:3110',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/marcom/engine/action', () => {
  beforeEach(() => {
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';
    process.env.MARCOM_REPORTING_TOKEN = 'reporting-secret';
    process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ [ORG_ID]: TENANT_ID });
    sessionPrincipal.mockResolvedValue({
      organizationId: ORG_ID,
      userId: '22222222-2222-4222-8222-222222222222',
      role: 'owner',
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

  it('rejects cross-origin requests and requires explicit Owner confirmation for disconnect', async () => {
    const { POST } = await import('@/app/api/marcom/engine/action/route');
    const cross = await POST(post({
      organizationId: ORG_ID,
      provider: 'meta',
      connectionId: META_CONN_ID,
      assetId: '123',
      operation: 'campaigns',
    }, 'https://evil.example'));
    expect(cross.status).toBe(403);

    const unconfirmed = await POST(post({
      organizationId: ORG_ID,
      provider: 'meta',
      connectionId: META_CONN_ID,
      assetId: '123',
      operation: 'disconnect',
    }));
    expect(unconfirmed.status).toBe(400);
  });

  it('executes Meta campaigns read and fixture_sync over server-to-server Bearer without cookie login', async () => {
    const { POST } = await import('@/app/api/marcom/engine/action/route');
    const seenPaths: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      seenPaths.push(new URL(req.url).pathname);
      if (req.url.endsWith('/healthz')) {
        return Response.json({ service: 'marcom-analytics', status: 'ok', contract: 'reporting-v1' });
      }
      if (req.url.includes('/reporting/connections')) {
        return Response.json({
          tenant: TENANT_ID,
          role: 'admin',
          connections: [{
            id: META_CONN_ID,
            provider: 'meta',
            status: 'active',
            expired: false,
            revoked: false,
            expires_at: null,
            scopes: ['ads_read'],
            assets: [{
              asset_id: '123',
              source_type: 'provider_fixture',
              currency: 'VND',
              source_timezone: 'Asia/Ho_Chi_Minh',
              live_read_verified_at: null,
              sync: [],
            }],
          }],
        });
      }
      if (req.url.endsWith('/reporting/provider-action')) {
        expect(req.headers.get('authorization')).toBe('Bearer reporting-secret');
        const payload = JSON.parse(await req.text()) as Record<string, unknown>;
        expect(payload.tenant).toBe(TENANT_ID);
        expect(payload.connection).toBe(META_CONN_ID);
        expect(payload.asset).toBe('123');
        if (payload.operation === 'campaigns') {
          return Response.json({
            provenance: 'Provider fixture',
            rows: [{ id: 'camp-1', name: 'Meta Prospecting', status: 'ACTIVE' }],
          });
        }
        return Response.json({ ok: true, synced: true, operation: 'fixture_sync', provenance: 'Provider fixture', reload: true });
      }
      throw new Error(`Unexpected URL ${req.url}`);
    }));

    const readResp = await POST(post({
      organizationId: ORG_ID,
      provider: 'meta',
      connectionId: META_CONN_ID,
      assetId: '123',
      operation: 'campaigns',
    }));
    expect(readResp.status).toBe(200);
    expect(await readResp.json()).toMatchObject({
      provenance: 'Provider fixture',
      rows: [{ id: 'camp-1', name: 'Meta Prospecting', status: 'ACTIVE' }],
    });

    const syncResp = await POST(post({
      organizationId: ORG_ID,
      provider: 'meta',
      connectionId: META_CONN_ID,
      assetId: '123',
      operation: 'fixture_sync',
    }));
    expect(syncResp.status).toBe(200);
    expect(await syncResp.json()).toMatchObject({ synced: true, operation: 'fixture_sync' });
    expect(seenPaths).not.toContain('/login');
  });
});
