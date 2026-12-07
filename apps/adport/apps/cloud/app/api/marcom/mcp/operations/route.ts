import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  McpOperationalError,
  buildOfficialMcpPkceAuthorizationPlan,
  listApprovedMcpEndpointsForOrganization,
  listOfficialMcpProviderMethods,
  readApprovedMcpDailyReportForWorker,
  testAndDiscoverApprovedMcpEndpoint,
} from '@/lib/cloud/mcp-operations';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { marcomTenantIdForOrganization } from '@/lib/marcom-analytics';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENDPOINT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const ASSET_ID_PATTERN = /^(?!.*\.\.)[A-Za-z0-9_.:/-]{1,128}$/;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
const STATE_PATTERN = /^[A-Za-z0-9._~-]{16,256}$/;

const discoverRequestSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  endpointId: z.string().regex(ENDPOINT_ID_PATTERN),
  operation: z.literal('test_discover'),
}).strict();

const pkcePlanRequestSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  endpointId: z.string().regex(ENDPOINT_ID_PATTERN),
  operation: z.literal('pkce_authorization_plan'),
  codeVerifier: z.string().regex(PKCE_VERIFIER_PATTERN),
  state: z.string().regex(STATE_PATTERN),
}).strict();

const reportRequestSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  endpointId: z.string().regex(ENDPOINT_ID_PATTERN),
  operation: z.literal('daily_report'),
  tenantId: z.string().regex(UUID_PATTERN),
  connectionId: z.string().regex(UUID_PATTERN),
  provider: z.string().regex(PROVIDER_PATTERN),
  accountId: z.string().regex(ASSET_ID_PATTERN),
  currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().trim().min(1).max(100),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).strict();

const requestSchema = z.discriminatedUnion('operation', [
  discoverRequestSchema,
  pkcePlanRequestSchema,
  reportRequestSchema,
]);

function resolveExpectedOrigins(request: Request): string[] {
  const allowed = [new URL(request.url).origin];
  try {
    allowed.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests where only the request origin is configured.
  }
  return allowed;
}

function assertOperatorRole(role: string | undefined): void {
  if (!['owner', 'admin', 'member'].includes(role ?? '')) {
    throw new HttpError('Operator or admin access is required for approved MCP operations.', 403);
  }
}

export async function GET(request: Request) {
  try {
    const requestedOrganizationId = new URL(request.url).searchParams.get('organization_id') ?? undefined;
    if (requestedOrganizationId && !UUID_PATTERN.test(requestedOrganizationId)) {
      return noStoreJson({ error: 'Invalid organization_id parameter.' }, 400);
    }
    const principal = await sessionPrincipal(requestedOrganizationId);
    assertOperatorRole(principal.role);
    const endpoints = listApprovedMcpEndpointsForOrganization(principal.organizationId);
    const officialMethods = listOfficialMcpProviderMethods();
    return noStoreJson({ organizationId: principal.organizationId, endpoints, officialMethods }, 200);
  } catch (error) {
    if (error instanceof McpOperationalError) {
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
    if (raw.length > 4096) {
      return noStoreJson({ error: 'Request is too large.' }, 413);
    }
    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Supply a valid workspace, approved MCP endpoint and read-only operation.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    assertOperatorRole(principal.role);

    if (input.operation === 'test_discover') {
      const result = await testAndDiscoverApprovedMcpEndpoint({
        organizationId: principal.organizationId,
        endpointId: input.endpointId,
      });
      return noStoreJson(result, 200);
    }

    if (input.operation === 'pkce_authorization_plan') {
      const result = buildOfficialMcpPkceAuthorizationPlan({
        organizationId: principal.organizationId,
        endpointId: input.endpointId,
        codeVerifier: input.codeVerifier,
        state: input.state,
      });
      return noStoreJson(result, 200);
    }

    const mappedTenantId = marcomTenantIdForOrganization(
      principal.organizationId,
      process.env.MARCOM_REPORTING_TENANT_MAP,
    );
    if (!mappedTenantId || mappedTenantId !== input.tenantId) {
      return noStoreJson({ error: 'Requested tenant is outside this workspace mapping.', code: 'TENANT_SCOPE_DENIED' }, 403);
    }

    const result = await readApprovedMcpDailyReportForWorker({
      organizationId: principal.organizationId,
      endpointId: input.endpointId,
      tenantId: mappedTenantId,
      connectionId: input.connectionId,
      provider: input.provider,
      accountId: input.accountId,
      currency: input.currency,
      timezone: input.timezone,
      day: input.day,
    });
    return noStoreJson(result, 200);
  } catch (error) {
    if (error instanceof McpOperationalError) {
      return noStoreJson({ error: error.message, code: error.code }, error.status);
    }
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}
