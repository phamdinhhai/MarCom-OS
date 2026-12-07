import { headers } from 'next/headers';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { PageHeader } from '@/components/ui';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { getMarcomAnalyticsStatus, getMarcomAttributionReport, marcomAnalyticsUrl, marcomTenantIdForOrganization } from '@/lib/marcom-analytics';

export const metadata = { title: 'MarCom Attribution' };

export default async function MarcomAttributionPage() {
  const tenant = await requireDashboardTenant();
  const requestHeaders = await headers();
  const origin = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN,
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'));
  const status = await getMarcomAnalyticsStatus(origin);
  const mappedTenantId = marcomTenantIdForOrganization(tenant.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);
  const report = status.state === 'ready' ? await getMarcomAttributionReport(origin, process.env.MARCOM_REPORTING_TOKEN, mappedTenantId) : null;
  const money = (value: number | null | undefined) => value == null ? 'Unknown' : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: report?.currency ?? 'VND', maximumFractionDigits: 0 }).format(value);
  return <main className="page">
    <PageHeader title="Attribution" description="Exact first-party order references with unattributed revenue preserved." showDescription />
    <p><Link className="button secondary small" href="/dashboard/marcom">Business overview</Link></p>
    <section className="card" aria-label="Attribution reporting">
      <div className="card-head"><h2>Attribution runs</h2><span className="card-note">{report?.provenance ?? 'No report loaded'}</span></div>
      <div className="card-body">
        {status.state !== 'ready' ? <div className="error-callout" role="alert">{status.detail}</div> : null}
        {status.state === 'ready' && !report ? <div className="error-callout" role="alert">Attribution reporting is unavailable for this workspace mapping.</div> : null}
        {report ? (report.rows.length ? <div className="table-wrap"><table><thead><tr><th>Model</th><th>Run</th><th>Currency</th><th>Allocated revenue</th><th>Unattributed revenue</th><th>Orders</th><th>Last run</th></tr></thead><tbody>{report.rows.map(row => <tr key={`${row.model_version}:${row.run_id}`}><td>{row.model_version}</td><td>{row.run_id}</td><td>{row.currency}</td><td>{money(row.allocated_revenue)}</td><td>{money(row.unattributed_revenue)}</td><td>{row.order_rows}</td><td>{row.last_run_at}</td></tr>)}</tbody></table></div> : <p className="empty">No attribution run is available. Ingest approved CRM or n8n events, then execute the deterministic attribution worker.</p>) : null}
      </div>
    </section>
  </main>;
}
