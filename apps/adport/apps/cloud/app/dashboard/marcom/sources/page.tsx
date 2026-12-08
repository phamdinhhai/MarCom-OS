import { headers } from 'next/headers';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { getGoogleSheetsConfigSummary } from '@/lib/cloud/google-sheets-vault';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { fetchV6Sources } from '@/lib/marcom-v6';
import { DataSourcesClient } from './data-sources-client';

export const dynamic = 'force-dynamic';

export default async function DataSourcesPage() {
  const principal = await sessionPrincipal();
  const h = await headers();
  const config = resolveV5EngineConfig(principal.organizationId, h.get('host'));
  const vault = getGoogleSheetsConfigSummary();
  const db = config ? await fetchV6Sources(config).catch(() => null) : null;

  return <DataSourcesClient initialVault={vault} initialDb={db as never} />;
}
