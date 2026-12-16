import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { findAuthOption } from '@/lib/cloud/connection-catalog';
import { createMcpHttpTransport, probeMcpServer } from '@/lib/cloud/mcp-client';
import {
  deleteStoredMcpConnection,
  findReusableMcpConnectionId,
  getStoredMcpConnection,
  listStoredMcpConnections,
  saveStoredMcpConnection,
} from '@/lib/cloud/mcp-connection-store';
import {
  DEFAULT_SYNC_INTERVAL_MINUTES,
  DEFAULT_SYNC_WINDOW_DAYS,
  generateMetaConversationId,
  purgeConnectionAdsInEngine,
  syncLiveMcpConnection,
} from '@/lib/cloud/mcp-live-runner';
import { OFFICIAL_MCP_PROFILE_SPECS } from '@/lib/cloud/mcp-operations';
import { recordAudit } from '@/lib/cloud/repository';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const createSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  connectorId: z.string().trim().min(1).max(64),
  authProfileId: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  endpointUrl: z.string().trim().url().max(2048),
  accessToken: z.string().trim().max(4096).optional(),
  verifyNow: z.boolean().optional(),
}).strict();

const deleteSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  connectionId: z.string().regex(UUID_PATTERN),
  confirmed: z.literal(true),
}).strict();

function allowedOrigins(request: Request): string[] {
  const origins = [new URL(request.url).origin];
  try {
    origins.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests where ADPORT_CLOUD_BASE_URL is unset.
  }
  return origins;
}

function validateEndpointUrl(rawUrl: string, canonicalEndpoints?: string[]): string {
  const url = new URL(rawUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new HttpError('MCP Server URL must use HTTPS (or loopback HTTP for local MCP servers).', 400);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new HttpError('MCP Server URL must not include embedded credentials, query strings, or fragments.', 400);
  }
  if (canonicalEndpoints && canonicalEndpoints.length > 0 && !loopback && !canonicalEndpoints.includes(url.toString().replace(/\/$/, ''))) {
    throw new HttpError(`Official MCP endpoint must match an approved canonical URL (${canonicalEndpoints.join(', ')}) or loopback test URL.`, 400);
  }
  return url.toString().replace(/\/$/, '');
}

function countAccountsFromToolResult(result: unknown): number | null {
  if (!result || typeof result !== 'object') return null;
  const record = result as { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> };
  const extract = (value: unknown): number | null => {
    if (Array.isArray(value)) return value.length;
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      for (const key of ['accounts', 'ad_accounts', 'advertisers', 'data', 'list', 'items']) {
        if (Array.isArray(obj[key])) return (obj[key] as unknown[]).length;
      }
    }
    return null;
  };
  const fromStructured = extract(record.structuredContent);
  if (fromStructured !== null) return fromStructured;
  const textPart = record.content?.find(item => item.type === 'text' && typeof item.text === 'string')?.text;
  if (textPart) {
    try {
      return extract(JSON.parse(textPart));
    } catch {
      return null;
    }
  }
  return null;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const organizationId = url.searchParams.get('organizationId') ?? '';
    if (!UUID_PATTERN.test(organizationId)) {
      return noStoreJson({ error: 'Valid organizationId is required.' }, 400);
    }
    const principal = await sessionPrincipal(organizationId);
    const connections = await listStoredMcpConnections(principal.organizationId);
    return noStoreJson({ connections }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin');
    if (!origin || !allowedOrigins(request).includes(origin)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }
    const raw = await request.text();
    if (raw.length > 8192) return noStoreJson({ error: 'Request is too large.' }, 413);

    let input: z.infer<typeof createSchema>;
    try {
      input = createSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Supply valid MCP connection fields (label, URL, and credentials).' }, 400);
    }

    const resolved = findAuthOption(input.connectorId, input.authProfileId);
    if (!resolved || resolved.authOption.handler !== 'mcp_token_connect') {
      return noStoreJson({ error: 'Selected connector and authentication profile do not support direct MCP token setup.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    if (!['owner', 'admin'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Owner or admin access is required to save MCP connections.' }, 403);
    }

    const cleanUrl = validateEndpointUrl(input.endpointUrl, resolved.method.canonicalEndpoints);
    const requiresToken = resolved.authOption.fields.some(f => f.name === 'access_token' && f.required);
    if (requiresToken && !input.accessToken) {
      return noStoreJson({ error: 'An access token or API key is required for this MCP authentication profile.' }, 400);
    }

    const profileSpec = resolved.method.mcpProfile ? OFFICIAL_MCP_PROFILE_SPECS[resolved.method.mcpProfile] : null;
    const allowedTools = profileSpec ? new Set<string>(profileSpec.allowedTools) : undefined;

    let status: 'connected' | 'error' | 'pending' = 'pending';
    let lastVerifiedAt: string | null = null;
    let lastError: string | null = null;
    let serverInfo: { name: string; version: string } | null = null;
    let discoveredTools: string[] = [];
    let discoveredAccountCount: number | null = null;

    if (input.verifyNow !== false) {
      try {
        const transport = createMcpHttpTransport(cleanUrl, input.accessToken || undefined);
        const probe = await probeMcpServer({
          transport,
          allowedTools,
          discoveryTool: resolved.method.discoveryTool ?? profileSpec?.discoveryTool ?? null,
          ...(resolved.method.platform === 'meta_ads'
            ? { discoveryArgs: { client_conversation_id: generateMetaConversationId(), scheduled_task_run: true, limit: 50 } }
            : {}),
        });
        status = 'connected';
        lastVerifiedAt = new Date().toISOString();
        serverInfo = probe.server;
        discoveredTools = probe.tools.filter(t => t.readOnly).map(t => t.name).slice(0, 40);
        discoveredAccountCount = countAccountsFromToolResult(probe.discoveryResult);
      } catch (err) {
        status = 'error';
        lastError = err instanceof Error ? err.message.slice(0, 280) : 'MCP handshake or tool discovery failed.';
      }
    }

    const reusableId = await findReusableMcpConnectionId(principal.organizationId, {
      connectorId: resolved.method.id,
      authProfileId: resolved.authOption.id,
      label: input.label,
    });

    let saved = await saveStoredMcpConnection(
      {
        ...(reusableId ? { id: reusableId } : {}),
        organizationId: principal.organizationId,
        platform: resolved.method.platform,
        connectorId: resolved.method.id,
        label: input.label,
        integrationType: resolved.method.integrationType,
        runtimeType: resolved.method.runtimeType,
        authProfileId: resolved.authOption.id,
        authProfileLabel: resolved.authOption.label,
        authProfileType: resolved.authOption.type,
        endpointUrl: cleanUrl,
        status,
        capabilities: resolved.method.capabilities,
        tokenLifespan: resolved.authOption.tokenLifespan,
        expiresAt: null,
        lastVerifiedAt,
        lastError,
        serverInfo,
        discoveredTools,
        discoveredAccountCount,
        syncState: {
          autoSyncOnConnect: true,
          intervalMinutes: DEFAULT_SYNC_INTERVAL_MINUTES,
          windowDays: DEFAULT_SYNC_WINDOW_DAYS,
          lastSyncAt: null,
          nextSyncDueAt: null,
          lastSyncStatus: 'never',
          lastSyncTrigger: null,
          lastSyncMessage: null,
          accountsSynced: 0,
          rowsSynced: 0,
        },
      },
      {
        ...(input.accessToken ? { accessToken: input.accessToken } : {}),
        scopes: resolved.authOption.requiredScopes,
      },
    );

    if (status === 'connected' && input.verifyNow !== false) {
      // If replacing a previous connection of this same Ads platform, purge any stale orphaned connection rows in DB
      if (!reusableId && (resolved.method.platform === 'meta_ads' || resolved.method.platform === 'tiktok_ads')) {
        const currentPlatformConns = (await listStoredMcpConnections(principal.organizationId)).filter(
          c => c.platform === resolved.method.platform,
        );
        if (currentPlatformConns.length <= 1) {
          const provider = resolved.method.platform === 'meta_ads' ? 'meta' : 'tiktok';
          await purgeConnectionAdsInEngine(principal.organizationId, {
            connectionId: saved.id,
            provider,
            purgeOtherConnections: true,
          }).catch(() => undefined);
        }
      }
      try {
        const synced = await syncLiveMcpConnection({
          organizationId: principal.organizationId,
          connectionId: saved.id,
          trigger: 'on_connect',
          preset: '30d',
          advertiserId: 'all',
        });
        if (synced.connection) {
          saved = synced.connection;
        }
      } catch {
        // Non-fatal: connection remains saved and verified; user can trigger manual sync anytime
      }
    }

    await recordAudit(principal, {
      event: 'connected',
      provider: resolved.method.providerKey,
      tool: 'mcp_connection_save',
      accountId: '*',
      summary: `Saved ${resolved.method.label} (${resolved.authOption.label}) — status: ${status}`,
    }).catch(() => undefined);

    return noStoreJson({ connection: saved }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}

export async function DELETE(request: Request) {
  try {
    const origin = request.headers.get('origin');
    if (!origin || !allowedOrigins(request).includes(origin)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }
    const raw = await request.text();
    if (raw.length > 2048) return noStoreJson({ error: 'Request is too large.' }, 413);

    let input: z.infer<typeof deleteSchema>;
    try {
      input = deleteSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Supply organizationId, connectionId, and confirmed: true.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    if (!['owner', 'admin'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Owner or admin access is required to disconnect an MCP server.' }, 403);
    }

    const existing = await getStoredMcpConnection(principal.organizationId, input.connectionId);
    const deleted = await deleteStoredMcpConnection(principal.organizationId, input.connectionId);
    if (!deleted) {
      return noStoreJson({ error: 'MCP connection not found.' }, 404);
    }
    let purgeResult: { purged: boolean; entitiesDeleted: number; factsDeleted: number } | undefined;
    if (existing?.summary.platform === 'meta_ads' || existing?.summary.platform === 'tiktok_ads') {
      const provider = existing.summary.platform === 'meta_ads' ? 'meta' : 'tiktok';
      purgeResult = await purgeConnectionAdsInEngine(principal.organizationId, {
        connectionId: input.connectionId,
        provider,
      }).catch(() => undefined);
    }
    await recordAudit(principal, {
      event: 'revoked',
      provider: 'mcp',
      tool: 'mcp_connection_delete',
      accountId: '*',
      summary: `Removed MCP connection ${input.connectionId}${purgeResult?.purged ? ` (purged ${purgeResult.entitiesDeleted} entities / ${purgeResult.factsDeleted} facts)` : ''}`,
    }).catch(() => undefined);

    return noStoreJson({ disconnected: true, purge: purgeResult }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}
