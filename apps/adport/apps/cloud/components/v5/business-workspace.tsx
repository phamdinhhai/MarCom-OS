'use client';

import { useEffect, useMemo, useState } from 'react';
import { AdsExplorerClient } from '@/app/dashboard/marcom/explorer/ads-explorer-client';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import {
  DATE_PRESETS,
  formatMetricValue,
  resolveComparisonRange,
  resolveDatePreset,
} from '@/lib/cloud/ads-metric-catalog';
import {
  DIMENSIONS,
  METRIC_CATEGORIES,
  OVERVIEW_METRICS,
  PRESETS,
  businessMetricLabel,
  dimensionLabel,
  isBusinessDateRange,
  parseBusinessReportConfig,
  viDate,
  type BusinessContext,
  type BusinessReport,
  type BusinessReportConfig,
  type Dimension,
  type ReportSectionRequest,
  type Scope,
  type Selection,
} from '@/lib/cloud/business-report';
import type { V5SavedReport } from '@/lib/marcom-v5';
import {
  BusinessGroups,
  BusinessMetricPicker,
  BusinessTable,
  BusinessValue,
  conditionPayload,
} from './business-report-controls';
import { BusinessTrend, DEFAULT_TREND } from './business-trend';
import { UnifiedFilterBar } from './unified-filter-bar';
import { AdsDetailDrawer } from './ads-detail-drawer';

const defaultSort: BusinessReportConfig['sort'] = { field: 'c3', direction: 'desc' };
const validScope = (value: unknown): value is Scope => value === 'marketing' || value === 'sale_marketing' || value === 'sale_all';
const dimensionKeys = Object.keys(DIMENSIONS) as Dimension[];
const BI_QUICK_FIELDS: Dimension[] = ['platform', 'marketer', 'page', 'sale', 'product', 'market'];

type BiWorkspaceTab = 'performance' | 'cohort' | 'revenue';

function performanceReports(body: { items?: V5SavedReport[] } | null): V5SavedReport[] {
  return Array.isArray(body?.items) ? body.items.filter((item) => item?.config?.kind === 'business_performance_v81') : [];
}

export function useBusinessReport(payload: object | null, revision = 0) {
  const body = payload === null ? null : JSON.stringify(payload);
  const [result, setResult] = useState<{ body: string; data?: BusinessReport; error?: string }>();
  const [lastOptions, setLastOptions] = useState<BusinessReport['filterOptions']>();
  useEffect(() => {
    if (body == null) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/marcom/v6/bi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        });
        const parsed = (await res.json()) as BusinessReport & { error?: string };
        if (!res.ok) throw new Error(parsed.error ?? 'Không thể tải báo cáo.');
        if (controller.signal.aborted) return;
        setResult({ body, data: parsed });
        setLastOptions(
          Object.fromEntries(
            Object.entries(parsed.filterOptions ?? {}).map(([field, values]) => [
              field,
              values.map((value) =>
                typeof value === 'string'
                  ? { value, label: parsed.filterLabels?.[field as Dimension]?.[value] ?? dimensionLabel(field as Dimension, { [field]: value }) }
                  : value,
              ),
            ]),
          ),
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult((prev) => ({ body, data: prev?.data, error: error instanceof Error ? error.message : 'Không thể tải báo cáo.' }));
        }
      }
    }, 90);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, revision]);

  const isExact = result?.body === body;
  return {
    // Keep previous rendered data gently dimmed while refetching so filters never cause jarring blank flashes
    data: body != null ? result?.data : undefined,
    error: isExact ? result?.error : undefined,
    loading: body != null && !isExact,
    options: lastOptions,
  };
}

export function BusinessDateControls({ range, change }: { range: BusinessContext['dateRange']; change: (next: BusinessContext['dateRange']) => void }) {
  const [preset, setPreset] = useState('custom');
  return (
    <>
      <select
        aria-label="Khoảng ngày"
        value={preset}
        onChange={(e) => {
          const next = DATE_PRESETS.find((option) => option.key === e.target.value)?.key ?? 'custom';
          setPreset(next);
          if (next !== 'custom') change(resolveDatePreset(next));
        }}
      >
        {DATE_PRESETS.map((item) => (
          <option key={item.key} value={item.key}>{item.label}</option>
        ))}
      </select>
      <div className="v5-date-pair">
        <input type="date" aria-label="Từ ngày" value={range.from} onChange={(e) => { setPreset('custom'); change({ ...range, from: e.target.value }); }} />
        <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
        <input type="date" aria-label="Đến ngày" value={range.to} onChange={(e) => { setPreset('custom'); change({ ...range, to: e.target.value }); }} />
      </div>
    </>
  );
}

export function SaleScopeSelect({ value, change }: { value: Scope; change: (value: Scope) => void }) {
  return (
    <select aria-label="Phạm vi contact Sale" value={value} onChange={(e) => { if (validScope(e.target.value)) change(e.target.value); }}>
      <option value="sale_marketing">Contact Sale từ Marketing</option>
      <option value="sale_all">Tất cả nguồn contact Sale</option>
    </select>
  );
}

export function BusinessSummary({ summary, metrics }: { summary?: BusinessReport['summary']; metrics: string[] }) {
  return (
    <div className="business-summary">
      {Object.entries(METRIC_CATEGORIES).map(([category, items]) => {
        const selected = metrics.filter((key) => items.includes(key));
        if (!selected.length) return null;
        return (
          <div key={category} className={category === 'Tài chính' ? 'business-summary-group is-primary' : 'business-summary-group'}>
            <h3>{category}</h3>
            <dl>
              {selected.map((key) => (
                <div key={key}>
                  <dt>{businessMetricLabel(key)}</dt>
                  <dd><BusinessValue row={summary ?? {}} metric={key} /></dd>
                </div>
              ))}
            </dl>
          </div>
        );
      })}
    </div>
  );
}

export function BusinessCoverage({ report }: { report?: BusinessReport }) {
  const coverage = report?.coverage as {
    notes?: string[];
    marketingThroughWindow?: boolean;
    receiptsThroughWindow?: boolean;
    nonMarketingSaleObserved?: boolean;
    clickDefinition?: string;
    sources?: { template_code: string; source_max_date?: string | null; last_synced_at?: string | null }[];
  } | undefined;
  const notes = [
    ...(coverage?.notes ?? []),
    ...(coverage?.marketingThroughWindow === false ? ['Nguồn Marketing chưa phủ hết kỳ đã chọn.'] : []),
    ...(coverage?.receiptsThroughWindow === false ? ['Nguồn thanh toán chưa phủ hết kỳ đã chọn.'] : []),
    ...(coverage?.nonMarketingSaleObserved === false ? ['Chưa ghi nhận dữ liệu Sale ngoài Marketing trong kỳ đã chọn.'] : []),
    ...(coverage?.clickDefinition === 'pending' ? ['C2 chờ xác nhận loại click. Có thể chọn riêng lượt click liên kết và tất cả lượt click.'] : []),
    ...(coverage?.sources ?? []).flatMap((source) =>
      source.source_max_date ? [`${source.template_code} · Dữ liệu đến ${viDate(source.source_max_date)}`] : [],
    ),
  ];
  return (
    <div className="business-coverage">
      <span>Chi tiêu theo ngày Ads · Học phí theo ngày thanh toán · Phễu theo cohort contact</span>
      {report?.summary.currency && typeof report.summary.currency === 'string' ? <span className="business-meta-pill">{report.summary.currency}</span> : null}
      {report?.asOfDate && <span className="business-meta-pill">Chốt cohort {viDate(report.asOfDate)}</span>}
      <span className="business-kpi-legend" title="PL <28% / 28–30% / >30% · Giá C2B <70k / 70–90k / >90k · Giá C3 <180k / 180–200k / >200k">
        <i className="is-good">●</i> Đạt
        <i className="is-warn">●</i> Theo dõi
        <i className="is-bad">●</i> Vượt ngưỡng
      </span>
      {notes.length > 0 && (
        <details>
          <summary>Độ phủ nguồn ({notes.length})</summary>
          <ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function EmbeddedAds({
  context,
  selection,
  compareRange,
  onClear,
}: {
  context: BusinessContext;
  selection: Selection[];
  compareRange?: BusinessContext['dateRange'] | null;
  onClear?: () => void;
}) {
  const scopeLabel = selection.map((row) => Object.keys(row).map((field) => dimensionLabel(field as Dimension, row)).join(' / ')).join(' · ');
  return (
    <section className="business-panel business-detail" id="business-embedded-ads-section" aria-label="Chi tiết quảng cáo">
      <div className="business-section-head">
        <div className="business-inline">
          <h2>Chi tiết quảng cáo</h2>
          <span className={scopeLabel ? 'business-scope-pill is-filtered' : 'business-scope-pill'}>
            {scopeLabel ? `Đang lọc: ${scopeLabel}` : 'Toàn bộ phạm vi báo cáo'}
          </span>
        </div>
        {onClear && selection.length > 0 && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClear}>
            Bỏ chọn ({selection.length}) ×
          </button>
        )}
      </div>
      <AdsExplorerClient
        key={JSON.stringify([context, selection, compareRange])}
        initialData={null}
        initialSavedPresets={[]}
        initialLevel="ad"
        initialFrom={context.dateRange.from}
        initialTo={context.dateRange.to}
        embedded={{ context, selection, compareRange }}
      />
    </section>
  );
}

function UnifiedCohortRevenuePanel({
  tab,
  dateRange,
  filters,
}: {
  tab: 'cohort' | 'revenue';
  dateRange: { from: string; to: string };
  filters: BusinessContext['filters'];
}) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqKey = JSON.stringify({ tab, dateRange, filters });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const body = {
      mode: 'bi',
      view: tab,
      dateRange,
      platform: filters.platform?.length === 1 ? filters.platform[0] : 'all',
      product: filters.product?.length === 1 ? filters.product[0] : 'all',
      market: filters.market?.length === 1 ? filters.market[0] : 'all',
      marketer: filters.marketer?.length === 1 ? filters.marketer[0] : 'all',
      sale: filters.sale?.length === 1 ? filters.sale[0] : 'all',
    };
    fetch('/api/marcom/v6/bi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as Record<string, unknown> & { error?: string };
        if (!res.ok) throw new Error(json.error ?? 'Không thể tải dữ liệu.');
        if (!controller.signal.aborted) setData(json);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey]);

  if (error) return <p role="alert">{error}</p>;

  if (tab === 'cohort') {
    const rows = (data?.rows as Array<Record<string, unknown>>) ?? [];
    const asOf = typeof data?.asOfDate === 'string' ? data.asOfDate : null;
    const renderHorizon = (row: Record<string, unknown>, h: 1 | 7 | 14 | 30) => {
      const mature = Boolean(row[`d${h}_mature`]);
      if (!mature) {
        return <span className="business-meta-pill" title={`Tuần cohort chưa đủ ${h} ngày tính đến ${asOf ? viDate(asOf) : 'hiện tại'}`}>Chưa đủ D{h}</span>;
      }
      const rate = typeof row[`d${h}_paid_rate`] === 'number' ? (row[`d${h}_paid_rate`] as number) : null;
      const rev = typeof row[`d${h}_revenue`] === 'number' ? (row[`d${h}_revenue`] as number) : null;
      return (
        <div>
          <strong>{rate !== null ? `${(rate * 100).toFixed(1).replace('.', ',')}%` : '—'}</strong>
          {rev !== null && rev > 0 && (
            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
              {formatMetricValue('spend', rev, 'VND', 'vi')}
            </div>
          )}
        </div>
      );
    };
    return (
      <section className={loading ? 'business-panel is-fetching' : 'business-panel'}>
        <div className="business-section-head">
          <div>
            <h2>Phân tích Cohort tuần (D1 / D7 / D14 / D30)</h2>
            <p className="business-section-hint">
              Tỷ lệ khách trả tiền &amp; học phí thực thu theo từng tuần nhận contact C3 — ô chưa đủ ngày được tách rõ, không quy về 0%
              {asOf ? ` · Chốt ${viDate(asOf)}` : ''}
            </p>
          </div>
          {loading && <span className="business-meta-pill">Đang cập nhật…</span>}
        </div>
        <div className="v5-table-wrap business-table">
          <table className="v5-table">
            <thead>
              <tr>
                <th>Tuần Cohort</th>
                <th className="is-num">C3</th>
                <th className="is-num">D1 (% trả / Học phí)</th>
                <th className="is-num">D7 (% trả / Học phí)</th>
                <th className="is-num">D14 (% trả / Học phí)</th>
                <th className="is-num">D30 (% trả / Học phí)</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 24 }}>{loading ? 'Đang tải cohort…' : 'Chưa có dữ liệu cohort trong phạm vi lọc.'}</td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={String(r.weekStart ?? r.cohort ?? i)}>
                    <th scope="row">{String(r.cohort ?? r.weekStart ?? '—')}</th>
                    <td className="is-num">{typeof r.c3 === 'number' ? r.c3.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{renderHorizon(r, 1)}</td>
                    <td className="is-num">{renderHorizon(r, 7)}</td>
                    <td className="is-num">{renderHorizon(r, 14)}</td>
                    <td className="is-num">{renderHorizon(r, 30)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  const paymentDateTotal = typeof data?.paymentDateTotal === 'number' ? data.paymentDateTotal : null;
  const cohortTotal = typeof data?.cohortTotal === 'number' ? data.cohortTotal : null;
  const mappedAdsTotal = typeof data?.mappedAdsTotal === 'number' ? data.mappedAdsTotal : null;
  const unmappedPaymentTotal = typeof data?.unmappedPaymentTotal === 'number' ? data.unmappedPaymentTotal : null;
  const byPaymentDate = (data?.byPaymentDate as Array<Record<string, unknown>>) ?? [];
  const byContactCohort = (data?.byContactCohort as Array<Record<string, unknown>>) ?? [];
  const byMappedAds = (data?.byMappedAds as Array<Record<string, unknown>>) ?? [];

  return (
    <section className={loading ? 'business-panel is-fetching' : 'business-panel'}>
      <div className="business-section-head">
        <div>
          <h2>Doanh thu 3 góc nhìn (Ngày thu · Cohort Contact · Gán Ads xác thực)</h2>
          <p className="business-section-hint">Phân tách rõ tiền thực thu theo ngày giao dịch, doanh thu gắn theo ngày tạo C3 và phần đã phân bổ về Ads xác thực (giữ riêng doanh thu chưa gán)</p>
        </div>
        {loading && <span className="business-meta-pill">Đang cập nhật…</span>}
      </div>
      <div className="business-summary">
        <div className="business-summary-group is-primary">
          <h3>Tổng hợp 3 góc nhìn</h3>
          <dl>
            <div>
              <dt>1. Theo ngày thanh toán</dt>
              <dd>{formatMetricValue('spend', paymentDateTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>2. Theo Cohort Contact C3</dt>
              <dd>{formatMetricValue('spend', cohortTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>3. Đã gán Ads xác thực</dt>
              <dd>{formatMetricValue('spend', mappedAdsTotal, 'VND', 'vi')}</dd>
            </div>
            <div>
              <dt>Chưa gán Ads (giữ riêng)</dt>
              <dd>{formatMetricValue('spend', unmappedPaymentTotal, 'VND', 'vi')}</dd>
            </div>
          </dl>
        </div>
      </div>

      {byPaymentDate.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h3 style={{ fontSize: '0.84rem', fontWeight: 700, margin: '0 0 8px', color: '#334155' }}>Chi tiết theo ngày thanh toán · Sản phẩm</h3>
          <div className="v5-table-wrap business-table">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th className="is-num">Số giao dịch</th>
                  <th className="is-num">Khách đóng tiền</th>
                  <th className="is-num">Học phí thực thu</th>
                </tr>
              </thead>
              <tbody>
                {byPaymentDate.map((p, idx) => (
                  <tr key={String(p.product ?? idx)}>
                    <th scope="row">{String(p.product ?? 'Chưa xác định').toUpperCase()}</th>
                    <td className="is-num">{typeof p.transactions === 'number' ? p.transactions.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof p.uniquePayers === 'number' ? p.uniquePayers.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{formatMetricValue('spend', typeof p.amount === 'number' ? p.amount : null, 'VND', 'vi')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {byContactCohort.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h3 style={{ fontSize: '0.84rem', fontWeight: 700, margin: '0 0 8px', color: '#334155' }}>Chi tiết theo Cohort Contact C3 · Sản phẩm</h3>
          <div className="v5-table-wrap business-table">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th className="is-num">C3</th>
                  <th className="is-num">Đã trả tiền</th>
                  <th className="is-num">L8 (Đóng đủ)</th>
                  <th className="is-num">Doanh thu cohort</th>
                </tr>
              </thead>
              <tbody>
                {byContactCohort.map((p, idx) => (
                  <tr key={String(p.product ?? idx)}>
                    <th scope="row">{String(p.product ?? 'Chưa xác định').toUpperCase()}</th>
                    <td className="is-num">{typeof p.c3 === 'number' ? p.c3.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof p.paid_any === 'number' ? p.paid_any.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof p.l8 === 'number' ? p.l8.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{formatMetricValue('spend', typeof p.amount === 'number' ? p.amount : null, 'VND', 'vi')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {byMappedAds.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h3 style={{ fontSize: '0.84rem', fontWeight: 700, margin: '0 0 8px', color: '#334155' }}>Top Ads có doanh thu gán xác thực</h3>
          <div className="v5-table-wrap business-table">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Mã Ads / Tracking</th>
                  <th>Nền tảng</th>
                  <th className="is-num">Giao dịch</th>
                  <th className="is-num">Khách đóng</th>
                  <th className="is-num">Doanh thu xác thực</th>
                </tr>
              </thead>
              <tbody>
                {byMappedAds.slice(0, 15).map((r, idx) => (
                  <tr key={String(r.entityId ?? idx)}>
                    <th scope="row">{String(r.tracking ?? r.entityId ?? '—')}</th>
                    <td>{String(r.provider ?? '—')}</td>
                    <td className="is-num">{typeof r.transactions === 'number' ? r.transactions.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{typeof r.uniquePayers === 'number' ? r.uniquePayers.toLocaleString('vi-VN') : '—'}</td>
                    <td className="is-num">{formatMetricValue('spend', typeof r.amount === 'number' ? r.amount : null, 'VND', 'vi')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export function BusinessWorkspace({ initialFrom, initialTo, initialTab = 'performance' }: {
  initialFrom: string;
  initialTo: string;
  initialTab?: BiWorkspaceTab;
}) {
  const { state: global, updateState: updateGlobal } = useGlobalAnalysis();
  const [activeTab, setActiveTab] = useState<BiWorkspaceTab>(initialTab);
  const [initialized, setInitialized] = useState(false);
  const [context, setContext] = useState<BusinessReportConfig['context']>({
    dateRange: { from: initialFrom, to: initialTo },
    scope: 'marketing',
    filters: {},
    groupBy: ['marketer'],
  });
  const [metrics, setMetrics] = useState(PRESETS[2]!.metrics);
  const [trend, setTrend] = useState(DEFAULT_TREND);
  const [sort, setSort] = useState(defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [restoreError, setRestoreError] = useState('');
  const [selection, setSelection] = useState<Selection[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saved, setSaved] = useState<V5SavedReport[]>([]);
  const [saveName, setSaveName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const validated = useMemo(
    () => parseBusinessReportConfig({ kind: 'business_performance_v81', context, metrics, trend, sort, pagination: { page, pageSize } }),
    [context, metrics, trend, sort, page, pageSize],
  );
  const view = validated.data;
  const valid = view !== undefined;
  const payload = view
    ? { ...view.context, conditions: conditionPayload(view.context.conditions), metricConditions: conditionPayload(view.context.metricConditions, true) }
    : null;
  const copilotContext = JSON.stringify(payload);

  useEffect(() => {
    if (initialized && valid) updateGlobal({ businessReport: JSON.parse(copilotContext) as BusinessContext, activeReport: 'performance' });
    return () => {
      updateGlobal({ businessReport: undefined });
    };
  }, [initialized, valid, copilotContext, updateGlobal]);

  const report = useBusinessReport(
    initialized && view && activeTab === 'performance'
      ? {
          ...payload,
          mode: 'bi',
          view: 'performance',
          sort,
          pagination: view.pagination,
          columns: [...context.groupBy, ...metrics],
          trend: { grain: trend.grain, groupBy: trend.groupBy, metrics: trend.metrics },
        }
      : null,
  );

  function restore(input: unknown, error: string) {
    const restored = parseBusinessReportConfig(input);
    if (!restored.success) {
      setRestoreError(error);
      return;
    }
    const config = restored.data;
    setContext(config.context);
    setMetrics(config.metrics);
    setTrend(config.trend);
    setSort(config.sort);
    setSelection([]);
    setDrawerOpen(false);
    setPage(config.pagination.page);
    setPageSize(config.pagination.pageSize);
    setRestoreError('');
  }

  useEffect(() => {
    const encoded = new URLSearchParams(location.search).get('bao-cao');
    if (encoded !== null) {
      const error = 'Cấu hình báo cáo trong URL không hợp lệ. Đang hiển thị báo cáo mặc định.';
      try {
        restore(JSON.parse(encoded), error);
      } catch {
        setRestoreError(error);
      }
    } else {
      setContext((old) => ({
        ...old,
        dateRange: isBusinessDateRange(global.dateRange) ? global.dateRange : old.dateRange,
        filters: global.platforms.length === 1 ? { platform: global.platforms } : {},
      }));
    }
    setInitialized(true);
    fetch('/api/marcom/v5/saved-reports?kind=report')
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { items?: V5SavedReport[] } | null) => {
        setSaved(performanceReports(body));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const encodedView = view ? JSON.stringify(view) : '';
  useEffect(() => {
    if (!initialized || !encodedView) return;
    const url = new URL(location.href);
    url.searchParams.set('bao-cao', encodedView);
    history.replaceState(history.state, '', url);
  }, [encodedView, initialized]);

  const updateContext = (next: Partial<BusinessReportConfig['context']>) => {
    setContext((old) => ({ ...old, ...next }));
    if (next.groupBy && dimensionKeys.some((key) => key === sort.field) && !next.groupBy.some((key) => key === sort.field)) {
      setSort(defaultSort);
    }
    setSelection([]);
    setDrawerOpen(false);
    setPage(1);
  };

  const runFileAction = async (format?: 'csv' | 'xlsx', exportAll = true) => {
    if (!view || !payload) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch(format ? '/api/marcom/v6/bi' : '/api/marcom/v5/saved-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          format
            ? { ...payload, mode: 'export', view: 'performance', columns: [...context.groupBy, ...metrics], sort, pagination: view.pagination, format, exportAll }
            : { name: saveName.trim(), reportKind: 'report', config: view },
        ),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Không thể thực hiện thao tác.');
      }
      if (format) {
        const url = URL.createObjectURL(await res.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = `bao-cao-${context.dateRange.from}-${context.dateRange.to}.${format}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const list = await fetch('/api/marcom/v5/saved-reports?kind=report');
        if (list.ok) {
          const body = (await list.json()) as { items: V5SavedReport[] };
          setSaved(performanceReports(body));
        }
        setMessage('Đã lưu báo cáo.');
        setSaveName('');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể thực hiện thao tác.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (next: Selection) => {
    setSelection((old) => {
      const exists = old.some((item) => JSON.stringify(item) === JSON.stringify(next));
      const updated = exists ? old.filter((item) => JSON.stringify(item) !== JSON.stringify(next)) : [...old, next];
      if (updated.length > 0) setDrawerOpen(true);
      else setDrawerOpen(false);
      return updated;
    });
  };

  const validRange = isBusinessDateRange(context.dateRange);
  const totalPages = report.data?.pagination?.totalPages ?? 1;

  return (
    <div className="business-workspace">
      {/* Clean Page Header + Unified Workspace Tabs */}
      <div className="business-section-head">
        <div>
          <h1>Báo cáo kinh doanh Marketing &amp; Sale</h1>
        </div>
        <div className="business-segmented" role="tablist" aria-label="Phân hệ báo cáo kinh doanh">
          {([
            ['performance', 'Hiệu suất & Ads'],
            ['cohort', 'Cohort D1–D30'],
            ['revenue', 'Doanh thu 3 góc nhìn'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              className={activeTab === key ? 'is-active' : undefined}
              onClick={() => setActiveTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Single Unified Filter Bar (Cascading Facets + 1-Click KPI Filter + Advanced Drawer) */}
      <UnifiedFilterBar
        dateRange={context.dateRange}
        onDateRangeChange={(dateRange) => {
          const nextValid = isBusinessDateRange(dateRange);
          updateContext({
            dateRange,
            asOfDate: context.asOfDate && context.asOfDate >= dateRange.to ? context.asOfDate : undefined,
            compareRange: context.compareRange && nextValid ? resolveComparisonRange(dateRange.from, dateRange.to, 'prev_period') : null,
          });
          if (nextValid) updateGlobal({ dateRange });
        }}
        scope={context.scope}
        filters={context.filters}
        onFiltersChange={(filters) => {
          updateContext({ filters });
          const platforms = filters.platform?.filter((item): item is 'meta' | 'tiktok' => item === 'meta' || item === 'tiktok');
          updateGlobal({ platforms: platforms?.length ? platforms : ['meta', 'tiktok'] });
        }}
        conditions={context.conditions}
        metricConditions={context.metricConditions}
        onConditionsChange={(conditions, metricConditions) => updateContext({ conditions, metricConditions })}
        options={report.options}
        quickFields={BI_QUICK_FIELDS}
        allowedFields={dimensionKeys}
        showKpiQuickFilter={activeTab === 'performance'}
        rightSlot={
          activeTab === 'performance' ? (
            <div className="business-inline">
              <select
                aria-label="Báo cáo đã lưu"
                className="ufb-select"
                value=""
                onChange={(e) => {
                  const item = saved.find((value) => value.id === e.target.value);
                  if (item) restore(item.config, 'Cấu hình báo cáo đã lưu không hợp lệ. Báo cáo hiện tại không thay đổi.');
                }}
              >
                <option value="" disabled>Đã lưu ({saved.length})</option>
                {saved.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
              <details className="business-picker">
                <summary>Lưu / Xuất</summary>
                <div className="business-picker-popover">
                  <div className="business-inline">
                    <input aria-label="Tên báo cáo" placeholder="Đặt tên chế độ xem..." value={saveName} onChange={(e) => setSaveName(e.target.value)} />
                    <button type="button" className="btn btn-sm btn-primary" disabled={!saveName.trim() || busy || !valid} onClick={() => void runFileAction()}>
                      Lưu báo cáo
                    </button>
                  </div>
                  <div className="business-inline" style={{ marginTop: 8 }}>
                    {(['csv', 'xlsx'] as const).flatMap((format) =>
                      [true, false].map((all) => (
                        <button
                          key={`${format}-${all}`}
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={busy || !report.data}
                          onClick={() => void runFileAction(format, all)}
                        >
                          {format.toUpperCase()} · {all ? 'Tất cả' : 'Trang này'}
                        </button>
                      )),
                    )}
                  </div>
                </div>
              </details>
            </div>
          ) : undefined
        }
      />

      {message && <p role="status" className="business-inline-note">{message}</p>}
      {restoreError && <p role="alert">{restoreError}</p>}
      {!validRange && <p role="alert">Chọn khoảng ngày hợp lệ, tối đa 367 ngày.</p>}
      {validRange && !valid && <p role="alert">Cấu hình báo cáo không hợp lệ. Kiểm tra bộ lọc và điều kiện đã chọn.</p>}
      {report.error && <p role="alert">{report.error}</p>}

      {activeTab !== 'performance' ? (
        <UnifiedCohortRevenuePanel tab={activeTab} dateRange={context.dateRange} filters={context.filters} />
      ) : (
        <>
          {/* 1-Click Report Focus Presets */}
          <div className="business-presets" role="group" aria-label="Mẫu báo cáo nhanh">
            {PRESETS.map((preset) => {
              const active = context.scope === preset.scope && JSON.stringify(context.groupBy) === JSON.stringify(preset.groupBy);
              return (
                <button
                  key={preset.name}
                  type="button"
                  className={active ? 'business-chip is-active' : 'business-chip'}
                  aria-pressed={active}
                  onClick={() => {
                    updateContext({ scope: preset.scope, groupBy: preset.groupBy, metricConditions: undefined });
                    setMetrics(preset.metrics);
                    setSort(preset.scope === 'marketing' ? defaultSort : { field: 'l1', direction: 'desc' });
                  }}
                >
                  {preset.name}
                </button>
              );
            })}
            {context.scope !== 'marketing' && <SaleScopeSelect value={context.scope} change={(scope) => updateContext({ scope })} />}
          </div>

          <section className={report.loading ? 'business-panel is-fetching' : 'business-panel'}>
            <div className="business-section-head">
              <h2>Kết quả toàn phạm vi</h2>
              <div className="business-inline">
                {report.loading && <span className="business-meta-pill">Đang cập nhật…</span>}
                <BusinessMetricPicker label="⚙ Chỉ số" value={metrics} change={setMetrics} defaults={OVERVIEW_METRICS} />
              </div>
            </div>
            <BusinessCoverage report={report.data} />
            <BusinessSummary summary={report.data?.summary} metrics={metrics} />
          </section>

          <section className={report.loading ? 'business-panel is-fetching' : 'business-panel'}>
            <div className="business-section-head">
              <div>
                <h2>Phân tích theo nhóm</h2>
                <p className="business-section-hint">Tích chọn 1 hoặc nhiều dòng để mở Ngăn trượt Chi tiết quảng cáo ngay bên phải</p>
              </div>
              <div className="business-inline">
                {selection.length > 0 && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => setDrawerOpen(true)}>
                    Xem Chi tiết Ads ({selection.length}) →
                  </button>
                )}
                <BusinessGroups value={context.groupBy} change={(groupBy) => updateContext({ groupBy })} allowed={dimensionKeys} />
              </div>
            </div>
            <BusinessTable
              block={report.data}
              groupBy={context.groupBy}
              metrics={metrics}
              selection={selection}
              toggle={toggle}
              sort={sort}
              sortBy={(field) => {
                setPage(1);
                setSort({ field, direction: field === sort.field && sort.direction === 'desc' ? 'asc' : 'desc' });
              }}
            />
            <div className="business-inline" style={{ marginTop: 8 }}>
              {selection.length > 0 && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setSelection([]); setDrawerOpen(false); }}>
                  Bỏ chọn {selection.length} nhóm
                </button>
              )}
              {report.data && (totalPages > 1 || page > 1) && (
                <>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPage(Math.min(page - 1, totalPages))}>
                    Trang trước
                  </button>
                  <span>{page} / {totalPages}</span>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                    Trang sau
                  </button>
                </>
              )}
            </div>
          </section>

          <BusinessTrend
            trend={trend}
            change={setTrend}
            rows={report.data?.trend?.rows ?? []}
            range={context.dateRange}
            allowed={dimensionKeys}
            comparison={context.compareRange ? { range: context.compareRange, rows: report.data?.trend?.comparisonRows ?? [] } : undefined}
            toggleComparison={
              validRange
                ? (enabled) => updateContext({ compareRange: enabled ? resolveComparisonRange(context.dateRange.from, context.dateRange.to, 'prev_period') : null })
                : undefined
            }
          />

          {/* Slide-over Side Drawer for Detailed Ads without interrupting vertical flow */}
          {valid && payload && (
            <AdsDetailDrawer
              open={drawerOpen && selection.length > 0}
              context={payload}
              selection={selection}
              compareRange={context.compareRange}
              onClose={() => setDrawerOpen(false)}
            />
          )}
        </>
      )}
    </div>
  );
}

export function overviewSections(saleScope: Scope, marketerGroups: Dimension[], saleGroups: Dimension[]): ReportSectionRequest[] {
  return [
    { key: 'channels', scope: 'marketing', groupBy: ['platform'] },
    { key: 'marketers', scope: 'marketing', groupBy: marketerGroups },
    { key: 'sales', scope: saleScope, groupBy: saleGroups },
  ];
}
