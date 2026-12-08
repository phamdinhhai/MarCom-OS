'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BREAKDOWN_CATALOG,
  DATE_PRESETS,
  DEFAULT_COLUMN_PRESETS,
  METRIC_MAP,
  formatMetricValue,
  resolveComparisonRange,
  resolveDatePreset,
  type AdsEntityLevel,
  type AdsPlatform,
  type BreakdownKey,
  type ComparisonMode,
  type DatePresetKey,
  type FilterCondition,
} from '@/lib/cloud/ads-metric-catalog';
import type { V5QueryResponse, V5SavedReport } from '@/lib/marcom-v5';
import {
  ColumnSelectorModal,
  ComparisonBarChart,
  FilterBuilderPanel,
  PlatformBadge,
  TrendLineChart,
} from '@/components/v5/ads-ui-primitives';

interface ReportConfigState {
  entityLevel: AdsEntityLevel;
  platforms: AdsPlatform[];
  accountIds: string[];
  groupBy: BreakdownKey;
  datePreset: DatePresetKey;
  dateFrom: string;
  dateTo: string;
  compareMode: ComparisonMode;
  columns: string[];
  filterLogic: 'AND' | 'OR';
  filterConditions: FilterCondition[];
  viz: 'table' | 'line' | 'bar';
  chartMetric: string;
  sortField: string;
  sortDir: 'asc' | 'desc';
}

const STARTER_TEMPLATES: Array<{ name: string; description: string; patch: Partial<ReportConfigState> }> = [
  {
    name: 'Platform Performance Summary',
    description: 'Meta Ads vs TikTok Ads spend, traffic, conversions & CPA',
    patch: {
      entityLevel: 'account',
      groupBy: 'platform',
      viz: 'bar',
      chartMetric: 'spend',
      columns: DEFAULT_COLUMN_PRESETS[0]!.columns,
    },
  },
  {
    name: 'Daily Spend & Conversions Trend',
    description: 'Day-by-day blended performance across connected accounts',
    patch: {
      entityLevel: 'account',
      groupBy: 'date',
      viz: 'line',
      chartMetric: 'spend',
      columns: ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'conversions', 'cpa', 'roas'],
    },
  },
  {
    name: 'Top Campaigns Efficiency',
    description: 'Campaign breakdown sorted by spend with conversion funnel metrics',
    patch: {
      entityLevel: 'campaign',
      groupBy: 'none',
      viz: 'table',
      columns: DEFAULT_COLUMN_PRESETS[1]!.columns,
    },
  },
  {
    name: 'Creative Video Retention Funnel',
    description: 'Ad & creative video plays, hook rate, hold rate & social engagement',
    patch: {
      entityLevel: 'creative',
      groupBy: 'none',
      viz: 'table',
      columns: DEFAULT_COLUMN_PRESETS[3]!.columns,
    },
  },
];

export function ReportsBuilderClient({
  initialSavedReports,
  initialData,
  initialFrom,
  initialTo,
}: {
  initialSavedReports: V5SavedReport[];
  initialData: V5QueryResponse | null;
  initialFrom: string;
  initialTo: string;
}) {
  const [savedReports, setSavedReports] = useState<V5SavedReport[]>(initialSavedReports);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [reportName, setReportName] = useState('Untitled Ads Report');
  const [reportDesc, setReportDesc] = useState('');

  const [cfg, setCfg] = useState<ReportConfigState>({
    entityLevel: 'campaign',
    platforms: ['meta', 'tiktok'],
    accountIds: [],
    groupBy: 'none',
    datePreset: '30d',
    dateFrom: initialFrom,
    dateTo: initialTo,
    compareMode: 'none',
    columns: DEFAULT_COLUMN_PRESETS[0]!.columns,
    filterLogic: 'AND',
    filterConditions: [],
    viz: 'table',
    chartMetric: 'spend',
    sortField: 'spend',
    sortDir: 'desc',
  });

  const [showColumns, setShowColumns] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [data, setData] = useState<V5QueryResponse | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const compareRange = useMemo(
    () => resolveComparisonRange(cfg.dateFrom, cfg.dateTo, cfg.compareMode),
    [cfg.dateFrom, cfg.dateTo, cfg.compareMode],
  );

  const runReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v5/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityLevel: cfg.entityLevel,
          platforms: cfg.platforms,
          accountIds: cfg.accountIds,
          dateRange: { from: cfg.dateFrom, to: cfg.dateTo },
          compareRange,
          groupBy: cfg.groupBy === 'none' ? 'entity' : cfg.groupBy,
          filters: { logic: cfg.filterLogic, conditions: cfg.filterConditions },
          sort: { field: cfg.sortField, direction: cfg.sortDir },
          pagination: { page: 1, pageSize: 100 },
        }),
      });
      const body = (await res.json()) as V5QueryResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Query failed (${res.status})`);
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report query failed.');
    } finally {
      setLoading(false);
    }
  }, [cfg, compareRange]);

  useEffect(() => {
    const t = setTimeout(() => {
      void runReport();
    }, 180);
    return () => clearTimeout(t);
  }, [runReport]);

  const handleSave = async () => {
    if (!reportName.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/marcom/v5/saved-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeReportId,
          reportKind: 'report',
          name: reportName.trim(),
          description: reportDesc.trim(),
          config: cfg,
        }),
      });
      const saved = (await res.json()) as V5SavedReport & { error?: string };
      if (!res.ok) throw new Error(saved.error ?? 'Failed to save report.');
      setActiveReportId(saved.id);
      setSavedReports((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
      setNotice(`Saved "${saved.name}" to PostgreSQL.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch('/api/marcom/v5/saved-reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id }),
    });
    if (res.ok) {
      setSavedReports((prev) => prev.filter((r) => r.id !== id));
      if (activeReportId === id) setActiveReportId(null);
    }
  };

  const loadSaved = (rep: V5SavedReport) => {
    setActiveReportId(rep.id);
    setReportName(rep.name);
    setReportDesc(rep.description ?? '');
    const c = rep.config as Partial<ReportConfigState>;
    setCfg((prev) => ({
      ...prev,
      ...c,
      platforms: Array.isArray(c.platforms) && c.platforms.length > 0 ? c.platforms : prev.platforms,
      columns: Array.isArray(c.columns) && c.columns.length > 0 ? c.columns : prev.columns,
    }));
    setNotice(`Loaded saved report "${rep.name}".`);
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExporting(format);
    setError(null);
    try {
      const baseCols =
        cfg.groupBy === 'date' || cfg.groupBy === 'week' || cfg.groupBy === 'month'
          ? ['report_date']
          : cfg.groupBy === 'platform'
            ? ['provider']
            : cfg.groupBy !== 'none' && cfg.groupBy !== 'account'
              ? ['provider', 'breakdown_value']
              : ['provider', 'account_name', 'entity_id', 'name', 'status', 'currency'];
      const res = await fetch('/api/marcom/v5/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityLevel: cfg.entityLevel,
          platforms: cfg.platforms,
          accountIds: cfg.accountIds,
          dateRange: { from: cfg.dateFrom, to: cfg.dateTo },
          compareRange,
          groupBy: cfg.groupBy === 'none' ? 'entity' : cfg.groupBy,
          filters: { logic: cfg.filterLogic, conditions: cfg.filterConditions },
          sort: { field: cfg.sortField, direction: cfg.sortDir },
          format,
          columns: [...baseCols, ...cfg.columns],
          title: reportName.trim() || 'MarCom OS Custom Report',
        }),
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(reportName.trim() || 'marcom-report').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const rows = data?.rows ?? [];
  const totals = data?.totals ?? {};
  const currency = typeof totals.currency === 'string' ? totals.currency : 'VND';
  const accounts = data?.availableAccounts ?? [];

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Custom Reports &amp; Saved Views</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Build ad-hoc cross-platform reports, save reusable views to PostgreSQL, and export complete CSV or Excel (.xlsx) files
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('csv')}>
            {exporting === 'csv' ? 'Exporting...' : 'Export CSV'}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('xlsx')}>
            {exporting === 'xlsx' ? 'Exporting...' : 'Export XLSX'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Saving...' : activeReportId ? 'Update Saved Report' : 'Save Report'}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '260px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        {/* Left Sidebar: Saved Reports & Templates */}
        <aside style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: '0.82rem' }}>Saved Reports ({savedReports.length})</strong>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setActiveReportId(null);
                  setReportName('New Custom Report');
                  setReportDesc('');
                }}
              >
                + New
              </button>
            </div>
            {savedReports.length === 0 ? (
              <p style={{ fontSize: '0.78rem', color: '#64748b', margin: 0 }}>
                No saved reports yet. Configure a view and click &ldquo;Save Report&rdquo;.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {savedReports.map((rep) => (
                  <div
                    key={rep.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: `1px solid ${activeReportId === rep.id ? '#93c5fd' : '#e2e8f0'}`,
                      background: activeReportId === rep.id ? '#eff6ff' : '#f8fafc',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => loadSaved(rep)}
                      style={{ background: 'none', border: 'none', textAlign: 'left', padding: 0, cursor: 'pointer', flex: 1 }}
                    >
                      <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#0f172a' }}>{rep.name}</div>
                      {rep.description && <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{rep.description}</div>}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Delete saved report"
                      onClick={() => void handleDelete(rep.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
            <strong style={{ fontSize: '0.82rem', display: 'block', marginBottom: 8 }}>Quick Templates</strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.name}
                  type="button"
                  onClick={() => {
                    setActiveReportId(null);
                    setReportName(tpl.name);
                    setReportDesc(tpl.description);
                    setCfg((prev) => ({ ...prev, ...tpl.patch }));
                  }}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    background: '#fff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1e293b' }}>{tpl.name}</div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: 2 }}>{tpl.description}</div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Main Area: Builder + Output */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          {/* Report Identity & Query Config */}
          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 10 }}>
              <input
                type="text"
                aria-label="Report title"
                value={reportName}
                onChange={(e) => setReportName(e.target.value)}
                placeholder="Report name"
                style={{ padding: '7px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontWeight: 600, fontSize: '0.9rem' }}
              />
              <input
                type="text"
                aria-label="Report description"
                value={reportDesc}
                onChange={(e) => setReportDesc(e.target.value)}
                placeholder="Short description (optional)"
                style={{ padding: '7px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <select
                aria-label="Report platforms"
                value={cfg.platforms.length === 2 ? 'all' : cfg.platforms[0]}
                onChange={(e) =>
                  setCfg((p) => ({
                    ...p,
                    platforms: e.target.value === 'all' ? ['meta', 'tiktok'] : [e.target.value as AdsPlatform],
                    accountIds: [],
                  }))
                }
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                <option value="all">Meta + TikTok</option>
                <option value="meta">Meta Ads</option>
                <option value="tiktok">TikTok Ads</option>
              </select>

              <select
                aria-label="Report account"
                value={cfg.accountIds[0] ?? ''}
                onChange={(e) => setCfg((p) => ({ ...p, accountIds: e.target.value ? [e.target.value] : [] }))}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', maxWidth: 200 }}
              >
                <option value="">All Accounts</option>
                {accounts.map((a) => (
                  <option key={`${a.provider}:${a.account_id}`} value={a.account_id}>
                    [{a.provider}] {a.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Report entity level"
                value={cfg.entityLevel}
                onChange={(e) => setCfg((p) => ({ ...p, entityLevel: e.target.value as AdsEntityLevel }))}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                <option value="account">Level: Accounts</option>
                <option value="campaign">Level: Campaigns</option>
                <option value="adset">Level: Ad Sets / Groups</option>
                <option value="ad">Level: Ads</option>
                <option value="creative">Level: Creatives</option>
              </select>

              <select
                aria-label="Report group by"
                value={cfg.groupBy}
                onChange={(e) => setCfg((p) => ({ ...p, groupBy: e.target.value as BreakdownKey }))}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                {BREAKDOWN_CATALOG.map((b) => (
                  <option key={b.key} value={b.key}>Group: {b.label}</option>
                ))}
              </select>

              <select
                aria-label="Report date preset"
                value={cfg.datePreset}
                onChange={(e) => {
                  const preset = e.target.value as DatePresetKey;
                  if (preset === 'custom') {
                    setCfg((p) => ({ ...p, datePreset: 'custom' }));
                  } else {
                    const r = resolveDatePreset(preset);
                    setCfg((p) => ({ ...p, datePreset: preset, dateFrom: r.from, dateTo: r.to }));
                  }
                }}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                {DATE_PRESETS.map((dp) => (
                  <option key={dp.key} value={dp.key}>{dp.label}</option>
                ))}
              </select>

              <input
                type="date"
                value={cfg.dateFrom}
                onChange={(e) => setCfg((p) => ({ ...p, datePreset: 'custom', dateFrom: e.target.value }))}
                style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
              <input
                type="date"
                value={cfg.dateTo}
                onChange={(e) => setCfg((p) => ({ ...p, datePreset: 'custom', dateTo: e.target.value }))}
                style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />

              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowColumns(true)}>
                Metrics ({cfg.columns.length})
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowFilters((v) => !v)}>
                Filters ({cfg.filterConditions.length})
              </button>
            </div>

            {/* Visualization Switcher */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #f1f5f9', paddingTop: 10 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['table', 'line', 'bar'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`btn btn-sm ${cfg.viz === v ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setCfg((p) => ({ ...p, viz: v }))}
                  >
                    {v === 'table' ? 'Table' : v === 'line' ? 'Time-Series Chart' : 'Bar Comparison'}
                  </button>
                ))}
              </div>
              {cfg.viz !== 'table' && (
                <select
                  aria-label="Chart metric"
                  value={cfg.chartMetric}
                  onChange={(e) => setCfg((p) => ({ ...p, chartMetric: e.target.value }))}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                >
                  {cfg.columns.map((c) => (
                    <option key={c} value={c}>Metric: {METRIC_MAP[c]?.label ?? c}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {showFilters && (
            <FilterBuilderPanel
              logic={cfg.filterLogic}
              conditions={cfg.filterConditions}
              onChange={({ logic, conditions }) => setCfg((p) => ({ ...p, filterLogic: logic, filterConditions: conditions }))}
              onClose={() => setShowFilters(false)}
            />
          )}

          {notice && (
            <div style={{ padding: '8px 12px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, color: '#065f46', fontSize: '0.82rem' }}>
              {notice}
            </div>
          )}
          {error && (
            <div style={{ padding: '8px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.82rem' }}>
              {error}
            </div>
          )}

          {/* Visualization Output */}
          {cfg.viz === 'line' && (
            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <TrendLineChart
                series={data?.timeSeries ?? []}
                comparisonSeries={data?.comparisonTimeSeries ?? []}
                metricKey={cfg.chartMetric}
                currency={currency}
                height={280}
              />
            </div>
          )}

          {cfg.viz === 'bar' && (
            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <ComparisonBarChart
                items={rows.map((r) => ({
                  id: `${r.provider ?? 'all'}:${r.entity_id}`,
                  label: r.name,
                  provider: r.provider,
                  value: typeof r[cfg.chartMetric] === 'number' ? (r[cfg.chartMetric] as number) : null,
                }))}
                metricKey={cfg.chartMetric}
                currency={currency}
              />
            </div>
          )}

          {/* Always render data table below or as main view */}
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>{cfg.groupBy === 'none' ? 'Entity' : BREAKDOWN_CATALOG.find((b) => b.key === cfg.groupBy)?.label}</th>
                  {cfg.groupBy === 'none' && <th>Platform</th>}
                  {cfg.columns.map((ck) => (
                    <th key={ck} className="is-num">{METRIC_MAP[ck]?.shortLabel ?? ck}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={cfg.columns.length + 2} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                      {loading ? 'Running report...' : 'No rows matched this report configuration.'}
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={`${row.provider ?? 'all'}:${row.entity_id}`}>
                      <td>
                        <strong>{row.name}</strong>
                        {row.account_name && cfg.groupBy === 'none' && (
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{row.account_name}</div>
                        )}
                      </td>
                      {cfg.groupBy === 'none' && <td><PlatformBadge platform={row.provider} /></td>}
                      {cfg.columns.map((ck) => (
                        <td key={ck} className="is-num">
                          {formatMetricValue(ck, row[ck] as number | null | undefined, row.currency || currency)}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td><strong>Total ({data?.pagination.totalRows.toLocaleString() ?? rows.length})</strong></td>
                    {cfg.groupBy === 'none' && <td />}
                    {cfg.columns.map((ck) => (
                      <td key={ck} className="is-num">
                        {formatMetricValue(ck, totals[ck] as number | null | undefined, currency)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>

      <ColumnSelectorModal
        open={showColumns}
        onClose={() => setShowColumns(false)}
        selectedColumns={cfg.columns}
        onChangeColumns={(nextCols) => setCfg((p) => ({ ...p, columns: nextCols }))}
      />
    </div>
  );
}
