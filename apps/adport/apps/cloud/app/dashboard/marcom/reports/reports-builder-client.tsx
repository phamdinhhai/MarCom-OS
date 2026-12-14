'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BREAKDOWN_CATALOG,
  DATE_PRESETS,
  DEFAULT_COLUMN_PRESETS,
  normalizeMetricColumns,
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
import { useLocale } from '@/lib/i18n/vi';
import { adsMetricLabel, adsBreakdownLabel } from '@/lib/i18n/ads';
import type { V5QueryResponse, V5SavedReport } from '@/lib/marcom-v5';
import { viDate } from '@/lib/cloud/business-report';
import { ViDateInput } from '@/components/v5/vi-date-input';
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

const STARTER_TEMPLATES: Array<{ name: string; nameVi: string; description: string; descriptionVi: string; patch: Partial<ReportConfigState> }> = [
  {
    name: 'Platform Performance Summary',
    nameVi: 'Hiệu suất theo nền tảng',
    description: 'Meta Ads vs TikTok Ads spend, traffic, conversions & CPA',
    descriptionVi: 'So sánh Chi tiêu, C1, C2 và chuyển đổi giữa Meta và TikTok.',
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
    nameVi: 'Xu hướng chi tiêu và chuyển đổi',
    description: 'Day-by-day blended performance across connected accounts',
    descriptionVi: 'Theo dõi hiệu suất từng ngày trên các tài khoản đã kết nối.',
    patch: {
      entityLevel: 'account',
      groupBy: 'date',
      viz: 'line',
      chartMetric: 'spend',
      columns: normalizeMetricColumns(['impressions', 'ctr', 'cpc', 'conversions', 'cpa', 'roas']),
    },
  },
  {
    name: 'Top Campaigns Efficiency',
    nameVi: 'Hiệu suất chiến dịch',
    description: 'Campaign breakdown sorted by spend with conversion funnel metrics',
    descriptionVi: 'Xem các chiến dịch theo chi tiêu và chỉ số chuyển đổi.',
    patch: {
      entityLevel: 'campaign',
      groupBy: 'none',
      viz: 'table',
      columns: DEFAULT_COLUMN_PRESETS[1]!.columns,
    },
  },
  {
    name: 'Creative Video Retention Funnel',
    nameVi: 'Tỷ lệ giữ chân video',
    description: 'Ad & creative video plays, hook rate, hold rate & social engagement',
    descriptionVi: 'Xem lượt xem, tỷ lệ giữ chân và tương tác của mẫu quảng cáo.',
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
  const { locale, t, text: tx } = useLocale();
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [reportName, setReportName] = useState('Báo cáo quảng cáo chưa đặt tên');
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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

  const updateCfg = (updater: (prev: ReportConfigState) => ReportConfigState) => {
    setCfg(updater);
    setPage(1);
  };

  const handleSort = (colKey: string) => {
    updateCfg((prev) => ({
      ...prev,
      sortField: colKey,
      sortDir: prev.sortField === colKey ? (prev.sortDir === 'desc' ? 'asc' : 'desc') : 'desc',
    }));
  };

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
          pagination: { page, pageSize },
        }),
      });
      const body = (await res.json()) as V5QueryResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Query failed (${res.status})`);
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("Không tải được báo cáo.", "Report query failed."));
    } finally {
      setLoading(false);
    }
  }, [cfg, compareRange, page, pageSize]);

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
      if (!res.ok) throw new Error(saved.error ?? 'Không thể lưu báo cáo.');
      setActiveReportId(saved.id);
      setSavedReports((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
      setNotice(tx(`Đã lưu báo cáo “${saved.name}”.`, `Saved "${saved.name}".`));
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("Không lưu được báo cáo.", "Save failed."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    setDeletingId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/marcom/v5/saved-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', id }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? `Failed to delete saved report (${res.status})`);
      }
      setSavedReports((prev) => prev.filter((r) => r.id !== id));
      if (activeReportId === id) setActiveReportId(null);
      setPendingDeleteId(null);
      setNotice(tx(`Đã xóa báo cáo “${name}”.`, `Deleted saved report "${name}".`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete saved report.');
    } finally {
      setDeletingId(null);
    }
  };

  const loadSaved = (rep: V5SavedReport) => {
    setActiveReportId(rep.id);
    setPendingDeleteId(null);
    setReportName(rep.name);
    setReportDesc(rep.description ?? '');
    const c = rep.config as Partial<ReportConfigState>;
    updateCfg((prev) => ({
      ...prev,
      ...c,
      platforms: Array.isArray(c.platforms) && c.platforms.length > 0 ? c.platforms : prev.platforms,
      columns: Array.isArray(c.columns) && c.columns.length > 0 ? normalizeMetricColumns(c.columns) : prev.columns,
    }));
    setNotice(tx(`Đã mở báo cáo “${rep.name}”.`, `Loaded saved report "${rep.name}".`));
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
      setError(err instanceof Error ? err.message : tx("Không xuất được báo cáo.", "Export failed."));
    } finally {
      setExporting(null);
    }
  };

  const rows = data?.rows ?? [];
  const totals = data?.totals ?? {};
  const currency = typeof totals.currency === 'string' ? totals.currency : 'VND';
  const accounts = data?.availableAccounts ?? [];
  const pagination = data?.pagination ?? { page: 1, pageSize, totalRows: rows.length, totalPages: 1 };
  const startRow = pagination.totalRows === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const endRow = Math.min(pagination.totalRows, pagination.page * pagination.pageSize);

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Báo cáo tùy chỉnh &amp; Chế độ xem đã lưu</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            {tx("Lọc dữ liệu quảng cáo, lưu cấu hình báo cáo và xuất CSV hoặc Excel.", "Build ad-hoc cross-platform reports, save reusable views to PostgreSQL, and export complete CSV or Excel (.xlsx) files")}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('csv')}>
            {exporting === 'csv' ? 'Đang xuất...' : 'Xuất CSV'}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('xlsx')}>
            {exporting === 'xlsx' ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Đang lưu...' : activeReportId ? 'Cập nhật báo cáo' : 'Lưu báo cáo'}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '260px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
        {/* Left Sidebar: Saved Reports & Templates */}
        <aside style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: '0.82rem' }}>Báo cáo đã lưu ({savedReports.length})</strong>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setActiveReportId(null);
                  setReportName('New Custom Report');
                  setReportDesc('');
                }}
              >
                + Mới
              </button>
            </div>
            {savedReports.length === 0 ? (
              <p style={{ fontSize: '0.78rem', color: '#64748b', margin: 0 }}>
                Chưa có báo cáo đã lưu. Cấu hình chế độ xem rồi bấm &ldquo;Lưu báo cáo&rdquo;.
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
                    {pendingDeleteId === rep.id ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={deletingId === rep.id}
                          onClick={() => void handleDelete(rep.id, rep.name)}
                        >
                          {deletingId === rep.id ? '…' : tx('Xóa', 'Delete')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={deletingId === rep.id}
                          onClick={() => setPendingDeleteId(null)}
                        >
                          {tx("Hủy", "Cancel")}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        title={tx("Xóa báo cáo", "Delete saved report")}
                        aria-label={tx('Xóa báo cáo', 'Delete saved report') + ' ' + rep.name}
                        onClick={() => setPendingDeleteId(rep.id)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
            <strong style={{ fontSize: '0.82rem', display: 'block', marginBottom: 8 }}>Mẫu nhanh</strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tx(tpl.nameVi, tpl.name)}
                  type="button"
                  onClick={() => {
                    setActiveReportId(null);
                    setReportName(tx(tpl.nameVi, tpl.name));
                    setReportDesc(tx(tpl.descriptionVi, tpl.description));
                    updateCfg((prev) => ({ ...prev, ...tpl.patch }));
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
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1e293b' }}>{tx(tpl.nameVi, tpl.name)}</div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: 2 }}>{tx(tpl.descriptionVi, tpl.description)}</div>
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
                aria-label={tx("Tên báo cáo", "Report title")}
                value={reportName}
                onChange={(e) => setReportName(e.target.value)}
                placeholder="Tên báo cáo"
                style={{ padding: '7px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontWeight: 600, fontSize: '0.9rem' }}
              />
              <input
                type="text"
                aria-label={tx("Mô tả báo cáo", "Report description")}
                value={reportDesc}
                onChange={(e) => setReportDesc(e.target.value)}
                placeholder={tx("Mô tả ngắn (không bắt buộc)", "Short description (optional)")}
                style={{ padding: '7px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <select
                aria-label={tx("Nền tảng", "Report platforms")}
                value={cfg.platforms.length === 2 ? 'all' : cfg.platforms[0]}
                onChange={(e) =>
                  updateCfg((p) => ({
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
                aria-label={tx("Tài khoản quảng cáo", "Report account")}
                value={cfg.accountIds[0] ?? ''}
                onChange={(e) => updateCfg((p) => ({ ...p, accountIds: e.target.value ? [e.target.value] : [] }))}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', maxWidth: 200 }}
              >
                <option value="">{tx("Tất cả tài khoản", "All Accounts")}</option>
                {accounts
                  .filter((a) => cfg.platforms.includes(a.provider))
                  .map((a) => (
                    <option key={`${a.provider}:${a.account_id}`} value={a.account_id}>
                      [{a.provider}] {a.name}
                    </option>
                  ))}
              </select>

              <select
                aria-label={tx("Cấp quảng cáo", "Report entity level")}
                value={cfg.entityLevel}
                onChange={(e) => updateCfg((p) => ({ ...p, entityLevel: e.target.value as AdsEntityLevel }))}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                <option value="account">{tx("Tài khoản", "Level: Accounts")}</option>
                <option value="campaign">{tx("Chiến dịch", "Level: Campaigns")}</option>
                <option value="adset">{tx("Nhóm quảng cáo", "Level: Ad Sets / Groups")}</option>
                <option value="ad">{tx("Quảng cáo", "Level: Ads")}</option>
                <option value="creative">{tx("Nội dung quảng cáo", "Level: Creatives")}</option>
              </select>

              <select
                aria-label={tx("Phân nhóm", "Report group by")}
                value={cfg.groupBy}
                onChange={(e) => updateCfg((p) => ({ ...p, groupBy: e.target.value as BreakdownKey }))}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                {BREAKDOWN_CATALOG.map((b) => (
                  <option key={b.key} value={b.key}>{adsBreakdownLabel(b.key, locale)}</option>
                ))}
              </select>

              <select
                aria-label={tx("Khoảng ngày", "Report date preset")}
                value={cfg.datePreset}
                onChange={(e) => {
                  const preset = e.target.value as DatePresetKey;
                  if (preset === 'custom') {
                    updateCfg((p) => ({ ...p, datePreset: 'custom' }));
                  } else {
                    const r = resolveDatePreset(preset);
                    updateCfg((p) => ({ ...p, datePreset: preset, dateFrom: r.from, dateTo: r.to }));
                  }
                }}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                {DATE_PRESETS.map((dp) => (
                  <option key={dp.key} value={dp.key}>{t('date.' + dp.key, dp.label)}</option>
                ))}
              </select>

              {cfg.datePreset === 'custom' ? (
                <div className="v5-date-pair">
                  <ViDateInput
                    ariaLabel={tx("Từ ngày", "Report date from")}
                    value={cfg.dateFrom}
                    onChange={(iso) => updateCfg((p) => ({ ...p, datePreset: 'custom', dateFrom: iso }))}
                  />
                  <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
                  <ViDateInput
                    ariaLabel={tx("Đến ngày", "Report date to")}
                    value={cfg.dateTo}
                    onChange={(iso) => updateCfg((p) => ({ ...p, datePreset: 'custom', dateTo: iso }))}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="ufb-date-caption"
                  title="Bấm để chuyển sang Tùy chọn ngày"
                  onClick={() => updateCfg((p) => ({ ...p, datePreset: 'custom' }))}
                >
                  {viDate(cfg.dateFrom)} – {viDate(cfg.dateTo)}
                </button>
              )}

              <select
                aria-label={tx("Kỳ so sánh", "Report comparison period")}
                value={cfg.compareMode}
                onChange={(e) => updateCfg((p) => ({ ...p, compareMode: e.target.value as ComparisonMode }))}
                style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
              >
                <option value="none">{tx("Tắt so sánh", "Compare: Off")}</option>
                <option value="prev_period">{tx("So với kỳ trước", "vs Previous period")}</option>
                <option value="prev_week">{tx("So với tuần trước", "vs Previous week")}</option>
                <option value="prev_month">{tx("So với tháng trước", "vs Previous month")}</option>
                <option value="prev_year">{tx("So với năm trước", "vs Previous year")}</option>
              </select>

              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowColumns(true)}>
                {tx('Chỉ số', 'Metrics')} ({cfg.columns.length})
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowFilters((v) => !v)}>
                {tx('Bộ lọc', 'Filters')} ({cfg.filterConditions.length})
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
                    {v === 'table' ? tx('Bảng dữ liệu', 'Table') : v === 'line' ? tx('Biểu đồ xu hướng', 'Time-Series Chart') : tx('So sánh cột', 'Bar Comparison')}
                  </button>
                ))}
              </div>
              {cfg.viz !== 'table' && (
                <select
                  aria-label={tx("Chỉ số biểu đồ", "Chart metric")}
                  value={cfg.chartMetric}
                  onChange={(e) => setCfg((p) => ({ ...p, chartMetric: e.target.value }))}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                >
                  {cfg.columns.map((c) => (
                    <option key={c} value={c}>{adsMetricLabel(c, locale)}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {showFilters && (
            <FilterBuilderPanel
              logic={cfg.filterLogic}
              conditions={cfg.filterConditions}
              onChange={({ logic, conditions }) => updateCfg((p) => ({ ...p, filterLogic: logic, filterConditions: conditions }))}
              onClose={() => setShowFilters(false)}
            />
          )}

          {notice && (
            <div role="status" style={{ padding: '8px 12px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, color: '#065f46', fontSize: '0.82rem' }}>
              {notice}
            </div>
          )}
          {error && (
            <div role="alert" style={{ padding: '8px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.82rem' }}>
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
                  <th aria-sort={cfg.sortField === 'name' ? (cfg.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        font: 'inherit',
                        color: 'inherit',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span>{cfg.groupBy === 'none' ? tx('Đối tượng', 'Entity') : adsBreakdownLabel(cfg.groupBy, locale)}</span>
                      {cfg.sortField === 'name' && <span aria-hidden="true">{cfg.sortDir === 'desc' ? '↓' : '↑'}</span>}
                    </button>
                  </th>
                  {cfg.groupBy === 'none' && (
                    <th aria-sort={cfg.sortField === 'provider' ? (cfg.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button
                        type="button"
                        onClick={() => handleSort('provider')}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          font: 'inherit',
                          color: 'inherit',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <span>{tx("Nền tảng", "Platform")}</span>
                        {cfg.sortField === 'provider' && <span aria-hidden="true">{cfg.sortDir === 'desc' ? '↓' : '↑'}</span>}
                      </button>
                    </th>
                  )}
                  {cfg.columns.map((ck) => (
                    <th
                      key={ck}
                      className="is-num"
                      aria-sort={cfg.sortField === ck ? (cfg.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    >
                      <button
                        type="button"
                        onClick={() => handleSort(ck)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          font: 'inherit',
                          color: 'inherit',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'flex-end',
                          gap: 4,
                          width: '100%',
                        }}
                      >
                        <span>{adsMetricLabel(ck, locale, true)}</span>
                        {cfg.sortField === ck && <span aria-hidden="true">{cfg.sortDir === 'desc' ? '↓' : '↑'}</span>}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={cfg.columns.length + (cfg.groupBy === 'none' ? 2 : 1)} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                      {loading ? tx("Đang chạy báo cáo…", "Running report...") : tx("Không có kết quả theo cấu hình báo cáo.", "No rows matched this report configuration.")}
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
                          {formatMetricValue(ck, row[ck] as number | null | undefined, row.currency || currency, locale)}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td><strong>{tx('Tổng', 'Total')} ({pagination.totalRows.toLocaleString(locale)})</strong></td>
                    {cfg.groupBy === 'none' && <td />}
                    {cfg.columns.map((ck) => (
                      <td key={ck} className="is-num">
                        {formatMetricValue(ck, totals[ck] as number | null | undefined, currency, locale)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <div className="v5-pagination">
            <div>
              {tx('Hiển thị', 'Showing')} <strong>{startRow}–{endRow}</strong> {tx('trên', 'of')} <strong>{pagination.totalRows.toLocaleString(locale)}</strong> {tx('hàng', 'rows')}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {tx('Hàng mỗi trang', 'Rows per page')}
                <select
                  aria-label={tx("Số hàng mỗi trang", "Report rows per page")}
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                >
                  {[25, 50, 100, 250].map((sz) => (
                    <option key={sz} value={sz}>{sz}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {tx("Trang trước", "Previous")}
              </button>
              <span>
                {tx('Trang', 'Page')} {pagination.page} / {pagination.totalPages}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              >
                {tx("Trang sau", "Next")}
              </button>
            </div>
          </div>
        </div>
      </div>

      <ColumnSelectorModal
        open={showColumns}
        onClose={() => setShowColumns(false)}
        selectedColumns={cfg.columns}
        onChangeColumns={(nextCols) =>
          setCfg((p) => ({
            ...p,
            columns: normalizeMetricColumns(nextCols),
            chartMetric: nextCols.includes(p.chartMetric) ? p.chartMetric : (nextCols[0] ?? p.chartMetric),
          }))
        }
      />
    </div>
  );
}
