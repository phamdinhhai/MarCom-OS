'use client';

import { useEffect, useRef, useState } from 'react';
import { V9_DIM_LABELS, type V9DatePreset, type V9GroupDim } from './v9-preview-types';

interface GroupPickerProps {
  value: V9GroupDim[];
  allowedPrimary: V9GroupDim[];
  allowedSubDims: V9GroupDim[];
  lockPrimaryLabel?: string;
  onChange: (next: V9GroupDim[]) => void;
}

export function UnifiedGroupPicker({
  value,
  allowedPrimary,
  allowedSubDims,
  lockPrimaryLabel,
  onChange,
}: GroupPickerProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const fallbackPrimary: V9GroupDim = allowedPrimary[0] ?? 'marketer';
  const primary: V9GroupDim = value[0] ?? fallbackPrimary;
  const subDims = value.slice(1);
  const summaryLabel = value.map((d) => V9_DIM_LABELS[d]).join(' → ');

  const setPrimary = (dim: V9GroupDim) => {
    const filteredSubs = subDims.filter((d) => d !== dim);
    onChange([dim, ...filteredSubs]);
  };

  const toggleSubDim = (dim: V9GroupDim) => {
    if (dim === primary) return;
    if (subDims.includes(dim)) {
      onChange([primary, ...subDims.filter((d) => d !== dim)]);
    } else if (value.length < 3) {
      onChange([primary, ...subDims, dim]);
    }
  };

  const moveSub = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= subDims.length) return;
    const copy = [...subDims];
    const [item] = copy.splice(idx, 1);
    if (!item) return;
    copy.splice(target, 0, item);
    onChange([primary, ...copy]);
  };

  return (
    <div className="v9-popover-anchor" ref={anchorRef}>
      <button
        type="button"
        className="v9-btn"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        data-testid="v9-group-picker-btn"
      >
        <span style={{ color: 'var(--v9-muted)', fontWeight: 500 }}>Phân nhóm theo:</span>
        <strong>{summaryLabel}</strong>
        <span aria-hidden="true" style={{ fontSize: 10, color: 'var(--v9-muted)' }}>
          {open ? '▲' : '▼'}
        </span>
      </button>

      {open ? (
        <div className="v9-popover" role="dialog" aria-label="Cấu hình phân nhóm">
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--v9-muted)', marginBottom: 6 }}>
              1. Tầng chính {lockPrimaryLabel ? `(Mặc định: ${lockPrimaryLabel})` : '(chọn 1)'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {allowedPrimary.map((dim) => {
                const active = dim === primary;
                return (
                  <button
                    key={dim}
                    type="button"
                    className={`v9-btn v9-btn-sm ${active ? 'v9-btn-primary' : ''}`}
                    onClick={() => setPrimary(dim)}
                  >
                    {V9_DIM_LABELS[dim]}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--v9-border-soft)', paddingTop: 9 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--v9-muted)', marginBottom: 6 }}>
              2. + Tách thêm tầng con (tối đa 2 tầng phụ)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {allowedSubDims
                .filter((d) => d !== primary)
                .map((dim) => {
                  const checked = subDims.includes(dim);
                  const disabled = !checked && value.length >= 3;
                  return (
                    <label
                      key={dim}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '4px 6px',
                        borderRadius: 6,
                        background: checked ? 'var(--v9-accent-soft)' : 'transparent',
                        opacity: disabled ? 0.5 : 1,
                        cursor: disabled ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleSubDim(dim)}
                        />
                        <span>{V9_DIM_LABELS[dim]}</span>
                      </span>
                      {checked ? (
                        <span style={{ display: 'inline-flex', gap: 3 }}>
                          <button
                            type="button"
                            className="v9-btn v9-btn-sm v9-btn-ghost"
                            style={{ height: 22, padding: '0 5px' }}
                            title="Đưa lên trước"
                            onClick={(e) => {
                              e.preventDefault();
                              moveSub(subDims.indexOf(dim), -1);
                            }}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="v9-btn v9-btn-sm v9-btn-ghost"
                            style={{ height: 22, padding: '0 5px' }}
                            title="Đưa xuống sau"
                            onClick={(e) => {
                              e.preventDefault();
                              moveSub(subDims.indexOf(dim), 1);
                            }}
                          >
                            ↓
                          </button>
                        </span>
                      ) : null}
                    </label>
                  );
                })}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: '1px solid var(--v9-border-soft)',
              paddingTop: 8,
            }}
          >
            <button
              type="button"
              className="v9-btn v9-btn-sm v9-btn-ghost"
              onClick={() => onChange([fallbackPrimary])}
            >
              Đặt lại mặc định
            </button>
            <button
              type="button"
              className="v9-btn v9-btn-sm v9-btn-primary"
              onClick={() => setOpen(false)}
            >
              Xong
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface GlobalDateControlProps {
  preset: V9DatePreset;
  dateRange: { from: string; to: string };
  onChange: (preset: V9DatePreset, range: { from: string; to: string }) => void;
}

const PRESET_LABELS: Record<V9DatePreset, string> = {
  '7d': '7 ngày qua',
  '14d': '14 ngày qua',
  '30d': '30 ngày qua',
  this_month: 'Tháng này',
  custom: 'Tùy chọn ngày',
};

function shiftDays(anchorIso: string, daysBack: number): string {
  const dt = new Date(`${anchorIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - daysBack);
  return dt.toISOString().slice(0, 10);
}

export function GlobalDateControl({ preset, dateRange, onChange }: GlobalDateControlProps) {
  const handlePreset = (next: V9DatePreset) => {
    const anchor = dateRange.to || '2026-12-14';
    if (next === '7d') onChange(next, { from: shiftDays(anchor, 6), to: anchor });
    else if (next === '14d') onChange(next, { from: shiftDays(anchor, 13), to: anchor });
    else if (next === '30d') onChange(next, { from: shiftDays(anchor, 29), to: anchor });
    else if (next === 'this_month') onChange(next, { from: `${anchor.slice(0, 8)}01`, to: anchor });
    else onChange('custom', dateRange);
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <select
        aria-label="Chọn mốc thời gian"
        className="v9-select"
        value={preset}
        onChange={(e) => handlePreset(e.target.value as V9DatePreset)}
        data-testid="v9-date-preset"
      >
        {(Object.keys(PRESET_LABELS) as V9DatePreset[]).map((key) => (
          <option key={key} value={key}>
            {PRESET_LABELS[key]}
          </option>
        ))}
      </select>

      {preset === 'custom' ? (
        <div
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
          data-testid="v9-custom-date-inputs"
        >
          <input
            type="date"
            aria-label="Từ ngày"
            className="v9-input"
            value={dateRange.from}
            onChange={(e) => onChange('custom', { from: e.target.value, to: dateRange.to })}
          />
          <span style={{ color: 'var(--v9-muted)', fontSize: 12 }}>→</span>
          <input
            type="date"
            aria-label="Đến ngày"
            className="v9-input"
            value={dateRange.to}
            onChange={(e) => onChange('custom', { from: dateRange.from, to: e.target.value })}
          />
        </div>
      ) : (
        <span style={{ fontSize: 12, color: 'var(--v9-muted)' }} className="v9-num">
          {dateRange.from.split('-').reverse().join('/')} – {dateRange.to.split('-').reverse().join('/')}
        </span>
      )}
    </div>
  );
}
