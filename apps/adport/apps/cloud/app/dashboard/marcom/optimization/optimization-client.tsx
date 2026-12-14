'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { formatMetricValue } from '@/lib/cloud/ads-metric-catalog';
import { PlatformBadge, StatusBadge } from '@/components/v5/ads-ui-primitives';
import { KpiValue, type KpiEvaluations } from '@/components/v5/kpi-value';
import { AskAiButton } from '@/components/v7/global-copilot';
import { MarkdownView } from '@/components/v7/markdown-view';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import { formatViNumber, formatViVnd, useLocale } from '@/lib/i18n/vi';

type OptTab = 'queue' | 'rules' | 'budget' | 'actions' | 'kpi';

const WORKFLOW_STEPS = [
  '1. Quan sát',
  '2. Phát hiện',
  '3. Chẩn đoán',
  '4. Đề xuất',
  '5. Quyết định',
  '6. Thực thi',
  '7. Đánh giá D1/D3/D7',
  '8. Học hỏi',
];

const REC_STATUS_LABELS: Record<string, string> = {
  open: 'Mới phát hiện',
  new: 'Mới phát hiện',
  investigating: 'Đang điều tra',
  ready_for_review: 'Chờ duyệt',
  confirmed: 'Đã chấp nhận',
  accepted: 'Đã chấp nhận',
  dismissed: 'Đã bỏ qua',
  deferred: 'Hoãn lại',
  executed: 'Đã thực thi',
  blocked: 'Bị chặn',
  evaluated: 'Đã đánh giá',
};

export function OptimizationClient({
  initialData,
  initialKpis,
  initialFrom,
  initialTo,
}: {
  initialData: Record<string, unknown> | null;
  initialKpis: Array<Record<string, unknown>>;
  initialFrom: string;
  initialTo: string;
}) {
  const { updateState } = useGlobalAnalysis();
  const { text: tx } = useLocale();
  const [tab, setTab] = useState<OptTab>('queue');
  const [queueFilter, setQueueFilter] = useState<string>('all');
  const [data, setData] = useState<Record<string, unknown> | null>(initialData);
  const [diagnosis, setDiagnosis] = useState<Record<string, unknown> | null>(null);
  const [briefing, setBriefing] = useState<Record<string, unknown> | null>(null);
  const [budgetData, setBudgetData] = useState<Record<string, unknown> | null>(null);
  const [kpis, setKpis] = useState<Array<Record<string, unknown>>>(initialKpis);

  // Rule Builder + Backtest state (AND/OR multi-condition)
  const [ruleName, setRuleName] = useState('Cảnh báo Giá C3 vượt ngưỡng KPI');
  const [ruleLogic, setRuleLogic] = useState<'AND' | 'OR'>('AND');
  const [ruleMetric, setRuleMetric] = useState<string>('cost_per_c3');
  const [ruleOp, setRuleOp] = useState<'gt' | 'lt'>('gt');
  const [ruleThreshold, setRuleThreshold] = useState(180000);
  const [ruleKpiMult, setRuleKpiMult] = useState<string>('1.3');
  const [ruleMinSpend, setRuleMinSpend] = useState(500000);
  const [ruleObsDays, setRuleObsDays] = useState(7);
  const [ruleAction, setRuleAction] = useState<'alert' | 'recommend_pause' | 'recommend_scale'>('recommend_pause');
  const [backtestRes, setBacktestRes] = useState<Record<string, unknown> | null>(null);
  const [evalRes, setEvalRes] = useState<Record<string, unknown> | null>(null);

  // Budget Planner state
  const [budgetCadence, setBudgetCadence] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [budgetTarget, setBudgetTarget] = useState<number>(200000000);

  // Semi-Auto Action Preview state
  const [actProvider, setActProvider] = useState<'meta' | 'tiktok'>('tiktok');
  const [actLevel, setActLevel] = useState<'campaign' | 'adset' | 'ad'>('campaign');
  const [actEntityId, setActEntityId] = useState('');
  const [actEntityName, setActEntityName] = useState('');
  const [actType, setActType] = useState<'pause' | 'resume' | 'adjust_budget'>('pause');
  const [actBudgetDelta, setActBudgetDelta] = useState<number | null>(null);
  const [actPreviewRes, setActPreviewRes] = useState<Record<string, unknown> | null>(null);
  const [actionEvals, setActionEvals] = useState<Array<Record<string, unknown>>>([]);

  // KPI Target form state
  const [kpiCode, setKpiCode] = useState('cost_per_c3');
  const [kpiLabel, setKpiLabel] = useState('');
  const [kpiVal, setKpiVal] = useState('');
  const [kpiWarningMax, setKpiWarningMax] = useState('');
  const [kpiProduct, setKpiProduct] = useState('all');
  const [kpiMarket, setKpiMarket] = useState('all');
  const [kpiPlatform, setKpiPlatform] = useState('all');
  const [kpiEffectiveFrom, setKpiEffectiveFrom] = useState('');
  const [kpiEffectiveTo, setKpiEffectiveTo] = useState('');
  const kpiUsesBands = ['cost_per_c3', 'cost_per_c2b', 'pl_pct'].includes(kpiCode);

  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [optRes, diagRes, briefRes, srcRes] = await Promise.all([
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'alerts', dateRange: { from: initialFrom, to: initialTo } }),
      }),
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'diagnosis', dateRange: { from: initialFrom, to: initialTo } }),
      }),
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'briefings_list' }),
      }),
      fetch('/api/marcom/v6/sources', { cache: 'no-store' }),
    ]);
    if (optRes.ok) setData((await optRes.json()) as Record<string, unknown>);
    if (diagRes.ok) {
      const d = (await diagRes.json()) as Record<string, unknown>;
      setDiagnosis(d);
      const dr = d.dataReadiness as { label?: string; contactMappingRate?: number } | undefined;
      if (dr) {
        updateState({
          dataReadinessLabel: dr.label ?? null,
          attributionMappingRate: typeof dr.contactMappingRate === 'number' ? dr.contactMappingRate : null,
        });
      }
    }
    if (briefRes.ok) {
      const b = (await briefRes.json()) as { briefings?: Array<Record<string, unknown>> };
      if (b.briefings?.[0]) setBriefing(b.briefings[0]);
    }
    if (srcRes.ok) {
      const s = (await srcRes.json()) as { db?: { kpiTargets?: Array<Record<string, unknown>> } };
      if (s.db?.kpiTargets) setKpis(s.db.kpiTargets);
    }
  }, [initialFrom, initialTo, updateState]);

  const loadBudget = useCallback(async () => {
    const res = await fetch('/api/marcom/v6/optimization', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'budget_plan',
        cadence: budgetCadence,
        totalTargetBudget: budgetTarget,
        dateRange: { from: initialFrom, to: initialTo },
      }),
    });
    if (res.ok) setBudgetData((await res.json()) as Record<string, unknown>);
  }, [budgetCadence, budgetTarget, initialFrom, initialTo]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (tab === 'budget' && !budgetData) void loadBudget();
  }, [tab, budgetData, loadBudget]);

  const generateBriefingNow = async () => {
    setBusy('briefing');
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'briefing', kind: 'on_demand' }),
      });
      const body = (await res.json()) as { briefing?: Record<string, unknown>; error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Không thể tạo bản tin.');
      if (body.briefing) setBriefing(body.briefing);
      setNotice('Đã tạo và lưu bản tin hiệu suất MarCom OS vào PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tạo bản tin thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const runScheduledRulesNow = async () => {
    setBusy('eval_rules');
    setNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'evaluate_rules' }),
      });
      const body = (await res.json()) as Record<string, unknown> & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Đánh giá quy tắc thất bại.');
      setEvalRes(body);
      setNotice(
        `Đã đánh giá ${Number(body.rulesEvaluated ?? 0)} quy tắc: tạo ${Number(body.recommendationsCreated ?? 0)} đề xuất mới, bỏ qua ${Number(body.skippedCooldown ?? 0)} (đang cooldown).`,
      );
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đánh giá quy tắc thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const updateRecommendationStatus = async (rec: Record<string, unknown>, nextStatus: string) => {
    setBusy(`rec:${String(rec.id)}`);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'manage',
          kind: 'recommendation',
          action: 'upsert',
          item: { ...rec, status: nextStatus },
        }),
      });
      if (!res.ok) throw new Error('Không thể cập nhật trạng thái đề xuất.');
      setNotice(`Đã chuyển đề xuất sang trạng thái "${REC_STATUS_LABELS[nextStatus] ?? nextStatus}".`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cập nhật thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const runBacktest = async () => {
    setBusy('backtest');
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'backtest',
          metric: ruleMetric,
          operator: ruleOp,
          threshold: ruleThreshold,
          minSpend: ruleMinSpend,
          observationDays: ruleObsDays,
          lookbackDays: 21,
        }),
      });
      const body = (await res.json()) as Record<string, unknown> & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Backtest thất bại.');
      setBacktestRes(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const saveRule = async () => {
    setBusy('save_rule');
    setNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'manage',
          kind: 'rule',
          action: 'upsert',
          item: {
            name: ruleName.trim() || 'Quy tắc tối ưu mới',
            entity_level: 'campaign',
            scope: { logic: ruleLogic },
            conditions: [
              {
                metric: ruleMetric,
                operator: ruleOp,
                threshold: ruleThreshold,
                ...(ruleKpiMult.trim() ? { kpi_multiplier: Number(ruleKpiMult) } : {}),
              },
            ],
            observation_days: ruleObsDays,
            min_evidence: { min_spend: ruleMinSpend },
            action_type: ruleAction,
            execution_mode: 'recommend',
            enabled: true,
          },
        }),
      });
      if (!res.ok) throw new Error('Không thể lưu quy tắc.');
      setNotice(`Đã lưu quy tắc "${ruleName}" (Chế độ đề xuất).`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu quy tắc thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const saveBudgetPlan = async () => {
    setBusy('save_budget');
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'budget_save',
          item: {
            name: `Kế hoạch ngân sách ${budgetCadence === 'monthly' ? 'Tháng' : budgetCadence === 'weekly' ? 'Tuần' : 'Ngày'} (${initialFrom})`,
            cadence: budgetCadence,
            period_start: initialFrom,
            period_end: initialTo,
            total_target_budget: budgetTarget,
            allocations: (budgetData?.platformAllocations as unknown[]) ?? [],
            notes: 'Gợi ý phân bổ từ MarCom OS V7 — chờ xác nhận thủ công trên nền tảng.',
            status: 'active',
          },
        }),
      });
      if (!res.ok) throw new Error('Không thể lưu kế hoạch ngân sách.');
      setNotice('Đã lưu kế hoạch ngân sách vào PostgreSQL.');
      await loadBudget();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu kế hoạch thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const runActionPreview = async (ownerConfirmed: boolean) => {
    if (!actEntityId.trim()) {
      setError('Vui lòng chọn một chiến dịch từ danh sách Việc cần xử lý để xem trước hành động.');
      return;
    }
    if (actType === 'adjust_budget' && (!actBudgetDelta || Math.abs(actBudgetDelta) > 20)) {
      setError('Nhập mức điều chỉnh ngân sách từ −20% đến +20%, khác 0%.');
      return;
    }
    setBusy(ownerConfirmed ? 'act_confirm' : 'act_preview');
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'action_preview',
          provider: actProvider,
          entityLevel: actLevel,
          entityId: actEntityId.trim(),
          actionType: actType,
          budgetDeltaPct: actType === 'adjust_budget' ? actBudgetDelta : null,
          ownerConfirmed,
        }),
      });
      const body = (await res.json()) as Record<string, unknown> & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Xem trước hành động thất bại.');
      setActPreviewRes(body);
      setNotice(String(body.note ?? 'Đã ghi nhật ký xem trước hành động.'));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xem trước hành động thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const evaluateActionsNow = async () => {
    setBusy('eval_actions');
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'evaluate_actions' }),
      });
      const body = (await res.json()) as { evaluatedCount?: number; actions?: Array<Record<string, unknown>>; error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Không thể đánh giá sau hành động.');
      setActionEvals(body.actions ?? []);
      setNotice(`Đã cập nhật đánh giá D1/D3/D7 cho ${Number(body.evaluatedCount ?? 0)} hành động.`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đánh giá thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const disableAllAutomation = async () => {
    setBusy('kill_switch');
    try {
      await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'manage', kind: 'rule', action: 'disable_all', item: {} }),
      });
      setNotice('Đã kích hoạt Công tắc khẩn cấp (Kill Switch): Tắt toàn bộ quy tắc tự động.');
      await reload();
    } finally {
      setBusy(null);
    }
  };

  const saveKpi = async () => {
    setBusy('save_kpi');
    setNotice(null);
    setError(null);
    try {
      if (!kpiVal.trim() || (kpiUsesBands && (!kpiWarningMax.trim() || Number(kpiWarningMax) < Number(kpiVal)))) {
        throw new Error('Nhập ngưỡng hợp lệ. Cận trên phải lớn hơn hoặc bằng cận dưới.');
      }
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'manage',
          kind: 'kpi',
          action: 'upsert',
          item: {
            kpi_code: kpiCode,
            label: kpiLabel.trim() || kpiCode,
            target_value: Number(kpiVal),
            ...(kpiUsesBands ? { warning_max: Number(kpiWarningMax) } : {}),
            comparison_op: kpiCode.includes('cost') || kpiCode === 'pl_pct' ? 'lte' : 'gte',
            unit: kpiCode.includes('cost') ? 'VND' : kpiCode.includes('roas') ? 'x' : '%',
            product_code: kpiProduct,
            market_code: kpiMarket,
            platform: kpiPlatform,
            effective_from: kpiEffectiveFrom || undefined,
            effective_to: kpiEffectiveTo || undefined,
          },
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error || 'Không thể lưu mục tiêu KPI.');
      }
      setNotice(`Đã lưu mục tiêu KPI "${kpiLabel}".`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu KPI thất bại.');
    } finally {
      setBusy(null);
    }
  };

  const decisionQueue = (diagnosis?.decisionQueue as Array<Record<string, unknown>>) ?? [];
  const kpiRows = (diagnosis?.kpiRows as Array<{
    name: string; entityId: string; provider: string; currency: string; kpi: KpiEvaluations;
    pl_pct?: number | null; cost_per_c2b?: number | null; cost_per_c3?: number | null;
  }> | undefined) ?? [];
  const dataReadiness = (diagnosis?.dataReadiness as { level?: string; label?: string; contactMappingRate?: number; paymentAllocationRate?: number; reasons?: string[] }) ?? null;
  const recommendations = (data?.recommendations ?? []) as Array<Record<string, unknown>>;
  const rules = (data?.rules ?? []) as Array<Record<string, unknown>>;
  const actions = (actionEvals.length > 0 ? actionEvals : (data?.actions ?? [])) as Array<Record<string, unknown>>;

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Trung tâm tối ưu &amp; Ra quyết định Quảng cáo
          </h1>
          <div style={{ margin: '4px 0 0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: '0.76rem', color: '#475569' }}>
            {dataReadiness?.label && (
              <span className={`v7-readiness-badge is-${dataReadiness.level ?? 'partial'}`}>
                Độ sẵn sàng: {dataReadiness.label}
              </span>
            )}
            <span>· Dữ liệu thật (Ads &amp; Sheets)</span>
            <span>· Attribution C3: <strong>{((dataReadiness?.contactMappingRate ?? 0) * 100).toFixed(1)}%</strong></span>
            <span>· Quyền ghi Ads: <strong>Chỉ đọc</strong></span>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          title="Tắt toàn bộ quy tắc tự động (Kill Switch)"
          style={{ borderColor: '#fca5a5', color: '#b91c1c', fontWeight: 700 }}
          disabled={busy !== null}
          onClick={() => void disableAllAutomation()}
        >
          Tắt toàn bộ tự động
        </button>
      </div>

      {/* Tabs (V8.3 Section 19: 4 canonical Optimization subpages + contextual KPI Policy link to Settings) */}
      <div className="v5-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'queue'} className={`v5-tab ${tab === 'queue' ? 'is-active' : ''}`} onClick={() => setTab('queue')}>
          Việc cần xử lý ({decisionQueue.length + recommendations.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'budget'} className={`v5-tab ${tab === 'budget' ? 'is-active' : ''}`} onClick={() => setTab('budget')}>
          Kế hoạch tối ưu
        </button>
        <button type="button" role="tab" aria-selected={tab === 'rules'} className={`v5-tab ${tab === 'rules' ? 'is-active' : ''}`} onClick={() => setTab('rules')}>
          Quy tắc tự động ({rules.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'actions'} className={`v5-tab ${tab === 'actions' ? 'is-active' : ''}`} onClick={() => setTab('actions')}>
          Lịch sử hành động ({actions.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'kpi'} className={`v5-tab ${tab === 'kpi' ? 'is-active' : ''}`} onClick={() => setTab('kpi')}>
          Chính sách KPI ({kpis.length})
        </button>
      </div>

      {notice && (
        <div style={{ padding: '10px 14px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, color: '#065f46', fontSize: '0.84rem' }}>
          {notice}
        </div>
      )}
      {error && (
        <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      {/* TAB 1: DECISION QUEUE & PROACTIVE DAILY BRIEFING */}
      {tab === 'queue' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Proactive Daily Marketing Briefing */}
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Bản tin Marketing chủ động hàng ngày</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                  Tổng hợp từ cảnh báo tất định và dữ liệu tổng hợp thực tế — không gọi LLM lãng phí trên mỗi vòng lịch.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => void generateBriefingNow()}>
                  {busy === 'briefing' ? 'Đang tổng hợp...' : 'Tạo bản tin ngay'}
                </button>
                <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void runScheduledRulesNow()}>
                  {busy === 'eval_rules' ? 'Đang chạy quy tắc...' : 'Chạy quy tắc tự động ngay'}
                </button>
              </div>
            </div>
            {briefing ? (
              <div style={{ padding: 12, background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.72rem', color: '#64748b', marginBottom: 6 }}>
                  Bản tin gần nhất ({briefing.created_at ? String(briefing.created_at).slice(0, 16).replace('T', ' ') : 'hôm nay'}) · Chế độ: <strong>Tất định</strong> · Bấm &ldquo;Tạo bản tin ngay&rdquo; để đồng bộ với hàng đợi hiện tại ({decisionQueue.length} mục)
                </div>
                <MarkdownView content={String(briefing.summary_md ?? '')} compact />
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                Chưa có bản tin hôm nay. Bấm &ldquo;Tạo bản tin ngay&rdquo; để tổng hợp nhanh các thay đổi quan trọng và đề xuất ưu tiên.
              </div>
            )}
            {evalRes && (
              <div style={{ padding: '8px 10px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, fontSize: '0.76rem', color: '#166534' }}>
                Lần chạy quy tắc gần nhất: Đánh giá <strong>{Number(evalRes.rulesEvaluated ?? 0)}</strong> quy tắc · Tạo mới <strong>{Number(evalRes.recommendationsCreated ?? 0)}</strong> đề xuất · Bỏ qua cooldown <strong>{Number(evalRes.skippedCooldown ?? 0)}</strong>.
              </div>
            )}
          </section>

          {/* Multi-Layer Actionable Decision Queue */}
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: '1rem' }}>Hàng đợi quyết định đa lớp ({decisionQueue.length})</h2>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {([
                  ['all', 'Tất cả'],
                  ['potential_waste', 'Lãng phí tiềm năng'],
                  ['high_performing', 'Ứng viên nhân rộng'],
                  ['contact_quality', 'Chất lượng Contact'],
                  ['creative_fatigue', 'Vấn đề Creative'],
                  ['conversion_deterioration', 'Suy giảm chuyển đổi'],
                ] as const).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`btn btn-sm ${queueFilter === k ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setQueueFilter(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            {decisionQueue.filter((it) => queueFilter === 'all' || String(it.queueType ?? '') === queueFilter).length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
                Không có mục quyết định nào trong nhóm đã chọn.
              </div>
            ) : (
              decisionQueue
                .filter((it) => queueFilter === 'all' || String(it.queueType ?? '') === queueFilter)
                .slice(0, 15)
                .map((item) => {
                  const metrics = (item.observedMetrics as Record<string, number | null>) ?? {};
                  const evaluations = (item.applicableKpi as KpiEvaluations) ?? {};
                  const ent = ((item.affectedEntities as Array<{ entityId?: string; name?: string }>) ?? [])[0];
                  return (
                    <div
                      key={String(item.dedupKey)}
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        border: `1px solid ${item.severity === 'critical' ? '#fca5a5' : item.severity === 'opportunity' ? '#86efac' : '#e2e8f0'}`,
                        background: '#fcfcfd',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <PlatformBadge platform={String(item.platform ?? '')} />
                          <strong style={{ fontSize: '0.88rem' }}>{String(item.title)}</strong>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <AskAiButton
                            size="xs"
                            label="Hỏi AI"
                            prompt={`Phân tích chi tiết và đề xuất hành động cho chiến dịch "${ent?.name ?? ''}" (ID: ${ent?.entityId ?? ''}, nền tảng ${String(item.platform ?? '')}): ${String(item.title)}.`}
                          />
                          {ent?.entityId && (item.proposedActionType === 'pause' || item.proposedActionType === 'adjust_budget') && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setActProvider(item.platform === 'meta' ? 'meta' : 'tiktok');
                                setActLevel('campaign');
                                setActEntityId(ent.entityId ?? '');
                                setActEntityName(ent.name ?? ent.entityId ?? '');
                                setActType(item.proposedActionType === 'adjust_budget' ? 'adjust_budget' : 'pause');
                                setActBudgetDelta(null);
                                setActPreviewRes(null);
                                setTab('actions');
                              }}
                            >
                              Xem trước hành động
                            </button>
                          )}
                          {typeof item.deepLink === 'string' && ent?.entityId && (
                            <Link
                              href={item.deepLink}
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                const period = item.analysisPeriod as { from?: string; to?: string } | undefined;
                                updateState({
                                  platforms: [item.platform === 'meta' ? 'meta' : 'tiktok'],
                                  entityLevel: 'campaign',
                                  ...(period?.from && period.to ? { dateRange: { from: period.from, to: period.to } } : {}),
                                });
                              }}
                            >
                              Mở chiến dịch →
                            </Link>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: '0.76rem', color: '#334155' }}>
                        <span>Chi tiêu <strong>{formatViVnd(metrics.spend)}</strong></span>
                        <span>C1 (Reach) <strong>{formatViNumber(metrics.reach)}</strong></span>
                        <span>C2 (Click) <strong>{formatViNumber(metrics.clicks)}</strong></span>
                        <span>C3 <strong>{formatViNumber(metrics.c3)}</strong></span>
                        <span>Giá C3 <KpiValue evaluation={evaluations.cost_per_c3}>{formatViVnd(metrics.cost_per_c3)}</KpiValue></span>
                        <span>Giá C2B <KpiValue evaluation={evaluations.cost_per_c2b}>{formatViVnd(metrics.cost_per_c2b)}</KpiValue></span>
                        <span>PL <KpiValue evaluation={evaluations.pl_pct}>{formatMetricValue('pl_pct', metrics.pl_pct, 'VND', 'vi')}</KpiValue></span>
                        <span>Thực thu: <strong>{formatViVnd(metrics.collected_revenue)}</strong></span>
                        <span>{tx('ROAS thực thu', 'Business ROAS')} <strong>{metrics.business_roas != null ? `${metrics.business_roas.toFixed(2)}x` : '—'}</strong></span>
                        <span style={{ color: '#92400e' }}>Độ tin cậy: <strong>{String(item.dataConfidence ?? '')}</strong></span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#0f172a' }}>
                        <strong>Bước tiếp theo:</strong> {String(item.recommendedAction ?? '')}
                      </div>
                      <details style={{ fontSize: '0.74rem', color: '#64748b' }}>
                        <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#475569' }}>Xem phân tích &amp; rủi ro</summary>
                        <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div><strong>Tín hiệu:</strong> {String(item.performanceSignal ?? '')}</div>
                          <div><strong>Giả thuyết lợi ích:</strong> {String(item.expectedBenefitHypothesis ?? '')}</div>
                          <div><strong>Rủi ro:</strong> {((item.risks as string[]) ?? []).join(' ')}</div>
                        </div>
                      </details>
                    </div>
                  );
                })
            )}
            {kpiRows.length > 0 && (
              <details>
                <summary>Chỉ số KPI của chiến dịch</summary>
                <div className="v5-table-wrap">
                  <table className="v5-table">
                    <thead><tr><th>Chiến dịch</th><th>PL</th><th>Giá C2B</th><th>Giá C3</th></tr></thead>
                    <tbody>{kpiRows.map((row) => (
                      <tr key={`${row.provider}:${row.entityId}`}>
                        <td><PlatformBadge platform={row.provider} /> {row.name}</td>
                        {(['pl_pct', 'cost_per_c2b', 'cost_per_c3'] as const).map((metric) => (
                          <td className="is-num" key={metric}>
                            <KpiValue evaluation={row.kpi?.[metric]}>{formatMetricValue(metric, row[metric], row.currency || 'VND', 'vi')}</KpiValue>
                          </td>
                        ))}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </details>
            )}
          </section>

          {/* Persisted Rule/AI Recommendations with full V7 status lifecycle */}
          {recommendations.length > 0 && (
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: '0.96rem' }}>Đề xuất đã lưu từ Quy tắc &amp; AI Agent ({recommendations.length})</h2>
              {recommendations.slice(0, 15).map((rec) => (
                <div
                  key={String(rec.id)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    background: '#f8fafc',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 3 }}>
                      <StatusBadge status={rec.status === 'confirmed' || rec.status === 'accepted' ? 'ACTIVE' : rec.status === 'dismissed' ? 'PAUSED' : 'ERROR'} />
                      <code style={{ fontSize: '0.72rem' }}>{String(rec.source)}</code>
                      <span style={{ fontSize: '0.74rem', fontWeight: 600 }}>{REC_STATUS_LABELS[String(rec.status)] ?? String(rec.status)}</span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{String(rec.title)}</div>
                    <div style={{ fontSize: '0.76rem', color: '#475569' }}>{String(rec.summary ?? '')}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => void updateRecommendationStatus(rec, 'investigating')}>Điều tra</button>
                    <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void updateRecommendationStatus(rec, 'confirmed')}>Chấp nhận</button>
                    <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => void updateRecommendationStatus(rec, 'deferred')}>Hoãn</button>
                    <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => void updateRecommendationStatus(rec, 'dismissed')}>Bỏ qua</button>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      {/* TAB 2: INTELLIGENT RULES & BACKTESTING */}
      {tab === 'rules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: '1rem' }}>Quy tắc tự động và kiểm thử trên dữ liệu lịch sử</h2>
              <AskAiButton
                label="Soạn quy tắc bằng Tiếng Việt qua Copilot"
                prompt="Hãy giúp tôi soạn 1 quy tắc tự động bằng tiếng Việt: cảnh báo và đề xuất tạm dừng chiến dịch khi Giá C3 vượt 1.3 lần KPI và chi tiêu tối thiểu 500.000 VND trong 7 ngày."
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Tên quy tắc
                <input value={ruleName} onChange={(e) => setRuleName(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Logic điều kiện
                <select value={ruleLogic} onChange={(e) => setRuleLogic(e.target.value as 'AND' | 'OR')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                  <option value="AND">Thỏa TẤT CẢ (AND)</option>
                  <option value="OR">Thỏa BẤT KỲ (OR)</option>
                </select>
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Chỉ số đánh giá
                <select value={ruleMetric} onChange={(e) => setRuleMetric(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                  <option value="cost_per_c3">Giá C3 (VND · Kinh doanh)</option>
                  <option value="l2_per_c3">Tỷ lệ L2/C3 (Kinh doanh)</option>
                  <option value="pl_pct">PL % (Chi phí / Thực thu)</option>
                  <option value="business_roas">{tx("ROAS thực thu (lần)", "Business ROAS (x)")}</option>
                  <option value="cpa">CPA nền tảng (VND)</option>
                  <option value="cpc">CPC (VND)</option>
                  <option value="ctr">CTR (tỷ lệ)</option>
                  <option value="spend">Chi tiêu trong cửa sổ (VND)</option>
                </select>
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Điều kiện
                <select value={ruleOp} onChange={(e) => setRuleOp(e.target.value as 'gt' | 'lt')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                  <option value="gt">Lớn hơn (&gt;)</option>
                  <option value="lt">Nhỏ hơn (&lt;)</option>
                </select>
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Ngưỡng cố định
                <input type="number" value={ruleThreshold} onChange={(e) => setRuleThreshold(Number(e.target.value))} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Hệ số theo KPI (tùy chọn)
                <input type="text" placeholder="VD: 1.3 (130% KPI)" value={ruleKpiMult} onChange={(e) => setRuleKpiMult(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Chi tiêu tối thiểu (VND)
                <input type="number" value={ruleMinSpend} onChange={(e) => setRuleMinSpend(Number(e.target.value))} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Cửa sổ quan sát (ngày)
                <input type="number" value={ruleObsDays} onChange={(e) => setRuleObsDays(Number(e.target.value))} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Hành động đề xuất
                <select value={ruleAction} onChange={(e) => setRuleAction(e.target.value as 'alert' | 'recommend_pause' | 'recommend_scale')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                  <option value="alert">Chỉ cảnh báo</option>
                  <option value="recommend_pause">Đề xuất tạm dừng</option>
                  <option value="recommend_scale">Đề xuất tăng ngân sách</option>
                </select>
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => void runBacktest()}>
                {busy === 'backtest' ? 'Đang backtest 21 ngày...' : 'Chạy Backtest lịch sử (21 ngày)'}
              </button>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void saveRule()}>
                {busy === 'save_rule' ? 'Đang lưu...' : 'Lưu quy tắc (Chế độ Đề xuất)'}
              </button>
            </div>

            {backtestRes && (
              <div style={{ padding: 12, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8 }}>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.84rem', marginBottom: 8 }}>
                  <span>Chiến dịch kiểm tra: <strong>{Number(backtestRes.entitiesEvaluated ?? 0)}</strong></span>
                  <span>Kích hoạt: <strong>{Number(backtestRes.triggeredCount ?? 0)}</strong></span>
                  <span>Chuyển đổi sau đó: <strong>{Number(backtestRes.laterConvertedCount ?? 0)}</strong></span>
                  <span>Tỷ lệ báo động giả tiềm năng: <strong>{formatMetricValue('ctr', backtestRes.potentialFalsePositiveRate as number | null, 'VND')}</strong></span>
                </div>
                <p style={{ margin: 0, fontSize: '0.74rem', color: '#64748b' }}>{String(backtestRes.disclaimer)}</p>
              </div>
            )}
          </section>

          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
            <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Danh sách quy tắc đã lưu ({rules.length})</h2>
            <table className="v5-table">
              <thead><tr><th>Tên quy tắc</th><th>Cấp độ</th><th>Cửa sổ</th><th>Hành động</th><th>Chế độ</th><th>Trạng thái</th></tr></thead>
              <tbody>
                {rules.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', padding: 18, color: '#64748b' }}>Chưa có quy tắc nào.</td></tr> : rules.map((r) => (
                  <tr key={String(r.id)}>
                    <td><strong>{String(r.name)}</strong></td>
                    <td>{String(r.entity_level)}</td>
                    <td>{String(r.observation_days)} ngày</td>
                    <td><code>{String(r.action_type)}</code></td>
                    <td><code>{String(r.execution_mode)}</code></td>
                    <td><StatusBadge status={r.enabled ? 'ACTIVE' : 'PAUSED'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* TAB 3: BUDGET OPTIMIZATION PLANNER */}
      {tab === 'budget' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Lập kế hoạch &amp; Đề xuất phân bổ ngân sách</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                  {String(budgetData?.caveat ?? 'Kịch bản phân bổ mang tính gợi ý; không giả định ROAS giữ nguyên tuyến tính khi tăng ngân sách.')}
                </p>
              </div>
              <AskAiButton
                label="Nhờ Copilot tối ưu ngân sách"
                prompt={`Đề xuất kịch bản phân bổ ngân sách ${budgetTarget.toLocaleString('vi-VN')} VND (${budgetCadence}) giữa Meta Ads và TikTok Ads dựa trên dữ liệu thực tế hiện tại.`}
              />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select value={budgetCadence} onChange={(e) => setBudgetCadence(e.target.value as 'daily' | 'weekly' | 'monthly')} style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                <option value="daily">Mục tiêu theo Ngày</option>
                <option value="weekly">Mục tiêu theo Tuần</option>
                <option value="monthly">Mục tiêu theo Tháng</option>
              </select>
              <input type="number" value={budgetTarget} onChange={(e) => setBudgetTarget(Number(e.target.value))} style={{ width: 170, padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void loadBudget()}>Tính kịch bản phân bổ</button>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void saveBudgetPlan()}>Lưu kế hoạch ngân sách</button>
            </div>
            {budgetData && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                <div className="v5-kpi"><div className="v5-kpi-label">Chi tiêu thực tế kỳ phân tích</div><div className="v5-kpi-value">{formatViVnd(budgetData.totalActualSpend as number)}</div></div>
                <div className="v5-kpi"><div className="v5-kpi-label">Ngân sách kế hoạch</div><div className="v5-kpi-value">{formatViVnd(budgetData.planningBudget as number)}</div></div>
                <div className="v5-kpi"><div className="v5-kpi-label">Quỹ thử nghiệm gợi ý (15%)</div><div className="v5-kpi-value">{formatViVnd(budgetData.testingReserveBudget as number)}</div></div>
              </div>
            )}
            <table className="v5-table">
              <thead><tr><th>Nền tảng</th><th className="is-num">Chi tiêu thực tế</th><th className="is-num">C1 (Reach)</th><th className="is-num">C2 (Click)</th><th className="is-num">Tỷ trọng</th><th className="is-num">Ngân sách gợi ý</th><th className="is-num">C3</th><th className="is-num">Thực thu</th><th className="is-num">ROAS quan sát</th></tr></thead>
              <tbody>
                {((budgetData?.platformAllocations as Array<Record<string, unknown>>) ?? []).map((p) => (
                  <tr key={String(p.platform)}>
                    <td><PlatformBadge platform={String(p.platform)} /></td>
                    <td className="is-num">{formatViVnd(p.actualSpend as number)}</td>
                    <td className="is-num">{formatViNumber(p.reach as number | null)}</td>
                    <td className="is-num">{formatViNumber(p.clicks as number | null)}</td>
                    <td className="is-num">{p.actualShare != null ? `${(Number(p.actualShare) * 100).toFixed(1)}%` : '—'}</td>
                    <td className="is-num"><strong>{formatViVnd(p.suggestedBudget as number)}</strong></td>
                    <td className="is-num">{Number(p.c3 ?? 0).toLocaleString('vi-VN')}</td>
                    <td className="is-num">{formatViVnd(p.collectedRevenue as number)}</td>
                    <td className="is-num">{p.observedBusinessRoas != null ? `${Number(p.observedBusinessRoas).toFixed(2)}x` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 14 }}>
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: '0.94rem', color: '#047857' }}>{tx("Ứng viên tăng ngân sách", "Ứng viên tăng ngân sách (Scaling)")}</h3>
              <table className="v5-table">
                <thead><tr><th>Chiến dịch</th><th className="is-num">Chi tiêu</th><th className="is-num">C1 (Reach)</th><th className="is-num">C2 (Click)</th><th className="is-num">C3</th><th className="is-num">ROAS</th><th className="is-num">Gợi ý</th></tr></thead>
                <tbody>
                  {((budgetData?.scalingCandidates as Array<Record<string, unknown>>) ?? []).length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: 14 }}>Chưa có chiến dịch đủ điều kiện tăng ngân sách.</td></tr>
                  ) : ((budgetData?.scalingCandidates as Array<Record<string, unknown>>) ?? []).map((c) => (
                    <tr key={String(c.entityId)}>
                      <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}><strong>{String(c.name)}</strong></td>
                      <td className="is-num">{formatViVnd(c.currentWindowSpend as number)}</td>
                      <td className="is-num">{formatViNumber(c.reach as number | null)}</td>
                      <td className="is-num">{formatViNumber(c.clicks as number | null)}</td>
                      <td className="is-num">{Number(c.c3 ?? 0)}</td>
                      <td className="is-num">{c.business_roas != null ? `${Number(c.business_roas).toFixed(2)}x` : '—'}</td>
                      <td className="is-num" style={{ color: '#047857', fontWeight: 700 }}>+{String(c.suggestedDeltaPct)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: '0.94rem', color: '#b91c1c' }}>{tx("Ứng viên cắt giảm hoặc rà soát", "Ứng viên cắt giảm / kiểm tra (Reduction)")}</h3>
              <table className="v5-table">
                <thead><tr><th>Chiến dịch</th><th className="is-num">Chi tiêu</th><th className="is-num">C1 (Reach)</th><th className="is-num">C2 (Click)</th><th className="is-num">C3</th><th className="is-num">Gợi ý</th></tr></thead>
                <tbody>
                  {((budgetData?.reductionCandidates as Array<Record<string, unknown>>) ?? []).length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 14 }}>Không có ứng viên cắt giảm nổi bật.</td></tr>
                  ) : ((budgetData?.reductionCandidates as Array<Record<string, unknown>>) ?? []).map((c) => (
                    <tr key={String(c.entityId)}>
                      <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}><strong>{String(c.name)}</strong></td>
                      <td className="is-num">{formatViVnd(c.currentWindowSpend as number)}</td>
                      <td className="is-num">{formatViNumber(c.reach as number | null)}</td>
                      <td className="is-num">{formatViNumber(c.clicks as number | null)}</td>
                      <td className="is-num">{Number(c.c3 ?? 0)}</td>
                      <td className="is-num" style={{ color: '#b91c1c', fontWeight: 700 }}>{String(c.suggestedDeltaPct)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      )}

      {/* TAB 4: SEMI-AUTO ACTION PREVIEW & POST-ACTION EVALUATION (D1/D3/D7) */}
      {tab === 'actions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={{ background: '#fff', border: '1px solid #d6dbe3', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Xem trước hành động bán tự động &amp; Rào chắn an toàn</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  Chọn trực tiếp thực thể từ hàng đợi quyết định (không cần nhập mã Entity ID thủ công). Ngân sách tối đa ±20% ở cấp chiến dịch/nhóm QC; chế độ chỉ đọc mặc định.
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTab('queue')}>
                ← Chọn từ Việc cần xử lý
              </button>
            </div>
            {(() => {
              const selectableEntities = decisionQueue
                .map((q: Record<string, unknown>) => {
                  const ent = q.entity as { entityId?: string; name?: string } | undefined;
                  if (!ent?.entityId) return null;
                  return {
                    entityId: ent.entityId,
                    name: ent.name || String(q.title || ent.entityId),
                    platform: q.platform === 'meta' ? ('meta' as const) : ('tiktok' as const),
                    title: String(q.title ?? ''),
                  };
                })
                .filter((x): x is { entityId: string; name: string; platform: 'meta' | 'tiktok'; title: string } => Boolean(x));

              return (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <select
                      aria-label="Chọn đối tượng quảng cáo từ hàng đợi quyết định"
                      value={actEntityId}
                      onChange={(e) => {
                        const chosen = selectableEntities.find((x) => x.entityId === e.target.value);
                        setActEntityId(e.target.value);
                        if (chosen) {
                          setActProvider(chosen.platform);
                          setActEntityName(chosen.name);
                          setActLevel('campaign');
                        }
                      }}
                      style={{ minWidth: 280, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
                    >
                      <option value="">
                        {selectableEntities.length > 0
                          ? '-- Chọn chiến dịch từ Việc cần xử lý --'
                          : '-- Chưa có chiến dịch nào trong hàng đợi --'}
                      </option>
                      {actEntityId && !selectableEntities.some((x) => x.entityId === actEntityId) ? (
                        <option value={actEntityId}>
                          [{actProvider === 'meta' ? 'Meta' : 'TikTok'}] {actEntityName || actEntityId}
                        </option>
                      ) : null}
                      {selectableEntities.map((ent) => (
                        <option key={`${ent.platform}-${ent.entityId}`} value={ent.entityId}>
                          [{ent.platform === 'meta' ? 'Meta' : 'TikTok'}] {ent.name}
                        </option>
                      ))}
                    </select>
                    <select value={actLevel} onChange={(e) => setActLevel(e.target.value as 'campaign' | 'adset' | 'ad')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
                      <option value="campaign">Chiến dịch</option>
                      <option value="adset">Nhóm quảng cáo</option>
                      <option value="ad">Quảng cáo (không chỉnh ngân sách)</option>
                    </select>
                    <select value={actType} onChange={(e) => setActType(e.target.value as 'pause' | 'resume' | 'adjust_budget')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
                      <option value="pause">Tạm dừng</option>
                      <option value="resume">Bật lại</option>
                      <option value="adjust_budget">Điều chỉnh ngân sách (±20%)</option>
                    </select>
                    {actType === 'adjust_budget' && (
                      <input type="number" aria-label="Mức điều chỉnh ngân sách (%)" min={-20} max={20} placeholder="± %" value={actBudgetDelta ?? ''} onChange={(e) => setActBudgetDelta(e.target.value === '' ? null : e.target.valueAsNumber)} style={{ width: 90, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }} />
                    )}
                    <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null || !actEntityId} onClick={() => void runActionPreview(false)}>Xem trước</button>
                    <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null || !actEntityId} onClick={() => void runActionPreview(true)}>Xác nhận xem trước</button>
                  </div>
                  {actEntityId ? (
                    <div style={{ fontSize: '0.78rem', color: '#475569' }}>
                      Thực thể gắn tự động: <strong>{actEntityName || actEntityId}</strong> · Nền tảng:{' '}
                      <strong>{actProvider === 'meta' ? 'Meta Ads' : 'TikTok Ads'}</strong> · Mã nền tảng: <code>{actEntityId}</code>
                    </div>
                  ) : null}
                </>
              );
            })()}
            {actPreviewRes && (
              <div style={{ padding: 10, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: '0.78rem' }}>
                <div>Trạng thái: <strong>{String(actPreviewRes.status)}</strong> · Khóa Idempotency: <code>{String(actPreviewRes.idempotencyKey)}</code></div>
                <div style={{ marginTop: 4, color: '#334155' }}>{String(actPreviewRes.note ?? '')}</div>
              </div>
            )}
          </section>

          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Lịch sử hành động &amp; Đánh giá sau thực thi (D1 / D3 / D7)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                  Đối chiếu trạng thái trước/sau theo cửa sổ quan sát D1, D3, D7 (tính đến độ trễ chuyển đổi; không suy diễn nhân quả tuyệt đối).
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => void evaluateActionsNow()}>
                {busy === 'eval_actions' ? 'Đang đánh giá...' : 'Cập nhật đánh giá D1/D3/D7'}
              </button>
            </div>
            <div className="v5-table-wrap">
              <table className="v5-table">
                <thead><tr><th>Thời điểm</th><th>Nền tảng</th><th>Entity ID</th><th>Hành động</th><th>Trạng thái</th><th>Quan sát D1 / D3 / D7</th><th>Ghi chú</th></tr></thead>
                <tbody>
                  {actions.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 16, color: '#64748b' }}>Chưa có hành động tối ưu nào được ghi nhận.</td></tr>
                  ) : actions.map((a) => {
                    const d1 = a.evaluation_d1 as { mature?: boolean; spend?: number } | null;
                    const d3 = a.evaluation_d3 as { mature?: boolean; spend?: number } | null;
                    const d7 = a.evaluation_d7 as { mature?: boolean; spend?: number } | null;
                    return (
                      <tr key={String(a.id)}>
                        <td>{String(a.created_at).slice(0, 19).replace('T', ' ')}</td>
                        <td><PlatformBadge platform={String(a.provider)} /></td>
                        <td><code>{String(a.entity_id)}</code></td>
                        <td><code>{String(a.action_type)}</code></td>
                        <td><StatusBadge status={String(a.status)} /></td>
                        <td style={{ fontSize: '0.74rem' }}>
                          D1: {d1?.mature ? formatViVnd(d1.spend) : 'Chưa đủ ngày'} · D3: {d3?.mature ? formatViVnd(d3.spend) : '—'} · D7: {d7?.mature ? formatViVnd(d7.spend) : '—'}
                        </td>
                        <td style={{ maxWidth: 260, fontSize: '0.76rem' }}>{String(a.note ?? '—')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: KPI TARGETS */}
      {tab === 'kpi' && (
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Quản lý mục tiêu KPI</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <select value={kpiCode} onChange={(e) => setKpiCode(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
              <option value="cost_per_c3">Giá C3 (VND)</option>
              <option value="cost_per_c2b">Giá C2B (VND)</option>
              <option value="l2_per_c3">Tỷ lệ L2/C3 (%)</option>
              <option value="l4_per_c3">Tỷ lệ L4/C3 (%)</option>
              <option value="l8_per_c3">Tỷ lệ L8/C3 (%)</option>
              <option value="business_roas">{tx("ROAS thực thu (lần)", "Business ROAS (x)")}</option>
              <option value="pl_pct">PL % (Chi phí / Thực thu)</option>
            </select>
            <input value={kpiLabel} onChange={(e) => setKpiLabel(e.target.value)} placeholder="Tên mục tiêu KPI" style={{ minWidth: 220, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }} />
            <input type="number" min="0" step="any" aria-label={kpiUsesBands ? 'Cận dưới vùng theo dõi' : 'Giá trị mục tiêu'} placeholder={kpiUsesBands ? 'Cận dưới' : 'Giá trị mục tiêu'} value={kpiVal} onChange={(e) => setKpiVal(e.target.value)} style={{ width: 130, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }} />
            {kpiUsesBands && <input type="number" min="0" step="any" aria-label="Cận trên vùng theo dõi" placeholder="Cận trên" value={kpiWarningMax} onChange={(e) => setKpiWarningMax(e.target.value)} style={{ width: 130 }} />}
            <select value={kpiProduct} onChange={(e) => setKpiProduct(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
              <option value="all">Tất cả sản phẩm</option>
              <option value="kaiwa">Kaiwa</option>
              <option value="jlpt">JLPT</option>
            </select>
            <select aria-label="Nền tảng" value={kpiPlatform} onChange={(e) => setKpiPlatform(e.target.value)}>
              <option value="all">Tất cả nền tảng</option>
              <option value="meta">Meta Ads</option>
              <option value="tiktok">TikTok Ads</option>
            </select>
            <label>Hiệu lực từ <input type="date" value={kpiEffectiveFrom} onChange={(e) => setKpiEffectiveFrom(e.target.value)} /></label>
            <label>Đến ngày <input type="date" min={kpiEffectiveFrom || undefined} value={kpiEffectiveTo} onChange={(e) => setKpiEffectiveTo(e.target.value)} /></label>
            <select value={kpiMarket} onChange={(e) => setKpiMarket(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
              <option value="all">Tất cả thị trường</option>
              <option value="jp">Nhật Bản (JP)</option>
              <option value="vn">Việt Nam (VN)</option>
            </select>
            <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void saveKpi()}>
              Lưu mục tiêu KPI
            </button>
          </div>
          <table className="v5-table">
            <thead><tr><th>Tên mục tiêu</th><th>Mã KPI</th><th>Phạm vi</th><th className="is-num">Giá trị mục tiêu</th><th>Hiệu lực từ</th></tr></thead>
            <tbody>
              {kpis.length === 0 ? <tr><td colSpan={5} style={{ textAlign: 'center', padding: 16, color: '#64748b' }}>Chưa thiết lập mục tiêu KPI nào.</td></tr> : kpis.map((k) => (
                <tr key={String(k.id)}>
                  <td><strong>{String(k.label)}</strong></td>
                  <td><code>{String(k.kpi_code)}</code></td>
                  <td>{[k.platform, k.product_code, k.market_code].filter((v) => v && v !== 'all').join(' · ') || 'Toàn bộ'}</td>
                  <td className="is-num"><strong>{Number(k.target_value).toLocaleString('vi-VN')}{k.warning_max != null && `–${Number(k.warning_max).toLocaleString('vi-VN')}`} {String(k.unit)}</strong></td>
                  <td>{[k.effective_from, k.effective_to].filter(Boolean).map((value) => String(value).split('-').reverse().join('/')).join(' – ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
