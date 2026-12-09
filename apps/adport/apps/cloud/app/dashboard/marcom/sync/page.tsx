import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { fetchV5Coverage, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { DataSyncClient } from './data-sync-client';

export const metadata: Metadata = { title: 'Đồng bộ dữ liệu' };
export const dynamic = 'force-dynamic';

export default async function DataSyncPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const config = resolveV5EngineConfig(tenant.organizationId, hostHeader);

  const [coverage, allConnections] = await Promise.all([
    config ? fetchV5Coverage(config).catch(() => null) : Promise.resolve(null),
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
  ]);

  const activeAdsConnections = allConnections.filter(
    (c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads',
  );

  return <DataSyncClient initialCoverage={coverage} initialConnections={activeAdsConnections} />;
}
