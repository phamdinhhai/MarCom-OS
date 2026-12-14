'use client';

import { useMemo } from 'react';
import {
  Bar,
  Brush,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  businessMetricLabel,
  businessMetricUnit,
  businessMetricValue,
  dimensionLabel,
  viDate,
  type Dimension,
  type Grain,
  type ReportRow,
} from '@/lib/cloud/business-report';
import type { KpiEvaluation, KpiEvaluations } from './kpi-value';
import { BusinessGroups, BusinessMetricPicker } from './business-report-controls';

export type TrendConfig = {
  grain: Grain;
  groupBy: Dimension[];
  metrics: string[];
  view: 'line' | 'bar' | 'combo';
  normalized?: boolean;
  selected?: string[];
};

export const DEFAULT_TREND: TrendConfig = {
  grain: 'day',
  groupBy: [],
  metrics: ['spend', 'collected_revenue', 'pl_pct'],
  view: 'combo',
};

const PALETTE = ['#2563eb', '#f97316', '#059669', '#8b5cf6', '#db2777', '#0891b2', '#ca8a04', '#dc2626'];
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
  for (const d = start; d <= end && dates.length < 367; ) {
    dates.push(d.toISOString().slice(0, 10));
    if (grain === 'month') d.setUTCMonth(d.getUTCMonth() + 1);
    else d.setUTCDate(d.getUTCDate() + (grain === 'week' ? 7 : 1));
  }
  return dates;
}

function unitGroupKey(metric: string): string {
  const unit = businessMetricUnit(metric);
  if (unit === '%') return 'percent';
  if (unit === 'VND') return 'vnd_total';
  if (unit.startsWith('VND')) return 'vnd_unit';
  if (unit === 'Lần') return 'roas';
  return 'count';
}

function compactAxisTick(metric: string, value: number, normalized: boolean): string {
  if (!Number.isFinite(value)) return '';
  if (normalized) return `${Math.round(value)}%`;
  const group = unitGroupKey(metric);
  if (group === 'percent') return `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`;
  if (group === 'roas') return `${value.toFixed(1)}x`;
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace('.', ',')} tỷ`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace('.', ',')} Tr`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1).replace('.', ',')}k`;
  return String(Math.round(value));
}

function kpiPillStyle(status?: KpiEvaluation['status']) {
  if (status === 'GOOD') return { bg: '#e5f4ea', color: '#166534', text: 'Đạt' };
  if (status === 'WARNING') return { bg: '#fff3cd', color: '#92600b', text: 'Theo dõi' };
  if (status === 'BAD') return { bg: '#fde8e7', color: '#b91c1c', text: 'Vượt ngưỡng' };
  return null;
}

type SeriesItem = {
  id: string;
  label: string;
  color: string;
  points: Map<string, ReportRow>;
  prior: Map<string, ReportRow>;
};

export function BusinessTrend({
  trend,
  change,
  rows,
  range,
  allowed,
  comparison,
  toggleComparison,
}: {
  trend: TrendConfig;
  change: (value: TrendConfig) => void;
  rows: ReportRow[];
  range: { from: string; to: string };
  allowed?: Dimension[];
  comparison?: { range: { from: string; to: string }; rows: ReportRow[] };
  toggleComparison?: (value: boolean) => void;
}) {
  const dates = useMemo(() => timeline(range, trend.grain), [range, trend.grain]);
  const compatible = Boolean(comparison && trend.grain === 'day' && canCompareReportRanges(range, comparison.range));

  const series: SeriesItem[] = useMemo(() => {
    const compareDates = compatible && comparison ? timeline(comparison.range, 'day') : [];
    const aligned = new Map(compareDates.map((d, idx) => [d, dates[idx]]));
    const dateSet = new Set(dates);
    const groups = new Map<string, { label: string; points: Map<string, ReportRow>; prior: Map<string, ReportRow> }>();

    function addRow(row: ReportRow, d: string | undefined, isPrior: boolean) {
      if (!d || !dateSet.has(d)) return;
      const key = JSON.stringify(trend.groupBy.map((field) => row[field] ?? 'unknown'));
      const group = groups.get(key) ?? {
        label: trend.groupBy.length ? trend.groupBy.map((field) => dimensionLabel(field, row)).join(' / ') : 'Toàn phạm vi',
        points: new Map<string, ReportRow>(),
        prior: new Map<string, ReportRow>(),
      };
      groups.set(key, group);
      (isPrior ? group.prior : group.points).set(d, isPrior ? { ...row, sourceDate: row.date } : row);
    }

    rows.forEach((row) => addRow(row, row.date, false));
    if (compatible) comparison?.rows.forEach((row) => addRow(row, aligned.get(row.date ?? ''), true));
    return Array.from(groups, ([id, g], idx) => ({ ...g, id, color: PALETTE[idx % PALETTE.length]! }));
  }, [rows, trend.groupBy, comparison, dates, compatible]);

  const selected = trend.selected ?? series.slice(0, 6).map((item) => item.id);
  const visible = series.filter((item) => selected.includes(item.id));
  const normalized = Boolean(trend.normalized);

  // Can render a single rich Dual-Axis Combo Chart when:
  // no dimension split (single overall series) AND <= 2 unit groups across selected metrics (or normalized mode!)
  const unitGroups = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of trend.metrics) {
      const g = normalized ? 'normalized' : unitGroupKey(m);
      const list = map.get(g) ?? [];
      list.push(m);
      map.set(g, list);
    }
    return Array.from(map.entries());
  }, [trend.metrics, normalized]);

  const useDualAxisCombo = trend.groupBy.length === 0 && visible.length <= 1 && unitGroups.length <= 2 && trend.metrics.length >= 2;

  return (
    <section className="business-panel" aria-label="Xu hướng">
      <div className="business-section-head">
        <div>
          <h2>Xu hướng hiệu quả</h2>
          <p className="business-section-hint">
            {useDualAxisCombo
              ? 'Biểu đồ kết hợp 2 trục Y · Kéo thanh trượt dưới trục X để phóng to khoảng ngày'
              : 'Các biểu đồ đồng bộ con trỏ theo ngày · Rê chuột để xem chi tiết & trạng thái KPI'}
          </p>
        </div>

        <div className="business-inline">
          <div className="business-segmented" role="group" aria-label="Độ dài kỳ trên biểu đồ">
            {([
              ['day', 'Ngày'],
              ['week', 'Tuần'],
              ['month', 'Tháng'],
            ] as const).map(([g, lbl]) => (
              <button
                key={g}
                type="button"
                className={trend.grain === g ? 'is-active' : undefined}
                aria-pressed={trend.grain === g}
                onClick={() => change({ ...trend, grain: g })}
              >
                {lbl}
              </button>
            ))}
          </div>

          <select
            aria-label="Dạng biểu đồ"
            value={trend.view}
            onChange={(e) => change({ ...trend, view: e.target.value as TrendConfig['view'] })}
          >
            <option value="combo">Kết hợp (Cột &amp; Đường)</option>
            <option value="line">Biểu đồ đường</option>
            <option value="bar">Biểu đồ cột</option>
          </select>

          <details className="business-picker">
            <summary>⚙ Tùy chỉnh ({trend.metrics.length})</summary>
            <div className="business-picker-popover business-trend-settings">
              <div className="business-settings-block">
                <span className="business-settings-label">Chế độ hiển thị</span>
                <label className="business-toggle">
                  <input
                    type="checkbox"
                    checked={normalized}
                    onChange={(e) => change({ ...trend, normalized: e.target.checked })}
                  />
                  Chuẩn hóa (% mốc đầu kỳ = 100%)
                </label>
                {toggleComparison && (
                  <label className="business-toggle">
                    <input
                      type="checkbox"
                      checked={Boolean(comparison)}
                      onChange={(e) => toggleComparison(e.target.checked)}
                    />
                    So sánh với kỳ trước
                  </label>
                )}
              </div>
              <div className="business-settings-block">
                <span className="business-settings-label">Phân chuỗi theo chiều</span>
                <BusinessGroups
                  value={trend.groupBy}
                  change={(groupBy) => change({ ...trend, groupBy, selected: undefined })}
                  allowed={allowed}
                  limit={3}
                />
              </div>
              <div className="business-settings-block">
                <span className="business-settings-label">Chỉ số trên biểu đồ</span>
                <BusinessMetricPicker
                  label="Chọn chỉ số"
                  value={trend.metrics}
                  defaults={DEFAULT_TREND.metrics}
                  change={(metrics) => change({ ...trend, metrics })}
                />
              </div>
            </div>
          </details>
        </div>
      </div>

      {series.length > 1 && (
        <div className="business-legend" role="group" aria-label="Chuỗi hiển thị trên biểu đồ">
          <span className="business-legend-label">Chuỗi ({visible.length}/{series.length}):</span>
          {series.map((item) => {
            const active = selected.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                className={active ? 'business-chip is-active' : 'business-chip'}
                aria-pressed={active}
                onClick={() =>
                  change({
                    ...trend,
                    selected: active ? selected.filter((id) => id !== item.id) : [...selected, item.id],
                  })
                }
              >
                <span style={{ color: item.color }}>●</span> {item.label}
              </button>
            );
          })}
        </div>
      )}

      {normalized && (
        <div className="business-coverage">
          Chế độ chuẩn hóa: mốc 100% tại điểm dữ liệu hợp lệ đầu tiên của mỗi chuỗi; rê chuột để xem giá trị gốc.
        </div>
      )}

      {comparison && (
        <div className="business-coverage">
          {compatible
            ? `Đang so sánh kỳ trước (${viDate(comparison.range.from)} – ${viDate(comparison.range.to)}, đường nét đứt căn theo ngày thứ n).`
            : 'So sánh kỳ trên biểu đồ áp dụng khi chọn Theo ngày và 2 kỳ cùng độ dài, không chồng lấn.'}
        </div>
      )}

      {useDualAxisCombo ? (
        <DualAxisComboPanel
          dates={dates}
          seriesItem={visible[0]}
          unitGroups={unitGroups}
          view={trend.view}
          normalized={normalized}
        />
      ) : (
        <div className="business-chart-grid">
          {trend.metrics.map((metric) => (
            <SingleMetricPanel
              key={metric}
              metric={metric}
              dates={dates}
              series={visible}
              view={trend.view}
              normalized={normalized}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function DualAxisComboPanel({
  dates,
  seriesItem,
  unitGroups,
  view,
  normalized,
}: {
  dates: string[];
  seriesItem?: SeriesItem;
  unitGroups: [string, string[]][];
  view: TrendConfig['view'];
  normalized: boolean;
}) {
  const leftMetrics = unitGroups[0]?.[1] ?? [];
  const rightMetrics = unitGroups[1]?.[1] ?? [];
  const allMetrics = [...leftMetrics, ...rightMetrics];

  const { chartData, baselines, kpiOverlay } = useMemo(() => {
    const baseMap = new Map<string, { val: number; date: string }>();
    if (seriesItem) {
      for (const m of allMetrics) {
        for (const d of dates) {
          const raw = seriesItem.points.get(d)?.[m];
          if (typeof raw === 'number' && Number.isFinite(raw) && raw !== 0) {
            baseMap.set(m, { val: raw, date: d });
            break;
          }
        }
      }
    }

    let overlay: { metric: string; axis: 'left' | 'right'; lower: number; upper: number } | null = null;
    if (!normalized && seriesItem) {
      for (const m of allMetrics) {
        for (const row of seriesItem.points.values()) {
          const ev = (row.kpi as KpiEvaluations | undefined)?.[m];
          if (ev && ev.lower != null && ev.upper != null && ev.status !== 'NOT_APPLICABLE') {
            overlay = {
              metric: m,
              axis: rightMetrics.includes(m) ? 'right' : 'left',
              lower: ev.lower,
              upper: ev.upper,
            };
            break;
          }
        }
        if (overlay) break;
      }
    }

    const rows = dates.map((d) => {
      const curr = seriesItem?.points.get(d);
      const prev = seriesItem?.prior.get(d);
      const point: Record<string, unknown> = {
        date: d,
        shortDate: viDate(d).slice(0, 5),
        fullDate: viDate(d),
        incomplete: curr?.incompletePeriod === true,
        _curr: curr,
        _prev: prev,
      };
      for (const m of allMetrics) {
        const raw = curr?.[m];
        const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
        const base = baseMap.get(m);
        point[m] = normalized ? (num !== null && base ? (num / base.val) * 100 : null) : num;
        point[`__raw_${m}`] = num;

        const pRaw = prev?.[m];
        const pNum = typeof pRaw === 'number' && Number.isFinite(pRaw) ? pRaw : null;
        point[`__prior_${m}`] = normalized ? (pNum !== null && base ? (pNum / base.val) * 100 : null) : pNum;
        point[`__priorRaw_${m}`] = pNum;
      }
      return point;
    });

    return { chartData: rows, baselines: baseMap, kpiOverlay: overlay };
  }, [dates, seriesItem, allMetrics, rightMetrics, normalized]);

  const hasData = chartData.some((r) => allMetrics.some((m) => r[m] != null));
  if (!hasData) {
    return <p className="empty">Chưa có dữ liệu xu hướng theo kỳ đã chọn.</p>;
  }

  const leftSample = leftMetrics[0]!;
  const rightSample = rightMetrics[0];

  return (
    <figure className="business-chart business-chart-wide">
      <div className="business-chart-header">
        <div className="business-legend" style={{ margin: 0 }}>
          {allMetrics.map((m, idx) => {
            const isBar = view === 'bar' || (view === 'combo' && leftMetrics.includes(m) && rightMetrics.length > 0);
            const axisTag = rightMetrics.includes(m) ? 'Trục phải' : 'Trục trái';
            return (
              <span key={m} className="business-chart-key">
                <i style={{ background: PALETTE[idx % PALETTE.length] }} className={isBar ? 'is-bar' : 'is-line'} />
                <strong>{businessMetricLabel(m)}</strong>
                <small>({normalized ? '% mốc đầu kỳ' : businessMetricUnit(m)}{rightMetrics.length > 0 ? ` · ${axisTag}` : ''})</small>
              </span>
            );
          })}
          {kpiOverlay && (
            <span className="business-chart-key">
              <i style={{ background: '#f59e0b' }} className="is-dash" />
              <small>
                Ngưỡng {businessMetricLabel(kpiOverlay.metric)}: {businessMetricValue(kpiOverlay.metric, kpiOverlay.lower)} – {businessMetricValue(kpiOverlay.metric, kpiOverlay.upper)}
              </small>
            </span>
          )}
        </div>
      </div>

      <div style={{ width: '100%', height: dates.length >= 10 ? 320 : 285 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 10, right: rightSample ? 14 : 10, left: 6, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={16} />
            <YAxis
              yAxisId="left"
              tickFormatter={(v: number) => compactAxisTick(leftSample, v, normalized)}
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              width={62}
            />
            {rightSample && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tickFormatter={(v: number) => compactAxisTick(rightSample, v, normalized)}
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                width={58}
              />
            )}
            {normalized && <ReferenceLine yAxisId="left" y={100} stroke="#64748b" strokeDasharray="4 4" />}
            {kpiOverlay && (
              <>
                <ReferenceArea
                  yAxisId={kpiOverlay.axis}
                  y1={kpiOverlay.lower}
                  y2={kpiOverlay.upper}
                  fill="#fef3c7"
                  fillOpacity={0.35}
                />
                <ReferenceLine yAxisId={kpiOverlay.axis} y={kpiOverlay.lower} stroke="#d97706" strokeDasharray="5 3" strokeWidth={1.2} />
                <ReferenceLine yAxisId={kpiOverlay.axis} y={kpiOverlay.upper} stroke="#dc2626" strokeDasharray="5 3" strokeWidth={1.4} />
              </>
            )}
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as Record<string, unknown> | undefined;
                if (!row) return null;
                const currRow = row._curr as ReportRow | undefined;
                const prevRow = row._prev as ReportRow | undefined;
                const kpiMap = currRow?.kpi as KpiEvaluations | undefined;
                return (
                  <div className="business-recharts-tooltip">
                    <div className="business-tooltip-head">
                      <strong>{String(row.fullDate)}</strong>
                      {row.incomplete === true && <span className="business-meta-pill">Kỳ chưa đủ ngày</span>}
                    </div>
                    {allMetrics.map((m, idx) => {
                      const raw = row[`__raw_${m}`] as number | null;
                      const priorRaw = row[`__priorRaw_${m}`] as number | null;
                      const ev = kpiMap?.[m];
                      const badge = kpiPillStyle(ev?.status);
                      const base = baselines.get(m);
                      const relVal = normalized && raw !== null && base ? `${((raw / base.val) * 100).toFixed(1)}%` : null;
                      const deltaPct =
                        raw !== null && priorRaw !== null && priorRaw !== 0
                          ? ((raw - priorRaw) / Math.abs(priorRaw)) * 100
                          : null;
                      return (
                        <div key={m} className="business-tooltip-row">
                          <span className="business-tooltip-label">
                            <i style={{ background: PALETTE[idx % PALETTE.length] }} />
                            {businessMetricLabel(m)}
                          </span>
                          <span className="business-tooltip-val">
                            <strong>{businessMetricValue(m, raw, typeof currRow?.currency === 'string' ? currRow.currency : 'VND')}</strong>
                            {relVal && <small> ({relVal})</small>}
                            {badge && (
                              <span className="business-tooltip-badge" style={{ background: badge.bg, color: badge.color }}>
                                {badge.text}
                              </span>
                            )}
                            {deltaPct !== null && (
                              <small className="business-tooltip-delta">
                                {deltaPct >= 0 ? '+' : ''}{deltaPct.toFixed(1)}% vs {prevRow?.sourceDate ? viDate(prevRow.sourceDate).slice(0, 5) : 'kỳ trước'}
                              </small>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              }}
            />
            {allMetrics.map((m, idx) => {
              const axisId = rightMetrics.includes(m) ? 'right' : 'left';
              const color = PALETTE[idx % PALETTE.length]!;
              const renderBar = view === 'bar' || (view === 'combo' && axisId === 'left' && rightMetrics.length > 0);
              return renderBar ? (
                <Bar
                  key={m}
                  yAxisId={axisId}
                  dataKey={m}
                  name={businessMetricLabel(m)}
                  fill={color}
                  fillOpacity={0.82}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={false}
                />
              ) : (
                <Line
                  key={m}
                  yAxisId={axisId}
                  type="monotone"
                  dataKey={m}
                  name={businessMetricLabel(m)}
                  stroke={color}
                  strokeWidth={2.4}
                  dot={{ r: 2.5, fill: color, strokeWidth: 0 }}
                  activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              );
            })}
            {seriesItem?.prior.size ? allMetrics.slice(0, 2).map((m, idx) => (
              <Line
                key={`prior:${m}`}
                yAxisId={rightMetrics.includes(m) ? 'right' : 'left'}
                type="monotone"
                dataKey={`__prior_${m}`}
                name={`${businessMetricLabel(m)} · Kỳ trước`}
                stroke={PALETTE[idx % PALETTE.length]}
                strokeOpacity={0.45}
                strokeWidth={1.6}
                strokeDasharray="5 4"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            )) : null}
            {dates.length >= 10 && (
              <Brush dataKey="shortDate" height={22} stroke="#cbd5e1" fill="#f8fafc" travellerWidth={8} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function SingleMetricPanel({
  metric,
  dates,
  series,
  view,
  normalized,
}: {
  metric: string;
  dates: string[];
  series: SeriesItem[];
  view: TrendConfig['view'];
  normalized: boolean;
}) {
  const { chartData, overlay } = useMemo(() => {
    const baseBySeries = new Map<string, number>();
    for (const s of series) {
      for (const d of dates) {
        const raw = s.points.get(d)?.[metric];
        if (typeof raw === 'number' && Number.isFinite(raw) && raw !== 0) {
          baseBySeries.set(s.id, raw);
          break;
        }
      }
    }

    const thresholds = normalized
      ? []
      : series.flatMap((item) =>
          [...item.points.values()].flatMap((row) => {
            const ev = (row.kpi as KpiEvaluations | undefined)?.[metric];
            return ev && ev.lower != null && ev.upper != null && ev.status !== 'NOT_APPLICABLE'
              ? [[ev.lower, ev.upper] as [number, number]]
              : [];
          }),
        );
    const first = thresholds[0];
    const band = first && thresholds.every((pair) => pair[0] === first[0] && pair[1] === first[1]) ? first : null;

    const rows = dates.map((d) => {
      const point: Record<string, unknown> = { date: d, shortDate: viDate(d).slice(0, 5), fullDate: viDate(d) };
      for (const s of series) {
        const curr = s.points.get(d);
        const raw = curr?.[metric];
        const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
        const base = baseBySeries.get(s.id);
        point[s.id] = normalized ? (num !== null && base ? (num / base) * 100 : null) : num;
        point[`__raw_${s.id}`] = num;
        point[`__row_${s.id}`] = curr;
        if (s.prior.size) {
          const prev = s.prior.get(d);
          const pRaw = prev?.[metric];
          const pNum = typeof pRaw === 'number' && Number.isFinite(pRaw) ? pRaw : null;
          point[`__prior_${s.id}`] = normalized ? (pNum !== null && base ? (pNum / base) * 100 : null) : pNum;
        }
      }
      return point;
    });
    return { chartData: rows, overlay: band };
  }, [dates, series, metric, normalized]);

  const hasData = chartData.some((r) => series.some((s) => r[s.id] != null));

  return (
    <figure className="business-chart">
      <figcaption>
        {businessMetricLabel(metric)} <small>({normalized ? '% mốc đầu kỳ' : businessMetricUnit(metric)})</small>
      </figcaption>
      {hasData ? (
        <div style={{ width: '100%', height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} syncId="marcom-trend" margin={{ top: 8, right: 8, left: 2, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="shortDate" tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={18} />
              <YAxis
                tickFormatter={(v: number) => compactAxisTick(metric, v, normalized)}
                tick={{ fontSize: 10, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                width={56}
              />
              {normalized && <ReferenceLine y={100} stroke="#64748b" strokeDasharray="4 4" />}
              {overlay && (
                <>
                  <ReferenceArea y1={overlay[0]} y2={overlay[1]} fill="#fef3c7" fillOpacity={0.35} />
                  <ReferenceLine y={overlay[0]} stroke="#d97706" strokeDasharray="5 3" strokeWidth={1.1} />
                  <ReferenceLine y={overlay[1]} stroke="#dc2626" strokeDasharray="5 3" strokeWidth={1.3} />
                </>
              )}
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as Record<string, unknown> | undefined;
                  if (!row) return null;
                  return (
                    <div className="business-recharts-tooltip">
                      <div className="business-tooltip-head">
                        <strong>{String(row.fullDate)}</strong>
                      </div>
                      {series.map((s) => {
                        const raw = row[`__raw_${s.id}`] as number | null;
                        const curr = row[`__row_${s.id}`] as ReportRow | undefined;
                        const badge = kpiPillStyle((curr?.kpi as KpiEvaluations | undefined)?.[metric]?.status);
                        return (
                          <div key={s.id} className="business-tooltip-row">
                            <span className="business-tooltip-label">
                              <i style={{ background: s.color }} />
                              {s.label}
                            </span>
                            <span className="business-tooltip-val">
                              <strong>{businessMetricValue(metric, raw, typeof curr?.currency === 'string' ? curr.currency : 'VND')}</strong>
                              {badge && (
                                <span className="business-tooltip-badge" style={{ background: badge.bg, color: badge.color }}>
                                  {badge.text}
                                </span>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                }}
              />
              {series.map((s, idx) =>
                view === 'bar' || (view === 'combo' && idx % 2 === 1) ? (
                  <Bar key={s.id} dataKey={s.id} name={s.label} fill={s.color} fillOpacity={0.82} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                ) : (
                  <Line
                    key={s.id}
                    type="monotone"
                    dataKey={s.id}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2.2}
                    dot={{ r: 2, fill: s.color, strokeWidth: 0 }}
                    activeDot={{ r: 4.5, stroke: '#fff', strokeWidth: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ),
              )}
              {series.map((s) =>
                s.prior.size ? (
                  <Line
                    key={`prior:${s.id}`}
                    type="monotone"
                    dataKey={`__prior_${s.id}`}
                    stroke={s.color}
                    strokeOpacity={0.4}
                    strokeWidth={1.5}
                    strokeDasharray="5 4"
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ) : null,
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="empty">Chưa có dữ liệu theo kỳ đã chọn.</p>
      )}
    </figure>
  );
}
