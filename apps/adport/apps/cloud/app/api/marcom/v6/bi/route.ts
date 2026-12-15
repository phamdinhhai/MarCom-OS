import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { exportV6BiReport, queryV6Bi, queryV6Overview } from '@/lib/marcom-v6';

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Authorized access required.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    if (!config) return noStoreJson({ error: 'Data Engine not configured.' }, 503);
    const body = (await request.json()) as Record<string, unknown>;
    if (body.mode === 'export') {
      const exported = await exportV6BiReport(config, body);
      return new Response(exported.buffer, {
        status: 200,
        headers: {
          'Content-Type': exported.contentType,
          'Content-Disposition': exported.contentDisposition,
          'Cache-Control': 'no-store',
        },
      });
    }
    const data = body.mode === 'overview'
      ? await queryV6Overview(config, body)
      : await queryV6Bi(config, body);
    return noStoreJson(data, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'BI query failed.' }, 502);
  }
}
