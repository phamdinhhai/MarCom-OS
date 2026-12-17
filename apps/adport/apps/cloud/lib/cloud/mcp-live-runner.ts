import 'server-only';
import { randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { createMcpHttpTransport } from './mcp-client';
import {
  META_GRAPH_API_VERSION,
  discoverMetaGraphAdAccounts,
  exchangeMetaLongLivedToken,
  fetchMetaGraphAccountComplete,
} from './meta-graph-api';
import {
  getStoredMcpConnection,
  updateStoredMcpConnectionStatus,
  updateStoredMcpSecret,
  type LiveReportPreset,
  type StoredMcpAccount,
  type StoredMcpConnectionSummary,
  type StoredMcpLiveTotals,
  type StoredMcpSyncState,
} from './mcp-connection-store';
import { resolveSingleUserTenantId } from '@/lib/marcom-analytics';
import { ingestV5AdsPayload, purgeV5ConnectionAds } from '@/lib/marcom-v5';

export const ALLOWED_LIVE_MCP_READ_TOOLS = new Set([
  // TikTok Business Official MCP
  'auth_advertiser_get',
  'advertiser_info_get',
  'bc_get',
  'report_integrated_get',
  'smart_plus_campaign_get',
  'smart_plus_adgroup_get',
  'smart_plus_ad_get',
  'creative_portfolio_list_get',
  'identity_video_get',
  'pixel_list_get',
  'tiktok_ads_diagnosis_agent',
  // TikTok Social Official MCP
  'account_user_get',
  'account_user_insights_get',
  'account_user_post_list_get',
  // Meta Official MCP (strict read-only subset of 116 exposed tools)
  'ads_get_ad_accounts',
  'ads_get_ad_entities',
  'ads_get_creatives',
  'ads_get_creative_ads',
  'ads_get_ad_images',
  'ads_get_ad_videos',
  'ads_get_field_context',
  'ads_get_opportunity_score',
  'ads_insights_advertiser_context',
  'ads_insights_performance_trend',
  'ads_catalog_get_businesses',
  'ads_get_user_pages',
  // Adport / generic read-only MCP
  'accounts_list',
  'report',
]);

export function generateMetaConversationId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = randomBytes(20);
  let out = '';
  for (let i = 0; i < 20; i += 1) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

export const DEFAULT_SYNC_INTERVAL_MINUTES = 60;
export const DEFAULT_SYNC_WINDOW_DAYS = 30;
const TIKTOK_MAX_REPORT_DAYS = 365;
const TIKTOK_ADVERTISER_BATCH_SIZE = 5;

const inFlightSyncs = new Map<string, Promise<SyncLiveResult>>();

export interface ProviderApiError {
  code: number | string;
  message: string;
  retryable: boolean;
}

export interface PostgresPersistReceipt {
  persisted: boolean;
  jobId: string | null;
  dailyChanged: number;
  campaignsChanged: number;
  campaignDailyChanged: number;
  entitiesChanged: number;
  socialProfilesChanged: number;
  socialPostsChanged: number;
  error?: string;
}

export interface SyncLiveResult {
  skipped?: boolean;
  reason?: string;
  tool: string;
  advertiserId: string;
  preset: LiveReportPreset;
  from: string;
  to: string;
  accounts: StoredMcpAccount[];
  rows: Array<Record<string, unknown>>;
  totals: StoredMcpLiveTotals | null;
  postgres?: PostgresPersistReceipt;
  connection: StoredMcpConnectionSummary | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function toNumeric(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const cleaned = value.trim();
    if (!cleaned) return 0;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}

function toNullableInt(value: unknown): number | null {
  const n = toNullableNumber(value);
  return n === null ? null : Math.round(n);
}

function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1]! : null;
}

function normalizeTimestamp(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{9,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      const ms = trimmed.length > 10 ? n : n * 1000;
      const d = new Date(ms);
      return Number.isFinite(d.getTime()) ? d.toISOString() : null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  return null;
}

export function extractProviderApiError(payload: unknown): ProviderApiError | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const obj = payload as Record<string, unknown>;

  if (typeof obj.code === 'number' && obj.code !== 0) {
    const msg = String(obj.message ?? obj.msg ?? `Upstream API returned error code ${obj.code}`).trim();
    const retryable = obj.code === 40100 || obj.code === 429 || /qps limit|rate limit|too many requests/i.test(msg);
    return { code: obj.code, message: msg.slice(0, 260), retryable };
  }

  if (obj.error && typeof obj.error === 'object' && !Array.isArray(obj.error)) {
    const errObj = obj.error as Record<string, unknown>;
    const msg = String(errObj.message ?? 'Upstream API error').trim();
    const code = typeof errObj.code === 'number' || typeof errObj.code === 'string' ? errObj.code : 'ERR';
    const retryable = code === 4 || code === 17 || code === 32 || code === 429 || /rate limit|too many/i.test(msg);
    return { code, message: msg.slice(0, 260), retryable };
  }

  return null;
}

export function resolveReportWindow(input: {
  preset?: LiveReportPreset;
  from?: string;
  to?: string;
  platform?: string;
}): {
  preset: LiveReportPreset;
  from: string;
  to: string;
  queryLifetime: boolean;
} {
  const today = new Date();
  const isoToday = today.toISOString().slice(0, 10);
  const preset: LiveReportPreset = input.preset ?? (input.from && input.to ? 'custom' : '30d');

  if (preset === 'lifetime') {
    return { preset: 'lifetime', from: 'Lifetime', to: isoToday, queryLifetime: true };
  }

  if (preset === '7d' || preset === '30d' || preset === '90d' || preset === '180d' || preset === '365d') {
    const days = preset === '7d' ? 7 : preset === '30d' ? 30 : preset === '90d' ? 90 : preset === '180d' ? 180 : 365;
    const start = new Date(today.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
    return { preset, from: start.toISOString().slice(0, 10), to: isoToday, queryLifetime: false };
  }

  const defaultStart = new Date(today.getTime() - (DEFAULT_SYNC_WINDOW_DAYS - 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const from = input.from || defaultStart;
  const to = input.to || isoToday;

  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
    throw new Error('Invalid date range: "From" date must be on or before "To" date.');
  }
  const spanDays = Math.floor((toMs - fromMs) / (24 * 60 * 60 * 1000)) + 1;
  if (input.platform === 'tiktok_ads' && spanDays > TIKTOK_MAX_REPORT_DAYS) {
    throw new Error(
      `TikTok Business API limits custom date ranges to ${TIKTOK_MAX_REPORT_DAYS} days per query (requested ${spanDays} days). Select a shorter range or use the "Lifetime" preset.`,
    );
  }
  return { preset: 'custom', from, to, queryLifetime: false };
}

function buildSyncState(
  existing: StoredMcpSyncState | null | undefined,
  patch: Partial<StoredMcpSyncState>,
): StoredMcpSyncState {
  const intervalMinutes = patch.intervalMinutes ?? existing?.intervalMinutes ?? DEFAULT_SYNC_INTERVAL_MINUTES;
  const windowDays = patch.windowDays ?? existing?.windowDays ?? DEFAULT_SYNC_WINDOW_DAYS;
  const autoSyncOnConnect = patch.autoSyncOnConnect ?? existing?.autoSyncOnConnect ?? true;
  const lastSyncAt = patch.lastSyncAt !== undefined ? patch.lastSyncAt : (existing?.lastSyncAt ?? null);
  const nextSyncDueAt = patch.nextSyncDueAt !== undefined
    ? patch.nextSyncDueAt
    : (lastSyncAt && intervalMinutes > 0
      ? new Date(Date.parse(lastSyncAt) + intervalMinutes * 60 * 1000).toISOString()
      : existing?.nextSyncDueAt ?? null);

  return {
    autoSyncOnConnect,
    intervalMinutes,
    windowDays,
    lastSyncAt,
    nextSyncDueAt,
    lastSyncStatus: patch.lastSyncStatus ?? existing?.lastSyncStatus ?? 'never',
    lastSyncTrigger: patch.lastSyncTrigger !== undefined ? patch.lastSyncTrigger : (existing?.lastSyncTrigger ?? null),
    lastSyncMessage: patch.lastSyncMessage !== undefined ? patch.lastSyncMessage : (existing?.lastSyncMessage ?? null),
    accountsSynced: patch.accountsSynced ?? existing?.accountsSynced ?? 0,
    rowsSynced: patch.rowsSynced ?? existing?.rowsSynced ?? 0,
    postgresPersisted: patch.postgresPersisted ?? existing?.postgresPersisted ?? false,
    postgresJobId: patch.postgresJobId !== undefined ? patch.postgresJobId : (existing?.postgresJobId ?? null),
    dailyRowsPersisted: patch.dailyRowsPersisted ?? existing?.dailyRowsPersisted ?? 0,
    campaignRowsPersisted: patch.campaignRowsPersisted ?? existing?.campaignRowsPersisted ?? 0,
    totalCampaignsOnPlatform: patch.totalCampaignsOnPlatform ?? existing?.totalCampaignsOnPlatform,
    completeCoverage: patch.completeCoverage ?? existing?.completeCoverage,
  };
}

function computeTotals(
  rows: Array<Record<string, unknown>>,
  accountsQueried: number,
  accountsWithData: number,
  defaultCurrency = 'VND',
): StoredMcpLiveTotals {
  let spend = 0;
  let impressions = 0;
  let clicks = 0;
  let conversions = 0;
  let currency = defaultCurrency;

  for (const row of rows) {
    spend += toNumeric(row.spend);
    impressions += toNumeric(row.impressions);
    clicks += toNumeric(row.clicks);
    conversions += toNumeric(row.conversion ?? row.conversions ?? row.platform_conversions);
    if (typeof row.currency === 'string' && row.currency.trim()) {
      currency = row.currency.trim();
    }
  }

  return {
    spend,
    impressions,
    clicks,
    conversions,
    ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
    cpc: clicks > 0 ? spend / clicks : null,
    cpm: impressions > 0 ? (spend / impressions) * 1000 : null,
    cpa: conversions > 0 ? spend / conversions : null,
    currency,
    accountsWithData,
    accountsQueried,
  };
}

export async function persistLiveSyncToEngine(input: {
  organizationId: string;
  connectionId: string;
  provider: 'meta' | 'google' | 'tiktok' | 'tiktok_social' | 'facebook_pages' | 'instagram_business';
  resource: 'provider.ads' | 'provider.social';
  windowStart: string;
  windowEnd: string;
  idempotencyKey: string;
  accounts?: Array<Record<string, unknown>>;
  daily?: Array<Record<string, unknown>>;
  campaigns?: Array<Record<string, unknown>>;
  campaignDaily?: Array<Record<string, unknown>>;
  entities?: Array<Record<string, unknown>>;
  socialProfiles?: Array<Record<string, unknown>>;
  socialPosts?: Array<Record<string, unknown>>;
  metrics?: Record<string, unknown>;
}): Promise<PostgresPersistReceipt> {
  const origin = process.env.MARCOM_ANALYTICS_ORIGIN?.trim();
  const token = process.env.MARCOM_REPORTING_TOKEN?.trim();
  const tenantId = resolveSingleUserTenantId(input.organizationId);

  if (!origin || !token || !tenantId) {
    return {
      persisted: false,
      jobId: null,
      dailyChanged: 0,
      campaignsChanged: 0,
      campaignDailyChanged: 0,
      entitiesChanged: 0,
      socialProfilesChanged: 0,
      socialPostsChanged: 0,
      error: 'MarCom Data Engine bridge is not configured for Postgres persistence.',
    };
  }

  try {
    const response = await fetch(`${origin}/reporting/live-ingest`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tenant: tenantId,
        connection_id: input.connectionId,
        provider: input.provider,
        auth_ref: `vault:mcp:${input.connectionId}`,
        resource: input.resource,
        window_start: input.windowStart,
        window_end: input.windowEnd,
        idempotency_key: input.idempotencyKey,
        accounts: input.accounts ?? [],
        daily: input.daily ?? [],
        campaigns: input.campaigns ?? [],
        campaign_daily: input.campaignDaily ?? [],
        entities: input.entities ?? [],
        social_profiles: input.socialProfiles ?? [],
        social_posts: input.socialPosts ?? [],
        metrics: input.metrics ?? {},
      }),
    });
    const body = await response.json().catch(() => ({})) as {
      ok?: boolean;
      job_id?: string;
      daily_changed?: number;
      campaigns_changed?: number;
      campaign_daily_changed?: number;
      entities_changed?: number;
      social_profiles_changed?: number;
      social_posts_changed?: number;
      error?: string;
    };
    if (!response.ok || !body.ok) {
      return {
        persisted: false,
        jobId: null,
        dailyChanged: 0,
        campaignsChanged: 0,
        campaignDailyChanged: 0,
        entitiesChanged: 0,
        socialProfilesChanged: 0,
        socialPostsChanged: 0,
        error: body.error ?? `Data Engine live ingest returned HTTP ${response.status}.`,
      };
    }
    return {
      persisted: true,
      jobId: body.job_id ?? null,
      dailyChanged: body.daily_changed ?? 0,
      campaignsChanged: body.campaigns_changed ?? 0,
      campaignDailyChanged: body.campaign_daily_changed ?? 0,
      entitiesChanged: body.entities_changed ?? 0,
      socialProfilesChanged: body.social_profiles_changed ?? 0,
      socialPostsChanged: body.social_posts_changed ?? 0,
    };
  } catch (err) {
    return {
      persisted: false,
      jobId: null,
      dailyChanged: 0,
      campaignsChanged: 0,
      campaignDailyChanged: 0,
      entitiesChanged: 0,
      socialProfilesChanged: 0,
      socialPostsChanged: 0,
      error: err instanceof Error ? err.message.slice(0, 200) : 'Data Engine live ingest unreachable.',
    };
  }
}

export async function persistV5SyncToEngine(input: {
  organizationId: string;
  connectionId: string;
  provider: 'meta' | 'tiktok';
  windowStart: string;
  windowEnd: string;
  idempotencyKey: string;
  entities: Array<Record<string, unknown>>;
  factDaily: Array<Record<string, unknown>>;
  breakdownDaily?: Array<Record<string, unknown>>;
  metrics?: Record<string, unknown>;
}): Promise<{ persisted: boolean; entitiesChanged: number; factsChanged: number; breakdownsChanged: number; error?: string }> {
  const origin = process.env.MARCOM_ANALYTICS_ORIGIN?.trim().replace(/\/+$/, '');
  const token = process.env.MARCOM_REPORTING_TOKEN?.trim();
  const tenantId = resolveSingleUserTenantId(input.organizationId);
  if (!origin || !token || !tenantId) {
    return { persisted: false, entitiesChanged: 0, factsChanged: 0, breakdownsChanged: 0, error: 'Data Engine bridge unconfigured.' };
  }
  try {
    // Chunk large factDaily payloads (e.g. 30-90d multi-account syncs with 4k-15k rows) so PostgREST/Engine stays fast & under body/timeout caps.
    const FACT_BATCH_SIZE = 1000;
    const factBatches = input.factDaily.length > FACT_BATCH_SIZE
      ? chunkArray(input.factDaily, FACT_BATCH_SIZE)
      : [input.factDaily];
    let entitiesChanged = 0;
    let factsChanged = 0;
    let breakdownsChanged = 0;
    for (let i = 0; i < factBatches.length; i += 1) {
      const res = await ingestV5AdsPayload(
        { origin, token, tenantId },
        {
          connectionId: input.connectionId,
          provider: input.provider,
          authRef: `vault:mcp:${input.connectionId}`,
          windowStart: input.windowStart,
          windowEnd: input.windowEnd,
          idempotencyKey: factBatches.length === 1 ? input.idempotencyKey : `${input.idempotencyKey}:p${i + 1}`,
          entities: i === 0 ? input.entities : [],
          factDaily: factBatches[i]!,
          breakdownDaily: i === 0 ? (input.breakdownDaily ?? []) : [],
          metrics: { ...(input.metrics ?? {}), batch: i + 1, batches: factBatches.length },
        },
        60000,
      );
      entitiesChanged += res.entities_changed ?? 0;
      factsChanged += res.facts_changed ?? 0;
      breakdownsChanged += res.breakdowns_changed ?? 0;
    }
    return {
      persisted: true,
      entitiesChanged,
      factsChanged,
      breakdownsChanged,
    };
  } catch (err) {
    return {
      persisted: false,
      entitiesChanged: 0,
      factsChanged: 0,
      breakdownsChanged: 0,
      error: err instanceof Error ? err.message.slice(0, 200) : 'V5 ingest unreachable.',
    };
  }
}

export async function purgeConnectionAdsInEngine(
  organizationId: string,
  input: {
    connectionId?: string | null;
    provider?: 'meta' | 'tiktok' | null;
    keepAccountIds?: string[] | null;
    purgeOtherConnections?: boolean;
  },
): Promise<{ purged: boolean; entitiesDeleted: number; factsDeleted: number; error?: string }> {
  const origin = process.env.MARCOM_ANALYTICS_ORIGIN?.trim().replace(/\/+$/, '');
  const token = process.env.MARCOM_REPORTING_TOKEN?.trim();
  const tenantId = resolveSingleUserTenantId(organizationId);
  if (!origin || !token || !tenantId) {
    return { purged: false, entitiesDeleted: 0, factsDeleted: 0, error: 'MarCom Data Engine bridge not configured.' };
  }
  try {
    const res = await purgeV5ConnectionAds({ origin, token, tenantId }, input);
    return {
      purged: Boolean(res.purged),
      entitiesDeleted: Number(res.entities_deleted ?? 0),
      factsDeleted: Number(res.facts_deleted ?? 0),
    };
  } catch (err) {
    return {
      purged: false,
      entitiesDeleted: 0,
      factsDeleted: 0,
      error: err instanceof Error ? err.message.slice(0, 200) : 'V5 connection purge failed.',
    };
  }
}

export async function ensureFreshAccessToken(
  organizationId: string,
  connectionId: string,
  summary: StoredMcpConnectionSummary,
  secret: { accessToken?: string; refreshToken?: string; clientId?: string; clientSecret?: string; tokenEndpoint?: string },
): Promise<string | undefined> {
  const currentToken = secret.accessToken;
  const expiresMs = summary.expiresAt ? Date.parse(summary.expiresAt) : Number.NaN;

  // Meta OAuth does not issue an OAuth2 refresh_token; renew proactively via fb_exchange_token within 7 days of expiry.
  if (!secret.refreshToken) {
    if (
      summary.platform === 'meta_ads'
      && currentToken
      && secret.clientId
      && secret.clientSecret
      && Number.isFinite(expiresMs)
      && expiresMs <= Date.now() + 7 * 24 * 60 * 60 * 1000
    ) {
      const renewed = await exchangeMetaLongLivedToken({
        accessToken: currentToken,
        clientId: secret.clientId,
        clientSecret: secret.clientSecret,
      });
      if (renewed.upgraded) {
        await updateStoredMcpSecret(
          organizationId,
          connectionId,
          { accessToken: renewed.accessToken },
          renewed.expiresAt ?? summary.expiresAt,
        );
        return renewed.accessToken;
      }
    }
    return currentToken;
  }

  if (!secret.tokenEndpoint || !secret.clientId) {
    return currentToken;
  }
  const needsRefresh = !currentToken || (Number.isFinite(expiresMs) && expiresMs <= Date.now() + 5 * 60 * 1000);
  if (!needsRefresh) return currentToken;

  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: secret.refreshToken,
    client_id: secret.clientId,
    resource: summary.endpointUrl,
  });
  if (secret.clientSecret) {
    form.set('client_secret', secret.clientSecret);
  }
  const resp = await fetch(secret.tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form.toString(),
    cache: 'no-store',
  });
  const body = await resp.json().catch(() => ({})) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!resp.ok || !body.access_token) {
    return currentToken;
  }
  const nextExpiresAt = typeof body.expires_in === 'number' && body.expires_in > 0
    ? new Date(Date.now() + body.expires_in * 1000).toISOString()
    : summary.expiresAt;
  await updateStoredMcpSecret(
    organizationId,
    connectionId,
    {
      accessToken: body.access_token,
      ...(body.refresh_token ? { refreshToken: body.refresh_token } : {}),
    },
    nextExpiresAt,
  );
  return body.access_token;
}

export function extractStructuredPayload(result: {
  structuredContent?: unknown;
  content?: Array<{ type?: string; text?: string }>;
}): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const texts = (result.content ?? [])
    .filter(item => item.type === 'text' && typeof item.text === 'string')
    .map(item => item.text!);
  for (const text of texts) {
    try {
      return JSON.parse(text);
    } catch {
      // Keep scanning
    }
  }
  return texts.length ? { text: texts.join('\n') } : {};
}

/** Some MCP servers (Meta) return list payloads as JSON-encoded strings. */
function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed || (trimmed[0] !== '[' && trimmed[0] !== '{')) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function metricValue(value: unknown): unknown {
  // Meta returns monetary metrics as { value: "123", unit: "VND" }.
  if (value && typeof value === 'object' && !Array.isArray(value) && 'value' in value) {
    return (value as { value: unknown }).value;
  }
  return value;
}

export function normalizeDiscoveredAccounts(payload: unknown): StoredMcpAccount[] {
  const candidates: Array<Record<string, unknown>> = [];
  const collect = (rawNode: unknown, depth = 0) => {
    const node = parseMaybeJson(rawNode);
    if (depth > 4 || !node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const obj = item as Record<string, unknown>;
          if (obj.advertiser_id || obj.ad_account_id || obj.account_id || obj.id || obj.bc_id) {
            candidates.push(obj);
          }
        }
      }
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      for (const key of ['list', 'accounts', 'ad_accounts', 'advertisers', 'data', 'items', 'result']) {
        if (obj[key] !== undefined) collect(obj[key], depth + 1);
      }
    }
  };
  collect(payload);

  const seen = new Set<string>();
  const normalized: StoredMcpAccount[] = [];
  for (const row of candidates) {
    const rawId = row.advertiser_id ?? row.ad_account_id ?? row.account_id ?? row.id ?? row.bc_id;
    if (rawId === undefined || rawId === null) continue;
    const id = String(rawId).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = String(row.advertiser_name ?? row.ad_account_name ?? row.name ?? row.bc_name ?? `Account ${id}`);
    const currency = row.currency ? String(row.currency) : null;
    const timezone = row.timezone ? String(row.timezone) : null;
    const status = row.status ? String(row.status) : (row.account_status ? String(row.account_status) : null);
    const account: StoredMcpAccount = { id, name, currency, timezone, status };
    if (typeof row.business_name === 'string' && row.business_name.trim()) account.businessName = row.business_name.trim();
    if (typeof row.is_queryable === 'boolean') account.queryable = row.is_queryable;
    if (typeof row.is_ads_mcp_enabled === 'boolean') account.mcpEnabled = row.is_ads_mcp_enabled;
    const reason = row.not_queryable_reason ?? row.is_ads_mcp_disabled_reason;
    if (typeof reason === 'string' && reason.trim()) account.unavailableReason = reason.trim().slice(0, 240);
    normalized.push(account);
  }
  return normalized;
}

export function normalizeTabularRows(payload: unknown, limit = 1000): Array<Record<string, unknown>> {
  const rawList: Array<Record<string, unknown>> = [];
  const scan = (rawNode: unknown, depth = 0) => {
    const node = parseMaybeJson(rawNode);
    if (depth > 4 || !node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          rawList.push(item as Record<string, unknown>);
        }
      }
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      for (const key of ['list', 'rows', 'campaigns', 'videos', 'ad_entities', 'data', 'items', 'result']) {
        if (obj[key] !== undefined && rawList.length === 0) scan(obj[key], depth + 1);
      }
    }
  };
  scan(payload);

  return rawList.slice(0, limit).map(item => {
    const flat: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(item)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && (k === 'dimensions' || k === 'metrics')) {
        for (const [subK, subV] of Object.entries(v as Record<string, unknown>)) {
          flat[subK] = subV;
        }
      } else if (v === null || typeof v !== 'object') {
        flat[k] = v;
      }
    }
    return flat;
  });
}

function extractTikTokPageInfo(payload: unknown): { page: number; totalPage: number; totalNumber: number } {
  const data = payload && typeof payload === 'object' && 'data' in payload
    ? (payload as { data?: { page_info?: { page?: number; total_page?: number; total_number?: number } } }).data
    : undefined;
  const info = data?.page_info;
  return {
    page: typeof info?.page === 'number' ? info.page : 1,
    totalPage: typeof info?.total_page === 'number' ? info.total_page : 1,
    totalNumber: typeof info?.total_number === 'number' ? info.total_number : 0,
  };
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function invokeReadOnlyToolWithRetry(
  callTool: (tool: string, args: Record<string, unknown>) => Promise<{
    isError?: boolean;
    structuredContent?: unknown;
    content?: Array<{ type?: string; text?: string }>;
  }>,
  tool: string,
  args: Record<string, unknown>,
  options?: { maxAttempts?: number; baseDelayMs?: number },
): Promise<unknown> {
  const maxAttempts = options?.maxAttempts ?? 4;
  const baseDelayMs = options?.baseDelayMs ?? 650;

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const res = await callTool(tool, args);
    const parsed = extractStructuredPayload(res);
    const apiErr = extractProviderApiError(parsed);

    if (apiErr) {
      lastError = new Error(`${tool}: ${apiErr.message}`);
      if (apiErr.retryable && attempt < maxAttempts) {
        await sleep(baseDelayMs * attempt);
        continue;
      }
      throw lastError;
    }

    if (res.isError) {
      const errText = typeof parsed === 'object' && parsed && 'text' in parsed
        ? String((parsed as { text: unknown }).text)
        : `Tool ${tool} returned an error.`;
      const retryable = /qps limit|rate limit|429|temporarily unavailable/i.test(errText);
      lastError = new Error(errText.slice(0, 280));
      if (retryable && attempt < maxAttempts) {
        await sleep(baseDelayMs * attempt);
        continue;
      }
      throw lastError;
    }

    return parsed;
  }

  throw lastError ?? new Error(`Tool ${tool} failed after ${maxAttempts} attempts.`);
}

async function discoverAccountsWithClient(
  summary: StoredMcpConnectionSummary,
  availableMap: Map<string, { name: string; annotations?: { readOnlyHint?: boolean } }>,
  invoke: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  readOnlyNames: string[],
  accessToken?: string,
): Promise<{
  tool: string;
  accounts: StoredMcpAccount[];
  socialProfile?: Record<string, unknown> | null;
  raw: unknown;
}> {
  const discoveryCandidates = summary.platform === 'tiktok_ads'
    ? ['auth_advertiser_get', 'bc_get']
    : summary.platform === 'meta_ads'
      ? ['ads_get_ad_accounts']
      : summary.platform === 'tiktok_social'
        ? ['account_user_get']
        : ['accounts_list'];

  const selectedTool = discoveryCandidates.find(name => availableMap.has(name));
  if (!selectedTool) {
    throw new Error(`No supported account discovery tool exposed by this MCP server (available: ${readOnlyNames.slice(0, 8).join(', ')}).`);
  }

  if (selectedTool === 'account_user_get') {
    let raw: unknown;
    try {
      raw = await invoke('account_user_get', {
        fields: ['display_name', 'username', 'followers_count', 'following_count', 'total_likes', 'videos_count'],
      });
    } catch {
      raw = await invoke('account_user_get', {});
    }
    const root = (raw && typeof raw === 'object' && 'data' in raw)
      ? (raw as { data?: Record<string, unknown> }).data
      : (raw as Record<string, unknown>);
    const displayName = typeof root?.display_name === 'string' && root.display_name.trim()
      ? root.display_name.trim()
      : null;
    const username = typeof root?.username === 'string' && root.username.trim()
      ? root.username.trim()
      : null;
    const accountId = username ?? displayName ?? 'tiktok-social-profile';
    const accounts: StoredMcpAccount[] = displayName || username
      ? [{
          id: accountId,
          name: displayName && username ? `${displayName} (@${username})` : (displayName ?? `@${username}`),
          status: 'ACTIVE',
        }]
      : [];
    const socialProfile = accounts.length > 0
      ? {
          account_id: accountId,
          display_name: displayName,
          username,
          followers_count: toNullableInt(root?.followers_count),
          following_count: toNullableInt(root?.following_count),
          total_likes: toNullableInt(root?.total_likes),
          videos_count: toNullableInt(root?.videos_count),
        }
      : null;
    return { tool: selectedTool, accounts, socialProfile, raw };
  }

  if (selectedTool === 'ads_get_ad_accounts') {
    const allRaw: unknown[] = [];
    const seenIds = new Set<string>();
    const accounts: StoredMcpAccount[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 6; page += 1) {
      const rawPage = await invoke('ads_get_ad_accounts', {
        limit: 50,
        ...(cursor ? { cursor } : {}),
      });
      allRaw.push(rawPage);
      for (const acc of normalizeDiscoveredAccounts(rawPage)) {
        if (!seenIds.has(acc.id)) {
          seenIds.add(acc.id);
          accounts.push(acc);
        }
      }
      const obj = rawPage && typeof rawPage === 'object' ? (rawPage as Record<string, unknown>) : {};
      const pag = obj.pagination && typeof obj.pagination === 'object' ? (obj.pagination as Record<string, unknown>) : {};
      const nextCursor = typeof obj.next_cursor === 'string'
        ? obj.next_cursor
        : (typeof pag.next_cursor === 'string' ? pag.next_cursor : undefined);
      if (!nextCursor || nextCursor === cursor) break;
      cursor = nextCursor;
    }

    // Enrich metadata & discover any non-MCP-rolled-out Meta accounts directly via Meta Marketing Graph API (/me/adaccounts)
    if (accessToken) {
      try {
        const graphAccounts = await discoverMetaGraphAdAccounts(accessToken);
        const byId = new Map(accounts.map(a => [a.id, a]));
        for (const ga of graphAccounts) {
          const existing = byId.get(ga.id);
          if (existing) {
            if (!existing.timezone && ga.timezone) existing.timezone = ga.timezone;
            if (!existing.currency && ga.currency) existing.currency = ga.currency;
            if (!existing.businessName && ga.businessName) existing.businessName = ga.businessName;
            if (!existing.status && ga.status) existing.status = ga.status;
          } else {
            const added: StoredMcpAccount = {
              ...ga,
              mcpEnabled: false,
              queryable: true,
              unavailableReason: `Discovered via Meta Graph API ${META_GRAPH_API_VERSION} (not listed by Meta Ads MCP).`,
            };
            accounts.push(added);
            byId.set(ga.id, added);
          }
        }
      } catch {
        // Non-fatal: continue with MCP-discovered accounts
      }
    }

    // Enrich IANA timezone for enabled + queryable Meta ad accounts still missing timezone (non-fatal)
    if (availableMap.has('ads_get_ad_entities')) {
      for (const acc of accounts.filter(a => !a.timezone && a.mcpEnabled !== false && a.queryable !== false).slice(0, 50)) {
        try {
          const tzRaw = await invoke('ads_get_ad_entities', {
            ad_account_id: acc.id,
            level: 'ad_account',
            fields: ['timezone_name', 'name'],
            date_preset: 'last_7d',
            limit: 1,
          });
          const rows = normalizeTabularRows(tzRaw, 2);
          const tz = rows[0]?.timezone_name;
          if (typeof tz === 'string' && tz.trim()) {
            acc.timezone = tz.trim();
          }
        } catch {
          // Non-fatal: fallback to default reporting timezone
        }
      }
    }

    return { tool: selectedTool, accounts, raw: allRaw.length === 1 ? allRaw[0] : allRaw };
  }

  const raw = await invoke(selectedTool, {});
  let accounts = normalizeDiscoveredAccounts(raw);

  if (selectedTool === 'auth_advertiser_get' && accounts.length > 0 && availableMap.has('advertiser_info_get')) {
    const byId = new Map<string, StoredMcpAccount>();
    for (const batch of chunkArray(accounts, 20)) {
      try {
        const infoRaw = await invoke('advertiser_info_get', {
          advertiser_ids: batch.map(a => a.id),
        });
        for (const enriched of normalizeDiscoveredAccounts(infoRaw)) {
          byId.set(enriched.id, enriched);
        }
      } catch {
        // Non-fatal: keep base auth_advertiser_get entries for this chunk
      }
    }
    if (byId.size > 0) {
      accounts = accounts.map(acc => ({
        ...acc,
        ...(byId.get(acc.id) ?? {}),
      }));
    }
  }

  return { tool: selectedTool, accounts, raw };
}

function selectActiveTargetAccounts(
  accounts: StoredMcpAccount[],
  advertiserId?: string,
  options?: { allowMetaGraphFallback?: boolean; selectedAccountIds?: string[] },
): StoredMcpAccount[] {
  if (advertiserId && advertiserId !== 'all') {
    const exact = accounts.find(a => a.id === advertiserId);
    return exact ? [exact] : [{ id: advertiserId, name: `Account ${advertiserId}` }];
  }
  const selectedSet = Array.isArray(options?.selectedAccountIds) && options.selectedAccountIds.length > 0
    ? new Set(options.selectedAccountIds)
    : null;
  const scoped = selectedSet ? accounts.filter(a => selectedSet.has(a.id)) : accounts;
  const enabled = scoped.filter(a => {
    const activeStatus = !a.status || a.status === 'STATUS_ENABLE' || a.status === 'ACTIVE';
    if (!activeStatus) return false;
    if (options?.allowMetaGraphFallback) return true;
    return a.mcpEnabled !== false && a.queryable !== false;
  });
  return enabled.length > 0 ? enabled : scoped;
}

function extractMetaResultsCount(row: Record<string, unknown>): number | null {
  const directPurchase = toNullableNumber(metricValue(row.omni_purchase));
  if (directPurchase !== null) return directPurchase;
  const rawResults = row.results;
  if (rawResults && typeof rawResults === 'object' && !Array.isArray(rawResults)) {
    const values = (rawResults as { values?: Array<{ value?: unknown }> }).values;
    if (Array.isArray(values) && values.length > 0) {
      return toNullableNumber(values[0]?.value);
    }
  }
  return toNullableNumber(metricValue(rawResults));
}

function extractMetaRawEntities(payload: unknown): {
  entities: Array<Record<string, unknown>>;
  nextCursor?: string;
} {
  if (!payload || typeof payload !== 'object') return { entities: [] };
  const obj = payload as Record<string, unknown>;
  const parsedList = parseMaybeJson(obj.ad_entities);
  const entities = Array.isArray(parsedList)
    ? parsedList.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    : [];
  const pag = obj.pagination && typeof obj.pagination === 'object' ? (obj.pagination as Record<string, unknown>) : {};
  const nextCursor = typeof pag.next_cursor === 'string' && pag.next_cursor.trim()
    ? pag.next_cursor.trim()
    : (typeof obj.next_cursor === 'string' && obj.next_cursor.trim() ? obj.next_cursor.trim() : undefined);
  return { entities, nextCursor };
}

const META_RICH_METRIC_FIELDS = [
  'amount_spent', 'impressions', 'reach', 'frequency', 'clicks',
  'link_click', 'outbound_clicks', 'landing_page_view',
  'omni_purchase', 'omni_purchase_values', 'lead', 'results',
  'post_engagement', 'post_reaction', 'comment', 'post_save',
  '3_second_video_plays', 'video_thruplay_watched_actions',
];
const META_CORE_METRIC_FIELDS = ['amount_spent', 'impressions', 'reach', 'frequency', 'clicks', 'omni_purchase', 'omni_purchase_values', 'results'];

function buildMetaV5FactRow(
  acc: StoredMcpAccount,
  currency: string,
  entityLevel: 'account' | 'campaign' | 'adset' | 'ad',
  entityId: string,
  sourceDate: string,
  r: Record<string, unknown>,
): Record<string, unknown> {
  const extra: Record<string, number> = {};
  const v3s = toNullableInt(metricValue(r['3_second_video_plays']));
  if (v3s !== null) extra.video_views_3s = v3s;
  const likes = toNullableInt(metricValue(r.post_reaction));
  if (likes !== null) extra.likes = likes;
  const comments = toNullableInt(metricValue(r.comment));
  if (comments !== null) extra.comments = comments;
  const saves = toNullableInt(metricValue(r.post_save));
  if (saves !== null) extra.saves = saves;
  const atc = toNullableInt(metricValue(r.omni_add_to_cart));
  if (atc !== null) extra.add_to_cart = atc;
  const ic = toNullableInt(metricValue(r.omni_initiated_checkout));
  if (ic !== null) extra.initiate_checkout = ic;

  return {
    account_id: acc.id,
    entity_level: entityLevel,
    entity_id: entityId,
    source_date: sourceDate,
    source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
    currency,
    attribution_window: typeof r.attribution_setting === 'string' ? r.attribution_setting : 'meta_default',
    spend: toNullableNumber(metricValue(r.amount_spent)),
    impressions: toNullableInt(r.impressions),
    reach: toNullableInt(r.reach),
    frequency: toNullableNumber(r.frequency),
    clicks: toNullableInt(r.clicks),
    link_clicks: toNullableInt(metricValue(r.link_click)),
    outbound_clicks: toNullableInt(metricValue(r.outbound_clicks)),
    landing_page_views: toNullableInt(metricValue(r.landing_page_view)),
    conversions: extractMetaResultsCount(r),
    conversion_value: toNullableNumber(metricValue(r.omni_purchase_values)),
    leads: toNullableNumber(metricValue(r.lead)),
    purchases: toNullableNumber(metricValue(r.omni_purchase)),
    video_views: v3s,
    thruplay: toNullableInt(metricValue(r.video_thruplay_watched_actions)),
    engagements: toNullableInt(metricValue(r.post_engagement)),
    messages_started: toNullableNumber(metricValue(r.onsite_conversion_messaging_conversation_started_7d)),
    extra_metrics: extra,
  };
}

async function invokeMetaEntitiesWithFallback(
  invoke: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  baseArgs: Record<string, unknown>,
  richFields: string[],
  coreFields: string[],
): Promise<unknown> {
  try {
    return await invoke('ads_get_ad_entities', { ...baseArgs, fields: richFields });
  } catch {
    return await invoke('ads_get_ad_entities', { ...baseArgs, fields: coreFields });
  }
}

async function fetchMetaCompleteReport(
  targets: StoredMcpAccount[],
  window: { preset: LiveReportPreset; from: string; to: string; queryLifetime: boolean },
  invoke: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  availableMap?: Map<string, unknown>,
  accessToken?: string,
): Promise<{
  tool: string;
  rows: Array<Record<string, unknown>>;
  accountSummaries: StoredMcpAccount[];
  totals: StoredMcpLiveTotals;
  dailyRowsForDb: Array<Record<string, unknown>>;
  campaignsForDb: Array<Record<string, unknown>>;
  campaignDailyForDb: Array<Record<string, unknown>>;
  entitiesForDb: Array<Record<string, unknown>>;
  v5Entities: Array<Record<string, unknown>>;
  v5FactDaily: Array<Record<string, unknown>>;
  v5BreakdownDaily: Array<Record<string, unknown>>;
  mcpSyncedAccountIds: string[];
  graphSyncedAccountIds: string[];
  failedAccountIds: string[];
}> {
  const timeArgs: Record<string, unknown> = window.queryLifetime
    ? { date_preset: 'maximum' }
    : { time_range: JSON.stringify({ since: window.from, until: window.to }) };

  const dailyRowsForDb: Array<Record<string, unknown>> = [];
  const campaignRows: Array<Record<string, unknown>> = [];
  const campaignsForDb: Array<Record<string, unknown>> = [];
  const campaignDailyForDb: Array<Record<string, unknown>> = [];
  const entitiesForDb: Array<Record<string, unknown>> = [];
  const v5Entities: Array<Record<string, unknown>> = [];
  const v5FactDaily: Array<Record<string, unknown>> = [];
  const v5BreakdownDaily: Array<Record<string, unknown>> = [];
  const accountSummaries: StoredMcpAccount[] = [];
  const accountRollupRows: Array<Record<string, unknown>> = [];
  const mcpSyncedAccountIds: string[] = [];
  const graphSyncedAccountIds: string[] = [];
  const failedAccountIds: string[] = [];

  const syncAccountViaMetaGraph = async (acc: StoredMcpAccount): Promise<boolean> => {
    if (!accessToken) return false;
    try {
      const g = await fetchMetaGraphAccountComplete(acc, window, accessToken);
      dailyRowsForDb.push(...g.dailyRowsForDb);
      campaignsForDb.push(...g.campaignsForDb);
      campaignDailyForDb.push(...g.campaignDailyForDb);
      campaignRows.push(...g.campaignRows);
      entitiesForDb.push(...g.entitiesForDb);
      v5Entities.push(...g.v5Entities);
      v5FactDaily.push(...g.v5FactDaily);
      accountSummaries.push(g.accountSummary);
      if ((g.accountSummary.spend ?? 0) > 0 || (g.accountSummary.impressions ?? 0) > 0 || (g.accountSummary.clicks ?? 0) > 0) {
        accountRollupRows.push({
          spend: g.accountSummary.spend ?? 0,
          impressions: g.accountSummary.impressions ?? 0,
          clicks: g.accountSummary.clicks ?? 0,
          conversion: g.accountSummary.conversions ?? 0,
          currency: g.accountSummary.currency ?? 'VND',
        });
      }
      graphSyncedAccountIds.push(acc.id);
      return true;
    } catch {
      return false;
    }
  };

  for (const acc of targets.slice(0, 50)) {
    // Active Meta accounts blocked by Meta Ads MCP rollout: sync directly via official Meta Marketing Graph API v27.0
    if (acc.mcpEnabled === false || acc.queryable === false) {
      const ok = await syncAccountViaMetaGraph(acc);
      if (!ok) {
        failedAccountIds.push(acc.id);
        accountSummaries.push(acc);
      }
      continue;
    }

    let accSpend = 0;
    let accImpressions = 0;
    let accClicks = 0;
    let accConversions = 0;
    let accCurrency = acc.currency ?? 'VND';
    let hasDailyActivity = false;
    let mcpPass1Failed = false;

    const pass1DailyRows: Array<Record<string, unknown>> = [];
    const pass1V5Facts: Array<Record<string, unknown>> = [];

    // Pass 1: Real advertiser/day rows via level=ad_account, time_increment='1'
    try {
      let cursor: string | undefined;
      for (let page = 0; page < 5; page += 1) {
        const raw = await invokeMetaEntitiesWithFallback(
          invoke,
          {
            ad_account_id: acc.id,
            level: 'ad_account',
            ...timeArgs,
            ...(window.queryLifetime ? {} : { time_increment: '1' }),
            limit: 100,
            ...(cursor ? { cursor } : {}),
          },
          META_RICH_METRIC_FIELDS,
          META_CORE_METRIC_FIELDS,
        );
        const { entities, nextCursor } = extractMetaRawEntities(raw);
        for (const r of entities) {
          const spendObj = r.amount_spent && typeof r.amount_spent === 'object' ? (r.amount_spent as { value?: unknown; unit?: unknown }) : null;
          const spend = toNullableNumber(metricValue(r.amount_spent));
          const impressions = toNullableInt(r.impressions);
          const clicks = toNullableInt(r.clicks);
          const conv = extractMetaResultsCount(r);
          const value = toNullableNumber(metricValue(r.omni_purchase_values));
          if (spendObj?.unit && typeof spendObj.unit === 'string') accCurrency = spendObj.unit;
          accSpend += spend ?? 0;
          accImpressions += impressions ?? 0;
          accClicks += clicks ?? 0;
          accConversions += conv ?? 0;
          const sourceDate = normalizeIsoDate(r.date_start);
          if (sourceDate && !window.queryLifetime) {
            hasDailyActivity = true;
            pass1DailyRows.push({
              asset_id: acc.id,
              source_date: sourceDate,
              spend,
              impressions,
              clicks,
              platform_conversions: conv,
              platform_value: value,
            });
            pass1V5Facts.push(buildMetaV5FactRow(acc, accCurrency, 'account', acc.id, sourceDate, r));
          }
        }
        if (!nextCursor || nextCursor === cursor) break;
        cursor = nextCursor;
      }
    } catch {
      mcpPass1Failed = true;
    }

    // If Meta Official MCP fails on this account, fall back cleanly to Meta Marketing Graph API v27.0
    if (mcpPass1Failed && pass1DailyRows.length === 0) {
      const ok = await syncAccountViaMetaGraph(acc);
      if (ok) continue;
      failedAccountIds.push(acc.id);
    } else {
      mcpSyncedAccountIds.push(acc.id);
    }

    dailyRowsForDb.push(...pass1DailyRows);
    v5FactDaily.push(...pass1V5Facts);

    v5Entities.push({
      account_id: acc.id,
      entity_level: 'account',
      entity_id: acc.id,
      name: acc.name,
      status: acc.status ?? 'ACTIVE',
      currency: accCurrency,
      source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
      metadata: {
        business_name: acc.businessName ?? null,
        mcp_enabled: acc.mcpEnabled ?? true,
        queryable: acc.queryable ?? true,
        synced_via: 'meta_official_mcp',
      },
    });

    accountSummaries.push({
      ...acc,
      currency: accCurrency,
      spend: accSpend,
      impressions: accImpressions,
      clicks: accClicks,
      conversions: accConversions,
    });
    if (accSpend > 0 || accImpressions > 0 || accClicks > 0) {
      accountRollupRows.push({
        spend: accSpend,
        impressions: accImpressions,
        clicks: accClicks,
        conversion: accConversions,
        currency: accCurrency,
      });
    }

    if (!hasDailyActivity && accSpend === 0 && accImpressions === 0) continue;

    // Pass 2: Paginated spending campaigns (filtering amount_spent > 0)
    const campaignNamesById = new Map<string, string>();
    try {
      let cursor: string | undefined;
      for (let page = 0; page < 5; page += 1) {
        const raw = await invokeMetaEntitiesWithFallback(
          invoke,
          {
            ad_account_id: acc.id,
            level: 'campaign',
            ...timeArgs,
            filtering: [{ field: 'amount_spent', operator: 'GREATER_THAN', value: ['0'] }],
            limit: 100,
            ...(cursor ? { cursor } : {}),
          },
          ['name', 'effective_status', 'objective', 'buying_type', 'daily_budget', 'lifetime_budget', ...META_CORE_METRIC_FIELDS],
          ['name', 'effective_status', ...META_CORE_METRIC_FIELDS],
        );
        const { entities, nextCursor } = extractMetaRawEntities(raw);
        for (const r of entities) {
          const campaignId = String(r.id ?? '').trim();
          if (!campaignId) continue;
          const campaignName = String(r.name ?? `Campaign ${campaignId}`);
          campaignNamesById.set(campaignId, campaignName);
          const spend = toNumeric(metricValue(r.amount_spent));
          const impressions = toNumeric(r.impressions);
          const clicks = toNumeric(r.clicks);
          const conv = extractMetaResultsCount(r) ?? 0;
          const ctr = impressions > 0 ? (clicks / impressions) * 100 : null;
          const cpc = clicks > 0 ? spend / clicks : null;
          const cpm = impressions > 0 ? (spend / impressions) * 1000 : null;
          const cpa = conv > 0 ? spend / conv : null;
          campaignRows.push({
            account_name: acc.name,
            advertiser_id: acc.id,
            campaign_name: campaignName,
            campaign_id: campaignId,
            spend,
            impressions,
            clicks,
            ctr,
            cpc,
            cpm,
            conversion: conv,
            cost_per_conversion: cpa,
            currency: accCurrency,
          });
          campaignsForDb.push({
            asset_id: acc.id,
            campaign_id: campaignId,
            campaign_name: campaignName,
            status: String(r.effective_status ?? 'ACTIVE'),
            spend,
          });
          v5Entities.push({
            account_id: acc.id,
            entity_level: 'campaign',
            entity_id: campaignId,
            name: campaignName,
            status: String(r.effective_status ?? 'ACTIVE'),
            effective_status: r.effective_status ? String(r.effective_status) : null,
            objective: r.objective ? String(r.objective) : null,
            buying_type: r.buying_type ? String(r.buying_type) : null,
            daily_budget: toNullableNumber(metricValue(r.daily_budget)),
            lifetime_budget: toNullableNumber(metricValue(r.lifetime_budget)),
            currency: accCurrency,
            source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
          });
        }
        if (!nextCursor || nextCursor === cursor) break;
        cursor = nextCursor;
      }
    } catch {
      // Non-fatal
    }

    // Pass 3: Real campaign/day rows (only non-zero spending campaigns)
    if (!window.queryLifetime) {
      try {
        let cursor: string | undefined;
        for (let page = 0; page < 5; page += 1) {
          const raw = await invokeMetaEntitiesWithFallback(
            invoke,
            {
              ad_account_id: acc.id,
              level: 'campaign',
              ...timeArgs,
              time_increment: '1',
              filtering: [{ field: 'amount_spent', operator: 'GREATER_THAN', value: ['0'] }],
              limit: 100,
              ...(cursor ? { cursor } : {}),
            },
            ['name', ...META_RICH_METRIC_FIELDS],
            ['name', ...META_CORE_METRIC_FIELDS],
          );
          const { entities, nextCursor } = extractMetaRawEntities(raw);
          for (const r of entities) {
            const campaignId = String(r.id ?? '').trim();
            const sourceDate = normalizeIsoDate(r.date_start);
            if (!campaignId || !sourceDate) continue;
            campaignDailyForDb.push({
              asset_id: acc.id,
              campaign_id: campaignId,
              campaign_name: String(r.name ?? campaignNamesById.get(campaignId) ?? `Campaign ${campaignId}`),
              source_date: sourceDate,
              attribution_window: typeof r.attribution_setting === 'string' ? r.attribution_setting : 'meta_default',
              spend: toNullableNumber(metricValue(r.amount_spent)),
              impressions: toNullableInt(r.impressions),
              clicks: toNullableInt(r.clicks),
              platform_conversions: extractMetaResultsCount(r),
              platform_value: toNullableNumber(metricValue(r.omni_purchase_values)),
            });
            v5FactDaily.push(buildMetaV5FactRow(acc, accCurrency, 'campaign', campaignId, sourceDate, r));
          }
          if (!nextCursor || nextCursor === cursor) break;
          cursor = nextCursor;
        }
      } catch {
        // Non-fatal
      }

      // Pass 4: Ad Set (adset) & Ad entities + REAL adset/day & ad/day facts
      const adsetNamesById = new Map<string, { name: string; campaignId: string | null; campaignName: string | null }>();
      let mcpAdDailySpend = 0;
      const accEntitiesStartIdx = entitiesForDb.length;
      const accV5EntitiesStartIdx = v5Entities.length;
      const accV5FactsStartIdx = v5FactDaily.length;
      for (const [dbLevel, metaLevel] of [['adgroup', 'adset'], ['ad', 'ad']] as const) {
        try {
          const richMetaMeta = metaLevel === 'adset'
            ? ['name', 'effective_status', 'campaign_id', 'optimization_goal', 'daily_budget', 'lifetime_budget', ...META_CORE_METRIC_FIELDS]
            : ['name', 'effective_status', 'campaign_id', 'adset_id', 'creative_id', ...META_CORE_METRIC_FIELDS];
          let eCursor: string | undefined;
          for (let ePage = 0; ePage < 5; ePage += 1) {
            const raw = await invokeMetaEntitiesWithFallback(
              invoke,
              {
                ad_account_id: acc.id,
                level: metaLevel,
                ...timeArgs,
                filtering: [{ field: 'amount_spent', operator: 'GREATER_THAN', value: ['0'] }],
                limit: 100,
                ...(eCursor ? { cursor: eCursor } : {}),
              },
              richMetaMeta,
              ['name', ...META_CORE_METRIC_FIELDS],
            );
            const { entities, nextCursor } = extractMetaRawEntities(raw);
            for (const r of entities) {
              const entityId = String(r.id ?? '').trim();
              if (!entityId) continue;
              const entityName = String(r.name ?? `${metaLevel} ${entityId}`).slice(0, 500);
              const parentCampaignId = r.campaign_id ? String(r.campaign_id).trim() : null;
              const parentCampaignName = parentCampaignId ? (campaignNamesById.get(parentCampaignId) ?? null) : null;
              const parentAdsetId = r.adset_id ? String(r.adset_id).trim() : null;
              const parentAdsetInfo = parentAdsetId ? adsetNamesById.get(parentAdsetId) : undefined;
              if (metaLevel === 'adset') {
                adsetNamesById.set(entityId, { name: entityName, campaignId: parentCampaignId, campaignName: parentCampaignName });
              }
              entitiesForDb.push({
                asset_id: acc.id,
                entity_level: dbLevel,
                entity_id: entityId,
                entity_name: entityName,
                parent_campaign_id: parentCampaignId ?? parentAdsetInfo?.campaignId ?? null,
                parent_campaign_name: parentCampaignName ?? parentAdsetInfo?.campaignName ?? null,
                parent_adgroup_name: parentAdsetInfo?.name ?? null,
                spend: toNullableNumber(metricValue(r.amount_spent)),
                impressions: toNullableInt(r.impressions),
                clicks: toNullableInt(r.clicks),
                platform_conversions: extractMetaResultsCount(r),
                platform_value: toNullableNumber(metricValue(r.omni_purchase_values)),
              });
              v5Entities.push({
                account_id: acc.id,
                entity_level: metaLevel,
                entity_id: entityId,
                name: entityName,
                status: String(r.effective_status ?? 'ACTIVE'),
                effective_status: r.effective_status ? String(r.effective_status) : null,
                parent_campaign_id: parentCampaignId ?? parentAdsetInfo?.campaignId ?? null,
                parent_campaign_name: parentCampaignName ?? parentAdsetInfo?.campaignName ?? null,
                parent_adset_id: parentAdsetId,
                parent_adset_name: parentAdsetInfo?.name ?? null,
                creative_id: r.creative_id ? String(r.creative_id).trim() : (metaLevel === 'ad' ? entityId : null),
                optimization_goal: r.optimization_goal ? String(r.optimization_goal) : null,
                daily_budget: toNullableNumber(metricValue(r.daily_budget)),
                lifetime_budget: toNullableNumber(metricValue(r.lifetime_budget)),
                currency: accCurrency,
                source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
              });
            }
            if (!nextCursor || nextCursor === eCursor) break;
            eCursor = nextCursor;
          }

          // Real daily rows for adset and ad (never fabricated!)
          let dCursor: string | undefined;
          for (let page = 0; page < 4; page += 1) {
            const rawDaily = await invokeMetaEntitiesWithFallback(
              invoke,
              {
                ad_account_id: acc.id,
                level: metaLevel,
                ...timeArgs,
                time_increment: '1',
                filtering: [{ field: 'amount_spent', operator: 'GREATER_THAN', value: ['0'] }],
                limit: 100,
                ...(dCursor ? { cursor: dCursor } : {}),
              },
              ['name', ...META_RICH_METRIC_FIELDS],
              ['name', ...META_CORE_METRIC_FIELDS],
            );
            const { entities: dEnts, nextCursor } = extractMetaRawEntities(rawDaily);
            for (const r of dEnts) {
              const eid = String(r.id ?? '').trim();
              const sDate = normalizeIsoDate(r.date_start);
              if (!eid || !sDate) continue;
              const factRow = buildMetaV5FactRow(acc, accCurrency, metaLevel, eid, sDate, r);
              if (metaLevel === 'ad') {
                mcpAdDailySpend += toNullableNumber(metricValue(r.amount_spent)) ?? 0;
              }
              v5FactDaily.push(factRow);
            }
            if (!nextCursor || nextCursor === dCursor) break;
            dCursor = nextCursor;
          }
        } catch {
          // Non-fatal
        }
      }

      // Automatic Meta Graph API v27.0 parity fallback:
      // If MCP ad-level pagination truncated high-volume accounts (>100 ads, e.g. EDA103) so ad-level spend
      // lags account-level spend by >0.5% (or >10k VND), replace Pass 4 adset/ad entities & daily facts via
      // Graph API `/act_{id}/insights?limit=500` so Account-level and Ad-level totals reconcile to 0 diff.
      if (accessToken && accSpend > 0 && accSpend - mcpAdDailySpend > Math.max(10_000, accSpend * 0.005)) {
        try {
          const g = await fetchMetaGraphAccountComplete(acc, window, accessToken);
          const graphAdEntities = g.v5Entities.filter(e => e.entity_level === 'adset' || e.entity_level === 'ad');
          const graphAdFacts = g.v5FactDaily.filter(f => f.entity_level === 'adset' || f.entity_level === 'ad');
          const graphAdSpend = graphAdFacts
            .filter(f => f.entity_level === 'ad')
            .reduce((sum, f) => sum + (toNullableNumber(f.spend) ?? 0), 0);
          if (graphAdSpend > mcpAdDailySpend && graphAdFacts.length > 0) {
            entitiesForDb.splice(accEntitiesStartIdx);
            v5Entities.splice(accV5EntitiesStartIdx);
            v5FactDaily.splice(accV5FactsStartIdx);
            entitiesForDb.push(...g.entitiesForDb);
            v5Entities.push(...graphAdEntities);
            v5FactDaily.push(...graphAdFacts);
            if (!graphSyncedAccountIds.includes(acc.id)) {
              graphSyncedAccountIds.push(acc.id);
            }
          }
        } catch {
          // Non-fatal: keep MCP rows if Graph API temporarily unavailable
        }
      }

      // Pass 5: Meta Creatives metadata via ads_get_creatives (when available on MCP server)
      if (!availableMap || availableMap.has('ads_get_creatives')) {
        try {
          const rawCreatives = await invoke('ads_get_creatives', {
            ad_account_id: acc.id,
            limit: 50,
          });
          const crRows = normalizeTabularRows(rawCreatives, 50);
          for (const cr of crRows) {
            const cid = String(cr.id ?? cr.creative_id ?? '').trim();
            if (!cid) continue;
            v5Entities.push({
              account_id: acc.id,
              entity_level: 'creative',
              entity_id: cid,
              name: String(cr.name ?? cr.title ?? `Creative ${cid}`).slice(0, 500),
              status: cr.status ? String(cr.status) : 'ACTIVE',
              ad_format: cr.object_type ? String(cr.object_type) : (cr.video_id ? 'VIDEO' : 'IMAGE'),
              creative_title: cr.title ? String(cr.title).slice(0, 500) : null,
              creative_body: cr.body ? String(cr.body).slice(0, 2000) : null,
              creative_cta: cr.call_to_action_type ? String(cr.call_to_action_type) : null,
              thumbnail_url: typeof cr.thumbnail_url === 'string' ? cr.thumbnail_url : (typeof cr.image_url === 'string' ? cr.image_url : null),
              landing_page_url: typeof cr.link_url === 'string' ? cr.link_url : null,
              currency: accCurrency,
              source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
            });
          }
        } catch {
          // Non-fatal: creatives endpoint may require extra args on some accounts
        }
      }
    }
  }

  accountSummaries.sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0));
  campaignRows.sort((a, b) => toNumeric(b.spend) - toNumeric(a.spend));
  const defaultCurrency = accountSummaries.find(a => a.currency)?.currency ?? 'VND';
  const activeCount = accountSummaries.filter(a => (a.spend ?? 0) > 0 || (a.impressions ?? 0) > 0).length;
  const totals = computeTotals(accountRollupRows, targets.length, activeCount, defaultCurrency);

  return {
    tool: graphSyncedAccountIds.length > 0 ? `ads_get_ad_entities+meta_graph_${META_GRAPH_API_VERSION}` : 'ads_get_ad_entities',
    rows: campaignRows,
    accountSummaries,
    totals,
    dailyRowsForDb,
    campaignsForDb,
    campaignDailyForDb,
    entitiesForDb,
    v5Entities,
    v5FactDaily,
    v5BreakdownDaily,
    mcpSyncedAccountIds,
    graphSyncedAccountIds,
    failedAccountIds,
  };
}

const TIKTOK_RICH_METRICS = [
  'spend', 'impressions', 'reach', 'frequency', 'clicks', 'conversion', 'result',
  'complete_payment', 'total_landing_page_view',
  'video_play_actions', 'video_watched_2s', 'video_watched_6s',
  'video_views_p25', 'video_views_p50', 'video_views_p75', 'video_views_p100',
  'average_video_play', 'likes', 'comments', 'shares', 'follows', 'profile_visits',
  'onsite_form', 'currency',
];
const TIKTOK_CORE_METRICS = ['spend', 'impressions', 'reach', 'frequency', 'clicks', 'conversion', 'currency'];
const TIKTOK_MINIMAL_METRICS = ['spend', 'impressions', 'clicks', 'conversion', 'currency'];

function buildTikTokV5FactRow(
  acc: StoredMcpAccount,
  entityLevel: 'account' | 'campaign' | 'adset' | 'ad',
  entityId: string,
  sourceDate: string,
  r: Record<string, unknown>,
): Record<string, unknown> {
  const extra: Record<string, number> = {};
  const setExtra = (key: string, rawVal: unknown, isFloat = false) => {
    const n = isFloat ? toNullableNumber(rawVal) : toNullableInt(rawVal);
    if (n !== null) extra[key] = n;
  };
  setExtra('video_views_2s', r.video_watched_2s);
  setExtra('video_views_6s', r.video_watched_6s);
  setExtra('video_p25', r.video_views_p25);
  setExtra('video_p50', r.video_views_p50);
  setExtra('video_p75', r.video_views_p75);
  setExtra('video_p100', r.video_views_p100);
  setExtra('avg_watch_time', r.average_video_play, true);
  setExtra('likes', r.likes);
  setExtra('comments', r.comments);
  setExtra('shares', r.shares);
  setExtra('follows', r.follows);
  setExtra('profile_visits', r.profile_visits);

  const nonNegInt = (v: unknown): number | null => {
    const n = toNullableInt(v);
    return n === null ? null : Math.max(0, n);
  };
  const nonNegNum = (v: unknown): number | null => {
    const n = toNullableNumber(v);
    return n === null ? null : Math.max(0, n);
  };

  const likes = toNullableInt(r.likes);
  const comments = toNullableInt(r.comments);
  const shares = toNullableInt(r.shares);
  const follows = toNullableInt(r.follows);
  const engagements = (likes !== null || comments !== null || shares !== null || follows !== null)
    ? Math.max(0, (likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (follows ?? 0))
    : null;

  return {
    account_id: acc.id,
    entity_level: entityLevel,
    entity_id: entityId,
    source_date: sourceDate,
    source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
    currency: typeof r.currency === 'string' && r.currency.trim() ? r.currency.trim() : (acc.currency ?? 'VND'),
    attribution_window: 'tiktok_default',
    spend: nonNegNum(r.spend),
    impressions: nonNegInt(r.impressions),
    reach: nonNegInt(r.reach),
    frequency: nonNegNum(r.frequency),
    clicks: nonNegInt(r.clicks),
    link_clicks: nonNegInt(r.clicks),
    landing_page_views: nonNegInt(r.total_landing_page_view),
    conversions: nonNegNum(r.conversion),
    conversion_value: nonNegNum(r.total_complete_payment_value),
    leads: nonNegNum(r.onsite_form),
    purchases: nonNegNum(r.complete_payment),
    video_views: nonNegInt(r.video_play_actions),
    thruplay: nonNegInt(r.video_watched_6s),
    engagements,
    extra_metrics: extra,
  };
}

function splitDateRangeChunks(fromIso: string, toIso: string, maxDays = 30): Array<{ from: string; to: string }> {
  const startMs = Date.parse(`${fromIso}T00:00:00Z`);
  const endMs = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return [{ from: fromIso, to: toIso }];
  }
  const dayMs = 86_400_000;
  const stepDays = Math.max(1, maxDays);
  const chunks: Array<{ from: string; to: string }> = [];
  let cursorMs = startMs;
  while (cursorMs <= endMs) {
    const chunkEndMs = Math.min(endMs, cursorMs + (stepDays - 1) * dayMs);
    chunks.push({
      from: new Date(cursorMs).toISOString().slice(0, 10),
      to: new Date(chunkEndMs).toISOString().slice(0, 10),
    });
    cursorMs = chunkEndMs + dayMs;
  }
  return chunks;
}

function extractInvalidTikTokMetricFields(err: unknown): string[] {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const match = msg.match(/Invalid metric fields:\s*\[([^\]]+)\]/i);
  if (!match?.[1]) return [];
  return match[1]
    .split(',')
    .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

async function invokeTikTokReportWithFallback(
  invoke: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  baseArgs: Record<string, unknown>,
  richMetrics: string[],
  coreMetrics: string[],
): Promise<unknown> {
  try {
    return await invoke('report_integrated_get', { ...baseArgs, metrics: richMetrics });
  } catch (err) {
    // If TikTok identifies specific invalid fields for this level/account, strip ONLY those and keep reach/video/engagement!
    const invalid = extractInvalidTikTokMetricFields(err);
    if (invalid.length > 0) {
      const invalidSet = new Set(invalid);
      const pruned = richMetrics.filter(m => !invalidSet.has(m));
      if (pruned.length >= 5 && pruned.length < richMetrics.length) {
        try {
          return await invoke('report_integrated_get', { ...baseArgs, metrics: pruned });
        } catch {
          // Proceed to core-with-reach fallback
        }
      }
    }
    try {
      return await invoke('report_integrated_get', { ...baseArgs, metrics: coreMetrics });
    } catch {
      const hasCampaignName = coreMetrics.includes('campaign_name');
      const minimal = hasCampaignName ? ['campaign_name', ...TIKTOK_MINIMAL_METRICS] : TIKTOK_MINIMAL_METRICS;
      return await invoke('report_integrated_get', { ...baseArgs, metrics: minimal });
    }
  }
}

async function fetchTikTokCompleteReport(
  targets: StoredMcpAccount[],
  window: { preset: LiveReportPreset; from: string; to: string; queryLifetime: boolean },
  invoke: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  options?: { includeDailyAndEntities?: boolean; availableMap?: Map<string, unknown> },
): Promise<{
  tool: string;
  rows: Array<Record<string, unknown>>;
  accountSummaries: StoredMcpAccount[];
  totals: StoredMcpLiveTotals;
  dailyRowsForDb: Array<Record<string, unknown>>;
  campaignsForDb: Array<Record<string, unknown>>;
  campaignDailyForDb: Array<Record<string, unknown>>;
  entitiesForDb: Array<Record<string, unknown>>;
  v5Entities: Array<Record<string, unknown>>;
  v5FactDaily: Array<Record<string, unknown>>;
  v5BreakdownDaily: Array<Record<string, unknown>>;
  totalCampaignsOnPlatform: number;
  completeCoverage: boolean;
}> {
  const byId = new Map(targets.map(a => [a.id, a]));
  const dateParams = window.queryLifetime
    ? { query_lifetime: true }
    : { start_date: window.from, end_date: window.to };

  const v5Entities: Array<Record<string, unknown>> = [];
  const v5FactDaily: Array<Record<string, unknown>> = [];
  const v5BreakdownDaily: Array<Record<string, unknown>> = [];

  // Pass 1: Fast batched advertiser-level rollup (up to 5 advertisers per call)
  const advertiserBatches = chunkArray(targets, TIKTOK_ADVERTISER_BATCH_SIZE);
  const accountMetricRows: Array<Record<string, unknown>> = [];

  for (let i = 0; i < advertiserBatches.length; i += 1) {
    const batch = advertiserBatches[i]!;
    if (i > 0) await sleep(220);
    const args: Record<string, unknown> = {
      ...(batch.length === 1
        ? { advertiser_id: batch[0]!.id }
        : { advertiser_ids: batch.map(a => a.id) }),
      report_type: 'BASIC',
      data_level: 'AUCTION_ADVERTISER',
      dimensions: ['advertiser_id'],
      metrics: ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm', 'conversion', 'cost_per_conversion', 'currency'],
      ...dateParams,
      page: 1,
      page_size: 50,
    };
    const raw = await invoke('report_integrated_get', args);
    accountMetricRows.push(...normalizeTabularRows(raw, 50));
  }

  const metricsByAccount = new Map<string, Record<string, unknown>>();
  for (const row of accountMetricRows) {
    const id = String(row.advertiser_id ?? '').trim();
    if (id) metricsByAccount.set(id, row);
  }

  const accountSummaries: StoredMcpAccount[] = targets.map(acc => {
    const m = metricsByAccount.get(acc.id);
    const summary: StoredMcpAccount = {
      ...acc,
      currency: (typeof m?.currency === 'string' && m.currency) ? m.currency : acc.currency,
      spend: m ? toNumeric(m.spend) : 0,
      impressions: m ? toNumeric(m.impressions) : 0,
      clicks: m ? toNumeric(m.clicks) : 0,
      conversions: m ? toNumeric(m.conversion) : 0,
    };
    v5Entities.push({
      account_id: acc.id,
      entity_level: 'account',
      entity_id: acc.id,
      name: acc.name,
      status: acc.status ?? 'STATUS_ENABLE',
      currency: summary.currency ?? 'VND',
      source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
    });
    return summary;
  }).sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0));

  const activeAccounts = accountSummaries.filter(
    acc => (acc.spend ?? 0) > 0 || (acc.impressions ?? 0) > 0 || (acc.clicks ?? 0) > 0 || (acc.conversions ?? 0) > 0,
  );

  // Pass 2: REAL advertiser/day rows (chunked <= 30d per TikTok stat_time_day cap + full pagination + rich V5 metrics!)
  const dailyRowsForDb: Array<Record<string, unknown>> = [];
  const dailyDateChunks = window.queryLifetime ? [] : splitDateRangeChunks(window.from, window.to, 30);
  if (!window.queryLifetime && activeAccounts.length > 0) {
    const activeBatches = chunkArray(activeAccounts, TIKTOK_ADVERTISER_BATCH_SIZE);
    for (const chunk of dailyDateChunks) {
      for (const batch of activeBatches) {
        let page = 1;
        let totalPage = 1;
        do {
          await sleep(220);
          const rawDaily = await invokeTikTokReportWithFallback(
            invoke,
            {
              ...(batch.length === 1
                ? { advertiser_id: batch[0]!.id }
                : { advertiser_ids: batch.map(a => a.id) }),
              report_type: 'BASIC',
              data_level: 'AUCTION_ADVERTISER',
              dimensions: ['advertiser_id', 'stat_time_day'],
              start_date: chunk.from,
              end_date: chunk.to,
              page,
              page_size: 500,
            },
            TIKTOK_RICH_METRICS,
            TIKTOK_CORE_METRICS,
          );
          const pageInfo = extractTikTokPageInfo(rawDaily);
          totalPage = Math.min(pageInfo.totalPage, 10);
          const parsedDaily = normalizeTabularRows(rawDaily, 500);
          for (const r of parsedDaily) {
            const assetId = String(r.advertiser_id ?? batch[0]!.id).trim();
            const sourceDate = normalizeIsoDate(r.stat_time_day);
            if (!assetId || !sourceDate) continue;
            const accObj = byId.get(assetId) ?? batch[0]!;
            dailyRowsForDb.push({
              asset_id: assetId,
              source_date: sourceDate,
              spend: toNullableNumber(r.spend),
              impressions: toNullableInt(r.impressions),
              clicks: toNullableInt(r.clicks),
              platform_conversions: toNullableNumber(r.conversion),
              platform_value: toNullableNumber(r.total_complete_payment_value),
            });
            v5FactDaily.push(buildTikTokV5FactRow(accObj, 'account', assetId, sourceDate, r));
          }
          page += 1;
        } while (page <= totalPage);
      }
    }
  }

  // Pass 3: Complete paginated campaign breakdown (page_size=1000, spend DESC)
  const campaignRows: Array<Record<string, unknown>> = [];
  const campaignsForDb: Array<Record<string, unknown>> = [];
  const campaignDailyForDb: Array<Record<string, unknown>> = [];
  const entitiesForDb: Array<Record<string, unknown>> = [];
  let totalCampaignsOnPlatform = 0;
  let completeCoverage = true;

  const accountsToQuery = activeAccounts.length > 0
    ? activeAccounts.slice(0, 10)
    : (targets.length === 1 ? targets : []);

  for (const acc of accountsToQuery) {
    let page = 1;
    let totalPage = 1;
    let accountTotalCounted = false;
    do {
      await sleep(220);
      const raw = await invoke('report_integrated_get', {
        advertiser_id: acc.id,
        report_type: 'BASIC',
        data_level: 'AUCTION_CAMPAIGN',
        dimensions: ['campaign_id'],
        metrics: ['campaign_name', 'spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm', 'conversion', 'cost_per_conversion', 'currency'],
        ...dateParams,
        page,
        page_size: 1000,
        order_field: 'spend',
        order_type: 'DESC',
      });
      const pageInfo = extractTikTokPageInfo(raw);
      if (!accountTotalCounted) {
        totalCampaignsOnPlatform += pageInfo.totalNumber;
        accountTotalCounted = true;
      }
      totalPage = pageInfo.totalPage;
      const rows = normalizeTabularRows(raw, 1000);
      let sawZeroTail = false;
      for (const r of rows) {
        const spend = toNumeric(r.spend);
        const impressions = toNumeric(r.impressions);
        const clicks = toNumeric(r.clicks);
        const conversion = toNumeric(r.conversion);
        if (spend === 0 && impressions === 0 && clicks === 0 && conversion === 0) {
          sawZeroTail = true;
          continue;
        }
        const campaignId = String(r.campaign_id ?? '').trim();
        const campaignName = String(r.campaign_name ?? `Campaign ${campaignId}`);
        campaignRows.push({
          account_name: byId.get(acc.id)?.name ?? acc.name,
          advertiser_id: acc.id,
          campaign_name: campaignName,
          campaign_id: campaignId,
          spend,
          impressions,
          clicks,
          ctr: toNumeric(r.ctr),
          cpc: toNumeric(r.cpc),
          cpm: toNumeric(r.cpm),
          conversion,
          cost_per_conversion: toNumeric(r.cost_per_conversion),
          currency: r.currency ?? acc.currency ?? 'VND',
        });
        campaignsForDb.push({
          asset_id: acc.id,
          campaign_id: campaignId,
          campaign_name: campaignName,
          status: 'ACTIVE',
          spend,
        });
        v5Entities.push({
          account_id: acc.id,
          entity_level: 'campaign',
          entity_id: campaignId,
          name: campaignName,
          status: 'ACTIVE',
          currency: typeof r.currency === 'string' && r.currency ? r.currency : (acc.currency ?? 'VND'),
          source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
        });
      }
      if (sawZeroTail) break;
      page += 1;
      if (page > 5) {
        completeCoverage = false;
        break;
      }
    } while (page <= totalPage);

    // Pass 4: Real campaign/day, adgroup/day, and ad/day grain + full entity hierarchy for V5 (chunked <= 30d)
    if (options?.includeDailyAndEntities !== false && !window.queryLifetime) {
      try {
        for (const chunk of dailyDateChunks) {
          let cdPage = 1;
          let cdTotalPage = 1;
          do {
            await sleep(220);
            const rawCd = await invokeTikTokReportWithFallback(
              invoke,
              {
                advertiser_id: acc.id,
                report_type: 'BASIC',
                data_level: 'AUCTION_CAMPAIGN',
                dimensions: ['campaign_id', 'stat_time_day'],
                start_date: chunk.from,
                end_date: chunk.to,
                page: cdPage,
                page_size: 1000,
                order_field: 'spend',
                order_type: 'DESC',
              },
              ['campaign_name', ...TIKTOK_RICH_METRICS],
              ['campaign_name', ...TIKTOK_CORE_METRICS],
            );
            const cdInfo = extractTikTokPageInfo(rawCd);
            cdTotalPage = Math.min(cdInfo.totalPage, 6);
            const cdRows = normalizeTabularRows(rawCd, 1000);
            let sawZeroCd = false;
            for (const r of cdRows) {
              const spend = toNullableNumber(r.spend);
              const impressions = toNullableInt(r.impressions);
              const clicks = toNullableInt(r.clicks);
              const conv = toNullableNumber(r.conversion);
              if ((spend ?? 0) === 0 && (impressions ?? 0) === 0 && (clicks ?? 0) === 0 && (conv ?? 0) === 0) {
                sawZeroCd = true;
                continue;
              }
              const sourceDate = normalizeIsoDate(r.stat_time_day);
              const campaignId = String(r.campaign_id ?? '').trim();
              if (!sourceDate || !campaignId) continue;
              campaignDailyForDb.push({
                asset_id: acc.id,
                campaign_id: campaignId,
                campaign_name: String(r.campaign_name ?? `Campaign ${campaignId}`),
                source_date: sourceDate,
                attribution_window: 'tiktok_default',
                spend,
                impressions,
                clicks,
                platform_conversions: conv,
                platform_value: toNullableNumber(r.total_complete_payment_value),
              });
              v5FactDaily.push(buildTikTokV5FactRow(acc, 'campaign', campaignId, sourceDate, r));
            }
            if (sawZeroCd) break;
            cdPage += 1;
          } while (cdPage <= cdTotalPage);
        }
      } catch {
        // Non-fatal: keep advertiser/day and campaign totals
      }

      // Ad Group & Ad/Creative entity metadata + real daily facts (AUCTION_ADGROUP & AUCTION_AD with stat_time_day)
      for (const [legacyLevel, v5Level, dataLevel, idField, nameField, metaMetrics] of [
        ['adgroup', 'adset', 'AUCTION_ADGROUP', 'adgroup_id', 'adgroup_name', ['adgroup_name', 'campaign_id', 'campaign_name', 'spend', 'impressions', 'clicks', 'conversion']],
        ['ad', 'ad', 'AUCTION_AD', 'ad_id', 'ad_name', ['ad_name', 'adgroup_id', 'adgroup_name', 'campaign_id', 'campaign_name', 'spend', 'impressions', 'clicks', 'conversion']],
      ] as const) {
        try {
          await sleep(220);
          const rawEnt = await invoke('report_integrated_get', {
            advertiser_id: acc.id,
            report_type: 'BASIC',
            data_level: dataLevel,
            dimensions: [idField],
            metrics: [...metaMetrics],
            start_date: window.from,
            end_date: window.to,
            page: 1,
            page_size: 200,
            order_field: 'spend',
            order_type: 'DESC',
          });
          for (const r of normalizeTabularRows(rawEnt, 200)) {
            const spend = toNullableNumber(r.spend);
            const impressions = toNullableInt(r.impressions);
            if ((spend ?? 0) === 0 && (impressions ?? 0) === 0) continue;
            const entityId = String(r[idField] ?? '').trim();
            if (!entityId) continue;
            const entityName = String(r[nameField] ?? `${legacyLevel} ${entityId}`).slice(0, 500);
            entitiesForDb.push({
              asset_id: acc.id,
              entity_level: legacyLevel,
              entity_id: entityId,
              entity_name: entityName,
              parent_campaign_id: r.campaign_id ? String(r.campaign_id) : null,
              parent_campaign_name: r.campaign_name ? String(r.campaign_name) : null,
              parent_adgroup_name: r.adgroup_name ? String(r.adgroup_name) : null,
              spend,
              impressions,
              clicks: toNullableInt(r.clicks),
              platform_conversions: toNullableNumber(r.conversion),
              platform_value: null,
            });
            v5Entities.push({
              account_id: acc.id,
              entity_level: v5Level,
              entity_id: entityId,
              name: entityName,
              status: 'ACTIVE',
              parent_campaign_id: r.campaign_id ? String(r.campaign_id) : null,
              parent_campaign_name: r.campaign_name ? String(r.campaign_name) : null,
              parent_adset_id: r.adgroup_id ? String(r.adgroup_id) : null,
              parent_adset_name: r.adgroup_name ? String(r.adgroup_name) : null,
              creative_id: v5Level === 'ad' ? entityId : null,
              ad_format: v5Level === 'ad' ? 'VIDEO' : null,
              currency: acc.currency ?? 'VND',
              source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
            });
            if (v5Level === 'ad') {
              v5Entities.push({
                account_id: acc.id,
                entity_level: 'creative',
                entity_id: entityId,
                name: entityName,
                status: 'ACTIVE',
                parent_campaign_id: r.campaign_id ? String(r.campaign_id) : null,
                parent_campaign_name: r.campaign_name ? String(r.campaign_name) : null,
                parent_adset_id: r.adgroup_id ? String(r.adgroup_id) : null,
                parent_adset_name: r.adgroup_name ? String(r.adgroup_name) : null,
                ad_format: 'VIDEO',
                creative_title: entityName,
                currency: acc.currency ?? 'VND',
                source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
              });
            }
          }

          // Real daily rows for Ad Group & Ad levels (chunked <= 30d, up to 6 pages x 1000 active rows per account)
          for (const chunk of dailyDateChunks) {
            let edPage = 1;
            let edTotalPage = 1;
            do {
              await sleep(220);
              const rawEd = await invokeTikTokReportWithFallback(
                invoke,
                {
                  advertiser_id: acc.id,
                  report_type: 'BASIC',
                  data_level: dataLevel,
                  dimensions: [idField, 'stat_time_day'],
                  start_date: chunk.from,
                  end_date: chunk.to,
                  page: edPage,
                  page_size: 1000,
                  order_field: 'spend',
                  order_type: 'DESC',
                },
                TIKTOK_RICH_METRICS,
                TIKTOK_CORE_METRICS,
              );
              const edInfo = extractTikTokPageInfo(rawEd);
              edTotalPage = Math.min(edInfo.totalPage, 6);
              let sawZeroEd = false;
              for (const r of normalizeTabularRows(rawEd, 1000)) {
                const sp = toNullableNumber(r.spend);
                const imp = toNullableInt(r.impressions);
                if ((sp ?? 0) === 0 && (imp ?? 0) === 0) {
                  sawZeroEd = true;
                  continue;
                }
                const sDate = normalizeIsoDate(r.stat_time_day);
                const eid = String(r[idField] ?? '').trim();
                if (!sDate || !eid) continue;
                v5FactDaily.push(buildTikTokV5FactRow(acc, v5Level, eid, sDate, r));
              }
              if (sawZeroEd) break;
              edPage += 1;
            } while (edPage <= edTotalPage);
          }
        } catch {
          // Non-fatal: keep core campaign/day metrics
        }
      }

      // Bounded Breakdown sync (Placement at account level, chunked <= 30d, non-fatal)
      try {
        for (const chunk of dailyDateChunks) {
          await sleep(220);
          const rawBd = await invoke('report_integrated_get', {
            advertiser_id: acc.id,
            report_type: 'AUDIENCE',
            data_level: 'AUCTION_ADVERTISER',
            dimensions: ['advertiser_id', 'placement', 'stat_time_day'],
            metrics: ['spend', 'impressions', 'clicks', 'conversion', 'currency'],
            start_date: chunk.from,
            end_date: chunk.to,
            page: 1,
            page_size: 500,
          });
          for (const r of normalizeTabularRows(rawBd, 500)) {
            const sDate = normalizeIsoDate(r.stat_time_day);
            const bVal = String(r.placement ?? '').trim();
            if (!sDate || !bVal) continue;
            v5BreakdownDaily.push({
              account_id: acc.id,
              entity_level: 'account',
              entity_id: acc.id,
              source_date: sDate,
              breakdown_type: 'placement',
              breakdown_value: bVal,
              source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
              currency: typeof r.currency === 'string' && r.currency ? r.currency : (acc.currency ?? 'VND'),
              spend: toNullableNumber(r.spend),
              impressions: toNullableInt(r.impressions),
              clicks: toNullableInt(r.clicks),
              conversions: toNullableNumber(r.conversion),
            });
          }
        }
      } catch {
        // Non-fatal: audience breakdown may not be enabled on every TikTok account
      }
    }
  }

  campaignRows.sort((a, b) => toNumeric(b.spend) - toNumeric(a.spend));
  const defaultCurrency = accountSummaries.find(a => a.currency)?.currency ?? 'VND';
  const totals = computeTotals(
    accountMetricRows.length > 0 ? accountMetricRows : campaignRows,
    targets.length,
    activeAccounts.length,
    defaultCurrency,
  );

  return {
    tool: 'report_integrated_get',
    rows: campaignRows,
    accountSummaries,
    totals,
    dailyRowsForDb,
    campaignsForDb,
    campaignDailyForDb,
    entitiesForDb,
    v5Entities,
    v5FactDaily,
    v5BreakdownDaily,
    totalCampaignsOnPlatform,
    completeCoverage,
  };
}

export async function executeLiveMcpOperation(input: {
  organizationId: string;
  connectionId: string;
  action: 'discover_accounts' | 'read_report' | 'read_campaigns' | 'call_read_tool';
  advertiserId?: string;
  preset?: LiveReportPreset;
  from?: string;
  to?: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  trigger?: 'on_connect' | 'scheduled_auto' | 'manual';
}) {
  const stored = await getStoredMcpConnection(input.organizationId, input.connectionId);
  if (!stored) {
    throw new Error('MCP connection not found.');
  }

  const token = await ensureFreshAccessToken(input.organizationId, input.connectionId, stored.summary, stored.secret);
  const transport = createMcpHttpTransport(stored.summary.endpointUrl, token);
  const client = new Client({ name: 'marcom-os', version: '1.0.0' });

  try {
    await client.connect(transport);
    const catalog = await client.listTools();
    const availableMap = new Map(catalog.tools.map(t => [t.name, t]));
    const readOnlyNames = catalog.tools.filter(t => t.annotations?.readOnlyHint !== false).map(t => t.name).slice(0, 40);

    const metaConversationId = stored.summary.platform === 'meta_ads' ? generateMetaConversationId() : null;

    const invoke = async (tool: string, args: Record<string, unknown>) => {
      const found = availableMap.get(tool);
      if (!found) throw new Error(`MCP server does not expose tool '${tool}'.`);
      if (found.annotations?.readOnlyHint === false) throw new Error(`Tool '${tool}' is not read-only.`);
      if (!ALLOWED_LIVE_MCP_READ_TOOLS.has(tool)) {
        throw new Error(`Tool '${tool}' is not in the MarCom read-only allowlist.`);
      }
      const effectiveArgs = metaConversationId && tool.startsWith('ads_')
        ? { client_conversation_id: metaConversationId, scheduled_task_run: true, ...args }
        : args;
      return invokeReadOnlyToolWithRetry(
        (t, a) => client.callTool({ name: t, arguments: a }) as Promise<{
          isError?: boolean;
          structuredContent?: unknown;
          content?: Array<{ type?: string; text?: string }>;
        }>,
        tool,
        effectiveArgs,
      );
    };

    if (input.action === 'discover_accounts') {
      const discovered = await discoverAccountsWithClient(stored.summary, availableMap, invoke, readOnlyNames, token);
      const enabledIds = discovered.accounts
        .filter(a => !a.status || a.status === 'STATUS_ENABLE' || a.status === 'ACTIVE')
        .map(a => a.id);
      const nextSelected = enabledIds.length > 0 ? enabledIds : discovered.accounts.map(a => a.id);

      const updated = await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
        status: 'connected',
        lastVerifiedAt: new Date().toISOString(),
        lastError: null,
        discoveredTools: readOnlyNames,
        discoveredAccounts: discovered.accounts,
        discoveredAccountCount: discovered.accounts.length,
        selectedAccountIds: nextSelected,
      });

      return {
        tool: discovered.tool,
        accounts: discovered.accounts,
        raw: discovered.raw,
        connection: updated,
      };
    }

    if (input.action === 'read_report' || input.action === 'read_campaigns') {
      let accounts = stored.summary.discoveredAccounts ?? [];
      let discoveredSocialProfile: Record<string, unknown> | null = null;
      if (
        accounts.length === 0
        || stored.summary.platform === 'tiktok_social'
        || stored.summary.platform === 'meta_ads'
        || accounts.every(a => !a.timezone)
      ) {
        const discovered = await discoverAccountsWithClient(stored.summary, availableMap, invoke, readOnlyNames, token);
        if (discovered.accounts.length > 0) {
          accounts = discovered.accounts;
        }
        discoveredSocialProfile = discovered.socialProfile ?? null;
      }
      if (accounts.length === 0) {
        throw new Error('No authorized ad accounts were returned for this connection.');
      }

      const requestedAdvertiser = input.advertiserId || 'all';
      const targets = selectActiveTargetAccounts(accounts, requestedAdvertiser, {
        allowMetaGraphFallback: stored.summary.platform === 'meta_ads' && Boolean(token),
        selectedAccountIds: stored.summary.selectedAccountIds,
      });
      const window = resolveReportWindow({
        preset: input.preset ?? (input.from && input.to ? 'custom' : '30d'),
        from: input.from,
        to: input.to,
        platform: stored.summary.platform,
      });

      const nowIso = new Date().toISOString();

      if (stored.summary.platform === 'tiktok_ads' && availableMap.has('report_integrated_get')) {
        const result = await fetchTikTokCompleteReport(targets, window, invoke, { includeDailyAndEntities: true, availableMap });

        const summaryById = new Map(result.accountSummaries.map(a => [a.id, a]));
        const mergedAccounts = accounts.map(acc => ({
          ...acc,
          ...(summaryById.get(acc.id) ?? {}),
        }));

        const advertiserLabel = requestedAdvertiser === 'all'
          ? `All enabled accounts (${targets.length})`
          : (targets[0]?.name ?? requestedAdvertiser);

        const activeTikTokAccounts = mergedAccounts.filter(
          a => !a.status || a.status === 'STATUS_ENABLE' || a.status === 'ACTIVE',
        );
        const blockedActiveTikTokAccounts = activeTikTokAccounts.filter(
          a => a.queryable === false || a.mcpEnabled === false,
        );
        const tiktokCompleteCoverage = Boolean(result.completeCoverage) && blockedActiveTikTokAccounts.length === 0;

        // Persist durably into MarCom Data Engine PostgreSQL (legacy + V5 full hierarchy)
        let pgReceipt: PostgresPersistReceipt | undefined;
        let v5Receipt: Awaited<ReturnType<typeof persistV5SyncToEngine>> | undefined;
        if (!window.queryLifetime) {
          pgReceipt = await persistLiveSyncToEngine({
            organizationId: input.organizationId,
            connectionId: input.connectionId,
            provider: 'tiktok',
            resource: 'provider.ads',
            windowStart: window.from,
            windowEnd: window.to,
            idempotencyKey: `mcp:tiktok:${input.trigger ?? 'manual'}:${window.from}:${window.to}:${nowIso.slice(0, 16)}`,
            accounts: mergedAccounts.map(a => ({
              asset_id: a.id,
              name: a.name,
              currency: a.currency ?? 'VND',
              source_timezone: a.timezone ?? 'Asia/Ho_Chi_Minh',
              status: a.status ?? 'ACTIVE',
            })),
            daily: result.dailyRowsForDb,
            campaigns: result.campaignsForDb,
            campaignDaily: result.campaignDailyForDb,
            entities: result.entitiesForDb,
            metrics: {
              trigger: input.trigger ?? 'manual',
              accounts_discovered: mergedAccounts.length,
              active_accounts: activeTikTokAccounts.length,
              accounts_queried: result.totals.accountsQueried,
              accounts_with_data: result.totals.accountsWithData,
              blocked_accounts_count: blockedActiveTikTokAccounts.length,
              blocked_account_ids: blockedActiveTikTokAccounts.map(a => a.id),
              active_campaigns: result.rows.length,
              total_campaigns_on_platform: result.totalCampaignsOnPlatform,
              complete_coverage: tiktokCompleteCoverage,
              daily_rows: result.dailyRowsForDb.length,
              campaign_daily_rows: result.campaignDailyForDb.length,
              entity_rows: result.entitiesForDb.length,
            },
          });
          v5Receipt = await persistV5SyncToEngine({
            organizationId: input.organizationId,
            connectionId: input.connectionId,
            provider: 'tiktok',
            windowStart: window.from,
            windowEnd: window.to,
            idempotencyKey: `v5:tiktok:${input.trigger ?? 'manual'}:${window.from}:${window.to}:${nowIso.slice(0, 16)}`,
            entities: result.v5Entities,
            factDaily: result.v5FactDaily,
            breakdownDaily: result.v5BreakdownDaily,
            metrics: {
              trigger: input.trigger ?? 'manual',
              entities: result.v5Entities.length,
              facts: result.v5FactDaily.length,
              breakdowns: result.v5BreakdownDaily.length,
            },
          });
        }

        const nextSyncState = buildSyncState(stored.summary.syncState, {
          lastSyncAt: nowIso,
          lastSyncStatus: 'ok',
          lastSyncTrigger: input.trigger ?? 'manual',
          lastSyncMessage: result.rows.length > 0
            ? `Synced ${result.rows.length} active campaign(s) (${result.dailyRowsForDb.length} daily rows) across ${result.totals.accountsWithData}/${result.totals.accountsQueried} accounts${pgReceipt?.persisted ? ' → persisted to PostgreSQL' : ''}.`
            : `Synced ${result.totals.accountsQueried} account(s): 0 spend in ${window.from} → ${window.to}.`,
          accountsSynced: result.totals.accountsQueried,
          rowsSynced: result.rows.length,
          postgresPersisted: pgReceipt?.persisted ?? stored.summary.syncState?.postgresPersisted ?? false,
          postgresJobId: pgReceipt?.jobId ?? stored.summary.syncState?.postgresJobId ?? null,
          dailyRowsPersisted: result.dailyRowsForDb.length,
          campaignRowsPersisted: result.campaignDailyForDb.length,
          totalCampaignsOnPlatform: result.totalCampaignsOnPlatform,
          completeCoverage: result.completeCoverage,
        });

        const updated = await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
          status: 'connected',
          lastVerifiedAt: nowIso,
          lastError: null,
          discoveredTools: readOnlyNames,
          discoveredAccounts: mergedAccounts,
          discoveredAccountCount: mergedAccounts.length,
          lastLiveReport: {
            fetchedAt: nowIso,
            advertiserId: requestedAdvertiser,
            advertiserLabel,
            preset: window.preset,
            from: window.from,
            to: window.to,
            tool: result.tool,
            totals: result.totals,
            accountSummaries: result.accountSummaries,
            rows: result.rows.slice(0, 200),
          },
          syncState: nextSyncState,
        });

        return {
          tool: result.tool,
          advertiserId: requestedAdvertiser,
          preset: window.preset,
          from: window.from,
          to: window.to,
          accounts: mergedAccounts,
          rows: result.rows.slice(0, 200),
          totals: result.totals,
          postgres: pgReceipt,
          v5Postgres: v5Receipt,
          connection: updated,
        };
      }

      // TikTok Social Official MCP (organic profile & paginated post analytics — strictly separate from Ads spend)
      if (stored.summary.platform === 'tiktok_social' && availableMap.has('account_user_post_list_get')) {
        const collectedPosts: Array<Record<string, unknown>> = [];
        let cursor: number | undefined;
        let hasMore = true;
        let pageCount = 0;

        while (hasMore && pageCount < 5) {
          pageCount += 1;
          let raw: unknown;
          const baseArgs: Record<string, unknown> = {
            max_count: 20,
            ...(cursor !== undefined ? { cursor } : {}),
          };
          try {
            raw = await invoke('account_user_post_list_get', {
              ...baseArgs,
              fields: [
                'item_id', 'caption', 'create_time', 'video_views', 'reach',
                'likes', 'comments', 'shares', 'favorites',
                'average_time_watched', 'full_video_watched_rate',
              ],
            });
          } catch {
            try {
              raw = await invoke('account_user_post_list_get', {
                ...baseArgs,
                fields: ['item_id', 'caption', 'create_time'],
              });
            } catch {
              raw = await invoke('account_user_post_list_get', baseArgs);
            }
          }
          const pageRows = normalizeTabularRows(raw, 50);
          collectedPosts.push(...pageRows);
          const dataObj = raw && typeof raw === 'object' && 'data' in raw
            ? (raw as { data?: { has_more?: boolean; cursor?: number } }).data
            : undefined;
          hasMore = Boolean(dataObj?.has_more && typeof dataObj?.cursor === 'number' && dataObj.cursor !== cursor);
          cursor = dataObj?.cursor;
        }

        const primary = targets[0] ?? accounts[0]!;
        const rows = collectedPosts.map(item => ({
          item_id: String(item.item_id ?? ''),
          caption: typeof item.caption === 'string' && item.caption.trim() ? item.caption.trim().slice(0, 240) : null,
          published_at: normalizeTimestamp(item.create_time),
          video_views: toNullableInt(item.video_views),
          reach: toNullableInt(item.reach),
          likes: toNullableInt(item.likes),
          comments: toNullableInt(item.comments),
          shares: toNullableInt(item.shares),
          favorites: toNullableInt(item.favorites),
          average_time_watched: toNullableNumber(item.average_time_watched),
          full_video_watched_rate: toNullableNumber(item.full_video_watched_rate),
        })).filter(r => r.item_id);

        const todayIso = nowIso.slice(0, 10);
        const startIso = window.queryLifetime ? todayIso : window.from;
        const pgReceipt = await persistLiveSyncToEngine({
          organizationId: input.organizationId,
          connectionId: input.connectionId,
          provider: 'tiktok_social',
          resource: 'provider.social',
          windowStart: startIso,
          windowEnd: todayIso,
          idempotencyKey: `mcp:tiktok_social:${input.trigger ?? 'manual'}:${todayIso}:${nowIso.slice(0, 16)}`,
          socialProfiles: [
            discoveredSocialProfile ?? {
              account_id: primary.id,
              display_name: primary.name,
              username: primary.id,
              followers_count: null,
              following_count: null,
              total_likes: null,
              videos_count: rows.length,
            },
          ],
          socialPosts: rows.map(r => ({
            account_id: primary.id,
            post_id: r.item_id,
            caption: r.caption,
            published_at: r.published_at,
            video_views: r.video_views,
            reach: r.reach,
            likes: r.likes,
            comments: r.comments,
            shares: r.shares,
            favorites: r.favorites,
            average_time_watched: r.average_time_watched,
            full_video_watched_rate: r.full_video_watched_rate,
          })),
          metrics: {
            trigger: input.trigger ?? 'manual',
            posts_synced: rows.length,
          },
        });

        const nextSyncState = buildSyncState(stored.summary.syncState, {
          lastSyncAt: nowIso,
          lastSyncStatus: 'ok',
          lastSyncTrigger: input.trigger ?? 'manual',
          lastSyncMessage: `Synced ${rows.length} organic TikTok post(s) for ${primary.name}${pgReceipt.persisted ? ' → persisted to PostgreSQL' : ''}.`,
          accountsSynced: 1,
          rowsSynced: rows.length,
          postgresPersisted: pgReceipt.persisted,
          postgresJobId: pgReceipt.jobId,
        });

        const updated = await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
          status: 'connected',
          lastVerifiedAt: nowIso,
          lastError: null,
          discoveredTools: readOnlyNames,
          discoveredAccounts: accounts,
          discoveredAccountCount: accounts.length,
          lastLiveReport: {
            fetchedAt: nowIso,
            advertiserId: primary.id,
            advertiserLabel: primary.name,
            preset: window.preset,
            from: startIso,
            to: todayIso,
            tool: 'account_user_post_list_get',
            rows,
          },
          syncState: nextSyncState,
        });

        return {
          tool: 'account_user_post_list_get',
          advertiserId: primary.id,
          preset: window.preset,
          from: startIso,
          to: todayIso,
          accounts,
          rows,
          totals: null,
          postgres: pgReceipt,
          connection: updated,
        };
      }

      // Meta Official MCP + Graph API v27.0 complete multi-account sync (advertiser/day + campaigns + campaign/day + adsets + ads + creatives -> PostgreSQL)
      if (stored.summary.platform === 'meta_ads' && availableMap.has('ads_get_ad_entities')) {
        const result = await fetchMetaCompleteReport(targets, window, invoke, availableMap, token);
        const summaryById = new Map(result.accountSummaries.map(a => [a.id, a]));
        const succeededAccountIds = new Set([...result.mcpSyncedAccountIds, ...result.graphSyncedAccountIds]);
        const mergedAccounts = accounts.map(acc => ({
          ...acc,
          ...(summaryById.get(acc.id) ?? {}),
        }));
        const advertiserLabel = requestedAdvertiser === 'all'
          ? `All enabled Meta accounts (${targets.length})`
          : (targets[0]?.name ?? requestedAdvertiser);

        const selectedSet = Array.isArray(stored.summary.selectedAccountIds) && stored.summary.selectedAccountIds.length > 0
          ? new Set(stored.summary.selectedAccountIds)
          : null;
        const blockedActiveMetaAccounts = mergedAccounts.filter(
          a => (!selectedSet || selectedSet.has(a.id))
            && (!a.status || a.status === 'ACTIVE')
            && !succeededAccountIds.has(a.id)
            && (a.mcpEnabled === false || a.queryable === false),
        );
        const metaCompleteCoverage = blockedActiveMetaAccounts.length === 0 && result.failedAccountIds.length === 0;

        let pgReceipt: PostgresPersistReceipt | undefined;
        let v5Receipt: Awaited<ReturnType<typeof persistV5SyncToEngine>> | undefined;
        if (!window.queryLifetime) {
          pgReceipt = await persistLiveSyncToEngine({
            organizationId: input.organizationId,
            connectionId: input.connectionId,
            provider: 'meta',
            resource: 'provider.ads',
            windowStart: window.from,
            windowEnd: window.to,
            idempotencyKey: `mcp:meta:${input.trigger ?? 'manual'}:${window.from}:${window.to}:${nowIso.slice(0, 16)}`,
            accounts: mergedAccounts
              .filter(a => succeededAccountIds.has(a.id) || (a.mcpEnabled !== false && a.queryable !== false))
              .map(a => ({
                asset_id: a.id,
                name: a.name,
                currency: a.currency ?? 'VND',
                source_timezone: a.timezone ?? 'Asia/Ho_Chi_Minh',
                status: a.status ?? 'ACTIVE',
              })),
            daily: result.dailyRowsForDb,
            campaigns: result.campaignsForDb,
            campaignDaily: result.campaignDailyForDb,
            entities: result.entitiesForDb,
            metrics: {
              trigger: input.trigger ?? 'manual',
              accounts_discovered: mergedAccounts.length,
              accounts_queried: result.totals.accountsQueried,
              accounts_with_data: result.totals.accountsWithData,
              mcp_synced_accounts: result.mcpSyncedAccountIds.length,
              graph_api_synced_accounts: result.graphSyncedAccountIds.length,
              blocked_accounts_count: blockedActiveMetaAccounts.length,
              blocked_account_ids: blockedActiveMetaAccounts.map(a => a.id),
              complete_coverage: metaCompleteCoverage,
              active_campaigns: result.rows.length,
              daily_rows: result.dailyRowsForDb.length,
              campaign_daily_rows: result.campaignDailyForDb.length,
              entity_rows: result.entitiesForDb.length,
            },
          });
          v5Receipt = await persistV5SyncToEngine({
            organizationId: input.organizationId,
            connectionId: input.connectionId,
            provider: 'meta',
            windowStart: window.from,
            windowEnd: window.to,
            idempotencyKey: `v5:meta:${input.trigger ?? 'manual'}:${window.from}:${window.to}:${nowIso.slice(0, 16)}`,
            entities: result.v5Entities,
            factDaily: result.v5FactDaily,
            breakdownDaily: result.v5BreakdownDaily,
            metrics: {
              trigger: input.trigger ?? 'manual',
              entities: result.v5Entities.length,
              facts: result.v5FactDaily.length,
              breakdowns: result.v5BreakdownDaily.length,
              mcp_synced_accounts: result.mcpSyncedAccountIds.length,
              graph_api_synced_accounts: result.graphSyncedAccountIds.length,
              blocked_accounts_count: blockedActiveMetaAccounts.length,
              complete_coverage: metaCompleteCoverage,
            },
          });
        }

        const transportBreakdown = result.graphSyncedAccountIds.length > 0
          ? ` (${result.mcpSyncedAccountIds.length} MCP + ${result.graphSyncedAccountIds.length} Graph API ${META_GRAPH_API_VERSION})`
          : '';
        const nextSyncState = buildSyncState(stored.summary.syncState, {
          lastSyncAt: nowIso,
          lastSyncStatus: metaCompleteCoverage ? 'ok' : 'partial',
          lastSyncTrigger: input.trigger ?? 'manual',
          lastSyncMessage: result.dailyRowsForDb.length > 0 || result.rows.length > 0
            ? `Synced ${result.rows.length} Meta campaign(s) (${result.dailyRowsForDb.length} daily rows) across ${result.totals.accountsWithData}/${result.totals.accountsQueried} account(s)${transportBreakdown}${blockedActiveMetaAccounts.length > 0 ? ` (${blockedActiveMetaAccounts.length} blocked)` : ''}${pgReceipt?.persisted ? ' → persisted to PostgreSQL' : ''}.`
            : `Synced ${result.totals.accountsQueried} Meta account(s)${transportBreakdown}: 0 spend in ${window.from} → ${window.to}. Try 90D or Lifetime.`,
          accountsSynced: result.totals.accountsQueried,
          rowsSynced: result.rows.length,
          postgresPersisted: pgReceipt?.persisted ?? stored.summary.syncState?.postgresPersisted ?? false,
          postgresJobId: pgReceipt?.jobId ?? stored.summary.syncState?.postgresJobId ?? null,
          dailyRowsPersisted: result.dailyRowsForDb.length,
          campaignRowsPersisted: result.campaignDailyForDb.length,
          completeCoverage: metaCompleteCoverage,
        });

        const updated = await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
          status: 'connected',
          lastVerifiedAt: nowIso,
          lastError: null,
          discoveredTools: readOnlyNames,
          discoveredAccounts: mergedAccounts,
          discoveredAccountCount: mergedAccounts.length,
          lastLiveReport: {
            fetchedAt: nowIso,
            advertiserId: requestedAdvertiser,
            advertiserLabel,
            preset: window.preset,
            from: window.from,
            to: window.to,
            tool: result.tool,
            totals: result.totals,
            accountSummaries: result.accountSummaries,
            rows: result.rows.slice(0, 200),
          },
          syncState: nextSyncState,
        });

        return {
          tool: result.tool,
          advertiserId: requestedAdvertiser,
          preset: window.preset,
          from: window.from,
          to: window.to,
          accounts: mergedAccounts,
          rows: result.rows.slice(0, 200),
          totals: result.totals,
          postgres: pgReceipt,
          v5Postgres: v5Receipt,
          connection: updated,
        };
      }

      // Generic MCP fallback
      const primaryTarget = targets[0]!;
      const tool = availableMap.has('report') ? 'report' : 'accounts_list';
      const args: Record<string, unknown> = { account_id: primaryTarget.id, from: window.from, to: window.to };

      const raw = await invoke(tool, args);
      const rows = normalizeTabularRows(raw, 200);
      const totals = computeTotals(rows, 1, rows.length > 0 ? 1 : 0, primaryTarget.currency ?? 'VND');

      const nextSyncState = buildSyncState(stored.summary.syncState, {
        lastSyncAt: nowIso,
        lastSyncStatus: 'ok',
        lastSyncTrigger: input.trigger ?? 'manual',
        lastSyncMessage: `Synced ${rows.length} row(s) via ${tool}.`,
        accountsSynced: 1,
        rowsSynced: rows.length,
      });

      const updated = await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
        status: 'connected',
        lastVerifiedAt: nowIso,
        lastError: null,
        discoveredTools: readOnlyNames,
        lastLiveReport: {
          fetchedAt: nowIso,
          advertiserId: primaryTarget.id,
          advertiserLabel: primaryTarget.name,
          preset: window.preset,
          from: window.from,
          to: window.to,
          tool,
          totals,
          rows,
        },
        syncState: nextSyncState,
      });

      return {
        tool,
        advertiserId: primaryTarget.id,
        preset: window.preset,
        from: window.from,
        to: window.to,
        accounts,
        rows,
        totals,
        raw,
        connection: updated,
      };
    }

    // Explicit allowlisted read-only tool call
    const requestedTool = input.toolName ?? '';
    if (!ALLOWED_LIVE_MCP_READ_TOOLS.has(requestedTool)) {
      throw new Error(`Tool '${requestedTool}' is not in the read-only allowlist.`);
    }
    const raw = await invoke(requestedTool, input.toolArgs ?? {});
    return {
      tool: requestedTool,
      rows: normalizeTabularRows(raw),
      raw,
      connection: stored.summary,
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function syncLiveMcpConnection(input: {
  organizationId: string;
  connectionId: string;
  trigger: 'on_connect' | 'scheduled_auto' | 'manual';
  preset?: LiveReportPreset;
  advertiserId?: string;
  from?: string;
  to?: string;
  onlyIfDue?: boolean;
}): Promise<SyncLiveResult> {
  const lockKey = `${input.organizationId}:${input.connectionId}`;
  const existingFlight = inFlightSyncs.get(lockKey);
  if (existingFlight) {
    return existingFlight;
  }

  const run = (async (): Promise<SyncLiveResult> => {
    const stored = await getStoredMcpConnection(input.organizationId, input.connectionId);
    if (!stored) {
      throw new Error('MCP connection not found.');
    }

    const syncState = stored.summary.syncState;
    if (input.onlyIfDue) {
      if (syncState && syncState.autoSyncOnConnect === false && input.trigger === 'scheduled_auto') {
        return {
          skipped: true,
          reason: 'Automatic sync is paused for this connection.',
          tool: 'none',
          advertiserId: 'all',
          preset: '30d',
          from: '',
          to: '',
          accounts: stored.summary.discoveredAccounts ?? [],
          rows: stored.summary.lastLiveReport?.rows ?? [],
          totals: stored.summary.lastLiveReport?.totals ?? null,
          connection: stored.summary,
        };
      }
      if (syncState?.intervalMinutes === 0) {
        return {
          skipped: true,
          reason: 'Manual sync mode selected.',
          tool: 'none',
          advertiserId: 'all',
          preset: '30d',
          from: '',
          to: '',
          accounts: stored.summary.discoveredAccounts ?? [],
          rows: stored.summary.lastLiveReport?.rows ?? [],
          totals: stored.summary.lastLiveReport?.totals ?? null,
          connection: stored.summary,
        };
      }
      const nextDueMs = syncState?.nextSyncDueAt ? Date.parse(syncState.nextSyncDueAt) : 0;
      const alreadyPersisted = Boolean(syncState?.postgresPersisted);
      const hasLiveData = Boolean(stored.summary.lastLiveReport && stored.summary.lastLiveReport.rows.length > 0);
      const inErrorBackoff = syncState?.lastSyncStatus === 'error' && Number.isFinite(nextDueMs) && Date.now() < nextDueMs;
      if ((hasLiveData && alreadyPersisted && Number.isFinite(nextDueMs) && Date.now() < nextDueMs) || inErrorBackoff) {
        return {
          skipped: true,
          reason: inErrorBackoff
            ? `In error backoff until ${syncState?.nextSyncDueAt}.`
            : `Data is fresh in PostgreSQL until ${syncState?.nextSyncDueAt}.`,
          tool: stored.summary.lastLiveReport?.tool ?? 'cached',
          advertiserId: stored.summary.lastLiveReport?.advertiserId ?? 'all',
          preset: stored.summary.lastLiveReport?.preset ?? '30d',
          from: stored.summary.lastLiveReport?.from ?? '',
          to: stored.summary.lastLiveReport?.to ?? '',
          accounts: stored.summary.discoveredAccounts ?? [],
          rows: stored.summary.lastLiveReport?.rows ?? [],
          totals: stored.summary.lastLiveReport?.totals ?? null,
          connection: stored.summary,
        };
      }
    }

    try {
      if (!stored.summary.discoveredAccounts?.length || input.trigger === 'on_connect') {
        await executeLiveMcpOperation({
          organizationId: input.organizationId,
          connectionId: input.connectionId,
          action: 'discover_accounts',
        });
      }

      const preset: LiveReportPreset = input.preset ?? (input.from && input.to ? 'custom' : '30d');
      let reportRes = await executeLiveMcpOperation({
        organizationId: input.organizationId,
        connectionId: input.connectionId,
        action: 'read_report',
        advertiserId: input.advertiserId ?? 'all',
        preset,
        from: input.from,
        to: input.to,
        trigger: input.trigger,
      });

      if (
        (input.trigger === 'on_connect' || !stored.summary.syncState?.postgresPersisted)
        && preset === '30d'
        && (reportRes.rows?.length ?? 0) === 0
      ) {
        if (stored.summary.platform === 'meta_ads') {
          reportRes = await executeLiveMcpOperation({
            organizationId: input.organizationId,
            connectionId: input.connectionId,
            action: 'read_report',
            advertiserId: 'all',
            preset: '90d',
            trigger: input.trigger,
          });
        } else if (stored.summary.platform === 'tiktok_ads') {
          reportRes = await executeLiveMcpOperation({
            organizationId: input.organizationId,
            connectionId: input.connectionId,
            action: 'read_report',
            advertiserId: 'all',
            preset: 'lifetime',
            trigger: input.trigger,
          });
        }
      }

      return {
        tool: reportRes.tool,
        advertiserId: ('advertiserId' in reportRes && reportRes.advertiserId) ? reportRes.advertiserId : 'all',
        preset: ('preset' in reportRes && reportRes.preset) ? reportRes.preset : preset,
        from: ('from' in reportRes && reportRes.from) ? reportRes.from : '',
        to: ('to' in reportRes && reportRes.to) ? reportRes.to : '',
        accounts: ('accounts' in reportRes && reportRes.accounts) ? reportRes.accounts : (stored.summary.discoveredAccounts ?? []),
        rows: reportRes.rows ?? [],
        totals: ('totals' in reportRes && reportRes.totals) ? reportRes.totals : null,
        postgres: 'postgres' in reportRes ? reportRes.postgres : undefined,
        connection: reportRes.connection,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 260) : 'Live MCP sync failed.';
      const nowMs = Date.now();
      await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
        lastError: msg,
        syncState: buildSyncState(stored.summary.syncState, {
          lastSyncAt: new Date(nowMs).toISOString(),
          nextSyncDueAt: new Date(nowMs + 15 * 60 * 1000).toISOString(),
          lastSyncStatus: 'error',
          lastSyncTrigger: input.trigger,
          lastSyncMessage: msg,
        }),
      }).catch(() => undefined);
      throw err;
    }
  })();

  inFlightSyncs.set(lockKey, run);
  try {
    return await run;
  } finally {
    inFlightSyncs.delete(lockKey);
  }
}
