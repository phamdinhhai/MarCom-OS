// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OptimizationWorkspaceV10 } from '@/components/v10/optimization-workspace-v10';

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

describe('MarCom OS V10.0 Gate C Production Workspace', () => {
  it('renders KPI summary from biJson.summary, human-readable EDURA ad names, and all 5 canonical subviews', async () => {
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
                ad: 'tiktok|7541323488670895440|1880824945993537',
                dimensionLabels: { ad: 'TIKTOK_mess_xuandt_P126_LPN_SHIRAKIDEMOCANTIM' },
                entityMeta: { marketer: 'xuandt', adEntityId: '1880824945993537' },
                spend: 10_354_910,
                c1: 158_680,
                c2: 482,
                c2b: 90,
                c3: 46,
                cost_per_c3: 225_107,
                l4: 15,
                l8: 4,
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

    // Wait for real human-readable label (NOT composite key!) and real summary KPIs
    await waitFor(() => {
      expect(screen.getByText('TIKTOK_mess_xuandt_P126_LPN_SHIRAKIDEMOCANTIM')).toBeTruthy();
    });
    expect(screen.queryByText('tiktok|7541323488670895440|1880824945993537')).toBeNull();
    expect(screen.getByText(/250\.000\.000 ₫/)).toBeTruthy();
    expect(screen.getByText(/26\.4%/)).toBeTruthy();

    // Open inline Investigation Drawer
    fireEvent.click(screen.getByRole('button', { name: /Chi tiết/i }));
    expect(screen.getByRole('complementary', { name: /Bảng điều tra thực thể/i })).toBeTruthy();

    // Switch to Việc cần xử lý & verify real engine payload shape renders without crashing
    fireEvent.click(screen.getByRole('button', { name: /Việc cần xử lý/i }));
    expect(screen.getAllByText(/Giá C3 vượt ngưỡng 200k/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Giá C3 225\.107 ₫ > 200\.000 ₫/i)).toBeTruthy();

    // Switch to Quy tắc tự động & run live Dry-Run
    fireEvent.click(screen.getByRole('button', { name: /Quy tắc tự động/i }));
    fireEvent.click(screen.getByRole('button', { name: /Chạy thử Dry-Run/i }));
    expect(screen.getByText(/Kết quả Dry-Run/i)).toBeTruthy();

    // Switch to Lịch sử & kết quả & verify Meta capability row
    fireEvent.click(screen.getByRole('button', { name: /Lịch sử & kết quả/i }));
    expect(screen.getByText(/Đã có quyền ghi \(ads_management\)/i)).toBeTruthy();
  });
});
