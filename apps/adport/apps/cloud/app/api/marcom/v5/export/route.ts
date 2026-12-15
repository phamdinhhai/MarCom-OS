import { NextResponse } from 'next/server';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Authorized access required for report export.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    if (!config) {
      return noStoreJson({ error: 'MarCom Data Engine export bridge is not configured.' }, 503);
    }
    const payload = (await request.json()) as Record<string, unknown>;
    const format = String(payload.format ?? 'csv').toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';

    const upstream = await fetch(`${config.origin}/reporting/v5/export`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...payload, format, tenant: config.tenantId }),
    });

    if (!upstream.ok) {
      const errBody = await upstream.json().catch(() => ({})) as { error?: string };
      return noStoreJson({ error: errBody.error ?? `Export failed (HTTP ${upstream.status}).` }, upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502);
    }

    const bytes = await upstream.arrayBuffer();
    const contentDisposition =
      upstream.headers.get('content-disposition') ??
      `attachment; filename="marcom-ads-report.${format}"`;
    const contentType =
      format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8';

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': contentDisposition,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: 'Failed to export report.' }, 502);
  }
}
