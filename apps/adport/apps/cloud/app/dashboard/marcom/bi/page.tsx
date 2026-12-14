import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { BusinessWorkspace } from '@/components/v5/business-workspace';

export const dynamic = 'force-dynamic';

export default async function BiHubPage({ searchParams }: { searchParams?: Promise<{ view?: string; 'bao-cao'?: string }> }) {
  const range = resolveDatePreset('30d');
  const params = await searchParams;
  const initialTab = params?.view === 'cohort' ? 'cohort' : params?.view === 'revenue' ? 'revenue' : 'performance';

  return (
    <div className="v5-page">
      <BusinessWorkspace
        key={`${params?.['bao-cao'] ?? 'default'}:${initialTab}`}
        initialFrom={range.from}
        initialTo={range.to}
        initialTab={initialTab}
      />
    </div>
  );
}
