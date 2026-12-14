import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COLUMN_PRESETS,
  METRIC_CATALOG,
  METRIC_GROUPS,
  formatMetricValue,
  resolveComparisonRange,
  resolveDatePreset,
} from '@/lib/cloud/ads-metric-catalog';
import { ColumnSelectorModal, DeltaBadge, PlatformBadge } from '@/components/v5/ads-ui-primitives';
import { AdsExplorerClient } from '@/app/dashboard/marcom/explorer/ads-explorer-client';
import { OverviewClient } from '@/app/dashboard/marcom/overview-client';
import { ReportsBuilderClient } from '@/app/dashboard/marcom/reports/reports-builder-client';
import { CreativesClient } from '@/app/dashboard/marcom/creatives/creatives-client';
import { DataSyncClient } from '@/app/dashboard/marcom/sync/data-sync-client';
import { DataSourcesClient } from '@/app/dashboard/marcom/sources/data-sources-client';
import { BiHubClient } from '@/app/dashboard/marcom/bi/bi-hub-client';
import { OptimizationClient } from '@/app/dashboard/marcom/optimization/optimization-client';
import type { V5QueryResponse } from '@/lib/marcom-v5';

const SAMPLE_QUERY_RESPONSE: V5QueryResponse = {
  entityLevel: 'campaign',
  groupBy: 'entity',
  platforms: ['meta', 'tiktok'],
  dateRange: { from: '2026-12-01', to: '2026-12-07' },
  compareRange: null,
  sourceType: 'live',
  totals: {
    spend: 1250000,
    impressions: 120000,
    clicks: 2400,
    ctr: 0.02,
    conversions: 35,
    cpa: 35714.28,
    roas: null,
    currency: 'VND',
  },
  comparisonTotals: null,
  deltas: {},
  currencyBreakdown: {},
  timeSeries: [
    { date: '2026-12-06', spend: 600000, impressions: 60000, clicks: 1200, ctr: 0.02, currency: 'VND' },
    { date: '2026-12-07', spend: 650000, impressions: 60000, clicks: 1200, ctr: 0.02, currency: 'VND' },
  ],
  comparisonTimeSeries: [],
  rows: [
    {
      provider: 'meta',
      account_id: '797839443363250',
      account_name: 'EDA90',
      entity_level: 'campaign',
      entity_id: '1202330001',
      name: 'EDA90 Lead Gen',
      status: 'ACTIVE',
      currency: 'VND',
      spend: 1250000,
      impressions: 120000,
      clicks: 2400,
      ctr: 0.02,
      conversions: 35,
      cpa: 35714.28,
      roas: null,
    },
  ],
  pagination: { page: 1, pageSize: 50, totalRows: 1, totalPages: 1 },
  availableAccounts: [
    { provider: 'meta', account_id: '797839443363250', name: 'EDA90', status: 'ACTIVE', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh' },
  ],
};

describe('V5.0 Meta & TikTok Ads Intelligence catalog & UI', () => {
  it('defines all 8 metric groups, 4 column presets, and preserves null vs 0', () => {
    expect(METRIC_GROUPS.map((g) => g.key)).toEqual([
      'delivery',
      'traffic',
      'conversion',
      'conversion_value',
      'video',
      'engagement',
      'messaging_leads',
      'business_funnel',
      'platform_specific',
    ]);
    expect(DEFAULT_COLUMN_PRESETS.map((p) => p.id)).toEqual([
      'general',
      'conversion',
      'lead_gen',
      'creative_video',
      'business_funnel',
    ]);
    expect(METRIC_CATALOG.length).toBeGreaterThanOrEqual(40);
    expect(formatMetricValue('spend', null, 'VND')).toBe('—');
    expect(formatMetricValue('spend', 0, 'VND')).toBe('0 VND');
    expect(formatMetricValue('ctr', 0.025, 'VND')).toBe('2.50%');
    expect(formatMetricValue('roas', 3.45, 'VND')).toBe('3.45x');

    const r7 = resolveDatePreset('7d', '2026-12-08');
    expect(r7).toEqual({ from: '2026-12-02', to: '2026-12-08' });
    const cmp = resolveComparisonRange('2026-12-02', '2026-12-08', 'prev_period');
    expect(cmp).toEqual({ from: '2026-11-25', to: '2026-12-01' });
  });

  it('renders Ads Explorer, Overview, Reports, Creatives, and Data Sync cleanly via SSR', () => {
    const explorerHtml = renderToStaticMarkup(
      <AdsExplorerClient
        initialData={SAMPLE_QUERY_RESPONSE}
        initialSavedPresets={[]}
        initialFrom="2026-12-01"
        initialTo="2026-12-07"
      />,
    );
    expect(explorerHtml).toContain('Quảng cáo');
    expect(explorerHtml).toContain('Phân tích đầy đủ 5 cấp Meta Ads');
    expect(explorerHtml).toContain('EDA90 Lead Gen');
    expect(explorerHtml).toContain('Xuất CSV');
    expect(explorerHtml).toContain('Xuất Excel');

    const overviewHtml = renderToStaticMarkup(
      <OverviewClient
        initialAccountData={SAMPLE_QUERY_RESPONSE}
        initialCampaignData={SAMPLE_QUERY_RESPONSE}
        initialAdData={SAMPLE_QUERY_RESPONSE}
        initialPlatformData={SAMPLE_QUERY_RESPONSE}
        initialFrom="2026-12-01"
        initialTo="2026-12-07"
      />,
    );
    expect(overviewHtml).toMatch(/<h1\b[^>]*>Tổng quan hiệu quả Marketing &amp; Sale<\/h1>/);
    expect(overviewHtml).toMatch(/<h2\b[^>]*>Hiệu quả kinh doanh<\/h2>/);
    expect(overviewHtml).toMatch(/<h2\b[^>]*>Xu hướng hiệu quả<\/h2>/);
    expect(overviewHtml).toMatch(/<h2\b[^>]*>So sánh Meta Ads &amp; TikTok Ads<\/h2>/);
    expect(overviewHtml).toContain('Bộ lọc nâng cao');

    const reportsHtml = renderToStaticMarkup(
      <ReportsBuilderClient
        initialSavedReports={[]}
        initialData={SAMPLE_QUERY_RESPONSE}
        initialFrom="2026-12-01"
        initialTo="2026-12-07"
      />,
    );
    expect(reportsHtml).toContain('Báo cáo tùy chỉnh &amp; Chế độ xem đã lưu');
    expect(reportsHtml).toContain('Xuất Excel');

    const creativesHtml = renderToStaticMarkup(
      <CreativesClient
        initialData={SAMPLE_QUERY_RESPONSE}
        initialFrom="2026-12-01"
        initialTo="2026-12-07"
      />,
    );
    expect(creativesHtml).toContain('Nội dung quảng cáo');

    const syncHtml = renderToStaticMarkup(
      <DataSyncClient initialCoverage={null} initialConnections={[]} />,
    );
    expect(syncHtml).toContain('Đồng bộ dữ liệu &amp; Độ phủ lịch sử');
    expect(syncHtml).toContain('Đồng bộ tất cả nền tảng');

    const sourcesHtml = renderToStaticMarkup(
      <DataSourcesClient
        initialVault={{ hasServiceAccount: false, clientEmail: null, projectId: null, sources: [], updatedAt: null }}
        initialDb={null}
      />,
    );
    expect(sourcesHtml).toContain('Tài khoản dịch vụ Google');
    expect(sourcesHtml).toContain('EDURA_MARKETING_V1');
    expect(sourcesHtml).toContain('EDURA_SALE_V1');

    const biHtml = renderToStaticMarkup(
      <BiHubClient initialOverview={null} initialFrom="2026-12-01" initialTo="2026-12-07" />,
    );
    expect(biHtml).toContain('Báo cáo Kinh doanh Marketing &amp; Sale');

    const optHtml = renderToStaticMarkup(
      <OptimizationClient initialData={null} initialKpis={[]} initialFrom="2026-12-01" initialTo="2026-12-07" />,
    );
    expect(optHtml).toContain('Kill Switch');
    expect(optHtml).toContain('Trung tâm tối ưu');
  });

  it('defines all V5 button, badge, alignment, inline input, and responsive CSS rules in globals.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8');
    for (const selector of [
      '.btn {',
      '.btn-sm {',
      '.btn-primary {',
      '.btn-ghost {',
      '.v5-platform-pill {',
      '.v5-toolbar-group {',
      '.v5-kpi-value, .v5-kpi-val {',
      '.v5-kpi-delta.is-up {',
      '.v5-kpi-delta.is-down {',
      '.is-num {',
      '.is-up {',
      '.is-down {',
      '.v5-tab.is-active {',
      '.v5-toolbar input[type="search"]',
      '.v5-toolbar input[type="number"]',
      '.v5-modal-body {',
      '@media (max-width: 960px)',
      '@media (max-width: 900px)',
      '@media (max-width: 760px)',
      '@media (max-width: 640px)',
    ]) {
      expect(css).toContain(selector);
    }

    const primitivesHtml = renderToStaticMarkup(
      <div>
        <PlatformBadge platform="meta" />
        <DeltaBadge deltaPct={12.5} higherIsBetter />
        <ColumnSelectorModal
          open
          onClose={() => {}}
          selectedColumns={['spend', 'impressions']}
          onChangeColumns={() => {}}
        />
      </div>,
    );
    expect(primitivesHtml).toContain('v5-platform-pill');
    expect(primitivesHtml).toContain('v5-kpi-delta is-up');
    expect(primitivesHtml).toContain('v5-modal-body');
    expect(primitivesHtml).toContain('btn btn-sm btn-primary');
    expect(primitivesHtml).toContain('btn btn-sm btn-ghost');
  });
});
