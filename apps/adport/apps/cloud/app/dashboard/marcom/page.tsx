import { headers } from 'next/headers';
import { DailyTrendChart } from '@/components/daily-trend-chart';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { ProviderLogo } from '@/components/logos';
import { PageHeader } from '@/components/ui';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import {
  getMarcomAdvertisingReport,
  getMarcomAnalyticsReport,
  getMarcomAnalyticsStatus,
  getMarcomAudit,
  isSingleUserMode,
  marcomAnalyticsUrl,
  marcomTenantIdForOrganization,
} from '@/lib/marcom-analytics';
import { queryV5Ads, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { OverviewClient } from './overview-client';

export const metadata = { title: 'Overview' };

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export default async function MarcomAnalyticsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireDashboardTenant();
  const requestHeaders = await headers();
  const hostHeader = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host');

  // V5.0 Internal Single-User Meta & TikTok Ads Intelligence Overview
  if (isSingleUserMode(process.env.MARCOM_ANALYTICS_ORIGIN, hostHeader)) {
    const v5Config = resolveV5EngineConfig(tenant.organizationId, hostHeader);
    const range = resolveDatePreset('30d');
    let initialAccountData = null;
    let initialCampaignData = null;
    let initialAdData = null;
    let initialPlatformData = null;
    if (v5Config) {
      const base = {
        platforms: ['meta', 'tiktok'] as ['meta', 'tiktok'],
        dateRange: range,
        includeBusinessMetrics: false,
        includeTimeSeries: false,
      };
      [initialAccountData, initialCampaignData, initialAdData, initialPlatformData] = await Promise.all([
        queryV5Ads(v5Config, { ...base, entityLevel: 'account', groupBy: 'entity', pagination: { page: 1, pageSize: 20 } }).catch(() => null),
        queryV5Ads(v5Config, { ...base, entityLevel: 'campaign', groupBy: 'entity', pagination: { page: 1, pageSize: 10 } }).catch(() => null),
        queryV5Ads(v5Config, { ...base, entityLevel: 'ad', groupBy: 'entity', pagination: { page: 1, pageSize: 8 } }).catch(() => null),
        queryV5Ads(v5Config, { ...base, entityLevel: 'account', groupBy: 'platform', pagination: { page: 1, pageSize: 5 } }).catch(() => null),
      ]);
    }
    return (
      <OverviewClient
        initialAccountData={initialAccountData}
        initialCampaignData={initialCampaignData}
        initialAdData={initialAdData}
        initialPlatformData={initialPlatformData}
        initialFrom={range.from}
        initialTo={range.to}
      />
    );
  }

  const origin = marcomAnalyticsUrl(
    process.env.MARCOM_ANALYTICS_ORIGIN,
    hostHeader,
  );
  const status = await getMarcomAnalyticsStatus(origin);
  const params = await searchParams ?? {};
  const today = isoDaysAgo(0);
  const liveFrom = isoDaysAgo(29);
  const from = typeof params.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : today;
  const to = typeof params.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : from;
  const compare = params.compare === '1';
  const mappedTenantId = marcomTenantIdForOrganization(tenant.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);

  const [report, liveAdsReport] = await Promise.all([
    status.state === 'ready'
      ? getMarcomAnalyticsReport(origin, process.env.MARCOM_REPORTING_TOKEN, mappedTenantId, from, to, compare)
      : Promise.resolve(null),
    status.state === 'ready'
      ? getMarcomAdvertisingReport(
          origin,
          process.env.MARCOM_REPORTING_TOKEN,
          mappedTenantId,
          liveFrom,
          today,
          { sourceType: 'live', compare: true },
          10000,
        )
      : Promise.resolve(null),
  ]);

  const audit = params.audit === '1' && status.state === 'ready'
    ? await getMarcomAudit(
        origin,
        process.env.MARCOM_REPORTING_TOKEN,
        mappedTenantId,
        process.env.MARCOM_AUDIT_CONNECTION_ID,
        process.env.MARCOM_AUDIT_ACCOUNT_ID,
        from,
      )
    : null;

  const money = (value: number | null | undefined, currency = report?.currency ?? 'VND') =>
    value == null ? 'Unknown' : new Intl.NumberFormat('vi-VN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
  const num = (value: number | null | undefined) =>
    value == null ? 'Unknown' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
  const metric = (key: string) => report?.period.current[key] ?? null;

  const hasLiveAds = Boolean(liveAdsReport && (liveAdsReport.daily_trend?.length ?? 0) > 0);
  const liveCurrency = liveAdsReport?.currency ?? 'VND';

  return (
    <main className="page">
      <PageHeader title="MarCom Analytics" description="Durable live marketing performance and workspace revenue reporting." showDescription />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        <Link className="button secondary small" href={`/dashboard/marcom/campaigns?from=${liveFrom}&to=${today}&source_type=live`}>Campaign Explorer</Link>
        <Link className="button secondary small" href="/dashboard/marcom/social">Social Analytics</Link>
        <Link className="button secondary small" href="/dashboard/marcom/commerce">Commerce</Link>
        <Link className="button secondary small" href="/dashboard/marcom/attribution">Attribution</Link>
        <Link className="button secondary small" href="/dashboard/connections">Connections &amp; Sync</Link>
        {hasLiveAds ? (
          <a
            className="button small"
            href={`/api/marcom/advertising/export?from=${liveFrom}&to=${today}&source_type=live`}
            style={{ marginLeft: 'auto' }}
          >
            Export Live CSV
          </a>
        ) : null}
      </div>

      {/* Durable PostgreSQL Live Advertising Overview */}
      {hasLiveAds && liveAdsReport ? (
        <section className="card" aria-label="Live connected platforms overview" style={{ marginBottom: '1rem' }}>
          <div className="card-head">
            <div>
              <h2>Live Advertising Overview (PostgreSQL · 30D)</h2>
              <p className="hint" style={{ margin: 0 }}>
                Durable live data persisted in MarCom Data Engine ({liveFrom} → {today}) · Missing live sources (Meta Ads, Google Ads, Commerce) are not coerced to 0.
              </p>
            </div>
            <span className="saas-pill live">● Verified live (PostgreSQL)</span>
          </div>
          <div className="card-body stack">
            <div className="metrics">
              <div className="metric"><div className="metric-label">Live Spend (30D)</div><div className="metric-value">{money(liveAdsReport.totals.spend, liveCurrency)}</div></div>
              <div className="metric"><div className="metric-label">Impressions</div><div className="metric-value">{num(liveAdsReport.totals.impressions)}</div></div>
              <div className="metric"><div className="metric-label">Clicks</div><div className="metric-value">{num(liveAdsReport.totals.clicks)}</div></div>
              <div className="metric"><div className="metric-label">Platform Conversions</div><div className="metric-value">{num(liveAdsReport.totals.platform_conversions)}</div></div>
              <div className="metric"><div className="metric-label">Avg CPA</div><div className="metric-value">{money(liveAdsReport.totals.cpa, liveCurrency)}</div></div>
            </div>

            <DailyTrendChart points={liveAdsReport.daily_trend ?? []} currency={liveCurrency} height={175} />

            {(liveAdsReport.account_breakdown?.length ?? 0) > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                {liveAdsReport.account_breakdown!.map(acc => (
                  <Link
                    key={`${acc.provider}:${acc.account_id}`}
                    href={`/dashboard/marcom/campaigns?from=${liveFrom}&to=${today}&source_type=live&account=${encodeURIComponent(acc.account_id)}`}
                    className="saas-pill"
                    style={{ textDecoration: 'none' }}
                  >
                    <span className="saas-platform-badge-sm" aria-hidden="true" style={{ width: 16, height: 16 }}>
                      <ProviderLogo name={acc.provider} />
                    </span>
                    <strong>{acc.account_name}</strong>: {money(acc.spend, acc.currency)}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="card" aria-label="MarCom reporting">
        <div className="card-head">
          <h2>Business Overview (Canonical Revenue &amp; Diagnostics)</h2>
          <span className="card-note">{report?.provenance ?? 'No report loaded'}</span>
        </div>
        <div className="card-body stack">
          <form className="performance-toolbar" method="get">
            <label>From <input className="control-input" type="date" name="from" defaultValue={from} /></label>
            <label>To <input className="control-input" type="date" name="to" defaultValue={to} /></label>
            <label><input type="checkbox" name="compare" value="1" defaultChecked={compare} /> Previous period</label>
            <button className="button small" type="submit">Apply</button>
          </form>
          {status.state !== 'ready' ? <div className="error-callout" role="alert">{status.detail}</div> : null}
          {status.state === 'ready' && !report ? <div className="error-callout" role="alert">Reporting data is unavailable for this server-side workspace mapping.</div> : null}
          {report ? (
            <>
              <div className="metrics" aria-label="Business metrics">
                <div className="metric"><div className="metric-label">Ad spend (CSV)</div><div className="metric-value">{money(metric('spend'))}</div></div>
                <div className="metric"><div className="metric-label">Net revenue</div><div className="metric-value">{money(metric('net_revenue'))}</div></div>
                <div className="metric"><div className="metric-label">MER</div><div className="metric-value">{metric('mer') == null ? 'Unknown' : `${metric('mer')!.toFixed(2)}×`}</div></div>
                <div className="metric"><div className="metric-label">Contribution profit</div><div className="metric-value">{money(metric('contribution_profit'))}</div></div>
              </div>
              <p className="hint">{report.period.from} → {report.period.to} · {report.currency} · {report.timezone} · {report.completeness.complete ? 'Complete period' : 'Partial or unknown inputs'}</p>
              <div className="dashboard-grid">
                <section className="card"><div className="card-head"><h3>Revenue and spend trend</h3></div><div className="card-body">{report.trends.length ? <div className="stack">{report.trends.map(point => <div key={point.date} className="connection-top"><span>{point.date}</span><span>{money(point.revenue)} · {money(point.spend)}</span></div>)}</div> : <p className="empty">No daily trend rows for this period.</p>}</div></section>
                <section className="card"><div className="card-head"><h3>Advertising spend</h3></div><div className="card-body">{report.spend_breakdown.length ? <div className="stack">{report.spend_breakdown.map(item => <div key={item.channel} className="connection-top"><span>{item.channel}</span><strong>{money(item.value)}</strong></div>)}</div> : <p className="empty">No advertising spend recorded for this period.</p>}</div></section>
                <section className="card"><div className="card-head"><h3>Revenue by sales channel</h3></div><div className="card-body">{report.revenue_breakdown.length ? <div className="stack">{report.revenue_breakdown.map(item => <div key={item.channel} className="connection-top"><span>{item.channel}</span><strong>{money(item.value)}</strong></div>)}</div> : <p className="empty">No sales channel revenue recorded for this period.</p>}</div></section>
              </div>
              {compare && report.period.previous ? <section className="card"><div className="card-head"><h3>Previous period</h3></div><div className="card-body"><p>{report.period.previous_from} → {report.period.previous_to}</p><p>Revenue {money(report.period.previous.net_revenue)} · MER {report.period.previous.mer == null ? 'Unknown' : `${report.period.previous.mer.toFixed(2)}×`} · Contribution {money(report.period.previous.contribution_profit)}</p></div></section> : null}
              <section className="card">
                <div className="card-head"><h3>Marketing Audit</h3><span className="card-note">Read-only Claude Ads diagnostics</span></div>
                <div className="card-body stack">
                  {params.audit === '1' && !audit ? <div className="error-callout" role="alert">Marketing audit data is unavailable for the configured account or date.</div> : null}
                  {!audit ? <Link className="button secondary small" href={`?from=${from}&to=${to}&${compare ? 'compare=1&' : ''}audit=1`}>Run audit</Link> : (
                    <>
                      <p>{audit.provenance} · Coverage {Math.round(audit.coverage * 100)}% · {audit.status.replace('_', ' ')}</p>
                      <p>Health score: {audit.health_score == null ? 'Insufficient data' : audit.health_score}</p>
                      {audit.anomalies.length ? <ul>{audit.anomalies.map(item => <li key={item}>{item}</li>)}</ul> : null}
                      {audit.recommendations.length ? <ul>{audit.recommendations.map(item => <li key={item}>{item}</li>)}</ul> : null}
                    </>
                  )}
                </div>
              </section>
            </>
          ) : null}
        </div>
      </section>

      <section className="card" aria-label="MarCom Analytics connection">
        <div className="card-head"><h2>Analytics bridge</h2><span className={`status ${status.state === 'ready' ? '' : status.state === 'unavailable' ? 'critical' : 'warn'}`}>{status.state.replace('_', ' ')}</span></div>
        <div className="card-body stack">
          <p>{status.detail}</p>
          <dl className="detail-list">
            <dt>Workspace</dt><dd>{tenant.organizationName}</dd>
            <dt>MarCom tenant mapping</dt><dd>{mappedTenantId ? 'Configured server-side' : 'Not configured'}</dd>
            <dt>Authentication</dt><dd>Separate MarCom session</dd>
            <dt>Credentials</dt><dd>Never sent through this bridge</dd>
            <dt>Data contract</dt><dd>Reporting v1, provenance-aware</dd>
          </dl>
          {status.origin ? <a className="button" href={status.origin} target="_blank" rel="noopener noreferrer">Open MarCom Analytics</a> : <Link className="button secondary" href="/dashboard/connections">View connections</Link>}
        </div>
      </section>
    </main>
  );
}
