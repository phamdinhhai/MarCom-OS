// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BusinessWorkspace,
  MKT_BASE_METRICS,
  MKT_COHORT_METRICS,
  MKT_COHORT_ONLY_METRICS,
  MKT_DUAL_METRICS,
  MKT_EVENT_METRICS,
} from '@/components/v5/business-workspace';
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

  it('Excel BC MKT TT parity: Upper Marketing & Lower Ads tables share identical default columns and preserve 2-tier grouped headers + custom columns across time modes', async () => {
    // Verify complete Excel BC MKT TT metric coverage in defaults (nothing cut out)
    expect(MKT_BASE_METRICS).toEqual([
      'spend', 'c1', 'cost_per_c1_cpm', 'c2', 'cost_per_c2', 'c2b', 'cost_per_c2b', 'c3', 'c3_per_day', 'cost_per_c3',
    ]);
    expect(MKT_COHORT_METRICS).toEqual([
      'l4', 'l6', 'l8', 'c2_per_c1', 'c3_per_c2b', 'l4_per_c3', 'l8_per_c3', 'cohort_revenue', 'cohort_pl_pct', 'arpu_full',
    ]);
    expect(MKT_EVENT_METRICS).toEqual([
      'l4_event', 'l6_event', 'l8_event', 'l4_event_per_c3', 'l8_event_per_c3', 'l8_event_per_l4_event', 'collected_revenue', 'pl_pct', 'arpu_event',
    ]);
    expect(MKT_COHORT_ONLY_METRICS.length).toBe(20);
    expect(MKT_DUAL_METRICS.length).toBe(29);

    const sampleRow = {
      marketer: 'xuandt',
      ad: 'tiktok|7522817457938612231|ad1',
      campaign: 'tiktok|7522817457938612231|camp1',
      dimensionLabels: { marketer: 'xuandt', ad: 'TIKTOK_mess_xuandt_P130_LPN_HUYENANH', campaign: 'Camp Kaiwa JP' },
      spend: 6_258_400, c1: 180_962, cost_per_c1_cpm: 34_584, c2: 577, cost_per_c2: 10_846,
      c2b: 80, cost_per_c2b: 78_230, c3: 47, c3_per_day: 6.71, cost_per_c3: 133_157,
      l4: 6, l6: 4, l8: 1, c2_per_c1: 0.0032, c3_per_c2b: 0.5875, l4_per_c3: 0.1277, l8_per_c3: 0.0213,
      cohort_revenue: 4_200_000, cohort_pl_pct: 1.49, arpu_full: 4_200_000,
      l4_event: 5, l6_event: 3, l8_event: 2, l4_event_per_c3: 0.1064, l8_event_per_c3: 0.0426, l8_event_per_l4_event: 0.4,
      collected_revenue: 11_580_000, pl_pct: 0.54, arpu_event: 5_790_000,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json(
          String(url).includes('saved-reports')
            ? { items: [] }
            : { summary: sampleRow, rows: [sampleRow], pagination: { totalRows: 1, totalPages: 1 } },
        ),
      ),
    );

    render(<BusinessWorkspace initialFrom="2026-12-01" initialTo="2026-12-07" mode="marketing" />);

    // Both Upper Marketing table and Lower Advertising tables section are rendered on the same page
    const adsSection = await screen.findByLabelText('Bảng hiệu suất Quảng cáo');
    expect(adsSection).toBeTruthy();
    // Clean Owner-requested header (no redundant subtitle, scope pill, or Creative link)
    expect(within(adsSection).getByRole('heading', { name: 'Hiệu suất Quảng cáo' })).toBeTruthy();
    expect(within(adsSection).queryByText(/Toàn bộ phạm vi bộ lọc/i)).toBeNull();
    expect(within(adsSection).queryByText(/Xem thư viện Creative/i)).toBeNull();

    // Verify all 4 Ads hierarchy tabs exist inside Marketing
    const adsTablist = within(adsSection).getByRole('tablist', { name: 'Cấp bảng quảng cáo' });
    expect(within(adsTablist).getByRole('tab', { name: 'Tài khoản' })).toBeTruthy();
    expect(within(adsTablist).getByRole('tab', { name: 'Chiến dịch' })).toBeTruthy();
    expect(within(adsTablist).getByRole('tab', { name: 'Nhóm quảng cáo' })).toBeTruthy();
    expect(within(adsTablist).getByRole('tab', { name: 'Quảng cáo' })).toBeTruthy();

    // Wait for both tables to populate (default lower tab = Chiến dịch) and verify fixed page-size options {5, 15, 25, 50, 100}
    await screen.findByText('Camp Kaiwa JP');
    const pageSizeSelect = within(adsSection).getByLabelText('Số dòng hiển thị bảng quảng cáo') as HTMLSelectElement;
    expect(Array.from(pageSizeSelect.options).map((o) => o.value)).toEqual(['5', '15', '25', '50', '100']);
    expect(pageSizeSelect.value).toBe('25');
    fireEvent.change(pageSizeSelect, { target: { value: '50' } });
    expect(pageSizeSelect.value).toBe('50');

    const tables = document.querySelectorAll('.business-table table.v5-table');
    expect(tables.length).toBe(2);
    const upperGroupRow = tables[0]!.querySelector('tr.v5-th-group-row');
    const lowerGroupRow = tables[1]!.querySelector('tr.v5-th-group-row');
    expect(upperGroupRow?.textContent).toContain('Chi phí & Phễu C1–C3');
    expect(upperGroupRow?.textContent).toContain('Bộ chỉ số theo ngày tạo C3');
    expect(lowerGroupRow?.textContent).toBe(upperGroupRow?.textContent);

    // Scope to the table's "Cột hiển thị" picker (distinct from BusinessTrend's metric picker)
    const colPickerSummary = screen.getByText(/^Cột hiển thị \(/);
    const colPicker = colPickerSummary.closest('details') as HTMLElement;
    expect(colPicker).toBeTruthy();

    // Add BOTH a cohort-band column ("L2") AND a base/platform column ("Tất cả lượt click") -> 2-tier grouped header MUST remain intact!
    const l2Checkbox = within(colPicker).getByLabelText('L2') as HTMLInputElement;
    expect(l2Checkbox.checked).toBe(false);
    fireEvent.click(l2Checkbox);
    expect((within(colPicker).getByLabelText('L2') as HTMLInputElement).checked).toBe(true);

    const imprCheckbox = within(colPicker).getByLabelText('Tất cả lượt click') as HTMLInputElement;
    expect(imprCheckbox.checked).toBe(false);
    fireEvent.click(imprCheckbox);
    expect((within(colPicker).getByLabelText('Tất cả lượt click') as HTMLInputElement).checked).toBe(true);

    expect(tables[0]!.querySelector('tr.v5-th-group-row')?.textContent).toContain('Chi phí & Phễu C1–C3');
    expect(tables[0]!.querySelector('tr.v5-th-group-row')?.textContent).toContain('Bộ chỉ số theo ngày tạo C3');
    expect(tables[1]!.querySelector('tr.v5-th-group-row')?.textContent).toBe(
      tables[0]!.querySelector('tr.v5-th-group-row')?.textContent,
    );

    // Switch Ngày tạo C3 -> Song song hai chiều -> Ngày đạt Level -> Ngày tạo C3: custom columns MUST NOT be wiped!
    fireEvent.click(screen.getByRole('button', { name: 'Song song hai chiều' }));
    expect((within(colPicker).getByLabelText('L2') as HTMLInputElement).checked).toBe(true);
    expect((within(colPicker).getByLabelText('Tất cả lượt click') as HTMLInputElement).checked).toBe(true);
    expect(tables[0]!.querySelector('tr.v5-th-group-row')?.textContent).toContain('Bộ chỉ số theo ngày đạt Level');
    expect(tables[1]!.querySelector('tr.v5-th-group-row')?.textContent).toContain('Bộ chỉ số theo ngày đạt Level');

    fireEvent.click(screen.getByRole('button', { name: 'Ngày đạt Level' }));
    // Base-band custom column ("Tất cả lượt click") stays visible even in Ngày đạt Level mode!
    expect((within(colPicker).getByLabelText('Tất cả lượt click') as HTMLInputElement).checked).toBe(true);
    expect(tables[0]!.querySelector('tr.v5-th-group-row')?.textContent).toContain('Chi phí & Phễu C1–C3');
    expect(tables[0]!.querySelector('tr.v5-th-group-row')?.textContent).toContain('Bộ chỉ số theo ngày đạt Level');

    fireEvent.click(screen.getByRole('button', { name: 'Ngày tạo C3' }));
    // Switching back to Ngày tạo C3 restores BOTH L2 and Tất cả lượt click intact!
    expect((within(colPicker).getByLabelText('L2') as HTMLInputElement).checked).toBe(true);
    expect((within(colPicker).getByLabelText('Tất cả lượt click') as HTMLInputElement).checked).toBe(true);
    expect(tables[0]!.querySelector('tr.v5-th-group-row')?.textContent).toContain('Bộ chỉ số theo ngày tạo C3');

    // Switch Lower Advertising tabs (Chiến dịch -> Quảng cáo) inside Hiệu quả Marketing
    fireEvent.click(within(adsTablist).getByRole('tab', { name: 'Quảng cáo' }));
    expect(within(adsTablist).getByRole('tab', { name: 'Quảng cáo' }).getAttribute('aria-selected')).toBe('true');
    await screen.findByText('TIKTOK_mess_xuandt_P130_LPN_HUYENANH');
  });
});
