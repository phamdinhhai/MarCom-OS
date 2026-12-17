import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { queryV5Ads, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { CreativesClient } from './creatives-client';

export const metadata: Metadata = { title: 'Nội dung quảng cáo' };
export const dynamic = 'force-dynamic';

export default async function CreativesPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const config = resolveV5EngineConfig(tenant.organizationId, hostHeader);
  const range = resolveDatePreset('30d');

  const initialData = config
    ? await queryV5Ads(config, {
        entityLevel: 'ad',
        includeCreativeDetails: true,
        platforms: ['meta', 'tiktok'],
        dateRange: range,
        groupBy: 'entity',
        sort: { field: 'spend', direction: 'desc' },
        pagination: { page: 1, pageSize: 100 },
      }).catch(() => null)
    : null;

  return <CreativesClient initialData={initialData} initialFrom={range.from} initialTo={range.to} />;
}
