import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { findAuthOption } from '@/lib/cloud/connection-catalog';
import { createMcpOAuthState } from '@/lib/cloud/mcp-connection-store';
import { META_GRAPH_API_VERSION } from '@/lib/cloud/meta-graph-api';
import { OFFICIAL_MCP_PROFILE_SPECS } from '@/lib/cloud/mcp-operations';
import { discoverTikTokMcpOAuthEndpoints } from '@/lib/cloud/tiktok-oauth-discovery';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const startSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  connectorId: z.enum(['meta_official_mcp', 'tiktok_business_official_mcp', 'tiktok_social_official_mcp']),
  authProfileId: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  endpointUrl: z.string().trim().url().max(2048),
  clientId: z.string().trim().max(256).optional(),
  clientSecret: z.string().trim().max(512).optional(),
}).strict();

function allowedOrigins(request: Request): string[] {
  const origins = [new URL(request.url).origin];
  try {
    origins.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests where ADPORT_CLOUD_BASE_URL is unset.
  }
  return origins;
}

function resolveTikTokServerSegment(endpointUrl: string): string {
  const url = new URL(endpointUrl);
  const parts = url.pathname.split('/').filter(Boolean);
  return parts.at(-1) ?? 'tt-ads-mcp-layer';
}

function generatePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin');
    if (!origin || !allowedOrigins(request).includes(origin)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }
    const raw = await request.text();
    if (raw.length > 4096) return noStoreJson({ error: 'Request is too large.' }, 413);

    let input: z.infer<typeof startSchema>;
    try {
      input = startSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Supply valid Official MCP OAuth parameters.' }, 400);
    }

    const resolved = findAuthOption(input.connectorId, input.authProfileId);
    if (!resolved || resolved.authOption.handler !== 'mcp_oauth_pkce' || !resolved.method.mcpProfile) {
      return noStoreJson({ error: 'Selected MCP connector does not support OAuth + PKCE.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    if (!['owner', 'admin'].includes(principal.role ?? '') || !principal.userId) {
      return noStoreJson({ error: 'Owner or admin access is required to authorize Official MCP.' }, 403);
    }

    const spec = OFFICIAL_MCP_PROFILE_SPECS[resolved.method.mcpProfile];
    const cleanEndpoint = new URL(input.endpointUrl).toString().replace(/\/$/, '');
    const baseUrl = env().ADPORT_CLOUD_BASE_URL || new URL(request.url).origin;
    const redirectUri = new URL('/api/marcom/mcp/oauth/callback', baseUrl).toString();
    const { verifier, challenge } = generatePkce();
    const state = randomBytes(24).toString('base64url');

    if (input.connectorId === 'meta_official_mcp') {
      const clientId = (input.clientId || env().META_APP_ID || '').trim();
      const clientSecret = (input.clientSecret || env().META_APP_SECRET || '').trim();
      if (!clientId || !clientSecret) {
        return noStoreJson({
          error: 'Meta Official MCP does not allow public Dynamic Client Registration for self-hosted apps. Enter a numeric Meta App ID & App Secret (from Meta for Developers with Ads MCP enabled), or switch to System User Token / User Access Token.',
        }, 400);
      }
      if (!/^\d{5,32}$/.test(clientId)) {
        return noStoreJson({
          error: 'Invalid Meta App ID: must be numeric digits only (e.g. 123456789012). Check that your browser did not autofill your login email.',
        }, 400);
      }
      const scopes = [...spec.requiredScopes];
      const authUrl = new URL(`https://www.facebook.com/${META_GRAPH_API_VERSION}/dialog/oauth`);
      authUrl.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: scopes.join(','),
        resource: cleanEndpoint,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
      }).toString();

      await createMcpOAuthState({
        state,
        organizationId: principal.organizationId,
        userId: principal.userId,
        connectorId: input.connectorId,
        authProfileId: input.authProfileId,
        label: input.label,
        endpointUrl: cleanEndpoint,
        tokenEndpoint: `https://graph.facebook.com/${META_GRAPH_API_VERSION}/oauth/access_token`,
        redirectUri,
        scopes,
        codeVerifier: verifier,
        clientId,
        clientSecret,
      });

      return noStoreJson({ authorizationUrl: authUrl.toString(), redirectUri }, 200);
    }

    // TikTok Official Business MCP or TikTok Social Official MCP (OAuth 2.0 + S256 PKCE + RFC 8707 resource + RFC 9728/8414 discovery + DCR)
    const serverSegment = resolveTikTokServerSegment(cleanEndpoint);
    const discoveredEndpoints = await discoverTikTokMcpOAuthEndpoints({
      protectedResourceMetadataUrl: spec.protectedResourceMetadataUrl?.replace('{server}', serverSegment) ?? null,
      authorizationMetadataUrl: spec.authorizationMetadataUrl?.replace('{server}', serverSegment) ?? null,
      fallbackAuthorizationEndpoint: spec.authorizationEndpoint!.replace('{server}', serverSegment),
      fallbackTokenEndpoint: spec.tokenEndpoint!.replace('{server}', serverSegment),
      fallbackRegistrationEndpoint: spec.clientRegistrationEndpoint?.replace('{server}', serverSegment) ?? null,
    });
    const authorizationEndpoint = discoveredEndpoints.authorizationEndpoint;
    const tokenEndpoint = discoveredEndpoints.tokenEndpoint;
    const registrationEndpoint = discoveredEndpoints.registrationEndpoint;

    let clientId = input.clientId?.trim();
    let clientSecret = input.clientSecret?.trim();

    if (!clientId) {
      if (!registrationEndpoint) {
        return noStoreJson({ error: 'Supply a TikTok MCP Client ID or use an endpoint supporting Dynamic Client Registration.' }, 400);
      }
      const dcrResponse = await fetch(registrationEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          client_name: 'MarCom OS Internal',
          redirect_uris: [redirectUri],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
        cache: 'no-store',
      });
      const dcrBody = await dcrResponse.json().catch(() => ({})) as { client_id?: string; client_secret?: string; error_description?: string };
      if (!dcrResponse.ok || !dcrBody.client_id) {
        return noStoreJson({
          error: dcrBody.error_description
            ? `TikTok MCP client registration failed: ${dcrBody.error_description}`
            : `TikTok MCP Dynamic Client Registration returned HTTP ${dcrResponse.status}. Supply a registered Client ID or use an MCP API Access Token.`,
        }, 502);
      }
      clientId = dcrBody.client_id;
      clientSecret = dcrBody.client_secret;
    }

    const scopes = input.connectorId === 'tiktok_social_official_mcp'
      ? ['user.info.basic', 'user.info.username', 'user.info.stats', 'user.info.profile', 'user.insights', 'video.list', 'video.insights']
      : [...spec.requiredScopes];
    const authUrl = new URL(authorizationEndpoint);
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      resource: cleanEndpoint,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
    });
    if (scopes.length > 0) params.set('scope', scopes.join(' '));
    authUrl.search = params.toString();

    await createMcpOAuthState({
      state,
      organizationId: principal.organizationId,
      userId: principal.userId,
      connectorId: input.connectorId,
      authProfileId: input.authProfileId,
      label: input.label,
      endpointUrl: cleanEndpoint,
      tokenEndpoint,
      redirectUri,
      scopes,
      codeVerifier: verifier,
      clientId,
      clientSecret,
    });

    return noStoreJson({ authorizationUrl: authUrl.toString(), redirectUri }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Unable to start Official MCP OAuth.' }, 502);
  }
}
