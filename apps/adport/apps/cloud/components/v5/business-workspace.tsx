'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AdsExplorerClient } from '@/app/dashboard/marcom/explorer/ads-explorer-client';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import {
  DATE_PRESETS,
  formatMetricValue,
  resolveComparisonRange,
  resolveDatePreset,
} from '@/lib/cloud/ads-metric-catalog';
import {
  DIMENSIONS,
  LEVELS,
  METRIC_CATEGORIES,
  OVERVIEW_METRICS,
  PRESETS,
  SALE_RATIOS,
  buildReportHref,
  businessMetricLabel,
  dimensionLabel,
  isBusinessDateRange,
  parseBusinessReportConfig,
  parseReportUrlParams,
  viDate,
  type BusinessContext,
  type BusinessReport,
  type BusinessReportConfig,
  type Dimension,
  type FilterValues,
  type ReportRow,
  type ReportSectionRequest,
  type Scope,
  type Selection,
} from '@/lib/cloud/business-report';
import type { V5SavedReport } from '@/lib/marcom-v5';
import {
  BusinessGroups,
  BusinessMetricPicker,
  BusinessTable,
  BusinessValue,
  conditionPayload,
} from './business-report-controls';
import { BusinessTrend, DEFAULT_TREND } from './business-trend';
import { UnifiedFilterBar } from './unified-filter-bar';
import { SelectionActionBar } from './selection-action-bar';

const defaultSort: BusinessReportConfig['sort'] = { field: 'c3', direction: 'desc' };
const saleDefaultSort: BusinessReportConfig['sort'] = { field: 'l1', direction: 'desc' };
const validScope = (value: unknown): value is Scope => value === 'marketing' || value === 'sale_marketing' || value === 'sale_all';
const dimensionKeys = Object.keys(DIMENSIONS) as Dimension[];

const MARKETING_QUICK_FIELDS: Dimension[] = ['platform', 'marketer', 'page', 'product'];
const SALE_QUICK_FIELDS: Dimension[] = ['sale', 'marketer', 'source', 'product'];
const COHORT_QUICK_FIELDS: Dimension[] = ['platform', 'marketer', 'page', 'product', 'market'];
const REVENUE_QUICK_FIELDS: Dimension[] = ['platform', 'product', 'marketer', 'sale', 'source'];

const MARKETING_ANALYSIS_MODES: { id: string; label: string; groupBy: Dimension[]; metrics: string[] }[] = [
  { id: 'marketer', label: 'Nhân sự Marketing', groupBy: ['marketer'], metrics: ['spend', 'c3', 'cost_per_c3', 'l4', 'l6', 'l8', 'collected_revenue', 'pl_pct'] },
  { id: 'platform', label: 'Kênh (Meta / TikTok)', groupBy: ['platform'], metrics: ['spend', 'c1', 'c2', 'c2b', 'c3', 'cost_per_c2b', 'cost_per_c3', 'l8', 'pl_pct'] },
  { id: 'page', label: 'Page', groupBy: ['page'], metrics: ['spend', 'c2b', 'c3', 'cost_per_c2b', 'cost_per_c3', 'l4', 'l8', 'collected_revenue', 'pl_pct'] },
  { id: 'product', label: 'Sản phẩm', groupBy: ['product'], metrics: ['spend', 'c3', 'l4', 'l8', 'collected_revenue', 'pl_pct', 'arpu_paid'] },
  { id: 'market', label: 'Thị trường', groupBy: ['market'], metrics: ['spend', 'c3', 'l4', 'l8', 'collected_revenue', 'pl_pct'] },
  { id: 'quality', label: 'Chất lượng contact (Marketer · Page)', groupBy: ['marketer', 'page'], metrics: ['c3', 'l2_per_c3', 'l4_per_c3', 'l6_per_l4', 'l8_per_c3'] },
  { id: 'ad', label: 'Tracking Ads', groupBy: ['ad'], metrics: ['spend', 'c1', 'c2', 'c3', 'cost_per_c3', 'l4', 'l8', 'collected_revenue', 'pl_pct'] },
];

const SALE_ANALYSIS_MODES: { id: string; label: string; groupBy: Dimension[]; metrics: string[] }[] = [
  { id: 'sale', label: 'Nhân sự Sale', groupBy: ['sale'], metrics: [...LEVELS, ...SALE_RATIOS, 'collected_revenue', 'arpu_paid'] },
  { id: 'source', label: 'Nguồn contact', groupBy: ['source'], metrics: ['l1', 'l2', 'l4', 'l6', 'l8', 'l2_per_l1', 'l4_per_l1', 'l8_per_l1', 'collected_revenue'] },
  { id: 'marketer', label: 'Theo nhân sự Marketing bàn giao', groupBy: ['marketer'], metrics: ['l1', 'l2', 'l4', 'l6', 'l8', 'l2_per_l1', 'l4_per_l1', 'l8_per_l1', 'collected_revenue'] },
  { id: 'product', label: 'Sản phẩm', groupBy: ['product'], metrics: ['l1', 'l4', 'l6', 'l8', 'l4_per_l1', 'l8_per_l1', 'collected_revenue', 'arpu_paid'] },
  { id: 'market', label: 'Thị trường', groupBy: ['market'], metrics: ['l1', 'l4', 'l6', 'l8', 'l4_per_l1', 'l8_per_l1', 'collected_revenue'] },
];

export type ReportWorkspaceMode = 'marketing' | 'sale' | 'cohort' | 'revenue';

function performanceReports(body: { items?: V5SavedReport[] } | null): V5SavedReport[] {
  return Array.isArray(body?.items) ? body.items.filter((item) => item?.config?.kind === 'business_performance_v81') : [];
}

function metricExplanation(key: string, summary?: ReportRow): string | undefined {
  const meta = summary?.metricMeta;
  const currency = typeof summary?.currency === 'string' ? summary.currency : 'VND';
  if (key === 'pl_pct') {
    const denom = meta?.plDenominator;
    const total = meta?.collectedRevenue;
    if (typeof denom === 'number') {
      const denomStr = formatMetricValue('spend', denom, currency, 'vi');
      const totalStr = typeof total === 'number' ? formatMetricValue('spend', total, currency, 'vi') : null;
      return `PL = Chi tiêu / Doanh thu gán kênh Marketing Ads (${denomStr}).${totalStr && total !== denom ? ` Khác với Tổng học phí toàn kỳ (${totalStr}) vì Tổng học phí gồm cả nguồn ngoài Marketing hoặc chưa gán kênh.` : ''}`;
    }
    return 'PL = Chi tiêu quảng cáo / Doanh thu thực thu gán kênh Marketing Ads.';
  }
  if (key === 'l8_per_l6' || key === 'l6_per_l4' || key === 'l5_per_l4' || key === 'l8_per_l4') {
    const inter = meta?.intersections?.[key];
    if (inter && typeof inter.denominator === 'number') {
      return `Tỷ lệ giao nhau xác thực: ${inter.numerator.toLocaleString('vi-VN')} contact có bằng chứng cả hai mốc / ${inter.denominator.toLocaleString('vi-VN')} contact mốc mẫu số (không suy diễn mốc bị thiếu).`;
    }
    return 'Tỷ lệ giao nhau các contact có bằng chứng đồng thời cả hai mốc trong kỳ.';
  }
  if (key === 'c1') return 'C1 (Reach) lấy Reach cộng theo ngày từ Meta/TikTok (ADR-0013), chưa loại trùng người xem giữa nhiều ngày.';
  if (key === 'arpu_paid') return 'ARPU tính trên nhóm khách hàng đã phát sinh thanh toán trong cohort.';
  if (key === 'c3_per_c2b') return 'Tỷ số giữa số C3 duy nhất và số lượt nhắn C2B trong kỳ (hai phép đếm độc lập).';
  return undefined;
}

export function useBusinessReport(payload: object | null, revision = 0) {
  const body = payload === null ? null : JSON.stringify(payload);
  const [result, setResult] = useState<{ body: string; data?: BusinessReport; error?: string }>();
  const [lastOptions, setLastOptions] = useState<BusinessReport['filterOptions']>();
  useEffect(() => {
    if (body == null) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/marcom/v6/bi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        });
        const parsed = (await res.json()) as BusinessReport & { error?: string };
        if (!res.ok) throw new Error(parsed.error ?? 'Không thể tải báo cáo.');
        if (controller.signal.aborted) return;
        setResult({ body, data: parsed });
        setLastOptions(
          Object.fromEntries(
            Object.entries(parsed.filterOptions ?? {}).map(([field, values]) => [
              field,
              values.map((value) =>
                typeof value === 'string'
                  ? { value, label: parsed.filterLabels?.[field as Dimension]?.[value] ?? dimensionLabel(field as Dimension, { [field]: value }) }
                  : value,
              ),
            ]),
          ),
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult((prev) => ({ body, data: prev?.data, error: error instanceof Error ? error.message : 'Không thể tải báo cáo.' }));
        }
      }
    }, 90);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, revision]);

  const isExact = result?.body === body;
  return {
    data: body != null ? result?.data : undefined,
    error: isExact ? result?.error : undefined,
    loading: body != null && !isExact,
    options: lastOptions,
  };
}

export function BusinessDateControls({ range, change }: { range: BusinessContext['dateRange']; change: (next: BusinessContext['dateRange']) => void }) {
  const [preset, setPreset] = useState('custom');
  return (
    <>
      <select
        aria-label="Khoảng ngày"
        value={preset}
        onChange={(e) => {
          const next = DATE_PRESETS.find((option) => option.key === e.target.value)?.key ?? 'custom';
          setPreset(next);
          if (next !== 'custom') change(resolveDatePreset(next));
        }}
      >
        {DATE_PRESETS.map((item) => (
          <option key={item.key} value={item.key}>{item.label}</option>
        ))}
      </select>
      <div className="v5-date-pair">
        <input type="date" aria-label="Từ ngày" value={range.from} onChange={(e) => { setPreset('custom'); change({ ...range, from: e.target.value }); }} />
        <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
        <input type="date" aria-label="Đến ngày" value={range.to} onChange={(e) => { setPreset('custom'); change({ ...range, to: e.target.value }); }} />
      </div>
    </>
  );
}

export function SaleScopeSelect({ value, change }: { value: Scope; change: (value: Scope) => void }) {
  return (
    <select aria-label="Phạm vi contact Sale" value={value} onChange={(e) => { if (validScope(e.target.value)) change(e.target.value); }}>
      <option value="sale_marketing">Contact từ Marketing</option>
      <option value="sale_all">Toàn bộ contact Sale</option>
    </select>
  );
}

export function BusinessSummary({ summary, metrics }: { summary?: BusinessReport['summary']; metrics: string[] }) {
  return (
    <div className="business-summary">
      {Object.entries(METRIC_CATEGORIES).map(([category, items]) => {
        const selected = metrics.filter((key) => items.includes(key));
        if (!selected.length) return null;
        return (
          <div key={category} className={category === 'Tài chính' ? 'business-summary-group is-primary' : 'business-summary-group'}>
            <h3>{category}</h3>
            <dl>
              {selected.map((key) => {
                const tip = metricExplanation(key, summary);
                const plDenom = key === 'pl_pct' ? summary?.metricMeta?.plDenominator : undefined;
                const currency = typeof summary?.currency === 'string' ? summary.currency : 'VND';
                return (
                  <div key={key} title={tip}>
                    <dt>
                      <span>{businessMetricLabel(key)}</span>
                      {tip && <span className="metric-info-dot" aria-label={tip}>ⓘ</span>}
                    </dt>
                    <dd>
                      <BusinessValue row={summary ?? {}} metric={key} />
                      {key === 'pl_pct' && typeof plDenom === 'number' && (
                        <small className="metric-sub-note">
                          trên {formatMetricValue('spend', plDenom, currency, 'vi')} gán Ads
                        </small>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        );
      })}
    </div>
  );
}

export function BusinessCoverage({ report }: { report?: BusinessReport }) {
  const coverage = report?.coverage as {
    notes?: string[];
    marketingThroughWindow?: boolean;
    receiptsThroughWindow?: boolean;
    nonMarketingSaleObserved?: boolean;
    clickDefinition?: string;
    sources?: { template_code: string; source_max_date?: string | null; last_synced_at?: string | null }[];
  } | undefined;
  const notes = [
    ...(coverage?.notes ?? []),
    ...(coverage?.marketingThroughWindow === false ? ['Nguồn Marketing chưa phủ hết kỳ đã chọn.'] : []),
    ...(coverage?.receiptsThroughWindow === false ? ['Nguồn thanh toán chưa phủ hết kỳ đã chọn.'] : []),
    ...(coverage?.nonMarketingSaleObserved === false ? ['Chưa ghi nhận dữ liệu Sale ngoài Marketing trong kỳ đã chọn.'] : []),
    ...(coverage?.clickDefinition === 'pending' ? ['C2 chờ xác nhận loại click. Có thể chọn riêng lượt click liên kết và tất cả lượt click.'] : []),
    ...(coverage?.sources ?? []).flatMap((source) =>
      source.source_max_date ? [`${source.template_code} · Dữ liệu đến ${viDate(source.source_max_date)}`] : [],
    ),
  ];
  return (
    <div className="business-coverage">
      <span>Chi tiêu theo ngày Ads · Học phí theo ngày thanh toán · Phễu theo cohort contact</span>
      {report?.summary.currency && typeof report.summary.currency === 'string' ? <span className="business-meta-pill">{report.summary.currency}</span> : null}
      {report?.asOfDate && <span className="business-meta-pill">Chốt cohort {viDate(report.asOfDate)}</span>}
      <span className="business-kpi-legend" title="PL <28% / 28–30% / >30% · Giá C2B <70k / 70–90k / >90k · Giá C3 <180k / 180–200k / >200k">
        <i className="is-good">●</i> Đạt
        <i className="is-warn">●</i> Theo dõi
        <i className="is-bad">●</i> Vượt ngưỡng
      </span>
      {notes.length > 0 && (
        <details>
          <summary>Độ phủ nguồn ({notes.length})</summary>
          <ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function EmbeddedAds({
  context,
  selection,
  compareRange,
  onClear,
  onCollapse,
}: {
  context: BusinessContext;
  selection: Selection[];
  compareRange?: BusinessContext['dateRange'] | null;
  onClear?: () => void;
  onCollapse?: () => void;
}) {
  const scopeLabel = selection.map((row) => Object.keys(row).map((field) => dimensionLabel(field as Dimension, row)).join(' / ')).join(' · ');
  const explorerHref = buildReportHref('explorer', {
    from: context.dateRange.from,
    to: context.dateRange.to,
    filters: context.filters,
    level: 'ad',
  });
  return (
    <section className="business-panel business-detail" id="business-embedded-ads-section" aria-label="Chi tiết quảng cáo">
      <div className="business-section-head">
        <div className="business-inline">
          <h2>Chi tiết quảng cáo</h2>
          <span className={scopeLabel ? 'business-scope-pill is-filtered' : 'business-scope-pill'}>
            {scopeLabel ? `Đang lọc (${selection.length} nhóm): ${scopeLabel}` : 'Toàn bộ phạm vi báo cáo'}
          </span>
        </div>
        <div className="business-inline">
          <Link href={explorerHref} className="btn btn-sm btn-ghost">Mở toàn màn hình →</Link>
          {onClear && selection.length > 0 && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClear}>
              Bỏ chọn ({selection.length}) ×
            </button>
          )}
          {onCollapse && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={onCollapse}>
              Thu gọn
            </button>
          )}
        </div>
      </div>
      <AdsExplorerClient
        key={JSON.stringify([context, selection, compareRange])}
        initialData={null}
        initialSavedPresets={[]}
        initialLevel="ad"
        initialFrom={context.dateRange.from}
        initialTo={context.dateRange.to}
        embedded={{ context, selection, compareRange }}
      />
    </section>
  );
}

function heatBg(rate: number | null): string {
  if (rate === null || rate <= 0) return 'transparent';
  const alpha = Math.min(0.45, Math.max(0.08, rate * 1.8));
  return `rgba(37, 99, 235, ${alpha.toFixed(2)})`;
}

function CohortPanel({
  dateRange,
  filters,
  onUnsupported,
}: {
  dateRange: { from: string; to: string };
  filters: FilterValues;
  onUnsupported?: (items: { field: string; label: string; reason: string }[]) => void;
}) {
  const [cohortScope, setCohortScope] = useState<'marketing' | 'sale_marketing' | 'sale_all'>('marketing');
  const [metricMode, setMetricMode] = useState<'paid_any' | 'l8'>('paid_any');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqKey = JSON.stringify({ dateRange, filters, cohortScope, metricMode });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch('/api/marcom/v6/bi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'bi',
        view: 'cohort',
        dateRange,
        cohortScope,
        metricMode,
        filters,
      }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as Record<string, unknown> & { error?: string };
        if (!res.ok) throw new Error(json.error ?? 'Không thể tải dữ liệu cohort.');
        if (!controller.signal.aborted) {
          setData(json);
          onUnsupported?.((json.unsupportedFilters as { field: string; label: string; reason: string }[]) ?? []);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey]);

  if (error) return <p role="alert">{error}</p>;

  const rows = (data?.rows as Array<Record<string, unknown>>) ?? [];
  const asOf = typeof data?.asOfDate === 'string' ? data.asOfDate : null;
  const horizons: (1 | 3 | 7 | 14 | 30)[] = [1, 3, 7, 14, 30];

  const renderCell = (row: Record<string, unknown>, h: 1 | 3 | 7 | 14 | 30) => {
    const mature = Boolean(row[`d${h}_mature`]);
    if (!mature) {
      return <span className="cohort-immature" title={`Tuần cohort chưa đủ ${h} ngày tính đến ${asOf ? viDate(asOf) : 'hiện tại'}`}>Chưa đủ D{h}</span>;
    }
    const rateKey = metricMode === 'l8' ? `d${h}_l8_rate` : `d${h}_paid_rate`;
    const countKey = metricMode === 'l8' ? `d${h}_l8_count` : `d${h}_paid_count`;
    const rate = typeof row[rateKey] === 'number' ? (row[rateKey] as number) : null;
    const cnt = typeof row[countKey] === 'number' ? (row[countKey] as number) : null;
    const rev = typeof row[`d${h}_revenue`] === 'number' ? (row[`d${h}_revenue`] as number) : null;
    return (
      <div
        className="cohort-heat-cell"
        style={{ background: heatBg(rate) }}
        title={`${cnt ?? 0} khách / ${String(row.c3 ?? 0)} contact · Học phí ${formatMetricValue('spend', rev, 'VND', 'vi')}`}
      >
        <strong>{rate !== null ? `${(rate * 100).toFixed(1).replace('.', ',')}%` : '—'}</strong>
        {rev !== null && rev > 0 && (
          <small>{formatMetricValue('spend', rev, 'VND', 'vi')}</small>
        )}
      </div>
    );
  };

  return (
    <section className={loading ? 'business-panel is-fetching' : 'business-panel'}>
      <div className="business-section-head">
        <div>
          <h2>Chuyển đổi theo tuổi contact (D1 / D3 / D7 / D14 / D30)</h2>
          <p className="business-section-hint">
            Đang đo: <strong>{metricMode === 'l8' ? 'Khách đóng đủ học phí (L8)' : 'Khách đã phát sinh thanh toán (Paid-any)'}</strong> — hai khái niệm tách biệt hoàn toàn · Ô chưa đủ ngày hiển thị trạng thái riêng, không quy về 0%
            {asOf ? ` · Chốt ${viDate(asOf)}` : ''}
          </p>
        </div>
        <div className="business-inline">
          <div className="business-segmented" role="group" aria-label="Loại cohort">
            <button type="button" className={cohortScope === 'marketing' ? 'is-active' : undefined} onClick={() => setCohortScope('marketing')}>Cohort C3 MKT</button>
            <button type="button" className={cohortScope === 'sale_marketing' ? 'is-active' : undefined} onClick={() => setCohortScope('sale_marketing')}>Sale từ MKT</button>
            <button type="button" className={cohortScope === 'sale_all' ? 'is-active' : undefined} onClick={() => setCohortScope('sale_all')}>Toàn bộ L1 Sale</button>
          </div>
          <div className="business-segmented" role="group" aria-label="Chỉ số chuyển đổi cohort">
            <button type="button" className={metricMode === 'paid_any' ? 'is-active' : undefined} onClick={() => setMetricMode('paid_any')}>Đã trả tiền</button>
            <button type="button" className={metricMode === 'l8' ? 'is-active' : undefined} onClick={() => setMetricMode('l8')}>Đóng đủ (L8)</button>
          </div>
        </div>
      </div>
      <div className="v5-table-wrap business-table">
        <table className="v5-table">
          <thead>
            <tr>
              <th>Tuần Cohort (trong kỳ lọc)</th>
              <th className="is-num">{cohortScope === 'marketing' ? 'C3' : 'L1'}</th>
              {horizons.map((h) => (
                <th key={h} className="is-num">D{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: 24 }}>{loading ? 'Đang tải cohort…' : 'Chưa có dữ liệu cohort trong phạm vi lọc.'}</td></tr>
            ) : (
              rows.map((r, i) => {
                const startLbl = typeof r.clampedStart === 'string' ? viDate(r.clampedStart) : '';
                const endLbl = typeof r.clampedEnd === 'string' ? viDate(r.clampedEnd) : '';
                return (
                  <tr key={String(r.weekStart ?? r.cohort ?? i)}>
                    <th scope="row">{startLbl && endLbl ? `${startLbl} – ${endLbl}` : String(r.cohort ?? '—')}</th>
                    <td className="is-num">{typeof r.c3 === 'number' ? r.c3.toLocaleString('vi-VN') : '—'}</td>
                    {horizons.map((h) => (
                      <td key={h} className="is-num">{renderCell(r, h)}</td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RevenuePanel({
  dateRange,
  filters,
  onUnsupported,
}: {
  dateRange: { from: string; to: string };
  filters: FilterValues;
  onUnsupported?: (items: { field: string; label: string; reason: string }[]) => void;
}) {
  const [revMode, setRevMode] = useState<'all' | 'payment_date' | 'cohort' | 'mapped_ads'>('all');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqKey = JSON.stringify({ dateRange, filters });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch('/api/marcom/v6/bi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'bi',
        view: 'revenue',
        dateRange,
        filters,
      }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as Record<string, unknown> & { error?: string };
        if (!res.ok) throw new Error(json.error ?? 'Không thể tải dữ liệu doanh thu.');
        if (!controller.signal.aborted) {
          setData(json);
          onUnsupported?.((json.unsupportedFilters as { field: string; label: string; reason: string }[]) ?? []);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey]);

  if (error) return <p role="alert">{error}</p>;

  const paymentDateTotal = typeof data?.paymentDateTotal === 'number' ? data.paymentDateTotal : null;
  const cohortTotal = typeof data?.cohortTotal === 'number' ? data.cohortTotal : null;
  const mappedAdsTotal = typeof data?.mappedAdsTotal === 'number' ? data.mappedAdsTotal : null;
  const unmappedPaymentTotal = typeof data?.unmappedPaymentTotal === 'number' ? data.unmappedPaymentTotal : null;
  const recon = data?.reconciliation as { delta?: number; balanced?: boolean } | undefined;
  const byPaymentDate = (data?.byPaymentDate as Array<Record<string, unknown>>) ?? [];
  const byContactCohort = (data?.byContactCohort as Array<Record<string, unknown>>) ?? [];
  const byMappedAds = (data?.byMappedAds as Array<Record<string, unknown>>) ?? [];
  const byMarketer = (data?.byMarketer as Array<Record<string, unknown>>) ?? [];
  const bySale = (data?.bySale as Array<Record<string, unknown>>) ?? [];

  return (
    <section className={loading ? 'business-panel is-fetching' : 'business-panel'}>
      <div className="business-section-head">
        <div>
          <h2>Doanh thu 3 góc nhìn &amp; Đối soát phân bổ</h2>
          <p className="business-section-hint">
            Tách biệt Thực thu theo ngày thanh toán, Doanh thu theo cohort tạo C3 và Doanh thu gắn Ads xác thực (không cộng gộp 2 góc nhìn thời gian khác nhau).
          </p>
        </div>
        <div className="business-segmented" role="tablist" aria-label="Góc nhìn doanh thu">
          {([
            ['all', 'Đối soát 3 góc nhìn'],
            ['payment_date', '1. Theo ngày thu'],
            ['cohort', '2. Theo cohort C3'],
            ['mapped_ads', '3. Theo quảng cáo'],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={revMode === key} className={revMode === key ? 'is-active' : undefined} onClick={() => setRevMode(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="business-summary">
        <div className="business-summary-group is-primary">
          <h3>
            Tổng hợp 3 góc nhìn
            {recon?.balanced && <span className="business-meta-pill" style={{ marginLeft: 8, color: '#15803d', background: '#ecfdf3' }}>✓ Đối soát cân bằng (Δ = 0 đ)</span>}
          </h3>
          <dl>
            <div>
              <dt>1. Thực thu theo ngày ({typeof data?.paymentTransactions === 'number' ? `${data.paymentTransactions} GD` : '—'})</dt>
              <dd>{formatMetricValue('spend', paymentDateTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>2. Theo Cohort Contact C3</dt>
              <dd>{formatMetricValue('spend', cohortTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>3. Đã gán Ads xác thực</dt>
              <dd>{formatMetricValue('spend', mappedAdsTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>Chưa gán Ads (giữ riêng)</dt>
              <dd>{formatMetricValue('spend', unmappedPaymentTotal, 'VND', 'vi')}</dd>
            </div>
          </dl>
        </div>
      </div>

      {(revMode === 'all' || revMode === 'payment_date') && byPaymentDate.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h3 className="business-sub-title">Thực thu theo ngày thanh toán · Sản phẩm</h3>
          <div className="v5-table-wrap business-table">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th className="is-num">Số giao dịch</th>
                  <th className="is-num">Khách đóng tiền</th>
                  <th className="is-num">Học phí thực thu</th>
                </tr>
              </thead>
              <tbody>
                {byPaymentDate.map((p, idx) => (
                  <tr key={String(p.product ?? idx)}>
                    <th scope="row">{String(p.product ?? 'Chưa xác định').toUpperCase()}</th>
                    <td className="is-num">{typeof p.transactions === 'number' ? p.transactions.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof p.uniquePayers === 'number' ? p.uniquePayers.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{formatMetricValue('spend', typeof p.amount === 'number' ? p.amount : null, 'VND', 'vi')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {revMode === 'payment_date' && (byMarketer.length > 0 || bySale.length > 0) && (
        <div className="v5-two-col" style={{ marginTop: 14 }}>
          {byMarketer.length > 0 && (
            <div>
              <h3 className="business-sub-title">Theo nhân sự Marketing</h3>
              <div className="v5-table-wrap business-table">
                <table className="v5-table">
                  <thead><tr><th>Marketer</th><th className="is-num">GD</th><th className="is-num">Thực thu</th></tr></thead>
                  <tbody>
                    {byMarketer.slice(0, 12).map((r, i) => (
                      <tr key={String(r.marketer ?? i)}>
                        <th scope="row">{String(r.marketer ?? 'Chưa xác định')}</th>
                        <td className="is-num">{typeof r.transactions === 'number' ? r.transactions.toLocaleString('vi-VN') : '—'}</td>
                        <td className="is-num">{formatMetricValue('spend', typeof r.amount === 'number' ? r.amount : null, 'VND', 'vi')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {bySale.length > 0 && (
            <div>
              <h3 className="business-sub-title">Theo nhân sự Sale</h3>
              <div className="v5-table-wrap business-table">
                <table className="v5-table">
                  <thead><tr><th>Sale</th><th className="is-num">GD</th><th className="is-num">Thực thu</th></tr></thead>
                  <tbody>
                    {bySale.slice(0, 12).map((r, i) => (
                      <tr key={String(r.sale ?? i)}>
                        <th scope="row">{String(r.sale ?? 'Chưa xác định')}</th>
                        <td className="is-num">{typeof r.transactions === 'number' ? r.transactions.toLocaleString('vi-VN') : '—'}</td>
                        <td className="is-num">{formatMetricValue('spend', typeof r.amount === 'number' ? r.amount : null, 'VND', 'vi')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {(revMode === 'all' || revMode === 'cohort') && byContactCohort.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h3 className="business-sub-title">Doanh thu theo Cohort Contact C3 · Sản phẩm</h3>
          <div className="v5-table-wrap business-table">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th className="is-num">C3</th>
                  <th className="is-num">Đã trả tiền</th>
                  <th className="is-num">L8 (Đóng đủ)</th>
                  <th className="is-num">Doanh thu cohort</th>
                </tr>
              </thead>
              <tbody>
                {byContactCohort.map((p, idx) => (
                  <tr key={String(p.product ?? idx)}>
                    <th scope="row">{String(p.product ?? 'Chưa xác định').toUpperCase()}</th>
                    <td className="is-num">{typeof p.c3 === 'number' ? p.c3.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof p.paid_any === 'number' ? p.paid_any.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof p.l8 === 'number' ? p.l8.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{formatMetricValue('spend', typeof p.amount === 'number' ? p.amount : null, 'VND', 'vi')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(revMode === 'all' || revMode === 'mapped_ads') && byMappedAds.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h3 className="business-sub-title">Top Ads có doanh thu gán xác thực</h3>
          <div className="v5-table-wrap business-table">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Mã Ads / Tracking</th>
                  <th>Nền tảng</th>
                  <th className="is-num">Giao dịch</th>
                  <th className="is-num">Khách đóng</th>
                  <th className="is-num">Doanh thu xác thực</th>
                </tr>
              </thead>
              <tbody>
                {byMappedAds.slice(0, 20).map((r, idx) => (
                  <tr key={String(r.entityId ?? idx)}>
                    <th scope="row">{String(r.tracking ?? r.entityId ?? '—')}</th>
                    <td>{String(r.provider ?? '—')}</td>
                    <td className="is-num">{typeof r.transactions === 'number' ? r.transactions.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof r.uniquePayers === 'number' ? r.uniquePayers.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{formatMetricValue('spend', typeof r.amount === 'number' ? r.amount : null, 'VND', 'vi')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export function BusinessWorkspace({
  initialFrom,
  initialTo,
  mode = 'marketing',
  initialTab,
}: {
  initialFrom: string;
  initialTo: string;
  mode?: ReportWorkspaceMode;
  initialTab?: 'performance' | 'cohort' | 'revenue';
}) {
  const effectiveMode: ReportWorkspaceMode = initialTab === 'cohort' ? 'cohort' : initialTab === 'revenue' ? 'revenue' : mode;
  const isSale = effectiveMode === 'sale';
  const isTabular = effectiveMode === 'marketing' || effectiveMode === 'sale';
  const { state: global, updateState: updateGlobal, askCopilot } = useGlobalAnalysis();

  const [initialized, setInitialized] = useState(false);
  const [context, setContext] = useState<BusinessReportConfig['context']>({
    dateRange: { from: initialFrom, to: initialTo },
    scope: isSale ? 'sale_marketing' : 'marketing',
    filters: {},
    groupBy: isSale ? ['sale'] : ['marketer'],
  });
  const [metrics, setMetrics] = useState(
    isSale ? SALE_ANALYSIS_MODES[0]!.metrics : PRESETS[2]!.metrics,
  );
  const [trend, setTrend] = useState(DEFAULT_TREND);
  const [sort, setSort] = useState(isSale ? saleDefaultSort : defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [restoreError, setRestoreError] = useState('');
  const [selection, setSelection] = useState<Selection[]>([]);
  const [adsExpanded, setAdsExpanded] = useState(false);
  const [unsupportedNotice, setUnsupportedNotice] = useState<{ field: string; label: string; reason: string }[]>([]);
  const [saved, setSaved] = useState<V5SavedReport[]>([]);
  const [saveName, setSaveName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const adsSectionRef = useRef<HTMLDivElement>(null);

  const validated = useMemo(
    () => parseBusinessReportConfig({ kind: 'business_performance_v81', context, metrics, trend, sort, pagination: { page, pageSize } }),
    [context, metrics, trend, sort, page, pageSize],
  );
  const view = validated.data;
  const valid = view !== undefined;
  const payload = view
    ? {
        ...view.context,
        conditions: conditionPayload(view.context.conditions),
        metricConditions: conditionPayload(view.context.metricConditions, true),
      }
    : null;
  const copilotContext = JSON.stringify(payload);

  // V8.3 Section 3.1 & 20: Always publish the ACTUAL activeReport ('marketing' | 'sale' | 'cohort' | 'revenue')
  useEffect(() => {
    if (initialized && valid) {
      updateGlobal({
        businessReport: JSON.parse(copilotContext) as BusinessContext,
        activeReport: effectiveMode,
      });
    }
    return () => {
      updateGlobal({ businessReport: undefined });
    };
  }, [initialized, valid, copilotContext, effectiveMode, updateGlobal]);

  const report = useBusinessReport(
    initialized && view && isTabular
      ? {
          ...payload,
          mode: 'bi',
          view: 'performance',
          sort,
          pagination: view.pagination,
          columns: [...context.groupBy, ...metrics],
          trend: { grain: trend.grain, groupBy: trend.groupBy, metrics: trend.metrics },
        }
      : null,
  );

  // For Cohort/Revenue pages, load facet options once so multi-select filter pills show real labels & counts
  const [auxOptions, setAuxOptions] = useState<BusinessReport['filterOptions']>();
  useEffect(() => {
    if (!initialized || isTabular) return;
    const controller = new AbortController();
    fetch('/api/marcom/v6/bi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        mode: 'bi',
        view: 'facets',
        dateRange: context.dateRange,
        scope: 'marketing',
        filters: context.filters,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { filterOptions?: BusinessReport['filterOptions'] } | null) => {
        if (!controller.signal.aborted && body?.filterOptions) setAuxOptions(body.filterOptions);
      })
      .catch(() => {});
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, isTabular, context.dateRange.from, context.dateRange.to]);

  function restore(input: unknown, error: string) {
    const restored = parseBusinessReportConfig(input);
    if (!restored.success) {
      setRestoreError(error);
      return;
    }
    const config = restored.data;
    setContext(config.context);
    setMetrics(config.metrics);
    setTrend(config.trend);
    setSort(config.sort);
    setSelection([]);
    setAdsExpanded(false);
    setPage(config.pagination.page);
    setPageSize(config.pagination.pageSize);
    setRestoreError('');
  }

  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const encoded = sp.get('bao-cao');
    if (encoded !== null) {
      const error = 'Cấu hình báo cáo trong URL không hợp lệ. Đang hiển thị báo cáo mặc định.';
      try {
        restore(JSON.parse(encoded), error);
      } catch {
        setRestoreError(error);
      }
    } else {
      const parsed = parseReportUrlParams(sp);
      const inheritedFilters = Object.keys(parsed.filters).length
        ? parsed.filters
        : (global.businessReport?.filters && Object.keys(global.businessReport.filters).length
          ? global.businessReport.filters
          : (global.platforms.length === 1 ? { platform: global.platforms } : {}));
      setContext((old) => ({
        ...old,
        dateRange: parsed.dateRange ?? (isBusinessDateRange(global.dateRange) ? global.dateRange : old.dateRange),
        scope: parsed.scope ?? old.scope,
        groupBy: parsed.groupBy ?? old.groupBy,
        filters: inheritedFilters,
        kpiFilter: parsed.kpiFilter ?? old.kpiFilter,
      }));
    }
    setInitialized(true);
    if (isTabular) {
      fetch('/api/marcom/v5/saved-reports?kind=report')
        .then((res) => (res.ok ? res.json() : null))
        .then((body: { items?: V5SavedReport[] } | null) => {
          setSaved(performanceReports(body));
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const encodedView = view ? JSON.stringify(view) : '';
  useEffect(() => {
    if (!initialized || !encodedView || !isTabular) return;
    const url = new URL(location.href);
    url.searchParams.set('bao-cao', encodedView);
    history.replaceState(history.state, '', url);
  }, [encodedView, initialized, isTabular]);

  const updateContext = (next: Partial<BusinessReportConfig['context']>) => {
    setContext((old) => ({ ...old, ...next }));
    if (next.groupBy && dimensionKeys.some((key) => key === sort.field) && !next.groupBy.some((key) => key === sort.field)) {
      setSort(isSale ? saleDefaultSort : defaultSort);
    }
    setSelection([]);
    setPage(1);
  };

  const runFileAction = async (format?: 'csv' | 'xlsx', exportAll = true) => {
    if (!view || !payload) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(format ? '/api/marcom/v6/bi' : '/api/marcom/v5/saved-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          format
            ? { ...payload, mode: 'export', view: 'performance', columns: [...context.groupBy, ...metrics], sort, pagination: view.pagination, format, exportAll }
            : { name: saveName.trim(), reportKind: 'report', config: view },
        ),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Không thể thực hiện thao tác.');
      }
      if (format) {
        const url = URL.createObjectURL(await res.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = `bao-cao-${effectiveMode}-${context.dateRange.from}-${context.dateRange.to}.${format}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const list = await fetch('/api/marcom/v5/saved-reports?kind=report');
        if (list.ok) {
          const body = (await list.json()) as { items: V5SavedReport[] };
          setSaved(performanceReports(body));
        }
        setMessage('Đã lưu báo cáo.');
        setSaveName('');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể thực hiện thao tác.');
    } finally {
      setBusy(false);
    }
  };

  // V8.3 Section 14: Checkbox ONLY toggles selection; NEVER auto-opens a modal!
  const toggle = (next: Selection) => {
    setSelection((old) => {
      const exists = old.some((item) => JSON.stringify(item) === JSON.stringify(next));
      return exists ? old.filter((item) => JSON.stringify(item) !== JSON.stringify(next)) : [...old, next];
    });
  };

  // Explicit "Lọc báo cáo theo lựa chọn" (only when user clicks the action button!)
  const applySelectionToScope = () => {
    if (!selection.length || context.groupBy.length !== 1) return;
    const field = context.groupBy[0]!;
    const vals = [...new Set(selection.map((s) => s[field]).filter((v): v is string => Boolean(v)))];
    if (!vals.length) return;
    updateContext({ filters: { ...context.filters, [field]: vals } });
    setMessage(`Đã áp dụng ${vals.length} mục đã chọn vào bộ lọc toàn báo cáo.`);
  };

  const validRange = isBusinessDateRange(context.dateRange);
  const totalPages = report.data?.pagination?.totalPages ?? 1;
  const analysisModes = isSale ? SALE_ANALYSIS_MODES : MARKETING_ANALYSIS_MODES;
  const activeModeId = analysisModes.find((m) => JSON.stringify(m.groupBy) === JSON.stringify(context.groupBy))?.id ?? 'custom';

  const headerMeta: Record<ReportWorkspaceMode, { title: string; subtitle: string; quickFields: Dimension[] }> = {
    marketing: {
      title: 'Hiệu quả Marketing',
      subtitle: 'Phân tích hiệu suất theo Marketer, Kênh, Page, Sản phẩm & đối chiếu chi tiết quảng cáo ngay trong trang',
      quickFields: MARKETING_QUICK_FIELDS,
    },
    sale: {
      title: 'Hiệu quả Sale & Chất lượng Contact',
      subtitle: 'Theo dõi L1–L8, tỷ lệ chuyển đổi theo từng nhân sự Sale và nguồn contact (không phân bổ trùng chi tiêu Ads)',
      quickFields: SALE_QUICK_FIELDS,
    },
    cohort: {
      title: 'Cohort & Tốc độ chuyển đổi',
      subtitle: 'Theo dõi độ chín chuyển đổi D1 / D3 / D7 / D14 / D30 theo tuần nhận contact — giữ đầy đủ bộ lọc đa giá trị',
      quickFields: COHORT_QUICK_FIELDS,
    },
    revenue: {
      title: 'Báo cáo Doanh thu 3 góc nhìn',
      subtitle: 'Đối soát Thực thu theo ngày thanh toán, Doanh thu theo cohort contact C3 và Doanh thu gắn Ads xác thực',
      quickFields: REVENUE_QUICK_FIELDS,
    },
  };

  const meta = headerMeta[effectiveMode];

  return (
    <div className="business-workspace">
      {/* Clean Page Header (purpose-specific, no redundant tabs!) */}
      <div className="business-section-head">
        <div>
          <h1>{meta.title}</h1>
          <p className="business-section-hint">{meta.subtitle}</p>
        </div>
        <div className="business-inline">
          {isSale && (
            <div className="business-segmented" role="group" aria-label="Phạm vi contact Sale">
              <button
                type="button"
                className={context.scope === 'sale_marketing' ? 'is-active' : undefined}
                onClick={() => updateContext({ scope: 'sale_marketing' })}
              >
                Contact từ Marketing
              </button>
              <button
                type="button"
                className={context.scope === 'sale_all' ? 'is-active' : undefined}
                onClick={() => updateContext({ scope: 'sale_all' })}
              >
                Toàn bộ contact Sale
              </button>
            </div>
          )}
          {effectiveMode === 'marketing' && (
            <div className="business-inline">
              <Link href={buildReportHref('cohort', { from: context.dateRange.from, to: context.dateRange.to, filters: context.filters })} className="btn btn-sm btn-ghost">
                Cohort →
              </Link>
              <Link href={buildReportHref('revenue', { from: context.dateRange.from, to: context.dateRange.to, filters: context.filters })} className="btn btn-sm btn-ghost">
                Doanh thu →
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Shared Context-Aware UnifiedFilterBar (DD/MM/YYYY + Relational Facets + Exact KPI Filter) */}
      <UnifiedFilterBar
        dateRange={context.dateRange}
        onDateRangeChange={(dateRange) => {
          const nextValid = isBusinessDateRange(dateRange);
          updateContext({
            dateRange,
            asOfDate: context.asOfDate && context.asOfDate >= dateRange.to ? context.asOfDate : undefined,
            compareRange: context.compareRange && nextValid ? resolveComparisonRange(dateRange.from, dateRange.to, 'prev_period') : null,
          });
          if (nextValid) updateGlobal({ dateRange });
        }}
        scope={context.scope}
        filters={context.filters}
        onFiltersChange={(filters) => {
          updateContext({ filters });
          const platforms = filters.platform?.filter((item): item is 'meta' | 'tiktok' => item === 'meta' || item === 'tiktok');
          updateGlobal({ platforms: platforms?.length ? platforms : ['meta', 'tiktok'] });
        }}
        conditions={context.conditions}
        metricConditions={context.metricConditions}
        onConditionsChange={isTabular ? (conditions, metricConditions) => updateContext({ conditions, metricConditions }) : undefined}
        kpiFilter={context.kpiFilter ?? null}
        onKpiFilterChange={effectiveMode === 'marketing' ? (kpiFilter) => updateContext({ kpiFilter }) : undefined}
        options={isTabular ? report.options : auxOptions}
        quickFields={meta.quickFields}
        allowedFields={dimensionKeys}
        showKpiQuickFilter={effectiveMode === 'marketing'}
        unsupportedFilters={!isTabular ? unsupportedNotice : undefined}
        rightSlot={
          isTabular ? (
            <div className="business-inline">
              <select
                aria-label="Báo cáo đã lưu"
                className="ufb-select"
                value=""
                onChange={(e) => {
                  const item = saved.find((value) => value.id === e.target.value);
                  if (item) restore(item.config, 'Cấu hình báo cáo đã lưu không hợp lệ. Báo cáo hiện tại không thay đổi.');
                }}
              >
                <option value="" disabled>Đã lưu ({saved.length})</option>
                {saved.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
              <details className="business-picker">
                <summary>Lưu / Xuất</summary>
                <div className="business-picker-popover">
                  <div className="business-inline">
                    <input aria-label="Tên báo cáo" placeholder="Đặt tên chế độ xem..." value={saveName} onChange={(e) => setSaveName(e.target.value)} />
                    <button type="button" className="btn btn-sm btn-primary" disabled={!saveName.trim() || busy || !valid} onClick={() => void runFileAction()}>
                      Lưu báo cáo
                    </button>
                  </div>
                  <div className="business-inline" style={{ marginTop: 8 }}>
                    {(['csv', 'xlsx'] as const).flatMap((format) =>
                      [true, false].map((all) => (
                        <button
                          key={`${format}-${all}`}
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={busy || !report.data}
                          onClick={() => void runFileAction(format, all)}
                        >
                          {format.toUpperCase()} · {all ? 'Toàn bộ lọc' : 'Trang này'}
                        </button>
                      )),
                    )}
                  </div>
                </div>
              </details>
            </div>
          ) : undefined
        }
      />

      {message && <p role="status" className="business-inline-note">{message}</p>}
      {restoreError && <p role="alert">{restoreError}</p>}
      {!validRange && <p role="alert">Chọn khoảng ngày hợp lệ, tối đa 367 ngày.</p>}
      {validRange && !valid && <p role="alert">Cấu hình báo cáo không hợp lệ. Kiểm tra bộ lọc và điều kiện đã chọn.</p>}
      {report.error && <p role="alert">{report.error}</p>}

      {effectiveMode === 'cohort' ? (
        <CohortPanel dateRange={context.dateRange} filters={context.filters} onUnsupported={setUnsupportedNotice} />
      ) : effectiveMode === 'revenue' ? (
        <RevenuePanel dateRange={context.dateRange} filters={context.filters} onUnsupported={setUnsupportedNotice} />
      ) : (
        <>
          {/* KPI Summary for Full Filtered Population */}
          <section className={report.loading ? 'business-panel is-fetching' : 'business-panel'}>
            <div className="business-section-head">
              <h2>Kết quả toàn phạm vi</h2>
              <div className="business-inline">
                {report.loading && <span className="business-meta-pill">Đang cập nhật…</span>}
                <BusinessMetricPicker label="Chỉ số" value={metrics} change={setMetrics} defaults={OVERVIEW_METRICS} />
              </div>
            </div>
            <BusinessCoverage report={report.data} />
            <BusinessSummary summary={report.data?.summary} metrics={metrics} />
          </section>

          {/* Grouped Analytical Table with Wireframe 7.2 "Phân tích theo" Selector */}
          <section className={report.loading ? 'business-panel is-fetching' : 'business-panel'}>
            <div className="business-section-head">
              <div className="business-inline" style={{ flexWrap: 'wrap', gap: 10 }}>
                <label className="business-analyze-by">
                  <span>Phân tích theo</span>
                  <select
                    aria-label="Phân tích theo"
                    className="ufb-select"
                    value={activeModeId}
                    onChange={(e) => {
                      const picked = analysisModes.find((m) => m.id === e.target.value);
                      if (!picked) return;
                      updateContext({ groupBy: picked.groupBy });
                      setMetrics(picked.metrics);
                      setSort(isSale ? saleDefaultSort : defaultSort);
                    }}
                  >
                    {analysisModes.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                    {activeModeId === 'custom' && (
                      <option value="custom">Tùy chỉnh ({context.groupBy.map((g) => DIMENSIONS[g]).join(' · ')})</option>
                    )}
                  </select>
                </label>
                <BusinessGroups value={context.groupBy} change={(groupBy) => updateContext({ groupBy })} allowed={dimensionKeys} />
              </div>
              {effectiveMode === 'marketing' && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setAdsExpanded((v) => !v)}
                >
                  {adsExpanded ? 'Ẩn Chi tiết quảng cáo' : 'Hiện Chi tiết quảng cáo'}
                </button>
              )}
            </div>

            {/* V8.3 Section 14 Explicit Contextual Selection Bar (No auto-modal on checkbox!) */}
            <SelectionActionBar
              selection={selection}
              groupBy={context.groupBy}
              onClear={() => setSelection([])}
              onViewAds={
                effectiveMode === 'marketing'
                  ? () => {
                      setAdsExpanded(true);
                      setTimeout(() => adsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
                    }
                  : undefined
              }
              adsExpanded={adsExpanded}
              onApplyToScope={context.groupBy.length === 1 ? applySelectionToScope : undefined}
              secondaryLink={
                isSale
                  ? {
                      href: buildReportHref('marketing', { from: context.dateRange.from, to: context.dateRange.to, filters: context.filters }),
                      label: 'Xem nguồn Marketing',
                    }
                  : undefined
              }
              onAskAi={() => {
                const desc = selection.map((s) => context.groupBy.map((g) => dimensionLabel(g, s)).join(' / ')).join(', ');
                askCopilot(`Phân tích chi tiết hiệu suất và đề xuất hành động cho các mục đang chọn: ${desc}`, {
                  activeReport: effectiveMode,
                });
              }}
            />

            <BusinessTable
              block={report.data}
              groupBy={context.groupBy}
              metrics={metrics}
              selection={selection}
              toggle={toggle}
              sort={sort}
              sortBy={(field) => {
                setPage(1);
                setSort({ field, direction: field === sort.field && sort.direction === 'desc' ? 'asc' : 'desc' });
              }}
            />
            {report.data && (totalPages > 1 || page > 1) && (
              <div className="business-inline" style={{ marginTop: 8 }}>
                <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPage(Math.min(page - 1, totalPages))}>
                  Trang trước
                </button>
                <span>{page} / {totalPages}</span>
                <button type="button" className="btn btn-sm btn-ghost" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  Trang sau
                </button>
              </div>
            )}
          </section>

          {/* Inline Collapsible Ads Detail for Marketing (Wireframe 7.2 & Section 9 — preserves tuple selection!) */}
          {effectiveMode === 'marketing' && adsExpanded && valid && payload && (
            <div ref={adsSectionRef}>
              <EmbeddedAds
                context={payload}
                selection={selection}
                compareRange={context.compareRange}
                onClear={() => setSelection([])}
                onCollapse={() => setAdsExpanded(false)}
              />
            </div>
          )}

          {/* Dynamic Recharts Trend */}
          <BusinessTrend
            trend={trend}
            change={setTrend}
            rows={report.data?.trend?.rows ?? []}
            range={context.dateRange}
            allowed={dimensionKeys}
            comparison={context.compareRange ? { range: context.compareRange, rows: report.data?.trend?.comparisonRows ?? [] } : undefined}
            toggleComparison={
              validRange
                ? (enabled) => updateContext({ compareRange: enabled ? resolveComparisonRange(context.dateRange.from, context.dateRange.to, 'prev_period') : null })
                : undefined
            }
          />
        </>
      )}
    </div>
  );
}

export function overviewSections(saleScope: Scope, marketerGroups: Dimension[], saleGroups: Dimension[]): ReportSectionRequest[] {
  return [
    { key: 'channels', scope: 'marketing', groupBy: ['platform'] },
    { key: 'marketers', scope: 'marketing', groupBy: marketerGroups },
    { key: 'sales', scope: saleScope, groupBy: saleGroups },
  ];
}
