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

export function isSingleUserMode(
  analyticsOrigin: string | undefined = process.env.MARCOM_ANALYTICS_ORIGIN,
  hostHeader: string | null = null,
  singleUserEnv: string | undefined = process.env.MARCOM_INTERNAL_SINGLE_USER,
): boolean {
  if (singleUserEnv === '1') return true;
  if (singleUserEnv === '0') return false;
  return Boolean(marcomAnalyticsUrl(analyticsOrigin, hostHeader));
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

export function resolveSingleUserTenantId(
  organizationId: string,
  env: {
    mapping?: string;
    singleUser?: string;
    defaultTenant?: string;
  } = {
    mapping: process.env.MARCOM_REPORTING_TENANT_MAP,
    singleUser: process.env.MARCOM_INTERNAL_SINGLE_USER,
    defaultTenant: process.env.MARCOM_REPORTING_TENANT,
  },
): string | null {
  const mapped = marcomTenantIdForOrganization(organizationId, env.mapping);
  if (mapped) return mapped;
  if (env.singleUser !== '1' || !organizationId) return null;
  const direct = env.defaultTenant?.trim();
  if (direct && /^[0-9a-f-]{36}$/i.test(direct)) return direct;
  if (!env.mapping) return null;
  try {
    const parsed = JSON.parse(env.mapping) as Record<string, unknown>;
    const uniqueTargets = Array.from(
      new Set(
        Object.values(parsed).filter(
          (value): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value),
        ),
      ),
    );
    return uniqueTargets.length === 1 ? uniqueTargets[0]! : null;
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

export type MarcomAdvertisingTotals = {
  spend: number | null;
  impressions: number | null;
  clicks: number | null;
  platform_conversions: number | null;
  platform_value: number | null;
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  cpa: number | null;
  roas: number | null;
};

export type MarcomPlatformComparison = MarcomAdvertisingTotals & {
  provider: string;
  label: string;
  source_types: string[];
  accounts: number;
  campaigns: number;
};

export type MarcomCampaignRecord = {
  provider: string;
  source_type: string;
  asset_id: string;
  external_id: string;
  source_label: string | null;
  source_status: string | null;
  source_updated_at: string | null;
  ingested_at: string | null;
};

export type MarcomDailyAdRow = {
  report_date: string;
  provider: string;
  source_type: string;
  account_id: string;
  currency: string | null;
  source_timezone: string | null;
  spend: number | string | null;
  impressions: number | string | null;
  clicks: number | string | null;
  platform_conversions: number | string | null;
  platform_value: number | string | null;
  ctr: string | null;
  cpc: string | null;
  cpm: string | null;
  cpa: string | null;
  roas: string | null;
};

export type MarcomDailyTrendPoint = MarcomAdvertisingTotals & {
  date: string;
};

export type MarcomAccountBreakdown = MarcomAdvertisingTotals & {
  provider: string;
  account_id: string;
  account_name: string;
  source_type: string;
  currency: string;
  source_timezone: string;
  days: number;
};

export type MarcomCampaignMetricRow = MarcomAdvertisingTotals & {
  provider: string;
  account_id: string;
  account_name: string;
  campaign_id: string;
  campaign_name: string;
  source_type: string;
  currency: string;
  source_timezone: string;
  days: number;
};

export type MarcomEntityPerformanceRow = MarcomAdvertisingTotals & {
  provider: string;
  source_type: string;
  account_id: string;
  account_name: string;
  entity_level: 'adgroup' | 'ad';
  entity_id: string;
  entity_name: string;
  parent_campaign_id: string | null;
  parent_campaign_name: string | null;
  parent_adgroup_name: string | null;
  window_start: string;
  window_end: string;
  currency: string;
  source_timezone: string;
  ingested_at: string;
};

export type MarcomSyncLedgerEntry = {
  id: string;
  connection_id: string;
  provider: string;
  resource: string;
  window_start: string | null;
  window_end: string | null;
  status: string;
  attempt: number;
  metrics: Record<string, unknown> | null;
  updated_at: string;
  watermark: string | null;
};

export type MarcomAdvertisingReport = {
  currency: string;
  timezone: string;
  period: {
    from: string;
    to: string;
    previous_from?: string | null;
    previous_to?: string | null;
  };
  provenance: string;
  totals: MarcomAdvertisingTotals;
  previous_totals?: MarcomAdvertisingTotals | null;
  daily_trend?: MarcomDailyTrendPoint[];
  account_breakdown?: MarcomAccountBreakdown[];
  platform_comparison: MarcomPlatformComparison[];
  campaign_metrics?: MarcomCampaignMetricRow[];
  adgroups?: MarcomEntityPerformanceRow[];
  ads?: MarcomEntityPerformanceRow[];
  campaigns: MarcomCampaignRecord[];
  daily_rows: MarcomDailyAdRow[];
  sync_ledger?: MarcomSyncLedgerEntry[];
};

export async function getMarcomAdvertisingReport(
  origin: string | null,
  token: string | undefined,
  tenantId: string | null | undefined,
  from: string,
  to: string,
  filters?: { platform?: string; account?: string; search?: string; sourceType?: string; compare?: boolean },
  timeoutMs = MARCOM_REPORT_TIMEOUT_MS,
): Promise<MarcomAdvertisingReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId, from, to });
  if (filters?.platform) query.set('platform', filters.platform);
  if (filters?.account) query.set('account', filters.account);
  if (filters?.search) query.set('search', filters.search);
  if (filters?.sourceType) query.set('source_type', filters.sourceType);
  if (filters?.compare) query.set('compare', '1');
  return await fetchMarcomJson<MarcomAdvertisingReport>(`${origin}/reporting/advertising?${query}`, token, timeoutMs);
}

export type MarcomSocialProfileRow = {
  connection_id: string;
  platform: string;
  account_id: string;
  display_name: string | null;
  username: string | null;
  followers_count: number | null;
  following_count: number | null;
  total_likes: number | null;
  videos_count: number | null;
  source_type: string;
  synced_at: string;
};

export type MarcomSocialPostRow = {
  connection_id: string;
  platform: string;
  account_id: string;
  post_id: string;
  caption: string | null;
  published_at: string | null;
  video_views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  favorites: number | null;
  average_time_watched: number | null;
  full_video_watched_rate: number | null;
  source_type: string;
  synced_at: string;
};

export type MarcomSocialReport = {
  timezone: string;
  provenance: string;
  profiles: MarcomSocialProfileRow[];
  posts: MarcomSocialPostRow[];
  sync_ledger: MarcomSyncLedgerEntry[];
};

export async function getMarcomSocialReport(
  origin: string | null,
  token: string | undefined,
  tenantId: string | null | undefined,
  filters?: { platform?: string; from?: string; to?: string },
  timeoutMs = MARCOM_REPORT_TIMEOUT_MS,
): Promise<MarcomSocialReport | null> {
  if (!origin || !token || !tenantId) return null;
  const query = new URLSearchParams({ tenant: tenantId });
  if (filters?.platform) query.set('platform', filters.platform);
  if (filters?.from) query.set('from', filters.from);
  if (filters?.to) query.set('to', filters.to);
  return await fetchMarcomJson<MarcomSocialReport>(`${origin}/reporting/social?${query}`, token, timeoutMs);
}

export const MARCOM_ENGINE_PROVIDERS = ['meta', 'tiktok', 'google', 'shopee', 'tiktok_shop', 'kiotviet'] as const;
export type MarcomEngineProvider = (typeof MARCOM_ENGINE_PROVIDERS)[number];

export const MARCOM_ENGINE_OPERATIONS = [
  'discover',
  'test',
  'campaigns',
  'campaign',
  'performance',
  'campaign_performance',
  'orders',
  'order',
  'products',
  'fixture_sync',
  'sync_ads',
  'sync_orders',
  'sync_refunds',
  'disconnect',
] as const;
export type MarcomEngineOperation = (typeof MARCOM_ENGINE_OPERATIONS)[number];

export type MarcomEngineActionResult = MarcomConnectionActionResult & {
  ok?: boolean;
  synced?: boolean;
  operation?: string;
  provider?: string;
  asset_id?: string;
};

export async function runMarcomEngineAction(
  origin: string | null,
  reportingToken: string | undefined,
  input: {
    tenantId: string;
    connectionId: string;
    assetId: string;
    operation: MarcomEngineOperation;
    day?: string;
    recordId?: string;
  },
  timeoutMs = 20000,
): Promise<{ ok: true; data: MarcomEngineActionResult } | { ok: false; status: number; error: string }> {
  if (!origin || !reportingToken) {
    return { ok: false, status: 503, error: 'MarCom Data Engine bridge is not configured.' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${origin}/reporting/provider-action`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${reportingToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tenant: input.tenantId,
        connection: input.connectionId,
        asset: input.assetId,
        operation: input.operation,
        ...(input.day ? { day: input.day } : {}),
        ...(input.recordId ? { record: input.recordId } : {}),
      }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({})) as MarcomEngineActionResult & { error?: string };
    if (!response.ok) {
      return { ok: false, status: response.status, error: payload.error ?? 'Provider operation unavailable.' };
    }
    return { ok: true, data: payload };
  } catch {
    return { ok: false, status: 502, error: 'MarCom Data Engine action service is unavailable.' };
  } finally {
    clearTimeout(timeout);
  }
}
