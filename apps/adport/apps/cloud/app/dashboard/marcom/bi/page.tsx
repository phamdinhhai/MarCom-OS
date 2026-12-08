import { headers } from 'next/headers';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { queryV6Overview } from '@/lib/marcom-v6';
import { BiHubClient } from './bi-hub-client';

export const dynamic = 'force-dynamic';

export default async function BiHubPage() {
  const principal = await sessionPrincipal();
  const h = await headers();
  const config = resolveV5EngineConfig(principal.organizationId, h.get('host'));
  const range = resolveDatePreset('30d');
  const initialOverview = config
    ? await queryV6Overview(config, { dateRange: range }).catch(() => null)
    : null;

  return <BiHubClient initialOverview={initialOverview} initialFrom={range.from} initialTo={range.to} />;
}
