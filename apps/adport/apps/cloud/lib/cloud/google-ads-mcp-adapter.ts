import 'server-only';
import { z } from 'zod';
import { type CallToolResult, type Transport } from '@modelcontextprotocol/client';
import { callMcpReadTool } from './mcp-client';
import { McpOperationalError } from './mcp-errors';
import type {
  ApprovedMcpEndpoint,
  McpDiscoveryResult,
  McpProviderReadOnlyTool,
  McpScopedAccount,
  McpWorkerDailyReadRow,
  McpWorkerReadMappingResult,
} from './mcp-operations';

/**
 * Official Google Ads MCP server (`googleads/google-ads-mcp`, Apache-2.0, pinned commit
 * `c4fd32e9b9dbfce0a4a119c43be3a72704fddb36`, v0.0.6) read-only tool contract.
 *
 * The upstream FastMCP server mounts sub-servers with default namespace prefixes
 * (`customers_list_accessible_customers`, `search_search`, `metadata_get_resource_metadata`)
 * and may also be deployed without prefixes (`list_accessible_customers`, `search`,
 * `get_resource_metadata`) via `tools_config.yaml`. Write namespaces (`assets`, `labels`)
 * and any other tools are never allowlisted.
 */
export const GOOGLE_ADS_MCP_UPSTREAM_PIN = {
  repository: 'https://github.com/googleads/google-ads-mcp',
  commit: 'c4fd32e9b9dbfce0a4a119c43be3a72704fddb36',
  version: '0.0.6',
  license: 'Apache-2.0',
} as const;

export const GOOGLE_ADS_MCP_READ_ONLY_TOOLS = [
  'customers_list_accessible_customers',
  'list_accessible_customers',
  'search_search',
  'search',
  'metadata_get_resource_metadata',
  'get_resource_metadata',
] as const;

export type GoogleAdsMcpReadOnlyTool = (typeof GOOGLE_ADS_MCP_READ_ONLY_TOOLS)[number];

const GOOGLE_ADS_MCP_TOOL_SET: ReadonlySet<string> = new Set(GOOGLE_ADS_MCP_READ_ONLY_TOOLS);
const CUSTOMER_ID_DIGITS_PATTERN = /^\d{1,15}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const GOOGLE_ADS_MCP_DISCOVERY_TOOL_CANDIDATES: readonly GoogleAdsMcpReadOnlyTool[] = [
  'customers_list_accessible_customers',
  'list_accessible_customers',
];

export const GOOGLE_ADS_MCP_SEARCH_TOOL_CANDIDATES: readonly GoogleAdsMcpReadOnlyTool[] = [
  'search_search',
  'search',
];

export const GOOGLE_ADS_MCP_METADATA_TOOL_CANDIDATES: readonly GoogleAdsMcpReadOnlyTool[] = [
  'metadata_get_resource_metadata',
  'get_resource_metadata',
];

export function isGoogleAdsMcpReadOnlyTool(name: string): name is GoogleAdsMcpReadOnlyTool {
  return GOOGLE_ADS_MCP_TOOL_SET.has(name);
}

export function cleanGoogleAdsCustomerId(value: string | number): string {
  const digits = String(value).trim().replace(/^customers\//, '').replaceAll('-', '');
  if (!CUSTOMER_ID_DIGITS_PATTERN.test(digits)) {
    throw new McpOperationalError('INVALID_TOOL_ARGS', 'Google Ads customer ID must contain 1 to 15 digits.', 400);
  }
  return digits.replace(/^0+(?=\d)/, '');
}

export function formatGoogleAdsCustomerId(digits: string): string {
  const cleaned = cleanGoogleAdsCustomerId(digits);
  if (cleaned.length === 10) {
    return `${cleaned.slice(0, 3)}-${cleaned.slice(3, 6)}-${cleaned.slice(6)}`;
  }
  return cleaned;
}

export function resolveGoogleAdsMcpToolName(
  allowedTools: readonly McpProviderReadOnlyTool[],
  candidates: readonly GoogleAdsMcpReadOnlyTool[],
  purpose: string,
): GoogleAdsMcpReadOnlyTool {
  for (const candidate of candidates) {
    if (allowedTools.includes(candidate)) return candidate;
  }
  throw new McpOperationalError(
    'TOOL_NOT_ALLOWLISTED',
    `Approved Google Ads MCP endpoint does not allowlist a read-only ${purpose} tool.`,
    403,
  );
}

function extractMcpPayload(result: CallToolResult): unknown {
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

const rawCustomerIdListSchema = z.union([
  z.array(z.union([z.string(), z.number()])),
  z.object({ result: z.array(z.union([z.string(), z.number()])) }),
  z.object({ customer_ids: z.array(z.union([z.string(), z.number()])) }),
  z.object({ resource_names: z.array(z.string()) }),
]);

function parseAccessibleCustomerIds(payload: unknown): string[] {
  const parsed = rawCustomerIdListSchema.safeParse(payload);
  if (!parsed.success) {
    throw new McpOperationalError(
      'UNTRUSTED_PAYLOAD',
      'Official Google Ads MCP endpoint returned an unrecognized list_accessible_customers payload.',
      502,
    );
  }
  const rawList = Array.isArray(parsed.data)
    ? parsed.data
    : 'result' in parsed.data
      ? parsed.data.result
      : 'customer_ids' in parsed.data
        ? parsed.data.customer_ids
        : parsed.data.resource_names;

  const ids: string[] = [];
  for (const item of rawList) {
    const cleaned = String(item).trim().replace(/^customers\//, '').replaceAll('-', '');
    if (!CUSTOMER_ID_DIGITS_PATTERN.test(cleaned)) {
      throw new McpOperationalError(
        'UNTRUSTED_PAYLOAD',
        'Official Google Ads MCP endpoint returned an invalid customer identifier.',
        502,
      );
    }
    const normalized = cleaned.replace(/^0+(?=\d)/, '');
    if (!ids.includes(normalized)) ids.push(normalized);
  }
  return ids;
}

const searchRowsEnvelopeSchema = z.union([
  z.array(z.record(z.string(), z.unknown())),
  z.object({ result: z.array(z.record(z.string(), z.unknown())) }),
  z.object({ rows: z.array(z.record(z.string(), z.unknown())) }),
]);

function parseSearchRows(payload: unknown): Array<Record<string, unknown>> {
  const parsed = searchRowsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new McpOperationalError(
      'UNTRUSTED_PAYLOAD',
      'Official Google Ads MCP endpoint returned an unrecognized search payload.',
      502,
    );
  }
  if (Array.isArray(parsed.data)) return parsed.data;
  if ('result' in parsed.data) return parsed.data.result;
  return parsed.data.rows;
}

function readFlatOrNestedField(row: Record<string, unknown>, dottedPath: string): unknown {
  if (Object.prototype.hasOwnProperty.call(row, dottedPath)) {
    return row[dottedPath];
  }
  let current: unknown = row;
  for (const segment of dottedPath.split('.')) {
    if (typeof current !== 'object' || current === null || !(segment in current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function parseNonNegativeNumber(value: unknown, fieldName: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())
      ? Number(value.trim())
      : Number.NaN;
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', `Google Ads MCP returned an invalid numeric value for ${fieldName}.`, 502);
  }
  return numeric;
}

function parseNonNegativeIntegerString(value: unknown, fieldName: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && /^\d{1,18}$/.test(value.trim())) {
    return value.trim().replace(/^0+(?=\d)/, '');
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return String(value);
  }
  throw new McpOperationalError('UNTRUSTED_PAYLOAD', `Google Ads MCP returned an invalid integer value for ${fieldName}.`, 502);
}

/**
 * Convert Google Ads `metrics.cost_micros` (integer micros = 1e-6 currency units)
 * into a fixed-point decimal string without floating-point drift.
 */
export function formatGoogleAdsCostMicros(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  let micros: bigint;
  if (typeof value === 'string' && /^\d{1,24}$/.test(value.trim())) {
    micros = BigInt(value.trim());
  } else if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    micros = BigInt(value);
  } else {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Google Ads MCP returned an invalid metrics.cost_micros value.', 502);
  }
  const whole = micros / 1_000_000n;
  const fractional = micros % 1_000_000n;
  if (fractional === 0n) return whole.toString();
  const fracStr = fractional.toString().padStart(6, '0').replace(/0+$/, '');
  const formatted = `${whole.toString()}.${fracStr}`;
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(formatted)) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Google Ads MCP spend exceeds supported precision.', 502);
  }
  return formatted;
}

function formatDecimalMetric(value: number | null): string | null {
  if (value === null) return null;
  const formatted = Number.isInteger(value) ? String(value) : value.toFixed(6).replace(/\.?0+$/, '');
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(formatted)) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Google Ads MCP metric exceeds supported precision.', 502);
  }
  return formatted;
}

function normalizeIanaTimezone(value: string): string | null {
  if (!value || /^[+-]/.test(value)) return null;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function normalizeAllowedToolsIntersection(
  endpoint: ApprovedMcpEndpoint,
  discoveredTools: readonly string[],
): { availableAllowedTools: McpProviderReadOnlyTool[]; ignoredUnapprovedToolCount: number } {
  const endpointAllowed = new Set<string>(endpoint.allowedTools);
  const availableAllowedTools: McpProviderReadOnlyTool[] = [];
  let ignoredUnapprovedToolCount = 0;
  for (const name of discoveredTools) {
    if (isGoogleAdsMcpReadOnlyTool(name) && endpointAllowed.has(name)) {
      if (!availableAllowedTools.includes(name)) availableAllowedTools.push(name);
    } else {
      ignoredUnapprovedToolCount += 1;
    }
  }
  return { availableAllowedTools, ignoredUnapprovedToolCount };
}

function buildLoginCustomerArgs(loginCustomerId: string | undefined): Record<string, unknown> {
  if (!loginCustomerId) return {};
  return { login_customer_id: cleanGoogleAdsCustomerId(loginCustomerId) };
}

export interface GoogleAdsMcpAdapterCallContext {
  endpoint: ApprovedMcpEndpoint;
  createTransport: () => Transport;
}

/**
 * Discover accessible Google Ads customers via the official `google-ads-mcp` server
 * (`customers_list_accessible_customers` / `list_accessible_customers`), filter strictly
 * against `endpoint.allowedAccountIds`, and optionally enrich each approved customer
 * via read-only GAQL (`search_search` / `search`) when a search tool is allowlisted.
 */
export async function discoverGoogleAdsMcpAccounts(
  context: GoogleAdsMcpAdapterCallContext,
): Promise<McpDiscoveryResult> {
  const { endpoint, createTransport } = context;
  if (endpoint.provider && endpoint.provider !== 'google') {
    throw new McpOperationalError('INVALID_CONFIG', 'Official Google Ads MCP adapter requires provider "google".', 500);
  }

  const listTool = resolveGoogleAdsMcpToolName(
    endpoint.allowedTools,
    GOOGLE_ADS_MCP_DISCOVERY_TOOL_CANDIDATES,
    'customer discovery',
  );
  const allowedSet = new Set<string>(endpoint.allowedTools);

  const listTransport = createTransport();
  let listWorkflow;
  try {
    listWorkflow = await callMcpReadTool({
      transport: listTransport,
      tool: listTool,
      args: {},
      allowedTools: allowedSet,
    });
  } catch (error) {
    if (error instanceof McpOperationalError) throw error;
    const message = error instanceof Error ? error.message : 'Google Ads MCP discovery failed.';
    if (message.includes('not allowlisted') || message.includes('not read-only')) {
      throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', message, 403);
    }
    throw new McpOperationalError('UPSTREAM_ERROR', 'Approved Google Ads MCP endpoint failed handshake or customer discovery.', 502);
  }

  const accessibleIds = parseAccessibleCustomerIds(extractMcpPayload(listWorkflow.result));
  const allowedCanonicalIds = new Set(
    endpoint.allowedAccountIds.map(id => cleanGoogleAdsCustomerId(id)),
  );

  const scopedIds: string[] = [];
  let unscopedAccountCount = 0;
  for (const id of accessibleIds) {
    if (allowedCanonicalIds.has(id)) {
      scopedIds.push(id);
    } else {
      unscopedAccountCount += 1;
    }
  }

  const { availableAllowedTools, ignoredUnapprovedToolCount } = normalizeAllowedToolsIntersection(
    endpoint,
    listWorkflow.tools,
  );

  const searchTool = GOOGLE_ADS_MCP_SEARCH_TOOL_CANDIDATES.find(
    candidate => availableAllowedTools.includes(candidate),
  );

  const accounts: McpScopedAccount[] = [];
  for (const customerId of scopedIds) {
    let name = `Google Ads ${formatGoogleAdsCustomerId(customerId)}`;
    let currency: string | null = null;
    let timezone: string | null = null;
    let status: string | null = null;

    if (searchTool) {
      const metadataTransport = createTransport();
      let metadataWorkflow;
      try {
        metadataWorkflow = await callMcpReadTool({
          transport: metadataTransport,
          tool: searchTool,
          args: {
            customer_id: customerId,
            resource: 'customer',
            fields: [
              'customer.id',
              'customer.descriptive_name',
              'customer.currency_code',
              'customer.time_zone',
              'customer.status',
            ],
            limit: 1,
            ...buildLoginCustomerArgs(endpoint.loginCustomerId),
          },
          allowedTools: allowedSet,
        });
      } catch (error) {
        if (error instanceof McpOperationalError) throw error;
        const message = error instanceof Error ? error.message : 'Google Ads MCP customer metadata query failed.';
        if (message.includes('not allowlisted') || message.includes('not read-only')) {
          throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', message, 403);
        }
        throw new McpOperationalError('UPSTREAM_ERROR', 'Approved Google Ads MCP endpoint failed customer metadata lookup.', 502);
      }

      const rows = parseSearchRows(extractMcpPayload(metadataWorkflow.result));
      if (rows.length > 0) {
        const row = rows[0]!;
        const returnedId = readFlatOrNestedField(row, 'customer.id');
        if (returnedId !== undefined && returnedId !== null) {
          if (cleanGoogleAdsCustomerId(String(returnedId)) !== customerId) {
            throw new McpOperationalError(
              'ASSET_SCOPE_DENIED',
              'Google Ads MCP customer lookup returned a different customer ID than requested.',
              403,
            );
          }
        }
        const descriptiveName = readFlatOrNestedField(row, 'customer.descriptive_name');
        if (typeof descriptiveName === 'string' && descriptiveName.trim()) {
          name = descriptiveName.trim().slice(0, 200);
        }
        const currencyCode = readFlatOrNestedField(row, 'customer.currency_code');
        if (typeof currencyCode === 'string' && /^[A-Z]{3}$/.test(currencyCode.trim())) {
          currency = currencyCode.trim();
        }
        const timeZone = readFlatOrNestedField(row, 'customer.time_zone');
        if (typeof timeZone === 'string' && timeZone.trim()) {
          timezone = timeZone.trim();
        }
        const customerStatus = readFlatOrNestedField(row, 'customer.status');
        if (typeof customerStatus === 'string' && customerStatus.trim()) {
          status = customerStatus.trim();
        }
      }
    }

    accounts.push({
      provider: 'google',
      assetId: customerId,
      canonicalAssetId: customerId,
      name,
      currency,
      timezone,
      status,
    });
  }

  return {
    endpointId: endpoint.id,
    label: endpoint.label,
    profile: endpoint.profile,
    provenance: endpoint.provenance,
    server: listWorkflow.server,
    allowedTools: [...endpoint.allowedTools],
    availableAllowedTools,
    ignoredUnapprovedToolCount,
    accounts,
    unscopedAccountCount,
  };
}

export interface ReadGoogleAdsMcpDailyReportInput extends GoogleAdsMcpAdapterCallContext {
  tenantId: string;
  connectionId: string;
  accountId: string;
  currency: string;
  timezone: string;
  normalizedTimezone: string;
  day: string;
}

/**
 * Execute a deterministic single-day GAQL customer report via the official `google-ads-mcp`
 * `search_search` / `search` tool and map validated rows to MarCom's worker daily-row
 * contract. Re-verifies customer membership via `list_accessible_customers` first.
 */
export async function readGoogleAdsMcpDailyReportForWorker(
  input: ReadGoogleAdsMcpDailyReportInput,
): Promise<McpWorkerReadMappingResult> {
  const { endpoint, createTransport } = input;
  const searchTool = resolveGoogleAdsMcpToolName(
    endpoint.allowedTools,
    GOOGLE_ADS_MCP_SEARCH_TOOL_CANDIDATES,
    'GAQL search',
  );
  const discovery = await discoverGoogleAdsMcpAccounts({ endpoint, createTransport });
  const expectedCanonical = cleanGoogleAdsCustomerId(input.accountId);
  const matchedAccount = discovery.accounts.find(
    account => account.provider === 'google' && account.canonicalAssetId === expectedCanonical,
  );
  if (!matchedAccount) {
    throw new McpOperationalError(
      'ASSET_SCOPE_DENIED',
      'Requested Google Ads customer was not discovered within this endpoint\'s approved scope.',
      403,
    );
  }
  if (matchedAccount.currency && matchedAccount.currency !== input.currency) {
    throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Discovered Google Ads customer currency does not match the leased asset.', 409);
  }
  if (matchedAccount.timezone) {
    const discoveredTimezone = normalizeIanaTimezone(matchedAccount.timezone);
    if (!discoveredTimezone || discoveredTimezone !== input.normalizedTimezone) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Discovered Google Ads customer timezone does not match the leased asset.', 409);
    }
  }

  const allowedSet = new Set<string>(endpoint.allowedTools);
  const searchTransport = createTransport();
  let searchWorkflow;
  try {
    searchWorkflow = await callMcpReadTool({
      transport: searchTransport,
      tool: searchTool,
      args: {
        customer_id: expectedCanonical,
        resource: 'customer',
        fields: [
          'customer.id',
          'customer.currency_code',
          'segments.date',
          'metrics.cost_micros',
          'metrics.impressions',
          'metrics.clicks',
          'metrics.conversions',
          'metrics.conversions_value',
        ],
        conditions: [`segments.date = '${input.day}'`],
        limit: 100,
        ...buildLoginCustomerArgs(endpoint.loginCustomerId),
      },
      allowedTools: allowedSet,
    });
  } catch (error) {
    if (error instanceof McpOperationalError) throw error;
    const message = error instanceof Error ? error.message : 'Google Ads MCP daily search failed.';
    if (message.includes('not allowlisted') || message.includes('not read-only')) {
      throw new McpOperationalError('TOOL_NOT_ALLOWLISTED', message, 403);
    }
    throw new McpOperationalError('UPSTREAM_ERROR', 'Approved Google Ads MCP endpoint failed the scoped daily GAQL search.', 502);
  }

  const rawRows = parseSearchRows(extractMcpPayload(searchWorkflow.result));
  const rows: McpWorkerDailyReadRow[] = [];

  for (const row of rawRows) {
    const returnedId = readFlatOrNestedField(row, 'customer.id');
    if (returnedId === undefined || returnedId === null) {
      throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Google Ads MCP search row omitted customer.id.', 502);
    }
    if (cleanGoogleAdsCustomerId(String(returnedId)) !== expectedCanonical) {
      throw new McpOperationalError('ASSET_SCOPE_DENIED', 'Google Ads MCP search returned a row outside the leased customer scope.', 403);
    }

    const rowCurrency = readFlatOrNestedField(row, 'customer.currency_code');
    if (rowCurrency !== undefined && rowCurrency !== null) {
      if (typeof rowCurrency !== 'string' || rowCurrency.trim() !== input.currency) {
        throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Google Ads MCP search row currency does not match the leased asset.', 409);
      }
    }

    const rowDate = readFlatOrNestedField(row, 'segments.date');
    if (rowDate !== undefined && rowDate !== null) {
      if (typeof rowDate !== 'string' || !DATE_PATTERN.test(rowDate) || rowDate !== input.day) {
        throw new McpOperationalError('UNTRUSTED_PAYLOAD', 'Google Ads MCP search row date does not match the requested day.', 409);
      }
    }

    const spend = formatGoogleAdsCostMicros(readFlatOrNestedField(row, 'metrics.cost_micros'));
    const impressions = parseNonNegativeIntegerString(readFlatOrNestedField(row, 'metrics.impressions'), 'metrics.impressions');
    const clicks = parseNonNegativeIntegerString(readFlatOrNestedField(row, 'metrics.clicks'), 'metrics.clicks');
    const platformConversions = formatDecimalMetric(
      parseNonNegativeNumber(readFlatOrNestedField(row, 'metrics.conversions'), 'metrics.conversions'),
    );
    const platformValue = formatDecimalMetric(
      parseNonNegativeNumber(readFlatOrNestedField(row, 'metrics.conversions_value'), 'metrics.conversions_value'),
    );

    rows.push({
      tenantId: input.tenantId,
      connectionId: input.connectionId,
      provider: 'google',
      accountId: input.accountId,
      sourceDate: typeof rowDate === 'string' ? rowDate : input.day,
      sourceTimezone: input.timezone,
      currency: input.currency,
      spend,
      impressions,
      clicks,
      platformConversions,
      platformValue,
    });
  }

  return {
    endpointId: endpoint.id,
    profile: endpoint.profile,
    provenance: endpoint.provenance,
    server: searchWorkflow.server,
    account: matchedAccount,
    day: input.day,
    rows,
    truncated: false,
  };
}
