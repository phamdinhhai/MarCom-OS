'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PiArrowClockwise,
  PiChartLineUp,
  PiCheckCircle,
  PiEye,
  PiFunnel,
  PiLightning,
  PiListChecks,
  PiPause,
  PiPlay,
  PiPlus,
  PiScales,
  PiShieldCheck,
  PiShieldWarning,
  PiSlidersHorizontal,
  PiSparkle,
  PiTrash,
  PiWarning,
  PiX,
} from 'react-icons/pi';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import { dimensionLabel, type Dimension, type ReportRow } from '@/lib/cloud/business-report';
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
type HierarchyLevel = 'account' | 'campaign' | 'adset' | 'ad' | 'tracking';
type QuickViewKey = 'all' | 'needs_action' | 'scale_opportunity' | 'watching' | 'insufficient_data';
type DrawerTab = 'overview' | 'evidence' | 'actions' | 'history';
type SortField = 'spend' | 'c1' | 'c2' | 'c2b' | 'c3' | 'cost_per_c3' | 'l4' | 'l8' | 'collected_revenue' | 'pl_pct';

interface BiPerfRow {
  key: string;
  label: string;
  provider: V10Provider;
  accountId: string;
  entityId: string;
  status: string;
  marketer?: string;
  tracking?: string;
  spend: number;
  c1: number | null;
  c2: number | null;
  c2b: number | null;
  c3: number | null;
  cost_per_c3: number | null;
  l4: number | null;
  l6: number | null;
  l8: number | null;
  collected_revenue: number | null;
  pl_pct: number | null;
  business_roas: number | null;
  attributionGrain: string;
}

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
  risks?: string[];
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
  created_at?: string;
}

interface PostActionEvalRow {
  id: string;
  provider: string;
  entity_id: string;
  action_type: string;
  status: string;
  created_at?: string;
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

function fmtVnd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${Math.round(n).toLocaleString('vi-VN')} ₫`;
}

function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('vi-VN');
}

function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const pct = Math.abs(n) <= 2 ? n * 100 : n;
  return `${pct.toFixed(1)}%`;
}

function kpiTonePl(pl: number | null | undefined): 'good' | 'warn' | 'bad' | 'neutral' {
  if (pl === null || pl === undefined || !Number.isFinite(pl)) return 'neutral';
  const pct = Math.abs(pl) <= 2 ? pl * 100 : pl;
  if (pct < 28) return 'good';
  if (pct <= 30) return 'warn';
  return 'bad';
}

function kpiToneC3(cost: number | null | undefined): 'good' | 'warn' | 'bad' | 'neutral' {
  if (cost === null || cost === undefined || !Number.isFinite(cost)) return 'neutral';
  if (cost < 180_000) return 'good';
  if (cost <= 200_000) return 'warn';
  return 'bad';
}

function parseProvider(raw: unknown): V10Provider {
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('tiktok')) return 'tiktok';
  return 'meta';
}

function modeLabelVi(mode: V10ExecutionMode): string {
  if (mode === 'manual_approval') return 'Duyệt từng thao tác';
  if (mode === 'rule_auto') return 'Tự động theo quy tắc';
  return 'Chỉ phân tích (Read-only)';
}

function formatEvalBadge(ev: Record<string, unknown> | undefined): string {
  if (!ev) return '—';
  if (ev.applicable === false) return 'Chưa thực thi';
  if (ev.mature === false) return `Chờ chín (${String(ev.completePostDays ?? 0)}/${String(ev.expectedDays ?? '?')}d)`;
  const spend = Number(ev.spend ?? 0);
  const days = Number(ev.daysObserved ?? 0);
  return `${days}d · ${fmtVnd(spend)}`;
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
  const [hierarchy, setHierarchy] = useState<HierarchyLevel>('ad');
  const [dateDays, setDateDays] = useState<7 | 14 | 30>(30);
  const [dateFrom, setDateFrom] = useState(initialFrom);
  const [dateTo, setDateTo] = useState(initialTo);

  // Separated independent filters (R02 + M03)
  const [quickView, setQuickView] = useState<QuickViewKey>('all');
  const [platformFilter, setPlatformFilter] = useState<'all' | 'meta' | 'tiktok'>('all');
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [kpiFilter, setKpiFilter] = useState<'all' | 'bad' | 'warn' | 'good'>('all');
  const [lifecycleFilter, setLifecycleFilter] = useState<'all' | 'open' | 'watching' | 'snoozed'>('all');
  const [capabilityFilter, setCapabilityFilter] = useState<'all' | 'meta_ready' | 'read_only'>('all');
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState<5 | 15 | 25 | 50 | 100>(25);
  const [sortField, setSortField] = useState<SortField>('spend');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  // Live data states
  const [rows, setRows] = useState<BiPerfRow[]>([]);
  const [totals, setTotals] = useState<Record<string, number | null>>({});
  const [diagnosisQueue, setDiagnosisQueue] = useState<DiagnosisItem[]>([]);
  const [dataReadiness, setDataReadiness] = useState<{ label?: string; contactMappingRate?: number; paymentAllocationRate?: number } | null>(null);
  const [budgetPlan, setBudgetPlan] = useState<Record<string, unknown> | null>(null);
  const [savedRules, setSavedRules] = useState<PersistedRule[]>(initialRules);
  const [evalRows, setEvalRows] = useState<PostActionEvalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Selection, lifecycle, investigation drawer, comparison modal
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [lifecycleMap, setLifecycleMap] = useState<Record<string, 'watching' | 'snoozed'>>({});
  const [activeRow, setActiveRow] = useState<BiPerfRow | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('overview');
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [issueTypeFilter, setIssueTypeFilter] = useState<string>('all');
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
  const [planKeys, setPlanKeys] = useState<string[]>([]);
  const [planDeltaPct, setPlanDeltaPct] = useState<number>(15);

  // Visual AND/OR Rule Builder state (R05/R06)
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
      dateRange: { from: dateFrom, to: dateTo },
    });
  }, [dateFrom, dateTo, updateState]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 4000);
  }, []);

  const applyDatePreset = (days: 7 | 14 | 30) => {
    setDateDays(days);
    const to = new Date(initialTo);
    const from = new Date(to.getTime() - (days - 1) * 86_400_000);
    setDateFrom(from.toISOString().slice(0, 10));
    setDateTo(initialTo);
  };

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const groupDim = hierarchy === 'tracking' ? 'tracking' : hierarchy;
      // Keep initial load to 2 parallel requests so single-threaded Python Data Engine never queues/502s.
      const [biRes, optRes] = await Promise.all([
        fetch('/api/marcom/v6/bi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            view: 'performance',
            scope: 'marketing',
            dateRange: { from: dateFrom, to: dateTo },
            groupBy: [groupDim],
            filters: platformFilter === 'all' ? {} : { platform: [platformFilter] },
            sort: { field: 'spend', direction: 'desc' },
            pagination: { page: 1, pageSize: 200 },
          }),
        }),
        fetch('/api/marcom/v6/optimization', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'diagnosis',
            dateRange: { from: dateFrom, to: dateTo },
            entityLevel: 'campaign',
          }),
        }),
      ]);

      const biJson = (await biRes.json().catch(() => ({}))) as {
        rows?: Array<Record<string, unknown>>;
        summary?: Record<string, number | null>;
        totals?: Record<string, number | null>;
        error?: string;
      };
      if (!biRes.ok) {
        throw new Error(biJson.error || `Không tải được dữ liệu hiệu suất (HTTP ${biRes.status})`);
      }

      const normalized: BiPerfRow[] = (biJson.rows ?? []).map((raw, idx) => {
        const metrics = (raw.metrics && typeof raw.metrics === 'object' ? raw.metrics : raw) as Record<string, unknown>;
        const entityMeta = (raw.entityMeta && typeof raw.entityMeta === 'object' ? raw.entityMeta : {}) as Record<string, unknown>;
        const dimKey = String(raw[groupDim] ?? raw.key ?? raw.entity_id ?? `row_${idx}`);
        const parts = dimKey.split('|');
        const resolvedLabel = dimensionLabel(groupDim as Dimension, raw as ReportRow);
        const humanLabel =
          resolvedLabel && resolvedLabel !== dimKey
            ? resolvedLabel
            : String(
                entityMeta.adLabel ??
                  entityMeta.adsetLabel ??
                  entityMeta.campaignLabel ??
                  entityMeta.accountLabel ??
                  raw.label ??
                  raw.name ??
                  dimKey,
              );
        const inferredProvider =
          raw.provider ??
          (parts.length >= 2 ? parts[0] : undefined) ??
          (humanLabel.toLowerCase().includes('tiktok') ? 'tiktok' : 'meta');
        const inferredAccount = String(raw.account_id ?? (parts.length >= 3 ? parts[1] : '') ?? '');
        const inferredEntityId = String(
          entityMeta.adEntityId ?? raw.entity_id ?? (parts.length >= 3 ? parts[2] : parts[parts.length - 1]) ?? dimKey,
        );
        return {
          key: dimKey,
          label: humanLabel,
          provider: parseProvider(inferredProvider),
          accountId: inferredAccount,
          entityId: inferredEntityId,
          status: String(raw.status ?? 'ACTIVE').toUpperCase(),
          marketer: entityMeta.marketer ? String(entityMeta.marketer) : raw.marketer ? String(raw.marketer) : undefined,
          tracking: raw.tracking ? String(raw.tracking) : undefined,
          spend: Number(metrics.spend ?? 0) || 0,
          c1: metrics.c1 != null ? Number(metrics.c1) : null,
          c2: metrics.c2 != null ? Number(metrics.c2) : null,
          c2b: metrics.c2b != null ? Number(metrics.c2b) : null,
          c3: metrics.c3 != null ? Number(metrics.c3) : null,
          cost_per_c3: metrics.cost_per_c3 != null ? Number(metrics.cost_per_c3) : null,
          l4: metrics.l4 != null ? Number(metrics.l4) : null,
          l6: metrics.l6 != null ? Number(metrics.l6) : null,
          l8: metrics.l8 != null ? Number(metrics.l8) : null,
          collected_revenue: metrics.collected_revenue != null ? Number(metrics.collected_revenue) : null,
          pl_pct: metrics.pl_pct != null ? Number(metrics.pl_pct) : null,
          business_roas: metrics.business_roas != null ? Number(metrics.business_roas) : null,
          attributionGrain:
            groupDim === 'tracking'
              ? 'Mã Tracking'
              : groupDim === 'ad'
                ? 'Quảng cáo / Nền tảng'
                : groupDim === 'adset'
                  ? 'Nhóm QC'
                  : groupDim === 'campaign'
                    ? 'Chiến dịch'
                    : 'Tài khoản',
        };
      });
      setRows(normalized);
      setTotals(biJson.summary ?? biJson.totals ?? {});

      if (optRes.ok) {
        const optJson = (await optRes.json().catch(() => ({}))) as {
          decisionQueue?: Array<Record<string, unknown>>;
          dataReadiness?: { label?: string; contactMappingRate?: number; paymentAllocationRate?: number };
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
            expectedOutcome: d.expectedOutcome ? String(d.expectedOutcome) : d.expectedBenefitHypothesis ? String(d.expectedBenefitHypothesis) : undefined,
            risks: Array.isArray(d.risks) ? (d.risks as string[]) : undefined,
            observedMetrics: (d.observedMetrics && typeof d.observedMetrics === 'object' ? d.observedMetrics : {}) as Record<string, number | null | undefined>,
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
  }, [dateFrom, dateTo, hierarchy, platformFilter, selectedIssueId]);

  // Lazy-load heavy secondary subviews on demand (prevents 502 queue timeouts on single-worker Data Engine)
  useEffect(() => {
    if (activeSubview === 'plans' && !budgetPlan) {
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'budget_plan', dateRange: { from: dateFrom, to: dateTo } }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (j) setBudgetPlan(j as Record<string, unknown>);
        })
        .catch(() => {});
    }
    if (activeSubview === 'rules' || activeSubview === 'history') {
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'list', dateRange: { from: dateFrom, to: dateTo } }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { rules?: PersistedRule[]; actions?: PostActionEvalRow[] } | null) => {
          if (!j) return;
          if (Array.isArray(j.rules)) setSavedRules(j.rules);
          if (Array.isArray(j.actions)) setEvalRows(j.actions);
        })
        .catch(() => {});
    }
  }, [activeSubview, budgetPlan, dateFrom, dateTo]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const refreshV10Boundary = useCallback(async (forceRefresh = false) => {
    const res = await fetch(forceRefresh ? '/api/marcom/v10/actions' : '/api/marcom/v10/actions', {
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

  const refreshPostActionEval = async () => {
    const res = await fetch('/api/marcom/v6/optimization', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'evaluate_outcomes' }),
    });
    if (res.ok) {
      const json = (await res.json()) as { actions?: PostActionEvalRow[]; evaluatedCount?: number };
      if (Array.isArray(json.actions)) setEvalRows(json.actions);
      showToast(`Đã cập nhật đánh giá sau thực thi D1–D30 (${json.evaluatedCount ?? 0} thao tác đủ điều kiện).`);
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
      if (!res.ok || !json.policy) throw new Error(json.error || 'Không cập nhật được chính sách an toàn.');
      setPolicy(json.policy);
      showToast(`Đã lưu chính sách thực thi (${modeLabelVi(json.policy.mode)}${json.policy.killSwitchActive ? ' · ĐANG BẬT KILL SWITCH' : ''}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi cập nhật chính sách.');
    } finally {
      setPolicySaving(false);
    }
  };

  const diagnosisByEntity = useMemo(() => {
    const map = new Map<string, DiagnosisItem>();
    for (const d of diagnosisQueue) {
      if (d.entityId && !map.has(d.entityId)) map.set(d.entityId, d);
    }
    return map;
  }, [diagnosisQueue]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (platformFilter !== 'all' && r.provider !== platformFilter) return false;
      if (deliveryFilter === 'active' && r.status === 'PAUSED') return false;
      if (deliveryFilter === 'paused' && r.status !== 'PAUSED') return false;

      const plTone = kpiTonePl(r.pl_pct);
      const c3Tone = kpiToneC3(r.cost_per_c3);
      const worstTone =
        plTone === 'bad' || c3Tone === 'bad'
          ? 'bad'
          : plTone === 'warn' || c3Tone === 'warn'
            ? 'warn'
            : plTone === 'good' || c3Tone === 'good'
              ? 'good'
              : 'neutral';
      if (kpiFilter !== 'all' && worstTone !== kpiFilter) return false;

      const lc = lifecycleMap[r.key] ?? 'open';
      if (lifecycleFilter !== 'all' && lc !== lifecycleFilter) return false;

      if (capabilityFilter === 'meta_ready' && r.provider !== 'meta') return false;
      if (capabilityFilter === 'read_only' && r.provider === 'meta') return false;

      if (quickView === 'needs_action' && worstTone !== 'bad' && !diagnosisByEntity.has(r.entityId)) return false;
      if (quickView === 'scale_opportunity' && !(worstTone === 'good' && (r.c3 ?? 0) >= 5)) return false;
      if (quickView === 'watching' && lc !== 'watching') return false;
      if (quickView === 'insufficient_data' && r.c3 !== null && r.pl_pct !== null) return false;

      if (
        q &&
        !r.label.toLowerCase().includes(q) &&
        !r.entityId.toLowerCase().includes(q) &&
        !(r.marketer ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const av = a[sortField];
      const bv = b[sortField];
      const na = av === null || av === undefined ? -Infinity : av;
      const nb = bv === null || bv === undefined ? -Infinity : bv;
      return sortDir === 'desc' ? nb - na : na - nb;
    });
    return list;
  }, [
    rows,
    platformFilter,
    deliveryFilter,
    kpiFilter,
    lifecycleFilter,
    capabilityFilter,
    quickView,
    search,
    lifecycleMap,
    diagnosisByEntity,
    sortField,
    sortDir,
  ]);

  const visibleRows = filteredRows.slice(0, pageSize);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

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
              approvedNotice: `Đã ghi nhận phê duyệt gắn mã xác thực ${draft.payloadHash.slice(0, 12)}… (hiệu lực 15 phút).`,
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

  const openBulkActionPreview = async (actionType: V10ActionType, budgetDeltaPct?: number, targetKeys?: string[]) => {
    const keys = targetKeys ?? selectedKeys;
    const selected = rows.filter((r) => keys.includes(r.key));
    if (selected.length === 0) return;
    setPreviewModal({
      loading: true,
      draft: null,
      bulk: null,
      error: null,
      actionLabel: `Xem trước hàng loạt (${selected.length} mục)`,
    });
    try {
      const entityLevel: V10EntityLevel = hierarchy === 'tracking' ? 'ad' : hierarchy;
      const res = await fetch('/api/marcom/v10/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_preview',
          actionType,
          budgetDeltaPct: budgetDeltaPct ?? null,
          targets: selected.map((r) => ({
            provider: r.provider,
            accountId: r.accountId || 'unknown',
            entityLevel,
            entityId: r.entityId || r.key,
            name: r.label,
          })),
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
          totalSelected: json.totalSelected ?? selected.length,
          eligible: json.eligible ?? [],
          rejected: json.rejected ?? [],
        },
        error: null,
        actionLabel: `Xem trước hàng loạt (${selected.length} mục)`,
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

  const runVisualRuleDryRun = () => {
    const matched = rows.filter((r) => {
      if ((r.c3 ?? 0) < ruleMinSampleC3 && ruleMinSampleC3 > 0) return false;
      return ruleGroups.every((g) => {
        const evalCond = (c: RuleCondition) => {
          const val =
            c.metric === 'cost_per_c3'
              ? r.cost_per_c3
              : c.metric === 'pl_pct'
                ? r.pl_pct != null
                  ? Math.abs(r.pl_pct) <= 2
                    ? r.pl_pct * 100
                    : r.pl_pct
                  : null
                : c.metric === 'spend'
                  ? r.spend
                  : r.c3;
          if (val === null || val === undefined) return false;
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
      sampleNames: matched.slice(0, 6).map((m) => m.label),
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
            enabled: false, // ALWAYS saved inactive per V10 safety gate
            entity_level: ruleScope,
            action_type: ruleAction,
            cooldown_minutes: ruleCooldownMin,
            condition: {
              groups: ruleGroups,
              min_sample_c3: ruleMinSampleC3,
            },
          },
        }),
      });
      if (!res.ok) throw new Error('Không lưu được quy tắc vào hệ thống.');
      showToast('Đã lưu quy tắc mới ở trạng thái Chưa bật (Inactive).');
      void loadWorkspaceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi lưu quy tắc.');
    } finally {
      setSavingRule(false);
    }
  };

  const toggleSelectAll = () => {
    if (selectedKeys.length === visibleRows.length && visibleRows.length > 0) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(visibleRows.map((r) => r.key));
    }
  };

  const toggleSelectOne = (key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const filteredIssues = useMemo(() => {
    if (issueTypeFilter === 'all') return diagnosisQueue;
    return diagnosisQueue.filter((d) => d.queueType === issueTypeFilter || d.severity === issueTypeFilter);
  }, [diagnosisQueue, issueTypeFilter]);

  const activeIssue = filteredIssues.find((d) => d.id === selectedIssueId) ?? filteredIssues[0] ?? null;
  const selectedRows = rows.filter((r) => selectedKeys.includes(r.key));
  const planRows = rows.filter((r) => planKeys.includes(r.key));
  const planSpendTotal = planRows.reduce((acc, r) => acc + r.spend, 0);

  return (
    <div className="v5-page v10-shell" data-testid="v10-optimization-workspace">
      {/* Workspace Header */}
      <div className="v10-header-row">
        <div className="v10-title-wrap">
          <div className="v10-title-line">
            <h1 className="v10-title">Trung tâm Tối ưu Quảng cáo</h1>
            <span className={`v10-pill ${policy.killSwitchActive ? 'is-bad' : policy.mode === 'read_only' ? 'is-info' : 'is-warn'}`}>
              <PiShieldCheck aria-hidden="true" />
              {policy.killSwitchActive ? 'ĐANG BẬT KILL SWITCH' : modeLabelVi(policy.mode)}
            </span>
          </div>
          <p className="v10-subtitle">
            Điều tra theo từng quảng cáo · Rào chắn an toàn Meta &amp; TikTok · Quy tắc AND/OR · Đánh giá sau thực thi D1–D30
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'nowrap', flex: '0 0 auto' }}>
          <div className="v10-segmented" role="group" aria-label="Khoảng thời gian">
            {([7, 14, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                className={`v10-seg-btn ${dateDays === d ? 'is-active' : ''}`}
                onClick={() => applyDatePreset(d)}
              >
                {d} ngày
              </button>
            ))}
          </div>
          <span style={{ fontSize: '0.76rem', color: '#475569', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {dateFrom} → {dateTo}
          </span>
          <button type="button" className="btn btn-sm btn-ghost" style={{ whiteSpace: 'nowrap' }} onClick={() => void loadWorkspaceData()} disabled={loading}>
            <PiArrowClockwise aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

      {toastMsg && (
        <div style={{ padding: '9px 14px', borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{toastMsg}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setToastMsg(null)}>
            <PiX aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem' }}>
          {errorMsg}
        </div>
      )}

      {/* 5 Canonical Subviews (Crosswalk M01-M08) */}
      <nav className="v10-subnav" aria-label="Phân khu Trung tâm Tối ưu">
        <button type="button" className={`v10-subnav-btn ${activeSubview === 'ads' ? 'is-active' : ''}`} onClick={() => setActiveSubview('ads')}>
          <PiChartLineUp aria-hidden="true" />
          Tối ưu quảng cáo
          <span className="v10-count-pill">{filteredRows.length}</span>
        </button>
        <button type="button" className={`v10-subnav-btn ${activeSubview === 'issues' ? 'is-active' : ''}`} onClick={() => setActiveSubview('issues')}>
          <PiWarning aria-hidden="true" />
          Việc cần xử lý
          <span className="v10-count-pill">{diagnosisQueue.length}</span>
        </button>
        <button type="button" className={`v10-subnav-btn ${activeSubview === 'plans' ? 'is-active' : ''}`} onClick={() => setActiveSubview('plans')}>
          <PiListChecks aria-hidden="true" />
          Kế hoạch tối ưu
          <span className="v10-count-pill">{planKeys.length}</span>
        </button>
        <button type="button" className={`v10-subnav-btn ${activeSubview === 'rules' ? 'is-active' : ''}`} onClick={() => setActiveSubview('rules')}>
          <PiSlidersHorizontal aria-hidden="true" />
          Quy tắc tự động
          <span className="v10-count-pill">{savedRules.length}</span>
        </button>
        <button type="button" className={`v10-subnav-btn ${activeSubview === 'history' ? 'is-active' : ''}`} onClick={() => setActiveSubview('history')}>
          <PiLightning aria-hidden="true" />
          Lịch sử &amp; kết quả
          <span className="v10-count-pill">{ledger.drafts.length + ledger.receipts.length}</span>
        </button>
      </nav>

      {/* Compact 4-KPI Strip */}
      <div className="v10-kpi-strip">
        <div className="v10-kpi-card">
          <span className="v10-kpi-label">Tổng chi tiêu kỳ</span>
          <span className="v10-kpi-value">{fmtVnd(totals.spend)}</span>
          <span className="v10-kpi-sub">Nguồn: Meta &amp; TikTok Ads</span>
        </div>
        <div className="v10-kpi-card">
          <span className="v10-kpi-label">Contact Marketing (C3)</span>
          <span className="v10-kpi-value">{fmtNum(totals.c3)}</span>
          <span className="v10-kpi-sub">L4: {fmtNum(totals.l4)} · L8: {fmtNum(totals.l8)}</span>
        </div>
        <div className="v10-kpi-card">
          <span className="v10-kpi-label">Giá C3 trung bình</span>
          <span className="v10-kpi-value">{fmtVnd(totals.cost_per_c3)}</span>
          <span className="v10-kpi-sub">Ngưỡng EDURA: &lt;180k · 180–200k · &gt;200k</span>
        </div>
        <div className="v10-kpi-card">
          <span className="v10-kpi-label">PL &amp; Độ phủ dữ liệu</span>
          <span className="v10-kpi-value">{fmtPct(totals.pl_pct)}</span>
          <span className="v10-kpi-sub">{dataReadiness?.label || 'Ngưỡng EDURA: <28% · 28–30% · >30%'}</span>
        </div>
      </div>

      {/* SUBVIEW 1: TỐI ƯU QUẢNG CÁO (TABLE-FIRST DEFAULT) */}
      {activeSubview === 'ads' && (
        <div className={`v10-workspace-split ${activeRow ? 'has-drawer' : ''}`}>
          <div className="v10-card">
            <div className="v10-toolbar">
              <div className="v10-toolbar-row" style={{ justifyContent: 'space-between' }}>
                <div className="v10-segmented" role="tablist" aria-label="Cấp thực thể quảng cáo">
                  {(
                    [
                      ['account', 'Tài khoản'],
                      ['campaign', 'Chiến dịch'],
                      ['adset', 'Nhóm QC'],
                      ['ad', 'Quảng cáo'],
                      ['tracking', 'Mã Tracking'],
                    ] as Array<[HierarchyLevel, string]>
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={hierarchy === k}
                      className={`v10-seg-btn ${hierarchy === k ? 'is-active' : ''}`}
                      onClick={() => {
                        setHierarchy(k);
                        setSelectedKeys([]);
                        setActiveRow(null);
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(
                    [
                      ['all', 'Tất cả'],
                      ['needs_action', 'Cần xử lý'],
                      ['scale_opportunity', 'Cơ hội tăng NS'],
                      ['watching', 'Đang theo dõi'],
                      ['insufficient_data', 'Chưa đủ dữ liệu'],
                    ] as Array<[QuickViewKey, string]>
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`v10-chip ${quickView === k ? 'is-active' : ''}`}
                      onClick={() => setQuickView(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="v10-toolbar-row">
                <PiFunnel aria-hidden="true" style={{ color: '#64748b' }} />
                <input
                  id="v10-ads-search"
                  name="v10AdsSearch"
                  type="search"
                  className="v10-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm quảng cáo, mã tracking..."
                  aria-label="Tìm quảng cáo"
                />
                <select id="v10-filter-platform" name="v10Platform" className="v10-select" aria-label="Nền tảng" value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value as 'all' | 'meta' | 'tiktok')}>
                  <option value="all">Nền tảng</option>
                  <option value="meta">Meta Ads</option>
                  <option value="tiktok">TikTok Ads</option>
                </select>
                <select id="v10-filter-delivery" name="v10Delivery" className="v10-select" aria-label="Trạng thái phân phối" value={deliveryFilter} onChange={(e) => setDeliveryFilter(e.target.value as 'all' | 'active' | 'paused')}>
                  <option value="all">Phân phối</option>
                  <option value="active">Đang chạy</option>
                  <option value="paused">Tạm dừng</option>
                </select>
                <select id="v10-filter-kpi" name="v10Kpi" className="v10-select" aria-label="Đánh giá KPI" value={kpiFilter} onChange={(e) => setKpiFilter(e.target.value as 'all' | 'bad' | 'warn' | 'good')}>
                  <option value="all">Mức KPI</option>
                  <option value="bad">Vượt ngưỡng</option>
                  <option value="warn">Theo dõi</option>
                  <option value="good">Đạt KPI</option>
                </select>
                <select id="v10-filter-lifecycle" name="v10Lifecycle" className="v10-select" aria-label="Vòng đời tối ưu" value={lifecycleFilter} onChange={(e) => setLifecycleFilter(e.target.value as 'all' | 'open' | 'watching' | 'snoozed')}>
                  <option value="all">Xử lý</option>
                  <option value="open">Chưa xử lý</option>
                  <option value="watching">Đang theo dõi</option>
                  <option value="snoozed">Tạm ẩn</option>
                </select>
                <select id="v10-filter-capability" name="v10Capability" className="v10-select" aria-label="Khả năng thực thi" value={capabilityFilter} onChange={(e) => setCapabilityFilter(e.target.value as 'all' | 'meta_ready' | 'read_only')}>
                  <option value="all">Thực thi</option>
                  <option value="meta_ready">Ghi Meta</option>
                  <option value="read_only">Chỉ đọc</option>
                </select>
                <select
                  id="v10-page-size"
                  name="v10PageSize"
                  className="v10-select"
                  aria-label="Số dòng hiển thị"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as 5 | 15 | 25 | 50 | 100)}
                  style={{ marginLeft: 'auto' }}
                >
                  {[5, 15, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} dòng
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedKeys.length > 0 && (
              <div className="v10-selection-bar">
                <span>
                  Đã chọn <strong>{selectedKeys.length}</strong> mục ở cấp <strong>{hierarchy}</strong>
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {selectedKeys.length >= 2 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
                      onClick={() => setCompareOpen(true)}
                    >
                      <PiScales aria-hidden="true" />
                      So sánh ({selectedKeys.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
                    onClick={() =>
                      askCopilot(
                        `So sánh và phân tích ${selectedKeys.length} đối tượng quảng cáo đang chọn: ${selectedRows
                          .slice(0, 6)
                          .map((r) => r.label)
                          .join(', ')}`,
                      )
                    }
                  >
                    <PiSparkle aria-hidden="true" />
                    AI phân tích nhóm chọn
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
                    onClick={() => {
                      setPlanKeys((prev) => Array.from(new Set([...prev, ...selectedKeys])));
                      setActiveSubview('plans');
                      showToast(`Đã đưa ${selectedKeys.length} đối tượng vào Kế hoạch tối ưu.`);
                    }}
                  >
                    + Đưa vào Kế hoạch
                  </button>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void openBulkActionPreview('pause')}>
                    <PiPause aria-hidden="true" />
                    Xem trước Tạm dừng
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
                    onClick={() => void openBulkActionPreview('adjust_budget', -15)}
                  >
                    Xem trước Giảm -15%
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" style={{ color: '#cbd5e1' }} onClick={() => setSelectedKeys([])}>
                    Bỏ chọn
                  </button>
                </div>
              </div>
            )}

            <div className="v10-table-scroll">
              <table className="v10-table">
                <thead>
                  <tr>
                    <th className="is-left v10-sticky-left">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={visibleRows.length > 0 && selectedKeys.length === visibleRows.length}
                          onChange={toggleSelectAll}
                          aria-label="Chọn tất cả dòng hiển thị"
                        />
                        <span>
                          Đối tượng (
                          {hierarchy === 'ad'
                            ? 'Quảng cáo'
                            : hierarchy === 'adset'
                              ? 'Nhóm QC'
                              : hierarchy === 'campaign'
                                ? 'Chiến dịch'
                                : hierarchy === 'tracking'
                                  ? 'Mã Tracking'
                                  : 'Tài khoản'}
                          )
                        </span>
                      </label>
                    </th>
                    {(
                      [
                        ['spend', 'Chi phí'],
                        ['c1', 'C1 (cộng Ads)'],
                        ['c2', 'C2'],
                        ['c2b', 'C2B'],
                        ['c3', 'C3'],
                        ['cost_per_c3', 'Giá C3'],
                        ['l4', 'L4'],
                        ['l8', 'L8'],
                        ['collected_revenue', 'DT thực thu'],
                        ['pl_pct', 'PL'],
                      ] as Array<[SortField, string]>
                    ).map(([f, lbl]) => (
                      <th key={f} className="is-sortable" onClick={() => handleSort(f)}>
                        {lbl} {sortField === f ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </th>
                    ))}
                    <th className="is-left v10-sticky-right">Tối ưu</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr>
                      <td colSpan={12} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                        Đang tải dữ liệu hiệu suất thực tế EDURA…
                      </td>
                    </tr>
                  )}
                  {!loading && visibleRows.length === 0 && (
                    <tr>
                      <td colSpan={12} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                        Không có dòng quảng cáo nào khớp bộ lọc hiện tại.
                      </td>
                    </tr>
                  )}
                  {!loading &&
                    visibleRows.map((r) => {
                      const plTone = kpiTonePl(r.pl_pct);
                      const c3Tone = kpiToneC3(r.cost_per_c3);
                      const diag = diagnosisByEntity.get(r.entityId);
                      const isSel = selectedKeys.includes(r.key);
                      const lc = lifecycleMap[r.key];
                      const badgeTone =
                        diag?.severity === 'critical' || plTone === 'bad' || c3Tone === 'bad'
                          ? 'is-bad'
                          : diag?.severity === 'opportunity' || (plTone === 'good' && c3Tone === 'good')
                            ? 'is-good'
                            : diag?.severity === 'warning' || plTone === 'warn' || c3Tone === 'warn'
                              ? 'is-warn'
                              : 'is-neutral';
                      const badgeText =
                        diag?.severity === 'critical' || plTone === 'bad' || c3Tone === 'bad'
                          ? 'Cần xử lý'
                          : diag?.severity === 'opportunity' || (plTone === 'good' && (r.c3 ?? 0) >= 5)
                            ? 'Cơ hội tăng'
                            : plTone === 'warn' || c3Tone === 'warn'
                              ? 'Theo dõi'
                              : r.c3 === null
                                ? 'Chưa gán C3'
                                : 'Ổn định';

                      return (
                        <tr key={r.key} className={isSel ? 'is-selected' : ''}>
                          <td className="is-left v10-sticky-left">
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                              <input
                                type="checkbox"
                                checked={isSel}
                                onChange={() => toggleSelectOne(r.key)}
                                aria-label={`Chọn ${r.label}`}
                                style={{ marginTop: 3 }}
                              />
                              <div style={{ minWidth: 0 }}>
                                <span className="v10-entity-name" title={r.label}>
                                  {r.label}
                                </span>
                                <div className="v10-entity-meta">
                                  <span className={`v10-pill ${r.provider === 'meta' ? 'is-info' : 'is-neutral'}`}>
                                    {r.provider === 'meta' ? 'Meta' : 'TikTok'}
                                  </span>
                                  <span>{r.attributionGrain}</span>
                                  {lc === 'watching' && <span className="v10-pill is-warn">Đang theo dõi</span>}
                                  {lc === 'snoozed' && <span className="v10-pill is-neutral">Tạm ẩn</span>}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>{fmtVnd(r.spend)}</td>
                          <td>{fmtNum(r.c1)}</td>
                          <td>{fmtNum(r.c2)}</td>
                          <td>{fmtNum(r.c2b)}</td>
                          <td>{fmtNum(r.c3)}</td>
                          <td>
                            <span className={`v10-pill is-${c3Tone}`}>{fmtVnd(r.cost_per_c3)}</span>
                          </td>
                          <td>{fmtNum(r.l4)}</td>
                          <td>{fmtNum(r.l8)}</td>
                          <td>{fmtVnd(r.collected_revenue)}</td>
                          <td>
                            <span className={`v10-pill is-${plTone}`}>{fmtPct(r.pl_pct)}</span>
                          </td>
                          <td className="is-left v10-sticky-right">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className={`v10-pill ${badgeTone}`}>{badgeText}</span>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                                onClick={() => {
                                  setActiveRow(r);
                                  setDrawerTab('overview');
                                }}
                              >
                                <PiEye aria-hidden="true" />
                                Chi tiết
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                                onClick={() =>
                                  void openLiveActionPreview(
                                    {
                                      provider: r.provider,
                                      accountId: r.accountId || 'unknown',
                                      entityLevel: hierarchy === 'tracking' ? 'ad' : hierarchy,
                                      entityId: r.entityId || r.key,
                                      name: r.label,
                                    },
                                    'pause',
                                  )
                                }
                              >
                                Xem trước
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Inline Side Investigation Drawer (R03/R04 + M04) */}
          {activeRow && (
            <aside className="v10-drawer" aria-label="Bảng điều tra thực thể">
              <div className="v10-drawer-head">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                    {activeRow.provider === 'meta' ? 'Meta Ads' : 'TikTok Ads'} · {activeRow.attributionGrain}
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '0.88rem', wordBreak: 'break-word', marginTop: 2 }}>
                    {activeRow.label}
                  </div>
                </div>
                <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng ngăn chi tiết" onClick={() => setActiveRow(null)}>
                  <PiX aria-hidden="true" />
                </button>
              </div>

              <div className="v10-drawer-tabs" role="tablist">
                {(
                  [
                    ['overview', 'Tổng quan'],
                    ['evidence', 'Bằng chứng'],
                    ['actions', 'Phương án'],
                    ['history', 'Lịch sử'],
                  ] as Array<[DrawerTab, string]>
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={drawerTab === k}
                    className={`v10-drawer-tab ${drawerTab === k ? 'is-active' : ''}`}
                    onClick={() => setDrawerTab(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="v10-drawer-body">
                {drawerTab === 'overview' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="v10-kpi-card">
                        <span className="v10-kpi-label">Chi phí</span>
                        <span className="v10-kpi-value" style={{ fontSize: '0.96rem' }}>{fmtVnd(activeRow.spend)}</span>
                      </div>
                      <div className="v10-kpi-card">
                        <span className="v10-kpi-label">Giá C3</span>
                        <span className="v10-kpi-value" style={{ fontSize: '0.96rem' }}>{fmtVnd(activeRow.cost_per_c3)}</span>
                      </div>
                      <div className="v10-kpi-card">
                        <span className="v10-kpi-label">PL thực thu</span>
                        <span className="v10-kpi-value" style={{ fontSize: '0.96rem' }}>{fmtPct(activeRow.pl_pct)}</span>
                      </div>
                      <div className="v10-kpi-card">
                        <span className="v10-kpi-label">Phễu C3 → L4 → L8</span>
                        <span className="v10-kpi-value" style={{ fontSize: '0.96rem' }}>
                          {fmtNum(activeRow.c3)} / {fmtNum(activeRow.l4)} / {fmtNum(activeRow.l8)}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          askCopilot(
                            `Phân tích sâu hiệu quả của "${activeRow.label}" (${activeRow.provider}, chi phí ${fmtVnd(activeRow.spend)}, C3=${activeRow.c3 ?? 'chưa gán'}, Giá C3=${fmtVnd(activeRow.cost_per_c3)}, PL=${fmtPct(activeRow.pl_pct)}) và đề xuất phương án tối ưu an toàn.`,
                          )
                        }
                      >
                        <PiSparkle aria-hidden="true" />
                        Hỏi AI phân tích
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setLifecycleMap((m) => ({ ...m, [activeRow.key]: 'watching' }));
                          showToast(`Đã đánh dấu theo dõi "${activeRow.label}".`);
                        }}
                      >
                        Theo dõi
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setLifecycleMap((m) => ({ ...m, [activeRow.key]: 'snoozed' }));
                          showToast(`Đã tạm ẩn "${activeRow.label}".`);
                        }}
                      >
                        Tạm ẩn
                      </button>
                    </div>
                  </>
                )}

                {drawerTab === 'evidence' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <strong>Tầng phân bổ dữ liệu:</strong> {activeRow.attributionGrain}
                      <p style={{ margin: '4px 0 0', color: '#475569' }}>
                        Hệ thống không tự chia đều C3 hoặc doanh thu từ cấp Chiến dịch xuống từng Quảng cáo con nếu không có mã tracking cấp Quảng cáo xác thực.
                      </p>
                    </div>
                    <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <strong>Độ phủ &amp; cỡ mẫu kỳ chọn:</strong>
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#334155' }}>
                        <li>C1 (cộng Ads): {fmtNum(activeRow.c1)} · C2: {fmtNum(activeRow.c2)} · C2B: {fmtNum(activeRow.c2b)}</li>
                        <li>Doanh thu thực thu: {fmtVnd(activeRow.collected_revenue)}</li>
                        <li>Business ROAS: {activeRow.business_roas != null ? `${activeRow.business_roas.toFixed(2)}x` : '—'}</li>
                      </ul>
                    </div>
                  </div>
                )}

                {drawerTab === 'actions' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                      Mọi nút bên dưới đều đọc <strong>trạng thái trực tiếp từ nền tảng</strong> và kiểm tra rào chắn an toàn trước khi phê duyệt.
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        void openLiveActionPreview(
                          {
                            provider: activeRow.provider,
                            accountId: activeRow.accountId || 'unknown',
                            entityLevel: hierarchy === 'tracking' ? 'ad' : hierarchy,
                            entityId: activeRow.entityId || activeRow.key,
                            name: activeRow.label,
                          },
                          'pause',
                        )
                      }
                    >
                      <PiPause aria-hidden="true" />
                      Xem trước Tạm dừng (Pause)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() =>
                        void openLiveActionPreview(
                          {
                            provider: activeRow.provider,
                            accountId: activeRow.accountId || 'unknown',
                            entityLevel: hierarchy === 'tracking' ? 'ad' : hierarchy,
                            entityId: activeRow.entityId || activeRow.key,
                            name: activeRow.label,
                          },
                          'resume',
                        )
                      }
                    >
                      <PiPlay aria-hidden="true" />
                      Xem trước Bật lại (Resume)
                    </button>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ flex: 1 }}
                        onClick={() =>
                          void openLiveActionPreview(
                            {
                              provider: activeRow.provider,
                              accountId: activeRow.accountId || 'unknown',
                              entityLevel: hierarchy === 'tracking' ? 'ad' : hierarchy,
                              entityId: activeRow.entityId || activeRow.key,
                              name: activeRow.label,
                            },
                            'adjust_budget',
                            -15,
                          )
                        }
                      >
                        Giảm ngân sách -15%
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ flex: 1 }}
                        onClick={() =>
                          void openLiveActionPreview(
                            {
                              provider: activeRow.provider,
                              accountId: activeRow.accountId || 'unknown',
                              entityLevel: hierarchy === 'tracking' ? 'ad' : hierarchy,
                              entityId: activeRow.entityId || activeRow.key,
                              name: activeRow.label,
                            },
                            'adjust_budget',
                            15,
                          )
                        }
                      >
                        Tăng ngân sách +15%
                      </button>
                    </div>
                  </div>
                )}

                {drawerTab === 'history' && (
                  <div style={{ color: '#64748b' }}>
                    {ledger.receipts.filter((rec) => rec.entityRef.entityId === activeRow.entityId).length === 0
                      ? 'Chưa có thao tác thực thi nào được ghi nhận cho đối tượng này.'
                      : ledger.receipts
                          .filter((rec) => rec.entityRef.entityId === activeRow.entityId)
                          .map((rec) => (
                            <div key={rec.receiptId} style={{ padding: 8, borderBottom: '1px solid #e2e8f0' }}>
                              <strong>{rec.actionType}</strong> · {rec.status}
                              <div style={{ fontSize: '0.72rem' }}>{rec.note}</div>
                            </div>
                          ))}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* SUBVIEW 2: VIỆC CẦN XỬ LÝ (MASTER-DETAIL WORKLIST — R03/R04 + M05) */}
      {activeSubview === 'issues' && (
        <div className="v10-master-detail">
          <div className="v10-card" style={{ maxHeight: 640, overflowY: 'auto' }}>
            <div style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: '0.82rem' }}>Hàng đợi tối ưu ({filteredIssues.length})</strong>
              <select className="v10-select" style={{ height: 28, fontSize: '0.74rem' }} value={issueTypeFilter} onChange={(e) => setIssueTypeFilter(e.target.value)}>
                <option value="all">Tất cả nhóm</option>
                <option value="critical">Nghiêm trọng</option>
                <option value="potential_waste">Lãng phí tiềm năng</option>
                <option value="high_performing">Cơ hội nhân rộng</option>
                <option value="contact_quality">Chất lượng C3</option>
                <option value="creative_fatigue">Creative suy giảm</option>
              </select>
            </div>
            {filteredIssues.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: '0.82rem' }}>
                Không có cảnh báo nào khớp bộ lọc trong kỳ {dateFrom} → {dateTo}.
              </div>
            )}
            {filteredIssues.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedIssueId(item.id)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px 14px',
                  border: 'none',
                  borderBottom: '1px solid #e2e8f0',
                  background: activeIssue?.id === item.id ? '#eff6ff' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                  <span className={`v10-pill ${item.severity === 'critical' ? 'is-bad' : item.severity === 'opportunity' ? 'is-good' : 'is-warn'}`}>
                    {item.severity === 'critical' ? 'Nghiêm trọng' : item.severity === 'opportunity' ? 'Cơ hội' : 'Cảnh báo'}
                  </span>
                  <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Độ tin cậy: {item.confidenceLabel}</span>
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.8rem', color: '#0f172a' }}>{item.title}</div>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                  {(item.provider || 'ads').toUpperCase()} · {item.entityName}
                </div>
              </button>
            ))}
          </div>

          <div className="v10-card" style={{ padding: 18 }}>
            {!activeIssue ? (
              <div style={{ color: '#64748b', fontSize: '0.84rem' }}>Chọn một mục bên trái để xem bằng chứng và đề xuất xử lý.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className={`v10-pill ${activeIssue.severity === 'critical' ? 'is-bad' : activeIssue.severity === 'opportunity' ? 'is-good' : 'is-warn'}`}>
                    Mức độ: {activeIssue.severity}
                  </span>
                  <span className="v10-pill is-info">Độ tin cậy: {activeIssue.confidenceLabel}</span>
                  <span className="v10-pill is-neutral">{(activeIssue.provider || 'ads').toUpperCase()}</span>
                </div>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{activeIssue.title}</h2>
                <div style={{ fontSize: '0.82rem', color: '#334155' }}>
                  <strong>Bằng chứng quan sát:</strong>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {(activeIssue.reasons ?? []).map((rsn, idx) => (
                      <li key={idx}>{rsn}</li>
                    ))}
                  </ul>
                </div>
                <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.82rem' }}>
                  <strong>Đề xuất hành động:</strong> {activeIssue.recommendedAction}
                  {activeIssue.expectedOutcome && <div style={{ marginTop: 6, color: '#475569' }}>{activeIssue.expectedOutcome}</div>}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
                    Xem trước thao tác (gắn sẵn thực thể)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      askCopilot(`Giải thích chi tiết và kiểm tra lại dữ liệu của cảnh báo: "${activeIssue.title}".`)
                    }
                  >
                    <PiSparkle aria-hidden="true" />
                    Hỏi AI kiểm chứng
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setActiveSubview('ads')}>
                    Mở trong bảng Tối ưu quảng cáo
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBVIEW 3: KẾ HOẠCH TỐI ƯU (M06) */}
      {activeSubview === 'plans' && (
        <div className="v10-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1rem' }}>Kế hoạch Tối ưu &amp; Phân bổ Ngân sách</h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                Tổng hợp từ các đối tượng đã chọn ({planRows.length}) và kịch bản phân bổ thực tế. Không giả định ROAS cố định tuyến tính khi tăng ngân sách.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select className="v10-select" aria-label="Mức điều chỉnh kế hoạch" value={planDeltaPct} onChange={(e) => setPlanDeltaPct(Number(e.target.value))}>
                <option value={-20}>Giảm -20%</option>
                <option value={-15}>Giảm -15%</option>
                <option value={10}>Tăng +10%</option>
                <option value={15}>Tăng +15%</option>
                <option value={20}>Tăng +20%</option>
              </select>
              {planRows.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void openBulkActionPreview('adjust_budget', planDeltaPct, planKeys)}
                >
                  Xem trước toàn bộ Kế hoạch ({planRows.length})
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() =>
                  askCopilot(`Xây dựng kế hoạch tối ưu ngân sách kỳ ${dateFrom} → ${dateTo} với trần điều chỉnh ±${policy.maxBudgetDeltaPct}%/thao tác.`)
                }
              >
                <PiSparkle aria-hidden="true" />
                Nhờ AI rà soát
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
            <div className="v10-kpi-card">
              <span className="v10-kpi-label">Ứng viên tăng ngân sách</span>
              <span className="v10-kpi-value">{Array.isArray(budgetPlan?.scalingCandidates) ? (budgetPlan.scalingCandidates as unknown[]).length : 0}</span>
              <span className="v10-kpi-sub">Đạt PL &lt;28% &amp; đủ cỡ mẫu</span>
            </div>
            <div className="v10-kpi-card">
              <span className="v10-kpi-label">Ứng viên cắt giảm / dừng</span>
              <span className="v10-kpi-value">{Array.isArray(budgetPlan?.reductionCandidates) ? (budgetPlan.reductionCandidates as unknown[]).length : 0}</span>
              <span className="v10-kpi-sub">Chi phí cao chưa sinh C3</span>
            </div>
            <div className="v10-kpi-card">
              <span className="v10-kpi-label">Quỹ thử nghiệm (15%)</span>
              <span className="v10-kpi-value">{fmtVnd(Number(budgetPlan?.testingReserveBudget ?? 0) || null)}</span>
              <span className="v10-kpi-sub">Bảo lưu cho nhóm test mới</span>
            </div>
            <div className="v10-kpi-card">
              <span className="v10-kpi-label">Chi phí thuộc Kế hoạch</span>
              <span className="v10-kpi-value">{fmtVnd(planSpendTotal)}</span>
              <span className="v10-kpi-sub">Dự kiến biến động: {planDeltaPct > 0 ? '+' : ''}{planDeltaPct}%</span>
            </div>
          </div>

          {planRows.length === 0 ? (
            <div style={{ padding: 16, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#64748b', fontSize: '0.8rem' }}>
              Chưa chọn đối tượng nào vào Kế hoạch. Hãy tích chọn các dòng ở tab <strong>Tối ưu quảng cáo</strong> rồi bấm <strong>+ Đưa vào Kế hoạch</strong>.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="v10-table">
                <thead>
                  <tr>
                    <th className="is-left">Đối tượng</th>
                    <th>Chi phí kỳ</th>
                    <th>Giá C3</th>
                    <th>PL</th>
                    <th>Đề xuất</th>
                    <th className="is-left">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {planRows.map((r) => (
                    <tr key={r.key}>
                      <td className="is-left" style={{ fontWeight: 700 }}>{r.label}</td>
                      <td>{fmtVnd(r.spend)}</td>
                      <td>{fmtVnd(r.cost_per_c3)}</td>
                      <td>{fmtPct(r.pl_pct)}</td>
                      <td>{planDeltaPct > 0 ? `+${planDeltaPct}%` : `${planDeltaPct}%`}</td>
                      <td className="is-left">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => setPlanKeys((prev) => prev.filter((k) => k !== r.key))}
                        >
                          <PiTrash aria-hidden="true" />
                          Gỡ
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 4: QUY TẮC TỰ ĐỘNG (VISUAL AND/OR BUILDER + DRY RUN + SAVED RULES — R05/R06 + M07) */}
      {activeSubview === 'rules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="v10-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Trình tạo Quy tắc Tự động (AND / OR)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  Quy tắc mới luôn lưu ở trạng thái <strong>Chưa bật (Inactive)</strong>; khuyến nghị chạy Dry-Run trước khi kích hoạt.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() =>
                    askCopilot(
                      'Soạn giúp tôi một quy tắc tự động bằng tiếng Việt ở chế độ đề xuất: cảnh báo khi Giá C3 > 180.000đ và Chi phí >= 500.000đ trong 7 ngày.',
                    )
                  }
                >
                  <PiSparkle aria-hidden="true" />
                  Soạn bằng Tiếng Việt
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={runVisualRuleDryRun}>
                  Chạy thử Dry-Run
                </button>
                <button type="button" className="btn btn-sm btn-primary" disabled={savingRule} onClick={() => void saveInactiveRule()}>
                  {savingRule ? 'Đang lưu…' : 'Lưu quy tắc (Chưa bật)'}
                </button>
              </div>
            </div>

            <div className="v10-rule-block">
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input className="v10-input" style={{ flex: 1, minWidth: 260 }} value={ruleName} onChange={(e) => setRuleName(e.target.value)} aria-label="Tên quy tắc" />
                <select className="v10-select" value={ruleScope} onChange={(e) => setRuleScope(e.target.value as 'campaign' | 'adset' | 'ad')}>
                  <option value="campaign">Phạm vi: Chiến dịch</option>
                  <option value="adset">Phạm vi: Nhóm quảng cáo (ABO)</option>
                  <option value="ad">Phạm vi: Quảng cáo</option>
                </select>
                <select className="v10-select" value={ruleAction} onChange={(e) => setRuleAction(e.target.value as 'alert_only' | 'suggest_pause' | 'suggest_reduce_15')}>
                  <option value="alert_only">Hành động: Chỉ cảnh báo</option>
                  <option value="suggest_pause">Hành động: Đề xuất tạm dừng</option>
                  <option value="suggest_reduce_15">Hành động: Đề xuất giảm -15%</option>
                </select>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: '#475569' }}>
                  Cỡ mẫu C3 tối thiểu:
                  <input type="number" className="v10-input" style={{ minWidth: 64, width: 72 }} value={ruleMinSampleC3} onChange={(e) => setRuleMinSampleC3(Number(e.target.value))} />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: '#475569' }}>
                  Cooldown (phút):
                  <input type="number" className="v10-input" style={{ minWidth: 72, width: 82 }} value={ruleCooldownMin} onChange={(e) => setRuleCooldownMin(Number(e.target.value))} />
                </label>
              </div>

              {ruleGroups.map((g, gIdx) => (
                <div key={g.id} style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>Nhóm điều kiện #{gIdx + 1}</span>
                    <select
                      className="v10-select"
                      value={g.logic}
                      onChange={(e) =>
                        setRuleGroups((prev) =>
                          prev.map((grp) => (grp.id === g.id ? { ...grp, logic: e.target.value as 'AND' | 'OR' } : grp)),
                        )
                      }
                    >
                      <option value="AND">Thỏa mãn TẤT CẢ (AND)</option>
                      <option value="OR">Thỏa mãn BẤT KỲ (OR)</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() =>
                        setRuleGroups((prev) =>
                          prev.map((grp) =>
                            grp.id === g.id
                              ? {
                                  ...grp,
                                  conditions: [...grp.conditions, { id: `c_${Date.now()}`, metric: 'pl_pct', operator: '>', value: 30 }],
                                }
                              : grp,
                          ),
                        )
                      }
                    >
                      <PiPlus aria-hidden="true" />
                      Thêm điều kiện
                    </button>
                  </div>

                  {g.conditions.map((c) => (
                    <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <select
                        className="v10-select"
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
                        className="v10-select"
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
                        className="v10-input"
                        style={{ minWidth: 130, width: 150 }}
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
                <div style={{ padding: 12, borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', fontSize: '0.8rem', color: '#065f46' }}>
                  <strong>Kết quả Dry-Run (Không ghi nền tảng):</strong> khớp <strong>{dryRunResult.matched}/{rows.length}</strong> dòng thực tế trong kỳ.
                  {dryRunResult.sampleNames.length > 0 && <div style={{ marginTop: 4 }}>Ví dụ khớp: {dryRunResult.sampleNames.join(' · ')}</div>}
                </div>
              )}
            </div>
          </div>

          <div className="v10-card" style={{ padding: 16 }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.94rem' }}>Quy tắc đang lưu ({savedRules.length})</h3>
            {savedRules.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>Chưa có quy tắc nào được lưu.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {savedRules.map((rl) => (
                  <div key={rl.id} style={{ padding: '8px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', flexWrap: 'wrap', gap: 8 }}>
                    <span>
                      <strong>{rl.name}</strong> · cấp {rl.entity_level || 'campaign'} · {rl.action_type || 'alert_only'}
                    </span>
                    <span className={`v10-pill ${rl.enabled ? 'is-good' : 'is-neutral'}`}>
                      {rl.enabled ? 'Đang bật' : 'Chưa bật (Inactive)'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBVIEW 5: LỊCH SỬ & KẾT QUẢ (CAPABILITY MATRIX + POLICY + LEDGER + D1-D30 — M08) */}
      {activeSubview === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Capability Matrix */}
          <div className="v10-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Ma trận Khả năng Thực thi Thực tế (Live Capability Matrix)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  Xác minh trực tiếp từ quyền token đang kết nối trong Workspace.
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void refreshV10Boundary(true)}>
                <PiArrowClockwise aria-hidden="true" />
                Kiểm tra lại quyền
              </button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="v10-table">
                <thead>
                  <tr>
                    <th className="is-left">Nền tảng</th>
                    <th className="is-left">Kết nối</th>
                    <th className="is-left">Quyền ghi API</th>
                    <th className="is-left">Tạm dừng / Bật lại</th>
                    <th className="is-left">Sửa ngân sách</th>
                    <th className="is-left">Ghi chú kỹ thuật</th>
                  </tr>
                </thead>
                <tbody>
                  {capabilities.map((cap) => (
                    <tr key={cap.provider}>
                      <td className="is-left" style={{ fontWeight: 700 }}>{cap.provider === 'meta' ? 'Meta Ads' : 'TikTok Ads'}</td>
                      <td className="is-left">{cap.connectionLabel}</td>
                      <td className="is-left">
                        <span className={`v10-pill ${cap.nativeApiWriteAuthorized ? 'is-good' : 'is-warn'}`}>
                          {cap.nativeApiWriteAuthorized ? 'Đã có quyền ghi (ads_management)' : 'Chỉ đọc (MCP Read-Only)'}
                        </span>
                      </td>
                      <td className="is-left">{cap.operations.pause.adset}</td>
                      <td className="is-left">
                        AdSet: {cap.operations.adjust_budget.adset} · Ad: {cap.operations.adjust_budget.ad}
                      </td>
                      <td className="is-left" style={{ whiteSpace: 'normal', minWidth: 260 }}>{cap.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Owner Execution Policy & Kill Switch */}
          <div className="v10-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Chính sách Thực thi &amp; Nút dừng khẩn cấp (Kill Switch)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  Mặc định hệ thống khóa ở chế độ <strong>Chỉ phân tích (Read-only)</strong> cho đến khi Chủ sở hữu chủ động cho phép.
                </p>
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
                <PiShieldWarning aria-hidden="true" />
                {policy.killSwitchActive ? 'Tắt Kill Switch' : 'Bật Kill Switch khẩn cấp'}
              </button>
            </div>

            <div className="v10-policy-grid">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem' }}>
                <strong>Chế độ thực thi</strong>
                <select
                  className="v10-select"
                  value={policy.mode}
                  disabled={policySaving}
                  onChange={(e) => void handleUpdatePolicy({ mode: e.target.value as V10ExecutionMode })}
                >
                  <option value="read_only">Chỉ phân tích (Read-only · Mặc định)</option>
                  <option value="manual_approval">Duyệt từng thao tác (Payload-hash)</option>
                  <option value="rule_auto">Tự động theo quy tắc có trần an toàn</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem' }}>
                <strong>Trần đổi ngân sách / thao tác (%)</strong>
                <input
                  type="number"
                  className="v10-input"
                  style={{ minWidth: 0 }}
                  defaultValue={policy.maxBudgetDeltaPct}
                  onBlur={(e) => void handleUpdatePolicy({ maxBudgetDeltaPct: Number(e.target.value) })}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem' }}>
                <strong>Giới hạn thao tác / ngày</strong>
                <input
                  type="number"
                  className="v10-input"
                  style={{ minWidth: 0 }}
                  defaultValue={policy.maxDailyActions}
                  onBlur={(e) => void handleUpdatePolicy({ maxDailyActions: Number(e.target.value) })}
                />
              </label>
            </div>
          </div>

          {/* Post-Action Outcome Evaluation (D1/D3/D7/D14/D30) */}
          <div className="v10-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Đánh giá Kết quả Sau Thực thi (D1 / D3 / D7 / D14 / D30)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                  Chỉ đánh giá các thao tác đã thực thi xác minh (<code>executed_verified</code>), loại trừ ngày thao tác một phần và so sánh hai cửa sổ ngày bằng nhau (quan sát, không khẳng định nhân quả tuyệt đối).
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void refreshPostActionEval()}>
                <PiArrowClockwise aria-hidden="true" />
                Tính lại đánh giá D1–D30
              </button>
            </div>

            {evalRows.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>Chưa có thao tác thực thi nào trong sổ đánh giá.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="v10-table">
                  <thead>
                    <tr>
                      <th className="is-left">Đối tượng</th>
                      <th className="is-left">Hành động</th>
                      <th className="is-left">Trạng thái</th>
                      <th>D1</th>
                      <th>D3</th>
                      <th>D7</th>
                      <th>D14</th>
                      <th>D30</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evalRows.slice(0, 15).map((ev) => (
                      <tr key={ev.id}>
                        <td className="is-left">{ev.provider.toUpperCase()} · {ev.entity_id}</td>
                        <td className="is-left">{ev.action_type}</td>
                        <td className="is-left">{ev.status}</td>
                        <td>{formatEvalBadge(ev.evaluation_d1)}</td>
                        <td>{formatEvalBadge(ev.evaluation_d3)}</td>
                        <td>{formatEvalBadge(ev.evaluation_d7)}</td>
                        <td>{formatEvalBadge(ev.evaluation_d14)}</td>
                        <td>{formatEvalBadge(ev.evaluation_d30)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Durable Draft & Receipt Ledger */}
          <div className="v10-card" style={{ padding: 16 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>Sổ Nhật ký Xem trước &amp; Biên lai Thực thi</h2>
            {ledger.drafts.length === 0 && ledger.receipts.length === 0 ? (
              <div style={{ color: '#64748b', fontSize: '0.8rem' }}>
                Chưa có bản xem trước hoặc biên lai nào. Hãy bấm <strong>Xem trước</strong> trên bất kỳ dòng quảng cáo nào.
              </div>
            ) : (
              <div style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {ledger.drafts.slice(0, 10).map((d) => (
                  <div key={d.draftId} style={{ padding: 8, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <span>
                      <strong>{d.actionType}</strong> · {d.entityRef.name || d.entityRef.entityId} ({d.entityRef.provider.toUpperCase()}) · <code>{d.payloadHash.slice(0, 10)}</code>
                    </span>
                    <span className={`v10-pill ${d.approvedAt ? 'is-info' : d.eligible ? 'is-good' : 'is-bad'}`}>
                      {d.approvedAt ? 'Đã duyệt (chờ mở ghi)' : d.eligible ? 'Đạt rào chắn an toàn' : d.rejectionReason || 'Bị chặn'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SIDE-BY-SIDE COMPARE MODAL (M03) */}
      {compareOpen && selectedRows.length >= 2 && (
        <div className="v10-modal-backdrop" role="dialog" aria-modal="true" aria-label="So sánh đối tượng quảng cáo">
          <div className="v10-modal" style={{ maxWidth: 820 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>So sánh song song ({selectedRows.length} mục)</h3>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng so sánh" onClick={() => setCompareOpen(false)}>
                <PiX aria-hidden="true" />
              </button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="v10-table">
                <thead>
                  <tr>
                    <th className="is-left">Đối tượng</th>
                    <th>Chi phí</th>
                    <th>C3</th>
                    <th>Giá C3</th>
                    <th>L4</th>
                    <th>L8</th>
                    <th>DT thực thu</th>
                    <th>PL</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedRows.slice(0, 8).map((r) => (
                    <tr key={r.key}>
                      <td className="is-left" style={{ fontWeight: 700 }}>{r.label}</td>
                      <td>{fmtVnd(r.spend)}</td>
                      <td>{fmtNum(r.c3)}</td>
                      <td>{fmtVnd(r.cost_per_c3)}</td>
                      <td>{fmtNum(r.l4)}</td>
                      <td>{fmtNum(r.l8)}</td>
                      <td>{fmtVnd(r.collected_revenue)}</td>
                      <td>{fmtPct(r.pl_pct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* LIVE ACTION PREVIEW & PAYLOAD-HASH APPROVAL MODAL */}
      {previewModal && (
        <div className="v10-modal-backdrop" role="dialog" aria-modal="true" aria-label="Xem trước thao tác quảng cáo">
          <div className="v10-modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>{previewModal.actionLabel}</h3>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng hộp thoại" onClick={() => setPreviewModal(null)}>
                <PiX aria-hidden="true" />
              </button>
            </div>

            {previewModal.loading && (
              <div style={{ padding: 20, textAlign: 'center', color: '#64748b' }}>
                Đang đọc trạng thái trực tiếp từ nền tảng &amp; kiểm tra rào chắn an toàn…
              </div>
            )}
            {previewModal.error && (
              <div style={{ padding: 12, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem' }}>
                {previewModal.error}
              </div>
            )}

            {previewModal.draft && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.82rem' }}>
                <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div><strong>Mục tiêu:</strong> {previewModal.draft.entityRef.name || previewModal.draft.entityRef.entityId}</div>
                  <div><strong>Nền tảng / Cấp:</strong> {previewModal.draft.entityRef.provider.toUpperCase()} · {previewModal.draft.entityRef.entityLevel}</div>
                  <div><strong>Trạng thái trực tiếp:</strong> {previewModal.draft.beforeState.status} ({previewModal.draft.beforeState.source})</div>
                  <div>
                    <strong>Ngân sách ngày hiện tại → đề xuất:</strong> {fmtVnd(previewModal.draft.beforeState.dailyBudget)} → {fmtVnd(previewModal.draft.proposedDailyBudget)}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 4 }}>
                    Mã xác thực bất biến <code>payloadHash</code>: <code>{previewModal.draft.payloadHash.slice(0, 18)}…</code>
                  </div>
                </div>

                <div>
                  <strong>Kiểm tra chính sách an toàn:</strong>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {previewModal.draft.policyChecks.map((chk, idx) => (
                      <li key={idx} style={{ color: chk.passed ? '#166534' : '#991b1b' }}>
                        {chk.passed ? '✓ ' : '✗ '}
                        {chk.message}
                      </li>
                    ))}
                  </ul>
                </div>

                {previewModal.draft.suggestedBudgetOwner && (
                  <div style={{ padding: 10, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      Ngân sách thuộc cấp <strong>{previewModal.draft.suggestedBudgetOwner.entityLevel}</strong> (<code>{previewModal.draft.suggestedBudgetOwner.entityId}</code>).
                    </span>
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

                <div style={{ padding: 10, borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: '0.78rem' }}>
                  <PiCheckCircle aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  Chế độ hiện tại: <strong>{modeLabelVi(policy.mode)}</strong>.
                  {policy.mode === 'read_only'
                    ? ' Hệ thống không gửi lệnh ghi trực tiếp lên Meta/TikTok khi đang ở chế độ Chỉ phân tích.'
                    : ' Sau khi phê duyệt gắn payloadHash, lệnh ghi sẽ được thực thi và đọc lại trạng thái để xác minh.'}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  {previewModal.draft.eligible && !previewModal.draft.approvedAt && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={previewModal.approving}
                      onClick={() => void handleApproveDraft(previewModal.draft!)}
                    >
                      {previewModal.approving ? 'Đang phê duyệt…' : 'Phê duyệt bản nháp (gắn payloadHash)'}
                    </button>
                  )}
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPreviewModal(null)}>
                    Đóng
                  </button>
                </div>
              </div>
            )}

            {previewModal.bulk && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.82rem' }}>
                <div>
                  Tổng đã chọn: <strong>{previewModal.bulk.totalSelected}</strong> · Đạt điều kiện:{' '}
                  <strong style={{ color: '#166534' }}>{previewModal.bulk.eligible.length}</strong> · Bị chặn:{' '}
                  <strong style={{ color: '#991b1b' }}>{previewModal.bulk.rejected.length}</strong>
                </div>
                {previewModal.bulk.rejected.length > 0 && (
                  <div style={{ padding: 10, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca' }}>
                    <strong>Các mục bị chặn:</strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {previewModal.bulk.rejected.map((r) => (
                        <li key={r.draftId}>
                          <strong>{r.entityRef.name || r.entityRef.entityId}</strong>: {r.rejectionReason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => setPreviewModal(null)}>
                    Đóng
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
