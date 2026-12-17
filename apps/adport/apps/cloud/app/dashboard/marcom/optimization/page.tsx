import type { Metadata } from 'next';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  getV10CapabilityMatrix,
  getV10ExecutionPolicy,
  listV10ActionLedger,
} from '@/lib/cloud/v10-action-executor';
import { OptimizationWorkspaceV10 } from '@/components/v10/optimization-workspace-v10';

export const metadata: Metadata = {
  title: 'Trung tâm Tối ưu Quảng cáo — MarCom OS',
};

export const dynamic = 'force-dynamic';

export default async function OptimizationPage() {
  const principal = await sessionPrincipal();
  const range = resolveDatePreset('30d');

  const [capabilities, policy, ledger] = await Promise.all([
    getV10CapabilityMatrix(principal.organizationId).catch(() => []),
    Promise.resolve(getV10ExecutionPolicy()),
    Promise.resolve(listV10ActionLedger(principal.organizationId)),
  ]);

  return (
    <OptimizationWorkspaceV10
      initialFrom={range.from}
      initialTo={range.to}
      initialCapabilities={capabilities}
      initialPolicy={policy}
      initialLedger={ledger}
    />
  );
}
