import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  getMarcomAnalyticsStatus,
  getMarcomConnectionHealth,
  marcomAnalyticsUrl,
  marcomTenantIdForOrganization,
  MARCOM_ENGINE_OPERATIONS,
  MARCOM_ENGINE_PROVIDERS,
  runMarcomEngineAction,
  type MarcomEngineOperation,
} from '@/lib/marcom-analytics';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { isExpiredConnection, isRevokedConnection } from '@/app/dashboard/connections/commerce-health';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const requestSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  provider: z.enum(MARCOM_ENGINE_PROVIDERS),
  connectionId: z.string().regex(UUID_PATTERN).optional(),
  assetId: z.string().trim().min(1).max(128),
  operation: z.enum(MARCOM_ENGINE_OPERATIONS),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  recordId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
  confirmed: z.boolean().optional(),
}).strict();

function resolveExpectedOrigin(request: Request): string[] {
  const allowed = [new URL(request.url).origin];
  try {
    allowed.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests where only request origin is configured.
  }
  return allowed;
}

function matchActiveAsset(
  health: Awaited<ReturnType<typeof getMarcomConnectionHealth>>,
  provider: string,
  assetId: string,
  connectionId?: string,
  nowMs = Date.now(),
) {
  const matches = (health?.connections ?? []).filter(item =>
    item.provider === provider
    && item.status === 'active'
    && !isRevokedConnection(item)
    && !isExpiredConnection(item, nowMs)
    && (!connectionId || item.id === connectionId)
    && item.assets.some(asset => asset.asset_id === assetId),
  );
  if (matches.length !== 1) return null;
  const match = matches[0]!;
  return {
    connectionId: match.id ?? connectionId ?? null,
    asset: match.assets.find(asset => asset.asset_id === assetId)!,
  };
}

export async function POST(request: Request) {
  try {
    const originHeader = request.headers.get('origin');
    if (!originHeader || !resolveExpectedOrigin(request).includes(originHeader)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }
    const raw = await request.text();
    if (raw.length > 4096) return noStoreJson({ error: 'Request is too large.' }, 413);

    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Supply a valid workspace, provider asset, and operation.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Operator or owner access is required for provider operations.' }, 403);
    }
    if (input.operation === 'disconnect') {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Owner or admin access is required to disconnect a connection.' }, 403);
      }
      if (input.confirmed !== true) {
        return noStoreJson({ error: 'Explicit Owner confirmation is required before disconnecting.' }, 400);
      }
    }
    if (input.operation === 'order' && !input.recordId) {
      return noStoreJson({ error: 'Supply an order or invoice ID.' }, 400);
    }
    if (input.operation === 'campaign' && !input.recordId) {
      return noStoreJson({ error: 'Supply a numeric campaign ID.' }, 400);
    }

    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
    const origin = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN, host);
    const mappedTenantId = marcomTenantIdForOrganization(principal.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);
    const reportingToken = process.env.MARCOM_REPORTING_TOKEN;
    if (!origin || !mappedTenantId || !reportingToken) {
      return noStoreJson({ error: 'MarCom Data Engine bridge is not configured for this workspace.' }, 503);
    }

    const status = await getMarcomAnalyticsStatus(origin);
    if (status.state !== 'ready') {
      return noStoreJson({ error: 'MarCom Data Engine service is unavailable.' }, 503);
    }

    const health = await getMarcomConnectionHealth(origin, reportingToken, mappedTenantId);
    if (!health) {
      return noStoreJson({ error: 'Connection health unavailable for this mapped workspace.' }, 403);
    }

    const target = matchActiveAsset(health, input.provider, input.assetId, input.connectionId);
    if (!target || !target.connectionId) {
      return noStoreJson({ error: 'No single active provider asset matched this workspace.' }, 403);
    }

    const outcome = await runMarcomEngineAction(origin, reportingToken, {
      tenantId: mappedTenantId,
      connectionId: target.connectionId,
      assetId: target.asset.asset_id,
      operation: input.operation as MarcomEngineOperation,
      day: input.day,
      recordId: input.recordId,
    });
    if (!outcome.ok) {
      return noStoreJson({ error: outcome.error }, outcome.status);
    }
    return noStoreJson(outcome.data, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}
