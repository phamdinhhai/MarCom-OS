import { marcomAnalyticsUrl, resolveSingleUserTenantId } from '@/lib/marcom-analytics';
import type { AdsEntityLevel, AdsPlatform, BreakdownKey, FilterCondition } from '@/lib/cloud/ads-metric-catalog';
import type { BusinessContext, BusinessReport, Selection } from '@/lib/cloud/business-report';

export interface V5QueryRequest {
  entityLevel: AdsEntityLevel;
  platforms?: AdsPlatform[];
  accountIds?: string[];
  parentFilter?: {
    provider?: AdsPlatform;
    accountId?: string;
    campaignId?: string;
    adsetId?: string;
    creativeId?: string;
  };
  dateRange: { from: string; to: string };
  compareRange?: { from: string; to: string } | null;
  groupBy?: 'entity' | Exclude<BreakdownKey, 'none'>;
  search?: string;
  filters?: {
    logic: 'AND' | 'OR';
    conditions: FilterCondition[];
  };
  sort?: { field: string; direction: 'asc' | 'desc' };
  pagination?: { page: number; pageSize: number };
  exportAll?: boolean;
  includeBusinessMetrics?: boolean;
  includeCreativeDetails?: boolean;
  includeTimeSeries?: boolean;
  includeFilterOptions?: boolean;
  reportScope?: Omit<BusinessContext, 'dateRange'> & { selection: Selection[] };
}

export interface V5MetricDelta {
  current: number | null;
  previous: number | null;
  delta: number | null;
  deltaPct: number | null;
}

export interface V5AdsRow {
  provider?: AdsPlatform;
  account_id?: string;
  account_name?: string;
  entity_level?: AdsEntityLevel;
  entity_id: string;
  name: string;
  status?: string | null;
  effective_status?: string | null;
  parent_campaign_id?: string | null;
  parent_campaign_name?: string | null;
  parent_adset_id?: string | null;
  parent_adset_name?: string | null;
  creative_id?: string | null;
  objective?: string | null;
  buying_type?: string | null;
  budget_type?: string | null;
  daily_budget?: number | null;
  lifetime_budget?: number | null;
  optimization_goal?: string | null;
  bid_strategy?: string | null;
  ad_format?: string | null;
  creative_title?: string | null;
  creative_body?: string | null;
  creative_cta?: string | null;
  thumbnail_url?: string | null;
  landing_page_url?: string | null;
  video_duration_sec?: number | null;
  associated_ads_count?: number;
  associated_ad_ids?: string[];
  breakdown_type?: string;
  breakdown_value?: string;
  report_date?: string;
  currency: string;
  currencies?: string[];
  source_timezone?: string;
  metadata?: Record<string, unknown>;
  comparison?: Record<string, V5MetricDelta>;
  [metricKey: string]: unknown;
}

export interface V5AvailableAccount {
  provider: AdsPlatform;
  account_id: string;
  name: string;
  business_name?: string | null;
  status?: string | null;
  currency: string;
  source_timezone: string;
}

export interface V5QueryResponse {
  entityLevel: AdsEntityLevel;
  groupBy: string;
  platforms: AdsPlatform[];
  dateRange: { from: string; to: string };
  compareRange: { from: string; to: string } | null;
  comparisonCoverage?: { currentDays: number; priorDays: number; complete: boolean; note: string | null } | null;
  sourceType: 'live';
  totals: Record<string, number | string | string[] | null>;
  comparisonTotals: Record<string, number | string | string[] | null> | null;
  deltas: Record<string, V5MetricDelta>;
  currencyBreakdown: Record<string, Record<string, number | string | string[] | null>>;
  timeSeries: Array<Record<string, number | string | string[] | null> & { date: string }>;
  comparisonTimeSeries: Array<Record<string, number | string | string[] | null> & { date: string }>;
  rows: V5AdsRow[];
  pagination: {
    page: number;
    pageSize: number;
    totalRows: number;
    totalPages: number;
  };
  availableAccounts: V5AvailableAccount[];
  reportDetail?: { unlinked: number; snapshot: string; allocatedCost: boolean };
  reportFilterOptions?: BusinessReport['filterOptions'];
}

export interface V5SavedReport {
  id: string;
  report_kind: 'report' | 'column_preset';
  name: string;
  description: string | null;
  config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface V5CoverageResponse {
  platforms: Array<{
    provider: AdsPlatform;
    accounts: number;
    campaigns: number;
    adsets: number;
    ads: number;
    creatives: number;
    factRows: { account: number; campaign: number; adset: number; ad: number };
    breakdownRows: number;
    minDate: string | null;
    maxDate: string | null;
    lastSyncedAt: string | null;
  }>;
  accounts: Array<{
    provider: AdsPlatform;
    account_id: string;
    account_name: string;
    status: string;
    currency: string;
    source_timezone: string;
    entityCounts: Record<AdsEntityLevel, number>;
    factCounts: Record<'account' | 'campaign' | 'adset' | 'ad', number>;
    breakdownTypes: string[];
    minDate: string | null;
    maxDate: string | null;
    lastSyncedAt: string | null;
  }>;
  ledger: Array<{
    id: string;
    connection_id: string;
    provider: string;
    resource: string;
    partition_key: string;
    window_start: string;
    window_end: string;
    status: string;
    attempt: number;
    error_category: string | null;
    metrics: Record<string, unknown> | null;
    created_at: string;
    updated_at: string;
    cursor: string | null;
    watermark: string | null;
  }>;
  generatedAt: string;
}

export interface V5EngineConfig {
  origin: string;
  token: string;
  tenantId: string;
}

export function resolveV5EngineConfig(organizationId: string, hostHeader: string | null): V5EngineConfig | null {
  const resolvedHost = hostHeader ?? (process.env.MARCOM_INTERNAL_SINGLE_USER === '1' ? 'localhost:3110' : null);
  const origin = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN, resolvedHost);
  const token = process.env.MARCOM_REPORTING_TOKEN?.trim();
  const tenantId = resolveSingleUserTenantId(organizationId);
  if (!origin || !token || !tenantId) return null;
  return { origin, token, tenantId };
}

export function resolveV5BackgroundEngineConfig(): V5EngineConfig | null {
  const rawOrigin = process.env.MARCOM_ANALYTICS_ORIGIN?.trim().replace(/\/+$/, '');
  const token = process.env.MARCOM_REPORTING_TOKEN?.trim();
  const directTenant = process.env.MARCOM_REPORTING_TENANT?.trim();
  let tenantId = directTenant;
  if (!tenantId && process.env.MARCOM_REPORTING_TENANT_MAP) {
    try {
      const parsed = JSON.parse(process.env.MARCOM_REPORTING_TENANT_MAP) as Record<string, string>;
      tenantId = Object.values(parsed)[0];
    } catch {
      tenantId = undefined;
    }
  }
  if (!rawOrigin || !token || !tenantId) return null;
  return { origin: rawOrigin, token, tenantId };
}

export async function queryV5Ads(
  config: V5EngineConfig,
  request: V5QueryRequest,
  timeoutMs = 20000,
): Promise<V5QueryResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.origin}/reporting/v5/query`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...request, tenant: config.tenantId }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as V5QueryResponse & { error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? `V5 reporting query failed (HTTP ${res.status})`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchV5Coverage(config: V5EngineConfig, timeoutMs = 15000): Promise<V5CoverageResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.origin}/reporting/v5/coverage?tenant=${encodeURIComponent(config.tenantId)}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${config.token}` },
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as V5CoverageResponse & { error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? `V5 coverage request failed (HTTP ${res.status})`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export async function listV5SavedReports(
  config: V5EngineConfig,
  kind?: 'report' | 'column_preset',
  timeoutMs = 10000,
): Promise<V5SavedReport[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const qs = new URLSearchParams({ tenant: config.tenantId });
    if (kind) qs.set('kind', kind);
    const res = await fetch(`${config.origin}/reporting/v5/saved-reports?${qs}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${config.token}` },
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { items?: V5SavedReport[]; error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? `Failed to list saved reports (HTTP ${res.status})`);
    }
    return body.items ?? [];
  } finally {
    clearTimeout(timer);
  }
}

export async function saveV5Report(
  config: V5EngineConfig,
  payload: {
    id?: string | null;
    reportKind: 'report' | 'column_preset';
    name: string;
    description?: string;
    config: Record<string, unknown>;
  },
  timeoutMs = 10000,
): Promise<V5SavedReport> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.origin}/reporting/v5/saved-reports`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...payload, tenant: config.tenantId }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as V5SavedReport & { error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? `Failed to save report (HTTP ${res.status})`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteV5Report(config: V5EngineConfig, id: string, timeoutMs = 10000): Promise<{ deleted: boolean; id: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.origin}/reporting/v5/saved-reports`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ tenant: config.tenantId, action: 'delete', id }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { deleted: boolean; id: string; error?: string };
    if (!res.ok) {
      throw new Error(body.error ?? `Failed to delete saved report (HTTP ${res.status})`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export async function ingestV5AdsPayload(
  config: V5EngineConfig,
  payload: {
    connectionId: string;
    provider: AdsPlatform;
    authRef?: string;
    windowStart: string;
    windowEnd: string;
    idempotencyKey?: string;
    entities: Array<Record<string, unknown>>;
    factDaily: Array<Record<string, unknown>>;
    breakdownDaily?: Array<Record<string, unknown>>;
    metrics?: Record<string, unknown>;
  },
  timeoutMs = 60000,
): Promise<{
  job_id?: string;
  entities_changed: number;
  facts_changed: number;
  breakdowns_changed: number;
  synced_at?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.origin}/reporting/v5/ingest`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...payload, tenant: config.tenantId }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      job_id?: string;
      entities_changed: number;
      facts_changed: number;
      breakdowns_changed: number;
      synced_at?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(body.error ?? `V5 ingest failed (HTTP ${res.status})`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export async function purgeV5ConnectionAds(
  config: V5EngineConfig,
  payload: {
    connectionId?: string | null;
    provider?: AdsPlatform | null;
    keepAccountIds?: string[] | null;
    purgeOtherConnections?: boolean;
  },
  timeoutMs = 30000,
): Promise<{
  purged: boolean;
  entities_deleted?: number;
  facts_deleted?: number;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.origin}/reporting/v5/purge-connection`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...payload, tenant: config.tenantId }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      purged?: boolean;
      entities_deleted?: number;
      facts_deleted?: number;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(body.error ?? `V5 connection purge failed (HTTP ${res.status})`);
    }
    return { purged: Boolean(body.purged), ...body };
  } finally {
    clearTimeout(timer);
  }
}
