import { timingSafeEqual } from 'node:crypto';
import { getAiWorkspaceSettings } from '@/lib/cloud/ai-settings-store';
import {
  fetchLiveGoogleSheetTemplate,
  getGoogleSheetsConfigSummary,
  updateSheetSourceSyncStatus,
} from '@/lib/cloud/google-sheets-vault';
import { listAllStoredMcpConnections, type LiveReportPreset } from '@/lib/cloud/mcp-connection-store';
import { syncLiveMcpConnection } from '@/lib/cloud/mcp-live-runner';
import { noStoreJson } from '@/lib/http';
import { resolveV5BackgroundEngineConfig, resolveV5EngineConfig } from '@/lib/marcom-v5';
import { evaluateV6Rules, queryV7Briefing, syncV6BusinessSheets } from '@/lib/marcom-v6';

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
 * Runs completely independently of browser sessions or logged-in tabs:
 * 1) Meta & TikTok live MCP sync (due connections)
 * 2) EDURA Google Sheets near-realtime polling sync (due sources, non-destructive on error)
 * 3) Scheduled deterministic optimization rule evaluation
 */
export async function POST(request: Request) {
  const expectedToken = process.env.MARCOM_REPORTING_TOKEN?.trim();
  if (!bearerMatches(request.headers.get('authorization'), expectedToken)) {
    return noStoreJson({ error: 'Unauthorized background scheduler token.' }, 403);
  }

  let force = false;
  let cycle = 0;
  let requestedFrom: string | undefined;
  let requestedTo: string | undefined;
  let requestedPreset: LiveReportPreset = '30d';
  let platformFilter: string[] | null = null;
  let skipSheets = false;
  let skipRules = false;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as {
        force?: boolean;
        cycle?: number;
        from?: string;
        to?: string;
        preset?: LiveReportPreset;
        platforms?: string[];
        skipSheets?: boolean;
        skipRules?: boolean;
      };
      force = parsed.force === true;
      cycle = typeof parsed.cycle === 'number' ? parsed.cycle : 0;
      if (typeof parsed.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.from)) requestedFrom = parsed.from;
      if (typeof parsed.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.to)) requestedTo = parsed.to;
      if (parsed.preset) requestedPreset = parsed.preset;
      else if (requestedFrom && requestedTo) requestedPreset = 'custom';
      if (Array.isArray(parsed.platforms) && parsed.platforms.length > 0) {
        platformFilter = parsed.platforms.map((p) => String(p));
      }
      skipSheets = parsed.skipSheets === true;
      skipRules = parsed.skipRules === true;
    }
  } catch {
    // Allow empty POST body
  }

  const connections = await listAllStoredMcpConnections();
  const activeConnections = connections.filter(
    (conn) => conn.status === 'connected' && (!platformFilter || platformFilter.includes(conn.platform)),
  );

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
        trigger: requestedFrom && requestedTo ? 'manual' : 'scheduled_auto',
        onlyIfDue: !force,
        advertiserId: 'all',
        preset: requestedPreset,
        ...(requestedFrom ? { from: requestedFrom } : {}),
        ...(requestedTo ? { to: requestedTo } : {}),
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

  // 2. Background Google Sheets polling sync (runs even when browser is closed)
  let sheetsVault: ReturnType<typeof getGoogleSheetsConfigSummary> | null = null;
  try {
    sheetsVault = getGoogleSheetsConfigSummary();
  } catch {
    // Vault key mismatch or absent in isolated test runs — skip Sheets polling non-fatally
  }
  const sheetResults: Array<{
    templateCode: string;
    outcome: 'synced' | 'skipped' | 'error';
    reason?: string;
  }> = [];
  let sheetsSynced = 0;
  let sheetsSkipped = 0;
  let sheetsFailed = 0;

  const bgConfig = resolveV5BackgroundEngineConfig();
  for (const src of skipSheets ? [] : (sheetsVault?.sources ?? [])) {
    if (!src.enabled || !sheetsVault?.hasServiceAccount) {
      sheetsSkipped += 1;
      sheetResults.push({
        templateCode: src.templateCode,
        outcome: 'skipped',
        reason: !sheetsVault?.hasServiceAccount ? 'service_account_missing' : 'disabled',
      });
      continue;
    }
    const intervalMs = Math.max(1, src.syncIntervalMinutes || 5) * 60_000;
    const lastMs = src.lastSyncedAt ? Date.parse(src.lastSyncedAt) : 0;
    const isDue = force || !lastMs || Number.isNaN(lastMs) || Date.now() - lastMs >= intervalMs;
    if (!isDue) {
      sheetsSkipped += 1;
      sheetResults.push({
        templateCode: src.templateCode,
        outcome: 'skipped',
        reason: `not_due_yet (${src.syncIntervalMinutes}m interval)`,
      });
      continue;
    }
    const sheetEngineCfg = src.organizationId
      ? resolveV5EngineConfig(src.organizationId, request.headers.get('host')) ?? bgConfig
      : bgConfig;
    if (!sheetEngineCfg) {
      sheetsSkipped += 1;
      sheetResults.push({ templateCode: src.templateCode, outcome: 'skipped', reason: 'engine_unconfigured' });
      continue;
    }
    try {
      const live = await fetchLiveGoogleSheetTemplate(src.templateCode, src.spreadsheetUrl);
      await syncV6BusinessSheets(sheetEngineCfg, {
        mode: 'google_sheets',
        templateCode: src.templateCode,
        name: src.name || live.spreadsheetTitle,
        spreadsheetUrl: src.spreadsheetUrl,
        spreadsheetId: live.spreadsheetId,
        authMode: 'service_account',
        syncIntervalMinutes: src.syncIntervalMinutes,
        sheetsData: live.sheetsData,
        minDateCutoff: src.minDateCutoff !== undefined ? src.minDateCutoff : null,
      });
      updateSheetSourceSyncStatus(
        src.templateCode,
        'ok',
        `Background synced ${Object.keys(live.sheetsData).length} sheet(s) from "${live.spreadsheetTitle}".`,
      );
      sheetsSynced += 1;
      sheetResults.push({ templateCode: src.templateCode, outcome: 'synced' });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 200) : 'Background Google Sheets sync failed.';
      // Never wipe valid PostgreSQL historical data on temporary Sheets API error
      updateSheetSourceSyncStatus(src.templateCode, 'error', msg);
      sheetsFailed += 1;
      sheetResults.push({ templateCode: src.templateCode, outcome: 'error', reason: msg });
    }
  }

  // 3. Scheduled deterministic optimization rule evaluation (zero LLM dependency)
  const tenantConfigs = new Map<string, ReturnType<typeof resolveV5BackgroundEngineConfig>>();
  for (const conn of activeConnections) {
    const cfg = resolveV5EngineConfig(conn.organizationId, request.headers.get('host'));
    if (cfg) tenantConfigs.set(cfg.tenantId, cfg);
  }
  if (tenantConfigs.size === 0 && bgConfig) {
    tenantConfigs.set(bgConfig.tenantId, bgConfig);
  }

  let rulesEvaluated = 0;
  let recommendationsCreated = 0;
  const ruleDetails: Array<Record<string, unknown>> = [];

  for (const [tenantId, cfg] of tenantConfigs.entries()) {
    if (!cfg) continue;
    try {
      const evalRes = await evaluateV6Rules(cfg, {});
      rulesEvaluated += Number(evalRes.rulesEvaluated ?? 0);
      recommendationsCreated += Number(evalRes.recommendationsCreated ?? 0);
      ruleDetails.push({
        tenantId,
        rulesEvaluated: evalRes.rulesEvaluated ?? 0,
        recommendationsCreated: evalRes.recommendationsCreated ?? 0,
        sheetsStale: evalRes.sheetsStale ?? false,
      });
    } catch (err) {
      ruleDetails.push({
        tenantId,
        error: err instanceof Error ? err.message.slice(0, 200) : 'Rule evaluation failed.',
      });
    }
  }

  // 4. Optional proactive daily deterministic briefing (at most once per UTC day; ZERO LLM calls on scheduler tick!)
  const aiSettings = getAiWorkspaceSettings();
  let briefingsGenerated = 0;
  if (aiSettings.dailyBriefingEnabled) {
    const todayUtc = new Date().toISOString().slice(0, 10);
    for (const [, cfg] of tenantConfigs.entries()) {
      if (!cfg) continue;
      try {
        const existing = (await queryV7Briefing(cfg, { action: 'list' })) as { briefings?: Array<{ briefing_date?: string; briefing_kind?: string }> };
        const hasToday = (existing.briefings ?? []).some((b) => b.briefing_date === todayUtc && b.briefing_kind === 'daily');
        if (!hasToday) {
          await queryV7Briefing(cfg, { action: 'generate', kind: 'daily' });
          briefingsGenerated += 1;
        }
      } catch {
        // Non-fatal: never interrupt sync ticks
      }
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
    sheets: {
      total: sheetsVault?.sources.length ?? 0,
      synced: sheetsSynced,
      skipped: sheetsSkipped,
      failed: sheetsFailed,
      results: sheetResults,
    },
    rules: {
      evaluatedTenants: tenantConfigs.size,
      rulesEvaluated,
      recommendationsCreated,
      details: ruleDetails,
    },
    briefingsGenerated,
  }, 200);
}
