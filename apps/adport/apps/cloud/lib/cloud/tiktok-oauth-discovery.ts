/**
 * Official RFC 9728 (OAuth Protected Resource Metadata) & RFC 8414 / OIDC Discovery helper
 * for TikTok for Business Official MCP servers, with strict origin pinning and safe static fallback.
 */

export interface ResolvedTikTokOAuthEndpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  discoveredViaWellKnown: boolean;
}

const ALLOWED_TIKTOK_ORIGIN = 'https://business-api.tiktok.com';

function pinTikTokHttpsUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' || parsed.origin !== ALLOWED_TIKTOK_ORIGIN) return fallback;
    if (parsed.username || parsed.password || parsed.hash) return fallback;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return fallback;
  }
}

async function fetchJsonWithTimeout(url: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const body = await resp.json().catch(() => null);
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverTikTokMcpOAuthEndpoints(input: {
  protectedResourceMetadataUrl?: string | null;
  authorizationMetadataUrl?: string | null;
  fallbackAuthorizationEndpoint: string;
  fallbackTokenEndpoint: string;
  fallbackRegistrationEndpoint: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<ResolvedTikTokOAuthEndpoints> {
  const fetchFn = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? 4_000;
  const fallbackAuth = input.fallbackAuthorizationEndpoint.replace(/\/$/, '');
  const fallbackToken = input.fallbackTokenEndpoint.replace(/\/$/, '');
  const fallbackReg = input.fallbackRegistrationEndpoint ? input.fallbackRegistrationEndpoint.replace(/\/$/, '') : null;

  let metadataUrl = input.authorizationMetadataUrl ?? null;

  // Step 1: RFC 9728 Protected Resource Metadata discovery
  if (input.protectedResourceMetadataUrl) {
    const prm = await fetchJsonWithTimeout(input.protectedResourceMetadataUrl, fetchFn, timeoutMs);
    const authServers = Array.isArray(prm?.authorization_servers) ? prm.authorization_servers : [];
    const firstServer = typeof authServers[0] === 'string' ? authServers[0].trim() : '';
    if (firstServer) {
      const pinnedServer = pinTikTokHttpsUrl(firstServer, '');
      if (pinnedServer) {
        metadataUrl = `${pinnedServer}/.well-known/openid-configuration/`;
      }
    }
  }

  // Step 2: RFC 8414 / OIDC Authorization Server Metadata discovery
  if (metadataUrl) {
    const asMeta = await fetchJsonWithTimeout(metadataUrl, fetchFn, timeoutMs);
    if (asMeta) {
      const authorizationEndpoint = pinTikTokHttpsUrl(asMeta.authorization_endpoint, fallbackAuth);
      const tokenEndpoint = pinTikTokHttpsUrl(asMeta.token_endpoint, fallbackToken);
      const registrationEndpoint = fallbackReg
        ? pinTikTokHttpsUrl(asMeta.registration_endpoint, fallbackReg)
        : (typeof asMeta.registration_endpoint === 'string' ? pinTikTokHttpsUrl(asMeta.registration_endpoint, '') || null : null);

      const usedDynamic =
        typeof asMeta.authorization_endpoint === 'string'
        || typeof asMeta.token_endpoint === 'string'
        || typeof asMeta.registration_endpoint === 'string';

      return {
        authorizationEndpoint,
        tokenEndpoint,
        registrationEndpoint,
        discoveredViaWellKnown: usedDynamic,
      };
    }
  }

  return {
    authorizationEndpoint: fallbackAuth,
    tokenEndpoint: fallbackToken,
    registrationEndpoint: fallbackReg,
    discoveredViaWellKnown: false,
  };
}
