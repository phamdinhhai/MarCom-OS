'use client';

import Link from 'next/link';
import {
  dimensionLabel,
  type Dimension,
  type Selection,
} from '@/lib/cloud/business-report';

/**
 * V8.3 Section 14 Explicit Contextual Action Bar:
 * Checkbox toggles selection ONLY; user intentionally triggers View Ads, Filter Scope, or Ask AI.
 */
export function SelectionActionBar({
  selection,
  groupBy,
  onClear,
  onViewAds,
  adsExpanded,
  onApplyToScope,
  onAskAi,
  secondaryLink,
}: {
  selection: Selection[];
  groupBy: Dimension[];
  onClear: () => void;
  onViewAds?: () => void;
  adsExpanded?: boolean;
  onApplyToScope?: () => void;
  onAskAi?: () => void;
  secondaryLink?: { href: string; label: string };
}) {
  if (selection.length === 0) return null;
  const preview = selection
    .slice(0, 3)
    .map((row) => groupBy.map((field) => dimensionLabel(field, row)).join(' / '))
    .join(', ');
  const extra = selection.length > 3 ? ` +${selection.length - 3}` : '';

  return (
    <div className="selection-action-bar" role="region" aria-label="Thao tác cho các dòng đã chọn">
      <div className="selection-action-info">
        <strong>Đã chọn {selection.length} dòng:</strong>
        <span>{preview}{extra}</span>
      </div>
      <div className="selection-action-btns">
        {onViewAds && (
          <button type="button" className="btn btn-sm btn-primary" onClick={onViewAds}>
            {adsExpanded ? 'Ẩn chi tiết Ads' : 'Xem Ads chi tiết'}
          </button>
        )}
        {onApplyToScope && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onApplyToScope}>
            Lọc báo cáo theo lựa chọn
          </button>
        )}
        {secondaryLink && (
          <Link href={secondaryLink.href} className="btn btn-sm btn-ghost">
            {secondaryLink.label} →
          </Link>
        )}
        {onAskAi && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onAskAi}>
            Hỏi AI Agent
          </button>
        )}
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClear}>
          Bỏ chọn ×
        </button>
      </div>
    </div>
  );
}
