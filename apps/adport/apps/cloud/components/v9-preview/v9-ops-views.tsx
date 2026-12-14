'use client';

import { useState } from 'react';
import {
  EDURA_GLOSSARY,
  V9_AREA_LABELS,
  formatInt,
  formatPct,
  formatVnd,
  type CreativeRowV9,
  type OptimizationIssueV9,
  type ReportContextV9,
  type TrackingDetailRowV9,
  type V9AdsLevel,
  type V9Area,
  type V9OptStage,
  type VaultHealthSnapshot,
} from './v9-preview-types';

/* ============================================================================
 * 1. ADS MANAGER & SINGLE-ENTITY DETAIL (J06)
 * ========================================================================== */
interface AdsManagerProps {
  context: ReportContextV9;
  dataMode: 'offline_empty' | 'error_state' | 'reconciled_snapshot' | 'live';
  trackingDetails: TrackingDetailRowV9[];
  vault: VaultHealthSnapshot;
  onUpdateContext: (patch: Partial<ReportContextV9>) => void;
  onUpdateFilters: (patch: Partial<ReportContextV9['filters']>) => void;
  onNavigateWithHistory: (label: string, area: V9Area, patch?: Partial<ReportContextV9>) => void;
}

export function AdsManagerView({
  context,
  dataMode,
  trackingDetails,
  vault,
  onUpdateContext,
  onUpdateFilters,
  onNavigateWithHistory,
}: AdsManagerProps) {
  const selectedEntity = context.selectedEntityId
    ? trackingDetails.find((t) => t.campaignId === context.selectedEntityId || t.adId === context.selectedEntityId)
    : null;

  const filtered = trackingDetails.filter((t) => {
    if (context.filters.platform !== 'all' && t.platform !== context.filters.platform) return false;
    if (context.filters.product !== 'all' && t.product !== context.filters.product) return false;
    return true;
  });

  if (selectedEntity) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="v9-entity-detail">
        <div className="v9-card v9-card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="v9-pill v9-pill-info">
                {selectedEntity.platform === 'tiktok' ? 'TikTok Ads' : 'Meta Ads'} · Chiến dịch
              </span>
              <code style={{ fontSize: 12, color: 'var(--v9-muted)' }}>ID: {selectedEntity.campaignId}</code>
            </div>
            <h2 style={{ margin: '6px 0 2px', fontSize: 17 }}>{selectedEntity.campaignName}</h2>
            <div style={{ fontSize: 12.5, color: 'var(--v9-muted)' }}>
              Marketer: <strong>{selectedEntity.marketer}</strong> · Sản phẩm: <strong>{selectedEntity.product}</strong> ·
              Mã Tracking liên kết: <code>{selectedEntity.tracking}</code>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="v9-btn v9-btn-sm"
              onClick={() => onUpdateContext({ selectedEntityId: null })}
            >
              ← Danh sách quảng cáo
            </button>
            <button
              type="button"
              className="v9-btn v9-btn-sm v9-btn-primary"
              onClick={() =>
                onNavigateWithHistory(selectedEntity.campaignName, 'optimization', {
                  optimizationStage: 'open',
                  selectedIssueId: 'iss-tiktok-c3',
                })
              }
            >
              Xem đề xuất tối ưu →
            </button>
          </div>
        </div>

        <div className="v9-kpi-strip">
          <div className="v9-kpi-cell">
            <div className="v9-kpi-label">Chi tiêu Ads</div>
            <div className="v9-kpi-value">{formatVnd(selectedEntity.spend, true)}</div>
          </div>
          <div className="v9-kpi-cell">
            <div className="v9-kpi-label">Reach (C1)</div>
            <div className="v9-kpi-value">{formatInt(selectedEntity.reach)}</div>
          </div>
          <div className="v9-kpi-cell">
            <div className="v9-kpi-label">Click (C2)</div>
            <div className="v9-kpi-value">{formatInt(selectedEntity.clicks)}</div>
          </div>
          <div className="v9-kpi-cell">
            <div className="v9-kpi-label">Contact (C3)</div>
            <div className="v9-kpi-value">{formatInt(selectedEntity.c3)}</div>
          </div>
          <div className="v9-kpi-cell">
            <div className="v9-kpi-label">Đóng đủ (L8)</div>
            <div className="v9-kpi-value">{formatInt(selectedEntity.l8)}</div>
          </div>
          <div className="v9-kpi-cell">
            <div className="v9-kpi-label">Thực thu liên kết</div>
            <div className="v9-kpi-value">{formatVnd(selectedEntity.revenue, true)}</div>
          </div>
        </div>

        <div className="v9-notice info">
          <div>
            <strong>Minh bạch phân bổ thực thể:</strong> Số liệu C3/L4/L8 và Thực thu hiển thị ở cấp{' '}
            <strong>Chiến dịch / Mã Tracking ({selectedEntity.tracking})</strong>. Các hành động thay đổi ngân sách hoặc
            tạm dừng đều ở chế độ chỉ đọc và chỉ cho phép thực hiện qua Trung tâm tối ưu sau khi Chủ sở hữu xác nhận.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="v9-ads-manager-view">
      <div className="v9-subtabs">
        <div className="v9-subtab-list" role="tablist" aria-label="Cấp độ phân cấp quảng cáo">
          {(
            [
              ['account', 'Tài khoản'],
              ['campaign', 'Chiến dịch'],
              ['ad_group', 'Nhóm quảng cáo'],
              ['ad', 'Quảng cáo (Ads)'],
            ] as Array<[V9AdsLevel, string]>
          ).map(([lvl, label]) => (
            <button
              key={lvl}
              type="button"
              role="tab"
              aria-selected={context.adsLevel === lvl}
              className={`v9-subtab ${context.adsLevel === lvl ? 'active' : ''}`}
              onClick={() => onUpdateContext({ adsLevel: lvl })}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, paddingBottom: 4 }}>
          <select
            aria-label="Lọc nền tảng quảng cáo"
            className="v9-select v9-select-sm"
            value={context.filters.platform}
            onChange={(e) => onUpdateFilters({ platform: e.target.value as ReportContextV9['filters']['platform'] })}
          >
            <option value="all">Meta Ads + TikTok Ads</option>
            <option value="tiktok">Chỉ TikTok Ads</option>
            <option value="meta">Chỉ Meta Ads</option>
          </select>
        </div>
      </div>

      {vault.adsConnections.some((c) => c.hasCoverageGap) ? (
        <div className="v9-notice">
          <div>
            <strong>Cảnh báo độ phủ tài khoản Meta Ads:</strong> Mới đồng bộ 1/6 tài khoản hoạt động. Mở{' '}
            <strong>Dữ liệu &amp; Kết nối</strong> để bật 5 tài khoản còn lại.
          </div>
          <button
            type="button"
            className="v9-btn v9-btn-sm"
            onClick={() => onNavigateWithHistory('Quản lý quảng cáo', 'data', { dataTab: 'sources' })}
          >
            Kiểm tra nguồn Meta →
          </button>
        </div>
      ) : null}

      {dataMode === 'offline_empty' || dataMode === 'error_state' ? (
        <div className="v9-card v9-card-pad" data-testid={dataMode === 'error_state' ? 'v9-error-state' : 'v9-offline-empty'}>
          <div className={`v9-notice ${dataMode === 'error_state' ? '' : 'neutral'}`}>
            {dataMode === 'error_state'
              ? 'Lỗi kết nối Data Engine (503 / Timeout) — không hiển thị dữ liệu mẫu.'
              : 'Data Engine đang tạm dừng — chưa thể truy vấn danh sách quảng cáo trực tiếp.'}
          </div>
        </div>
      ) : (
        <div className="v9-card">
          <div className="v9-table-wrap">
            <table className="v9-table">
              <thead>
                <tr>
                  <th>
                    {context.adsLevel === 'account'
                      ? 'Tài khoản quảng cáo'
                      : context.adsLevel === 'campaign'
                      ? 'Chiến dịch'
                      : context.adsLevel === 'ad_group'
                      ? 'Nhóm quảng cáo'
                      : 'Quảng cáo (Ad)'}
                  </th>
                  <th>Nền tảng</th>
                  <th className="num">Chi tiêu</th>
                  <th className="num">Hiển thị</th>
                  <th className="num">Reach (C1)</th>
                  <th className="num">Click (C2)</th>
                  <th className="num">C3</th>
                  <th className="num">Thực thu</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {context.adsLevel === 'account'
                          ? `${t.platform === 'tiktok' ? 'TK_EDURA_TT' : 'FB_EDURA_ACTIVE_01'} (${t.marketer})`
                          : context.adsLevel === 'campaign'
                          ? t.campaignName
                          : context.adsLevel === 'ad_group'
                          ? t.adGroupName
                          : t.adName}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>
                        Tracking: {t.tracking}
                      </div>
                    </td>
                    <td>{t.platform === 'tiktok' ? 'TikTok Ads' : 'Meta Ads'}</td>
                    <td className="num">{formatVnd(t.spend, true)}</td>
                    <td className="num">{formatInt(t.impressions)}</td>
                    <td className="num">{formatInt(t.reach)}</td>
                    <td className="num">{formatInt(t.clicks)}</td>
                    <td className="num">{context.adsLevel === 'ad' ? '—' : formatInt(t.c3)}</td>
                    <td className="num">{context.adsLevel === 'ad' ? '—' : formatVnd(t.revenue, true)}</td>
                    <td>
                      <button
                        type="button"
                        className="v9-btn v9-btn-sm v9-btn-ghost"
                        onClick={() => onUpdateContext({ selectedEntityId: t.campaignId })}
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
      )}
    </div>
  );
}

/* ============================================================================
 * 2. CREATIVES ANALYTICS (J06)
 * ========================================================================== */
export function CreativesView({
  creatives,
  dataMode,
  onOpenEntityDetail,
}: {
  creatives: CreativeRowV9[];
  dataMode: 'offline_empty' | 'error_state' | 'reconciled_snapshot' | 'live';
  onOpenEntityDetail: (entityId: string, label: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const toggle = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  if (dataMode === 'offline_empty' || dataMode === 'error_state') {
    return (
      <div className="v9-card v9-card-pad">
        <div className={`v9-notice ${dataMode === 'error_state' ? '' : 'neutral'}`}>
          {dataMode === 'error_state'
            ? 'Lỗi tải dữ liệu Nội dung quảng cáo (503 / Timeout).'
            : 'Data Engine đang tạm dừng — chưa có dữ liệu Nội dung quảng cáo trực tiếp.'}
        </div>
      </div>
    );
  }

  const compared = creatives.filter((c) => selectedIds.includes(c.id));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="v9-creatives-view">
      <div className="v9-card">
        <div className="v9-card-header">
          <div>
            <h2 className="v9-card-title">Nội dung quảng cáo (Creative Analytics)</h2>
            <p className="v9-card-subtitle">
              Chọn 2 mẫu sáng tạo trở lên để so sánh trực tiếp tỷ lệ giữ chân 3 giây (Thumbstop), CTR và C3.
            </p>
          </div>
          {selectedIds.length > 0 ? (
            <button type="button" className="v9-btn v9-btn-sm" onClick={() => setSelectedIds([])}>
              Bỏ chọn ({selectedIds.length})
            </button>
          ) : null}
        </div>
        <div className="v9-table-wrap">
          <table className="v9-table">
            <thead>
              <tr>
                <th style={{ width: 34 }} />
                <th>Mẫu sáng tạo</th>
                <th>Định dạng</th>
                <th className="num">Chi tiêu</th>
                <th className="num">CTR</th>
                <th className="num">Thumbstop 3s</th>
                <th className="num">C3 (Cấp chiến dịch)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {creatives.map((c) => (
                <tr key={c.id} className={selectedIds.includes(c.id) ? 'selected' : ''}>
                  <td>
                    <input type="checkbox" aria-label={`So sánh ${c.name}`} checked={selectedIds.includes(c.id)} onChange={() => toggle(c.id)} />
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{c.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>{c.campaignName}</div>
                  </td>
                  <td>
                    <span className="v9-pill">{c.format}</span>
                  </td>
                  <td className="num">{formatVnd(c.spend, true)}</td>
                  <td className="num">{formatPct(c.ctrPct, 2)}</td>
                  <td className="num">{c.thumbstopPct === null ? '—' : formatPct(c.thumbstopPct, 1)}</td>
                  <td className="num">{formatInt(c.c3)}</td>
                  <td>
                    <button
                      type="button"
                      className="v9-btn v9-btn-sm v9-btn-ghost"
                      onClick={() => onOpenEntityDetail(c.campaignId, c.campaignName)}
                    >
                      Chiến dịch →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {compared.length >= 2 ? (
        <div className="v9-card v9-card-pad">
          <h3 className="v9-card-title" style={{ marginBottom: 10 }}>
            So sánh trực tiếp ({compared.length} mẫu đã chọn)
          </h3>
          <div className="v9-grid-2">
            {compared.map((c) => (
              <div key={c.id} style={{ border: '1px solid var(--v9-border-soft)', borderRadius: 8, padding: 12 }}>
                <div style={{ fontWeight: 700 }}>{c.name}</div>
                <div style={{ fontSize: 12, color: 'var(--v9-muted)', marginBottom: 8 }}>
                  {c.platform === 'tiktok' ? 'TikTok Ads' : 'Meta Ads'} · {c.format}
                </div>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5 }}>
                  <span>Chi tiêu: <strong className="v9-num">{formatVnd(c.spend, true)}</strong></span>
                  <span>CTR: <strong className="v9-num">{formatPct(c.ctrPct, 2)}</strong></span>
                  <span>Thumbstop: <strong className="v9-num">{c.thumbstopPct === null ? '—' : formatPct(c.thumbstopPct, 1)}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ============================================================================
 * 3. UNIFIED OPTIMIZATION DECISION WORKLIST (J07 — ZERO MANUAL ENTITY ID INPUT!)
 * ========================================================================== */
interface OptimizationWorklistProps {
  context: ReportContextV9;
  issues: OptimizationIssueV9[];
  onUpdateContext: (patch: Partial<ReportContextV9>) => void;
  onTransitionIssue: (id: string, nextStage: V9OptStage, note: string) => void;
  onNavigateWithHistory: (label: string, area: V9Area, patch?: Partial<ReportContextV9>) => void;
}

export function OptimizationWorklistView({
  context,
  issues,
  onUpdateContext,
  onTransitionIssue,
  onNavigateWithHistory,
}: OptimizationWorklistProps) {
  const [previewShownFor, setPreviewShownFor] = useState<string | null>(null);

  const stageCounts: Record<V9OptStage, number> = {
    open: issues.filter((i) => i.stage === 'open').length,
    investigating: issues.filter((i) => i.stage === 'investigating').length,
    planned: issues.filter((i) => i.stage === 'planned').length,
    history: issues.filter((i) => i.stage === 'history').length,
  };

  const visibleIssues = issues.filter((i) => i.stage === context.optimizationStage);
  const selected =
    visibleIssues.find((i) => i.id === context.selectedIssueId) ?? visibleIssues[0] ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="v9-optimization-view">
      <div className="v9-subtabs">
        <div className="v9-subtab-list" role="tablist" aria-label="Giai đoạn xử lý Trung tâm tối ưu">
          {(
            [
              ['open', `Việc cần xử lý (${stageCounts.open})`],
              ['investigating', `Đang theo dõi (${stageCounts.investigating})`],
              ['planned', `Kế hoạch (${stageCounts.planned})`],
              ['history', `Lịch sử (${stageCounts.history})`],
            ] as Array<[V9OptStage, string]>
          ).map(([stage, label]) => (
            <button
              key={stage}
              type="button"
              role="tab"
              aria-selected={context.optimizationStage === stage}
              className={`v9-subtab ${context.optimizationStage === stage ? 'active' : ''}`}
              onClick={() => onUpdateContext({ optimizationStage: stage })}
              data-testid={`v9-opt-stage-${stage}`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="v9-pill" style={{ marginBottom: 4 }}>
          Chế độ ghi Ads: Chỉ đọc (V7-07 chờ quyền ghi nền tảng)
        </span>
      </div>

      <div className="v9-worklist">
        {/* Left: Prioritized queue */}
        <div className="v9-card">
          <div className="v9-card-header">
            <h2 className="v9-card-title">Hàng đợi quyết định</h2>
            <span style={{ fontSize: 12, color: 'var(--v9-muted)' }}>{visibleIssues.length} mục</span>
          </div>
          {visibleIssues.length === 0 ? (
            <div className="v9-card-pad" style={{ color: 'var(--v9-muted)', fontSize: 12.5 }}>
              Không có mục nào trong trạng thái này.
            </div>
          ) : (
            <div>
              {visibleIssues.map((iss) => {
                const active = selected?.id === iss.id;
                return (
                  <button
                    key={iss.id}
                    type="button"
                    className={`v9-issue-row ${active ? 'active' : ''}`}
                    style={{ width: '100%', textAlign: 'left', border: 0, cursor: 'pointer', background: active ? 'var(--v9-accent-soft)' : 'transparent' }}
                    onClick={() => onUpdateContext({ selectedIssueId: iss.id })}
                  >
                    <div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                        <span className={`v9-pill ${iss.category === 'ads' ? 'v9-pill-bad' : 'v9-pill-warn'}`}>
                          {iss.category === 'ads' ? 'Quảng cáo' : 'Chất lượng dữ liệu'}
                        </span>
                        <span className="v9-pill">{iss.platform === 'tiktok' ? 'TikTok Ads' : 'Meta Ads'}</span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--v9-ink)' }}>{iss.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--v9-muted)', marginTop: 3 }}>{iss.observedMetric}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Grounded Evidence + Bound Read-Only Action Preview (NO MANUAL ID INPUT!) */}
        <div className="v9-card v9-card-pad" data-testid="v9-opt-detail-pane">
          {!selected ? (
            <div style={{ color: 'var(--v9-muted)' }}>Chọn một mục bên trái để xem bằng chứng và hành động đề xuất.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 5 }}>
                    <span className={`v9-pill ${selected.severity === 'high' ? 'v9-pill-bad' : 'v9-pill-warn'}`}>
                      {selected.severity === 'high' ? 'Ưu tiên cao' : 'Ưu tiên trung bình'}
                    </span>
                    <span className="v9-pill">
                      Thực thể gắn sẵn: <strong>{selected.entityName}</strong>
                    </span>
                  </div>
                  <h3 style={{ margin: 0, fontSize: 15.5 }}>{selected.title}</h3>
                </div>
                <button
                  type="button"
                  className="v9-btn v9-btn-sm"
                  onClick={() =>
                    selected.category === 'data'
                      ? onNavigateWithHistory('Trung tâm tối ưu', 'data', {
                          dataTab: selected.actionType === 'review_tracking' ? 'tracking' : 'sources',
                        })
                      : onNavigateWithHistory('Trung tâm tối ưu', 'marketing', {
                          subTab: 'main',
                          filters: { ...context.filters, ...selected.drillFilter },
                        })
                  }
                >
                  {selected.category === 'data' ? 'Mở Dữ liệu & Kết nối →' : 'Kiểm chứng tại Báo cáo Marketing →'}
                </button>
              </div>

              <p style={{ margin: 0, color: 'var(--v9-ink-soft)', fontSize: 13 }}>{selected.summary}</p>

              <div className="v9-grid-2">
                <div style={{ padding: 10, background: 'var(--v9-surface-subtle)', borderRadius: 8, border: '1px solid var(--v9-border-soft)' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--v9-muted)', fontWeight: 600 }}>Bằng chứng đo được</div>
                  <div style={{ fontWeight: 700, marginTop: 3 }}>{selected.observedMetric}</div>
                  <div style={{ fontSize: 12, color: 'var(--v9-muted)', marginTop: 2 }}>{selected.targetMetric}</div>
                </div>
                <div style={{ padding: 10, background: 'var(--v9-surface-subtle)', borderRadius: 8, border: '1px solid var(--v9-border-soft)' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--v9-muted)', fontWeight: 600 }}>Độ phủ &amp; điều kiện an toàn</div>
                  <div style={{ fontSize: 12.5, marginTop: 3 }}>{selected.coverageNote}</div>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--v9-muted)' }}>Nguyên nhân nghi ngờ</div>
                <div style={{ fontSize: 13, marginTop: 2 }}>{selected.suspectedCause}</div>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--v9-muted)' }}>Hành động khuyến nghị</div>
                <div style={{ fontSize: 13, marginTop: 2, fontWeight: 600 }}>{selected.recommendedAction}</div>
              </div>

              {/* Bound Read-Only Action Preview — ZERO manual Entity ID text field */}
              <div style={{ borderTop: '1px solid var(--v9-border-soft)', paddingTop: 12 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="v9-btn v9-btn-primary"
                    data-testid="v9-opt-preview-action-btn"
                    onClick={() => setPreviewShownFor(selected.id)}
                  >
                    Xem trước hành động (Chỉ đọc)
                  </button>
                  {selected.stage !== 'investigating' ? (
                    <button
                      type="button"
                      className="v9-btn"
                      onClick={() => onTransitionIssue(selected.id, 'investigating', 'Chuyển sang Đang theo dõi')}
                    >
                      Chuyển Đang theo dõi
                    </button>
                  ) : null}
                  {selected.stage !== 'planned' ? (
                    <button
                      type="button"
                      className="v9-btn"
                      data-testid="v9-opt-plan-btn"
                      onClick={() => onTransitionIssue(selected.id, 'planned', 'Đưa vào Kế hoạch xử lý')}
                    >
                      Đưa vào Kế hoạch
                    </button>
                  ) : null}
                  {selected.stage !== 'history' ? (
                    <button
                      type="button"
                      className="v9-btn v9-btn-ghost"
                      onClick={() => onTransitionIssue(selected.id, 'history', 'Đã lưu vào lịch sử xử lý')}
                    >
                      Đánh dấu xong / Bỏ qua
                    </button>
                  ) : null}
                </div>

                {previewShownFor === selected.id ? (
                  <div className="v9-notice info" style={{ marginTop: 10 }} data-testid="v9-opt-bound-preview">
                    <div>
                      <strong>Bản xem trước hành động gắn tự động theo thực thể (Không nhập mã ID thủ công):</strong>
                      <div style={{ marginTop: 4 }}>
                        • Đối tượng đích: <strong>{selected.entityName}</strong> (<code>{selected.entityId}</code> · Cấp:{' '}
                        <strong>{selected.entityLevel}</strong>)
                        <br />• Hành động dự kiến: <strong>{selected.recommendedAction}</strong>
                        <br />• Trạng thái thực thi: <strong>Chỉ xem trước — Chưa gửi lệnh thay đổi tới nền tảng</strong>{' '}
                        (do cổng <code>V7-07</code> giữ mặc định chỉ đọc).
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. UNIFIED VIETNAMESE DATA & CONNECTIONS (J09 — REAL VAULT STATUS!)
 * ========================================================================== */
export function DataAndConnectionsView({
  context,
  vault,
  onUpdateContext,
}: {
  context: ReportContextV9;
  vault: VaultHealthSnapshot;
  onUpdateContext: (patch: Partial<ReportContextV9>) => void;
}) {
  const tabs: Array<[ReportContextV9['dataTab'], string]> = [
    ['sources', 'Nguồn dữ liệu'],
    ['sync', 'Đồng bộ'],
    ['catalog', 'Danh mục chuẩn'],
    ['tracking', 'Đối soát Tracking'],
    ['quality', 'Chất lượng dữ liệu'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="v9-data-admin-view">
      <div className="v9-subtabs">
        <div className="v9-subtab-list" role="tablist" aria-label="Quản trị Dữ liệu và Kết nối">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={context.dataTab === key}
              className={`v9-subtab ${context.dataTab === key ? 'active' : ''}`}
              onClick={() => onUpdateContext({ dataTab: key })}
            >
              {label}
            </button>
          ))}
        </div>
        <span className={`v9-pill ${vault.engineReachable ? 'v9-pill-good' : 'v9-pill-warn'}`} style={{ marginBottom: 4 }}>
          {vault.engineReachable ? 'Data Engine: Đang chạy' : 'Data Engine: Tạm dừng (Docker đã tắt)'}
        </span>
      </div>

      {context.dataTab === 'sources' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {vault.workspaceScopeNote ? (
            <div className="v9-notice info">{vault.workspaceScopeNote}</div>
          ) : null}
          <div className="v9-grid-2">
          <div className="v9-card">
            <div className="v9-card-header">
              <div>
                <h2 className="v9-card-title">Nền tảng quảng cáo (Meta Ads &amp; TikTok Ads)</h2>
                <p className="v9-card-subtitle">
                  Đọc trực tiếp theo phạm vi workspace hiện tại — hợp nhất 100% tiếng Việt, không còn trang kết nối tiếng Anh rời rạc.
                </p>
              </div>
            </div>
            <div>
              {vault.adsConnections.length === 0 ? (
                <div className="v9-card-pad" style={{ color: 'var(--v9-muted)' }}>
                  Chưa phát hiện kết nối MCP Meta/TikTok gắn với workspace hiện tại.
                </div>
              ) : (
                vault.adsConnections.map((conn) => (
                  <div key={conn.platform} className="v9-issue-row">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{conn.label}</strong>
                        <span className={`v9-pill ${conn.hasCoverageGap ? 'v9-pill-warn' : 'v9-pill-good'}`}>
                          {conn.hasCoverageGap
                            ? `Thiếu độ phủ (${conn.syncedAccounts}/${conn.activeAccounts} TK · ${conn.blockedAccounts} bị chặn MCP)`
                            : `Đủ độ phủ (${conn.syncedAccounts}/${conn.activeAccounts} TK)`}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--v9-muted)', marginTop: 3 }}>
                        {conn.coverageNote}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--v9-muted)', marginTop: 2 }}>
                        Chiến dịch đã đồng bộ: <strong>{formatInt(conn.campaignsSynced)}</strong> · Dòng chỉ số ngày:{' '}
                        <strong>{formatInt(conn.dailyRows)}</strong>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="v9-card">
            <div className="v9-card-header">
              <div>
                <h2 className="v9-card-title">Nguồn nghiệp vụ Google Sheets EDURA</h2>
                <p className="v9-card-subtitle">Dán URL → Xác minh → Tự động đồng bộ theo chu kỳ 1–5 phút</p>
              </div>
              <span className={`v9-pill ${vault.googleSheets.hasServiceAccount ? 'v9-pill-good' : 'v9-pill-warn'}`}>
                {vault.googleSheets.hasServiceAccount ? 'Đã cấu hình Service Account' : 'Chưa cấu hình JSON'}
              </span>
            </div>
            <div>
              {vault.googleSheets.sources.length === 0 ? (
                <div className="v9-card-pad" style={{ color: 'var(--v9-muted)' }}>
                  Chưa có URL Google Sheets nào được lưu trong kho cục bộ.
                </div>
              ) : (
                vault.googleSheets.sources.map((src) => (
                  <div key={src.templateCode} className="v9-issue-row">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong>{src.name}</strong>
                        <span className="v9-pill">{src.templateCode}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--v9-muted)', marginTop: 3 }}>
                        Chu kỳ tự động: {src.syncIntervalMinutes} phút · Trạng thái gần nhất: <strong>{src.lastStatus}</strong>
                      </div>
                    </div>
                    <span className={`v9-pill ${src.enabled ? 'v9-pill-good' : ''}`}>
                      {src.enabled ? 'Đang bật' : 'Tạm tắt'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
          </div>

          {vault.accountMatrix.length > 0 ? (
            <div className="v9-card" data-testid="v9-account-coverage-matrix">
              <div className="v9-card-header">
                <div>
                  <h3 className="v9-card-title">Ma trận kiểm toán độ phủ tài khoản quảng cáo ({vault.accountMatrix.length} tài khoản)</h3>
                  <p className="v9-card-subtitle">
                    Phân biệt rõ tài khoản đã đồng bộ có chi tiêu, đồng bộ 0 đ, bị chặn giới hạn Meta MCP rollout và chưa kích hoạt hợp đồng.
                  </p>
                </div>
              </div>
              <div className="v9-table-wrap">
                <table className="v9-table">
                  <thead>
                    <tr>
                      <th>Nền tảng</th>
                      <th>Tài khoản (ID)</th>
                      <th>Trạng thái gốc</th>
                      <th>MCP / Truy vấn</th>
                      <th className="num">Chi tiêu 30 ngày</th>
                      <th>Phân loại &amp; Nguyên nhân</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vault.accountMatrix.map((acc) => (
                      <tr key={`${acc.platform}-${acc.accountId}`}>
                        <td>{acc.platform === 'meta' ? 'Meta Ads' : 'TikTok Ads'}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{acc.accountName}</div>
                          <code style={{ fontSize: 11, color: 'var(--v9-muted)' }}>{acc.accountId}</code>
                        </td>
                        <td>{acc.status}</td>
                        <td>
                          {acc.category === 'blocked_provider_mcp' ? (
                            <span className="v9-pill v9-pill-bad">Chặn MCP rollout</span>
                          ) : acc.category === 'inactive_provider' ? (
                            <span className="v9-pill">Chưa hoạt động</span>
                          ) : acc.category === 'synced_with_spend' ? (
                            <span className="v9-pill v9-pill-good">Đã đồng bộ (Có chi tiêu)</span>
                          ) : (
                            <span className="v9-pill v9-pill-info">Đã đồng bộ (0 đ)</span>
                          )}
                        </td>
                        <td className="num">{acc.spend30d === null ? '—' : formatVnd(acc.spend30d, true)}</td>
                        <td style={{ fontSize: 12, color: 'var(--v9-ink-soft)' }}>{acc.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : context.dataTab === 'tracking' ? (
        <div className="v9-card v9-card-pad">
          <h3 className="v9-card-title" style={{ marginBottom: 8 }}>Đối soát liên kết Tracking &amp; Quảng cáo</h3>
          <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--v9-muted)' }}>
            Ưu tiên khớp chính xác theo Ad ID và Mã Tracking đã xác nhận. Doanh thu chưa liên kết (146 tr đ) và mơ hồ
            (198,5 tr đ) luôn giữ tách biệt, không tự gán ép vào chiến dịch.
          </p>
          <div className="v9-kpi-strip" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <div className="v9-kpi-cell">
              <div className="v9-kpi-label">Đã gán Ads xác thực</div>
              <div className="v9-kpi-value">793,50 tr đ</div>
            </div>
            <div className="v9-kpi-cell">
              <div className="v9-kpi-label">Mơ hồ cần duyệt</div>
              <div className="v9-kpi-value">198,50 tr đ</div>
            </div>
            <div className="v9-kpi-cell">
              <div className="v9-kpi-label">Chưa gắn mã tracking</div>
              <div className="v9-kpi-value">146,00 tr đ</div>
            </div>
            <div className="v9-kpi-cell">
              <div className="v9-kpi-label">Chênh lệch đối soát</div>
              <div className="v9-kpi-value">0 đ</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="v9-card v9-card-pad">
          <h3 className="v9-card-title" style={{ marginBottom: 6 }}>
            {tabs.find((t) => t[0] === context.dataTab)?.[1]}
          </h3>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--v9-muted)' }}>
            Không gian quản trị thống nhất V9.0 hợp nhất toàn bộ chẩn đoán đồng bộ, chuẩn hóa danh mục nhân sự/sản phẩm
            và cảnh báo chất lượng dữ liệu vào một nơi duy nhất (không còn tách rời giữa <code>/connections</code>,{' '}
            <code>/sources</code> và <code>/sync</code>).
          </p>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 5. SETTINGS (J09 — 100% VIETNAMESE, HONEST LOCALE POLICY)
 * ========================================================================== */
export function SettingsView({
  context,
  vault,
  onUpdateContext,
}: {
  context: ReportContextV9;
  vault: VaultHealthSnapshot;
  onUpdateContext: (patch: Partial<ReportContextV9>) => void;
}) {
  const tabs: Array<[ReportContextV9['settingsTab'], string]> = [
    ['general', 'Chung'],
    ['kpi', 'KPI mục tiêu'],
    ['ai', 'Nhà cung cấp AI'],
    ['rules', 'Quy tắc tự động'],
    ['reports', 'Tùy chọn báo cáo'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="v9-settings-view">
      <div className="v9-subtabs">
        <div className="v9-subtab-list" role="tablist" aria-label="Cài đặt hệ thống">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={context.settingsTab === key}
              className={`v9-subtab ${context.settingsTab === key ? 'active' : ''}`}
              onClick={() => onUpdateContext({ settingsTab: key })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="v9-card v9-card-pad">
        {context.settingsTab === 'general' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h3 className="v9-card-title">Cấu hình chung (Nội bộ · 1 Chủ sở hữu)</h3>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '210px 1fr', rowGap: 8, fontSize: 13 }}>
              <dt style={{ color: 'var(--v9-muted)' }}>Ngôn ngữ mặc định</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>
                Tiếng Việt (100%) — tạm ẩn nút EN bán phần; giữ nguyên kiến trúc localization (<code>lib/i18n/</code>) để bổ sung tiếng Anh sau này
              </dd>
              <dt style={{ color: 'var(--v9-muted)' }}>Chính sách dữ liệu</dt>
              <dd style={{ margin: 0 }}>Chỉ dữ liệu thật — tuyệt đối không chèn dữ liệu mẫu vào luồng sản xuất</dd>
              <dt style={{ color: 'var(--v9-muted)' }}>Quyền ghi nền tảng Ads</dt>
              <dd style={{ margin: 0 }}>Chỉ đọc (Read-only) mặc định; mọi thay đổi live cần Chủ sở hữu xác nhận</dd>
            </dl>
          </div>
        ) : context.settingsTab === 'ai' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h3 className="v9-card-title">Trung tâm Nhà cung cấp AI (Chủ sở hữu kiểm soát)</h3>
            <div style={{ fontSize: 13 }}>
              Hồ sơ đang kích hoạt:{' '}
              <strong>{vault.aiHub.activeProfileName ?? 'Chưa kích hoạt hồ sơ AI'}</strong> ({vault.aiHub.enabledCount}/
              {vault.aiHub.providerCount} hồ sơ đang bật).
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--v9-muted)' }}>
              Khóa API được mã hóa phía máy chủ, không lộ ra trình duyệt và không tự dùng khóa môi trường phát triển.
            </p>
          </div>
        ) : (
          <div>
            <h3 className="v9-card-title" style={{ marginBottom: 6 }}>
              {tabs.find((t) => t[0] === context.settingsTab)?.[1]}
            </h3>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--v9-muted)' }}>
              Giữ gọn chỉ các thiết lập nghiệp vụ EDURA cần thiết (KPI Giá C3/PL theo sản phẩm, quy tắc cảnh báo xác
              định, và tùy chọn hiển thị báo cáo mặc định).
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 6. METRIC GLOSSARY MODAL & CONTEXTUAL COPILOT DRAWER
 * ========================================================================== */
export function GlossaryModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Từ điển chỉ số EDURA"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'rgba(15, 23, 42, 0.4)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="v9-card"
        style={{ width: 'min(760px, 100%)', maxHeight: '82vh', overflow: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="v9-card-header">
          <div>
            <h2 className="v9-card-title">Từ điển chỉ số chuẩn EDURA</h2>
            <p className="v9-card-subtitle">Nguồn chính thức cho từng chỉ số nhằm tránh hiểu nhầm hoặc cộng trùng nguồn</p>
          </div>
          <button type="button" className="v9-btn v9-btn-sm" onClick={onClose}>
            Đóng
          </button>
        </div>
        <div className="v9-table-wrap">
          <table className="v9-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Tên gọi</th>
                <th>Nguồn chính</th>
                <th>Định nghĩa nghiệp vụ</th>
              </tr>
            </thead>
            <tbody>
              {EDURA_GLOSSARY.map((item) => (
                <tr key={item.code}>
                  <td style={{ fontWeight: 700 }}>{item.code}</td>
                  <td style={{ fontWeight: 600 }}>{item.name}</td>
                  <td>
                    <span className="v9-pill">{item.source}</span>
                  </td>
                  <td>{item.definition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ContextualCopilotDrawer({
  context,
  vault,
  messages,
  onSend,
  onClose,
}: {
  context: ReportContextV9;
  vault: VaultHealthSnapshot;
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
  onSend: (prompt: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState('');

  const quickPrompts = [
    `Tóm tắt điểm bất thường ở màn ${V9_AREA_LABELS[context.area]}`,
    'Tại sao Giá C3 Meta đang thấp bất thường (5.033 đ)?',
    'Chiến dịch TikTok nào cần ưu tiên tối ưu hôm nay?',
  ];

  return (
    <aside className="v9-copilot-drawer" aria-label="Trợ lý MarCom AI theo ngữ cảnh" data-testid="v9-copilot-drawer">
      <div className="v9-card-header">
        <div>
          <strong style={{ fontSize: 13.5 }}>MarCom AI Agent</strong>
          <div style={{ fontSize: 11.5, color: 'var(--v9-muted)' }}>
            Ngữ cảnh: <strong>{V9_AREA_LABELS[context.area]}</strong>
            {context.selectedMarketingKeys.length > 0 ? ` · ${context.selectedMarketingKeys.length} dòng chọn` : ''}
          </div>
        </div>
        <button type="button" className="v9-btn v9-btn-sm v9-btn-ghost" onClick={onClose}>
          ✕
        </button>
      </div>

      <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--v9-border-soft)', background: 'var(--v9-surface-subtle)', fontSize: 11.5 }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Trạng thái ngữ cảnh &amp; AI:</div>
        <div>
          • Bộ lọc đang áp dụng: Kênh <strong>{context.filters.platform}</strong> · SP{' '}
          <strong>{context.filters.product}</strong>
        </div>
        <div>
          • Kết nối AI: <strong>{vault.aiHub.activeProfileName ?? 'Chưa kết nối LLM live'}</strong>{' '}
          (trong bản xem trước V9.0 chỉ phản hồi tóm tắt ngữ cảnh cục bộ, không gọi lệnh ghi)
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 12, color: 'var(--v9-muted)' }}>Gợi ý nhanh theo màn hình hiện tại:</div>
            {quickPrompts.map((p) => (
              <button
                key={p}
                type="button"
                className="v9-btn"
                style={{ height: 'auto', padding: '7px 10px', textAlign: 'left', whiteSpace: 'normal', justifyContent: 'flex-start' }}
                onClick={() => onSend(p)}
              >
                {p}
              </button>
            ))}
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                fontSize: 12.5,
                background: m.role === 'user' ? 'var(--v9-accent-soft)' : 'var(--v9-surface-subtle)',
                border: `1px solid ${m.role === 'user' ? 'var(--v9-accent-border)' : 'var(--v9-border-soft)'}`,
                whiteSpace: 'pre-line',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 3, color: 'var(--v9-muted)' }}>
                {m.role === 'user' ? 'Bạn' : 'MarCom AI (Tóm tắt ngữ cảnh xem trước)'}
              </div>
              {m.text}
            </div>
          ))
        )}
      </div>

      <form
        style={{ padding: 10, borderTop: '1px solid var(--v9-border-soft)', display: 'flex', gap: 6 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          onSend(draft.trim());
          setDraft('');
        }}
      >
        <input
          type="text"
          className="v9-input"
          style={{ flex: 1 }}
          placeholder="Đặt câu hỏi theo ngữ cảnh đang xem..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="v9-btn v9-btn-primary">
          Gửi
        </button>
      </form>
    </aside>
  );
}
