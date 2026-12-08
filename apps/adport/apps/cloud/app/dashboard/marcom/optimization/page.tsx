import { headers } from 'next/headers';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { fetchV6Sources, queryV6Optimization } from '@/lib/marcom-v6';
import { OptimizationClient } from './optimization-client';

export const dynamic = 'force-dynamic';

export default async function OptimizationPage() {
  const principal = await sessionPrincipal();
  const h = await headers();
  const config = resolveV5EngineConfig(principal.organizationId, h.get('host'));
  const range = resolveDatePreset('30d');

  const [optData, srcData] = config
    ? await Promise.all([
        queryV6Optimization(config, { dateRange: range }).catch(() => null),
        fetchV6Sources(config).catch(() => null),
      ])
    : [null, null];

  const kpis = ((srcData as { kpiTargets?: Array<Record<string, unknown>> } | null)?.kpiTargets) ?? [];

  return (
    <OptimizationClient
      initialData={optData}
      initialKpis={kpis}
      initialFrom={range.from}
      initialTo={range.to}
    />
  );
}
