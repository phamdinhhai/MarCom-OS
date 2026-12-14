// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BusinessWorkspace } from '@/components/v5/business-workspace';
import { SavedReportLibraryClient } from '@/app/dashboard/marcom/reports/saved/saved-library-client';
import { OptimizationClient } from '@/app/dashboard/marcom/optimization/optimization-client';
import { DataSourcesClient } from '@/app/dashboard/marcom/sources/data-sources-client';
import { GlobalCopilotBar } from '@/components/v7/global-copilot';
import { LocaleProvider } from '@/lib/i18n/vi';

vi.mock('@/lib/cloud/analysis-context', () => ({
  useGlobalAnalysis: () => ({
    state: { dateRange: { from: '2026-11-15', to: '2026-12-14' }, platforms: ['meta', 'tiktok'], activeReport: 'marketing' },
    updateState: vi.fn(),
    askCopilot: vi.fn(),
    copilotOpen: false,
    setCopilotOpen: vi.fn(),
    canUndo: false,
    undoLastPatch: vi.fn(),
    lastPatchLabel: null,
  }),
}));
vi.mock('@/components/v7/global-copilot', async (orig) => {
  const actual = await orig<typeof import('@/components/v7/global-copilot')>();
  return { ...actual, AskAiButton: () => null };
});
vi.mock('@/app/dashboard/marcom/explorer/ads-explorer-client', () => ({ AdsExplorerClient: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MarCom OS V9.0 Gate C Production Rollout Verification', () => {
  it('V9-03/04: Marketing defaults to Ngày tạo C3, supports Excel-style 2-tier Song song hai chiều header, and Sale embeds Chuyển đổi theo thời gian', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ summary: {}, rows: [], items: [], pagination: { totalRows: 0, totalPages: 1 } })));

    const { unmount } = render(<BusinessWorkspace initialFrom="2026-11-15" initialTo="2026-12-14" mode="marketing" />);
    // Default pressed button is Ngày tạo C3 (Decision 2)
    expect(screen.getByRole('button', { name: 'Ngày tạo C3' }).getAttribute('aria-pressed')).toBe('true');
    // Switch to Song song hai chiều -> button becomes pressed
    fireEvent.click(screen.getByRole('button', { name: 'Song song hai chiều' }));
    expect(screen.getByRole('button', { name: 'Song song hai chiều' }).getAttribute('aria-pressed')).toBe('true');
    // Embedded Cohort tab exists in Marketing
    expect(screen.getByRole('tab', { name: /Chuyển đổi theo thời gian/i })).toBeTruthy();
    unmount();

    // Sale also embeds Chuyển đổi theo thời gian (Cohort) tab
    render(<BusinessWorkspace initialFrom="2026-11-15" initialTo="2026-12-14" mode="sale" />);
    expect(screen.getByRole('tab', { name: 'Hiệu quả Sale' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Chuyển đổi theo thời gian/i })).toBeTruthy();
  });

  it('V9-04: Production Revenue uses 2 independent axes (Time Basis × Attribution Scope)', () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ paymentDateTotal: 1_000_000, cohortTotal: 900_000, mappedAdsTotal: 700_000, unmappedPaymentTotal: 300_000, reconciliation: { delta: 0, balanced: true } })));
    render(<BusinessWorkspace initialFrom="2026-11-15" initialTo="2026-12-14" mode="revenue" />);
    expect(screen.getByRole('tablist', { name: /Trục 1/i })).toBeTruthy();
    expect(screen.getByRole('tablist', { name: /Trục 2/i })).toBeTruthy();
  });

  it('V9-03/J08: SavedReportLibraryClient renders clean library linking straight back to host workspace (zero second Explorer)', () => {
    render(
      <SavedReportLibraryClient
        initialReports={[
          {
            id: 'r1',
            name: 'TikTok Kaiwa C3',
            description: 'Lọc TikTok',
            report_kind: 'report',
            config: { kind: 'business_performance_v81', context: { scope: 'marketing' } },
            created_at: '2026-12-14T10:00:00Z',
            updated_at: '2026-12-14T10:00:00Z',
          },
        ]}
      />,
    );
    const openLink = screen.getByRole('link', { name: 'Mở báo cáo' });
    expect(openLink.getAttribute('href')).toContain('/dashboard/marcom/reports/marketing?bao-cao=');
  });

  it('V9-05/J07: Production OptimizationClient removes manual Entity ID text input in favor of worklist entity selector', () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ decisionQueue: [], alerts: [], rules: [], recommendations: [], actions: [] })));
    render(
      <OptimizationClient
        initialData={{
          dateRange: { from: '2026-11-15', to: '2026-12-14' },
          staleSources: false,
          automationWriteStatus: { meta_mcp_write: 'DISABLED', tiktok_mcp_write: 'DISABLED', policy: 'Read-only' },
          alerts: [],
          rules: [],
          recommendations: [],
          actions: [],
        }}
        initialKpis={[]}
        initialFrom="2026-11-15"
        initialTo="2026-12-14"
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Lịch sử hành động/i }));
    expect(screen.queryByPlaceholderText(/Nhập Entity ID/i)).toBeNull();
    expect(screen.getByLabelText(/Chọn đối tượng quảng cáo từ hàng đợi quyết định/i)).toBeTruthy();
  });

  it('V9-07: Production GlobalCopilotBar hides incomplete EN toggle and DataSourcesClient displays unified Vietnamese Ads coverage matrix', () => {
    const { unmount } = render(
      <LocaleProvider>
        <GlobalCopilotBar />
      </LocaleProvider>,
    );
    expect(screen.queryByRole('button', { name: 'EN' })).toBeNull();
    unmount();

    render(
      <DataSourcesClient
        initialVault={{ hasServiceAccount: false, clientEmail: null, projectId: null, sources: [], updatedAt: null }}
        initialDb={null}
        initialAdsConnections={[
          {
            id: 'c-meta',
            platform: 'meta_ads',
            label: 'Meta Ads (Official MCP)',
            status: 'connected',
            lastSyncAt: '2026-12-14T10:00:00Z',
            lastSyncStatus: 'partial',
            totalAccounts: 8,
            activeAccounts: 8,
            queriedAccounts: 6,
            blockedAccounts: 2,
            campaignsSynced: 7,
            accounts: [
              { id: '1606503820588574', name: 'EDA92', status: 'ACTIVE', mcpEnabled: false, queryable: true, unavailableReason: 'MCP rollout', spend: null },
            ],
          },
        ]}
      />,
    );
    const body = document.body.textContent ?? '';
    expect(body).toContain('Nền tảng quảng cáo (Meta Ads & TikTok Ads)');
    expect(body).toContain('EDA92');
    expect(body).toContain('Chưa đủ dữ liệu');
  });
});
