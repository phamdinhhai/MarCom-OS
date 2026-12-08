import { sessionPrincipal } from '@/lib/cloud/auth';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { manageV6Entity, queryV6Optimization, runV6AiAgent, runV6Backtest } from '@/lib/marcom-v6';

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Authorized access required.' }, 403);
    }
    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('host'));
    if (!config) return noStoreJson({ error: 'Data Engine not configured.' }, 503);
    const body = (await request.json()) as Record<string, unknown>;
    const mode = String(body.mode ?? 'alerts');

    if (mode === 'manage') {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Owner or admin access required.' }, 403);
      }
      return noStoreJson(await manageV6Entity(config, body), 200);
    }
    if (mode === 'backtest') {
      return noStoreJson(await runV6Backtest(config, body), 200);
    }
    if (mode === 'agent') {
      return noStoreJson(await runV6AiAgent(config, body), 200);
    }
    return noStoreJson(await queryV6Optimization(config, body), 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Optimization request failed.' }, 502);
  }
}
