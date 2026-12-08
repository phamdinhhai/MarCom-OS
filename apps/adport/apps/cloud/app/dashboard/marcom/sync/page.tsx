import { headers } from 'next/headers';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { fetchV5Coverage, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { DataSyncClient } from './data-sync-client';

export const dynamic = 'force-dynamic';

export default async function DataSyncPage() {
  const principal = await sessionPrincipal();
  const h = await headers();
  const config = resolveV5EngineConfig(principal.organizationId, h.get('host'));

  const [coverage, allConnections] = await Promise.all([
    config ? fetchV5Coverage(config).catch(() => null) : Promise.resolve(null),
    listStoredMcpConnections(principal.organizationId).catch(() => []),
  ]);

  const activeAdsConnections = allConnections.filter(
    (c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads',
  );

  return <DataSyncClient initialCoverage={coverage} initialConnections={activeAdsConnections} />;
}
