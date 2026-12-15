// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BusinessWorkspace } from '@/components/v5/business-workspace';
import { parseBusinessReportConfig } from '@/lib/cloud/business-report';

const currentRange = { from: '2026-01-01', to: '2026-01-30' };
const compareRange = { from: '2025-12-02', to: '2025-12-31' };
const updateState = vi.fn();
vi.mock('@/lib/cloud/analysis-context', () => ({
  useGlobalAnalysis: () => ({ state: { dateRange: currentRange, platforms: ['meta', 'tiktok'] }, updateState }),
}));
vi.mock('@/components/v7/global-copilot', () => ({ AskAiButton: () => null }));
vi.mock('@/app/dashboard/marcom/explorer/ads-explorer-client', () => ({ AdsExplorerClient: () => null }));

const valid = {
  kind: 'business_performance_v81',
  context: {
    dateRange: currentRange, scope: 'sale_all', filters: { platform: ['meta'] }, groupBy: ['page', 'sale'],
    conditions: { logic: 'AND', conditions: [{ logic: 'OR', conditions: [
      { field: 'platform', operator: 'in', value: 'meta, tiktok' }, { field: 'sale', operator: 'is_empty', value: '' },
    ] }] },
    metricConditions: { logic: 'AND', conditions: [
      { field: 'pl_pct', operator: 'between', value: '27, 28' }, { field: 'cost_per_c3', operator: 'status', value: 'GOOD' },
    ] },
    timePerspective: 'contact_date', asOfDate: '2026-02-01', compareRange,
  },
  metrics: ['l1', 'collected_revenue', 'l8'],
  trend: { grain: 'week', groupBy: ['platform'], metrics: ['c3', 'spend'], view: 'combo', selected: ['["meta"]'] },
  sort: { field: 'l1', direction: 'asc' }, pagination: { page: 3, pageSize: 10 },
};

const malformed = { ...valid, context: { ...valid.context, conditions: {} } };

function mountWithUrl(config: unknown) {
  history.replaceState(null, '', `/?${new URLSearchParams({ 'bao-cao': JSON.stringify(config) })}`);
  render(<BusinessWorkspace initialFrom={currentRange.from} initialTo={currentRange.to} />);
}

function stubApi(saved: { id: string; name: string; config: unknown }[] = []) {
  const fetcher = vi.fn(async (path: string, _init?: RequestInit) => Response.json(path.includes('saved-reports')
    ? { items: saved }
    : { summary: {}, rows: [], pagination: { totalRows: 60, totalPages: 6 } }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

describe('V8.1 report restore', () => {
  it('round-trips a supported report and defaults pagination on older saves', () => {
    expect(parseBusinessReportConfig(JSON.parse(JSON.stringify(valid)))).toEqual({ success: true, data: valid });
    expect(parseBusinessReportConfig({ ...valid, pagination: undefined })).toMatchObject({ success: true, data: { pagination: { page: 1, pageSize: 25 } } });
  });

  it.each([
    ['not a V8.1 report', { kind: 'other' }],
    ['impossible date', { context: { ...valid.context, dateRange: { from: '2026-02-30', to: '2026-03-01' } } }],
    ['unknown scope', { context: { ...valid.context, scope: 'all' } }],
    ['unknown perspective', { context: { ...valid.context, timePerspective: 'anything' } }],
    ['invalid dimension', { context: { ...valid.context, groupBy: ['not_a_dimension'] } }],
    ['malformed filters', { context: { ...valid.context, filters: { platform: 'meta' } } }],
    ['malformed conditions', { context: malformed.context }],
    ['malformed child condition', { context: { ...valid.context, conditions: { logic: 'OR', conditions: [null] } } }],
    ['malformed metric value', { context: { ...valid.context, metricConditions: { logic: 'AND', conditions: [{ field: 'c3', operator: 'between', value: '2,1' }] } } }],
    ['invalid sort field', { sort: { field: 'unknown', direction: 'desc' } }],
    ['invalid pagination', { pagination: { page: 0, pageSize: 25 } }],
    ['overlapping comparison', { context: { ...valid.context, compareRange: currentRange } }],
    ['invalid chart series', { trend: { ...valid.trend, selected: [false] } }],
    ['series that does not match chart grouping', { trend: { ...valid.trend, selected: ['[]'] } }],
    ['invalid chart view', { trend: { ...valid.trend, view: 'pie' } }],
  ])('rejects %s atomically', (_label, patch) => {
    expect(parseBusinessReportConfig({ ...valid, ...patch })).toMatchObject({ success: false });
  });

  it('announces a malformed URL and fetches only the default report', async () => {
    const api = stubApi();
    mountWithUrl(malformed);
    expect(screen.getByRole('alert').textContent).toContain('Cấu hình báo cáo trong URL không hợp lệ');
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/marcom/v6/bi', expect.anything()));
    const request = api.mock.calls.find(([path]) => path === '/api/marcom/v6/bi')?.[1];
    expect(JSON.parse(String(request?.body))).toMatchObject({ scope: 'marketing', groupBy: ['marketer'] });
    expect(JSON.parse(String(request?.body))).not.toHaveProperty('conditions');
  });

  it('retains combo, compare, pagination, and column order and rejects a bad saved view without changing the active one', async () => {
    const api = stubApi([{ id: 'bad', name: 'Báo cáo lỗi', config: malformed }]);
    mountWithUrl(valid);
    expect(screen.getByRole('region', { name: 'Xu hướng' }).getAttribute('data-trend-view')).toBe('combo');
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/marcom/v6/bi', expect.anything()));
    const request = api.mock.calls.find(([path]) => path === '/api/marcom/v6/bi')?.[1];
    expect(JSON.parse(String(request?.body))).toMatchObject({
      compareRange, asOfDate: valid.context.asOfDate, sort: valid.sort, pagination: valid.pagination,
      columns: [...valid.context.groupBy, ...valid.metrics],
      metricConditions: { conditions: [{ value: [0.27, 0.28] }, { value: 'GOOD' }] },
    });
    const previousUrl = location.href;
    await screen.findByRole('option', { name: 'Báo cáo lỗi' });
    fireEvent.change(screen.getByLabelText('Báo cáo đã lưu'), { target: { value: 'bad' } });
    expect(screen.getByRole('alert').textContent).toContain('Báo cáo hiện tại không thay đổi');
    expect(screen.getByRole('region', { name: 'Xu hướng' }).getAttribute('data-trend-view')).toBe('combo');
    expect(location.href).toBe(previousUrl);
  });

  it('restores a valid saved combo and POSTs the same validated configuration when saving', async () => {
    const api = stubApi([{ id: 'good', name: 'Báo cáo kinh doanh', config: valid }]);
    mountWithUrl({ ...valid, trend: { ...valid.trend, view: 'line' } });
    await screen.findByRole('option', { name: 'Báo cáo kinh doanh' });
    fireEvent.change(screen.getByLabelText('Báo cáo đã lưu'), { target: { value: 'good' } });
    expect(screen.getByRole('region', { name: 'Xu hướng' }).getAttribute('data-trend-view')).toBe('combo');
    expect(JSON.parse(new URLSearchParams(location.search).get('bao-cao')!)).toEqual(valid);
    fireEvent.change(screen.getByLabelText('Tên báo cáo'), { target: { value: 'Bản sao' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo cáo' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/marcom/v5/saved-reports', expect.anything()));
    const request = api.mock.calls.find(([path]) => path === '/api/marcom/v5/saved-reports')?.[1];
    expect(JSON.parse(String(request?.body))).toEqual({ name: 'Bản sao', reportKind: 'report', config: valid });
    await screen.findByText('Đã lưu báo cáo.');
  });

  it('keeps URL clean when opened without ?bao-cao= param', async () => {
    const api = stubApi();
    history.replaceState(null, '', '/dashboard/marcom/reports/marketing');
    render(<BusinessWorkspace initialFrom={currentRange.from} initialTo={currentRange.to} mode="marketing" />);
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/marcom/v6/bi', expect.anything()));
    expect(location.search).toBe('');
  });
});
