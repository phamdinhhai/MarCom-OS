import { timingSafeEqual } from 'node:crypto';
import { listAllStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { syncLiveMcpConnection } from '@/lib/cloud/mcp-live-runner';
import { noStoreJson } from '@/lib/http';

function bearerMatches(supplied: string | null, expected: string | undefined): boolean {
  if (!supplied || !expected) return false;
  const prefix = 'Bearer ';
  if (!supplied.startsWith(prefix)) return false;
  const suppliedToken = supplied.slice(prefix.length);
  const a = Buffer.from(suppliedToken, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Server-to-server headless background scheduler endpoint.
 * Invoked by scripts/start_product.py (or an approved internal cron/n8n runner)
 * with Authorization: Bearer <MARCOM_REPORTING_TOKEN>.
 * Runs completely independently of browser sessions or logged-in tabs.
 */
export async function POST(request: Request) {
  const expectedToken = process.env.MARCOM_REPORTING_TOKEN?.trim();
  if (!bearerMatches(request.headers.get('authorization'), expectedToken)) {
    return noStoreJson({ error: 'Unauthorized background scheduler token.' }, 403);
  }

  let force = false;
  let cycle = 0;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as { force?: boolean; cycle?: number };
      force = parsed.force === true;
      cycle = typeof parsed.cycle === 'number' ? parsed.cycle : 0;
    }
  } catch {
    // Allow empty POST body
  }

  const connections = await listAllStoredMcpConnections();
  const activeConnections = connections.filter(conn => conn.status === 'connected');

  let syncedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const results: Array<{
    connectionId: string;
    platform: string;
    label: string;
    outcome: 'synced' | 'skipped' | 'error';
    rows?: number;
    postgresPersisted?: boolean;
    jobId?: string | null;
    reason?: string;
  }> = [];

  for (const conn of activeConnections) {
    try {
      const res = await syncLiveMcpConnection({
        organizationId: conn.organizationId,
        connectionId: conn.id,
        trigger: 'scheduled_auto',
        onlyIfDue: !force,
        advertiserId: 'all',
        preset: '30d',
      });
      if (res.skipped) {
        skippedCount += 1;
        results.push({
          connectionId: conn.id,
          platform: conn.platform,
          label: conn.label,
          outcome: 'skipped',
          reason: res.reason,
        });
      } else {
        syncedCount += 1;
        results.push({
          connectionId: conn.id,
          platform: conn.platform,
          label: conn.label,
          outcome: 'synced',
          rows: res.rows.length,
          postgresPersisted: res.postgres?.persisted ?? false,
          jobId: res.postgres?.jobId ?? null,
        });
      }
    } catch (err) {
      failedCount += 1;
      results.push({
        connectionId: conn.id,
        platform: conn.platform,
        label: conn.label,
        outcome: 'error',
        reason: err instanceof Error ? err.message.slice(0, 200) : 'Background sync failed.',
      });
    }
  }

  return noStoreJson({
    ok: true,
    cycle,
    checkedAt: new Date().toISOString(),
    totalConnections: activeConnections.length,
    syncedCount,
    skippedCount,
    failedCount,
    results,
  }, 200);
}
