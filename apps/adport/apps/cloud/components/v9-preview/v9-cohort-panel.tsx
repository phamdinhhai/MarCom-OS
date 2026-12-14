'use client';

import {
  formatInt,
  formatPct,
  type CohortWeekRowV9,
  type ReportContextV9,
  type V9CohortOutcome,
} from './v9-preview-types';

interface CohortConversionPanelProps {
  host: 'marketing' | 'sale';
  context: ReportContextV9;
  rows: CohortWeekRowV9[];
  dataMode: 'offline_empty' | 'error_state' | 'reconciled_snapshot' | 'live';
  onOutcomeChange: (outcome: V9CohortOutcome) => void;
  onResetFilters: () => void;
}

function heatStyle(val: number | null) {
  if (val === null) return undefined;
  if (val >= 7.5) return { background: '#1d4ed8', color: '#ffffff' };
  if (val >= 5.0) return { background: '#60a5fa', color: '#0f172a' };
  if (val >= 2.5) return { background: '#bfdbfe', color: '#1e3a8a' };
  return { background: '#eff6ff', color: '#1e40af' };
}

export function CohortConversionPanel({
  host,
  context,
  rows,
  dataMode,
  onOutcomeChange,
  onResetFilters,
}: CohortConversionPanelProps) {
  const filtered = rows.filter((r) => {
    if (context.filters.platform !== 'all' && r.platform !== context.filters.platform) return false;
    if (context.filters.product !== 'all' && r.product !== context.filters.product) return false;
    if (context.filters.marketer !== 'all' && r.marketer !== context.filters.marketer) return false;
    if (context.filters.sale !== 'all' && r.sale !== context.filters.sale) return false;
    return true;
  });

  const isPaidAny = context.cohortOutcome === 'paid_any';
  const denomLabel = host === 'marketing' ? 'C3 (Contact MKT)' : 'L1 (Contact Sale)';
  const avgTestDays =
    filtered.length > 0
      ? (filtered.reduce((s, r) => s + r.medianDaysToTest, 0) / filtered.length).toFixed(1).replace('.', ',')
      : '—';
  const avgPayDays =
    filtered.length > 0
      ? (filtered.reduce((s, r) => s + r.medianDaysToPay, 0) / filtered.length).toFixed(1).replace('.', ',')
      : '—';

  const activeFilterSummary: string[] = [];
  if (context.filters.platform !== 'all') {
    activeFilterSummary.push(`Kênh: ${context.filters.platform === 'meta' ? 'Meta Ads' : 'TikTok Ads'}`);
  }
  if (context.filters.product !== 'all') activeFilterSummary.push(`Sản phẩm: ${context.filters.product}`);
  if (context.filters.marketer !== 'all') activeFilterSummary.push(`MKT: ${context.filters.marketer}`);
  if (context.filters.sale !== 'all') activeFilterSummary.push(`Sale: ${context.filters.sale}`);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid={`v9-cohort-panel-${host}`}>
      <div className="v9-card">
        <div className="v9-card-header">
          <div>
            <h2 className="v9-card-title">Chuyển đổi theo thời gian (Cohort D1 – D30)</h2>
            <p className="v9-card-subtitle">
              Đo tỷ lệ contact phát sinh kết quả sau 1, 3, 7, 14 và 30 ngày kể từ ngày tạo {host === 'marketing' ? 'C3' : 'L1'}.
              Đang kế thừa nguyên bộ lọc từ {host === 'marketing' ? 'Hiệu quả Marketing' : 'Hiệu quả Sale'}.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="v9-segmented" role="tablist" aria-label="Chọn đích chuyển đổi cohort">
              <button
                type="button"
                role="tab"
                aria-selected={isPaidAny}
                className={isPaidAny ? 'active' : ''}
                onClick={() => onOutcomeChange('paid_any')}
              >
                Đã phát sinh thanh toán (Paid-any)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isPaidAny}
                className={!isPaidAny ? 'active' : ''}
                onClick={() => onOutcomeChange('full_l8')}
              >
                Đóng đủ học phí (L8)
              </button>
            </div>
          </div>
        </div>

        <div className="v9-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="v9-chip-bar">
              <span className="v9-pill v9-pill-info">
                Đích đo: {isPaidAny ? 'Paid-any (L7 + L8)' : 'Chỉ khách đóng đủ L8'}
              </span>
              {activeFilterSummary.length > 0 ? (
                activeFilterSummary.map((txt) => (
                  <span key={txt} className="v9-chip">
                    {txt}
                  </span>
                ))
              ) : (
                <span className="v9-pill">Phạm vi: Toàn bộ bộ lọc hiện tại</span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 14, fontSize: 12.5, color: 'var(--v9-ink-soft)' }}>
              <span>
                Trung vị {host === 'marketing' ? 'C3' : 'L1'} → L4: <strong className="v9-num">{avgTestDays} ngày</strong>
              </span>
              <span>
                Trung vị {host === 'marketing' ? 'C3' : 'L1'} → Thanh toán: <strong className="v9-num">{avgPayDays} ngày</strong>
              </span>
            </div>
          </div>

          {dataMode === 'offline_empty' || dataMode === 'error_state' ? (
            <div className={`v9-notice ${dataMode === 'error_state' ? '' : 'neutral'}`}>
              <div>
                <strong>
                  {dataMode === 'error_state'
                    ? 'Lỗi tải dữ liệu Cohort (503 / Timeout).'
                    : 'Chưa có dữ liệu trực tiếp do MarCom Data Engine đang tạm dừng.'}
                </strong>{' '}
                Hệ thống không tự chèn dữ liệu giả khi gặp lỗi hoặc offline.
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="v9-notice neutral">
              <div>Không có nhóm cohort nào khớp bộ lọc đang chọn.</div>
              <button type="button" className="v9-btn v9-btn-sm" onClick={onResetFilters}>
                Xóa bộ lọc
              </button>
            </div>
          ) : (
            <div className="v9-table-wrap">
              <table className="v9-table">
                <thead>
                  <tr>
                    <th>Tuần tạo {host === 'marketing' ? 'C3' : 'L1'}</th>
                    <th>Phạm vi</th>
                    <th className="num">{denomLabel}</th>
                    <th className="num">D1</th>
                    <th className="num">D3</th>
                    <th className="num">D7</th>
                    <th className="num">D14</th>
                    <th className="num">D30</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((row) => {
                    const cells = isPaidAny
                      ? [row.d1Paid, row.d3Paid, row.d7Paid, row.d14Paid, row.d30Paid]
                      : [row.d1L8, row.d3L8, row.d7L8, row.d14L8, row.d30L8];
                    return (
                      <tr key={`${row.weekLabel}-${row.marketer}`}>
                        <td style={{ fontWeight: 600 }}>{row.weekLabel}</td>
                        <td style={{ color: 'var(--v9-muted)' }}>
                          {row.product} · {row.platform === 'meta' ? 'Meta' : 'TikTok'} · {host === 'marketing' ? row.marketer : row.sale}
                        </td>
                        <td className="num" style={{ fontWeight: 600 }}>
                          {formatInt(host === 'marketing' ? row.c3 : row.l1)}
                        </td>
                        {cells.map((val, idx) => (
                          <td key={idx} className="num">
                            {val === null ? (
                              <span
                                className="v9-heat v9-heat-immature"
                                title="Cohort chưa đủ số ngày quan sát — không hiển thị 0%"
                              >
                                Chưa đủ tuổi
                              </span>
                            ) : (
                              <span className="v9-heat" style={heatStyle(val)}>
                                {formatPct(val, 1)}
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ fontSize: 12, color: 'var(--v9-muted)' }}>
            Lưu ý chuẩn nghiệp vụ EDURA: Ô <strong>Chưa đủ tuổi</strong> biểu thị tuần tạo contact chưa trôi qua đủ
            mốc D7/D14/D30 tính đến ngày đối soát, tuyệt đối không quy về 0%. Paid-any (đã phát sinh thanh toán) luôn
            tách biệt khỏi L8 (đóng đủ học phí).
          </div>
        </div>
      </div>
    </div>
  );
}
