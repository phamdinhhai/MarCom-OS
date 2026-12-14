import type { Metadata } from 'next';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { BusinessWorkspace, type ReportWorkspaceMode } from '@/components/v5/business-workspace';

export const metadata: Metadata = { title: 'Báo cáo kinh doanh · MarCom OS' };
export const dynamic = 'force-dynamic';

/** Legacy /dashboard/marcom/bi compatibility route preserving ?tab= and ?view= bookmarks. */
export default async function BiHubPage({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string; tab?: string }>;
}) {
  await requireDashboardTenant();
  const params = searchParams ? await searchParams : {};
  const range = resolveDatePreset('30d');
  const raw = params.tab ?? params.view ?? '';
  const mode: ReportWorkspaceMode =
    raw === 'cohort' ? 'cohort' :
    raw === 'revenue' ? 'revenue' :
    raw === 'sale' ? 'sale' :
    'marketing';

  return <BusinessWorkspace initialFrom={range.from} initialTo={range.to} mode={mode} />;
}
