import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { queryV5Ads, resolveV5EngineConfig, type V5QueryRequest } from '@/lib/marcom-v5';

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Authorized access required.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    if (!config) {
      return noStoreJson({ error: 'MarCom Data Engine bridge is not configured.' }, 503);
    }
    const body = (await request.json()) as V5QueryRequest;
    const data = await queryV5Ads(config, body);
    return noStoreJson(data, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'V5 query failed.' }, 502);
  }
}
