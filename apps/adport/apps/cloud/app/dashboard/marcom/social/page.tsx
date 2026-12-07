import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { PageHeader } from '@/components/ui';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listSocialChannels } from '@/lib/cloud/social-analytics';
import { SocialAnalyticsView } from './social-analytics-view';

export const metadata = { title: 'Social Analytics · MarCom OS' };

export default async function MarcomSocialPage() {
  const tenant = await requireDashboardTenant();
  const channels = listSocialChannels();
  const canOperate = ['owner', 'admin', 'member'].includes(tenant.role);

  return (
    <main className="page">
      <PageHeader
        title="Social & Organic Analytics"
        description="Facebook Pages, Instagram Business, and TikTok Social organic insights and readiness."
        showDescription
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        <Link className="button secondary small" href="/dashboard/marcom">Overview</Link>
        <Link className="button secondary small" href="/dashboard/marcom/campaigns">Campaigns</Link>
        <Link className="button secondary small" href="/dashboard/connections">Connections</Link>
      </div>
      <SocialAnalyticsView
        organizationId={tenant.organizationId}
        canOperate={canOperate}
        channels={channels}
      />
    </main>
  );
}
