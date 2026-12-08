'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DATE_PRESETS,
  METRIC_MAP,
  formatMetricValue,
  resolveDatePreset,
  type AdsPlatform,
  type DatePresetKey,
} from '@/lib/cloud/ads-metric-catalog';
import type { V5AdsRow, V5QueryResponse } from '@/lib/marcom-v5';
import { PlatformBadge, StatusBadge } from '@/components/v5/ads-ui-primitives';
import { AskAiButton } from '@/components/v7/global-copilot';

const COMPARE_METRICS = [
  'spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm',
  'conversions', 'cpa', 'roas', 'video_views', 'thruplay',
  'hook_rate', 'hold_rate', 'likes', 'comments', 'shares',
] as const;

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

  const loadCreatives = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const conditions = formatFilter
        ? [{ id: 'fmt', field: 'ad_format', operator: 'contains', value: formatFilter }]
        : [];
      const res = await fetch('/api/marcom/v5/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityLevel: 'creative',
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
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load creatives.');
    } finally {
      setLoading(false);
    }
  }, [platform, accountId, formatFilter, dateFrom, dateTo, search, sortField]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadCreatives();
    }, 180);
    return () => clearTimeout(t);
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
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Phân tích Nội dung Quảng cáo (Creative Analytics)</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Đánh giá hiệu quả mẫu quảng cáo trên Meta &amp; TikTok, tỷ lệ giữ chân video Hook/Hold và so sánh song song tối đa 4 Creative
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <AskAiButton
            label="Hỏi AI về Creative"
            prompt={`Phân tích hiệu quả các mẫu nội dung (Creative) hàng đầu và nhận diện dấu hiệu mệt mỏi creative (CTR/Hook giảm) trong khoảng ${dateFrom} đến ${dateTo}.`}
          />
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
            aria-label="Creative platform"
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value as 'all' | AdsPlatform);
              setAccountId('');
            }}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="all">All Platforms</option>
            <option value="meta">Meta Ads</option>
            <option value="tiktok">TikTok Ads</option>
          </select>

          <select
            aria-label="Creative account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff', maxWidth: 210 }}
          >
            <option value="">All Accounts</option>
            {accounts
              .filter((a) => platform === 'all' || a.provider === platform)
              .map((a) => (
                <option key={`${a.provider}:${a.account_id}`} value={a.account_id}>
                  [{a.provider}] {a.name}
                </option>
              ))}
          </select>

          <select
            aria-label="Creative format"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="">All Formats</option>
            <option value="VIDEO">Video</option>
            <option value="IMAGE">Image</option>
            <option value="CAROUSEL">Carousel</option>
          </select>

          <select
            aria-label="Creative date preset"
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
              <option key={dp.key} value={dp.key}>{dp.label}</option>
            ))}
          </select>

          {datePreset === 'custom' && (
            <>
              <input
                type="date"
                aria-label="Creative date from"
                value={dateFrom}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateFrom(e.target.value);
                }}
                style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
              <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
              <input
                type="date"
                aria-label="Creative date to"
                value={dateTo}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateTo(e.target.value);
                }}
                style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
            </>
          )}

          <select
            aria-label="Sort creatives"
            value={sortField}
            onChange={(e) => setSortField(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="spend">Sort: Highest Spend</option>
            <option value="impressions">Sort: Impressions</option>
            <option value="ctr">Sort: Highest CTR</option>
            <option value="conversions">Sort: Conversions</option>
            <option value="roas">Sort: Platform ROAS</option>
            <option value="hook_rate">Sort: Hook Rate</option>
          </select>
        </div>

        <input
          type="search"
          placeholder="Search creative title, copy, ID..."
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
            <strong style={{ fontSize: '0.92rem' }}>Side-by-Side Creative Comparison ({comparedRows.length} selected)</strong>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCompareIds([])}>
              Clear comparison
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="v5-table" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th>Metric</th>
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
                    <td><strong>{METRIC_MAP[mk]?.label ?? mk}</strong></td>
                    {comparedRows.map((r) => (
                      <td key={`${r.provider}:${r.entity_id}:${mk}`} className="is-num">
                        {formatMetricValue(mk, r[mk] as number | null | undefined, r.currency)}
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
            ? 'Loading creatives from PostgreSQL...'
            : 'No creative rows persisted yet for this date range. Open Data Sync and run a sync to populate ad & creative performance.'}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="v5-creative-grid">
          {rows.map((cr) => {
            const key = `${cr.provider}:${cr.entity_id}`;
            const isCompared = compareIds.includes(key);
            return (
              <article key={key} className="v5-creative-card" data-selected={isCompared ? 'true' : undefined}>
                <div className="v5-creative-thumb">
                  {cr.thumbnail_url ? (
                    <img src={cr.thumbnail_url} alt={cr.name} />
                  ) : (
                    <div style={{ padding: 14, textAlign: 'center', fontSize: '0.78rem', color: '#94a3b8' }}>
                      <div style={{ fontWeight: 700, color: '#e2e8f0', marginBottom: 4 }}>{cr.ad_format ?? 'AD CREATIVE'}</div>
                      Preview media not returned by provider API
                    </div>
                  )}
                </div>
                <div className="v5-creative-body">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <PlatformBadge platform={cr.provider} />
                    <StatusBadge status={cr.status} />
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a', lineHeight: 1.3 }}>
                    {cr.name}
                  </div>
                  {cr.creative_body && (
                    <p style={{ margin: 0, fontSize: '0.76rem', color: '#475569', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {cr.creative_body}
                    </p>
                  )}
                  <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                    {cr.account_name} · {cr.associated_ads_count ?? 1} ad(s)
                    {cr.creative_cta ? ` · CTA: ${cr.creative_cta}` : ''}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 4, paddingTop: 8, borderTop: '1px solid #f1f5f9', fontSize: '0.76rem' }}>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>Spend</div>
                      <strong>{formatMetricValue('spend', cr.spend as number | null, cr.currency)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>CTR</div>
                      <strong>{formatMetricValue('ctr', cr.ctr as number | null, cr.currency)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>Conv.</div>
                      <strong>{formatMetricValue('conversions', cr.conversions as number | null, cr.currency)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>CPA</div>
                      <strong>{formatMetricValue('cpa', cr.cpa as number | null, cr.currency)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>Hook %</div>
                      <strong>{formatMetricValue('hook_rate', cr.hook_rate as number | null, cr.currency)}</strong>
                    </div>
                    <div>
                      <div style={{ color: '#64748b', fontSize: '0.68rem' }}>ROAS</div>
                      <strong>{formatMetricValue('roas', cr.roas as number | null, cr.currency)}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', cursor: 'pointer', color: isCompared ? '#1d4ed8' : '#475569', fontWeight: isCompared ? 600 : 400 }}>
                      <input type="checkbox" checked={isCompared} onChange={() => toggleCompare(key)} />
                      Compare ({compareIds.length}/4)
                    </label>
                    {cr.landing_page_url && (
                      <a href={cr.landing_page_url} target="_blank" rel="noreferrer" style={{ fontSize: '0.75rem', color: '#2563eb' }}>
                        Destination ↗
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
                <th>Compare</th>
                <th>Creative</th>
                <th>Platform</th>
                <th>Format</th>
                <th className="is-num">Ads</th>
                <th className="is-num">Spend</th>
                <th className="is-num">Impr.</th>
                <th className="is-num">CTR</th>
                <th className="is-num">Conv.</th>
                <th className="is-num">CPA</th>
                <th className="is-num">Hook %</th>
                <th className="is-num">ROAS</th>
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
                        aria-label={`Compare ${cr.name}`}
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
                    <td className="is-num">{cr.associated_ads_count ?? 1}</td>
                    <td className="is-num">{formatMetricValue('spend', cr.spend as number | null, cr.currency)}</td>
                    <td className="is-num">{formatMetricValue('impressions', cr.impressions as number | null, cr.currency)}</td>
                    <td className="is-num">{formatMetricValue('ctr', cr.ctr as number | null, cr.currency)}</td>
                    <td className="is-num">{formatMetricValue('conversions', cr.conversions as number | null, cr.currency)}</td>
                    <td className="is-num">{formatMetricValue('cpa', cr.cpa as number | null, cr.currency)}</td>
                    <td className="is-num">{formatMetricValue('hook_rate', cr.hook_rate as number | null, cr.currency)}</td>
                    <td className="is-num">{formatMetricValue('roas', cr.roas as number | null, cr.currency)}</td>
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
