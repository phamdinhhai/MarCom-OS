import type { Metadata } from 'next';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { BusinessWorkspace } from '@/components/v5/business-workspace';

export const metadata: Metadata = { title: 'Hiệu quả Sale · MarCom OS' };
export const dynamic = 'force-dynamic';

export default async function SaleReportPage() {
  await requireDashboardTenant();
  const range = resolveDatePreset('30d');
  return <BusinessWorkspace initialFrom={range.from} initialTo={range.to} mode="sale" />;
}
