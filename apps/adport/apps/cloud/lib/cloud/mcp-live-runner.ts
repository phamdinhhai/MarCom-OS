import 'server-only';
import { Client } from '@modelcontextprotocol/client';
import { createMcpHttpTransport } from './mcp-client';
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
  'pixel_list_get',
  'tiktok_ads_diagnosis_agent',
  // TikTok Social Official MCP
  'account_user_get',
  'account_user_insights_get',
  'account_user_post_list_get',
  // Meta Official MCP
  'ads_get_ad_accounts',
  'ads_get_ad_entities',
  'ads_get_opportunity_score',
  'ads_insights_advertiser_context',
  // Adport / generic read-only MCP
  'accounts_list',
  'report',
]);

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

export function extractProviderApiError(payload: unknown): ProviderApiError | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const obj = payload as Record<string, unknown>;

  // TikTok Business API returns { code: 40100, message: "App ... reaches the QPS limit ...", data: {} }
  if (typeof obj.code === 'number' && obj.code !== 0) {
    const msg = String(obj.message ?? obj.msg ?? `Upstream API returned error code ${obj.code}`).trim();
    const retryable = obj.code === 40100 || obj.code === 429 || /qps limit|rate limit|too many requests/i.test(msg);
    return { code: obj.code, message: msg.slice(0, 260), retryable };
  }

  // Meta Graph / generic API returns { error: { message, code } }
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

  if (preset === '7d' || preset === '30d' || preset === '90d') {
    const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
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
    conversions += toNumeric(row.conversion ?? row.conversions);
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

async function ensureFreshAccessToken(
  organizationId: string,
  connectionId: string,
  summary: StoredMcpConnectionSummary,
  secret: { accessToken?: string; refreshToken?: string; clientId?: string; clientSecret?: string; tokenEndpoint?: string },
): Promise<string | undefined> {
  const currentToken = secret.accessToken;
  if (!secret.refreshToken || !secret.tokenEndpoint || !secret.clientId) {
    return currentToken;
  }
  const expiresMs = summary.expiresAt ? Date.parse(summary.expiresAt) : Number.NaN;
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

export function normalizeDiscoveredAccounts(payload: unknown): StoredMcpAccount[] {
  const candidates: Array<Record<string, unknown>> = [];
  const collect = (node: unknown, depth = 0) => {
    if (depth > 4 || !node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const obj = item as Record<string, unknown>;
          if (obj.advertiser_id || obj.account_id || obj.id || obj.bc_id) {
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
    const rawId = row.advertiser_id ?? row.account_id ?? row.id ?? row.bc_id;
    if (rawId === undefined || rawId === null) continue;
    const id = String(rawId).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = String(row.advertiser_name ?? row.name ?? row.bc_name ?? `Account ${id}`);
    const currency = row.currency ? String(row.currency) : null;
    const status = row.status ? String(row.status) : null;
    normalized.push({ id, name, currency, status });
  }
  return normalized;
}

export function normalizeTabularRows(payload: unknown, limit = 100): Array<Record<string, unknown>> {
  const rawList: Array<Record<string, unknown>> = [];
  const scan = (node: unknown, depth = 0) => {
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
      for (const key of ['list', 'rows', 'campaigns', 'videos', 'data', 'items', 'result']) {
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
): Promise<{ tool: string; accounts: StoredMcpAccount[]; raw: unknown }> {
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
    const accounts: StoredMcpAccount[] = displayName || username
      ? [{
          id: username ?? displayName ?? 'tiktok-social-profile',
          name: displayName && username ? `${displayName} (@${username})` : (displayName ?? `@${username}`),
          status: 'ACTIVE',
        }]
      : [];
    return { tool: selectedTool, accounts, raw };
  }

  const raw = await invoke(selectedTool, {});
  let accounts = normalizeDiscoveredAccounts(raw);

  if (selectedTool === 'auth_advertiser_get' && accounts.length > 0 && availableMap.has('advertiser_info_get')) {
    try {
      const infoRaw = await invoke('advertiser_info_get', {
        advertiser_ids: accounts.slice(0, 20).map(a => a.id),
      });
      const enriched = normalizeDiscoveredAccounts(infoRaw);
      if (enriched.length > 0) {
        const byId = new Map(enriched.map(a => [a.id, a]));
        accounts = accounts.map(acc => ({
          ...acc,
          ...(byId.get(acc.id) ?? {}),
        }));
      }
    } catch {
      // Non-fatal: keep base auth_advertiser_get list
    }
  }

  return { tool: selectedTool, accounts, raw };
}

function selectActiveTargetAccounts(accounts: StoredMcpAccount[], advertiserId?: string): StoredMcpAccount[] {
  if (advertiserId && advertiserId !== 'all') {
    const exact = accounts.find(a => a.id === advertiserId);
    return exact ? [exact] : [{ id: advertiserId, name: `Account ${advertiserId}` }];
  }
  const enabled = accounts.filter(a => !a.status || a.status === 'STATUS_ENABLE' || a.status === 'ACTIVE');
  return enabled.length > 0 ? enabled : accounts;
}

async function fetchTikTokBatchedReport(
  targets: StoredMcpAccount[],
  window: { preset: LiveReportPreset; from: string; to: string; queryLifetime: boolean },
  invoke: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  mode: 'report' | 'campaigns',
): Promise<{
  tool: string;
  rows: Array<Record<string, unknown>>;
  accountSummaries: StoredMcpAccount[];
  totals: StoredMcpLiveTotals;
}> {
  const byId = new Map(targets.map(a => [a.id, a]));
  const dateParams = window.queryLifetime
    ? { query_lifetime: true }
    : { start_date: window.from, end_date: window.to };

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
    return {
      ...acc,
      currency: (typeof m?.currency === 'string' && m.currency) ? m.currency : acc.currency,
      spend: m ? toNumeric(m.spend) : 0,
      impressions: m ? toNumeric(m.impressions) : 0,
      clicks: m ? toNumeric(m.clicks) : 0,
      conversions: m ? toNumeric(m.conversion) : 0,
    };
  }).sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0));

  const activeAccounts = accountSummaries.filter(
    acc => (acc.spend ?? 0) > 0 || (acc.impressions ?? 0) > 0 || (acc.clicks ?? 0) > 0 || (acc.conversions ?? 0) > 0,
  );

  // Pass 2: Campaign-level breakdown for accounts that actually have data (skips 0-spend accounts!)
  const campaignRows: Array<Record<string, unknown>> = [];
  const accountsToQueryCampaigns = activeAccounts.length > 0
    ? activeAccounts.slice(0, 10)
    : (targets.length === 1 ? targets : []);

  for (let i = 0; i < accountsToQueryCampaigns.length; i += 1) {
    const acc = accountsToQueryCampaigns[i]!;
    if (i > 0) await sleep(220);
    const args: Record<string, unknown> = {
      advertiser_id: acc.id,
      report_type: 'BASIC',
      data_level: 'AUCTION_CAMPAIGN',
      dimensions: ['campaign_id'],
      metrics: mode === 'campaigns'
        ? ['campaign_name', 'spend', 'impressions', 'clicks', 'ctr', 'cpc', 'conversion', 'cost_per_conversion', 'currency']
        : ['campaign_name', 'spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm', 'conversion', 'cost_per_conversion', 'currency'],
      ...dateParams,
      page: 1,
      page_size: 100,
    };
    const raw = await invoke('report_integrated_get', args);
    const rows = normalizeTabularRows(raw, 100);
    for (const r of rows) {
      campaignRows.push({
        account_name: byId.get(acc.id)?.name ?? acc.name,
        advertiser_id: acc.id,
        campaign_name: r.campaign_name ?? `Campaign ${r.campaign_id ?? ''}`,
        campaign_id: r.campaign_id ?? '',
        spend: toNumeric(r.spend),
        impressions: toNumeric(r.impressions),
        clicks: toNumeric(r.clicks),
        ctr: toNumeric(r.ctr),
        cpc: toNumeric(r.cpc),
        cpm: toNumeric(r.cpm),
        conversion: toNumeric(r.conversion),
        cost_per_conversion: toNumeric(r.cost_per_conversion),
        currency: r.currency ?? acc.currency ?? 'VND',
      });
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
    rows: campaignRows.slice(0, 100),
    accountSummaries,
    totals,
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

    const invoke = async (tool: string, args: Record<string, unknown>) => {
      const found = availableMap.get(tool);
      if (!found) throw new Error(`MCP server does not expose tool '${tool}'.`);
      if (found.annotations?.readOnlyHint === false) throw new Error(`Tool '${tool}' is not read-only.`);
      return invokeReadOnlyToolWithRetry(
        (t, a) => client.callTool({ name: t, arguments: a }) as Promise<{
          isError?: boolean;
          structuredContent?: unknown;
          content?: Array<{ type?: string; text?: string }>;
        }>,
        tool,
        args,
      );
    };

    if (input.action === 'discover_accounts') {
      const discovered = await discoverAccountsWithClient(stored.summary, availableMap, invoke, readOnlyNames);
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
      if (accounts.length === 0) {
        const discovered = await discoverAccountsWithClient(stored.summary, availableMap, invoke, readOnlyNames);
        accounts = discovered.accounts;
      }
      if (accounts.length === 0) {
        throw new Error('No authorized ad accounts were returned for this connection.');
      }

      const requestedAdvertiser = input.advertiserId || 'all';
      const targets = selectActiveTargetAccounts(accounts, requestedAdvertiser);
      const window = resolveReportWindow({
        preset: input.preset ?? (input.from && input.to ? 'custom' : '30d'),
        from: input.from,
        to: input.to,
        platform: stored.summary.platform,
      });

      const nowIso = new Date().toISOString();

      if (stored.summary.platform === 'tiktok_ads' && availableMap.has('report_integrated_get')) {
        const result = await fetchTikTokBatchedReport(
          targets,
          window,
          invoke,
          input.action === 'read_campaigns' ? 'campaigns' : 'report',
        );

        // Merge account metrics back into discoveredAccounts so UI dropdown shows live spend
        const summaryById = new Map(result.accountSummaries.map(a => [a.id, a]));
        const mergedAccounts = accounts.map(acc => ({
          ...acc,
          ...(summaryById.get(acc.id) ?? {}),
        }));

        const advertiserLabel = requestedAdvertiser === 'all'
          ? `All enabled accounts (${targets.length})`
          : (targets[0]?.name ?? requestedAdvertiser);

        const nextSyncState = buildSyncState(stored.summary.syncState, {
          lastSyncAt: nowIso,
          lastSyncStatus: 'ok',
          lastSyncTrigger: input.trigger ?? 'manual',
          lastSyncMessage: result.rows.length > 0
            ? `Synced ${result.rows.length} campaign(s) across ${result.totals.accountsWithData}/${result.totals.accountsQueried} active account(s).`
            : `Synced ${result.totals.accountsQueried} account(s): 0 spend in ${window.from} → ${window.to}.`,
          accountsSynced: result.totals.accountsQueried,
          rowsSynced: result.rows.length,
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
            rows: result.rows,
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
          rows: result.rows,
          totals: result.totals,
          connection: updated,
        };
      }

      // TikTok Social Official MCP (organic profile & post metrics — no ad spend)
      if (stored.summary.platform === 'tiktok_social' && availableMap.has('account_user_post_list_get')) {
        let raw: unknown;
        try {
          raw = await invoke('account_user_post_list_get', {
            fields: ['item_id', 'caption', 'create_time', 'video_views', 'reach', 'likes', 'comments', 'shares', 'favorites'],
            max_count: 20,
          });
        } catch {
          raw = await invoke('account_user_post_list_get', { max_count: 20 });
        }
        const rows = normalizeTabularRows(raw, 50).map(item => ({
          item_id: item.item_id ?? '',
          caption: typeof item.caption === 'string' && item.caption.trim() ? item.caption.trim().slice(0, 120) : 'TikTok Video',
          video_views: item.video_views ?? null,
          reach: item.reach ?? null,
          likes: item.likes ?? null,
          comments: item.comments ?? null,
          shares: item.shares ?? null,
          favorites: item.favorites ?? null,
        }));
        const primary = targets[0] ?? accounts[0]!;
        const nextSyncState = buildSyncState(stored.summary.syncState, {
          lastSyncAt: nowIso,
          lastSyncStatus: 'ok',
          lastSyncTrigger: input.trigger ?? 'manual',
          lastSyncMessage: `Synced ${rows.length} organic TikTok post(s) for ${primary.name}.`,
          accountsSynced: 1,
          rowsSynced: rows.length,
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
            from: window.from,
            to: window.to,
            tool: 'account_user_post_list_get',
            rows,
          },
          syncState: nextSyncState,
        });
        return {
          tool: 'account_user_post_list_get',
          advertiserId: primary.id,
          preset: window.preset,
          from: window.from,
          to: window.to,
          accounts,
          rows,
          totals: null,
          raw,
          connection: updated,
        };
      }

      // Meta Official MCP / Generic fallback
      const primaryTarget = targets[0]!;
      const tool = stored.summary.platform === 'meta_ads' && availableMap.has('ads_get_ad_entities')
        ? 'ads_get_ad_entities'
        : (availableMap.has('report') ? 'report' : 'accounts_list');
      const datePreset = window.preset === '7d' ? 'last_7d' : window.preset === '90d' ? 'last_90d' : 'last_30d';
      const args: Record<string, unknown> = tool === 'ads_get_ad_entities'
        ? { ad_account_id: primaryTarget.id, level: 'campaign', date_preset: datePreset }
        : { account_id: primaryTarget.id, from: window.from, to: window.to };

      const raw = await invoke(tool, args);
      const rows = normalizeTabularRows(raw, 100);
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
      const hasLiveData = Boolean(stored.summary.lastLiveReport && stored.summary.lastLiveReport.rows.length > 0);
      if (hasLiveData && Number.isFinite(nextDueMs) && Date.now() < nextDueMs) {
        return {
          skipped: true,
          reason: `Data is fresh until ${syncState?.nextSyncDueAt}.`,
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
      // Step 1: Discover accounts if none discovered yet or on_connect / manual full sync
      if (!stored.summary.discoveredAccounts?.length || input.trigger === 'on_connect') {
        await executeLiveMcpOperation({
          organizationId: input.organizationId,
          connectionId: input.connectionId,
          action: 'discover_accounts',
        });
      }

      // Step 2: Pull live report across all enabled accounts (default 30d)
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

      // On initial connect, if 30d had 0 spend across all accounts, automatically check Lifetime so historical accounts appear
      if (
        input.trigger === 'on_connect'
        && preset === '30d'
        && stored.summary.platform === 'tiktok_ads'
        && (reportRes.rows?.length ?? 0) === 0
      ) {
        reportRes = await executeLiveMcpOperation({
          organizationId: input.organizationId,
          connectionId: input.connectionId,
          action: 'read_report',
          advertiserId: 'all',
          preset: 'lifetime',
          trigger: 'on_connect',
        });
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
        connection: reportRes.connection,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 260) : 'Live MCP sync failed.';
      await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
        lastError: msg,
        syncState: buildSyncState(stored.summary.syncState, {
          lastSyncAt: new Date().toISOString(),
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
