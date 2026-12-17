'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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
  PiShieldCheck,
  PiSlidersHorizontal,
  PiSparkle,
  PiWarning,
  PiX,
} from 'react-icons/pi';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import type {
  V10ActionDraft,
  V10ActionType,
  V10EntityLevel,
  V10ExecutionPolicy,
  V10ExecutionReceipt,
  V10Provider,
  V10ProviderCapabilityRow,
} from '@/lib/cloud/v10-action-executor';
import './v10-preview.css';

type SubviewKey = 'ads' | 'issues' | 'plans' | 'rules' | 'history';
type HierarchyLevel = 'account' | 'campaign' | 'adset' | 'ad' | 'tracking';
type QuickViewKey = 'all' | 'needs_action' | 'scale_opportunity' | 'watching' | 'insufficient_data';
type DrawerTab = 'overview' | 'evidence' | 'actions' | 'history';

interface BiPerfRow {
  key: string;
  label: string;
  provider?: string;
  accountId?: string;
  entityId?: string;
  status?: string;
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
  observedMetrics: Record<string, number | null | undefined>;
  entityRef?: {
    provider: V10Provider;
    accountId: string;
    entityLevel: V10EntityLevel;
    entityId: string;
    name?: string;
  };
}

interface RuleCondition {
  id: string;
  metric: 'cost_per_c3' | 'pl_pct' | 'spend' | 'c3' | 'l2_per_c3';
  operator: '>' | '>=' | '<' | '<=';
  value: number;
}

interface RuleGroup {
  id: string;
  logic: 'AND' | 'OR';
  conditions: RuleCondition[];
}

interface V10PreviewProps {
  initialFrom: string;
  initialTo: string;
  initialCapabilities: V10ProviderCapabilityRow[];
  initialPolicy: V10ExecutionPolicy;
  initialLedger: { drafts: V10ActionDraft[]; receipts: V10ExecutionReceipt[] };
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

export function V10PreviewClient({
  initialFrom,
  initialTo,
  initialCapabilities,
  initialPolicy,
  initialLedger,
}: V10PreviewProps) {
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
  const [pageSize, setPageSize] = useState<15 | 25 | 50 | 100>(25);

  // Live data states
  const [rows, setRows] = useState<BiPerfRow[]>([]);
  const [totals, setTotals] = useState<Record<string, number | null>>({});
  const [diagnosisQueue, setDiagnosisQueue] = useState<DiagnosisItem[]>([]);
  const [dataReadiness, setDataReadiness] = useState<{ label?: string; contactMappingRate?: number; paymentAllocationRate?: number } | null>(null);
  const [budgetPlan, setBudgetPlan] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Selection, lifecycle, investigation drawer, and live action preview modal
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [lifecycleMap, setLifecycleMap] = useState<Record<string, 'watching' | 'snoozed'>>({});
  const [activeRow, setActiveRow] = useState<BiPerfRow | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('overview');
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);

  // V10 Action Boundary state
  const [capabilities, setCapabilities] = useState<V10ProviderCapabilityRow[]>(initialCapabilities);
  const [policy, setPolicy] = useState<V10ExecutionPolicy>(initialPolicy);
  const [ledger, setLedger] = useState(initialLedger);
  const [previewModal, setPreviewModal] = useState<{
    loading: boolean;
    draft: V10ActionDraft | null;
    bulk: { totalSelected: number; eligible: V10ActionDraft[]; rejected: V10ActionDraft[] } | null;
    error: string | null;
    actionLabel: string;
  } | null>(null);

  // Plan builder state
  const [planKeys, setPlanKeys] = useState<string[]>([]);

  // Visual AND/OR Rule Builder state (R05/R06)
  const [ruleName, setRuleName] = useState('Cảnh báo Giá C3 vượt 180k khi chi tiêu >= 500k');
  const [ruleScope, setRuleScope] = useState<'campaign' | 'adset' | 'ad'>('adset');
  const [ruleAction, setRuleAction] = useState<'alert_only' | 'suggest_pause' | 'suggest_reduce_15'>('alert_only');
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

  useEffect(() => {
    updateState({
      currentPage: '/dashboard/marcom/v10-preview',
      activeReport: 'optimization_center',
      dateRange: { from: dateFrom, to: dateTo },
    });
  }, [dateFrom, dateTo, updateState]);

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
      const [biRes, optRes, bpRes] = await Promise.all([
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
            pagination: { page: 1, pageSize: 150 },
          }),
        }),
        fetch('/api/marcom/v6/optimization', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'diagnosis',
            dateRange: { from: dateFrom, to: dateTo },
            entityLevel: hierarchy === 'tracking' ? 'campaign' : hierarchy,
          }),
        }),
        fetch('/api/marcom/v6/optimization', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'budget_plan',
            dateRange: { from: dateFrom, to: dateTo },
          }),
        }),
      ]);

      const biJson = (await biRes.json().catch(() => ({}))) as {
        rows?: Array<Record<string, unknown>>;
        totals?: Record<string, number | null>;
        error?: string;
      };
      if (!biRes.ok) {
        throw new Error(biJson.error || `Không tải được dữ liệu hiệu suất (HTTP ${biRes.status})`);
      }

      const normalized: BiPerfRow[] = (biJson.rows ?? []).map((raw, idx) => {
        const metrics = (raw.metrics && typeof raw.metrics === 'object' ? raw.metrics : raw) as Record<string, unknown>;
        const dimKey = String(raw[groupDim] ?? raw.key ?? raw.entity_id ?? `row_${idx}`);
        const parts = dimKey.split('|');
        const inferredProvider = raw.provider ?? (parts.length >= 2 ? parts[0] : undefined) ?? (String(raw.label ?? dimKey).toLowerCase().includes('tiktok') ? 'tiktok' : 'meta');
        const inferredAccount = String(raw.account_id ?? (parts.length >= 3 ? parts[1] : '') ?? '');
        const inferredEntityId = String(raw.entity_id ?? (parts.length >= 3 ? parts[2] : parts[parts.length - 1]) ?? dimKey);
        const label = String(raw.label ?? raw.name ?? raw.ad_name ?? raw.campaign_name ?? dimKey);
        return {
          key: dimKey,
          label,
          provider: parseProvider(inferredProvider),
          accountId: inferredAccount,
          entityId: inferredEntityId,
          status: String(raw.status ?? 'ACTIVE').toUpperCase(),
          marketer: raw.marketer ? String(raw.marketer) : undefined,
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
          attributionGrain: groupDim === 'tracking' ? 'Mã Tracking' : groupDim === 'ad' ? 'Quảng cáo / Nền tảng' : groupDim === 'adset' ? 'Nhóm QC' : groupDim === 'campaign' ? 'Chiến dịch' : 'Tài khoản',
        };
      });
      setRows(normalized);
      setTotals(biJson.totals ?? {});

      if (optRes.ok) {
        const optJson = (await optRes.json().catch(() => ({}))) as {
          decisionQueue?: DiagnosisItem[];
          dataReadiness?: { label?: string; contactMappingRate?: number; paymentAllocationRate?: number };
        };
        const queue = optJson.decisionQueue ?? [];
        setDiagnosisQueue(queue);
        setDataReadiness(optJson.dataReadiness ?? null);
        if (queue.length > 0 && !selectedIssueId) {
          setSelectedIssueId(queue[0]?.id ?? null);
        }
      }

      if (bpRes.ok) {
        const bpJson = (await bpRes.json().catch(() => ({}))) as Record<string, unknown>;
        setBudgetPlan(bpJson);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi tải dữ liệu thực tế.');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, hierarchy, platformFilter, selectedIssueId]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const refreshV10Boundary = useCallback(async () => {
    const res = await fetch('/api/marcom/v10/actions');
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
    }
    return map;
  }, [diagnosisQueue]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (platformFilter !== 'all' && r.provider !== platformFilter) return false;
      if (deliveryFilter === 'active' && r.status === 'PAUSED') return false;
      if (deliveryFilter === 'paused' && r.status !== 'PAUSED') return false;

      const plTone = kpiTonePl(r.pl_pct);
      const c3Tone = kpiToneC3(r.cost_per_c3);
      const worstTone = plTone === 'bad' || c3Tone === 'bad' ? 'bad' : plTone === 'warn' || c3Tone === 'warn' ? 'warn' : plTone === 'good' || c3Tone === 'good' ? 'good' : 'neutral';
      if (kpiFilter !== 'all' && worstTone !== kpiFilter) return false;

      const lc = lifecycleMap[r.key] ?? 'open';
      if (lifecycleFilter !== 'all' && lc !== lifecycleFilter) return false;

      if (capabilityFilter === 'meta_ready' && r.provider !== 'meta') return false;
      if (capabilityFilter === 'read_only' && r.provider === 'meta') return false;

      if (quickView === 'needs_action' && worstTone !== 'bad' && !diagnosisByEntity.has(r.entityId ?? '')) return false;
      if (quickView === 'scale_opportunity' && !(worstTone === 'good' && (r.c3 ?? 0) >= 5)) return false;
      if (quickView === 'watching' && lc !== 'watching') return false;
      if (quickView === 'insufficient_data' && r.c3 !== null && r.pl_pct !== null) return false;

      if (q && !r.label.toLowerCase().includes(q) && !(r.entityId ?? '').toLowerCase().includes(q) && !(r.marketer ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [rows, platformFilter, deliveryFilter, kpiFilter, lifecycleFilter, capabilityFilter, quickView, search, lifecycleMap, diagnosisByEntity]);

  const visibleRows = filteredRows.slice(0, pageSize);

  const openLiveActionPreview = async (row: BiPerfRow, actionType: V10ActionType, budgetDeltaPct?: number) => {
    const labelMap: Record<V10ActionType, string> = {
      pause: 'Tạm dừng quảng cáo',
      resume: 'Bật lại quảng cáo',
      adjust_budget: `Điều chỉnh ngân sách (${budgetDeltaPct && budgetDeltaPct > 0 ? '+' : ''}${budgetDeltaPct ?? 0}%)`,
    };
    setPreviewModal({ loading: true, draft: null, bulk: null, error: null, actionLabel: labelMap[actionType] });
    try {
      const entityLevel: V10EntityLevel = hierarchy === 'tracking' ? 'ad' : hierarchy;
      const res = await fetch('/api/marcom/v10/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          entityRef: {
            provider: parseProvider(row.provider),
            accountId: row.accountId || 'unknown',
            entityLevel,
            entityId: row.entityId || row.key,
            name: row.label,
          },
          actionType,
          budgetDeltaPct: budgetDeltaPct ?? null,
          currency: 'VND',
        }),
      });
      const json = (await res.json()) as { draft?: V10ActionDraft; error?: string };
      if (!res.ok || !json.draft) throw new Error(json.error || 'Không tạo được bản xem trước hành động.');
      setPreviewModal({ loading: false, draft: json.draft, bulk: null, error: null, actionLabel: labelMap[actionType] });
      void refreshV10Boundary();
    } catch (err) {
      setPreviewModal({
        loading: false,
        draft: null,
        bulk: null,
        error: err instanceof Error ? err.message : 'Lỗi xem trước thao tác.',
        actionLabel: labelMap[actionType],
      });
    }
  };

  const openBulkActionPreview = async (actionType: V10ActionType, budgetDeltaPct?: number) => {
    const selected = rows.filter((r) => selectedKeys.includes(r.key));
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
            provider: parseProvider(r.provider),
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
    const matched = rows.filter((r) =>
      ruleGroups.every((g) => {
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
                  : c.metric === 'c3'
                    ? r.c3
                    : null;
          if (val === null || val === undefined) return false;
          if (c.operator === '>') return val > c.value;
          if (c.operator === '>=') return val >= c.value;
          if (c.operator === '<') return val < c.value;
          return val <= c.value;
        };
        return g.logic === 'AND' ? g.conditions.every(evalCond) : g.conditions.some(evalCond);
      }),
    );
    setDryRunResult({
      matched: matched.length,
      sampleNames: matched.slice(0, 6).map((m) => m.label),
    });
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

  const activeIssue = diagnosisQueue.find((d) => d.id === selectedIssueId) ?? diagnosisQueue[0] ?? null;

  return (
    <div className="v10-shell" data-testid="v10-preview-root">
      {/* Gate B Isolated Preview Banner */}
      <div className="v10-preview-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="v10-preview-badge">
            <PiShieldCheck aria-hidden="true" />
            BẢN XEM TRƯỚC V10.0 · GATE B
          </span>
          <span>
            Dữ liệu thực tế EDURA (Chỉ đọc) · Chế độ thực thi: <strong>{policy.mode === 'read_only' ? 'Chỉ phân tích (Không ghi nền tảng)' : policy.mode}</strong>
            {policy.killSwitchActive ? ' · ĐANG BẬT KILL SWITCH' : ''}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Link href="/dashboard/marcom/optimization" className="btn btn-sm btn-ghost">
            Về bản V9 hiện tại
          </Link>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() =>
              askCopilot(
                `Phân tích không gian tối ưu quảng cáo V10 kỳ ${dateFrom} → ${dateTo}, chỉ ra top quảng cáo cần xử lý và cơ hội tăng ngân sách.`,
              )
            }
          >
            <PiSparkle aria-hidden="true" />
            Hỏi MarCom Copilot
          </button>
        </div>
      </div>

      {/* Workspace Header */}
      <div className="v10-header-row">
        <div>
          <h1 className="v10-title">Trung tâm Tối ưu Quảng cáo</h1>
          <p className="v10-subtitle">
            Bảng hiệu suất làm trung tâm · Điều tra theo dòng · Quy tắc AND/OR · Kiểm tra khả năng thực thi Meta &amp; TikTok
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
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
          <span style={{ fontSize: '0.78rem', color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
            {dateFrom} → {dateTo}
          </span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void loadWorkspaceData()} disabled={loading}>
            <PiArrowClockwise aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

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
          <span className="v10-kpi-sub">
            {dataReadiness?.label ? `${dataReadiness.label}` : 'Ngưỡng EDURA: <28% · 28–30% · >30%'}
          </span>
        </div>
      </div>

      {errorMsg && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem' }}>
          {errorMsg}
        </div>
      )}

      {/* SUBVIEW 1: TỐI ƯU QUẢNG CÁO (TABLE-FIRST DEFAULT) */}
      {activeSubview === 'ads' && (
        <div className={`v10-workspace-split ${activeRow ? 'has-drawer' : ''}`}>
          <div className="v10-card">
            {/* Hierarchy + Quick Views + Separated Filters */}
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
                  type="search"
                  className="v10-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm tên quảng cáo, mã tracking, marketer..."
                  aria-label="Tìm quảng cáo"
                />
                <select className="v10-select" aria-label="Nền tảng" value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value as 'all' | 'meta' | 'tiktok')}>
                  <option value="all">Nền tảng: Tất cả</option>
                  <option value="meta">Meta Ads</option>
                  <option value="tiktok">TikTok Ads</option>
                </select>
                <select className="v10-select" aria-label="Trạng thái phân phối" value={deliveryFilter} onChange={(e) => setDeliveryFilter(e.target.value as 'all' | 'active' | 'paused')}>
                  <option value="all">Phân phối: Tất cả</option>
                  <option value="active">Đang chạy</option>
                  <option value="paused">Tạm dừng</option>
                </select>
                <select className="v10-select" aria-label="Đánh giá KPI" value={kpiFilter} onChange={(e) => setKpiFilter(e.target.value as 'all' | 'bad' | 'warn' | 'good')}>
                  <option value="all">KPI: Tất cả</option>
                  <option value="bad">Vượt ngưỡng</option>
                  <option value="warn">Theo dõi</option>
                  <option value="good">Đạt KPI</option>
                </select>
                <select className="v10-select" aria-label="Vòng đời tối ưu" value={lifecycleFilter} onChange={(e) => setLifecycleFilter(e.target.value as 'all' | 'open' | 'watching' | 'snoozed')}>
                  <option value="all">Xử lý: Tất cả</option>
                  <option value="open">Chưa xử lý</option>
                  <option value="watching">Đang theo dõi</option>
                  <option value="snoozed">Tạm ẩn</option>
                </select>
                <select className="v10-select" aria-label="Khả năng thực thi" value={capabilityFilter} onChange={(e) => setCapabilityFilter(e.target.value as 'all' | 'meta_ready' | 'read_only')}>
                  <option value="all">Thực thi: Tất cả</option>
                  <option value="meta_ready">Sẵn sàng ghi Meta</option>
                  <option value="read_only">Chỉ phân tích (TikTok)</option>
                </select>
                <select
                  className="v10-select"
                  aria-label="Số dòng hiển thị"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as 15 | 25 | 50 | 100)}
                  style={{ marginLeft: 'auto' }}
                >
                  {[15, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      Hiển thị {n} dòng
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Bulk Selection Action Bar (M03) */}
            {selectedKeys.length > 0 && (
              <div className="v10-selection-bar">
                <span>
                  Đã chọn <strong>{selectedKeys.length}</strong> mục ở cấp <strong>{hierarchy}</strong>
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
                    onClick={() =>
                      askCopilot(
                        `So sánh và phân tích ${selectedKeys.length} đối tượng quảng cáo đang chọn: ${rows
                          .filter((r) => selectedKeys.includes(r.key))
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

            {/* Dense Table with Sticky Entity Left & Pinned Tối ưu Right (R01/R02 + M01/M02) */}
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
                        <span>Đối tượng ({hierarchy === 'ad' ? 'Quảng cáo' : hierarchy === 'adset' ? 'Nhóm QC' : hierarchy === 'campaign' ? 'Chiến dịch' : hierarchy === 'tracking' ? 'Mã Tracking' : 'Tài khoản'})</span>
                      </label>
                    </th>
                    <th>Chi phí</th>
                    <th>C1 (cộng Ads)</th>
                    <th>C2</th>
                    <th>C2B</th>
                    <th>C3</th>
                    <th>Giá C3</th>
                    <th>L4</th>
                    <th>L8</th>
                    <th>DT thực thu</th>
                    <th>PL</th>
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
                      const diag = diagnosisByEntity.get(r.entityId ?? '');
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
                                onClick={() => void openLiveActionPreview(r, 'pause')}
                                title="Xem trước thao tác trực tiếp (không tự ghi)"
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
                        Hỏi AI phân tích dòng này
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setLifecycleMap((m) => ({ ...m, [activeRow.key]: 'watching' }))}
                      >
                        Đánh dấu theo dõi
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
                      Mọi nút bên dưới đều mở <strong>Xem trước trạng thái thực tế + Kiểm tra rào chắn an toàn</strong> (chưa ghi trực tiếp lên nền tảng).
                    </div>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => void openLiveActionPreview(activeRow, 'pause')}>
                      <PiPause aria-hidden="true" />
                      Xem trước Tạm dừng (Pause)
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void openLiveActionPreview(activeRow, 'resume')}>
                      <PiPlay aria-hidden="true" />
                      Xem trước Bật lại (Resume)
                    </button>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-sm btn-ghost" style={{ flex: 1 }} onClick={() => void openLiveActionPreview(activeRow, 'adjust_budget', -15)}>
                        Giảm ngân sách -15%
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" style={{ flex: 1 }} onClick={() => void openLiveActionPreview(activeRow, 'adjust_budget', 15)}>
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
          <div className="v10-card" style={{ maxHeight: 620, overflowY: 'auto' }}>
            <div style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', fontWeight: 700, background: '#f8fafc', fontSize: '0.82rem' }}>
              Hàng đợi tối ưu đã khử trùng ({diagnosisQueue.length} mục)
            </div>
            {diagnosisQueue.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: '0.82rem' }}>
                Không có cảnh báo nghiêm trọng nào trong kỳ {dateFrom} → {dateTo}.
              </div>
            )}
            {diagnosisQueue.map((item) => (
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
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{item.provider.toUpperCase()} · {item.entityName}</div>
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
                </div>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{activeIssue.title}</h2>
                <div style={{ fontSize: '0.82rem', color: '#334155' }}>
                  <strong>Bằng chứng quan sát:</strong>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {activeIssue.reasons.map((rsn, idx) => (
                      <li key={idx}>{rsn}</li>
                    ))}
                  </ul>
                </div>
                <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.82rem' }}>
                  <strong>Đề xuất hành động:</strong> {activeIssue.recommendedAction}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() =>
                      askCopilot(`Giải thích chi tiết và kiểm tra lại dữ liệu của cảnh báo: "${activeIssue.title}".`)
                    }
                  >
                    <PiSparkle aria-hidden="true" />
                    Hỏi AI kiểm chứng
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setActiveSubview('ads')}
                  >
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
                Tổng hợp từ các đối tượng đã chọn ({planKeys.length}) và kịch bản phân bổ thực tế. Không giả định ROAS tăng tuyến tính khi nâng ngân sách.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                askCopilot(`Xây dựng kế hoạch tối ưu ngân sách kỳ ${dateFrom} → ${dateTo} với trần điều chỉnh ±20%/thao tác.`)
              }
            >
              <PiSparkle aria-hidden="true" />
              Nhờ AI rà soát kế hoạch
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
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
          </div>

          {planKeys.length > 0 && (
            <div>
              <strong style={{ fontSize: '0.82rem' }}>Đối tượng đã chọn đưa vào Kế hoạch:</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.8rem' }}>
                {rows
                  .filter((r) => planKeys.includes(r.key))
                  .map((r) => (
                    <li key={r.key}>
                      <strong>{r.label}</strong> — Chi phí: {fmtVnd(r.spend)} · Giá C3: {fmtVnd(r.cost_per_c3)} · PL: {fmtPct(r.pl_pct)}
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 4: QUY TẮC TỰ ĐỘNG (VISUAL AND/OR BUILDER + DRY RUN — R05/R06 + M07) */}
      {activeSubview === 'rules' && (
        <div className="v10-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1rem' }}>Trình tạo Quy tắc Tự động (AND / OR)</h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                Mọi quy tắc mới luôn khởi tạo ở trạng thái <strong>Chưa bật (Inactive)</strong> và chạy thử Dry-Run trước khi áp dụng.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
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
                Soạn quy tắc bằng Tiếng Việt
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={runVisualRuleDryRun}>
                Chạy thử Dry-Run trên dữ liệu thật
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
                {dryRunResult.sampleNames.length > 0 && (
                  <div style={{ marginTop: 4 }}>Ví dụ khớp: {dryRunResult.sampleNames.join(' · ')}</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBVIEW 5: LỊCH SỬ & KẾT QUẢ (CAPABILITY MATRIX + LEDGER + D1-D30 — M08) */}
      {activeSubview === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="v10-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Ma trận Khả năng Thực thi Thực tế (Live Capability Matrix)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  Xác minh trực tiếp từ token và quyền hiện tại của Workspace · Mặc định hệ thống ở chế độ <strong>Chỉ phân tích (Read-only)</strong>.
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void refreshV10Boundary()}>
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
                      <td className="is-left">AdSet: {cap.operations.adjust_budget.adset} · Ad: {cap.operations.adjust_budget.ad}</td>
                      <td className="is-left" style={{ whiteSpace: 'normal', minWidth: 260 }}>{cap.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="v10-card" style={{ padding: 16 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>Rào chắn Chính sách Thực thi &amp; Nhật ký Biên lai</h2>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: '0.8rem', marginBottom: 12 }}>
              <span className="v10-pill is-info">Chế độ: {policy.mode}</span>
              <span className="v10-pill is-neutral">Trần đổi NS: ±{policy.maxBudgetDeltaPct}%</span>
              <span className="v10-pill is-neutral">Trần tuyệt đối: {fmtVnd(policy.maxDailyBudgetAbsoluteVnd)}/ngày</span>
              <span className="v10-pill is-neutral">Tối đa: {policy.maxDailyActions} thao tác/ngày</span>
              <span className="v10-pill is-neutral">Cooldown: {policy.cooldownMinutes} phút</span>
              <span className={`v10-pill ${policy.killSwitchActive ? 'is-bad' : 'is-good'}`}>
                Kill Switch: {policy.killSwitchActive ? 'ĐANG BẬT' : 'Tắt'}
              </span>
            </div>
            {ledger.drafts.length === 0 && ledger.receipts.length === 0 ? (
              <div style={{ color: '#64748b', fontSize: '0.8rem' }}>
                Chưa có bản xem trước hoặc biên lai thực thi nào được tạo. Hãy bấm <strong>Xem trước</strong> trên bất kỳ dòng quảng cáo nào để kiểm tra trạng thái live.
              </div>
            ) : (
              <div style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {ledger.drafts.slice(0, 8).map((d) => (
                  <div key={d.draftId} style={{ padding: 8, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <span>
                      <strong>{d.actionType}</strong> · {d.entityRef.name || d.entityRef.entityId} ({d.entityRef.provider.toUpperCase()})
                    </span>
                    <span className={`v10-pill ${d.eligible ? 'is-good' : 'is-bad'}`}>
                      {d.eligible ? 'Đạt kiểm tra an toàn' : d.rejectionReason || 'Bị chặn'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* LIVE ACTION PREVIEW MODAL (R01/M08 — Read-Only Safe Preview) */}
      {previewModal && (
        <div className="v10-modal-backdrop" role="dialog" aria-modal="true" aria-label="Xem trước thao tác quảng cáo">
          <div className="v10-modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>{previewModal.actionLabel}</h3>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng hộp thoại" onClick={() => setPreviewModal(null)}>
                <PiX aria-hidden="true" />
              </button>
            </div>

            {previewModal.loading && <div style={{ padding: 20, textAlign: 'center', color: '#64748b' }}>Đang đọc trạng thái trực tiếp từ nền tảng &amp; kiểm tra rào chắn an toàn…</div>}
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
                  <div><strong>Trạng thái hiện tại:</strong> {previewModal.draft.beforeState.status} ({previewModal.draft.beforeState.source})</div>
                  <div><strong>Ngân sách ngày hiện tại → đề xuất:</strong> {fmtVnd(previewModal.draft.beforeState.dailyBudget)} → {fmtVnd(previewModal.draft.proposedDailyBudget)}</div>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 4 }}>
                    Mã xác thực payloadHash: <code>{previewModal.draft.payloadHash.slice(0, 16)}…</code>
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
                  <div style={{ padding: 10, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
                    Gợi ý chuyển cấp sở hữu ngân sách: <strong>{previewModal.draft.suggestedBudgetOwner.entityLevel}</strong> (<code>{previewModal.draft.suggestedBudgetOwner.entityId}</code>).
                  </div>
                )}

                <div style={{ padding: 10, borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: '0.78rem' }}>
                  <PiCheckCircle aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  Hệ thống đang ở chế độ <strong>{policy.mode === 'read_only' ? 'Chỉ phân tích (Read-only)' : policy.mode}</strong>. Bản xem trước này đã lưu vào sổ nhật ký nhưng <strong>không gửi lệnh ghi trực tiếp</strong> lên Meta/TikTok cho đến khi Chủ sở hữu phê duyệt Gate B &amp; mở chế độ thực thi.
                </div>
              </div>
            )}

            {previewModal.bulk && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.82rem' }}>
                <div>
                  Tổng đã chọn: <strong>{previewModal.bulk.totalSelected}</strong> · Đạt điều kiện: <strong style={{ color: '#166534' }}>{previewModal.bulk.eligible.length}</strong> · Bị chặn: <strong style={{ color: '#991b1b' }}>{previewModal.bulk.rejected.length}</strong>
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
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setPreviewModal(null)}>
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
