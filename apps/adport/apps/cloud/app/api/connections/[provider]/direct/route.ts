import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getConnectionRevision, stageAccountSelection } from '@/lib/cloud/account-selection';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { describeProviderError } from '@/lib/cloud/provider-errors';
import { providerAllowedForOrganization } from '@/lib/cloud/provider-rollout';
import { providerLabel } from '@/lib/cloud/providers';
import { recordAudit } from '@/lib/cloud/repository';
import { discoverProviderAccounts } from '@/lib/cloud/runtime';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const tokenField = z.string().trim().min(1).max(4096);
const optionalSmallField = z.string().trim().min(1).max(256).optional();

const metaDirectSchema = z.object({
  organization_id: z.string().uuid(),
  access_token: tokenField,
  app_id: optionalSmallField,
  app_secret: optionalSmallField,
  return_to: z.string().max(2048).optional(),
}).strict();

const tiktokDirectSchema = z.object({
  organization_id: z.string().uuid(),
  access_token: tokenField,
  app_id: optionalSmallField,
  secret: optionalSmallField,
  sandbox: z.boolean().optional(),
  return_to: z.string().max(2048).optional(),
}).strict();

function allowedOrigins(request: Request): string[] {
  const origins = [new URL(request.url).origin];
  try {
    origins.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests where ADPORT_CLOUD_BASE_URL is not configured.
  }
  return origins;
}

/**
 * Verify a Meta or TikTok API access token server-side, discover accessible
 * ad accounts (and Pages for Meta), and stage the encrypted credential into
 * the shared account-selection flow.
 */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (provider !== 'meta' && provider !== 'tiktok') {
    return noStoreJson({ error: 'Direct API token connection is supported for Meta Ads and TikTok Ads.' }, 405);
  }

  const origin = request.headers.get('origin');
  if (!origin || !allowedOrigins(request).includes(origin)) {
    return noStoreJson({ error: 'Same-origin request required.' }, 403);
  }

  const raw = await request.text();
  if (raw.length > 8192) {
    return noStoreJson({ error: 'Connection request is too large.' }, 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return noStoreJson({ error: 'Supply valid JSON credentials.' }, 400);
  }

  try {
    if (provider === 'meta') {
      const parsed = metaDirectSchema.safeParse(body);
      if (!parsed.success) {
        return noStoreJson({ error: 'Supply a valid workspace and Meta Access Token.' }, 400);
      }
      const input = parsed.data;
      const principal = await sessionPrincipal(input.organization_id);
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Owner or admin access is required.' }, 403);
      }
      if (!providerAllowedForOrganization('meta', principal.organizationId)) {
        return noStoreJson({ error: 'Meta Ads is unavailable for this workspace.' }, 403);
      }
      const credential = {
        accessToken: input.access_token,
        ...(input.app_id ? { appId: input.app_id } : {}),
        ...(input.app_secret ? { appSecret: input.app_secret } : {}),
      };
      const previous = await getConnectionRevision(principal.organizationId, 'meta');
      const discovered = await discoverProviderAccounts(principal, 'meta', credential);
      const selectionId = randomUUID();
      await stageAccountSelection({
        principal,
        id: selectionId,
        provider: 'meta',
        accounts: discovered.accounts,
        pages: discovered.pages,
        previous,
        grant: { credential: discovered.credential, scopes: ['ads_read'] },
        returnPath: input.return_to ?? '/dashboard/connections',
      });
      await recordAudit(principal, {
        event: 'connected',
        provider: 'meta',
        tool: 'direct_token_connect',
        accountId: '*',
        summary: `Verified Meta Ads access token (${discovered.accounts.length} account(s)); account selection required`,
      });
      return noStoreJson({ redirect: `/account-selection?selection_id=${selectionId}` });
    }

    const parsed = tiktokDirectSchema.safeParse(body);
    if (!parsed.success) {
      return noStoreJson({ error: 'Supply a valid workspace and TikTok Business Access Token.' }, 400);
    }
    const input = parsed.data;
    const principal = await sessionPrincipal(input.organization_id);
    if (!['owner', 'admin'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Owner or admin access is required.' }, 403);
    }
    if (!providerAllowedForOrganization('tiktok', principal.organizationId)) {
      return noStoreJson({ error: 'TikTok Ads is unavailable for this workspace.' }, 403);
    }
    const serverEnv = env();
    const resolvedAppId = input.app_id ?? serverEnv.TIKTOK_APP_ID;
    const resolvedSecret = input.secret ?? serverEnv.TIKTOK_APP_SECRET;
    if (!resolvedAppId || !resolvedSecret) {
      return noStoreJson({
        error: 'TikTok Ads requires an App ID and App Secret (enter them in the form or set TIKTOK_APP_ID and TIKTOK_APP_SECRET on the server).',
      }, 400);
    }
    const credential = {
      accessToken: input.access_token,
      appId: resolvedAppId,
      secret: resolvedSecret,
      ...(input.sandbox ? { sandbox: true } : {}),
    };
    const previous = await getConnectionRevision(principal.organizationId, 'tiktok');
    const discovered = await discoverProviderAccounts(principal, 'tiktok', credential);
    const selectionId = randomUUID();
    await stageAccountSelection({
      principal,
      id: selectionId,
      provider: 'tiktok',
      accounts: discovered.accounts,
      previous,
      grant: { credential: discovered.credential, scopes: [] },
      returnPath: input.return_to ?? '/dashboard/connections',
    });
    await recordAudit(principal, {
      event: 'connected',
      provider: 'tiktok',
      tool: 'direct_token_connect',
      accountId: '*',
      summary: `Verified TikTok Ads access token (${discovered.accounts.length} advertiser(s)); account selection required`,
    });
    return noStoreJson({ redirect: `/account-selection?selection_id=${selectionId}` });
  } catch (error) {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
      return apiError(error, error.status);
    }
    const sanitized = describeProviderError(error, provider);
    return noStoreJson({
      error: sanitized || `${providerLabel(provider)} token verification failed. Check your access token and permissions, then retry.`,
    }, 502);
  }
}
