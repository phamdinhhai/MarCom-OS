import 'server-only';
import { describeProviderError } from './provider-errors';
import { providerLabel } from './providers';
import {
  listConnections,
  loadProviderCredential,
  recordAudit,
  setConnectionVerification,
  type ConnectionSummary,
} from './repository';
import { discoverProviderAccounts } from './runtime';
import type { TenantPrincipal } from './types';
import { HttpError } from '@/lib/http';

export const VERIFIABLE_OAUTH_PROVIDERS = ['meta', 'tiktok'] as const;
export type VerifiableOAuthProvider = (typeof VERIFIABLE_OAUTH_PROVIDERS)[number];

export function isVerifiableOAuthProvider(value: string): value is VerifiableOAuthProvider {
  return (VERIFIABLE_OAUTH_PROVIDERS as readonly string[]).includes(value);
}

export interface VerifiedProviderAccount {
  id: string;
  name: string;
  currency?: string;
  status?: string;
}

export interface OAuthConnectionVerificationResult {
  verified: boolean;
  provider: VerifiableOAuthProvider;
  status: 'connected' | 'error';
  accountCount: number;
  accounts: VerifiedProviderAccount[];
  pageCount?: number;
  error?: string;
}

function isExpiredMetaGrant(expiresAt?: number, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return typeof expiresAt === 'number' && expiresAt <= nowSeconds;
}

function summarizeExternalLabel(provider: VerifiableOAuthProvider, accountCount: number): string {
  const label = providerLabel(provider);
  return `${accountCount} accessible ${label} account${accountCount === 1 ? '' : 's'}`;
}

function summarizeExternalSubject(accounts: readonly { id: string }[]): string | undefined {
  if (!accounts.length) return undefined;
  return accounts.map(account => account.id).join(',').slice(0, 512);
}

/**
 * Re-verify an existing Meta or TikTok OAuth connection using the encrypted
 * server-side credential, record connection verification state and audit
 * metadata, and fail closed when the connection is missing, revoked, pending
 * initial activation, or expired.
 */
export async function verifyOAuthProviderConnection(
  principal: TenantPrincipal,
  provider: VerifiableOAuthProvider,
): Promise<OAuthConnectionVerificationResult> {
  const label = providerLabel(provider);
  const connections = await listConnections(principal.organizationId, principal.userId);
  const connection: ConnectionSummary | undefined = connections.find(item => item.provider === provider);

  if (!connection) {
    throw new HttpError(`${label} is not connected for this project.`, 404);
  }
  if (connection.status === 'revoked') {
    throw new HttpError(`${label} connection has been revoked. Re-authorize ${label} in Connections.`, 409);
  }
  if (connection.accountSelectionId) {
    throw new HttpError(`${label} account selection is incomplete. Finish account selection before verifying.`, 409);
  }

  const stored = await loadProviderCredential(principal.organizationId, provider);
  if (!stored) {
    throw new HttpError(`${label} stored credential is missing. Re-authorize ${label} in Connections.`, 409);
  }

  if (provider === 'meta' && 'expiresAt' in stored && isExpiredMetaGrant(stored.expiresAt)) {
    const error = `${label} stored grant has expired. Open Connections and re-authorize ${label}.`;
    await setConnectionVerification(principal.organizationId, provider, { ok: false, error });
    await recordAudit(principal, {
      event: 'note',
      provider,
      tool: 'oauth_verify',
      accountId: '*',
      summary: `${label} verification failed: stored grant expired`,
    });
    return {
      verified: false,
      provider,
      status: 'error',
      accountCount: 0,
      accounts: [],
      error,
    };
  }

  try {
    const discovered = provider === 'meta'
      ? await discoverProviderAccounts(principal, 'meta', stored as typeof stored & { accessToken: string })
      : await discoverProviderAccounts(principal, 'tiktok', stored as typeof stored & { accessToken: string });

    const accounts: VerifiedProviderAccount[] = discovered.accounts.map(account => ({
      id: account.id,
      name: account.name || account.id,
      ...(account.currency ? { currency: account.currency } : {}),
      ...(account.status ? { status: account.status } : {}),
    }));

    await setConnectionVerification(principal.organizationId, provider, {
      ok: true,
      label: summarizeExternalLabel(provider, accounts.length),
      subject: summarizeExternalSubject(accounts),
    });

    await recordAudit(principal, {
      event: 'note',
      provider,
      tool: 'oauth_verify',
      accountId: '*',
      summary: `Verified ${label} connection (${accounts.length} account${accounts.length === 1 ? '' : 's'} discovered)`,
    });

    return {
      verified: true,
      provider,
      status: 'connected',
      accountCount: accounts.length,
      accounts,
      ...(provider === 'meta' ? { pageCount: discovered.pages?.length ?? 0 } : {}),
    };
  } catch (error) {
    const sanitized = describeProviderError(error, provider);
    console.error(JSON.stringify({
      level: 'error',
      message: 'OAuth connection verification failed',
      provider,
      organizationId: principal.organizationId,
      error: sanitized,
    }));
    await setConnectionVerification(principal.organizationId, provider, { ok: false, error: sanitized });
    await recordAudit(principal, {
      event: 'note',
      provider,
      tool: 'oauth_verify',
      accountId: '*',
      summary: `${label} verification failed`,
    });
    return {
      verified: false,
      provider,
      status: 'error',
      accountCount: 0,
      accounts: [],
      error: sanitized,
    };
  }
}
