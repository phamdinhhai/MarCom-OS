import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { resolveDatePreset, type AdsEntityLevel, type AdsPlatform } from '@/lib/cloud/ads-metric-catalog';
import { listV5SavedReports, queryV5Ads, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { AdsExplorerClient } from './ads-explorer-client';

export const metadata: Metadata = { title: 'Ads Explorer' };
export const dynamic = 'force-dynamic';

export default async function AdsExplorerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireDashboardTenant();
  const params = await searchParams;
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const config = resolveV5EngineConfig(tenant.organizationId, hostHeader);

  const defaultRange = resolveDatePreset('30d');
  const rawLevel = typeof params.level === 'string' ? params.level : 'campaign';
  const initialLevel: AdsEntityLevel = (['account', 'campaign', 'adset', 'ad', 'creative'] as const).includes(
    rawLevel as AdsEntityLevel,
  )
    ? (rawLevel as AdsEntityLevel)
    : 'campaign';
  const rawPlatform = typeof params.platform === 'string' ? params.platform : 'all';
  const initialPlatform: 'all' | AdsPlatform =
    rawPlatform === 'meta' || rawPlatform === 'tiktok' ? rawPlatform : 'all';
  const initialAccountId = typeof params.accountId === 'string' ? params.accountId : '';
  const initialCampaignId = typeof params.campaignId === 'string' ? params.campaignId : '';
  const initialFrom = typeof params.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : defaultRange.from;
  const initialTo = typeof params.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : defaultRange.to;

  let initialData = null;
  let initialSavedPresets: Awaited<ReturnType<typeof listV5SavedReports>> = [];

  if (config) {
    try {
      [initialData, initialSavedPresets] = await Promise.all([
        queryV5Ads(config, {
          entityLevel: initialLevel,
          platforms: initialPlatform === 'all' ? ['meta', 'tiktok'] : [initialPlatform],
          accountIds: initialAccountId ? [initialAccountId] : [],
          parentFilter: {
            ...(initialAccountId ? { accountId: initialAccountId } : {}),
            ...(initialCampaignId ? { campaignId: initialCampaignId } : {}),
          },
          dateRange: { from: initialFrom, to: initialTo },
          groupBy: 'entity',
          sort: { field: 'spend', direction: 'desc' },
          pagination: { page: 1, pageSize: 50 },
        }),
        listV5SavedReports(config, 'column_preset').catch(() => []),
      ]);
    } catch {
      initialData = null;
    }
  }

  return (
    <AdsExplorerClient
      initialData={initialData}
      initialSavedPresets={initialSavedPresets}
      initialLevel={initialLevel}
      initialPlatform={initialPlatform}
      initialAccountId={initialAccountId}
      initialCampaignId={initialCampaignId}
      initialFrom={initialFrom}
      initialTo={initialTo}
    />
  );
}
