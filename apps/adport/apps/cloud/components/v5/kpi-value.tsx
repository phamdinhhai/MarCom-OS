import type { ReactNode } from 'react';
import styles from './kpi-value.module.css';

export interface KpiEvaluation {
  status: 'GOOD' | 'WARNING' | 'BAD' | 'UNAVAILABLE' | 'INSUFFICIENT_DATA' | 'NOT_APPLICABLE';
  label: string;
  lower: number | null;
  upper: number | null;
  unit: 'fraction' | 'VND';
  policyId: string | null;
  warning: 'NO_REVENUE' | 'NO_MESSAGES' | 'NO_CONTACTS' | null;
}

export type KpiEvaluations = Partial<Record<string, KpiEvaluation>>;

const warnings = {
  NO_CONTACTS: 'Có chi phí và chưa phát sinh C3.',
  NO_MESSAGES: 'Có chi phí và chưa phát sinh C2B.',
  NO_REVENUE: 'Có chi phí và chưa ghi nhận doanh thu.',
};

export function KpiValue({ evaluation, children }: { evaluation?: KpiEvaluation; children: ReactNode }) {
  if (!evaluation) return <>{children}</>;
  const { label, lower, upper, status, unit, warning } = evaluation;
  const range = new Intl.NumberFormat('vi-VN', unit === 'fraction'
    ? { style: 'percent', maximumFractionDigits: 4 }
    : { style: 'currency', currency: 'VND', maximumFractionDigits: 4 });
  const band = lower !== null && upper !== null ? `Vùng theo dõi ${range.format(lower)}–${range.format(upper)}.` : '';
  const tooltip = [label, warning && warnings[warning], band].filter(Boolean).join(' ');
  const canDisplay = status !== 'UNAVAILABLE' && status !== 'NOT_APPLICABLE';

  return (
    <span title={tooltip} className={styles.value} data-kpi-status={status}>
      {canDisplay ? children : '—'}
      <span className={styles.visuallyHidden}> ({tooltip})</span>
    </span>
  );
}
