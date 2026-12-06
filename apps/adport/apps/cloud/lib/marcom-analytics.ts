export function marcomAnalyticsUrl(value: string | undefined, adportHost: string | null = null): string | null {
  if (!value || value !== value.trim() || !adportHost) return null;
  try {
    const url = new URL(value);
    // Host-only session cookies are scoped by hostname, including across ports.
    if (new URL(`http://${adportHost}`).hostname === url.hostname) return null;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export type MarcomAnalyticsStatus = {
  state: 'not_configured' | 'unavailable' | 'ready';
  origin: string | null;
  detail: string;
};

export type MarcomConnectionHealth = {
  tenant: string;
  role: string;
  connections: Array<{
    provider: string;
    status: string;
    expired: boolean;
    revoked: boolean;
    expires_at: string | null;
    scopes: unknown[];
    assets: Array<{
      asset_id: string;
      source_type: string;
      currency: string | null;
      source_timezone: string | null;
      live_read_verified_at: string | null;
      sync: Array<{ resource: string; status: string; error_category: string | null; last_success_at: string | null }>;
    }>;
  }>;
};

export async function getMarcomConnectionHealth(origin: string | null, token: string | undefined,
  tenantId: string | null | undefined): Promise<MarcomConnectionHealth | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId });
  const response = await fetch(`${origin}/reporting/connections?${query}`, {
    cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return await response.json() as MarcomConnectionHealth;
}

export function marcomTenantIdForOrganization(organizationId: string, mapping: string | undefined): string | null {
  if (!mapping) return null;
  try {
    const parsed = JSON.parse(mapping) as Record<string, unknown>;
    const tenant = parsed[organizationId];
    return typeof tenant === 'string' && /^[0-9a-f-]{36}$/i.test(tenant) ? tenant : null;
  } catch {
    return null;
  }
}

export async function getMarcomAnalyticsStatus(origin: string | null): Promise<MarcomAnalyticsStatus> {
  if (!origin) return { state: 'not_configured', origin: null, detail: 'The analytics origin is not configured.' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch(`${origin}/healthz`, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) return { state: 'unavailable', origin, detail: `Analytics returned HTTP ${response.status}.` };
    const payload = await response.json() as { service?: string; contract?: string; status?: string };
    if (payload.service !== 'marcom-analytics' || payload.contract !== 'reporting-v1' || payload.status !== 'ok') {
      return { state: 'unavailable', origin, detail: 'Analytics responded without the expected reporting contract.' };
    }
    return { state: 'ready', origin, detail: 'Reporting contract is reachable. Sign in to MarCom Analytics separately.' };
  } catch {
    return { state: 'unavailable', origin, detail: 'Analytics is unavailable from the Adport server.' };
  } finally {
    clearTimeout(timeout);
  }
}

export type MarcomAnalyticsReport = {
  currency: string;
  timezone: string;
  provenance: string;
  completeness: { ads_rows: number; report_days: number; expected_days: number; complete: boolean };
  period: {
    from: string; to: string; current: Record<string, number | null>;
    previous: Record<string, number | null> | null; previous_from: string | null; previous_to: string | null;
  };
  trends: Array<{ date: string; spend: number | null; revenue: number | null }>;
  spend_breakdown: Array<{ channel: string; value: number | null }>;
  revenue_breakdown: Array<{ channel: string; value: number | null }>;
};

export async function getMarcomAnalyticsReport(origin: string | null, token: string | undefined,
  tenantId: string | null | undefined, from: string, to: string, compare: boolean): Promise<MarcomAnalyticsReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId, from, to, ...(compare ? { compare: '1' } : {}) });
  const response = await fetch(`${origin}/reporting/summary?${query}`, {
    cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return await response.json() as MarcomAnalyticsReport;
}

export type MarcomCommerceReport = {
  currency: string;
  timezone: string;
  provenance: string;
  period: { from: string; to: string };
  totals: { reported_order_value: number | null; paid_revenue: number | null; net_sales: number | null; settled_revenue: number | null };
  completeness: { provider_orders: number; provider_returns: number; products: number; canonical_orders: number };
  orders: Array<{ provider: string; asset_id: string; source_type: string; external_id: string; source_status: string | null; source_total: number | null; paid_at: string | null; item_rows: number | null; items: unknown[] | null }>;
  returns: Array<{ provider: string; asset_id: string; source_type: string; external_id: string; external_order_id: string | null; source_status: string | null; source_total: number | null }>;
  products: Array<{ provider: string; asset_id: string; source_type: string; item_id: string; model_id: string | null; order_rows: number; reported_units: number | null }>;
};

export async function getMarcomCommerceReport(origin: string | null, token: string | undefined,
  tenantId: string | null | undefined, from: string, to: string): Promise<MarcomCommerceReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId, from, to });
  const response = await fetch(`${origin}/reporting/commerce?${query}`, {
    cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return await response.json() as MarcomCommerceReport;
}

export type MarcomAttributionReport = {
  currency: string;
  timezone: string;
  provenance: string;
  rows: Array<{ model_version: string; run_id: string; currency: string; allocated_revenue: number | null; unattributed_revenue: number | null; order_rows: number; last_run_at: string }>;
};

export async function getMarcomAttributionReport(origin: string | null, token: string | undefined,
  tenantId: string | null | undefined): Promise<MarcomAttributionReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId });
  const response = await fetch(`${origin}/reporting/attribution?${query}`, {
    cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return await response.json() as MarcomAttributionReport;
}

export type MarcomAuditResult = {
  status: string;
  coverage: number;
  provenance: string;
  health_score: number | null;
  wasted_spend: number | null;
  anomalies: string[];
  recommendations: string[];
};

export async function getMarcomAudit(origin: string | null, token: string | undefined, tenantId: string | null | undefined,
  connectionId: string | undefined, accountId: string | undefined, day: string): Promise<MarcomAuditResult | null> {
  if (!origin || !token || !tenantId || !connectionId || !accountId) return null;
  const query = new URLSearchParams({ tenant: tenantId, connection: connectionId, account: accountId, day });
  const response = await fetch(`${origin}/reporting/audit?${query}`, {
    cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return await response.json() as MarcomAuditResult;
}
