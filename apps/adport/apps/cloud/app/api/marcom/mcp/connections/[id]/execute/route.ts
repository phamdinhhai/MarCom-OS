import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { executeLiveMcpOperation } from '@/lib/cloud/mcp-live-runner';
import { updateStoredMcpConnectionStatus } from '@/lib/cloud/mcp-connection-store';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const executeSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  action: z.enum(['discover_accounts', 'select_accounts', 'read_report', 'read_campaigns']),
  advertiserId: z.string().trim().max(128).optional(),
  selectedAccountIds: z.array(z.string().trim().min(1).max(128)).max(50).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

function allowedOrigins(request: Request): string[] {
  const origins = [new URL(request.url).origin];
  try {
    origins.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests.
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
    if (raw.length > 4096) return noStoreJson({ error: 'Request is too large.' }, 413);

    let input: z.infer<typeof executeSchema>;
    try {
      input = executeSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Invalid MCP operation parameters.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Operator or owner access is required.' }, 403);
    }

    if (input.action === 'select_accounts') {
      const updated = await updateStoredMcpConnectionStatus(principal.organizationId, id, {
        selectedAccountIds: input.selectedAccountIds ?? [],
      });
      if (!updated) return noStoreJson({ error: 'MCP connection not found.' }, 404);
      return noStoreJson({ ok: true, connection: updated }, 200);
    }

    const result = await executeLiveMcpOperation({
      organizationId: principal.organizationId,
      connectionId: id,
      action: input.action,
      advertiserId: input.advertiserId,
      from: input.from,
      to: input.to,
    });
    return noStoreJson({ ok: true, ...result }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    const message = error instanceof Error ? error.message.slice(0, 280) : 'Live MCP operation failed.';
    return noStoreJson({ error: message }, 502);
  }
}
