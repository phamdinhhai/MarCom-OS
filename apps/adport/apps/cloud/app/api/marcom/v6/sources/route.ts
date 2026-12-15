import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import {
  clearGoogleServiceAccount,
  fetchLiveGoogleSheetTemplate,
  getGoogleSheetsConfigSummary,
  isBusinessTemplateCode,
  saveGoogleServiceAccountJson,
  updateSheetSourceSyncStatus,
  upsertSheetSourceConfig,
  type BusinessTemplateCode,
} from '@/lib/cloud/google-sheets-vault';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { fetchV6Sources, syncV6BusinessSheets } from '@/lib/marcom-v6';

export async function GET(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Authorized access required.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    const vaultSummary = getGoogleSheetsConfigSummary();
    const dbData = config ? await fetchV6Sources(config).catch(() => null) : null;
    return noStoreJson({ vault: vaultSummary, db: dbData }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Failed to load V6 sources.' }, 502);
  }
}

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Owner or admin access required to configure Business Data Sources.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    const body = (await request.json()) as {
      action:
        | 'save_service_account'
        | 'clear_service_account'
        | 'save_sheet_url'
        | 'sync_google_sheet'
        | 'sync_local_xlsx';
      serviceAccountJson?: string;
      templateCode?: BusinessTemplateCode;
      name?: string;
      spreadsheetUrl?: string;
      syncIntervalMinutes?: number;
      minDateCutoff?: string | null;
    };

    if (body.action === 'save_service_account') {
      const vault = saveGoogleServiceAccountJson(String(body.serviceAccountJson ?? ''));
      return noStoreJson({ ok: true, vault }, 200);
    }
    if (body.action === 'clear_service_account') {
      const vault = clearGoogleServiceAccount();
      return noStoreJson({ ok: true, vault }, 200);
    }
    if (body.action === 'save_sheet_url') {
      if (!isBusinessTemplateCode(body.templateCode)) {
        return noStoreJson({ error: 'Chọn mẫu EDURA hợp lệ (Kaiwa/JLPT Marketing hoặc Sale).' }, 400);
      }
      const vault = upsertSheetSourceConfig({
        templateCode: body.templateCode,
        name: body.name,
        spreadsheetUrl: String(body.spreadsheetUrl ?? ''),
        syncIntervalMinutes: body.syncIntervalMinutes,
        minDateCutoff: body.minDateCutoff !== undefined ? body.minDateCutoff : null,
        organizationId: principal.organizationId,
      });
      return noStoreJson({ ok: true, vault }, 200);
    }
    if (!config) {
      return noStoreJson({ error: 'MarCom Data Engine bridge is not configured.' }, 503);
    }
    if (!isBusinessTemplateCode(body.templateCode)) {
      return noStoreJson({ error: 'Invalid templateCode.' }, 400);
    }

    if (body.action === 'sync_local_xlsx') {
      const localNames: Record<BusinessTemplateCode, string> = {
        EDURA_MARKETING_V1: 'EDURA Marketing Kaiwa (Local XLSX)',
        EDURA_SALE_V1: 'EDURA Sale Kaiwa (Local XLSX)',
        EDURA_JLPT_MARKETING_V1: 'EDURA Marketing JLPT (Local XLSX)',
        EDURA_JLPT_SALE_V1: 'EDURA Sale JLPT (Local XLSX)',
      };
      const res = await syncV6BusinessSheets(config, {
        mode: 'local_xlsx',
        templateCode: body.templateCode,
        name: localNames[body.templateCode],
        minDateCutoff: body.minDateCutoff !== undefined ? body.minDateCutoff : null,
      });
      return noStoreJson({ ok: true, result: res }, 200);
    }

    if (body.action === 'sync_google_sheet') {
      try {
        if (body.spreadsheetUrl?.trim()) {
          upsertSheetSourceConfig({
            templateCode: body.templateCode,
            name: body.name,
            spreadsheetUrl: body.spreadsheetUrl,
            syncIntervalMinutes: body.syncIntervalMinutes,
            minDateCutoff: body.minDateCutoff !== undefined ? body.minDateCutoff : null,
            organizationId: principal.organizationId,
          });
        }
        const live = await fetchLiveGoogleSheetTemplate(body.templateCode, body.spreadsheetUrl);
        const res = await syncV6BusinessSheets(config, {
          mode: 'google_sheets',
          templateCode: body.templateCode,
          name: body.name?.trim() || live.spreadsheetTitle,
          spreadsheetUrl: body.spreadsheetUrl || undefined,
          spreadsheetId: live.spreadsheetId,
          authMode: 'service_account',
          syncIntervalMinutes: body.syncIntervalMinutes ?? 5,
          sheetsData: live.sheetsData,
          minDateCutoff: body.minDateCutoff !== undefined ? body.minDateCutoff : null,
        });
        updateSheetSourceSyncStatus(
          body.templateCode,
          'ok',
          `Synced ${Object.keys(live.sheetsData).length} sheet(s) from "${live.spreadsheetTitle}" into PostgreSQL.`,
        );
        return noStoreJson({ ok: true, result: res, vault: getGoogleSheetsConfigSummary() }, 200);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Sheets sync failed.';
        updateSheetSourceSyncStatus(body.templateCode, 'error', msg);
        return noStoreJson({ error: msg }, 400);
      }
    }

    return noStoreJson({ error: 'Unsupported action.' }, 400);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Operation failed.' }, 400);
  }
}
