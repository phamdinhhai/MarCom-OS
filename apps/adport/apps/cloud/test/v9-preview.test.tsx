// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { V9PreviewApp } from '@/components/v9-preview/v9-preview-app';
import { AUDITED_16_ACCOUNT_MATRIX, type VaultHealthSnapshot } from '@/components/v9-preview/v9-preview-types';
import { evaluateGuardedKpi } from '@/lib/cloud/kpi-coverage-guard';

// Recharts ResponsiveContainer needs a lightweight stub in jsdom
vi.mock('recharts', async () => {
  const React = await import('react');
  const Stub = ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children);
  return {
    ResponsiveContainer: Stub,
    BarChart: Stub,
    LineChart: Stub,
    Bar: () => null,
    Line: () => null,
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
  };
});

const sampleVault: VaultHealthSnapshot = {
  adsConnections: [
    {
      platform: 'tiktok_ads',
      label: 'TikTok Ads (Official MCP)',
      status: 'connected',
      totalAccounts: 8,
      activeAccounts: 7,
      syncedAccounts: 7,
      blockedAccounts: 0,
      campaignsSynced: 275,
      dailyRows: 123,
      lastSyncAt: '2026-12-14T10:00:00.000Z',
      coverageNote: 'Đã truy vấn đủ 7/7 tài khoản STATUS_ENABLE.',
      hasCoverageGap: false,
    },
    {
      platform: 'meta_ads',
      label: 'Meta Ads (Official MCP)',
      status: 'connected',
      totalAccounts: 8,
      activeAccounts: 8,
      syncedAccounts: 6,
      blockedAccounts: 2,
      campaignsSynced: 7,
      dailyRows: 16,
      lastSyncAt: '2026-12-14T09:50:00.000Z',
      coverageNote: 'Đã truy vấn 6/8 tài khoản hoạt động; 2 tài khoản bị chặn Meta MCP rollout.',
      hasCoverageGap: true,
    },
  ],
  accountMatrix: AUDITED_16_ACCOUNT_MATRIX,
  googleSheets: {
    hasServiceAccount: true,
    clientEmailMasked: 'marc***@edura.iam.gserviceaccount.com',
    sources: [
      { templateCode: 'EDURA_MARKETING_V1', name: 'BC MKT TT', enabled: true, syncIntervalMinutes: 3, lastSyncedAt: '2026-12-14T10:02:00Z', lastStatus: 'ok' },
      { templateCode: 'EDURA_SALE_V1', name: 'BÁO CÁO SALE - MKT', enabled: true, syncIntervalMinutes: 5, lastSyncedAt: '2026-12-14T10:02:00Z', lastStatus: 'ok' },
    ],
  },
  aiHub: { activeProfileName: 'GPT-4o Mini (openai)', providerCount: 1, enabledCount: 1 },
  engineReachable: false,
  checkedAtIso: '2026-12-14T10:05:00.000Z',
};

afterEach(() => {
  cleanup();
});

function renderPreview(mode: 'reconciled_snapshot' | 'offline_empty' = 'reconciled_snapshot') {
  return render(
    <V9PreviewApp
      initialFrom="2026-11-15"
      initialTo="2026-12-14"
      vault={sampleVault}
      initialDataMode={mode}
    />,
  );
}

describe('MarCom OS V9.0 Isolated Preview (Gate B — J01 to J09)', () => {
  it('enforces canonical 6-area Vietnamese shell with ZERO standalone Cohort sidebar item and hides custom date inputs until selected', () => {
    renderPreview();
    const sidebar = screen.getByTestId('v9-sidebar');
    expect(within(sidebar).getByText('Tổng quan')).toBeTruthy();
    expect(within(sidebar).getByText('Hiệu quả Marketing')).toBeTruthy();
    expect(within(sidebar).getByText('Hiệu quả Sale')).toBeTruthy();
    expect(within(sidebar).getByText('Doanh thu')).toBeTruthy();
    expect(within(sidebar).getByText('Báo cáo của tôi')).toBeTruthy();
    expect(within(sidebar).getByText('Trung tâm tối ưu')).toBeTruthy();
    expect(within(sidebar).getByText('Dữ liệu & Kết nối')).toBeTruthy();
    expect(within(sidebar).queryByText(/Cohort/i)).toBeNull();

    // Custom date inputs hidden when preset is 30d
    expect(screen.queryByTestId('v9-custom-date-inputs')).toBeNull();
    fireEvent.change(screen.getByTestId('v9-date-preset'), { target: { value: 'custom' } });
    expect(screen.getByTestId('v9-custom-date-inputs')).toBeTruthy();
  });

  it('J01 & Back restoration: drills from Overview TikTok issue into scoped Marketing and restores Overview on Back', () => {
    renderPreview();
    expect(screen.getByTestId('v9-overview-view')).toBeTruthy();

    // Overview preserves all 4 final blocks inside collapsible lower section
    fireEvent.click(screen.getByTestId('v9-toggle-4-blocks'));
    const fourBlocks = screen.getByTestId('v9-overview-protected-4-blocks');
    expect(within(fourBlocks).getByText('1. So sánh Meta và TikTok')).toBeTruthy();
    expect(within(fourBlocks).getByText('2. Hiệu quả theo tài khoản')).toBeTruthy();
    expect(within(fourBlocks).getByText('3. Chiến dịch chi tiêu cao nhất')).toBeTruthy();
    expect(within(fourBlocks).getByText('4. Quảng cáo nổi bật')).toBeTruthy();

    // Click 1-click drill from TikTok high-priority issue
    fireEvent.click(screen.getByTestId('v9-drill-iss-tiktok-c3'));

    // Lands in Marketing with TikTok + over_kpi pre-applied
    expect(screen.getByTestId('v9-marketing-view')).toBeTruthy();
    expect((screen.getByLabelText('Lọc kênh quảng cáo') as HTMLSelectElement).value).toBe('tiktok');
    expect((screen.getByLabelText('Lọc trạng thái KPI') as HTMLSelectElement).value).toBe('over_kpi');

    // Back button restores Overview
    fireEvent.click(screen.getByTestId('v9-back-btn'));
    expect(screen.getByTestId('v9-overview-view')).toBeTruthy();
  });

  it('J02 & J04: Marketing unified group picker closes on Escape, multi-row selection shows inline bar (no blocking modal), and embedded Cohort retains filters', () => {
    renderPreview();
    fireEvent.click(screen.getByTestId('v9-nav-marketing'));

    // Unified group picker opens and closes on Escape
    const pickerBtn = screen.getByTestId('v9-group-picker-btn');
    fireEvent.click(pickerBtn);
    expect(screen.getByRole('dialog', { name: 'Cấu hình phân nhóm' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Cấu hình phân nhóm' })).toBeNull();

    // Marketing defaults to Ngày tạo C3 (c3_created_date) per Owner Decision 2
    expect((screen.getByTestId('v9-mkt-time-basis') as HTMLSelectElement).value).toBe('c3_created_date');

    // Guarded KPI status uses exact Owner Decision 3 label "Chưa đủ dữ liệu" & verified-subset disclosure
    expect(screen.getAllByText('Chưa đủ dữ liệu').length).toBeGreaterThan(0);
    expect(screen.getByText(/Phạm vi tài khoản đã xác minh \(không phải toàn nền tảng\)/i)).toBeTruthy();

    // Selecting a row triggers inline SelectionActionBar (not a modal)
    fireEvent.click(screen.getByLabelText('Chọn xuandt'));
    expect(screen.getByTestId('v9-mkt-selection-bar')).toBeTruthy();
    expect(screen.getByTestId('v9-inline-tracking-panel')).toBeTruthy();

    // Filter product = Kaiwa and switch to embedded Cohort tab -> filter is retained
    fireEvent.change(screen.getByLabelText('Lọc sản phẩm'), { target: { value: 'Kaiwa' } });
    fireEvent.click(screen.getByTestId('v9-mkt-tab-cohort'));
    const cohortPanel = screen.getByTestId('v9-cohort-panel-marketing');
    expect(within(cohortPanel).getByText('Sản phẩm: Kaiwa')).toBeTruthy();
    expect(within(cohortPanel).getAllByText('Chưa đủ tuổi').length).toBeGreaterThan(0);
  });

  it('J03 & J04: Sale toggles Marketing-only vs All Sale scope with zero ad spend, supports + Tách thêm tầng Nguồn contact, and embeds shared Cohort panel', () => {
    renderPreview();
    fireEvent.click(screen.getByTestId('v9-nav-sale'));
    const table = screen.getByTestId('v9-sale-table');
    expect(within(table).queryByText('Chi tiêu')).toBeNull();
    expect(within(table).getByText('312')).toBeTruthy();

    fireEvent.click(screen.getByTestId('v9-sale-scope-all'));
    // L1 for LinhNT increases from 312 (Marketing only) to 380 (Marketing + Organic/Referral)
    expect(within(screen.getByTestId('v9-sale-table')).getByText('380')).toBeTruthy();

    // Add sub-tier Nguồn contact to verify Organic/Referral rows appear distinctly
    fireEvent.click(screen.getByTestId('v9-group-picker-btn'));
    fireEvent.click(screen.getByLabelText('Nguồn contact'));
    fireEvent.click(screen.getByText('Xong'));
    expect(within(screen.getByTestId('v9-sale-table')).getAllByText('Giới thiệu & Tự nhiên').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('v9-sale-tab-cohort'));
    expect(screen.getByTestId('v9-cohort-panel-sale')).toBeTruthy();
  });

  it('J05: Revenue supports independent Time Basis × Attribution Scope axes with Δ = 0 đ reconciliation', () => {
    renderPreview();
    fireEvent.click(screen.getByTestId('v9-nav-revenue'));
    expect(screen.getByTestId('v9-rev-reconciliation').textContent).toContain('Chênh lệch Δ = 0 đ');

    // Switch time axis independently from scope axis
    fireEvent.click(screen.getByTestId('v9-rev-axis-cohort'));
    fireEvent.click(screen.getByTestId('v9-rev-scope-attributed_verified'));
    expect(screen.getByTestId('v9-rev-reconciliation').textContent).toContain('Theo ngày tạo C3');
  });

  it('J07: Optimization worklist binds action preview directly to selected entity with ZERO manual Entity ID input', () => {
    renderPreview();
    fireEvent.click(screen.getByTestId('v9-nav-optimization'));

    const detail = screen.getByTestId('v9-opt-detail-pane');
    expect(within(detail).queryByPlaceholderText(/Entity ID/i)).toBeNull();

    // Preview action binds automatically to selected campaign ID
    fireEvent.click(screen.getByTestId('v9-opt-preview-action-btn'));
    const preview = screen.getByTestId('v9-opt-bound-preview');
    expect(preview.textContent).toContain('187973300674011');
    expect(preview.textContent).toContain('V7-07');

    // Transition issue to Planned updates tab counts
    fireEvent.click(screen.getByTestId('v9-opt-plan-btn'));
    expect(screen.getByTestId('v9-opt-stage-planned').textContent).toContain('(1)');
  });

  it('J08 & J09: Saved library restores host workspace without competing Explorer, Data & Connections is 100% Vietnamese, and offline empty mode is honest', () => {
    renderPreview();
    fireEvent.click(screen.getByTestId('v9-nav-saved'));
    expect(screen.getByTestId('v9-saved-library-view')).toBeTruthy();

    // Opening saved Marketing report jumps straight to Marketing with TikTok + Kaiwa + over_kpi restored
    fireEvent.click(screen.getByTestId('v9-open-saved-rep-mkt-tiktok-kpi'));
    expect(screen.getByTestId('v9-marketing-view')).toBeTruthy();
    expect((screen.getByLabelText('Lọc kênh quảng cáo') as HTMLSelectElement).value).toBe('tiktok');
    expect((screen.getByLabelText('Lọc sản phẩm') as HTMLSelectElement).value).toBe('Kaiwa');

    // Unified Vietnamese Data & Connections displays real 16-account matrix & coverage status
    fireEvent.click(screen.getByTestId('v9-nav-data'));
    const dataView = screen.getByTestId('v9-data-admin-view');
    expect(dataView.textContent).toContain('Meta Ads (Official MCP)');
    expect(dataView.textContent).toContain('2 bị chặn MCP');
    expect(dataView.textContent).not.toContain('LIVE CONNECTIONS');
    expect(screen.getByTestId('v9-account-coverage-matrix').textContent).toContain('EDA92');

    // Honest offline empty mode & error mode
    fireEvent.click(screen.getByTestId('v9-nav-overview'));
    fireEvent.click(screen.getByTestId('v9-mode-offline'));
    expect(screen.getByTestId('v9-offline-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('v9-mode-error'));
    expect(screen.getByTestId('v9-error-state')).toBeTruthy();
  });

  it('P0 Guard: evaluateGuardedKpi suppresses GOOD/BAD and disables optimization symmetrically for BOTH Meta and TikTok', () => {
    for (const platform of ['meta', 'tiktok'] as const) {
      const blocked = evaluateGuardedKpi('cost_per_c3', 5_033, [
        { platform, activeAccounts: 8, queriedAccounts: 6, blockedAccounts: 2, populationCompatible: false },
      ]);
      expect(blocked.status).toBe('INSUFFICIENT_COVERAGE');
      expect(blocked.labelVi).toBe('Chưa đủ dữ liệu');
      expect(blocked.optimizationEligible).toBe(false);

      const verifiedSubset = evaluateGuardedKpi(
        'cost_per_c3',
        160_000,
        [{ platform, activeAccounts: 8, queriedAccounts: 6, blockedAccounts: 2, populationCompatible: false }],
        { verifiedAccountSubset: true },
      );
      expect(verifiedSubset.status).toBe('GOOD');
      expect(verifiedSubset.labelVi).toBe('Đạt KPI');
      expect(verifiedSubset.scopeDisclosureVi).toContain('Phạm vi tài khoản đã xác minh');

      const completeGood = evaluateGuardedKpi('pl_pct', 24.5, [
        { platform, activeAccounts: 7, queriedAccounts: 7, blockedAccounts: 0, populationCompatible: true },
      ]);
      expect(completeGood.status).toBe('GOOD');
      expect(completeGood.labelVi).toBe('Đạt KPI');
      expect(completeGood.optimizationEligible).toBe(true);

      const completeWarn = evaluateGuardedKpi('pl_pct', 29.0, [
        { platform, activeAccounts: 7, queriedAccounts: 7, blockedAccounts: 0, populationCompatible: true },
      ]);
      expect(completeWarn.status).toBe('WARNING');
      expect(completeWarn.labelVi).toBe('Theo dõi');

      const completeBad = evaluateGuardedKpi('cost_per_c3', 260_000, [
        { platform, activeAccounts: 7, queriedAccounts: 7, blockedAccounts: 0, populationCompatible: true },
      ]);
      expect(completeBad.status).toBe('BAD');
      expect(completeBad.labelVi).toBe('Vượt ngưỡng');
      expect(completeBad.optimizationEligible).toBe(true);
    }
  });
});
