import { headers } from 'next/headers';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { PageHeader } from '@/components/ui';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { getMarcomAnalyticsStatus, getMarcomCommerceReport, marcomAnalyticsUrl, marcomTenantIdForOrganization } from '@/lib/marcom-analytics';

export const metadata = { title: 'MarCom Commerce' };

export default async function MarcomCommercePage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireDashboardTenant();
  const requestHeaders = await headers();
  const origin = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN,
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'));
  const status = await getMarcomAnalyticsStatus(origin);
  const params = await searchParams ?? {};
  const today = new Date().toISOString().slice(0, 10);
  const from = typeof params.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : today;
  const to = typeof params.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : from;
  const mappedTenantId = marcomTenantIdForOrganization(tenant.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);
  const report = status.state === 'ready' ? await getMarcomCommerceReport(origin, process.env.MARCOM_REPORTING_TOKEN, mappedTenantId, from, to) : null;
  const money = (value: number | null | undefined) => value == null ? 'Unknown' : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: report?.currency ?? 'VND', maximumFractionDigits: 0 }).format(value);
  return <main className="page">
    <PageHeader title="Commerce" description="Orders, returns and product evidence from connected sales sources." showDescription />
    <p><Link className="button secondary small" href="/dashboard/marcom">Business overview</Link></p>
    <section className="card" aria-label="Commerce reporting">
      <div className="card-head"><h2>Commerce overview</h2><span className="card-note">{report?.provenance ?? 'No report loaded'}</span></div>
      <div className="card-body stack">
        <form className="performance-toolbar" method="get">
          <label>From <input className="control-input" type="date" name="from" defaultValue={from} /></label>
          <label>To <input className="control-input" type="date" name="to" defaultValue={to} /></label>
          <button className="button small" type="submit">Apply</button>
        </form>
        {status.state !== 'ready' ? <div className="error-callout" role="alert">{status.detail}</div> : null}
        {status.state === 'ready' && !report ? <div className="error-callout" role="alert">Commerce reporting is unavailable for this workspace mapping.</div> : null}
        {report ? <>
          <div className="metrics" aria-label="Commerce revenue stages">
            <div className="metric"><div className="metric-label">Reported order value</div><div className="metric-value">{money(report.totals.reported_order_value)}</div></div>
            <div className="metric"><div className="metric-label">Paid revenue</div><div className="metric-value">{money(report.totals.paid_revenue)}</div></div>
            <div className="metric"><div className="metric-label">Net sales</div><div className="metric-value">{money(report.totals.net_sales)}</div></div>
            <div className="metric"><div className="metric-label">Settled revenue</div><div className="metric-value">{money(report.totals.settled_revenue)}</div></div>
          </div>
          <p className="hint">{report.period.from} → {report.period.to} · {report.currency} · {report.timezone}. Provider evidence is not treated as settled revenue.</p>
          <section className="card"><div className="card-head"><h3>Orders</h3><span className="card-note">{report.completeness.provider_orders} provider records</span></div><div className="card-body">{report.orders.length ? <div className="table-wrap"><table><thead><tr><th>Provider</th><th>Store</th><th>Order</th><th>Status</th><th>Reported value</th><th>Line items</th><th>Provenance</th></tr></thead><tbody>{report.orders.map(order => <tr key={`${order.provider}:${order.asset_id}:${order.external_id}`}><td>{order.provider}</td><td>{order.asset_id}</td><td>{order.external_id}</td><td>{order.source_status ?? 'Unknown'}</td><td>{money(order.source_total)}</td><td>{order.item_rows ?? 'Unknown'}</td><td>{order.source_type}</td></tr>)}</tbody></table></div> : <p className="empty">No provider order records for this period.</p>}</div></section>
          <section className="card"><div className="card-head"><h3>Returns and refunds</h3><span className="card-note">{report.completeness.provider_returns} provider records</span></div><div className="card-body">{report.returns.length ? <div className="table-wrap"><table><thead><tr><th>Provider</th><th>Return</th><th>Order</th><th>Status</th><th>Requested amount</th></tr></thead><tbody>{report.returns.map(item => <tr key={`${item.provider}:${item.asset_id}:${item.external_id}`}><td>{item.provider}</td><td>{item.external_id}</td><td>{item.external_order_id ?? 'Unknown'}</td><td>{item.source_status ?? 'Unknown'}</td><td>{money(item.source_total)}</td></tr>)}</tbody></table></div> : <p className="empty">No returns or refunds recorded for this period.</p>}</div></section>
          <section className="card"><div className="card-head"><h3>Product activity</h3><span className="card-note">{report.completeness.products} product rows</span></div><div className="card-body">{report.products.length ? <div className="table-wrap"><table><thead><tr><th>Provider</th><th>Store</th><th>Item</th><th>Model</th><th>Orders</th><th>Units</th><th>Provenance</th></tr></thead><tbody>{report.products.map(item => <tr key={`${item.provider}:${item.asset_id}:${item.item_id}:${item.model_id}`}><td>{item.provider}</td><td>{item.asset_id}</td><td>{item.item_id}</td><td>{item.model_id ?? 'Unknown'}</td><td>{item.order_rows}</td><td>{item.reported_units ?? 'Unknown'}</td><td>{item.source_type}</td></tr>)}</tbody></table></div> : <p className="empty">No product activity recorded for this period.</p>}</div></section>
        </> : null}
      </div>
    </section>
  </main>;
}
