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

export type MarcomConnectionAsset = {
  asset_id: string;
  source_type: string;
  currency: string | null;
  source_timezone: string | null;
  live_read_verified_at: string | null;
  sync: Array<{ resource: string; status: string; error_category: string | null; last_success_at: string | null }>;
};

export type MarcomConnectionEntry = {
  id?: string;
  provider: string;
  status: string;
  expired: boolean;
  revoked: boolean;
  expires_at: string | null;
  scopes: unknown[];
  assets: MarcomConnectionAsset[];
};

export type MarcomConnectionHealth = {
  tenant: string;
  role: string;
  connections: MarcomConnectionEntry[];
};

export type MarcomConnectionAction = 'discover' | 'test' | 'products' | 'orders' | 'order' | 'disconnect';

export type MarcomConnectionActionResult = {
  provenance?: string;
  health?: string;
  checkedAt?: string;
  more?: boolean;
  reload?: boolean;
  rows?: Array<Record<string, unknown>>;
};

export const MARCOM_REPORT_TIMEOUT_MS = 5000;

async function fetchMarcomJson<T>(url: string, token: string, timeoutMs = MARCOM_REPORT_TIMEOUT_MS): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getMarcomConnectionHealth(origin: string | null, token: string | undefined,
  tenantId: string | null | undefined, timeoutMs = MARCOM_REPORT_TIMEOUT_MS): Promise<MarcomConnectionHealth | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId });
  return await fetchMarcomJson<MarcomConnectionHealth>(`${origin}/reporting/connections?${query}`, token, timeoutMs);
}

export async function runMarcomDirectReadAction(origin: string | null, userToken: string | undefined,
  input: {
    tenantId: string;
    connectionId: string;
    assetId: string;
    operation: MarcomConnectionAction;
    day?: string;
    recordId?: string;
  }): Promise<{ ok: true; data: MarcomConnectionActionResult } | { ok: false; status: number; error: string }> {
  if (!origin || !userToken) return { ok: false, status: 503, error: 'MarCom direct-read session is not configured.' };
  try {
    const login = await fetch(`${origin}/login`, {
      method: 'POST',
      redirect: 'manual',
      cache: 'no-store',
      headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: userToken }).toString(),
    });
    const setCookie = login.headers.get('set-cookie') ?? '';
    const session = setCookie.match(/(?:^|,\s*)marcom_session=([^;\s]+)/)?.[1];
    if ((login.status !== 303 && !login.ok) || !session) {
      return { ok: false, status: 403, error: 'MarCom session authorization was denied.' };
    }
    try {
      const form = new URLSearchParams({
        tenant: input.tenantId,
        connection: input.connectionId,
        asset: input.assetId,
        operation: input.operation,
      });
      if (input.day) form.set('day', input.day);
      if (input.recordId) form.set('record', input.recordId);
      const response = await fetch(`${origin}/provider-direct-read`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Origin: origin,
          Cookie: `marcom_session=${session}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const payload = await response.json().catch(() => ({})) as MarcomConnectionActionResult & { error?: string };
      if (!response.ok) {
        return { ok: false, status: response.status, error: payload.error ?? 'Provider operation unavailable.' };
      }
      return { ok: true, data: payload };
    } finally {
      await fetch(`${origin}/logout`, {
        method: 'POST',
        redirect: 'manual',
        cache: 'no-store',
        headers: { Origin: origin, Cookie: `marcom_session=${session}` },
      }).catch(() => undefined);
    }
  } catch {
    return { ok: false, status: 502, error: 'MarCom direct-read service is unavailable.' };
  }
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
  tenantId: string | null | undefined, from: string, to: string, compare: boolean, timeoutMs = MARCOM_REPORT_TIMEOUT_MS): Promise<MarcomAnalyticsReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId, from, to, ...(compare ? { compare: '1' } : {}) });
  return await fetchMarcomJson<MarcomAnalyticsReport>(`${origin}/reporting/summary?${query}`, token, timeoutMs);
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
  tenantId: string | null | undefined, from: string, to: string, timeoutMs = MARCOM_REPORT_TIMEOUT_MS): Promise<MarcomCommerceReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId, from, to });
  return await fetchMarcomJson<MarcomCommerceReport>(`${origin}/reporting/commerce?${query}`, token, timeoutMs);
}

export type MarcomAttributionReport = {
  currency: string;
  timezone: string;
  provenance: string;
  rows: Array<{ model_version: string; run_id: string; currency: string; allocated_revenue: number | null; unattributed_revenue: number | null; order_rows: number; last_run_at: string }>;
};

export async function getMarcomAttributionReport(origin: string | null, token: string | undefined,
  tenantId: string | null | undefined, timeoutMs = MARCOM_REPORT_TIMEOUT_MS): Promise<MarcomAttributionReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId });
  return await fetchMarcomJson<MarcomAttributionReport>(`${origin}/reporting/attribution?${query}`, token, timeoutMs);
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
  connectionId: string | undefined, accountId: string | undefined, day: string, timeoutMs = MARCOM_REPORT_TIMEOUT_MS): Promise<MarcomAuditResult | null> {
  if (!origin || !token || !tenantId || !connectionId || !accountId) return null;
  const query = new URLSearchParams({ tenant: tenantId, connection: connectionId, account: accountId, day });
  return await fetchMarcomJson<MarcomAuditResult>(`${origin}/reporting/audit?${query}`, token, timeoutMs);
}
