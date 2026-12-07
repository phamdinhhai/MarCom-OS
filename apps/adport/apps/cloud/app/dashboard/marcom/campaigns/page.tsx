import { headers } from 'next/headers';
import { DailyTrendChart } from '@/components/daily-trend-chart';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { ProviderLogo } from '@/components/logos';
import { PageHeader } from '@/components/ui';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import {
  getMarcomAdvertisingReport,
  getMarcomAnalyticsStatus,
  marcomAnalyticsUrl,
  marcomTenantIdForOrganization,
} from '@/lib/marcom-analytics';

export const metadata = { title: 'Campaign Explorer · MarCom OS' };

function isoDaysAgo(days: number): string {
  const now = new Date();
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatMoney(value: number | string | null | undefined, currency: string): string {
  if (value == null || value === '') return 'Unknown';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 'Unknown';
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(numeric);
}

function formatNumber(value: number | string | null | undefined): string {
  if (value == null || value === '') return 'Unknown';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 'Unknown';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(numeric);
}

function formatPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Unknown';
  return `${value.toFixed(2)}%`;
}

function formatRoas(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Unknown';
  return `${value.toFixed(2)}×`;
}

function formatDelta(current: number | null | undefined, previous: number | null | undefined): string | null {
  if (current == null || previous == null || !Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }
  const pct = ((current - previous) / previous) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% vs prior`;
}

export default async function MarcomCampaignsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireDashboardTenant();
  const requestHeaders = await headers();
  const origin = marcomAnalyticsUrl(
    process.env.MARCOM_ANALYTICS_ORIGIN,
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'),
  );
  const status = await getMarcomAnalyticsStatus(origin);
  const params = await searchParams ?? {};

  const today = isoDaysAgo(0);
  const defaultFrom = isoDaysAgo(29);
  const sourceType = typeof params.source_type === 'string' && ['live', 'provider_fixture', 'all'].includes(params.source_type)
    ? params.source_type
    : 'live';
  const from = typeof params.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.from)
    ? params.from
    : (sourceType === 'provider_fixture' ? '2026-12-01' : defaultFrom);
  const to = typeof params.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.to)
    ? params.to
    : (sourceType === 'provider_fixture' ? '2026-12-01' : today);
  const platform = typeof params.platform === 'string' ? params.platform.trim() : '';
  const account = typeof params.account === 'string' ? params.account.trim() : '';
  const search = typeof params.search === 'string' ? params.search.trim() : '';
  const compare = params.compare === '1';
  const level = typeof params.level === 'string' && ['campaign', 'adgroup', 'ad'].includes(params.level)
    ? params.level
    : 'campaign';

  const mappedTenantId = marcomTenantIdForOrganization(tenant.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);
  const [report, liveMcpConnections] = await Promise.all([
    status.state === 'ready'
      ? getMarcomAdvertisingReport(
          origin,
          process.env.MARCOM_REPORTING_TOKEN,
          mappedTenantId,
          from,
          to,
          {
            platform,
            account,
            search,
            sourceType: sourceType === 'all' ? '' : sourceType,
            compare,
          },
          10000,
        )
      : Promise.resolve(null),
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
  ]);

  const currency = report?.currency ?? 'VND';
  const dailyTrend = report?.daily_trend ?? [];
  const accountBreakdown = report?.account_breakdown ?? [];
  const campaignMetrics = report?.campaign_metrics ?? [];
  const adgroups = report?.adgroups ?? [];
  const ads = report?.ads ?? [];
  const syncLedger = report?.sync_ledger ?? [];
  const prev = report?.previous_totals ?? null;

  const liveProvidersInDb = new Set(
    (report?.platform_comparison ?? [])
      .filter(p => p.source_types.includes('live'))
      .map(p => p.provider),
  );
  const missingLivePlatforms = (['meta', 'tiktok', 'google'] as const).filter(p => !liveProvidersInDb.has(p));

  const exportParams = new URLSearchParams({
    from,
    to,
    ...(platform ? { platform } : {}),
    ...(account ? { account } : {}),
    ...(search ? { search } : {}),
    ...(sourceType !== 'all' ? { source_type: sourceType } : {}),
  });

  const buildUrl = (overrides: Record<string, string>) => {
    const q = new URLSearchParams({
      from,
      to,
      source_type: sourceType,
      level,
      ...(compare ? { compare: '1' } : {}),
      ...(platform ? { platform } : {}),
      ...(account ? { account } : {}),
      ...(search ? { search } : {}),
      ...overrides,
    });
    return `/dashboard/marcom/campaigns?${q.toString()}`;
  };

  // Fallback live snapshot banner only when Postgres live rows haven't been synced yet
  const fallbackLiveSnapshots = sourceType === 'live' && dailyTrend.length === 0
    ? liveMcpConnections.filter(c => c.platform !== 'tiktok_social' && c.lastLiveReport && c.lastLiveReport.rows.length > 0)
    : [];

  return (
    <main className="page">
      <PageHeader
        title="Campaign Explorer"
        description="Durable PostgreSQL advertising performance across Meta Ads, TikTok Ads, and Google Ads — daily charts, campaign/ad-group/ad breakdown, and CSV export."
        showDescription
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem', alignItems: 'center' }}>
        <Link className="button secondary small" href={`/dashboard/marcom?from=${from}&to=${to}`}>Overview</Link>
        <Link className="button secondary small" href="/dashboard/connections">Connections &amp; Live Sync</Link>
        <Link className="button secondary small" href="/dashboard/marcom/social">Social Analytics</Link>
        <Link className="button secondary small" href={`/dashboard/marcom/commerce?from=${from}&to=${to}`}>Commerce</Link>
        <Link className="button secondary small" href="/dashboard/marcom/attribution">Attribution</Link>
        <a
          className="button small"
          href={`/api/marcom/advertising/export?${exportParams.toString()}`}
          style={{ marginLeft: 'auto' }}
        >
          Export CSV
        </a>
      </div>

      {/* Explicit source coverage banner: missing platforms stay explicitly unknown, never coerced to 0 */}
      {sourceType === 'live' && missingLivePlatforms.length > 0 ? (
        <div
          style={{
            marginBottom: '1rem',
            padding: '0.7rem 1rem',
            borderRadius: '0.6rem',
            border: '1px solid var(--line-soft)',
            background: '#fbfbfc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap',
            fontSize: '0.84rem',
          }}
        >
          <div>
            <strong>Live source coverage:</strong>{' '}
            {liveProvidersInDb.size > 0
              ? `Persisted live in PostgreSQL: ${[...liveProvidersInDb].map(p => p.toUpperCase()).join(', ')}. `
              : 'No live provider data persisted in PostgreSQL yet. '}
            Missing live coverage (reported as <code>Unknown</code>, not 0):{' '}
            <strong>{missingLivePlatforms.map(p => p === 'meta' ? 'Meta Ads' : p === 'tiktok' ? 'TikTok Ads' : 'Google Ads').join(', ')}</strong>.
          </div>
          <Link className="button secondary small" href="/dashboard/connections">Connect missing platform</Link>
        </div>
      ) : null}

      {/* Filter Toolbar & KPI Overview */}
      <section className="card" aria-label="Advertising filters and overview">
        <div className="card-head">
          <div>
            <h2>Advertising Overview</h2>
            <p className="hint" style={{ margin: 0 }}>
              Backed by canonical PostgreSQL tables (<code>ad_performance_daily</code>, <code>ad_campaign_daily</code>, <code>ad_entity_performance</code>).
            </p>
          </div>
          <span className={`saas-pill ${sourceType === 'live' && dailyTrend.length > 0 ? 'live' : ''}`}>
            {sourceType === 'live' && dailyTrend.length > 0 ? '● Verified live (PostgreSQL)' : (report?.provenance ?? 'No report loaded')}
          </span>
        </div>

        <div className="card-body stack">
          {/* Quick window & provenance presets */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
            <Link className={`button small ${sourceType === 'live' ? '' : 'secondary'}`} href={buildUrl({ source_type: 'live', from: defaultFrom, to: today })}>
              Verified live (PostgreSQL)
            </Link>
            <Link className={`button small ${sourceType === 'provider_fixture' ? '' : 'secondary'}`} href={buildUrl({ source_type: 'provider_fixture', from: '2026-12-01', to: '2026-12-01' })}>
              Fixture sandbox
            </Link>
            <Link className={`button small ${sourceType === 'all' ? '' : 'secondary'}`} href={buildUrl({ source_type: 'all' })}>
              All sources
            </Link>
            <span style={{ width: 1, height: 18, background: 'var(--line-soft)', margin: '0 0.25rem' }} />
            <Link className="button secondary small" href={buildUrl({ from: isoDaysAgo(6), to: today, source_type: 'live' })}>7D</Link>
            <Link className="button secondary small" href={buildUrl({ from: isoDaysAgo(29), to: today, source_type: 'live' })}>30D</Link>
            <Link className="button secondary small" href={buildUrl({ from: isoDaysAgo(89), to: today, source_type: 'live' })}>90D</Link>
          </div>

          <form className="performance-toolbar" method="get" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
            <input type="hidden" name="source_type" value={sourceType} />
            <input type="hidden" name="level" value={level} />
            <label>
              From
              <input className="control-input" type="date" name="from" defaultValue={from} />
            </label>
            <label>
              To
              <input className="control-input" type="date" name="to" defaultValue={to} />
            </label>
            <label>
              Platform
              <select className="control-input" name="platform" defaultValue={platform}>
                <option value="">All platforms</option>
                <option value="tiktok">TikTok Ads</option>
                <option value="meta">Meta Ads</option>
                <option value="google">Google Ads</option>
              </select>
            </label>
            <label>
              Account
              <select className="control-input" name="account" defaultValue={account}>
                <option value="">All accounts ({accountBreakdown.length})</option>
                {accountBreakdown.map(acc => (
                  <option key={`${acc.provider}:${acc.account_id}`} value={acc.account_id}>
                    {acc.account_name} ({acc.account_id})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Search campaign / ad
              <input className="control-input" type="text" name="search" defaultValue={search} placeholder="Name or ID" />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', paddingBottom: '0.4rem' }}>
              <input type="checkbox" name="compare" value="1" defaultChecked={compare} />
              Compare prior period
            </label>
            <button className="button small" type="submit">Apply filters</button>
          </form>

          {status.state !== 'ready' ? <div className="error-callout" role="alert">{status.detail}</div> : null}
          {status.state === 'ready' && !report ? (
            <div className="error-callout" role="alert">Advertising reporting is unavailable for this workspace mapping.</div>
          ) : null}

          {report ? (
            <>
              <div className="metrics" aria-label="Advertising KPIs">
                <div className="metric">
                  <div className="metric-label">Spend</div>
                  <div className="metric-value">{formatMoney(report.totals.spend, currency)}</div>
                  {compare && formatDelta(report.totals.spend, prev?.spend) ? <div className="hint">{formatDelta(report.totals.spend, prev?.spend)}</div> : null}
                </div>
                <div className="metric">
                  <div className="metric-label">Impressions</div>
                  <div className="metric-value">{formatNumber(report.totals.impressions)}</div>
                  {compare && formatDelta(report.totals.impressions, prev?.impressions) ? <div className="hint">{formatDelta(report.totals.impressions, prev?.impressions)}</div> : null}
                </div>
                <div className="metric">
                  <div className="metric-label">Clicks</div>
                  <div className="metric-value">{formatNumber(report.totals.clicks)}</div>
                  {compare && formatDelta(report.totals.clicks, prev?.clicks) ? <div className="hint">{formatDelta(report.totals.clicks, prev?.clicks)}</div> : null}
                </div>
                <div className="metric">
                  <div className="metric-label">CTR</div>
                  <div className="metric-value">{formatPercent(report.totals.ctr)}</div>
                </div>
                <div className="metric">
                  <div className="metric-label">CPC</div>
                  <div className="metric-value">{formatMoney(report.totals.cpc, currency)}</div>
                </div>
                <div className="metric">
                  <div className="metric-label">CPM</div>
                  <div className="metric-value">{formatMoney(report.totals.cpm, currency)}</div>
                </div>
                <div className="metric">
                  <div className="metric-label">Platform Conversions</div>
                  <div className="metric-value">{formatNumber(report.totals.platform_conversions)}</div>
                  {compare && formatDelta(report.totals.platform_conversions, prev?.platform_conversions) ? <div className="hint">{formatDelta(report.totals.platform_conversions, prev?.platform_conversions)}</div> : null}
                </div>
                <div className="metric">
                  <div className="metric-label">Platform CPA</div>
                  <div className="metric-value">{formatMoney(report.totals.cpa, currency)}</div>
                </div>
                <div className="metric">
                  <div className="metric-label">Platform ROAS</div>
                  <div className="metric-value">{formatRoas(report.totals.roas)}</div>
                </div>
              </div>
              <p className="hint" style={{ margin: 0 }}>
                {report.period.from} → {report.period.to} · {currency} · {report.timezone}
                {compare && report.period.previous_from ? ` · Prior period: ${report.period.previous_from} → ${report.period.previous_to}` : ''}
                {' · '}Platform conversions reflect platform-reported attribution and remain strictly separate from verified settled revenue.
              </p>
            </>
          ) : null}
        </div>
      </section>

      {/* Daily Spend & Conversions Chart */}
      {report ? (
        <section className="card" aria-label="Daily spend and conversion trend" style={{ marginTop: '1rem' }}>
          <div className="card-head">
            <h2>Daily Spend &amp; Conversions Trend</h2>
            <span className="card-note">{dailyTrend.length} day(s) · Real advertiser/day rows</span>
          </div>
          <div className="card-body">
            <DailyTrendChart points={dailyTrend} currency={currency} />
          </div>
        </section>
      ) : null}

      {/* Fallback snapshot notice if Postgres live rows not yet populated */}
      {fallbackLiveSnapshots.length > 0 ? (
        <section className="card" style={{ marginTop: '1rem' }}>
          <div className="card-head">
            <h2>Live MCP Snapshot Available</h2>
            <span className="saas-pill">Pending PostgreSQL persistence</span>
          </div>
          <div className="card-body">
            <p className="hint" style={{ margin: 0 }}>
              A live MCP snapshot exists in the connection cache. Click <strong>Sync live data now</strong> on <Link href="/dashboard/connections">Connections</Link> to persist complete daily and campaign history into PostgreSQL.
            </p>
          </div>
        </section>
      ) : null}

      {/* Account Breakdown & Platform Comparison */}
      {report && accountBreakdown.length > 0 ? (
        <section className="card" aria-label="Account performance breakdown" style={{ marginTop: '1rem' }}>
          <div className="card-head">
            <h2>Account Performance Breakdown</h2>
            <span className="card-note">{accountBreakdown.length} account(s)</span>
          </div>
          <div className="card-body">
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Platform</th>
                    <th>Account</th>
                    <th>Timezone</th>
                    <th>Days</th>
                    <th>Spend</th>
                    <th>Impressions</th>
                    <th>Clicks</th>
                    <th>CTR</th>
                    <th>Conversions</th>
                    <th>CPA</th>
                  </tr>
                </thead>
                <tbody>
                  {accountBreakdown.map(acc => (
                    <tr key={`${acc.provider}:${acc.account_id}:${acc.source_type}`}>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                          <span className="saas-platform-badge-sm" aria-hidden="true"><ProviderLogo name={acc.provider} /></span>
                          {acc.provider === 'tiktok' ? 'TikTok Ads' : acc.provider === 'meta' ? 'Meta Ads' : acc.provider}
                        </span>
                      </td>
                      <td>
                        <Link href={buildUrl({ account: acc.account_id })}>
                          <strong>{acc.account_name}</strong>
                        </Link>
                        <div className="hint" style={{ margin: 0 }}><code>{acc.account_id}</code></div>
                      </td>
                      <td><code>{acc.source_timezone}</code></td>
                      <td>{acc.days}</td>
                      <td>{formatMoney(acc.spend, acc.currency)}</td>
                      <td>{formatNumber(acc.impressions)}</td>
                      <td>{formatNumber(acc.clicks)}</td>
                      <td>{formatPercent(acc.ctr)}</td>
                      <td>{formatNumber(acc.platform_conversions)}</td>
                      <td>{formatMoney(acc.cpa, acc.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}

      {/* Entity Performance Explorer: Campaigns | Ad Groups | Ads & Creatives */}
      {report ? (
        <section className="card" aria-label="Campaign, ad group, and ad explorer" style={{ marginTop: '1rem' }}>
          <div className="card-head">
            <div>
              <h2>Performance Explorer</h2>
              <p className="hint" style={{ margin: 0 }}>
                Switch between Campaigns (durable daily rollups), Ad Groups, and Ads / Creatives.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              <Link className={`button small ${level === 'campaign' ? '' : 'secondary'}`} href={buildUrl({ level: 'campaign' })}>
                Campaigns ({campaignMetrics.length})
              </Link>
              <Link className={`button small ${level === 'adgroup' ? '' : 'secondary'}`} href={buildUrl({ level: 'adgroup' })}>
                Ad Groups ({adgroups.length})
              </Link>
              <Link className={`button small ${level === 'ad' ? '' : 'secondary'}`} href={buildUrl({ level: 'ad' })}>
                Ads &amp; Creatives ({ads.length})
              </Link>
            </div>
          </div>
          <div className="card-body">
            {level === 'campaign' ? (
              campaignMetrics.length > 0 ? (
                <div style={{ overflowX: 'auto' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Account</th>
                        <th>Campaign Name</th>
                        <th>Days</th>
                        <th>Spend</th>
                        <th>Impressions</th>
                        <th>Clicks</th>
                        <th>CTR</th>
                        <th>CPC</th>
                        <th>Conversions</th>
                        <th>CPA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campaignMetrics.slice(0, 100).map(row => (
                        <tr key={`${row.provider}:${row.account_id}:${row.campaign_id}`}>
                          <td>{row.account_name}</td>
                          <td>
                            <strong>{row.campaign_name}</strong>
                            <div className="hint" style={{ margin: 0 }}><code>{row.campaign_id}</code></div>
                          </td>
                          <td>{row.days}</td>
                          <td>{formatMoney(row.spend, row.currency)}</td>
                          <td>{formatNumber(row.impressions)}</td>
                          <td>{formatNumber(row.clicks)}</td>
                          <td>{formatPercent(row.ctr)}</td>
                          <td>{formatMoney(row.cpc, row.currency)}</td>
                          <td>{formatNumber(row.platform_conversions)}</td>
                          <td>{formatMoney(row.cpa, row.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : report.campaigns.length > 0 ? (
                <div style={{ overflowX: 'auto' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Platform</th>
                        <th>Provenance</th>
                        <th>Account</th>
                        <th>Campaign ID</th>
                        <th>Campaign Name</th>
                        <th>Status</th>
                        <th>Last Synced</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.campaigns.map(campaign => (
                        <tr key={`${campaign.provider}:${campaign.asset_id}:${campaign.external_id}`}>
                          <td>{campaign.provider}</td>
                          <td>{campaign.source_type === 'provider_fixture' ? 'Provider fixture' : campaign.source_type === 'live' ? 'Verified live' : campaign.source_type}</td>
                          <td>{campaign.asset_id}</td>
                          <td><code>{campaign.external_id}</code></td>
                          <td>{campaign.source_label ?? 'Unnamed campaign'}</td>
                          <td>{campaign.source_status ?? 'Unknown'}</td>
                          <td>{campaign.ingested_at ? campaign.ingested_at.replace('T', ' ').slice(0, 19) : 'Unknown'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">No campaign daily performance rows match this filter in PostgreSQL.</p>
              )
            ) : level === 'adgroup' ? (
              adgroups.length > 0 ? (
                <div style={{ overflowX: 'auto' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Account</th>
                        <th>Ad Group</th>
                        <th>Campaign</th>
                        <th>Spend</th>
                        <th>Impressions</th>
                        <th>Clicks</th>
                        <th>CTR</th>
                        <th>Conversions</th>
                        <th>CPA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adgroups.map(row => (
                        <tr key={`${row.account_id}:${row.entity_id}`}>
                          <td>{row.account_name}</td>
                          <td><strong>{row.entity_name}</strong></td>
                          <td>{row.parent_campaign_name ?? '—'}</td>
                          <td>{formatMoney(row.spend, row.currency)}</td>
                          <td>{formatNumber(row.impressions)}</td>
                          <td>{formatNumber(row.clicks)}</td>
                          <td>{formatPercent(row.ctr)}</td>
                          <td>{formatNumber(row.platform_conversions)}</td>
                          <td>{formatMoney(row.cpa, row.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">No ad group performance rows synced for this filter.</p>
              )
            ) : ads.length > 0 ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Ad / Creative</th>
                      <th>Campaign</th>
                      <th>Spend</th>
                      <th>Impressions</th>
                      <th>Clicks</th>
                      <th>CTR</th>
                      <th>Conversions</th>
                      <th>CPA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ads.map(row => (
                      <tr key={`${row.account_id}:${row.entity_id}`}>
                        <td>{row.account_name}</td>
                        <td style={{ maxWidth: 360 }}>
                          <strong>{row.entity_name.slice(0, 140)}{row.entity_name.length > 140 ? '…' : ''}</strong>
                          <div className="hint" style={{ margin: 0 }}><code>{row.entity_id}</code></div>
                        </td>
                        <td>{row.parent_campaign_name ?? '—'}</td>
                        <td>{formatMoney(row.spend, row.currency)}</td>
                        <td>{formatNumber(row.impressions)}</td>
                        <td>{formatNumber(row.clicks)}</td>
                        <td>{formatPercent(row.ctr)}</td>
                        <td>{formatNumber(row.platform_conversions)}</td>
                        <td>{formatMoney(row.cpa, row.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty">No ad/creative performance rows synced for this filter.</p>
            )}
          </div>
        </section>
      ) : null}

      {/* Platform Comparison & Durable Sync History */}
      {report && report.platform_comparison.length > 0 ? (
        <section className="card" aria-label="Platform comparison" style={{ marginTop: '1rem' }}>
          <div className="card-head">
            <h2>Cross-Platform Comparison</h2>
            <span className="card-note">Meta Ads vs TikTok Ads vs Google Ads</span>
          </div>
          <div className="card-body">
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Platform</th>
                    <th>Provenance</th>
                    <th>Accounts</th>
                    <th>Campaigns</th>
                    <th>Spend</th>
                    <th>Impressions</th>
                    <th>Clicks</th>
                    <th>CTR</th>
                    <th>Conversions</th>
                    <th>CPA</th>
                    <th>Platform ROAS</th>
                  </tr>
                </thead>
                <tbody>
                  {report.platform_comparison.map(row => (
                    <tr key={row.provider}>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                          <span className="saas-platform-badge-sm" aria-hidden="true"><ProviderLogo name={row.provider} /></span>
                          <strong>{row.label}</strong>
                        </span>
                      </td>
                      <td>{row.source_types.map(s => (s === 'live' ? 'Verified live' : 'Provider fixture')).join(', ')}</td>
                      <td>{row.accounts}</td>
                      <td>{row.campaigns}</td>
                      <td>{formatMoney(row.spend, currency)}</td>
                      <td>{formatNumber(row.impressions)}</td>
                      <td>{formatNumber(row.clicks)}</td>
                      <td>{formatPercent(row.ctr)}</td>
                      <td>{formatNumber(row.platform_conversions)}</td>
                      <td>{formatMoney(row.cpa, currency)}</td>
                      <td>{formatRoas(row.roas)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}

      {syncLedger.length > 0 ? (
        <section className="card" aria-label="Durable PostgreSQL sync history" style={{ marginTop: '1rem' }}>
          <div className="card-head">
            <h2>Durable PostgreSQL Sync Ledger</h2>
            <span className="card-note">{syncLedger.length} recent job(s) · survives restarts</span>
          </div>
          <div className="card-body">
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Window</th>
                    <th>Status</th>
                    <th>Trigger</th>
                    <th>Daily Rows</th>
                    <th>Campaign/Day</th>
                    <th>Updated (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {syncLedger.slice(0, 8).map(job => (
                    <tr key={job.id}>
                      <td><strong>{job.provider}</strong></td>
                      <td>{job.window_start ?? '—'} → {job.window_end ?? '—'}</td>
                      <td><span className="saas-pill live">{job.status}</span></td>
                      <td>{String(job.metrics?.trigger ?? 'sync')}</td>
                      <td>{String(job.metrics?.daily_rows ?? job.metrics?.daily_changed ?? '—')}</td>
                      <td>{String(job.metrics?.campaign_daily_rows ?? job.metrics?.campaign_daily_changed ?? '—')}</td>
                      <td>{job.updated_at.replace('T', ' ').slice(0, 19)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
