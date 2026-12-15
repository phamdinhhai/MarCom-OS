import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type CallToolResult, type Transport } from '@modelcontextprotocol/client';
import { callMcpReadTool, createMcpHttpTransport } from './mcp-client';
import { META_GRAPH_API_VERSION } from './meta-graph-api';
import { McpOperationalError } from './mcp-errors';
import {
  GOOGLE_ADS_MCP_READ_ONLY_TOOLS,
  cleanGoogleAdsCustomerId,
  discoverGoogleAdsMcpAccounts,
  readGoogleAdsMcpDailyReportForWorker,
} from './google-ads-mcp-adapter';

export const MCP_READ_ONLY_TOOLS = ['accounts_list', 'report', 'audit_preview', 'capabilities_list'] as const;
export type McpReadOnlyTool = (typeof MCP_READ_ONLY_TOOLS)[number];

export const META_ADS_OFFICIAL_READ_ONLY_TOOLS = [
  'ads_get_ad_accounts',
  'ads_get_ad_entities',
  'ads_get_opportunity_score',
  'ads_insights_advertiser_context',
  'ads_insights_anomaly_signal',
  'ads_insights_auction_ranking_benchmarks',
  'ads_insights_industry_benchmark',
  'ads_insights_performance_trend',
  'ads_account_get_activity_logs',
  'ads_get_datasets',
  'ads_get_dataset_details',
  'ads_get_dataset_stats',
  'ads_get_dataset_quality',
  'ads_get_customconversions',
] as const;

export const TIKTOK_BUSINESS_OFFICIAL_READ_ONLY_TOOLS = [
  'auth_advertiser_get',
  'advertiser_info_get',
  'advertiser_balance_get',
  'report_integrated_get',
  'creative_report_get',
  'report_ad_benchmark_get',
  'report_video_performance_get',
  'ad_get',
  'adgroup_get',
  'campaign_label_get',
  'tool_diagnosis_get',
  'user_info_get',
] as const;

export const TIKTOK_SOCIAL_OFFICIAL_READ_ONLY_TOOLS = [
  'account_user_get',
  'account_user_post_list_get',
  'account_user_benchmark_get',
  'account_user_post_setting_get',
  'account_user_comment_list_get',
  'account_user_comment_reply_list_get',
  'account_user_mention_post_list_get',
  'account_user_mention_post_get',
  'account_user_mention_comment_list_get',
  'discovery_search',
  'discovery_cml_list_get',
] as const;

export const OFFICIAL_MCP_PROFILES = [
  'adport_mcp',
  'meta_ads_official_mcp',
  'tiktok_business_official_mcp',
  'tiktok_social_official_mcp',
  'google_ads_official',
] as const;
export type McpEndpointProfile = (typeof OFFICIAL_MCP_PROFILES)[number];

export type McpProviderReadOnlyTool =
  | McpReadOnlyTool
  | (typeof META_ADS_OFFICIAL_READ_ONLY_TOOLS)[number]
  | (typeof TIKTOK_BUSINESS_OFFICIAL_READ_ONLY_TOOLS)[number]
  | (typeof TIKTOK_SOCIAL_OFFICIAL_READ_ONLY_TOOLS)[number]
  | (typeof GOOGLE_ADS_MCP_READ_ONLY_TOOLS)[number];

export type McpAuthMode =
  | 'none'
  | 'bearer_env'
  | 'oauth2_pkce_meta_ads'
  | 'oauth2_pkce_tiktok_business'
  | 'oauth2_pkce_tiktok_social';

export type McpReadinessState =
  | 'READY_FIXTURE'
  | 'READY_LIVE'
  | 'NOT_CONFIGURED'
  | 'BLOCKED_EXTERNAL'
  | 'DISABLED';

export interface OfficialMcpProfileSpec {
  profile: McpEndpointProfile;
  provider: string | null;
  label: string;
  canonicalEndpoints: readonly string[];
  allowedAuthModes: readonly McpAuthMode[];
  requiredScopes: readonly string[];
  pkceMethod: 'S256' | null;
  requiresClientRegistration: boolean;
  requiresAppReviewForExternalTenants: boolean;
  authorizationMetadataUrl: string | null;
  protectedResourceMetadataUrl: string | null;
  authorizationEndpoint: string | null;
  tokenEndpoint: string | null;
  clientRegistrationEndpoint: string | null;
  discoveryTool: McpProviderReadOnlyTool;
  dailyReportTool: McpProviderReadOnlyTool | null;
  allowedTools: readonly McpProviderReadOnlyTool[];
  liveVerificationNote: string;
}

export const OFFICIAL_MCP_PROFILE_SPECS: Record<McpEndpointProfile, OfficialMcpProfileSpec> = {
  adport_mcp: {
    profile: 'adport_mcp',
    provider: null,
    label: 'Adport Approved MCP',
    canonicalEndpoints: [],
    allowedAuthModes: ['none', 'bearer_env'],
    requiredScopes: ['tools:read'],
    pkceMethod: null,
    requiresClientRegistration: false,
    requiresAppReviewForExternalTenants: false,
    authorizationMetadataUrl: null,
    protectedResourceMetadataUrl: null,
    authorizationEndpoint: null,
    tokenEndpoint: null,
    clientRegistrationEndpoint: null,
    discoveryTool: 'accounts_list',
    dailyReportTool: 'report',
    allowedTools: MCP_READ_ONLY_TOOLS,
    liveVerificationNote: 'Application-hosted MCP boundary verified via deterministic local/in-memory transport.',
  },
  meta_ads_official_mcp: {
    profile: 'meta_ads_official_mcp',
    provider: 'meta',
    label: 'Meta Ads Official MCP',
    canonicalEndpoints: ['https://mcp.facebook.com/ads'],
    allowedAuthModes: ['oauth2_pkce_meta_ads', 'bearer_env'],
    requiredScopes: ['ads_mcp_management', 'ads_read'],
    pkceMethod: 'S256',
    requiresClientRegistration: false,
    requiresAppReviewForExternalTenants: true,
    authorizationMetadataUrl: null,
    protectedResourceMetadataUrl: null,
    authorizationEndpoint: `https://www.facebook.com/${META_GRAPH_API_VERSION}/dialog/oauth`,
    tokenEndpoint: `https://graph.facebook.com/${META_GRAPH_API_VERSION}/oauth/access_token`,
    clientRegistrationEndpoint: null,
    discoveryTool: 'ads_get_ad_accounts',
    dailyReportTool: 'ads_get_ad_entities',
    allowedTools: META_ADS_OFFICIAL_READ_ONLY_TOOLS,
    liveVerificationNote:
      'Requires Meta developer app with Ads MCP use case, ads_mcp_management + ads_read approval, and employee system-user or Facebook Login for Business OAuth token; live upstream verification is blocked externally without owner-approved credentials.',
  },
  tiktok_business_official_mcp: {
    profile: 'tiktok_business_official_mcp',
    provider: 'tiktok',
    label: 'TikTok for Business Official MCP',
    canonicalEndpoints: [
      'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
      'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat',
    ],
    allowedAuthModes: ['oauth2_pkce_tiktok_business', 'bearer_env'],
    requiredScopes: ['mcp:tt4b'],
    pkceMethod: 'S256',
    requiresClientRegistration: true,
    requiresAppReviewForExternalTenants: false,
    authorizationMetadataUrl: 'https://business-api.tiktok.com/open_mcp/{server}/oauth/.well-known/openid-configuration/',
    protectedResourceMetadataUrl: 'https://business-api.tiktok.com/.well-known/oauth-protected-resource/open_mcp/{server}/',
    authorizationEndpoint: 'https://business-api.tiktok.com/portal/mcp-tt4b-authorize/',
    tokenEndpoint: 'https://business-api.tiktok.com/open_mcp/{server}/oauth/token/',
    clientRegistrationEndpoint: 'https://business-api.tiktok.com/open_mcp/{server}/oauth/register/',
    discoveryTool: 'advertiser_info_get',
    dailyReportTool: 'report_integrated_get',
    allowedTools: TIKTOK_BUSINESS_OFFICIAL_READ_ONLY_TOOLS,
    liveVerificationNote:
      'Requires TikTok for Business OAuth 2.0 + S256 PKCE via CIMD or DCR (scope mcp:tt4b, 30-day authorization lifespan) or authorized server token; live upstream verification is blocked externally without owner-approved TikTok Business authorization.',
  },
  google_ads_official: {
    profile: 'google_ads_official',
    provider: 'google',
    label: 'Official Google Ads MCP',
    canonicalEndpoints: [],
    allowedAuthModes: ['bearer_env'],
    requiredScopes: [],
    pkceMethod: null,
    requiresClientRegistration: false,
    requiresAppReviewForExternalTenants: false,
    authorizationMetadataUrl: null,
    protectedResourceMetadataUrl: null,
    authorizationEndpoint: null,
    tokenEndpoint: null,
    clientRegistrationEndpoint: null,
    discoveryTool: 'customers_list_accessible_customers',
    dailyReportTool: 'search_search',
    allowedTools: GOOGLE_ADS_MCP_READ_ONLY_TOOLS,
    liveVerificationNote:
      'Requires the pinned official googleads/google-ads-mcp server (c4fd32e9, v0.0.6, Apache-2.0) deployed locally or over Streamable HTTP with approved Google Ads OAuth/ADC access, a current Google Cloud project access level, and owner-authorized customer IDs; live upstream verification is blocked externally.',
  },
  tiktok_social_official_mcp: {
    profile: 'tiktok_social_official_mcp',
    provider: 'tiktok_social',
    label: 'TikTok Social Official MCP',
    canonicalEndpoints: ['https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social'],
    allowedAuthModes: ['oauth2_pkce_tiktok_social', 'bearer_env'],
    requiredScopes: [],
    pkceMethod: 'S256',
    requiresClientRegistration: true,
    requiresAppReviewForExternalTenants: false,
    authorizationMetadataUrl: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/.well-known/openid-configuration/',
    protectedResourceMetadataUrl: 'https://business-api.tiktok.com/.well-known/oauth-protected-resource/open_mcp/tt-ads-mcp-organic-social/',
    authorizationEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/tiktok/authorize/',
    tokenEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/tiktok/token/',
    clientRegistrationEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/tiktok/register/',
    discoveryTool: 'account_user_get',
    dailyReportTool: null,
    allowedTools: TIKTOK_SOCIAL_OFFICIAL_READ_ONLY_TOOLS,
    liveVerificationNote:
      'Requires TikTok Social MCP OAuth 2.0 + S256 PKCE via DCR (1-year authorization lifespan, organic read-only tools only; publishing unsupported via standard MCP auth); live upstream verification is blocked externally without owner-approved TikTok Social account authorization.',
  },
};

const PROFILE_TOOL_SETS: Record<McpEndpointProfile, ReadonlySet<string>> = {
  adport_mcp: new Set(MCP_READ_ONLY_TOOLS),
  meta_ads_official_mcp: new Set(META_ADS_OFFICIAL_READ_ONLY_TOOLS),
  tiktok_business_official_mcp: new Set(TIKTOK_BUSINESS_OFFICIAL_READ_ONLY_TOOLS),
  tiktok_social_official_mcp: new Set(TIKTOK_SOCIAL_OFFICIAL_READ_ONLY_TOOLS),
  google_ads_official: new Set(GOOGLE_ADS_MCP_READ_ONLY_TOOLS),
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENDPOINT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const GOOGLE_CUSTOMER_PATTERN = /^(?:customers\/)?(?:[0-9]{1,15}|[0-9]{3}-[0-9]{3}-[0-9]{4})$/;
const ASSET_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const ENV_NAME_PATTERN = /^[A-Z][A-Z0-9_]{1,127}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
const STATE_PATTERN = /^[A-Za-z0-9._~-]{16,256}$/;

export { McpOperationalError, type McpOperationalErrorCode } from './mcp-errors';

export interface ApprovedMcpAuthConfig {
  mode: McpAuthMode;
  clientIdEnvVar?: string;
  redirectUriEnvVar?: string;
  grantedScopes: readonly string[];
  liveVerified: boolean;
}

export interface ApprovedMcpEndpoint {
  id: string;
  label: string;
  url: string;
  organizationId: string;
  profile: McpEndpointProfile;
  provider?: string;
  enabled: boolean;
  allowedTools: readonly McpProviderReadOnlyTool[];
  allowedAccountIds: readonly string[];
  tokenEnvVar?: string;
  loginCustomerId?: string;
  auth: ApprovedMcpAuthConfig;
  provenance: 'mcp_fixture' | 'mcp_live';
}

export interface McpEndpointReadinessReport {
  state: McpReadinessState;
  code: 'OK' | 'ENDPOINT_DISABLED' | 'NOT_CONFIGURED' | 'BLOCKED_EXTERNAL';
  blockers: string[];
  missingConfigCount: number;
  missingScopes: string[];
  authMode: McpAuthMode;
  pkceRequired: boolean;
  canonicalEndpointMatched: boolean;
  liveVerified: boolean;
}

export interface ApprovedMcpEndpointSummary {
  id: string;
  label: string;
  origin: string;
  profile: McpEndpointProfile;
  provider: string | null;
  enabled: boolean;
  allowedTools: McpProviderReadOnlyTool[];
  allowedAccountCount: number;
  credentialConfigured: boolean;
  provenance: 'mcp_fixture' | 'mcp_live';
  readiness: McpEndpointReadinessReport;
}

export interface McpScopedAccount {
  provider: string;
  assetId: string;
  canonicalAssetId: string;
  name: string;
  currency: string | null;
  timezone: string | null;
  status: string | null;
}

export interface McpDiscoveryResult {
  endpointId: string;
  label: string;
  profile: McpEndpointProfile;
  provenance: 'mcp_fixture' | 'mcp_live';
  server: { name: string; version: string } | null;
  allowedTools: McpProviderReadOnlyTool[];
  availableAllowedTools: McpProviderReadOnlyTool[];
  ignoredUnapprovedToolCount: number;
  accounts: McpScopedAccount[];
  unscopedAccountCount: number;
}

export interface McpWorkerDailyReadRow {
  tenantId: string;
  connectionId: string;
  provider: string;
  accountId: string;
  sourceDate: string;
  sourceTimezone: string;
  currency: string;
  spend: string | null;
  impressions: string | null;
  clicks: string | null;
  platformConversions: string | null;
  platformValue: string | null;
}

export interface McpWorkerReadMappingResult {
  endpointId: string;
  profile: McpEndpointProfile;
  provenance: 'mcp_fixture' | 'mcp_live';
  server: { name: string; version: string } | null;
  account: McpScopedAccount;
  day: string;
  rows: McpWorkerDailyReadRow[];
  truncated: boolean;
}

export interface OfficialMcpPkceAuthorizationPlan {
  endpointId: string;
  profile: McpEndpointProfile;
  provider: string;
  resource: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  authorizationMetadataUrl: string | null;
  protectedResourceMetadataUrl: string | null;
  clientRegistrationEndpoint: string | null;
  redirectUri: string;
  scopes: string[];
  codeChallengeMethod: 'S256';
  authorizationUrl: string;
}

const authConfigSchema = z.object({
  mode: z.enum([
    'none',
    'bearer_env',
    'oauth2_pkce_meta_ads',
    'oauth2_pkce_tiktok_business',
    'oauth2_pkce_tiktok_social',
  ]),
  clientIdEnvVar: z.string().regex(ENV_NAME_PATTERN).optional(),
  redirectUriEnvVar: z.string().regex(ENV_NAME_PATTERN).optional(),
  grantedScopes: z.array(z.string().trim().min(1).max(64)).max(32).default([]),
  liveVerified: z.boolean().default(false),
}).strict();

const endpointEntrySchema = z.object({
  id: z.string().regex(ENDPOINT_ID_PATTERN),
  label: z.string().trim().min(1).max(120),
  url: z.string().trim().min(1).max(2048),
  organizationId: z.string().regex(UUID_PATTERN),
  profile: z.enum(OFFICIAL_MCP_PROFILES).default('adport_mcp'),
  provider: z.string().regex(PROVIDER_PATTERN).optional(),
  enabled: z.boolean().default(true),
  allowedTools: z.array(z.string().min(1).max(64)).min(1).max(32),
  allowedAccountIds: z.array(z.string().refine(id => ASSET_ID_PATTERN.test(id) || GOOGLE_CUSTOMER_PATTERN.test(id))).max(500).default([]),
  tokenEnvVar: z.string().regex(ENV_NAME_PATTERN).optional(),
  loginCustomerId: z.string().trim().regex(/^(?:customers\/)?\d{1,3}(?:-?\d{1,4}){0,4}$/).optional(),
  auth: authConfigSchema.optional(),
  provenance: z.enum(['mcp_fixture', 'mcp_live']).default('mcp_live'),
}).strict();

const rawAccountSchema = z.object({
  provider: z.string().regex(PROVIDER_PATTERN),
  id: z.string().regex(ASSET_ID_PATTERN),
  name: z.string().trim().min(1).max(200),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  status: z.string().trim().min(1).max(64).optional(),
});

const accountsPayloadSchema = z.object({
  accounts: z.array(rawAccountSchema),
  errors: z.array(z.object({ provider: z.string(), message: z.string() })).optional(),
});

const metaOfficialAccountSchema = z.object({
  id: z.string().regex(ASSET_ID_PATTERN),
  account_id: z.string().regex(ASSET_ID_PATTERN).optional(),
  name: z.string().trim().min(1).max(200),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  timezone_name: z.string().trim().min(1).max(100).optional(),
  account_status: z.union([z.string(), z.number()]).optional(),
});

const metaOfficialAccountsPayloadSchema = z.object({
  data: z.array(metaOfficialAccountSchema),
});

const tiktokBusinessAdvertiserSchema = z.object({
  advertiser_id: z.string().regex(ASSET_ID_PATTERN),
  name: z.string().trim().min(1).max(200).optional(),
  advertiser_name: z.string().trim().min(1).max(200).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  display_timezone: z.string().trim().min(1).max(100).optional(),
  status: z.string().trim().min(1).max(64).optional(),
});

const tiktokBusinessAccountsPayloadSchema = z.object({
  data: z.object({
    list: z.array(tiktokBusinessAdvertiserSchema),
  }),
});

const tiktokSocialAccountSchema = z.object({
  business_id: z.string().regex(ASSET_ID_PATTERN),
  display_name: z.string().trim().min(1).max(200).optional(),
  username: z.string().trim().min(1).max(200).optional(),
  status: z.string().trim().min(1).max(64).optional(),
});

const tiktokSocialAccountPayloadSchema = z.object({
  data: tiktokSocialAccountSchema,
});

const reportRowSchema = z.object({
  provider: z.string().regex(PROVIDER_PATTERN),
  accountId: z.string().regex(ASSET_ID_PATTERN),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  date: z.string().regex(DATE_PATTERN).optional(),
  entity: z.object({
    level: z.enum(['account', 'campaign', 'ad_group', 'ad']),
    id: z.string().min(1).max(128),
    name: z.string().min(1).max(256),
    status: z.string().optional(),
  }),
  metrics: z.object({
    spend: z.number().finite().nonnegative().nullable().optional(),
    impressions: z.number().int().nonnegative().nullable().optional(),
    clicks: z.number().int().nonnegative().nullable().optional(),
    conversions: z.number().finite().nonnegative().nullable().optional(),
    conversion_value: z.number().finite().nonnegative().nullable().optional(),
  }),
});

const reportPayloadSchema = z.object({
  rows: z.array(reportRowSchema),
  truncated: z.boolean().optional(),
  errors: z.array(z.object({ provider: z.string(), message: z.string() })).optional(),
});

const numericMetricSchema = z.union([
  z.number().finite().nonnegative(),
  z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number),
]).nullable().optional();

const metaOfficialReportRowSchema = z.object({
  account_id: z.string().regex(ASSET_ID_PATTERN),
  account_currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  date_start: z.string().regex(DATE_PATTERN),
  date_stop: z.string().regex(DATE_PATTERN).optional(),
  spend: numericMetricSchema,
  impressions: numericMetricSchema,
  clicks: numericMetricSchema,
  conversions: numericMetricSchema,
  conversion_value: numericMetricSchema,
});

const metaOfficialReportPayloadSchema = z.object({
  data: z.array(metaOfficialReportRowSchema),
  truncated: z.boolean().optional(),
});

const tiktokBusinessReportRowSchema = z.object({
  dimensions: z.object({
    advertiser_id: z.string().regex(ASSET_ID_PATTERN),
    stat_time_day: z.string().min(10).max(32),
  }),
  metrics: z.object({
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    spend: numericMetricSchema,
    impressions: numericMetricSchema,
    clicks: numericMetricSchema,
    conversion: numericMetricSchema,
    total_complete_payment_rate_value: numericMetricSchema,
    conversion_value: numericMetricSchema,
  }),
});

const tiktokBusinessReportPayloadSchema = z.object({
  data: z.object({
    list: z.array(tiktokBusinessReportRowSchema),
    page_info: z.object({
      page: z.number().int().positive().optional(),
      total_page: z.number().int().nonnegative().optional(),
    }).optional(),
  }),
});

function isLoopbackHost(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

function normalizeEndpointUrl(url: URL): string {
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  return `${url.origin}${pathname === '/' ? '' : pathname}`;
}

function validateApprovedEndpointUrl(rawUrl: string): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(rawUrl);
  } catch {
    throw new McpOperationalError('INVALID_ENDPOINT_URL', 'Approved MCP endpoint URL is invalid.', 500);
  }
  const loopback = isLoopbackHost(endpoint.hostname);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && loopback)) {
    throw new McpOperationalError('INVALID_ENDPOINT_URL', 'Approved MCP endpoints must use HTTPS unless targeting local loopback HTTP.', 500);
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new McpOperationalError('INVALID_ENDPOINT_URL', 'Approved MCP endpoints must not embed credentials, query parameters, or fragments.', 500);
  }
  return endpoint;
}

function matchesOfficialEndpointIdentity(profile: McpEndpointProfile, url: URL): boolean {
  const spec = OFFICIAL_MCP_PROFILE_SPECS[profile];
  if (!spec.canonicalEndpoints.length) return true;
  const normalized = normalizeEndpointUrl(url);
  return spec.canonicalEndpoints.some(canonical => normalizeEndpointUrl(new URL(canonical)) === normalized);
}

function assertEndpointIdentityMatchesProfile(
  profile: McpEndpointProfile,
  url: URL,
  provenance: 'mcp_fixture' | 'mcp_live',
): void {
  const spec = OFFICIAL_MCP_PROFILE_SPECS[profile];
  if (provenance === 'mcp_fixture' && !isLoopbackHost(url.hostname)) {
    throw new McpOperationalError('ENDPOINT_IDENTITY_MISMATCH', 'MCP fixtures require a loopback endpoint.', 500);
  }
  if (!spec.canonicalEndpoints.length) return;
  if (matchesOfficialEndpointIdentity(profile, url)) return;
  // Fixtures are only allowed on local loopback HTTP/HTTPS transports.
  if (provenance === 'mcp_fixture' && isLoopbackHost(url.hostname)) return;
  throw new McpOperationalError(
    'ENDPOINT_IDENTITY_MISMATCH',
    `Endpoint URL ${normalizeEndpointUrl(url)} does not match the official ${spec.label} endpoint identity (${spec.canonicalEndpoints.join(' or ')}).`,
    500,
  );
}

function assertValidCalendarDay(value: string): string {
  if (!DATE_PATTERN.test(value)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'Expected a YYYY-MM-DD calendar day.', 400);
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'Invalid calendar day.', 400);
  }
  return value;
}

function normalizeIanaTimezone(value: string): string | null {
  if (!value || /^[+-]/.test(value)) return null;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function assertValidIanaTimezone(value: string): string {
  const normalized = normalizeIanaTimezone(value);
  if (!normalized) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'A valid IANA timezone is required.', 400);
  }
  return normalized;
}

function isApprovedReadOnlyToolForProfile(profile: McpEndpointProfile, name: string): name is McpProviderReadOnlyTool {
  return PROFILE_TOOL_SETS[profile].has(name);
}

function defaultAuthConfig(profile: McpEndpointProfile, tokenEnvVar?: string): ApprovedMcpAuthConfig {
  if (profile === 'google_ads_official') {
    return { mode: 'bearer_env', grantedScopes: [], liveVerified: false };
  }
  if (profile === 'adport_mcp') {
    return {
      mode: tokenEnvVar ? 'bearer_env' : 'none',
      grantedScopes: ['tools:read'],
      liveVerified: false,
    };
  }
  if (profile === 'meta_ads_official_mcp') {
    return {
      mode: tokenEnvVar ? 'bearer_env' : 'oauth2_pkce_meta_ads',
      grantedScopes: [],
      liveVerified: false,
    };
  }
  if (profile === 'tiktok_business_official_mcp') {
    return {
      mode: tokenEnvVar ? 'bearer_env' : 'oauth2_pkce_tiktok_business',
      grantedScopes: [],
      liveVerified: false,
    };
  }
  return {
    mode: tokenEnvVar ? 'bearer_env' : 'oauth2_pkce_tiktok_social',
    grantedScopes: [],
    liveVerified: false,
  };
}

function validateRedirectUriForOfficialOAuth(rawUri: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUri);
  } catch {
    throw new McpOperationalError('INVALID_CONFIG', 'Configured MCP OAuth redirect URI is invalid.', 500);
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new McpOperationalError('INVALID_CONFIG', 'Configured MCP OAuth redirect URI must not include credentials or fragments.', 500);
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))) {
    throw new McpOperationalError('INVALID_CONFIG', 'Configured MCP OAuth redirect URI must use HTTPS or loopback HTTP.', 500);
  }
  return parsed.toString();
}

function resolveTikTokServerSegment(endpoint: ApprovedMcpEndpoint): string {
  const parsed = validateApprovedEndpointUrl(endpoint.url);
  if (parsed.pathname.includes('tt-ads-mcp-flat')) return 'tt-ads-mcp-flat';
  if (parsed.pathname.includes('tt-ads-mcp-organic-social')) return 'tt-ads-mcp-organic-social';
  return 'tt-ads-mcp-layer';
}

function resolveProfileEndpointTemplate(template: string | null, endpoint: ApprovedMcpEndpoint): string | null {
  if (!template) return null;
  if (!template.includes('{server}')) return template;
  return template.replaceAll('{server}', resolveTikTokServerSegment(endpoint));
}

export function listOfficialMcpProviderMethods(): OfficialMcpProfileSpec[] {
  return OFFICIAL_MCP_PROFILES
    .filter(profile => profile !== 'adport_mcp')
    .map(profile => ({
      ...OFFICIAL_MCP_PROFILE_SPECS[profile],
      canonicalEndpoints: [...OFFICIAL_MCP_PROFILE_SPECS[profile].canonicalEndpoints],
      allowedAuthModes: [...OFFICIAL_MCP_PROFILE_SPECS[profile].allowedAuthModes],
      requiredScopes: [...OFFICIAL_MCP_PROFILE_SPECS[profile].requiredScopes],
      allowedTools: [...OFFICIAL_MCP_PROFILE_SPECS[profile].allowedTools],
    }));
}

/**
 * Evaluate fail-closed configuration and external verification readiness for an approved
 * MCP endpoint without attempting any unapproved network calls.
 */
export function evaluateApprovedMcpEndpointReadiness(
  endpoint: ApprovedMcpEndpoint,
  envLookup: Record<string, string | undefined> = process.env,
): McpEndpointReadinessReport {
  const spec = OFFICIAL_MCP_PROFILE_SPECS[endpoint.profile];
  const parsedUrl = validateApprovedEndpointUrl(endpoint.url);
  const canonicalEndpointMatched = matchesOfficialEndpointIdentity(endpoint.profile, parsedUrl);
  const pkceRequired = endpoint.auth.mode.startsWith('oauth2_pkce_');
  const missingConfigEnvVars: string[] = [];
  const blockers: string[] = [];

  if (!endpoint.enabled) {
    return {
      state: 'DISABLED',
      code: 'ENDPOINT_DISABLED',
      blockers: ['Approved MCP endpoint is disabled.'],
      missingConfigCount: 0,
      missingScopes: [],
      authMode: endpoint.auth.mode,
      pkceRequired,
      canonicalEndpointMatched,
      liveVerified: endpoint.auth.liveVerified,
    };
  }

  if (endpoint.allowedAccountIds.length === 0) {
    blockers.push('No approved account scope is configured for this endpoint.');
  }

  if (endpoint.tokenEnvVar && !envLookup[endpoint.tokenEnvVar]?.trim()) {
    missingConfigEnvVars.push(endpoint.tokenEnvVar);
    blockers.push('Required server-side MCP credential is not configured.');
  }

  if (pkceRequired) {
    if (!endpoint.auth.clientIdEnvVar) {
      blockers.push('OAuth clientIdEnvVar must be configured for PKCE authorization.');
    } else if (!envLookup[endpoint.auth.clientIdEnvVar]?.trim()) {
      missingConfigEnvVars.push(endpoint.auth.clientIdEnvVar);
      blockers.push('Required OAuth client ID environment variable is missing.');
    }

    if (!endpoint.auth.redirectUriEnvVar) {
      blockers.push('OAuth redirectUriEnvVar must be configured for PKCE authorization.');
    } else {
      const rawRedirect = envLookup[endpoint.auth.redirectUriEnvVar]?.trim();
      if (!rawRedirect) {
        missingConfigEnvVars.push(endpoint.auth.redirectUriEnvVar);
        blockers.push('Required OAuth redirect URI environment variable is missing.');
      } else {
        validateRedirectUriForOfficialOAuth(rawRedirect);
      }
    }
  }

  const missingScopes = endpoint.profile === 'adport_mcp'
    ? []
    : spec.requiredScopes.filter(scope => !endpoint.auth.grantedScopes.includes(scope));

  if (endpoint.profile !== 'adport_mcp' && !endpoint.tokenEnvVar && !pkceRequired) {
    blockers.push(`Official ${spec.label} requires explicit OAuth PKCE or server-side bearer token configuration.`);
  }

  if (missingConfigEnvVars.length > 0 || blockers.length > 0) {
    return {
      state: 'NOT_CONFIGURED',
      code: 'NOT_CONFIGURED',
      blockers,
      missingConfigCount: missingConfigEnvVars.length,
      missingScopes,
      authMode: endpoint.auth.mode,
      pkceRequired,
      canonicalEndpointMatched,
      liveVerified: endpoint.auth.liveVerified,
    };
  }

  if (endpoint.provenance === 'mcp_fixture') {
    if (missingScopes.length > 0) {
      return {
        state: 'NOT_CONFIGURED',
        code: 'NOT_CONFIGURED',
        blockers: [`Missing required scopes for ${spec.label}: ${missingScopes.join(', ')}.`],
        missingConfigCount: 0,
        missingScopes,
        authMode: endpoint.auth.mode,
        pkceRequired,
        canonicalEndpointMatched,
        liveVerified: false,
      };
    }
    return {
      state: 'READY_FIXTURE',
      code: 'OK',
      blockers: [],
      missingConfigCount: 0,
      missingScopes: [],
      authMode: endpoint.auth.mode,
      pkceRequired,
      canonicalEndpointMatched,
      liveVerified: false,
    };
  }

  if (endpoint.profile !== 'adport_mcp') {
    const externalBlockers: string[] = [];
    if (missingScopes.length > 0) {
      externalBlockers.push(`Required official permissions are not granted: ${missingScopes.join(', ')}.`);
    }
    if (!endpoint.tokenEnvVar) {
      externalBlockers.push(`Interactive ${spec.label} OAuth/PKCE authorization has not issued a server-side access token.`);
    }
    if (!endpoint.auth.liveVerified) {
      externalBlockers.push(spec.liveVerificationNote);
    }
    if (externalBlockers.length > 0) {
      return {
        state: 'BLOCKED_EXTERNAL',
        code: 'BLOCKED_EXTERNAL',
        blockers: externalBlockers,
        missingConfigCount: 0,
        missingScopes,
        authMode: endpoint.auth.mode,
        pkceRequired,
        canonicalEndpointMatched,
        liveVerified: endpoint.auth.liveVerified,
      };
    }
  }

  return {
    state: 'READY_LIVE',
    code: 'OK',
    blockers: [],
    missingConfigCount: 0,
    missingScopes: [],
    authMode: endpoint.auth.mode,
    pkceRequired,
    canonicalEndpointMatched,
    liveVerified: endpoint.auth.liveVerified,
  };
}

export interface BuildOfficialMcpPkcePlanOptions {
  organizationId: string;
  endpointId: string;
  codeVerifier: string;
  state: string;
  rawRegistry?: string;
  envLookup?: Record<string, string | undefined>;
}

/**
 * Build a deterministic, S256 PKCE authorization request plan for an official
 * Meta Ads or TikTok Business/Social MCP endpoint without executing live calls.
 */
export function buildOfficialMcpPkceAuthorizationPlan(
  options: BuildOfficialMcpPkcePlanOptions,
): OfficialMcpPkceAuthorizationPlan {
  if (!PKCE_VERIFIER_PATTERN.test(options.codeVerifier)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'PKCE code_verifier must be 43-128 RFC 7636 unreserved characters.', 400);
  }
  if (!STATE_PATTERN.test(options.state)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'OAuth state must be 16-256 unreserved characters.', 400);
  }
  const endpoint = resolveApprovedMcpEndpoint(options.organizationId, options.endpointId, options.rawRegistry);
  const spec = OFFICIAL_MCP_PROFILE_SPECS[endpoint.profile];
  if (endpoint.profile === 'adport_mcp' || !spec.authorizationEndpoint || !spec.tokenEndpoint) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'PKCE authorization plan is only supported for official external MCP profiles.', 400);
  }
  if (!endpoint.auth.mode.startsWith('oauth2_pkce_')) {
    throw new McpOperationalError('NOT_CONFIGURED', `Endpoint ${endpoint.id} is not configured for OAuth2 PKCE authorization.`, 503);
  }
  const envLookup = options.envLookup ?? process.env;
  const clientId = endpoint.auth.clientIdEnvVar ? envLookup[endpoint.auth.clientIdEnvVar]?.trim() : undefined;
  const rawRedirect = endpoint.auth.redirectUriEnvVar ? envLookup[endpoint.auth.redirectUriEnvVar]?.trim() : undefined;
  if (!clientId || !rawRedirect) {
    throw new McpOperationalError(
      'NOT_CONFIGURED',
      `Official ${spec.label} PKCE client_id and redirect_uri environment variables are not configured.`,
      503,
    );
  }
  const redirectUri = validateRedirectUriForOfficialOAuth(rawRedirect);
  const codeChallenge = createHash('sha256').update(options.codeVerifier).digest('base64url');
  const resource = spec.canonicalEndpoints.includes(normalizeEndpointUrl(validateApprovedEndpointUrl(endpoint.url)))
    ? normalizeEndpointUrl(validateApprovedEndpointUrl(endpoint.url))
    : spec.canonicalEndpoints[0]!;
  const authorizationEndpoint = resolveProfileEndpointTemplate(spec.authorizationEndpoint, endpoint)!;
  const tokenEndpoint = resolveProfileEndpointTemplate(spec.tokenEndpoint, endpoint)!;
  const authorizationUrl = new URL(authorizationEndpoint);
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('client_id', clientId);
  authorizationUrl.searchParams.set('redirect_uri', redirectUri);
  authorizationUrl.searchParams.set('state', options.state);
  authorizationUrl.searchParams.set('code_challenge', codeChallenge);
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  if (spec.requiredScopes.length > 0) {
    authorizationUrl.searchParams.set('scope', spec.requiredScopes.join(' '));
  }
  if (endpoint.profile === 'tiktok_business_official_mcp' || endpoint.profile === 'tiktok_social_official_mcp') {
    authorizationUrl.searchParams.set('resource', resource);
  }

  return {
    endpointId: endpoint.id,
    profile: endpoint.profile,
    provider: spec.provider!,
    resource,
    authorizationEndpoint,
    tokenEndpoint,
    authorizationMetadataUrl: resolveProfileEndpointTemplate(spec.authorizationMetadataUrl, endpoint),
    protectedResourceMetadataUrl: resolveProfileEndpointTemplate(spec.protectedResourceMetadataUrl, endpoint),
    clientRegistrationEndpoint: resolveProfileEndpointTemplate(spec.clientRegistrationEndpoint, endpoint),
    redirectUri,
    scopes: [...spec.requiredScopes],
    codeChallengeMethod: 'S256',
    authorizationUrl: authorizationUrl.toString(),
  };
}

/**
 * Parse the server-side registry of approved MCP endpoints.
 * Any write/unknown tool in config, endpoint identity mismatch, provider mismatch,
 * or duplicate endpoint ID fails closed.
 */
export function parseApprovedMcpRegistry(raw: string | undefined): Map<string, ApprovedMcpEndpoint> {
  const registry = new Map<string, ApprovedMcpEndpoint>();
  if (!raw || !raw.trim()) return registry;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new McpOperationalError('INVALID_CONFIG', 'MARCOM_MCP_ENDPOINT_REGISTRY must be valid JSON.', 500);
  }
  if (!Array.isArray(parsed)) {
    throw new McpOperationalError('INVALID_CONFIG', 'MARCOM_MCP_ENDPOINT_REGISTRY must be a JSON array.', 500);
  }
  for (const item of parsed) {
    const result = endpointEntrySchema.safeParse(item);
    if (!result.success) {
      throw new McpOperationalError('INVALID_CONFIG', 'Invalid entry in MARCOM_MCP_ENDPOINT_REGISTRY.', 500);
    }
    const entry = result.data;
    if (registry.has(entry.id)) {
      throw new McpOperationalError('INVALID_CONFIG', `Duplicate approved MCP endpoint id: ${entry.id}`, 500);
    }
    const parsedUrl = validateApprovedEndpointUrl(entry.url);
    const spec = OFFICIAL_MCP_PROFILE_SPECS[entry.profile];
    assertEndpointIdentityMatchesProfile(entry.profile, parsedUrl, entry.provenance);

    if (spec.provider) {
      if (entry.provider && entry.provider !== spec.provider) {
        throw new McpOperationalError(
          'INVALID_CONFIG',
          `Endpoint ${entry.id} provider (${entry.provider}) does not match profile ${entry.profile} (${spec.provider}).`,
          500,
        );
      }
    }

    const google = entry.profile === 'google_ads_official';
    if ((entry.loginCustomerId && !google) || entry.allowedAccountIds.some(id => !(google ? GOOGLE_CUSTOMER_PATTERN : ASSET_ID_PATTERN).test(id))) {
      throw new McpOperationalError('INVALID_CONFIG', 'Invalid account scope for MCP profile.', 500);
    }
    const auth = entry.auth ?? defaultAuthConfig(entry.profile, entry.tokenEnvVar);
    if (!spec.allowedAuthModes.includes(auth.mode)) {
      throw new McpOperationalError(
        'INVALID_CONFIG',
        `Auth mode ${auth.mode} is not permitted for MCP profile ${entry.profile}.`,
        500,
      );
    }
    if (auth.mode === 'bearer_env' && !entry.tokenEnvVar) {
      throw new McpOperationalError(
        'INVALID_CONFIG',
        `Endpoint ${entry.id} uses bearer_env auth and must declare tokenEnvVar.`,
        500,
      );
    }
    if (entry.provenance === 'mcp_fixture' && auth.liveVerified) {
      throw new McpOperationalError(
        'INVALID_CONFIG',
        `Fixture endpoint ${entry.id} cannot claim liveVerified=true.`,
        500,
      );
    }

    const allowedTools: McpProviderReadOnlyTool[] = [];
    for (const tool of entry.allowedTools) {
      if (!isApprovedReadOnlyToolForProfile(entry.profile, tool)) {
        const scopeLabel = entry.profile === 'adport_mcp'
          ? 'global read-only allowlist'
          : `${entry.profile} read-only allowlist`;
        throw new McpOperationalError(
          'TOOL_NOT_ALLOWLISTED',
          `Configured MCP tool is not in the ${scopeLabel}: ${tool}`,
          500,
        );
      }
      if (!allowedTools.includes(tool)) allowedTools.push(tool);
    }

    registry.set(entry.id, {
      id: entry.id,
      label: entry.label,
      url: entry.url,
      organizationId: entry.organizationId,
      profile: entry.profile,
      provider: spec.provider ?? entry.provider,
      enabled: entry.enabled,
      allowedTools,
      allowedAccountIds: [...new Set(entry.allowedAccountIds)],
      tokenEnvVar: entry.tokenEnvVar,
      loginCustomerId: entry.loginCustomerId ? cleanGoogleAdsCustomerId(entry.loginCustomerId) : undefined,
      auth: {
        mode: auth.mode,
        clientIdEnvVar: auth.clientIdEnvVar,
        redirectUriEnvVar: auth.redirectUriEnvVar,
        grantedScopes: [...new Set(auth.grantedScopes)],
        liveVerified: auth.liveVerified,
      },
      provenance: entry.provenance,
    });
  }
  return registry;
}

export function listApprovedMcpEndpointsForOrganization(
  organizationId: string,
  rawRegistry = process.env.MARCOM_MCP_ENDPOINT_REGISTRY,
  envLookup: Record<string, string | undefined> = process.env,
): ApprovedMcpEndpointSummary[] {
  const registry = parseApprovedMcpRegistry(rawRegistry);
  const summaries: ApprovedMcpEndpointSummary[] = [];
  for (const endpoint of registry.values()) {
    if (endpoint.organizationId !== organizationId) continue;
    const parsedUrl = validateApprovedEndpointUrl(endpoint.url);
    const credentialConfigured = !endpoint.tokenEnvVar || Boolean(envLookup[endpoint.tokenEnvVar]?.trim());
    const readiness = evaluateApprovedMcpEndpointReadiness(endpoint, envLookup);
    summaries.push({
      id: endpoint.id,
      label: endpoint.label,
      origin: parsedUrl.origin,
      profile: endpoint.profile,
      provider: endpoint.provider ?? null,
      enabled: endpoint.enabled,
      allowedTools: [...endpoint.allowedTools],
      allowedAccountCount: endpoint.allowedAccountIds.length,
      credentialConfigured,
      provenance: endpoint.provenance,
      readiness,
    });
  }
  return summaries;
}

export function resolveApprovedMcpEndpoint(
  organizationId: string,
  endpointId: string,
  rawRegistry = process.env.MARCOM_MCP_ENDPOINT_REGISTRY,
): ApprovedMcpEndpoint {
  if (!ENDPOINT_ID_PATTERN.test(endpointId)) {
    throw new McpOperationalError('UNKNOWN_ENDPOINT', 'Invalid approved MCP endpoint identifier.', 400);
  }
  const registry = parseApprovedMcpRegistry(rawRegistry);
  const endpoint = registry.get(endpointId);
  if (!endpoint) {
    throw new McpOperationalError('UNKNOWN_ENDPOINT', 'Approved MCP endpoint was not found.', 404);
  }
  if (endpoint.organizationId !== organizationId) {
    throw new McpOperationalError('ORGANIZATION_SCOPE_DENIED', 'Approved MCP endpoint is not authorized for this workspace.', 403);
  }
  if (!endpoint.enabled) {
    throw new McpOperationalError('ENDPOINT_DISABLED', 'Approved MCP endpoint is disabled.', 403);
  }
  return endpoint;
}

export function assertMcpToolAllowed(endpoint: ApprovedMcpEndpoint, tool: string): McpProviderReadOnlyTool {
  if (!isApprovedReadOnlyToolForProfile(endpoint.profile, tool) || !endpoint.allowedTools.includes(tool)) {
    throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', `MCP tool is not approved for read execution on this endpoint: ${tool}`, 403);
  }
  return tool;
}

function canonicalAccountId(provider: string, value: string): string {
  let id = value.trim();
  if (provider === 'google') id = id.replace(/^customers\//, '').replaceAll('-', '');
  if (provider === 'meta') id = id.replace(/^act_/, '');
  if (['google', 'meta', 'tiktok', 'apple', 'microsoft', 'pinterest', 'linkedin'].includes(provider) && /^\d+$/.test(id)) {
    id = id.replace(/^0+(?=\d)/, '');
  }
  return id;
}

function accountMatchesAllowedScope(provider: string, accountId: string, allowedIds: readonly string[]): boolean {
  const canonical = canonicalAccountId(provider, accountId);
  return allowedIds.some(allowed => canonicalAccountId(provider, allowed) === canonical);
}

export function assertAccountInEndpointScope(endpoint: ApprovedMcpEndpoint, provider: string, accountId: string): void {
  if (endpoint.provider && endpoint.provider !== provider) {
    throw new McpOperationalError('ASSET_SCOPE_DENIED', `Provider ${provider} is outside this endpoint's approved scope.`, 403);
  }
  if (!endpoint.allowedAccountIds.length || !accountMatchesAllowedScope(provider, accountId, endpoint.allowedAccountIds)) {
    throw new McpOperationalError('ASSET_SCOPE_DENIED', `Account ${accountId} is outside the approved asset scope for this endpoint.`, 403);
  }
}

function assertEndpointReadyForExecution(
  endpoint: ApprovedMcpEndpoint,
  envLookup: Record<string, string | undefined>,
): void {
  const readiness = evaluateApprovedMcpEndpointReadiness(endpoint, envLookup);
  if (readiness.state === 'READY_FIXTURE' || readiness.state === 'READY_LIVE') return;
  if (readiness.state === 'DISABLED') {
    throw new McpOperationalError('ENDPOINT_DISABLED', readiness.blockers[0] ?? 'Approved MCP endpoint is disabled.', 403);
  }
  if (readiness.state === 'NOT_CONFIGURED') {
    if (
      endpoint.profile === 'adport_mcp'
      && endpoint.tokenEnvVar
      && !envLookup[endpoint.tokenEnvVar]?.trim()
      && readiness.blockers.length === 1
    ) {
      throw new McpOperationalError(
        'MISSING_CREDENTIAL',
        'Required server-side MCP credential is not configured.',
        503,
      );
    }
    throw new McpOperationalError(
      'NOT_CONFIGURED',
      readiness.blockers.join(' ') || 'Approved MCP endpoint is not configured.',
      503,
    );
  }
  throw new McpOperationalError(
    'BLOCKED_EXTERNAL',
    readiness.blockers.join(' ') || 'Approved MCP endpoint is blocked on external provider authorization.',
    503,
  );
}

function resolveEndpointAccessToken(
  endpoint: ApprovedMcpEndpoint,
  envLookup: Record<string, string | undefined>,
): string | undefined {
  if (!endpoint.tokenEnvVar) return undefined;
  const token = envLookup[endpoint.tokenEnvVar]?.trim();
  if (!token) {
    throw new McpOperationalError('MISSING_CREDENTIAL', `Required server-side MCP credential is not configured (${endpoint.tokenEnvVar}).`, 503);
  }
  return token;
}

function createEndpointTransport(
  endpoint: ApprovedMcpEndpoint,
  envLookup: Record<string, string | undefined>,
  transportFactory?: (endpoint: ApprovedMcpEndpoint, accessToken?: string) => Transport,
): Transport {
  const parsedUrl = validateApprovedEndpointUrl(endpoint.url);
  assertEndpointIdentityMatchesProfile(endpoint.profile, parsedUrl, endpoint.provenance);
  const accessToken = resolveEndpointAccessToken(endpoint, envLookup);
  if (transportFactory) return transportFactory(endpoint, accessToken);
  return createMcpHttpTransport(endpoint.url, accessToken);
}

function extractStructuredPayload(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  if (!Array.isArray(result.content)) return undefined;
  const textBlocks = result.content.filter((block): block is { type: 'text'; text: string } =>
    typeof block === 'object' && block !== null && block.type === 'text' && typeof (block as { text?: unknown }).text === 'string',
  );
  if (textBlocks.length !== 1) return undefined;
  try {
    return JSON.parse(textBlocks[0]!.text);
  } catch {
    return undefined;
  }
}

function normalizeReadOnlyToolIntersection(
  endpoint: ApprovedMcpEndpoint,
  discoveredTools: readonly string[],
): { availableAllowedTools: McpProviderReadOnlyTool[]; ignoredUnapprovedToolCount: number } {
  const endpointAllowed = new Set<string>(endpoint.allowedTools);
  const availableAllowedTools: McpProviderReadOnlyTool[] = [];
  let ignoredUnapprovedToolCount = 0;
  for (const name of discoveredTools) {
    if (isApprovedReadOnlyToolForProfile(endpoint.profile, name) && endpointAllowed.has(name)) {
      if (!availableAllowedTools.includes(name)) availableAllowedTools.push(name);
    } else {
      ignoredUnapprovedToolCount += 1;
    }
  }
  return { availableAllowedTools, ignoredUnapprovedToolCount };
}

function formatMetricDecimal(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value) || value < 0) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'MCP report returned an invalid monetary or metric amount.', 502);
  }
  const formatted = Number.isInteger(value) ? String(value) : value.toFixed(6).replace(/\.?0+$/, '');
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(formatted)) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'MCP report metric exceeds supported precision.', 502);
  }
  return formatted;
}

function formatMetricInteger(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'MCP report returned an invalid integer count.', 502);
  }
  return String(value);
}

function buildDiscoveryToolInvocation(endpoint: ApprovedMcpEndpoint): {
  tool: McpProviderReadOnlyTool;
  args: Record<string, unknown>;
} {
  if (endpoint.profile === 'meta_ads_official_mcp') {
    return { tool: 'ads_get_ad_accounts', args: {} };
  }
  if (endpoint.profile === 'tiktok_business_official_mcp') {
    return {
      tool: 'advertiser_info_get',
      args: {
        advertiser_ids: [...endpoint.allowedAccountIds],
        fields: ['advertiser_id', 'name', 'currency', 'timezone', 'display_timezone', 'status'],
      },
    };
  }
  if (endpoint.profile === 'tiktok_social_official_mcp') {
    return {
      tool: 'account_user_get',
      args: {
        business_id: endpoint.allowedAccountIds[0],
      },
    };
  }
  return {
    tool: 'accounts_list',
    args: endpoint.provider ? { provider: endpoint.provider } : {},
  };
}

interface NormalizedRawAccount {
  provider: string;
  id: string;
  name: string;
  currency?: string;
  timezone?: string;
  status?: string;
}

function parseDiscoveredAccountsPayload(
  endpoint: ApprovedMcpEndpoint,
  payload: unknown,
): NormalizedRawAccount[] {
  if (endpoint.profile === 'meta_ads_official_mcp') {
    const parsed = metaOfficialAccountsPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Meta Ads official MCP returned an unrecognized ad accounts payload.', 502);
    }
    return parsed.data.data.map(account => ({
      provider: 'meta',
      id: account.id,
      name: account.name,
      currency: account.currency,
      timezone: account.timezone_name,
      status: account.account_status !== undefined ? String(account.account_status) : undefined,
    }));
  }
  if (endpoint.profile === 'tiktok_business_official_mcp') {
    const parsed = tiktokBusinessAccountsPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'TikTok Business official MCP returned an unrecognized advertiser payload.', 502);
    }
    return parsed.data.data.list.map(advertiser => ({
      provider: 'tiktok',
      id: advertiser.advertiser_id,
      name: advertiser.name ?? advertiser.advertiser_name ?? advertiser.advertiser_id,
      currency: advertiser.currency,
      timezone: advertiser.display_timezone ?? advertiser.timezone,
      status: advertiser.status,
    }));
  }
  if (endpoint.profile === 'tiktok_social_official_mcp') {
    const parsed = tiktokSocialAccountPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'TikTok Social official MCP returned an unrecognized account payload.', 502);
    }
    const account = parsed.data.data;
    return [
      {
        provider: 'tiktok_social',
        id: account.business_id,
        name: account.display_name ?? account.username ?? account.business_id,
        status: account.status,
      },
    ];
  }
  const parsed = accountsPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Approved MCP endpoint returned an unrecognized accounts payload.', 502);
  }
  return parsed.data.accounts;
}

function buildDailyReportToolInvocation(
  endpoint: ApprovedMcpEndpoint,
  matchedAccount: McpScopedAccount,
  day: string,
): { tool: McpProviderReadOnlyTool; args: Record<string, unknown> } {
  if (endpoint.profile === 'meta_ads_official_mcp') {
    return {
      tool: 'ads_get_ad_entities',
      args: {
        account_id: matchedAccount.assetId,
        level: 'account',
        fields: ['account_id', 'account_currency', 'date_start', 'date_stop', 'spend', 'impressions', 'clicks', 'conversions', 'conversion_value'],
        time_range: { since: day, until: day },
        time_increment: 1,
      },
    };
  }
  if (endpoint.profile === 'tiktok_business_official_mcp') {
    return {
      tool: 'report_integrated_get',
      args: {
        advertiser_id: matchedAccount.assetId,
        report_type: 'BASIC',
        data_level: 'AUCTION_ADVERTISER',
        dimensions: ['advertiser_id', 'stat_time_day'],
        metrics: ['spend', 'impressions', 'clicks', 'conversion', 'conversion_value'],
        start_date: day,
        end_date: day,
        page: 1,
        page_size: 100,
      },
    };
  }
  if (endpoint.profile === 'tiktok_social_official_mcp') {
    throw new McpOperationalError(
      'TOOL_NOT_ALLOWLISTED',
      'TikTok Social official MCP is an organic social surface and does not provide ads daily_report rows.',
      403,
    );
  }
  return {
    tool: 'report',
    args: {
      provider: matchedAccount.provider,
      account_ids: [matchedAccount.assetId],
      level: 'account',
      metrics: ['spend', 'impressions', 'clicks', 'conversions', 'conversion_value'],
      date_range: { start: day, end: day },
      granularity: 'day',
      limit: 100,
    },
  };
}

interface NormalizedReportPayload {
  rows: Array<{
    provider: string;
    accountId: string;
    currency?: string;
    date?: string;
    metrics: {
      spend?: number | null;
      impressions?: number | null;
      clicks?: number | null;
      conversions?: number | null;
      conversion_value?: number | null;
    };
  }>;
  truncated: boolean;
}

function parseDailyReportPayload(
  endpoint: ApprovedMcpEndpoint,
  payload: unknown,
): NormalizedReportPayload {
  if (endpoint.profile === 'meta_ads_official_mcp') {
    const parsed = metaOfficialReportPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Meta Ads official MCP returned an unrecognized report payload.', 502);
    }
    return {
      rows: parsed.data.data.map(row => ({
        provider: 'meta',
        accountId: row.account_id,
        currency: row.account_currency,
        date: row.date_start,
        metrics: {
          spend: row.spend,
          impressions: row.impressions,
          clicks: row.clicks,
          conversions: row.conversions,
          conversion_value: row.conversion_value,
        },
      })),
      truncated: parsed.data.truncated === true,
    };
  }
  if (endpoint.profile === 'tiktok_business_official_mcp') {
    const parsed = tiktokBusinessReportPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'TikTok Business official MCP returned an unrecognized report payload.', 502);
    }
    const pageInfo = parsed.data.data.page_info;
    return {
      rows: parsed.data.data.list.map(row => ({
        provider: 'tiktok',
        accountId: row.dimensions.advertiser_id,
        currency: row.metrics.currency,
        date: row.dimensions.stat_time_day.slice(0, 10),
        metrics: {
          spend: row.metrics.spend,
          impressions: row.metrics.impressions,
          clicks: row.metrics.clicks,
          conversions: row.metrics.conversion,
          conversion_value: row.metrics.conversion_value ?? row.metrics.total_complete_payment_rate_value,
        },
      })),
      truncated: Boolean(pageInfo?.page && pageInfo?.total_page && pageInfo.page < pageInfo.total_page),
    };
  }
  const parsed = reportPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Approved MCP endpoint returned an unrecognized report payload.', 502);
  }
  return {
    rows: parsed.data.rows.map(row => ({
      provider: row.provider,
      accountId: row.accountId,
      currency: row.currency,
      date: row.date,
      metrics: row.metrics,
    })),
    truncated: parsed.data.truncated === true,
  };
}

export interface ExecuteApprovedMcpOptions {
  organizationId: string;
  endpointId: string;
  rawRegistry?: string;
  envLookup?: Record<string, string | undefined>;
  transportFactory?: (endpoint: ApprovedMcpEndpoint, accessToken?: string) => Transport;
}

/**
 * Connect to an approved MCP endpoint, run deterministic read-only discovery via
 * the profile's allowlisted discovery tool, intersect discovered tools against the
 * explicit server allowlist, and return only accounts that belong to the endpoint's
 * approved asset scope.
 */
export async function testAndDiscoverApprovedMcpEndpoint(
  options: ExecuteApprovedMcpOptions,
): Promise<McpDiscoveryResult> {
  const endpoint = resolveApprovedMcpEndpoint(options.organizationId, options.endpointId, options.rawRegistry);
  const envLookup = options.envLookup ?? process.env;
  assertEndpointReadyForExecution(endpoint, envLookup);
  if (endpoint.profile === 'google_ads_official') {
    return discoverGoogleAdsMcpAccounts({
      endpoint,
      createTransport: () => createEndpointTransport(endpoint, envLookup, options.transportFactory),
    });
  }
  const invocation = buildDiscoveryToolInvocation(endpoint);
  assertMcpToolAllowed(endpoint, invocation.tool);
  const transport = createEndpointTransport(endpoint, envLookup, options.transportFactory);
  const allowedTools = new Set<string>(endpoint.allowedTools);
  let workflow;
  try {
    workflow = await callMcpReadTool({
      transport,
      tool: invocation.tool,
      args: invocation.args,
      allowedTools,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MCP discovery failed.';
    if (message.includes('not allowlisted') || message.includes('not read-only')) {
      throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', message, 403);
    }
    throw new McpOperationalError('UPSTREAM_ERROR', 'Approved MCP endpoint failed handshake or account discovery.', 502);
  }

  const discoveredAccounts = parseDiscoveredAccountsPayload(endpoint, extractStructuredPayload(workflow.result));

  const scopedAccounts: McpScopedAccount[] = [];
  let unscopedAccountCount = 0;
  for (const account of discoveredAccounts) {
    const providerMatches = !endpoint.provider || account.provider === endpoint.provider;
    const assetMatches = endpoint.allowedAccountIds.length > 0
      && accountMatchesAllowedScope(account.provider, account.id, endpoint.allowedAccountIds);
    if (!providerMatches || !assetMatches) {
      unscopedAccountCount += 1;
      continue;
    }
    scopedAccounts.push({
      provider: account.provider,
      assetId: account.id,
      canonicalAssetId: canonicalAccountId(account.provider, account.id),
      name: account.name,
      currency: account.currency ?? null,
      timezone: account.timezone ?? null,
      status: account.status ?? null,
    });
  }

  const { availableAllowedTools, ignoredUnapprovedToolCount } = normalizeReadOnlyToolIntersection(endpoint, workflow.tools);
  return {
    endpointId: endpoint.id,
    label: endpoint.label,
    profile: endpoint.profile,
    provenance: endpoint.provenance,
    server: workflow.server,
    allowedTools: [...endpoint.allowedTools],
    availableAllowedTools,
    ignoredUnapprovedToolCount,
    accounts: scopedAccounts,
    unscopedAccountCount,
  };
}

export interface MapMcpDailyReportOptions extends ExecuteApprovedMcpOptions {
  tenantId: string;
  connectionId: string;
  provider: string;
  accountId: string;
  currency: string;
  timezone: string;
  day: string;
}

/**
 * Execute a deterministic, single-day, account-scoped MCP daily report read against an
 * approved endpoint and map the validated output to the exact worker daily-row contract
 * consumed by MarCom's ads ingestion boundary (`packages/worker/provider-jobs.js`).
 */
export async function readApprovedMcpDailyReportForWorker(
  options: MapMcpDailyReportOptions,
): Promise<McpWorkerReadMappingResult> {
  if (!UUID_PATTERN.test(options.tenantId) || !UUID_PATTERN.test(options.connectionId)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'Valid tenantId and connectionId UUIDs are required.', 400);
  }
  if (!PROVIDER_PATTERN.test(options.provider) || !(options.provider === 'google' ? GOOGLE_CUSTOMER_PATTERN : ASSET_ID_PATTERN).test(options.accountId)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'Valid provider and accountId are required.', 400);
  }
  if (!/^[A-Z]{3}$/.test(options.currency)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'A three-letter ISO currency code is required.', 400);
  }
  const sourceTimezone = assertValidIanaTimezone(options.timezone);
  const day = assertValidCalendarDay(options.day);

  const endpoint = resolveApprovedMcpEndpoint(options.organizationId, options.endpointId, options.rawRegistry);
  const envLookup = options.envLookup ?? process.env;
  assertEndpointReadyForExecution(endpoint, envLookup);
  if (endpoint.profile === 'google_ads_official') {
    assertAccountInEndpointScope(endpoint, options.provider, options.accountId);
    return readGoogleAdsMcpDailyReportForWorker({
      endpoint,
      createTransport: () => createEndpointTransport(endpoint, envLookup, options.transportFactory),
      tenantId: options.tenantId,
      connectionId: options.connectionId,
      accountId: options.accountId,
      currency: options.currency,
      timezone: options.timezone,
      normalizedTimezone: sourceTimezone,
      day,
    });
  }
  const spec = OFFICIAL_MCP_PROFILE_SPECS[endpoint.profile];
  assertMcpToolAllowed(endpoint, spec.discoveryTool);
  if (!spec.dailyReportTool) {
    throw new McpOperationalError(
      'TOOL_NOT_ALLOWLISTED',
      `Profile ${endpoint.profile} does not support ads daily_report execution.`,
      403,
    );
  }
  assertMcpToolAllowed(endpoint, spec.dailyReportTool);
  assertAccountInEndpointScope(endpoint, options.provider, options.accountId);

  const discovery = await testAndDiscoverApprovedMcpEndpoint(options);
  const expectedCanonical = canonicalAccountId(options.provider, options.accountId);
  const matchedAccount = discovery.accounts.find(
    account => account.provider === options.provider && account.canonicalAssetId === expectedCanonical,
  );
  if (!matchedAccount) {
    throw new McpOperationalError('ASSET_SCOPE_DENIED', 'Requested account was not discovered within this endpoint\'s approved scope.', 403);
  }
  if (matchedAccount.currency && matchedAccount.currency !== options.currency) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Discovered MCP account currency does not match the leased asset.', 409);
  }
  if (matchedAccount.timezone) {
    const discoveredTimezone = normalizeIanaTimezone(matchedAccount.timezone);
    if (!discoveredTimezone || discoveredTimezone !== sourceTimezone) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Discovered MCP account timezone does not match the leased asset.', 409);
    }
  }

  const reportInvocation = buildDailyReportToolInvocation(endpoint, matchedAccount, day);
  const transport = createEndpointTransport(endpoint, envLookup, options.transportFactory);
  const allowedTools = new Set<string>(endpoint.allowedTools);
  let workflow;
  try {
    workflow = await callMcpReadTool({
      transport,
      tool: reportInvocation.tool,
      args: reportInvocation.args,
      allowedTools,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MCP report read failed.';
    if (message.includes('not allowlisted') || message.includes('not read-only')) {
      throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', message, 403);
    }
    throw new McpOperationalError('UPSTREAM_ERROR', 'Approved MCP endpoint failed the scoped daily report read.', 502);
  }

  const parsed = parseDailyReportPayload(endpoint, extractStructuredPayload(workflow.result));

  const rows: McpWorkerDailyReadRow[] = [];
  for (const row of parsed.rows) {
    if (row.provider !== options.provider || canonicalAccountId(row.provider, row.accountId) !== expectedCanonical) {
      throw new McpOperationalError('ASSET_SCOPE_DENIED', 'MCP report returned a row outside the leased account scope.', 403);
    }
    if (row.currency && row.currency !== options.currency) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'MCP report row currency does not match the leased asset.', 409);
    }
    if (row.date && row.date !== day) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'MCP report row date does not match the requested day.', 409);
    }
    rows.push({
      tenantId: options.tenantId,
      connectionId: options.connectionId,
      provider: options.provider,
      accountId: options.accountId,
      sourceDate: row.date ?? day,
      sourceTimezone: options.timezone,
      currency: options.currency,
      spend: formatMetricDecimal(row.metrics.spend),
      impressions: formatMetricInteger(row.metrics.impressions),
      clicks: formatMetricInteger(row.metrics.clicks),
      platformConversions: formatMetricDecimal(row.metrics.conversions),
      platformValue: formatMetricDecimal(row.metrics.conversion_value),
    });
  }

  return {
    endpointId: endpoint.id,
    profile: endpoint.profile,
    provenance: endpoint.provenance,
    server: workflow.server,
    account: matchedAccount,
    day,
    rows,
    truncated: parsed.truncated,
  };
}
