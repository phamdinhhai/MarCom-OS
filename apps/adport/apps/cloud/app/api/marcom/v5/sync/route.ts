import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import {
  listStoredMcpConnections,
  updateStoredMcpConnectionStatus,
  type LiveReportPreset,
} from '@/lib/cloud/mcp-connection-store';
import { syncLiveMcpConnection } from '@/lib/cloud/mcp-live-runner';

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Owner or admin access required to run data sync.' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: 'sync' | 'update_schedule';
      platform?: 'all' | 'meta' | 'tiktok';
      connectionId?: string;
      advertiserId?: string;
      preset?: LiveReportPreset;
      from?: string;
      to?: string;
      intervalMinutes?: number;
    };

    const allConnections = await listStoredMcpConnections(principal.organizationId);
    const activeAdsConnections = allConnections.filter(
      (c) => (c.platform === 'meta_ads' || c.platform === 'tiktok_ads') && c.status !== 'error',
    );

    const targets = activeAdsConnections.filter((c) => {
      if (body.connectionId && c.id !== body.connectionId) return false;
      if (body.platform === 'meta' && c.platform !== 'meta_ads') return false;
      if (body.platform === 'tiktok' && c.platform !== 'tiktok_ads') return false;
      return true;
    });

    if (body.action === 'update_schedule') {
      const interval = typeof body.intervalMinutes === 'number' && [0, 15, 60, 360].includes(body.intervalMinutes)
        ? body.intervalMinutes
        : 60;
      const updated = [];
      for (const conn of targets) {
        const current = conn.syncState;
        const lastSyncMs = current?.lastSyncAt ? Date.parse(current.lastSyncAt) : Date.now();
        const nextDue = interval > 0 ? new Date(lastSyncMs + interval * 60 * 1000).toISOString() : null;
        const next = await updateStoredMcpConnectionStatus(principal.organizationId, conn.id, {
          syncState: {
            autoSyncOnConnect: interval > 0,
            intervalMinutes: interval,
            windowDays: current?.windowDays ?? 30,
            lastSyncAt: current?.lastSyncAt ?? null,
            nextSyncDueAt: nextDue,
            lastSyncStatus: current?.lastSyncStatus ?? 'never',
            lastSyncTrigger: current?.lastSyncTrigger ?? null,
            lastSyncMessage: current?.lastSyncMessage ?? null,
            accountsSynced: current?.accountsSynced ?? 0,
            rowsSynced: current?.rowsSynced ?? 0,
            postgresPersisted: current?.postgresPersisted ?? false,
            postgresJobId: current?.postgresJobId ?? null,
            dailyRowsPersisted: current?.dailyRowsPersisted ?? 0,
            campaignRowsPersisted: current?.campaignRowsPersisted ?? 0,
          },
        });
        if (next) updated.push({ id: next.id, platform: next.platform, intervalMinutes: interval, nextSyncDueAt: nextDue });
      }
      return noStoreJson({ ok: true, updated }, 200);
    }

    if (targets.length === 0) {
      return noStoreJson({ error: 'No connected Meta Ads or TikTok Ads accounts found to sync.' }, 404);
    }

    const results = [];
    for (const conn of targets) {
      try {
        const res = await syncLiveMcpConnection({
          organizationId: principal.organizationId,
          connectionId: conn.id,
          trigger: 'manual',
          preset: body.preset ?? (body.from && body.to ? 'custom' : '30d'),
          advertiserId: body.advertiserId ?? 'all',
          from: body.from,
          to: body.to,
        });
        results.push({
          connectionId: conn.id,
          platform: conn.platform,
          label: conn.label,
          ok: true,
          rowsSynced: res.rows.length,
          accountsSynced: res.accounts.length,
          from: res.from,
          to: res.to,
          postgres: res.postgres ?? null,
        });
      } catch (err) {
        results.push({
          connectionId: conn.id,
          platform: conn.platform,
          label: conn.label,
          ok: false,
          error: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    }

    return noStoreJson({ ok: results.some((r) => r.ok), results }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Data sync failed.' }, 502);
  }
}
