'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DATE_PRESETS,
  METRIC_MAP,
  REQUIRED_ADS_METRICS,
  formatMetricValue,
  resolveDatePreset,
  type AdsPlatform,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import { useLocale } from '@/lib/i18n/vi';
import { adsMetricLabel } from '@/lib/i18n/ads';
import type { V5AdsRow, V5QueryResponse } from '@/lib/marcom-v5';
import { PlatformBadge, StatusBadge } from '@/components/v5/ads-ui-primitives';
import { viDate } from '@/lib/cloud/business-report';
import { ViDateInput } from '@/components/v5/vi-date-input';

const COMPARE_METRICS = [
  ...REQUIRED_ADS_METRICS, 'impressions', 'ctr', 'cpc', 'cpm',
  'conversions', 'cpa', 'attributed_revenue', 'business_roas', 'video_views', 'thruplay',
  'hook_rate', 'hold_rate', 'likes', 'comments', 'shares',
] as const;

const ROAS_FORMULA = 'Doanh thu thực thu gán cho quảng cáo / Chi phí của cùng quảng cáo trong kỳ';

export function CreativesClient({
  initialData,
  initialFrom,
  initialTo,
}: {
  initialData: V5QueryResponse | null;
  initialFrom: string;
  initialTo: string;
}) {
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const { locale, t, text: tx } = useLocale();
  const [platform, setPlatform] = useState<'all' | AdsPlatform>('all');
  const [accountId, setAccountId] = useState('');
  const [formatFilter, setFormatFilter] = useState('');
  const [datePreset, setDatePreset] = useState<DatePresetKey>('30d');
  const [dateFrom, setDateFrom] = useState(initialFrom);
  const [dateTo, setDateTo] = useState(initialTo);
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState('spend');
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const [data, setData] = useState<V5QueryResponse | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCreatives = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const conditions = formatFilter
        ? [{ id: 'fmt', field: 'ad_format', operator: 'contains', value: formatFilter }]
        : [];
      const res = await fetch('/api/marcom/v5/query', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityLevel: 'ad',
          includeCreativeDetails: true,
          platforms: platform === 'all' ? ['meta', 'tiktok'] : [platform],
          accountIds: accountId ? [accountId] : [],
          dateRange: { from: dateFrom, to: dateTo },
          groupBy: 'entity',
          search: search.trim(),
          filters: { logic: 'AND', conditions },
          sort: { field: sortField, direction: 'desc' },
          pagination: { page: 1, pageSize: 100 },
        }),
      });
      const body = (await res.json()) as V5QueryResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Failed to load creatives (${res.status})`);
      if (!signal.aborted) setData(body);
    } catch (err) {
      if (!signal.aborted) setError(err instanceof Error ? err.message : tx("Không tải được mẫu quảng cáo.", "Failed to load creatives."));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [platform, accountId, formatFilter, dateFrom, dateTo, search, sortField]);

  useEffect(() => {
    const controller = new AbortController();
    const t = setTimeout(() => {
      void loadCreatives(controller.signal);
    }, 180);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [loadCreatives]);

  const rows = data?.rows ?? [];
  const accounts = data?.availableAccounts ?? [];
  const comparedRows: V5AdsRow[] = rows.filter((r) => compareIds.includes(`${r.provider}:${r.entity_id}`));

  const toggleCompare = (key: string) => {
    setCompareIds((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 4) return [...prev.slice(1), key];
      return [...prev, key];
    });
  };

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>{t('nav.creatives')}</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            {tx("So sánh hiệu quả của tối đa 4 mẫu quảng cáo trên Meta và TikTok.", "Compare up to 4 Meta and TikTok creatives.")}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className={`btn btn-sm ${viewMode === 'grid' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setViewMode('grid')}>
            Dạng lưới
          </button>
          <button type="button" className={`btn btn-sm ${viewMode === 'table' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setViewMode('table')}>
            Dạng bảng
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="v5-toolbar">
        <div className="v5-toolbar-group">
          <select
            aria-label={tx("Nền tảng của mẫu quảng cáo", "Creative platform")}
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value as 'all' | AdsPlatform);
              setAccountId('');
            }}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="all">{tx("Tất cả nền tảng", "All Platforms")}</option>
            <option value="meta">Meta Ads</option>
            <option value="tiktok">TikTok Ads</option>
          </select>

          <select
            aria-label={tx("Tài khoản của mẫu quảng cáo", "Creative account")}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff', maxWidth: 210 }}
          >
            <option value="">{tx("Tất cả tài khoản", "All Accounts")}</option>
            {accounts
              .filter((a) => platform === 'all' || a.provider === platform)
              .map((a) => (
                <option key={`${a.provider}:${a.account_id}`} value={a.account_id}>
                  [{a.provider}] {a.name}
                </option>
              ))}
          </select>

          <select
            aria-label={tx("Định dạng mẫu quảng cáo", "Creative format")}
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="">{tx("Tất cả định dạng", "All Formats")}</option>
            <option value="VIDEO">Video</option>
            <option value="IMAGE">{tx("Hình ảnh", "Image")}</option>
            <option value="CAROUSEL">{tx("Ảnh xoay vòng", "Carousel")}</option>
          </select>

          <select
            aria-label={tx("Khoảng ngày của mẫu quảng cáo", "Creative date preset")}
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
            {DATE_PRESETS.map((dp) => (
              <option key={dp.key} value={dp.key}>{t('date.' + dp.key, dp.label)}</option>
            ))}
          </select>

          {datePreset === 'custom' ? (
            <div className="v5-date-pair">
              <ViDateInput ariaLabel={tx("Ngày bắt đầu", "Creative date from")} value={dateFrom} onChange={(iso) => { setDatePreset('custom'); setDateFrom(iso); }} />
              <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
              <ViDateInput ariaLabel={tx("Ngày kết thúc", "Creative date to")} value={dateTo} onChange={(iso) => { setDatePreset('custom'); setDateTo(iso); }} />
            </div>
          ) : (
            <button type="button" className="ufb-date-caption" title="Bấm để chuyển sang Tùy chọn ngày" onClick={() => setDatePreset('custom')}>
              {viDate(dateFrom)} – {viDate(dateTo)}
            </button>
          )}

          <select
            aria-label={tx("Sắp xếp mẫu quảng cáo", "Sort creatives")}
            value={sortField}
            onChange={(e) => setSortField(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="spend">{tx("Chi tiêu cao nhất", "Sort: Highest Spend")}</option>
            <option value="impressions">{tx("Lượt hiển thị cao nhất", "Sort: Impressions")}</option>
            <option value="ctr">{tx("CTR cao nhất", "Sort: Highest CTR")}</option>
            <option value="conversions">{tx("Chuyển đổi cao nhất", "Sort: Conversions")}</option>
            <option value="business_roas">{tx("ROAS thực thu cao nhất", "Sort: Collected ROAS")}</option>
            <option value="hook_rate">{tx("Tỷ lệ xem mở đầu cao nhất", "Sort: Hook Rate")}</option>
          </select>
        </div>

        <input
          type="search"
          placeholder={tx("Tìm tên, nội dung hoặc mã mẫu quảng cáo…", "Search creative title, copy, ID...")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ marginLeft: 'auto', minWidth: 210, padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
        />
      </div>

      {error && (
        <div role="alert" style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      {/* Side-by-Side Comparison Panel */}
      {comparedRows.length >= 2 && (
        <section style={{ background: '#fff', border: '1px solid #93c5fd', borderRadius: 10, padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ fontSize: '0.92rem' }}>{tx('So sánh mẫu quảng cáo', 'Creative comparison')} ({comparedRows.length}/4)</strong>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCompareIds([])}>
              {tx("Bỏ chọn tất cả", "Clear comparison")}
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="v5-table" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th>{tx("Chỉ số", "Metric")}</th>
                  {comparedRows.map((r) => (
                    <th key={`${r.provider}:${r.entity_id}`} className="is-num">
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                        <span>{r.name.slice(0, 34)}</span>
                        <PlatformBadge platform={r.provider} />
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPARE_METRICS.map((mk) => (
                  <tr key={mk}>
                    <td title={mk === 'business_roas' ? ROAS_FORMULA : undefined}>
                      <strong>{mk === 'attributed_revenue' ? 'Doanh thu thực thu' : adsMetricLabel(mk, locale)}</strong>
                    </td>
                    {comparedRows.map((r) => (
                      <td key={`${r.provider}:${r.entity_id}:${mk}`} className="is-num">
                        {formatMetricValue(mk === 'attributed_revenue' ? 'collected_revenue' : mk, r[mk] as number | null | undefined, r.currency, locale)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Main Grid or Table */}
      {rows.length === 0 ? (
        <div style={{ padding: 36, textAlign: 'center', background: '#fff', border: '1px dashed #cbd5e1', borderRadius: 10, color: '#64748b' }}>
          {loading
            ? tx("Đang tải mẫu quảng cáo…", "Loading creatives from PostgreSQL...")
            : tx("Chưa có mẫu quảng cáo trong khoảng ngày đã chọn.", "No creative rows persisted yet for this date range. Open Data Sync and run a sync to populate ad & creative performance.")}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="v5-creative-grid">
          {rows.map((cr) => {
            const key = `${cr.provider}:${cr.entity_id}`;
            const isCompared = compareIds.includes(key);
            return (
              <article key={key} className="v5-creative-card" data-selected={isCompared ? 'true' : undefined}>
                {cr.thumbnail_url ? (
                  <div className="v5-creative-thumb">
                    <img src={cr.thumbnail_url} alt={cr.name} />
                  </div>
                ) : (
                  <div className="creative-no-thumb-bar">
                    <span><strong>{cr.ad_format ?? 'Mẫu quảng cáo'}</strong> · Chưa có ảnh xem trước</span>
                    <StatusBadge status={cr.status} />
                  </div>
                )}
                <div className="v5-creative-body">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <PlatformBadge platform={cr.provider} />
                    {cr.thumbnail_url && <StatusBadge status={cr.status} />}
                  </div>
                  <div className="creative-copy-clamp" title={cr.name} style={{ fontWeight: 700, fontSize: '0.86rem', color: '#0f172a' }}>
                    {cr.name}
                  </div>
                  {cr.creative_body && (
                    <p style={{ margin: 0, fontSize: '0.76rem', color: '#475569', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {cr.creative_body}
                    </p>
                  )}
                  <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                    {cr.account_name} · {cr.entity_id}
                    {cr.creative_cta ? ` · CTA: ${cr.creative_cta}` : ''}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 4, paddingTop: 8, borderTop: '1px solid #f1f5f9', fontSize: '0.76rem' }}>
                    {REQUIRED_ADS_METRICS.map((key) => (
                      <div key={key} title={METRIC_MAP[key]?.description}>
                        <div style={{ color: '#64748b', fontSize: '0.68rem' }}>{adsMetricLabel(key, locale)}</div>
                        <strong>{formatMetricValue(key, cr[key] as number | null, cr.currency, locale)}</strong>
                      </div>
                    ))}
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>CTR</div>
                      <strong>{formatMetricValue('ctr', cr.ctr as number | null, cr.currency, locale)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>{tx("Chuyển đổi", "Conv.")}</div>
                      <strong>{formatMetricValue('conversions', cr.conversions as number | null, cr.currency, locale)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>CPA</div>
                      <strong>{formatMetricValue('cpa', cr.cpa as number | null, cr.currency, locale)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>Hook %</div>
                      <strong>{formatMetricValue('hook_rate', cr.hook_rate as number | null, cr.currency, locale)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>Doanh thu thực thu</div>
                      <strong>{formatMetricValue('collected_revenue', cr.attributed_revenue as number | null, cr.currency, locale)}</strong>
                    </div>
                    <div title={ROAS_FORMULA}>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>ROAS thực thu</div>
                      <strong>{formatMetricValue('business_roas', cr.business_roas as number | null, cr.currency, locale)}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', cursor: 'pointer', color: isCompared ? '#1d4ed8' : '#475569', fontWeight: isCompared ? 600 : 400 }}>
                      <input type="checkbox" checked={isCompared} onChange={() => toggleCompare(key)} />
                      {tx('So sánh', 'Compare')} ({compareIds.length}/4)
                    </label>
                    {cr.landing_page_url && (
                      <a href={cr.landing_page_url} target="_blank" rel="noreferrer" style={{ fontSize: '0.75rem', color: '#2563eb' }}>
                        {tx("Trang đích ↗", "Destination ↗")}
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="v5-table-wrap">
          <table className="v5-table">
            <thead>
              <tr>
                <th>{tx("So sánh", "Compare")}</th>
                <th>{tx("Mẫu quảng cáo", "Creative")}</th>
                <th>{tx("Nền tảng", "Platform")}</th>
                <th>{tx("Định dạng", "Format")}</th>
                {REQUIRED_ADS_METRICS.map((key) => (
                  <th key={key} className="is-num" title={METRIC_MAP[key]?.description}>{adsMetricLabel(key, locale)}</th>
                ))}
                <th className="is-num">Hiển thị</th>
                <th className="is-num">CTR</th>
                <th className="is-num">{tx("Chuyển đổi", "Conv.")}</th>
                <th className="is-num">CPA</th>
                <th className="is-num">Hook %</th>
                <th className="is-num">Doanh thu thực thu</th>
                <th className="is-num" title={ROAS_FORMULA}>ROAS thực thu</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((cr) => {
                const key = `${cr.provider}:${cr.entity_id}`;
                return (
                  <tr key={key}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={tx('So sánh', 'Compare') + ' ' + cr.name}
                        checked={compareIds.includes(key)}
                        onChange={() => toggleCompare(key)}
                      />
                    </td>
                    <td>
                      <strong>{cr.name}</strong>
                      <div style={{ fontSize: '0.7rem', color: '#64748b' }}>ID: {cr.entity_id} · {cr.account_name}</div>
                    </td>
                    <td><PlatformBadge platform={cr.provider} /></td>
                    <td>{cr.ad_format ?? '—'}</td>
                    {REQUIRED_ADS_METRICS.map((key) => (
                      <td key={key} className="is-num">{formatMetricValue(key, cr[key] as number | null, cr.currency, locale)}</td>
                    ))}
                    <td className="is-num">{formatMetricValue('impressions', cr.impressions as number | null, cr.currency, locale)}</td>
                    <td className="is-num">{formatMetricValue('ctr', cr.ctr as number | null, cr.currency, locale)}</td>
                    <td className="is-num">{formatMetricValue('conversions', cr.conversions as number | null, cr.currency, locale)}</td>
                    <td className="is-num">{formatMetricValue('cpa', cr.cpa as number | null, cr.currency, locale)}</td>
                    <td className="is-num">{formatMetricValue('hook_rate', cr.hook_rate as number | null, cr.currency, locale)}</td>
                    <td className="is-num">{formatMetricValue('collected_revenue', cr.attributed_revenue as number | null, cr.currency, locale)}</td>
                    <td className="is-num">{formatMetricValue('business_roas', cr.business_roas as number | null, cr.currency, locale)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
