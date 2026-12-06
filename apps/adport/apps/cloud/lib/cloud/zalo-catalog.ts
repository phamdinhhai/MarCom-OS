import 'server-only';
import { z } from 'zod';

export const ZALO_CHANNEL_METHODS = [
  'zalo_oa',
  'zalo_bot',
  'zalocrm_service',
  'zalo_personal_unofficial',
] as const;

export type ZaloChannelMethodId = (typeof ZALO_CHANNEL_METHODS)[number];

export type ZaloChannelCategory =
  | 'official_api'
  | 'isolated_external_service'
  | 'unsupported_policy';

export type ZaloReadinessState =
  | 'ready_fixture'
  | 'configured_unverified'
  | 'configuration_required'
  | 'blocked_compliance'
  | 'unsupported_policy';

export type ZaloProbeOperation = 'readiness' | 'test_connection';

export type ZaloProvenance = 'fixture' | 'live_unverified';

export const ZALO_FORBIDDEN_CREDENTIAL_FIELDS = [
  'cookie',
  'cookies',
  'qr',
  'qrCode',
  'qr_code',
  'imei',
  'session',
  'sessionCookie',
  'session_cookie',
  'sessionToken',
  'session_token',
  'zpw_sek',
  'zpw_enk',
  'userAgent',
  'user_agent',
  'browserProfile',
  'browser_profile',
] as const;

const FORBIDDEN_FIELD_NORMALIZED_SET = new Set(
  ZALO_FORBIDDEN_CREDENTIAL_FIELDS.map(field => field.toLowerCase()),
);

const FORBIDDEN_FIELD_PATTERN = /(cookie|qr[_-]?code|^qr$|imei|session|zpw_|browser[_-]?profile)/i;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENV_NAME_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
const PROFILE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const DEFAULT_PROBE_TIMEOUT_MS = 5000;
const MAX_PROBE_RESPONSE_BYTES = 16_384;

export class ZaloCatalogError extends Error {
  constructor(
    readonly code:
      | 'UNSUPPORTED_POLICY'
      | 'FORBIDDEN_AUTH_FIELD'
      | 'INVALID_CONFIG'
      | 'INVALID_URL'
      | 'NOT_CONFIGURED'
      | 'BLOCKED_COMPLIANCE'
      | 'TENANT_SCOPE_DENIED'
      | 'UPSTREAM_ERROR',
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ZaloCatalogError';
  }
}

export interface ZaloMethodSpec {
  id: ZaloChannelMethodId;
  name: string;
  category: ZaloChannelCategory;
  official: boolean;
  selectable: boolean;
  defaultReadiness: ZaloReadinessState;
  connectionMethod: string;
  requiredCredentialKeys: readonly string[];
  requiredGates: readonly string[];
  allowedOperations: readonly ZaloProbeOperation[];
  summary: string;
  policyNote: string;
  externalServiceNote: string | null;
}

export const ZALO_METHOD_SPECS: Readonly<Record<ZaloChannelMethodId, ZaloMethodSpec>> = Object.freeze({
  zalo_oa: Object.freeze({
    id: 'zalo_oa',
    name: 'Zalo Official Account (OA)',
    category: 'official_api',
    official: true,
    selectable: true,
    defaultReadiness: 'configuration_required',
    connectionMethod: 'Official Zalo OA OAuth2 / Open API (server-side vault profile)',
    requiredCredentialKeys: Object.freeze(['appId', 'appSecret', 'oaId', 'accessToken', 'refreshToken']),
    requiredGates: Object.freeze([
      'Verified Zalo Official Account & approved Zalo Developers app',
      'Server-side secret enrollment (never browser-entered)',
      'Explicit read-only live verification before enabling write/publish workflows',
    ]),
    allowedOperations: Object.freeze(['readiness', 'test_connection'] as const),
    summary: 'Official OA profile, follower/audience read metadata, and approval-gated messaging readiness.',
    policyNote: 'Official Zalo Open API channel. Requires verified OA credentials stored server-side; default read-only.',
    externalServiceNote: null,
  }),
  zalo_bot: Object.freeze({
    id: 'zalo_bot',
    name: 'Zalo Bot',
    category: 'official_api',
    official: true,
    selectable: true,
    defaultReadiness: 'configuration_required',
    connectionMethod: 'Official Zalo Bot API token (server-side vault profile)',
    requiredCredentialKeys: Object.freeze(['botToken', 'webhookSecret']),
    requiredGates: Object.freeze([
      'Official Zalo Bot registration and bot token issued via Zalo platform',
      'Server-side secret enrollment and verified webhook secret',
      'Bounded read-only health check before message routing approval',
    ]),
    allowedOperations: Object.freeze(['readiness', 'test_connection'] as const),
    summary: 'Official Zalo Bot identity verification, webhook boundary checks, and approval-gated automation readiness.',
    policyNote: 'Official Zalo Bot API channel. Token and webhook secret remain strictly server-side.',
    externalServiceNote: null,
  }),
  zalocrm_service: Object.freeze({
    id: 'zalocrm_service',
    name: 'ZaloCRM Service (Isolated)',
    category: 'isolated_external_service',
    official: false,
    selectable: false,
    defaultReadiness: 'blocked_compliance',
    connectionMethod: 'Isolated external HTTP service boundary (compliance-gated)',
    requiredCredentialKeys: Object.freeze(['serviceBaseUrl', 'serviceBearerToken']),
    requiredGates: Object.freeze([
      'AGPL-3.0 compliance review and network-service boundary sign-off',
      'Confirmed removal of unofficial personal-account cookie/QR/IMEI transport (no zca-js dependency)',
      'Owner written approval and isolated tenant deployment boundary',
    ]),
    allowedOperations: Object.freeze(['readiness', 'test_connection'] as const),
    summary: 'Deferred external service boundary for internal evaluation only; never embedded in Adport runtime.',
    policyNote: 'Blocked pending AGPL-3.0 compliance clearance and proof that no unofficial personal-account transport is used.',
    externalServiceNote: 'Must run as a strictly isolated external service with separate deployment, credentials, and license boundary.',
  }),
  zalo_personal_unofficial: Object.freeze({
    id: 'zalo_personal_unofficial',
    name: 'Zalo Personal (Unofficial / Cookie / QR / IMEI)',
    category: 'unsupported_policy',
    official: false,
    selectable: false,
    defaultReadiness: 'unsupported_policy',
    connectionMethod: 'Hard-locked · Prohibited by security and platform policy',
    requiredCredentialKeys: Object.freeze([]),
    requiredGates: Object.freeze([
      'Permanently disallowed: browser cookies, QR scraping, IMEI emulation, and unofficial zca-js session cloning are forbidden',
    ]),
    allowedOperations: Object.freeze([] as const),
    summary: 'Unofficial personal Zalo account automation is permanently blocked and cannot be configured or probed.',
    policyNote: 'Hard-locked unsupported_policy. Never accepts cookie, QR, IMEI, or personal session fields.',
    externalServiceNote: null,
  }),
});

export interface ZaloServerProfile {
  id: string;
  organizationId: string;
  method: Exclude<ZaloChannelMethodId, 'zalo_personal_unofficial'>;
  label: string;
  enabled: boolean;
  provenance: ZaloProvenance;
  endpointUrl: string;
  credentialEnvVars: readonly string[];
  complianceApproved: boolean;
  liveVerified: boolean;
  officialTransportConfirmed: boolean;
}

export interface ZaloMethodStatus {
  method: ZaloMethodSpec;
  readiness: ZaloReadinessState;
  statusLabel: string;
  statusTone: '' | 'warn' | 'critical' | 'neutral';
  canTestConnection: boolean;
  configuredProfileCount: number;
  credentialConfigured: boolean;
  provenance: ZaloProvenance | null;
  blockers: string[];
  profiles: Array<{
    id: string;
    label: string;
    origin: string;
    enabled: boolean;
    provenance: ZaloProvenance;
    credentialConfigured: boolean;
    complianceApproved: boolean;
    liveVerified: boolean;
    canTestConnection: boolean;
    blockers: string[];
  }>;
}

export interface ZaloCatalogSnapshot {
  organizationId: string;
  policy: {
    personalAccountAuthAllowed: false;
    forbiddenAuthFields: readonly string[];
    defaultMode: 'read_only';
  };
  methods: ZaloMethodStatus[];
}

export interface ZaloProbeResult {
  organizationId: string;
  method: Exclude<ZaloChannelMethodId, 'zalo_personal_unofficial'>;
  profileId: string;
  label: string;
  readiness: ZaloReadinessState;
  provenance: ZaloProvenance;
  reachable: boolean;
  httpStatus: number;
  serviceName: string | null;
  accountLabel: string | null;
  checkedAt: string;
}

const serverProfileSchema = z.object({
  id: z.string().regex(PROFILE_ID_PATTERN),
  organizationId: z.string().regex(UUID_PATTERN),
  method: z.enum(ZALO_CHANNEL_METHODS),
  label: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  provenance: z.enum(['fixture', 'live_unverified']).default('live_unverified'),
  endpointUrl: z.string().trim().min(1).max(2048),
  credentialEnvVars: z.array(z.string().regex(ENV_NAME_PATTERN)).min(1).max(8),
  complianceApproved: z.boolean().default(false),
  liveVerified: z.boolean().default(false),
  officialTransportConfirmed: z.boolean().default(false),
}).strict();

const fixtureHealthPayloadSchema = z.object({
  ok: z.boolean().optional(),
  status: z.string().trim().min(1).max(64).optional(),
  service: z.string().trim().min(1).max(120).optional(),
  account: z.string().trim().min(1).max(120).optional(),
  oa_name: z.string().trim().min(1).max(120).optional(),
  bot_name: z.string().trim().min(1).max(120).optional(),
}).passthrough();

function isLoopbackHost(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

/**
 * Recursively inspect arbitrary parsed payloads and reject any key associated with
 * unofficial personal-account authentication (cookie, QR, IMEI, session, browser profile).
 */
export function findForbiddenZaloAuthField(value: unknown, path = ''): string | null {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const hit = findForbiddenZaloAuthField(value[index], `${path}[${index}]`);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.trim().toLowerCase();
    if (FORBIDDEN_FIELD_NORMALIZED_SET.has(normalized) || FORBIDDEN_FIELD_PATTERN.test(key)) {
      return path ? `${path}.${key}` : key;
    }
    const hit = findForbiddenZaloAuthField(nested, path ? `${path}.${key}` : key);
    if (hit) return hit;
  }
  return null;
}

export function assertNoForbiddenZaloAuthFields(value: unknown): void {
  const forbidden = findForbiddenZaloAuthField(value);
  if (forbidden) {
    throw new ZaloCatalogError(
      'FORBIDDEN_AUTH_FIELD',
      'Personal Zalo cookie, QR, IMEI, and session authentication fields are permanently forbidden.',
      400,
    );
  }
}

export function validateZaloEndpointUrl(rawUrl: string, provenance: ZaloProvenance): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ZaloCatalogError('INVALID_URL', 'Zalo server profile endpoint URL is invalid.', 500);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ZaloCatalogError(
      'INVALID_URL',
      'Zalo endpoint URLs must not embed credentials, query parameters, or fragments.',
      500,
    );
  }
  const loopback = isLoopbackHost(parsed.hostname);
  if (provenance === 'fixture' && !loopback) {
    throw new ZaloCatalogError(
      'INVALID_URL',
      'Zalo fixture profiles must target loopback addresses only.',
      500,
    );
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    throw new ZaloCatalogError(
      'INVALID_URL',
      'Zalo endpoint URLs must use HTTPS unless targeting a local loopback fixture.',
      500,
    );
  }
  return parsed;
}

export function parseZaloServerProfiles(rawJson: string | undefined): ZaloServerProfile[] {
  if (!rawJson || !rawJson.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new ZaloCatalogError('INVALID_CONFIG', 'MARCOM_ZALO_PROFILES must be valid JSON.', 500);
  }
  assertNoForbiddenZaloAuthFields(parsed);
  if (!Array.isArray(parsed)) {
    throw new ZaloCatalogError('INVALID_CONFIG', 'MARCOM_ZALO_PROFILES must be a JSON array.', 500);
  }

  const profiles: ZaloServerProfile[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    const validated = serverProfileSchema.safeParse(item);
    if (!validated.success) {
      throw new ZaloCatalogError('INVALID_CONFIG', 'MARCOM_ZALO_PROFILES contains an invalid entry.', 500);
    }
    const entry = validated.data;
    if (entry.method === 'zalo_personal_unofficial') {
      throw new ZaloCatalogError(
        'UNSUPPORTED_POLICY',
        'zalo_personal_unofficial is hard-locked unsupported_policy and cannot be registered.',
        403,
      );
    }
    for (const envVar of entry.credentialEnvVars) {
      if (FORBIDDEN_FIELD_PATTERN.test(envVar)) {
        throw new ZaloCatalogError(
          'FORBIDDEN_AUTH_FIELD',
          'Zalo credential env var references must not target cookie, QR, IMEI, or personal session secrets.',
          400,
        );
      }
    }
    validateZaloEndpointUrl(entry.endpointUrl, entry.provenance);
    const dedupKey = `${entry.organizationId}:${entry.method}:${entry.id}`;
    if (seen.has(dedupKey)) {
      throw new ZaloCatalogError('INVALID_CONFIG', `Duplicate Zalo profile id "${entry.id}" for organization.`, 500);
    }
    seen.add(dedupKey);
    profiles.push({
      ...entry,
      method: entry.method,
      credentialEnvVars: [...entry.credentialEnvVars],
    });
  }
  return profiles;
}

function areProfileCredentialsConfigured(
  profile: ZaloServerProfile,
  envLookup: Record<string, string | undefined>,
): boolean {
  return profile.credentialEnvVars.every(name => Boolean(envLookup[name]?.trim()));
}

function evaluateProfile(
  profile: ZaloServerProfile,
  envLookup: Record<string, string | undefined>,
): {
  readiness: ZaloReadinessState;
  credentialConfigured: boolean;
  canTestConnection: boolean;
  blockers: string[];
  origin: string;
} {
  const url = validateZaloEndpointUrl(profile.endpointUrl, profile.provenance);
  const credentialConfigured = areProfileCredentialsConfigured(profile, envLookup);
  const blockers: string[] = [];

  if (!profile.enabled) {
    blockers.push('Profile is disabled in server configuration.');
  }
  if (!credentialConfigured) {
    blockers.push('Required server-side secret environment variables are not populated.');
  }

  if (profile.method === 'zalocrm_service') {
    if (!profile.complianceApproved) {
      blockers.push('AGPL-3.0 legal/network-boundary compliance approval is required.');
    }
    if (!profile.officialTransportConfirmed) {
      blockers.push('External ZaloCRM service must confirm official transport with zero unofficial zca-js/cookie auth.');
    }
    const complianceCleared = profile.complianceApproved && profile.officialTransportConfirmed;
    if (!complianceCleared) {
      return {
        readiness: 'blocked_compliance',
        credentialConfigured,
        canTestConnection: false,
        blockers,
        origin: url.origin,
      };
    }
    const canTest = profile.enabled && credentialConfigured && profile.provenance === 'fixture';
    return {
      readiness: canTest ? 'ready_fixture' : credentialConfigured ? 'configured_unverified' : 'configuration_required',
      credentialConfigured,
      canTestConnection: canTest,
      blockers: canTest
        ? []
        : [
            ...blockers,
            ...(profile.provenance !== 'fixture'
              ? ['Isolated external live service probes remain disabled until owner live-verification sign-off.']
              : []),
          ],
      origin: url.origin,
    };
  }

  if (!credentialConfigured) {
    return {
      readiness: 'configuration_required',
      credentialConfigured,
      canTestConnection: false,
      blockers,
      origin: url.origin,
    };
  }

  if (profile.provenance === 'fixture') {
    return {
      readiness: profile.enabled ? 'ready_fixture' : 'configuration_required',
      credentialConfigured,
      canTestConnection: profile.enabled,
      blockers,
      origin: url.origin,
    };
  }

  return {
    readiness: 'configured_unverified',
    credentialConfigured,
    canTestConnection: false,
    blockers: [
      ...blockers,
      'Live external Zalo API verification is gated on owner approval and live verification evidence.',
    ],
    origin: url.origin,
  };
}

function statusDisplayFor(readiness: ZaloReadinessState): { label: string; tone: '' | 'warn' | 'critical' | 'neutral' } {
  switch (readiness) {
    case 'ready_fixture':
      return { label: 'Ready · Loopback fixture', tone: '' };
    case 'configured_unverified':
      return { label: 'Configured · Live verification pending', tone: 'warn' };
    case 'configuration_required':
      return { label: 'Configuration required', tone: 'warn' };
    case 'blocked_compliance':
      return { label: 'Blocked · Compliance gate', tone: 'critical' };
    case 'unsupported_policy':
      return { label: 'Unsupported · Policy locked', tone: 'neutral' };
  }
}

export function listZaloCatalogForOrganization(
  organizationId: string,
  envLookup: Record<string, string | undefined> = process.env,
): ZaloCatalogSnapshot {
  if (!UUID_PATTERN.test(organizationId)) {
    throw new ZaloCatalogError('TENANT_SCOPE_DENIED', 'Valid organization scope is required.', 400);
  }
  const allProfiles = parseZaloServerProfiles(envLookup.MARCOM_ZALO_PROFILES);
  const tenantProfiles = allProfiles.filter(profile => profile.organizationId === organizationId);

  const methods: ZaloMethodStatus[] = ZALO_CHANNEL_METHODS.map(methodId => {
    const spec = ZALO_METHOD_SPECS[methodId];
    if (methodId === 'zalo_personal_unofficial') {
      const display = statusDisplayFor('unsupported_policy');
      return {
        method: spec,
        readiness: 'unsupported_policy',
        statusLabel: display.label,
        statusTone: display.tone,
        canTestConnection: false,
        configuredProfileCount: 0,
        credentialConfigured: false,
        provenance: null,
        blockers: [...spec.requiredGates],
        profiles: [],
      };
    }

    const matching = tenantProfiles.filter(profile => profile.method === methodId);
    if (!matching.length) {
      const readiness = spec.defaultReadiness;
      const display = statusDisplayFor(readiness);
      return {
        method: spec,
        readiness,
        statusLabel: display.label,
        statusTone: display.tone,
        canTestConnection: false,
        configuredProfileCount: 0,
        credentialConfigured: false,
        provenance: null,
        blockers: [...spec.requiredGates],
        profiles: [],
      };
    }

    const evaluated = matching.map(profile => {
      const result = evaluateProfile(profile, envLookup);
      return { profile, result };
    });

    const readinessPriority: ZaloReadinessState[] = [
      'ready_fixture',
      'configured_unverified',
      'blocked_compliance',
      'configuration_required',
    ];
    const aggregateReadiness =
      readinessPriority.find(state => evaluated.some(item => item.result.readiness === state))
      ?? spec.defaultReadiness;
    const display = statusDisplayFor(aggregateReadiness);
    const anyTestable = evaluated.some(item => item.result.canTestConnection);
    const anyCreds = evaluated.some(item => item.result.credentialConfigured);
    const aggregateProvenance = evaluated.some(item => item.profile.provenance === 'fixture')
      ? 'fixture'
      : 'live_unverified';
    const blockers = [...new Set(evaluated.flatMap(item => item.result.blockers))];

    return {
      method: spec,
      readiness: aggregateReadiness,
      statusLabel: display.label,
      statusTone: display.tone,
      canTestConnection: anyTestable,
      configuredProfileCount: evaluated.length,
      credentialConfigured: anyCreds,
      provenance: aggregateProvenance,
      blockers,
      profiles: evaluated.map(({ profile, result }) => ({
        id: profile.id,
        label: profile.label,
        origin: result.origin,
        enabled: profile.enabled,
        provenance: profile.provenance,
        credentialConfigured: result.credentialConfigured,
        complianceApproved: profile.complianceApproved,
        liveVerified: profile.liveVerified,
        canTestConnection: result.canTestConnection,
        blockers: result.blockers,
      })),
    };
  });

  return {
    organizationId,
    policy: {
      personalAccountAuthAllowed: false,
      forbiddenAuthFields: [...ZALO_FORBIDDEN_CREDENTIAL_FIELDS],
      defaultMode: 'read_only',
    },
    methods,
  };
}

export async function testZaloFixtureConnection(input: {
  organizationId: string;
  method: ZaloChannelMethodId;
  profileId?: string;
  envLookup?: Record<string, string | undefined>;
  timeoutMs?: number;
}): Promise<ZaloProbeResult> {
  const envLookup = input.envLookup ?? process.env;
  if (!UUID_PATTERN.test(input.organizationId)) {
    throw new ZaloCatalogError('TENANT_SCOPE_DENIED', 'Valid organization scope is required.', 400);
  }
  if (input.method === 'zalo_personal_unofficial') {
    throw new ZaloCatalogError(
      'UNSUPPORTED_POLICY',
      'Zalo personal unofficial authentication is hard-locked unsupported_policy.',
      403,
    );
  }

  const allProfiles = parseZaloServerProfiles(envLookup.MARCOM_ZALO_PROFILES);
  const tenantMatches = allProfiles.filter(
    profile =>
      profile.organizationId === input.organizationId
      && profile.method === input.method
      && (!input.profileId || profile.id === input.profileId),
  );

  if (!tenantMatches.length) {
    if (input.method === 'zalocrm_service') {
      throw new ZaloCatalogError(
        'BLOCKED_COMPLIANCE',
        'ZaloCRM external service is blocked pending compliance approval and server-side fixture registration.',
        403,
      );
    }
    throw new ZaloCatalogError(
      'NOT_CONFIGURED',
      `No server-side ${ZALO_METHOD_SPECS[input.method].name} profile is configured for this workspace.`,
      503,
    );
  }

  if (tenantMatches.length > 1 && !input.profileId) {
    throw new ZaloCatalogError(
      'INVALID_CONFIG',
      'Multiple Zalo profiles matched this workspace; specify profileId.',
      400,
    );
  }

  const profile = tenantMatches[0]!;
  const evaluation = evaluateProfile(profile, envLookup);
  if (evaluation.readiness === 'blocked_compliance') {
    throw new ZaloCatalogError(
      'BLOCKED_COMPLIANCE',
      evaluation.blockers[0] ?? 'ZaloCRM external service is blocked by compliance gates.',
      403,
    );
  }
  if (!profile.enabled || !evaluation.credentialConfigured) {
    throw new ZaloCatalogError(
      'NOT_CONFIGURED',
      evaluation.blockers[0] ?? 'Zalo server profile is not ready for connection testing.',
      503,
    );
  }
  if (profile.provenance !== 'fixture') {
    throw new ZaloCatalogError(
      'BLOCKED_COMPLIANCE',
      'Live external Zalo probes are disabled until owner live-verification approval is granted. Use a loopback fixture profile.',
      403,
    );
  }

  const url = validateZaloEndpointUrl(profile.endpointUrl, 'fixture');
  const primarySecret = envLookup[profile.credentialEnvVars[0]!]?.trim() ?? '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${primarySecret}`,
        'x-marcom-zalo-method': profile.method,
        'x-marcom-organization-id': input.organizationId,
      },
      redirect: 'error',
      signal: controller.signal,
    });
    const rawBody = await response.text();
    if (rawBody.length > MAX_PROBE_RESPONSE_BYTES) {
      throw new ZaloCatalogError('UPSTREAM_ERROR', 'Zalo fixture health response exceeded size limit.', 502);
    }
    let parsedJson: Record<string, unknown> = {};
    if (rawBody.trim()) {
      try {
        const candidate = JSON.parse(rawBody);
        assertNoForbiddenZaloAuthFields(candidate);
        const safe = fixtureHealthPayloadSchema.safeParse(candidate);
        if (safe.success) parsedJson = safe.data;
      } catch (error) {
        if (error instanceof ZaloCatalogError) throw error;
        throw new ZaloCatalogError('UPSTREAM_ERROR', 'Zalo fixture health response was not valid JSON.', 502);
      }
    }

    if (!response.ok) {
      throw new ZaloCatalogError(
        'UPSTREAM_ERROR',
        `Zalo fixture endpoint returned HTTP ${response.status}.`,
        502,
      );
    }

    const serviceName = typeof parsedJson.service === 'string' ? parsedJson.service : null;
    const accountLabel =
      typeof parsedJson.oa_name === 'string'
        ? parsedJson.oa_name
        : typeof parsedJson.bot_name === 'string'
          ? parsedJson.bot_name
          : typeof parsedJson.account === 'string'
            ? parsedJson.account
            : null;

    return {
      organizationId: input.organizationId,
      method: profile.method,
      profileId: profile.id,
      label: profile.label,
      readiness: 'ready_fixture',
      provenance: 'fixture',
      reachable: true,
      httpStatus: response.status,
      serviceName,
      accountLabel,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof ZaloCatalogError) throw error;
    throw new ZaloCatalogError(
      'UPSTREAM_ERROR',
      'Could not reach configured loopback Zalo fixture endpoint.',
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}
