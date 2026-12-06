import { describe, expect, it } from 'vitest';
import { getMarcomAnalyticsReport, getMarcomAnalyticsStatus, getMarcomAudit, getMarcomAttributionReport, getMarcomCommerceReport, getMarcomConnectionHealth, marcomAnalyticsUrl, marcomTenantIdForOrganization } from '@/lib/marcom-analytics';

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
});
