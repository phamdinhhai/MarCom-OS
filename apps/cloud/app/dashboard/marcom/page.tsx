import { headers } from 'next/headers';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { PageHeader } from '@/components/ui';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { getMarcomAnalyticsStatus, marcomAnalyticsUrl } from '@/lib/marcom-analytics';

export const metadata = { title: 'MarCom Analytics' };

export default async function MarcomAnalyticsPage() {
  const tenant = await requireDashboardTenant();
  const requestHeaders = await headers();
  const origin = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN,
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'));
  const status = await getMarcomAnalyticsStatus(origin);
  return <main className="page">
    <PageHeader title="MarCom Analytics" description="Marketing and revenue reporting for this workspace." showDescription />
    <section className="card" aria-label="MarCom Analytics connection">
      <div className="card-head"><h2>Analytics bridge</h2><span className={`status ${status.state === 'ready' ? '' : status.state === 'unavailable' ? 'critical' : 'warn'}`}>{status.state.replace('_', ' ')}</span></div>
      <div className="card-body stack">
        <p>{status.detail}</p>
        <dl className="detail-list">
          <dt>Workspace</dt><dd>{tenant.organizationName}</dd>
          <dt>Authentication</dt><dd>Separate MarCom session</dd>
          <dt>Credentials</dt><dd>Never sent through this bridge</dd>
          <dt>Data contract</dt><dd>Reporting v1, provenance-aware</dd>
        </dl>
        {status.origin ? <a className="button" href={status.origin} target="_blank" rel="noopener noreferrer">Open MarCom Analytics</a> : <Link className="button secondary" href="/dashboard/organization">Configure service</Link>}
      </div>
    </section>
  </main>;
}
