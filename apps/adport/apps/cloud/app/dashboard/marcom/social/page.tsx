import { headers } from 'next/headers';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { PageHeader } from '@/components/ui';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { listSocialChannels } from '@/lib/cloud/social-analytics';
import {
  getMarcomAnalyticsStatus,
  getMarcomSocialReport,
  marcomAnalyticsUrl,
  marcomTenantIdForOrganization,
} from '@/lib/marcom-analytics';
import { SocialAnalyticsView } from './social-analytics-view';

export const metadata = { title: 'Social Analytics · MarCom OS' };

export default async function MarcomSocialPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const tenant = await requireDashboardTenant();
  const params = await searchParams ?? {};
  const from = typeof params.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : '';
  const to = typeof params.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : '';

  const requestHeaders = await headers();
  const origin = marcomAnalyticsUrl(
    process.env.MARCOM_ANALYTICS_ORIGIN,
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'),
  );
  const status = await getMarcomAnalyticsStatus(origin);
  const mappedTenantId = marcomTenantIdForOrganization(tenant.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);

  const [socialReport, mcpConnections] = await Promise.all([
    status.state === 'ready'
      ? getMarcomSocialReport(origin, process.env.MARCOM_REPORTING_TOKEN, mappedTenantId, {
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
        })
      : Promise.resolve(null),
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
  ]);

  const liveSocialConnections = mcpConnections.filter(c => c.platform === 'tiktok_social');
  const channels = listSocialChannels();
  const canOperate = ['owner', 'admin', 'member'].includes(tenant.role);

  return (
    <main className="page">
      <PageHeader
        title="Social & Organic Analytics"
        description="Live TikTok Social organic profile and content performance, plus Facebook Pages and Instagram Business readiness."
        showDescription
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        <Link className="button secondary small" href="/dashboard/marcom">Overview</Link>
        <Link className="button secondary small" href="/dashboard/marcom/campaigns">Campaign Explorer</Link>
        <Link className="button secondary small" href="/dashboard/connections">Connections &amp; Sync</Link>
      </div>
      <SocialAnalyticsView
        organizationId={tenant.organizationId}
        canOperate={canOperate}
        channels={channels}
        liveSocialConnections={liveSocialConnections}
        socialReport={socialReport}
        filterFrom={from}
        filterTo={to}
      />
    </main>
  );
}
