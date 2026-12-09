import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { listV5SavedReports, queryV5Ads, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { ReportsBuilderClient } from './reports-builder-client';

export const metadata: Metadata = { title: 'Báo cáo đã lưu' };
export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const config = resolveV5EngineConfig(tenant.organizationId, hostHeader);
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
