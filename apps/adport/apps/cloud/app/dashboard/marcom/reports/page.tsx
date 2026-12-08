import { headers } from 'next/headers';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { listV5SavedReports, queryV5Ads, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { ReportsBuilderClient } from './reports-builder-client';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const principal = await sessionPrincipal();
  const h = await headers();
  const config = resolveV5EngineConfig(principal.organizationId, h.get('host'));
  const range = resolveDatePreset('30d');

  let savedReports: Awaited<ReturnType<typeof listV5SavedReports>> = [];
  let initialData = null;

  if (config) {
    [savedReports, initialData] = await Promise.all([
      listV5SavedReports(config, 'report').catch(() => []),
      queryV5Ads(config, {
        entityLevel: 'campaign',
        platforms: ['meta', 'tiktok'],
        dateRange: range,
        groupBy: 'entity',
        sort: { field: 'spend', direction: 'desc' },
        pagination: { page: 1, pageSize: 100 },
      }).catch(() => null),
    ]);
  }

  return (
    <ReportsBuilderClient
      initialSavedReports={savedReports}
      initialData={initialData}
      initialFrom={range.from}
      initialTo={range.to}
    />
  );
}
