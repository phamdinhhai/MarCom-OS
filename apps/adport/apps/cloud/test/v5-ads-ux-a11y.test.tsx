// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/lib/i18n/vi';
import { GlobalAnalysisProvider, useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import { ColumnSelectorModal } from '@/components/v5/ads-ui-primitives';
import { AdsExplorerClient } from '@/app/dashboard/marcom/explorer/ads-explorer-client';
import { CreativesClient } from '@/app/dashboard/marcom/creatives/creatives-client';
import { ReportsBuilderClient } from '@/app/dashboard/marcom/reports/reports-builder-client';
import { DataSyncClient } from '@/app/dashboard/marcom/sync/data-sync-client';
import type { V5QueryResponse, V5SavedReport } from '@/lib/marcom-v5';

const BASE_QUERY_RESPONSE: V5QueryResponse = {
  entityLevel: 'campaign',
  groupBy: 'entity',
  platforms: ['meta', 'tiktok'],
  dateRange: { from: '2026-12-01', to: '2026-12-07' },
  compareRange: null,
  sourceType: 'live',
  totals: {
    spend: 1250000,
    impressions: 120000,
    reach: 72000,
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
      account_id: 'meta-acc-1',
      account_name: 'Meta Primary',
      entity_level: 'campaign',
      entity_id: 'cmp-1',
      name: 'Meta Lead Gen',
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
  pagination: { page: 1, pageSize: 50, totalRows: 120, totalPages: 3 },
  availableAccounts: [
    { provider: 'meta', account_id: 'meta-acc-1', name: 'Meta Primary', status: 'ACTIVE', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh' },
    { provider: 'tiktok', account_id: 'tt-acc-1', name: 'TikTok Growth', status: 'ACTIVE', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh' },
  ],
};

const CREATIVE_QUERY_RESPONSE: V5QueryResponse = {
  ...BASE_QUERY_RESPONSE,
  entityLevel: 'creative',
  rows: [
    {
      provider: 'meta',
      account_id: 'meta-acc-1',
      account_name: 'Meta Primary',
      entity_level: 'creative',
      entity_id: 'cr-1',
      name: 'UGC Hook Video A',
      status: 'ACTIVE',
      currency: 'VND',
      ad_format: 'VIDEO',
      spend: 500000,
      impressions: 50000,
      clicks: 1000,
      ctr: 0.02,
      conversions: 15,
      cpa: 33333,
      hook_rate: 0.35,
      roas: 2.5,
    },
    {
      provider: 'tiktok',
      account_id: 'tt-acc-1',
      account_name: 'TikTok Growth',
      entity_level: 'creative',
      entity_id: 'cr-2',
      name: 'Creator Demo B',
      status: 'ACTIVE',
      currency: 'VND',
      ad_format: 'VIDEO',
      spend: 350000,
      impressions: 42000,
      clicks: 840,
      ctr: 0.02,
      conversions: 10,
      cpa: 35000,
      hook_rate: 0.4,
      roas: 2.1,
    },
  ],
  pagination: { page: 1, pageSize: 100, totalRows: 2, totalPages: 1 },
};

const SAVED_REPORT: V5SavedReport = {
  id: 'rep-1',
  report_kind: 'report',
  name: 'Weekly Executive View',
  description: 'Cross-platform rollup',
  config: {
    entityLevel: 'campaign',
    platforms: ['meta', 'tiktok'],
    columns: ['spend', 'impressions', 'clicks'],
  },
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-07T00:00:00.000Z',
};

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => BASE_QUERY_RESPONSE,
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('V5 interaction & accessibility primitives', () => {
  it('ColumnSelectorModal exposes dialog ARIA, focuses search, closes on Escape with focus restore, and resyncs draft on reopen', () => {
    const onChangeColumns = vi.fn();
    function Harness({ cols }: { cols: string[] }) {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Open columns</button>
          <ColumnSelectorModal
            open={open}
            onClose={() => setOpen(false)}
            selectedColumns={cols}
            onChangeColumns={onChangeColumns}
          />
        </>
      );
    }

    const { rerender } = render(<Harness cols={['spend', 'impressions']} />);
    const trigger = screen.getByRole('button', { name: 'Open columns' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Tùy chỉnh cột' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const search = within(dialog).getByRole('searchbox', { name: 'Tìm chỉ số' });
    expect(document.activeElement).toBe(search);

    // Mutate draft without applying, then dismiss via Escape
    const reachCheckbox = within(dialog).getByRole('checkbox', { name: 'C1 (Reach)' }) as HTMLInputElement;
    expect(reachCheckbox.checked).toBe(true);
    expect(reachCheckbox.disabled).toBe(true);
    const ctrCheckbox = within(dialog).getByRole('checkbox', { name: 'CTR' });
    fireEvent.click(ctrCheckbox);
    expect(within(dialog).getByText('Cột đã chọn (5)')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopen with updated props and verify draft resynced (discarded unapplied change)
    rerender(<Harness cols={['spend']} />);
    fireEvent.click(trigger);
    const reopened = screen.getByRole('dialog', { name: 'Tùy chỉnh cột' });
    expect(within(reopened).getByText('Cột đã chọn (3)')).toBeTruthy();
  });

  it('AdsExplorerClient provides keyboard sort buttons with aria-sort and accessible detail drawer with loading, error, and Escape', async () => {
    let resolveDrawer!: (value: unknown) => void;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const parsed = init?.body ? JSON.parse(String(init.body)) : {};
      if (parsed.groupBy === 'date') {
        return new Promise((resolve) => {
          resolveDrawer = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => BASE_QUERY_RESPONSE,
      });
    });

    render(
      <AdsExplorerClient
        initialData={BASE_QUERY_RESPONSE}
        initialSavedPresets={[]}
        initialFrom="2026-12-01"
        initialTo="2026-12-07"
      />,
    );

    const spendSortBtn = screen.getByRole('button', { name: 'Chi tiêu' });
    const spendTh = spendSortBtn.closest('th')!;
    expect(spendTh.getAttribute('aria-sort')).toBe('descending');

    fireEvent.click(spendSortBtn);
    expect(spendTh.getAttribute('aria-sort')).toBe('ascending');

    const detailsBtn = screen.getByRole('button', { name: 'Chi tiết' });
    detailsBtn.focus();
    fireEvent.click(detailsBtn);

    const drawer = screen.getByRole('dialog', { name: 'Meta Lead Gen' });
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(within(drawer).getByRole('status').textContent).toContain('Đang tải xu hướng theo ngày');

    await act(async () => {
      resolveDrawer({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Upstream trend timeout' }),
      });
    });

    await waitFor(() => {
      expect(within(drawer).getByRole('alert').textContent).toContain('Upstream trend timeout');
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(detailsBtn);
  });

  it('keeps Chi tiêu, C1 and C2 in the Explorer after a Copilot patch and a legacy preset', () => {
    function CopilotPatchButton() {
      const { applyUiPatch } = useGlobalAnalysis();
      return <button type="button" onClick={() => applyUiPatch({ selectedColumns: ['ctr', 'reach_daily_sum', 'reach'] })}>Áp dụng Copilot</button>;
    }

    render(
      <LocaleProvider>
        <GlobalAnalysisProvider>
          <CopilotPatchButton />
          <AdsExplorerClient
            initialData={BASE_QUERY_RESPONSE}
            initialSavedPresets={[{
              ...SAVED_REPORT,
              report_kind: 'column_preset',
              config: { columns: ['impressions', 'clicks'] },
            }]}
            initialFrom="2026-12-01"
            initialTo="2026-12-07"
          />
        </GlobalAnalysisProvider>
      </LocaleProvider>,
    );

    const expectRequiredHeaders = () => {
      const table = within(screen.getByRole('table'));
      const headings = table.getAllByRole('columnheader').map((header) => header.textContent?.replace(/\s*[↑↓]$/, '').trim());
      expect(headings.filter((label) => ['Chi tiêu', 'C1 (Reach)', 'C2 (Click)'].includes(label ?? '')))
        .toEqual(['Chi tiêu', 'C1 (Reach)', 'C2 (Click)']);
    };

    expectRequiredHeaders();
    expect(screen.getByText('72.000', { selector: '.v5-kpi-value' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng Copilot' }));
    expectRequiredHeaders();

    fireEvent.click(screen.getByRole('button', { name: /Tùy chỉnh cột/ }));
    const modal = within(screen.getByRole('dialog', { name: 'Tùy chỉnh cột' }));
    fireEvent.click(modal.getByRole('button', { name: /Weekly Executive View/ }));
    fireEvent.click(modal.getByRole('button', { name: /Áp dụng/ }));
    expectRequiredHeaders();

    for (const name of ['Tài khoản', 'Chiến dịch', 'Nhóm quảng cáo', 'Quảng cáo', 'Nội dung quảng cáo']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      expectRequiredHeaders();
    }
  });

  it('CreativesClient filters accounts by platform, shows custom date pickers, and marks selected cards with data-selected', () => {
    render(
      <CreativesClient
        initialData={CREATIVE_QUERY_RESPONSE}
        initialFrom="2026-12-01"
        initialTo="2026-12-07"
      />,
    );

    const platformSelect = screen.getByLabelText('Nền tảng của mẫu quảng cáo');
    const accountSelect = screen.getByLabelText('Tài khoản của mẫu quảng cáo');
    expect(within(accountSelect).getAllByRole('option')).toHaveLength(3);

    fireEvent.change(platformSelect, { target: { value: 'meta' } });
    const metaOptions = within(accountSelect).getAllByRole('option');
    expect(metaOptions).toHaveLength(2);
    expect(metaOptions[1]?.textContent).toContain('Meta Primary');

    const datePreset = screen.getByLabelText('Khoảng ngày của mẫu quảng cáo');
    expect(screen.queryByLabelText('Ngày bắt đầu')).toBeNull();
    fireEvent.change(datePreset, { target: { value: 'custom' } });
    expect(screen.getByLabelText('Ngày bắt đầu')).toBeTruthy();
    expect(screen.getByLabelText('Ngày kết thúc')).toBeTruthy();

    const cards = document.querySelectorAll('.v5-creative-card');
    expect(within(cards[0] as HTMLElement).getByText('C1 (Reach)')).toBeTruthy();
    expect(within(cards[0] as HTMLElement).getByText('C2 (Click)')).toBeTruthy();
    expect(cards[0]?.getAttribute('data-selected')).toBeNull();
    const firstCheckbox = within(cards[0] as HTMLElement).getByRole('checkbox');
    fireEvent.click(firstCheckbox);
    expect(cards[0]?.getAttribute('data-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Dạng bảng' }));
    expect(within(screen.getByRole('table')).getByRole('columnheader', { name: 'C1 (Reach)' })).toBeTruthy();
    expect(within(screen.getByRole('table')).getByRole('columnheader', { name: 'C2 (Click)' })).toBeTruthy();
  });

  it('ReportsBuilderClient requires inline delete confirmation, supports compare/sort/pagination, and announces status/alert', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/marcom/v5/saved-reports') {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (body.action === 'delete') {
          return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
        }
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => BASE_QUERY_RESPONSE });
    });

    render(
      <ReportsBuilderClient
        initialSavedReports={[SAVED_REPORT]}
        initialData={BASE_QUERY_RESPONSE}
        initialFrom="2026-12-01"
        initialTo="2026-12-07"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Weekly Executive View/ }));
    const reportTable = within(screen.getByRole('table'));
    expect(reportTable.getByRole('columnheader', { name: 'C1 (Reach)' })).toBeTruthy();
    expect(reportTable.getByRole('columnheader', { name: 'C2 (Click)' })).toBeTruthy();
    fetchMock.mockClear();

    // Inline delete confirmation: first click asks to confirm, does not call delete yet
    fireEvent.click(screen.getByRole('button', { name: 'Xóa báo cáo Weekly Executive View' }));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/marcom/v5/saved-reports', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.getByText('Weekly Executive View')).toBeTruthy();

    // Confirm delete removes item and renders role="status" notice
    fireEvent.click(screen.getByRole('button', { name: 'Xóa báo cáo Weekly Executive View' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xóa' }));
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Đã xóa báo cáo “Weekly Executive View”');
    });
    expect(screen.queryByText('Weekly Executive View')).toBeNull();

    // Compare control, sort buttons with aria-sort, and pagination controls exist and work
    const compareSelect = screen.getByLabelText('Kỳ so sánh');
    fireEvent.change(compareSelect, { target: { value: 'prev_period' } });
    expect((compareSelect as HTMLSelectElement).value).toBe('prev_period');

    const spendSortBtn = screen.getByRole('button', { name: 'Chi tiêu' });
    expect(spendSortBtn.closest('th')?.getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(spendSortBtn);
    expect(spendSortBtn.closest('th')?.getAttribute('aria-sort')).toBe('ascending');

    const nextBtn = screen.getByRole('button', { name: 'Trang sau' });
    expect((nextBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(nextBtn);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/marcom/v5/query',
        expect.objectContaining({
          body: expect.stringContaining('"page":2'),
        }),
      );
    });
  });

  it('DataSyncClient announces sync notices with role="status" and errors with role="alert"', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Sync worker unavailable' }),
    });

    render(<DataSyncClient initialCoverage={null} initialConnections={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ tất cả nền tảng' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Sync worker unavailable');
    });
  });
});
