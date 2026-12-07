import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tenant: vi.fn(),
  headers: vi.fn(),
  status: vi.fn(),
  advertising: vi.fn(),
  sessionPrincipal: vi.fn(),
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
vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal: mocks.sessionPrincipal }));
vi.mock('@/lib/marcom-analytics', async original => ({
  ...await original<typeof import('@/lib/marcom-analytics')>(),
  getMarcomAnalyticsStatus: mocks.status,
  getMarcomAdvertisingReport: mocks.advertising,
}));

import MarcomCampaignsPage from '@/app/dashboard/marcom/campaigns/page';
import MarcomSocialPage from '@/app/dashboard/marcom/social/page';
import { POST as postSocial } from '@/app/api/marcom/social/route';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...originalEnv };
  mocks.tenant.mockResolvedValue({ organizationId: ORG_ID, organizationName: 'Internal Workspace', role: 'owner' });
  mocks.headers.mockResolvedValue(new Headers({ host: 'localhost:3110' }));
  mocks.sessionPrincipal.mockResolvedValue({ organizationId: ORG_ID, userId: '22222222-2222-4222-8222-222222222222', role: 'owner', scopes: ['tools:read'] });
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('Campaign Explorer and Social Analytics pages', () => {
  it('renders Meta and TikTok platform comparison, campaigns, and Unknown-safe KPIs', async () => {
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';
    process.env.MARCOM_REPORTING_TOKEN = 'server-token';
    process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ [ORG_ID]: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    mocks.status.mockResolvedValue({ state: 'ready', origin: 'http://127.0.0.1:4173', detail: 'Ready' });
    mocks.advertising.mockResolvedValue({
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      period: { from: '2026-12-01', to: '2026-12-01' },
      provenance: 'Provider fixture',
      totals: {
        spend: 150000,
        impressions: 15000,
        clicks: 350,
        platform_conversions: 15,
        platform_value: null,
        ctr: 2.33,
        cpc: 428.57,
        cpm: 10000,
        cpa: 10000,
        roas: null,
      },
      platform_comparison: [
        {
          provider: 'meta',
          label: 'Meta Ads',
          source_types: ['provider_fixture'],
          accounts: 1,
          campaigns: 1,
          spend: 100000,
          impressions: 10000,
          clicks: 250,
          platform_conversions: 10,
          platform_value: 400000,
          ctr: 2.5,
          cpc: 400,
          cpm: 10000,
          cpa: 10000,
          roas: 4,
        },
      ],
      campaigns: [
        {
          provider: 'meta',
          source_type: 'provider_fixture',
          asset_id: '123',
          external_id: 'camp-meta-1',
          source_label: 'Meta Prospecting',
          source_status: 'ACTIVE',
          source_updated_at: '2026-12-01T00:00:00Z',
          ingested_at: '2026-12-01T01:00:00Z',
        },
      ],
      daily_rows: [],
    });

    const html = renderToStaticMarkup(await MarcomCampaignsPage({ searchParams: Promise.resolve({ from: '2026-12-01', to: '2026-12-01' }) }));
    expect(html).toContain('Campaign Explorer');
    expect(html).toContain('Meta Ads');
    expect(html).toContain('Meta Prospecting');
    expect(html).toContain('4.00×');
    expect(html).toContain('Unknown');
  });

  it('renders Facebook Pages, Instagram Business, and TikTok Social channels and serves fixture preview API', async () => {
    const html = renderToStaticMarkup(await MarcomSocialPage());
    expect(html).toContain('Facebook Pages');
    expect(html).toContain('Instagram Business');
    expect(html).toContain('TikTok Social / Organic');

    const previewResponse = await postSocial(new Request('http://localhost:3110/api/marcom/social', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3110',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ organizationId: ORG_ID, channel: 'tiktok_social', action: 'fixture_preview' }),
    }));
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { provenance: string; channel: string; content: unknown[] };
    expect(preview.provenance).toBe('Fixture preview — not live');
    expect(preview.channel).toBe('tiktok_social');
    expect(preview.content.length).toBeGreaterThan(0);
  });
});
