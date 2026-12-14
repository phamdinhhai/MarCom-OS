/**
 * Shared KPI Coverage & Population-Compatibility Guard (V9.0 P0).
 *
 * Applies symmetrically to BOTH Meta Ads and TikTok Ads across:
 * Overview, Marketing reports, Advertising reports, Saved reports, AI tools,
 * Optimization recommendations, and Rule Engine.
 *
 * Owner-confirmed KPI thresholds (preserved):
 * - PL (%):     GOOD < 28% | WARNING 28%–30% | BAD > 30%
 * - Cost C2B:   GOOD < 70,000 đ | WARNING 70,000–90,000 đ | BAD > 90,000 đ
 * - Cost C3:    GOOD < 180,000 đ | WARNING 180,000–200,000 đ | BAD > 200,000 đ
 */

export type KpiClassification =
  | 'GOOD'
  | 'WARNING'
  | 'BAD'
  | 'INSUFFICIENT_COVERAGE'
  | 'UNAVAILABLE';

export interface PlatformCoverageInput {
  platform: 'meta' | 'tiktok';
  activeAccounts: number;
  queriedAccounts: number;
  blockedAccounts: number;
  /** True only when spend and business outcomes come from the same verified population (e.g., scoped account/tracking). */
  populationCompatible: boolean;
  /** Optional explicit reason when blocked/incomplete. */
  gapReason?: string | null;
}

export interface KpiGuardResult {
  status: KpiClassification;
  labelVi: string;
  optimizationEligible: boolean;
  /** Explicit scope disclosure when KPI is evaluated on a verified account/tracking subset rather than the entire platform. */
  scopeDisclosureVi: string | null;
  reason: string | null;
}

export const OWNER_KPI_BANDS = {
  pl_pct: { goodMax: 28, warningMax: 30 },
  cost_per_c2b: { goodMax: 70_000, warningMax: 90_000 },
  cost_per_c3: { goodMax: 180_000, warningMax: 200_000 },
} as const;

export function hasCoverageGap(cov: PlatformCoverageInput): boolean {
  if (!cov.populationCompatible) return true;
  if (cov.blockedAccounts > 0) return true;
  if (cov.activeAccounts > 0 && cov.queriedAccounts < cov.activeAccounts) return true;
  return false;
}

export function evaluateGuardedKpi(
  metric: keyof typeof OWNER_KPI_BANDS,
  value: number | null | undefined,
  coverages: PlatformCoverageInput[],
  options?: { verifiedAccountSubset?: boolean },
): KpiGuardResult {
  const gaps = coverages.filter(hasCoverageGap);
  if (gaps.length > 0 && !options?.verifiedAccountSubset) {
    const platformsLabel = gaps
      .map((g) => {
        const name = g.platform === 'meta' ? 'Meta Ads' : 'TikTok Ads';
        return g.blockedAccounts > 0
          ? `${name} (${g.blockedAccounts} TK bị chặn MCP)`
          : `${name} (${g.queriedAccounts}/${g.activeAccounts} TK)`;
      })
      .join(', ');
    return {
      status: 'INSUFFICIENT_COVERAGE',
      labelVi: 'Chưa đủ dữ liệu',
      optimizationEligible: false,
      scopeDisclosureVi: null,
      reason:
        gaps[0]?.gapReason ??
        `Phạm vi chi phí và kết quả không tương thích (${platformsLabel}); tạm khóa đánh giá KPI và đề xuất tối ưu.`,
    };
  }

  if (value === null || value === undefined || Number.isNaN(value)) {
    return {
      status: 'UNAVAILABLE',
      labelVi: 'Chưa đủ dữ liệu',
      optimizationEligible: false,
      scopeDisclosureVi: null,
      reason: 'Thiếu tử số hoặc mẫu số hợp lệ trong kỳ chọn.',
    };
  }

  const scopeDisclosureVi = options?.verifiedAccountSubset
    ? 'Phạm vi tài khoản đã xác minh (không phải toàn nền tảng)'
    : null;

  const band = OWNER_KPI_BANDS[metric];
  if (value < band.goodMax) {
    return { status: 'GOOD', labelVi: 'Đạt KPI', optimizationEligible: true, scopeDisclosureVi, reason: null };
  }
  if (value <= band.warningMax) {
    return { status: 'WARNING', labelVi: 'Theo dõi', optimizationEligible: true, scopeDisclosureVi, reason: null };
  }
  return { status: 'BAD', labelVi: 'Vượt ngưỡng', optimizationEligible: true, scopeDisclosureVi, reason: null };
}
