import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { METRIC_CATEGORIES, businessMetricLabel, businessMetricUnit } from '@/lib/cloud/business-report';
import {
  MKT_BASE_METRICS,
  MKT_COHORT_METRICS,
  MKT_DUAL_METRICS,
  MKT_EVENT_METRICS,
  MKT_SHORT_LABELS,
  buildMarketingColumnGroups,
  getMarketingMetricBand,
} from '@/components/v5/business-workspace';

const BASELINE_PATH = path.resolve(process.cwd(), '../../../../docs/evidence/V10-1-protected-ads-schema-baseline.json');

const PROTECTED_GRAINS = [
  { key: 'tracking', label: 'Mã quảng cáo', isProviderHierarchyParent: false },
  { key: 'account', label: 'Tài khoản', isProviderHierarchyParent: true },
  { key: 'campaign', label: 'Chiến dịch', isProviderHierarchyParent: true },
  { key: 'adset', label: 'Nhóm quảng cáo', isProviderHierarchyParent: true },
  { key: 'ad', label: 'Quảng cáo (ID)', isProviderHierarchyParent: true },
] as const;

function buildCurrentSchemaSnapshot() {
  const defaultGroups = buildMarketingColumnGroups(MKT_DUAL_METRICS) ?? [];
  const allCatalogFields = Object.entries(METRIC_CATEGORIES).flatMap(([category, keys]) =>
    keys.map((key) => ({
      key,
      category,
      fullLabel: businessMetricLabel(key),
      shortLabel: MKT_SHORT_LABELS[key] ?? null,
      unit: businessMetricUnit(key),
      band: getMarketingMetricBand(key),
      defaultVisible: MKT_DUAL_METRICS.includes(key),
    })),
  );
  return {
    schemaVersion: 'v10.1-p0-lock',
    protectedTable: 'Hiệu suất Quảng cáo',
    soleEditableColumn: 'Tối ưu',
    grains: PROTECTED_GRAINS,
    defaultVisibleCount: MKT_DUAL_METRICS.length,
    defaultVisibleOrder: [...MKT_DUAL_METRICS],
    defaultBands: {
      base: [...MKT_BASE_METRICS],
      cohort: [...MKT_COHORT_METRICS],
      event: [...MKT_EVENT_METRICS],
    },
    defaultColumnGroups: defaultGroups.map((g) => ({
      label: g.label,
      tone: g.tone,
      colSpan: g.colSpan,
    })),
    totalCatalogFieldCount: allCatalogFields.length,
    catalogFields: allCatalogFields,
  };
}

describe('V10.1 P0 Protected Ads Schema Lock (S01)', () => {
  it('locks the complete 29-column default and full optional metric catalog without regression', () => {
    const current = buildCurrentSchemaSnapshot();
    if (process.env.EXPORT_V101_BASELINE === '1' || !fs.existsSync(BASELINE_PATH)) {
      fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
      fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
    }
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));

    expect(current.defaultVisibleCount).toBe(29);
    expect(current.defaultVisibleOrder).toEqual(baseline.defaultVisibleOrder);
    expect(current.defaultColumnGroups).toEqual(baseline.defaultColumnGroups);
    expect(current.defaultColumnGroups.reduce((s, g) => s + g.colSpan, 0)).toBe(29);
    expect(current.grains).toEqual(baseline.grains);
    expect(current.catalogFields).toEqual(baseline.catalogFields);
    // Explicitly verify separate C1 (cộng Ads) and C1 (cấp TK) are preserved
    expect(MKT_SHORT_LABELS.c1).toBe('C1 (cộng Ads)');
    expect(MKT_SHORT_LABELS.c1_account).toBe('C1 (cấp TK)');
  });
});
