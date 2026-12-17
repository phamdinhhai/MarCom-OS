'use client';

import { useLocale } from '@/lib/i18n/vi';
import { adsMetricLabel } from '@/lib/i18n/ads';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ProviderLogo } from '@/components/logos';
import {
  DEFAULT_COLUMN_PRESETS,
  normalizeMetricColumns,
  isRequiredAdsMetric,
  FILTER_FIELDS,
  METRIC_CATALOG,
  METRIC_GROUPS,
  METRIC_MAP,
  NUMBER_FILTER_OPERATORS,
  TEXT_FILTER_OPERATORS,
  formatDeltaPercent,
  formatMetricValue,
  type AdsPlatform,
  type FilterCondition,
  type FilterOperator,
} from '@/lib/cloud/ads-metric-catalog';
import type { V5SavedReport } from '@/lib/marcom-v5';

export function PlatformBadge({ platform }: { platform?: string | null }) {
  const normalized = platform === 'meta' ? 'meta' : platform === 'tiktok' ? 'tiktok' : null;
  if (!normalized) return <span className="v5-platform-pill">Tất cả</span>;
  return (
    <span className="v5-platform-pill">
      <span style={{ display: 'inline-flex', width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }}>
        <ProviderLogo name={normalized} />
      </span>
      <span>{normalized === 'meta' ? 'Meta' : 'TikTok'}</span>
    </span>
  );
}

const STATUS_LABELS_VI: Record<string, string> = {
  ACTIVE: 'Đang chạy',
  ENABLE: 'Đang chạy',
  ENABLED: 'Đang chạy',
  CONNECTED: 'Đã kết nối',
  SUCCEEDED: 'Thành công',
  OK: 'Ổn định',
  PAUSED: 'Tạm dừng',
  DISABLE: 'Tạm tắt',
  DISABLED: 'Tạm tắt',
  ARCHIVED: 'Lưu trữ',
  DELETED: 'Đã xóa',
  ERROR: 'Lỗi',
  FAILED: 'Thất bại',
  BLOCKED_READ_ONLY: 'Chặn · Chỉ đọc',
  PENDING: 'Đang chờ',
  UNKNOWN: 'Khác',
  UNMAPPED: 'Khác',
};

export function StatusBadge({ status }: { status?: string | null }) {
  const s = String(status ?? 'UNKNOWN').toUpperCase().replace(/^STATUS_/, '');
  const tone =
    s.includes('ACTIVE') || s.includes('ENABLE') || s === 'OK' || s === 'SUCCEEDED' || s === 'CONNECTED'
      ? 'active'
      : s.includes('PAUSE') || s.includes('DISABLE') || s.includes('BLOCKED')
        ? 'paused'
        : s.includes('ERROR') || s.includes('FAIL')
          ? 'error'
          : 'neutral';
  const colorMap = {
    active: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0' },
    paused: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a' },
    error: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca' },
    neutral: { bg: '#f1f5f9', fg: '#475569', border: '#cbd5e1' },
  }[tone];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 7px',
        borderRadius: 999,
        fontSize: '0.7rem',
        fontWeight: 600,
        background: colorMap.bg,
        color: colorMap.fg,
        border: `1px solid ${colorMap.border}`,
        whiteSpace: 'nowrap',
      }}
    >
      {STATUS_LABELS_VI[s] ?? s}
    </span>
  );
}

export function DeltaBadge({
  deltaPct,
  higherIsBetter = true,
}: {
  deltaPct?: number | null;
  higherIsBetter?: boolean;
}) {
  if (deltaPct === null || deltaPct === undefined || !Number.isFinite(deltaPct)) {
    return null;
  }
  const positive = deltaPct >= 0;
  const good = higherIsBetter ? positive : !positive;
  return (
    <span className={`v5-kpi-delta ${good ? 'is-up' : 'is-down'}`}>
      {positive ? '▲' : '▼'} {formatDeltaPercent(deltaPct)}
    </span>
  );
}

export function TrendLineChart({
  series,
  comparisonSeries,
  metricKey,
  currency = 'VND',
  height = 230,
}: {
  series: Array<Record<string, unknown> & { date: string }>;
  comparisonSeries?: Array<Record<string, unknown> & { date: string }>;
  metricKey: string;
  currency?: string;
  height?: number;
}) {
  const { locale, text: tx } = useLocale();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const points = useMemo(
    () =>
      series.map((pt) => ({
        date: pt.date,
        value: typeof pt[metricKey] === 'number' ? (pt[metricKey] as number) : null,
      })),
    [series, metricKey],
  );
  const cmpPoints = useMemo(
    () =>
      (comparisonSeries ?? []).map((pt) => ({
        date: pt.date,
        value: typeof pt[metricKey] === 'number' ? (pt[metricKey] as number) : null,
      })),
    [comparisonSeries, metricKey],
  );

  const numericVals = [
    ...points.map((p) => p.value),
    ...cmpPoints.map((p) => p.value),
  ].filter((v): v is number => v !== null && Number.isFinite(v));

  if (points.length === 0 || numericVals.length === 0) {
    return (
      <div
        style={{
          height,
          display: 'grid',
          placeItems: 'center',
          color: '#64748b',
          fontSize: '0.85rem',
          border: '1px dashed #cbd5e1',
          borderRadius: 10,
        }}
      >
        {tx('Chưa có dữ liệu theo ngày cho', 'No daily data available for')} {adsMetricLabel(metricKey, locale)}.
      </div>
    );
  }

  const width = 760;
  const padL = 62;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(...numericVals, 1e-9);
  const minVal = Math.min(0, ...numericVals);
  const span = maxVal - minVal || 1;

  const xFor = (idx: number, count: number) =>
    count <= 1 ? padL + plotW / 2 : padL + (idx / (count - 1)) * plotW;
  const yFor = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;

  const buildPath = (pts: Array<{ value: number | null }>) => {
    const segs: string[] = [];
    pts.forEach((p, i) => {
      if (p.value === null) return;
      const x = xFor(i, pts.length);
      const y = yFor(p.value);
      segs.push(`${segs.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    });
    return segs.join(' ');
  };

  const mainPath = buildPath(points);
  const cmpPath = cmpPoints.length > 0 ? buildPath(cmpPoints) : '';

  const validMain = points
    .map((p, i) => (p.value !== null ? { x: xFor(i, points.length), y: yFor(p.value) } : null))
    .filter((p): p is { x: number; y: number } => p !== null);
  const areaPath =
    validMain.length > 1
      ? `${mainPath} L${validMain[validMain.length - 1]!.x.toFixed(1)},${(padT + plotH).toFixed(1)} L${validMain[0]!.x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    y: padT + plotH - t * plotH,
    val: minVal + t * span,
  }));

  const labelStep = Math.max(1, Math.ceil(points.length / 7));
  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;

  return (
    <div style={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((tk, i) => (
          <g key={i}>
            <line x1={padL} x2={width - padR} y1={tk.y} y2={tk.y} stroke="#e2e8f0" strokeDasharray="3 3" />
            <text x={padL - 8} y={tk.y + 4} textAnchor="end" fontSize="10" fill="#64748b">
              {tk.val >= 1_000_000
                ? `${(tk.val / 1_000_000).toFixed(1)}M`
                : tk.val >= 1_000
                  ? `${(tk.val / 1_000).toFixed(1)}k`
                  : METRIC_MAP[metricKey]?.format === 'percent'
                    ? `${(tk.val * 100).toFixed(1)}%`
                    : tk.val.toFixed(tk.val < 10 ? 2 : 0)}
            </text>
          </g>
        ))}

        {areaPath && <path d={areaPath} fill="rgba(37, 99, 235, 0.08)" />}
        {cmpPath && <path d={cmpPath} fill="none" stroke="#94a3b8" strokeWidth="1.6" strokeDasharray="5 4" />}
        {mainPath && <path d={mainPath} fill="none" stroke="#2563eb" strokeWidth="2.2" strokeLinejoin="round" />}

        {points.map((p, i) => {
          const x = xFor(i, points.length);
          const showLabel = i % labelStep === 0 || i === points.length - 1;
          return (
            <g key={p.date}>
              {showLabel && (
                <text x={x} y={height - 10} textAnchor="middle" fontSize="10" fill="#64748b">
                  {p.date.slice(5)}
                </text>
              )}
              {p.value !== null && (
                <circle
                  cx={x}
                  cy={yFor(p.value)}
                  r={hoverIdx === i ? 4.5 : 2.5}
                  fill={hoverIdx === i ? '#1d4ed8' : '#2563eb'}
                />
              )}
              <rect
                x={x - Math.max(8, plotW / Math.max(points.length, 1) / 2)}
                y={padT}
                width={Math.max(16, plotW / Math.max(points.length, 1))}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}
      </svg>

      {activePoint && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            right: 12,
            background: '#0f172a',
            color: '#f8fafc',
            padding: '6px 10px',
            borderRadius: 8,
            fontSize: '0.78rem',
            pointerEvents: 'none',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.25)',
          }}
        >
          <div style={{ fontWeight: 700 }}>{activePoint.date}</div>
          <div>
            {adsMetricLabel(metricKey, locale)}:{' '}
            <strong>{formatMetricValue(metricKey, activePoint.value, currency)}</strong>
          </div>
          {hoverIdx !== null && cmpPoints[hoverIdx] && (
            <div style={{ color: '#cbd5e1', fontSize: '0.72rem' }}>
              Prev ({cmpPoints[hoverIdx]!.date}):{' '}
              {formatMetricValue(metricKey, cmpPoints[hoverIdx]!.value, currency)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ComparisonBarChart({
  items,
  metricKey,
  currency = 'VND',
  onSelect,
}: {
  items: Array<{ id: string; label: string; provider?: AdsPlatform; value: number | null }>;
  metricKey: string;
  currency?: string;
  onSelect?: (id: string) => void;
}) {
  const valid = items.filter((i) => i.value !== null && Number.isFinite(i.value));
  const maxVal = Math.max(...valid.map((i) => i.value ?? 0), 1e-9);

  if (valid.length === 0) {
    return <p style={{ color: '#64748b', fontSize: '0.84rem', margin: 0 }}>No data for comparison.</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {valid.slice(0, 8).map((item) => {
        const pct = Math.max(2, Math.min(100, ((item.value ?? 0) / maxVal) * 100));
        const inner = (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.8rem', marginBottom: 3 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.provider && <PlatformBadge platform={item.provider} />}
                <span>{item.label}</span>
              </span>
              <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap' }}>
                {formatMetricValue(metricKey, item.value, currency)}
              </span>
            </div>
            <div style={{ height: 8, borderRadius: 999, background: '#f1f5f9', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: item.provider === 'meta' ? '#1877f2' : item.provider === 'tiktok' ? '#0f172a' : '#2563eb',
                }}
              />
            </div>
          </>
        );
        return onSelect ? (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              textAlign: 'left',
              width: '100%',
              cursor: 'pointer',
            }}
          >
            {inner}
          </button>
        ) : (
          <div key={item.id}>{inner}</div>
        );
      })}
    </div>
  );
}

export function ColumnSelectorModal({
  open,
  onClose,
  selectedColumns,
  onChangeColumns,
  savedPresets,
  onSavePreset,
}: {
  open: boolean;
  onClose: () => void;
  selectedColumns: string[];
  onChangeColumns: (cols: string[]) => void;
  savedPresets?: V5SavedReport[];
  onSavePreset?: (name: string, columns: string[]) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const { locale, text: tx } = useLocale();
  const [draft, setDraft] = useState<string[]>(() => normalizeMetricColumns(selectedColumns));
  const [presetName, setPresetName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setDraft(normalizeMetricColumns(selectedColumns));
    setSearch('');
    setSaveError(null);
  }, [open, selectedColumns]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (searchInputRef.current ?? dialogRef.current)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const q = search.trim().toLowerCase();
  const toggleCol = (key: string) => {
    if (isRequiredAdsMetric(key)) return;
    setDraft((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };
  const moveCol = (key: string, dir: -1 | 1) => {
    setDraft((prev) => {
      const idx = prev.indexOf(key);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length || isRequiredAdsMetric(key) || isRequiredAdsMetric(prev[target]!)) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target]!, next[idx]!];
      return next;
    });
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.45)',
        zIndex: 70,
        display: 'grid',
        placeItems: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="v5-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        style={{
          width: 'min(920px, 100%)',
          maxHeight: '86vh',
          background: '#fff',
          borderRadius: 12,
          border: '1px solid #cbd5e1',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="v5-modal-head" style={{ padding: '14px 18px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3 id={titleId} style={{ margin: 0, fontSize: '1rem' }}>{tx("Tùy chỉnh cột", "Customize Columns")}</h3>
            <p id={descId} style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
              {tx('Chi tiêu, C1 và C2 luôn hiển thị. Bạn có thể thêm hoặc sắp xếp các cột khác.', 'Spend, C1, and C2 are always shown. You can add or reorder other columns.')}
            </p>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>{tx("Đóng", "Close")}</button>
        </div>

        <div style={{ padding: '10px 18px', borderBottom: '1px solid #f1f5f9', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>{tx("Mẫu cột", "Presets:")}</span>
          {DEFAULT_COLUMN_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setDraft([...p.columns])}
              title={p.description}
            >
              {p.label}
            </button>
          ))}
          {(savedPresets ?? []).map((sp) => (
            <button
              key={sp.id}
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                const cols = Array.isArray(sp.config?.columns) ? (sp.config.columns as string[]) : [];
                if (cols.length > 0) setDraft(normalizeMetricColumns(cols));
              }}
            >
              ★ {sp.name}
            </button>
          ))}
        </div>

        <div className="v5-modal-body" style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {/* Left: searchable grouped catalog */}
          <div style={{ padding: '12px 18px', overflowY: 'auto', borderRight: '1px solid #e2e8f0' }}>
            <input
              ref={searchInputRef}
              type="search"
              aria-label={tx("Tìm chỉ số", "Search metrics")}
              placeholder={tx("Tìm theo tên chỉ số…", "Search metrics (e.g., ROAS, ThruPlay, Leads, Hook Rate)...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '100%', padding: '7px 10px', borderRadius: 7, border: '1px solid #cbd5e1', marginBottom: 12, fontSize: '0.84rem' }}
            />
            {METRIC_GROUPS.map((grp) => {
              const items = METRIC_CATALOG.filter(
                (m) =>
                  m.group === grp.key &&
                  (!q || adsMetricLabel(m.key, locale).toLowerCase().includes(q) || m.label.toLowerCase().includes(q) || m.key.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)),
              );
              if (items.length === 0) return null;
              return (
                <div key={grp.key} style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: '#475569', letterSpacing: '0.04em', marginBottom: 6 }}>
                    {grp.label}
                  </div>
                  <div className="v5-modal-metric-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                    {items.map((m) => (
                      <label
                        key={m.key}
                        title={m.description}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: '0.8rem',
                          padding: '5px 8px',
                          borderRadius: 6,
                          border: `1px solid ${draft.includes(m.key) ? '#93c5fd' : '#e2e8f0'}`,
                          background: draft.includes(m.key) ? '#eff6ff' : '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={draft.includes(m.key)}
                          disabled={isRequiredAdsMetric(m.key)}
                          onChange={() => toggleCol(m.key)}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{adsMetricLabel(m.key, locale)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: active order + save preset */}
          <div className="v5-modal-selected" style={{ padding: '12px 16px', overflowY: 'auto', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#334155' }}>
              {tx('Cột đã chọn', 'Selected columns')} ({draft.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
              {draft.map((key, idx) => {
                const label = adsMetricLabel(key, locale);
                return (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      padding: '5px 8px',
                      background: '#fff',
                      border: '1px solid #e2e8f0',
                      borderRadius: 6,
                      fontSize: '0.8rem',
                    }}
                  >
                    <span>{label}</span>
                    <span style={{ display: 'inline-flex', gap: 2 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={tx(`Đưa ${label} lên`, `Move ${label} up`)}
                        disabled={idx === 0 || isRequiredAdsMetric(key) || isRequiredAdsMetric(draft[idx - 1]!)}
                        onClick={() => moveCol(key, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={tx(`Đưa ${label} xuống`, `Move ${label} down`)}
                        disabled={idx === draft.length - 1 || isRequiredAdsMetric(key)}
                        onClick={() => moveCol(key, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={tx(`Bỏ cột ${label}`, `Remove ${label}`)}
                        disabled={isRequiredAdsMetric(key)}
                        onClick={() => toggleCol(key)}
                      >
                        ×
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>

            {onSavePreset && (
              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    aria-label={tx("Tên mẫu cột", "Save as preset name")}
                    placeholder={tx("Đặt tên mẫu cột…", "Save as preset name...")}
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    style={{ flex: 1, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={!presetName.trim() || saving || draft.length === 0}
                    onClick={async () => {
                      setSaving(true);
                      setSaveError(null);
                      try {
                        await onSavePreset(presetName.trim(), draft);
                        setPresetName('');
                      } catch (err) {
                        setSaveError(err instanceof Error ? err.message : 'Failed to save preset.');
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    {saving ? '…' : tx('Lưu', 'Save')}
                  </button>
                </div>
                {saveError && (
                  <div role="alert" style={{ fontSize: '0.75rem', color: '#991b1b' }}>
                    {saveError}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div style={{ padding: '12px 18px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>{tx("Hủy", "Cancel")}</button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={draft.length === 0}
            onClick={() => {
              onChangeColumns(draft);
              onClose();
            }}
          >
            {tx('Áp dụng', 'Apply')} {draft.length} {tx('cột', 'columns')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function FilterBuilderPanel({
  logic,
  conditions,
  onChange,
  onClose,
}: {
  logic: 'AND' | 'OR';
  conditions: FilterCondition[];
  onChange: (next: { logic: 'AND' | 'OR'; conditions: FilterCondition[] }) => void;
  onClose: () => void;
}) {
  const { locale, text: tx } = useLocale();
  const addCondition = () => {
    onChange({
      logic,
      conditions: [
        ...conditions,
        { id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, field: 'spend', operator: 'gt', value: 0 },
      ],
    });
  };

  const updateCondition = (id: string, patch: Partial<FilterCondition>) => {
    onChange({
      logic,
      conditions: conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const removeCondition = (id: string) => {
    onChange({
      logic,
      conditions: conditions.filter((c) => c.id !== id),
    });
  };

  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid #cbd5e1',
        borderRadius: 10,
        padding: 14,
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: '0.84rem' }}>{tx("Điều kiện lọc", "Filter Conditions")}</strong>
          <select
            value={logic}
            onChange={(e) => onChange({ logic: e.target.value === 'OR' ? 'OR' : 'AND', conditions })}
            style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.78rem' }}
          >
            <option value="AND">{tx("Khớp tất cả", "Match ALL (AND)")}</option>
            <option value="OR">{tx("Khớp ít nhất một điều kiện", "Match ANY (OR)")}</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={addCondition}>{tx("+ Thêm điều kiện", "+ Add condition")}</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange({ logic: 'AND', conditions: [] })}>{tx("Xóa tất cả", "Clear all")}</button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>{tx("Xong", "Done")}</button>
        </div>
      </div>

      {conditions.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
          {tx('Thêm điều kiện để lọc theo chỉ số hoặc thông tin quảng cáo.', 'Add a condition to filter by metrics or ad attributes.')}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {conditions.map((cond) => {
            const fieldDef = FILTER_FIELDS.find((f) => f.key === cond.field) ?? FILTER_FIELDS[0]!;
            const ops = fieldDef.kind === 'number' ? NUMBER_FILTER_OPERATORS : TEXT_FILTER_OPERATORS;
            const noValueOp = ['is_empty', 'is_not_empty', 'is_null'].includes(cond.operator);
            return (
              <div key={cond.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <select
                  value={cond.field}
                  onChange={(e) => {
                    const nextField = FILTER_FIELDS.find((f) => f.key === e.target.value);
                    const nextOp: FilterOperator = nextField?.kind === 'number' ? 'gt' : 'contains';
                    updateCondition(cond.id, { field: e.target.value, operator: nextOp, value: '' });
                  }}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                >
                  {FILTER_FIELDS.map((f) => (
                    <option key={f.key} value={f.key}>{METRIC_MAP[f.key] ? adsMetricLabel(f.key, locale) : f.label}</option>
                  ))}
                </select>

                <select
                  value={cond.operator}
                  onChange={(e) => updateCondition(cond.id, { operator: e.target.value as FilterOperator })}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                >
                  {ops.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>

                {!noValueOp && cond.operator === 'between' ? (
                  <>
                    <input
                      type="number"
                      placeholder={tx("Tối thiểu", "Min")}
                      value={Array.isArray(cond.value) ? String(cond.value[0] ?? '') : ''}
                      onChange={(e) => {
                        const cur = Array.isArray(cond.value) ? cond.value : [0, 0];
                        updateCondition(cond.id, { value: [Number(e.target.value), Number(cur[1] ?? 0)] });
                      }}
                      style={{ width: 96, padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                    />
                    <span style={{ fontSize: '0.78rem', color: '#64748b' }}>{tx("đến", "to")}</span>
                    <input
                      type="number"
                      placeholder={tx("Tối đa", "Max")}
                      value={Array.isArray(cond.value) ? String(cond.value[1] ?? '') : ''}
                      onChange={(e) => {
                        const cur = Array.isArray(cond.value) ? cond.value : [0, 0];
                        updateCondition(cond.id, { value: [Number(cur[0] ?? 0), Number(e.target.value)] });
                      }}
                      style={{ width: 96, padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                    />
                  </>
                ) : !noValueOp ? (
                  <input
                    type={fieldDef.kind === 'number' ? 'number' : 'text'}
                    placeholder={cond.operator === 'in' || cond.operator === 'not_in' ? 'val1, val2' : 'Value'}
                    value={cond.value === null || cond.value === undefined ? '' : String(cond.value)}
                    onChange={(e) =>
                      updateCondition(cond.id, {
                        value: fieldDef.kind === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value,
                      })
                    }
                    style={{ minWidth: 160, padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                  />
                ) : null}

                <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeCondition(cond.id)}>
                  {tx("Xóa", "Remove")}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
