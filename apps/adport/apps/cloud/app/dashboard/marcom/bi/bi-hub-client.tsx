'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DATE_PRESETS,
  formatMetricValue,
  resolveDatePreset,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import { useLocale } from '@/lib/i18n/vi';
import { adsMetricLabel } from '@/lib/i18n/ads';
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
  const { locale, t, text: tx } = useLocale();
  const [tab, setTab] = useState<BiTab>('cohort_revenue');
  const [platform, setPlatform] = useState('all');
  const [product, setProduct] = useState(globalState.product || 'all');
  const [market, setMarket] = useState(globalState.market || 'all');
  const [marketer, setMarketer] = useState(globalState.marketer || 'all');
  const [sale, setSale] = useState(globalState.sale || 'all');
  const [timePerspective, setTimePerspective] = useState(globalState.timePerspective || 'contact_date');
  const [levelFilter, setLevelFilter] = useState('all');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [timeInJapan, setTimeInJapan] = useState('all');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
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

      {/* Context-Specific 3-Layer Filter Bar: Quick Row + Advanced Popover + Active Filter Chips */}
      <div className="v5-toolbar" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <div className="v5-toolbar-group" style={{ flexWrap: 'wrap' }}>
          <select aria-label={tx("Sản phẩm", "BI Product")} value={product} onChange={(e) => { setProduct(e.target.value); updateGlobalState({ product: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Sản phẩm: Tất cả</option>
            <option value="kaiwa">Kaiwa</option>
            <option value="jlpt">JLPT</option>
          </select>
          <select aria-label={tx("Thị trường", "BI Market")} value={market} onChange={(e) => { setMarket(e.target.value); updateGlobalState({ market: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">Thị trường: Tất cả</option>
            <option value="jp">Nhật Bản (JP)</option>
            <option value="vn">Việt Nam (VN)</option>
            <option value="unknown">Chưa xác định</option>
          </select>
          <select aria-label={tx("Nhân viên tiếp thị", "BI Marketer")} value={marketer} onChange={(e) => { setMarketer(e.target.value); updateGlobalState({ marketer: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">{tx('Tiếp thị: Tất cả', 'Marketer: All')} ({filterOpts.marketers.length})</option>
            {filterOpts.marketers.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select aria-label={tx("Tư vấn viên", "BI Sale")} value={sale} onChange={(e) => { setSale(e.target.value); updateGlobalState({ sale: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}>
            <option value="all">{tx('Tư vấn: Tất cả', 'Sales: All')} ({filterOpts.sales.length})</option>
            {filterOpts.sales.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select
            aria-label={tx("Khoảng ngày", "BI Date preset")}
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
            {DATE_PRESETS.map((dp) => <option key={dp.key} value={dp.key}>{t('date.' + dp.key, dp.label)}</option>)}
          </select>
          <input type="date" value={dateFrom} onChange={(e) => { setDatePreset('custom'); setDateFrom(e.target.value); }} style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
          <span>→</span>
          <input type="date" value={dateTo} onChange={(e) => { setDatePreset('custom'); setDateTo(e.target.value); }} style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
          <button
            type="button"
            className={`btn btn-sm ${showAdvancedFilters ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setShowAdvancedFilters((v) => !v)}
          >
            Bộ lọc nâng cao
            {[platform !== 'all', levelFilter !== 'all', paymentStatus !== 'all', timeInJapan !== 'all', timePerspective !== 'contact_date'].filter(Boolean).length > 0
              ? ` (${[platform !== 'all', levelFilter !== 'all', paymentStatus !== 'all', timeInJapan !== 'all', timePerspective !== 'contact_date'].filter(Boolean).length})`
              : ''}
          </button>
        </div>

        {showAdvancedFilters && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 8, borderTop: '1px solid #e2e8f0' }}>
            <select aria-label={tx("Nền tảng", "BI Platform")} value={platform} onChange={(e) => { setPlatform(e.target.value); updateGlobalState({ platforms: e.target.value === 'all' ? ['meta', 'tiktok'] : [e.target.value as 'meta' | 'tiktok'] }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem', background: '#fff' }}>
              <option value="all">Nền tảng: Tất cả</option>
              <option value="meta">Meta Ads</option>
              <option value="tiktok">TikTok Ads</option>
            </select>
            <select aria-label={tx("Mốc thời gian", "Time Perspective")} value={timePerspective} onChange={(e) => { setTimePerspective(e.target.value); updateGlobalState({ timePerspective: e.target.value }); }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem', background: '#fff' }}>
              <option value="contact_date">Mốc thời gian: Ngày tạo C3</option>
              <option value="payment_date">Mốc thời gian: Ngày đóng tiền</option>
              <option value="cohort_contact_date">Mốc thời gian: Cohort C3</option>
              <option value="ad_spend_date">Mốc thời gian: Ngày chạy Ads</option>
              <option value="test_date">Mốc thời gian: Ngày test L4/L5</option>
            </select>
            <select aria-label={tx("Giai đoạn", "Funnel Stage")} value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem', background: '#fff' }}>
              <option value="all">{tx("Giai đoạn: Tất cả (L1–L8)", "Level: Tất cả (L1–L8)")}</option>
              <option value="l2">L2+ (Đúng đối tượng)</option>
              <option value="l4">L4+ (Lên lịch test)</option>
              <option value="l5">L5+ (Đã test)</option>
              <option value="l7">L7 (Đóng 1 phần)</option>
              <option value="l8">L8 (Đóng đủ học phí)</option>
            </select>
            <select aria-label={tx("Tình trạng thanh toán", "Payment Status")} value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem', background: '#fff' }}>
              <option value="all">Thanh toán: Tất cả</option>
              <option value="full">Đóng đủ (L8)</option>
              <option value="partial">Đóng 1 phần (L7)</option>
              <option value="paid_any">Đã có thanh toán</option>
              <option value="unpaid">Chưa đóng tiền</option>
            </select>
            <select aria-label={tx("Thời gian ở Nhật", "Time in Japan")} value={timeInJapan} onChange={(e) => setTimeInJapan(e.target.value)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem', background: '#fff' }}>
              <option value="all">Thời gian ở Nhật: Tất cả</option>
              <option value="under_3m_or_preparing">Dưới 3 tháng / Chuẩn bị qua</option>
              <option value="known_other">Trên 3 tháng (Đã xác định)</option>
              <option value="unknown">Chưa xác định</option>
            </select>
          </div>
        )}

        {(product !== 'all' || market !== 'all' || marketer !== 'all' || sale !== 'all' || platform !== 'all' || levelFilter !== 'all' || paymentStatus !== 'all' || timeInJapan !== 'all') && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: '0.75rem' }}>
            <span style={{ color: '#64748b' }}>Đang lọc:</span>
            {product !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setProduct('all')}>Sản phẩm: {product.toUpperCase()} ×</button>}
            {market !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setMarket('all')}>Thị trường: {market.toUpperCase()} ×</button>}
            {marketer !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setMarketer('all')}>Marketer: {marketer} ×</button>}
            {sale !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setSale('all')}>Sale: {sale} ×</button>}
            {platform !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setPlatform('all')}>Nền tảng: {platform.toUpperCase()} ×</button>}
            {levelFilter !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setLevelFilter('all')}>Level: {levelFilter.toUpperCase()} ×</button>}
            {paymentStatus !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setPaymentStatus('all')}>Thanh toán: {paymentStatus} ×</button>}
            {timeInJapan !== 'all' && <button type="button" className="v7-ctx-chip is-removable" onClick={() => setTimeInJapan('all')}>Ở Nhật: {timeInJapan} ×</button>}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setProduct('all'); setMarket('all'); setMarketer('all'); setSale('all');
                setPlatform('all'); setLevelFilter('all'); setPaymentStatus('all'); setTimeInJapan('all');
              }}
            >
              Xóa tất cả
            </button>
          </div>
        )}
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
              {tx('Chưa đồng bộ Google Sheets hoặc tệp EDURA.', 'Google Sheets or an EDURA workbook has not been synced yet.')} <Link href="/dashboard/marcom/sources" style={{ fontWeight: 700 }}>{t('nav.sources')}</Link>
            </div>
          )}

          <div className="v5-kpi-strip">
            {[
              ['spend', adsMetricLabel('spend', locale), summary.spend],
              ['reach', adsMetricLabel('reach', locale), summary.reach],
              ['clicks', adsMetricLabel('clicks', locale), summary.clicks],
              ['c3', 'C3 (Contact MKT)', summary.c3],
              ['cost_per_c3', 'Giá C3', summary.cost_per_c3],
              ['l4', 'L4 (Lên lịch test)', summary.l4],
              ['l8', 'L8 (Đóng đủ học phí)', summary.l8],
              ['collected_revenue', 'Học phí thực thu', summary.collected_revenue],
              ['pl_pct', 'Tỷ lệ PL', summary.pl_pct],
              ['business_roas', 'Business ROAS', summary.business_roas],
            ].map(([mk, lbl, val]) => (
              <div key={String(mk)} className="v5-kpi">
                <div className="v5-kpi-label">{String(lbl)}</div>
                <div className="v5-kpi-value">{formatMetricValue(String(mk), val as number | null, 'VND', locale)}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 16 }}>
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>Xu hướng học phí thực thu theo ngày</h2>
              <TrendLineChart series={dailySeries} metricKey="collected_revenue" currency="VND" height={230} />
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Phễu chuyển đổi Cohort (C3 → L8)</h2>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#64748b', background: '#f1f5f9', padding: '2px 8px', borderRadius: 999 }}>
                  Theo mốc C3
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {funnelSteps.map((st) => {
                  const pct = c3Total > 0 ? (st.count / c3Total) * 100 : 0;
                  return (
                    <div key={st.code}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 2 }}>
                        <span><strong>{st.code}</strong> · {st.label}</span>
                        <span><strong>{st.count.toLocaleString('vi-VN')}</strong> ({pct.toFixed(1)}%)</span>
                      </div>
                      <div style={{ height: 7, background: '#f1f5f9', borderRadius: 999, overflow: 'hidden' }}>
                        <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: st.code === 'L8' ? '#059669' : '#2563eb' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Product & Marketer summaries */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: 16 }}>
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Theo sản phẩm (Kaiwa &amp; JLPT)</h2>
              <table className="v5-table">
                <thead>
                  <tr><th>Sản phẩm</th><th className="is-num">C3</th><th className="is-num">L4</th><th className="is-num">L8</th><th className="is-num">Đã đóng tiền</th><th className="is-num">Thực thu</th></tr>
                </thead>
                <tbody>
                  {byProduct.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 16 }}>Không có dữ liệu</td></tr> : byProduct.map((p) => (
                    <tr key={String(p.product)}>
                      <td><strong>{String(p.product)}</strong></td>
                      <td className="is-num">{Number(p.c3 ?? 0).toLocaleString('vi-VN')}</td>
                      <td className="is-num">{Number(p.l4 ?? 0).toLocaleString('vi-VN')}</td>
                      <td className="is-num">{Number(p.l8 ?? 0).toLocaleString('vi-VN')}</td>
                      <td className="is-num">{Number(p.paid_any ?? 0).toLocaleString('vi-VN')}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', p.collected_revenue as number, 'VND', locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>{tx("Theo nhân viên tiếp thị", "Theo Marketer")}</h2>
              <table className="v5-table">
                <thead>
                  <tr><th>{tx("Nhân viên tiếp thị", "Marketer")}</th><th className="is-num">C3</th><th className="is-num">L2/C3</th><th className="is-num">L4</th><th className="is-num">L8</th><th className="is-num">Thực thu</th></tr>
                </thead>
                <tbody>
                  {byMarketer.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 16 }}>No data</td></tr> : byMarketer.map((m) => (
                    <tr key={String(m.marketer)}>
                      <td><strong>{String(m.marketer)}</strong></td>
                      <td className="is-num">{Number(m.c3 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{formatMetricValue('l2_per_c3', m.l2_per_c3 as number | null, 'VND', locale)}</td>
                      <td className="is-num">{Number(m.l4 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{Number(m.l8 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', m.collected_revenue as number, 'VND', locale)}</td>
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
            <h2 style={{ margin: 0, fontSize: '1rem' }}>{tx("Hiệu quả tiếp thị", "Marketing Performance Breakdown")}</h2>
            <select value={groupDim} onChange={(e) => setGroupDim(e.target.value)} style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}>
              <option value="marketer_code">{tx("Theo nhân viên tiếp thị", "Group by Marketer")}</option>
              <option value="channel">{tx("Theo kênh", "Group by Channel")}</option>
              <option value="product_code">{tx("Theo sản phẩm", "Group by Product")}</option>
              <option value="market_code">{tx("Theo thị trường", "Group by Market")}</option>
              <option value="tracking_raw">{tx("Theo mã theo dõi hoặc tên quảng cáo", "Group by Tracking / Ad Name")}</option>
            </select>
          </div>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>{tx("Nhóm", "Dimension")}</th><th className="is-num">C3</th><th className="is-num">L2</th><th className="is-num">L2/C3</th><th className="is-num">L4</th><th className="is-num">L5</th><th className="is-num">L8</th><th className="is-num">{tx("Đã đóng tiền", "Paid-Any")}</th><th className="is-num">{tx("Thực thu theo nhóm", "Cohort Rev")}</th><th className="is-num">{tx("Thực thu trong kỳ", "Period Rev")}</th>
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
                    <td className="is-num">{formatMetricValue('l2_per_c3', r.l2_per_c3 as number | null, 'VND', locale)}</td>
                    <td className="is-num">{Number(r.l4 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.l5 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.l8 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.paid_any ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.cohort_revenue as number, 'VND', locale)}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.collected_revenue as number, 'VND', locale)}</td>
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
            <h2 style={{ margin: 0, fontSize: '1rem' }}>{tx('Hiệu quả tư vấn', 'Sales performance')}</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
              {tx('Chi tiêu quảng cáo được theo dõi ở cấp nền tảng để tránh ghi trùng cho nhiều tư vấn viên.', 'Ad spend is tracked at platform level to avoid duplication across sales staff.')}
            </p>
          </div>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>{tx("Tư vấn viên", "Sale")}</th><th className="is-num">{tx("L1 (Tất cả)", "L1 (All)")}</th><th className="is-num">MKT C3</th><th className="is-num">{tx("Ngoài tiếp thị", "Non-MKT")}</th><th className="is-num">L2/L1</th><th className="is-num">L4</th><th className="is-num">L5/L4</th><th className="is-num">L7</th><th className="is-num">L8</th><th className="is-num">L8/L4</th><th className="is-num">{tx("Đã đóng tiền", "Paid-Any")}</th><th className="is-num">{tx("Thực thu theo nhóm", "Cohort Rev")}</th><th className="is-num">{tx("Thực thu trong kỳ", "Period Rev")}</th>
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
                    <td className="is-num">{formatMetricValue('ctr', r.l2_per_l1 as number | null, 'VND', locale)}</td>
                    <td className="is-num">{Number(r.l4 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('ctr', r.l5_per_l4 as number | null, 'VND', locale)}</td>
                    <td className="is-num">{Number(r.l7 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{Number(r.l8 ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('ctr', r.l8_per_l4 as number | null, 'VND', locale)}</td>
                    <td className="is-num">{Number(r.paid_any ?? 0).toLocaleString()}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.cohort_revenue as number, 'VND', locale)}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', r.period_revenue as number, 'VND', locale)}</td>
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
                    <tr><th>{tx("Nhóm", "Group")}</th><th className="is-num">{tx("Khách hàng", "Contacts")}</th><th className="is-num">{tx("Tỷ trọng", "Share")}</th><th className="is-num">L2 %</th><th className="is-num">L4 %</th><th className="is-num">L8 %</th></tr>
                  </thead>
                  <tbody>
                    {list.length === 0 ? <tr><td colSpan={6} style={{ textAlign: 'center', padding: 16, color: '#64748b' }}>No rows</td></tr> : list.map((item) => (
                      <tr key={String(item.group)}>
                        <td><strong>{String(item.group)}</strong></td>
                        <td className="is-num">{Number(item.contacts ?? 0).toLocaleString()}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.share as number | null, 'VND', locale)}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.l2_rate as number | null, 'VND', locale)}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.l4_rate as number | null, 'VND', locale)}</td>
                        <td className="is-num">{formatMetricValue('ctr', item.l8_rate as number | null, 'VND', locale)}</td>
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
            <h2 style={{ margin: '0 0 6px', fontSize: '1rem' }}>{tx("Chuyển đổi theo nhóm tuần (D1 / D7 / D14 / D30)", "Weekly Cohort Conversion Matrix (D1 / D7 / D14 / D30)")}</h2>
            <p style={{ margin: '0 0 10px', fontSize: '0.78rem', color: '#64748b' }}>
              {tx('Dấu — cho biết nhóm chưa đủ số ngày theo dõi.', '— means the cohort has not reached that observation day.')}
            </p>
            <div className="v5-table-wrap">
              <table className="v5-table">
                <thead>
                  <tr><th>{tx("Tuần tạo C3", "Cohort Week")}</th><th className="is-num">C3</th><th className="is-num">{tx("Đóng tiền D1", "D1 Paid %")}</th><th className="is-num">{tx("Đóng tiền D7", "D7 Paid %")}</th><th className="is-num">{tx("Đóng tiền D14", "D14 Paid %")}</th><th className="is-num">{tx("Đóng tiền D30", "D30 Paid %")}</th><th className="is-num">{tx("Thực thu D30", "D30 Revenue")}</th></tr>
                </thead>
                <tbody>
                  {((biData?.rows as Array<Record<string, unknown>>) ?? []).length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#64748b' }}>No cohorts in range.</td></tr>
                  ) : ((biData?.rows as Array<Record<string, unknown>>) ?? []).map((r) => (
                    <tr key={String(r.cohort)}>
                      <td><strong>{String(r.cohort)}</strong></td>
                      <td className="is-num">{Number(r.c3 ?? 0).toLocaleString()}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d1_paid_rate as number | null, 'VND', locale)}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d7_paid_rate as number | null, 'VND', locale)}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d14_paid_rate as number | null, 'VND', locale)}</td>
                      <td className="is-num">{formatMetricValue('ctr', r.d30_paid_rate as number | null, 'VND', locale)}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.d30_revenue as number | null, 'VND', locale)}</td>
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
                {formatMetricValue('collected_revenue', revData?.paymentDateTotal as number | null, 'VND', locale)}
              </div>
              <table className="v5-table">
                <thead><tr><th>{tx("Sản phẩm", "Product")}</th><th className="is-num">{tx("Giao dịch", "Txns")}</th><th className="is-num">{tx("Người đóng tiền", "Payers")}</th><th className="is-num">{tx("Số tiền", "Amount")}</th></tr></thead>
                <tbody>
                  {((revData?.byPaymentDate as Array<Record<string, unknown>>) ?? []).map((r) => (
                    <tr key={String(r.product)}>
                      <td><strong>{String(r.product)}</strong></td>
                      <td className="is-num">{Number(r.transactions ?? 0)}</td>
                      <td className="is-num">{Number(r.uniquePayers ?? 0)}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.amount as number, 'VND', locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: '0.94rem' }}>{tx("Học phí theo nhóm C3 tạo trong kỳ", "2. Revenue by Contact Cohort (Nhóm C3 tạo trong kỳ)")}</h3>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 10 }}>
                {formatMetricValue('collected_revenue', revData?.cohortTotal as number | null, 'VND', locale)}
              </div>
              <table className="v5-table">
                <thead><tr><th>{tx("Sản phẩm", "Product")}</th><th className="is-num">C3</th><th className="is-num">{tx("Đã đóng tiền", "Paid")}</th><th className="is-num">{tx("Số tiền", "Amount")}</th></tr></thead>
                <tbody>
                  {((revData?.byContactCohort as Array<Record<string, unknown>>) ?? []).map((r) => (
                    <tr key={String(r.product)}>
                      <td><strong>{String(r.product)}</strong></td>
                      <td className="is-num">{Number(r.c3 ?? 0)}</td>
                      <td className="is-num">{Number(r.paid_any ?? 0)}</td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.amount as number, 'VND', locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: '0.94rem' }}>3. Revenue by Mapped Ads</h3>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 4 }}>
                {formatMetricValue('collected_revenue', revData?.mappedAdsTotal as number | null, 'VND', locale)}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', marginBottom: 10 }}>
                Unmapped payment revenue: {formatMetricValue('collected_revenue', revData?.unmappedPaymentTotal as number | null, 'VND', locale)}
              </div>
              <table className="v5-table">
                <thead><tr><th>{tx("Quảng cáo / Mã theo dõi", "Ad / Tracking")}</th><th>{tx("Nền tảng", "Plat")}</th><th className="is-num">{tx("Số tiền", "Amount")}</th></tr></thead>
                <tbody>
                  {((revData?.byMappedAds as Array<Record<string, unknown>>) ?? []).slice(0, 8).map((r) => (
                    <tr key={String(r.entityId)}>
                      <td style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>{String(r.tracking)}</td>
                      <td><PlatformBadge platform={r.provider as string | null} /></td>
                      <td className="is-num">{formatMetricValue('collected_revenue', r.amount as number, 'VND', locale)}</td>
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
