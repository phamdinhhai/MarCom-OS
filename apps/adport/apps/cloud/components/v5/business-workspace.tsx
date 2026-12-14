'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AskAiButton } from '@/components/v7/global-copilot';
import { AdsExplorerClient } from '@/app/dashboard/marcom/explorer/ads-explorer-client';
import { useGlobalAnalysis } from '@/lib/cloud/analysis-context';
import { DATE_PRESETS, resolveComparisonRange, resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import {
  DIMENSIONS, METRIC_CATEGORIES, OVERVIEW_METRICS, PRESETS,
  businessMetricLabel, dimensionLabel, isBusinessDateRange, parseBusinessReportConfig, viDate,
  type BusinessContext, type BusinessReport, type BusinessReportConfig, type Dimension, type ReportSectionRequest, type Scope, type Selection,
} from '@/lib/cloud/business-report';
import type { V5SavedReport } from '@/lib/marcom-v5';
import {
  BusinessFilters, BusinessGroups, BusinessMetricPicker, BusinessTable, BusinessValue, conditionPayload,
} from './business-report-controls';
import { BusinessTrend, DEFAULT_TREND } from './business-trend';

const defaultSort: BusinessReportConfig['sort'] = { field: 'c3', direction: 'desc' };
const validScope = (value: unknown): value is Scope => value === 'marketing' || value === 'sale_marketing' || value === 'sale_all';
const dimensionKeys = Object.keys(DIMENSIONS) as Dimension[];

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
        const res = await fetch('/api/marcom/v6/bi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal });
        const parsed = await res.json() as BusinessReport & { error?: string };
        if (!res.ok) throw new Error(parsed.error ?? 'Không thể tải báo cáo.');
        if (controller.signal.aborted) return;
        setResult({ body, data: parsed });
        setLastOptions(Object.fromEntries(Object.entries(parsed.filterOptions ?? {}).map(([field, values]) => [field,
          values.map((value) => typeof value === 'string' ? { value, label: parsed.filterLabels?.[field as Dimension]?.[value] ?? dimensionLabel(field as Dimension, { [field]: value }) } : value),
        ])));
      } catch (error) {
        if (!controller.signal.aborted) setResult({ body, error: error instanceof Error ? error.message : 'Không thể tải báo cáo.' });
      }
    }, 120);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [body, revision]);
  return { data: result?.body === body ? result?.data : undefined, error: result?.body === body ? result?.error : undefined,
    loading: body != null && result?.body !== body, options: lastOptions };
}

export function BusinessDateControls({ range, change }: { range: BusinessContext['dateRange']; change: (next: BusinessContext['dateRange']) => void }) {
  const [preset, setPreset] = useState('custom');
  return <>
    <select aria-label="Khoảng ngày" value={preset} onChange={(e) => {
      const next = DATE_PRESETS.find((option) => option.key === e.target.value)?.key ?? 'custom';
      setPreset(next);
      if (next !== 'custom') change(resolveDatePreset(next));
    }}>
      {DATE_PRESETS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
    </select>
    <div className="v5-date-pair">
      <input type="date" aria-label="Từ ngày" value={range.from} onChange={(e) => { setPreset('custom'); change({ ...range, from: e.target.value }); }} />
      <span style={{ fontSize: '0.78rem', color: '#64748b' }}>→</span>
      <input type="date" aria-label="Đến ngày" value={range.to} onChange={(e) => { setPreset('custom'); change({ ...range, to: e.target.value }); }} />
    </div>
  </>;
}

export function SaleScopeSelect({ value, change }: { value: Scope; change: (value: Scope) => void }) {
  return <select aria-label="Phạm vi contact Sale" value={value} onChange={(e) => { if (validScope(e.target.value)) change(e.target.value); }}>
    <option value="sale_marketing">Contact Sale từ Marketing</option>
    <option value="sale_all">Tất cả nguồn contact Sale</option>
  </select>;
}

export function BusinessSummary({ summary, metrics }: { summary?: BusinessReport['summary']; metrics: string[] }) {
  return <div className="business-summary">
    {Object.entries(METRIC_CATEGORIES).map(([category, items]) => {
      const selected = metrics.filter((key) => items.includes(key));
      if (!selected.length) return null;
      return <div key={category} className={category === 'Tài chính' ? 'business-summary-group is-primary' : 'business-summary-group'}><h3>{category}</h3>
        <dl>{selected.map((key) => <div key={key}><dt>{businessMetricLabel(key)}</dt><dd><BusinessValue row={summary ?? {}} metric={key} /></dd></div>)}</dl>
      </div>;
    })}
  </div>;
}

export function BusinessCoverage({ report }: { report?: BusinessReport }) {
  const coverage = report?.coverage as { notes?: string[]; marketingThroughWindow?: boolean; receiptsThroughWindow?: boolean; nonMarketingSaleObserved?: boolean;
    clickDefinition?: string; sources?: { template_code: string; source_max_date?: string | null; last_synced_at?: string | null }[] } | undefined;
  const notes = [
    ...(coverage?.notes ?? []),
    ...(coverage?.marketingThroughWindow === false ? ['Nguồn Marketing chưa phủ hết kỳ đã chọn.'] : []),
    ...(coverage?.receiptsThroughWindow === false ? ['Nguồn thanh toán chưa phủ hết kỳ đã chọn.'] : []),
    ...(coverage?.nonMarketingSaleObserved === false ? ['Chưa ghi nhận dữ liệu Sale ngoài Marketing trong kỳ đã chọn.'] : []),
    ...(coverage?.clickDefinition === 'pending' ? ['C2 chờ xác nhận loại click. Có thể chọn riêng lượt click liên kết và tất cả lượt click.'] : []),
    ...(coverage?.sources ?? []).flatMap((source) => source.source_max_date ? [`${source.template_code} · Dữ liệu đến ${viDate(source.source_max_date)}`] : []),
  ];
  return <div className="business-coverage">
    <span>Chi tiêu theo ngày Ads · Học phí theo ngày thanh toán · Phễu theo cohort contact</span>
    {report?.summary.currency && typeof report.summary.currency === 'string' ? <span className="business-meta-pill">{report.summary.currency}</span> : null}
    {report?.asOfDate && <span className="business-meta-pill">Chốt cohort {viDate(report.asOfDate)}</span>}
    <span className="business-kpi-legend" title="PL <28% / 28–30% / >30% · Giá C2B <70k / 70–90k / >90k · Giá C3 <180k / 180–200k / >200k">
      <i className="is-good">●</i> Đạt
      <i className="is-warn">●</i> Theo dõi
      <i className="is-bad">●</i> Vượt ngưỡng
    </span>
    {notes.length > 0 && <details><summary>Độ phủ nguồn ({notes.length})</summary><ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul></details>}
  </div>;
}

export function EmbeddedAds({ context, selection, compareRange, onClear }: {
  context: BusinessContext; selection: Selection[]; compareRange?: BusinessContext['dateRange'] | null; onClear?: () => void;
}) {
  const scopeLabel = selection.map((row) => Object.keys(row).map((field) => dimensionLabel(field as Dimension, row)).join(' / ')).join(' · ');
  return <section className="business-panel business-detail" id="business-embedded-ads-section" aria-label="Chi tiết quảng cáo">
    <div className="business-section-head">
      <div className="business-inline">
        <h2>Chi tiết quảng cáo</h2>
        <span className={scopeLabel ? 'business-scope-pill is-filtered' : 'business-scope-pill'}>
          {scopeLabel ? `Đang lọc: ${scopeLabel}` : 'Toàn bộ phạm vi báo cáo'}
        </span>
      </div>
      {onClear && selection.length > 0 && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClear}>Bỏ chọn ({selection.length}) ×</button>
      )}
    </div>
    <AdsExplorerClient key={JSON.stringify([context, selection, compareRange])} initialData={null} initialSavedPresets={[]} initialLevel="ad"
      initialFrom={context.dateRange.from} initialTo={context.dateRange.to} embedded={{ context, selection, compareRange }} />
  </section>;
}

export function BusinessWorkspace({ initialFrom, initialTo }: { initialFrom: string; initialTo: string }) {
  const { state: global, updateState: updateGlobal } = useGlobalAnalysis();
  const [initialized, setInitialized] = useState(false);
  const [context, setContext] = useState<BusinessReportConfig['context']>({
    dateRange: { from: initialFrom, to: initialTo }, scope: 'marketing', filters: {}, groupBy: ['marketer'],
  });
  const [metrics, setMetrics] = useState(PRESETS[2]!.metrics);
  const [trend, setTrend] = useState(DEFAULT_TREND);
  const [sort, setSort] = useState(defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [restoreVersion, setRestoreVersion] = useState(0);
  const [restoreError, setRestoreError] = useState('');
  const [selection, setSelection] = useState<Selection[]>([]);
  const [saved, setSaved] = useState<V5SavedReport[]>([]);
  const [saveName, setSaveName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const validated = useMemo(() => parseBusinessReportConfig({
    kind: 'business_performance_v81', context, metrics, trend, sort, pagination: { page, pageSize },
  }), [context, metrics, trend, sort, page, pageSize]);
  const view = validated.data;
  const valid = view !== undefined;
  const payload = view ? { ...view.context, conditions: conditionPayload(view.context.conditions), metricConditions: conditionPayload(view.context.metricConditions, true) } : null;
  const copilotContext = JSON.stringify(payload);
  useEffect(() => {
    if (initialized && valid) updateGlobal({ businessReport: JSON.parse(copilotContext) as BusinessContext, activeReport: 'performance' });
    return () => { updateGlobal({ businessReport: undefined }); };
  }, [initialized, valid, copilotContext, updateGlobal]);
  const report = useBusinessReport(initialized && view ? {
    ...payload, mode: 'bi', view: 'performance', sort, pagination: view.pagination, columns: [...context.groupBy, ...metrics],
    trend: { grain: trend.grain, groupBy: trend.groupBy, metrics: trend.metrics },
  } : null);

  function restore(input: unknown, error: string) {
    const restored = parseBusinessReportConfig(input);
    if (!restored.success) { setRestoreError(error); return; }
    const config = restored.data;
    setContext(config.context); setMetrics(config.metrics); setTrend(config.trend); setSort(config.sort);
    setSelection([]); setPage(config.pagination.page); setPageSize(config.pagination.pageSize);
    setRestoreVersion((count) => count + 1);
    setRestoreError('');
  }

  useEffect(() => {
    const encoded = new URLSearchParams(location.search).get('bao-cao');
    if (encoded !== null) {
      const error = 'Cấu hình báo cáo trong URL không hợp lệ. Đang hiển thị báo cáo mặc định.';
      try { restore(JSON.parse(encoded), error); } catch { setRestoreError(error); }
    } else {
      setContext((old) => ({ ...old, dateRange: isBusinessDateRange(global.dateRange) ? global.dateRange : old.dateRange,
        filters: global.platforms.length === 1 ? { platform: global.platforms } : {} }));
    }
    setInitialized(true);
    fetch('/api/marcom/v5/saved-reports?kind=report').then((res) => res.ok ? res.json() : null).then((body: { items?: V5SavedReport[] } | null) => {
      setSaved(performanceReports(body));
    }).catch(() => {});
    // Read URL and global defaults once when entering the workspace.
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
    setSelection([]); setPage(1);
  };
  const runFileAction = async (format?: 'csv' | 'xlsx', exportAll = true) => {
    if (!view || !payload) return;
    setBusy(true); setMessage('');
    try {
      const res = await fetch(format ? '/api/marcom/v6/bi' : '/api/marcom/v5/saved-reports', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(format ? { ...payload, mode: 'export', view: 'performance', columns: [...context.groupBy, ...metrics],
          sort, pagination: view.pagination, format, exportAll }
          : { name: saveName.trim(), reportKind: 'report', config: view }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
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
          const body = await list.json() as { items: V5SavedReport[] };
          setSaved(performanceReports(body));
        }
        setMessage('Đã lưu báo cáo.'); setSaveName('');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể thực hiện thao tác.');
    } finally { setBusy(false); }
  };
  const toggle = (next: Selection) => setSelection((old) => old.some((item) => JSON.stringify(item) === JSON.stringify(next))
    ? old.filter((item) => JSON.stringify(item) !== JSON.stringify(next)) : [...old, next]);
  const allowed = dimensionKeys;
  const validRange = isBusinessDateRange(context.dateRange);
  const totalPages = report.data?.pagination?.totalPages ?? 1;

  return <div className="business-workspace">
    <div className="business-section-head"><h1>Báo cáo kinh doanh Marketing &amp; Sale</h1>
      <div className="business-inline">
        <Link className="btn btn-sm btn-ghost" href="/dashboard/marcom/bi?view=cohort">Cohort và doanh thu</Link>
        <AskAiButton label="Phân tích với Copilot" prompt={`Phân tích cấu hình báo cáo EDURA này: ${JSON.stringify(payload)}.`} />
      </div>
    </div>
    <div className="business-presets" role="group" aria-label="Mẫu báo cáo nhanh">
      {PRESETS.map((preset) => {
        const active = context.scope === preset.scope && JSON.stringify(context.groupBy) === JSON.stringify(preset.groupBy);
        return <button key={preset.name} type="button" className={active ? 'business-chip is-active' : 'business-chip'}
          aria-pressed={active}
          onClick={() => {
            updateContext({ scope: preset.scope, groupBy: preset.groupBy, metricConditions: undefined });
            setMetrics(preset.metrics);
            setSort(preset.scope === 'marketing' ? defaultSort : { field: 'l1', direction: 'desc' });
          }}>{preset.name}</button>;
      })}
    </div>
    <div className="v5-toolbar business-inline">
      <BusinessDateControls range={context.dateRange} change={(dateRange) => {
        const nextValid = isBusinessDateRange(dateRange);
        updateContext({ dateRange, asOfDate: context.asOfDate && context.asOfDate >= dateRange.to ? context.asOfDate : undefined,
          compareRange: context.compareRange && nextValid ? resolveComparisonRange(dateRange.from, dateRange.to, 'prev_period') : null });
        if (nextValid) updateGlobal({ dateRange });
      }} />
      {context.scope !== 'marketing' && <SaleScopeSelect value={context.scope} change={(scope) => updateContext({ scope })} />}
      <select aria-label="Báo cáo đã lưu" value="" onChange={(e) => {
        const item = saved.find((value) => value.id === e.target.value);
        if (item) restore(item.config, 'Cấu hình báo cáo đã lưu không hợp lệ. Báo cáo hiện tại không thay đổi.');
      }}><option value="" disabled>Báo cáo đã lưu ({saved.length})</option>{saved.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <details className="business-picker"><summary>Lưu hoặc xuất</summary>
        <div className="business-picker-popover">
          <div className="business-inline"><input aria-label="Tên báo cáo" placeholder="Đặt tên chế độ xem..." value={saveName} onChange={(e) => setSaveName(e.target.value)} />
            <button type="button" className="btn btn-sm btn-primary" disabled={!saveName.trim() || busy || !valid} onClick={() => void runFileAction()}>Lưu báo cáo</button>
          </div>
          <div className="business-inline" style={{ marginTop: 8 }}>{(['csv', 'xlsx'] as const).flatMap((format) => [true, false].map((all) => (
            <button key={`${format}-${all}`} type="button" className="btn btn-sm btn-ghost" disabled={busy || !report.data}
              onClick={() => void runFileAction(format, all)}>{format.toUpperCase()} · {all ? 'Tất cả kết quả' : 'Trang hiện tại'}</button>
          )))}</div>
        </div>
      </details>
      <BusinessFilters key={restoreVersion} values={context.filters} options={report.options} allowed={allowed} change={(filters) => {
        updateContext({ filters });
        const platforms = filters.platform?.filter((item): item is 'meta' | 'tiktok' => item === 'meta' || item === 'tiktok');
        updateGlobal({ platforms: platforms?.length ? platforms : ['meta', 'tiktok'] });
      }} conditions={context.conditions} metricConditions={context.metricConditions}
        changeConditions={(conditions, metricConditions) => updateContext({ conditions, metricConditions })} />
    </div>
    {message && <p role="status">{message}</p>}
    {restoreError && <p role="alert">{restoreError}</p>}
    {!validRange && <p role="alert">Chọn khoảng ngày hợp lệ, tối đa 367 ngày.</p>}
    {validRange && !valid && <p role="alert">Cấu hình báo cáo không hợp lệ. Kiểm tra bộ lọc và điều kiện đã chọn.</p>}
    {report.loading && <p role="status">Đang tải báo cáo…</p>}
    {report.error && <p role="alert">{report.error}</p>}
    <section className="business-panel"><div className="business-section-head"><h2>Kết quả toàn phạm vi</h2>
      <BusinessMetricPicker value={metrics} change={setMetrics} defaults={OVERVIEW_METRICS} /></div>
      <BusinessCoverage report={report.data} />
      <BusinessSummary summary={report.data?.summary} metrics={metrics} />
    </section>
    <section className="business-panel"><div className="business-section-head"><h2>Phân tích theo nhóm</h2>
      <BusinessGroups value={context.groupBy} change={(groupBy) => updateContext({ groupBy })} allowed={allowed} /></div>
      <BusinessTable block={report.data} groupBy={context.groupBy} metrics={metrics} selection={selection}
        toggle={toggle} sort={sort} sortBy={(field) => { setPage(1); setSort({ field, direction: field === sort.field && sort.direction === 'desc' ? 'asc' : 'desc' }); }} />
      <div className="business-inline">
        {selection.length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelection([])}>Bỏ chọn {selection.length} nhóm</button>}
        {report.data && (totalPages > 1 || page > 1) && <>
          <button type="button" className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPage(Math.min(page - 1, totalPages))}>Trang trước</button>
          <span>{page} / {totalPages}</span>
          <button type="button" className="btn btn-sm btn-ghost" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Trang sau</button>
        </>}
      </div>
    </section>
    {valid && payload && <EmbeddedAds context={payload} selection={selection} compareRange={context.compareRange} onClear={() => setSelection([])} />}
    <BusinessTrend trend={trend} change={setTrend} rows={report.data?.trend?.rows ?? []} range={context.dateRange} allowed={allowed}
      comparison={context.compareRange ? { range: context.compareRange, rows: report.data?.trend?.comparisonRows ?? [] } : undefined}
      toggleComparison={validRange ? (enabled) => updateContext({ compareRange: enabled
        ? resolveComparisonRange(context.dateRange.from, context.dateRange.to, 'prev_period') : null }) : undefined} />
  </div>;
}

export function overviewSections(saleScope: Scope, marketerGroups: Dimension[], saleGroups: Dimension[]): ReportSectionRequest[] {
  return [
    { key: 'channels', scope: 'marketing', groupBy: ['platform'] },
    { key: 'marketers', scope: 'marketing', groupBy: marketerGroups },
    { key: 'sales', scope: saleScope, groupBy: saleGroups },
  ];
}
