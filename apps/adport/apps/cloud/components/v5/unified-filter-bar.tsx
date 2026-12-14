'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DATE_PRESETS,
  resolveDatePreset,
  type ComparisonMode,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import {
  DIMENSIONS,
  METRIC_CATEGORIES,
  businessMetricLabel,
  dimensionLabel,
  type BusinessReport,
  type ConditionGroup,
  type Dimension,
  type FilterValues,
  type Scope,
} from '@/lib/cloud/business-report';
import { ConditionEditor, validGroup } from './business-report-controls';

type FacetOption = { value: string; label: string; count?: number };
type DroppedItem = { field: string; fieldLabel: string; value: string; label: string; reason: string };
type KpiQuickStatus = '' | 'BAD' | 'WARNING' | 'GOOD';

const ALL_DIM_KEYS = Object.keys(DIMENSIONS) as Dimension[];

function normalizeOptions(
  field: Dimension,
  raw?: BusinessReport['filterOptions'],
): FacetOption[] {
  const list = raw?.[field] ?? [];
  return list.map((item) =>
    typeof item === 'string'
      ? { value: item, label: dimensionLabel(field, { [field]: item }) }
      : item,
  );
}

function readKpiQuickStatus(metricConditions?: ConditionGroup): KpiQuickStatus {
  if (!metricConditions || metricConditions.logic !== 'OR') return '';
  const items = metricConditions.conditions;
  if (items.length !== 3) return '';
  const fields = new Set<string>();
  let status: string | null = null;
  for (const item of items) {
    if ('conditions' in item || item.operator !== 'status' || typeof item.value !== 'string') return '';
    fields.add(item.field);
    if (status === null) status = item.value;
    else if (status !== item.value) return '';
  }
  if (fields.size === 3 && fields.has('pl_pct') && fields.has('cost_per_c2b') && fields.has('cost_per_c3')) {
    if (status === 'BAD' || status === 'WARNING' || status === 'GOOD') return status;
  }
  return '';
}

function buildKpiQuickCondition(status: KpiQuickStatus): ConditionGroup | undefined {
  if (!status) return undefined;
  return {
    logic: 'OR',
    conditions: [
      { field: 'pl_pct', operator: 'status', value: status },
      { field: 'cost_per_c2b', operator: 'status', value: status },
      { field: 'cost_per_c3', operator: 'status', value: status },
    ],
  };
}

export function UnifiedFilterBar({
  dateRange,
  onDateRangeChange,
  datePreset,
  onDatePresetChange,
  compareMode,
  onCompareModeChange,
  scope = 'marketing',
  filters,
  onFiltersChange,
  conditions,
  metricConditions,
  onConditionsChange,
  options,
  quickFields,
  allowedFields = ALL_DIM_KEYS,
  showKpiQuickFilter = true,
  enableCascadingFacets = true,
  rightSlot,
}: {
  dateRange: { from: string; to: string };
  onDateRangeChange: (next: { from: string; to: string }) => void;
  datePreset?: DatePresetKey;
  onDatePresetChange?: (next: DatePresetKey) => void;
  compareMode?: ComparisonMode;
  onCompareModeChange?: (next: ComparisonMode) => void;
  scope?: Scope;
  filters: FilterValues;
  onFiltersChange: (next: FilterValues) => void;
  conditions?: ConditionGroup;
  metricConditions?: ConditionGroup;
  onConditionsChange?: (rows: ConditionGroup | undefined, metrics: ConditionGroup | undefined) => void;
  options?: BusinessReport['filterOptions'];
  quickFields: Dimension[];
  allowedFields?: Dimension[];
  showKpiQuickFilter?: boolean;
  enableCascadingFacets?: boolean;
  rightSlot?: ReactNode;
}) {
  const [localPreset, setLocalPreset] = useState<DatePresetKey>(datePreset ?? '30d');
  const activePreset = datePreset ?? localPreset;
  const [openFacet, setOpenFacet] = useState<Dimension | null>(null);
  const [facetSearch, setFacetSearch] = useState('');
  const [liveOptions, setLiveOptions] = useState<BusinessReport['filterOptions'] | undefined>(options);
  const [droppedNotice, setDroppedNotice] = useState<DroppedItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rowDraft, setRowDraft] = useState<ConditionGroup | undefined>(conditions);
  const [metricDraft, setMetricDraft] = useState<ConditionGroup | undefined>(metricConditions);
  const [filterDraft, setFilterDraft] = useState<FilterValues>(filters);
  const [drawerField, setDrawerField] = useState<Dimension>(allowedFields[0] ?? 'platform');
  const [drawerSearch, setDrawerSearch] = useState('');
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (options) setLiveOptions(options);
  }, [options]);

  // Close open facet popover on outside click or Escape
  useEffect(() => {
    if (!openFacet && !drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenFacet(null);
        setDrawerOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (openFacet && barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenFacet(null);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [openFacet, drawerOpen]);

  const facetAbortRef = useRef<AbortController | null>(null);

  // Trigger real-time cascading facets + Conflict Auto-Guard strictly on user filter interactions
  const runCascadingFacets = (nextFilters: FilterValues) => {
    if (!enableCascadingFacets || !dateRange.from || !dateRange.to) return;
    facetAbortRef.current?.abort();
    const controller = new AbortController();
    facetAbortRef.current = controller;
    fetch('/api/marcom/v6/bi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        mode: 'bi',
        view: 'facets',
        dateRange,
        scope,
        filters: nextFilters,
        conditions: conditions ?? undefined,
      }),
    })
      .then(async (res) => {
        if (!res.ok || controller.signal.aborted) return;
        const body = (await res.json()) as {
          filterOptions?: BusinessReport['filterOptions'];
          sanitizedFilters?: FilterValues;
          droppedInvalid?: DroppedItem[];
        };
        if (body.filterOptions) setLiveOptions(body.filterOptions);
        if (Array.isArray(body.droppedInvalid) && body.droppedInvalid.length > 0 && body.sanitizedFilters) {
          setDroppedNotice(body.droppedInvalid);
          if (JSON.stringify(body.sanitizedFilters) !== JSON.stringify(nextFilters)) {
            onFiltersChange(body.sanitizedFilters);
          }
        }
      })
      .catch(() => {});
  };

  useEffect(() => () => { facetAbortRef.current?.abort(); }, []);

  const effectiveOptions = liveOptions ?? options;
  const kpiQuick = useMemo(() => readKpiQuickStatus(metricConditions), [metricConditions]);

  const advancedCount =
    (conditions?.conditions.length ?? 0) +
    (metricConditions && !kpiQuick ? metricConditions.conditions.length : 0);

  const activeChips = useMemo(() => {
    const chips: { key: string; field: Dimension; value: string; label: string }[] = [];
    for (const [k, vals] of Object.entries(filters)) {
      const dim = k as Dimension;
      const opts = normalizeOptions(dim, effectiveOptions);
      for (const v of vals ?? []) {
        const found = opts.find((o) => o.value === v);
        chips.push({
          key: `${dim}:${v}`,
          field: dim,
          value: v,
          label: `${DIMENSIONS[dim]} · ${found?.label ?? dimensionLabel(dim, { [dim]: v })}`,
        });
      }
    }
    return chips;
  }, [filters, effectiveOptions]);

  const hasAnyActive = activeChips.length > 0 || Boolean(conditions?.conditions.length) || Boolean(metricConditions?.conditions.length);

  const toggleFacetValue = (field: Dimension, val: string) => {
    const prev = filters[field] ?? [];
    const nextVals = prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val];
    const next: FilterValues = { ...filters };
    if (nextVals.length) next[field] = nextVals;
    else delete next[field];
    setDroppedNotice([]);
    onFiltersChange(next);
    runCascadingFacets(next);
  };

  const clearFacetField = (field: Dimension) => {
    const next: FilterValues = { ...filters };
    delete next[field];
    setDroppedNotice([]);
    onFiltersChange(next);
    runCascadingFacets(next);
  };

  const handlePresetSelect = (preset: DatePresetKey) => {
    setLocalPreset(preset);
    onDatePresetChange?.(preset);
    if (preset !== 'custom') {
      onDateRangeChange(resolveDatePreset(preset));
    }
  };

  const openAdvancedDrawer = () => {
    setOpenFacet(null);
    setFilterDraft(filters);
    setRowDraft(conditions);
    setMetricDraft(metricConditions);
    setDrawerSearch('');
    setDrawerOpen(true);
  };

  return (
    <div ref={barRef} className="ufb-wrap">
      {/* Row 1: Single Unified Sticky Control Bar */}
      <div className="ufb-bar">
        {/* Date Controls */}
        <div className="ufb-group">
          <select
            aria-label="Khoảng ngày"
            className="ufb-select"
            value={activePreset}
            onChange={(e) => handlePresetSelect(e.target.value as DatePresetKey)}
          >
            {DATE_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
          <div className="v5-date-pair">
            <input
              type="date"
              aria-label="Từ ngày"
              value={dateRange.from}
              onChange={(e) => {
                setLocalPreset('custom');
                onDatePresetChange?.('custom');
                onDateRangeChange({ ...dateRange, from: e.target.value });
              }}
            />
            <span className="ufb-arrow">→</span>
            <input
              type="date"
              aria-label="Đến ngày"
              value={dateRange.to}
              onChange={(e) => {
                setLocalPreset('custom');
                onDatePresetChange?.('custom');
                onDateRangeChange({ ...dateRange, to: e.target.value });
              }}
            />
          </div>
          {onCompareModeChange && compareMode !== undefined && (
            <select
              aria-label="Kỳ so sánh"
              className="ufb-select"
              value={compareMode}
              onChange={(e) => onCompareModeChange(e.target.value as ComparisonMode)}
            >
              <option value="none">So sánh: Tắt</option>
              <option value="prev_period">So kỳ trước</option>
              <option value="prev_week">So tuần trước</option>
              <option value="prev_month">So tháng trước</option>
            </select>
          )}
        </div>

        <span className="ufb-divider" aria-hidden="true" />

        {/* Quick Multi-Select Facet Pills */}
        <div className="ufb-group ufb-facets">
          {quickFields.map((field) => {
            const selected = filters[field] ?? [];
            const opts = normalizeOptions(field, effectiveOptions);
            const isOpen = openFacet === field;
            const firstLabel = selected.length
              ? opts.find((o) => o.value === selected[0])?.label ?? dimensionLabel(field, { [field]: selected[0] })
              : null;
            const summaryText =
              selected.length === 0
                ? DIMENSIONS[field]
                : selected.length === 1
                  ? `${DIMENSIONS[field]}: ${firstLabel}`
                  : `${DIMENSIONS[field]}: ${firstLabel} +${selected.length - 1}`;

            const known = new Set(opts.map((o) => o.value));
            const merged: FacetOption[] = [
              ...opts,
              ...selected
                .filter((v) => !known.has(v))
                .map((v): FacetOption => ({ value: v, label: dimensionLabel(field, { [field]: v }) })),
            ];
            const filtered = merged.filter((o) =>
              o.label.toLocaleLowerCase('vi').includes(facetSearch.trim().toLocaleLowerCase('vi')),
            );

            return (
              <div key={field} className="ufb-facet-anchor">
                <button
                  type="button"
                  className={selected.length > 0 ? 'ufb-pill is-active' : isOpen ? 'ufb-pill is-open' : 'ufb-pill'}
                  aria-expanded={isOpen}
                  onClick={() => {
                    setFacetSearch('');
                    setOpenFacet(isOpen ? null : field);
                  }}
                >
                  <span>{summaryText}</span>
                  <span className="ufb-caret">▾</span>
                </button>
                {isOpen && (
                  <div className="ufb-popover" role="dialog" aria-label={`Lọc theo ${DIMENSIONS[field]}`}>
                    <div className="ufb-popover-head">
                      <input
                        type="search"
                        autoFocus
                        placeholder={`Tìm ${DIMENSIONS[field].toLowerCase()}...`}
                        value={facetSearch}
                        onChange={(e) => setFacetSearch(e.target.value)}
                      />
                      {selected.length > 0 && (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => clearFacetField(field)}>
                          Bỏ chọn
                        </button>
                      )}
                    </div>
                    <div className="ufb-popover-list">
                      {filtered.length === 0 ? (
                        <div className="ufb-empty">Không có giá trị phù hợp</div>
                      ) : (
                        filtered.map((opt) => (
                          <label key={opt.value} className="ufb-option">
                            <input
                              type="checkbox"
                              checked={selected.includes(opt.value)}
                              onChange={() => toggleFacetValue(field, opt.value)}
                            />
                            <span className="ufb-option-label">{opt.label}</span>
                            {typeof opt.count === 'number' && (
                              <span className="ufb-option-count">{opt.count.toLocaleString('vi-VN')}</span>
                            )}
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* 1-Click KPI Color Filter */}
          {showKpiQuickFilter && onConditionsChange && (
            <div className="ufb-kpi-quick" role="group" aria-label="Lọc nhanh theo màu KPI">
              {([
                ['', 'Mọi KPI', ''],
                ['BAD', 'Vượt ngưỡng', 'is-bad'],
                ['WARNING', 'Theo dõi', 'is-warn'],
                ['GOOD', 'Đạt', 'is-good'],
              ] as const).map(([st, lbl, cls]) => (
                <button
                  key={st || 'all'}
                  type="button"
                  className={kpiQuick === st ? `ufb-kpi-btn is-active ${cls}` : `ufb-kpi-btn ${cls}`}
                  aria-pressed={kpiQuick === st}
                  onClick={() => onConditionsChange(conditions, buildKpiQuickCondition(st))}
                >
                  {st && <i className={`ufb-dot ${cls}`}>●</i>}
                  {lbl}
                </button>
              ))}
            </div>
          )}

          {/* Advanced Slide-Over Drawer Trigger */}
          {onConditionsChange && (
            <button
              type="button"
              className={advancedCount > 0 ? 'ufb-pill is-active' : 'ufb-pill'}
              onClick={openAdvancedDrawer}
            >
              Bộ lọc nâng cao{advancedCount > 0 ? ` (${advancedCount})` : ''}
            </button>
          )}
        </div>

        {rightSlot && <div className="ufb-right">{rightSlot}</div>}
      </div>

      {/* Row 2: Active Chips Strip (only visible when filters exist) */}
      {hasAnyActive && (
        <div className="ufb-chips-bar">
          <span className="ufb-chips-title">Đang lọc:</span>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="business-chip is-active"
              aria-label={`Bỏ lọc ${chip.label}`}
              onClick={() => toggleFacetValue(chip.field, chip.value)}
            >
              {chip.label} ×
            </button>
          ))}
          {kpiQuick && onConditionsChange && (
            <button
              type="button"
              className="business-chip is-active"
              onClick={() => onConditionsChange(conditions, undefined)}
            >
              KPI · {kpiQuick === 'BAD' ? 'Vượt ngưỡng (Đỏ)' : kpiQuick === 'WARNING' ? 'Theo dõi (Vàng)' : 'Đạt (Xanh)'} ×
            </button>
          )}
          {advancedCount > 0 && (
            <button type="button" className="business-chip is-active" onClick={openAdvancedDrawer}>
              Điều kiện nâng cao ({advancedCount}) ✎
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setDroppedNotice([]);
              onFiltersChange({});
              onConditionsChange?.(undefined, undefined);
            }}
          >
            Xóa tất cả
          </button>
        </div>
      )}

      {/* Conflict Auto-Guard Toast */}
      {droppedNotice.length > 0 && (
        <div className="ufb-guard-notice" role="status">
          <span>
            Đã tự động bỏ {droppedNotice.map((d) => `${d.fieldLabel} "${d.label}"`).join(', ')} vì không còn dữ liệu phù hợp với bộ lọc cha mới chọn.
          </span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDroppedNotice([])}>
            Đóng
          </button>
        </div>
      )}

      {/* Slide-Over Advanced Filter Drawer (Portaled to document.body to stay above topbar/sticky shells) */}
      {drawerOpen && onConditionsChange && typeof document !== 'undefined' && createPortal(
        <div className="ufb-drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <aside
            className="ufb-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Bộ lọc nâng cao"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ufb-drawer-head">
              <div>
                <h3>Bộ lọc nâng cao &amp; Điều kiện chỉ số</h3>
                <p>Lọc đồng thời nhiều chiều dữ liệu và điều kiện VÀ/HOẶC sau tổng hợp.</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng bộ lọc nâng cao" onClick={() => setDrawerOpen(false)}>
                ✕
              </button>
            </div>

            <div className="ufb-drawer-body">
              {/* Section A: Multi-dimension selection */}
              <section className="ufb-drawer-sec">
                <h4>1. Chọn nhiều chiều dữ liệu (OR trong cùng trường · AND giữa các trường)</h4>
                <div className="business-inline" style={{ marginBottom: 8 }}>
                  <select
                    aria-label="Chọn chiều dữ liệu"
                    value={drawerField}
                    onChange={(e) => {
                      setDrawerField(e.target.value as Dimension);
                      setDrawerSearch('');
                    }}
                  >
                    {allowedFields.map((f) => (
                      <option key={f} value={f}>
                        {DIMENSIONS[f]}{filterDraft[f]?.length ? ` (${filterDraft[f]!.length})` : ''}
                      </option>
                    ))}
                  </select>
                  <input
                    type="search"
                    placeholder="Tìm giá trị..."
                    value={drawerSearch}
                    onChange={(e) => setDrawerSearch(e.target.value)}
                    style={{ flex: '1 1 160px', padding: '5px 9px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                  />
                </div>
                <div className="ufb-drawer-values">
                  {normalizeOptions(drawerField, effectiveOptions)
                    .filter((o) => o.label.toLocaleLowerCase('vi').includes(drawerSearch.trim().toLocaleLowerCase('vi')))
                    .map((opt) => {
                      const sel = filterDraft[drawerField] ?? [];
                      return (
                        <label key={opt.value} className="ufb-option">
                          <input
                            type="checkbox"
                            checked={sel.includes(opt.value)}
                            onChange={(e) => {
                              const nextVals = e.target.checked ? [...sel, opt.value] : sel.filter((x) => x !== opt.value);
                              const next = { ...filterDraft };
                              if (nextVals.length) next[drawerField] = nextVals;
                              else delete next[drawerField];
                              setFilterDraft(next);
                            }}
                          />
                          <span className="ufb-option-label">{opt.label}</span>
                          {typeof opt.count === 'number' && (
                            <span className="ufb-option-count">{opt.count.toLocaleString('vi-VN')}</span>
                          )}
                        </label>
                      );
                    })}
                </div>
              </section>

              {/* Section B: Row-level Dimension Rules */}
              <section className="ufb-drawer-sec">
                <h4>2. Điều kiện thuộc tính nguồn (VÀ / HOẶC)</h4>
                <ConditionEditor
                  group={rowDraft}
                  change={setRowDraft}
                  fields={allowedFields.map((key) => [key, DIMENSIONS[key]])}
                />
              </section>

              {/* Section C: Post-Aggregation Metric Rules */}
              <section className="ufb-drawer-sec">
                <h4>3. Điều kiện chỉ số sau tổng hợp (VD: Giá C3 &gt; 200.000 HOẶC PL &gt; 30%)</h4>
                <ConditionEditor
                  group={metricDraft}
                  change={setMetricDraft}
                  fields={Object.values(METRIC_CATEGORIES).flat().map((key) => [key, businessMetricLabel(key)])}
                  numeric
                />
              </section>
            </div>

            <div className="ufb-drawer-foot">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setFilterDraft({});
                  setRowDraft(undefined);
                  setMetricDraft(undefined);
                }}
              >
                Đặt lại tất cả
              </button>
              <div className="business-inline">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDrawerOpen(false)}>
                  Hủy
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!validGroup(rowDraft) || !validGroup(metricDraft, true)}
                  onClick={() => {
                    setDroppedNotice([]);
                    onFiltersChange(filterDraft);
                    runCascadingFacets(filterDraft);
                    onConditionsChange(
                      rowDraft?.conditions.length ? rowDraft : undefined,
                      metricDraft?.conditions.length ? metricDraft : undefined,
                    );
                    setDrawerOpen(false);
                  }}
                >
                  Áp dụng bộ lọc
                </button>
              </div>
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </div>
  );
}
