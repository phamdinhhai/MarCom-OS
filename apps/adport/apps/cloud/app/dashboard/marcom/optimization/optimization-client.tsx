'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { formatMetricValue } from '@/lib/cloud/ads-metric-catalog';
import { PlatformBadge, StatusBadge } from '@/components/v5/ads-ui-primitives';

type OptTab = 'alerts' | 'rules' | 'agent' | 'kpi';

const AGENT_PROMPTS = [
  'Phân tích toàn bộ Ads Kaiwa và chất lượng C3 trong 30 ngày qua.',
  'So sánh hiệu quả chăm sóc Sale (L1, L4, L8 và doanh thu thực thu).',
  'Kiểm tra chất lượng contact theo thời gian qua Nhật (Dưới 3 tháng vs Unknown).',
  'Xem tỷ lệ chuyển đổi Cohort D7, D14, D30 và các cảnh báo ngân sách cần xử lý ngay.',
];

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
  const [tab, setTab] = useState<OptTab>('alerts');
  const [data, setData] = useState<Record<string, unknown> | null>(initialData);
  const [kpis, setKpis] = useState<Array<Record<string, unknown>>>(initialKpis);

  // Rule Builder + Backtest state
  const [ruleName, setRuleName] = useState('High Cost / No Conversion Guard');
  const [ruleMetric, setRuleMetric] = useState<'cpa' | 'cpc' | 'ctr' | 'spend'>('cpa');
  const [ruleOp, setRuleOp] = useState<'gt' | 'lt'>('gt');
  const [ruleThreshold, setRuleThreshold] = useState(150000);
  const [ruleMinSpend, setRuleMinSpend] = useState(300000);
  const [ruleObsDays, setRuleObsDays] = useState(3);
  const [ruleAction, setRuleAction] = useState<'alert' | 'recommend_pause' | 'recommend_scale'>('recommend_pause');
  const [backtestRes, setBacktestRes] = useState<Record<string, unknown> | null>(null);

  // AI Agent state
  const [question, setQuestion] = useState(AGENT_PROMPTS[0]!);
  const [agentRes, setAgentRes] = useState<Record<string, unknown> | null>(null);

  // KPI Target form state
  const [kpiCode, setKpiCode] = useState('cost_per_c3');
  const [kpiLabel, setKpiLabel] = useState('Target Cost / C3 (Kaiwa JP)');
  const [kpiVal, setKpiVal] = useState(150000);
  const [kpiProduct, setKpiProduct] = useState('kaiwa');
  const [kpiMarket, setKpiMarket] = useState('jp');

  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [optRes, srcRes] = await Promise.all([
      fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'alerts', dateRange: { from: initialFrom, to: initialTo } }),
      }),
      fetch('/api/marcom/v6/sources', { cache: 'no-store' }),
    ]);
    if (optRes.ok) setData((await optRes.json()) as Record<string, unknown>);
    if (srcRes.ok) {
      const s = (await srcRes.json()) as { db?: { kpiTargets?: Array<Record<string, unknown>> } };
      if (s.db?.kpiTargets) setKpis(s.db.kpiTargets);
    }
  }, [initialFrom, initialTo]);

  useEffect(() => {
    if (!initialData) void reload();
  }, [initialData, reload]);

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
      if (!res.ok) throw new Error(body.error ?? 'Backtest failed.');
      setBacktestRes(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest failed.');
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
            name: ruleName.trim() || 'Untitled Rule',
            entity_level: 'campaign',
            conditions: [{ metric: ruleMetric, operator: ruleOp, threshold: ruleThreshold }],
            observation_days: ruleObsDays,
            min_evidence: { min_spend: ruleMinSpend },
            action_type: ruleAction,
            execution_mode: 'recommend',
            enabled: true,
          },
        }),
      });
      if (!res.ok) throw new Error('Failed to save rule.');
      setNotice(`Saved optimization rule "${ruleName}".`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save rule failed.');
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
      setNotice('Emergency Kill Switch activated: All automation rules disabled.');
      await reload();
    } finally {
      setBusy(null);
    }
  };

  const askAgent = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q) return;
    setQuestion(q);
    setBusy('agent');
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'agent', question: q, dateRange: { from: initialFrom, to: initialTo } }),
      });
      const body = (await res.json()) as Record<string, unknown> & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'AI Agent failed.');
      setAgentRes(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Agent query failed.');
    } finally {
      setBusy(null);
    }
  };

  const saveKpi = async () => {
    setBusy('save_kpi');
    setNotice(null);
    try {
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
            target_value: kpiVal,
            comparison_op: kpiCode.includes('cost') || kpiCode === 'pl_pct' ? 'lte' : 'gte',
            unit: kpiCode.includes('cost') ? 'VND' : kpiCode.includes('roas') ? 'x' : '%',
            product_code: kpiProduct,
            market_code: kpiMarket,
            platform: 'all',
          },
        }),
      });
      if (!res.ok) throw new Error('Failed to save KPI target.');
      setNotice(`Saved KPI Target "${kpiLabel}".`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save KPI target.');
    } finally {
      setBusy(null);
    }
  };

  const alerts = (data?.alerts ?? []) as Array<Record<string, unknown>>;
  const rules = (data?.rules ?? []) as Array<Record<string, unknown>>;
  const actions = (data?.actions ?? []) as Array<Record<string, unknown>>;

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Optimization, Rule Engine &amp; AI Marketing Agent
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Monitor → Analyze → Backtest → Recommend → Confirm · Provider ad writes remain safely DISABLED by default
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          style={{ borderColor: '#fca5a5', color: '#b91c1c', fontWeight: 700 }}
          disabled={busy !== null}
          onClick={() => void disableAllAutomation()}
        >
          Disable All Automation (Kill Switch)
        </button>
      </div>

      {/* Tabs */}
      <div className="v5-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'alerts'} className={`v5-tab ${tab === 'alerts' ? 'is-active' : ''}`} onClick={() => setTab('alerts')}>
          Alert Center ({alerts.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'rules'} className={`v5-tab ${tab === 'rules' ? 'is-active' : ''}`} onClick={() => setTab('rules')}>
          Rules &amp; Backtesting ({rules.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'agent'} className={`v5-tab ${tab === 'agent' ? 'is-active' : ''}`} onClick={() => setTab('agent')}>
          AI Marketing Agent
        </button>
        <button type="button" role="tab" aria-selected={tab === 'kpi'} className={`v5-tab ${tab === 'kpi' ? 'is-active' : ''}`} onClick={() => setTab('kpi')}>
          KPI Targets ({kpis.length}) &amp; Action Ledger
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

      {/* TAB 1: ALERT CENTER */}
      {tab === 'alerts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {alerts.length === 0 ? (
            <div style={{ padding: 28, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, textAlign: 'center', color: '#64748b' }}>
              No critical anomalies detected for the selected window.
            </div>
          ) : (
            alerts.map((a) => (
              <div
                key={String(a.id)}
                style={{
                  background: '#fff',
                  border: `1px solid ${a.severity === 'critical' ? '#fca5a5' : a.severity === 'opportunity' ? '#86efac' : '#e2e8f0'}`,
                  borderRadius: 10,
                  padding: '12px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                    <StatusBadge status={a.severity === 'critical' ? 'ERROR' : a.severity === 'opportunity' ? 'ACTIVE' : 'PAUSED'} />
                    <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: '#64748b', fontWeight: 700 }}>{String(a.category)}</span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0f172a' }}>{String(a.title)}</div>
                  <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: 2 }}>{String(a.summary)}</div>
                </div>
                {typeof a.deepLink === 'string' && (
                  <Link href={a.deepLink} className="btn btn-sm btn-ghost">Inspect →</Link>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: RULE BUILDER & POINT-IN-TIME BACKTESTING */}
      {tab === 'rules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Create Deterministic Rule &amp; Run Historical Backtest</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Rule Name
                <input value={ruleName} onChange={(e) => setRuleName(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Metric
                <select value={ruleMetric} onChange={(e) => setRuleMetric(e.target.value as 'cpa' | 'cpc' | 'ctr' | 'spend')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                  <option value="cpa">CPA / Cost per Conv (VND)</option>
                  <option value="cpc">CPC (VND)</option>
                  <option value="ctr">CTR (%)</option>
                  <option value="spend">Window Spend (VND)</option>
                </select>
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Condition
                <select value={ruleOp} onChange={(e) => setRuleOp(e.target.value as 'gt' | 'lt')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                  <option value="gt">Greater than (&gt;)</option>
                  <option value="lt">Less than (&lt;)</option>
                </select>
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Threshold
                <input type="number" value={ruleThreshold} onChange={(e) => setRuleThreshold(Number(e.target.value))} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Min Spend (VND)
                <input type="number" value={ruleMinSpend} onChange={(e) => setRuleMinSpend(Number(e.target.value))} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Observation Window (days)
                <input type="number" value={ruleObsDays} onChange={(e) => setRuleObsDays(Number(e.target.value))} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }} />
              </label>
              <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Recommended Action
                <select value={ruleAction} onChange={(e) => setRuleAction(e.target.value as 'alert' | 'recommend_pause' | 'recommend_scale')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                  <option value="alert">Alert only</option>
                  <option value="recommend_pause">Recommend Pause</option>
                  <option value="recommend_scale">Recommend Scale</option>
                </select>
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => void runBacktest()}>
                {busy === 'backtest' ? 'Backtesting 21D...' : 'Run Point-in-Time Backtest (21D)'}
              </button>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void saveRule()}>
                {busy === 'save_rule' ? 'Saving...' : 'Save Rule (Recommend Mode)'}
              </button>
            </div>

            {backtestRes && (
              <div style={{ padding: 12, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8 }}>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.84rem', marginBottom: 8 }}>
                  <span>Campaigns evaluated: <strong>{Number(backtestRes.entitiesEvaluated ?? 0)}</strong></span>
                  <span>Triggered: <strong>{Number(backtestRes.triggeredCount ?? 0)}</strong></span>
                  <span>Later converted after trigger: <strong>{Number(backtestRes.laterConvertedCount ?? 0)}</strong></span>
                  <span>Potential false-positive rate: <strong>{formatMetricValue('ctr', backtestRes.potentialFalsePositiveRate as number | null, 'VND')}</strong></span>
                </div>
                <p style={{ margin: '0 0 8px', fontSize: '0.74rem', color: '#64748b' }}>{String(backtestRes.disclaimer)}</p>
                {((backtestRes.triggers as Array<Record<string, unknown>>) ?? []).length > 0 && (
                  <table className="v5-table">
                    <thead><tr><th>Campaign</th><th>Platform</th><th>Trigger Date</th><th className="is-num">Window Spend</th><th className="is-num">Metric</th><th className="is-num">Later Conv.</th></tr></thead>
                    <tbody>
                      {((backtestRes.triggers as Array<Record<string, unknown>>) ?? []).slice(0, 10).map((t) => (
                        <tr key={`${t.provider}:${t.entityId}`}>
                          <td><strong>{String(t.name)}</strong></td>
                          <td><PlatformBadge platform={t.provider as string} /></td>
                          <td>{String(t.evalDate)}</td>
                          <td className="is-num">{formatMetricValue('spend', t.windowSpend as number, 'VND')}</td>
                          <td className="is-num">{Number(t.metricValue ?? 0).toLocaleString()}</td>
                          <td className="is-num">{Number(t.laterConversions ?? 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </section>

          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
            <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Saved Optimization Rules ({rules.length})</h2>
            <table className="v5-table">
              <thead><tr><th>Rule</th><th>Level</th><th>Window</th><th>Action</th><th>Mode</th><th>Status</th></tr></thead>
              <tbody>
                {rules.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', padding: 18, color: '#64748b' }}>No rules saved yet.</td></tr> : rules.map((r) => (
                  <tr key={String(r.id)}>
                    <td><strong>{String(r.name)}</strong></td>
                    <td>{String(r.entity_level)}</td>
                    <td>{String(r.observation_days)}d</td>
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

      {/* TAB 3: AI MARKETING AGENT */}
      {tab === 'agent' && (
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>AI Marketing Intelligence Agent (Read-Only Grounded PostgreSQL Tools)</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
              Queries real PostgreSQL Ads + Marketing + Sale metrics via typed internal tools. Zero customer PII passed; never executes unapproved writes.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {AGENT_PROMPTS.map((p) => (
              <button key={p} type="button" className="btn btn-sm btn-ghost" onClick={() => void askAgent(p)}>
                {p}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about Meta/TikTok Ads, Cost/C3, Sale L4/L8, Contact Quality, or Cohort ROAS..."
              style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
            />
            <button type="button" className="btn btn-sm btn-primary" disabled={busy === 'agent'} onClick={() => void askAgent()}>
              {busy === 'agent' ? 'Analyzing...' : 'Ask Agent'}
            </button>
          </div>
          {agentRes && (
            <div style={{ padding: 14, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: '0.74rem', color: '#475569' }}>
                Tools invoked: {((agentRes.toolsUsed as string[]) ?? []).map((t) => <code key={t} style={{ marginRight: 6 }}>{t}</code>)}
              </div>
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: '0.86rem', lineHeight: 1.55, color: '#0f172a' }}>
                {String(agentRes.answerMarkdown ?? '')}
              </pre>
              <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{String(agentRes.safetyNote ?? '')}</div>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: KPI TARGETS & ACTION LEDGER */}
      {tab === 'kpi' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>KPI Target Management (No Hardcoded 90,000 VND Assumptions)</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <select value={kpiCode} onChange={(e) => setKpiCode(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
                <option value="cost_per_c3">Giá C3 (VND)</option>
                <option value="l2_per_c3">L2/C3 (%)</option>
                <option value="l4_per_c3">L4/C3 (%)</option>
                <option value="l8_per_c3">L8/C3 (%)</option>
                <option value="business_roas">Business ROAS (x)</option>
                <option value="pl_pct">PL (%)</option>
              </select>
              <input value={kpiLabel} onChange={(e) => setKpiLabel(e.target.value)} placeholder="Target label" style={{ minWidth: 200, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }} />
              <input type="number" value={kpiVal} onChange={(e) => setKpiVal(Number(e.target.value))} style={{ width: 120, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }} />
              <select value={kpiProduct} onChange={(e) => setKpiProduct(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
                <option value="all">All Products</option>
                <option value="kaiwa">Kaiwa</option>
                <option value="jlpt">JLPT</option>
              </select>
              <select value={kpiMarket} onChange={(e) => setKpiMarket(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
                <option value="all">All Markets</option>
                <option value="jp">JP</option>
                <option value="vn">VN</option>
              </select>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => void saveKpi()}>
                Save KPI Target
              </button>
            </div>
            <table className="v5-table">
              <thead><tr><th>Label</th><th>Metric</th><th>Scope</th><th className="is-num">Target</th><th>Effective</th></tr></thead>
              <tbody>
                {kpis.length === 0 ? <tr><td colSpan={5} style={{ textAlign: 'center', padding: 16, color: '#64748b' }}>No KPI targets configured yet.</td></tr> : kpis.map((k) => (
                  <tr key={String(k.id)}>
                    <td><strong>{String(k.label)}</strong></td>
                    <td><code>{String(k.kpi_code)}</code></td>
                    <td>{String(k.product_code).toUpperCase()} · {String(k.market_code).toUpperCase()}</td>
                    <td className="is-num"><strong>{Number(k.target_value).toLocaleString()} {String(k.unit)}</strong></td>
                    <td>{String(k.effective_from)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>Optimization Action Audit Ledger ({actions.length})</h2>
            <p style={{ margin: '0 0 8px', fontSize: '0.78rem', color: '#64748b' }}>
              Live Meta/TikTok ad write tools remain DISABLED pending Phase 6 scope audit; all previewed/blocked actions are logged here.
            </p>
            <table className="v5-table">
              <thead><tr><th>Time</th><th>Provider</th><th>Entity</th><th>Action</th><th>Status</th><th>Note</th></tr></thead>
              <tbody>
                {actions.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', padding: 16, color: '#64748b' }}>No optimization actions executed yet (Read-Only mode active).</td></tr> : actions.map((a) => (
                  <tr key={String(a.id)}>
                    <td>{String(a.created_at).slice(0, 19)}</td>
                    <td>{String(a.provider)}</td>
                    <td><code>{String(a.entity_id)}</code></td>
                    <td>{String(a.action_type)}</td>
                    <td><StatusBadge status={String(a.status)} /></td>
                    <td>{String(a.note ?? '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
