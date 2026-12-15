import { Shell } from '@/components/shell';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { countPendingOperations } from '@/lib/cloud/repository';
import { redirect } from 'next/navigation';
import { ProjectSwitcher } from '@/components/project-switcher';
import { ProductAnalytics } from '@/components/product-analytics';
import { getOrganizationEntitlement } from '@/lib/cloud/plans';
import { getOrganizationUsage } from '@/lib/cloud/usage';
import { SidebarPlanUsage } from '@/components/plan-usage';
import { headers } from 'next/headers';
import { REQUEST_PATH_HEADER, safeDashboardReturnPath } from '@/lib/return-path';
import { UpgradeProvider } from '@/components/upgrade-context';
import { upgradeBillingOptions } from '@/lib/cloud/billing-options';
import { isSingleUserMode, marcomAnalyticsUrl } from '@/lib/marcom-analytics';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const tenant = await requireDashboardTenant();
  const requestHeaders = await headers();
  const hostHeader = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host');
  const analyticsUrl = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN, hostHeader);
  const singleUserMode = isSingleUserMode(process.env.MARCOM_ANALYTICS_ORIGIN, hostHeader);
  if (!singleUserMode && !tenant.onboardingCompletedAt && !tenant.onboardingSkippedAt && ['owner', 'admin'].includes(tenant.role)) {
    const destination = safeDashboardReturnPath(requestHeaders.get(REQUEST_PATH_HEADER));
    if (!['/dashboard/billing', '/dashboard/preferences', '/dashboard/policies', '/dashboard/projects', '/dashboard/organization', '/dashboard/developer'].includes(new URL(destination, 'https://adport.invalid').pathname)) {
      redirect('/onboarding?return_to=' + encodeURIComponent(destination));
    }
  }
  const [pendingApprovals, entitlement, usage, mcpConns] = await Promise.all([
    countPendingOperations(tenant.organizationId),
    getOrganizationEntitlement(tenant.organizationId),
    getOrganizationUsage(tenant.organizationId),
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
  ]);
  const latestSyncIso = mcpConns
    .filter(c => c.platform === 'meta_ads' || c.platform === 'tiktok_ads')
    .map(c => c.syncState?.lastSyncAt)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1);
  const lastSyncLabel = latestSyncIso ? `${latestSyncIso.slice(11, 16)} UTC` : null;
  return (
    <UpgradeProvider value={{ planId: entitlement.plan.id, canManageBilling: tenant.organizationRole === 'owner', projectId: tenant.organizationId, billingOptions: upgradeBillingOptions(entitlement) }}>
    <Shell tenant={{ organizationName: tenant.organizationName, userName: tenant.userName, avatarUrl: tenant.userAvatarUrl,
      role: tenant.role, organizationRole: tenant.organizationRole, lastSyncLabel,
      projectSwitcher: singleUserMode ? undefined : <ProjectSwitcher projects={tenant.projects} currentProjectId={tenant.organizationId} />,
      planUsage: singleUserMode ? undefined : <SidebarPlanUsage plan={entitlement.plan} usage={usage} /> }} pendingApprovals={pendingApprovals}
      analyticsUrl={analyticsUrl} singleUserMode={singleUserMode}>
      {children}
      {singleUserMode ? null : <ProductAnalytics key={`${tenant.userId}:${tenant.organizationId}`} />}
    </Shell>
    </UpgradeProvider>
  );
}
