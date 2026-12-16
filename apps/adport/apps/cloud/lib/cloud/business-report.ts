import { z } from 'zod';
import { formatMetricValue, METRIC_MAP } from './ads-metric-catalog';
import { adsMetricLabel } from '@/lib/i18n/ads';

export const DIMENSIONS = {
  platform: 'Kênh', account: 'Tài khoản', marketer: 'Nhân sự Marketing', sale: 'Nhân sự Sale',
  page: 'Page', product: 'Sản phẩm', market: 'Thị trường', source: 'Nguồn contact',
  campaign: 'Chiến dịch', adset: 'Nhóm quảng cáo', ad: 'Quảng cáo', tracking: 'Mã quảng cáo',
} as const;
export type Dimension = keyof typeof DIMENSIONS;
export type Scope = 'marketing' | 'sale_marketing' | 'sale_all';
export type Grain = 'day' | 'week' | 'month';
export type FilterValues = Partial<Record<Dimension, string[]>>;
export type Selection = Partial<Record<Dimension, string>>;
export type Condition = { field: string; operator: string; value?: string | number | string[] | number[] };
export type ConditionGroup = { logic: 'AND' | 'OR'; conditions: (Condition | ConditionGroup)[] };
export type KpiFilterMode = 'all' | 'any_bad' | 'warning_only' | 'all_good' | 'insufficient';
export type KpiFilterSpec =
  | { mode: Exclude<KpiFilterMode, 'all'> }
  | { mode: 'metric'; metric: 'pl_pct' | 'cost_per_c2b' | 'cost_per_c3'; status: 'GOOD' | 'WARNING' | 'BAD' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE' };
export type ReportSectionRequest = { key: string; scope: Scope; groupBy: Dimension[] };
export type BusinessContext = {
  dateRange: { from: string; to: string };
  scope: Scope;
  filters: FilterValues;
  groupBy: Dimension[];
  conditions?: ConditionGroup;
  metricConditions?: ConditionGroup;
  kpiFilter?: KpiFilterSpec | null;
};
export type MetricMeta = {
  plDenominator?: number | null;
  collectedRevenue?: number | null;
  plBasis?: string;
  intersections?: Record<string, { numerator: number; denominator: number | null }>;
};
export type EntityHierarchyMeta = {
  provider?: string;
  accountKey?: string;
  accountId?: string;
  accountLabel?: string;
  campaignKey?: string | null;
  campaignLabel?: string;
  adsetKey?: string | null;
  adsetLabel?: string;
  adKey?: string;
  adEntityId?: string;
  marketer?: string | null;
  page?: string | null;
};
export type ReportRow = Record<string, unknown> & {
  key?: string;
  date?: string;
  sourceDate?: string;
  dimensionLabels?: Record<string, string>;
  entityMeta?: EntityHierarchyMeta;
  metricMeta?: MetricMeta;
};
export type ReportBlock = { summary: ReportRow; rows: ReportRow[]; pagination?: { totalRows: number; totalPages: number } };
export type BusinessReport = ReportBlock & {
  sections?: Record<string, ReportBlock>;
  trend?: { rows: ReportRow[]; comparisonRows?: ReportRow[]; grain: Grain; groupBy: Dimension[] };
  comparison?: { dateRange: BusinessContext['dateRange']; summary: ReportRow };
  filterOptions?: Partial<Record<Dimension, (string | { value: string; label: string; count?: number })[]>>;
  filterLabels?: Partial<Record<Dimension, Record<string, string>>>;
  coverage?: Record<string, unknown>;
  snapshot?: string;
  asOfDate?: string;
  capabilities?: Record<string, unknown>;
  queryEngine?: string;
};

const EXTRA_LABELS: Record<string, string> = {
  spend: 'Chi phí', c1: 'C1 · Reach (cộng theo ngày)', reach: 'Reach', c2: 'C2 · Click',
  c2b: 'C2B · Tin nhắn', c3: 'C3 · Contact MKT', c3_per_day: 'C3/ngày',
  cost_per_c1_cpm: 'Giá C1 (CPM)', cost_per_c2: 'Giá C2', cost_per_c2b: 'Giá C2B', cost_per_c3: 'Giá C3',
  clicks: 'Tất cả lượt click', link_clicks: 'Lượt click liên kết',
  collected_revenue: 'DT lũy kế (ngày thanh toán)', attributed_revenue: 'Doanh thu gán kênh Ads', pl_pct: 'PL',
  arpu_paid: 'ARPU · Khách đã trả tiền', arpu_event: 'ARPU lũy kế (ngày lên level)',
  cohort_revenue: 'DT theo cts (ngày tạo C3)', cohort_pl_pct: 'PL (ngày tạo C3)',
  l4_event: 'L4 (ngày lên level)', l6_event: 'L6 (ngày lên level)', l8_event: 'L8 (ngày lên level)',
  l4_event_per_c3: 'L4/C3 (lên level)', l8_event_per_c3: 'L8/C3 (lên level)', l8_event_per_l4_event: 'L8/L4 (lên level)',
  unattributed_revenue: 'Học phí chưa liên kết với Ads',
  arpu_full: 'ARPU theo cts (khách đóng đủ)', arpu_c3: 'Doanh thu cohort / C3',
  c2_per_c1: 'C2/C1', c3_per_c2: 'C3/C2', c3_per_c2b: 'C3/C2B', l6_per_l4: 'L6/L4', l8_per_l6: 'L8/L6',
  l2_per_l1: 'L2/L1', l4_per_l1: 'L4/L1', l8_per_l1: 'L8/L1',
};

export const LEVELS = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'];
export const MARKETING_RATIOS = ['l8_per_c3', 'l8_per_l6', 'l6_per_l4', 'l4_per_c3', 'c3_per_c2b', 'c3_per_c2', 'c2_per_c1'];
export const SALE_RATIOS = ['l2_per_l1', 'l4_per_l1', 'l5_per_l4', 'l6_per_l4', 'l8_per_l6', 'l8_per_l1'];
export const METRIC_CATEGORIES = {
  'Tài chính': ['collected_revenue', 'cohort_revenue', 'attributed_revenue', 'spend', 'pl_pct', 'cohort_pl_pct', 'arpu_paid', 'arpu_full', 'arpu_event', 'arpu_c3', 'business_roas', 'unattributed_revenue'],
  'Phễu Marketing': ['c1', 'c2', 'c2b', 'c3', 'c3_per_day'],
  'Phễu Sale (theo ngày tạo C3)': LEVELS,
  'Phát sinh theo ngày lên level': ['l4_event', 'l6_event', 'l8_event', 'l4_event_per_c3', 'l8_event_per_c3', 'l8_event_per_l4_event'],
  'Hiệu quả chuyển đổi': [...new Set([...MARKETING_RATIOS, ...SALE_RATIOS, 'l2_per_c3', 'l8_per_l4'])],
  'Chi phí theo giai đoạn': ['cost_per_c1_cpm', 'cost_per_c2', 'cost_per_c2b', 'cost_per_c3', ...LEVELS.map((level) => `cost_per_${level}`)],
  'Dữ liệu nền tảng': ['impressions', 'clicks', 'link_clicks', 'ctr', 'cpc', 'cpm', 'conversions', 'conversion_value', 'roas'],
};
export const REPORT_METRICS = Object.values(METRIC_CATEGORIES).flat();
export const OVERVIEW_METRICS = [
  'collected_revenue', 'spend', 'pl_pct', 'arpu_paid',
  'l8', 'l6', 'l4', 'c3', 'c2b', 'c2', 'c1',
  ...MARKETING_RATIOS, 'cost_per_c2b', 'cost_per_c3',
];
export const PRESETS: { name: string; scope: Scope; groupBy: Dimension[]; metrics: string[] }[] = [
  { name: 'Tổng quan quản trị', scope: 'marketing', groupBy: [], metrics: OVERVIEW_METRICS },
  { name: 'Hiệu quả kênh', scope: 'marketing', groupBy: ['platform'], metrics: ['spend', 'c1', 'c2', 'c2b', 'c3', 'cost_per_c2b', 'cost_per_c3', 'l8', 'pl_pct'] },
  { name: 'Hiệu quả Marketing', scope: 'marketing', groupBy: ['marketer'], metrics: ['spend', 'c3', 'l4', 'l6', 'l8', 'collected_revenue', 'pl_pct'] },
  { name: 'Hiệu quả Sale', scope: 'sale_marketing', groupBy: ['sale'], metrics: [...LEVELS, ...SALE_RATIOS, 'collected_revenue', 'arpu_paid'] },
  { name: 'Hiệu quả Page', scope: 'marketing', groupBy: ['page'], metrics: ['spend', 'c2b', 'c3', 'l4', 'l8', 'pl_pct'] },
  { name: 'Hiệu quả sản phẩm', scope: 'marketing', groupBy: ['product'], metrics: ['spend', 'collected_revenue', 'pl_pct', 'arpu_paid'] },
  { name: 'Tracking Ads', scope: 'marketing', groupBy: ['ad'], metrics: REPORT_METRICS },
  { name: 'Chất lượng contact', scope: 'marketing', groupBy: ['marketer', 'page'], metrics: ['c3', 'l2_per_c3', 'l4_per_c3', 'l8_per_c3'] },
  { name: 'Xu hướng', scope: 'marketing', groupBy: [], metrics: ['spend', 'collected_revenue', 'c3'] },
];

export function businessMetricLabel(key: string, options?: { c1Basis?: 'account' | 'ad' | string | null }) {
  if (key === 'c1') {
    if (options?.c1Basis === 'account') return 'C1 · Reach (cấp TK)';
    if (options?.c1Basis === 'ad') return 'C1 · Reach (cộng Ads)';
  }
  if (EXTRA_LABELS[key]) return EXTRA_LABELS[key];
  if (key.startsWith('cost_per_l')) return `Giá ${key.slice(-2).toUpperCase()}`;
  if (key.includes('_per_') && /^[lc]\d/.test(key)) return key.replace('_per_', '/').toUpperCase();
  return adsMetricLabel(key, 'vi');
}

export function c1BasisTooltip(c1Basis?: 'account' | 'ad' | string | null): string | undefined {
  if (c1Basis === 'account') {
    return 'C1 (Reach) lấy ở cấp Tài khoản theo ngày — đã khử trùng người xem giữa các quảng cáo trong cùng 1 tài khoản.';
  }
  if (c1Basis === 'ad') {
    return 'C1 (Reach) cộng dồn từ cấp Quảng cáo theo ngày — 1 người xem nhiều quảng cáo được đếm ở từng quảng cáo nên tổng sẽ lớn hơn C1 cấp Tài khoản.';
  }
  return undefined;
}

export function businessMetricUnit(key: string) {
  if (key === 'c3_per_day') return 'Contact / ngày';
  if (key.startsWith('cost_per_') || ['cpc', 'cpm'].includes(key)) return 'VND / đơn vị';
  if (key === 'arpu_paid') return 'VND / khách đã trả tiền';
  if (key === 'arpu_full') return 'VND / khách đóng đủ';
  if (key === 'arpu_event') return 'VND / L8 trong kỳ';
  if (key === 'arpu_c3') return 'VND / C3';
  if (key === 'unattributed_revenue' || key === 'attributed_revenue' || key === 'cohort_revenue') return 'VND';
  if (key === 'pl_pct' || key === 'cohort_pl_pct' || key === 'ctr' || /^[lc]\d+\w*_per_/.test(key)) return '%';
  if (METRIC_MAP[key]?.format === 'currency') return 'VND';
  if (METRIC_MAP[key]?.format === 'roas') return 'Lần';
  return 'Số lượng';
}

export function businessMetricValue(key: string, value: unknown, currency = 'VND') {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (key === 'c3_per_day') {
    return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value);
  }
  if (businessMetricUnit(key) === '%') {
    return new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 2 }).format(value);
  }
  if (businessMetricUnit(key).startsWith('VND') && !METRIC_MAP[key]) return formatMetricValue('spend', value, currency, 'vi');
  return formatMetricValue(key, value, currency, 'vi');
}

export function dimensionLabel(field: Dimension, row: ReportRow) {
  const raw = row[field];
  if (field === 'platform' && raw === 'meta') return 'Meta Ads';
  if (field === 'platform' && raw === 'tiktok') return 'TikTok Ads';
  if (raw === 'unknown' || raw === 'unmapped' || raw == null) return 'Chưa ánh xạ';
  return row.dimensionLabels?.[field] ?? String(raw);
}

export function viDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('/') : value;
}

/** The persisted report is untrusted input (URL, database, or another client). */
const scopeSchema = z.enum(['marketing', 'sale_marketing', 'sale_all']);
const dimensionSchema = z.enum(Object.keys(DIMENSIONS) as Dimension[]);
const metricSchema = z.string().refine((key) => REPORT_METRICS.includes(key));
const isoDay = z.iso.date().refine((day) => !day.startsWith('0000'));
const dateRangeSchema = z.object({ from: isoDay, to: isoDay }).refine(({ from, to }) => from <= to);
const DAY_MS = 86_400_000;
const duration = ({ from, to }: BusinessContext['dateRange']) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

export function isBusinessDateRange(range: BusinessContext['dateRange']) {
  return dateRangeSchema.safeParse(range).success && duration(range) <= 366;
}

function orderedKeys<T extends z.ZodType<string>>(schema: T, limit: number) {
  return z.array(schema).max(limit).refine((values) => new Set(values).size === values.length);
}

const conditionValue = z.union([z.string(), z.number(), z.array(z.string()).max(100), z.array(z.number()).max(100)]);
const emptyOperators = ['is_empty', 'is_not_empty'];
const kpiStatuses = ['GOOD', 'WARNING', 'BAD', 'UNAVAILABLE', 'INSUFFICIENT_DATA', 'NOT_APPLICABLE'];
const rowCondition = z.strictObject({
  field: dimensionSchema,
  operator: z.enum(['eq', 'neq', 'in', 'not_in', 'contains', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty']),
  value: conditionValue.optional(),
}).refine(({ operator, value }) => {
  if (emptyOperators.includes(operator)) return value === undefined || value === '';
  if (operator === 'in' || operator === 'not_in') {
    const entries = typeof value === 'string' ? value.split(',') : value;
    return Array.isArray(entries) && entries.length > 0 && entries.length <= 100
      && entries.every((entry) => typeof entry === 'string' && entry.trim().length > 0 && entry.trim().length <= 240 && !entry.includes(','));
  }
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 240;
});
const metricCondition = z.strictObject({
  field: metricSchema,
  operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'status']),
  value: conditionValue,
}).refine(({ field, operator, value }) => {
  if (operator === 'status') return ['pl_pct', 'cost_per_c2b', 'cost_per_c3'].includes(field)
    && typeof value === 'string' && kpiStatuses.includes(value);
  // The editor persists text (percent input as displayed); numeric values are already in API units.
  const values = typeof value === 'string' ? value.split(',').map((part) => part.trim() ? Number(part) : NaN) :
    typeof value === 'number' ? [value] : value;
  if (!values.every((entry) => typeof entry === 'number' && Number.isFinite(entry))) return false;
  return operator === 'between' ? values.length === 2 && Number(values[0]) <= Number(values[1])
    : values.length === 1 && !Array.isArray(value);
});

function conditionGroup(leaf: z.ZodType<Condition>, depth = 0): z.ZodType<ConditionGroup> {
  const child = depth < 3 ? z.union([leaf, conditionGroup(leaf, depth + 1)]) : leaf;
  return z.strictObject({ logic: z.enum(['AND', 'OR']), conditions: z.array(child).min(1).max(20) });
}

const chartConfig = z.object({
  grain: z.enum(['day', 'week', 'month']),
  groupBy: orderedKeys(dimensionSchema, 3),
  metrics: orderedKeys(metricSchema, REPORT_METRICS.length),
  view: z.enum(['line', 'bar', 'combo']),
  normalized: z.boolean().optional(),
  // Series IDs come from the chart and may refer to a group outside the current date range.
  selected: z.array(z.string().min(1)).refine((values) => new Set(values).size === values.length).optional(),
}).refine(({ groupBy, selected }) => !selected || selected.every((id) => {
  try {
    const key: unknown = JSON.parse(id);
    return Array.isArray(key) && key.length === groupBy.length && key.every((part) => typeof part === 'string')
      && JSON.stringify(key) === id;
  } catch {
    return false;
  }
}));
const kpiFilterSchema = z.union([
  z.object({ mode: z.enum(['any_bad', 'warning_only', 'all_good', 'insufficient']) }),
  z.object({
    mode: z.literal('metric'),
    metric: z.enum(['pl_pct', 'cost_per_c2b', 'cost_per_c3']),
    status: z.enum(['GOOD', 'WARNING', 'BAD', 'INSUFFICIENT_DATA', 'UNAVAILABLE']),
  }),
]);
const reportConfigSchema = z.object({
  kind: z.literal('business_performance_v81'),
  context: z.object({
    dateRange: dateRangeSchema.refine((range) => duration(range) <= 366),
    scope: scopeSchema,
    groupBy: orderedKeys(dimensionSchema, 4),
    filters: z.partialRecord(dimensionSchema, z.array(z.string().max(240)).max(100)),
    conditions: conditionGroup(rowCondition).optional(),
    metricConditions: conditionGroup(metricCondition).optional(),
    kpiFilter: kpiFilterSchema.nullable().optional(),
    // Legacy BI perspective metadata does not override the fixed date bases of Performance.
    timePerspective: z.enum(['contact_date', 'payment_date', 'cohort_contact_date', 'ad_spend_date', 'test_date']).optional(),
    asOfDate: isoDay.optional(),
    compareRange: dateRangeSchema.nullable().optional(),
  }),
  // Grouped dimension order and metric order together define column order.
  metrics: orderedKeys(metricSchema, REPORT_METRICS.length),
  trend: chartConfig,
  sort: z.object({ field: z.string(), direction: z.enum(['asc', 'desc']) }),
  pagination: z.object({ page: z.int().min(1), pageSize: z.int().min(1).max(200) }).default({ page: 1, pageSize: 25 }),
}).superRefine(({ context, sort }, validation) => {
  const { dateRange, compareRange, asOfDate } = context;
  if (asOfDate && asOfDate < dateRange.to) validation.addIssue({ code: 'custom', path: ['context', 'asOfDate'] });
  if (compareRange && (compareRange.to >= dateRange.from || duration(compareRange) !== duration(dateRange))) {
    validation.addIssue({ code: 'custom', path: ['context', 'compareRange'] });
  }
  if (!REPORT_METRICS.includes(sort.field) && !context.groupBy.some((dimension) => dimension === sort.field)) {
    validation.addIssue({ code: 'custom', path: ['sort', 'field'] });
  }
});

export type BusinessReportConfig = z.output<typeof reportConfigSchema>;

export function parseBusinessReportConfig(input: unknown) {
  return reportConfigSchema.safeParse(input);
}

export type CanonicalReportRoute = 'overview' | 'marketing' | 'sale' | 'cohort' | 'revenue' | 'saved' | 'explorer';

const CANONICAL_PATHS: Record<CanonicalReportRoute, string> = {
  overview: '/dashboard/marcom',
  marketing: '/dashboard/marcom/reports/marketing',
  sale: '/dashboard/marcom/reports/sale',
  cohort: '/dashboard/marcom/reports/cohort',
  revenue: '/dashboard/marcom/reports/revenue',
  saved: '/dashboard/marcom/reports/saved',
  explorer: '/dashboard/marcom/explorer',
};

/** Builds a context-preserving URL across V8.3 canonical workspaces without leaking raw PII or dropping multi-value filters. */
export function buildReportHref(
  target: CanonicalReportRoute,
  params?: {
    from?: string;
    to?: string;
    scope?: Scope;
    groupBy?: Dimension[];
    filters?: FilterValues;
    kpiFilter?: KpiFilterSpec | null;
    level?: string;
    returnTo?: string;
  },
) {
  const base = CANONICAL_PATHS[target];
  if (!params) return base;
  const sp = new URLSearchParams();
  if (params.from) sp.set('from', params.from);
  if (params.to) sp.set('to', params.to);
  if (params.scope) sp.set('scope', params.scope);
  if (params.groupBy?.length) sp.set('groupBy', params.groupBy.join(','));
  if (params.level) sp.set('level', params.level);
  if (params.kpiFilter?.mode) {
    sp.set('kpi', params.kpiFilter.mode === 'metric'
      ? `${params.kpiFilter.metric}:${params.kpiFilter.status}`
      : params.kpiFilter.mode);
  }
  if (params.filters) {
    for (const [k, vals] of Object.entries(params.filters)) {
      if (vals?.length) sp.set(`f_${k}`, vals.join(','));
    }
  }
  if (params.returnTo && params.returnTo.startsWith('/dashboard/marcom')) {
    sp.set('fromRoute', params.returnTo);
  }
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

/** Parses URL query parameters back into validated filters, date range, groupBy, KPI quick filter, and target Ads tab level. */
export function parseReportUrlParams(sp: URLSearchParams): {
  dateRange?: { from: string; to: string };
  scope?: Scope;
  groupBy?: Dimension[];
  filters: FilterValues;
  kpiFilter?: KpiFilterSpec | null;
  adsLevel?: 'account' | 'campaign' | 'adset' | 'ad';
} {
  const from = sp.get('from');
  const to = sp.get('to');
  const dateRange = from && to && isBusinessDateRange({ from, to }) ? { from, to } : undefined;
  const rawScope = sp.get('scope');
  const scope = rawScope === 'marketing' || rawScope === 'sale_marketing' || rawScope === 'sale_all' ? rawScope : undefined;
  const dimKeys = new Set(Object.keys(DIMENSIONS));
  const rawGroup = sp.get('groupBy');
  const groupBy = rawGroup
    ? rawGroup.split(',').filter((g): g is Dimension => dimKeys.has(g))
    : undefined;
  const filters: FilterValues = {};
  for (const dim of Object.keys(DIMENSIONS) as Dimension[]) {
    const raw = sp.get(`f_${dim}`) ?? (dim === 'platform' ? sp.get('platform') : null) ?? (dim === 'marketer' ? sp.get('marketer') : null) ?? (dim === 'sale' ? sp.get('sale') : null) ?? (dim === 'page' ? sp.get('page') : null);
    if (raw) {
      const vals = raw.split(',').map((v) => v.trim()).filter((v) => v && v !== 'all');
      if (vals.length) filters[dim] = vals;
    }
  }
  const plat = sp.get('platform');
  const accountId = sp.get('accountId')?.trim();
  const campaignId = sp.get('campaignId')?.trim();
  if ((plat === 'meta' || plat === 'tiktok') && accountId && !filters.account) {
    filters.account = [accountId.includes('|') ? accountId : `${plat}|${accountId}`];
  }
  if ((plat === 'meta' || plat === 'tiktok') && accountId && campaignId && !filters.campaign) {
    const rawAcct = accountId.includes('|') ? accountId.split('|')[1] : accountId;
    filters.campaign = [campaignId.includes('|') ? campaignId : `${plat}|${rawAcct}|${campaignId}`];
  }
  const rawLevel = sp.get('level');
  const adsLevel =
    rawLevel === 'account' || rawLevel === 'campaign' || rawLevel === 'adset' || rawLevel === 'ad'
      ? rawLevel
      : undefined;
  let kpiFilter: KpiFilterSpec | null | undefined;
  const rawKpi = sp.get('kpi');
  if (rawKpi === 'any_bad' || rawKpi === 'warning_only' || rawKpi === 'all_good' || rawKpi === 'insufficient') {
    kpiFilter = { mode: rawKpi };
  } else if (rawKpi?.includes(':')) {
    const [m = '', st = ''] = rawKpi.split(':');
    if (['pl_pct', 'cost_per_c2b', 'cost_per_c3'].includes(m) && ['GOOD', 'WARNING', 'BAD', 'INSUFFICIENT_DATA', 'UNAVAILABLE'].includes(st)) {
      kpiFilter = { mode: 'metric', metric: m as 'pl_pct' | 'cost_per_c2b' | 'cost_per_c3', status: st as 'GOOD' | 'WARNING' | 'BAD' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE' };
    }
  }
  return { dateRange, scope, groupBy: groupBy?.length ? groupBy : undefined, filters, kpiFilter, ...(adsLevel ? { adsLevel } : {}) };
}
