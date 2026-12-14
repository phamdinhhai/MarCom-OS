'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AdsExplorerClient } from '@/app/dashboard/marcom/explorer/ads-explorer-client';
import {
  dimensionLabel,
  type BusinessContext,
  type Dimension,
  type Selection,
} from '@/lib/cloud/business-report';

export function AdsDetailDrawer({
  open,
  context,
  selection,
  compareRange,
  onClose,
}: {
  open: boolean;
  context: BusinessContext;
  selection: Selection[];
  compareRange?: BusinessContext['dateRange'] | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const scopeLabel = selection
    .map((row) => Object.keys(row).map((field) => dimensionLabel(field as Dimension, row)).join(' / '))
    .join(' · ');

  return createPortal(
    <div className="ufb-drawer-backdrop" onClick={onClose}>
      <aside
        className="ufb-drawer ufb-drawer-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Chi tiết quảng cáo"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ufb-drawer-head">
          <div className="business-inline">
            <h3>Chi tiết quảng cáo</h3>
            <span className={scopeLabel ? 'business-scope-pill is-filtered' : 'business-scope-pill'}>
              {scopeLabel ? `Đang lọc: ${scopeLabel}` : 'Toàn bộ phạm vi báo cáo'}
            </span>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng chi tiết quảng cáo" onClick={onClose}>
            Đóng (Esc) ✕
          </button>
        </div>
        <div className="ufb-drawer-body business-detail">
          <AdsExplorerClient
            key={JSON.stringify([context, selection, compareRange])}
            initialData={null}
            initialSavedPresets={[]}
            initialLevel="ad"
            initialFrom={context.dateRange.from}
            initialTo={context.dateRange.to}
            embedded={{ context, selection, compareRange }}
          />
        </div>
      </aside>
    </div>,
    document.body,
  );
}
