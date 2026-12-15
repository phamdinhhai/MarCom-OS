import type { LiveReportPreset, StoredMcpAccount } from './mcp-connection-store';

/** Single authoritative Meta Marketing Graph API version used across OAuth and Insights. */
export const META_GRAPH_API_VERSION = 'v27.0';
export const META_GRAPH_API_ORIGIN = 'https://graph.facebook.com';

const META_RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80004]);

const META_ACCOUNT_STATUS_MAP: Record<number, string> = {
  1: 'ACTIVE',
  2: 'DISABLED',
  3: 'UNSETTLED',
  7: 'PENDING_RISK_REVIEW',
  8: 'PENDING_SETTLEMENT',
  9: 'IN_GRACE_PERIOD',
  100: 'PENDING_CLOSURE',
  101: 'CLOSED',
  201: 'ANY_ACTIVE',
  202: 'ANY_CLOSED',
};

export type FetchLike = typeof fetch;

interface MetaGraphErrorPayload {
  error?: {
    message?: string;
    code?: number;
    error_subcode?: number;
    type?: string;
  };
}

interface MetaGraphListResponse<T> extends MetaGraphErrorPayload {
  data?: T[];
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
  };
}

export interface MetaGraphActionEntry {
  action_type?: string;
  value?: string | number;
}

export interface MetaGraphInsightRow {
  account_id?: string;
  account_name?: string;
  account_currency?: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
  objective?: string;
  buying_type?: string;
  date_start?: string;
  date_stop?: string;
  attribution_setting?: string;
  spend?: string | number;
  impressions?: string | number;
  reach?: string | number;
  frequency?: string | number;
  clicks?: string | number;
  inline_link_clicks?: string | number;
  outbound_clicks?: MetaGraphActionEntry[] | string | number;
  actions?: MetaGraphActionEntry[];
  action_values?: MetaGraphActionEntry[];
  video_thruplay_watched_actions?: MetaGraphActionEntry[];
}

export interface MetaGraphAccountSyncResult {
  via: 'meta_graph_api';
  accountSummary: StoredMcpAccount;
  dailyRowsForDb: Array<Record<string, unknown>>;
  campaignsForDb: Array<Record<string, unknown>>;
  campaignDailyForDb: Array<Record<string, unknown>>;
  campaignRows: Array<Record<string, unknown>>;
  entitiesForDb: Array<Record<string, unknown>>;
  v5Entities: Array<Record<string, unknown>>;
  v5FactDaily: Array<Record<string, unknown>>;
}

function toNullableNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toNullableInt(value: unknown): number | null {
  const n = toNullableNumber(value);
  return n === null ? null : Math.round(n);
}

function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function splitDateChunks(fromIso: string, toIso: string, maxDays = 30): Array<{ from: string; to: string }> {
  const startMs = Date.parse(`${fromIso}T00:00:00Z`);
  const endMs = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return [{ from: fromIso, to: toIso }];
  }
  const dayMs = 86_400_000;
  const step = Math.max(1, maxDays);
  const chunks: Array<{ from: string; to: string }> = [];
  let cursor = startMs;
  while (cursor <= endMs) {
    const end = Math.min(endMs, cursor + (step - 1) * dayMs);
    chunks.push({
      from: new Date(cursor).toISOString().slice(0, 10),
      to: new Date(end).toISOString().slice(0, 10),
    });
    cursor = end + dayMs;
  }
  return chunks;
}

export function extractMetaGraphAction(
  entries: MetaGraphActionEntry[] | string | number | undefined,
  actionTypes: readonly string[],
): number | null {
  if (typeof entries === 'number' || typeof entries === 'string') {
    return toNullableNumber(entries);
  }
  if (!Array.isArray(entries) || entries.length === 0) return null;
  for (const target of actionTypes) {
    const found = entries.find(e => e?.action_type === target);
    if (found) {
      const val = toNullableNumber(found.value);
      if (val !== null) return val;
    }
  }
  return null;
}

export function normalizeMetaAccountId(raw: unknown): string {
  const s = String(raw ?? '').trim();
  return s.replace(/^act_/i, '');
}

async function metaGraphGetJson<T>(
  url: string,
  accessToken: string,
  options?: { fetchImpl?: FetchLike; timeoutMs?: number; maxRetries?: number },
): Promise<T> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 25_000;
  const maxRetries = options?.maxRetries ?? 2;

  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetchFn(url, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
        },
        cache: 'no-store',
        signal: controller.signal,
      });
      const body = (await resp.json().catch(() => ({}))) as MetaGraphErrorPayload & T;
      const errCode = body?.error?.code;
      const isRateLimit = resp.status === 429 || (typeof errCode === 'number' && META_RATE_LIMIT_CODES.has(errCode));
      if (isRateLimit && attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
        continue;
      }
      if (!resp.ok || body?.error) {
        const msg = body?.error?.message
          ? `Meta Graph API error (${errCode ?? resp.status}): ${body.error.message}`
          : `Meta Graph API returned HTTP ${resp.status}`;
        throw new Error(msg.slice(0, 320));
      }
      return body;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries && lastError.name === 'AbortError') {
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error('Meta Graph API request failed.');
}

/**
 * Official Meta long-lived User Access Token upgrade (60-day token via grant_type=fb_exchange_token).
 * Non-fatal: returns the original token if Meta rejects the exchange (e.g. token is already a System User token).
 */
export async function exchangeMetaLongLivedToken(input: {
  accessToken: string;
  clientId: string;
  clientSecret: string;
  graphVersion?: string;
  fetchImpl?: FetchLike;
}): Promise<{ accessToken: string; expiresAt: string | null; upgraded: boolean }> {
  const version = input.graphVersion ?? META_GRAPH_API_VERSION;
  const fetchFn = input.fetchImpl ?? fetch;
  if (!input.accessToken || !input.clientId || !input.clientSecret) {
    return { accessToken: input.accessToken, expiresAt: null, upgraded: false };
  }
  const url = new URL(`/${version}/oauth/access_token`, META_GRAPH_API_ORIGIN);
  url.search = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: input.clientId,
    client_secret: input.clientSecret,
    fb_exchange_token: input.accessToken,
  }).toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetchFn(url.toString(), {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    const body = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!resp.ok || !body.access_token) {
      return { accessToken: input.accessToken, expiresAt: null, upgraded: false };
    }
    const expiresInSec = typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 60 * 24 * 3600;
    return {
      accessToken: body.access_token,
      expiresAt: new Date(Date.now() + expiresInSec * 1000).toISOString(),
      upgraded: true,
    };
  } catch {
    return { accessToken: input.accessToken, expiresAt: null, upgraded: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Discovers ALL Meta ad accounts visible to the authorized token via Meta Marketing Graph API (`/me/adaccounts`),
 * including accounts that have not yet been rolled into Meta Official Ads MCP (`is_ads_mcp_enabled=false`).
 */
export async function discoverMetaGraphAdAccounts(
  accessToken: string,
  options?: { graphVersion?: string; fetchImpl?: FetchLike; maxPages?: number },
): Promise<StoredMcpAccount[]> {
  const version = options?.graphVersion ?? META_GRAPH_API_VERSION;
  const maxPages = options?.maxPages ?? 10;
  const seen = new Set<string>();
  const accounts: StoredMcpAccount[] = [];
  let afterCursor: string | undefined;

  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL(`/${version}/me/adaccounts`, META_GRAPH_API_ORIGIN);
    url.searchParams.set('fields', 'id,account_id,name,currency,timezone_name,account_status,business{name}');
    url.searchParams.set('limit', '100');
    if (afterCursor) url.searchParams.set('after', afterCursor);

    const payload = await metaGraphGetJson<MetaGraphListResponse<Record<string, unknown>>>(url.toString(), accessToken, {
      fetchImpl: options?.fetchImpl,
    });
    for (const row of payload.data ?? []) {
      const id = normalizeMetaAccountId(row.account_id ?? row.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const rawStatus = typeof row.account_status === 'number'
        ? (META_ACCOUNT_STATUS_MAP[row.account_status] ?? String(row.account_status))
        : (typeof row.account_status === 'string' ? row.account_status : 'ACTIVE');
      const businessObj = row.business && typeof row.business === 'object' ? (row.business as { name?: unknown }) : null;
      accounts.push({
        id,
        name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : `Ad Account ${id}`,
        currency: typeof row.currency === 'string' && row.currency.trim() ? row.currency.trim() : null,
        timezone: typeof row.timezone_name === 'string' && row.timezone_name.trim() ? row.timezone_name.trim() : null,
        status: rawStatus,
        ...(typeof businessObj?.name === 'string' && businessObj.name.trim() ? { businessName: businessObj.name.trim() } : {}),
        queryable: true,
      });
    }
    const nextAfter = payload.paging?.cursors?.after;
    if (!payload.paging?.next || !nextAfter || nextAfter === afterCursor) break;
    afterCursor = nextAfter;
  }

  return accounts;
}

const META_GRAPH_INSIGHT_FIELDS = [
  'account_id',
  'account_name',
  'account_currency',
  'campaign_id',
  'campaign_name',
  'adset_id',
  'adset_name',
  'ad_id',
  'ad_name',
  'objective',
  'buying_type',
  'date_start',
  'date_stop',
  'spend',
  'impressions',
  'reach',
  'frequency',
  'clicks',
  'inline_link_clicks',
  'outbound_clicks',
  'actions',
  'action_values',
  'video_thruplay_watched_actions',
].join(',');

const META_GRAPH_CORE_INSIGHT_FIELDS = [
  'account_id',
  'account_currency',
  'campaign_id',
  'campaign_name',
  'adset_id',
  'adset_name',
  'ad_id',
  'ad_name',
  'date_start',
  'date_stop',
  'spend',
  'impressions',
  'reach',
  'frequency',
  'clicks',
  'inline_link_clicks',
  'actions',
  'action_values',
].join(',');

async function fetchMetaGraphInsightsLevel(
  accountId: string,
  level: 'account' | 'campaign' | 'adset' | 'ad',
  window: { from: string; to: string; queryLifetime: boolean },
  accessToken: string,
  options?: { graphVersion?: string; fetchImpl?: FetchLike; maxPagesPerChunk?: number },
): Promise<MetaGraphInsightRow[]> {
  const version = options?.graphVersion ?? META_GRAPH_API_VERSION;
  const maxPages = options?.maxPagesPerChunk ?? 8;
  const actId = `act_${normalizeMetaAccountId(accountId)}`;
  const chunks = window.queryLifetime ? [{ from: window.from, to: window.to }] : splitDateChunks(window.from, window.to, 30);
  const rows: MetaGraphInsightRow[] = [];

  for (const chunk of chunks) {
    let afterCursor: string | undefined;
    let useCoreFields = false;
    for (let page = 0; page < maxPages; page += 1) {
      const buildUrl = (fields: string) => {
        const url = new URL(`/${version}/${encodeURIComponent(actId)}/insights`, META_GRAPH_API_ORIGIN);
        url.searchParams.set('level', level);
        url.searchParams.set('fields', fields);
        if (window.queryLifetime) {
          url.searchParams.set('date_preset', 'maximum');
        } else {
          url.searchParams.set('time_range', JSON.stringify({ since: chunk.from, until: chunk.to }));
          url.searchParams.set('time_increment', '1');
        }
        url.searchParams.set('limit', '500');
        if (afterCursor) url.searchParams.set('after', afterCursor);
        return url.toString();
      };

      let payload: MetaGraphListResponse<MetaGraphInsightRow>;
      try {
        payload = await metaGraphGetJson<MetaGraphListResponse<MetaGraphInsightRow>>(
          buildUrl(useCoreFields ? META_GRAPH_CORE_INSIGHT_FIELDS : META_GRAPH_INSIGHT_FIELDS),
          accessToken,
          { fetchImpl: options?.fetchImpl },
        );
      } catch (err) {
        if (!useCoreFields) {
          useCoreFields = true;
          payload = await metaGraphGetJson<MetaGraphListResponse<MetaGraphInsightRow>>(
            buildUrl(META_GRAPH_CORE_INSIGHT_FIELDS),
            accessToken,
            { fetchImpl: options?.fetchImpl },
          );
        } else {
          throw err;
        }
      }

      for (const item of payload.data ?? []) {
        if (item && typeof item === 'object') rows.push(item);
      }
      const nextAfter = payload.paging?.cursors?.after;
      if (!payload.paging?.next || !nextAfter || nextAfter === afterCursor) break;
      afterCursor = nextAfter;
    }
  }

  return rows;
}

export function buildMetaGraphV5FactRow(
  acc: StoredMcpAccount,
  currency: string,
  entityLevel: 'account' | 'campaign' | 'adset' | 'ad',
  entityId: string,
  sourceDate: string,
  r: MetaGraphInsightRow,
): Record<string, unknown> {
  const extra: Record<string, number> = {};
  const likes = toNullableInt(extractMetaGraphAction(r.actions, ['post_reaction']));
  if (likes !== null) extra.likes = likes;
  const comments = toNullableInt(extractMetaGraphAction(r.actions, ['comment']));
  if (comments !== null) extra.comments = comments;
  const saves = toNullableInt(extractMetaGraphAction(r.actions, ['onsite_conversion.post_save', 'post_save']));
  if (saves !== null) extra.saves = saves;
  const v3s = toNullableInt(extractMetaGraphAction(r.actions, ['video_view']));
  if (v3s !== null) extra.video_views_3s = v3s;
  const messaging = toNullableInt(
    extractMetaGraphAction(r.actions, [
      'onsite_conversion.messaging_conversation_started_7d',
      'onsite_conversion.messaging_first_reply',
      'onsite_conversion.total_messaging_connection',
    ]),
  );
  if (messaging !== null) extra.messaging_conversations = messaging;

  const purchases = extractMetaGraphAction(r.actions, ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase']);
  const purchaseValue = extractMetaGraphAction(r.action_values, ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase']);
  const leads = extractMetaGraphAction(r.actions, ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead']);
  const linkClicks = toNullableInt(r.inline_link_clicks)
    ?? toNullableInt(extractMetaGraphAction(r.actions, ['link_click']));
  const outboundClicks = toNullableInt(extractMetaGraphAction(r.outbound_clicks, ['outbound_click']));
  const lpv = toNullableInt(extractMetaGraphAction(r.actions, ['landing_page_view', 'omni_landing_page_view']));
  const engagements = toNullableInt(extractMetaGraphAction(r.actions, ['post_engagement']));
  const thruplay = toNullableInt(extractMetaGraphAction(r.video_thruplay_watched_actions, ['video_view']));
  const conversions = purchases ?? leads ?? messaging;

  return {
    account_id: acc.id,
    entity_level: entityLevel,
    entity_id: entityId,
    source_date: sourceDate,
    source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
    currency,
    attribution_window: typeof r.attribution_setting === 'string' && r.attribution_setting.trim()
      ? r.attribution_setting.trim()
      : 'meta_graph_default',
    spend: toNullableNumber(r.spend),
    impressions: toNullableInt(r.impressions),
    reach: toNullableInt(r.reach),
    frequency: toNullableNumber(r.frequency),
    clicks: toNullableInt(r.clicks),
    link_clicks: linkClicks,
    outbound_clicks: outboundClicks,
    landing_page_views: lpv,
    conversions,
    conversion_value: purchaseValue,
    leads,
    purchases,
    video_views: v3s,
    thruplay,
    engagements,
    extra_metrics: extra,
  };
}

/**
 * Fetches full Account → Campaign → Ad Set → Ad → Creative insights for one Meta Ad Account
 * directly via official Meta Marketing Graph API (`/{version}/act_{id}/insights`).
 * Used seamlessly for active Meta accounts that Meta Ads MCP has not rolled out to yet (`mcpEnabled=false`).
 */
export async function fetchMetaGraphAccountComplete(
  acc: StoredMcpAccount,
  window: { preset: LiveReportPreset; from: string; to: string; queryLifetime: boolean },
  accessToken: string,
  options?: { graphVersion?: string; fetchImpl?: FetchLike },
): Promise<MetaGraphAccountSyncResult> {
  const version = options?.graphVersion ?? META_GRAPH_API_VERSION;
  const actId = `act_${normalizeMetaAccountId(acc.id)}`;
  const dailyRowsForDb: Array<Record<string, unknown>> = [];
  const campaignsForDb: Array<Record<string, unknown>> = [];
  const campaignDailyForDb: Array<Record<string, unknown>> = [];
  const campaignRows: Array<Record<string, unknown>> = [];
  const entitiesForDb: Array<Record<string, unknown>> = [];
  const v5Entities: Array<Record<string, unknown>> = [];
  const v5FactDaily: Array<Record<string, unknown>> = [];

  let accSpend = 0;
  let accImpressions = 0;
  let accClicks = 0;
  let accConversions = 0;
  let accCurrency = acc.currency ?? 'VND';
  let hasActivity = false;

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
      mcp_enabled: acc.mcpEnabled ?? false,
      queryable: true,
      synced_via: 'meta_graph_api',
      graph_api_version: version,
    },
  });

  // Pass 1: Account-level daily insights
  const acctRows = await fetchMetaGraphInsightsLevel(acc.id, 'account', window, accessToken, options);
  for (const r of acctRows) {
    if (typeof r.account_currency === 'string' && r.account_currency.trim()) accCurrency = r.account_currency.trim();
    const spend = toNullableNumber(r.spend);
    const impressions = toNullableInt(r.impressions);
    const clicks = toNullableInt(r.clicks);
    const conv = extractMetaGraphAction(r.actions, ['omni_purchase', 'purchase', 'lead', 'onsite_conversion.messaging_conversation_started_7d']);
    const value = extractMetaGraphAction(r.action_values, ['omni_purchase', 'purchase']);
    accSpend += spend ?? 0;
    accImpressions += impressions ?? 0;
    accClicks += clicks ?? 0;
    accConversions += conv ?? 0;
    if ((spend ?? 0) > 0 || (impressions ?? 0) > 0) hasActivity = true;

    const sourceDate = normalizeIsoDate(r.date_start);
    if (sourceDate && !window.queryLifetime) {
      dailyRowsForDb.push({
        asset_id: acc.id,
        source_date: sourceDate,
        spend,
        impressions,
        clicks,
        platform_conversions: conv,
        platform_value: value,
      });
      v5FactDaily.push(buildMetaGraphV5FactRow(acc, accCurrency, 'account', acc.id, sourceDate, r));
    }
  }

  const accountSummary: StoredMcpAccount = {
    ...acc,
    currency: accCurrency,
    queryable: true,
    spend: accSpend,
    impressions: accImpressions,
    clicks: accClicks,
    conversions: accConversions,
  };

  if (!hasActivity && accSpend === 0 && accImpressions === 0) {
    return {
      via: 'meta_graph_api',
      accountSummary,
      dailyRowsForDb,
      campaignsForDb,
      campaignDailyForDb,
      campaignRows,
      entitiesForDb,
      v5Entities,
      v5FactDaily,
    };
  }

  // Pass 2: Campaign daily insights + aggregate rollup
  const campaignAgg = new Map<string, {
    name: string;
    objective: string | null;
    buyingType: string | null;
    spend: number;
    impressions: number;
    clicks: number;
    conversions: number;
  }>();
  try {
    const campRows = await fetchMetaGraphInsightsLevel(acc.id, 'campaign', window, accessToken, options);
    for (const r of campRows) {
      const cid = String(r.campaign_id ?? '').trim();
      if (!cid) continue;
      const cname = String(r.campaign_name ?? `Campaign ${cid}`);
      const spend = toNullableNumber(r.spend) ?? 0;
      const impressions = toNullableInt(r.impressions) ?? 0;
      const clicks = toNullableInt(r.clicks) ?? 0;
      const conv = extractMetaGraphAction(r.actions, ['omni_purchase', 'purchase', 'lead', 'onsite_conversion.messaging_conversation_started_7d']);
      const value = extractMetaGraphAction(r.action_values, ['omni_purchase', 'purchase']);

      const prev = campaignAgg.get(cid) ?? {
        name: cname,
        objective: r.objective ? String(r.objective) : null,
        buyingType: r.buying_type ? String(r.buying_type) : null,
        spend: 0,
        impressions: 0,
        clicks: 0,
        conversions: 0,
      };
      prev.spend += spend;
      prev.impressions += impressions;
      prev.clicks += clicks;
      prev.conversions += conv ?? 0;
      campaignAgg.set(cid, prev);

      const sourceDate = normalizeIsoDate(r.date_start);
      if (sourceDate && !window.queryLifetime) {
        campaignDailyForDb.push({
          asset_id: acc.id,
          campaign_id: cid,
          campaign_name: cname,
          source_date: sourceDate,
          attribution_window: 'meta_graph_default',
          spend,
          impressions,
          clicks,
          platform_conversions: conv,
          platform_value: value,
        });
        v5FactDaily.push(buildMetaGraphV5FactRow(acc, accCurrency, 'campaign', cid, sourceDate, r));
      }
    }

    for (const [cid, c] of campaignAgg.entries()) {
      const ctr = c.impressions > 0 ? (c.clicks / c.impressions) * 100 : null;
      const cpc = c.clicks > 0 ? c.spend / c.clicks : null;
      const cpm = c.impressions > 0 ? (c.spend / c.impressions) * 1000 : null;
      const cpa = c.conversions > 0 ? c.spend / c.conversions : null;
      campaignRows.push({
        account_name: acc.name,
        advertiser_id: acc.id,
        campaign_name: c.name,
        campaign_id: cid,
        spend: c.spend,
        impressions: c.impressions,
        clicks: c.clicks,
        ctr,
        cpc,
        cpm,
        conversion: c.conversions,
        cost_per_conversion: cpa,
        currency: accCurrency,
      });
      campaignsForDb.push({
        asset_id: acc.id,
        campaign_id: cid,
        campaign_name: c.name,
        status: 'ACTIVE',
        spend: c.spend,
      });
      v5Entities.push({
        account_id: acc.id,
        entity_level: 'campaign',
        entity_id: cid,
        name: c.name,
        status: 'ACTIVE',
        objective: c.objective,
        buying_type: c.buyingType,
        currency: accCurrency,
        source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
        metadata: { synced_via: 'meta_graph_api' },
      });
    }
  } catch {
    // Non-fatal: account daily rows still preserved
  }

  // Pass 3 & 4: Ad Set and Ad daily insights + rollups
  for (const [dbLevel, metaLevel] of [['adgroup', 'adset'], ['ad', 'ad']] as const) {
    try {
      const levelRows = await fetchMetaGraphInsightsLevel(acc.id, metaLevel, window, accessToken, options);
      const agg = new Map<string, {
        name: string;
        campaignId: string | null;
        campaignName: string | null;
        adsetId: string | null;
        adsetName: string | null;
        spend: number;
        impressions: number;
        clicks: number;
        conversions: number;
        value: number;
      }>();

      for (const r of levelRows) {
        const eid = String(metaLevel === 'adset' ? (r.adset_id ?? '') : (r.ad_id ?? '')).trim();
        if (!eid) continue;
        const ename = String(metaLevel === 'adset' ? (r.adset_name ?? `adset ${eid}`) : (r.ad_name ?? `ad ${eid}`)).slice(0, 500);
        const spend = toNullableNumber(r.spend) ?? 0;
        const impressions = toNullableInt(r.impressions) ?? 0;
        const clicks = toNullableInt(r.clicks) ?? 0;
        const conv = extractMetaGraphAction(r.actions, ['omni_purchase', 'purchase', 'lead', 'onsite_conversion.messaging_conversation_started_7d']) ?? 0;
        const value = extractMetaGraphAction(r.action_values, ['omni_purchase', 'purchase']) ?? 0;

        const prev = agg.get(eid) ?? {
          name: ename,
          campaignId: r.campaign_id ? String(r.campaign_id).trim() : null,
          campaignName: r.campaign_name ? String(r.campaign_name) : null,
          adsetId: r.adset_id ? String(r.adset_id).trim() : null,
          adsetName: r.adset_name ? String(r.adset_name) : null,
          spend: 0,
          impressions: 0,
          clicks: 0,
          conversions: 0,
          value: 0,
        };
        prev.spend += spend;
        prev.impressions += impressions;
        prev.clicks += clicks;
        prev.conversions += conv;
        prev.value += value;
        agg.set(eid, prev);

        const sourceDate = normalizeIsoDate(r.date_start);
        if (sourceDate && !window.queryLifetime) {
          v5FactDaily.push(buildMetaGraphV5FactRow(acc, accCurrency, metaLevel, eid, sourceDate, r));
        }
      }

      for (const [eid, e] of agg.entries()) {
        entitiesForDb.push({
          asset_id: acc.id,
          entity_level: dbLevel,
          entity_id: eid,
          entity_name: e.name,
          parent_campaign_id: e.campaignId,
          parent_campaign_name: e.campaignName,
          parent_adgroup_name: metaLevel === 'ad' ? e.adsetName : null,
          spend: e.spend,
          impressions: e.impressions,
          clicks: e.clicks,
          platform_conversions: e.conversions,
          platform_value: e.value,
        });
        v5Entities.push({
          account_id: acc.id,
          entity_level: metaLevel,
          entity_id: eid,
          name: e.name,
          status: 'ACTIVE',
          parent_campaign_id: e.campaignId,
          parent_campaign_name: e.campaignName,
          parent_adset_id: metaLevel === 'ad' ? e.adsetId : null,
          parent_adset_name: metaLevel === 'ad' ? e.adsetName : null,
          creative_id: metaLevel === 'ad' ? eid : null,
          currency: accCurrency,
          source_timezone: acc.timezone ?? 'Asia/Ho_Chi_Minh',
          metadata: { synced_via: 'meta_graph_api' },
        });
      }
    } catch {
      // Non-fatal
    }
  }

  // Pass 5: Creatives metadata (best-effort)
  try {
    const crUrl = new URL(`/${version}/${encodeURIComponent(actId)}/adcreatives`, META_GRAPH_API_ORIGIN);
    crUrl.searchParams.set('fields', 'id,name,title,body,object_type,call_to_action_type,thumbnail_url,image_url,link_url,video_id,status');
    crUrl.searchParams.set('limit', '50');
    const crPayload = await metaGraphGetJson<MetaGraphListResponse<Record<string, unknown>>>(crUrl.toString(), accessToken, {
      fetchImpl: options?.fetchImpl,
      maxRetries: 1,
    });
    for (const cr of crPayload.data ?? []) {
      const cid = String(cr.id ?? '').trim();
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
        metadata: { synced_via: 'meta_graph_api' },
      });
    }
  } catch {
    // Non-fatal: creatives metadata is supplementary
  }

  return {
    via: 'meta_graph_api',
    accountSummary,
    dailyRowsForDb,
    campaignsForDb,
    campaignDailyForDb,
    campaignRows,
    entitiesForDb,
    v5Entities,
    v5FactDaily,
  };
}
