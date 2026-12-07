import { headers } from 'next/headers';
import { PageHeader } from '@/components/ui';
import { SuccessToast } from '@/components/toast';
import { canAdminister, requireDashboardTenant } from '@/lib/cloud/dashboard';
import { providerLabel, usesAdAccountSlot } from '@/lib/cloud/providers';
import { listConnections } from '@/lib/cloud/repository';
import { ProviderConnections } from './provider-connections';
import { connectionView, platformOptions } from './connection-view';
import { isSyntheticReviewer } from '@/lib/cloud/synthetic-reviewer';
import { SyntheticReviewer } from '@/components/synthetic-reviewer';
import { CommerceProviderCatalog } from './commerce-provider-catalog';
import { ConnectionWizard } from './connection-wizard';
import { MarcomAdsOperations } from './marcom-ads-operations';
import { McpProviderCatalog } from './mcp-provider-catalog';
import { ZaloChannelCatalog } from './zalo-channel-catalog';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import {
  listApprovedMcpEndpointsForOrganization,
  listOfficialMcpProviderMethods,
  type ApprovedMcpEndpointSummary,
} from '@/lib/cloud/mcp-operations';
import { listZaloCatalogForOrganization } from '@/lib/cloud/zalo-catalog';
import { getMarcomAnalyticsStatus, getMarcomConnectionHealth, marcomAnalyticsUrl, marcomTenantIdForOrganization } from '@/lib/marcom-analytics';

export const metadata = { title: 'Platforms' };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const tenant = await requireDashboardTenant();
  if (isSyntheticReviewer(tenant.organizationId)) return <SyntheticReviewer tenant={tenant} />;
  const [connections, params] = await Promise.all([listConnections(tenant.organizationId, tenant.userId), searchParams]);
  const requestHeaders = await headers();
  const origin = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN,
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'));
  const mappedTenantId = marcomTenantIdForOrganization(tenant.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);
  const analyticsStatus = await getMarcomAnalyticsStatus(origin);
  const connectionHealth = analyticsStatus.state === 'ready'
    ? await getMarcomConnectionHealth(origin, process.env.MARCOM_REPORTING_TOKEN, mappedTenantId)
    : null;
  const directActionsEnabled = Boolean(
    analyticsStatus.state === 'ready'
    && origin
    && mappedTenantId
    && process.env.MARCOM_REPORTING_TOKEN
    && process.env.MARCOM_DIRECT_READ_TOKEN,
  );
  let zaloCatalog;
  try {
    zaloCatalog = listZaloCatalogForOrganization(tenant.organizationId);
  } catch {
    zaloCatalog = listZaloCatalogForOrganization(tenant.organizationId, {});
  }
  let mcpEndpoints: ApprovedMcpEndpointSummary[] = [];
  try {
    mcpEndpoints = listApprovedMcpEndpointsForOrganization(tenant.organizationId);
  } catch {
    mcpEndpoints = [];
  }
  const officialMcpMethods = listOfficialMcpProviderMethods();
  const savedMcpConnections = await listStoredMcpConnections(tenant.organizationId).catch(() => []);
  const adOauthProviders = platformOptions(tenant.organizationId, 'advertising');
  const oauthMap = Object.fromEntries(adOauthProviders.map(item => [item.id, item.available]));
  const canOperate = ['owner', 'admin', 'member'].includes(tenant.role);
  return (
    <main className="page">
      <PageHeader
        title="Connection Center"
        description="Connect Meta Ads, TikTok Ads, TikTok Social, Official & Community MCP servers, Commerce, and Zalo."
        showDescription
      />
      <div className="stack" style={{ marginBottom: '0.9rem' }}>
        <SuccessToast message={params.connected ? `${providerLabel(params.connected)} connected.` : undefined} />
        {params.error ? <div className="error-callout" role="alert" style={{ marginBottom: 0 }}>{params.error}</div> : null}
      </div>
      <ConnectionWizard
        organizationId={tenant.organizationId}
        canManage={canAdminister(tenant)}
        canOperate={canOperate}
        oauthAvailability={oauthMap}
        initialMcpConnections={savedMcpConnections}
      />
      <ProviderConnections
        organizationId={tenant.organizationId}
        projectName={tenant.organizationName}
        canManage={canAdminister(tenant)}
        connections={connections.filter(connection => usesAdAccountSlot(connection.provider)).map(connectionView)}
        oauthProviders={adOauthProviders}
      />
      <MarcomAdsOperations
        organizationId={tenant.organizationId}
        canManage={canAdminister(tenant)}
        canOperate={canOperate}
        health={connectionHealth}
        engineReady={analyticsStatus.state === 'ready' && Boolean(mappedTenantId) && Boolean(process.env.MARCOM_REPORTING_TOKEN)}
      />
      <McpProviderCatalog
        organizationId={tenant.organizationId}
        canOperate={canOperate}
        endpoints={mcpEndpoints}
        officialMethods={officialMcpMethods}
      />
      <CommerceProviderCatalog
        organizationId={tenant.organizationId}
        canManage={canAdminister(tenant)}
        canOperate={canOperate}
        health={connectionHealth}
        analyticsOrigin={analyticsStatus.origin}
        directActionsEnabled={directActionsEnabled}
      />
      <ZaloChannelCatalog
        organizationId={tenant.organizationId}
        canManage={canAdminister(tenant)}
        canOperate={canOperate}
        catalog={zaloCatalog}
      />
    </main>
  );
}
