'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  DATE_PRESETS,
  formatMetricValue,
  resolveComparisonRange,
  resolveDatePreset,
  type AdsPlatform,
  type ComparisonMode,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import { useLocale } from '@/lib/i18n/vi';
import { adsMetricLabel } from '@/lib/i18n/ads';
import type { V5QueryResponse } from '@/lib/marcom-v5';
import {
  ComparisonBarChart,
  PlatformBadge,
  StatusBadge,
} from '@/components/v5/ads-ui-primitives';
import { AskAiButton } from '@/components/v7/global-copilot';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';

import {
  OVERVIEW_METRICS, PRESETS, LEVELS, SALE_RATIOS, type BusinessContext, type Dimension,
  type Scope, type Selection,
} from '@/lib/cloud/business-report';
import { BusinessMetricPicker, BusinessGroups, BusinessTable } from '@/components/v5/business-report-controls';
import { BusinessTrend, DEFAULT_TREND, canCompareReportRanges, reportDay } from '@/components/v5/business-trend';
import { BusinessCoverage, BusinessSummary, EmbeddedAds, SaleScopeSelect, overviewSections, useBusinessReport } from '@/components/v5/business-workspace';

const MARKETER_METRICS = [...OVERVIEW_METRICS, 'cost_per_l4', 'cost_per_l8'];
const MARKETER_GROUPS: Dimension[] = ['platform', 'page', 'product', 'market', 'campaign', 'ad', 'sale'];
const SALE_GROUPS: Dimension[] = ['source', 'product', 'market', 'marketer', 'page', 'platform'];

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
  const { state: globalState, updateState: updateGlobalState } = useGlobalAnalysis();
  const [platform, setPlatform] = useState<'all' | AdsPlatform>('all');
  const [accountId, setAccountId] = useState<string>('');
  const [datePreset, setDatePreset] = useState<DatePresetKey>('30d');
  const [dateFrom, setDateFrom] = useState(initialFrom);
  const [dateTo, setDateTo] = useState(initialTo);
  const [compareMode, setCompareMode] = useState<ComparisonMode>('prev_period');
  const [metrics, setMetrics] = useState(OVERVIEW_METRICS);
  const [channelMetrics, setChannelMetrics] = useState(PRESETS[1]!.metrics);
  const [marketerMetrics, setMarketerMetrics] = useState(MARKETER_METRICS);
  const [saleMetrics, setSaleMetrics] = useState(PRESETS[3]!.metrics);
  const [marketerExtra, setMarketerExtra] = useState<Dimension[]>([]);
  const [saleExtra, setSaleExtra] = useState<Dimension[]>([]);
  const [saleScope, setSaleScope] = useState<Scope>('sale_marketing');
  const [trend, setTrend] = useState(DEFAULT_TREND);
  const [businessRevision, setBusinessRevision] = useState(0);
  const [detail, setDetail] = useState<{ section: string; groups: Dimension[]; scope: Scope; rows: Selection[] }>();
  const { locale, t, text: tx } = useLocale();

  // Sync reversible Copilot UI filter updates live onto Overview
  useEffect(() => {
    const nextPlat: 'all' | AdsPlatform = globalState.platforms.length === 1 ? globalState.platforms[0]! : 'all';
    if (nextPlat !== platform) setPlatform(nextPlat);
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

  const selectedAccount = accountData?.availableAccounts.find((item) => item.account_id === accountId);
  const businessContext: BusinessContext = {
    dateRange: { from: dateFrom, to: dateTo }, scope: 'marketing', groupBy: [],
    filters: {
      ...(platform === 'all' ? {} : { platform: [platform] }),
      ...(selectedAccount ? { account: [`${selectedAccount.provider}|${selectedAccount.account_id}`] } : {}),
    },
  };
  const sectionRequests = overviewSections(saleScope, ['marketer', ...marketerExtra], ['sale', ...saleExtra]);
  const daySpan = reportDay(dateTo) - reportDay(dateFrom) + 1;
  const validRange = daySpan >= 1 && daySpan <= 367;
  const compareRange = useMemo(() => {
    if (!validRange) return null;
    const prior = resolveComparisonRange(dateFrom, dateTo, compareMode);
    return prior && canCompareReportRanges({ from: dateFrom, to: dateTo }, prior) ? prior : null;
  }, [dateFrom, dateTo, compareMode, validRange]);
  const business = useBusinessReport(validRange ? {
    ...businessContext, mode: 'bi', view: 'performance', sections: sectionRequests, pagination: { page: 1, pageSize: 100 },
    compareRange,
    trend: { grain: trend.grain, groupBy: trend.groupBy, metrics: trend.metrics },
  } : null, businessRevision);
  const prior = business.data?.comparison as (NonNullable<typeof business.data>['comparison'] & { coverage?: Record<string, unknown> }) | undefined;
  const comparison = compareRange && prior?.dateRange.from === compareRange.from && prior.dateRange.to === compareRange.to
    && Array.isArray(business.data?.trend?.comparisonRows)
    ? { range: prior.dateRange, rows: business.data.trend.comparisonRows } : undefined;
  const contextKey = JSON.stringify(businessContext);
  useEffect(() => { setDetail(undefined); }, [contextKey, marketerExtra, saleExtra, saleScope]);
  const [sectionSort, setSectionSort] = useState<Record<string, { field: string; direction: 'asc' | 'desc' }>>({});

  const refresh = useCallback(async () => {
    if (!validRange) return;
    setLoading(true);
    setError(null);
    const platforms: AdsPlatform[] = platform === 'all' ? ['meta', 'tiktok'] : [platform];
    const base = {
      platforms,
      accountIds: accountId ? [accountId] : [],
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
      const [accJson, campJson, adJson, platJson] = await Promise.all([
        accRes.json(),
        campRes.json(),
        adRes.json(),
        platRes.json(),
      ]);
      if (accRes.ok) setAccountData(accJson as V5QueryResponse);
      if (campRes.ok) setCampaignData(campJson as V5QueryResponse);
      if (adRes.ok) setAdData(adJson as V5QueryResponse);
      if (platRes.ok) setPlatformData(platJson as V5QueryResponse);
      if (!accRes.ok) setError((accJson as { error?: string }).error ?? 'Failed to load overview data.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview data.');
    } finally {
      setLoading(false);
    }
  }, [platform, accountId, dateFrom, dateTo, compareRange, validRange]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refresh();
    }, 150);
    return () => clearTimeout(t);
  }, [refresh]);

  const handlePreset = (next: DatePresetKey) => {
    setDatePreset(next);
    if (next !== 'custom') {
      const r = resolveDatePreset(next);
      setDateFrom(r.from);
      setDateTo(r.to);
    }
  };

  const totals = accountData?.totals ?? {};
  const currency = typeof totals.currency === 'string' ? totals.currency : 'VND';
  const accounts = accountData?.availableAccounts ?? [];
  const platformRows = platformData?.rows ?? [];
  const accountRows = accountData?.rows ?? [];
  const topCampaigns = campaignData?.rows ?? [];
  const topAds = adData?.rows ?? [];

  const explorerLink = (extra: Record<string, string>) => {
    const qs = new URLSearchParams({ from: dateFrom, to: dateTo, ...extra });
    return `/dashboard/marcom/explorer?${qs.toString()}`;
  };

  return (
    <div className="v5-page">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Tổng quan hiệu quả Marketing &amp; Sale
          </h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <AskAiButton
            label="Hỏi Copilot tóm tắt"
            prompt={`Tóm tắt hiệu quả quảng cáo Meta và TikTok từ ${dateFrom} đến ${dateTo}, so sánh chi tiêu, CTR, CPA, C3 và học phí thực thu.`}
          />
          <Link href="/dashboard/marcom/bi" className="btn btn-sm btn-ghost">Mở báo cáo kinh doanh</Link>
          <button type="button" className="btn btn-sm btn-primary" disabled={loading || !validRange} onClick={() => {
            setBusinessRevision((value) => value + 1);
            void refresh();
          }}>{loading ? 'Đang tải…' : 'Làm mới'}</button>
        </div>
      </div>

      {/* Global Controls */}
      <div className="v5-toolbar">
        <div className="v5-toolbar-group">
          <select
            aria-label="Kênh quảng cáo"
            value={platform}
            onChange={(e) => {
              const v = e.target.value as 'all' | AdsPlatform;
              setPlatform(v);
              setAccountId('');
              updateGlobalState({ platforms: v === 'all' ? ['meta', 'tiktok'] : [v] });
            }}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="all">Tất cả nền tảng (Meta + TikTok)</option>
            <option value="meta">Chỉ Meta Ads</option>
            <option value="tiktok">Chỉ TikTok Ads</option>
          </select>

          <select
            aria-label="Tài khoản quảng cáo"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff', maxWidth: 230 }}
          >
            <option value="">Tất cả tài khoản ({accounts.length})</option>
            {accounts
              .filter((a) => platform === 'all' || a.provider === platform)
              .map((a) => (
                <option key={`${a.provider}:${a.account_id}`} value={a.account_id}>
                  [{a.provider === 'meta' ? 'Meta' : 'TikTok'}] {a.name}
                </option>
              ))}
          </select>

          <select
            aria-label={tx("Khoảng ngày", "Overview date preset")}
            value={datePreset}
            onChange={(e) => handlePreset(e.target.value as DatePresetKey)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            {DATE_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>{t('date.' + p.key, p.label)}</option>
            ))}
          </select>

          <div className="v5-date-pair">
            <input
              type="date"
              aria-label="Từ ngày"
              value={dateFrom}
              onChange={(e) => {
                setDatePreset('custom');
                setDateFrom(e.target.value);
              }}
              style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
            />
            <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
            <input
              type="date"
              aria-label="Đến ngày"
              value={dateTo}
              onChange={(e) => {
                setDatePreset('custom');
                setDateTo(e.target.value);
              }}
              style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
            />
          </div>

          <select
            aria-label={tx("Kỳ so sánh", "Overview comparison mode")}
            value={compareMode}
            onChange={(e) => setCompareMode(e.target.value as ComparisonMode)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="none">So sánh kỳ: Tắt</option>
            <option value="prev_period">So với kỳ trước</option>
            <option value="prev_week">So với tuần trước</option>
            <option value="prev_month">So với tháng trước</option>
          </select>
        </div>
      </div>

      {error && (
        <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      {!validRange && <p role="alert">Chọn khoảng ngày hợp lệ (tối đa 367 ngày).</p>}
      {validRange && compareMode !== 'none' && !compareRange && <p role="status">Kỳ so sánh phải đứng trước kỳ hiện tại và có cùng số ngày.</p>}
      {compareRange && business.data && !comparison && <p role="status">Báo cáo không trả dữ liệu kỳ so sánh cho khoảng ngày này.</p>}
      {business.loading && <p role="status">Đang tải dữ liệu kinh doanh…</p>}
      {business.error && <p role="alert">{business.error}</p>}
      <section className="business-panel">
        <div className="business-section-head"><h2>Hiệu quả kinh doanh</h2>
          <BusinessMetricPicker value={metrics} change={setMetrics} defaults={OVERVIEW_METRICS} />
        </div>
        <BusinessCoverage report={business.data} />
        <BusinessSummary summary={business.data?.summary} metrics={metrics} />
      </section>

      {sectionRequests.map((section) => {
        const config = section.key === 'channels'
          ? { title: 'Hiệu quả theo kênh', metrics: channelMetrics, defaults: PRESETS[1]!.metrics, change: setChannelMetrics }
          : section.key === 'marketers'
            ? { title: 'Hiệu quả theo nhân sự Marketing', metrics: marketerMetrics, defaults: MARKETER_METRICS, change: setMarketerMetrics }
            : { title: 'Hiệu quả theo nhân sự Sale', metrics: saleMetrics, defaults: [...LEVELS, ...SALE_RATIOS, 'collected_revenue', 'arpu_paid'], change: setSaleMetrics };
        const block = business.data?.sections?.[section.key];
        const sort = sectionSort[section.key];
        const activeRows = detail?.section === section.key ? detail.rows : [];
        const ordered = block && sort ? { ...block, rows: [...block.rows].sort((a, b) => {
          const av = a[sort.field];
          const bv = b[sort.field];
          if (typeof av !== 'number') return typeof bv === 'number' ? 1 : 0;
          if (typeof bv !== 'number') return -1;
          return sort.direction === 'asc' ? av - bv : bv - av;
        }) } : block;
        return <section className="business-panel" key={section.key}>
          <div className="business-section-head">
            <div>
              <h2>{config.title}</h2>
              <p className="business-section-hint">Tích chọn dòng để lọc và xem chi tiết quảng cáo tương ứng ngay bên dưới</p>
            </div>
            <div className="business-inline">
              {section.key === 'marketers' && <BusinessGroups value={marketerExtra} change={setMarketerExtra} allowed={MARKETER_GROUPS} limit={3} />}
              {section.key === 'sales' && <><SaleScopeSelect value={saleScope} change={setSaleScope} />
                <BusinessGroups value={saleExtra} change={setSaleExtra} allowed={SALE_GROUPS} limit={3} /></>}
              <BusinessMetricPicker value={config.metrics} change={config.change} defaults={config.defaults} />
            </div>
          </div>
          <BusinessTable block={ordered} groupBy={section.groupBy} metrics={config.metrics} sort={sort} sortBy={(field) => setSectionSort({
            ...sectionSort, [section.key]: { field, direction: sort?.field === field && sort.direction === 'desc' ? 'asc' : 'desc' },
          })} selection={activeRows} toggle={(row) => {
            const key = JSON.stringify(row);
            const rows = activeRows.some((item) => JSON.stringify(item) === key)
              ? activeRows.filter((item) => JSON.stringify(item) !== key) : [...activeRows, row];
            setDetail(rows.length ? { section: section.key, groups: section.groupBy, scope: section.scope, rows } : undefined);
          }} />
          {block?.pagination && block.pagination.totalRows > block.rows.length && <Link href="/dashboard/marcom/bi">Xem tất cả nhóm trong báo cáo</Link>}
        </section>;
      })}
      {detail && (
        <EmbeddedAds
          context={{ ...businessContext, groupBy: detail.groups, scope: detail.scope }}
          selection={detail.rows}
          compareRange={compareRange}
          onClear={() => setDetail(undefined)}
        />
      )}
      {comparison && prior && <div className="business-coverage" aria-label="Độ phủ so sánh">
        <ComparisonCoverage label="Kỳ hiện tại" summary={business.data?.summary} coverage={business.data?.coverage} />
        <ComparisonCoverage label="Kỳ trước" summary={prior.summary} coverage={prior.coverage} />
        <span>Chỉ hiển thị giá trị quan sát được, không tính % thay đổi.</span>
        {trend.grain === 'day' && comparison.rows.length === 0 && <span>Không có điểm dữ liệu trong kỳ trước.</span>}
      </div>}
      <BusinessTrend trend={trend} change={setTrend} rows={business.data?.trend?.rows ?? []} range={businessContext.dateRange} comparison={comparison} />

      {/* Platform & Account Comparisons */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>So sánh Meta Ads &amp; TikTok Ads</h2>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <AskAiButton size="xs" label="So sánh AI" prompt={`So sánh chi tiết hiệu quả Meta Ads và TikTok Ads từ ${dateFrom} đến ${dateTo} về chi tiêu, CTR, CPA, C3 và học phí thực thu.`} />
              <Link href={explorerLink({ level: 'account' })} style={{ fontSize: '0.78rem', color: '#2563eb' }}>
                Xem tất cả tài khoản →
              </Link>
            </div>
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
            <div style={{ marginTop: 14, overflowX: 'auto' }}>
              <table className="v5-table" style={{ fontSize: '0.78rem' }}>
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

        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Hiệu quả theo tài khoản</h2>
            <Link href={explorerLink({ level: 'account' })} style={{ fontSize: '0.78rem', color: '#2563eb' }}>
              Xem tất cả tài khoản →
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

      {/* Top Campaigns & Top Ads */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 16 }}>
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Chiến dịch chi tiêu cao nhất</h2>
            <Link href={explorerLink({ level: 'campaign' })} style={{ fontSize: '0.78rem', color: '#2563eb' }}>
              Tất cả chiến dịch →
            </Link>
          </div>
          <div className="v5-table-wrap" style={{ maxHeight: 360 }}>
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

        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Quảng cáo nổi bật</h2>
            <Link href="/dashboard/marcom/creatives" style={{ fontSize: '0.78rem', color: '#2563eb' }}>
              Nội dung quảng cáo →
            </Link>
          </div>
          <div className="v5-table-wrap" style={{ maxHeight: 360 }}>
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
                        <Link
                          href={explorerLink({
                            level: 'ad',
                            platform: String(ad.provider ?? ''),
                            accountId: String(ad.account_id ?? ''),
                          })}
                          style={{ fontWeight: 600, color: '#0f172a', textDecoration: 'none' }}
                        >
                          {ad.name}
                        </Link>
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
  );
}

function ComparisonCoverage({ label, summary, coverage }: {
  label: string; summary?: Record<string, unknown>; coverage?: Record<string, unknown>;
}) {
  const adsComplete = (summary?.coverage as { adsComplete?: boolean } | undefined)?.adsComplete;
  const status = (covered: unknown) => covered === true ? 'đã phủ kỳ' : covered === false ? 'chưa phủ hết kỳ' : 'chưa xác minh độ phủ';
  return <span>{label}: Ads {status(adsComplete)} · Marketing {status(coverage?.marketingThroughWindow)} · Thanh toán {status(coverage?.receiptsThroughWindow)}.</span>;
}
