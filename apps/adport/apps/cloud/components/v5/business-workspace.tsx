'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
  BreakdownPicker,
  BusinessMetricPicker,
  BusinessTable,
  BusinessValue,
  KpiRowQuickFilter,
  conditionPayload,
  type TableColumnGroup,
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

export const MKT_BASE_METRICS = [
  'spend',
  'c1',
  'cost_per_c1_cpm',
  'c2',
  'cost_per_c2',
  'c2b',
  'cost_per_c2b',
  'c3',
  'c3_per_day',
  'cost_per_c3',
];
export const MKT_COHORT_METRICS = [
  'l4',
  'l6',
  'l8',
  'c2_per_c1',
  'c3_per_c2b',
  'l4_per_c3',
  'l8_per_c3',
  'cohort_revenue',
  'cohort_pl_pct',
  'arpu_full',
];
export const MKT_EVENT_METRICS = [
  'l4_event',
  'l6_event',
  'l8_event',
  'l4_event_per_c3',
  'l8_event_per_c3',
  'l8_event_per_l4_event',
  'collected_revenue',
  'pl_pct',
  'arpu_event',
];
export const MKT_DUAL_METRICS = [...MKT_BASE_METRICS, ...MKT_COHORT_METRICS, ...MKT_EVENT_METRICS];
export const MKT_COHORT_ONLY_METRICS = [...MKT_BASE_METRICS, ...MKT_COHORT_METRICS];
export const MKT_EVENT_ONLY_METRICS = [...MKT_BASE_METRICS, ...MKT_EVENT_METRICS];
const MKT_SUMMARY_METRICS = ['collected_revenue', 'cohort_revenue', 'spend', 'pl_pct', 'c1', 'c2', 'c2b', 'c3', 'cost_per_c2b', 'cost_per_c3', 'l4', 'l6', 'l8', 'l4_event', 'l8_event'];

export type MarketingTimeMode = 'cohort' | 'event' | 'dual';
export type MarketingMetricBand = 'base' | 'cohort' | 'event';
export type MarketingBandState = {
  base: string[];
  cohort: string[];
  event: string[];
  pinnedCross: string[];
};

const EVENT_BAND_KEYS = new Set<string>([
  ...MKT_EVENT_METRICS,
  'attributed_revenue',
  'unattributed_revenue',
  'business_roas',
]);

const COHORT_BAND_KEYS = new Set<string>([
  ...MKT_COHORT_METRICS,
  ...LEVELS,
  ...LEVELS.map((lvl) => `cost_per_${lvl}`),
  'c3_per_c2',
  'l2_per_c3',
  'l8_per_l4',
  'l8_per_l6',
  'l6_per_l4',
  'l5_per_l4',
  'l2_per_l1',
  'l4_per_l1',
  'l8_per_l1',
  'arpu_paid',
  'arpu_c3',
]);

export function getMarketingMetricBand(key: string): MarketingMetricBand {
  if (EVENT_BAND_KEYS.has(key)) return 'event';
  if (COHORT_BAND_KEYS.has(key)) return 'cohort';
  return 'base';
}

const MARKETING_BAND_META: Record<MarketingMetricBand, Omit<TableColumnGroup, 'colSpan'>> = {
  base: {
    label: 'Chi phí & Phễu C1–C3',
    tone: 'neutral',
    hint: 'Chi phí quảng cáo, C1 (Reach), Giá C1 (CPM), C2 (Click), Giá C2, C2B (Tin nhắn), Giá C2B, C3, C3/ngày, Giá C3',
  },
  cohort: {
    label: 'Bộ chỉ số theo ngày tạo C3 (Ngày SX cts)',
    tone: 'cohort',
    hint: 'Đánh giá chất lượng và chuyển đổi của lứa contact C3 sinh trong kỳ lọc',
  },
  event: {
    label: 'Bộ chỉ số theo ngày đạt Level (Ngày lên level)',
    tone: 'event',
    hint: 'Đánh giá chuyển đổi phát sinh trong kỳ & doanh thu lũy kế kỳ (tách biệt với cohort tạo C3)',
  },
};

/** Always produces valid 2-tier grouped column spans whose sum equals visibleMetrics.length. */
export function buildMarketingColumnGroups(visibleMetrics: string[]): TableColumnGroup[] | undefined {
  if (!visibleMetrics.length) return undefined;
  const groups: TableColumnGroup[] = [];
  let currentBand: MarketingMetricBand | null = null;
  for (const key of visibleMetrics) {
    const band = getMarketingMetricBand(key);
    if (band === currentBand && groups.length > 0) {
      groups[groups.length - 1]!.colSpan += 1;
    } else {
      currentBand = band;
      groups.push({ ...MARKETING_BAND_META[band], colSpan: 1 });
    }
  }
  return groups;
}

export function createDefaultMarketingBands(): MarketingBandState {
  return {
    base: [...MKT_BASE_METRICS],
    cohort: [...MKT_COHORT_METRICS],
    event: [...MKT_EVENT_METRICS],
    pinnedCross: [],
  };
}

export function composeMarketingMetrics(mode: MarketingTimeMode, bands: MarketingBandState): string[] {
  const pinned = new Set(bands.pinnedCross);
  const cohortPart = mode === 'cohort' || mode === 'dual' ? bands.cohort : bands.cohort.filter((k) => pinned.has(k));
  const eventPart = mode === 'event' || mode === 'dual' ? bands.event : bands.event.filter((k) => pinned.has(k));
  return [...new Set([...bands.base, ...cohortPart, ...eventPart])];
}

export const MKT_SHORT_LABELS: Record<string, string> = {
  spend: 'Chi phí',
  c1: 'C1',
  cost_per_c1_cpm: 'Giá C1 (CPM)',
  c2: 'C2',
  cost_per_c2: 'Giá C2',
  c2b: 'C2B',
  cost_per_c2b: 'Giá C2B',
  c3: 'C3',
  c3_per_day: 'C3/ngày',
  cost_per_c3: 'Giá C3',
  l4: 'L4',
  l6: 'L6',
  l8: 'L8',
  c2_per_c1: 'C2/C1',
  c3_per_c2: 'C3/C2',
  c3_per_c2b: 'C3/C2B',
  l4_per_c3: 'L4/C3',
  l8_per_c3: 'L8/C3',
  cohort_revenue: 'DT theo cts',
  cohort_pl_pct: 'PL',
  arpu_full: 'ARPU (cts)',
  l4_event: 'L4',
  l6_event: 'L6',
  l8_event: 'L8',
  l4_event_per_c3: 'L4/C3',
  l8_event_per_c3: 'L8/C3',
  l8_event_per_l4_event: 'L8/L4',
  collected_revenue: 'DT lũy kế',
  pl_pct: 'PL',
  arpu_event: 'ARPU lũy kế',
};

const MKT_COL_TOOLTIPS: Record<string, string> = {
  spend: 'Chi phí quảng cáo từ nền tảng Meta Ads / TikTok Ads trong kỳ lọc',
  c1: 'C1 (Reach) lấy từ Meta/TikTok theo quy ước ADR-0013',
  cost_per_c1_cpm: 'Giá C1 (CPM) = Chi phí / C1 × 1.000 (theo công thức BC MKT TT)',
  c2: 'C2 (Click) theo định nghĩa click đã duyệt từ nền tảng Ads',
  cost_per_c2: 'Giá C2 = Chi phí / C2',
  c2b: 'C2B: Số lượt tin nhắn phát sinh thực tế theo sheet C2B Marketing',
  cost_per_c2b: 'Giá C2B = Chi phí / C2B (Ngưỡng KPI: <70k Đạt · 70–90k Theo dõi · >90k Vượt ngưỡng)',
  c3: 'Tổng số contact Marketing đã lọc trùng (tương ứng cột C3/tháng trong BC MKT TT)',
  c3_per_day: 'Trung bình C3 mỗi ngày = Tổng C3 / Số ngày trong khoảng lọc',
  cost_per_c3: 'Giá C3 = Chi phí / C3 (Ngưỡng KPI: <180k Đạt · 180–200k Theo dõi · >200k Vượt ngưỡng)',
  l4: 'Số khách đặt lịch test trong lứa contact C3 sinh trong kỳ',
  l6: 'Số khách đã tư vấn lộ trình trong lứa contact C3 sinh trong kỳ',
  l8: 'Số khách đóng đủ học phí trong lứa contact C3 sinh trong kỳ',
  c2_per_c1: 'Tỷ lệ nhấp trên tiếp cận = C2 / C1',
  c3_per_c2: 'Tỷ lệ ra C3 trên lượt click = C3 / C2',
  c3_per_c2b: 'Tỷ lệ ra C3 trên tin nhắn = C3 / C2B',
  l4_per_c3: 'Tỷ lệ đặt lịch test theo cohort ngày tạo C3 = L4 / C3',
  l8_per_c3: 'Tỷ lệ đóng đủ học phí theo cohort ngày tạo C3 = L8 / C3',
  cohort_revenue: 'DT theo cts: Tổng học phí thu được từ lứa contact C3 sinh trong kỳ',
  cohort_pl_pct: 'PL theo ngày tạo C3 = Chi phí / DT theo cts',
  arpu_full: 'ARPU theo ngày tạo C3 = Học phí khách đóng đủ / Số L8 (cohort C3)',
  l4_event: 'Số khách đạt mốc L4 có ngày lên level phát sinh trong kỳ (gồm cả C3 kỳ trước)',
  l6_event: 'Số khách đạt mốc L6 có ngày lên level xác thực trong kỳ (trống nếu nguồn chỉ lưu snapshot)',
  l8_event: 'Số khách đóng đủ học phí (L8) có giao dịch phát sinh trong kỳ',
  l4_event_per_c3: 'Tỷ lệ L4 phát sinh trong kỳ / C3 tạo trong kỳ',
  l8_event_per_c3: 'Tỷ lệ L8 phát sinh trong kỳ / C3 tạo trong kỳ',
  l8_event_per_l4_event: 'Tỷ lệ chốt từ test trong kỳ = L8 (ngày lên level) / L4 (ngày lên level)',
  collected_revenue: 'DT lũy kế: Tổng học phí thực thu theo ngày giao dịch trong kỳ',
  pl_pct: 'PL lũy kế = Chi phí / Doanh thu thực thu gán kênh Marketing Ads (Ngưỡng KPI: <28% Đạt · 28–30% Theo dõi · >30% Vượt ngưỡng)',
  arpu_event: 'ARPU lũy kế = DT lũy kế / L8 phát sinh trong kỳ',
};

const sameMetricList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

const MARKETING_PRIMARY_VIEWS: { id: 'marketer' | 'page' | 'platform'; label: string }[] = [
  { id: 'marketer', label: 'Theo Marketer' },
  { id: 'page', label: 'Theo Page' },
  { id: 'platform', label: 'Theo Kênh' },
];
const MARKETING_BREAKDOWN_ALLOWED: Dimension[] = ['page', 'platform', 'product', 'market'];
const SALE_BREAKDOWN_ALLOWED: Dimension[] = ['source', 'product', 'marketer', 'market'];
const SALE_DEFAULT_METRICS: string[] = [...LEVELS, ...SALE_RATIOS, 'collected_revenue', 'arpu_paid'];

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

export function useBusinessReport(payload: object | null, revision = 0, debounceMs = 90) {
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
    }, debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, revision, debounceMs]);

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
        <i className="is-good">●</i> Đạt KPI
        <i className="is-warn">●</i> Theo dõi
        <i className="is-bad">●</i> Vượt ngưỡng
        <span style={{ color: '#64748b', marginLeft: 4 }}>· Chưa đủ dữ liệu</span>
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

export type AdsHierarchyTab = 'account' | 'campaign' | 'adset' | 'ad';

const ADS_HIERARCHY_TABS: { id: AdsHierarchyTab; label: string; childTab?: AdsHierarchyTab; childLabel?: string }[] = [
  { id: 'account', label: 'Tài khoản', childTab: 'campaign', childLabel: 'Chiến dịch' },
  { id: 'campaign', label: 'Chiến dịch', childTab: 'adset', childLabel: 'Nhóm QC' },
  { id: 'adset', label: 'Nhóm quảng cáo', childTab: 'ad', childLabel: 'Quảng cáo' },
  { id: 'ad', label: 'Quảng cáo' },
];

type AdsDrillPath = {
  account?: { key: string; label: string };
  campaign?: { key: string; label: string };
  adset?: { key: string; label: string };
};

export function MarketingAdsTablesSection({
  context,
  selection,
  metrics,
  columnGroups,
  initialLevel = 'campaign',
  enabled = true,
  onClearSelection,
}: {
  context: BusinessContext;
  selection: Selection[];
  metrics: string[];
  columnGroups?: TableColumnGroup[];
  initialLevel?: AdsHierarchyTab;
  enabled?: boolean;
  onClearSelection?: () => void;
}) {
  const [adsLevel, setAdsLevel] = useState<AdsHierarchyTab>(initialLevel);
  const [adsSort, setAdsSort] = useState<{ field: string; direction: 'asc' | 'desc' }>({ field: 'spend', direction: 'desc' });
  const [adsSearch, setAdsSearch] = useState('');
  const [hideUnmapped, setHideUnmapped] = useState(false);
  const [drill, setDrill] = useState<AdsDrillPath>({});
  const [adsPage, setAdsPage] = useState(1);
  const [adsPageSize, setAdsPageSize] = useState<number>(25);

  useEffect(() => {
    setAdsLevel(initialLevel);
  }, [initialLevel]);

  // Reset pagination when scope, tab, search, pageSize, or drill changes
  useEffect(() => {
    setAdsPage(1);
  }, [adsLevel, adsSearch, hideUnmapped, adsPageSize, JSON.stringify(selection), JSON.stringify(drill), context.dateRange.from, context.dateRange.to, JSON.stringify(context.filters)]);

  // Build combined filters & exact multi-column tuple conditions from upper-table selection + drill-down breadcrumbs
  const adsRequestPayload = useMemo(() => {
    if (!enabled) return null;
    const mergedFilters: FilterValues = { ...context.filters };
    if (drill.account) mergedFilters.account = [drill.account.key];
    if (drill.campaign) mergedFilters.campaign = [drill.campaign.key];
    if (drill.adset) mergedFilters.adset = [drill.adset.key];

    const tupleBranches = selection
      .map((sel) => {
        const leaves = Object.entries(sel)
          .filter(([, v]) => typeof v === 'string' && v.length > 0)
          .map(([field, value]) => ({ field: field as Dimension, operator: 'eq', value: String(value) }));
        if (!leaves.length) return null;
        return leaves.length === 1 ? leaves[0]! : { logic: 'AND' as const, conditions: leaves };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const selectionCond =
      tupleBranches.length === 0
        ? undefined
        : tupleBranches.length === 1 && 'conditions' in tupleBranches[0]!
          ? tupleBranches[0]!
          : { logic: 'OR' as const, conditions: tupleBranches };

    const combinedConditions =
      context.conditions && selectionCond
        ? { logic: 'AND' as const, conditions: [context.conditions, selectionCond] }
        : context.conditions ?? selectionCond;

    const effectiveSortField = metrics.includes(adsSort.field) || adsSort.field === adsLevel ? adsSort.field : 'spend';

    return {
      mode: 'bi',
      view: 'performance',
      dateRange: context.dateRange,
      scope: 'marketing' as Scope,
      groupBy: [adsLevel] as Dimension[],
      filters: mergedFilters,
      ...(combinedConditions ? { conditions: combinedConditions } : {}),
      ...(context.kpiFilter ? { kpiFilter: context.kpiFilter } : {}),
      columns: [adsLevel, ...metrics],
      sort: { field: effectiveSortField, direction: adsSort.direction },
      pagination: { page: 1, pageSize: 1000 },
    };
  }, [enabled, context, selection, drill, adsLevel, metrics, adsSort]);

  // Debounce 120ms so primary upper report (90ms) runs first & warms V8.1 server snapshot cache
  const adsReport = useBusinessReport(adsRequestPayload, 0, 120);

  const scopeLabel = selection
    .map((row) => Object.keys(row).map((field) => dimensionLabel(field as Dimension, row)).join(' / '))
    .join(' · ');

  const activeTabMeta = ADS_HIERARCHY_TABS.find((t) => t.id === adsLevel) ?? ADS_HIERARCHY_TABS[1]!;

  const filteredBlock = useMemo(() => {
    if (!adsReport.data) return undefined;
    const q = adsSearch.trim().toLocaleLowerCase('vi');
    let rows = adsReport.data.rows;
    if (hideUnmapped) {
      rows = rows.filter((r) => r[adsLevel] !== 'unknown' && r[adsLevel] !== 'unmapped' && r[adsLevel] != null);
    }
    if (q) {
      rows = rows.filter((r) => {
        const label = dimensionLabel(adsLevel, r);
        const meta = r.entityMeta;
        const haystack = [
          label,
          String(r[adsLevel] ?? ''),
          meta?.accountLabel ?? '',
          meta?.campaignLabel ?? '',
          meta?.adsetLabel ?? '',
          meta?.adEntityId ?? '',
          meta?.marketer ?? '',
          meta?.page ?? '',
        ]
          .join(' ')
          .toLocaleLowerCase('vi');
        return haystack.includes(q);
      });
    }
    const totalRows = rows.length;
    const effectiveSize = adsPageSize <= 0 ? Math.max(1, totalRows) : adsPageSize;
    const totalPages = Math.max(1, Math.ceil(totalRows / effectiveSize));
    const safePage = Math.min(adsPage, totalPages);
    const startIdx = (safePage - 1) * effectiveSize;
    const pagedRows = rows.slice(startIdx, startIdx + effectiveSize);
    return {
      summary: adsReport.data.summary,
      rows: pagedRows,
      totalMatched: totalRows,
      startNum: totalRows === 0 ? 0 : startIdx + 1,
      endNum: startIdx + pagedRows.length,
      totalPages,
      safePage,
    };
  }, [adsReport.data, adsSearch, hideUnmapped, adsLevel, adsPage, adsPageSize]);

  const drillIntoRow = (row: ReportRow) => {
    const rawKey = String(row[adsLevel] ?? '');
    if (!rawKey || rawKey === 'unknown' || !activeTabMeta.childTab) return;
    const lbl = dimensionLabel(adsLevel, row);
    if (adsLevel === 'account') {
      setDrill({ account: { key: rawKey, label: lbl } });
      setAdsLevel('campaign');
    } else if (adsLevel === 'campaign') {
      setDrill((prev) => ({ ...prev, campaign: { key: rawKey, label: lbl } }));
      setAdsLevel('adset');
    } else if (adsLevel === 'adset') {
      setDrill((prev) => ({ ...prev, adset: { key: rawKey, label: lbl } }));
      setAdsLevel('ad');
    }
  };

  return (
    <section
      className={adsReport.loading ? 'business-panel mkt-ads-section is-fetching' : 'business-panel mkt-ads-section'}
      id="marketing-ads-tables-section"
      aria-label="Bảng hiệu suất Quảng cáo"
    >
      {/* Compact Single-Row Balanced Header Bar */}
      <div className="mkt-ads-toolbar">
        <div className="mkt-ads-toolbar-left">
          <h2 className="mkt-ads-heading">Hiệu suất Quảng cáo</h2>
          <div className="business-segmented" role="tablist" aria-label="Cấp bảng quảng cáo">
            {ADS_HIERARCHY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={adsLevel === tab.id}
                className={adsLevel === tab.id ? 'is-active' : undefined}
                onClick={() => setAdsLevel(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {adsReport.loading ? (
            <span className="business-meta-pill">Đang tải…</span>
          ) : filteredBlock ? (
            <span className="mkt-ads-count-badge" title={`${filteredBlock.totalMatched} ${activeTabMeta.label.toLocaleLowerCase('vi')}`}>
              {filteredBlock.totalMatched.toLocaleString('vi-VN')}
            </span>
          ) : null}
        </div>

        <div className="mkt-ads-toolbar-right">
          <input
            type="search"
            className="mkt-ads-search-input"
            aria-label="Tìm nhanh đối tượng quảng cáo"
            placeholder={`Tìm ${activeTabMeta.label.toLocaleLowerCase('vi')}, mã tracking...`}
            value={adsSearch}
            onChange={(e) => setAdsSearch(e.target.value)}
          />
          <label className="mkt-ads-toggle-label">
            <input type="checkbox" checked={hideUnmapped} onChange={(e) => setHideUnmapped(e.target.checked)} />
            <span>Ẩn chưa gắn Ads</span>
          </label>
        </div>
      </div>

      {/* Active Contextual Chips (only shown when upper rows checked or drilled down) */}
      {(scopeLabel || drill.account || drill.campaign || drill.adset) && (
        <div className="mkt-ads-active-chips">
          {scopeLabel && (
            <span className="business-scope-pill is-filtered">
              Lọc theo bảng trên ({selection.length}): {scopeLabel}
              {onClearSelection && (
                <button
                  type="button"
                  className="mkt-scope-clear"
                  aria-label="Bỏ lọc dòng chọn"
                  onClick={onClearSelection}
                >
                  ×
                </button>
              )}
            </span>
          )}
          {drill.account && (
            <button
              type="button"
              className="business-chip is-active"
              onClick={() => setDrill({})}
              title="Bỏ lọc tài khoản khoan sâu"
            >
              TK: {drill.account.label} ×
            </button>
          )}
          {drill.campaign && (
            <button
              type="button"
              className="business-chip is-active"
              onClick={() => setDrill((prev) => ({ account: prev.account }))}
              title="Bỏ lọc chiến dịch khoan sâu"
            >
              CD: {drill.campaign.label} ×
            </button>
          )}
          {drill.adset && (
            <button
              type="button"
              className="business-chip is-active"
              onClick={() => setDrill((prev) => ({ account: prev.account, campaign: prev.campaign }))}
              title="Bỏ lọc nhóm quảng cáo khoan sâu"
            >
              Nhóm: {drill.adset.label} ×
            </button>
          )}
        </div>
      )}

      {adsReport.error && <p role="alert">{adsReport.error}</p>}

      <BusinessTable
        block={filteredBlock ? { summary: filteredBlock.summary, rows: filteredBlock.rows } : adsReport.data}
        groupBy={[adsLevel]}
        metrics={metrics}
        sort={adsSort}
        sortBy={(field) => {
          setAdsPage(1);
          setAdsSort({ field, direction: field === adsSort.field && adsSort.direction === 'desc' ? 'asc' : 'desc' });
        }}
        columnGroups={columnGroups}
        columnLabels={MKT_SHORT_LABELS}
        columnTooltips={MKT_COL_TOOLTIPS}
        emptyMessage={`Không có ${activeTabMeta.label.toLocaleLowerCase('vi')} nào phát sinh dữ liệu trong phạm vi bộ lọc.`}
        renderDimensionCell={(field, row) => {
          const rawVal = String(row[field] ?? 'unknown');
          const label = dimensionLabel(field, row);
          const isUnmapped = rawVal === 'unknown' || rawVal === 'unmapped';
          const meta = row.entityMeta;
          const prov = meta?.provider ?? (rawVal.includes('|') ? rawVal.split('|')[0] : undefined);
          const subParts: string[] = [];
          if (field !== 'account' && meta?.accountLabel) subParts.push(meta.accountLabel);
          if (field === 'ad' && meta?.campaignLabel && meta.campaignLabel !== label) subParts.push(meta.campaignLabel);
          if (field === 'ad' && meta?.adEntityId) subParts.push(`ID ${meta.adEntityId}`);
          if (meta?.marketer) subParts.push(meta.marketer);
          if (meta?.page) subParts.push(meta.page);

          return (
            <div className="mkt-ads-entity-cell">
              <div className="mkt-ads-entity-main">
                {prov === 'meta' && <span className="mkt-plat-pill is-meta">Meta</span>}
                {prov === 'tiktok' && <span className="mkt-plat-pill is-tiktok">TikTok</span>}
                <span className="mkt-ads-entity-name">{isUnmapped ? 'Contact / DT chưa gắn ID Ads' : label}</span>
                {!isUnmapped && activeTabMeta.childTab && (
                  <button
                    type="button"
                    className="mkt-ads-drill-btn"
                    onClick={() => drillIntoRow(row)}
                    title={`Khoan sâu xem ${activeTabMeta.childLabel} thuộc ${label}`}
                  >
                    {activeTabMeta.childLabel} →
                  </button>
                )}
              </div>
              {subParts.length > 0 && (
                <div className="mkt-ads-entity-sub">{subParts.join(' · ')}</div>
              )}
            </div>
          );
        }}
      />

      {filteredBlock && filteredBlock.totalMatched > 0 && (
        <div className="mkt-ads-footer-bar">
          <div className="mkt-ads-footer-left">
            <span>
              Hiển thị <strong>{filteredBlock.startNum}–{filteredBlock.endNum}</strong> / {filteredBlock.totalMatched.toLocaleString('vi-VN')} {activeTabMeta.label.toLocaleLowerCase('vi')}
            </span>
            <label className="mkt-ads-pagesize-wrap">
              <span>Số dòng:</span>
              <select
                aria-label="Số dòng hiển thị bảng quảng cáo"
                className="mkt-ads-pagesize-select"
                value={adsPageSize}
                onChange={(e) => setAdsPageSize(Number(e.target.value))}
              >
                <option value={5}>5</option>
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
          </div>
          {filteredBlock.totalPages > 1 && (
            <div className="business-inline" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={filteredBlock.safePage <= 1}
                onClick={() => setAdsPage(Math.max(1, filteredBlock.safePage - 1))}
              >
                Trang trước
              </button>
              <span className="mkt-ads-page-indicator">
                {filteredBlock.safePage} / {filteredBlock.totalPages}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={filteredBlock.safePage >= filteredBlock.totalPages}
                onClick={() => setAdsPage(Math.min(filteredBlock.totalPages, filteredBlock.safePage + 1))}
              >
                Trang sau
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function EmbeddedAds({
  context,
  selection,
  onClear,
  onCollapse,
}: {
  context: BusinessContext;
  selection: Selection[];
  compareRange?: BusinessContext['dateRange'] | null;
  onClear?: () => void;
  onCollapse?: () => void;
}) {
  return (
    <div className="business-detail">
      {onCollapse && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onCollapse}>
            Thu gọn bảng Ads ×
          </button>
        </div>
      )}
      <MarketingAdsTablesSection
        context={context}
        selection={selection}
        metrics={MKT_COHORT_ONLY_METRICS}
        columnGroups={buildMarketingColumnGroups(MKT_COHORT_ONLY_METRICS)}
        initialLevel="ad"
        onClearSelection={onClear}
      />
    </div>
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
  const [timeAxis, setTimeAxis] = useState<'payment_date' | 'cohort'>('payment_date');
  const [attrScope, setAttrScope] = useState<'all_collected' | 'attributed_verified' | 'unmapped'>('all_collected');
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
          <h2>Doanh thu &amp; Đối soát phân bổ (2 trục độc lập)</h2>
          <p className="business-section-hint">
            Chọn độc lập Góc nhìn thời gian (Ngày thanh toán vs Ngày tạo C3) và Phạm vi doanh thu (Tất cả / Đã gán Ads xác thực / Chưa liên kết) — không cộng gộp dòng tiền theo ngày thu với doanh thu cohort.
          </p>
        </div>
        <div className="business-inline" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div className="business-segmented" role="tablist" aria-label="Trục 1: Góc nhìn thời gian doanh thu">
            <button type="button" role="tab" aria-selected={timeAxis === 'payment_date'} className={timeAxis === 'payment_date' ? 'is-active' : undefined} onClick={() => setTimeAxis('payment_date')}>
              Ngày thanh toán (Dòng tiền)
            </button>
            <button type="button" role="tab" aria-selected={timeAxis === 'cohort'} className={timeAxis === 'cohort' ? 'is-active' : undefined} onClick={() => setTimeAxis('cohort')}>
              Ngày tạo C3 (Cohort)
            </button>
          </div>
          <div className="business-segmented" role="tablist" aria-label="Trục 2: Phạm vi phân bổ doanh thu">
            <button type="button" role="tab" aria-selected={attrScope === 'all_collected'} className={attrScope === 'all_collected' ? 'is-active' : undefined} onClick={() => setAttrScope('all_collected')}>
              Tất cả thực thu
            </button>
            <button type="button" role="tab" aria-selected={attrScope === 'attributed_verified'} className={attrScope === 'attributed_verified' ? 'is-active' : undefined} onClick={() => setAttrScope('attributed_verified')}>
              Đã gán Ads xác thực
            </button>
            <button type="button" role="tab" aria-selected={attrScope === 'unmapped'} className={attrScope === 'unmapped' ? 'is-active' : undefined} onClick={() => setAttrScope('unmapped')}>
              Chưa liên kết Ads
            </button>
          </div>
        </div>
      </div>

      <div className="business-summary">
        <div className="business-summary-group is-primary">
          <h3>
            Phương trình đối soát ({timeAxis === 'payment_date' ? 'Theo ngày thanh toán' : 'Theo ngày tạo C3'})
            {recon?.balanced && <span className="business-meta-pill" style={{ marginLeft: 8, color: '#15803d', background: '#ecfdf3' }}>✓ Đối soát cân bằng (Δ = 0 đ)</span>}
          </h3>
          <dl>
            <div>
              <dt>1. Thực thu theo ngày thanh toán ({typeof data?.paymentTransactions === 'number' ? `${data.paymentTransactions} GD` : '—'})</dt>
              <dd>{formatMetricValue('spend', paymentDateTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>2. Doanh thu theo ngày tạo C3 (Cohort)</dt>
              <dd>{formatMetricValue('spend', cohortTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>Đã gán Ads xác thực</dt>
              <dd>{formatMetricValue('spend', mappedAdsTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>Chưa liên kết Ads (giữ riêng)</dt>
              <dd>{formatMetricValue('spend', unmappedPaymentTotal, 'VND', 'vi')}</dd>
            </div>
          </dl>
        </div>
      </div>

      {timeAxis === 'payment_date' && attrScope !== 'attributed_verified' && byPaymentDate.length > 0 && (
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

      {timeAxis === 'payment_date' && attrScope === 'all_collected' && (byMarketer.length > 0 || bySale.length > 0) && (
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

      {timeAxis === 'cohort' && attrScope !== 'attributed_verified' && byContactCohort.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h3 className="business-sub-title">Doanh thu theo Ngày tạo C3 (Cohort) · Sản phẩm</h3>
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

      {attrScope === 'unmapped' && (
        <div style={{ marginTop: 14, padding: '12px 14px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, color: '#92400e', fontSize: '0.84rem' }}>
          <strong>Doanh thu chưa liên kết Ads ({formatMetricValue('spend', unmappedPaymentTotal, 'VND', 'vi')}):</strong> Phần học phí này chưa gắn mã tracking Ads xác thực nên được giữ tách biệt hoàn toàn, không tự gán ép vào chiến dịch.
        </div>
      )}

      {(attrScope === 'all_collected' || attrScope === 'attributed_verified') && byMappedAds.length > 0 && (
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
  const [mktSubTab, setMktSubTab] = useState<'performance' | 'cohort'>(
    initialTab === 'cohort' || mode === 'cohort' ? 'cohort' : 'performance',
  );
  const isMarketingHub = mode === 'marketing' || mode === 'cohort';
  const isSaleHub = mode === 'sale';
  const hasEmbeddedCohort = isMarketingHub || isSaleHub;
  const effectiveMode: ReportWorkspaceMode =
    initialTab === 'revenue' || mode === 'revenue'
      ? 'revenue'
      : mktSubTab === 'cohort' && hasEmbeddedCohort
        ? 'cohort'
        : isSaleHub
          ? 'sale'
          : 'marketing';
  const isSale = isSaleHub;
  const isTabular = effectiveMode === 'marketing' || effectiveMode === 'sale';
  const { state: global, updateState: updateGlobal, askCopilot } = useGlobalAnalysis();

  const [initialized, setInitialized] = useState(false);
  const [context, setContext] = useState<BusinessReportConfig['context']>({
    dateRange: { from: initialFrom, to: initialTo },
    scope: isSale ? 'sale_marketing' : 'marketing',
    filters: {},
    groupBy: isSale ? ['sale'] : ['marketer'],
  });
  // Owner Decision 2 (V9.0): Default Marketing analysis to Ngày tạo C3 (MKT_COHORT_ONLY_METRICS);
  // keep Song song hai chiều (Excel 2-tier grouped header) & Ngày đạt Level as 1-click modes while preserving custom added/removed columns.
  const [mktTimeMode, setMktTimeMode] = useState<MarketingTimeMode>('cohort');
  const [mktBands, setMktBands] = useState<MarketingBandState>(() => createDefaultMarketingBands());
  const [initialAdsTab, setInitialAdsTab] = useState<AdsHierarchyTab>('campaign');
  const [metrics, setMetrics] = useState(
    isSale ? SALE_DEFAULT_METRICS : MKT_COHORT_ONLY_METRICS,
  );
  const [trend, setTrend] = useState(DEFAULT_TREND);
  const [sort, setSort] = useState(isSale ? saleDefaultSort : defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [restoreError, setRestoreError] = useState('');
  const [selection, setSelection] = useState<Selection[]>([]);
  const [unsupportedNotice, setUnsupportedNotice] = useState<{ field: string; label: string; reason: string }[]>([]);
  const [saved, setSaved] = useState<V5SavedReport[]>([]);
  const [saveName, setSaveName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const adsSectionRef = useRef<HTMLDivElement>(null);

  const handleMarketingMetricsChange = (nextRaw: string[]) => {
    const modeDefault = composeMarketingMetrics(mktTimeMode, createDefaultMarketingBands());
    if (sameMetricList(nextRaw, modeDefault)) {
      const resetBands = createDefaultMarketingBands();
      setMktBands(resetBands);
      setMetrics(composeMarketingMetrics(mktTimeMode, resetBands));
      return;
    }

    const added = nextRaw.filter((k) => !metrics.includes(k));
    const removed = new Set(metrics.filter((k) => !nextRaw.includes(k)));

    if (added.length === 0 && removed.size === 0 && nextRaw.length === metrics.length) {
      // Pure column reorder via ↑ / ↓ buttons: respect exact user order & update relative band order
      setMetrics(nextRaw);
      setMktBands((prev) => ({
        base: nextRaw.filter((k) => getMarketingMetricBand(k) === 'base'),
        cohort:
          mktTimeMode === 'cohort' || mktTimeMode === 'dual'
            ? nextRaw.filter((k) => getMarketingMetricBand(k) === 'cohort')
            : prev.cohort,
        event:
          mktTimeMode === 'event' || mktTimeMode === 'dual'
            ? nextRaw.filter((k) => getMarketingMetricBand(k) === 'event')
            : prev.event,
        pinnedCross: prev.pinnedCross,
      }));
      return;
    }

    const nextBands: MarketingBandState = {
      base: mktBands.base.filter((k) => !removed.has(k)),
      cohort: mktBands.cohort.filter((k) => !removed.has(k)),
      event: mktBands.event.filter((k) => !removed.has(k)),
      pinnedCross: mktBands.pinnedCross.filter((k) => !removed.has(k)),
    };

    for (const key of added) {
      const band = getMarketingMetricBand(key);
      if (!nextBands[band].includes(key)) nextBands[band].push(key);
      if ((mktTimeMode === 'cohort' && band === 'event') || (mktTimeMode === 'event' && band === 'cohort')) {
        if (!nextBands.pinnedCross.includes(key)) nextBands.pinnedCross.push(key);
      }
    }

    setMktBands(nextBands);
    const composed = composeMarketingMetrics(mktTimeMode, nextBands);
    // Guarantee non-empty metrics list
    setMetrics(composed.length > 0 ? composed : nextRaw);
  };

  const switchMarketingTimeMode = (nextMode: MarketingTimeMode) => {
    setMktTimeMode(nextMode);
    setMetrics(composeMarketingMetrics(nextMode, mktBands));
  };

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
    if (config.context.scope === 'marketing') {
      const hasCohort = config.metrics.some((k) => getMarketingMetricBand(k) === 'cohort');
      const hasEvent = config.metrics.some((k) => getMarketingMetricBand(k) === 'event');
      const inferredMode: MarketingTimeMode = hasCohort && hasEvent ? 'dual' : hasEvent ? 'event' : 'cohort';
      setMktTimeMode(inferredMode);
      setMktBands((prev) => ({
        base: config.metrics.some((k) => getMarketingMetricBand(k) === 'base')
          ? config.metrics.filter((k) => getMarketingMetricBand(k) === 'base')
          : prev.base,
        cohort: hasCohort ? config.metrics.filter((k) => getMarketingMetricBand(k) === 'cohort') : prev.cohort,
        event: hasEvent ? config.metrics.filter((k) => getMarketingMetricBand(k) === 'event') : prev.event,
        pinnedCross: [],
      }));
    }
    setTrend(config.trend);
    setSort(config.sort);
    setSelection([]);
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
      if (parsed.adsLevel) {
        setInitialAdsTab(parsed.adsLevel);
      }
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
  const primaryDim: Dimension = isSale
    ? 'sale'
    : (context.groupBy[0] === 'page' || context.groupBy[0] === 'platform' ? context.groupBy[0] : 'marketer');
  const breakdownExtras = context.groupBy.filter((d) => d !== primaryDim);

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

  const mktColumnGroups: TableColumnGroup[] | undefined =
    effectiveMode === 'marketing' ? buildMarketingColumnGroups(metrics) : undefined;

  const meta = headerMeta[effectiveMode];

  return (
    <div className="business-workspace">
      {/* Clean Page Header */}
      <div className="business-section-head">
        <div>
          <h1>{isMarketingHub ? 'Hiệu quả Marketing' : isSaleHub ? 'Hiệu quả Sale & Chất lượng Contact' : meta.title}</h1>
          <p className="business-section-hint">
            {isMarketingHub
              ? 'Mặc định theo Ngày tạo C3 (chất lượng Marketing) · Hỗ trợ Ngày đạt Level, Song song hai chiều (bảng 2 tầng kiểu Excel) và Chuyển đổi theo thời gian D1–D30'
              : isSaleHub
                ? 'Theo dõi L1–L8 theo từng nhân sự Sale & nguồn contact (không phân bổ chi tiêu Ads) · Tích hợp Chuyển đổi theo thời gian D1–D30'
                : meta.subtitle}
          </p>
        </div>
        <div className="business-inline" style={{ flexWrap: 'wrap' }}>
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
          {isTabular && (
            <>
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
            </>
          )}
        </div>
      </div>

      {/* Shared Embedded Cohort Sub-Tabs in BOTH Marketing and Sale (V9.0 J04) */}
      {hasEmbeddedCohort && (
        <div className="v5-tabs" role="tablist" aria-label={isSaleHub ? 'Phân mục Hiệu quả Sale' : 'Phân mục Hiệu quả Marketing'}>
          <button
            type="button"
            role="tab"
            aria-selected={mktSubTab === 'performance'}
            className={`v5-tab ${mktSubTab === 'performance' ? 'is-active' : ''}`}
            onClick={() => setMktSubTab('performance')}
          >
            {isSaleHub ? 'Hiệu quả Sale' : 'Hiệu quả Marketing'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mktSubTab === 'cohort'}
            className={`v5-tab ${mktSubTab === 'cohort' ? 'is-active' : ''}`}
            onClick={() => setMktSubTab('cohort')}
          >
            Chuyển đổi theo thời gian (D1–D30)
          </button>
        </div>
      )}

      {/* ONE Single Page-Level Data Filter Bar (Applies 100% to Every Section Below) */}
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
        showKpiQuickFilter={false}
        unsupportedFilters={!isTabular ? unsupportedNotice : undefined}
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
              {report.loading && <span className="business-meta-pill">Đang cập nhật…</span>}
            </div>
            <BusinessCoverage report={report.data} />
            <BusinessSummary summary={report.data?.summary} metrics={effectiveMode === 'marketing' ? MKT_SUMMARY_METRICS : metrics} />
          </section>

          {/* Subject-Anchored Analytical Table: Marketing (3 core views + 2-dimension time mode + Marketing breakdown) / Sale (locked Nhân sự Sale + Sale breakdown) */}
          <section className={report.loading ? 'business-panel is-fetching' : 'business-panel'}>
            <div className="mkt-upper-toolbar">
              <div className="business-inline" style={{ flexWrap: 'wrap', gap: 10 }}>
                {isSale ? (
                  <span className="business-subject-anchor">
                    Chủ thể chính: <strong>Nhân sự Sale</strong>
                  </span>
                ) : (
                  <div className="business-segmented" role="tablist" aria-label="Góc nhìn chính Marketing">
                    {MARKETING_PRIMARY_VIEWS.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        role="tab"
                        aria-selected={primaryDim === v.id}
                        className={primaryDim === v.id ? 'is-active' : undefined}
                        onClick={() => {
                          const nextExtras = breakdownExtras.filter((d) => d !== v.id);
                          updateContext({ groupBy: [v.id, ...nextExtras] });
                          setSort(defaultSort);
                        }}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                )}
                {effectiveMode === 'marketing' && (
                  <div className="business-segmented" role="group" aria-label="Chiều thời gian báo cáo Marketing">
                    {([
                      ['cohort', 'Ngày tạo C3'],
                      ['event', 'Ngày đạt Level'],
                      ['dual', 'Song song hai chiều'],
                    ] as const).map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        className={mktTimeMode === id ? 'is-active' : undefined}
                        aria-pressed={mktTimeMode === id}
                        onClick={() => switchMarketingTimeMode(id)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
                <BreakdownPicker
                  primary={primaryDim}
                  extras={breakdownExtras}
                  allowed={isSale ? SALE_BREAKDOWN_ALLOWED : MARKETING_BREAKDOWN_ALLOWED}
                  onChange={(nextExtras) => updateContext({ groupBy: [primaryDim, ...nextExtras] })}
                />
              </div>
              <div className="mkt-upper-toolbar-row2">
                {effectiveMode === 'marketing' ? (
                  <div className="table-kpi-filter-wrap">
                    <span className="table-kpi-filter-label">Lọc dòng:</span>
                    <KpiRowQuickFilter value={context.kpiFilter ?? null} onChange={(kpiFilter) => updateContext({ kpiFilter })} />
                  </div>
                ) : (
                  <span />
                )}
                <BusinessMetricPicker
                  label="Cột hiển thị"
                  value={metrics}
                  change={effectiveMode === 'marketing' ? handleMarketingMetricsChange : setMetrics}
                  defaults={isSale ? SALE_DEFAULT_METRICS : composeMarketingMetrics(mktTimeMode, createDefaultMarketingBands())}
                />
              </div>
            </div>

            {/* V8.3 Section 14 Explicit Contextual Selection Bar (No auto-modal on checkbox!) */}
            <SelectionActionBar
              selection={selection}
              groupBy={context.groupBy}
              onClear={() => setSelection([])}
              onViewAds={
                effectiveMode === 'marketing'
                  ? () => {
                      adsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  : undefined
              }
              adsExpanded={false}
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
              columnGroups={mktColumnGroups}
              columnLabels={effectiveMode === 'marketing' ? MKT_SHORT_LABELS : undefined}
              columnTooltips={effectiveMode === 'marketing' ? MKT_COL_TOOLTIPS : undefined}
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

          {/* Integrated Advertising Tables Directly Inside Marketing (Tài khoản · Chiến dịch · Nhóm quảng cáo · Quảng cáo) with 100% Identical Default Excel Columns */}
          {effectiveMode === 'marketing' && initialized && valid && payload && (
            <div ref={adsSectionRef}>
              <MarketingAdsTablesSection
                context={payload}
                selection={selection}
                metrics={metrics}
                columnGroups={mktColumnGroups}
                initialLevel={initialAdsTab}
                onClearSelection={() => setSelection([])}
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

export function overviewSections(
  saleScope: Scope,
  marketerGroups: Dimension[],
  saleGroups: Dimension[],
  customSection?: ReportSectionRequest | null,
): ReportSectionRequest[] {
  return [
    { key: 'channels', scope: 'marketing', groupBy: ['platform'] },
    { key: 'marketers', scope: 'marketing', groupBy: marketerGroups },
    { key: 'sales', scope: saleScope, groupBy: saleGroups },
    ...(customSection ? [customSection] : []),
  ];
}
