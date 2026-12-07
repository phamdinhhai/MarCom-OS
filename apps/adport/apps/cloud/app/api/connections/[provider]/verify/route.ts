import { z } from 'zod';
import { requireScope, sessionPrincipal } from '@/lib/cloud/auth';
import { isVerifiableOAuthProvider, verifyOAuthProviderConnection } from '@/lib/cloud/oauth-connection-verify';
import { providerAllowedForOrganization } from '@/lib/cloud/provider-rollout';
import { enforceRateLimit } from '@/lib/cloud/repository';
import { env } from '@/lib/env';
import { apiError, HttpError, noStoreJson } from '@/lib/http';

const ALLOWED_ROLES = new Set(['owner', 'admin', 'member']);
const MAX_BODY_BYTES = 2048;

const requestSchema = z.object({
  organization_id: z.string().uuid(),
}).strict();

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  return origin === new URL(request.url).origin || origin === new URL(env().ADPORT_CLOUD_BASE_URL).origin;
}

/**
 * Re-verify and re-discover accounts for an existing Meta or TikTok OAuth
 * connection using the encrypted server-side credential.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
) {
  try {
    const { provider } = await params;
    if (!isVerifiableOAuthProvider(provider)) {
      return noStoreJson({ error: 'Verification is only supported for Meta Ads and TikTok Ads OAuth connections.' }, 404);
    }

    if (!isSameOrigin(request)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return noStoreJson({ error: 'Verification request is too large.' }, 413);
    }

    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Supply a valid project organization_id.' }, 400);
    }

    const principal = await sessionPrincipal(input.organization_id);
    if (principal.organizationId !== input.organization_id || !principal.userId) {
      throw new HttpError('Project access could not be verified.', 403);
    }
    if (!ALLOWED_ROLES.has(principal.role ?? '')) {
      throw new HttpError('Owner, admin, or member access is required.', 403);
    }
    requireScope(principal, 'tools:read');

    if (!providerAllowedForOrganization(provider, principal.organizationId)) {
      throw new HttpError('This platform is unavailable for this project.', 403);
    }

    if (!await enforceRateLimit(`oauth-verify:${principal.organizationId}:${principal.userId}:${provider}`, 30)) {
      throw new HttpError('Too many verification requests. Try again in a minute.', 429);
    }

    const result = await verifyOAuthProviderConnection(principal, provider);
    return noStoreJson(result, result.verified ? 200 : 502);
  } catch (error) {
    if (error instanceof HttpError) return noStoreJson({ error: error.message }, error.status);
    return apiError(error);
  }
}
