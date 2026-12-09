'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  DATE_PRESETS,
  METRIC_MAP,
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
  DeltaBadge,
  PlatformBadge,
  StatusBadge,
  TrendLineChart,
} from '@/components/v5/ads-ui-primitives';
import { AskAiButton } from '@/components/v7/global-copilot';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';

const TREND_METRICS = ['spend', 'reach', 'clicks', 'impressions', 'ctr', 'cpc', 'cpm', 'conversions', 'cpa', 'roas'] as const;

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
  const [trendMetric, setTrendMetric] = useState<string>('spend');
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
  const [biSummary, setBiSummary] = useState<Record<string, number | null> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/marcom/v6/bi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'overview',
        dateRange: { from: dateFrom, to: dateTo },
        platform,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { summary?: Record<string, number | null> } | null) => {
        if (alive && d?.summary) setBiSummary(d.summary);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [dateFrom, dateTo, platform]);

  const compareRange = useMemo(
    () => resolveComparisonRange(dateFrom, dateTo, compareMode),
    [dateFrom, dateTo, compareMode],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const platforms: AdsPlatform[] = platform === 'all' ? ['meta', 'tiktok'] : [platform];
    const base = {
      platforms,
      accountIds: accountId ? [accountId] : [],
      dateRange: { from: dateFrom, to: dateTo },
      compareRange,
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
  }, [platform, accountId, dateFrom, dateTo, compareRange]);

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
  const deltas = accountData?.deltas ?? {};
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
            Tổng quan Hiệu quả Quảng cáo Meta &amp; TikTok
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Báo cáo tổng hợp trực tiếp từ PostgreSQL · Giá trị chuyển đổi nền tảng được tách biệt hoàn toàn với Học phí thực thu
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <AskAiButton
            label="Hỏi Copilot tóm tắt"
            prompt={`Tóm tắt hiệu quả quảng cáo Meta và TikTok từ ${dateFrom} đến ${dateTo}, so sánh chi tiêu, CTR, CPA, C3 và học phí thực thu.`}
          />
          <Link href={explorerLink({ level: 'campaign' })} className="btn btn-sm btn-ghost">
            Mở Quảng cáo →
          </Link>
          <Link href="/dashboard/marcom/bi" className="btn btn-sm btn-ghost">
            Báo cáo kinh doanh
          </Link>
          <Link href="/dashboard/marcom/sync" className="btn btn-sm btn-ghost">
            Đồng bộ dữ liệu
          </Link>
          <button type="button" className="btn btn-sm btn-primary" disabled={loading} onClick={() => void refresh()}>
            {loading ? 'Đang tải...' : 'Làm mới'}
          </button>
        </div>
      </div>

      {/* Global Controls */}
      <div className="v5-toolbar">
        <div className="v5-toolbar-group">
          <select
            aria-label="Overview platform filter"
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
            aria-label="Overview account filter"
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

      {/* KPI Strip — Compact Ads + Real EDURA Business Outcomes (no duplicate AI button clutter) */}
      {accountData?.comparisonCoverage && !accountData.comparisonCoverage.complete && (
        <div style={{ fontSize: '0.76rem', color: '#64748b', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 10px' }}>
          {accountData.comparisonCoverage.note}
        </div>
      )}
      <div className="v5-kpi-strip">
        {([
          ['spend', 'Chi tiêu'],
          ['reach', 'C1 (Reach)'],
          ['clicks', 'C2 (Click)'],
          ['impressions', 'Hiển thị'],
          ['ctr', 'CTR'],
          ['conversions', 'Chuyển đổi nền tảng'],
          ['cpa', 'CPA nền tảng'],
        ] as const).map(([mk, viLabel]) => {
          const def = METRIC_MAP[mk];
          const showDelta = compareRange && accountData?.comparisonCoverage?.complete !== false;
          return (
            <div key={mk} className="v5-kpi">
              <div className="v5-kpi-label">{viLabel}</div>
              <div className="v5-kpi-value">{formatMetricValue(mk, totals[mk] as number | null | undefined, currency, locale)}</div>
              {mk === 'reach' && <div style={{ fontSize: '0.68rem', color: '#64748b' }}>Chưa loại trùng người xem</div>}
              {showDelta && <DeltaBadge deltaPct={deltas[mk]?.deltaPct} higherIsBetter={def?.higherIsBetter ?? true} />}
            </div>
          );
        })}
      </div>

      {biSummary && (
        <section style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
              Kết quả kinh doanh thực tế EDURA (Google Sheets MKT &amp; Sale)
            </span>
            <Link href="/dashboard/marcom/bi" style={{ fontSize: '0.76rem', color: '#2563eb', fontWeight: 600 }}>
              Xem chi tiết phễu &amp; doanh thu →
            </Link>
          </div>
          <div className="v5-kpi-strip">
            {([
              ['c3', 'C3 (Contact MKT)', biSummary.c3],
              ['cost_per_c3', 'Giá C3', biSummary.cost_per_c3],
              ['l4', 'L4 (Lên lịch test)', biSummary.l4],
              ['l8', 'L8 (Đóng đủ HP)', biSummary.l8],
              ['collected_revenue', 'Học phí thực thu', biSummary.collected_revenue],
              ['pl_pct', 'Tỷ lệ PL', biSummary.pl_pct],
              ['business_roas', 'Business ROAS', biSummary.business_roas],
            ] as const).map(([mk, lbl, val]) => (
              <div key={mk} className="v5-kpi" style={{ background: '#fff' }}>
                <div className="v5-kpi-label">{lbl}</div>
                <div className="v5-kpi-value">{formatMetricValue(mk, val, 'VND', locale)}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main Trend Chart */}
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Biểu đồ xu hướng theo ngày</h2>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              {dateFrom} → {dateTo}
              {compareRange ? ` · Nét đứt: ${compareRange.from} → ${compareRange.to}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {TREND_METRICS.map((mk) => (
              <button
                key={mk}
                type="button"
                className={`btn btn-sm ${trendMetric === mk ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setTrendMetric(mk)}
              >
                {adsMetricLabel(mk, locale, true)}
              </button>
            ))}
          </div>
        </div>
        <TrendLineChart
          series={accountData?.timeSeries ?? []}
          comparisonSeries={accountData?.comparisonTimeSeries ?? []}
          metricKey={trendMetric}
          currency={currency}
          height={240}
        />
      </section>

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
