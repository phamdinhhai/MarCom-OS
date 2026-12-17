// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OptimizationWorkspaceV10 } from '@/components/v10/optimization-workspace-v10';
import { UnifiedFilterBar } from '@/components/v5/unified-filter-bar';
import type { FilterValues } from '@/lib/cloud/business-report';

vi.mock('@/lib/cloud/analysis-context', () => ({
  useGlobalAnalysis: () => ({
    state: { dateRange: { from: '2026-11-18', to: '2026-12-17' }, platforms: ['meta', 'tiktok'], activeReport: 'optimization_center' },
    updateState: vi.fn(),
    askCopilot: vi.fn(),
    copilotOpen: false,
    setCopilotOpen: vi.fn(),
    canUndo: false,
    undoLastPatch: vi.fn(),
    lastPatchLabel: null,
  }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function ControlledFilterHarness() {
  const [filters, setFilters] = useState<FilterValues>({});
  return (
    <UnifiedFilterBar
      dateRange={{ from: '2026-11-18', to: '2026-12-17' }}
      onDateRangeChange={() => {}}
      filters={filters}
      onFiltersChange={setFilters}
      quickFields={['platform', 'marketer']}
      enableCascadingFacets={false}
      options={{
        platform: [
          { value: 'meta', label: 'Meta Ads', count: 120 },
          { value: 'tiktok', label: 'TikTok Ads', count: 340 },
        ],
        marketer: [
          { value: 'xuandt', label: 'xuandt', count: 100 },
          { value: 'nhannv', label: 'nhannv', count: 80 },
          { value: 'namnv', label: 'namnv', count: 50 },
        ],
      }}
    />
  );
}

describe('Cross-screen UnifiedFilterBar Multiselect & Select All', () => {
  it('allows selecting multiple checkboxes sequentially AND selecting all / clearing all cleanly', () => {
    render(<ControlledFilterHarness />);

    // Open Kênh popover -> tick Meta AND TikTok -> both remain checked!
    fireEvent.click(screen.getByRole('button', { name: /Kênh/i }));
    const metaCb = screen.getByLabelText(/Meta Ads/i) as HTMLInputElement;
    const tiktokCb = screen.getByLabelText(/TikTok Ads/i) as HTMLInputElement;
    fireEvent.click(metaCb);
    fireEvent.click(tiktokCb);
    expect(metaCb.checked).toBe(true);
    expect(tiktokCb.checked).toBe(true);

    // Open Nhân sự Marketing -> click "Chọn tất cả (3)" -> all 3 checkboxes checked!
    fireEvent.click(screen.getByRole('button', { name: /Nhân sự Marketing/i }));
    const dialog = screen.getByRole('dialog', { name: /Lọc theo Nhân sự Marketing/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Chọn tất cả \(3\)/i }));
    expect((within(dialog).getByLabelText(/xuandt/i) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText(/nhannv/i) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText(/namnv/i) as HTMLInputElement).checked).toBe(true);

    // Click "Bỏ chọn (3)" -> all cleared
    fireEvent.click(within(dialog).getByRole('button', { name: /Bỏ chọn \(3\)/i }));
    expect((within(dialog).getByLabelText(/xuandt/i) as HTMLInputElement).checked).toBe(false);
  });
});

describe('MarCom OS V10.0 Standardized Production Optimization Workspace', () => {
  it('scopes UnifiedFilterBar strictly to Tối ưu quảng cáo, provides dedicated filters per tab, and opens slide-over drawer cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        if (url.includes('/api/marcom/v6/bi')) {
          return Response.json({
            summary: { spend: 250_000_000, c3: 1320, l4: 340, l8: 98, cost_per_c3: 189_394, pl_pct: 0.264 },
            rows: [
              {
                tracking: 'TIKTOK_mess_xuandt_P126_LPN_SHIRAKIDEMOCANTIM',
                dimensionLabels: { tracking: 'TIKTOK_mess_xuandt_P126_LPN_SHIRAKIDEMOCANTIM' },
                entityMeta: { marketer: 'xuandt', adEntityId: '1880824945993537' },
                spend: 10_354_910,
                c1: 158_680,
                cost_per_c1_cpm: 65_256,
                c2: 482,
                cost_per_c2: 21_483,
                c2b: 90,
                cost_per_c2b: 115_054,
                c3: 46,
                c3_per_day: 1.53,
                cost_per_c3: 225_107,
                l4: 15,
                l6: 12,
                l8: 4,
                cohort_revenue: 44_425_100,
                collected_revenue: 44_425_100,
                pl_pct: 0.2331,
              },
            ],
          });
        }
        if (url.includes('/api/marcom/v6/optimization') && body.mode === 'diagnosis') {
          return Response.json({
            dataReadiness: { label: 'Sẵn sàng tối ưu dữ liệu' },
            decisionQueue: [
              {
                dedupKey: 'q1',
                queueType: 'potential_waste',
                severity: 'critical',
                platform: 'tiktok',
                entityRef: {
                  provider: 'tiktok',
                  accountId: '7541323488670895440',
                  entityLevel: 'campaign',
                  entityId: '1880824945993537',
                  name: 'TIKTOK_mess_xuandt_P126_LPN_SHIRAKIDEMOCANTIM',
                },
                title: 'Giá C3 vượt ngưỡng 200k',
                possibleCauses: ['Giá C3 225.107 ₫ > 200.000 ₫'],
                recommendedAction: 'Rà soát tệp và giảm -15%',
                proposedActionType: 'adjust_budget',
                dataConfidence: 'Cao',
                observedMetrics: { spend: 10_354_910 },
              },
              {
                dedupKey: 'q2',
                queueType: 'high_performing',
                severity: 'opportunity',
                platform: 'meta',
                entityRef: {
                  provider: 'meta',
                  accountId: 'act_1',
                  entityLevel: 'campaign',
                  entityId: 'camp_meta_1',
                  name: 'FA_mess_nhannv_P91',
                },
                title: 'Ứng viên nhân rộng Meta',
                possibleCauses: ['PL 22% < 28%'],
                recommendedAction: 'Tăng +15%',
                proposedActionType: 'adjust_budget',
                dataConfidence: 'Cao',
                observedMetrics: { spend: 5_000_000 },
              },
            ],
          });
        }
        return Response.json({ ok: true, rules: [], actions: [] });
      }),
    );

    render(
      <OptimizationWorkspaceV10
        initialFrom="2026-11-18"
        initialTo="2026-12-17"
        initialCapabilities={[
          {
            provider: 'meta',
            connectionId: 'm1',
            connectionLabel: 'Meta System User',
            connected: true,
            liveReadVerified: true,
            mcpWriteToolsCount: 0,
            nativeApiWriteAuthorized: true,
            grantedScopes: ['ads_management'],
            missingScopes: [],
            operations: {
              pause: { campaign: 'authorized_ready', adset: 'authorized_ready', ad: 'authorized_ready' },
              resume: { campaign: 'authorized_ready', adset: 'authorized_ready', ad: 'authorized_ready' },
              adjust_budget: { campaign: 'authorized_ready', adset: 'authorized_ready', ad: 'unsupported_by_platform' },
            },
            notes: 'Meta Graph API v27.0 ready',
            checkedAt: '2026-12-17T00:00:00Z',
          },
        ]}
        initialPolicy={{
          mode: 'read_only',
          killSwitchActive: false,
          killSwitchReason: null,
          maxBudgetDeltaPct: 20,
          maxDailyBudgetAbsoluteVnd: 50_000_000,
          maxDailyActions: 5,
          cooldownMinutes: 360,
          updatedAt: '2026-12-17T00:00:00Z',
        }}
        initialLedger={{ drafts: [], receipts: [] }}
      />,
    );

    // Tab 1 shows UnifiedFilterBar (+ Thêm bộ lọc) and 2-tier BusinessTable
    expect(screen.getByRole('button', { name: 'Bộ lọc nâng cao' })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText('TIKTOK_mess_xuandt_P126_LPN_SHIRAKIDEMOCANTIM')).toBeTruthy();
    });
    expect(screen.getByText(/CHI PHÍ & PHỄU C1–C3/i)).toBeTruthy();

    // Open portaled Slide-Over Investigation Drawer
    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết' }));
    expect(screen.getByRole('complementary', { name: /Bảng điều tra thực thể/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng ngăn chi tiết' }));

    // Switch to Tab 2 (Việc cần xử lý): UnifiedFilterBar MUST NOT appear; dedicated platform filter actually filters queue!
    fireEvent.click(screen.getByRole('tab', { name: /Việc cần xử lý/i }));
    expect(screen.queryByRole('button', { name: 'Bộ lọc nâng cao' })).toBeNull();
    expect(screen.getByText('Hàng đợi ưu tiên (2/2)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Lọc nền tảng cảnh báo'), { target: { value: 'meta' } });
    expect(screen.getByText('Hàng đợi ưu tiên (1/2)')).toBeTruthy();

    // Switch to Tab 4 (Quy tắc tự động): UnifiedFilterBar MUST NOT appear
    fireEvent.click(screen.getByRole('tab', { name: /Quy tắc tự động/i }));
    expect(screen.queryByRole('button', { name: 'Bộ lọc nâng cao' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Chạy thử Dry-Run/i }));
    expect(screen.getByText(/Kết quả Dry-Run/i)).toBeTruthy();

    // Switch to Tab 5 (Lịch sử & kết quả): UnifiedFilterBar MUST NOT appear
    fireEvent.click(screen.getByRole('tab', { name: /Lịch sử & kết quả/i }));
    expect(screen.queryByRole('button', { name: 'Bộ lọc nâng cao' })).toBeNull();
    expect(screen.getByText(/Đã cấp quyền \(ads_management\)/i)).toBeTruthy();
  });
});
