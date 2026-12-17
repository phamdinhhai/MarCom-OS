'use client';

import { useState } from 'react';
import { KpiValue } from './kpi-value';
import {
  DIMENSIONS, METRIC_CATEGORIES, businessMetricLabel, businessMetricUnit, businessMetricValue,
  dimensionLabel, type BusinessReport, type Condition, type ConditionGroup, type Dimension,
  type FilterValues, type KpiFilterSpec, type ReportBlock, type ReportRow, type Selection,
} from '@/lib/cloud/business-report';

const dimensionKeys = Object.keys(DIMENSIONS) as Dimension[];

export function BusinessValue({ row, metric }: { row: ReportRow; metric: string }) {
  const status = (row.kpi as Record<string, React.ComponentProps<typeof KpiValue>['evaluation']> | undefined)?.[metric];
  return <KpiValue evaluation={status}>{businessMetricValue(metric, row[metric], typeof row.currency === 'string' ? row.currency : 'VND')}</KpiValue>;
}

export function BusinessMetricPicker({ value, change, defaults, label = 'Chọn chỉ số', allowed }: {
  value: string[]; change: (next: string[]) => void; defaults: string[]; label?: string; allowed?: string[];
}) {
  const [search, setSearch] = useState('');
  function move(index: number, step: number) {
    const next = [...value];
    [next[index], next[index + step]] = [next[index + step]!, next[index]!];
    change(next);
  }
  return (
    <details className="business-picker">
      <summary>{label} ({value.length})</summary>
      <div className="business-picker-popover">
        <div className="business-inline">
          <input type="search" aria-label="Tìm chỉ số" placeholder="Tìm chỉ số..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => change(defaults)}>Khôi phục mặc định</button>
        </div>
        <div className="business-picker-options">
          {Object.entries(METRIC_CATEGORIES).map(([category, metrics]) => {
            const matches = metrics.filter((key) => (!allowed || allowed.includes(key))
              && `${key} ${businessMetricLabel(key)}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
            if (!matches.length) return null;
            return <fieldset key={category}><legend>{category}</legend>{matches.map((key) => (
              <label key={key}><input type="checkbox" checked={value.includes(key)} onChange={(e) => change(e.target.checked ? [...value, key] : value.filter((v) => v !== key))} /> {businessMetricLabel(key)}</label>
            ))}</fieldset>;
          })}
        </div>
        <ol className="business-column-order">
          {value.map((metric, index) => <li key={metric}>
            <span>{businessMetricLabel(metric)}</span>
            <button type="button" disabled={index === 0} aria-label={`Đưa ${businessMetricLabel(metric)} lên`} onClick={() => move(index, -1)}>↑</button>
            <button type="button" disabled={index === value.length - 1} aria-label={`Đưa ${businessMetricLabel(metric)} xuống`} onClick={() => move(index, 1)}>↓</button>
          </li>)}
        </ol>
      </div>
    </details>
  );
}

export function BusinessGroups({ value, change, allowed = dimensionKeys, limit = 4 }: {
  value: Dimension[]; change: (next: Dimension[]) => void; allowed?: Dimension[]; limit?: number;
}) {
  return <details className="business-picker"><summary>{value.length ? value.map((key) => DIMENSIONS[key]).join(' → ') : 'Không phân nhóm'}</summary>
    <div className="business-picker-popover">
      <div className="business-picker-options">
        {allowed.map((key) => <label key={key}><input type="checkbox" checked={value.includes(key)} disabled={!value.includes(key) && value.length >= limit}
          onChange={(e) => change(e.target.checked ? [...value, key] : value.filter((item) => item !== key))} /> {DIMENSIONS[key]}</label>)}
      </div>
      {value.length > 1 && <ol className="business-column-order">{value.map((key, index) => (
        <li key={key}><span>{DIMENSIONS[key]}</span><button type="button" disabled={index === 0} aria-label={`Đưa ${DIMENSIONS[key]} lên`}
          onClick={() => { const next = [...value]; [next[index - 1], next[index]] = [key, next[index - 1]!]; change(next); }}>↑</button></li>
      ))}</ol>}
    </div>
  </details>;
}

/**
 * Single unified "Phân tích theo" popover combining 1-click analytical presets AND multi-level Pivot breakdown.
 * Eliminates the duplicate [Phân tích theo] + [Phân nhóm] button pair.
 */
export function AnalyzeByPicker({
  modes,
  groupBy,
  onSelectMode,
  onChangeGroupBy,
  allowed = dimensionKeys,
  limit = 4,
}: {
  modes: { id: string; label: string; groupBy: Dimension[]; metrics: string[] }[];
  groupBy: Dimension[];
  onSelectMode: (mode: { id: string; label: string; groupBy: Dimension[]; metrics: string[] }) => void;
  onChangeGroupBy: (next: Dimension[]) => void;
  allowed?: Dimension[];
  limit?: number;
}) {
  const currentLabel = groupBy.length ? groupBy.map((k) => DIMENSIONS[k]).join(' → ') : 'Tổng hợp toàn kỳ';
  return (
    <details className="business-picker">
      <summary aria-label="Phân tích theo">
        <span style={{ color: '#64748b', fontWeight: 500, marginRight: 4 }}>Phân tích theo:</span>
        <strong>{currentLabel}</strong>
      </summary>
      <div className="business-picker-popover" style={{ minWidth: 320 }}>
        <div className="business-settings-block">
          <span className="business-settings-label">Góc nhìn nhanh (1 chạm)</span>
          <div className="analyze-mode-grid">
            {modes.map((m) => {
              const active = JSON.stringify(m.groupBy) === JSON.stringify(groupBy);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={active ? 'business-chip is-active' : 'business-chip'}
                  aria-pressed={active}
                  onClick={() => onSelectMode(m)}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="business-settings-block" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
          <span className="business-settings-label">Tách thêm tầng con · Pivot (tối đa {limit} tầng)</span>
          <div className="business-picker-options" style={{ maxHeight: 160 }}>
            {allowed.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={groupBy.includes(key)}
                  disabled={!groupBy.includes(key) && groupBy.length >= limit}
                  onChange={(e) => onChangeGroupBy(e.target.checked ? [...groupBy, key] : groupBy.filter((item) => item !== key))}
                />{' '}
                {DIMENSIONS[key]}
              </label>
            ))}
          </div>
          {groupBy.length > 1 && (
            <ol className="business-column-order">
              {groupBy.map((key, index) => (
                <li key={key}>
                  <span>{index + 1}. {DIMENSIONS[key]}</span>
                  <button
                    type="button"
                    disabled={index === 0}
                    aria-label={`Đưa ${DIMENSIONS[key]} lên`}
                    onClick={() => {
                      const next = [...groupBy];
                      [next[index - 1], next[index]] = [key, next[index - 1]!];
                      onChangeGroupBy(next);
                    }}
                  >
                    ↑
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </details>
  );
}

/**
 * Subject-anchored secondary breakdown picker for Marketing & Sale reports.
 * Primary entity is locked by the page; this ONLY adds/removes valid sub-levels (max 2).
 */
export function BreakdownPicker({
  primary,
  extras,
  allowed,
  onChange,
  limit = 2,
}: {
  primary: Dimension;
  extras: Dimension[];
  allowed: Dimension[];
  onChange: (nextExtras: Dimension[]) => void;
  limit?: number;
}) {
  const options = allowed.filter((d) => d !== primary);
  return (
    <div className="business-inline" style={{ gap: 6 }}>
      <details className="business-picker is-left-popover">
        <summary aria-label="Tách thêm tầng phân tích">
          {extras.length === 0 ? (
            <span>+ Tách thêm tầng</span>
          ) : (
            <span>
              <span style={{ color: '#64748b', fontWeight: 500 }}>Tách thêm: </span>
              <strong>{extras.map((k) => DIMENSIONS[k]).join(' → ')}</strong>
            </span>
          )}
        </summary>
        <div className="business-picker-popover" style={{ minWidth: 250 }}>
          <div className="business-settings-block">
            <span className="business-settings-label">
              Tách nhỏ từng dòng {DIMENSIONS[primary]} theo (tối đa {limit} tầng):
            </span>
            <div className="business-picker-options" style={{ maxHeight: 160 }}>
              {options.map((key) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={extras.includes(key)}
                    disabled={!extras.includes(key) && extras.length >= limit}
                    onChange={(e) =>
                      onChange(e.target.checked ? [...extras, key] : extras.filter((item) => item !== key))
                    }
                  />{' '}
                  {DIMENSIONS[key]}
                </label>
              ))}
            </div>
          </div>
        </div>
      </details>
      {extras.length > 0 && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          aria-label="Thu gọn về 1 tầng chính"
          onClick={() => onChange([])}
        >
          Thu về {DIMENSIONS[primary]} ×
        </button>
      )}
    </div>
  );
}

/** Table-scoped KPI row filter placed directly on the table toolbar (never mixed into Overview global bar). */
export function KpiRowQuickFilter({
  value,
  onChange,
}: {
  value?: KpiFilterSpec | null;
  onChange: (next: KpiFilterSpec | null) => void;
}) {
  const activeMode = value?.mode ?? 'all';
  return (
    <div className="ufb-kpi-quick" role="group" aria-label="Lọc dòng bảng theo trạng thái KPI">
      {([
        ['all', 'Mọi KPI', '', 'Hiển thị tất cả các dòng'],
        ['any_bad', 'Vượt ngưỡng', 'is-bad', 'Chỉ hiện dòng có ít nhất 1 KPI vượt ngưỡng (Đỏ)'],
        ['warning_only', 'Theo dõi', 'is-warn', 'Chỉ hiện dòng có KPI ở mức theo dõi (Vàng) và không có Đỏ'],
        ['all_good', 'Đạt toàn bộ', 'is-good', 'Chỉ hiện dòng đạt toàn bộ KPI áp dụng (Xanh)'],
      ] as const).map(([mode, lbl, cls, tip]) => (
        <button
          key={mode}
          type="button"
          title={tip}
          className={activeMode === mode ? `ufb-kpi-btn is-active ${cls}` : `ufb-kpi-btn ${cls}`}
          aria-pressed={activeMode === mode}
          onClick={() => onChange(mode === 'all' ? null : { mode })}
        >
          {mode !== 'all' && <i className={`ufb-dot ${cls}`}>●</i>}
          {lbl}
        </button>
      ))}
    </div>
  );
}

export function BusinessFilters({ values, options, change, allowed = dimensionKeys, conditions, metricConditions, changeConditions }: {
  values: FilterValues;
  options: BusinessReport['filterOptions'];
  change: (next: FilterValues) => void;
  allowed?: Dimension[];
  conditions?: ConditionGroup;
  metricConditions?: ConditionGroup;
  changeConditions?: (rows: ConditionGroup | undefined, metrics: ConditionGroup | undefined) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [field, setField] = useState<Dimension>('platform');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<FilterValues>({});
  const [rowDraft, setRowDraft] = useState<ConditionGroup | undefined>();
  const [metricDraft, setMetricDraft] = useState<ConditionGroup | undefined>();
  const activeField = allowed.includes(field) ? field : allowed[0] ?? 'platform';
  const entries = (options?.[activeField] ?? []).map((option) => typeof option === 'string'
    ? { value: option, label: dimensionLabel(activeField, { [activeField]: option }) } : option);
  const selected = draft[activeField] ?? [];
  const knownValues = new Set(entries.map((entry) => entry.value));
  const matches = [
    ...entries,
    ...selected.filter((value) => !knownValues.has(value)).map((value) => ({ value, label: dimensionLabel(activeField, { [activeField]: value }) })),
  ].filter((entry) => entry.label.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
  return <div className="business-filter">
    <div className="business-inline">
      <button className="btn btn-sm btn-ghost" type="button" aria-expanded={editing} onClick={() => {
        if (!editing) { setDraft(values); setRowDraft(conditions); setMetricDraft(metricConditions); setSearch(''); }
        setEditing(!editing);
      }}>Bộ lọc</button>
      {Object.entries(values).flatMap(([key, items]) => items.map((value) => {
        const dimension = key as Dimension;
        const match = options?.[dimension]?.find((option) => typeof option === 'object' && option.value === value);
        const label = typeof match === 'object' ? match.label : dimensionLabel(dimension, { [dimension]: value });
        return <button className="business-chip" type="button" key={`${key}:${value}`} onClick={() => change({ ...values, [key]: items.filter((item) => item !== value) })}
          aria-label={`Bỏ lọc ${DIMENSIONS[dimension]} ${label}`}>{DIMENSIONS[dimension]} · {label} ×</button>;
      }))}
      {(conditions?.conditions.length || metricConditions?.conditions.length) ? <span className="business-chip">Có điều kiện nâng cao</span> : null}
      {Object.values(values).some((items) => items.length) || conditions?.conditions.length || metricConditions?.conditions.length
        ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => { change({}); changeConditions?.(undefined, undefined); setEditing(false); }}>Xóa bộ lọc</button> : null}
    </div>
    {editing && <div className="business-filter-editor">
      <div className="business-inline">
        <label>Trường <select value={activeField} onChange={(e) => { setField(e.target.value as Dimension); setSearch(''); }}>
          {allowed.map((key) => <option key={key} value={key}>{DIMENSIONS[key]}{draft[key]?.length ? ` (${draft[key]!.length})` : ''}</option>)}
        </select></label>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Tìm giá trị" placeholder="Tìm giá trị" />
      </div>
      <div className="business-inline" style={{ justifyContent: 'space-between', marginTop: 6 }}>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={matches.length === 0 || matches.every((m) => selected.includes(m.value))}
          onClick={() => setDraft({ ...draft, [activeField]: Array.from(new Set([...selected, ...matches.map((m) => m.value)])) })}
        >
          Chọn tất cả ({matches.length})
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={selected.length === 0}
          onClick={() => {
            const next = { ...draft };
            delete next[activeField];
            setDraft(next);
          }}
        >
          Bỏ chọn{selected.length > 0 ? ` (${selected.length})` : ''}
        </button>
      </div>
      <div className="business-filter-values">
        {matches.map(({ value, label }) => <label key={value}><input type="checkbox" checked={selected.includes(value)}
          onChange={(e) => setDraft({ ...draft, [activeField]: e.target.checked ? [...selected, value] : selected.filter((item) => item !== value) })} /> {label}</label>)}
        {matches.length === 0 && <div>Không có giá trị phù hợp</div>}
      </div>
      {changeConditions && <details className="business-picker"><summary>Điều kiện nâng cao</summary>
        <fieldset><legend>Dữ liệu nguồn</legend><ConditionEditor group={rowDraft} change={setRowDraft} fields={allowed.map((key) => [key, DIMENSIONS[key]])} /></fieldset>
        <fieldset><legend>Chỉ số sau tổng hợp</legend><ConditionEditor group={metricDraft} change={setMetricDraft} fields={Object.values(METRIC_CATEGORIES).flat().map((key) => [key, businessMetricLabel(key)])} numeric /></fieldset>
      </details>}
      <div className="business-inline"><button type="button" className="btn btn-sm btn-primary" disabled={!validGroup(rowDraft) || !validGroup(metricDraft, true)}
        onClick={() => { change(draft); changeConditions?.(rowDraft?.conditions.length ? rowDraft : undefined, metricDraft?.conditions.length ? metricDraft : undefined); setEditing(false); }}>Áp dụng</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>Hủy</button>
      </div>
    </div>}
  </div>;
}

export function validGroup(group: ConditionGroup | undefined, numeric = false): boolean {
  return !group || group.conditions.every((item) => 'conditions' in item
    ? item.conditions.length > 0 && validGroup(item, numeric)
    : ['is_empty', 'is_not_empty'].includes(item.operator) || validConditionValue(item, numeric));
}

function validConditionValue(item: Condition, numeric: boolean) {
  if (item.value == null || String(item.value).trim() === '') return false;
  if (!numeric || item.operator === 'status') return true;
  const values = String(item.value).split(',').map((value) => value.trim());
  if (values.some((value) => !value || !Number.isFinite(Number(value)))) return false;
  return item.operator === 'between' ? values.length === 2 && Number(values[0]) <= Number(values[1]) : values.length === 1;
}

export function ConditionEditor({ group, change, fields, numeric = false, depth = 0 }: {
  group?: ConditionGroup; change: (next: ConditionGroup) => void; fields: [string, string][]; numeric?: boolean; depth?: number;
}) {
  const state = group ?? { logic: 'AND', conditions: [] };
  const ops = numeric ? [['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'], ['eq', '='], ['between', 'Trong khoảng']]
    : [['eq', 'Bằng'], ['neq', 'Khác'], ['in', 'Thuộc danh sách'], ['not_in', 'Ngoài danh sách'], ['contains', 'Có chứa'],
      ['starts_with', 'Bắt đầu bằng'], ['ends_with', 'Kết thúc bằng'], ['is_empty', 'Trống'], ['is_not_empty', 'Có giá trị']];
  const replace = (index: number, next: Condition | ConditionGroup) => change({ ...state,
    conditions: state.conditions.map((item, i) => i === index ? next : item) });
  return <div className="business-condition">
    <div className="business-inline">
      <select aria-label="Cách kết hợp điều kiện" value={state.logic} onChange={(e) => change({ ...state, logic: e.target.value as 'AND' | 'OR' })}>
        <option value="AND">VÀ</option><option value="OR">HOẶC</option>
      </select>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => change({ ...state, conditions: [...state.conditions, { field: fields[0]?.[0] ?? '', operator: ops[0]![0]!, value: '' }] })}>Thêm điều kiện</button>
      {depth < 2 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => change({ ...state, conditions: [...state.conditions, { logic: 'OR', conditions: [] }] })}>Thêm nhóm</button>}
    </div>
    {state.conditions.map((item, index) => <div className="business-inline" key={index}>
      {'conditions' in item ? <ConditionEditor group={item} change={(next) => replace(index, next)} fields={fields} numeric={numeric} depth={depth + 1} /> : <>
        <select aria-label="Trường điều kiện" value={item.field} onChange={(e) => replace(index, { field: e.target.value, operator: ops[0]![0]!, value: '' })}>
          {fields.map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select>
        <select aria-label="Toán tử" value={item.operator} onChange={(e) => replace(index, { ...item, operator: e.target.value, value: '' })}>
          {ops.map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          {numeric && ['pl_pct', 'cost_per_c2b', 'cost_per_c3'].includes(item.field) && <option value="status">Trạng thái KPI</option>}
        </select>
        {item.operator === 'status' ? <select aria-label="Trạng thái KPI" value={item.value as string ?? ''} onChange={(e) => replace(index, { ...item, value: e.target.value })}>
          <option value="" disabled>Chọn trạng thái</option><option value="GOOD">Tốt</option><option value="WARNING">Theo dõi</option>
          <option value="BAD">Cần kiểm tra</option><option value="UNAVAILABLE">Không có dữ liệu</option>
          <option value="INSUFFICIENT_DATA">Thiếu dữ liệu</option><option value="NOT_APPLICABLE">Không áp dụng</option>
        </select> : !['is_empty', 'is_not_empty'].includes(item.operator) && <input aria-label="Giá trị điều kiện" inputMode={numeric ? 'decimal' : 'text'}
          placeholder={['between', 'in', 'not_in'].includes(item.operator) ? 'Phân cách bằng dấu phẩy' : numeric && businessMetricUnit(item.field) === '%' ? 'Phần trăm, ví dụ 30' : 'Giá trị'}
          value={Array.isArray(item.value) ? item.value.join(',') : item.value ?? ''} onChange={(e) => replace(index, { ...item, value: e.target.value })} />}
      </>}
      <button type="button" className="btn btn-sm btn-ghost" aria-label="Xóa điều kiện" onClick={() => change({ ...state, conditions: state.conditions.filter((_, i) => i !== index) })}>×</button>
    </div>)}
  </div>;
}

export function conditionPayload(group: ConditionGroup | undefined, numeric = false): ConditionGroup | undefined {
  if (!group?.conditions.length) return undefined;
  return { ...group, conditions: group.conditions.map((item) => {
    if ('conditions' in item) return conditionPayload(item, numeric) ?? item;
    if (['is_empty', 'is_not_empty'].includes(item.operator)) return { field: item.field, operator: item.operator };
    if (item.operator === 'status') return item;
    if (numeric && (typeof item.value === 'number' || (Array.isArray(item.value) && item.value.every((value) => typeof value === 'number')))) return item;
    const values = String(item.value ?? '').split(',').map((value) => value.trim());
    if (numeric) {
      const factor = businessMetricUnit(item.field) === '%' ? 100 : 1;
      const numbers = values.map((value) => value ? Number(value) / factor : NaN);
      return { ...item, value: item.operator === 'between' ? numbers : numbers[0] };
    }
    return { ...item, value: ['in', 'not_in'].includes(item.operator) ? values : String(item.value ?? '').trim() };
  }) };
}

export type TableColumnGroup = {
  label: string;
  colSpan: number;
  tone?: 'neutral' | 'cohort' | 'event';
  hint?: string;
};

export function BusinessTable({
  block,
  metrics,
  groupBy,
  selection,
  toggle,
  sort,
  sortBy,
  showTotal = true,
  columnGroups,
  columnLabels,
  columnTooltips,
  renderDimensionCell,
  actionColumn,
  emptyMessage = 'Không có nhóm nào trong phạm vi đã chọn.',
}: {
  block?: ReportBlock;
  metrics: string[];
  groupBy: Dimension[];
  selection?: Selection[];
  toggle?: (next: Selection) => void;
  sort?: { field: string; direction: 'asc' | 'desc' };
  sortBy?: (key: string) => void;
  showTotal?: boolean;
  columnGroups?: TableColumnGroup[];
  columnLabels?: Record<string, string>;
  columnTooltips?: Record<string, string>;
  renderDimensionCell?: (field: Dimension, row: ReportRow) => React.ReactNode;
  actionColumn?: { header: string; renderCell: (row: ReportRow) => React.ReactNode };
  emptyMessage?: string;
}) {
  if (!block) return null;
  // Hide rows with zero observed metric values across all displayed columns (e.g. inactive marketer in period)
  const visibleRows = block.rows.filter((row) =>
    metrics.some((m) => typeof row[m] === 'number' && Number.isFinite(row[m])),
  );
  const rowsToRender = visibleRows.length > 0 ? visibleRows : block.rows;
  const leadingCols = Math.max(1, groupBy.length) + (toggle && groupBy.length ? 1 : 0);
  const hasGroups = Boolean(columnGroups && columnGroups.length > 0 && columnGroups.reduce((s, g) => s + g.colSpan, 0) === metrics.length);
  const groupStartIndices = new Set<number>();
  if (hasGroups && columnGroups) {
    let cursor = 0;
    for (let i = 0; i < columnGroups.length; i += 1) {
      if (i > 0) groupStartIndices.add(cursor);
      cursor += columnGroups[i]!.colSpan;
    }
  }

  return <div className="v5-table-wrap business-table"><table className="v5-table">
    <thead>
      {hasGroups && (
        <tr className="v5-th-group-row">
          <th colSpan={leadingCols} className="v5-th-group is-neutral is-sticky-lead" />
          {columnGroups!.map((grp, idx) => (
            <th
              key={`${grp.label}-${idx}`}
              colSpan={grp.colSpan}
              title={grp.hint}
              className={`v5-th-group is-${grp.tone ?? 'neutral'}`}
            >
              {grp.label}
            </th>
          ))}
          {actionColumn && <th className="v5-th-group is-neutral is-sticky-action" />}
        </tr>
      )}
      <tr>
        {toggle && groupBy.length > 0 && <th aria-label="Chọn dòng" className="is-sticky-check" />}
        {groupBy.length ? groupBy.map((key, idx) => (
          <th key={key} className={idx === 0 ? (toggle ? 'is-sticky-entity has-check' : 'is-sticky-entity') : undefined}>
            {DIMENSIONS[key]}
          </th>
        )) : <th className="is-sticky-entity">Phạm vi</th>}
        {metrics.map((key, mIdx) => {
          const defaultTip = key === 'c1'
            ? 'C1 · Reach (cộng Ads): cộng dồn Reach từ cấp Quảng cáo theo ngày — dùng làm mẫu số chuẩn cho Giá C1 (CPM) và C2/C1.'
            : key === 'c1_account'
              ? 'C1 · Reach (cấp TK): Reach lấy ở cấp Tài khoản theo ngày (đã khử trùng người xem giữa các quảng cáo trong cùng 1 tài khoản).'
              : undefined;
          const label = columnLabels?.[key] ?? businessMetricLabel(key);
          const tip = columnTooltips?.[key] ?? defaultTip;
          const cls = groupStartIndices.has(mIdx) ? 'is-num is-group-start' : 'is-num';
          return (
            <th
              className={cls}
              key={key}
              title={tip}
              aria-sort={sort?.field === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
            >
              {sortBy ? (
                <button type="button" onClick={() => sortBy(key)}>
                  {label} {sort?.field === key ? (sort.direction === 'asc' ? '↑' : '↓') : ''}
                </button>
              ) : (
                label
              )}
            </th>
          );
        })}
        {actionColumn && <th className="is-sticky-action">{actionColumn.header}</th>}
      </tr>
    </thead>
    <tbody>{rowsToRender.map((row, index) => {
      const key = Object.fromEntries(groupBy.map((field) => [field, String(row[field] ?? 'unknown')])) as Selection;
      const checked = selection?.some((item) => groupBy.every((field) => item[field] === key[field])) ?? false;
      return <tr key={row.key ?? `${JSON.stringify(key)}-${index}`} className={checked ? 'is-selected' : undefined}>
        {toggle && groupBy.length > 0 && <td className="is-sticky-check"><input type="checkbox" aria-label={`Xem Ads · ${groupBy.map((field) => dimensionLabel(field, row)).join(' / ')}`} checked={checked} onChange={() => toggle(key)} /></td>}
        {groupBy.length ? groupBy.map((field, idx) => (
          <th scope="row" key={field} className={idx === 0 ? (toggle ? 'is-sticky-entity has-check' : 'is-sticky-entity') : undefined}>
            {renderDimensionCell ? renderDimensionCell(field, row) : dimensionLabel(field, row)}
          </th>
        )) : <th scope="row" className="is-sticky-entity">Tổng quan</th>}
        {metrics.map((metric, mIdx) => <td className={groupStartIndices.has(mIdx) ? 'is-num is-group-start' : 'is-num'} key={metric}><BusinessValue row={row} metric={metric} /></td>)}
        {actionColumn && <td className="is-sticky-action">{actionColumn.renderCell(row)}</td>}
      </tr>;
    })}</tbody>
    {showTotal && <tfoot><tr><th scope="row" colSpan={leadingCols} className="is-sticky-lead">Tất cả kết quả</th>
      {metrics.map((metric, mIdx) => <td className={groupStartIndices.has(mIdx) ? 'is-num is-group-start' : 'is-num'} key={metric}><BusinessValue row={block.summary} metric={metric} /></td>)}
      {actionColumn && <td className="is-sticky-action" />}</tr></tfoot>}
  </table>{!rowsToRender.length && <p className="empty">{emptyMessage}</p>}</div>;
}
