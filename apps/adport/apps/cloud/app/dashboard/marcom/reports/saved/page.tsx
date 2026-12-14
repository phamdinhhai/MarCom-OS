import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listV5SavedReports, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { SavedReportLibraryClient } from './saved-library-client';

export const metadata: Metadata = { title: 'Báo cáo của tôi · MarCom OS' };
export const dynamic = 'force-dynamic';

export default async function SavedReportsPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const config = resolveV5EngineConfig(tenant.organizationId, h.get('host'));
  const saved = config ? await listV5SavedReports(config, 'report').catch(() => []) : [];
  return <SavedReportLibraryClient initialReports={saved} />;
}
