import { headers } from 'next/headers';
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

const DEFAULT_FIXTURE_DATE = '2026-12-01';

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
  const from = typeof params.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : DEFAULT_FIXTURE_DATE;
  const to = typeof params.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : from;
  const platform = typeof params.platform === 'string' ? params.platform.trim() : '';
  const account = typeof params.account === 'string' ? params.account.trim() : '';
  const search = typeof params.search === 'string' ? params.search.trim() : '';

  const mappedTenantId = marcomTenantIdForOrganization(tenant.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);
  const [report, liveMcpConnections] = await Promise.all([
    status.state === 'ready'
      ? getMarcomAdvertisingReport(
          origin,
          process.env.MARCOM_REPORTING_TOKEN,
          mappedTenantId,
          from,
          to,
          { platform, account, search },
        )
      : Promise.resolve(null),
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
  ]);
  const liveSnapshots = liveMcpConnections.filter(
    conn => conn.platform !== 'tiktok_social' && conn.lastLiveReport && conn.lastLiveReport.rows.length > 0,
  );

  const currency = report?.currency ?? 'VND';

  return (
    <main className="page">
      <PageHeader
        title="Campaign Explorer"
        description="Meta Ads, TikTok Ads, and Google Ads campaign performance and platform comparison."
        showDescription
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        <Link className="button secondary small" href={`/dashboard/marcom?from=${from}&to=${to}`}>Overview</Link>
        <Link className="button secondary small" href="/dashboard/connections">Connections &amp; Live Sync</Link>
        <Link className="button secondary small" href="/dashboard/marcom/social">Social Analytics</Link>
        <Link className="button secondary small" href={`/dashboard/marcom/commerce?from=${from}&to=${to}`}>Commerce</Link>
        <Link className="button secondary small" href="/dashboard/marcom/attribution">Attribution</Link>
      </div>

      {liveSnapshots.length > 0 ? (
        <section className="card" aria-label="Live MCP campaign snapshots" style={{ marginBottom: '1.25rem' }}>
          <div className="card-head">
            <div>
              <h2>Live Platform Data (Official MCP)</h2>
              <p className="hint">Real campaign performance synced directly from your authorized live MCP connection(s) — strictly separated from fixture data below.</p>
            </div>
            <span className="saas-pill live">● Verified live</span>
          </div>
          <div className="card-body stack">
            {liveSnapshots.map(conn => {
              const snap = conn.lastLiveReport!;
              const totals = snap.totals;
              const liveCurrency = totals?.currency ?? 'VND';
              const hasStructured = snap.rows.length > 0 && ('campaign_name' in snap.rows[0]! || 'spend' in snap.rows[0]!);
              return (
                <div key={conn.id} className="stack" style={{ gap: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <span className="saas-platform-badge-sm" aria-hidden="true">
                        <ProviderLogo name={conn.platform} />
                      </span>
                      <div>
                        <strong>{conn.label}</strong>
                        <p className="hint" style={{ margin: 0 }}>
                          {snap.advertiserLabel ?? snap.advertiserId} · {snap.from} → {snap.to} · Synced {snap.fetchedAt.replace('T', ' ').slice(0, 16)} UTC
                        </p>
                      </div>
                    </div>
                    <Link className="button secondary small" href="/dashboard/connections">Manage sync</Link>
                  </div>

                  {totals ? (
                    <div className="metrics" aria-label="Live MCP KPIs">
                      <div className="metric"><div className="metric-label">Live Spend</div><div className="metric-value">{formatMoney(totals.spend, liveCurrency)}</div></div>
                      <div className="metric"><div className="metric-label">Impressions</div><div className="metric-value">{formatNumber(totals.impressions)}</div></div>
                      <div className="metric"><div className="metric-label">Clicks</div><div className="metric-value">{formatNumber(totals.clicks)}</div></div>
                      <div className="metric"><div className="metric-label">CTR</div><div className="metric-value">{formatPercent(totals.ctr)}</div></div>
                      <div className="metric"><div className="metric-label">CPC</div><div className="metric-value">{formatMoney(totals.cpc, liveCurrency)}</div></div>
                      <div className="metric"><div className="metric-label">CPM</div><div className="metric-value">{formatMoney(totals.cpm, liveCurrency)}</div></div>
                      <div className="metric"><div className="metric-label">Conversions</div><div className="metric-value">{formatNumber(totals.conversions)}</div></div>
                      <div className="metric"><div className="metric-label">Avg CPA</div><div className="metric-value">{formatMoney(totals.cpa, liveCurrency)}</div></div>
                    </div>
                  ) : null}

                  {snap.accountSummaries && snap.accountSummaries.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                      {snap.accountSummaries.filter(a => (a.spend ?? 0) > 0 || (a.impressions ?? 0) > 0).map(acc => (
                        <span key={acc.id} className="saas-pill">
                          <strong>{acc.name}</strong>: {formatMoney(acc.spend, acc.currency ?? liveCurrency)} ({formatNumber(acc.conversions)} conv.)
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <div style={{ overflowX: 'auto' }}>
                    {hasStructured ? (
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Account</th>
                            <th>Campaign Name</th>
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
                          {snap.rows.slice(0, 40).map((row, i) => (
                            <tr key={`${String(row.campaign_id ?? i)}:${i}`}>
                              <td>{String(row.account_name ?? row.advertiser_id ?? '—')}</td>
                              <td><strong>{String(row.campaign_name ?? row.campaign_id ?? 'Unnamed')}</strong></td>
                              <td>{formatMoney(row.spend as number | string | null, String(row.currency ?? liveCurrency))}</td>
                              <td>{formatNumber(row.impressions as number | string | null)}</td>
                              <td>{formatNumber(row.clicks as number | string | null)}</td>
                              <td>{formatPercent(typeof row.ctr === 'number' ? row.ctr : Number(row.ctr))}</td>
                              <td>{formatMoney(row.cpc as number | string | null, String(row.currency ?? liveCurrency))}</td>
                              <td>{formatNumber((row.conversion ?? row.conversions) as number | string | null)}</td>
                              <td>{formatMoney(row.cost_per_conversion as number | string | null, String(row.currency ?? liveCurrency))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <table className="table">
                        <thead>
                          <tr>{[...new Set(snap.rows.flatMap(r => Object.keys(r)))].slice(0, 10).map(c => <th key={c}>{c}</th>)}</tr>
                        </thead>
                        <tbody>
                          {snap.rows.slice(0, 20).map((row, i) => (
                            <tr key={i}>{[...new Set(snap.rows.flatMap(r => Object.keys(r)))].slice(0, 10).map(c => <td key={c}>{row[c] == null ? '—' : String(row[c])}</td>)}</tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="card" aria-label="Advertising filters and overview">
        <div className="card-head">
          <h2>Advertising Overview</h2>
          <span className="card-note">{report?.provenance ?? 'No report loaded'}</span>
        </div>
        <div className="card-body stack">
          <form className="performance-toolbar" method="get" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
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
                <option value="meta">Meta Ads</option>
                <option value="tiktok">TikTok Ads</option>
                <option value="google">Google Ads</option>
              </select>
            </label>
            <label>
              Account ID
              <input className="control-input" type="text" name="account" defaultValue={account} placeholder="Optional" />
            </label>
            <label>
              Search campaign
              <input className="control-input" type="text" name="search" defaultValue={search} placeholder="Name or ID" />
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
                <div className="metric"><div className="metric-label">Spend</div><div className="metric-value">{formatMoney(report.totals.spend, currency)}</div></div>
                <div className="metric"><div className="metric-label">Impressions</div><div className="metric-value">{formatNumber(report.totals.impressions)}</div></div>
                <div className="metric"><div className="metric-label">Clicks</div><div className="metric-value">{formatNumber(report.totals.clicks)}</div></div>
                <div className="metric"><div className="metric-label">CTR</div><div className="metric-value">{formatPercent(report.totals.ctr)}</div></div>
                <div className="metric"><div className="metric-label">CPC</div><div className="metric-value">{formatMoney(report.totals.cpc, currency)}</div></div>
                <div className="metric"><div className="metric-label">CPM</div><div className="metric-value">{formatMoney(report.totals.cpm, currency)}</div></div>
                <div className="metric"><div className="metric-label">Platform conversions</div><div className="metric-value">{formatNumber(report.totals.platform_conversions)}</div></div>
                <div className="metric"><div className="metric-label">Platform ROAS</div><div className="metric-value">{formatRoas(report.totals.roas)}</div></div>
                <div className="metric"><div className="metric-label">Platform CPA</div><div className="metric-value">{formatMoney(report.totals.cpa, currency)}</div></div>
              </div>
              <p className="hint">
                {report.period.from} → {report.period.to} · {currency} · {report.timezone} · Platform conversions and ROAS reflect platform-reported attribution and remain separate from canonical order revenue.
              </p>
            </>
          ) : null}
        </div>
      </section>

      {report ? (
        <>
          <section className="card" aria-label="Platform comparison" style={{ marginTop: '1rem' }}>
            <div className="card-head">
              <h2>Platform Performance Comparison</h2>
              <span className="card-note">Meta Ads vs TikTok Ads vs Google Ads</span>
            </div>
            <div className="card-body">
              {report.platform_comparison.length ? (
                <div style={{ overflowX: 'auto' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Platform</th>
                        <th>Accounts</th>
                        <th>Campaigns</th>
                        <th>Spend</th>
                        <th>Impressions</th>
                        <th>Clicks</th>
                        <th>CTR</th>
                        <th>CPC</th>
                        <th>Conversions</th>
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
                          <td>{row.accounts}</td>
                          <td>{row.campaigns}</td>
                          <td>{formatMoney(row.spend, currency)}</td>
                          <td>{formatNumber(row.impressions)}</td>
                          <td>{formatNumber(row.clicks)}</td>
                          <td>{formatPercent(row.ctr)}</td>
                          <td>{formatMoney(row.cpc, currency)}</td>
                          <td>{formatNumber(row.platform_conversions)}</td>
                          <td>{formatRoas(row.roas)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">No platform advertising metrics recorded for this period.</p>
              )}
            </div>
          </section>

          <section className="card" aria-label="Synced campaigns" style={{ marginTop: '1rem' }}>
            <div className="card-head">
              <h2>Synced Campaigns</h2>
              <span className="card-note">{report.campaigns.length} campaign(s)</span>
            </div>
            <div className="card-body">
              {report.campaigns.length ? (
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
                          <td>{campaign.source_type === 'provider_fixture' ? 'Provider fixture' : campaign.source_type}</td>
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
                <p className="empty">No synced campaigns match this filter.</p>
              )}
            </div>
          </section>

          <section className="card" aria-label="Daily advertising breakdown" style={{ marginTop: '1rem' }}>
            <div className="card-head">
              <h2>Daily Performance Breakdown</h2>
              <span className="card-note">{report.daily_rows.length} row(s)</span>
            </div>
            <div className="card-body">
              {report.daily_rows.length ? (
                <div style={{ overflowX: 'auto' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Platform</th>
                        <th>Account</th>
                        <th>Provenance</th>
                        <th>Spend</th>
                        <th>Impressions</th>
                        <th>Clicks</th>
                        <th>CTR</th>
                        <th>CPC</th>
                        <th>CPM</th>
                        <th>Conv.</th>
                        <th>Value</th>
                        <th>ROAS</th>
                        <th>CPA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.daily_rows.map((row, idx) => (
                        <tr key={`${row.report_date}:${row.provider}:${row.account_id}:${idx}`}>
                          <td>{row.report_date}</td>
                          <td>{row.provider}</td>
                          <td>{row.account_id}</td>
                          <td>{row.source_type === 'provider_fixture' ? 'Provider fixture' : row.source_type}</td>
                          <td>{formatMoney(row.spend, row.currency ?? currency)}</td>
                          <td>{formatNumber(row.impressions)}</td>
                          <td>{formatNumber(row.clicks)}</td>
                          <td>{row.ctr ?? 'Unknown'}</td>
                          <td>{row.cpc ?? 'Unknown'}</td>
                          <td>{row.cpm ?? 'Unknown'}</td>
                          <td>{formatNumber(row.platform_conversions)}</td>
                          <td>{formatMoney(row.platform_value, row.currency ?? currency)}</td>
                          <td>{row.roas ?? 'Unknown'}</td>
                          <td>{row.cpa ?? 'Unknown'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">No daily advertising rows recorded for this period.</p>
              )}
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
