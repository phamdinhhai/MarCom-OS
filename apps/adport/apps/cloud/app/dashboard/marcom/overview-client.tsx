'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  formatMetricValue,
  resolveComparisonRange,
  type AdsPlatform,
  type ComparisonMode,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import { useLocale } from '@/lib/i18n/vi';
import type { V5QueryResponse } from '@/lib/marcom-v5';
import {
  ComparisonBarChart,
  PlatformBadge,
  StatusBadge,
} from '@/components/v5/ads-ui-primitives';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import {
  OVERVIEW_METRICS,
  PRESETS,
  LEVELS,
  SALE_RATIOS,
  buildReportHref,
  dimensionLabel,
  type BusinessContext,
  type ConditionGroup,
  type Dimension,
  type FilterValues,
  type KpiFilterSpec,
  type ReportBlock,
  type Scope,
  type Selection,
} from '@/lib/cloud/business-report';
import { AnalyzeByPicker, BusinessMetricPicker, BusinessTable, BusinessValue, conditionPayload } from '@/components/v5/business-report-controls';
import { BusinessTrend, DEFAULT_TREND, canCompareReportRanges, reportDay } from '@/components/v5/business-trend';
import { BusinessCoverage, BusinessSummary, EmbeddedAds, SaleScopeSelect, overviewSections, useBusinessReport } from '@/components/v5/business-workspace';
import { UnifiedFilterBar } from '@/components/v5/unified-filter-bar';
import { SelectionActionBar } from '@/components/v5/selection-action-bar';
import { AdQuickPreview, type QuickPreviewAd } from '@/components/v5/ad-quick-preview';
import { BusinessShareChart } from '@/components/v5/business-share-chart';

const MARKETER_METRICS = [...OVERVIEW_METRICS, 'cost_per_l4', 'cost_per_l8'];
const OVERVIEW_QUICK_FIELDS: Dimension[] = ['platform', 'product'];
const OVERVIEW_CUSTOM_MODES: { id: string; label: string; groupBy: Dimension[]; metrics: string[] }[] = [
  { id: 'product', label: 'Sản phẩm', groupBy: ['product'], metrics: ['spend', 'c3', 'l4', 'l8', 'collected_revenue', 'pl_pct', 'arpu_paid'] },
  { id: 'market', label: 'Thị trường', groupBy: ['market'], metrics: ['spend', 'c3', 'l4', 'l8', 'collected_revenue', 'pl_pct'] },
  { id: 'page', label: 'Page', groupBy: ['page'], metrics: ['spend', 'c2b', 'c3', 'cost_per_c2b', 'cost_per_c3', 'l8', 'collected_revenue', 'pl_pct'] },
  { id: 'marketer_page', label: 'Marketer → Page', groupBy: ['marketer', 'page'], metrics: ['spend', 'c2b', 'c3', 'cost_per_c3', 'l8', 'collected_revenue', 'pl_pct'] },
  { id: 'source', label: 'Nguồn contact', groupBy: ['source'], metrics: ['c3', 'l4', 'l6', 'l8', 'collected_revenue', 'arpu_paid'] },
];
const OVERVIEW_CUSTOM_ALLOWED: Dimension[] = ['product', 'market', 'page', 'platform', 'marketer', 'source'];
const PRIORITY_AD_LIMIT = 5;

function PriorityAdList({ kind, report, loading, error, context }: {
  kind: 'bad' | 'good';
  report?: ReportBlock;
  loading: boolean;
  error?: string;
  context: BusinessContext;
}) {
  const bad = kind === 'bad';
  const rows = report?.rows ?? [];
  const totalCount = report && !loading && !error ? (report.pagination?.totalRows ?? rows.length) : null;
  return (
    <div className="overview-ad-list" data-tone={kind}>
      <div className="overview-ad-list-head">
        <div>
          <h3>
            <span className="overview-ad-dot" aria-hidden="true" />
            {bad ? 'Ads xấu · Cần xử lý' : 'Ads tốt · Đạt KPI'}
          </h3>
          <p>{bad ? 'Có ít nhất một chỉ số KPI vượt ngưỡng cho phép.' : 'Tất cả chỉ số KPI áp dụng đều đạt ngưỡng mục tiêu.'}</p>
        </div>
        {totalCount !== null && (
          <span className="overview-ad-count">{totalCount}</span>
        )}
      </div>
      {loading ? (
        <p className="overview-ad-state" role="status">Đang tải danh sách quảng cáo…</p>
      ) : error ? (
        <p className="overview-ad-state is-error" role="alert">{error}</p>
      ) : rows.length > 0 ? (
        <ul>
          {rows.map((ad) => {
            const adId = String(ad.ad);
            const provider = ad.entityMeta?.provider;
            const name = dimensionLabel('ad', ad);
            return (
              <li key={adId}>
                <div className="overview-ad-list-title">
                  <Link
                    title={name}
                    href={buildReportHref('marketing', {
                      from: context.dateRange.from,
                      to: context.dateRange.to,
                      level: 'ad',
                      filters: { ...context.filters, ad: [adId] },
                    })}
                  >
                    {name}
                  </Link>
                  {(provider === 'meta' || provider === 'tiktok') && <PlatformBadge platform={provider} />}
                </div>
                {ad.entityMeta?.campaignLabel && ad.entityMeta.campaignLabel !== name && (
                  <p className="overview-ad-campaign" title={ad.entityMeta.campaignLabel}>{ad.entityMeta.campaignLabel}</p>
                )}
                <dl className="overview-ad-metrics">
                  <div>
                    <dt>Chi phí</dt>
                    <dd><BusinessValue row={ad} metric="spend" /></dd>
                  </div>
                  <div>
                    <dt>C3</dt>
                    <dd><BusinessValue row={ad} metric="c3" /></dd>
                  </div>
                  <div>
                    <dt>Giá C3</dt>
                    <dd><BusinessValue row={ad} metric="cost_per_c3" /></dd>
                  </div>
                  <div>
                    <dt>DT thực thu</dt>
                    <dd><BusinessValue row={ad} metric="attributed_revenue" /></dd>
                  </div>
                  <div>
                    <dt>PL</dt>
                    <dd><BusinessValue row={ad} metric="pl_pct" /></dd>
                  </div>
                  <div>
                    <dt>ROAS</dt>
                    <dd><BusinessValue row={ad} metric="business_roas" /></dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="overview-ad-state">Chưa có quảng cáo thuộc nhóm này trong kỳ đang chọn.</p>
      )}
    </div>
  );
}

export function OverviewClient({
  initialAccountData,
  initialCampaignData,
  initialAdData,
  initialPlatformData,
  initialFrom,
  initialTo,
}: {
  initialAccountData: V5QueryResponse | null;
  initialCampaignData: V5QueryResponse | null;
  initialAdData: V5QueryResponse | null;
  initialPlatformData: V5QueryResponse | null;
  initialFrom: string;
  initialTo: string;
}) {
  const { state: globalState, updateState: updateGlobalState, askCopilot } = useGlobalAnalysis();
  const [filters, setFilters] = useState<FilterValues>(() =>
    globalState.platforms.length === 1 ? { platform: globalState.platforms } : {},
  );
  const [conditions, setConditions] = useState<ConditionGroup | undefined>();
  const [metricConditions, setMetricConditions] = useState<ConditionGroup | undefined>();
  const [kpiFilter, setKpiFilter] = useState<KpiFilterSpec | null>(null);
  const [datePreset, setDatePreset] = useState<DatePresetKey>('30d');
  const [dateFrom, setDateFrom] = useState(initialFrom);
  const [dateTo, setDateTo] = useState(initialTo);
  const [compareMode, setCompareMode] = useState<ComparisonMode>('prev_period');
  const [metrics, setMetrics] = useState(OVERVIEW_METRICS);
  const [channelMetrics, setChannelMetrics] = useState(PRESETS[1]!.metrics);
  const [marketerMetrics, setMarketerMetrics] = useState(MARKETER_METRICS);
  const [saleMetrics, setSaleMetrics] = useState(PRESETS[3]!.metrics);
  const [saleScope, setSaleScope] = useState<Scope>('sale_marketing');
  const [customOpen, setCustomOpen] = useState(false);
  const [customGroupBy, setCustomGroupBy] = useState<Dimension[]>(['product']);
  const [customMetrics, setCustomMetrics] = useState<string[]>(OVERVIEW_CUSTOM_MODES[0]!.metrics);
  const [trend, setTrend] = useState(DEFAULT_TREND);
  const [businessRevision, setBusinessRevision] = useState(0);
  const [detail, setDetail] = useState<{ section: string; groups: Dimension[]; scope: Scope; rows: Selection[] }>();
  const [inlineAdsOpen, setInlineAdsOpen] = useState(false);
  const [quickPreviewAd, setQuickPreviewAd] = useState<QuickPreviewAd | null>(null);
  const { locale } = useLocale();

  // Sync external Copilot UI patches live onto Overview without erasing local multi-select platform choices (e.g. Meta + TikTok)
  const lastLocalPlatformsRef = useRef<string>(JSON.stringify(globalState.platforms));
  useEffect(() => {
    const incoming = JSON.stringify(globalState.platforms);
    if (incoming !== lastLocalPlatformsRef.current) {
      lastLocalPlatformsRef.current = incoming;
      const nextPlats = globalState.platforms.length === 1 ? globalState.platforms : undefined;
      setFilters((prev) => {
        const curr = prev.platform;
        if (JSON.stringify(curr) === JSON.stringify(nextPlats)) return prev;
        const copy = { ...prev };
        if (nextPlats) copy.platform = nextPlats;
        else delete copy.platform;
        return copy;
      });
    }
    if (globalState.dateRange.from && globalState.dateRange.to && (globalState.dateRange.from !== dateFrom || globalState.dateRange.to !== dateTo)) {
      setDateFrom(globalState.dateRange.from);
      setDateTo(globalState.dateRange.to);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [globalState.platforms, globalState.dateRange.from, globalState.dateRange.to]);

  const [accountData, setAccountData] = useState<V5QueryResponse | null>(initialAccountData);
  const [campaignData, setCampaignData] = useState<V5QueryResponse | null>(initialCampaignData);
  const [adData, setAdData] = useState<V5QueryResponse | null>(initialAdData);
  const [platformData, setPlatformData] = useState<V5QueryResponse | null>(initialPlatformData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activePlatforms: AdsPlatform[] = useMemo(() => {
    const picked = (filters.platform ?? []).filter((p): p is AdsPlatform => p === 'meta' || p === 'tiktok');
    return picked.length ? picked : ['meta', 'tiktok'];
  }, [filters.platform]);

  const activeAccountIds: string[] = useMemo(
    () => (filters.account ?? []).map((val) => (val.includes('|') ? val.split('|', 2)[1]! : val)),
    [filters.account],
  );

  const businessContext: BusinessContext = {
    dateRange: { from: dateFrom, to: dateTo },
    scope: 'marketing',
    groupBy: [],
    filters,
    conditions: conditionPayload(conditions),
    metricConditions: conditionPayload(metricConditions, true),
    kpiFilter,
  };

  const sectionRequests = overviewSections(
    saleScope,
    ['marketer'],
    ['sale'],
    customOpen ? { key: 'custom', scope: 'marketing', groupBy: customGroupBy } : null,
  );
  const daySpan = reportDay(dateTo) - reportDay(dateFrom) + 1;
  const validRange = daySpan >= 1 && daySpan <= 367;
  const compareRange = useMemo(() => {
    if (!validRange) return null;
    const prior = resolveComparisonRange(dateFrom, dateTo, compareMode);
    return prior && canCompareReportRanges({ from: dateFrom, to: dateTo }, prior) ? prior : null;
  }, [dateFrom, dateTo, compareMode, validRange]);

  const business = useBusinessReport(
    validRange
      ? {
          ...businessContext,
          mode: 'bi',
          view: 'performance',
          sections: sectionRequests,
          pagination: { page: 1, pageSize: 100 },
          compareRange,
          trend: { grain: trend.grain, groupBy: trend.groupBy, metrics: trend.metrics },
        }
      : null,
    businessRevision,
  );
  const priorityRequest = validRange ? {
    ...businessContext,
    mode: 'bi',
    view: 'performance',
    groupBy: ['ad'],
    includeFilterOptions: false,
    sort: { field: 'spend', direction: 'desc' },
    pagination: { page: 1, pageSize: PRIORITY_AD_LIMIT },
  } : null;
  const badAds = useBusinessReport(priorityRequest && { ...priorityRequest, kpiFilter: { mode: 'any_bad' } }, businessRevision, 120);
  const goodAds = useBusinessReport(priorityRequest && { ...priorityRequest, kpiFilter: { mode: 'all_good' } }, businessRevision, 120);

  const prior = business.data?.comparison as (NonNullable<typeof business.data>['comparison'] & { coverage?: Record<string, unknown> }) | undefined;
  const comparison =
    compareRange && prior?.dateRange.from === compareRange.from && prior.dateRange.to === compareRange.to && Array.isArray(business.data?.trend?.comparisonRows)
      ? { range: prior.dateRange, rows: business.data.trend.comparisonRows }
      : undefined;

  const contextKey = JSON.stringify(businessContext);
  useEffect(() => {
    setDetail(undefined);
    setInlineAdsOpen(false);
  }, [contextKey, saleScope, customGroupBy]);

  const [sectionSort, setSectionSort] = useState<Record<string, { field: string; direction: 'asc' | 'desc' }>>({});

  const refresh = useCallback(async () => {
    if (!validRange) return;
    setLoading(true);
    setError(null);
    const base = {
      platforms: activePlatforms,
      accountIds: activeAccountIds,
      dateRange: { from: dateFrom, to: dateTo },
      compareRange,
      includeBusinessMetrics: false,
    };
    try {
      const [accRes, campRes, adRes, platRes] = await Promise.all([
        fetch('/api/marcom/v5/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...base, entityLevel: 'account', groupBy: 'entity', pagination: { page: 1, pageSize: 20 } }),
        }),
        fetch('/api/marcom/v5/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...base, entityLevel: 'campaign', groupBy: 'entity', pagination: { page: 1, pageSize: 10 } }),
        }),
        fetch('/api/marcom/v5/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...base, entityLevel: 'ad', groupBy: 'entity', pagination: { page: 1, pageSize: 8 } }),
        }),
        fetch('/api/marcom/v5/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...base, entityLevel: 'account', groupBy: 'platform', pagination: { page: 1, pageSize: 5 } }),
        }),
      ]);
      const [accJson, campJson, adJson, platJson] = await Promise.all([accRes.json(), campRes.json(), adRes.json(), platRes.json()]);
      if (accRes.ok) setAccountData(accJson as V5QueryResponse);
      if (campRes.ok) setCampaignData(campJson as V5QueryResponse);
      if (adRes.ok) setAdData(adJson as V5QueryResponse);
      if (platRes.ok) setPlatformData(platJson as V5QueryResponse);
      if (!accRes.ok) setError((accJson as { error?: string }).error ?? 'Không thể tải dữ liệu tổng quan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu tổng quan.');
    } finally {
      setLoading(false);
    }
  }, [activePlatforms, activeAccountIds, dateFrom, dateTo, compareRange, validRange]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refresh();
    }, 120);
    return () => clearTimeout(t);
  }, [refresh]);

  const totals = accountData?.totals ?? {};
  const currency = typeof totals.currency === 'string' ? totals.currency : 'VND';
  const platformRows = platformData?.rows ?? [];
  const accountRows = accountData?.rows ?? [];
  const topCampaigns = campaignData?.rows ?? [];
  const topAds = adData?.rows ?? [];

  const explorerLink = (extra: Record<string, string>) => {
    const qs = new URLSearchParams({ from: dateFrom, to: dateTo, ...extra });
    for (const [k, vals] of Object.entries(filters)) {
      if (vals?.length && !qs.has(k)) qs.set(`f_${k}`, vals.join(','));
    }
    return `/dashboard/marcom/reports/marketing?${qs.toString()}`;
  };

  const activeBusinessOnlyFilters = useMemo(
    () => (['marketer', 'page', 'product', 'market', 'sale', 'source'] as Dimension[]).filter((k) => (filters[k]?.length ?? 0) > 0),
    [filters],
  );

  return (
    <div className="v5-page">
      {/* Clean Single-Line Header (Zero Duplicate Buttons) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
          Tổng quan hiệu quả Marketing &amp; Sale
        </h1>
        {(loading || business.loading) && <span className="business-meta-pill">Đang đồng bộ dữ liệu…</span>}
      </div>

      {/* ONE Unified Global Filter Bar (Applies to Entire Overview) */}
      <UnifiedFilterBar
        dateRange={{ from: dateFrom, to: dateTo }}
        onDateRangeChange={(next) => {
          setDateFrom(next.from);
          setDateTo(next.to);
          updateGlobalState({ dateRange: next });
        }}
        datePreset={datePreset}
        onDatePresetChange={setDatePreset}
        compareMode={compareMode}
        onCompareModeChange={setCompareMode}
        scope="marketing"
        filters={filters}
        onFiltersChange={(next) => {
          setFilters(next);
          const plats = (next.platform ?? []).filter((p): p is AdsPlatform => p === 'meta' || p === 'tiktok');
          const nextGlobalPlats: AdsPlatform[] = plats.length ? plats : ['meta', 'tiktok'];
          lastLocalPlatformsRef.current = JSON.stringify(nextGlobalPlats);
          updateGlobalState({ platforms: nextGlobalPlats });
        }}
        conditions={conditions}
        metricConditions={metricConditions}
        onConditionsChange={(rows, metricConds) => {
          setConditions(rows);
          setMetricConditions(metricConds);
        }}
        kpiFilter={kpiFilter}
        onKpiFilterChange={setKpiFilter}
        options={business.options}
        quickFields={OVERVIEW_QUICK_FIELDS}
        showKpiQuickFilter={false}
        rightSlot={
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={loading || !validRange}
            onClick={() => {
              setBusinessRevision((v) => v + 1);
              void refresh();
            }}
          >
            {loading || business.loading ? 'Đang tải…' : 'Làm mới'}
          </button>
        }
      />

      {error && (
        <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}
      {!validRange && <p role="alert">Chọn khoảng ngày hợp lệ (tối đa 367 ngày).</p>}
      {business.error && <p role="alert">{business.error}</p>}

      {/* 1. Overall Business Performance */}
      <section className={business.loading ? 'business-panel is-fetching' : 'business-panel'}>
        <div className="business-section-head">
          <h2>Hiệu quả kinh doanh</h2>
          <BusinessMetricPicker label="⚙ Tùy chỉnh" value={metrics} change={setMetrics} defaults={OVERVIEW_METRICS} />
        </div>
        <BusinessCoverage report={business.data} />
        <BusinessSummary summary={business.data?.summary} metrics={metrics} />
      </section>

      <section className="business-panel" aria-label="Ưu tiên xử lý hôm nay">
        <div className="business-section-head">
          <div>
            <h2>Ưu tiên xử lý hôm nay</h2>
            <p className="business-section-hint">Top {PRIORITY_AD_LIMIT} quảng cáo mỗi nhóm sắp xếp theo chi phí trong kỳ đang chọn.</p>
          </div>
          <Link href="/dashboard/marcom/optimization" className="btn btn-sm btn-ghost">
            Mở Tối ưu quảng cáo →
          </Link>
        </div>
        <div className="overview-ad-lists">
          <PriorityAdList kind="bad" report={badAds.data} loading={badAds.loading} error={badAds.error} context={businessContext} />
          <PriorityAdList kind="good" report={goodAds.data} loading={goodAds.loading} error={goodAds.error} context={businessContext} />
        </div>
      </section>

      {/* 2, 3, 4. Fixed 1-Dimension Executive Summary Tables: Channel, Marketing Personnel & Sale Personnel */}
      {sectionRequests.filter((s) => s.key !== 'custom').map((section) => {
        const config =
          section.key === 'channels'
            ? { title: 'Hiệu quả theo kênh', metrics: channelMetrics, defaults: PRESETS[1]!.metrics, change: setChannelMetrics }
            : section.key === 'marketers'
              ? { title: 'Hiệu quả theo nhân sự Marketing', metrics: marketerMetrics, defaults: MARKETER_METRICS, change: setMarketerMetrics }
              : { title: 'Hiệu quả theo nhân sự Sale', metrics: saleMetrics, defaults: [...LEVELS, ...SALE_RATIOS, 'collected_revenue', 'arpu_paid'], change: setSaleMetrics };
        const block = business.data?.sections?.[section.key];
        const sort = sectionSort[section.key];
        const activeRows = detail?.section === section.key ? detail.rows : [];
        const ordered =
          block && sort
            ? {
                ...block,
                rows: [...block.rows].sort((a, b) => {
                  const av = a[sort.field];
                  const bv = b[sort.field];
                  if (typeof av !== 'number') return typeof bv === 'number' ? 1 : 0;
                  if (typeof bv !== 'number') return -1;
                  return sort.direction === 'asc' ? av - bv : bv - av;
                }),
              }
            : block;

        const drillHref =
          section.key === 'channels'
            ? buildReportHref('marketing', { from: dateFrom, to: dateTo, groupBy: ['platform'], filters, kpiFilter })
            : section.key === 'marketers'
              ? buildReportHref('marketing', { from: dateFrom, to: dateTo, groupBy: ['marketer'], filters, kpiFilter })
              : buildReportHref('sale', { from: dateFrom, to: dateTo, scope: saleScope, groupBy: ['sale'], filters });

        return (
          <section className={business.loading ? 'business-panel is-fetching' : 'business-panel'} key={section.key}>
            <div className="business-section-head">
              <div>
                <h2>{config.title}</h2>
              </div>
              <div className="business-inline">
                {section.key === 'sales' && <SaleScopeSelect value={saleScope} change={setSaleScope} />}
                <Link href={drillHref} className="btn btn-sm btn-ghost">
                  Xem báo cáo →
                </Link>
                <BusinessMetricPicker label="Cột hiển thị" value={config.metrics} change={config.change} defaults={config.defaults} />
              </div>
            </div>

            {/* V8.3 Section 14: Checkbox selects only; explicit Contextual Action Bar appears on selection */}
            <SelectionActionBar
              selection={activeRows}
              groupBy={section.groupBy}
              onClear={() => {
                setDetail(undefined);
                setInlineAdsOpen(false);
              }}
              onViewAds={
                section.key !== 'sales'
                  ? () => setInlineAdsOpen((v) => !v)
                  : undefined
              }
              adsExpanded={inlineAdsOpen && detail?.section === section.key}
              secondaryLink={{ href: drillHref, label: section.key === 'sales' ? 'Mở Báo cáo Sale' : 'Mở Báo cáo Marketing' }}
              onAskAi={() => {
                const desc = activeRows.map((r) => section.groupBy.map((g) => dimensionLabel(g, r)).join(' / ')).join(', ');
                askCopilot(`Phân tích hiệu suất và đề xuất hành động cho các mục đang chọn (${config.title}): ${desc}`, {
                  activeReport: 'overview',
                });
              }}
            />

            <BusinessTable
              block={ordered}
              groupBy={section.groupBy}
              metrics={config.metrics}
              sort={sort}
              sortBy={(field) =>
                setSectionSort({
                  ...sectionSort,
                  [section.key]: { field, direction: sort?.field === field && sort.direction === 'desc' ? 'asc' : 'desc' },
                })
              }
              selection={activeRows}
              toggle={(row) => {
                const key = JSON.stringify(row);
                const rows = activeRows.some((item) => JSON.stringify(item) === key)
                  ? activeRows.filter((item) => JSON.stringify(item) !== key)
                  : [...activeRows, row];
                if (rows.length) {
                  setDetail({ section: section.key, groups: section.groupBy, scope: section.scope, rows });
                } else {
                  setDetail(undefined);
                  setInlineAdsOpen(false);
                }
              }}
            />

            {section.key === 'channels' && block && (
              <div className="business-chart-grid">
                <BusinessShareChart title="Cơ cấu chi phí theo kênh quảng cáo" metric="spend"
                  currency={typeof block.summary.currency === 'string' ? block.summary.currency : undefined}
                  slices={block.summary.currency === 'MIXED' ? [] : block.rows
                    .filter((row) => row.platform === 'meta' || row.platform === 'tiktok')
                    .map((row) => ({ name: dimensionLabel('platform', row), value: row.spend }))} />
                <BusinessShareChart title="Cơ cấu C3 theo kênh" metric="c3"
                  slices={block.rows.map((row) => ({ name: dimensionLabel('platform', row), value: row.c3 }))} />
              </div>
            )}

            {/* Inline scoped Ads detail only when explicitly requested via "Xem Ads chi tiết" */}
            {inlineAdsOpen && detail?.section === section.key && detail.rows.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <EmbeddedAds
                  context={{ ...businessContext, groupBy: detail.groups, scope: detail.scope }}
                  selection={detail.rows}
                  compareRange={compareRange}
                  onClear={() => {
                    setDetail(undefined);
                    setInlineAdsOpen(false);
                  }}
                  onCollapse={() => setInlineAdsOpen(false)}
                />
              </div>
            )}

            {block?.pagination && block.pagination.totalRows > block.rows.length && (
              <div style={{ marginTop: 8 }}>
                <Link href={drillHref} style={{ fontSize: '0.78rem', color: '#2563eb' }}>
                  Xem tất cả nhóm trong báo cáo chi tiết →
                </Link>
              </div>
            )}
          </section>
        );
      })}

      {/* Flexible Dashboard Multi-Dimension Quick Explorer (ONLY place on Overview where primary dimension is freely switchable!) */}
      <section className="business-panel">
        <div className="business-section-head">
          <div className="business-inline" style={{ flexWrap: 'wrap', gap: 10 }}>
            <h2 style={{ margin: 0 }}>Phân tích nhanh đa chiều</h2>
            {customOpen && (
              <AnalyzeByPicker
                modes={OVERVIEW_CUSTOM_MODES}
                groupBy={customGroupBy}
                allowed={OVERVIEW_CUSTOM_ALLOWED}
                onSelectMode={(picked) => {
                  setCustomGroupBy(picked.groupBy);
                  setCustomMetrics(picked.metrics);
                }}
                onChangeGroupBy={(next) => {
                  if (next.length > 0) setCustomGroupBy(next);
                }}
              />
            )}
          </div>
          <div className="business-inline">
            {customOpen && (
              <BusinessMetricPicker
                label="Cột hiển thị"
                value={customMetrics}
                change={setCustomMetrics}
                defaults={OVERVIEW_CUSTOM_MODES[0]!.metrics}
              />
            )}
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCustomOpen((v) => !v)}>
              {customOpen ? 'Thu gọn' : 'Mở bảng tùy biến theo chiều bất kỳ ▾'}
            </button>
          </div>
        </div>
        {customOpen && (
          <BusinessTable
            block={business.data?.sections?.custom}
            groupBy={customGroupBy}
            metrics={customMetrics}
            sort={sectionSort.custom}
            sortBy={(field) =>
              setSectionSort({
                ...sectionSort,
                custom: { field, direction: sectionSort.custom?.field === field && sectionSort.custom.direction === 'desc' ? 'asc' : 'desc' },
              })
            }
          />
        )}
      </section>

      {/* 5. Recharts Dynamic Multi-Series & Dual-Axis Trend */}
      <BusinessTrend
        trend={trend}
        change={setTrend}
        rows={business.data?.trend?.rows ?? []}
        range={businessContext.dateRange}
        comparison={comparison}
      />

      {/* 6–9. Four Preserved Final Overview Sections in a Clean Collapsible Group (Owner Decision 1) */}
      <details className="business-panel" style={{ marginTop: 4 }}>
        <summary
          className="business-section-head"
          style={{ cursor: 'pointer', listStyle: 'none', marginBottom: 0 }}
        >
          <div className="business-inline">
            <h2 style={{ margin: 0, fontSize: '1.02rem' }}>
              Chi tiết hiệu suất quảng cáo nền tảng (4 khối bảo lưu · bấm để mở rộng ▾)
            </h2>
            <span className="business-meta-pill">
              Áp dụng bộ lọc hiện tại: {dateFrom} → {dateTo} · {activePlatforms.map((p) => (p === 'meta' ? 'Meta' : 'TikTok')).join(' + ')}
            </span>
          </div>
          {activeBusinessOnlyFilters.length > 0 && (
            <Link href={buildReportHref('marketing', { from: dateFrom, to: dateTo, filters, kpiFilter })} style={{ fontSize: '0.78rem', fontWeight: 600, color: '#ea580c' }}>
              Đang lọc thêm ({activeBusinessOnlyFilters.join(', ')}) · Xem Ads theo bộ lọc nghiệp vụ →
            </Link>
          )}
        </summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 16 }}>
        <section className="business-panel">
          <div className="business-section-head">
            <h2>So sánh Meta Ads &amp; TikTok Ads</h2>
            <Link href={explorerLink({ level: 'account' })} style={{ fontSize: '0.78rem', color: '#2563eb' }}>
              Xem tài khoản →
            </Link>
          </div>
          <ComparisonBarChart
            items={platformRows.map((r) => ({
              id: String(r.provider ?? r.entity_id),
              label: r.provider === 'meta' ? 'Meta Ads' : 'TikTok Ads',
              provider: r.provider,
              value: typeof r.spend === 'number' ? r.spend : null,
            }))}
            metricKey="spend"
            currency={currency}
          />
          {platformRows.length > 0 && (
            <div className="v5-table-wrap business-table" style={{ marginTop: 12 }}>
              <table className="v5-table">
                <thead>
                  <tr>
                    <th>Nền tảng</th>
                    <th className="is-num">Chi tiêu</th>
                    <th className="is-num" title="Tổng Reach từng ngày, chưa loại trùng người xem">C1 (Reach)</th>
                    <th className="is-num">C2 (Click)</th>
                    <th className="is-num">CTR</th>
                    <th className="is-num">Chuyển đổi</th>
                    <th className="is-num">CPA</th>
                  </tr>
                </thead>
                <tbody>
                  {platformRows.map((r) => (
                    <tr key={r.entity_id}>
                      <td>
                        <Link href={explorerLink({ platform: String(r.provider ?? ''), level: 'campaign' })}>
                          <PlatformBadge platform={r.provider} />
                        </Link>
                      </td>
                      <td className="is-num">{formatMetricValue('spend', r.spend as number | null, r.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('reach', r.reach as number | null, r.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('clicks', r.clicks as number | null, r.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.ctr as number | null, r.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('conversions', r.conversions as number | null, r.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('cpa', r.cpa as number | null, r.currency, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="business-panel">
          <div className="business-section-head">
            <h2>Hiệu quả theo tài khoản</h2>
            <Link href={explorerLink({ level: 'account' })} style={{ fontSize: '0.78rem', color: '#2563eb' }}>
              Xem tài khoản →
            </Link>
          </div>
          <ComparisonBarChart
            items={accountRows
              .filter((r) => typeof r.spend === 'number' && r.spend > 0)
              .map((r) => ({
                id: `${r.provider}:${r.entity_id}`,
                label: r.name,
                provider: r.provider,
                value: typeof r.spend === 'number' ? r.spend : null,
              }))}
            metricKey="spend"
            currency={currency}
          />
        </section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 16 }}>
        <section className="business-panel">
          <div className="business-section-head">
            <h2>Chiến dịch chi tiêu cao nhất</h2>
            <Link href={explorerLink({ level: 'campaign' })} style={{ fontSize: '0.78rem', color: '#2563eb' }}>
              Tất cả chiến dịch →
            </Link>
          </div>
          <div className="v5-table-wrap business-table" style={{ maxHeight: 340 }}>
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Chiến dịch</th>
                  <th>Nền tảng</th>
                  <th className="is-num">Chi tiêu</th>
                  <th className="is-num" title="Tổng Reach từng ngày, chưa loại trùng người xem">C1 (Reach)</th>
                  <th className="is-num">C2 (Click)</th>
                  <th className="is-num">CTR</th>
                  <th className="is-num">Chuyển đổi</th>
                  <th className="is-num">CPA</th>
                </tr>
              </thead>
              <tbody>
                {topCampaigns.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>
                      Không có dữ liệu chiến dịch trong khoảng thời gian này.
                    </td>
                  </tr>
                ) : (
                  topCampaigns.map((c) => (
                    <tr key={`${c.provider}:${c.entity_id}`}>
                      <td>
                        <Link
                          href={explorerLink({
                            level: 'adset',
                            platform: String(c.provider ?? ''),
                            accountId: String(c.account_id ?? ''),
                            campaignId: c.entity_id,
                          })}
                          style={{ fontWeight: 600, color: '#1d4ed8', textDecoration: 'none' }}
                        >
                          {c.name}
                        </Link>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{c.account_name}</div>
                      </td>
                      <td><PlatformBadge platform={c.provider} /></td>
                      <td className="is-num">{formatMetricValue('spend', c.spend as number | null, c.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('reach', c.reach as number | null, c.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('clicks', c.clicks as number | null, c.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('ctr', c.ctr as number | null, c.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('conversions', c.conversions as number | null, c.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('cpa', c.cpa as number | null, c.currency, locale)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="business-panel">
          <div className="business-section-head">
            <h2>Quảng cáo nổi bật</h2>
            <Link href="/dashboard/marcom/creatives" style={{ fontSize: '0.78rem', color: '#2563eb' }}>
              Nội dung quảng cáo →
            </Link>
          </div>
          <div className="v5-table-wrap business-table" style={{ maxHeight: 340 }}>
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Quảng cáo</th>
                  <th>Trạng thái</th>
                  <th className="is-num">Chi tiêu</th>
                  <th className="is-num" title="Tổng Reach từng ngày, chưa loại trùng người xem">C1 (Reach)</th>
                  <th className="is-num">C2 (Click)</th>
                  <th className="is-num">Chuyển đổi</th>
                </tr>
              </thead>
              <tbody>
                {topAds.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>
                      Chưa có dữ liệu cấp quảng cáo trong khoảng ngày này.
                    </td>
                  </tr>
                ) : (
                  topAds.map((ad) => (
                    <tr key={`${ad.provider}:${ad.entity_id}`}>
                      <td>
                        <button
                          type="button"
                          className="v5-link-btn"
                          style={{ fontWeight: 600, color: '#0f172a', textAlign: 'left', background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
                          onClick={() =>
                            setQuickPreviewAd({
                              provider: String(ad.provider ?? ''),
                              entityLevel: 'ad',
                              entityId: String(ad.entity_id ?? ''),
                              name: String(ad.name ?? ''),
                              accountName: ad.account_name ? String(ad.account_name) : null,
                              campaignName: ad.parent_campaign_name ? String(ad.parent_campaign_name) : null,
                              spend: typeof ad.spend === 'number' ? ad.spend : null,
                              reach: typeof ad.reach === 'number' ? ad.reach : null,
                              clicks: typeof ad.clicks === 'number' ? ad.clicks : null,
                              impressions: typeof ad.impressions === 'number' ? ad.impressions : null,
                              ctr: typeof ad.ctr === 'number' ? ad.ctr : null,
                              cpc: typeof ad.cpc === 'number' ? ad.cpc : null,
                              cpm: typeof ad.cpm === 'number' ? ad.cpm : null,
                              currency: ad.currency,
                            })
                          }
                        >
                          {ad.name}
                        </button>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                          {ad.provider === 'meta' ? 'Meta' : 'TikTok'} · {ad.parent_campaign_name ?? ad.account_name}
                        </div>
                      </td>
                      <td><StatusBadge status={ad.effective_status ?? ad.status} /></td>
                      <td className="is-num">{formatMetricValue('spend', ad.spend as number | null, ad.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('reach', ad.reach as number | null, ad.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('clicks', ad.clicks as number | null, ad.currency, locale)}</td>
                      <td className="is-num">{formatMetricValue('conversions', ad.conversions as number | null, ad.currency, locale)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      </div>
      </details>

      {/* Compact Non-Blocking Single-Ad Quick Preview (V8.3 Section 13 & 14) */}
      <AdQuickPreview
        ad={quickPreviewAd}
        dateRange={{ from: dateFrom, to: dateTo }}
        onClose={() => setQuickPreviewAd(null)}
      />
    </div>
  );
}
