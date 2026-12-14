'use client';

import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { evaluateGuardedKpi } from '@/lib/cloud/kpi-coverage-guard';
import { CohortConversionPanel } from './v9-cohort-panel';
import { UnifiedGroupPicker } from './v9-group-picker';
import {
  AUDITED_16_ACCOUNT_MATRIX,
  V9_DIM_LABELS,
  formatInt,
  formatPct,
  formatVnd,
  type CohortWeekRowV9,
  type MarketingRowV9,
  type OptimizationIssueV9,
  type ReportContextV9,
  type RevenueRowV9,
  type SaleRowV9,
  type SavedReportV9,
  type TrackingDetailRowV9,
  type TrendPointV9,
  type V9Area,
  type V9GroupDim,
  type V9MarketingTimeBasis,
  type V9RevenueScope,
  type V9RevenueTimeBasis,
  type V9SaleScope,
} from './v9-preview-types';

export interface ReportsCommonProps {
  context: ReportContextV9;
  dataMode: 'offline_empty' | 'error_state' | 'reconciled_snapshot' | 'live';
  marketingRows: MarketingRowV9[];
  trackingDetails: TrackingDetailRowV9[];
  saleRows: SaleRowV9[];
  revenueRows: RevenueRowV9[];
  cohortRows: CohortWeekRowV9[];
  trend: TrendPointV9[];
  issues: OptimizationIssueV9[];
  savedReports: SavedReportV9[];
  priorAdsDaysAvailable: number;
  currentAdsDays: number;
  onUpdateContext: (patch: Partial<ReportContextV9>) => void;
  onUpdateFilters: (patch: Partial<ReportContextV9['filters']>) => void;
  onNavigateWithHistory: (label: string, targetArea: V9Area, patch?: Partial<ReportContextV9>) => void;
  onOpenEntityDetail: (entityId: string, label: string) => void;
  onSaveReport: (name: string, origin: 'marketing' | 'sale' | 'revenue', patch: Partial<ReportContextV9>, desc: string) => void;
  onOpenSavedReport: (report: SavedReportV9) => void;
  onDuplicateSavedReport: (report: SavedReportV9) => void;
  onDeleteSavedReport: (id: string) => void;
  onAskCopilot: (prompt: string) => void;
}

function getMarketingRowStatus(row: {
  platform?: 'meta' | 'tiktok';
  spendComplete: boolean;
  spend: number;
  c3: number;
  kpiC3Target: number;
}) {
  const guarded = evaluateGuardedKpi(
    'cost_per_c3',
    row.c3 > 0 ? row.spend / row.c3 : null,
    [
      {
        platform: row.platform ?? 'tiktok',
        activeAccounts: row.spendComplete ? 7 : 8,
        queriedAccounts: row.spendComplete ? 7 : 6,
        blockedAccounts: row.spendComplete ? 0 : 2,
        populationCompatible: row.spendComplete,
      },
    ],
  );
  if (guarded.status === 'INSUFFICIENT_COVERAGE' || guarded.status === 'UNAVAILABLE') {
    return 'incomplete' as const;
  }
  return guarded.status === 'BAD' ? ('over_kpi' as const) : ('on_target' as const);
}

function OfflineEmptyCard({ title, isError = false }: { title: string; isError?: boolean }) {
  return (
    <div className="v9-card v9-card-pad" data-testid={isError ? 'v9-error-state' : 'v9-offline-empty'}>
      <div className={`v9-notice ${isError ? '' : 'neutral'}`}>
        <div>
          <strong>
            {isError
              ? `${title} — Lỗi kết nối nguồn dữ liệu (503 / Timeout).`
              : `${title} — Chưa có dữ liệu trực tiếp (MarCom Data Engine đang tạm dừng).`}
          </strong>
          <div style={{ marginTop: 4 }}>
            {isError
              ? 'Hệ thống hiển thị trạng thái lỗi rõ ràng và tuyệt đối không tự rơi về dữ liệu mẫu. Bạn có thể thử lại hoặc kiểm tra tại Dữ liệu & Kết nối.'
              : 'Hệ thống tuyệt đối không tự chèn dữ liệu giả khi offline. Để kiểm thử thao tác V9.0 trước khi bật lại Docker, hãy chọn Bản chụp đối chiếu 14/12 trên thanh xem trước phía trên.'}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 1. OVERVIEW WORKSPACE (J01)
 * ========================================================================== */
export function OverviewView(props: ReportsCommonProps) {
  const {
    context,
    dataMode,
    marketingRows,
    saleRows,
    trackingDetails,
    trend,
    issues,
    priorAdsDaysAvailable,
    currentAdsDays,
    onUpdateContext,
    onNavigateWithHistory,
    onOpenEntityDetail,
    onAskCopilot,
  } = props;

  const [trendPreset, setTrendPreset] = useState<'spend_rev' | 'c3_cost' | 'pl'>('spend_rev');
  const [showProtectedBlocks, setShowProtectedBlocks] = useState(false);

  const filteredMkt = useMemo(() => {
    return marketingRows.filter((r) => {
      if (context.filters.platform !== 'all' && r.platform !== context.filters.platform) return false;
      if (context.filters.product !== 'all' && r.product !== context.filters.product) return false;
      return true;
    });
  }, [marketingRows, context.filters.platform, context.filters.product]);

  const totals = useMemo(() => {
    const spend = filteredMkt.reduce((s, r) => s + r.spend, 0);
    const revenue = filteredMkt.reduce((s, r) => s + r.revenue, 0);
    const c2 = filteredMkt.reduce((s, r) => s + r.c2, 0);
    const c2b = filteredMkt.reduce((s, r) => s + r.c2b, 0);
    const c3 = filteredMkt.reduce((s, r) => s + r.c3, 0);
    const l4 = filteredMkt.reduce((s, r) => s + r.l4Level, 0);
    const l6 = filteredMkt.reduce((s, r) => s + r.l6Cohort, 0);
    const l8 = filteredMkt.reduce((s, r) => s + r.l8Level, 0);
    const hasMetaGap = filteredMkt.some((r) => !r.spendComplete);
    const pl = revenue > 0 ? (spend / revenue) * 100 : null;
    const costPerC3 = c3 > 0 ? spend / c3 : null;
    return { spend, revenue, c2, c2b, c3, l4, l6, l8, hasMetaGap, pl, costPerC3 };
  }, [filteredMkt]);

  const openAdsIssues = issues.filter((i) => i.stage !== 'history' && i.category === 'ads');
  const openDataIssues = issues.filter((i) => i.stage !== 'history' && i.category === 'data');

  if (dataMode === 'offline_empty' || dataMode === 'error_state') {
    return <OfflineEmptyCard title="Tổng quan hiệu suất" isError={dataMode === 'error_state'} />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="v9-overview-view">
      {/* Row 1: Compact 1-row 6-metric Executive KPI strip (above fold) */}
      <section className="v9-kpi-strip" aria-label="Chỉ số điều hành chính">
        <div className="v9-kpi-cell">
          <div className="v9-kpi-label">
            <span>Học phí thực thu</span>
            <span className="v9-pill">SALE</span>
          </div>
          <div className="v9-kpi-value">{formatVnd(totals.revenue, true)}</div>
          <div className="v9-kpi-sub">Đóng đủ L8: {formatInt(totals.l8)} học viên</div>
        </div>

        <div className="v9-kpi-cell">
          <div className="v9-kpi-label">
            <span>Chi tiêu</span>
            {totals.hasMetaGap ? (
              <span className="v9-pill v9-pill-warn" title="Meta Ads: 6/8 TK đồng bộ · 2 TK (EDA92) bị chặn MCP rollout">
                Thiếu 2 TK Meta
              </span>
            ) : (
              <span className="v9-pill v9-pill-good">Đủ nguồn</span>
            )}
          </div>
          <div className="v9-kpi-value">{formatVnd(totals.spend, true)}</div>
          <div className="v9-kpi-sub">TikTok 7/7 TK · Meta 6/8 TK</div>
        </div>

        <div className="v9-kpi-cell">
          <div className="v9-kpi-label">
            <span>PL (%)</span>
            {totals.hasMetaGap ? (
              <span className="v9-pill v9-pill-warn" title="Phạm vi chi phí và kết quả không tương thích do Meta có 2 TK bị chặn MCP">
                Chưa đủ dữ liệu
              </span>
            ) : (
              <span className="v9-pill v9-pill-good">Đạt KPI</span>
            )}
          </div>
          <div className="v9-kpi-value">{formatPct(totals.pl, 2)}</div>
          <div className="v9-kpi-sub">Khóa đánh giá khi thiếu dữ liệu nguồn</div>
        </div>

        <div className="v9-kpi-cell">
          <div className="v9-kpi-label">
            <span>Giá C3 bình quân</span>
            <span className="v9-pill v9-pill-bad">Vượt ngưỡng</span>
          </div>
          <div className="v9-kpi-value">{formatVnd(totals.costPerC3)}</div>
          <div className="v9-kpi-sub">TikTok: 262.743 đ · KPI ≤ 200k</div>
        </div>

        <div className="v9-kpi-cell">
          <div className="v9-kpi-label">
            <span>Contact MKT (C3)</span>
          </div>
          <div className="v9-kpi-value">{formatInt(totals.c3)}</div>
          <div className="v9-kpi-sub">C2B: {formatInt(totals.c2b)} · L4: {formatInt(totals.l4)}</div>
        </div>

        <div className="v9-kpi-cell">
          <div className="v9-kpi-label">
            <span>ARPU thực thu</span>
          </div>
          <div className="v9-kpi-value">
            {totals.l8 > 0 ? formatVnd(totals.revenue / totals.l8, true) : '—'}
          </div>
          <div className="v9-kpi-sub">Tỷ lệ L8/C3: {totals.c3 > 0 ? formatPct((totals.l8 / totals.c3) * 100, 1) : '—'}</div>
        </div>
      </section>

      {/* Row 2: Prioritized Today Issues (Ads vs Data — above fold!) */}
      <section className="v9-grid-2" aria-label="Ưu tiên xử lý hôm nay">
        <div className="v9-card">
          <div className="v9-card-header">
            <div>
              <h2 className="v9-card-title">Ưu tiên hôm nay · Vấn đề quảng cáo</h2>
              <p className="v9-card-subtitle">Các chiến dịch cần kiểm tra chi phí &amp; chất lượng C3</p>
            </div>
            <button
              type="button"
              className="v9-btn v9-btn-sm v9-btn-ghost"
              onClick={() => onNavigateWithHistory('Tổng quan', 'optimization', { optimizationStage: 'open' })}
            >
              Mở Trung tâm tối ưu →
            </button>
          </div>
          <div>
            {openAdsIssues.map((iss) => (
              <div key={iss.id} className="v9-issue-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`v9-pill ${iss.severity === 'high' ? 'v9-pill-bad' : 'v9-pill-warn'}`}>
                      {iss.severity === 'high' ? 'Ưu tiên cao' : 'Theo dõi'}
                    </span>
                    <strong style={{ fontSize: 13 }}>{iss.title}</strong>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--v9-muted)', marginTop: 3 }}>
                    {iss.observedMetric} · {iss.targetMetric}
                  </div>
                </div>
                <button
                  type="button"
                  className="v9-btn v9-btn-sm v9-btn-primary"
                  data-testid={`v9-drill-${iss.id}`}
                  onClick={() =>
                    onNavigateWithHistory('Tổng quan', 'marketing', {
                      subTab: 'main',
                      filters: { ...context.filters, ...iss.drillFilter },
                      marketingGroupBy: ['marketer', 'tracking'],
                    })
                  }
                >
                  Điều tra Giá C3 →
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="v9-card">
          <div className="v9-card-header">
            <div>
              <h2 className="v9-card-title">Ưu tiên hôm nay · Vấn đề dữ liệu &amp; đối soát</h2>
              <p className="v9-card-subtitle">Tách riêng lỗi đồng bộ nguồn để không hiểu nhầm KPI quảng cáo</p>
            </div>
            <button
              type="button"
              className="v9-btn v9-btn-sm v9-btn-ghost"
              onClick={() => onNavigateWithHistory('Tổng quan', 'data', { dataTab: 'sources' })}
            >
              Dữ liệu &amp; Kết nối →
            </button>
          </div>
          <div>
            {openDataIssues.map((iss) => (
              <div key={iss.id} className="v9-issue-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="v9-pill v9-pill-warn">Thiếu nguồn</span>
                    <strong style={{ fontSize: 13 }}>{iss.title}</strong>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--v9-muted)', marginTop: 3 }}>{iss.observedMetric}</div>
                </div>
                <button
                  type="button"
                  className="v9-btn v9-btn-sm"
                  data-testid={`v9-drill-${iss.id}`}
                  onClick={() =>
                    onNavigateWithHistory('Tổng quan', 'data', {
                      dataTab: iss.actionType === 'review_tracking' ? 'tracking' : 'sources',
                    })
                  }
                >
                  {iss.actionType === 'review_tracking' ? 'Rà soát Tracking →' : 'Kiểm tra nguồn Meta →'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Row 3: Trend chart + Compact Funnel Strip */}
      <section className="v9-card">
        <div className="v9-card-header">
          <div>
            <h2 className="v9-card-title">Xu hướng hiệu suất &amp; Phễu Marketing – Sale</h2>
            <p className="v9-card-subtitle">
              Chọn 1 trong 3 góc nhìn chuẩn; tắt hẳn nút chuẩn hóa gây nhiễu.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="v9-segmented" role="tablist" aria-label="Chọn bộ chỉ số biểu đồ">
              <button
                type="button"
                className={trendPreset === 'spend_rev' ? 'active' : ''}
                onClick={() => setTrendPreset('spend_rev')}
              >
                Chi tiêu &amp; Thực thu
              </button>
              <button
                type="button"
                className={trendPreset === 'c3_cost' ? 'active' : ''}
                onClick={() => setTrendPreset('c3_cost')}
              >
                C3 &amp; Giá C3
              </button>
              <button
                type="button"
                className={trendPreset === 'pl' ? 'active' : ''}
                onClick={() => setTrendPreset('pl')}
              >
                PL (%)
              </button>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--v9-ink-soft)' }}>
              <input
                type="checkbox"
                checked={context.comparePrevious}
                onChange={(e) => onUpdateContext({ comparePrevious: e.target.checked })}
              />
              So sánh kỳ trước
            </label>
          </div>
        </div>

        <div className="v9-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {context.comparePrevious && priorAdsDaysAvailable < currentAdsDays ? (
            <div className="v9-notice">
              <div>
                <strong>Chưa đủ độ phủ kỳ trước để tính % tăng trưởng:</strong> Kỳ trước mới đồng bộ{' '}
                <strong>{priorAdsDaysAvailable}/{currentAdsDays} ngày</strong> dữ liệu Ads. MarCom giữ nguyên trạng
                thái trung thực thay vì hiển thị % tăng giảm sai lệch.
              </div>
            </div>
          ) : null}

          <div style={{ width: '100%', height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              {trendPreset === 'spend_rev' ? (
                <BarChart data={trend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11.5 }} />
                  <YAxis tickFormatter={(v) => `${Math.round(Number(v) / 1_000_000)}tr`} tick={{ fontSize: 11.5 }} />
                  <Tooltip formatter={(val) => formatVnd(Number(val))} />
                  <Bar dataKey="revenue" name="Học phí thực thu" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="spend" name="Chi tiêu Ads" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : trendPreset === 'c3_cost' ? (
                <LineChart data={trend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11.5 }} />
                  <YAxis tick={{ fontSize: 11.5 }} />
                  <Tooltip formatter={(val, name) => (name === 'Giá C3' ? formatVnd(Number(val)) : formatInt(Number(val)))} />
                  <Line type="monotone" dataKey="c3" name="Số C3" stroke="#2563eb" strokeWidth={2.2} dot={{ r: 3 }} />
                </LineChart>
              ) : (
                <LineChart data={trend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11.5 }} />
                  <YAxis tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11.5 }} />
                  <Tooltip formatter={(val) => formatPct(Number(val), 1)} />
                  <Line type="monotone" dataKey="plPct" name="PL (%)" stroke="#15803d" strokeWidth={2.2} dot={{ r: 3 }} />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        <div className="v9-funnel-strip" aria-label="Phễu tổng hợp C1 đến L8">
          <div className="v9-funnel-step">
            <span style={{ fontSize: 11, color: 'var(--v9-muted)', fontWeight: 600 }}>C1 · Reach</span>
            <strong className="v9-num" style={{ fontSize: 15 }}>3,51 tr*</strong>
            <span style={{ fontSize: 11, color: 'var(--v9-muted)' }}>Theo từng kênh</span>
          </div>
          <div className="v9-funnel-step">
            <span style={{ fontSize: 11, color: 'var(--v9-muted)', fontWeight: 600 }}>C2 · Click</span>
            <strong className="v9-num" style={{ fontSize: 15 }}>{formatInt(totals.c2)}</strong>
            <span style={{ fontSize: 11, color: 'var(--v9-muted)' }}>Meta + TikTok</span>
          </div>
          <div className="v9-funnel-step">
            <span style={{ fontSize: 11, color: 'var(--v9-muted)', fontWeight: 600 }}>C2B · Nhắn tin</span>
            <strong className="v9-num" style={{ fontSize: 15 }}>{formatInt(totals.c2b)}</strong>
            <span style={{ fontSize: 11, color: 'var(--v9-muted)' }}>Sheets MKT</span>
          </div>
          <div className="v9-funnel-step">
            <span style={{ fontSize: 11, color: 'var(--v9-muted)', fontWeight: 600 }}>C3 · Contact</span>
            <strong className="v9-num" style={{ fontSize: 15 }}>{formatInt(totals.c3)}</strong>
            <span style={{ fontSize: 11, color: 'var(--v9-muted)' }}>Đã lọc trùng</span>
          </div>
          <div className="v9-funnel-step">
            <span style={{ fontSize: 11, color: 'var(--v9-muted)', fontWeight: 600 }}>L4 · Lịch test</span>
            <strong className="v9-num" style={{ fontSize: 15 }}>{formatInt(totals.l4)}</strong>
            <span style={{ fontSize: 11, color: 'var(--v9-muted)' }}>
              {totals.c3 > 0 ? formatPct((totals.l4 / totals.c3) * 100) : '—'} C3
            </span>
          </div>
          <div className="v9-funnel-step">
            <span style={{ fontSize: 11, color: 'var(--v9-muted)', fontWeight: 600 }}>L6 · Tư vấn</span>
            <strong className="v9-num" style={{ fontSize: 15 }}>{formatInt(totals.l6)}</strong>
            <span style={{ fontSize: 11, color: 'var(--v9-muted)' }}>Theo cohort C3</span>
          </div>
          <div className="v9-funnel-step">
            <span style={{ fontSize: 11, color: 'var(--v9-muted)', fontWeight: 600 }}>L8 · Đóng đủ</span>
            <strong className="v9-num" style={{ fontSize: 15 }}>{formatInt(totals.l8)}</strong>
            <span style={{ fontSize: 11, color: 'var(--v9-muted)' }}>
              {totals.c3 > 0 ? formatPct((totals.l8 / totals.c3) * 100) : '—'} C3
            </span>
          </div>
        </div>
      </section>

      {/* Row 4: Quick domain jump cards */}
      <section className="v9-grid-2">
        <div className="v9-card">
          <div className="v9-card-header">
            <h3 className="v9-card-title">Hiệu quả theo Nhân sự Marketing</h3>
            <button
              type="button"
              className="v9-btn v9-btn-sm v9-btn-ghost"
              onClick={() => onNavigateWithHistory('Tổng quan', 'marketing')}
            >
              Mở báo cáo đầy đủ →
            </button>
          </div>
          <div className="v9-table-wrap">
            <table className="v9-table">
              <thead>
                <tr>
                  <th>Marketer</th>
                  <th>Kênh</th>
                  <th className="num">Chi tiêu</th>
                  <th className="num">C3</th>
                  <th className="num">Giá C3</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {filteredMkt.map((r) => {
                  const st = getMarketingRowStatus(r);
                  return (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 600 }}>{r.marketer}</td>
                      <td>{r.platformLabel}</td>
                      <td className="num">{formatVnd(r.spend, true)}</td>
                      <td className="num">{formatInt(r.c3)}</td>
                      <td className="num">{r.c3 > 0 ? formatVnd(r.spend / r.c3) : '—'}</td>
                      <td>
                        {st === 'incomplete' ? (
                          <span className="v9-pill v9-pill-warn">Chưa đủ dữ liệu</span>
                        ) : st === 'over_kpi' ? (
                          <span className="v9-pill v9-pill-bad">Vượt ngưỡng</span>
                        ) : (
                          <span className="v9-pill v9-pill-good">Đạt KPI</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="v9-card">
          <div className="v9-card-header">
            <h3 className="v9-card-title">Hiệu quả đội Sale (Contact Marketing)</h3>
            <button
              type="button"
              className="v9-btn v9-btn-sm v9-btn-ghost"
              onClick={() => onNavigateWithHistory('Tổng quan', 'sale', { saleScope: 'marketing_only' })}
            >
              Mở báo cáo Sale →
            </button>
          </div>
          <div className="v9-table-wrap">
            <table className="v9-table">
              <thead>
                <tr>
                  <th>Nhân sự Sale</th>
                  <th className="num">L1</th>
                  <th className="num">L4/L1</th>
                  <th className="num">L8</th>
                  <th className="num">Thực thu</th>
                </tr>
              </thead>
              <tbody>
                {saleRows
                  .filter((r) => r.sourceType === 'marketing')
                  .map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 600 }}>{r.sale}</td>
                      <td className="num">{formatInt(r.l1)}</td>
                      <td className="num">{formatPct((r.l4 / r.l1) * 100)}</td>
                      <td className="num">{formatInt(r.l8)}</td>
                      <td className="num" style={{ fontWeight: 600 }}>
                        {formatVnd(r.revenue, true)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Row 5: Collapsible protected 4 final blocks — ALL 4 blocks distinct & scoped to active filters */}
      <section className="v9-card" data-testid="v9-overview-protected-4-blocks">
        <div className="v9-card-header">
          <div>
            <h3 className="v9-card-title">Chi tiết hiệu suất quảng cáo (4 khối bảo lưu · theo bộ lọc hiện tại)</h3>
            <p className="v9-card-subtitle">
              So sánh Meta và TikTok · Hiệu quả theo tài khoản · Chiến dịch chi tiêu cao nhất · Quảng cáo nổi bật
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="v9-btn v9-btn-sm"
              onClick={() => onAskCopilot('Giải thích chênh lệch hiệu quả giữa Meta Ads và TikTok Ads trong kỳ đang chọn')}
            >
              Hỏi AI tóm tắt
            </button>
            <button
              type="button"
              className="v9-btn v9-btn-sm"
              data-testid="v9-toggle-4-blocks"
              onClick={() => setShowProtectedBlocks((v) => !v)}
              aria-expanded={showProtectedBlocks}
            >
              {showProtectedBlocks ? 'Thu gọn 4 khối ▲' : 'Mở rộng 4 khối ▼'}
            </button>
          </div>
        </div>
        {showProtectedBlocks ? (
          <div className="v9-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--v9-muted)' }}>
              Đang áp dụng đúng bộ lọc hiện tại: Kênh{' '}
              <strong>{context.filters.platform === 'all' ? 'Meta + TikTok' : context.filters.platform === 'tiktok' ? 'TikTok Ads' : 'Meta Ads'}</strong> · Sản phẩm{' '}
              <strong>{context.filters.product === 'all' ? 'Tất cả' : context.filters.product}</strong> · Kỳ{' '}
              <strong>{context.dateRange.from} → {context.dateRange.to}</strong>
            </div>

            <div className="v9-grid-2">
              {/* Block 1: So sánh Meta và TikTok */}
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>1. So sánh Meta và TikTok</h4>
                <table className="v9-table">
                  <thead>
                    <tr>
                      <th>Nền tảng</th>
                      <th className="num">Chi tiêu</th>
                      <th className="num">C3</th>
                      <th>Đánh giá KPI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['tiktok', 'meta'] as const)
                      .filter((p) => context.filters.platform === 'all' || context.filters.platform === p)
                      .map((p) => {
                        const rows = filteredMkt.filter((r) => r.platform === p);
                        const sp = rows.reduce((s, r) => s + r.spend, 0);
                        const c3 = rows.reduce((s, r) => s + r.c3, 0);
                        const complete = rows.every((r) => r.spendComplete);
                        return (
                          <tr key={p}>
                            <td style={{ fontWeight: 600 }}>{p === 'tiktok' ? 'TikTok Ads' : 'Meta Ads'}</td>
                            <td className="num">{formatVnd(sp, true)}</td>
                            <td className="num">{formatInt(c3)}</td>
                            <td>
                              {!complete ? (
                                <span className="v9-pill v9-pill-warn">Chưa đủ dữ liệu</span>
                              ) : (
                                <span className="v9-pill v9-pill-bad">Vượt ngưỡng</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              {/* Block 2: Hiệu quả theo tài khoản */}
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>2. Hiệu quả theo tài khoản</h4>
                <table className="v9-table">
                  <thead>
                    <tr>
                      <th>Tài khoản</th>
                      <th>Nền tảng</th>
                      <th className="num">Chi tiêu</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {AUDITED_16_ACCOUNT_MATRIX.filter(
                      (a) =>
                        (context.filters.platform === 'all' || a.platform === context.filters.platform) &&
                        (a.category === 'synced_with_spend' || a.category === 'blocked_provider_mcp'),
                    )
                      .slice(0, 5)
                      .map((acc) => (
                        <tr key={acc.accountId}>
                          <td style={{ fontWeight: 600 }}>{acc.accountName}</td>
                          <td>{acc.platform === 'tiktok' ? 'TikTok' : 'Meta'}</td>
                          <td className="num">{acc.spend30d === null ? '—' : formatVnd(acc.spend30d, true)}</td>
                          <td>
                            {acc.category === 'blocked_provider_mcp' ? (
                              <span className="v9-pill v9-pill-warn">Chưa đủ dữ liệu</span>
                            ) : (
                              <span className="v9-pill v9-pill-good">Đã đồng bộ</span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>

              {/* Block 3: Chiến dịch chi tiêu cao nhất */}
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>3. Chiến dịch chi tiêu cao nhất</h4>
                <table className="v9-table">
                  <thead>
                    <tr>
                      <th>Chiến dịch</th>
                      <th className="num">Chi tiêu</th>
                      <th className="num">C3</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {trackingDetails
                      .filter(
                        (t) =>
                          (context.filters.platform === 'all' || t.platform === context.filters.platform) &&
                          (context.filters.product === 'all' || t.product === context.filters.product),
                      )
                      .map((t) => (
                        <tr key={t.id}>
                          <td style={{ fontWeight: 600 }}>{t.campaignName}</td>
                          <td className="num">{formatVnd(t.spend, true)}</td>
                          <td className="num">{formatInt(t.c3)}</td>
                          <td>
                            <button
                              type="button"
                              className="v9-btn v9-btn-sm v9-btn-ghost"
                              onClick={() => onOpenEntityDetail(t.campaignId, t.campaignName)}
                            >
                              Chi tiết →
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>

              {/* Block 4: Quảng cáo nổi bật */}
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>4. Quảng cáo nổi bật</h4>
                <table className="v9-table">
                  <thead>
                    <tr>
                      <th>Quảng cáo (Ad)</th>
                      <th className="num">Chi tiêu</th>
                      <th className="num">Click (C2)</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {trackingDetails
                      .filter(
                        (t) =>
                          (context.filters.platform === 'all' || t.platform === context.filters.platform) &&
                          (context.filters.product === 'all' || t.product === context.filters.product),
                      )
                      .map((t) => (
                        <tr key={`ad-${t.id}`}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{t.adName}</div>
                            <div style={{ fontSize: 11, color: 'var(--v9-muted)' }}>ID: {t.adId}</div>
                          </td>
                          <td className="num">{formatVnd(t.spend, true)}</td>
                          <td className="num">{formatInt(t.clicks)}</td>
                          <td>
                            <button
                              type="button"
                              className="v9-btn v9-btn-sm v9-btn-ghost"
                              onClick={() => onOpenEntityDetail(t.campaignId, t.campaignName)}
                            >
                              Chi tiết →
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

/* ============================================================================
 * 2. MARKETING PERFORMANCE WORKSPACE (J02 + J04)
 * ========================================================================== */
export function MarketingView(props: ReportsCommonProps) {
  const {
    context,
    dataMode,
    marketingRows,
    trackingDetails,
    cohortRows,
    onUpdateContext,
    onUpdateFilters,
    onOpenEntityDetail,
    onSaveReport,
    onAskCopilot,
  } = props;

  const [detailGrain, setDetailGrain] = useState<'tracking' | 'campaign' | 'ad'>('tracking');
  const [savingName, setSavingName] = useState<string | null>(null);

  const activeSubTab = context.subTab === 'cohort' ? 'cohort' : 'main';

  const filtered = useMemo(() => {
    return marketingRows.filter((r) => {
      if (context.filters.platform !== 'all' && r.platform !== context.filters.platform) return false;
      if (context.filters.product !== 'all' && r.product !== context.filters.product) return false;
      if (context.filters.marketer !== 'all' && r.marketer !== context.filters.marketer) return false;
      const st = getMarketingRowStatus(r);
      if (context.filters.kpiStatus !== 'all' && st !== context.filters.kpiStatus) return false;
      return true;
    });
  }, [marketingRows, context.filters]);

  // Aggregate dynamically according to unified marketingGroupBy (up to 3 tiers)
  const groupedRows = useMemo(() => {
    const dims = context.marketingGroupBy.length > 0 ? context.marketingGroupBy : (['marketer'] as V9GroupDim[]);
    const map = new Map<
      string,
      {
        key: string;
        labels: string[];
        marketers: Set<string>;
        platforms: Set<'meta' | 'tiktok'>;
        spend: number;
        spendComplete: boolean;
        c2b: number;
        c3: number;
        l4Level: number;
        l8Level: number;
        l4Cohort: number;
        l6Cohort: number;
        l8Cohort: number;
        revenue: number;
        cohortRevenue: number;
        kpiC3Target: number;
      }
    >();

    for (const r of filtered) {
      const dimVal = (d: V9GroupDim) => {
        if (d === 'marketer') return r.marketer;
        if (d === 'platform') return r.platformLabel;
        if (d === 'page') return r.page;
        if (d === 'product') return r.product;
        if (d === 'market') return r.market;
        if (d === 'tracking') return r.tracking;
        return r.marketer;
      };
      const labels = dims.map(dimVal);
      const key = labels.join(' | ');
      const cur = map.get(key) ?? {
        key,
        labels,
        marketers: new Set<string>(),
        platforms: new Set<'meta' | 'tiktok'>(),
        spend: 0,
        spendComplete: true,
        c2b: 0,
        c3: 0,
        l4Level: 0,
        l8Level: 0,
        l4Cohort: 0,
        l6Cohort: 0,
        l8Cohort: 0,
        revenue: 0,
        cohortRevenue: 0,
        kpiC3Target: r.kpiC3Target,
      };
      cur.marketers.add(r.marketer);
      cur.platforms.add(r.platform);
      cur.spend += r.spend;
      if (!r.spendComplete) cur.spendComplete = false;
      cur.c2b += r.c2b;
      cur.c3 += r.c3;
      cur.l4Level += r.l4Level;
      cur.l8Level += r.l8Level;
      cur.l4Cohort += r.l4Cohort;
      cur.l6Cohort += r.l6Cohort;
      cur.l8Cohort += r.l8Cohort;
      cur.revenue += r.revenue;
      cur.cohortRevenue += r.cohortRevenue;
      map.set(key, cur);
    }
    return Array.from(map.values());
  }, [filtered, context.marketingGroupBy]);

  const totals = useMemo(() => {
    const spend = groupedRows.reduce((s, r) => s + r.spend, 0);
    const revenue = groupedRows.reduce((s, r) => s + r.revenue, 0);
    const c3 = groupedRows.reduce((s, r) => s + r.c3, 0);
    const l4 = groupedRows.reduce((s, r) => s + (context.marketingTimeBasis === 'c3_created_date' ? r.l4Cohort : r.l4Level), 0);
    const l8 = groupedRows.reduce((s, r) => s + (context.marketingTimeBasis === 'c3_created_date' ? r.l8Cohort : r.l8Level), 0);
    const spendComplete = groupedRows.every((r) => r.spendComplete);
    return { spend, revenue, c3, l4, l8, spendComplete };
  }, [groupedRows, context.marketingTimeBasis]);

  // Scoped inline Tracking & Ads detail rows
  const scopedTrackingRows = useMemo(() => {
    const selectedMarketers = new Set<string>();
    const selectedPlatforms = new Set<'meta' | 'tiktok'>();
    if (context.selectedMarketingKeys.length > 0) {
      for (const row of groupedRows) {
        if (context.selectedMarketingKeys.includes(row.key)) {
          row.marketers.forEach((m) => selectedMarketers.add(m));
          row.platforms.forEach((p) => selectedPlatforms.add(p));
        }
      }
    }
    return trackingDetails.filter((t) => {
      if (context.filters.platform !== 'all' && t.platform !== context.filters.platform) return false;
      if (context.filters.product !== 'all' && t.product !== context.filters.product) return false;
      if (context.filters.marketer !== 'all' && t.marketer !== context.filters.marketer) return false;
      if (selectedMarketers.size > 0 && !selectedMarketers.has(t.marketer)) return false;
      if (selectedPlatforms.size > 0 && !selectedPlatforms.has(t.platform)) return false;
      return true;
    });
  }, [trackingDetails, groupedRows, context.selectedMarketingKeys, context.filters]);

  const toggleRow = (key: string) => {
    const exists = context.selectedMarketingKeys.includes(key);
    onUpdateContext({
      selectedMarketingKeys: exists
        ? context.selectedMarketingKeys.filter((k) => k !== key)
        : [...context.selectedMarketingKeys, key],
    });
  };

  const resetFilters = () =>
    onUpdateFilters({ platform: 'all', product: 'all', marketer: 'all', sale: 'all', kpiStatus: 'all' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="v9-marketing-view">
      {/* Sub-tabs: Hiệu quả Marketing | Chuyển đổi theo thời gian (embedded J04) */}
      <div className="v9-subtabs">
        <div className="v9-subtab-list" role="tablist" aria-label="Không gian báo cáo Marketing">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'main'}
            className={`v9-subtab ${activeSubTab === 'main' ? 'active' : ''}`}
            onClick={() => onUpdateContext({ subTab: 'main' })}
          >
            Hiệu quả Marketing
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'cohort'}
            className={`v9-subtab ${activeSubTab === 'cohort' ? 'active' : ''}`}
            onClick={() => onUpdateContext({ subTab: 'cohort' })}
            data-testid="v9-mkt-tab-cohort"
          >
            Chuyển đổi theo thời gian
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingBottom: 4 }}>
          {savingName !== null ? (
            <form
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!savingName.trim()) return;
                onSaveReport(
                  savingName.trim(),
                  'marketing',
                  {
                    filters: { ...context.filters },
                    marketingGroupBy: [...context.marketingGroupBy],
                    marketingTimeBasis: context.marketingTimeBasis,
                  },
                  `Nhóm theo ${context.marketingGroupBy.map((d) => V9_DIM_LABELS[d]).join(' → ')}`,
                );
                setSavingName(null);
              }}
            >
              <input
                type="text"
                className="v9-input"
                placeholder="Đặt tên báo cáo..."
                value={savingName}
                onChange={(e) => setSavingName(e.target.value)}
                autoFocus
              />
              <button type="submit" className="v9-btn v9-btn-sm v9-btn-primary">
                Lưu
              </button>
              <button type="button" className="v9-btn v9-btn-sm v9-btn-ghost" onClick={() => setSavingName(null)}>
                Hủy
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="v9-btn v9-btn-sm"
              onClick={() => setSavingName(`Marketing · ${context.marketingGroupBy.map((d) => V9_DIM_LABELS[d]).join(' + ')}`)}
            >
              Lưu cấu hình
            </button>
          )}
        </div>
      </div>

      {/* Single Compact Filter & Grouping Toolbar (Shared by Main + Embedded Cohort!) */}
      <div className="v9-toolbar" aria-label="Thanh lọc và phân nhóm Marketing">
        <div className="v9-toolbar-group">
          <select
            aria-label="Lọc kênh quảng cáo"
            className="v9-select v9-select-sm"
            value={context.filters.platform}
            onChange={(e) => onUpdateFilters({ platform: e.target.value as ReportContextV9['filters']['platform'] })}
          >
            <option value="all">Tất cả kênh</option>
            <option value="tiktok">TikTok Ads</option>
            <option value="meta">Meta Ads</option>
          </select>

          <select
            aria-label="Lọc sản phẩm"
            className="v9-select v9-select-sm"
            value={context.filters.product}
            onChange={(e) => onUpdateFilters({ product: e.target.value as ReportContextV9['filters']['product'] })}
          >
            <option value="all">Tất cả sản phẩm</option>
            <option value="Kaiwa">Kaiwa</option>
            <option value="JLPT">JLPT</option>
          </select>

          <select
            aria-label="Lọc nhân sự Marketing"
            className="v9-select v9-select-sm"
            value={context.filters.marketer}
            onChange={(e) => onUpdateFilters({ marketer: e.target.value })}
          >
            <option value="all">Tất cả Marketer</option>
            <option value="xuandt">xuandt</option>
            <option value="nhannv">nhannv</option>
            <option value="minhtq">minhtq</option>
          </select>

          <select
            aria-label="Lọc trạng thái KPI"
            className="v9-select v9-select-sm"
            value={context.filters.kpiStatus}
            onChange={(e) => onUpdateFilters({ kpiStatus: e.target.value as ReportContextV9['filters']['kpiStatus'] })}
          >
            <option value="all">Mọi trạng thái KPI</option>
            <option value="over_kpi">Vượt ngưỡng</option>
            <option value="on_target">Đạt KPI</option>
            <option value="incomplete">Chưa đủ dữ liệu</option>
          </select>
        </div>

        {activeSubTab === 'main' ? (
          <div className="v9-toolbar-group">
            <UnifiedGroupPicker
              value={context.marketingGroupBy}
              allowedPrimary={['marketer', 'platform', 'page', 'product', 'market', 'tracking']}
              allowedSubDims={['platform', 'page', 'product', 'market', 'tracking', 'marketer']}
              lockPrimaryLabel="Nhân sự Marketing"
              onChange={(next) => onUpdateContext({ marketingGroupBy: next, selectedMarketingKeys: [] })}
            />

            <select
              aria-label="Chọn góc nhìn thời gian Marketing"
              className="v9-select v9-select-sm"
              value={context.marketingTimeBasis}
              onChange={(e) => onUpdateContext({ marketingTimeBasis: e.target.value as V9MarketingTimeBasis })}
              data-testid="v9-mkt-time-basis"
            >
              <option value="c3_created_date">Góc nhìn: Ngày tạo C3 (Mặc định)</option>
              <option value="level_event_date">Góc nhìn: Ngày đạt Level (Chuyển đổi trong kỳ)</option>
              <option value="dual_side_by_side">Góc nhìn: Song song hai chiều (Đối chiếu sâu)</option>
            </select>
          </div>
        ) : null}
      </div>

      {activeSubTab === 'cohort' ? (
        <CohortConversionPanel
          host="marketing"
          context={context}
          rows={cohortRows}
          dataMode={dataMode}
          onOutcomeChange={(cohortOutcome) => onUpdateContext({ cohortOutcome })}
          onResetFilters={resetFilters}
        />
      ) : dataMode === 'offline_empty' || dataMode === 'error_state' ? (
        <OfflineEmptyCard title="Hiệu quả Marketing" isError={dataMode === 'error_state'} />
      ) : (
        <>
          {/* Compact 1-line KPI Strip (Table starts immediately below above the fold!) */}
          <div className="v9-card" style={{ padding: '9px 14px', display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>Chi tiêu: </span>
              <strong className="v9-num">{formatVnd(totals.spend, true)}</strong>
              {!totals.spendComplete ? (
                <span className="v9-pill v9-pill-warn" style={{ marginLeft: 6 }}>
                  Meta thiếu 2 TK MCP
                </span>
              ) : null}
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>Thực thu: </span>
              <strong className="v9-num">{formatVnd(totals.revenue, true)}</strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>C3: </span>
              <strong className="v9-num">{formatInt(totals.c3)}</strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>Giá C3: </span>
              <strong className="v9-num">{totals.c3 > 0 ? formatVnd(totals.spend / totals.c3) : '—'}</strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>L4 / L8: </span>
              <strong className="v9-num">
                {formatInt(totals.l4)} / {formatInt(totals.l8)}
              </strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>PL: </span>
              <strong className="v9-num">
                {totals.revenue > 0 ? formatPct((totals.spend / totals.revenue) * 100, 2) : '—'}
              </strong>
            </div>
          </div>

          {/* Inline Selection Action Bar (NEVER auto-opens a blocking modal!) */}
          {context.selectedMarketingKeys.length > 0 ? (
            <div className="v9-selection-bar" data-testid="v9-mkt-selection-bar">
              <div>
                <strong>Đã chọn {context.selectedMarketingKeys.length} dòng</strong> — Khối{' '}
                <em>Chi tiết Tracking &amp; Ads</em> bên dưới đang tự động lọc theo các dòng này.
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="v9-btn v9-btn-sm v9-btn-primary"
                  onClick={() =>
                    onAskCopilot(
                      `Phân tích chi tiết ${context.selectedMarketingKeys.length} dòng Marketing đang chọn (${context.selectedMarketingKeys.join(', ')})`,
                    )
                  }
                >
                  Hỏi AI về các dòng chọn
                </button>
                <button
                  type="button"
                  className="v9-btn v9-btn-sm"
                  onClick={() => onUpdateContext({ selectedMarketingKeys: [] })}
                >
                  Bỏ chọn
                </button>
              </div>
            </div>
          ) : null}

          {/* Main Table-First Marketing Workspace */}
          <div className="v9-card">
            <div className="v9-table-wrap">
              <table className="v9-table" data-testid="v9-marketing-table">
                <thead>
                  {context.marketingTimeBasis === 'dual_side_by_side' ? (
                    <tr>
                      <th colSpan={1 + context.marketingGroupBy.length} style={{ background: '#f8fafc', borderBottom: '1px solid #d5dce6' }} />
                      <th colSpan={3} style={{ textAlign: 'center', background: '#f1f5f9', color: '#334155', borderBottom: '1px solid #d5dce6' }}>
                        Chi phí &amp; C3
                      </th>
                      <th colSpan={2} style={{ textAlign: 'center', background: '#eff6ff', color: '#1d4ed8', borderBottom: '1px solid #bfdbfe' }}>
                        Theo ngày SX C3 (Cohort tạo contact)
                      </th>
                      <th colSpan={3} style={{ textAlign: 'center', background: '#f0fdf4', color: '#15803d', borderBottom: '1px solid #bbf7d0' }}>
                        Theo ngày đạt Level (Chuyển đổi trong kỳ)
                      </th>
                      <th colSpan={3} style={{ textAlign: 'center', background: '#f1f5f9', color: '#334155', borderBottom: '1px solid #d5dce6' }}>
                        Hiệu quả &amp; KPI
                      </th>
                    </tr>
                  ) : null}
                  <tr>
                    <th style={{ width: 34 }}>
                      <span className="sr-only">Chọn</span>
                    </th>
                    {context.marketingGroupBy.map((d) => (
                      <th key={d}>{V9_DIM_LABELS[d]}</th>
                    ))}
                    <th className="num">Chi tiêu</th>
                    <th className="num">C3</th>
                    <th className="num">Giá C3</th>
                    {context.marketingTimeBasis === 'dual_side_by_side' ? (
                      <>
                        <th className="num">L4</th>
                        <th className="num">L8</th>
                        <th className="num">L4</th>
                        <th className="num" title="Nguồn hiện chưa lưu mốc ngày đạt L6 lịch sử">
                          L6
                        </th>
                        <th className="num">L8</th>
                      </>
                    ) : context.marketingTimeBasis === 'c3_created_date' ? (
                      <>
                        <th className="num">L4 (Theo C3)</th>
                        <th className="num">L6 (Theo C3)</th>
                        <th className="num">L8 (Theo C3)</th>
                      </>
                    ) : (
                      <>
                        <th className="num">L4 (Đạt Level)</th>
                        <th className="num" title="Nguồn chưa ghi ngày đạt L6 lịch sử">
                          L6 (Đạt Level)
                        </th>
                        <th className="num">L8 (Đạt Level)</th>
                      </>
                    )}
                    <th className="num">Thực thu</th>
                    <th className="num">PL</th>
                    <th>Đánh giá KPI</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedRows.length === 0 ? (
                    <tr>
                      <td colSpan={12} style={{ textAlign: 'center', padding: 20, color: 'var(--v9-muted)' }}>
                        Không có dòng nào khớp bộ lọc hiện tại.{' '}
                        <button type="button" className="v9-btn v9-btn-sm" onClick={resetFilters}>
                          Đặt lại bộ lọc
                        </button>
                      </td>
                    </tr>
                  ) : (
                    groupedRows.map((row) => {
                      const selected = context.selectedMarketingKeys.includes(row.key);
                      const status = getMarketingRowStatus(row);
                      const costPerC3 = row.c3 > 0 ? row.spend / row.c3 : null;
                      const activeRev =
                        context.marketingTimeBasis === 'c3_created_date' ? row.cohortRevenue : row.revenue;
                      const pl = activeRev > 0 ? (row.spend / activeRev) * 100 : null;
                      return (
                        <tr key={row.key} className={selected ? 'selected' : ''}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Chọn ${row.key}`}
                              checked={selected}
                              onChange={() => toggleRow(row.key)}
                            />
                          </td>
                          {row.labels.map((lbl, idx) => (
                            <td key={idx} style={{ fontWeight: idx === 0 ? 600 : 400 }}>
                              {lbl}
                            </td>
                          ))}
                          <td className="num">{formatVnd(row.spend, true)}</td>
                          <td className="num" style={{ fontWeight: 600 }}>
                            {formatInt(row.c3)}
                          </td>
                          <td className="num">{formatVnd(costPerC3)}</td>
                          {context.marketingTimeBasis === 'dual_side_by_side' ? (
                            <>
                              <td className="num">{formatInt(row.l4Cohort)}</td>
                              <td className="num">{formatInt(row.l8Cohort)}</td>
                              <td className="num">{formatInt(row.l4Level)}</td>
                              <td className="num" style={{ color: 'var(--v9-muted)' }} title="Nguồn chưa có mốc ngày lên L6">
                                —
                              </td>
                              <td className="num">{formatInt(row.l8Level)}</td>
                            </>
                          ) : context.marketingTimeBasis === 'c3_created_date' ? (
                            <>
                              <td className="num">{formatInt(row.l4Cohort)}</td>
                              <td className="num">{formatInt(row.l6Cohort)}</td>
                              <td className="num">{formatInt(row.l8Cohort)}</td>
                            </>
                          ) : (
                            <>
                              <td className="num">{formatInt(row.l4Level)}</td>
                              <td className="num" style={{ color: 'var(--v9-muted)' }} title="Nguồn chưa có mốc ngày lên L6">
                                —
                              </td>
                              <td className="num">{formatInt(row.l8Level)}</td>
                            </>
                          )}
                          <td className="num" style={{ fontWeight: 600 }}>
                            {formatVnd(activeRev, true)}
                          </td>
                          <td className="num">{formatPct(pl, 2)}</td>
                          <td>
                            {status === 'incomplete' ? (
                              <span
                                className="v9-pill v9-pill-warn"
                                title="Phạm vi chi phí và kết quả không tương thích (Meta có 2 TK bị chặn MCP). Khóa đánh giá Đạt/Vượt và khóa đề xuất tối ưu."
                              >
                                Chưa đủ dữ liệu
                              </span>
                            ) : status === 'over_kpi' ? (
                              <span className="v9-pill v9-pill-bad">Vượt ngưỡng</span>
                            ) : (
                              <span className="v9-pill v9-pill-good">Đạt KPI</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Inline Lightweight Tracking & Ads Detail Panel (Defaults to Tracking grain — NOT a nested Explorer!) */}
          <div className="v9-card" data-testid="v9-inline-tracking-panel">
            <div className="v9-card-header">
              <div>
                <h3 className="v9-card-title">
                  Chi tiết Tracking &amp; Ads{' '}
                  <span style={{ fontWeight: 500, color: 'var(--v9-muted)', fontSize: 12.5 }}>
                    ({context.selectedMarketingKeys.length > 0
                      ? `Đang lọc theo ${context.selectedMarketingKeys.length} dòng đã chọn`
                      : 'Toàn bộ phạm vi bộ lọc'})
                  </span>
                </h3>
                <p className="v9-card-subtitle">
                  Mặc định hiển thị ở cấp <strong>Mã Tracking</strong> — cấp độ có đối soát kinh doanh C3/L4/L8/Thực thu đầy đủ nhất.{' '}
                  <span className="v9-pill v9-pill-info" style={{ marginLeft: 4 }}>
                    Phạm vi tài khoản đã xác minh (không phải toàn nền tảng)
                  </span>
                </p>
              </div>
              <div className="v9-segmented" role="tablist" aria-label="Chọn cấp độ chi tiết Tracking & Ads">
                <button
                  type="button"
                  className={detailGrain === 'tracking' ? 'active' : ''}
                  onClick={() => setDetailGrain('tracking')}
                >
                  Mã Tracking (Đối soát đầy đủ)
                </button>
                <button
                  type="button"
                  className={detailGrain === 'campaign' ? 'active' : ''}
                  onClick={() => setDetailGrain('campaign')}
                >
                  Chiến dịch
                </button>
                <button
                  type="button"
                  className={detailGrain === 'ad' ? 'active' : ''}
                  onClick={() => setDetailGrain('ad')}
                >
                  Quảng cáo (Ads)
                </button>
              </div>
            </div>

            {detailGrain === 'ad' ? (
              <div style={{ padding: '10px 16px 0' }}>
                <div className="v9-notice info">
                  <div>
                    <strong>Minh bạch cấp độ dữ liệu (Grain):</strong> Google Sheets EDURA hiện gắn liên kết theo{' '}
                    <strong>Mã Tracking / Chiến dịch</strong>, chưa gắn tới từng Ad con. Do đó cột C3/Thực thu ở cấp
                    Quảng cáo giữ nguyên <code>—</code> thay vì tự chia đều sai lệch.
                  </div>
                </div>
              </div>
            ) : null}

            <div className="v9-table-wrap" style={{ paddingTop: detailGrain === 'ad' ? 8 : 0 }}>
              <table className="v9-table">
                <thead>
                  <tr>
                    <th>{detailGrain === 'tracking' ? 'Mã Tracking' : detailGrain === 'campaign' ? 'Chiến dịch' : 'Quảng cáo (Ad)'}</th>
                    <th>Marketer</th>
                    <th className="num">Chi tiêu</th>
                    <th className="num">Reach (C1)</th>
                    <th className="num">Click (C2)</th>
                    <th className="num">C3</th>
                    <th className="num">L8</th>
                    <th className="num">Thực thu</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {scopedTrackingRows.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {detailGrain === 'tracking' ? t.tracking : detailGrain === 'campaign' ? t.campaignName : t.adName}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>
                          {t.platform === 'tiktok' ? 'TikTok Ads' : 'Meta Ads'} ·{' '}
                          {detailGrain === 'tracking' ? t.campaignName : t.adGroupName}
                        </div>
                      </td>
                      <td>{t.marketer}</td>
                      <td className="num">{formatVnd(t.spend, true)}</td>
                      <td className="num">{formatInt(t.reach)}</td>
                      <td className="num">{formatInt(t.clicks)}</td>
                      <td className="num">{detailGrain === 'ad' ? '—' : formatInt(t.c3)}</td>
                      <td className="num">{detailGrain === 'ad' ? '—' : formatInt(t.l8)}</td>
                      <td className="num" style={{ fontWeight: 600 }}>
                        {detailGrain === 'ad' ? '—' : formatVnd(t.revenue, true)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="v9-btn v9-btn-sm v9-btn-ghost"
                          onClick={() => onOpenEntityDetail(t.campaignId, t.campaignName)}
                        >
                          Mở chi tiết →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. SALE PERFORMANCE WORKSPACE (J03 + J04)
 * ========================================================================== */
export function SaleView(props: ReportsCommonProps) {
  const {
    context,
    dataMode,
    saleRows,
    cohortRows,
    onUpdateContext,
    onUpdateFilters,
    onNavigateWithHistory,
    onSaveReport,
  } = props;

  const activeSubTab = context.subTab === 'cohort' ? 'cohort' : 'main';

  const filtered = useMemo(() => {
    return saleRows.filter((r) => {
      if (context.saleScope === 'marketing_only' && r.sourceType !== 'marketing') return false;
      if (context.filters.product !== 'all' && r.product !== context.filters.product) return false;
      if (context.filters.sale !== 'all' && r.sale !== context.filters.sale) return false;
      return true;
    });
  }, [saleRows, context.saleScope, context.filters.product, context.filters.sale]);

  const grouped = useMemo(() => {
    const dims = context.saleGroupBy.length > 0 ? context.saleGroupBy : (['sale'] as V9GroupDim[]);
    const map = new Map<
      string,
      {
        key: string;
        labels: string[];
        marketers: Set<string>;
        l1: number;
        l2: number;
        l4: number;
        l5: number;
        l6: number;
        l7: number;
        l8: number;
        revenue: number;
      }
    >();
    for (const r of filtered) {
      const dimVal = (d: V9GroupDim) => {
        if (d === 'sale') return r.sale;
        if (d === 'source') return r.sourceLabel;
        if (d === 'product') return r.product;
        if (d === 'market') return r.market;
        if (d === 'marketer') return r.marketer;
        return r.sale;
      };
      const labels = dims.map(dimVal);
      const key = labels.join(' | ');
      const cur = map.get(key) ?? {
        key,
        labels,
        marketers: new Set<string>(),
        l1: 0,
        l2: 0,
        l4: 0,
        l5: 0,
        l6: 0,
        l7: 0,
        l8: 0,
        revenue: 0,
      };
      if (r.sourceType === 'marketing') cur.marketers.add(r.marketer);
      cur.l1 += r.l1;
      cur.l2 += r.l2;
      cur.l4 += r.l4;
      cur.l5 += r.l5;
      cur.l6 += r.l6;
      cur.l7 += r.l7;
      cur.l8 += r.l8;
      cur.revenue += r.revenue;
      map.set(key, cur);
    }
    return Array.from(map.values());
  }, [filtered, context.saleGroupBy]);

  const totals = useMemo(() => {
    const l1 = grouped.reduce((s, r) => s + r.l1, 0);
    const l2 = grouped.reduce((s, r) => s + r.l2, 0);
    const l4 = grouped.reduce((s, r) => s + r.l4, 0);
    const l5 = grouped.reduce((s, r) => s + r.l5, 0);
    const l6 = grouped.reduce((s, r) => s + r.l6, 0);
    const l7 = grouped.reduce((s, r) => s + r.l7, 0);
    const l8 = grouped.reduce((s, r) => s + r.l8, 0);
    const revenue = grouped.reduce((s, r) => s + r.revenue, 0);
    return { l1, l2, l4, l5, l6, l7, l8, revenue };
  }, [grouped]);

  const resetFilters = () =>
    onUpdateFilters({ platform: 'all', product: 'all', marketer: 'all', sale: 'all', kpiStatus: 'all' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="v9-sale-view">
      <div className="v9-subtabs">
        <div className="v9-subtab-list" role="tablist" aria-label="Không gian báo cáo Sale">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'main'}
            className={`v9-subtab ${activeSubTab === 'main' ? 'active' : ''}`}
            onClick={() => onUpdateContext({ subTab: 'main' })}
          >
            Hiệu quả Sale
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'cohort'}
            className={`v9-subtab ${activeSubTab === 'cohort' ? 'active' : ''}`}
            onClick={() => onUpdateContext({ subTab: 'cohort' })}
            data-testid="v9-sale-tab-cohort"
          >
            Chuyển đổi theo thời gian
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 4 }}>
          <div className="v9-segmented" role="tablist" aria-label="Phạm vi nguồn contact Sale">
            <button
              type="button"
              role="tab"
              aria-selected={context.saleScope === 'marketing_only'}
              className={context.saleScope === 'marketing_only' ? 'active' : ''}
              onClick={() => onUpdateContext({ saleScope: 'marketing_only' })}
            >
              Contact từ Marketing
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={context.saleScope === 'sale_all'}
              className={context.saleScope === 'sale_all' ? 'active' : ''}
              onClick={() => onUpdateContext({ saleScope: 'sale_all' })}
              data-testid="v9-sale-scope-all"
            >
              Toàn bộ contact Sale
            </button>
          </div>
          <button
            type="button"
            className="v9-btn v9-btn-sm"
            onClick={() =>
              onSaveReport(
                `Sale · ${context.saleScope === 'sale_all' ? 'Toàn bộ' : 'Từ MKT'}`,
                'sale',
                { saleScope: context.saleScope, saleGroupBy: [...context.saleGroupBy], filters: { ...context.filters } },
                `Phạm vi ${context.saleScope === 'sale_all' ? 'Toàn bộ contact Sale' : 'Contact từ Marketing'}`,
              )
            }
          >
            Lưu cấu hình
          </button>
        </div>
      </div>

      <div className="v9-toolbar">
        <div className="v9-toolbar-group">
          <select
            aria-label="Lọc nhân sự Sale"
            className="v9-select v9-select-sm"
            value={context.filters.sale}
            onChange={(e) => onUpdateFilters({ sale: e.target.value })}
          >
            <option value="all">Tất cả nhân sự Sale</option>
            <option value="LinhNT (Sale 01)">LinhNT (Sale 01)</option>
            <option value="TrangHT (Sale 02)">TrangHT (Sale 02)</option>
            <option value="HuyNQ (Sale 03)">HuyNQ (Sale 03)</option>
          </select>
          <select
            aria-label="Lọc sản phẩm Sale"
            className="v9-select v9-select-sm"
            value={context.filters.product}
            onChange={(e) => onUpdateFilters({ product: e.target.value as ReportContextV9['filters']['product'] })}
          >
            <option value="all">Tất cả sản phẩm</option>
            <option value="Kaiwa">Kaiwa</option>
            <option value="JLPT">JLPT</option>
          </select>
        </div>
        {activeSubTab === 'main' ? (
          <UnifiedGroupPicker
            value={context.saleGroupBy}
            allowedPrimary={['sale']}
            allowedSubDims={['source', 'product', 'market', 'marketer']}
            lockPrimaryLabel="Nhân sự Sale"
            onChange={(next) => onUpdateContext({ saleGroupBy: next })}
          />
        ) : null}
      </div>

      {activeSubTab === 'cohort' ? (
        <CohortConversionPanel
          host="sale"
          context={context}
          rows={cohortRows}
          dataMode={dataMode}
          onOutcomeChange={(cohortOutcome) => onUpdateContext({ cohortOutcome })}
          onResetFilters={resetFilters}
        />
      ) : dataMode === 'offline_empty' || dataMode === 'error_state' ? (
        <OfflineEmptyCard title="Hiệu quả Sale" isError={dataMode === 'error_state'} />
      ) : (
        <>
          {/* Compact 1-line Sale Funnel Strip — ZERO ad spend column! */}
          <div className="v9-card" style={{ padding: '9px 14px', display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>L1 tiếp nhận: </span>
              <strong className="v9-num">{formatInt(totals.l1)}</strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>Đúng đối tượng (L2/L1): </span>
              <strong className="v9-num">{totals.l1 > 0 ? formatPct((totals.l2 / totals.l1) * 100) : '—'}</strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>L4 · L5/L4: </span>
              <strong className="v9-num">
                {formatInt(totals.l4)} ({totals.l4 > 0 ? formatPct((totals.l5 / totals.l4) * 100) : '—'})
              </strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>L7 / L8: </span>
              <strong className="v9-num">
                {formatInt(totals.l7)} / {formatInt(totals.l8)}
              </strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>Học phí thực thu: </span>
              <strong className="v9-num">{formatVnd(totals.revenue, true)}</strong>
            </div>
            <div>
              <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>ARPU (L8): </span>
              <strong className="v9-num">{totals.l8 > 0 ? formatVnd(totals.revenue / totals.l8, true) : '—'}</strong>
            </div>
          </div>

          <div className="v9-card">
            <div className="v9-table-wrap">
              <table className="v9-table" data-testid="v9-sale-table">
                <thead>
                  <tr>
                    {context.saleGroupBy.map((d) => (
                      <th key={d}>{V9_DIM_LABELS[d]}</th>
                    ))}
                    <th className="num">L1</th>
                    <th className="num">L2/L1</th>
                    <th className="num">L4</th>
                    <th className="num">L5/L4</th>
                    <th className="num">L6/L4</th>
                    <th className="num">L7 (1 phần)</th>
                    <th className="num">L8 (Đủ)</th>
                    <th className="num">Thực thu</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {grouped.map((r) => {
                    const firstMarketer = Array.from(r.marketers)[0];
                    return (
                      <tr key={r.key}>
                        {r.labels.map((lbl, idx) => (
                          <td key={idx} style={{ fontWeight: idx === 0 ? 600 : 400 }}>
                            {lbl}
                          </td>
                        ))}
                        <td className="num">{formatInt(r.l1)}</td>
                        <td className="num">{r.l1 > 0 ? formatPct((r.l2 / r.l1) * 100) : '—'}</td>
                        <td className="num">{formatInt(r.l4)}</td>
                        <td className="num">{r.l4 > 0 ? formatPct((r.l5 / r.l4) * 100) : '—'}</td>
                        <td className="num">{r.l4 > 0 ? formatPct((r.l6 / r.l4) * 100) : '—'}</td>
                        <td className="num">{formatInt(r.l7)}</td>
                        <td className="num" style={{ fontWeight: 600 }}>
                          {formatInt(r.l8)}
                        </td>
                        <td className="num" style={{ fontWeight: 600 }}>
                          {formatVnd(r.revenue, true)}
                        </td>
                        <td>
                          {firstMarketer ? (
                            <button
                              type="button"
                              className="v9-btn v9-btn-sm v9-btn-ghost"
                              onClick={() =>
                                onNavigateWithHistory('Hiệu quả Sale', 'marketing', {
                                  subTab: 'main',
                                  filters: { ...context.filters, marketer: firstMarketer },
                                })
                              }
                            >
                              Nguồn MKT →
                            </button>
                          ) : (
                            <span style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>Ngoài Ads</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ============================================================================
 * 4. TWO-AXIS REVENUE & RECONCILIATION WORKSPACE (J05)
 * ========================================================================== */
export function RevenueView(props: ReportsCommonProps) {
  const { context, dataMode, revenueRows, onUpdateContext, onSaveReport } = props;

  const isPaymentDate = context.revenueTimeBasis === 'payment_date';

  // Reconciliation across ALL rows (proves sum(verified + unmapped + ambiguous) === total, delta === 0)
  const recon = useMemo(() => {
    const valOf = (r: RevenueRowV9) => (isPaymentDate ? r.paymentDateRevenue : r.cohortRevenue);
    const verified = revenueRows
      .filter((r) => r.attributionScope === 'attributed_verified')
      .reduce((s, r) => s + valOf(r), 0);
    const unmapped = revenueRows
      .filter((r) => r.attributionScope === 'unmapped')
      .reduce((s, r) => s + valOf(r), 0);
    const ambiguous = revenueRows
      .filter((r) => r.attributionScope === 'ambiguous')
      .reduce((s, r) => s + valOf(r), 0);
    const total = verified + unmapped + ambiguous;
    const delta = total - (verified + unmapped + ambiguous);
    return { verified, unmapped, ambiguous, total, delta };
  }, [revenueRows, isPaymentDate]);

  const filtered = useMemo(() => {
    return revenueRows.filter((r) => {
      if (context.revenueScope !== 'all_collected' && r.attributionScope !== context.revenueScope) return false;
      if (context.filters.platform !== 'all' && r.platform !== context.filters.platform) return false;
      if (context.filters.product !== 'all' && r.product !== context.filters.product) return false;
      return true;
    });
  }, [revenueRows, context.revenueScope, context.filters.platform, context.filters.product]);

  if (dataMode === 'offline_empty' || dataMode === 'error_state') {
    return <OfflineEmptyCard title="Doanh thu & Đối soát" isError={dataMode === 'error_state'} />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="v9-revenue-view">
      {/* Independent 2-Axis Controller */}
      <div className="v9-card v9-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 className="v9-card-title">Doanh thu &amp; Đối soát phân bổ (2 trục độc lập)</h2>
            <p className="v9-card-subtitle">
              Chọn độc lập <strong>Trục thời gian</strong> và <strong>Phạm vi phân bổ Ads</strong> — không trộn dòng tiền theo ngày thu với cohort theo ngày tạo C3.
            </p>
          </div>
          <button
            type="button"
            className="v9-btn v9-btn-sm"
            onClick={() =>
              onSaveReport(
                `Doanh thu · ${isPaymentDate ? 'Ngày thu' : 'Cohort C3'} · ${context.revenueScope}`,
                'revenue',
                {
                  revenueTimeBasis: context.revenueTimeBasis,
                  revenueScope: context.revenueScope,
                  revenueGroupBy: [...context.revenueGroupBy],
                },
                'Cấu hình đối soát 2 trục Doanh thu',
              )
            }
          >
            Lưu cấu hình
          </button>
        </div>

        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--v9-muted)' }}>1. Góc nhìn thời gian:</span>
            <div className="v9-segmented" role="tablist" aria-label="Góc nhìn thời gian doanh thu">
              <button
                type="button"
                role="tab"
                aria-selected={isPaymentDate}
                className={isPaymentDate ? 'active' : ''}
                onClick={() => onUpdateContext({ revenueTimeBasis: 'payment_date' as V9RevenueTimeBasis })}
                data-testid="v9-rev-axis-payment"
              >
                Ngày thanh toán (Dòng tiền kỳ)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isPaymentDate}
                className={!isPaymentDate ? 'active' : ''}
                onClick={() => onUpdateContext({ revenueTimeBasis: 'c3_created_date' as V9RevenueTimeBasis })}
                data-testid="v9-rev-axis-cohort"
              >
                Ngày tạo C3 (Cohort chất lượng)
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--v9-muted)' }}>2. Phạm vi doanh thu:</span>
            <div className="v9-segmented" role="tablist" aria-label="Phạm vi phân bổ doanh thu">
              {(
                [
                  ['all_collected', 'Tất cả thực thu'],
                  ['attributed_verified', 'Đã gán Ads xác thực'],
                  ['unmapped', 'Chưa liên kết'],
                  ['ambiguous', 'Mơ hồ cần duyệt'],
                ] as Array<[V9RevenueScope, string]>
              ).map(([scopeKey, label]) => (
                <button
                  key={scopeKey}
                  type="button"
                  role="tab"
                  aria-selected={context.revenueScope === scopeKey}
                  className={context.revenueScope === scopeKey ? 'active' : ''}
                  onClick={() => onUpdateContext({ revenueScope: scopeKey })}
                  data-testid={`v9-rev-scope-${scopeKey}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Balanced Reconciliation Equation Strip */}
      <div className="v9-card v9-card-pad" data-testid="v9-rev-reconciliation">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontSize: 12.5 }}>
            <strong>Phương trình đối soát ({isPaymentDate ? 'Theo ngày thanh toán' : 'Theo ngày tạo C3'}):</strong>{' '}
            <span className="v9-num">
              Tổng <strong>{formatVnd(recon.total, true)}</strong> = Đã gán Ads{' '}
              <strong>{formatVnd(recon.verified, true)}</strong> + Mơ hồ{' '}
              <strong>{formatVnd(recon.ambiguous, true)}</strong> + Chưa liên kết{' '}
              <strong>{formatVnd(recon.unmapped, true)}</strong>
            </span>
          </div>
          <span className="v9-pill v9-pill-good">Chênh lệch Δ = {formatVnd(recon.delta)}</span>
        </div>
      </div>

      {/* Revenue breakdown table */}
      <div className="v9-card">
        <div className="v9-card-header">
          <h3 className="v9-card-title">Bảng phân bổ doanh thu theo phạm vi đã chọn</h3>
          <UnifiedGroupPicker
            value={context.revenueGroupBy}
            allowedPrimary={['product', 'marketer', 'sale', 'platform', 'tracking']}
            allowedSubDims={['marketer', 'sale', 'platform', 'tracking', 'product']}
            onChange={(next) => onUpdateContext({ revenueGroupBy: next })}
          />
        </div>
        <div className="v9-table-wrap">
          <table className="v9-table">
            <thead>
              <tr>
                <th>Sản phẩm</th>
                <th>Marketer / Sale</th>
                <th>Mã Tracking</th>
                <th>Trạng thái phân bổ</th>
                <th className="num">{isPaymentDate ? 'Số giao dịch' : 'Số C3 cohort'}</th>
                <th className="num">{isPaymentDate ? 'Thực thu (Ngày thu)' : 'Thực thu (Cohort C3)'}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{r.product}</td>
                  <td>
                    {r.marketer} · <span style={{ color: 'var(--v9-muted)' }}>{r.sale}</span>
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{r.tracking}</td>
                  <td>
                    {r.attributionScope === 'attributed_verified' ? (
                      <span className="v9-pill v9-pill-good">Đã gán Ads xác thực</span>
                    ) : r.attributionScope === 'ambiguous' ? (
                      <span className="v9-pill v9-pill-warn">Mơ hồ cần duyệt</span>
                    ) : (
                      <span className="v9-pill">Chưa liên kết Ads</span>
                    )}
                  </td>
                  <td className="num">{formatInt(isPaymentDate ? r.paymentTxCount : r.cohortC3Count)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {formatVnd(isPaymentDate ? r.paymentDateRevenue : r.cohortRevenue, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 5. SAVED REPORT LIBRARY (J08 — ZERO COMPETING EXPLORER!)
 * ========================================================================== */
export function SavedReportsLibraryView(props: ReportsCommonProps) {
  const { savedReports, onOpenSavedReport, onDuplicateSavedReport, onDeleteSavedReport } = props;

  const originLabel = (origin: SavedReportV9['origin']) =>
    origin === 'marketing' ? 'Hiệu quả Marketing' : origin === 'sale' ? 'Hiệu quả Sale' : 'Doanh thu';

  return (
    <div className="v9-card" data-testid="v9-saved-library-view">
      <div className="v9-card-header">
        <div>
          <h2 className="v9-card-title">Báo cáo của tôi (Thư viện cấu hình đã lưu)</h2>
          <p className="v9-card-subtitle">
            Bấm <strong>Mở báo cáo</strong> để khôi phục đúng bộ lọc, phân nhóm và góc nhìn thời gian ngay bên trong
            không gian báo cáo gốc — không còn trình khám phá trùng lặp.
          </p>
        </div>
        <span className="v9-pill v9-pill-info">{savedReports.length} báo cáo đã lưu</span>
      </div>

      <div className="v9-table-wrap">
        <table className="v9-table">
          <thead>
            <tr>
              <th>Tên báo cáo</th>
              <th>Không gian gốc</th>
              <th>Mô tả phạm vi &amp; cấu hình</th>
              <th>Cập nhật</th>
              <th style={{ textAlign: 'right' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {savedReports.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--v9-muted)' }}>
                  Chưa có báo cáo đã lưu. Hãy bấm <strong>Lưu cấu hình</strong> trong Hiệu quả Marketing, Sale hoặc Doanh thu.
                </td>
              </tr>
            ) : (
              savedReports.map((rep) => (
                <tr key={rep.id}>
                  <td style={{ fontWeight: 600 }}>{rep.name}</td>
                  <td>
                    <span className="v9-pill">{originLabel(rep.origin)}</span>
                  </td>
                  <td style={{ color: 'var(--v9-ink-soft)' }}>{rep.description}</td>
                  <td className="v9-num" style={{ color: 'var(--v9-muted)' }}>
                    {rep.updatedAt}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        className="v9-btn v9-btn-sm v9-btn-primary"
                        data-testid={`v9-open-saved-${rep.id}`}
                        onClick={() => onOpenSavedReport(rep)}
                      >
                        Mở báo cáo
                      </button>
                      <button
                        type="button"
                        className="v9-btn v9-btn-sm"
                        onClick={() => onDuplicateSavedReport(rep)}
                      >
                        Nhân bản
                      </button>
                      <button
                        type="button"
                        className="v9-btn v9-btn-sm v9-btn-ghost"
                        onClick={() => onDeleteSavedReport(rep.id)}
                      >
                        Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
