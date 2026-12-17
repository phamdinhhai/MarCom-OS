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
  DIMENSIONS,
  viDate,
  type Dimension,
  type Grain,
  type ReportRow,
} from '@/lib/cloud/business-report';
import type { KpiEvaluation, KpiEvaluations } from './kpi-value';
import { BusinessMetricPicker } from './business-report-controls';
import { BusinessShareChart } from './business-share-chart';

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

const CHART_PRESETS: Array<{ id: string; label: string; metrics: string[] }> = [
  { id: 'finance', label: 'Chi tiêu & Doanh thu (PL)', metrics: ['spend', 'collected_revenue', 'pl_pct'] },
  { id: 'c3', label: 'C3 & Giá C3', metrics: ['c3', 'cost_per_c3'] },
  { id: 'funnel', label: 'Chuyển đổi L4 & L8', metrics: ['l4', 'l8', 'l8_per_c3'] },
];

const SPLIT_COMPARE_METRICS = [
  'spend',
  'collected_revenue',
  'pl_pct',
  'c3',
  'cost_per_c3',
  'c2b',
  'cost_per_c2b',
  'l4',
  'l8',
];

const SPLIT_DIM_ORDER: Dimension[] = ['platform', 'marketer', 'page', 'product', 'sale', 'market'];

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

function compactAxisTick(metric: string, value: number): string {
  if (!Number.isFinite(value)) return '';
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

const ADDITIVE_METRICS = new Set(['spend', 'collected_revenue', 'cohort_revenue', 'c1', 'c2', 'c2b', 'c3', 'l1', 'l4', 'l6', 'l8', 'paid_any']);

export function BusinessTrend({
  trend,
  change,
  rows,
  range,
  allowed,
  comparison,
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
  const splitDim = trend.groupBy[0] ?? '';

  const splitOptions = useMemo(() => {
    const allowedSet = allowed ? new Set(allowed) : null;
    return SPLIT_DIM_ORDER.filter((d) => !allowedSet || allowedSet.has(d));
  }, [allowed]);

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

  // When splitting by a dimension (e.g. Marketer / Channel), focus cleanly on 1 chosen metric so we never stack 3 cluttered charts
  const activeMetrics = splitDim ? [trend.metrics[0] ?? 'spend'] : trend.metrics;

  const unitGroups = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of activeMetrics) {
      const g = unitGroupKey(m);
      const list = map.get(g) ?? [];
      list.push(m);
      map.set(g, list);
    }
    return Array.from(map.entries());
  }, [activeMetrics]);

  const useDualAxisCombo = !splitDim && visible.length <= 1 && unitGroups.length <= 2 && activeMetrics.length >= 2;
  const activePresetId = !splitDim
    ? CHART_PRESETS.find((p) => p.metrics.length === trend.metrics.length && p.metrics.every((m, i) => trend.metrics[i] === m))?.id ?? 'custom'
    : 'split';

  // Honest period-over-period summary strip (avoids drawing broken dashed lines when prior Ads days are partial)
  const priorSummary = useMemo(() => {
    if (!comparison || !compatible || splitDim) return null;
    const totalDays = dates.length;
    const priorAdsDays = comparison.rows.filter((r) => typeof r.spend === 'number' && r.spend > 0).length;
    const adsPartial = priorAdsDays < totalDays;
    const items = activeMetrics
      .filter((m) => ADDITIVE_METRICS.has(m))
      .map((m) => {
        const currVal = rows.reduce((s, r) => s + (typeof r[m] === 'number' ? (r[m] as number) : 0), 0);
        const prevVal = comparison.rows.reduce((s, r) => s + (typeof r[m] === 'number' ? (r[m] as number) : 0), 0);
        const isAdsMetric = m === 'spend' || m === 'c1' || m === 'c2';
        const blocked = isAdsMetric && adsPartial;
        const deltaPct = !blocked && prevVal > 0 ? ((currVal - prevVal) / Math.abs(prevVal)) * 100 : null;
        return { metric: m, currVal, prevVal, deltaPct, blocked };
      });
    return { totalDays, priorAdsDays, adsPartial, items };
  }, [comparison, compatible, splitDim, dates.length, rows, activeMetrics]);

  return (
    <section className="business-panel" aria-label="Xu hướng" data-trend-view={trend.view}>
      <div className="business-section-head">
        <div>
          <h2>Xu hướng hiệu quả</h2>
          <p className="business-section-hint">
            {splitDim
              ? `So sánh ${businessMetricLabel(activeMetrics[0]!)} giữa các nhóm ${DIMENSIONS[splitDim] ?? splitDim} theo thời gian`
              : 'Tự động vẽ Cột cho tiền/số lượng và Đường cho tỷ lệ % · Rê chuột để xem chi tiết & trạng thái KPI'}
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
        </div>
      </div>

      {/* Simplified 1-row business control strip */}
      <div className="trend-control-bar">
        {!splitDim ? (
          <div className="business-segmented" role="group" aria-label="Góc nhìn biểu đồ nhanh">
            {CHART_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={activePresetId === preset.id ? 'is-active' : undefined}
                onClick={() => change({ ...trend, metrics: preset.metrics, view: 'combo', normalized: false })}
              >
                {preset.label}
              </button>
            ))}
          </div>
        ) : (
          <label className="trend-inline-select">
            <span>Chỉ số so sánh:</span>
            <select
              aria-label="Chỉ số so sánh"
              value={activeMetrics[0] ?? 'spend'}
              onChange={(e) => change({ ...trend, metrics: [e.target.value], view: 'line', normalized: false })}
            >
              {SPLIT_COMPARE_METRICS.map((m) => (
                <option key={m} value={m}>
                  {businessMetricLabel(m)}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="trend-inline-select">
          <span>So sánh theo:</span>
          <select
            aria-label="So sánh theo nhóm"
            value={splitDim}
            onChange={(e) => {
              const nextDim = e.target.value as Dimension | '';
              change({
                ...trend,
                groupBy: nextDim ? [nextDim] : [],
                metrics: nextDim ? [trend.metrics[0] ?? 'spend'] : DEFAULT_TREND.metrics,
                view: nextDim ? 'line' : 'combo',
                normalized: false,
                selected: undefined,
              });
            }}
          >
            <option value="">Tổng hợp (không tách)</option>
            {splitOptions.map((d) => (
              <option key={d} value={d}>
                Theo {DIMENSIONS[d] ?? d}
              </option>
            ))}
          </select>
        </label>

        {!splitDim && (
          <div style={{ marginLeft: 'auto' }}>
            <BusinessMetricPicker
              label="Tùy chọn chỉ số"
              value={trend.metrics}
              defaults={DEFAULT_TREND.metrics}
              change={(metrics) => change({ ...trend, metrics, view: 'combo', normalized: false })}
            />
          </div>
        )}
      </div>

      {series.length > 1 && (
        <div className="business-legend" role="group" aria-label="Chuỗi hiển thị trên biểu đồ">
          <span className="business-legend-label">Đang hiển thị ({visible.length}/{series.length}):</span>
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

      {/* Clean Honest Period-over-Period Delta Strip */}
      {comparison && (
        <div className="trend-compare-strip">
          <div className="trend-compare-head">
            <strong>
              So với kỳ trước ({viDate(comparison.range.from)} – {viDate(comparison.range.to)})
            </strong>
            {!compatible ? (
              <span className="trend-compare-warn">
                Chỉ áp dụng so sánh khi xem theo Ngày với 2 kỳ cùng độ dài.
              </span>
            ) : priorSummary?.adsPartial ? (
              <span className="trend-compare-warn">
                Dữ liệu Ads kỳ trước mới đồng bộ {priorSummary.priorAdsDays}/{priorSummary.totalDays} ngày — tạm ẩn % biến động Chi tiêu để tránh sai lệch; doanh thu &amp; C3 từ Sheets vẫn đối chiếu bình thường.
              </span>
            ) : null}
          </div>
          {priorSummary && priorSummary.items.length > 0 && (
            <div className="trend-compare-items">
              {priorSummary.items.map((it) => (
                <div key={it.metric} className="trend-compare-chip">
                  <span>{businessMetricLabel(it.metric)}</span>
                  {it.blocked ? (
                    <small style={{ color: '#92400e' }}>Thiếu dữ liệu Ads kỳ trước</small>
                  ) : (
                    <>
                      <strong>{businessMetricValue(it.metric, it.currVal)}</strong>
                      <small>
                        kỳ trước {businessMetricValue(it.metric, it.prevVal)}
                        {it.deltaPct !== null ? ` (${it.deltaPct >= 0 ? '+' : ''}${it.deltaPct.toFixed(1)}%)` : ''}
                      </small>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {useDualAxisCombo ? (
        <DualAxisComboPanel
          dates={dates}
          seriesItem={visible[0]}
          unitGroups={unitGroups}
          view={trend.view}
        />
      ) : (
        <div className="business-chart-grid">
          {activeMetrics.map((metric) => (
            <SingleMetricPanel
              key={metric}
              metric={metric}
              dates={dates}
              series={visible}
              view={splitDim ? 'line' : trend.view}
            />
          ))}
        </div>
      )}
      {splitDim && visible.length > 0 && ADDITIVE_METRICS.has(activeMetrics[0] ?? '') && (
        <BreakdownPiePanel series={visible} metric={activeMetrics[0] ?? 'spend'} dimension={splitDim} />
      )}
    </section>
  );
}

function BreakdownPiePanel({
  series,
  metric,
  dimension,
}: {
  series: SeriesItem[];
  metric: string;
  dimension: Dimension;
}) {
  const currency = new Set<string>();
  const data = series.map((item) => {
    const points = Array.from(item.points.values());
    let total: number | null = points.length ? 0 : null;
    for (const point of points) {
      if (businessMetricUnit(metric) === 'VND' && typeof point.currency === 'string') currency.add(point.currency);
      const value = point[metric];
      if (total === null || typeof value !== 'number' || !Number.isFinite(value)) {
        total = null;
        break;
      }
      total += value;
    }
    return { name: item.label, value: total, color: item.color };
  });
  return (
    <BusinessShareChart
      title={`Cơ cấu ${businessMetricLabel(metric)} theo ${DIMENSIONS[dimension]} (nhóm đang hiển thị)`}
      metric={metric}
      slices={currency.size > 1 ? [] : data}
      currency={Array.from(currency)[0]}
    />
  );
}

function DualAxisComboPanel({
  dates,
  seriesItem,
  unitGroups,
  view,
}: {
  dates: string[];
  seriesItem?: SeriesItem;
  unitGroups: [string, string[]][];
  view: TrendConfig['view'];
}) {
  const leftMetrics = unitGroups[0]?.[1] ?? [];
  const rightMetrics = unitGroups[1]?.[1] ?? [];
  const allMetrics = [...leftMetrics, ...rightMetrics];

  const { chartData, kpiOverlay } = useMemo(() => {
    let overlay: { metric: string; axis: 'left' | 'right'; lower: number; upper: number } | null = null;
    if (seriesItem) {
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
        point[m] = num;
        point[`__raw_${m}`] = num;
        const pRaw = prev?.[m];
        point[`__priorRaw_${m}`] = typeof pRaw === 'number' && Number.isFinite(pRaw) ? pRaw : null;
      }
      return point;
    });

    return { chartData: rows, kpiOverlay: overlay };
  }, [dates, seriesItem, allMetrics, rightMetrics]);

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
                <small>({businessMetricUnit(m)}{rightMetrics.length > 0 ? ` · ${axisTag}` : ''})</small>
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

      <div style={{ width: '100%', height: dates.length >= 10 ? 315 : 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 10, right: rightSample ? 14 : 10, left: 6, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={16} />
            <YAxis
              yAxisId="left"
              tickFormatter={(v: number) => compactAxisTick(leftSample, v)}
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              width={62}
            />
            {rightSample && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tickFormatter={(v: number) => compactAxisTick(rightSample, v)}
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                width={58}
              />
            )}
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
}: {
  metric: string;
  dates: string[];
  series: SeriesItem[];
  view: TrendConfig['view'];
}) {
  const { chartData, overlay } = useMemo(() => {
    const thresholds = series.flatMap((item) =>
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
        point[s.id] = num;
        point[`__raw_${s.id}`] = num;
        point[`__row_${s.id}`] = curr;
      }
      return point;
    });

    return { chartData: rows, overlay: band };
  }, [metric, dates, series]);

  const hasData = chartData.some((r) => series.some((s) => r[s.id] != null));

  return (
    <figure className="business-chart">
      <figcaption className="business-chart-caption">
        <div>
          <strong>{businessMetricLabel(metric)}</strong>{' '}
          <small>({businessMetricUnit(metric)})</small>
        </div>
        {overlay && (
          <small style={{ color: '#92600b', fontWeight: 600 }}>
            Ngưỡng KPI: {businessMetricValue(metric, overlay[0])} – {businessMetricValue(metric, overlay[1])}
          </small>
        )}
      </figcaption>
      {!hasData ? (
        <p className="empty">Chưa có dữ liệu.</p>
      ) : (
        <div style={{ width: '100%', height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} syncId="marcom-trend-sync" margin={{ top: 8, right: 12, left: 4, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="shortDate" tick={{ fontSize: 10.5, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={18} />
              <YAxis
                tickFormatter={(v: number) => compactAxisTick(metric, v)}
                tick={{ fontSize: 10.5, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                width={58}
              />
              {overlay && (
                <>
                  <ReferenceArea y1={overlay[0]} y2={overlay[1]} fill="#fef3c7" fillOpacity={0.35} />
                  <ReferenceLine y={overlay[0]} stroke="#d97706" strokeDasharray="4 3" strokeWidth={1.1} />
                  <ReferenceLine y={overlay[1]} stroke="#dc2626" strokeDasharray="4 3" strokeWidth={1.3} />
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
                        const ev = (curr?.kpi as KpiEvaluations | undefined)?.[metric];
                        const badge = kpiPillStyle(ev?.status);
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
              {series.map((s) =>
                view === 'bar' ? (
                  <Bar key={s.id} dataKey={s.id} name={s.label} fill={s.color} fillOpacity={0.85} radius={[3, 3, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                ) : (
                  <Line
                    key={s.id}
                    type="monotone"
                    dataKey={s.id}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2.2}
                    dot={{ r: 2.2, fill: s.color, strokeWidth: 0 }}
                    activeDot={{ r: 4.5, stroke: '#fff', strokeWidth: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ),
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}
