import { headers } from 'next/headers';
import { SuccessToast } from '@/components/toast';
import { canAdminister, requireDashboardTenant } from '@/lib/cloud/dashboard';
import { providerLabel, usesAdAccountSlot } from '@/lib/cloud/providers';
import { listConnections } from '@/lib/cloud/repository';
import { connectionView, platformOptions } from './connection-view';
import { isSyntheticReviewer } from '@/lib/cloud/synthetic-reviewer';
import { SyntheticReviewer } from '@/components/synthetic-reviewer';
import { ConnectionHub } from './connection-hub';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import {
  listApprovedMcpEndpointsForOrganization,
  listOfficialMcpProviderMethods,
  type ApprovedMcpEndpointSummary,
} from '@/lib/cloud/mcp-operations';
import { listZaloCatalogForOrganization } from '@/lib/cloud/zalo-catalog';
import { getMarcomAnalyticsStatus, getMarcomConnectionHealth, marcomAnalyticsUrl, marcomTenantIdForOrganization } from '@/lib/marcom-analytics';

export const metadata = { title: 'Connections · MarCom OS' };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ connected?: string; synced?: string; error?: string }> }) {
  const tenant = await requireDashboardTenant();
  if (isSyntheticReviewer(tenant.organizationId)) return <SyntheticReviewer tenant={tenant} />;
  const [connections, params, savedMcpConnections] = await Promise.all([
    listConnections(tenant.organizationId, tenant.userId),
    searchParams,
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
  ]);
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
  const adOauthProviders = platformOptions(tenant.organizationId, 'advertising');
  const canOperate = ['owner', 'admin', 'member'].includes(tenant.role);

  return (
    <main className="page">
      <div className="stack" style={{ marginBottom: '0.75rem' }}>
        <SuccessToast
          message={params.connected
            ? (params.synced === '1'
              ? `${providerLabel(params.connected)} connected and initial live data synced automatically.`
              : `${providerLabel(params.connected)} connected.`)
            : undefined}
        />
        {params.error ? <div className="error-callout" role="alert" style={{ marginBottom: 0 }}>{params.error}</div> : null}
      </div>
      <ConnectionHub
        organizationId={tenant.organizationId}
        projectName={tenant.organizationName}
        canManage={canAdminister(tenant)}
        canOperate={canOperate}
        oauthProviders={adOauthProviders}
        nativeConnections={connections.filter(connection => usesAdAccountSlot(connection.provider)).map(connectionView)}
        initialMcpConnections={savedMcpConnections}
        engineHealth={connectionHealth}
        engineReady={analyticsStatus.state === 'ready' && Boolean(mappedTenantId) && Boolean(process.env.MARCOM_REPORTING_TOKEN)}
        analyticsOrigin={analyticsStatus.origin}
        directActionsEnabled={directActionsEnabled}
        envMcpEndpoints={mcpEndpoints}
        officialMcpMethods={officialMcpMethods}
        zaloCatalog={zaloCatalog}
      />
    </main>
  );
}
