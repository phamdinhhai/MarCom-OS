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
  viDate,
  type BusinessReport,
  type ConditionGroup,
  type Dimension,
  type FilterValues,
  type KpiFilterSpec,
  type Scope,
} from '@/lib/cloud/business-report';
import { ConditionEditor, validGroup } from './business-report-controls';
import { ViDateInput } from './vi-date-input';

type FacetOption = { value: string; label: string; count?: number };
type InvalidProviderItem = { field: string; fieldLabel: string; value: string; label: string; reason: string };
type ConflictHint = { field: string; fieldLabel: string; selectedValues: string[]; selectedLabels: string[]; matchesIfCleared: number };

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

function kpiFilterLabel(spec?: KpiFilterSpec | null): string | null {
  if (!spec) return null;
  if (spec.mode === 'any_bad') return 'KPI · Có vượt ngưỡng (Đỏ)';
  if (spec.mode === 'warning_only') return 'KPI · Cần theo dõi (Vàng)';
  if (spec.mode === 'all_good') return 'KPI · Đạt toàn bộ (Xanh)';
  if (spec.mode === 'insufficient') return 'KPI · Chưa đủ dữ liệu';
  if (spec.mode !== 'metric') return null;
  const metricLbl = businessMetricLabel(spec.metric);
  const stMap: Record<string, string> = { GOOD: 'Đạt', WARNING: 'Theo dõi', BAD: 'Vượt ngưỡng', INSUFFICIENT_DATA: 'Chưa đủ DL', UNAVAILABLE: 'Chưa có' };
  return `${metricLbl} · ${stMap[spec.status] ?? spec.status}`;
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
  kpiFilter,
  onKpiFilterChange,
  options,
  quickFields,
  allowedFields = ALL_DIM_KEYS,
  showKpiQuickFilter = false,
  enableCascadingFacets = true,
  unsupportedFilters,
  leftSlot,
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
  kpiFilter?: KpiFilterSpec | null;
  onKpiFilterChange?: (next: KpiFilterSpec | null) => void;
  options?: BusinessReport['filterOptions'];
  quickFields: Dimension[];
  allowedFields?: Dimension[];
  showKpiQuickFilter?: boolean;
  enableCascadingFacets?: boolean;
  unsupportedFilters?: { field: string; label: string; reason: string }[];
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
}) {
  const [localPreset, setLocalPreset] = useState<DatePresetKey>(datePreset ?? '30d');
  const activePreset = datePreset ?? localPreset;
  const [openFacet, setOpenFacet] = useState<Dimension | null>(null);
  const [facetSearch, setFacetSearch] = useState('');
  const [liveOptions, setLiveOptions] = useState<BusinessReport['filterOptions'] | undefined>(options);
  const [invalidProvider, setInvalidProvider] = useState<InvalidProviderItem[]>([]);
  const [conflictHints, setConflictHints] = useState<ConflictHint[]>([]);
  const [matchedFacts, setMatchedFacts] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rowDraft, setRowDraft] = useState<ConditionGroup | undefined>(conditions);
  const [metricDraft, setMetricDraft] = useState<ConditionGroup | undefined>(metricConditions);
  const [filterDraft, setFilterDraft] = useState<FilterValues>(filters);
  const [drawerField, setDrawerField] = useState<Dimension>(allowedFields[0] ?? 'platform');
  const [drawerSearch, setDrawerSearch] = useState('');
  const barRef = useRef<HTMLDivElement>(null);
  const latestFiltersRef = useRef<FilterValues>(filters);
  latestFiltersRef.current = filters;
  // Freeze the open popover's option order while the user ticks multiple checkboxes so items never jump or vanish mid-click.
  const frozenOptionsRef = useRef<Partial<Record<Dimension, FacetOption[]>>>({});

  useEffect(() => {
    if (options && !openFacet) setLiveOptions(options);
  }, [options, openFacet]);

  // Close open facet popover or drawer on outside click or Escape
  useEffect(() => {
    if (!openFacet && !drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        frozenOptionsRef.current = {};
        setOpenFacet(null);
        setDrawerOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (openFacet && barRef.current && !barRef.current.contains(e.target as Node)) {
        frozenOptionsRef.current = {};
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
  const facetSeqRef = useRef(0);

  // V8.3 Relational Facets & True Provider Hierarchy Validator (sequence-guarded, never auto-deletes business filters!)
  const runRelationalFacets = (nextFilters: FilterValues, nextDateRange = dateRange, nextScope = scope) => {
    if (!enableCascadingFacets || !nextDateRange.from || !nextDateRange.to) return;
    facetAbortRef.current?.abort();
    const controller = new AbortController();
    facetAbortRef.current = controller;
    const seq = ++facetSeqRef.current;
    fetch('/api/marcom/v6/bi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        mode: 'bi',
        view: 'facets',
        dateRange: nextDateRange,
        scope: nextScope,
        filters: nextFilters,
        conditions: conditions ?? undefined,
      }),
    })
      .then(async (res) => {
        if (!res.ok || controller.signal.aborted || seq !== facetSeqRef.current) return;
        const body = (await res.json()) as {
          filterOptions?: BusinessReport['filterOptions'];
          invalidProviderChildren?: InvalidProviderItem[];
          conflictHints?: ConflictHint[];
          matchedFacts?: number;
        };
        if (body.filterOptions) setLiveOptions(body.filterOptions);
        setInvalidProvider(Array.isArray(body.invalidProviderChildren) ? body.invalidProviderChildren : []);
        setConflictHints(Array.isArray(body.conflictHints) ? body.conflictHints : []);
        setMatchedFacts(typeof body.matchedFacts === 'number' ? body.matchedFacts : null);
      })
      .catch(() => {});
  };

  useEffect(() => () => { facetAbortRef.current?.abort(); }, []);

  const effectiveOptions = liveOptions ?? options;
  const activeKpiMode = kpiFilter?.mode ?? 'all';
  const advancedCount =
    (conditions?.conditions.length ?? 0) +
    (metricConditions?.conditions.length ?? 0);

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

  const kpiChipText = kpiFilterLabel(kpiFilter);
  const hasAnyActive = activeChips.length > 0 || Boolean(kpiChipText) || Boolean(conditions?.conditions.length) || Boolean(metricConditions?.conditions.length);

  const toggleFacetValue = (field: Dimension, val: string) => {
    const cur = latestFiltersRef.current;
    const prev = cur[field] ?? [];
    const nextVals = prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val];
    const next: FilterValues = { ...cur };
    if (nextVals.length) next[field] = nextVals;
    else delete next[field];
    latestFiltersRef.current = next;
    onFiltersChange(next);
    runRelationalFacets(next);
  };

  const selectAllFacetField = (field: Dimension, valuesToSelect: string[]) => {
    const cur = latestFiltersRef.current;
    const prev = cur[field] ?? [];
    const merged = Array.from(new Set([...prev, ...valuesToSelect]));
    const next: FilterValues = { ...cur };
    if (merged.length) next[field] = merged;
    else delete next[field];
    latestFiltersRef.current = next;
    onFiltersChange(next);
    runRelationalFacets(next);
  };

  const clearFacetField = (field: Dimension) => {
    const next: FilterValues = { ...latestFiltersRef.current };
    delete next[field];
    latestFiltersRef.current = next;
    onFiltersChange(next);
    runRelationalFacets(next);
  };

  const pruneInvalidProviderChildren = () => {
    if (!invalidProvider.length) return;
    const next: FilterValues = { ...filters };
    for (const item of invalidProvider) {
      const f = item.field as Dimension;
      const remaining = (next[f] ?? []).filter((v) => v !== item.value);
      if (remaining.length) next[f] = remaining;
      else delete next[f];
    }
    setInvalidProvider([]);
    onFiltersChange(next);
    runRelationalFacets(next);
  };

  const handlePresetSelect = (preset: DatePresetKey) => {
    setLocalPreset(preset);
    onDatePresetChange?.(preset);
    if (preset !== 'custom') {
      const nextRange = resolveDatePreset(preset);
      onDateRangeChange(nextRange);
      if (Object.keys(filters).length > 0) runRelationalFacets(filters, nextRange);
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
        {leftSlot && <div className="ufb-group">{leftSlot}</div>}
        {/* Date Controls: Preset dropdown ONLY by default; reveal DD/MM/YYYY range pickers ONLY when 'custom' is chosen */}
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
          {activePreset === 'custom' ? (
            <div className="v5-date-pair">
              <ViDateInput
                ariaLabel="Từ ngày"
                value={dateRange.from}
                onChange={(iso) => {
                  const nextRange = { ...dateRange, from: iso };
                  onDateRangeChange(nextRange);
                  if (Object.keys(filters).length > 0) runRelationalFacets(filters, nextRange);
                }}
              />
              <span className="ufb-arrow">→</span>
              <ViDateInput
                ariaLabel="Đến ngày"
                value={dateRange.to}
                onChange={(iso) => {
                  const nextRange = { ...dateRange, to: iso };
                  onDateRangeChange(nextRange);
                  if (Object.keys(filters).length > 0) runRelationalFacets(filters, nextRange);
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              className="ufb-date-caption"
              title="Bấm để chuyển sang Tùy chọn ngày"
              onClick={() => {
                setLocalPreset('custom');
                onDatePresetChange?.('custom');
              }}
            >
              {viDate(dateRange.from)} – {viDate(dateRange.to)}
            </button>
          )}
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
            const isOpen = openFacet === field;
            const liveOpts = normalizeOptions(field, effectiveOptions);
            const opts = isOpen && frozenOptionsRef.current[field]?.length ? frozenOptionsRef.current[field]! : liveOpts;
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
                .map((v): FacetOption => ({ value: v, label: dimensionLabel(field, { [field]: v }), count: 0 })),
            ];
            const filtered = merged.filter((o) =>
              o.label.toLocaleLowerCase('vi').includes(facetSearch.trim().toLocaleLowerCase('vi')),
            );
            const allFilteredSelected = filtered.length > 0 && filtered.every((o) => selected.includes(o.value));

            return (
              <div key={field} className="ufb-facet-anchor">
                <button
                  type="button"
                  className={selected.length > 0 ? 'ufb-pill is-active' : isOpen ? 'ufb-pill is-open' : 'ufb-pill'}
                  aria-expanded={isOpen}
                  onClick={() => {
                    setFacetSearch('');
                    if (isOpen) {
                      delete frozenOptionsRef.current[field];
                      setOpenFacet(null);
                    } else {
                      frozenOptionsRef.current[field] = liveOpts;
                      setOpenFacet(field);
                    }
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
                    </div>
                    <div className="ufb-popover-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={filtered.length === 0 || allFilteredSelected}
                        onClick={() => selectAllFacetField(field, filtered.map((o) => o.value))}
                      >
                        Chọn tất cả ({filtered.length})
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={selected.length === 0}
                        onClick={() => clearFacetField(field)}
                      >
                        Bỏ chọn{selected.length > 0 ? ` (${selected.length})` : ''}
                      </button>
                    </div>
                    <div className="ufb-popover-unit">Số bên phải là số bản ghi dữ liệu khớp trong kỳ</div>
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

          {/* V8.3 Exact 1-Click KPI Filter (independent of custom metricConditions!) */}
          {showKpiQuickFilter && onKpiFilterChange && (
            <div className="ufb-kpi-quick" role="group" aria-label="Lọc nhanh theo trạng thái KPI">
              {([
                ['all', 'Mọi KPI', '', 'Hiển thị tất cả các dòng'],
                ['any_bad', 'Vượt ngưỡng', 'is-bad', 'Có ít nhất 1 chỉ số KPI vượt ngưỡng (Đỏ)'],
                ['warning_only', 'Theo dõi', 'is-warn', 'Có chỉ số ở mức theo dõi (Vàng) và không có chỉ số vượt ngưỡng'],
                ['all_good', 'Đạt toàn bộ', 'is-good', 'Tất cả chỉ số KPI áp dụng đều Đạt (Xanh); không tính nhóm chưa đủ dữ liệu'],
              ] as const).map(([mode, lbl, cls, tip]) => (
                <button
                  key={mode}
                  type="button"
                  title={tip}
                  className={activeKpiMode === mode ? `ufb-kpi-btn is-active ${cls}` : `ufb-kpi-btn ${cls}`}
                  aria-pressed={activeKpiMode === mode}
                  onClick={() => onKpiFilterChange(mode === 'all' ? null : { mode })}
                >
                  {mode !== 'all' && <i className={`ufb-dot ${cls}`}>●</i>}
                  {lbl}
                </button>
              ))}
            </div>
          )}

          {/* Advanced Slide-Over Drawer Trigger */}
          {(onConditionsChange || allowedFields.length > quickFields.length) && (
            <button
              type="button"
              aria-label="Bộ lọc nâng cao"
              className={advancedCount > 0 ? 'ufb-pill is-active' : 'ufb-pill'}
              onClick={openAdvancedDrawer}
            >
              + Thêm bộ lọc{advancedCount > 0 ? ` (${advancedCount})` : ''}
            </button>
          )}
        </div>

        {rightSlot && <div className="ufb-right">{rightSlot}</div>}
      </div>

      {/* Row 2: Active Chips Strip */}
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
          {kpiChipText && onKpiFilterChange && (
            <button
              type="button"
              className="business-chip is-active"
              onClick={() => onKpiFilterChange(null)}
            >
              {kpiChipText} ×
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
              setInvalidProvider([]);
              setConflictHints([]);
              setMatchedFacts(null);
              onFiltersChange({});
              onKpiFilterChange?.(null);
              onConditionsChange?.(undefined, undefined);
            }}
          >
            Xóa tất cả
          </button>
        </div>
      )}

      {/* True Provider Hierarchy Mismatch Banner (explicit opt-in prune, never silent!) */}
      {invalidProvider.length > 0 && (
        <div className="ufb-guard-notice" role="status">
          <span>
            Cấp con quảng cáo không thuộc cấp cha đang chọn: {invalidProvider.map((d) => `${d.fieldLabel} "${d.label}"`).join(', ')}.
          </span>
          <div className="business-inline">
            <button type="button" className="btn btn-sm btn-primary" onClick={pruneInvalidProviderChildren}>
              Bỏ cấp con không khớp
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setInvalidProvider([])}>
              Giữ nguyên
            </button>
          </div>
        </div>
      )}

      {/* Honest Zero-Match Relational Conflict Banner (preserves deliberate business filters!) */}
      {matchedFacts === 0 && conflictHints.length > 0 && (
        <div className="ufb-guard-notice" role="status">
          <span>
            Không có dữ liệu khớp đồng thời tất cả bộ lọc đang chọn (giữ nguyên điều kiện của bạn). Gợi ý gỡ xung đột:
          </span>
          <div className="business-inline">
            {conflictHints.slice(0, 3).map((h) => (
              <button
                key={h.field}
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => clearFacetField(h.field as Dimension)}
              >
                Bỏ lọc {h.fieldLabel} ({h.matchesIfCleared.toLocaleString('vi-VN')} bản ghi)
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Unsupported Filter Disclosure (e.g. Cohort / Revenue explicit compatibility) */}
      {unsupportedFilters && unsupportedFilters.length > 0 && (
        <div className="ufb-guard-notice" role="status">
          <span>
            Lưu ý phạm vi lọc: {unsupportedFilters.map((u) => `${u.label} (${u.reason})`).join(' · ')}. Các lựa chọn vẫn được giữ lại khi quay về báo cáo trước.
          </span>
        </div>
      )}

      {/* Slide-Over Advanced Filter Drawer (Portaled to document.body above topbar) */}
      {drawerOpen && typeof document !== 'undefined' && createPortal(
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
                {(() => {
                  const baseOpts = normalizeOptions(drawerField, effectiveOptions);
                  const sel = filterDraft[drawerField] ?? [];
                  const knownDrawer = new Set(baseOpts.map((o) => o.value));
                  const mergedDrawer: FacetOption[] = [
                    ...baseOpts,
                    ...sel
                      .filter((v) => !knownDrawer.has(v))
                      .map((v): FacetOption => ({ value: v, label: dimensionLabel(drawerField, { [drawerField]: v }), count: 0 })),
                  ];
                  const visibleDrawer = mergedDrawer.filter((o) =>
                    o.label.toLocaleLowerCase('vi').includes(drawerSearch.trim().toLocaleLowerCase('vi')),
                  );
                  const allDrawerSelected = visibleDrawer.length > 0 && visibleDrawer.every((o) => sel.includes(o.value));
                  return (
                    <>
                      <div className="ufb-popover-actions" style={{ marginBottom: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={visibleDrawer.length === 0 || allDrawerSelected}
                          onClick={() => {
                            const mergedVals = Array.from(new Set([...sel, ...visibleDrawer.map((o) => o.value)]));
                            setFilterDraft({ ...filterDraft, [drawerField]: mergedVals });
                          }}
                        >
                          Chọn tất cả ({visibleDrawer.length})
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={sel.length === 0}
                          onClick={() => {
                            const next = { ...filterDraft };
                            delete next[drawerField];
                            setFilterDraft(next);
                          }}
                        >
                          Bỏ chọn{sel.length > 0 ? ` (${sel.length})` : ''}
                        </button>
                      </div>
                      <div className="ufb-drawer-values">
                        {visibleDrawer.length === 0 ? (
                          <div className="ufb-empty">Không có giá trị phù hợp</div>
                        ) : (
                          visibleDrawer.map((opt) => (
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
                          ))
                        )}
                      </div>
                    </>
                  );
                })()}
              </section>

              {onConditionsChange && (
                <>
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
                </>
              )}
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
                    onFiltersChange(filterDraft);
                    runRelationalFacets(filterDraft);
                    onConditionsChange?.(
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
