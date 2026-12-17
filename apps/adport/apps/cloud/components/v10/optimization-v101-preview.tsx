'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  DATE_PRESETS,
  resolveDatePreset,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import {
  dimensionLabel,
  viDate,
  type BusinessReport,
  type Dimension,
  type FilterValues,
  type ReportBlock,
  type ReportRow,
  type Selection,
} from '@/lib/cloud/business-report';
import {
  MKT_DUAL_METRICS,
  MKT_SHORT_LABELS,
  buildMarketingColumnGroups,
} from '@/components/v5/business-workspace';
import { BusinessMetricPicker, BusinessTable } from '@/components/v5/business-report-controls';
import { UnifiedFilterBar } from '@/components/v5/unified-filter-bar';
import type {
  V10ActionDraft,
  V10ActionType,
  V10EntityRef,
  V10ExecutionPolicy,
  V10ExecutionReceipt,
  V10ProviderCapabilityRow,
} from '@/lib/cloud/v10-action-executor';
import './optimization-workspace-v10.css';
import './optimization-v101-preview.css';

type V101Destination = 'ads' | 'plans' | 'rules' | 'journal';
type EntityGrain = 'tracking' | 'account' | 'campaign' | 'adset' | 'ad';
type QuickViewKey = 'all' | 'action_needed' | 'opportunity' | 'watch' | 'insufficient';

type RowAssessment = {
  bucket: Exclude<QuickViewKey, 'all'>;
  tone: 'bad' | 'good' | 'warn' | 'neutral';
  statusLabel: string;
  ctaLabel: string;
  finding: string;
  recommendedAction: V10ActionType | 'investigate' | 'reconcile';
  recommendedDeltaPct?: number;
};

type PlanItem = {
  id: string;
  label: string;
  grain: EntityGrain;
  ref: V10EntityRef;
  isTrackingOnly: boolean;
  actionType: V10ActionType;
  deltaPct: number;
  spend: number;
  costPerC3: number | null;
  rationale: string;
};

type PersistedRule = {
  id: string;
  name: string;
  enabled?: boolean;
  scope?: string;
  action_type?: string;
  conditions?: Array<{ metric: string; op: string; value: number }>;
  last_run_at?: string | null;
};

const GRAIN_LABELS: Record<EntityGrain, string> = {
  tracking: 'Mã quảng cáo',
  account: 'Tài khoản',
  campaign: 'Chiến dịch',
  adset: 'Nhóm quảng cáo',
  ad: 'Quảng cáo (ID)',
};

const QUICK_FILTER_FIELDS: Dimension[] = ['platform', 'marketer', 'page', 'product'];

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmtVnd = (v: unknown) => {
  const n = num(v);
  return n === null ? '—' : `${Math.round(n).toLocaleString('vi-VN')} ₫`;
};
const fmtNum = (v: unknown) => {
  const n = num(v);
  return n === null ? '—' : Math.round(n).toLocaleString('vi-VN');
};
const fmtPct = (v: unknown) => {
  const n = num(v);
  return n === null ? '—' : `${(n * 100).toFixed(2)}%`;
};

function assessRow(row: ReportRow): RowAssessment {
  const spend = num(row.spend) ?? 0;
  const c3 = num(row.c3) ?? 0;
  const costC3 = num(row.cost_per_c3);
  const pl = num(row.pl_pct);
  const l4 = num(row.l4) ?? 0;
  const l8 = num(row.l8) ?? 0;
  const hasEntity = Boolean(row.entityMeta?.adEntityId || row.entityMeta?.campaignKey || row.entityMeta?.accountId);

  if (!hasEntity && spend === 0) {
    return {
      bucket: 'insufficient',
      tone: 'neutral',
      statusLabel: 'Thiếu liên kết',
      ctaLabel: 'Đối soát tracking ›',
      finding: 'Dòng chưa gắn đối tượng Ads hoặc chưa ghi nhận chi phí trong kỳ; cần đối soát mapping trước khi ra quyết định.',
      recommendedAction: 'reconcile',
    };
  }
  if (spend > 0 && spend < 1_000_000 && c3 < 5) {
    return {
      bucket: 'insufficient',
      tone: 'warn',
      statusLabel: 'Chưa đủ thời gian',
      ctaLabel: 'Theo dõi cohort ›',
      finding: 'Chi phí hoặc cỡ mẫu C3 còn nhỏ (< 5 C3), chưa đủ độ tin cậy để đánh giá KPI hay điều chỉnh ngân sách.',
      recommendedAction: 'investigate',
    };
  }
  if ((costC3 !== null && costC3 > 200_000) || (pl !== null && pl > 0.30) || (spend >= 1_500_000 && c3 === 0)) {
    const highC3 = costC3 !== null && costC3 > 200_000;
    return {
      bucket: 'action_needed',
      tone: 'bad',
      statusLabel: highC3 ? 'Chi phí contact cao' : 'Cần điều tra',
      ctaLabel: highC3 ? 'Điều tra Giá C3 ›' : 'Kiểm tra chất lượng C3 ›',
      finding: highC3
        ? `Giá C3 đạt ${fmtVnd(costC3)}, vượt ngưỡng mục tiêu 200.000 ₫. Nên rà soát phễu C2→C3 và cân nhắc giảm ngân sách hoặc tạm dừng.`
        : `Chi phí ${fmtVnd(spend)} nhưng tỷ lệ chuyển đổi/PL vượt ngưỡng cảnh báo. Cần kiểm tra chất lượng contact và nội dung quảng cáo.`,
      recommendedAction: spend >= 2_500_000 && c3 === 0 ? 'pause' : 'adjust_budget',
      recommendedDeltaPct: -15,
    };
  }
  if (c3 >= 8 && (costC3 === null || costC3 <= 180_000) && (pl === null || pl <= 0.28)) {
    return {
      bucket: 'opportunity',
      tone: 'good',
      statusLabel: 'Hiệu suất tốt',
      ctaLabel: 'Xem cơ hội tăng ngân sách ›',
      finding: `Đạt ${c3} C3 (L4: ${l4}, L8: ${l8}) với Giá C3 ${fmtVnd(costC3)} nằm trong ngưỡng Đạt KPI (< 180.000 ₫). Có thể xem xét tăng ngân sách có kiểm soát.`,
      recommendedAction: 'adjust_budget',
      recommendedDeltaPct: 15,
    };
  }
  if ((costC3 !== null && costC3 > 180_000 && costC3 <= 200_000) || (pl !== null && pl > 0.28 && pl <= 0.30)) {
    return {
      bucket: 'watch',
      tone: 'warn',
      statusLabel: 'Cần theo dõi',
      ctaLabel: 'Theo dõi hiệu suất ›',
      finding: 'Hiệu suất đang nằm trong vùng cảnh báo (Giá C3 180–200k hoặc PL 28–30%). Tiếp tục theo dõi trước khi can thiệp.',
      recommendedAction: 'investigate',
    };
  }
  return {
    bucket: 'watch',
    tone: 'good',
    statusLabel: 'Đạt KPI',
    ctaLabel: 'Phân tích hiệu suất ›',
    finding: 'Các chỉ số chính ổn định trong ngưỡng mục tiêu EDURA.',
    recommendedAction: 'investigate',
  };
}

function buildEntityRefFromRow(row: ReportRow, grain: EntityGrain): { ref: V10EntityRef; isTrackingOnly: boolean } {
  const meta = row.entityMeta;
  const providerRaw = String(meta?.provider ?? row.platform ?? 'meta').toLowerCase();
  const provider: 'meta' | 'tiktok' = providerRaw.includes('tiktok') ? 'tiktok' : 'meta';
  const accountId = String(meta?.accountId ?? meta?.accountKey ?? row.account ?? '');
  const label = dimensionLabel(grain, row);

  if (grain === 'campaign' && meta?.campaignKey) {
    return { ref: { provider, accountId, entityLevel: 'campaign', entityId: meta.campaignKey, name: label }, isTrackingOnly: false };
  }
  if (grain === 'adset' && meta?.adsetKey) {
    return { ref: { provider, accountId, entityLevel: 'adset', entityId: meta.adsetKey, name: label }, isTrackingOnly: false };
  }
  if (grain === 'ad' && meta?.adEntityId) {
    return { ref: { provider, accountId, entityLevel: 'ad', entityId: meta.adEntityId, name: label }, isTrackingOnly: false };
  }
  if (grain === 'account' && accountId) {
    return { ref: { provider, accountId, entityLevel: 'account', entityId: accountId, name: label }, isTrackingOnly: false };
  }
  // Tracking grain: preserve actual resolved campaign/ad ID if present, otherwise mark tracking-only (must resolve before write)
  if (meta?.campaignKey) {
    return {
      ref: { provider, accountId, entityLevel: 'campaign', entityId: meta.campaignKey, name: meta.campaignLabel || label },
      isTrackingOnly: true,
    };
  }
  return {
    ref: { provider, accountId, entityLevel: 'ad', entityId: meta?.adEntityId ?? '', name: label },
    isTrackingOnly: true,
  };
}

export function OptimizationV101Preview({
  initialDateRange,
  initialCapabilities,
  initialPolicy,
  initialDrafts,
  initialExecutions,
}: {
  initialDateRange: { from: string; to: string };
  initialCapabilities: V10ProviderCapabilityRow[];
  initialPolicy: V10ExecutionPolicy | null;
  initialDrafts: V10ActionDraft[];
  initialExecutions: V10ExecutionReceipt[];
}) {
  const [dest, setDest] = useState<V101Destination>('ads');
  const [datePreset, setDatePreset] = useState<DatePresetKey>('30d');
  const [dateRange, setDateRange] = useState(initialDateRange);
  const [filters, setFilters] = useState<FilterValues>({});
  const [grain, setGrain] = useState<EntityGrain>('tracking');
  const [quickView, setQuickView] = useState<QuickViewKey>('all');
  const [search, setSearch] = useState('');
  const [hideUnmapped, setHideUnmapped] = useState(false);
  const [visibleMetrics, setVisibleMetrics] = useState<string[]>(MKT_DUAL_METRICS);
  const [sort, setSort] = useState<{ field: string; direction: 'asc' | 'desc' }>({ field: 'spend', direction: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [report, setReport] = useState<BusinessReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selection, setSelection] = useState<Selection[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [activeRow, setActiveRow] = useState<ReportRow | null>(null);
  const [inspectorAction, setInspectorAction] = useState<V10ActionType>('adjust_budget');
  const [inspectorDeltaPct, setInspectorDeltaPct] = useState<number>(15);
  const [inlinePreview, setInlinePreview] = useState<{
    loading: boolean;
    draft?: V10ActionDraft;
    error?: string;
  } | null>(null);

  // Plans state
  const [planItems, setPlanItems] = useState<PlanItem[]>([]);
  const [budgetPlan, setBudgetPlan] = useState<Record<string, unknown> | null>(null);
  const [budgetPlanError, setBudgetPlanError] = useState<string | null>(null);
  const [budgetRetryNonce, setBudgetRetryNonce] = useState(0);

  // Rules state (list-first)
  const [savedRules, setSavedRules] = useState<PersistedRule[]>([]);
  const [ruleComposerOpen, setRuleComposerOpen] = useState(false);
  const [ruleName, setRuleName] = useState('Cảnh báo Giá C3 vượt 200k');
  const [ruleMetric, setRuleMetric] = useState<'cost_per_c3' | 'pl_pct' | 'spend'>('cost_per_c3');
  const [ruleOp, setRuleOp] = useState<'>' | '>=' | '<'>('>');
  const [ruleVal, setRuleVal] = useState(200000);
  const [dryRunRows, setDryRunRows] = useState<Array<{ name: string; matched: boolean; reason: string }> | null>(null);

  // Journal & Execution settings
  const [capabilities, setCapabilities] = useState<V10ProviderCapabilityRow[]>(initialCapabilities);
  const [policy] = useState<V10ExecutionPolicy | null>(initialPolicy);
  const [drafts, setDrafts] = useState<V10ActionDraft[]>(initialDrafts);
  const [executions] = useState<V10ExecutionReceipt[]>(initialExecutions);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [journalFilter, setJournalFilter] = useState<'all' | 'executed' | 'preview'>('all');

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/marcom/v81/performance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'business_performance_v81',
          context: {
            dateRange,
            scope: 'marketing',
            groupBy: [grain],
            filters,
          },
          metrics: visibleMetrics,
          sort,
          pagination: { page: 1, pageSize: 200 },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as BusinessReport & { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setReport(json);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Không thể tải dữ liệu hiệu suất quảng cáo.');
    } finally {
      setLoading(false);
    }
  }, [dateRange, grain, filters, visibleMetrics, sort]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  useEffect(() => {
    if (dest === 'plans' && !budgetPlan) {
      setBudgetPlanError(null);
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'budget_plan', dateRange }),
      })
        .then(async (r) => {
          const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
          if (!r.ok) throw new Error(String(j.error ?? `HTTP ${r.status}`));
          setBudgetPlan(j);
        })
        .catch((err) => setBudgetPlanError(err instanceof Error ? err.message : 'Không thể tải kế hoạch ngân sách.'));
    }
    if (dest === 'rules') {
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'list', dateRange }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { rules?: PersistedRule[] } | null) => {
          if (j && Array.isArray(j.rules)) setSavedRules(j.rules);
        })
        .catch(() => {});
    }
  }, [dest, budgetPlan, dateRange, budgetRetryNonce]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (settingsOpen) setSettingsOpen(false);
      else if (compareOpen) setCompareOpen(false);
      else if (activeRow) setActiveRow(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, compareOpen, activeRow]);

  const rawRows = useMemo(() => report?.rows ?? [], [report]);

  const assessedRows = useMemo(() => {
    return rawRows.map((row) => ({ row, assessment: assessRow(row), key: String(row[grain] ?? row.key ?? '') }));
  }, [rawRows, grain]);

  const quickViewCounts = useMemo(() => {
    const c = { all: assessedRows.length, action_needed: 0, opportunity: 0, watch: 0, insufficient: 0 };
    for (const item of assessedRows) c[item.assessment.bucket] += 1;
    return c;
  }, [assessedRows]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assessedRows.filter(({ row, assessment }) => {
      if (quickView !== 'all' && assessment.bucket !== quickView) return false;
      if (hideUnmapped && !(row.entityMeta?.adEntityId || row.entityMeta?.campaignKey || row.entityMeta?.accountId)) return false;
      if (q) {
        const label = dimensionLabel(grain, row).toLowerCase();
        const marketer = String(row.entityMeta?.marketer ?? '').toLowerCase();
        if (!label.includes(q) && !marketer.includes(q)) return false;
      }
      return true;
    });
  }, [assessedRows, quickView, hideUnmapped, search, grain]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const pagedRows = useMemo(
    () => filteredItems.slice((page - 1) * pageSize, page * pageSize).map((i) => i.row),
    [filteredItems, page, pageSize],
  );

  const selectedKeySet = useMemo(() => new Set(selection.map((s) => String(s[grain] ?? ''))), [selection, grain]);
  const selectedRows = useMemo(
    () => filteredItems.filter((i) => selectedKeySet.has(i.key)).map((i) => i.row),
    [filteredItems, selectedKeySet],
  );
  const toggleRowSelection = (item: Selection) => {
    const val = String(item[grain] ?? '');
    setSelection((prev) =>
      prev.some((p) => String(p[grain] ?? '') === val)
        ? prev.filter((p) => String(p[grain] ?? '') !== val)
        : [...prev, item],
    );
  };
  const pagedBlock: ReportBlock = useMemo(
    () => ({
      summary: report?.summary ?? {},
      rows: pagedRows,
      pagination: { totalRows: filteredItems.length, totalPages },
    }),
    [report?.summary, pagedRows, filteredItems.length, totalPages],
  );

  const openInspector = (row: ReportRow) => {
    const assessment = assessRow(row);
    setActiveRow(row);
    setInlinePreview(null);
    if (assessment.recommendedAction === 'pause') {
      setInspectorAction('pause');
    } else if (assessment.recommendedAction === 'adjust_budget') {
      setInspectorAction('adjust_budget');
      setInspectorDeltaPct(assessment.recommendedDeltaPct ?? 15);
    } else {
      setInspectorAction('adjust_budget');
      setInspectorDeltaPct(10);
    }
  };

  const runInlinePreview = async (row: ReportRow) => {
    const { ref } = buildEntityRefFromRow(row, grain);
    setInlinePreview({ loading: true });
    try {
      const res = await fetch('/api/marcom/v10/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'preview',
          actionType: inspectorAction,
          entityRef: ref,
          budgetDeltaPct: inspectorAction === 'adjust_budget' ? inspectorDeltaPct : undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { draft?: V10ActionDraft; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      if (json.draft) {
        setDrafts((prev) => [json.draft!, ...prev.filter((d) => d.draftId !== json.draft!.draftId)]);
      }
      setInlinePreview({ loading: false, draft: json.draft });
    } catch (err) {
      setInlinePreview({ loading: false, error: err instanceof Error ? err.message : 'Không thể tạo bản xem trước.' });
    }
  };

  const addRowsToPlan = (rows: ReportRow[]) => {
    const next: PlanItem[] = [];
    for (const r of rows) {
      const { ref, isTrackingOnly } = buildEntityRefFromRow(r, grain);
      const assess = assessRow(r);
      const id = `${grain}:${String(r[grain] ?? r.key ?? '')}`;
      if (planItems.some((p) => p.id === id)) continue;
      next.push({
        id,
        label: dimensionLabel(grain, r),
        grain,
        ref,
        isTrackingOnly,
        actionType: assess.recommendedAction === 'pause' ? 'pause' : 'adjust_budget',
        deltaPct: assess.recommendedDeltaPct ?? 10,
        spend: num(r.spend) ?? 0,
        costPerC3: num(r.cost_per_c3),
        rationale: assess.statusLabel,
      });
    }
    setPlanItems((prev) => [...prev, ...next]);
    setDest('plans');
  };

  const askCopilot = (prompt: string) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('marcom:ask-ai', { detail: { prompt } }));
    }
  };

  const runDryRun = () => {
    const results = filteredItems.slice(0, 12).map(({ row, assessment }) => {
      const v = num(row[ruleMetric]);
      const matched =
        v !== null &&
        ((ruleOp === '>' && v > ruleVal) || (ruleOp === '>=' && v >= ruleVal) || (ruleOp === '<' && v < ruleVal));
      return {
        name: dimensionLabel(grain, row),
        matched,
        reason:
          v === null
            ? 'Bỏ qua — thiếu chỉ số trong kỳ'
            : matched
              ? `Khớp điều kiện (${ruleMetric} = ${ruleMetric === 'pl_pct' ? fmtPct(v) : fmtVnd(v)}) · ${assessment.statusLabel}`
              : `Không khớp (${ruleMetric === 'pl_pct' ? fmtPct(v) : fmtVnd(v)})`,
      };
    });
    setDryRunRows(results);
  };

  const summary = report?.summary ?? {};
  const hasInsufficient = quickViewCounts.insufficient > 0;
  const columnGroups = useMemo(() => buildMarketingColumnGroups(visibleMetrics), [visibleMetrics]);

  return (
    <div className="v5-page v101-shell">
      <div className="v101-preview-banner">
        <span>
          BẢN XEM TRƯỚC V10.1 (Gate B · Dữ liệu thật chỉ đọc · Bảo toàn 100% schema 29 cột chuẩn BC MKT TT)
        </span>
        <Link href="/dashboard/marcom/optimization" style={{ color: '#92400e', textDecoration: 'underline' }}>
          ← Về Trung tâm tối ưu hiện tại
        </Link>
      </div>

      <header className="v101-header">
        <div>
          <h1>Trung tâm tối ưu</h1>
          <p>Điều tra hiệu suất, chuẩn bị quyết định và theo dõi kết quả trên dữ liệu thực tế.</p>
        </div>
        <div className="v101-header-actions">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSettingsOpen(true)}>
            Quyền thực thi ({policy?.mode === 'read_only' || !policy ? 'Chỉ đọc' : policy.mode === 'manual_approval' ? 'Phê duyệt thủ công' : 'Tự động có kiểm soát'})
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => askCopilot(`Tóm tắt các cơ hội tăng ngân sách và mục cần xử lý trong kỳ ${dateRange.from} → ${dateRange.to}.`)}
          >
            ✦ Hỏi AI
          </button>
        </div>
      </header>

      {/* 4-destination local navigation */}
      <nav className="v101-local-nav" aria-label="Điều hướng Trung tâm tối ưu">
        <button type="button" className={`v101-nav-tab ${dest === 'ads' ? 'is-active' : ''}`} onClick={() => setDest('ads')}>
          Quảng cáo <span className="v101-nav-count">{quickViewCounts.all}</span>
        </button>
        <button type="button" className={`v101-nav-tab ${dest === 'plans' ? 'is-active' : ''}`} onClick={() => setDest('plans')}>
          Kế hoạch <span className="v101-nav-count">{planItems.length}</span>
        </button>
        <button type="button" className={`v101-nav-tab ${dest === 'rules' ? 'is-active' : ''}`} onClick={() => setDest('rules')}>
          Tự động hóa <span className="v101-nav-count">{savedRules.length}</span>
        </button>
        <button type="button" className={`v101-nav-tab ${dest === 'journal' ? 'is-active' : ''}`} onClick={() => setDest('journal')}>
          Nhật ký <span className="v101-nav-count">{drafts.length + executions.length}</span>
        </button>
      </nav>

      {/* ═══════════════ 1. QUẢNG CÁO (DEFAULT TABLE-FIRST SURFACE) ═══════════════ */}
      {dest === 'ads' && (
        <>
          <div className="v101-quickviews" role="tablist" aria-label="Chế độ xem nhanh">
            {(
              [
                ['all', 'Tất cả', quickViewCounts.all],
                ['action_needed', 'Cần xử lý', quickViewCounts.action_needed],
                ['opportunity', 'Cơ hội', quickViewCounts.opportunity],
                ['watch', 'Theo dõi', quickViewCounts.watch],
                ['insufficient', 'Thiếu dữ liệu', quickViewCounts.insufficient],
              ] as Array<[QuickViewKey, string, number]>
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={quickView === key}
                className={`v101-qv-pill ${quickView === key ? 'is-active' : ''}`}
                onClick={() => {
                  setQuickView(key);
                  setPage(1);
                }}
              >
                {label} <span className="v101-qv-num">{count}</span>
              </button>
            ))}
          </div>

          {/* Compact 1-row summary strip — PL and Data Coverage explicitly separated */}
          <div className="v101-summary-strip">
            <span className="v101-summary-item">
              Chi phí đã ghi nhận <strong>{fmtVnd(summary.spend)}</strong>
            </span>
            <span className="v101-summary-item">
              C3 đã ghi nhận <strong>{fmtNum(summary.c3)}</strong>
            </span>
            <span className="v101-summary-item">
              PL lũy kế <strong>{fmtPct(summary.pl_pct)}</strong>
            </span>
            <span className="v101-summary-item">
              Độ phủ{' '}
              <span className={hasInsufficient ? 'v101-coverage-warn' : 'v101-coverage-ok'}>
                {hasInsufficient ? `Có ${quickViewCounts.insufficient} mục thiếu dữ liệu` : 'Đầy đủ trong phạm vi lọc'}
              </span>
            </span>
          </div>

          <UnifiedFilterBar
            dateRange={dateRange}
            datePreset={datePreset}
            onDatePresetChange={(next) => {
              setDatePreset(next);
              if (next !== 'custom') setDateRange(resolveDatePreset(next));
            }}
            onDateRangeChange={(next) => {
              setDateRange(next);
              setPage(1);
            }}
            filters={filters}
            onFiltersChange={(next) => {
              setFilters(next);
              setPage(1);
            }}
            options={report?.filterOptions}
            quickFields={QUICK_FILTER_FIELDS}
          />

          {selectedRows.length > 0 && (
            <div className="v101-selection-bar" role="region" aria-label="Thanh thao tác nhóm chọn">
              <span>
                Đã chọn <strong>{selectedRows.length}</strong> {GRAIN_LABELS[grain].toLowerCase()}
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {selectedRows.length >= 2 && (
                  <button type="button" className="v101-sel-btn" onClick={() => setCompareOpen(true)}>
                    So sánh ({selectedRows.length})
                  </button>
                )}
                <button
                  type="button"
                  className="v101-sel-btn"
                  onClick={() =>
                    askCopilot(
                      `So sánh và đề xuất tối ưu cho ${selectedRows.length} mục đã chọn: ${selectedRows.slice(0, 6).map((r) => dimensionLabel(grain, r)).join(', ')}.`,
                    )
                  }
                >
                  ✦ Hỏi AI nhóm chọn
                </button>
                <button type="button" className="v101-sel-btn" onClick={() => addRowsToPlan(selectedRows)}>
                  + Đưa vào Kế hoạch
                </button>
                <button type="button" className="v101-sel-btn" onClick={() => setSelection([])}>
                  Bỏ chọn
                </button>
              </div>
            </div>
          )}

          {loadError && (
            <div role="alert" style={{ padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Lỗi tải bảng Hiệu suất Quảng cáo: {loadError}</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void fetchReport()}>Thử lại</button>
            </div>
          )}

          <div className={`v101-split-layout ${activeRow ? 'has-inspector' : ''}`}>
            <section className="v101-table-surface" aria-label="Bảng Hiệu suất Quảng cáo">
              <div className="v101-table-headbar">
                <h2>Hiệu suất Quảng cáo</h2>
                <div className="v101-table-controls">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: '#475569' }}>
                    Cấp dữ liệu
                    <select
                      aria-label="Cấp dữ liệu"
                      value={grain}
                      onChange={(e) => {
                        setGrain(e.target.value as EntityGrain);
                        setActiveRow(null);
                        setSelection([]);
                        setPage(1);
                      }}
                    >
                      {(Object.keys(GRAIN_LABELS) as EntityGrain[]).map((g) => (
                        <option key={g} value={g}>{GRAIN_LABELS[g]}</option>
                      ))}
                    </select>
                  </label>
                  <input
                    type="search"
                    aria-label="Tìm mã quảng cáo hoặc Marketer"
                    placeholder="Tìm mã, Marketer…"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', color: '#475569', cursor: 'pointer' }}>
                    <input type="checkbox" checked={hideUnmapped} onChange={(e) => setHideUnmapped(e.target.checked)} />
                    Ẩn chưa gắn Ads
                  </label>
                  <BusinessMetricPicker
                    value={visibleMetrics}
                    change={setVisibleMetrics}
                    defaults={MKT_DUAL_METRICS}
                    label="Cột hiển thị"
                  />
                </div>
              </div>

              <BusinessTable
                block={pagedBlock}
                groupBy={[grain]}
                metrics={visibleMetrics}
                selection={selection}
                toggle={toggleRowSelection}
                sort={sort}
                sortBy={(field: string) =>
                  setSort((prev) => ({
                    field,
                    direction: prev.field === field && prev.direction === 'desc' ? 'asc' : 'desc',
                  }))
                }
                columnGroups={columnGroups}
                columnLabels={MKT_SHORT_LABELS}
                emptyMessage={loading ? 'Đang tải dữ liệu hiệu suất quảng cáo…' : 'Không có dòng quảng cáo nào khớp bộ lọc hiện tại.'}
                actionColumn={{
                  header: 'Tối ưu',
                  renderCell: (row: ReportRow) => {
                    const a = assessRow(row);
                    return (
                      <div className="v101-opt-cell">
                        <span className={`v101-opt-status is-${a.tone}`}>
                          <span className={`v101-dot is-${a.tone}`} />
                          {a.statusLabel}
                        </span>
                        <button type="button" className="v101-opt-cta" onClick={() => openInspector(row)}>
                          {a.ctaLabel}
                        </button>
                      </div>
                    );
                  },
                }}
              />

              <div className="opt-table-footer">
                <span>
                  Hiển thị <strong>{pagedRows.length}</strong> / <strong>{filteredItems.length}</strong> {GRAIN_LABELS[grain].toLowerCase()}
                  {report?.pagination?.totalRows && report.pagination.totalRows > rawRows.length
                    ? ` (tổng truy vấn ${report.pagination.totalRows} — đã giới hạn hiển thị 200 dòng đầu)`
                    : ''}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <select
                    aria-label="Số dòng mỗi trang"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    style={{ height: 30, padding: '0 24px 0 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.78rem' }}
                  >
                    {[15, 25, 50, 100].map((n) => (
                      <option key={n} value={n}>{n} dòng</option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Trước
                  </button>
                  <span>Trang {page} / {totalPages}</span>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                    Sau
                  </button>
                </div>
              </div>
            </section>

            {/* NON-BLOCKING RIGHT SPLIT INSPECTOR (with inline preview — zero nested modal!) */}
            {activeRow && (() => {
              const a = assessRow(activeRow);
              const { ref, isTrackingOnly } = buildEntityRefFromRow(activeRow, grain);
              const label = dimensionLabel(grain, activeRow);
              return (
                <aside className="v101-inspector" aria-label="Bảng điều tra thực thể">
                  <div className="v101-inspector-head">
                    <div>
                      <h3 className="v101-inspector-title">Phân tích đối tượng</h3>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>
                        {ref.provider.toUpperCase()} · {GRAIN_LABELS[grain]} · {viDate(dateRange.from)} – {viDate(dateRange.to)}
                      </div>
                    </div>
                    <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng phân tích" onClick={() => setActiveRow(null)}>
                      ×
                    </button>
                  </div>

                  <div className="v101-inspector-entity">{label}</div>

                  <div className={`v101-finding-box is-${a.tone}`}>
                    <span className={`v101-opt-status is-${a.tone}`}>
                      <span className={`v101-dot is-${a.tone}`} />
                      {a.statusLabel}
                    </span>
                    <span>{a.finding}</span>
                  </div>

                  <div className="v101-kv-grid">
                    <div className="v101-kv-card">
                      <span>Giá C3</span>
                      <strong>{fmtVnd(activeRow.cost_per_c3)}</strong>
                      <small>Ngưỡng: 200.000 ₫</small>
                    </div>
                    <div className="v101-kv-card">
                      <span>Chi phí ghi nhận</span>
                      <strong>{fmtVnd(activeRow.spend)}</strong>
                      <small>C3: {fmtNum(activeRow.c3)} · L8: {fmtNum(activeRow.l8)}</small>
                    </div>
                    <div className="v101-kv-card">
                      <span>DT lũy kế</span>
                      <strong>{fmtVnd(activeRow.collected_revenue)}</strong>
                      <small>PL lũy kế: {fmtPct(activeRow.pl_pct)}</small>
                    </div>
                    <div className="v101-kv-card">
                      <span>Phễu C1 → C2 → C2B</span>
                      <strong>{fmtNum(activeRow.c2)}</strong>
                      <small>C1: {fmtNum(activeRow.c1)} · C2B: {fmtNum(activeRow.c2b)}</small>
                    </div>
                  </div>

                  <div className="v101-action-form">
                    <strong style={{ fontSize: '0.82rem' }}>Phương án tiếp theo</strong>
                    {isTrackingOnly && (
                      <div style={{ fontSize: '0.76rem', color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '6px 8px' }}>
                        Đang ở tầng <strong>Mã quảng cáo (Tracking)</strong>. Hệ thống sẽ ánh xạ sang đối tượng sở hữu ngân sách ({ref.entityLevel.toUpperCase()} {ref.entityId || 'chưa gắn ID'}) khi xem trước.
                      </div>
                    )}
                    <label>
                      Thao tác đề xuất
                      <select
                        value={inspectorAction}
                        onChange={(e) => setInspectorAction(e.target.value as V10ActionType)}
                      >
                        <option value="adjust_budget">Điều chỉnh ngân sách</option>
                        <option value="pause">Tạm dừng quảng cáo</option>
                        <option value="resume">Bật lại quảng cáo</option>
                      </select>
                    </label>
                    {inspectorAction === 'adjust_budget' && (
                      <label>
                        Mức điều chỉnh (%)
                        <input
                          type="number"
                          min={-50}
                          max={50}
                          value={inspectorDeltaPct}
                          onChange={(e) => setInspectorDeltaPct(Number(e.target.value))}
                        />
                      </label>
                    )}

                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={inlinePreview?.loading}
                      onClick={() => void runInlinePreview(activeRow)}
                    >
                      {inlinePreview?.loading ? 'Đang kiểm tra nền tảng…' : 'Xem trước phương án'}
                    </button>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => addRowsToPlan([activeRow])}>
                        + Vào Kế hoạch
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => askCopilot(`Phân tích sâu hiệu suất và đề xuất tối ưu cho ${GRAIN_LABELS[grain]} "${label}" trong kỳ ${dateRange.from} → ${dateRange.to}.`)}
                      >
                        ✦ Phân tích AI
                      </button>
                    </div>
                  </div>

                  {/* Inline Preview Result — NO nested modal behind drawer */}
                  {inlinePreview && !inlinePreview.loading && (
                    <div className="v101-inline-preview" role="region" aria-label="Kết quả xem trước phương án">
                      <strong>Kết quả xem trước (Chỉ đọc — chưa ghi nền tảng)</strong>
                      {inlinePreview.error && <span style={{ color: '#991b1b' }}>{inlinePreview.error}</span>}
                      {inlinePreview.draft && (
                        <>
                          <div>
                            Đối tượng: <strong>{inlinePreview.draft.entityRef.provider.toUpperCase()} · {inlinePreview.draft.entityRef.entityLevel}</strong> ({inlinePreview.draft.entityRef.entityId || 'chưa gắn ID'})
                          </div>
                          <div>
                            Ngân sách ngày: <strong>{fmtVnd(inlinePreview.draft.beforeState.dailyBudget)}</strong> → <strong>{fmtVnd(inlinePreview.draft.proposedDailyBudget)}</strong>
                          </div>
                          <ul style={{ margin: '2px 0', paddingLeft: 16 }}>
                            {inlinePreview.draft.policyChecks.map((c, idx) => (
                              <li key={idx} style={{ color: c.passed ? '#166534' : '#991b1b' }}>
                                {c.passed ? '✓ ' : '✗ '}{c.message}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  )}
                </aside>
              );
            })()}
          </div>
        </>
      )}

      {/* ═══════════════ 2. KẾ HOẠCH ═══════════════ */}
      {dest === 'plans' && (
        <section className="v101-table-surface" aria-label="Kế hoạch tối ưu">
          <div className="v101-table-headbar">
            <div>
              <h2>Kế hoạch tối ưu &amp; Kịch bản ngân sách</h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                Mỗi mục được chọn thao tác riêng lẻ và xác minh đối tượng sở hữu ngân sách trước khi xem trước hàng loạt.
              </p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDest('ads')}>
              + Chọn thêm từ bảng Quảng cáo
            </button>
          </div>

          {budgetPlanError && (
            <div role="alert" style={{ padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Lỗi tải gợi ý phân bổ ngân sách từ Data Engine: {budgetPlanError}</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setBudgetPlan(null);
                  setBudgetPlanError(null);
                  setBudgetRetryNonce((n) => n + 1);
                }}
              >
                Thử tải lại
              </button>
            </div>
          )}

          {budgetPlan && (
            <div className="v101-summary-strip" style={{ padding: '6px 0' }}>
              <span className="v101-summary-item">
                Ứng viên tăng NS (Engine): <strong>{Array.isArray(budgetPlan.scalingCandidates) ? budgetPlan.scalingCandidates.length : 0}</strong>
              </span>
              <span className="v101-summary-item">
                Ứng viên cắt giảm / dừng: <strong>{Array.isArray(budgetPlan.reductionCandidates) ? budgetPlan.reductionCandidates.length : 0}</strong>
              </span>
              <span className="v101-summary-item">
                Đang thử nghiệm: <strong>{Array.isArray(budgetPlan.testingCandidates) ? budgetPlan.testingCandidates.length : 0}</strong>
              </span>
            </div>
          )}

          {planItems.length === 0 ? (
            <p className="empty" style={{ margin: '16px 0' }}>
              Chưa có mục nào trong kế hoạch nháp. Hãy chọn đối tượng từ bảng <strong>Quảng cáo</strong> rồi bấm <strong>+ Đưa vào Kế hoạch</strong>.
            </p>
          ) : (
            <div className="v5-table-wrap">
              <table className="v5-table">
                <thead>
                  <tr>
                    <th>Đối tượng</th>
                    <th>Cấp / Xác minh</th>
                    <th>Thao tác</th>
                    <th className="is-num">Điều chỉnh (%)</th>
                    <th className="is-num">Chi phí kỳ tham chiếu</th>
                    <th className="is-num">Giá C3</th>
                    <th>Lý do</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {planItems.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.label}</strong></td>
                      <td>
                        {item.isTrackingOnly ? (
                          <span className="opt-pill is-warn">Cần chốt đối tượng NS</span>
                        ) : (
                          <span className="opt-pill is-good">{item.ref.provider.toUpperCase()} · {item.ref.entityLevel}</span>
                        )}
                      </td>
                      <td>
                        <select
                          aria-label={`Thao tác cho ${item.label}`}
                          value={item.actionType}
                          onChange={(e) =>
                            setPlanItems((prev) =>
                              prev.map((p) => (p.id === item.id ? { ...p, actionType: e.target.value as V10ActionType } : p)),
                            )
                          }
                          style={{ height: 30, padding: '0 24px 0 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.78rem' }}
                        >
                          <option value="adjust_budget">Điều chỉnh NS</option>
                          <option value="pause">Tạm dừng</option>
                          <option value="resume">Bật lại</option>
                        </select>
                      </td>
                      <td className="is-num">
                        {item.actionType === 'adjust_budget' ? (
                          <input
                            type="number"
                            min={-50}
                            max={50}
                            value={item.deltaPct}
                            onChange={(e) =>
                              setPlanItems((prev) =>
                                prev.map((p) => (p.id === item.id ? { ...p, deltaPct: Number(e.target.value) } : p)),
                              )
                            }
                            style={{ width: 72, height: 30, padding: '0 6px', borderRadius: 6, border: '1px solid #cbd5e1', textAlign: 'right' }}
                          />
                        ) : '—'}
                      </td>
                      <td className="is-num">{fmtVnd(item.spend)}</td>
                      <td className="is-num">{fmtVnd(item.costPerC3)}</td>
                      <td>{item.rationale}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => setPlanItems((prev) => prev.filter((p) => p.id !== item.id))}
                        >
                          Gỡ
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ═══════════════ 3. TỰ ĐỘNG HÓA (LIST-FIRST) ═══════════════ */}
      {dest === 'rules' && (
        <section className="v101-table-surface" aria-label="Thư viện quy tắc tự động">
          <div className="v101-table-headbar">
            <div>
              <h2>Thư viện quy tắc tự động</h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                Quy tắc luôn tạo ở trạng thái tắt (Dry-Run mô phỏng trước, không tự động ghi lên nền tảng).
              </p>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setRuleComposerOpen((v) => !v)}>
              {ruleComposerOpen ? 'Đóng trình tạo' : '+ Tạo quy tắc'}
            </button>
          </div>

          {ruleComposerOpen && (
            <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="opt-rule-meta-grid">
                <label className="opt-field">
                  <strong>Tên quy tắc</strong>
                  <input value={ruleName} onChange={(e) => setRuleName(e.target.value)} />
                </label>
                <label className="opt-field">
                  <strong>Chỉ số</strong>
                  <select value={ruleMetric} onChange={(e) => setRuleMetric(e.target.value as 'cost_per_c3' | 'pl_pct' | 'spend')}>
                    <option value="cost_per_c3">Giá C3 (VND)</option>
                    <option value="pl_pct">PL lũy kế (0.3 = 30%)</option>
                    <option value="spend">Chi phí kỳ (VND)</option>
                  </select>
                </label>
                <label className="opt-field">
                  <strong>Toán tử</strong>
                  <select value={ruleOp} onChange={(e) => setRuleOp(e.target.value as '>' | '>=' | '<')}>
                    <option value=">">&gt;</option>
                    <option value=">=">&gt;=</option>
                    <option value="<">&lt;</option>
                  </select>
                </label>
                <label className="opt-field">
                  <strong>Ngưỡng</strong>
                  <input type="number" value={ruleVal} onChange={(e) => setRuleVal(Number(e.target.value))} />
                </label>
                <button type="button" className="btn btn-sm btn-primary" onClick={runDryRun}>
                  Chạy thử Dry-Run
                </button>
              </div>
              {dryRunRows && (
                <div className="v5-table-wrap">
                  <table className="v5-table">
                    <thead>
                      <tr>
                        <th>Đối tượng kiểm thử (Mô phỏng — không ghi nền tảng)</th>
                        <th>Trạng thái khớp</th>
                        <th>Chi tiết đánh giá</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dryRunRows.map((dr, idx) => (
                        <tr key={idx}>
                          <td>{dr.name}</td>
                          <td>
                            <span className={`opt-pill ${dr.matched ? 'is-bad' : 'is-neutral'}`}>
                              {dr.matched ? 'Khớp quy tắc' : 'Không khớp'}
                            </span>
                          </td>
                          <td>{dr.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {savedRules.length === 0 ? (
            <p className="empty" style={{ margin: '12px 0' }}>
              Chưa có quy tắc tự động nào được lưu. Bấm <strong>+ Tạo quy tắc</strong> để chạy thử Dry-Run trên dữ liệu thực tế.
            </p>
          ) : (
            <div className="v5-table-wrap">
              <table className="v5-table">
                <thead>
                  <tr>
                    <th>Tên quy tắc</th>
                    <th>Trạng thái</th>
                    <th>Hành động</th>
                    <th>Lần chạy gần nhất</th>
                  </tr>
                </thead>
                <tbody>
                  {savedRules.map((r) => (
                    <tr key={r.id}>
                      <td><strong>{r.name}</strong></td>
                      <td><span className={`opt-pill ${r.enabled ? 'is-good' : 'is-neutral'}`}>{r.enabled ? 'Đang bật' : 'Tắt (Chỉ giám sát)'}</span></td>
                      <td>{r.action_type ?? '—'}</td>
                      <td>{r.last_run_at ?? 'Chưa chạy'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ═══════════════ 4. NHẬT KÝ (SEPARATED FROM EXECUTION SETTINGS) ═══════════════ */}
      {dest === 'journal' && (
        <section className="v101-table-surface" aria-label="Nhật ký thao tác và đánh giá hậu tối ưu">
          <div className="v101-table-headbar">
            <div>
              <h2>Nhật ký thực thi &amp; Đánh giá hậu tối ưu</h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                Tách biệt rõ bản nháp / xem trước khỏi thao tác đã thực thi thực tế trên nền tảng (đánh giá theo mốc D1/D3/D7/D14/D30).
              </p>
            </div>
            <div className="v101-table-controls">
              <select aria-label="Lọc loại nhật ký" value={journalFilter} onChange={(e) => setJournalFilter(e.target.value as 'all' | 'executed' | 'preview')}>
                <option value="all">Tất cả sự kiện ({drafts.length + executions.length})</option>
                <option value="executed">Đã thực thi nền tảng ({executions.length})</option>
                <option value="preview">Chỉ xem trước / Bị chặn ({drafts.length})</option>
              </select>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSettingsOpen(true)}>
                Mở Quyền thực thi
              </button>
            </div>
          </div>

          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Loại sự kiện</th>
                  <th>Đối tượng</th>
                  <th>Nền tảng</th>
                  <th>Thao tác</th>
                  <th>Trạng thái</th>
                  <th>Thời điểm</th>
                </tr>
              </thead>
              <tbody>
                {(journalFilter === 'all' || journalFilter === 'executed') &&
                  executions.map((ex) => (
                    <tr key={ex.receiptId}>
                      <td><span className="opt-pill is-info">Thực thi nền tảng</span></td>
                      <td><strong>{ex.entityRef.name || ex.entityRef.entityId}</strong></td>
                      <td>{ex.entityRef.provider.toUpperCase()}</td>
                      <td>{ex.actionType}</td>
                      <td><span className={`opt-pill ${ex.status === 'executed_verified' ? 'is-good' : 'is-warn'}`}>{ex.status}</span></td>
                      <td>{ex.executedAt}</td>
                    </tr>
                  ))}
                {(journalFilter === 'all' || journalFilter === 'preview') &&
                  drafts.map((d) => (
                    <tr key={d.draftId}>
                      <td><span className="opt-pill is-neutral">Xem trước (Chưa ghi)</span></td>
                      <td><strong>{d.entityRef.name || d.entityRef.entityId}</strong></td>
                      <td>{d.entityRef.provider.toUpperCase()}</td>
                      <td>{d.actionType}</td>
                      <td>
                        <span className={`opt-pill ${d.eligible ? 'is-good' : 'is-bad'}`}>
                          {d.eligible ? 'Đủ điều kiện · Chưa duyệt' : 'Bị chặn an toàn'}
                        </span>
                      </td>
                      <td>{d.createdAt}</td>
                    </tr>
                  ))}
                {executions.length === 0 && drafts.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>
                      Chưa có sự kiện thực thi hay bản xem trước nào trong phiên này.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* COMPARE MODAL (Vertical metric rows x entity columns — zero horizontal clipping) */}
      {compareOpen && selectedRows.length >= 2 && typeof document !== 'undefined' && createPortal(
        <div className="v101-overlay-backdrop" role="dialog" aria-modal="true" aria-label="So sánh đối tượng" onClick={() => setCompareOpen(false)}>
          <div className="v101-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>So sánh song song ({selectedRows.length} mục)</h3>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng so sánh" onClick={() => setCompareOpen(false)}>×</button>
            </div>
            <div className="v5-table-wrap">
              <table className="v5-table">
                <thead>
                  <tr>
                    <th style={{ minWidth: 160 }}>Chỉ số</th>
                    {selectedRows.slice(0, 6).map((r, i) => (
                      <th key={String(r[grain] ?? i)} className="is-num" style={{ minWidth: 150, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                        {dimensionLabel(grain, r)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Chi phí', (r: ReportRow) => fmtVnd(r.spend)],
                      ['C1 (cộng Ads)', (r: ReportRow) => fmtNum(r.c1)],
                      ['C2 (Click)', (r: ReportRow) => fmtNum(r.c2)],
                      ['C2B (Tin nhắn)', (r: ReportRow) => fmtNum(r.c2b)],
                      ['C3 (Contact MKT)', (r: ReportRow) => fmtNum(r.c3)],
                      ['Giá C3', (r: ReportRow) => fmtVnd(r.cost_per_c3)],
                      ['L4 (ngày tạo C3)', (r: ReportRow) => fmtNum(r.l4)],
                      ['L8 (ngày tạo C3)', (r: ReportRow) => fmtNum(r.l8)],
                      ['DT lũy kế', (r: ReportRow) => fmtVnd(r.collected_revenue)],
                      ['PL lũy kế', (r: ReportRow) => fmtPct(r.pl_pct)],
                    ] as Array<[string, (r: ReportRow) => string]>
                  ).map(([label, fmt]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      {selectedRows.slice(0, 6).map((r, i) => (
                        <td key={String(r[grain] ?? i)} className="is-num">{fmt(r)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* EXECUTION SETTINGS DRAWER (Portaled, cleanly separated from Journal) */}
      {settingsOpen && typeof document !== 'undefined' && createPortal(
        <div className="v101-overlay-backdrop is-right" role="dialog" aria-modal="true" aria-label="Cài đặt quyền thực thi" onClick={() => setSettingsOpen(false)}>
          <div className="v101-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.02rem' }}>Quyền thực thi &amp; An toàn hệ thống</h3>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng quyền thực thi" onClick={() => setSettingsOpen(false)}>×</button>
            </div>
            <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.82rem' }}>
              <div>Chế độ hiện tại: <strong>{policy?.mode === 'read_only' || !policy ? 'Chỉ đọc (Read-only)' : policy.mode === 'manual_approval' ? 'Có quyền · Cần phê duyệt từng thao tác' : 'Tự động có kiểm soát'}</strong></div>
              <div>Kill Switch khẩn cấp: <strong>{policy?.killSwitchActive ? 'Đang kích hoạt (Khóa mọi ghi)' : 'Tắt'}</strong></div>
              <div>Giới hạn tăng/giảm ngân sách mỗi lần: <strong>±{policy?.maxBudgetDeltaPct ?? 20}%</strong></div>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: '0.86rem' }}>Ma trận năng lực nền tảng</strong>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={async () => {
                    const r = await fetch('/api/marcom/v10/actions', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ mode: 'recheck_capabilities' }),
                    });
                    const j = (await r.json().catch(() => ({}))) as { capabilities?: V10ProviderCapabilityRow[] };
                    if (Array.isArray(j.capabilities)) setCapabilities(j.capabilities);
                  }}
                >
                  Kiểm tra lại quyền
                </button>
              </div>
              <div className="v5-table-wrap">
                <table className="v5-table">
                  <thead>
                    <tr>
                      <th>Nền tảng</th>
                      <th>Đọc</th>
                      <th>Bật / Tắt</th>
                      <th>Sửa ngân sách</th>
                    </tr>
                  </thead>
                  <tbody>
                    {capabilities.map((cap) => {
                      const canPause = cap.operations.pause.campaign === 'authorized_ready';
                      const canBudget = cap.operations.adjust_budget.campaign === 'authorized_ready';
                      return (
                        <tr key={cap.provider}>
                          <td><strong>{cap.provider.toUpperCase()}</strong></td>
                          <td><span className={`opt-pill ${cap.liveReadVerified ? 'is-good' : 'is-bad'}`}>{cap.liveReadVerified ? 'Có' : 'Chưa'}</span></td>
                          <td><span className={`opt-pill ${canPause ? 'is-good' : 'is-warn'}`}>{canPause ? 'Có quyền · Chưa duyệt' : 'Bị chặn'}</span></td>
                          <td><span className={`opt-pill ${canBudget ? 'is-good' : 'is-warn'}`}>{canBudget ? 'Có quyền · Chưa duyệt' : 'Bị chặn'}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <p style={{ fontSize: '0.78rem', color: '#64748b', margin: 0 }}>
              Thay đổi chế độ thực thi, Kill Switch và hạn mức được quản trị tập trung tại cấu hình bảo mật (yêu cầu phê duyệt của Chủ sở hữu).
            </p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
