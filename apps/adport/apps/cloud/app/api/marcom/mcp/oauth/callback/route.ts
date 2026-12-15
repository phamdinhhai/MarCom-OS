import { NextResponse } from 'next/server';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { findAuthOption } from '@/lib/cloud/connection-catalog';
import { createMcpHttpTransport, probeMcpServer } from '@/lib/cloud/mcp-client';
import {
  consumeMcpOAuthState,
  findReusableMcpConnectionId,
  saveStoredMcpConnection,
} from '@/lib/cloud/mcp-connection-store';
import {
  DEFAULT_SYNC_INTERVAL_MINUTES,
  DEFAULT_SYNC_WINDOW_DAYS,
  generateMetaConversationId,
  syncLiveMcpConnection,
} from '@/lib/cloud/mcp-live-runner';
import { OFFICIAL_MCP_PROFILE_SPECS } from '@/lib/cloud/mcp-operations';
import { exchangeMetaLongLivedToken } from '@/lib/cloud/meta-graph-api';
import { env } from '@/lib/env';

function redirectConnections(request: Request, params: Record<string, string>) {
  const base = env().ADPORT_CLOUD_BASE_URL || new URL(request.url).origin;
  const target = new URL('/dashboard/connections', base);
  for (const [k, v] of Object.entries(params)) {
    target.searchParams.set(k, v);
  }
  return NextResponse.redirect(target);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const errorParam = url.searchParams.get('error');
  if (errorParam) {
    return redirectConnections(request, { error: `MCP authorization declined: ${errorParam}` });
  }
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state) {
    return redirectConnections(request, { error: 'Missing OAuth code or state for Official MCP callback.' });
  }

  try {
    const principal = await sessionPrincipal();
    if (!principal.userId) {
      return redirectConnections(request, { error: 'Sign in before completing MCP authorization.' });
    }
    const pending = await consumeMcpOAuthState(state, principal.userId);
    if (!pending) {
      return redirectConnections(request, { error: 'MCP authorization session expired or invalid. Please retry.' });
    }

    const resolved = findAuthOption(pending.connectorId, pending.authProfileId);
    if (!resolved) {
      return redirectConnections(request, { error: 'Unknown MCP connector configuration.' });
    }

    const tokenForm = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
      client_id: pending.clientId,
      code_verifier: pending.codeVerifier,
      resource: pending.endpointUrl,
    });
    if (pending.clientSecret) {
      tokenForm.set('client_secret', pending.clientSecret);
    }

    const tokenResponse = await fetch(pending.tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: tokenForm.toString(),
      cache: 'no-store',
    });
    const tokenBody = await tokenResponse.json().catch(() => ({})) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!tokenResponse.ok || !tokenBody.access_token) {
      return redirectConnections(request, {
        error: tokenBody.error_description ?? `MCP token exchange failed (HTTP ${tokenResponse.status}).`,
      });
    }

    let effectiveAccessToken = tokenBody.access_token;
    let expiresAt = typeof tokenBody.expires_in === 'number' && tokenBody.expires_in > 0
      ? new Date(Date.now() + tokenBody.expires_in * 1000).toISOString()
      : null;

    // Meta OAuth issues a ~1-2h short-lived user token; upgrade automatically to a 60-day long-lived token via fb_exchange_token.
    if (pending.connectorId === 'meta_official_mcp' && pending.clientId && pending.clientSecret) {
      const upgraded = await exchangeMetaLongLivedToken({
        accessToken: effectiveAccessToken,
        clientId: pending.clientId,
        clientSecret: pending.clientSecret,
      });
      if (upgraded.upgraded) {
        effectiveAccessToken = upgraded.accessToken;
        expiresAt = upgraded.expiresAt ?? expiresAt;
      }
    }

    const profileSpec = resolved.method.mcpProfile ? OFFICIAL_MCP_PROFILE_SPECS[resolved.method.mcpProfile] : null;
    let status: 'connected' | 'error' = 'connected';
    let lastError: string | null = null;
    let serverInfo: { name: string; version: string } | null = null;
    let discoveredTools: string[] = [];

    try {
      const transport = createMcpHttpTransport(pending.endpointUrl, effectiveAccessToken);
      const probe = await probeMcpServer({
        transport,
        allowedTools: profileSpec ? new Set<string>(profileSpec.allowedTools) : undefined,
        discoveryTool: resolved.method.discoveryTool ?? profileSpec?.discoveryTool ?? null,
        ...(resolved.method.platform === 'meta_ads'
          ? { discoveryArgs: { client_conversation_id: generateMetaConversationId(), scheduled_task_run: true, limit: 50 } }
          : {}),
      });
      serverInfo = probe.server;
      discoveredTools = probe.tools.filter(t => t.readOnly).map(t => t.name).slice(0, 40);
    } catch (err) {
      status = 'error';
      lastError = err instanceof Error ? err.message.slice(0, 280) : 'MCP server probe failed after OAuth token exchange.';
    }

    const reusableId = await findReusableMcpConnectionId(pending.organizationId, {
      connectorId: resolved.method.id,
      authProfileId: resolved.authOption.id,
      label: pending.label,
    });

    const saved = await saveStoredMcpConnection(
      {
        ...(reusableId ? { id: reusableId } : {}),
        organizationId: pending.organizationId,
        platform: resolved.method.platform,
        connectorId: resolved.method.id,
        label: pending.label,
        integrationType: resolved.method.integrationType,
        runtimeType: resolved.method.runtimeType,
        authProfileId: resolved.authOption.id,
        authProfileLabel: resolved.authOption.label,
        authProfileType: resolved.authOption.type,
        endpointUrl: pending.endpointUrl,
        status,
        capabilities: resolved.method.capabilities,
        tokenLifespan: resolved.authOption.tokenLifespan,
        expiresAt,
        lastVerifiedAt: new Date().toISOString(),
        lastError,
        serverInfo,
        discoveredTools,
        discoveredAccountCount: null,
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
        accessToken: effectiveAccessToken,
        ...(tokenBody.refresh_token ? { refreshToken: tokenBody.refresh_token } : {}),
        clientId: pending.clientId,
        ...(pending.clientSecret ? { clientSecret: pending.clientSecret } : {}),
        tokenEndpoint: pending.tokenEndpoint,
        scopes: pending.scopes,
      },
    );

    let syncedFlag = '0';
    if (status === 'connected') {
      try {
        await syncLiveMcpConnection({
          organizationId: pending.organizationId,
          connectionId: saved.id,
          trigger: 'on_connect',
          preset: '30d',
          advertiserId: 'all',
        });
        syncedFlag = '1';
      } catch {
        // Non-fatal: connection is saved & verified; dashboard will show sync error/retry
      }
    }

    return redirectConnections(request, { connected: resolved.method.providerKey, synced: syncedFlag });
  } catch (error) {
    return redirectConnections(request, {
      error: error instanceof Error ? error.message.slice(0, 200) : 'Official MCP OAuth callback failed.',
    });
  }
}
