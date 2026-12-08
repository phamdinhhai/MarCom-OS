'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DATE_PRESETS,
  formatMetricValue,
  resolveDatePreset,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import { PlatformBadge, StatusBadge, TrendLineChart } from '@/components/v5/ads-ui-primitives';
import { AskAiButton } from '@/components/v7/global-copilot';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';

type BiTab = 'executive' | 'marketing' | 'sale' | 'quality' | 'cohort_revenue';

export function BiHubClient({
  initialOverview,
  initialFrom,
  initialTo,
}: {
  initialOverview: Record<string, unknown> | null;
  initialFrom: string;
  initialTo: string;
}) {
  const { state: globalState, updateState: updateGlobalState } = useGlobalAnalysis();
  const [tab, setTab] = useState<BiTab>('executive');
  const [platform, setPlatform] = useState('all');
  const [product, setProduct] = useState(globalState.product || 'all');
  const [market, setMarket] = useState(globalState.market || 'all');
  const [marketer, setMarketer] = useState(globalState.marketer || 'all');
  const [sale, setSale] = useState(globalState.sale || 'all');
  const [timePerspective, setTimePerspective] = useState(globalState.timePerspective || 'contact_date');
  const [levelFilter, setLevelFilter] = useState('all');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [timeInJapan, setTimeInJapan] = useState('all');
  const [groupDim, setGroupDim] = useState('marketer_code');
  const [datePreset, setDatePreset] = useState<DatePresetKey>(globalState.datePreset || '30d');
  const [dateFrom, setDateFrom] = useState(initialFrom);
  const [dateTo, setDateTo] = useState(initialTo);

  // Sync Copilot UI patches into BI Hub filters automatically
  useEffect(() => {
    if (globalState.product && globalState.product !== product) setProduct(globalState.product);
    if (globalState.market && globalState.market !== market) setMarket(globalState.market);
    if (globalState.marketer && globalState.marketer !== marketer) setMarketer(globalState.marketer);
    if (globalState.sale && globalState.sale !== sale) setSale(globalState.sale);
    if (globalState.dateRange.from && globalState.dateRange.to && (globalState.dateRange.from !== dateFrom || globalState.dateRange.to !== dateTo)) {
      setDateFrom(globalState.dateRange.from);
      setDateTo(globalState.dateRange.to);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [globalState.product, globalState.market, globalState.marketer, globalState.sale, globalState.dateRange.from, globalState.dateRange.to]);

  const [overview, setOverview] = useState<Record<string, unknown> | null>(initialOverview);
  const [biData, setBiData] = useState<Record<string, unknown> | null>(null);
  const [revData, setRevData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buildBasePayload = useCallback(
    () => ({
      platform,
      product,
      market,
      marketer,
      sale,
      timePerspective,
      level: levelFilter,
      paymentStatus,
      timeInJapan,
      groupDim,
      dateRange: { from: dateFrom, to: dateTo },
    }),
    [platform, product, market, marketer, sale, timePerspective, levelFilter, paymentStatus, timeInJapan, groupDim, dateFrom, dateTo],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const base = buildBasePayload();
    try {
      if (tab === 'executive') {
        const res = await fetch('/api/marcom/v6/bi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...base, mode: 'overview' }),
        });
        const body = (await res.json()) as Record<string, unknown> & { error?: string };
        if (!res.ok) throw new Error(body.error ?? 'Failed to load Executive BI.');
        setOverview(body);
      } else if (tab === 'cohort_revenue') {
        const [cohRes, revRes] = await Promise.all([
          fetch('/api/marcom/v6/bi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...base, mode: 'bi', view: 'cohort' }),
          }),
          fetch('/api/marcom/v6/bi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...base, mode: 'bi', view: 'revenue' }),
          }),
        ]);
        const [cohJson, revJson] = await Promise.all([cohRes.json(), revRes.json()]);
        if (cohRes.ok) setBiData(cohJson as Record<string, unknown>);
        if (revRes.ok) setRevData(revJson as Record<string, unknown>);
      } else {
        const res = await fetch('/api/marcom/v6/bi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...base, mode: 'bi', view: tab }),
        });
        const body = (await res.json()) as Record<string, unknown> & { error?: string };
        if (!res.ok) throw new Error(body.error ?? 'Failed to load BI view.');
        setBiData(body);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'BI query failed.');
    } finally {
      setLoading(false);
    }
  }, [tab, buildBasePayload]);

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExporting(format);
    setError(null);
    try {
      const exportView = tab === 'executive' ? 'marketing' : tab === 'cohort_revenue' ? 'revenue' : tab;
      const res = await fetch('/api/marcom/v6/bi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildBasePayload(), mode: 'export', view: exportView, format }),
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `marcom-bi-${exportView}-${dateFrom}-to-${dateTo}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 160);
    return () => clearTimeout(t);
  }, [loadData]);

  const summary = (overview?.summary ?? {}) as Record<string, number | string | null>;
  const filterOpts = (overview?.filterOptions ?? { marketers: [], sales: [] }) as { marketers: string[]; sales: string[] };
  const sources = (overview?.sources ?? []) as Array<{ template_code: string; name: string; source_max_date: string | null; last_synced_at: string | null }>;
  const dailySeries = (overview?.dailySeries ?? []) as Array<Record<string, unknown> & { date: string }>;
  const byProduct = (overview?.byProduct ?? []) as Array<Record<string, unknown>>;
  const byMarketer = (overview?.byMarketer ?? []) as Array<Record<string, unknown>>;

  const c3Total = Number(summary.c3 ?? 0);
  const funnelSteps = [
    { code: 'C3', label: 'Contact Marketing (dedup)', count: Number(summary.c3 ?? 0) },
    { code: 'L2', label: 'Đúng đối tượng', count: Number(summary.l2 ?? 0) },
    { code: 'L3', label: 'Quan tâm sản phẩm', count: Number(summary.l3 ?? 0) },
    { code: 'L4', label: 'Lên lịch test (verified)', count: Number(summary.l4 ?? 0) },
    { code: 'L5', label: 'Đã test (T3)', count: Number(summary.l5 ?? 0) },
    { code: 'L6', label: 'Nhận tư vấn lộ trình', count: Number(summary.l6 ?? 0) },
    { code: 'L7', label: 'Đóng một phần', count: Number(summary.l7 ?? 0) },
    { code: 'L8', label: 'Đóng full học phí', count: Number(summary.l8 ?? 0) },
  ];

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Báo cáo Kinh doanh Marketing &amp; Sale (BI)
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Toàn hành trình Chi phí Ads (Meta/TikTok) → C2B → C3 → L1–L8 → Học phí thực thu · Cohort D1/D7/D14/D30 · Doanh thu 3 góc nhìn
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <AskAiButton
            label="Phân tích BI với Copilot"
            prompt={`Phân tích báo cáo kinh doanh (${tab}) từ ${dateFrom} đến ${dateTo} (sản phẩm: ${product}, thị trường: ${market}, marketer: ${marketer}). Chỉ ra điểm nghẽn chuyển đổi và đề xuất tối ưu.`}
          />
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('csv')}>
            {exporting === 'csv' ? 'Đang xuất CSV...' : 'Xuất CSV'}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('xlsx')}>
            {exporting === 'xlsx' ? 'Đang xuất Excel...' : 'Xuất Excel (.xlsx)'}
          </button>
          <Link href="/dashboard/marcom/sources" className="btn btn-sm btn-ghost">Nguồn dữ liệu &amp; Mapping</Link>
          <Link href="/dashboard/marcom/optimization" className="btn btn-sm btn-primary">Trung tâm tối ưu →</Link>
        </div>
      </div>

      {/* Global V6 Filter Bar */}
      <div className="v5-toolbar">
        <div className="v5-toolbar-group">
          <select aria-label="BI Platform" value={platform} onChange={(e) => { setPlatform(e.target.value); updateGlobalState({ platforms: e.target.value === 'all' ? ['meta', 'tiktok'] : [e.target.value as 'meta' | 'tiktok'] }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả nền tảng</option>
            <option value="meta">Meta Ads</option>
            <option value="tiktok">TikTok Ads</option>
          </select>
          <select aria-label="BI Product" value={product} onChange={(e) => { setProduct(e.target.value); updateGlobalState({ product: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả sản phẩm (Kaiwa + JLPT)</option>
            <option value="kaiwa">Kaiwa</option>
            <option value="jlpt">JLPT</option>
          </select>
          <select aria-label="BI Market" value={market} onChange={(e) => { setMarket(e.target.value); updateGlobalState({ market: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả thị trường (JP + VN)</option>
            <option value="jp">Nhật Bản (JP)</option>
            <option value="vn">Việt Nam (VN)</option>
            <option value="unknown">Chưa xác định</option>
          </select>
          <select aria-label="BI Marketer" value={marketer} onChange={(e) => { setMarketer(e.target.value); updateGlobalState({ marketer: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả Marketer</option>
            {filterOpts.marketers.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select aria-label="BI Sale" value={sale} onChange={(e) => { setSale(e.target.value); updateGlobalState({ sale: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả Sale</option>
            {filterOpts.sales.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="Time Perspective" value={timePerspective} onChange={(e) => { setTimePerspective(e.target.value); updateGlobalState({ timePerspective: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="contact_date">Mốc thời gian: Ngày tạo C3</option>
            <option value="payment_date">Mốc thời gian: Ngày đóng tiền</option>
            <option value="cohort_contact_date">Mốc thời gian: Cohort C3</option>
            <option value="ad_spend_date">Mốc thời gian: Ngày chạy Ads</option>
            <option value="test_date">Mốc thời gian: Ngày test L4/L5</option>
          </select>
          <select aria-label="Funnel Stage" value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả Level (L1–L8)</option>
            <option value="l2">L2+ (Đúng đối tượng)</option>
            <option value="l4">L4+ (Lên lịch test)</option>
            <option value="l5">L5+ (Đã test)</option>
            <option value="l7">L7 (Đóng 1 phần)</option>
            <option value="l8">L8 (Đóng đủ học phí)</option>
          </select>
          <select aria-label="Payment Status" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả trạng thái đóng tiền</option>
            <option value="full">Đóng đủ (L8)</option>
            <option value="partial">Đóng 1 phần (L7)</option>
            <option value="paid_any">Đã có thanh toán (L7+L8)</option>
            <option value="unpaid">Chưa đóng tiền</option>
          </select>
          <select aria-label="Time in Japan" value={timeInJapan} onChange={(e) => setTimeInJapan(e.target.value)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Tất cả thời gian ở Nhật</option>
            <option value="under_3m_or_preparing">Dưới 3 tháng / Chuẩn bị qua</option>
            <option value="known_other">Đã xác định (&gt;=3 tháng)</option>
            <option value="unknown">Chưa xác định</option>
          </select>
          <select
            aria-label="BI Date preset"
            value={datePreset}
            onChange={(e) => {
              const p = e.target.value as DatePresetKey;
              setDatePreset(p);
              if (p !== 'custom') {
                const r = resolveDatePreset(p);
                setDateFrom(r.from);
                setDateTo(r.to);
              }
            }}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            {DATE_PRESETS.map((dp) => <option key={dp.key} value={dp.key}>{dp.label}</option>)}
          </select>
          <input type="date" value={dateFrom} onChange={(e) => { setDatePreset('custom'); setDateFrom(e.target.value); }} style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
          <span>→</span>
          <input type="date" value={dateTo} onChange={(e) => { setDatePreset('custom'); setDateTo(e.target.value); }} style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
        </div>
      </div>

      {/* BI Tabs */}
      <div className="v5-tabs" role="tablist">
        {([
          ['executive', 'Phễu tổng quan'],
          ['marketing', 'Hiệu quả Marketing'],
          ['sale', 'Hiệu quả Sale'],
          ['quality', 'Chất lượng Contact'],
          ['cohort_revenue', 'Cohort & Doanh thu 3 góc nhìn'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`v5-tab ${tab === key ? 'is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      {/* TAB 1: EXECUTIVE FUNNEL */}
      {tab === 'executive' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {sources.length === 0 && (
            <div style={{ padding: '12px 14px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, fontSize: '0.84rem', color: '#1e3a8a' }}>
              No Google Sheets or EDURA workbook synced yet. Open <Link href="/dashboard/marcom/sources" style={{ fontWeight: 700 }}>Data Sources</Link> to paste your Service Account JSON + Sheet URLs (or click &ldquo;Sync Local EDURA XLSX&rdquo; for instant reconciliation).
            </div>
          )}

          <div className="v5-kpi-strip">
            {[
              ['spend', 'Ad Spend (Meta+TikTok)', summary.spend],
              ['c3', 'C3 (Dedup Contacts)', summary.c3],
              ['cost_per_c3', 'Giá C3', summary.cost_per_c3],
              ['l4', 'L4 (Test Scheduled)', summary.l4],
              ['l8', 'L8 (Full Tuition)', summary.l8],
              ['collected_revenue', 'Học phí thực thu', summary.collected_revenue],
              ['pl_pct', 'PL (Spend / Thực thu)', summary.pl_pct],
              ['business_roas', 'Business ROAS', summary.business_roas],
            ].map(([mk, lbl, val]) => (
              <div key={String(mk)} className="v5-kpi">
                <div className="v5-kpi-label">{String(lbl)}</div>
                <div className="v5-kpi-value">{formatMetricValue(String(mk), val as number | null, 'VND')}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 16 }}>
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>Daily Collected Tuition Trend</h2>
              <TrendLineChart series={dailySeries} metricKey="collected_revenue" currency="VND" height={230} />
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Marketing Cohort Funnel (C3 → L8)</h2>
                <StatusBadge status="PAUSED" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {funnelSteps.map((st) => {
                  const pct = c3Total > 0 ? (st.count / c3Total) * 100 : 0;
                  return (
                    <div key={st.code}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 2 }}>
                        <span><strong>{st.code}</strong> · {st.label}</span>
                        <span><strong>{st.count.toLocaleString()}</strong> ({pct.toFixed(1)}%)</span>
                      </div>
                      <div style={{ height: 7, background: '#f1f5f9', borderRadius: 999, overflow: 'hidden' }}>
                        <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: st.code === 'L8' ? '#059669' : '#2563eb' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p style={{ margin: '10px 0 0', fontSize: '0.72rem', color: '#64748b' }}>
                Provisional badge: L4/L5 T-status mapping &amp; L8 full-payment status await final Owner rule sign-off.
              </p>
            </section>
          </div>

          {/* Product & Marketer summaries */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: 16 }}>
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>By Product (Kaiwa vs JLPT)</h2>
              <table className="v5-table">
                <thead>
                  <tr><th>Product</th><th className="is-num">C3</th><th className="is-num">L4</th><th className="is-num">L8</th><th className="is-num">Paid-Any</th><th className="is-num">Thực thu</th></tr>
                </thead>
                <tbody>
                  {byProduct.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 16 }}>No data</td></tr> : byProduct.map((p) => (
                    <tr key={String(p.product)}>
                      <td><strong>{String(p.product)}</strong></td>
                      <td className="is-num">{Number(p.c3 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{Number(p.l4 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{Number(p.l8 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{Number(p.paid_any ?? 0).toLocaleString()}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', p.collected_revenue as number, 'VND')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>By Marketer</h2>
              <table className="v5-table">
                <thead>
                  <tr><th>Marketer</th><th className="is-num">C3</th><th className="is-num">L2/C3</th><th className="is-num">L4</th><th className="is-num">L8</th><th className="is-num">Thực thu</th></tr>
                </thead>
                <tbody>
                  {byMarketer.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 16 }}>No data</td></tr> : byMarketer.map((m) => (
                    <tr key={String(m.marketer)}>
                      <td><strong>{String(m.marketer)}</strong></td>
                      <td className="is-num">{Number(m.c3 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{formatMetricValue('l2_per_c3', m.l2_per_c3 as number | null, 'VND')}</td>
                      <td className="is-num">{Number(m.l4 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{Number(m.l8 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', m.collected_revenue as number, 'VND')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: MARKETING PERFORMANCE */}
      {tab === 'marketing' && (
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Marketing Performance Breakdown</h2>
            <select value={groupDim} onChange={(e) => setGroupDim(e.target.value)} style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}>
              <option value="marketer_code">Group by Marketer</option>
              <option value="channel">Group by Channel</option>
              <option value="product_code">Group by Product</option>
              <option value="market_code">Group by Market</option>
              <option value="tracking_raw">Group by Tracking / Ad Name</option>
            </select>
          </div>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Dimension</th><th className="is-num">C3</th><th className="is-num">L2</th><th className="is-num">L2/C3</th><th className="is-num">L4</th><th className="is-num">L5</th><th className="is-num">L8</th><th className="is-num">Paid-Any</th><th className="is-num">Cohort Rev</th><th className="is-num">Period Rev</th>
                </tr>
              </thead>
              <tbody>
                {((biData?.rows as Array<Record<string, unknown>>) ?? []).length === 0 ? (
                  <tr><td colSpan={10} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>{loading ? 'Loading...' : 'No Marketing rows in this range.'}</td></tr>
                ) : ((biData?.rows as Array<Record<string, unknown>>) ?? []).map((r) => (
                  <tr key={String(r.dimension)}>
                    <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }}><strong>{String(r.dimension)}</strong></td>
                    <td className="is-num">{Number(r.c3 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.l2 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('l2_per_c3', r.l2_per_c3 as number | null, 'VND')}</td>
                    <td className="is-num">{Number(r.l4 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.l5 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.l8 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.paid_any ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.cohort_revenue as number, 'VND')}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.collected_revenue as number, 'VND')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: SALE PERFORMANCE */}
      {tab === 'sale' && (
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <div style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Sale Performance (All Active Sales Dynamically — Fixes B:H Omission &amp; L8/L4 Denominator)</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
              Ad Spend is strictly excluded at Sale grain so spend is never duplicated across multiple Sales.
            </p>
          </div>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Sale</th><th className="is-num">L1 (All)</th><th className="is-num">MKT C3</th><th className="is-num">Non-MKT</th><th className="is-num">L2/L1</th><th className="is-num">L4</th><th className="is-num">L5/L4</th><th className="is-num">L7</th><th className="is-num">L8</th><th className="is-num">L8/L4</th><th className="is-num">Paid-Any</th><th className="is-num">Cohort Rev</th><th className="is-num">Period Rev</th>
                </tr>
              </thead>
              <tbody>
                {((biData?.rows as Array<Record<string, unknown>>) ?? []).length === 0 ? (
                  <tr><td colSpan={13} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>{loading ? 'Loading...' : 'No Sale rows in this range.'}</td></tr>
                ) : ((biData?.rows as Array<Record<string, unknown>>) ?? []).map((r) => (
                  <tr key={String(r.sale)}>
                    <td><strong>{String(r.sale)}</strong></td>
                    <td className="is-num">{Number(r.l1 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.mkt_c3 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.non_mkt ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('ctr', r.l2_per_l1 as number | null, 'VND')}</td>
                    <td className="is-num">{Number(r.l4 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('ctr', r.l5_per_l4 as number | null, 'VND')}</td>
                    <td className="is-num">{Number(r.l7 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.l8 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('ctr', r.l8_per_l4 as number | null, 'VND')}</td>
                    <td className="is-num">{Number(r.paid_any ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.cohort_revenue as number, 'VND')}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.period_revenue as number, 'VND')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: CONTACT QUALITY */}
      {tab === 'quality' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16 }}>
          {([
            ['byTimeInJapan', 'Time in Japan (Dưới 3 tháng / Chuẩn bị qua / Mới về vs Known vs Unknown)'],
            ['byMarket', 'By Market (JP vs VN vs Unknown)'],
            ['bySourceGroup', 'By Source Group (MKT vs Hotline / Network / Referral)'],
            ['byRejectReason', 'Top Reject Reasons'],
          ] as const).map(([field, title]) => {
            const list = (biData?.[field] as Array<Record<string, unknown>>) ?? [];
            return (
              <section key={field} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
                <h2 style={{ margin: '0 0 10px', fontSize: '0.96rem' }}>{title}</h2>
                <table className="v5-table">
                  <thead>
                    <tr><th>Group</th><th className="is-num">Contacts</th><th className="is-num">Share</th><th className="is-num">L2 %</th><th className="is-num">L4 %</th><th className="is-num">L8 %</th></tr>
                  </thead>
                  <tbody>
                    {list.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', padding: 16, color: '#64748b' }}>No rows</td></tr> : list.map((item) => (
                      <tr key={String(item.group)}>
                        <td><strong>{String(item.group)}</strong></td>
                        <td className="is-num">{Number(item.contacts ?? 0).toLocaleString()}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.share as number | null, 'VND')}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.l2_rate as number | null, 'VND')}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.l4_rate as number | null, 'VND')}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.l8_rate as number | null, 'VND')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })}
        </div>
      )}

      {/* TAB 5: COHORT MATRIX & 3-VIEW REVENUE */}
      {tab === 'cohort_revenue' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
            <h2 style={{ margin: '0 0 6px', fontSize: '1rem' }}>Weekly Cohort Conversion Matrix (D1 / D7 / D14 / D30)</h2>
            <p style={{ margin: '0 0 10px', fontSize: '0.78rem', color: '#64748b' }}>
              Unmatured cells (not enough elapsed days since cohort end) render strictly as &ldquo;—&rdquo;, never 0%.
            </p>
            <div className="v5-table-wrap">
              <table className="v5-table">
                <thead>
                  <tr><th>Cohort Week</th><th className="is-num">C3</th><th className="is-num">D1 Paid %</th><th className="is-num">D7 Paid %</th><th className="is-num">D14 Paid %</th><th className="is-num">D30 Paid %</th><th className="is-num">D30 Revenue</th></tr>
                </thead>
                <tbody>
                  {((biData?.rows as Array<Record<string, unknown>>) ?? []).length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#64748b' }}>No cohorts in range.</td></tr>
                  ) : ((biData?.rows as Array<Record<string, unknown>>) ?? []).map((r) => (
                    <tr key={String(r.cohort)}>
                      <td><strong>{String(r.cohort)}</strong></td>
                      <td className="is-num">{Number(r.c3 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d1_paid_rate as number | null, 'VND')}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d7_paid_rate as number | null, 'VND')}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d14_paid_rate as number | null, 'VND')}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d30_paid_rate as number | null, 'VND')}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.d30_revenue as number | null, 'VND')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3-View Revenue Separation */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: '0.94rem' }}>1. Revenue by Payment Date (Thực thu trong kỳ)</h3>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 10 }}>
                {formatMetricValue('collected_revenue', revData?.paymentDateTotal as number | null, 'VND')}
              </div>
              <table className="v5-table">
                <thead><tr><th>Product</th><th className="is-num">Txns</th><th className="is-num">Payers</th><th className="is-num">Amount</th></tr></thead>
                <tbody>
                  {((revData?.byPaymentDate as Array<Record<string, unknown>>) ?? []).map((r) => (
                    <tr key={String(r.product)}>
                      <td><strong>{String(r.product)}</strong></td>
                      <td className="is-num">{Number(r.transactions ?? 0)}</td>
                      <td className="is-num">{Number(r.uniquePayers ?? 0)}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.amount as number, 'VND')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: '0.94rem' }}>2. Revenue by Contact Cohort (Nhóm C3 tạo trong kỳ)</h3>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 10 }}>
                {formatMetricValue('collected_revenue', revData?.cohortTotal as number | null, 'VND')}
              </div>
              <table className="v5-table">
                <thead><tr><th>Product</th><th className="is-num">C3</th><th className="is-num">Paid</th><th className="is-num">Amount</th></tr></thead>
                <tbody>
                  {((revData?.byContactCohort as Array<Record<string, unknown>>) ?? []).map((r) => (
                    <tr key={String(r.product)}>
                      <td><strong>{String(r.product)}</strong></td>
                      <td className="is-num">{Number(r.c3 ?? 0)}</td>
                      <td className="is-num">{Number(r.paid_any ?? 0)}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.amount as number, 'VND')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: '0.94rem' }}>3. Revenue by Mapped Ads</h3>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 4 }}>
                {formatMetricValue('collected_revenue', revData?.mappedAdsTotal as number | null, 'VND')}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', marginBottom: 10 }}>
                Unmapped payment revenue: {formatMetricValue('collected_revenue', revData?.unmappedPaymentTotal as number | null, 'VND')}
              </div>
              <table className="v5-table">
                <thead><tr><th>Ad / Tracking</th><th>Plat</th><th className="is-num">Amount</th></tr></thead>
                <tbody>
                  {((revData?.byMappedAds as Array<Record<string, unknown>>) ?? []).slice(0, 8).map((r) => (
                    <tr key={String(r.entityId)}>
                      <td style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>{String(r.tracking)}</td>
                      <td><PlatformBadge platform={r.provider as string | null} /></td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.amount as number, 'VND')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
