'use client';

import { useMemo, useState } from 'react';
import {
  businessMetricLabel, businessMetricUnit, businessMetricValue, dimensionLabel,
  viDate, type Dimension, type Grain, type ReportRow,
} from '@/lib/cloud/business-report';
import type { KpiEvaluations } from './kpi-value';
import { BusinessGroups, BusinessMetricPicker } from './business-report-controls';

export type TrendConfig = { grain: Grain; groupBy: Dimension[]; metrics: string[]; view: 'line' | 'bar' | 'combo'; normalized?: boolean; selected?: string[] };
export const DEFAULT_TREND: TrendConfig = { grain: 'day', groupBy: [], metrics: ['spend', 'collected_revenue', 'c3'], view: 'line' };
const colors = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

const DAY_MS = 86_400_000;
type DateRange = { from: string; to: string };

export function reportDay(value: string): number {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date.getTime() / DAY_MS : NaN;
}

export function canCompareReportRanges(current: DateRange, prior: DateRange) {
  const from = reportDay(current.from);
  const to = reportDay(current.to);
  const priorFrom = reportDay(prior.from);
  const priorTo = reportDay(prior.to);
  return to >= from && priorTo < from && to - from === priorTo - priorFrom;
}

function timeline(range: DateRange, grain: Grain): string[] {
  const firstDay = reportDay(range.from);
  const lastDay = reportDay(range.to);
  if (!(firstDay <= lastDay)) return [];
  const start = new Date(firstDay * DAY_MS);
  const end = new Date(lastDay * DAY_MS);
  if (grain === 'month') start.setUTCDate(1);
  if (grain === 'week') start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const dates: string[] = [];
  for (const date = start; date <= end && dates.length < 367; ) {
    dates.push(date.toISOString().slice(0, 10));
    if (grain === 'month') date.setUTCMonth(date.getUTCMonth() + 1);
    else date.setUTCDate(date.getUTCDate() + (grain === 'week' ? 7 : 1));
  }
  return dates;
}

export function BusinessTrend({ trend, change, rows, range, allowed, comparison, toggleComparison }: {
  trend: TrendConfig; change: (value: TrendConfig) => void; rows: ReportRow[];
  range: { from: string; to: string }; allowed?: Dimension[];
  comparison?: { range: { from: string; to: string }; rows: ReportRow[] };
  toggleComparison?: (value: boolean) => void;
}) {
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const dates = useMemo(() => timeline(range, trend.grain), [range, trend.grain]);
  const compatible = Boolean(comparison && trend.grain === 'day' && canCompareReportRanges(range, comparison.range));
  const series = useMemo(() => {
    const compareDates = compatible && comparison ? timeline(comparison.range, 'day') : [];
    const aligned = new Map(compareDates.map((date, index) => [date, dates[index]]));
    const dateSet = new Set(dates);
    const groups = new Map<string, { label: string; points: Map<string, ReportRow>; prior: Map<string, ReportRow> }>();
    function addRow(row: ReportRow, date: string | undefined, prior: boolean) {
      if (!date || !dateSet.has(date)) return;
      const key = JSON.stringify(trend.groupBy.map((field) => row[field] ?? 'unknown'));
      const group = groups.get(key) ?? {
        label: trend.groupBy.length ? trend.groupBy.map((field) => dimensionLabel(field, row)).join(' / ') : 'Toàn bộ',
        points: new Map<string, ReportRow>(),
        prior: new Map<string, ReportRow>(),
      };
      groups.set(key, group);
      (prior ? group.prior : group.points).set(date, prior ? { ...row, sourceDate: row.date } : row);
    }
    rows.forEach((row) => addRow(row, row.date, false));
    if (compatible) comparison?.rows.forEach((row) => addRow(row, aligned.get(row.date ?? ''), true));
    return Array.from(groups, ([id, group], index) => ({ ...group, id, color: colors[index % colors.length]! }));
  }, [rows, trend.groupBy, comparison, dates, compatible]);
  const selected = trend.selected ?? series.slice(0, 5).map((item) => item.id);
  const visible = series.filter((item) => selected.includes(item.id));
  return <section className="business-panel" aria-label="Xu hướng">
    <div className="business-section-head">
      <h2>Xu hướng hiệu quả</h2>
      <div className="business-inline">
        <select aria-label="Độ dài kỳ trên biểu đồ" value={trend.grain} onChange={(e) => change({ ...trend, grain: e.target.value as Grain })}>
          <option value="day">Theo ngày</option><option value="week">Theo tuần</option><option value="month">Theo tháng</option>
        </select>
        <select aria-label="Dạng biểu đồ" value={trend.view} onChange={(e) => change({ ...trend, view: e.target.value as TrendConfig['view'] })}>
          <option value="line">Đường</option><option value="bar">Cột</option><option value="combo">Đường và cột</option>
        </select>
        <label className="business-toggle"><input type="checkbox" checked={Boolean(trend.normalized)} onChange={(e) => change({ ...trend, normalized: e.target.checked })} /> Chuẩn hóa (% mốc đầu kỳ)</label>
        {toggleComparison && <label className="business-toggle"><input type="checkbox" checked={Boolean(comparison)} onChange={(e) => toggleComparison(e.target.checked)} /> So kỳ trước</label>}
        <BusinessGroups value={trend.groupBy} change={(groupBy) => change({ ...trend, groupBy, selected: undefined })} allowed={allowed} limit={3} />
        <BusinessMetricPicker label="Chỉ số biểu đồ" value={trend.metrics} defaults={DEFAULT_TREND.metrics} change={(metrics) => change({ ...trend, metrics })} />
      </div>
    </div>
    {series.length > 1 && <div className="business-legend" role="group" aria-label="Chuỗi hiển thị trên biểu đồ">
      <span className="business-legend-label">Chuỗi ({visible.length}/{series.length}):</span>
      {series.map((item) => {
        const active = selected.includes(item.id);
        return <button key={item.id} type="button" className={active ? 'business-chip is-active' : 'business-chip'}
          aria-pressed={active}
          onClick={() => change({ ...trend, selected: active ? selected.filter((id) => id !== item.id) : [...selected, item.id] })}>
          <span style={{ color: item.color }}>●</span> {item.label}
        </button>;
      })}
    </div>}
    {trend.normalized && <div className="business-coverage">Chế độ chuẩn hóa: mốc 100% tại điểm dữ liệu hợp lệ đầu tiên của từng chuỗi; rê chuột để xem giá trị thực gốc.</div>}
    {comparison && <div className="business-coverage">
      {compatible ? <>Kỳ trước {viDate(comparison.range.from)} – {viDate(comparison.range.to)} · Căn theo ngày thứ n trong mỗi kỳ</>
        : <>Không thể căn kỳ so sánh. Chọn Theo ngày và dùng hai kỳ có cùng số ngày, không chồng lấn.</>}
    </div>}
    <div className="business-chart-grid">
      {trend.metrics.map((metric) => <TrendPanel key={metric} metric={metric} dates={dates} series={visible}
        view={trend.view} normalized={Boolean(trend.normalized)} activeDate={activeDate} hover={setActiveDate} />)}
    </div>
  </section>;
}

function TrendPanel({ metric, dates, series, view, normalized, activeDate, hover }: {
  metric: string; dates: string[]; series: { id: string; label: string; color: string; points: Map<string, ReportRow>; prior: Map<string, ReportRow> }[];
  view: TrendConfig['view']; normalized: boolean; activeDate: string | null; hover: (value: string | null) => void;
}) {
  const plot = { left: 74, right: 602, top: 13, bottom: 147 };
  const comparable = series.flatMap((item) => [
    { ...item, comparison: false },
    ...(item.prior.size ? [{ ...item, id: `prior:${item.id}`, label: `${item.label} · Kỳ trước`, points: item.prior, comparison: true }] : []),
  ]);
  const points = comparable.map((item) => {
    const rawValues = dates.map((date) => {
      const raw = item.points.get(date)?.[metric];
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
    });
    const baseIdx = rawValues.findIndex((v) => v !== null && v !== 0);
    const baseVal = baseIdx >= 0 ? rawValues[baseIdx]! : null;
    const baseDate = baseIdx >= 0 ? dates[baseIdx]! : null;
    const values = normalized
      ? rawValues.map((v) => (v !== null && baseVal ? (v / baseVal) * 100 : null))
      : rawValues;
    return { ...item, rawValues, values, baseVal, baseDate };
  });
  const actual = points.flatMap((item) => item.values).filter((point): point is number => point !== null);
  const thresholds = normalized ? [] : series.flatMap((item) => [...item.points.values()].flatMap((row) => {
    const evaluation = (row.kpi as KpiEvaluations | undefined)?.[metric];
    return evaluation && evaluation.lower != null && evaluation.upper != null && evaluation.status !== 'NOT_APPLICABLE'
      ? [[evaluation.lower, evaluation.upper]] : [];
  }));
  const first = thresholds[0];
  const overlay = first && thresholds.every((pair) => pair[0] === first[0] && pair[1] === first[1]) ? first : [];
  const high = Math.max(normalized ? 100 : 0, ...actual, ...overlay);
  const low = Math.min(0, ...actual, ...overlay);
  const step = (plot.right - plot.left) / Math.max(1, dates.length);
  const x = (index: number) => plot.left + step * (index + 0.5);
  const y = (value: number) => plot.bottom - (value - low) / (high - low || 1) * (plot.bottom - plot.top);
  const barWidth = Math.min(20, step * 0.8 / Math.max(points.length, 1));
  const labelStep = Math.max(1, Math.ceil(dates.length / 6));
  const active = activeDate == null ? -1 : dates.indexOf(activeDate);
  const formatAxis = (val: number) => normalized ? `${Math.round(val)}%` : businessMetricValue(metric, val);
  return <figure className="business-chart">
    <figcaption>{businessMetricLabel(metric)} <small>({normalized ? '% so với mốc đầu kỳ' : businessMetricUnit(metric)})</small></figcaption>
    {actual.length ? <svg viewBox="0 0 620 177" role="img" aria-label={`Diễn biến ${businessMetricLabel(metric)}`} onPointerLeave={() => hover(null)}>
      {[0, 1, 2, 3, 4].map((tick) => {
        const value = low + tick * (high - low || 1) / 4;
        return <g key={tick}><line x1={plot.left} x2={plot.right} y1={y(value)} y2={y(value)} stroke="currentColor" opacity=".12" />
          <text x={plot.left - 6} y={y(value) + 4} textAnchor="end" fontSize="9" fill="currentColor">{formatAxis(value)}</text></g>;
      })}
      {normalized && <line x1={plot.left} x2={plot.right} y1={y(100)} y2={y(100)} stroke="#64748b" strokeDasharray="3 3"><title>Mốc 100% đầu kỳ</title></line>}
      {overlay.map((value, index) => <line key={index} x1={plot.left} x2={plot.right} y1={y(value)} y2={y(value)}
        stroke={index === 0 ? '#92600b' : '#b91c1c'} strokeDasharray="5 3"><title>{`Ngưỡng ${businessMetricValue(metric, value)}`}</title></line>)}
      {active >= 0 && <line x1={x(active)} x2={x(active)} y1={plot.top} y2={plot.bottom} stroke="currentColor" opacity=".35" />}
      {points.map((item, order) => {
        const isLine = view === 'line' || (view === 'combo' && !item.comparison && order % 2 === 0);
        return <g key={item.id} opacity={item.comparison ? '.6' : '1'}>
        {isLine && <path fill="none" stroke={item.color} strokeWidth="2" strokeDasharray={item.comparison ? '5 4' : undefined} d={item.values.map((value, index) =>
          value === null ? '' : `${index > 0 && item.values[index - 1] !== null ? 'L' : 'M'}${x(index)},${y(value)}`).join(' ')} />}
        {item.values.map((value, index) => value === null ? null : isLine
          ? <circle key={index} cx={x(index)} cy={y(value)} r={active === index ? 4 : 2} fill={item.color} />
          : <rect key={index} x={x(index) + (order - points.length / 2) * barWidth} y={Math.min(y(0), y(value))}
            width={Math.max(0.2, barWidth - 0.5)} height={Math.max(0.7, Math.abs(y(value) - y(0)))} fill={item.color} />)}
      </g>;
      })}
      {dates.map((date, index) => <g key={date}>
        {index % labelStep === 0 && <text x={x(index)} y="166" textAnchor="middle" fontSize="10" fill="currentColor">{viDate(date).slice(0, 5)}</text>}
        <rect x={x(index) - step / 2} y={plot.top} width={step} height={plot.bottom - plot.top} fill="transparent" onPointerEnter={() => hover(date)} />
      </g>)}
    </svg> : <p className="empty">Chưa có dữ liệu theo kỳ đã chọn.</p>}
    {actual.length > 0 && <div className="business-chart-tooltip" aria-live="off">
      {active >= 0 && activeDate ? <><strong>{viDate(activeDate)}</strong>
        {points.map((item) => {
          const row = item.points.get(activeDate);
          const orig = businessMetricValue(metric, item.rawValues[active], typeof row?.currency === 'string' ? row.currency : 'VND');
          const rel = normalized && item.values[active] !== null ? ` (${item.values[active]!.toFixed(1)}% · gốc ${item.baseDate ? viDate(item.baseDate) : ''})` : '';
          return <span key={item.id}><i style={{ color: item.color }}>●</i> {item.label} {row?.sourceDate ? viDate(row.sourceDate) : ''}
            {' · '}{orig}{rel}
            {row?.incompletePeriod === true ? ' · Kỳ chưa đủ ngày' : ''}</span>;
        })}</>
        : <span>Rê chuột để xem giá trị theo kỳ</span>}
    </div>}
  </figure>;
}
