import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tenant: vi.fn(),
  headers: vi.fn(),
  status: vi.fn(),
  summary: vi.fn(),
  commerce: vi.fn(),
  attribution: vi.fn(),
  audit: vi.fn(),
}));

vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('@/components/dashboard-navigation', () => ({
  DashboardLink: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock('@/components/ui', () => ({
  PageHeader: ({ title, description }: { title: string; description?: string }) => (
    <header><h1>{title}</h1>{description ? <p>{description}</p> : null}</header>
  ),
}));
vi.mock('@/lib/cloud/dashboard', () => ({ requireDashboardTenant: mocks.tenant }));
vi.mock('@/lib/marcom-analytics', async original => ({
  ...await original<typeof import('@/lib/marcom-analytics')>(),
  getMarcomAnalyticsStatus: mocks.status,
  getMarcomAnalyticsReport: mocks.summary,
  getMarcomCommerceReport: mocks.commerce,
  getMarcomAttributionReport: mocks.attribution,
  getMarcomAudit: mocks.audit,
}));

import MarcomAnalyticsPage from '@/app/dashboard/marcom/page';
import MarcomLoading from '@/app/dashboard/marcom/loading';
import MarcomCommercePage from '@/app/dashboard/marcom/commerce/page';
import MarcomCommerceLoading from '@/app/dashboard/marcom/commerce/loading';
import MarcomAttributionPage from '@/app/dashboard/marcom/attribution/page';
import MarcomAttributionLoading from '@/app/dashboard/marcom/attribution/loading';

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...originalEnv };
  delete process.env.MARCOM_ANALYTICS_ORIGIN;
  delete process.env.MARCOM_REPORTING_TOKEN;
  delete process.env.MARCOM_REPORTING_TENANT_MAP;
  mocks.tenant.mockResolvedValue({ organizationId: 'org-1', organizationName: 'Acme Workspace' });
  mocks.headers.mockResolvedValue(new Headers({ host: 'localhost:3100' }));
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('MarCom dashboard route states and loading fallbacks', () => {
  it('renders explicit loading states for MarCom, Commerce, and Attribution routes', () => {
    expect(renderToStaticMarkup(<MarcomLoading />)).toContain('Loading MarCom analytics…');
    expect(renderToStaticMarkup(<MarcomCommerceLoading />)).toContain('Loading Commerce reporting…');
    expect(renderToStaticMarkup(<MarcomAttributionLoading />)).toContain('Loading Attribution reporting…');
  });

  it('shows truthful unavailable callouts and links to /dashboard/connections when MarCom is not configured', async () => {
    mocks.status.mockResolvedValue({ state: 'not_configured', origin: null, detail: 'The analytics origin is not configured.' });

    const overviewHtml = renderToStaticMarkup(await MarcomAnalyticsPage({ searchParams: Promise.resolve({}) }));
    expect(overviewHtml).toContain('The analytics origin is not configured.');
    expect(overviewHtml).toContain('href="/dashboard/connections"');
    expect(overviewHtml).not.toContain('Configure service');
    expect(overviewHtml).not.toContain('href="/dashboard/organization"');

    const commerceHtml = renderToStaticMarkup(await MarcomCommercePage({ searchParams: Promise.resolve({}) }));
    expect(commerceHtml).toContain('The analytics origin is not configured.');

    const attributionHtml = renderToStaticMarkup(await MarcomAttributionPage());
    expect(attributionHtml).toContain('The analytics origin is not configured.');
    expect(attributionHtml).not.toContain('No attribution run is available.');
  });

  it('renders explicit empty states when reporting succeeds with empty collections', async () => {
    process.env.MARCOM_INTERNAL_SINGLE_USER = '0';
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';
    process.env.MARCOM_REPORTING_TOKEN = 'server-token';
    process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ 'org-1': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    mocks.status.mockResolvedValue({ state: 'ready', origin: 'http://127.0.0.1:4173', detail: 'Reporting contract is reachable.' });
    mocks.summary.mockResolvedValue({
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      provenance: 'CSV fixture',
      completeness: { ads_rows: 0, report_days: 0, expected_days: 1, complete: false },
      period: { from: '2026-12-01', to: '2026-12-01', current: { spend: null, net_revenue: null, mer: null, contribution_profit: null }, previous: null, previous_from: null, previous_to: null },
      trends: [],
      spend_breakdown: [],
      revenue_breakdown: [],
    });
    mocks.commerce.mockResolvedValue({
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      provenance: 'Provider fixture',
      period: { from: '2026-12-01', to: '2026-12-01' },
      totals: { reported_order_value: null, paid_revenue: null, net_sales: null, settled_revenue: null },
      completeness: { provider_orders: 0, provider_returns: 0, products: 0, canonical_orders: 0 },
      orders: [],
      returns: [],
      products: [],
    });
    mocks.attribution.mockResolvedValue({
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      provenance: 'First-party exact-reference attribution',
      rows: [],
    });

    const overviewHtml = renderToStaticMarkup(await MarcomAnalyticsPage({ searchParams: Promise.resolve({ from: '2026-12-01', to: '2026-12-01' }) }));
    expect(overviewHtml).toContain('No daily trend rows for this period.');
    expect(overviewHtml).toContain('No advertising spend recorded for this period.');
    expect(overviewHtml).toContain('No sales channel revenue recorded for this period.');

    const commerceHtml = renderToStaticMarkup(await MarcomCommercePage({ searchParams: Promise.resolve({ from: '2026-12-01', to: '2026-12-01' }) }));
    expect(commerceHtml).toContain('No provider order records for this period.');
    expect(commerceHtml).toContain('No returns or refunds recorded for this period.');
    expect(commerceHtml).toContain('No product activity recorded for this period.');

    const attributionHtml = renderToStaticMarkup(await MarcomAttributionPage());
    expect(attributionHtml).toContain('No attribution run is available.');
  });

  it('distinguishes unavailable attribution reporting from an empty attribution run list', async () => {
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';
    mocks.status.mockResolvedValue({ state: 'ready', origin: 'http://127.0.0.1:4173', detail: 'Reporting contract is reachable.' });
    mocks.attribution.mockResolvedValue(null);

    const attributionHtml = renderToStaticMarkup(await MarcomAttributionPage());
    expect(attributionHtml).toContain('Attribution reporting is unavailable for this workspace mapping.');
    expect(attributionHtml).not.toContain('No attribution run is available.');
  });
});
