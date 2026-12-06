import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  ZALO_CHANNEL_METHODS,
  ZaloCatalogError,
  assertNoForbiddenZaloAuthFields,
  listZaloCatalogForOrganization,
  testZaloFixtureConnection,
} from '@/lib/cloud/zalo-catalog';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROFILE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MAX_BODY_BYTES = 4096;

const postRequestSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  method: z.enum(ZALO_CHANNEL_METHODS),
  operation: z.enum(['readiness', 'test_connection']),
  profileId: z.string().regex(PROFILE_ID_PATTERN).optional(),
}).strict();

function resolveExpectedOrigins(request: Request): string[] {
  const allowed = [new URL(request.url).origin];
  try {
    allowed.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests where only the request origin is configured.
  }
  return allowed;
}

function assertReadRole(role: string | undefined): void {
  if (!['owner', 'admin', 'member'].includes(role ?? '')) {
    throw new HttpError('Operator, admin, or owner access is required for Zalo channel readiness.', 403);
  }
}

function assertTestRole(role: string | undefined): void {
  if (!['owner', 'admin'].includes(role ?? '')) {
    throw new HttpError('Owner or admin access is required to run Zalo connection checks.', 403);
  }
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const forbiddenQuery = Array.from(url.searchParams.keys()).reduce<Record<string, string>>((acc, key) => {
      acc[key] = '';
      return acc;
    }, {});
    assertNoForbiddenZaloAuthFields(forbiddenQuery);

    const requestedOrganizationId = url.searchParams.get('organization_id') ?? undefined;
    if (requestedOrganizationId && !UUID_PATTERN.test(requestedOrganizationId)) {
      return noStoreJson({ error: 'Invalid organization_id parameter.' }, 400);
    }

    const principal = await sessionPrincipal(requestedOrganizationId);
    assertReadRole(principal.role);

    const catalog = listZaloCatalogForOrganization(principal.organizationId);
    return noStoreJson(catalog, 200);
  } catch (error) {
    if (error instanceof ZaloCatalogError) {
      return noStoreJson({ error: error.message, code: error.code }, error.status);
    }
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}

export async function POST(request: Request) {
  try {
    const originHeader = request.headers.get('origin');
    if (!originHeader || !resolveExpectedOrigins(request).includes(originHeader)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return noStoreJson({ error: 'Request is too large.' }, 413);
    }

    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(raw);
    } catch {
      return noStoreJson({ error: 'Supply a valid JSON payload for Zalo channel operations.' }, 400);
    }

    // Explicitly reject personal cookie/QR/IMEI/session fields before schema checks.
    assertNoForbiddenZaloAuthFields(parsedRaw);

    let input: z.infer<typeof postRequestSchema>;
    try {
      input = postRequestSchema.parse(parsedRaw);
    } catch {
      return noStoreJson({
        error: 'Supply a valid workspace, Zalo channel method, and allowed read-only operation.',
      }, 400);
    }

    if (input.method === 'zalo_personal_unofficial') {
      return noStoreJson({
        error: 'Zalo personal unofficial authentication is hard-locked unsupported_policy.',
        code: 'UNSUPPORTED_POLICY',
      }, 403);
    }

    const principal = await sessionPrincipal(input.organizationId);
    assertReadRole(principal.role);

    if (input.operation === 'readiness') {
      const catalog = listZaloCatalogForOrganization(principal.organizationId);
      const entry = catalog.methods.find(item => item.method.id === input.method);
      return noStoreJson({
        organizationId: principal.organizationId,
        policy: catalog.policy,
        entry,
      }, 200);
    }

    assertTestRole(principal.role);

    const probe = await testZaloFixtureConnection({
      organizationId: principal.organizationId,
      method: input.method,
      profileId: input.profileId,
    });
    return noStoreJson(probe, 200);
  } catch (error) {
    if (error instanceof ZaloCatalogError) {
      return noStoreJson({ error: error.message, code: error.code }, error.status);
    }
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}
