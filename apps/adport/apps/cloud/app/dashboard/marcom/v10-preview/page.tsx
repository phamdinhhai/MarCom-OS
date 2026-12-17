import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  getV10CapabilityMatrix,
  getV10ExecutionPolicy,
  listV10ActionLedger,
} from '@/lib/cloud/v10-action-executor';
import { V10PreviewClient } from './v10-preview-client';

export const metadata: Metadata = {
  title: 'Bản xem trước V10.0 — Không gian Tối ưu Quảng cáo · MarCom OS',
};

export const dynamic = 'force-dynamic';

export default async function MarcomV10PreviewPage() {
  const principal = await sessionPrincipal();
  const h = await headers();
  void h;
  const range = resolveDatePreset('30d');

  const [capabilities, policy, ledger] = await Promise.all([
    getV10CapabilityMatrix(principal.organizationId).catch(() => []),
    Promise.resolve(getV10ExecutionPolicy()),
    Promise.resolve(listV10ActionLedger(principal.organizationId)),
  ]);

  return (
    <V10PreviewClient
      initialFrom={range.from}
      initialTo={range.to}
      initialCapabilities={capabilities}
      initialPolicy={policy}
      initialLedger={ledger}
    />
  );
}
