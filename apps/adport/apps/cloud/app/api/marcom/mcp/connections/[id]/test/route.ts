import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { findConnectionMethod } from '@/lib/cloud/connection-catalog';
import { createMcpHttpTransport, probeMcpServer } from '@/lib/cloud/mcp-client';
import {
  getStoredMcpConnection,
  updateStoredMcpConnectionStatus,
} from '@/lib/cloud/mcp-connection-store';
import { ensureFreshAccessToken, generateMetaConversationId } from '@/lib/cloud/mcp-live-runner';
import { OFFICIAL_MCP_PROFILE_SPECS } from '@/lib/cloud/mcp-operations';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const bodySchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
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

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return noStoreJson({ error: 'Valid MCP connection ID is required.' }, 400);
    }
    const origin = request.headers.get('origin');
    if (!origin || !allowedOrigins(request).includes(origin)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }
    const raw = await request.text();
    if (raw.length > 2048) return noStoreJson({ error: 'Request is too large.' }, 413);

    let input: z.infer<typeof bodySchema>;
    try {
      input = bodySchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Valid organizationId is required.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Operator or owner access is required.' }, 403);
    }

    const stored = await getStoredMcpConnection(principal.organizationId, id);
    if (!stored) {
      return noStoreJson({ error: 'MCP connection not found.' }, 404);
    }

    const method = findConnectionMethod(stored.summary.connectorId);
    const profileSpec = method?.mcpProfile ? OFFICIAL_MCP_PROFILE_SPECS[method.mcpProfile] : null;
    const allowedTools = profileSpec ? new Set<string>(profileSpec.allowedTools) : undefined;

    try {
      const freshToken = await ensureFreshAccessToken(principal.organizationId, id, stored.summary, stored.secret);
      const transport = createMcpHttpTransport(stored.summary.endpointUrl, freshToken);
      const probe = await probeMcpServer({
        transport,
        allowedTools,
        discoveryTool: method?.discoveryTool ?? profileSpec?.discoveryTool ?? null,
        ...(stored.summary.platform === 'meta_ads'
          ? { discoveryArgs: { client_conversation_id: generateMetaConversationId(), scheduled_task_run: true, limit: 50 } }
          : {}),
      });
      const readOnlyTools = probe.tools.filter(item => item.readOnly).map(item => item.name).slice(0, 40);
      const updated = await updateStoredMcpConnectionStatus(principal.organizationId, id, {
        status: 'connected',
        lastVerifiedAt: new Date().toISOString(),
        lastError: null,
        serverInfo: probe.server,
        discoveredTools: readOnlyTools,
      });
      return noStoreJson({
        verified: true,
        connection: updated,
        server: probe.server,
        tools: readOnlyTools,
        discoveryTool: probe.discoveryTool,
      }, 200);
    } catch (err) {
      const message = err instanceof Error ? err.message.slice(0, 280) : 'MCP handshake failed.';
      const updated = await updateStoredMcpConnectionStatus(principal.organizationId, id, {
        status: 'error',
        lastVerifiedAt: new Date().toISOString(),
        lastError: message,
      });
      return noStoreJson({
        verified: false,
        error: message,
        connection: updated,
      }, 502);
    }
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}
