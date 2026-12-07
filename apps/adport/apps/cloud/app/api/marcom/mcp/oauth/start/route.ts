import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { findAuthOption } from '@/lib/cloud/connection-catalog';
import { createMcpOAuthState } from '@/lib/cloud/mcp-connection-store';
import { OFFICIAL_MCP_PROFILE_SPECS } from '@/lib/cloud/mcp-operations';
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
      const clientId = input.clientId || env().META_APP_ID;
      const clientSecret = input.clientSecret || env().META_APP_SECRET;
      if (!clientId || !clientSecret) {
        return noStoreJson({
          error: 'Meta Official MCP OAuth requires a Meta App ID and App Secret (enter them in the form or set META_APP_ID & META_APP_SECRET on the server). Alternatively, choose System User Token or User Access Token.',
        }, 400);
      }
      const scopes = [...spec.requiredScopes];
      const authUrl = new URL(spec.authorizationEndpoint!);
      authUrl.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: scopes.join(','),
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
        tokenEndpoint: spec.tokenEndpoint!,
        redirectUri,
        scopes,
        codeVerifier: verifier,
        clientId,
        clientSecret,
      });

      return noStoreJson({ authorizationUrl: authUrl.toString(), redirectUri }, 200);
    }

    // TikTok Official Business MCP or TikTok Social Official MCP (OAuth 2.0 + S256 PKCE + optional DCR)
    const serverSegment = resolveTikTokServerSegment(cleanEndpoint);
    const authorizationEndpoint = spec.authorizationEndpoint!.replace('{server}', serverSegment);
    const tokenEndpoint = spec.tokenEndpoint!.replace('{server}', serverSegment);
    const registrationEndpoint = spec.clientRegistrationEndpoint?.replace('{server}', serverSegment) ?? null;

    let clientId = input.clientId;
    let clientSecret = input.clientSecret;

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

    const scopes = [...spec.requiredScopes];
    const authUrl = new URL(authorizationEndpoint);
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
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
