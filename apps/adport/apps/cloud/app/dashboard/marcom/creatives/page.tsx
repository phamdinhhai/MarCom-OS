import { headers } from 'next/headers';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { queryV5Ads, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { CreativesClient } from './creatives-client';

export const dynamic = 'force-dynamic';

export default async function CreativesPage() {
  const principal = await sessionPrincipal();
  const h = await headers();
  const config = resolveV5EngineConfig(principal.organizationId, h.get('host'));
  const range = resolveDatePreset('30d');

  const initialData = config
    ? await queryV5Ads(config, {
        entityLevel: 'creative',
        platforms: ['meta', 'tiktok'],
        dateRange: range,
        groupBy: 'entity',
        sort: { field: 'spend', direction: 'desc' },
        pagination: { page: 1, pageSize: 100 },
      }).catch(() => null)
    : null;

  return <CreativesClient initialData={initialData} initialFrom={range.from} initialTo={range.to} />;
}
