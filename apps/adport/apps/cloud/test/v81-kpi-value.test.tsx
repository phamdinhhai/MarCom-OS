// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { KpiValue, type KpiEvaluation } from '@/components/v5/kpi-value';

afterEach(cleanup);

const warning: KpiEvaluation = {
  status: 'WARNING', label: 'Theo dõi', lower: 0.28, upper: 0.30, unit: 'fraction', policyId: 'edura_v81', warning: null,
};

it('renders the server-supplied KPI status and the fraction-based threshold label together', () => {
  const { getByTitle } = render(<KpiValue evaluation={warning}>30%</KpiValue>);
  const cell = getByTitle('Theo dõi Vùng theo dõi 28%–30%.');
  expect(cell.getAttribute('data-kpi-status')).toBe('WARNING');
  expect(cell.textContent).toContain('Theo dõi');
});

it('keeps an undefined C3 cost blank and describes a covered zero contact population', () => {
  const { getByTitle } = render(<KpiValue evaluation={{ ...warning, status: 'UNAVAILABLE', label: 'Chưa có chỉ số',
    unit: 'VND', lower: 180000, upper: 200000, warning: 'NO_CONTACTS' }}>0</KpiValue>);
  const cell = getByTitle(/Có chi phí và chưa phát sinh C3/);
  expect(cell.firstChild?.textContent).toBe('—');
});
