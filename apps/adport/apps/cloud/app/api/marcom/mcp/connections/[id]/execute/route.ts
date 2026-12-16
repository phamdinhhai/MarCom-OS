import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  DEFAULT_SYNC_INTERVAL_MINUTES,
  DEFAULT_SYNC_WINDOW_DAYS,
  executeLiveMcpOperation,
  purgeConnectionAdsInEngine,
  syncLiveMcpConnection,
} from '@/lib/cloud/mcp-live-runner';
import {
  getStoredMcpConnection,
  updateStoredMcpConnectionStatus,
} from '@/lib/cloud/mcp-connection-store';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const executeSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  action: z.enum([
    'discover_accounts',
    'select_accounts',
    'read_report',
    'read_campaigns',
    'sync_now',
    'auto_sync_if_due',
    'update_sync_config',
  ]),
  advertiserId: z.string().trim().max(128).optional(),
  selectedAccountIds: z.array(z.string().trim().min(1).max(128)).max(200).optional(),
  purgeUnselected: z.boolean().optional(),
  preset: z.enum(['7d', '30d', '90d', 'lifetime', 'custom']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  autoSyncOnConnect: z.boolean().optional(),
  intervalMinutes: z.number().int().min(0).max(1440).optional(),
  windowDays: z.number().int().min(1).max(365).optional(),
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
      const nextSelected = input.selectedAccountIds ?? [];
      const updated = await updateStoredMcpConnectionStatus(principal.organizationId, id, {
        selectedAccountIds: nextSelected,
      });
      if (!updated) return noStoreJson({ error: 'MCP connection not found.' }, 404);
      let purge: { purged: boolean; entitiesDeleted: number; factsDeleted: number; error?: string } | undefined;
      if (input.purgeUnselected !== false && (updated.platform === 'meta_ads' || updated.platform === 'tiktok_ads')) {
        const provider = updated.platform === 'meta_ads' ? 'meta' : 'tiktok';
        purge = await purgeConnectionAdsInEngine(principal.organizationId, {
          connectionId: id,
          provider,
          keepAccountIds: nextSelected.length > 0 ? nextSelected : null,
          purgeOtherConnections: true,
        }).catch(() => undefined);
      }
      return noStoreJson({ ok: true, connection: updated, purge }, 200);
    }

    if (input.action === 'update_sync_config') {
      const existing = await getStoredMcpConnection(principal.organizationId, id);
      if (!existing) return noStoreJson({ error: 'MCP connection not found.' }, 404);
      const prev = existing.summary.syncState;
      const intervalMinutes = input.intervalMinutes ?? prev?.intervalMinutes ?? DEFAULT_SYNC_INTERVAL_MINUTES;
      const lastSyncAt = prev?.lastSyncAt ?? null;
      const nextSyncDueAt = lastSyncAt && intervalMinutes > 0
        ? new Date(Date.parse(lastSyncAt) + intervalMinutes * 60 * 1000).toISOString()
        : null;

      const updated = await updateStoredMcpConnectionStatus(principal.organizationId, id, {
        syncState: {
          autoSyncOnConnect: input.autoSyncOnConnect ?? prev?.autoSyncOnConnect ?? true,
          intervalMinutes,
          windowDays: input.windowDays ?? prev?.windowDays ?? DEFAULT_SYNC_WINDOW_DAYS,
          lastSyncAt,
          nextSyncDueAt,
          lastSyncStatus: prev?.lastSyncStatus ?? 'never',
          lastSyncTrigger: prev?.lastSyncTrigger ?? null,
          lastSyncMessage: prev?.lastSyncMessage ?? null,
          accountsSynced: prev?.accountsSynced ?? 0,
          rowsSynced: prev?.rowsSynced ?? 0,
        },
      });
      return noStoreJson({ ok: true, connection: updated }, 200);
    }

    if (input.action === 'sync_now' || input.action === 'auto_sync_if_due') {
      const result = await syncLiveMcpConnection({
        organizationId: principal.organizationId,
        connectionId: id,
        trigger: input.action === 'auto_sync_if_due' ? 'scheduled_auto' : 'manual',
        onlyIfDue: input.action === 'auto_sync_if_due',
        advertiserId: input.advertiserId ?? 'all',
        preset: input.preset,
        from: input.from,
        to: input.to,
      });
      return noStoreJson({ ok: true, ...result }, 200);
    }

    const result = await executeLiveMcpOperation({
      organizationId: principal.organizationId,
      connectionId: id,
      action: input.action,
      advertiserId: input.advertiserId,
      preset: input.preset,
      from: input.from,
      to: input.to,
      trigger: 'manual',
    });
    return noStoreJson({ ok: true, ...result }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    const message = error instanceof Error ? error.message.slice(0, 280) : 'Live MCP operation failed.';
    const status = /Invalid date range|limits custom date ranges/i.test(message) ? 400 : 502;
    return noStoreJson({ error: message }, status);
  }
}
