import { describe, expect, it } from 'vitest';
import { getMarcomAnalyticsReport, getMarcomAnalyticsStatus, getMarcomAudit, getMarcomAttributionReport, getMarcomCommerceReport, getMarcomConnectionHealth, marcomAnalyticsUrl, marcomTenantIdForOrganization, resolveSingleUserTenantId, runMarcomDirectReadAction } from '@/lib/marcom-analytics';

describe('MarCom Analytics navigation', () => {
  it.each(['http://127.0.0.1:4173', 'https://analytics.example.com'])('accepts the configured origin %s', (origin) => {
    expect(marcomAnalyticsUrl(origin, 'localhost:3100')).toBe(origin);
  });

  it.each([
    undefined,
    'javascript:alert(1)',
    'http://analytics.example.com',
    'https://user:password@analytics.example.com',
    'https://analytics.example.com/report',
    'https://analytics.example.com/?token=example',
    'https://analytics.example.com/#workspace',
  ])('omits invalid configuration %s', (value) => {
    expect(marcomAnalyticsUrl(value, 'localhost:3100')).toBeNull();
  });

  it('omits the link when host-only sessions would share a hostname', () => {
    expect(marcomAnalyticsUrl('http://127.0.0.1:4173', '127.0.0.1:3100')).toBeNull();
    expect(marcomAnalyticsUrl('https://analytics.example.com', null)).toBeNull();
  });

  it('accepts the reporting health contract without forwarding credentials', async () => {
    const originalFetch = globalThis.fetch;
    let request: Request | undefined;
    globalThis.fetch = (async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({ service: 'marcom-analytics', status: 'ok', contract: 'reporting-v1' }), { status: 200 });
    }) as typeof fetch;
    try {
      expect(await getMarcomAnalyticsStatus('http://127.0.0.1:4173')).toMatchObject({ state: 'ready' });
      expect(request?.url).toBe('http://127.0.0.1:4173/healthz');
      expect(request?.headers.get('authorization')).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('resolves only an explicit server-side organization mapping', () => {
    expect(marcomTenantIdForOrganization('org-a', JSON.stringify({ 'org-a': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }))).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect(marcomTenantIdForOrganization('org-b', JSON.stringify({ 'org-a': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }))).toBeNull();
    expect(marcomTenantIdForOrganization('org-a', '{invalid')).toBeNull();
  });

  it('resolves unique single-user engine tenant only when single-user mode is active', () => {
    const singleTargetMap = JSON.stringify({ 'org-a': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    const multiTargetMap = JSON.stringify({
      'org-a': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'org-b': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    });
    expect(resolveSingleUserTenantId('org-new', { mapping: singleTargetMap, singleUser: '1' })).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect(resolveSingleUserTenantId('org-new', { mapping: singleTargetMap, singleUser: '0' })).toBeNull();
    expect(resolveSingleUserTenantId('org-new', { mapping: multiTargetMap, singleUser: '1' })).toBeNull();
    expect(resolveSingleUserTenantId('org-new', { mapping: multiTargetMap, singleUser: '1', defaultTenant: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  });

  it('reports unavailable and not-configured states', async () => {
    expect(await getMarcomAnalyticsStatus(null)).toMatchObject({ state: 'not_configured' });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('offline', { status: 503 })) as typeof fetch;
    try { expect(await getMarcomAnalyticsStatus('http://127.0.0.1:4173')).toMatchObject({ state: 'unavailable' }); }
    finally { globalThis.fetch = originalFetch; }
  });

  it('requests sanitized connection health server-side with the mapped tenant and bearer token', async () => {
    const originalFetch = globalThis.fetch;
    let request: Request | undefined;
    globalThis.fetch = (async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({ tenant: 'tenant-a', role: 'operator', connections: [{ provider: 'kiotviet', status: 'active', expired: false, revoked: false, expires_at: null, scopes: [], assets: [] }] }), { status: 200 });
    }) as typeof fetch;
    try {
      const health = await getMarcomConnectionHealth('http://127.0.0.1:4173', 'server-token', 'tenant-a');
      expect(health?.connections[0]?.provider).toBe('kiotviet');
      expect(request?.headers.get('authorization')).toBe('Bearer server-token');
      expect(request?.url).toContain('/reporting/connections?tenant=tenant-a');
    } finally { globalThis.fetch = originalFetch; }
  });

  it('returns null when connection health bridge denies the request', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('denied', { status: 403 })) as typeof fetch;
    try { expect(await getMarcomConnectionHealth('http://127.0.0.1:4173', 'server-token', 'tenant-a')).toBeNull(); }
    finally { globalThis.fetch = originalFetch; }
  });

  it('requests reports server-side with the mapped tenant and bearer token', async () => {
    const originalFetch = globalThis.fetch;
    let request: Request | undefined;
    globalThis.fetch = (async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({ currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', provenance: 'CSV fixture', completeness: { ads_rows: 1, report_days: 1, expected_days: 1, complete: true }, period: { from: '2026-12-01', to: '2026-12-01', current: { spend: 100, net_revenue: 470, mer: 4.7, contribution_profit: 80 }, previous: null, previous_from: null, previous_to: null }, trends: [], spend_breakdown: [], revenue_breakdown: [] }), { status: 200 });
    }) as typeof fetch;
    try {
      const report = await getMarcomAnalyticsReport('http://127.0.0.1:4173', 'server-token', 'tenant-a', '2026-12-01', '2026-12-01', false);
      expect(report?.period.current.mer).toBe(4.7);
      expect(request?.headers.get('authorization')).toBe('Bearer server-token');
      expect(request?.url).toContain('tenant=tenant-a');
    } finally { globalThis.fetch = originalFetch; }
  });

  it('requests the read-only audit through the server-side bridge', async () => {
    const originalFetch = globalThis.fetch;
    let request: Request | undefined;
    globalThis.fetch = (async (input, init) => { request = new Request(input, init); return new Response(JSON.stringify({ status: 'insufficient_data', coverage: 0.75, provenance: 'Provider fixture', health_score: null, wasted_spend: null, anomalies: [], recommendations: [] }), { status: 200 }); }) as typeof fetch;
    try {
      const audit = await getMarcomAudit('http://127.0.0.1:4173', 'server-token', 'tenant-a', 'connection-a', '123', '2026-12-01');
      expect(audit?.status).toBe('insufficient_data');
      expect(request?.headers.get('authorization')).toBe('Bearer server-token');
      expect(request?.url).toContain('connection=connection-a');
    } finally { globalThis.fetch = originalFetch; }
  });

  it('requests Commerce evidence through the mapped server-side bridge', async () => {
    const originalFetch = globalThis.fetch;
    let request: Request | undefined;
    globalThis.fetch = (async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({ currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', provenance: 'Provider fixture', period: { from: '2026-12-01', to: '2026-12-01' }, totals: { reported_order_value: null, paid_revenue: null, net_sales: null, settled_revenue: null }, completeness: { provider_orders: 1, provider_returns: 1, products: 1, canonical_orders: 1 }, orders: [], returns: [], products: [] }), { status: 200 });
    }) as typeof fetch;
    try {
      const report = await getMarcomCommerceReport('http://127.0.0.1:4173', 'server-token', 'tenant-a', '2026-12-01', '2026-12-01');
      expect(report?.completeness.provider_orders).toBe(1);
      expect(request?.headers.get('authorization')).toBe('Bearer server-token');
      expect(request?.url).toContain('/reporting/commerce?');
      expect(request?.url).toContain('tenant=tenant-a');
    } finally { globalThis.fetch = originalFetch; }
  });

  it('requests attribution summaries through the mapped server-side bridge', async () => {
    const originalFetch = globalThis.fetch;
    let request: Request | undefined;
    globalThis.fetch = (async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({ currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', provenance: 'First-party exact-reference attribution', rows: [] }), { status: 200 });
    }) as typeof fetch;
    try {
      const report = await getMarcomAttributionReport('http://127.0.0.1:4173', 'server-token', 'tenant-a');
      expect(report?.rows).toHaveLength(0);
      expect(request?.headers.get('authorization')).toBe('Bearer server-token');
      expect(request?.url).toContain('/reporting/attribution?tenant=tenant-a');
    } finally { globalThis.fetch = originalFetch; }
  });

  it('executes scoped direct reads through a short-lived server-side MarCom session and logs out', async () => {
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; method: string; origin: string | null; cookie: string | null; body: string }> = [];
    globalThis.fetch = (async (input, init) => {
      const request = new Request(input, init);
      const body = await request.text();
      calls.push({
        url: request.url,
        method: request.method,
        origin: request.headers.get('origin'),
        cookie: request.headers.get('cookie'),
        body,
      });
      if (request.url.endsWith('/login')) {
        return new Response('', {
          status: 303,
          headers: { 'set-cookie': 'marcom_session=session-abc; Path=/; HttpOnly; SameSite=Strict' },
        });
      }
      if (request.url.endsWith('/provider-direct-read')) {
        return new Response(JSON.stringify({
          provenance: 'Provider fixture',
          health: 'Reachable',
          rows: [{ id: '77', name: 'Fixture KiotViet Branch' }],
        }), { status: 200 });
      }
      if (request.url.endsWith('/logout')) {
        return new Response('', { status: 303 });
      }
      throw new Error('Unexpected fetch URL: ' + request.url);
    }) as typeof fetch;
    try {
      const result = await runMarcomDirectReadAction('http://127.0.0.1:4173', 'user-jwt', {
        tenantId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        connectionId: '00000000-0000-0000-0000-000000001006',
        assetId: '77',
        operation: 'test',
      });
      expect(result).toEqual({
        ok: true,
        data: { provenance: 'Provider fixture', health: 'Reachable', rows: [{ id: '77', name: 'Fixture KiotViet Branch' }] },
      });
      expect(calls.map(item => new URL(item.url).pathname)).toEqual(['/login', '/provider-direct-read', '/logout']);
      expect(calls[0]?.origin).toBe('http://127.0.0.1:4173');
      expect(calls[1]?.cookie).toBe('marcom_session=session-abc');
      expect(calls[1]?.body).toContain('operation=test');
      expect(calls[1]?.body).toContain('asset=77');
      expect(calls[2]?.cookie).toBe('marcom_session=session-abc');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('denies direct reads cleanly when server session login is rejected or unconfigured', async () => {
    expect(await runMarcomDirectReadAction('http://127.0.0.1:4173', undefined, {
      tenantId: 'tenant-a',
      connectionId: 'conn-1',
      assetId: '77',
      operation: 'test',
    })).toMatchObject({ ok: false, status: 503 });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('Session unavailable', { status: 401 })) as typeof fetch;
    try {
      expect(await runMarcomDirectReadAction('http://127.0.0.1:4173', 'expired-jwt', {
        tenantId: 'tenant-a',
        connectionId: 'conn-1',
        assetId: '77',
        operation: 'test',
      })).toMatchObject({ ok: false, status: 403 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('aborts reporting fetches cleanly when the bounded timeout expires', async () => {
    const originalFetch = globalThis.fetch;
    const aborted: boolean[] = [];
    globalThis.fetch = ((_input, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      expect(signal).toBeInstanceOf(AbortSignal);
      signal?.addEventListener('abort', () => {
        aborted.push(true);
        reject(new DOMException('Timed out', 'AbortError'));
      });
    })) as typeof fetch;
    try {
      expect(await getMarcomAnalyticsReport('http://127.0.0.1:4173', 'server-token', 'tenant-a', '2026-12-01', '2026-12-01', false, 20)).toBeNull();
      expect(await getMarcomCommerceReport('http://127.0.0.1:4173', 'server-token', 'tenant-a', '2026-12-01', '2026-12-01', 20)).toBeNull();
      expect(await getMarcomAttributionReport('http://127.0.0.1:4173', 'server-token', 'tenant-a', 20)).toBeNull();
      expect(await getMarcomAudit('http://127.0.0.1:4173', 'server-token', 'tenant-a', 'connection-a', '123', '2026-12-01', 20)).toBeNull();
      expect(aborted).toHaveLength(4);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
