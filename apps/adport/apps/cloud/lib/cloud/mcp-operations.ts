import 'server-only';
import { z } from 'zod';
import { type CallToolResult, type Transport } from '@modelcontextprotocol/client';
import { callMcpReadTool, createMcpHttpTransport } from './mcp-client';

export const MCP_READ_ONLY_TOOLS = ['accounts_list', 'report', 'audit_preview', 'capabilities_list'] as const;
export type McpReadOnlyTool = (typeof MCP_READ_ONLY_TOOLS)[number];

const MCP_READ_ONLY_TOOL_SET: ReadonlySet<string> = new Set(MCP_READ_ONLY_TOOLS);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENDPOINT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const ASSET_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const ENV_NAME_PATTERN = /^[A-Z][A-Z0-9_]{1,127}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type McpOperationalErrorCode =
  | 'INVALID_CONFIG'
  | 'UNKNOWN_ENDPOINT'
  | 'ORGANIZATION_SCOPE_DENIED'
  | 'ENDPOINT_DISABLED'
  | 'INVALID_ENDPOINT_URL'
  | 'MISSING_CREDENTIAL'
  | 'TOOL_NOT_ALLOWLISTED'
  | 'ASSET_SCOPE_DENIED'
  | 'INVALID_TOOL_ARGS'
  | 'UNTRUSTED_PAYLOAD'
  | 'UPSTREAM_ERROR';

export class McpOperationalError extends Error {
  constructor(
    readonly code: McpOperationalErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'McpOperationalError';
  }
}

export interface ApprovedMcpEndpoint {
  id: string;
  label: string;
  url: string;
  organizationId: string;
  provider?: string;
  enabled: boolean;
  allowedTools: readonly McpReadOnlyTool[];
  allowedAccountIds: readonly string[];
  tokenEnvVar?: string;
  provenance: 'mcp_fixture' | 'mcp_live';
}

export interface ApprovedMcpEndpointSummary {
  id: string;
  label: string;
  origin: string;
  provider: string | null;
  enabled: boolean;
  allowedTools: McpReadOnlyTool[];
  allowedAccountCount: number;
  credentialConfigured: boolean;
  provenance: 'mcp_fixture' | 'mcp_live';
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
  provenance: 'mcp_fixture' | 'mcp_live';
  server: { name: string; version: string } | null;
  allowedTools: McpReadOnlyTool[];
  availableAllowedTools: McpReadOnlyTool[];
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
  provenance: 'mcp_fixture' | 'mcp_live';
  server: { name: string; version: string } | null;
  account: McpScopedAccount;
  day: string;
  rows: McpWorkerDailyReadRow[];
  truncated: boolean;
}

const endpointEntrySchema = z.object({
  id: z.string().regex(ENDPOINT_ID_PATTERN),
  label: z.string().trim().min(1).max(120),
  url: z.string().trim().min(1).max(2048),
  organizationId: z.string().regex(UUID_PATTERN),
  provider: z.string().regex(PROVIDER_PATTERN).optional(),
  enabled: z.boolean().default(true),
  allowedTools: z.array(z.string().min(1).max(64)).min(1).max(MCP_READ_ONLY_TOOLS.length),
  allowedAccountIds: z.array(z.string().regex(ASSET_ID_PATTERN)).max(500).default([]),
  tokenEnvVar: z.string().regex(ENV_NAME_PATTERN).optional(),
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

function validateApprovedEndpointUrl(rawUrl: string): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(rawUrl);
  } catch {
    throw new McpOperationalError('INVALID_ENDPOINT_URL', 'Approved MCP endpoint URL is invalid.', 500);
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && loopback)) {
    throw new McpOperationalError('INVALID_ENDPOINT_URL', 'Approved MCP endpoints must use HTTPS unless targeting local loopback HTTP.', 500);
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new McpOperationalError('INVALID_ENDPOINT_URL', 'Approved MCP endpoints must not embed credentials, query parameters, or fragments.', 500);
  }
  return endpoint;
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

function isApprovedReadOnlyTool(name: string): name is McpReadOnlyTool {
  return MCP_READ_ONLY_TOOL_SET.has(name);
}

/**
 * Parse the server-side registry of approved MCP endpoints.
 * Any write/unknown tool in config or duplicate endpoint ID fails closed.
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
    validateApprovedEndpointUrl(entry.url);
    const allowedTools: McpReadOnlyTool[] = [];
    for (const tool of entry.allowedTools) {
      if (!isApprovedReadOnlyTool(tool)) {
        throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', `Configured MCP tool is not in the global read-only allowlist: ${tool}`, 500);
      }
      if (!allowedTools.includes(tool)) allowedTools.push(tool);
    }
    registry.set(entry.id, {
      id: entry.id,
      label: entry.label,
      url: entry.url,
      organizationId: entry.organizationId,
      provider: entry.provider,
      enabled: entry.enabled,
      allowedTools,
      allowedAccountIds: [...new Set(entry.allowedAccountIds)],
      tokenEnvVar: entry.tokenEnvVar,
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
    summaries.push({
      id: endpoint.id,
      label: endpoint.label,
      origin: parsedUrl.origin,
      provider: endpoint.provider ?? null,
      enabled: endpoint.enabled,
      allowedTools: [...endpoint.allowedTools],
      allowedAccountCount: endpoint.allowedAccountIds.length,
      credentialConfigured,
      provenance: endpoint.provenance,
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

export function assertMcpToolAllowed(endpoint: ApprovedMcpEndpoint, tool: string): McpReadOnlyTool {
  if (!isApprovedReadOnlyTool(tool) || !endpoint.allowedTools.includes(tool)) {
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
  validateApprovedEndpointUrl(endpoint.url);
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
): { availableAllowedTools: McpReadOnlyTool[]; ignoredUnapprovedToolCount: number } {
  const endpointAllowed = new Set<string>(endpoint.allowedTools);
  const availableAllowedTools: McpReadOnlyTool[] = [];
  let ignoredUnapprovedToolCount = 0;
  for (const name of discoveredTools) {
    if (isApprovedReadOnlyTool(name) && endpointAllowed.has(name)) {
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

export interface ExecuteApprovedMcpOptions {
  organizationId: string;
  endpointId: string;
  rawRegistry?: string;
  envLookup?: Record<string, string | undefined>;
  transportFactory?: (endpoint: ApprovedMcpEndpoint, accessToken?: string) => Transport;
}

/**
 * Connect to an approved MCP endpoint, run deterministic read-only discovery via
 * `accounts_list`, intersect discovered tools against the explicit server allowlist,
 * and return only accounts that belong to the endpoint's approved asset scope.
 */
export async function testAndDiscoverApprovedMcpEndpoint(
  options: ExecuteApprovedMcpOptions,
): Promise<McpDiscoveryResult> {
  const endpoint = resolveApprovedMcpEndpoint(options.organizationId, options.endpointId, options.rawRegistry);
  assertMcpToolAllowed(endpoint, 'accounts_list');
  const transport = createEndpointTransport(endpoint, options.envLookup ?? process.env, options.transportFactory);
  const allowedTools = new Set<string>(endpoint.allowedTools);
  let workflow;
  try {
    workflow = await callMcpReadTool({
      transport,
      tool: 'accounts_list',
      args: endpoint.provider ? { provider: endpoint.provider } : {},
      allowedTools,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MCP discovery failed.';
    if (message.includes('not allowlisted') || message.includes('not read-only')) {
      throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', message, 403);
    }
    throw new McpOperationalError('UPSTREAM_ERROR', 'Approved MCP endpoint failed handshake or account discovery.', 502);
  }

  const parsed = accountsPayloadSchema.safeParse(extractStructuredPayload(workflow.result));
  if (!parsed.success) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Approved MCP endpoint returned an unrecognized accounts payload.', 502);
  }

  const scopedAccounts: McpScopedAccount[] = [];
  let unscopedAccountCount = 0;
  for (const account of parsed.data.accounts) {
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
 * Execute a deterministic, single-day, account-scoped MCP `report` read against an
 * approved endpoint and map the validated output to the exact worker daily-row contract
 * consumed by MarCom's ads ingestion boundary (`packages/worker/provider-jobs.js`).
 */
export async function readApprovedMcpDailyReportForWorker(
  options: MapMcpDailyReportOptions,
): Promise<McpWorkerReadMappingResult> {
  if (!UUID_PATTERN.test(options.tenantId) || !UUID_PATTERN.test(options.connectionId)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'Valid tenantId and connectionId UUIDs are required.', 400);
  }
  if (!PROVIDER_PATTERN.test(options.provider) || !ASSET_ID_PATTERN.test(options.accountId)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'Valid provider and accountId are required.', 400);
  }
  if (!/^[A-Z]{3}$/.test(options.currency)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'A three-letter ISO currency code is required.', 400);
  }
  const sourceTimezone = assertValidIanaTimezone(options.timezone);
  const day = assertValidCalendarDay(options.day);

  const endpoint = resolveApprovedMcpEndpoint(options.organizationId, options.endpointId, options.rawRegistry);
  assertMcpToolAllowed(endpoint, 'accounts_list');
  assertMcpToolAllowed(endpoint, 'report');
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

  const transport = createEndpointTransport(endpoint, options.envLookup ?? process.env, options.transportFactory);
  const allowedTools = new Set<string>(endpoint.allowedTools);
  let workflow;
  try {
    workflow = await callMcpReadTool({
      transport,
      tool: 'report',
      args: {
        provider: options.provider,
        account_ids: [matchedAccount.assetId],
        level: 'account',
        metrics: ['spend', 'impressions', 'clicks', 'conversions', 'conversion_value'],
        date_range: { start: day, end: day },
        granularity: 'day',
        limit: 100,
      },
      allowedTools,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MCP report read failed.';
    if (message.includes('not allowlisted') || message.includes('not read-only')) {
      throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', message, 403);
    }
    throw new McpOperationalError('UPSTREAM_ERROR', 'Approved MCP endpoint failed the scoped daily report read.', 502);
  }

  const parsed = reportPayloadSchema.safeParse(extractStructuredPayload(workflow.result));
  if (!parsed.success) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Approved MCP endpoint returned an unrecognized report payload.', 502);
  }

  const rows: McpWorkerDailyReadRow[] = [];
  for (const row of parsed.data.rows) {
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
    provenance: endpoint.provenance,
    server: workflow.server,
    account: matchedAccount,
    day,
    rows,
    truncated: parsed.data.truncated === true,
  };
}
