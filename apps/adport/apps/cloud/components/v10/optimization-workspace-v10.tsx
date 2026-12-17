'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import { DATE_PRESETS, resolveDatePreset, type DatePresetKey } from '@/lib/cloud/ads-metric-catalog';
import {
  DIMENSIONS,
  dimensionLabel,
  viDate,
  type BusinessReport,
  type ConditionGroup,
  type Dimension,
  type FilterValues,
  type KpiFilterSpec,
  type ReportBlock,
  type ReportRow,
  type Selection,
} from '@/lib/cloud/business-report';
import {
  BusinessMetricPicker,
  BusinessTable,
  conditionPayload,
} from '@/components/v5/business-report-controls';
import {
  MKT_DUAL_METRICS,
  MKT_SHORT_LABELS,
  buildMarketingColumnGroups,
} from '@/components/v5/business-workspace';
import { UnifiedFilterBar } from '@/components/v5/unified-filter-bar';
import type {
  V10ActionDraft,
  V10ActionType,
  V10EntityLevel,
  V10ExecutionMode,
  V10ExecutionPolicy,
  V10ExecutionReceipt,
  V10Provider,
  V10ProviderCapabilityRow,
} from '@/lib/cloud/v10-action-executor';
import './optimization-workspace-v10.css';

type SubviewKey = 'ads' | 'issues' | 'plans' | 'rules' | 'history';
type HierarchyLevel = 'tracking' | 'account' | 'campaign' | 'adset' | 'ad';
type OptStatusFilter = 'all' | 'needs_action' | 'scale_opportunity' | 'watching' | 'insufficient_data';
type DrawerTab = 'overview' | 'evidence' | 'actions' | 'history';

const HIERARCHY_TABS: Array<{ id: HierarchyLevel; label: string }> = [
  { id: 'tracking', label: 'Mã quảng cáo' },
  { id: 'account', label: 'Tài khoản' },
  { id: 'campaign', label: 'Chiến dịch' },
  { id: 'adset', label: 'Nhóm quảng cáo' },
  { id: 'ad', label: 'Quảng cáo (ID)' },
];

const QUICK_FILTER_FIELDS: Dimension[] = ['platform', 'marketer', 'page', 'product'];
const ALL_FILTER_FIELDS = Object.keys(DIMENSIONS) as Dimension[];

interface DiagnosisItem {
  id: string;
  queueType: string;
  severity: 'critical' | 'warning' | 'opportunity' | 'info';
  provider: string;
  entityId: string;
  entityName: string;
  title: string;
  reasons: string[];
  recommendedAction: string;
  actionType: string;
  confidenceLabel: string;
  expectedOutcome?: string;
  observedMetrics: Record<string, number | null | undefined>;
  entityRef?: {
    provider: V10Provider;
    accountId: string;
    entityLevel: V10EntityLevel;
    entityId: string;
    name?: string;
  };
}

interface PersistedRule {
  id: string;
  name: string;
  enabled?: boolean;
  entity_level?: string;
  action_type?: string;
  condition?: Record<string, unknown>;
}

interface PostActionEvalRow {
  id: string;
  provider: string;
  entity_id: string;
  action_type: string;
  status: string;
  evaluation_d1?: Record<string, unknown>;
  evaluation_d3?: Record<string, unknown>;
  evaluation_d7?: Record<string, unknown>;
  evaluation_d14?: Record<string, unknown>;
  evaluation_d30?: Record<string, unknown>;
}

interface RuleCondition {
  id: string;
  metric: 'cost_per_c3' | 'pl_pct' | 'spend' | 'c3';
  operator: '>' | '>=' | '<' | '<=';
  value: number;
}

interface RuleGroup {
  id: string;
  logic: 'AND' | 'OR';
  conditions: RuleCondition[];
}

export interface OptimizationWorkspaceV10Props {
  initialFrom: string;
  initialTo: string;
  initialCapabilities: V10ProviderCapabilityRow[];
  initialPolicy: V10ExecutionPolicy;
  initialLedger: { drafts: V10ActionDraft[]; receipts: V10ExecutionReceipt[] };
  initialRules?: PersistedRule[];
}

function fmtVnd(n: unknown): string {
  const num = Number(n);
  if (n === null || n === undefined || !Number.isFinite(num)) return '—';
  return `${Math.round(num).toLocaleString('vi-VN')} ₫`;
}

function fmtNum(n: unknown): string {
  const num = Number(n);
  if (n === null || n === undefined || !Number.isFinite(num)) return '—';
  return Math.round(num).toLocaleString('vi-VN');
}

function fmtPct(n: unknown): string {
  const num = Number(n);
  if (n === null || n === undefined || !Number.isFinite(num)) return '—';
  const pct = Math.abs(num) <= 2 ? num * 100 : num;
  return `${pct.toFixed(1)}%`;
}

function kpiTonePl(pl: unknown): 'good' | 'warn' | 'bad' | 'neutral' {
  const num = Number(pl);
  if (pl === null || pl === undefined || !Number.isFinite(num)) return 'neutral';
  const pct = Math.abs(num) <= 2 ? num * 100 : num;
  if (pct < 28) return 'good';
  if (pct <= 30) return 'warn';
  return 'bad';
}

function kpiToneC3(cost: unknown): 'good' | 'warn' | 'bad' | 'neutral' {
  const num = Number(cost);
  if (cost === null || cost === undefined || !Number.isFinite(num)) return 'neutral';
  if (num < 180_000) return 'good';
  if (num <= 200_000) return 'warn';
  return 'bad';
}

function parseProvider(raw: unknown): V10Provider {
  const s = String(raw ?? '').toLowerCase();
  return s.includes('tiktok') ? 'tiktok' : 'meta';
}

function extractEntityRef(level: HierarchyLevel, row: ReportRow): {
  provider: V10Provider;
  accountId: string;
  entityLevel: V10EntityLevel;
  entityId: string;
  name: string;
} {
  const dimKey = String(row[level] ?? row.key ?? '');
  const parts = dimKey.split('|');
  const label = dimensionLabel(level, row);
  const meta = (row.entityMeta ?? {}) as Record<string, unknown>;
  const provider = parseProvider(
    row.provider ?? (parts.length >= 2 ? parts[0] : undefined) ?? (label.toLowerCase().includes('tiktok') ? 'tiktok' : 'meta'),
  );
  const accountId = String(row.account_id ?? (parts.length >= 3 ? parts[1] : '') ?? 'unknown');
  const entityId = String(
    meta.adEntityId ?? row.entity_id ?? (parts.length >= 3 ? parts[2] : parts[parts.length - 1]) ?? dimKey,
  );
  const entityLevel: V10EntityLevel = level === 'tracking' ? 'ad' : level;
  return { provider, accountId, entityLevel, entityId, name: label };
}

function modeLabelVi(mode: V10ExecutionMode): string {
  if (mode === 'manual_approval') return 'Duyệt từng thao tác';
  if (mode === 'rule_auto') return 'Tự động theo quy tắc';
  return 'Đề xuất & Xem trước';
}

function formatEvalBadge(ev: Record<string, unknown> | undefined): string {
  if (!ev) return '—';
  if (ev.applicable === false) return 'Chưa thực thi';
  if (ev.mature === false) return `Chờ chín (${String(ev.completePostDays ?? 0)}/${String(ev.expectedDays ?? '?')}d)`;
  return `${Number(ev.daysObserved ?? 0)}d · ${fmtVnd(ev.spend)}`;
}

export function OptimizationWorkspaceV10({
  initialFrom,
  initialTo,
  initialCapabilities,
  initialPolicy,
  initialLedger,
  initialRules = [],
}: OptimizationWorkspaceV10Props) {
  const { askCopilot, updateState } = useGlobalAnalysis();

  const [activeSubview, setActiveSubview] = useState<SubviewKey>('ads');
  // Default to `tracking` (Mã quảng cáo) — matches Hiệu quả Marketing so all 29 BC MKT TT columns are populated
  const [hierarchy, setHierarchy] = useState<HierarchyLevel>('tracking');
  const [datePreset, setDatePreset] = useState<DatePresetKey>('30d');
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>({ from: initialFrom, to: initialTo });

  // Tab 1 (Tối ưu quảng cáo) full BI filters
  const [filters, setFilters] = useState<FilterValues>({});
  const [conditions, setConditions] = useState<ConditionGroup | undefined>(undefined);
  const [metricConditions, setMetricConditions] = useState<ConditionGroup | undefined>(undefined);
  const [kpiFilter, setKpiFilter] = useState<KpiFilterSpec | null>(null);
  const [search, setSearch] = useState('');
  const [optStatusFilter, setOptStatusFilter] = useState<OptStatusFilter>('all');
  const [hideUnmapped, setHideUnmapped] = useState(false);
  const [metrics, setMetrics] = useState<string[]>([...MKT_DUAL_METRICS]);
  const [sort, setSort] = useState<{ field: string; direction: 'asc' | 'desc' }>({ field: 'spend', direction: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Tab 2 (Việc cần xử lý) dedicated filters — actually filter decisionQueue!
  const [issuePlatformFilter, setIssuePlatformFilter] = useState<'all' | 'meta' | 'tiktok'>('all');
  const [issueSeverityFilter, setIssueSeverityFilter] = useState<'all' | 'critical' | 'warning' | 'opportunity'>('all');
  const [issueTypeFilter, setIssueTypeFilter] = useState<string>('all');
  const [issueSearch, setIssueSearch] = useState('');

  // Tab 4 (Quy tắc tự động) dedicated saved-rules filter
  const [ruleStatusFilter, setRuleStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');

  // Tab 5 (Lịch sử & kết quả) dedicated ledger filter
  const [historyPlatformFilter, setHistoryPlatformFilter] = useState<'all' | 'meta' | 'tiktok'>('all');

  // Live report & optimization states
  const [reportData, setReportData] = useState<BusinessReport | null>(null);
  const [diagnosisQueue, setDiagnosisQueue] = useState<DiagnosisItem[]>([]);
  const [dataReadiness, setDataReadiness] = useState<{ label?: string } | null>(null);
  const [budgetPlan, setBudgetPlan] = useState<Record<string, unknown> | null>(null);
  const [budgetPlanError, setBudgetPlanError] = useState<string | null>(null);
  const [budgetPlanRetryNonce, setBudgetPlanRetryNonce] = useState(0);
  const [savedRules, setSavedRules] = useState<PersistedRule[]>(initialRules);
  const [evalRows, setEvalRows] = useState<PostActionEvalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Row selection, lifecycle, slide-over investigation drawer & modals
  const [selection, setSelection] = useState<Selection[]>([]);
  const [lifecycleMap, setLifecycleMap] = useState<Record<string, 'watching' | 'snoozed'>>({});
  const [activeRow, setActiveRow] = useState<ReportRow | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('overview');
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);

  // V10 Action Boundary state
  const [capabilities, setCapabilities] = useState<V10ProviderCapabilityRow[]>(initialCapabilities);
  const [policy, setPolicy] = useState<V10ExecutionPolicy>(initialPolicy);
  const [ledger, setLedger] = useState(initialLedger);
  const [policySaving, setPolicySaving] = useState(false);
  const [previewModal, setPreviewModal] = useState<{
    loading: boolean;
    approving?: boolean;
    draft: V10ActionDraft | null;
    bulk: { totalSelected: number; eligible: V10ActionDraft[]; rejected: V10ActionDraft[] } | null;
    error: string | null;
    actionLabel: string;
    approvedNotice?: string | null;
  } | null>(null);

  // Plan builder state
  const [planRows, setPlanRows] = useState<
    Array<{ key: string; label: string; spend: number; cost_per_c3: unknown; pl_pct: unknown; ref: ReturnType<typeof extractEntityRef> }>
  >([]);
  const [planDeltaPct, setPlanDeltaPct] = useState<number>(15);

  // Visual AND/OR Rule Builder state
  const [ruleName, setRuleName] = useState('Cảnh báo Giá C3 vượt 180k khi chi tiêu >= 500k');
  const [ruleScope, setRuleScope] = useState<'campaign' | 'adset' | 'ad'>('adset');
  const [ruleAction, setRuleAction] = useState<'alert_only' | 'suggest_pause' | 'suggest_reduce_15'>('alert_only');
  const [ruleCooldownMin, setRuleCooldownMin] = useState<number>(360);
  const [ruleMinSampleC3, setRuleMinSampleC3] = useState<number>(5);
  const [ruleGroups, setRuleGroups] = useState<RuleGroup[]>([
    {
      id: 'g1',
      logic: 'AND',
      conditions: [
        { id: 'c1', metric: 'cost_per_c3', operator: '>', value: 180000 },
        { id: 'c2', metric: 'spend', operator: '>=', value: 500000 },
      ],
    },
  ]);
  const [dryRunResult, setDryRunResult] = useState<{ matched: number; sampleNames: string[] } | null>(null);
  const [savingRule, setSavingRule] = useState(false);

  useEffect(() => {
    updateState({
      currentPage: '/dashboard/marcom/optimization',
      activeReport: 'optimization_center',
      dateRange,
    });
  }, [dateRange, updateState]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 4000);
  }, []);

  const handleQuickDatePreset = (preset: DatePresetKey) => {
    setDatePreset(preset);
    if (preset !== 'custom') {
      setDateRange(resolveDatePreset(preset));
      setBudgetPlan(null);
    }
  };

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const effectiveSort = metrics.includes(sort.field) || sort.field === hierarchy ? sort.field : 'spend';
      const [biRes, optRes] = await Promise.all([
        fetch('/api/marcom/v6/bi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            view: 'performance',
            scope: 'marketing',
            dateRange,
            groupBy: [hierarchy],
            filters,
            ...(conditions ? { conditions: conditionPayload(conditions) } : {}),
            ...(metricConditions ? { metricConditions: conditionPayload(metricConditions, true) } : {}),
            ...(kpiFilter ? { kpiFilter } : {}),
            columns: [hierarchy, ...metrics],
            sort: { field: effectiveSort, direction: sort.direction },
            pagination: { page: 1, pageSize: 500 },
          }),
        }),
        fetch('/api/marcom/v6/optimization', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'diagnosis',
            dateRange,
            entityLevel: 'campaign',
          }),
        }),
      ]);

      const biJson = (await biRes.json().catch(() => ({}))) as BusinessReport & { error?: string };
      if (!biRes.ok) {
        throw new Error(biJson.error || `Không tải được dữ liệu hiệu suất (HTTP ${biRes.status})`);
      }
      setReportData(biJson);

      if (optRes.ok) {
        const optJson = (await optRes.json().catch(() => ({}))) as {
          decisionQueue?: Array<Record<string, unknown>>;
          dataReadiness?: { label?: string };
        };
        const rawQueue = Array.isArray(optJson.decisionQueue) ? optJson.decisionQueue : [];
        const queue: DiagnosisItem[] = rawQueue.map((d, idx) => {
          const eRef = (d.entityRef && typeof d.entityRef === 'object' ? d.entityRef : undefined) as DiagnosisItem['entityRef'];
          const prov = String(d.provider ?? d.platform ?? eRef?.provider ?? 'meta');
          const eid = String(d.entityId ?? eRef?.entityId ?? '');
          const ename = String(d.entityName ?? eRef?.name ?? d.title ?? eid);
          const causes = Array.isArray(d.reasons)
            ? (d.reasons as string[])
            : Array.isArray(d.possibleCauses)
              ? (d.possibleCauses as string[])
              : [];
          const sev = String(d.severity ?? 'info');
          const normSev: DiagnosisItem['severity'] =
            sev === 'critical' || sev === 'warning' || sev === 'opportunity' ? sev : 'info';
          return {
            id: String(d.id ?? d.dedupKey ?? `issue_${idx}`),
            queueType: String(d.queueType ?? 'general'),
            severity: normSev,
            provider: prov,
            entityId: eid,
            entityName: ename,
            title: String(d.title ?? ename),
            reasons: causes,
            recommendedAction: String(d.recommendedAction ?? ''),
            actionType: String(d.actionType ?? d.proposedActionType ?? 'review'),
            confidenceLabel: String(d.confidenceLabel ?? d.dataConfidence ?? 'Trung bình'),
            expectedOutcome: d.expectedOutcome
              ? String(d.expectedOutcome)
              : d.expectedBenefitHypothesis
                ? String(d.expectedBenefitHypothesis)
                : undefined,
            observedMetrics: (d.observedMetrics && typeof d.observedMetrics === 'object' ? d.observedMetrics : {}) as Record<
              string,
              number | null | undefined
            >,
            entityRef: eRef,
          };
        });
        setDiagnosisQueue(queue);
        setDataReadiness(optJson.dataReadiness ?? null);
        if (queue.length > 0 && !selectedIssueId) {
          setSelectedIssueId(queue[0]?.id ?? null);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi tải dữ liệu thực tế.');
    } finally {
      setLoading(false);
    }
  }, [dateRange, hierarchy, filters, conditions, metricConditions, kpiFilter, metrics, sort, selectedIssueId]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    setPage(1);
  }, [hierarchy, search, optStatusFilter, hideUnmapped, pageSize, dateRange, filters]);

  // Escape key closes topmost overlay cleanly (preview modal -> compare modal -> inspector drawer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (previewModal) {
        setPreviewModal(null);
      } else if (compareOpen) {
        setCompareOpen(false);
      } else if (activeRow) {
        setActiveRow(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewModal, compareOpen, activeRow]);

  // Lazy-load secondary tabs on demand
  useEffect(() => {
    if (activeSubview === 'plans' && !budgetPlan) {
      setBudgetPlanError(null);
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'budget_plan', dateRange }),
      })
        .then(async (r) => {
          const payload = (await r.json().catch(() => ({}))) as Record<string, unknown>;
          if (!r.ok) {
            throw new Error(String(payload.error ?? `Không thể tải gợi ý ngân sách (HTTP ${r.status}).`));
          }
          setBudgetPlan(payload);
        })
        .catch((err) => {
          setBudgetPlanError(err instanceof Error ? err.message : 'Không thể tải dữ liệu kế hoạch ngân sách.');
        });
    }
    if (activeSubview === 'rules' || activeSubview === 'history') {
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'list', dateRange }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { rules?: PersistedRule[]; actions?: PostActionEvalRow[] } | null) => {
          if (!j) return;
          if (Array.isArray(j.rules)) setSavedRules(j.rules);
          if (Array.isArray(j.actions)) setEvalRows(j.actions);
        })
        .catch(() => {});
    }
  }, [activeSubview, budgetPlan, dateRange, budgetPlanRetryNonce]);

  const refreshV10Boundary = useCallback(async (forceRefresh = false) => {
    const res = await fetch('/api/marcom/v10/actions', {
      method: forceRefresh ? 'POST' : 'GET',
      headers: forceRefresh ? { 'Content-Type': 'application/json' } : undefined,
      body: forceRefresh ? JSON.stringify({ action: 'capabilities', forceRefresh: true }) : undefined,
    });
    if (res.ok) {
      const json = (await res.json()) as {
        capabilities?: V10ProviderCapabilityRow[];
        policy?: V10ExecutionPolicy;
        ledger?: { drafts: V10ActionDraft[]; receipts: V10ExecutionReceipt[] };
      };
      if (json.capabilities) setCapabilities(json.capabilities);
      if (json.policy) setPolicy(json.policy);
      if (json.ledger) setLedger(json.ledger);
    }
  }, []);

  const diagnosisByEntity = useMemo(() => {
    const map = new Map<string, DiagnosisItem>();
    for (const d of diagnosisQueue) {
      if (d.entityId && !map.has(d.entityId)) map.set(d.entityId, d);
      if (d.entityName && !map.has(d.entityName.toLowerCase())) map.set(d.entityName.toLowerCase(), d);
    }
    return map;
  }, [diagnosisQueue]);

  const getRowOptBadge = useCallback(
    (row: ReportRow) => {
      const ref = extractEntityRef(hierarchy, row);
      const diag = diagnosisByEntity.get(ref.entityId) ?? diagnosisByEntity.get(ref.name.toLowerCase());
      const plTone = kpiTonePl(row.pl_pct);
      const c3Tone = kpiToneC3(row.cost_per_c3);
      const rowKey = String(row[hierarchy] ?? row.key ?? '');
      const lc = lifecycleMap[rowKey];
      if (lc === 'watching') return { tone: 'is-warn' as const, label: 'Đang theo dõi', key: 'watching' as const };
      if (diag?.severity === 'critical' || plTone === 'bad' || c3Tone === 'bad') {
        return { tone: 'is-bad' as const, label: 'Cần xử lý', key: 'needs_action' as const };
      }
      if (diag?.severity === 'opportunity' || (plTone === 'good' && Number(row.c3 ?? 0) >= 5)) {
        return { tone: 'is-good' as const, label: 'Cơ hội tăng', key: 'scale_opportunity' as const };
      }
      if (plTone === 'warn' || c3Tone === 'warn') {
        return { tone: 'is-warn' as const, label: 'Theo dõi', key: 'needs_action' as const };
      }
      if (row.c3 == null) {
        return { tone: 'is-neutral' as const, label: 'Chưa gán C3', key: 'insufficient_data' as const };
      }
      return { tone: 'is-neutral' as const, label: 'Ổn định', key: 'all' as const };
    },
    [hierarchy, diagnosisByEntity, lifecycleMap],
  );

  const filteredBlock = useMemo(() => {
    if (!reportData) return { block: undefined as ReportBlock | undefined, totalMatched: 0, totalPages: 1, safePage: 1 };
    const q = search.trim().toLocaleLowerCase('vi');
    let list = reportData.rows ?? [];
    if (hideUnmapped) {
      list = list.filter((r) => r[hierarchy] !== 'unknown' && r[hierarchy] !== 'unmapped' && r[hierarchy] != null);
    }
    if (optStatusFilter !== 'all') {
      list = list.filter((r) => getRowOptBadge(r).key === optStatusFilter);
    }
    if (q) {
      list = list.filter((r) => {
        const lbl = dimensionLabel(hierarchy, r);
        const meta = (r.entityMeta ?? {}) as Record<string, unknown>;
        const hay = [lbl, String(r[hierarchy] ?? ''), String(meta.marketer ?? ''), String(meta.page ?? '')]
          .join(' ')
          .toLocaleLowerCase('vi');
        return hay.includes(q);
      });
    }
    const totalMatched = list.length;
    const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return {
      block: {
        summary: reportData.summary ?? {},
        rows: list.slice(start, start + pageSize),
      },
      totalMatched,
      totalPages,
      safePage,
    };
  }, [reportData, hierarchy, search, hideUnmapped, optStatusFilter, page, pageSize, getRowOptBadge]);

  const columnGroups = useMemo(() => buildMarketingColumnGroups(metrics), [metrics]);

  const toggleRowSelection = (next: Selection) => {
    const val = next[hierarchy];
    if (!val) return;
    setSelection((prev) =>
      prev.some((s) => s[hierarchy] === val) ? prev.filter((s) => s[hierarchy] !== val) : [...prev, next],
    );
  };

  const selectedRows = useMemo(() => {
    if (!reportData || selection.length === 0) return [];
    const set = new Set(selection.map((s) => s[hierarchy]));
    return (reportData.rows ?? []).filter((r) => set.has(String(r[hierarchy] ?? 'unknown')));
  }, [reportData, selection, hierarchy]);

  const openLiveActionPreview = async (
    target: { provider: V10Provider; accountId: string; entityLevel: V10EntityLevel; entityId: string; name?: string },
    actionType: V10ActionType,
    budgetDeltaPct?: number,
  ) => {
    const labelMap: Record<V10ActionType, string> = {
      pause: 'Tạm dừng quảng cáo',
      resume: 'Bật lại quảng cáo',
      adjust_budget: `Điều chỉnh ngân sách (${budgetDeltaPct && budgetDeltaPct > 0 ? '+' : ''}${budgetDeltaPct ?? 0}%)`,
    };
    setPreviewModal({ loading: true, draft: null, bulk: null, error: null, actionLabel: labelMap[actionType], approvedNotice: null });
    try {
      const res = await fetch('/api/marcom/v10/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          entityRef: target,
          actionType,
          budgetDeltaPct: budgetDeltaPct ?? null,
          currency: 'VND',
        }),
      });
      const json = (await res.json()) as { draft?: V10ActionDraft; error?: string };
      if (!res.ok || !json.draft) throw new Error(json.error || 'Không tạo được bản xem trước hành động.');
      setPreviewModal({ loading: false, draft: json.draft, bulk: null, error: null, actionLabel: labelMap[actionType], approvedNotice: null });
      void refreshV10Boundary();
    } catch (err) {
      setPreviewModal({
        loading: false,
        draft: null,
        bulk: null,
        error: err instanceof Error ? err.message : 'Lỗi xem trước thao tác.',
        actionLabel: labelMap[actionType],
        approvedNotice: null,
      });
    }
  };

  const handleApproveDraft = async (draft: V10ActionDraft) => {
    setPreviewModal((prev) => (prev ? { ...prev, approving: true, error: null } : prev));
    try {
      const res = await fetch('/api/marcom/v10/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', draftId: draft.draftId, payloadHash: draft.payloadHash }),
      });
      const json = (await res.json()) as { draft?: V10ActionDraft; error?: string };
      if (!res.ok || !json.draft) throw new Error(json.error || 'Không phê duyệt được bản nháp.');
      setPreviewModal((prev) =>
        prev
          ? {
              ...prev,
              approving: false,
              draft: json.draft ?? prev.draft,
              approvedNotice: `Đã phê duyệt bản nháp gắn mã xác thực ${draft.payloadHash.slice(0, 12)}… (hiệu lực 15 phút).`,
            }
          : prev,
      );
      void refreshV10Boundary();
    } catch (err) {
      setPreviewModal((prev) =>
        prev ? { ...prev, approving: false, error: err instanceof Error ? err.message : 'Lỗi phê duyệt.' } : prev,
      );
    }
  };

  const openBulkActionPreview = async (
    actionType: V10ActionType,
    budgetDeltaPct?: number,
    customRefs?: Array<ReturnType<typeof extractEntityRef>>,
  ) => {
    const targets = customRefs ?? selectedRows.map((r) => extractEntityRef(hierarchy, r));
    if (targets.length === 0) return;
    setPreviewModal({
      loading: true,
      draft: null,
      bulk: null,
      error: null,
      actionLabel: `Xem trước hàng loạt (${targets.length} mục)`,
    });
    try {
      const res = await fetch('/api/marcom/v10/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_preview',
          actionType,
          budgetDeltaPct: budgetDeltaPct ?? null,
          targets,
        }),
      });
      const json = (await res.json()) as {
        totalSelected?: number;
        eligible?: V10ActionDraft[];
        rejected?: V10ActionDraft[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Lỗi xem trước hàng loạt.');
      setPreviewModal({
        loading: false,
        draft: null,
        bulk: {
          totalSelected: json.totalSelected ?? targets.length,
          eligible: json.eligible ?? [],
          rejected: json.rejected ?? [],
        },
        error: null,
        actionLabel: `Xem trước hàng loạt (${targets.length} mục)`,
      });
      void refreshV10Boundary();
    } catch (err) {
      setPreviewModal({
        loading: false,
        draft: null,
        bulk: null,
        error: err instanceof Error ? err.message : 'Lỗi xem trước hàng loạt.',
        actionLabel: 'Xem trước hàng loạt',
      });
    }
  };

  const handleUpdatePolicy = async (patch: Partial<V10ExecutionPolicy>) => {
    setPolicySaving(true);
    try {
      const res = await fetch('/api/marcom/v10/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_policy', policy: patch }),
      });
      const json = (await res.json()) as { policy?: V10ExecutionPolicy; error?: string };
      if (!res.ok || !json.policy) throw new Error(json.error || 'Không cập nhật được cài đặt vận hành.');
      setPolicy(json.policy);
      showToast(`Đã lưu cài đặt vận hành (${modeLabelVi(json.policy.mode)}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi cập nhật cài đặt.');
    } finally {
      setPolicySaving(false);
    }
  };

  const runVisualRuleDryRun = () => {
    const sourceRows = reportData?.rows ?? [];
    const matched = sourceRows.filter((r) => {
      if (Number(r.c3 ?? 0) < ruleMinSampleC3 && ruleMinSampleC3 > 0) return false;
      return ruleGroups.every((g) => {
        const evalCond = (c: RuleCondition) => {
          const raw = r[c.metric];
          if (raw === null || raw === undefined) return false;
          let val = Number(raw);
          if (!Number.isFinite(val)) return false;
          if (c.metric === 'pl_pct' && Math.abs(val) <= 2) val *= 100;
          if (c.operator === '>') return val > c.value;
          if (c.operator === '>=') return val >= c.value;
          if (c.operator === '<') return val < c.value;
          return val <= c.value;
        };
        return g.logic === 'AND' ? g.conditions.every(evalCond) : g.conditions.some(evalCond);
      });
    });
    setDryRunResult({
      matched: matched.length,
      sampleNames: matched.slice(0, 6).map((m) => dimensionLabel(hierarchy, m)),
    });
  };

  const saveInactiveRule = async () => {
    setSavingRule(true);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'manage',
          entity: 'rule',
          action: 'upsert',
          item: {
            name: ruleName.trim() || 'Quy tắc tối ưu mới',
            enabled: false,
            entity_level: ruleScope,
            action_type: ruleAction,
            cooldown_minutes: ruleCooldownMin,
            condition: { groups: ruleGroups, min_sample_c3: ruleMinSampleC3 },
          },
        }),
      });
      if (!res.ok) throw new Error('Không lưu được quy tắc.');
      showToast('Đã lưu quy tắc mới ở trạng thái Chưa bật.');
      void loadWorkspaceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi lưu quy tắc.');
    } finally {
      setSavingRule(false);
    }
  };

  const refreshPostActionEval = async () => {
    const res = await fetch('/api/marcom/v6/optimization', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'evaluate_outcomes' }),
    });
    if (res.ok) {
      const json = (await res.json()) as { actions?: PostActionEvalRow[]; evaluatedCount?: number };
      if (Array.isArray(json.actions)) setEvalRows(json.actions);
      showToast(`Đã cập nhật đánh giá sau thực thi D1–D30 (${json.evaluatedCount ?? 0} thao tác).`);
    }
  };

  const filteredIssues = useMemo(() => {
    const q = issueSearch.trim().toLocaleLowerCase('vi');
    return diagnosisQueue.filter((d) => {
      if (issuePlatformFilter !== 'all' && parseProvider(d.provider) !== issuePlatformFilter) return false;
      if (issueSeverityFilter !== 'all' && d.severity !== issueSeverityFilter) return false;
      if (issueTypeFilter !== 'all' && d.queueType !== issueTypeFilter) return false;
      if (q && !d.title.toLocaleLowerCase('vi').includes(q) && !d.entityName.toLocaleLowerCase('vi').includes(q)) return false;
      return true;
    });
  }, [diagnosisQueue, issuePlatformFilter, issueSeverityFilter, issueTypeFilter, issueSearch]);

  const filteredRules = useMemo(() => {
    if (ruleStatusFilter === 'enabled') return savedRules.filter((r) => Boolean(r.enabled));
    if (ruleStatusFilter === 'disabled') return savedRules.filter((r) => !r.enabled);
    return savedRules;
  }, [savedRules, ruleStatusFilter]);

  const filteredDrafts = useMemo(() => {
    if (historyPlatformFilter === 'all') return ledger.drafts;
    return ledger.drafts.filter((d) => d.entityRef.provider === historyPlatformFilter);
  }, [ledger.drafts, historyPlatformFilter]);

  const filteredEvalRows = useMemo(() => {
    if (historyPlatformFilter === 'all') return evalRows;
    return evalRows.filter((e) => parseProvider(e.provider) === historyPlatformFilter);
  }, [evalRows, historyPlatformFilter]);

  const activeIssue = filteredIssues.find((d) => d.id === selectedIssueId) ?? filteredIssues[0] ?? null;
  const summary = reportData?.summary ?? {};
  const activeRef = activeRow ? extractEntityRef(hierarchy, activeRow) : null;

  return (
    <div className="v5-page" data-testid="v10-optimization-workspace">
      {/* Clean Page Header matching Hiệu quả Marketing */}
      <div className="v5-head">
        <div>
          <h1>Trung tâm tối ưu</h1>
          <p className="business-subtitle">
            Phân tích hiệu suất quảng cáo, xử lý cảnh báo KPI, lập kế hoạch ngân sách và quy tắc tối ưu
          </p>
        </div>
        <div className="business-inline">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void loadWorkspaceData()} disabled={loading}>
            {loading ? 'Đang tải…' : 'Làm mới'}
          </button>
        </div>
      </div>

      {/* Native .v5-tabs — each tab owns ONLY the filters that genuinely apply to its dataset */}
      <div className="v5-tabs" role="tablist" aria-label="Phân khu Trung tâm tối ưu">
        <button type="button" role="tab" aria-selected={activeSubview === 'ads'} className={`v5-tab ${activeSubview === 'ads' ? 'is-active' : ''}`} onClick={() => setActiveSubview('ads')}>
          Tối ưu quảng cáo ({filteredBlock.totalMatched})
        </button>
        <button type="button" role="tab" aria-selected={activeSubview === 'issues'} className={`v5-tab ${activeSubview === 'issues' ? 'is-active' : ''}`} onClick={() => setActiveSubview('issues')}>
          Việc cần xử lý ({diagnosisQueue.length})
        </button>
        <button type="button" role="tab" aria-selected={activeSubview === 'plans'} className={`v5-tab ${activeSubview === 'plans' ? 'is-active' : ''}`} onClick={() => setActiveSubview('plans')}>
          Kế hoạch tối ưu ({planRows.length})
        </button>
        <button type="button" role="tab" aria-selected={activeSubview === 'rules'} className={`v5-tab ${activeSubview === 'rules' ? 'is-active' : ''}`} onClick={() => setActiveSubview('rules')}>
          Quy tắc tự động ({savedRules.length})
        </button>
        <button type="button" role="tab" aria-selected={activeSubview === 'history'} className={`v5-tab ${activeSubview === 'history' ? 'is-active' : ''}`} onClick={() => setActiveSubview('history')}>
          Lịch sử &amp; kết quả ({ledger.drafts.length + ledger.receipts.length})
        </button>
      </div>

      {toastMsg && (
        <p role="status" className="business-inline-note" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{toastMsg}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setToastMsg(null)}>×</button>
        </p>
      )}
      {errorMsg && <p role="alert">{errorMsg}</p>}

      {/* ═══════════════════════════════════════════════════════════════════════════
          SUBVIEW 1: TỐI ƯU QUẢNG CÁO — Owns UnifiedFilterBar + 4 KPI Cards + Shared BusinessTable
         ═══════════════════════════════════════════════════════════════════════════ */}
      {activeSubview === 'ads' && (
        <>
          <UnifiedFilterBar
            dateRange={dateRange}
            onDateRangeChange={(next) => {
              setDateRange(next);
              setBudgetPlan(null);
            }}
            datePreset={datePreset}
            onDatePresetChange={setDatePreset}
            scope="marketing"
            filters={filters}
            onFiltersChange={setFilters}
            conditions={conditions}
            metricConditions={metricConditions}
            onConditionsChange={(rowsCond, metCond) => {
              setConditions(rowsCond);
              setMetricConditions(metCond);
            }}
            kpiFilter={kpiFilter}
            onKpiFilterChange={setKpiFilter}
            options={reportData?.filterOptions}
            quickFields={QUICK_FILTER_FIELDS}
            allowedFields={ALL_FILTER_FIELDS}
            showKpiQuickFilter={false}
          />

          <div className="opt-kpi-strip">
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">Tổng chi tiêu kỳ</span>
              <span className="opt-kpi-value">{fmtVnd(summary.spend)}</span>
              <span className="opt-kpi-sub">Meta &amp; TikTok Ads</span>
            </div>
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">Contact Marketing (C3)</span>
              <span className="opt-kpi-value">{fmtNum(summary.c3)}</span>
              <span className="opt-kpi-sub">L4: {fmtNum(summary.l4)} · L8: {fmtNum(summary.l8)}</span>
            </div>
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">Giá C3 trung bình</span>
              <span className="opt-kpi-value">{fmtVnd(summary.cost_per_c3)}</span>
              <span className="opt-kpi-sub">Ngưỡng: &lt;180k · 180–200k · &gt;200k</span>
            </div>
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">PL &amp; Độ phủ dữ liệu</span>
              <span className="opt-kpi-value">{fmtPct(summary.pl_pct)}</span>
              <span className="opt-kpi-sub">{dataReadiness?.label || 'Ngưỡng: <28% · 28–30% · >30%'}</span>
            </div>
          </div>

          <section className="business-panel mkt-ads-section" aria-label="Bảng tối ưu quảng cáo">
            <div className="opt-table-toolbar">
              <div className="opt-table-toolbar-left">
                <h2 className="mkt-ads-heading">Hiệu suất Quảng cáo</h2>
                <div className="business-segmented" role="tablist" aria-label="Cấp bảng quảng cáo">
                  {HIERARCHY_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={hierarchy === tab.id}
                      className={hierarchy === tab.id ? 'is-active' : undefined}
                      onClick={() => {
                        setHierarchy(tab.id);
                        setSelection([]);
                        setActiveRow(null);
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="opt-table-toolbar-right">
                <input
                  id="opt-ads-search"
                  name="optAdsSearch"
                  type="search"
                  aria-label="Tìm nhanh đối tượng quảng cáo"
                  placeholder="Tìm kiếm…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  id="opt-status-filter"
                  name="optStatusFilter"
                  aria-label="Trạng thái tối ưu"
                  value={optStatusFilter}
                  onChange={(e) => setOptStatusFilter(e.target.value as OptStatusFilter)}
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="needs_action">Cần xử lý</option>
                  <option value="scale_opportunity">Cơ hội tăng ngân sách</option>
                  <option value="watching">Đang theo dõi</option>
                  <option value="insufficient_data">Chưa gán C3</option>
                </select>
                <label className="mkt-ads-toggle-label">
                  <input type="checkbox" checked={hideUnmapped} onChange={(e) => setHideUnmapped(e.target.checked)} />
                  <span>Ẩn chưa gắn Ads</span>
                </label>
                <BusinessMetricPicker value={metrics} change={setMetrics} defaults={MKT_DUAL_METRICS} label="Cột hiển thị" />
              </div>
            </div>

            {selection.length > 0 && (
              <div className="opt-selection-bar">
                <span>
                  Đã chọn <strong>{selection.length}</strong> dòng
                </span>
                <div className="business-inline">
                  {selectedRows.length >= 2 && (
                    <button type="button" className="btn btn-sm btn-ghost" style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }} onClick={() => setCompareOpen(true)}>
                      So sánh ({selectedRows.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
                    onClick={() =>
                      askCopilot(
                        `So sánh và đề xuất tối ưu cho ${selectedRows.length} mục đang chọn: ${selectedRows
                          .slice(0, 6)
                          .map((r) => dimensionLabel(hierarchy, r))
                          .join(', ')}`,
                      )
                    }
                  >
                    Hỏi AI nhóm chọn
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
                    onClick={() => {
                      const additions = selectedRows.map((r) => ({
                        key: String(r[hierarchy] ?? r.key ?? ''),
                        label: dimensionLabel(hierarchy, r),
                        spend: Number(r.spend ?? 0) || 0,
                        cost_per_c3: r.cost_per_c3,
                        pl_pct: r.pl_pct,
                        ref: extractEntityRef(hierarchy, r),
                      }));
                      setPlanRows((prev) => {
                        const existing = new Set(prev.map((p) => p.key));
                        return [...prev, ...additions.filter((a) => !existing.has(a.key))];
                      });
                      setActiveSubview('plans');
                      showToast(`Đã đưa ${additions.length} mục vào Kế hoạch tối ưu.`);
                    }}
                  >
                    + Đưa vào Kế hoạch
                  </button>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void openBulkActionPreview('pause')}>
                    Xem trước Tạm dừng
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" style={{ color: '#cbd5e1' }} onClick={() => setSelection([])}>
                    Bỏ chọn
                  </button>
                </div>
              </div>
            )}

            <BusinessTable
              block={filteredBlock.block}
              metrics={metrics}
              groupBy={[hierarchy]}
              selection={selection}
              toggle={toggleRowSelection}
              sort={sort}
              sortBy={(field) => setSort((prev) => ({ field, direction: prev.field === field && prev.direction === 'desc' ? 'asc' : 'desc' }))}
              columnGroups={columnGroups}
              columnLabels={MKT_SHORT_LABELS}
              emptyMessage={loading ? 'Đang tải dữ liệu hiệu suất quảng cáo…' : 'Không có dòng quảng cáo nào khớp bộ lọc hiện tại.'}
              actionColumn={{
                header: 'Tối ưu',
                renderCell: (row) => {
                  const badge = getRowOptBadge(row);
                  return (
                    <div className="opt-row-actions">
                      <span className={`opt-pill ${badge.tone}`}>{badge.label}</span>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setActiveRow(row);
                          setDrawerTab('overview');
                        }}
                      >
                        Chi tiết
                      </button>
                    </div>
                  );
                },
              }}
            />

            <div className="opt-table-footer">
              <span>
                Hiển thị <strong>{filteredBlock.block?.rows.length ?? 0}</strong> / <strong>{filteredBlock.totalMatched}</strong> dòng
              </span>
              <div className="business-inline">
                <label className="business-inline">
                  <span>Số dòng:</span>
                  <select id="opt-page-size" name="optPageSize" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                    {[5, 15, 25, 50, 100].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn btn-sm btn-ghost" disabled={filteredBlock.safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Trước
                </button>
                <span>
                  Trang {filteredBlock.safePage} / {filteredBlock.totalPages}
                </span>
                <button type="button" className="btn btn-sm btn-ghost" disabled={filteredBlock.safePage >= filteredBlock.totalPages} onClick={() => setPage((p) => Math.min(filteredBlock.totalPages, p + 1))}>
                  Sau
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════════
          SUBVIEW 2: VIỆC CẦN XỬ LÝ — Dedicated Worklist Filter Bar (Date + Platform + Severity + Category + Search)
         ═══════════════════════════════════════════════════════════════════════════ */}
      {activeSubview === 'issues' && (
        <>
          <div className="opt-local-bar">
            <div className="opt-local-bar-group">
              <select aria-label="Khoảng ngày hàng đợi" value={datePreset} onChange={(e) => handleQuickDatePreset(e.target.value as DatePresetKey)}>
                {DATE_PRESETS.filter((p) => p.key !== 'custom').map((p) => (
                  <option key={p.key} value={p.key}>{p.label}</option>
                ))}
              </select>
              <span style={{ fontSize: '0.78rem', color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
                {viDate(dateRange.from)} – {viDate(dateRange.to)}
              </span>
              <select aria-label="Lọc nền tảng cảnh báo" value={issuePlatformFilter} onChange={(e) => setIssuePlatformFilter(e.target.value as 'all' | 'meta' | 'tiktok')}>
                <option value="all">Tất cả nền tảng</option>
                <option value="meta">Meta Ads</option>
                <option value="tiktok">TikTok Ads</option>
              </select>
              <select aria-label="Lọc mức độ cảnh báo" value={issueSeverityFilter} onChange={(e) => setIssueSeverityFilter(e.target.value as 'all' | 'critical' | 'warning' | 'opportunity')}>
                <option value="all">Mọi mức độ</option>
                <option value="critical">Nghiêm trọng</option>
                <option value="warning">Cảnh báo</option>
                <option value="opportunity">Cơ hội</option>
              </select>
              <select aria-label="Lọc nhóm cảnh báo" value={issueTypeFilter} onChange={(e) => setIssueTypeFilter(e.target.value)}>
                <option value="all">Tất cả nhóm vấn đề</option>
                <option value="potential_waste">Lãng phí tiềm năng</option>
                <option value="high_performing">Cơ hội nhân rộng</option>
                <option value="contact_quality">Chất lượng C3</option>
                <option value="creative_fatigue">Creative suy giảm</option>
                <option value="conversion_deterioration">Biến động KPI</option>
              </select>
            </div>
            <div className="opt-local-bar-group">
              <input
                type="search"
                aria-label="Tìm cảnh báo"
                placeholder="Tìm chiến dịch, lý do..."
                value={issueSearch}
                onChange={(e) => setIssueSearch(e.target.value)}
                style={{ width: 220 }}
              />
            </div>
          </div>

          <div className="opt-master-detail">
            <div className="opt-issue-list-panel">
              <div className="opt-issue-list-head">
                <strong style={{ fontSize: '0.86rem' }}>Hàng đợi ưu tiên ({filteredIssues.length}/{diagnosisQueue.length})</strong>
              </div>
              <div className="opt-issue-list-scroll">
                {filteredIssues.length === 0 && (
                  <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: '0.82rem' }}>
                    Không có cảnh báo nào khớp bộ lọc hiện tại.
                  </div>
                )}
                {filteredIssues.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`opt-issue-btn ${activeIssue?.id === item.id ? 'is-active' : ''}`}
                    onClick={() => setSelectedIssueId(item.id)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span className={`opt-pill ${item.severity === 'critical' ? 'is-bad' : item.severity === 'opportunity' ? 'is-good' : 'is-warn'}`}>
                        {item.severity === 'critical' ? 'Nghiêm trọng' : item.severity === 'opportunity' ? 'Cơ hội' : 'Cảnh báo'}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{item.confidenceLabel}</span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.82rem', color: '#0f172a' }}>{item.title}</div>
                    <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                      {(item.provider || 'ads').toUpperCase()} · {item.entityName}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <section className="business-panel">
              {!activeIssue ? (
                <p className="empty">Chọn một mục bên trái để xem bằng chứng và phương án xử lý.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="business-inline">
                    <span className={`opt-pill ${activeIssue.severity === 'critical' ? 'is-bad' : activeIssue.severity === 'opportunity' ? 'is-good' : 'is-warn'}`}>
                      {activeIssue.severity === 'critical' ? 'Nghiêm trọng' : activeIssue.severity === 'opportunity' ? 'Cơ hội' : 'Cảnh báo'}
                    </span>
                    <span className="opt-pill is-info">Độ tin cậy: {activeIssue.confidenceLabel}</span>
                    <span className="opt-pill is-neutral">{(activeIssue.provider || 'ads').toUpperCase()}</span>
                  </div>
                  <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{activeIssue.title}</h2>
                  <div style={{ fontSize: '0.84rem', color: '#334155' }}>
                    <strong>Bằng chứng quan sát:</strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {(activeIssue.reasons ?? []).map((rsn, idx) => (
                        <li key={idx}>{rsn}</li>
                      ))}
                    </ul>
                  </div>
                  <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.84rem' }}>
                    <strong>Đề xuất hành động:</strong> {activeIssue.recommendedAction}
                    {activeIssue.expectedOutcome && <div style={{ marginTop: 6, color: '#475569' }}>{activeIssue.expectedOutcome}</div>}
                  </div>
                  <div className="business-inline" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        void openLiveActionPreview(
                          activeIssue.entityRef ?? {
                            provider: parseProvider(activeIssue.provider),
                            accountId: 'unknown',
                            entityLevel: 'campaign',
                            entityId: activeIssue.entityId,
                            name: activeIssue.entityName,
                          },
                          activeIssue.actionType === 'adjust_budget' ? 'adjust_budget' : 'pause',
                          activeIssue.actionType === 'adjust_budget' ? 15 : undefined,
                        )
                      }
                    >
                      Xem trước thao tác
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => askCopilot(`Kiểm chứng và giải thích chi tiết cảnh báo: "${activeIssue.title}".`)}
                    >
                      Hỏi AI kiểm chứng
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setActiveSubview('ads')}>
                      Về bảng Hiệu suất Quảng cáo
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════════
          SUBVIEW 3: KẾ HOẠCH TỐI ƯU — Only Date Period + Budget Scenario Controls
         ═══════════════════════════════════════════════════════════════════════════ */}
      {activeSubview === 'plans' && (
        <>
          {budgetPlanError && (
            <div role="alert" style={{ padding: '10px 14px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: '0.84rem' }}>
              <span>Lỗi tải gợi ý phân bổ ngân sách: {budgetPlanError}</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setBudgetPlan(null);
                  setBudgetPlanError(null);
                  setBudgetPlanRetryNonce((n) => n + 1);
                }}
              >
                Thử tải lại
              </button>
            </div>
          )}
          <div className="opt-local-bar">
            <div className="opt-local-bar-group">
              <strong style={{ fontSize: '0.84rem' }}>Kỳ tham chiếu:</strong>
              <select aria-label="Khoảng ngày kế hoạch" value={datePreset} onChange={(e) => handleQuickDatePreset(e.target.value as DatePresetKey)}>
                {DATE_PRESETS.filter((p) => p.key !== 'custom').map((p) => (
                  <option key={p.key} value={p.key}>{p.label}</option>
                ))}
              </select>
              <span style={{ fontSize: '0.78rem', color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
                {viDate(dateRange.from)} – {viDate(dateRange.to)}
              </span>
            </div>
            <div className="opt-local-bar-group">
              <select aria-label="Mức điều chỉnh kế hoạch" value={planDeltaPct} onChange={(e) => setPlanDeltaPct(Number(e.target.value))}>
                <option value={-20}>Giảm -20%</option>
                <option value={-15}>Giảm -15%</option>
                <option value={10}>Tăng +10%</option>
                <option value={15}>Tăng +15%</option>
                <option value={20}>Tăng +20%</option>
              </select>
              {planRows.length > 0 && (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void openBulkActionPreview('adjust_budget', planDeltaPct, planRows.map((p) => p.ref))}>
                  Xem trước toàn bộ ({planRows.length})
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => askCopilot(`Xây dựng kế hoạch phân bổ ngân sách kỳ ${dateRange.from} → ${dateRange.to} với trần ±${policy.maxBudgetDeltaPct}%.`)}
              >
                Nhờ AI rà soát
              </button>
            </div>
          </div>

          <div className="opt-kpi-strip">
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">Ứng viên tăng ngân sách</span>
              <span className="opt-kpi-value">{Array.isArray(budgetPlan?.scalingCandidates) ? (budgetPlan.scalingCandidates as unknown[]).length : 0}</span>
              <span className="opt-kpi-sub">Đạt PL &lt;28% &amp; đủ cỡ mẫu</span>
            </div>
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">Ứng viên cắt giảm / dừng</span>
              <span className="opt-kpi-value">{Array.isArray(budgetPlan?.reductionCandidates) ? (budgetPlan.reductionCandidates as unknown[]).length : 0}</span>
              <span className="opt-kpi-sub">Chi phí cao chưa sinh C3</span>
            </div>
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">Quỹ thử nghiệm (15%)</span>
              <span className="opt-kpi-value">{fmtVnd(Number(budgetPlan?.testingReserveBudget ?? 0) || null)}</span>
              <span className="opt-kpi-sub">Dành cho nhóm test mới</span>
            </div>
            <div className="opt-kpi-card">
              <span className="opt-kpi-label">Chi phí thuộc kế hoạch</span>
              <span className="opt-kpi-value">{fmtVnd(planRows.reduce((s, r) => s + r.spend, 0))}</span>
              <span className="opt-kpi-sub">Đề xuất: {planDeltaPct > 0 ? `+${planDeltaPct}%` : `${planDeltaPct}%`}</span>
            </div>
          </div>

          <section className="business-panel">
            <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Danh sách đối tượng đưa vào kế hoạch ({planRows.length})</h2>
            {planRows.length === 0 ? (
              <p className="empty">Tích chọn các dòng ở tab <strong>Tối ưu quảng cáo</strong> rồi bấm <strong>+ Đưa vào Kế hoạch</strong>.</p>
            ) : (
              <div className="v5-table-wrap">
                <table className="v5-table">
                  <thead>
                    <tr>
                      <th>Đối tượng</th>
                      <th className="is-num">Chi phí</th>
                      <th className="is-num">Giá C3</th>
                      <th className="is-num">PL</th>
                      <th className="is-num">Đề xuất</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {planRows.map((p) => (
                      <tr key={p.key}>
                        <th scope="row">{p.label}</th>
                        <td className="is-num">{fmtVnd(p.spend)}</td>
                        <td className="is-num">{fmtVnd(p.cost_per_c3)}</td>
                        <td className="is-num">{fmtPct(p.pl_pct)}</td>
                        <td className="is-num">{planDeltaPct > 0 ? `+${planDeltaPct}%` : `${planDeltaPct}%`}</td>
                        <td>
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPlanRows((prev) => prev.filter((x) => x.key !== p.key))}>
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
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════════
          SUBVIEW 4: QUY TẮC TỰ ĐỘNG — Configuration-only (NO irrelevant report filters)
         ═══════════════════════════════════════════════════════════════════════════ */}
      {activeSubview === 'rules' && (
        <>
          <section className="business-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Trình tạo quy tắc tự động (VÀ / HOẶC)</h2>
                <p className="business-subtitle" style={{ marginTop: 2 }}>
                  Quy tắc mới luôn lưu ở trạng thái Chưa bật · Dry-Run kiểm thử trên dữ liệu kỳ {viDate(dateRange.from)} – {viDate(dateRange.to)}.
                </p>
              </div>
              <div className="business-inline">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => askCopilot('Soạn quy tắc tự động: cảnh báo khi Giá C3 > 180.000đ và Chi phí >= 500.000đ trong 7 ngày.')}
                >
                  Soạn bằng Tiếng Việt
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={runVisualRuleDryRun}>
                  Chạy thử Dry-Run
                </button>
                <button type="button" className="btn btn-sm btn-primary" disabled={savingRule} onClick={() => void saveInactiveRule()}>
                  {savingRule ? 'Đang lưu…' : 'Lưu quy tắc'}
                </button>
              </div>
            </div>

            <div className="opt-rule-meta-grid">
              <label className="opt-field">
                <strong>Tên quy tắc</strong>
                <input value={ruleName} onChange={(e) => setRuleName(e.target.value)} aria-label="Tên quy tắc" />
              </label>
              <label className="opt-field">
                <strong>Phạm vi áp dụng</strong>
                <select aria-label="Phạm vi quy tắc" value={ruleScope} onChange={(e) => setRuleScope(e.target.value as 'campaign' | 'adset' | 'ad')}>
                  <option value="campaign">Chiến dịch</option>
                  <option value="adset">Nhóm quảng cáo</option>
                  <option value="ad">Quảng cáo</option>
                </select>
              </label>
              <label className="opt-field">
                <strong>Hành động</strong>
                <select aria-label="Hành động quy tắc" value={ruleAction} onChange={(e) => setRuleAction(e.target.value as 'alert_only' | 'suggest_pause' | 'suggest_reduce_15')}>
                  <option value="alert_only">Chỉ cảnh báo</option>
                  <option value="suggest_pause">Đề xuất tạm dừng</option>
                  <option value="suggest_reduce_15">Đề xuất giảm -15%</option>
                </select>
              </label>
              <label className="opt-field">
                <strong>C3 tối thiểu</strong>
                <input type="number" value={ruleMinSampleC3} onChange={(e) => setRuleMinSampleC3(Number(e.target.value))} />
              </label>
              <label className="opt-field">
                <strong>Cooldown (phút)</strong>
                <input type="number" value={ruleCooldownMin} onChange={(e) => setRuleCooldownMin(Number(e.target.value))} />
              </label>
            </div>

            {ruleGroups.map((g, gIdx) => (
              <div key={g.id} style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="business-inline">
                  <strong style={{ fontSize: '0.8rem' }}>Nhóm điều kiện #{gIdx + 1}</strong>
                  <select
                    aria-label="Logic nhóm điều kiện"
                    value={g.logic}
                    onChange={(e) => setRuleGroups((prev) => prev.map((grp) => (grp.id === g.id ? { ...grp, logic: e.target.value as 'AND' | 'OR' } : grp)))}
                  >
                    <option value="AND">Thỏa mãn TẤT CẢ (VÀ)</option>
                    <option value="OR">Thỏa mãn BẤT KỲ (HOẶC)</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      setRuleGroups((prev) =>
                        prev.map((grp) =>
                          grp.id === g.id ? { ...grp, conditions: [...grp.conditions, { id: `c_${Date.now()}`, metric: 'pl_pct', operator: '>', value: 30 }] } : grp,
                        ),
                      )
                    }
                  >
                    + Thêm điều kiện
                  </button>
                </div>

                {g.conditions.map((c) => (
                  <div key={c.id} className="business-inline" style={{ flexWrap: 'wrap' }}>
                    <select
                      aria-label="Chỉ số điều kiện"
                      value={c.metric}
                      onChange={(e) =>
                        setRuleGroups((prev) =>
                          prev.map((grp) =>
                            grp.id === g.id
                              ? { ...grp, conditions: grp.conditions.map((cc) => (cc.id === c.id ? { ...cc, metric: e.target.value as RuleCondition['metric'] } : cc)) }
                              : grp,
                          ),
                        )
                      }
                    >
                      <option value="cost_per_c3">Giá C3 (VND)</option>
                      <option value="pl_pct">PL (%)</option>
                      <option value="spend">Chi phí (VND)</option>
                      <option value="c3">Số C3</option>
                    </select>
                    <select
                      aria-label="Toán tử điều kiện"
                      value={c.operator}
                      onChange={(e) =>
                        setRuleGroups((prev) =>
                          prev.map((grp) =>
                            grp.id === g.id
                              ? { ...grp, conditions: grp.conditions.map((cc) => (cc.id === c.id ? { ...cc, operator: e.target.value as RuleCondition['operator'] } : cc)) }
                              : grp,
                          ),
                        )
                      }
                    >
                      <option value=">">&gt;</option>
                      <option value=">=">&gt;=</option>
                      <option value="<">&lt;</option>
                      <option value="<=">&lt;=</option>
                    </select>
                    <input
                      type="number"
                      aria-label="Ngưỡng điều kiện"
                      style={{ width: 150 }}
                      value={c.value}
                      onChange={(e) =>
                        setRuleGroups((prev) =>
                          prev.map((grp) =>
                            grp.id === g.id
                              ? { ...grp, conditions: grp.conditions.map((cc) => (cc.id === c.id ? { ...cc, value: Number(e.target.value) } : cc)) }
                              : grp,
                          ),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            ))}

            {dryRunResult && (
              <div style={{ padding: 12, borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', fontSize: '0.82rem', color: '#065f46' }}>
                <strong>Kết quả Dry-Run:</strong> khớp <strong>{dryRunResult.matched}/{reportData?.rows?.length ?? 0}</strong> dòng thực tế trong kỳ.
                {dryRunResult.sampleNames.length > 0 && <div style={{ marginTop: 4 }}>Ví dụ: {dryRunResult.sampleNames.join(' · ')}</div>}
              </div>
            )}
          </section>

          <section className="business-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Quy tắc đã lưu ({filteredRules.length}/{savedRules.length})</h3>
              <select aria-label="Lọc trạng thái quy tắc" value={ruleStatusFilter} onChange={(e) => setRuleStatusFilter(e.target.value as 'all' | 'enabled' | 'disabled')}>
                <option value="all">Tất cả trạng thái</option>
                <option value="enabled">Đang bật</option>
                <option value="disabled">Chưa bật</option>
              </select>
            </div>
            {filteredRules.length === 0 ? (
              <p className="empty">Chưa có quy tắc nào khớp bộ lọc.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {filteredRules.map((rl) => (
                  <div key={rl.id} style={{ padding: '8px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                    <span><strong>{rl.name}</strong> · {rl.entity_level || 'campaign'} · {rl.action_type || 'alert_only'}</span>
                    <span className={`opt-pill ${rl.enabled ? 'is-good' : 'is-neutral'}`}>{rl.enabled ? 'Đang bật' : 'Chưa bật'}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════════
          SUBVIEW 5: LỊCH SỬ & KẾT QUẢ — Platform Capability + Policy + Ledger + D1-D30 (NO report filters)
         ═══════════════════════════════════════════════════════════════════════════ */}
      {activeSubview === 'history' && (
        <>
          <section className="business-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Khả năng thực thi trên nền tảng quảng cáo</h2>
                <p className="business-subtitle" style={{ marginTop: 2 }}>Xác minh trực tiếp từ quyền kết nối hiện tại của Workspace.</p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void refreshV10Boundary(true)}>
                Kiểm tra lại quyền
              </button>
            </div>
            <div className="v5-table-wrap">
              <table className="v5-table">
                <thead>
                  <tr>
                    <th>Nền tảng</th>
                    <th>Kết nối</th>
                    <th>Quyền thao tác</th>
                    <th>Tạm dừng / Bật lại</th>
                    <th>Sửa ngân sách</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {capabilities.map((cap) => (
                    <tr key={cap.provider}>
                      <th scope="row">{cap.provider === 'meta' ? 'Meta Ads' : 'TikTok Ads'}</th>
                      <td>{cap.connectionLabel}</td>
                      <td>
                        <span className={`opt-pill ${cap.nativeApiWriteAuthorized ? 'is-good' : 'is-warn'}`}>
                          {cap.nativeApiWriteAuthorized ? 'Đã cấp quyền (ads_management)' : 'Chưa cấp quyền ghi'}
                        </span>
                      </td>
                      <td>{cap.operations.pause.adset}</td>
                      <td>Nhóm QC: {cap.operations.adjust_budget.adset} · Quảng cáo: {cap.operations.adjust_budget.ad}</td>
                      <td style={{ whiteSpace: 'normal', minWidth: 260 }}>{cap.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="business-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Cài đặt vận hành &amp; Nút dừng khẩn cấp</h2>
                <p className="business-subtitle" style={{ marginTop: 2 }}>Kiểm soát mức độ tự động và giới hạn an toàn cho mọi thao tác.</p>
              </div>
              <button
                type="button"
                className={`btn btn-sm ${policy.killSwitchActive ? 'btn-primary' : 'btn-ghost'}`}
                disabled={policySaving}
                onClick={() =>
                  void handleUpdatePolicy({
                    killSwitchActive: !policy.killSwitchActive,
                    killSwitchReason: !policy.killSwitchActive ? 'Chủ sở hữu kích hoạt dừng khẩn cấp' : null,
                  })
                }
              >
                {policy.killSwitchActive ? 'Tắt dừng khẩn cấp' : 'Bật dừng khẩn cấp'}
              </button>
            </div>
            <div className="opt-policy-grid">
              <label className="opt-field">
                <strong>Chế độ vận hành</strong>
                <select value={policy.mode} disabled={policySaving} onChange={(e) => void handleUpdatePolicy({ mode: e.target.value as V10ExecutionMode })}>
                  <option value="read_only">Đề xuất &amp; Xem trước (Mặc định)</option>
                  <option value="manual_approval">Duyệt từng thao tác</option>
                  <option value="rule_auto">Tự động theo quy tắc</option>
                </select>
              </label>
              <label className="opt-field">
                <strong>Trần đổi ngân sách / thao tác (%)</strong>
                <input type="number" defaultValue={policy.maxBudgetDeltaPct} onBlur={(e) => void handleUpdatePolicy({ maxBudgetDeltaPct: Number(e.target.value) })} />
              </label>
              <label className="opt-field">
                <strong>Giới hạn thao tác / ngày</strong>
                <input type="number" defaultValue={policy.maxDailyActions} onBlur={(e) => void handleUpdatePolicy({ maxDailyActions: Number(e.target.value) })} />
              </label>
            </div>
          </section>

          <section className="business-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Sổ xem trước &amp; Đánh giá sau thực thi (D1–D30)</h2>
                <p className="business-subtitle" style={{ marginTop: 2 }}>Chỉ tính cho các thao tác đã thực thi xác minh, so sánh 2 cửa sổ ngày bằng nhau.</p>
              </div>
              <div className="business-inline">
                <select aria-label="Lọc nền tảng lịch sử" value={historyPlatformFilter} onChange={(e) => setHistoryPlatformFilter(e.target.value as 'all' | 'meta' | 'tiktok')}>
                  <option value="all">Tất cả nền tảng</option>
                  <option value="meta">Meta Ads</option>
                  <option value="tiktok">TikTok Ads</option>
                </select>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => void refreshPostActionEval()}>
                  Tính lại đánh giá
                </button>
              </div>
            </div>

            {filteredDrafts.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                {filteredDrafts.slice(0, 8).map((d) => (
                  <div key={d.draftId} style={{ padding: '8px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: '0.8rem' }}>
                    <span>
                      <strong>{d.actionType}</strong> · {d.entityRef.name || d.entityRef.entityId} ({d.entityRef.provider.toUpperCase()})
                    </span>
                    <span className={`opt-pill ${d.approvedAt ? 'is-info' : d.eligible ? 'is-good' : 'is-bad'}`}>
                      {d.approvedAt ? 'Đã duyệt bản nháp' : d.eligible ? 'Đạt kiểm tra an toàn' : d.rejectionReason || 'Bị chặn'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {filteredEvalRows.length === 0 ? (
              <p className="empty">Chưa có thao tác thực thi nào trong sổ đánh giá.</p>
            ) : (
              <div className="v5-table-wrap">
                <table className="v5-table">
                  <thead>
                    <tr>
                      <th>Đối tượng</th>
                      <th>Hành động</th>
                      <th>Trạng thái</th>
                      <th className="is-num">D1</th>
                      <th className="is-num">D3</th>
                      <th className="is-num">D7</th>
                      <th className="is-num">D14</th>
                      <th className="is-num">D30</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEvalRows.slice(0, 15).map((ev) => (
                      <tr key={ev.id}>
                        <th scope="row">{ev.provider.toUpperCase()} · {ev.entity_id}</th>
                        <td>{ev.action_type}</td>
                        <td>{ev.status}</td>
                        <td className="is-num">{formatEvalBadge(ev.evaluation_d1)}</td>
                        <td className="is-num">{formatEvalBadge(ev.evaluation_d3)}</td>
                        <td className="is-num">{formatEvalBadge(ev.evaluation_d7)}</td>
                        <td className="is-num">{formatEvalBadge(ev.evaluation_d14)}</td>
                        <td className="is-num">{formatEvalBadge(ev.evaluation_d30)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* PORTALED SLIDE-OVER INVESTIGATION DRAWER (Never crushes the 29-column table!) */}
      {activeRow && activeRef && typeof document !== 'undefined' && createPortal(
        <div className="ufb-drawer-backdrop" onClick={() => setActiveRow(null)}>
          <aside className="ufb-drawer" role="complementary" aria-label="Bảng điều tra thực thể" onClick={(e) => e.stopPropagation()}>
            <div className="ufb-drawer-head">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700 }}>
                  {activeRef.provider === 'meta' ? 'Meta Ads' : 'TikTok Ads'} · {DIMENSIONS[hierarchy]}
                </div>
                <h3 style={{ marginTop: 2, wordBreak: 'break-word' }}>{activeRef.name}</h3>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng ngăn chi tiết" onClick={() => setActiveRow(null)}>
                ×
              </button>
            </div>

            <div className="v5-tabs" style={{ padding: '0 16px' }} role="tablist">
              {(
                [
                  ['overview', 'Tổng quan'],
                  ['evidence', 'Bằng chứng'],
                  ['actions', 'Phương án'],
                  ['history', 'Lịch sử'],
                ] as Array<[DrawerTab, string]>
              ).map(([k, lbl]) => (
                <button key={k} type="button" role="tab" aria-selected={drawerTab === k} className={`v5-tab ${drawerTab === k ? 'is-active' : ''}`} onClick={() => setDrawerTab(k)}>
                  {lbl}
                </button>
              ))}
            </div>

            <div className="ufb-drawer-body">
              {drawerTab === 'overview' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div className="opt-kpi-card">
                      <span className="opt-kpi-label">Chi phí</span>
                      <span className="opt-kpi-value" style={{ fontSize: '1rem' }}>{fmtVnd(activeRow.spend)}</span>
                    </div>
                    <div className="opt-kpi-card">
                      <span className="opt-kpi-label">Giá C3</span>
                      <span className="opt-kpi-value" style={{ fontSize: '1rem' }}>{fmtVnd(activeRow.cost_per_c3)}</span>
                    </div>
                    <div className="opt-kpi-card">
                      <span className="opt-kpi-label">PL (lũy kế)</span>
                      <span className="opt-kpi-value" style={{ fontSize: '1rem' }}>{fmtPct(activeRow.pl_pct)}</span>
                    </div>
                    <div className="opt-kpi-card">
                      <span className="opt-kpi-label">C3 / L4 / L8</span>
                      <span className="opt-kpi-value" style={{ fontSize: '1rem' }}>
                        {fmtNum(activeRow.c3)} / {fmtNum(activeRow.l4)} / {fmtNum(activeRow.l8)}
                      </span>
                    </div>
                  </div>
                  <div className="business-inline" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setActiveRow(null);
                        askCopilot(
                          `Phân tích chi tiết "${activeRef.name}" (Chi phí ${fmtVnd(activeRow.spend)}, C3=${fmtNum(activeRow.c3)}, Giá C3=${fmtVnd(activeRow.cost_per_c3)}, PL=${fmtPct(activeRow.pl_pct)}) và đề xuất tối ưu.`,
                        );
                      }}
                    >
                      Hỏi AI phân tích
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        const rowKey = String(activeRow[hierarchy] ?? activeRow.key ?? '');
                        setLifecycleMap((m) => ({ ...m, [rowKey]: 'watching' }));
                        showToast(`Đã đánh dấu theo dõi "${activeRef.name}".`);
                      }}
                    >
                      Đánh dấu theo dõi
                    </button>
                  </div>
                </>
              )}

              {drawerTab === 'evidence' && (
                <div className="ufb-drawer-sec">
                  <h4>Phễu Marketing &amp; Sale chi tiết</h4>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.84rem', lineHeight: 1.7 }}>
                    <li>C1 (cộng Ads): <strong>{fmtNum(activeRow.c1)}</strong> · C2: <strong>{fmtNum(activeRow.c2)}</strong> · C2B: <strong>{fmtNum(activeRow.c2b)}</strong></li>
                    <li>C3: <strong>{fmtNum(activeRow.c3)}</strong> · L4: <strong>{fmtNum(activeRow.l4)}</strong> · L6: <strong>{fmtNum(activeRow.l6)}</strong> · L8: <strong>{fmtNum(activeRow.l8)}</strong></li>
                    <li>DT theo cts: <strong>{fmtVnd(activeRow.cohort_revenue)}</strong> · DT lũy kế: <strong>{fmtVnd(activeRow.collected_revenue)}</strong></li>
                  </ul>
                </div>
              )}

              {drawerTab === 'actions' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void openLiveActionPreview(activeRef, 'pause')}>
                    Xem trước Tạm dừng
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => void openLiveActionPreview(activeRef, 'resume')}>
                    Xem trước Bật lại
                  </button>
                  <div className="business-inline">
                    <button type="button" className="btn btn-sm btn-ghost" style={{ flex: 1 }} onClick={() => void openLiveActionPreview(activeRef, 'adjust_budget', -15)}>
                      Giảm ngân sách -15%
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" style={{ flex: 1 }} onClick={() => void openLiveActionPreview(activeRef, 'adjust_budget', 15)}>
                      Tăng ngân sách +15%
                    </button>
                  </div>
                </div>
              )}

              {drawerTab === 'history' && (
                <div style={{ color: '#64748b', fontSize: '0.84rem' }}>
                  {ledger.receipts.filter((rec) => rec.entityRef.entityId === activeRef.entityId).length === 0
                    ? 'Chưa có thao tác thực thi nào cho đối tượng này.'
                    : ledger.receipts
                        .filter((rec) => rec.entityRef.entityId === activeRef.entityId)
                        .map((rec) => (
                          <div key={rec.receiptId} style={{ padding: '8px 0', borderBottom: '1px solid #e2e8f0' }}>
                            <strong>{rec.actionType}</strong> · {rec.status}
                            <div style={{ fontSize: '0.76rem' }}>{rec.note}</div>
                          </div>
                        ))}
                </div>
              )}
            </div>
          </aside>
        </div>,
        document.body,
      )}

      {/* SIDE-BY-SIDE COMPARE MODAL (Portaled above drawer, metric-rows x entities-columns) */}
      {compareOpen && selectedRows.length >= 2 && typeof document !== 'undefined' && createPortal(
        <div className="opt-modal-backdrop" role="dialog" aria-modal="true" aria-label="So sánh đối tượng quảng cáo" onClick={() => setCompareOpen(false)}>
          <div className="opt-modal" style={{ maxWidth: 960 }} onClick={(e) => e.stopPropagation()}>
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
                      <th key={String(r[hierarchy] ?? i)} className="is-num" style={{ minWidth: 150, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                        {dimensionLabel(hierarchy, r)}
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
                        <td key={String(r[hierarchy] ?? i)} className="is-num">{fmt(r)}</td>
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

      {/* LIVE ACTION PREVIEW MODAL (Portaled above drawer so it is never occluded) */}
      {previewModal && typeof document !== 'undefined' && createPortal(
        <div className="opt-modal-backdrop" role="dialog" aria-modal="true" aria-label="Xem trước thao tác quảng cáo" onClick={() => setPreviewModal(null)}>
          <div className="opt-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>{previewModal.actionLabel}</h3>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng hộp thoại" onClick={() => setPreviewModal(null)}>×</button>
            </div>

            {previewModal.loading && <p className="empty">Đang đọc trạng thái trực tiếp từ nền tảng và kiểm tra điều kiện an toàn…</p>}
            {previewModal.error && <p role="alert">{previewModal.error}</p>}

            {previewModal.draft && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.84rem' }}>
                <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div><strong>Mục tiêu:</strong> {previewModal.draft.entityRef.name || previewModal.draft.entityRef.entityId}</div>
                  <div><strong>Nền tảng / Cấp:</strong> {previewModal.draft.entityRef.provider.toUpperCase()} · {previewModal.draft.entityRef.entityLevel}</div>
                  <div><strong>Trạng thái hiện tại:</strong> {previewModal.draft.beforeState.status}</div>
                  <div><strong>Ngân sách ngày:</strong> {fmtVnd(previewModal.draft.beforeState.dailyBudget)} → {fmtVnd(previewModal.draft.proposedDailyBudget)}</div>
                </div>
                <div>
                  <strong>Kiểm tra điều kiện an toàn:</strong>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {previewModal.draft.policyChecks.map((chk, idx) => (
                      <li key={idx} style={{ color: chk.passed ? '#166534' : '#991b1b' }}>
                        {chk.passed ? '✓ ' : '✗ '}{chk.message}
                      </li>
                    ))}
                  </ul>
                </div>
                {previewModal.draft.suggestedBudgetOwner && (
                  <div style={{ padding: 10, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>Ngân sách thuộc cấp <strong>{previewModal.draft.suggestedBudgetOwner.entityLevel}</strong>.</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        void openLiveActionPreview(
                          {
                            provider: previewModal.draft!.entityRef.provider,
                            accountId: previewModal.draft!.entityRef.accountId,
                            entityLevel: previewModal.draft!.suggestedBudgetOwner!.entityLevel,
                            entityId: previewModal.draft!.suggestedBudgetOwner!.entityId,
                            name: `${previewModal.draft!.suggestedBudgetOwner!.entityLevel.toUpperCase()} ${previewModal.draft!.suggestedBudgetOwner!.entityId}`,
                          },
                          'adjust_budget',
                          previewModal.draft!.budgetDeltaPct ?? -15,
                        )
                      }
                    >
                      Chuyển lên cấp sở hữu ngân sách →
                    </button>
                  </div>
                )}
                {previewModal.approvedNotice && (
                  <div style={{ padding: 10, borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46' }}>
                    {previewModal.approvedNotice}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  {previewModal.draft.eligible && !previewModal.draft.approvedAt && (
                    <button type="button" className="btn btn-sm btn-primary" disabled={previewModal.approving} onClick={() => void handleApproveDraft(previewModal.draft!)}>
                      {previewModal.approving ? 'Đang phê duyệt…' : 'Phê duyệt bản nháp'}
                    </button>
                  )}
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPreviewModal(null)}>Đóng</button>
                </div>
              </div>
            )}

            {previewModal.bulk && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.84rem' }}>
                <div>
                  Đã chọn: <strong>{previewModal.bulk.totalSelected}</strong> · Đạt điều kiện: <strong style={{ color: '#166534' }}>{previewModal.bulk.eligible.length}</strong> · Bị chặn: <strong style={{ color: '#991b1b' }}>{previewModal.bulk.rejected.length}</strong>
                </div>
                {previewModal.bulk.rejected.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {previewModal.bulk.rejected.map((r) => (
                      <li key={r.draftId}><strong>{r.entityRef.name || r.entityRef.entityId}</strong>: {r.rejectionReason}</li>
                    ))}
                  </ul>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => setPreviewModal(null)}>Đóng</button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
