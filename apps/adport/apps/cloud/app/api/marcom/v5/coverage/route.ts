import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { fetchV5Coverage, resolveV5EngineConfig } from '@/lib/marcom-v5';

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
    const coverage = await fetchV5Coverage(config);
    return noStoreJson(coverage, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Failed to load V5 data coverage.' }, 502);
  }
}
