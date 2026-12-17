import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  getV10CapabilityMatrix,
  getV10ExecutionPolicy,
  listV10ActionLedger,
} from '@/lib/cloud/v10-action-executor';
import { OptimizationV101Preview } from '@/components/v10/optimization-v101-preview';

export const metadata: Metadata = {
  title: 'Trung tâm Tối ưu V10.1 (Bản xem trước) — MarCom OS',
};

export const dynamic = 'force-dynamic';

export default async function OptimizationV101PreviewPage() {
  const principal = await sessionPrincipal();
  if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
    redirect('/login');
  }

  const range = resolveDatePreset('30d');
  const [capabilities, policy, ledger] = await Promise.all([
    getV10CapabilityMatrix(principal.organizationId).catch(() => []),
    Promise.resolve(getV10ExecutionPolicy()),
    Promise.resolve(listV10ActionLedger(principal.organizationId)),
  ]);

  return (
    <OptimizationV101Preview
      initialDateRange={range}
      initialCapabilities={capabilities}
      initialPolicy={policy}
      initialDrafts={ledger.drafts}
      initialExecutions={ledger.receipts}
    />
  );
}
