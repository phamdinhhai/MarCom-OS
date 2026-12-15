import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { deleteV5Report, listV5SavedReports, resolveV5EngineConfig, saveV5Report } from '@/lib/marcom-v5';

export async function GET(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Authorized access required.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    if (!config) {
      return noStoreJson({ error: 'MarCom Data Engine bridge is not configured.' }, 503);
    }
    const url = new URL(request.url);
    const kindParam = url.searchParams.get('kind');
    const kind = kindParam === 'report' || kindParam === 'column_preset' ? kindParam : undefined;
    const items = await listV5SavedReports(config, kind);
    return noStoreJson({ items }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Failed to list saved reports.' }, 502);
  }
}

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Owner or admin access required to manage saved reports.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    if (!config) {
      return noStoreJson({ error: 'MarCom Data Engine bridge is not configured.' }, 503);
    }
    const body = (await request.json()) as {
      action?: string;
      id?: string | null;
      reportKind?: 'report' | 'column_preset';
      name?: string;
      description?: string;
      config?: Record<string, unknown>;
    };
    if (body.action === 'delete' && body.id) {
      const result = await deleteV5Report(config, body.id);
      return noStoreJson(result, 200);
    }
    const saved = await saveV5Report(config, {
      id: body.id ?? null,
      reportKind: body.reportKind === 'column_preset' ? 'column_preset' : 'report',
      name: String(body.name ?? '').trim(),
      description: body.description,
      config: body.config ?? {},
    });
    return noStoreJson(saved, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Failed to save report.' }, 502);
  }
}
