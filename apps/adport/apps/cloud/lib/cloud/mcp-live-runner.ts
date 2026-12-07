import 'server-only';
import { Client } from '@modelcontextprotocol/client';
import { createMcpHttpTransport } from './mcp-client';
import {
  getStoredMcpConnection,
  updateStoredMcpConnectionStatus,
  updateStoredMcpSecret,
  type StoredMcpAccount,
  type StoredMcpConnectionSummary,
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

export function normalizeTabularRows(payload: unknown): Array<Record<string, unknown>> {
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
      for (const key of ['list', 'rows', 'campaigns', 'data', 'items', 'result']) {
        if (obj[key] !== undefined && rawList.length === 0) scan(obj[key], depth + 1);
      }
    }
  };
  scan(payload);

  return rawList.slice(0, 50).map(item => {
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

export async function executeLiveMcpOperation(input: {
  organizationId: string;
  connectionId: string;
  action: 'discover_accounts' | 'read_report' | 'read_campaigns' | 'call_read_tool';
  advertiserId?: string;
  from?: string;
  to?: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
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
      const res = await client.callTool({ name: tool, arguments: args });
      const parsed = extractStructuredPayload(res as { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> });
      if (res.isError) {
        const errText = typeof parsed === 'object' && parsed && 'text' in parsed ? String((parsed as { text: unknown }).text) : `Tool ${tool} returned an error.`;
        throw new Error(errText.slice(0, 280));
      }
      return parsed;
    };

    if (input.action === 'discover_accounts') {
      const discoveryCandidates = stored.summary.platform === 'tiktok_ads'
        ? ['auth_advertiser_get', 'bc_get']
        : stored.summary.platform === 'meta_ads'
          ? ['ads_get_ad_accounts']
          : stored.summary.platform === 'tiktok_social'
            ? ['account_user_get']
            : ['accounts_list'];

      const selectedTool = discoveryCandidates.find(name => availableMap.has(name));
      if (!selectedTool) {
        throw new Error(`No supported account discovery tool exposed by this MCP server (available: ${readOnlyNames.slice(0, 8).join(', ')}).`);
      }

      const raw = await invoke(selectedTool, {});
      let accounts = normalizeDiscoveredAccounts(raw);

      // Enrich TikTok advertiser info if advertiser_info_get is available and we have IDs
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

      const existingSelected = stored.summary.selectedAccountIds ?? [];
      const nextSelected = existingSelected.length > 0
        ? existingSelected.filter(id => accounts.some(a => a.id === id))
        : accounts.slice(0, 5).map(a => a.id);

      const updated = await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
        status: 'connected',
        lastVerifiedAt: new Date().toISOString(),
        lastError: null,
        discoveredTools: readOnlyNames,
        discoveredAccounts: accounts,
        discoveredAccountCount: accounts.length,
        selectedAccountIds: nextSelected,
      });

      return {
        tool: selectedTool,
        accounts,
        raw,
        connection: updated,
      };
    }

    if (input.action === 'read_report') {
      const advertiserId = input.advertiserId || stored.summary.selectedAccountIds?.[0] || stored.summary.discoveredAccounts?.[0]?.id;
      if (!advertiserId) {
        throw new Error('Discover and select an ad account first before reading live performance.');
      }
      const today = new Date();
      const weekAgo = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
      const from = input.from || weekAgo.toISOString().slice(0, 10);
      const to = input.to || today.toISOString().slice(0, 10);

      let tool = 'report_integrated_get';
      let args: Record<string, unknown> = {
        advertiser_id: advertiserId,
        report_type: 'BASIC',
        data_level: 'AUCTION_CAMPAIGN',
        dimensions: ['campaign_id', 'stat_time_day'],
        metrics: ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm', 'conversion', 'cost_per_conversion'],
        start_date: from,
        end_date: to,
        page: 1,
        page_size: 50,
      };
      if (stored.summary.platform === 'meta_ads' && availableMap.has('ads_get_ad_entities')) {
        tool = 'ads_get_ad_entities';
        args = { ad_account_id: advertiserId, level: 'campaign', date_preset: 'last_7d' };
      }

      const raw = await invoke(tool, args);
      const rows = normalizeTabularRows(raw);
      const updated = await updateStoredMcpConnectionStatus(input.organizationId, input.connectionId, {
        status: 'connected',
        lastVerifiedAt: new Date().toISOString(),
        lastError: null,
        lastLiveReport: {
          fetchedAt: new Date().toISOString(),
          advertiserId,
          from,
          to,
          tool,
          rows,
        },
      });
      return { tool, advertiserId, from, to, rows, raw, connection: updated };
    }

    if (input.action === 'read_campaigns') {
      const advertiserId = input.advertiserId || stored.summary.selectedAccountIds?.[0] || stored.summary.discoveredAccounts?.[0]?.id;
      if (!advertiserId) {
        throw new Error('Discover and select an ad account first before reading campaigns.');
      }
      const tool = stored.summary.platform === 'tiktok_ads'
        ? (availableMap.has('smart_plus_campaign_get') ? 'smart_plus_campaign_get' : 'advertiser_info_get')
        : stored.summary.platform === 'meta_ads'
          ? 'ads_get_ad_entities'
          : 'accounts_list';
      const args: Record<string, unknown> = tool === 'smart_plus_campaign_get'
        ? { advertiser_id: advertiserId, page: 1, page_size: 25 }
        : tool === 'advertiser_info_get'
          ? { advertiser_ids: [advertiserId] }
          : { ad_account_id: advertiserId, level: 'campaign' };

      const raw = await invoke(tool, args);
      const rows = normalizeTabularRows(raw);
      return { tool, advertiserId, rows, raw, connection: stored.summary };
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
