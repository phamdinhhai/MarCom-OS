'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BREAKDOWN_CATALOG,
  DATE_PRESETS,
  DEFAULT_COLUMN_PRESETS,
  METRIC_MAP,
  formatDeltaPercent,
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
import type { V5AdsRow, V5QueryResponse, V5SavedReport } from '@/lib/marcom-v5';
import {
  ColumnSelectorModal,
  DeltaBadge,
  FilterBuilderPanel,
  PlatformBadge,
  StatusBadge,
  TrendLineChart,
} from '@/components/v5/ads-ui-primitives';
import { AskAiButton } from '@/components/v7/global-copilot';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';

const ENTITY_TABS: Array<{ key: AdsEntityLevel; label: string }> = [
  { key: 'account', label: 'Tài khoản' },
  { key: 'campaign', label: 'Chiến dịch (Campaign)' },
  { key: 'adset', label: 'Nhóm QC (Ad Set / Ad Group)' },
  { key: 'ad', label: 'Quảng cáo (Ad)' },
  { key: 'creative', label: 'Nội dung (Creative)' },
];

interface BreadcrumbState {
  accountId?: string;
  accountName?: string;
  provider?: AdsPlatform;
  campaignId?: string;
  campaignName?: string;
  adsetId?: string;
  adsetName?: string;
}

export function AdsExplorerClient({
  initialData,
  initialSavedPresets,
  initialLevel = 'campaign',
  initialPlatform = 'all',
  initialAccountId = '',
  initialCampaignId = '',
  initialFrom,
  initialTo,
}: {
  initialData: V5QueryResponse | null;
  initialSavedPresets: V5SavedReport[];
  initialLevel?: AdsEntityLevel;
  initialPlatform?: 'all' | AdsPlatform;
  initialAccountId?: string;
  initialCampaignId?: string;
  initialFrom: string;
  initialTo: string;
}) {
  const { state: globalState, updateState: updateGlobalState } = useGlobalAnalysis();
  const [entityLevel, setEntityLevel] = useState<AdsEntityLevel>(initialLevel);
  const [platform, setPlatform] = useState<'all' | AdsPlatform>(initialPlatform);
  const [accountId, setAccountId] = useState<string>(initialAccountId);
  const [datePreset, setDatePreset] = useState<DatePresetKey>('30d');
  const [dateFrom, setDateFrom] = useState<string>(initialFrom);
  const [dateTo, setDateTo] = useState<string>(initialTo);
  const [compareMode, setCompareMode] = useState<ComparisonMode>('none');
  const [breakdown, setBreakdown] = useState<BreakdownKey>('none');
  const [search, setSearch] = useState('');
  const [filterLogic, setFilterLogic] = useState<'AND' | 'OR'>('AND');
  const [filterConditions, setFilterConditions] = useState<FilterCondition[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [columns, setColumns] = useState<string[]>(DEFAULT_COLUMN_PRESETS[4]?.columns ?? DEFAULT_COLUMN_PRESETS[0]!.columns);

  // Sync reversible Copilot UI filter & column patches live into Ads Explorer
  useEffect(() => {
    const nextPlat: 'all' | AdsPlatform = globalState.platforms.length === 1 ? globalState.platforms[0]! : 'all';
    if (nextPlat !== platform) setPlatform(nextPlat);
    if (globalState.entityLevel && globalState.entityLevel !== entityLevel) setEntityLevel(globalState.entityLevel);
    if (globalState.dateRange.from && globalState.dateRange.to && (globalState.dateRange.from !== dateFrom || globalState.dateRange.to !== dateTo)) {
      setDateFrom(globalState.dateRange.from);
      setDateTo(globalState.dateRange.to);
    }
    if (globalState.selectedColumns.length > 0 && globalState.selectedColumns.join(',') !== columns.join(',')) {
      setColumns(globalState.selectedColumns);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [globalState.platforms, globalState.entityLevel, globalState.dateRange.from, globalState.dateRange.to, globalState.selectedColumns]);
  const [savedPresets, setSavedPresets] = useState<V5SavedReport[]>(initialSavedPresets);
  const [sortField, setSortField] = useState<string>('spend');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbState>(() => ({
    ...(initialAccountId ? { accountId: initialAccountId } : {}),
    ...(initialCampaignId ? { campaignId: initialCampaignId } : {}),
  }));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawerRow, setDrawerRow] = useState<V5AdsRow | null>(null);
  const [drawerSeries, setDrawerSeries] = useState<Array<Record<string, unknown> & { date: string }>>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const drawerTitleId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const drawerPrevFocusRef = useRef<HTMLElement | null>(null);

  const [data, setData] = useState<V5QueryResponse | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const compareRange = useMemo(
    () => resolveComparisonRange(dateFrom, dateTo, compareMode),
    [dateFrom, dateTo, compareMode],
  );

  const buildPayload = useCallback(
    (overrides?: { exportAll?: boolean; entityLevelOverride?: AdsEntityLevel }) => {
      const lvl = overrides?.entityLevelOverride ?? entityLevel;
      const platforms: AdsPlatform[] = platform === 'all' ? ['meta', 'tiktok'] : [platform];
      const acctIds = accountId ? [accountId] : [];
      return {
        entityLevel: lvl,
        platforms,
        accountIds: acctIds,
        parentFilter: {
          ...(breadcrumbs.provider ? { provider: breadcrumbs.provider } : {}),
          ...(breadcrumbs.accountId ? { accountId: breadcrumbs.accountId } : {}),
          ...(breadcrumbs.campaignId ? { campaignId: breadcrumbs.campaignId } : {}),
          ...(breadcrumbs.adsetId ? { adsetId: breadcrumbs.adsetId } : {}),
        },
        dateRange: { from: dateFrom, to: dateTo },
        compareRange,
        groupBy: breakdown === 'none' ? 'entity' : breakdown,
        search: search.trim(),
        filters: { logic: filterLogic, conditions: filterConditions },
        sort: { field: sortField, direction: sortDir },
        pagination: { page, pageSize },
        ...(overrides?.exportAll ? { exportAll: true } : {}),
      };
    },
    [
      entityLevel,
      platform,
      accountId,
      breadcrumbs,
      dateFrom,
      dateTo,
      compareRange,
      breakdown,
      search,
      filterLogic,
      filterConditions,
      sortField,
      sortDir,
      page,
      pageSize,
    ],
  );

  const runQuery = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v5/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload()),
      });
      const body = (await res.json()) as V5QueryResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Query failed (${res.status})`);
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ads data.');
    } finally {
      setLoading(false);
    }
  }, [buildPayload]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runQuery();
    }, 180);
    return () => clearTimeout(timer);
  }, [runQuery]);

  // Load entity-specific daily trend when opening detail drawer
  useEffect(() => {
    if (!drawerRow || !drawerRow.provider || !drawerRow.account_id) {
      setDrawerSeries([]);
      setDrawerLoading(false);
      setDrawerError(null);
      return;
    }
    let cancelled = false;
    setDrawerLoading(true);
    setDrawerError(null);
    (async () => {
      try {
        const res = await fetch('/api/marcom/v5/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entityLevel: drawerRow.entity_level === 'creative' ? 'ad' : (drawerRow.entity_level ?? entityLevel),
            platforms: [drawerRow.provider],
            accountIds: [drawerRow.account_id],
            parentFilter:
              drawerRow.entity_level === 'campaign'
                ? { campaignId: drawerRow.entity_id }
                : drawerRow.entity_level === 'adset'
                  ? { adsetId: drawerRow.entity_id }
                  : drawerRow.entity_level === 'creative'
                    ? { creativeId: drawerRow.entity_id }
                    : undefined,
            dateRange: { from: dateFrom, to: dateTo },
            groupBy: 'date',
            search: drawerRow.entity_level === 'ad' ? drawerRow.entity_id : '',
          }),
        });
        if (cancelled) return;
        const body = (await res.json().catch(() => ({}))) as V5QueryResponse & { error?: string };
        if (!res.ok) {
          throw new Error(body.error ?? `Failed to load daily trend (${res.status})`);
        }
        if (!cancelled) setDrawerSeries(body.timeSeries ?? []);
      } catch (err) {
        if (!cancelled) {
          setDrawerSeries([]);
          setDrawerError(err instanceof Error ? err.message : 'Failed to load daily trend.');
        }
      } finally {
        if (!cancelled) setDrawerLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [drawerRow, entityLevel, dateFrom, dateTo]);

  // Manage drawer Escape key and focus restoration
  const drawerOpen = drawerRow !== null;
  useEffect(() => {
    if (!drawerOpen) return;
    drawerPrevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (drawerCloseRef.current ?? drawerRef.current)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrawerRow(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (drawerPrevFocusRef.current?.isConnected) {
        drawerPrevFocusRef.current.focus();
      }
    };
  }, [drawerOpen]);

  const handlePresetChange = (nextPreset: DatePresetKey) => {
    setDatePreset(nextPreset);
    if (nextPreset !== 'custom') {
      const resolved = resolveDatePreset(nextPreset);
      setDateFrom(resolved.from);
      setDateTo(resolved.to);
      setPage(1);
    }
  };

  const handleDrillDown = (row: V5AdsRow) => {
    if (breakdown !== 'none') {
      setDrawerRow(row);
      return;
    }
    if (entityLevel === 'account') {
      setBreadcrumbs({
        provider: row.provider,
        accountId: row.account_id ?? row.entity_id,
        accountName: row.name,
      });
      setEntityLevel('campaign');
      setPage(1);
      return;
    }
    if (entityLevel === 'campaign') {
      setBreadcrumbs((prev) => ({
        ...prev,
        provider: row.provider ?? prev.provider,
        accountId: row.account_id ?? prev.accountId,
        accountName: row.account_name ?? prev.accountName,
        campaignId: row.entity_id,
        campaignName: row.name,
        adsetId: undefined,
        adsetName: undefined,
      }));
      setEntityLevel('adset');
      setPage(1);
      return;
    }
    if (entityLevel === 'adset') {
      setBreadcrumbs((prev) => ({
        ...prev,
        provider: row.provider ?? prev.provider,
        accountId: row.account_id ?? prev.accountId,
        accountName: row.account_name ?? prev.accountName,
        campaignId: row.parent_campaign_id ?? prev.campaignId,
        campaignName: row.parent_campaign_name ?? prev.campaignName,
        adsetId: row.entity_id,
        adsetName: row.name,
      }));
      setEntityLevel('ad');
      setPage(1);
      return;
    }
    setDrawerRow(row);
  };

  const handleSort = (colKey: string) => {
    if (sortField === colKey) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(colKey);
      setSortDir('desc');
    }
    setPage(1);
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExporting(format);
    setError(null);
    try {
      const baseCols =
        breakdown !== 'none'
          ? breakdown === 'date' || breakdown === 'week' || breakdown === 'month'
            ? ['report_date']
            : ['provider', 'breakdown_value']
          : ['provider', 'account_name', 'entity_id', 'name', 'status', 'currency'];
      const exportCols = [...baseCols, ...columns];
      const res = await fetch('/api/marcom/v5/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...buildPayload({ exportAll: true }),
          format,
          columns: exportCols,
          title: `MarCom OS ${entityLevel.toUpperCase()} Report`,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `marcom-ads-${entityLevel}-${dateFrom}-to-${dateTo}.${format}`;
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

  const handleSavePreset = async (name: string, presetCols: string[]) => {
    const res = await fetch('/api/marcom/v5/saved-reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportKind: 'column_preset',
        name,
        config: { columns: presetCols },
      }),
    });
    const body = (await res.json().catch(() => ({}))) as V5SavedReport & { error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? `Failed to save preset (${res.status})`);
    }
    setSavedPresets((prev) => [body, ...prev]);
  };

  const totals = data?.totals ?? {};
  const deltas = data?.deltas ?? {};
  const totalCurrency = typeof totals.currency === 'string' ? totals.currency : 'VND';
  const rows = data?.rows ?? [];
  const pagination = data?.pagination ?? { page: 1, pageSize: 50, totalRows: 0, totalPages: 1 };
  const accounts = data?.availableAccounts ?? [];

  const toggleRowSelect = (rowKey: string) => {
    setSelectedIds((prev) => {
      const next = prev.includes(rowKey) ? prev.filter((k) => k !== rowKey) : [...prev, rowKey];
      const nextEntities = rows
        .filter((r) => next.includes(`${r.provider}:${r.entity_id}`))
        .map((r) => ({
          provider: String(r.provider ?? ''),
          entityLevel,
          entityId: String(r.entity_id),
          name: String(r.name),
          spend: typeof r.spend === 'number' ? r.spend : null,
          c3: typeof r.c3 === 'number' ? r.c3 : null,
          collected_revenue: typeof r.collected_revenue === 'number' ? r.collected_revenue : null,
        }));
      updateGlobalState({ selectedEntities: nextEntities });
      return next;
    });
  };

  const startRow = pagination.totalRows === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const endRow = Math.min(pagination.totalRows, pagination.page * pagination.pageSize);

  return (
    <div className="v5-page">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Quản lý &amp; Phân tích Quảng cáo (Ads Explorer)</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Phân tích đầy đủ 5 cấp Meta Ads &amp; TikTok Ads ghép phễu kinh doanh C3 → L4 → L8 → Học phí thực thu
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {selectedIds.length > 0 && (
            <AskAiButton
              label={`Phân tích ${selectedIds.length} mục đã chọn`}
              prompt={`Phân tích chi tiết và so sánh ${selectedIds.length} đối tượng quảng cáo tôi đang chọn trong bảng Ads Explorer (cấp ${entityLevel}, từ ${dateFrom} đến ${dateTo}) theo chi tiêu, C3, Giá C3, L2/C3, học phí thực thu và đề xuất tối ưu.`}
            />
          )}
          <AskAiButton
            label="Hỏi AI về bảng này"
            prompt={`Phân tích top ${entityLevel} đang hiển thị trên Ads Explorer (${dateFrom} → ${dateTo}), tìm điểm lãng phí và ứng viên nhân rộng theo Business ROAS.`}
          />
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowColumnModal(true)}>
            Tùy chỉnh cột ({columns.length})
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowFilters((v) => !v)}>
            Bộ lọc {filterConditions.length > 0 ? `(${filterConditions.length})` : ''}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('csv')}>
            {exporting === 'csv' ? 'Exporting...' : 'Export CSV'}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting !== null} onClick={() => void handleExport('xlsx')}>
            {exporting === 'xlsx' ? 'Exporting...' : 'Export XLSX'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" disabled={loading} onClick={() => void runQuery()}>
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Top Toolbar */}
      <div className="v5-toolbar">
        <div className="v5-toolbar-group">
          <select
            aria-label="Platform filter"
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value as 'all' | AdsPlatform);
              setAccountId('');
              setBreadcrumbs({});
              setPage(1);
            }}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="all">All Platforms (Meta + TikTok)</option>
            <option value="meta">Meta Ads</option>
            <option value="tiktok">TikTok Ads</option>
          </select>

          <select
            aria-label="Account filter"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value);
              setPage(1);
            }}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff', maxWidth: 220 }}
          >
            <option value="">All Accounts ({accounts.length})</option>
            {accounts
              .filter((a) => platform === 'all' || a.provider === platform)
              .map((a) => (
                <option key={`${a.provider}:${a.account_id}`} value={a.account_id}>
                  [{a.provider === 'meta' ? 'Meta' : 'TikTok'}] {a.name}
                </option>
              ))}
          </select>

          <select
            aria-label="Date range preset"
            value={datePreset}
            onChange={(e) => handlePresetChange(e.target.value as DatePresetKey)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            {DATE_PRESETS.map((dp) => (
              <option key={dp.key} value={dp.key}>{dp.label}</option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Date from"
            value={dateFrom}
            onChange={(e) => {
              setDatePreset('custom');
              setDateFrom(e.target.value);
              setPage(1);
            }}
            style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
          />
          <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
          <input
            type="date"
            aria-label="Date to"
            value={dateTo}
            onChange={(e) => {
              setDatePreset('custom');
              setDateTo(e.target.value);
              setPage(1);
            }}
            style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
          />

          <select
            aria-label="Comparison period"
            value={compareMode}
            onChange={(e) => setCompareMode(e.target.value as ComparisonMode)}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="none">Compare: Off</option>
            <option value="prev_period">vs Previous period</option>
            <option value="prev_week">vs Previous week</option>
            <option value="prev_month">vs Previous month</option>
            <option value="prev_year">vs Previous year</option>
          </select>
        </div>

        <div className="v5-toolbar-group" style={{ marginLeft: 'auto' }}>
          <select
            aria-label="Breakdown"
            value={breakdown}
            onChange={(e) => {
              setBreakdown(e.target.value as BreakdownKey);
              setPage(1);
            }}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            {BREAKDOWN_CATALOG.map((b) => (
              <option key={b.key} value={b.key}>{b.label}</option>
            ))}
          </select>

          <input
            type="search"
            placeholder="Search name, ID, campaign..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            style={{ minWidth: 210, padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
        </div>
      </div>

      {/* Filter Builder Panel */}
      {showFilters && (
        <FilterBuilderPanel
          logic={filterLogic}
          conditions={filterConditions}
          onChange={({ logic, conditions }) => {
            setFilterLogic(logic);
            setFilterConditions(conditions);
            setPage(1);
          }}
          onClose={() => setShowFilters(false)}
        />
      )}

      {/* Active Filter Chips */}
      {filterConditions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>Active ({filterLogic}):</span>
          {filterConditions.map((c) => (
            <span key={c.id} className="v5-chip">
              <span>{c.field} {c.operator} {Array.isArray(c.value) ? c.value.join('..') : String(c.value ?? '')}</span>
              <button
                type="button"
                aria-label="Remove filter"
                onClick={() => setFilterConditions((prev) => prev.filter((item) => item.id !== c.id))}
              >
                ×
              </button>
            </span>
          ))}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setFilterConditions([])}
          >
            Clear all
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="v5-kpi-strip">
        {(['spend', 'impressions', 'clicks', 'ctr', 'conversions', 'cpa', 'roas'] as const).map((k) => {
          const def = METRIC_MAP[k];
          const val = totals[k] as number | null | undefined;
          const d = deltas[k];
          return (
            <div key={k} className="v5-kpi">
              <div className="v5-kpi-label">{def?.label ?? k}</div>
              <div className="v5-kpi-value">{formatMetricValue(k, val, totalCurrency)}</div>
              {compareRange && <DeltaBadge deltaPct={d?.deltaPct} higherIsBetter={def?.higherIsBetter ?? true} />}
            </div>
          );
        })}
      </div>

      {totalCurrency === 'MIXED' && (
        <div className="v5-note" style={{ padding: '8px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, fontSize: '0.8rem', color: '#92400e' }}>
          Multiple currencies detected across selected accounts. Filter by account or currency for exact monetary rollups.
        </div>
      )}

      {/* Entity Tabs + Breadcrumbs */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="v5-tabs" role="tablist" aria-label="Advertising entity levels">
          {ENTITY_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={entityLevel === t.key}
              className={`v5-tab ${entityLevel === t.key ? 'is-active' : ''}`}
              onClick={() => {
                setEntityLevel(t.key);
                setPage(1);
                setSelectedIds([]);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(breadcrumbs.accountId || breadcrumbs.campaignId || breadcrumbs.adsetId) && (
          <div className="v5-breadcrumbs">
            <button
              type="button"
              onClick={() => {
                setBreadcrumbs({});
                setEntityLevel('account');
                setPage(1);
              }}
            >
              All Accounts
            </button>
            {breadcrumbs.accountId && (
              <>
                <span>/</span>
                <button
                  type="button"
                  onClick={() => {
                    setBreadcrumbs({
                      provider: breadcrumbs.provider,
                      accountId: breadcrumbs.accountId,
                      accountName: breadcrumbs.accountName,
                    });
                    setEntityLevel('campaign');
                    setPage(1);
                  }}
                >
                  {breadcrumbs.accountName ?? `Account ${breadcrumbs.accountId}`}
                </button>
              </>
            )}
            {breadcrumbs.campaignId && (
              <>
                <span>/</span>
                <button
                  type="button"
                  onClick={() => {
                    setBreadcrumbs((prev) => ({
                      provider: prev.provider,
                      accountId: prev.accountId,
                      accountName: prev.accountName,
                      campaignId: prev.campaignId,
                      campaignName: prev.campaignName,
                    }));
                    setEntityLevel('adset');
                    setPage(1);
                  }}
                >
                  {breadcrumbs.campaignName ?? `Campaign ${breadcrumbs.campaignId}`}
                </button>
              </>
            )}
            {breadcrumbs.adsetId && (
              <>
                <span>/</span>
                <strong>{breadcrumbs.adsetName ?? `Ad Set ${breadcrumbs.adsetId}`}</strong>
              </>
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ marginLeft: 'auto' }}
              onClick={() => setBreadcrumbs({})}
            >
              Reset drill-down
            </button>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      {/* Main Sticky Data Table */}
      <div className="v5-table-wrap">
        <table className="v5-table">
          <thead>
            <tr>
              <th style={{ width: 34 }}>
                <input
                  type="checkbox"
                  aria-label="Select all visible rows"
                  checked={rows.length > 0 && rows.every((r) => selectedIds.includes(`${r.provider}:${r.entity_id}`))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds(rows.map((r) => `${r.provider}:${r.entity_id}`));
                    } else {
                      setSelectedIds([]);
                    }
                  }}
                />
              </th>
              <th
                aria-sort={sortField === 'name' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                style={{ minWidth: 260 }}
              >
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
                  <span>
                    {breakdown !== 'none'
                      ? BREAKDOWN_CATALOG.find((b) => b.key === breakdown)?.label ?? 'Breakdown'
                      : ENTITY_TABS.find((t) => t.key === entityLevel)?.label ?? 'Entity'}
                  </span>
                  {sortField === 'name' && <span aria-hidden="true">{sortDir === 'desc' ? '↓' : '↑'}</span>}
                </button>
              </th>
              {breakdown === 'none' && (
                <>
                  <th aria-sort={sortField === 'provider' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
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
                      <span>Platform</span>
                      {sortField === 'provider' && <span aria-hidden="true">{sortDir === 'desc' ? '↓' : '↑'}</span>}
                    </button>
                  </th>
                  <th aria-sort={sortField === 'status' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button
                      type="button"
                      onClick={() => handleSort('status')}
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
                      <span>Status</span>
                      {sortField === 'status' && <span aria-hidden="true">{sortDir === 'desc' ? '↓' : '↑'}</span>}
                    </button>
                  </th>
                </>
              )}
              {columns.map((colKey) => {
                const def = METRIC_MAP[colKey];
                return (
                  <th
                    key={colKey}
                    className="is-num"
                    title={def?.description}
                    aria-sort={sortField === colKey ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(colKey)}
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
                      <span>{def?.shortLabel ?? colKey}</span>
                      {sortField === colKey && <span aria-hidden="true">{sortDir === 'desc' ? '↓' : '↑'}</span>}
                    </button>
                  </th>
                );
              })}
              <th className="is-num">Inspect</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (breakdown === 'none' ? 5 : 3)} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                  {loading
                    ? 'Querying PostgreSQL Data Engine...'
                    : 'No verified live rows match the current platform, date range, and filter criteria. Try expanding the date range or running Data Sync.'}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const rowKey = `${row.provider ?? 'all'}:${row.entity_id}`;
                const canDrill = breakdown === 'none' && (entityLevel === 'account' || entityLevel === 'campaign' || entityLevel === 'adset');
                return (
                  <tr key={rowKey}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
                        checked={selectedIds.includes(rowKey)}
                        onChange={() => toggleRowSelect(rowKey)}
                      />
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <button
                          type="button"
                          onClick={() => handleDrillDown(row)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            textAlign: 'left',
                            fontWeight: 600,
                            color: canDrill ? '#1d4ed8' : '#0f172a',
                            cursor: 'pointer',
                            fontSize: '0.84rem',
                          }}
                        >
                          {row.name} {canDrill ? '→' : ''}
                        </button>
                        <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                          ID: {row.entity_id}
                          {row.account_name && entityLevel !== 'account' ? ` · ${row.account_name}` : ''}
                          {row.parent_campaign_name && (entityLevel === 'adset' || entityLevel === 'ad') ? ` · ${row.parent_campaign_name}` : ''}
                        </span>
                      </div>
                    </td>
                    {breakdown === 'none' && (
                      <>
                        <td><PlatformBadge platform={row.provider} /></td>
                        <td><StatusBadge status={row.effective_status ?? row.status} /></td>
                      </>
                    )}
                    {columns.map((colKey) => {
                      const val = row[colKey] as number | string | null | undefined;
                      const cmp = row.comparison?.[colKey];
                      return (
                        <td key={colKey} className="is-num">
                          <div>{formatMetricValue(colKey, val, row.currency || totalCurrency)}</div>
                          {cmp && cmp.deltaPct !== null && (
                            <div style={{ fontSize: '0.68rem', color: cmp.deltaPct >= 0 ? '#047857' : '#b91c1c' }}>
                              {formatDeltaPercent(cmp.deltaPct)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="is-num">
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDrawerRow(row)}>
                        Details
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td />
                <td>
                  <strong>Total ({pagination.totalRows.toLocaleString()} matching)</strong>
                </td>
                {breakdown === 'none' && (
                  <>
                    <td />
                    <td />
                  </>
                )}
                {columns.map((colKey) => (
                  <td key={colKey} className="is-num">
                    {formatMetricValue(colKey, totals[colKey] as number | null | undefined, totalCurrency)}
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Pagination Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: '0.82rem', color: '#475569' }}>
        <div>
          Showing <strong>{startRow}–{endRow}</strong> of <strong>{pagination.totalRows.toLocaleString()}</strong> rows
          {selectedIds.length > 0 ? ` · ${selectedIds.length} selected` : ''}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Rows/page:
            <select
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
            Previous
          </button>
          <span>
            Page {pagination.page} / {pagination.totalPages}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      </div>

      {/* Column Selector Modal */}
      <ColumnSelectorModal
        open={showColumnModal}
        onClose={() => setShowColumnModal(false)}
        selectedColumns={columns}
        onChangeColumns={setColumns}
        savedPresets={savedPresets}
        onSavePreset={handleSavePreset}
      />

      {/* Entity & Creative Detail Drawer */}
      {drawerRow && (
        <div className="v5-drawer-backdrop" onClick={() => setDrawerRow(null)}>
          <div
            ref={drawerRef}
            className="v5-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby={drawerTitleId}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                  <PlatformBadge platform={drawerRow.provider} />
                  <StatusBadge status={drawerRow.effective_status ?? drawerRow.status} />
                  <span style={{ fontSize: '0.72rem', color: '#64748b', textTransform: 'uppercase' }}>
                    {drawerRow.entity_level ?? entityLevel}
                  </span>
                </div>
                <h2 id={drawerTitleId} style={{ margin: 0, fontSize: '1.1rem' }}>{drawerRow.name}</h2>
                <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: 2 }}>
                  ID: <code>{drawerRow.entity_id}</code> · Currency: {drawerRow.currency}
                </div>
              </div>
              <button ref={drawerCloseRef} type="button" className="btn btn-sm btn-ghost" onClick={() => setDrawerRow(null)}>
                Close
              </button>
            </div>

            {/* Hierarchy & Configuration Metadata */}
            <div style={{ padding: 12, background: '#f8fafc', borderRadius: 10, border: '1px solid #e2e8f0', fontSize: '0.8rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div><strong>Account:</strong> {drawerRow.account_name ?? drawerRow.account_id ?? '—'}</div>
              <div><strong>Timezone:</strong> {drawerRow.source_timezone ?? '—'}</div>
              {drawerRow.parent_campaign_name && (
                <div><strong>Campaign:</strong> {drawerRow.parent_campaign_name}</div>
              )}
              {drawerRow.parent_adset_name && (
                <div><strong>Ad Set / Group:</strong> {drawerRow.parent_adset_name}</div>
              )}
              {drawerRow.objective && <div><strong>Objective:</strong> {drawerRow.objective}</div>}
              {drawerRow.optimization_goal && <div><strong>Optimization:</strong> {drawerRow.optimization_goal}</div>}
              {drawerRow.ad_format && <div><strong>Format:</strong> {drawerRow.ad_format}</div>}
              {drawerRow.daily_budget != null && (
                <div><strong>Daily Budget:</strong> {formatMetricValue('spend', drawerRow.daily_budget, drawerRow.currency)}</div>
              )}
            </div>

            {/* Creative Preview Section */}
            {(drawerRow.thumbnail_url || drawerRow.creative_title || drawerRow.creative_body || drawerRow.creative_cta || entityLevel === 'creative' || entityLevel === 'ad') && (
              <div style={{ padding: 12, border: '1px solid #e2e8f0', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: '#475569' }}>
                  Creative Preview
                </div>
                {drawerRow.thumbnail_url ? (
                  <img
                    src={drawerRow.thumbnail_url}
                    alt={drawerRow.name}
                    style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 8, background: '#0f172a' }}
                  />
                ) : (
                  <div style={{ padding: 16, borderRadius: 8, background: '#f1f5f9', color: '#64748b', fontSize: '0.78rem', textAlign: 'center' }}>
                    Creative media preview URL not returned by upstream MCP for this entity.
                  </div>
                )}
                {drawerRow.creative_title && <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{drawerRow.creative_title}</div>}
                {drawerRow.creative_body && <p style={{ margin: 0, fontSize: '0.8rem', color: '#334155', whiteSpace: 'pre-wrap' }}>{drawerRow.creative_body}</p>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.76rem', color: '#475569' }}>
                  {drawerRow.creative_cta && <span>CTA: <strong>{drawerRow.creative_cta}</strong></span>}
                  {drawerRow.landing_page_url && (
                    <a href={drawerRow.landing_page_url} target="_blank" rel="noreferrer" style={{ color: '#2563eb' }}>
                      Landing Page ↗
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Mini Daily Spend Trend */}
            <div style={{ padding: 12, border: '1px solid #e2e8f0', borderRadius: 10 }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: '#475569', marginBottom: 6 }}>
                Daily Spend Trend ({dateFrom} → {dateTo})
              </div>
              {drawerLoading ? (
                <div role="status" style={{ padding: '24px 12px', textAlign: 'center', color: '#64748b', fontSize: '0.82rem' }}>
                  Loading daily trend...
                </div>
              ) : drawerError ? (
                <div role="alert" style={{ padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.8rem' }}>
                  {drawerError}
                </div>
              ) : (
                <TrendLineChart series={drawerSeries} metricKey="spend" currency={drawerRow.currency || totalCurrency} height={170} />
              )}
            </div>

            {/* Key Metrics Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {[
                'spend', 'impressions', 'reach', 'frequency', 'cpm', 'clicks',
                'link_clicks', 'ctr', 'cpc', 'conversions', 'cpa', 'cvr',
                'conversion_value', 'roas', 'leads', 'video_views', 'thruplay', 'engagements',
              ].map((mk) => (
                <div key={mk} style={{ padding: '8px 10px', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                    {METRIC_MAP[mk]?.shortLabel ?? mk}
                  </div>
                  <div style={{ fontSize: '0.92rem', fontWeight: 700, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {formatMetricValue(mk, drawerRow[mk] as number | null | undefined, drawerRow.currency || totalCurrency)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
