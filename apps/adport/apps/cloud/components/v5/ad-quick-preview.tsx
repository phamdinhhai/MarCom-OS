'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { formatMetricValue } from '@/lib/cloud/ads-metric-catalog';
import { buildReportHref } from '@/lib/cloud/business-report';
import { PlatformBadge } from './ads-ui-primitives';

export interface QuickPreviewAd {
  provider: string;
  entityLevel: string;
  entityId: string;
  name: string;
  accountName?: string | null;
  campaignName?: string | null;
  marketerCode?: string | null;
  pageCode?: string | null;
  spend?: number | null;
  reach?: number | null;
  clicks?: number | null;
  impressions?: number | null;
  ctr?: number | null;
  cpc?: number | null;
  cpm?: number | null;
  c3?: number | null;
  cost_per_c3?: number | null;
  collected_revenue?: number | null;
  currency?: string;
}

/**
 * V8.3 Section 13 & 14 Compact Single-Entity Quick Preview:
 * Inspects one Ad without locking page scroll or mounting the full AdsExplorerClient.
 */
export function AdQuickPreview({
  ad,
  dateRange,
  onClose,
}: {
  ad: QuickPreviewAd | null;
  dateRange: { from: string; to: string };
  onClose: () => void;
}) {
  useEffect(() => {
    if (!ad) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ad, onClose]);

  if (!ad || typeof document === 'undefined') return null;

  const currency = ad.currency ?? 'VND';
  const explorerHref = buildReportHref('explorer', {
    from: dateRange.from,
    to: dateRange.to,
    level: ad.entityLevel || 'ad',
    filters: {
      platform: [ad.provider],
      ...(ad.marketerCode ? { marketer: [ad.marketerCode] } : {}),
      ...(ad.pageCode ? { page: [ad.pageCode] } : {}),
    },
  });

  return createPortal(
    <aside
      className="ad-quick-preview"
      role="dialog"
      aria-label={`Xem nhanh ${ad.name}`}
    >
      <div className="ufb-drawer-head">
        <div>
          <div className="business-inline" style={{ marginBottom: 4 }}>
            <PlatformBadge platform={ad.provider} />
            {ad.marketerCode && <span className="business-meta-pill">{ad.marketerCode}</span>}
            {ad.pageCode && <span className="business-meta-pill">{ad.pageCode}</span>}
          </div>
          <h3>{ad.name}</h3>
          <p>ID: {ad.entityId}{ad.campaignName ? ` · ${ad.campaignName}` : ''}</p>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng xem nhanh" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="ufb-drawer-body">
        <div className="business-summary-group">
          <h3>Hiệu suất phân phối</h3>
          <dl>
            <div><dt>Chi tiêu</dt><dd>{formatMetricValue('spend', ad.spend, currency, 'vi')}</dd></div>
            <div><dt>C1 · Reach</dt><dd>{formatMetricValue('reach', ad.reach, currency, 'vi')}</dd></div>
            <div><dt>C2 · Click</dt><dd>{formatMetricValue('clicks', ad.clicks, currency, 'vi')}</dd></div>
            <div><dt>CTR</dt><dd>{formatMetricValue('ctr', ad.ctr, currency, 'vi')}</dd></div>
            <div><dt>CPC</dt><dd>{formatMetricValue('cpc', ad.cpc, currency, 'vi')}</dd></div>
            <div><dt>CPM</dt><dd>{formatMetricValue('cpm', ad.cpm, currency, 'vi')}</dd></div>
          </dl>
        </div>

        <div className="business-summary-group">
          <h3>Kết quả kinh doanh gắn xác thực</h3>
          <dl>
            <div><dt>C3</dt><dd>{ad.c3 != null ? ad.c3.toLocaleString('vi-VN') : '—'}</dd></div>
            <div><dt>Giá C3</dt><dd>{formatMetricValue('spend', ad.cost_per_c3, currency, 'vi')}</dd></div>
            <div><dt>Thực thu</dt><dd>{formatMetricValue('spend', ad.collected_revenue, currency, 'vi')}</dd></div>
          </dl>
          {ad.c3 == null && (
            <p className="business-section-hint" style={{ marginTop: 8 }}>
              Quảng cáo này chưa có liên kết C3 riêng ở cấp Ads (contact có thể đang gắn ở cấp Chiến dịch / Tracking — hệ thống không tự phân bổ giả định).
            </p>
          )}
        </div>
      </div>

      <div className="ufb-drawer-foot">
        <Link href={explorerHref} className="btn btn-sm btn-primary">
          Mở trong Quản lý quảng cáo →
        </Link>
        <Link
          href={`/dashboard/marcom/optimization?provider=${encodeURIComponent(ad.provider)}&level=${encodeURIComponent(ad.entityLevel || 'ad')}&entityId=${encodeURIComponent(ad.entityId)}`}
          className="btn btn-sm btn-ghost"
        >
          Lập kế hoạch tối ưu
        </Link>
      </div>
    </aside>,
    document.body,
  );
}
