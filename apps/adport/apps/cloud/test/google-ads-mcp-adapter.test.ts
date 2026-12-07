import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import {
  GOOGLE_ADS_MCP_UPSTREAM_PIN,
  cleanGoogleAdsCustomerId,
  formatGoogleAdsCostMicros,
  formatGoogleAdsCustomerId,
} from '@/lib/cloud/google-ads-mcp-adapter';
import {
  McpOperationalError,
  listApprovedMcpEndpointsForOrganization,
  parseApprovedMcpRegistry,
  readApprovedMcpDailyReportForWorker,
  testAndDiscoverApprovedMcpEndpoint,
} from '@/lib/cloud/mcp-operations';

const sessionPrincipal = vi.fn();

vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal }));

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG_ID = '99999999-9999-4999-8999-999999999999';
const TENANT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CONNECTION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GOOGLE_MCP_TOKEN_ENV = 'MARCOM_TEST_GOOGLE_ADS_MCP_TOKEN';
const GOOGLE_MCP_TOKEN_VALUE = 'google-ads-mcp-fixture-bearer-secret-never-leak';

const ORIGINAL_ENV = {
  MARCOM_REPORTING_TENANT_MAP: process.env.MARCOM_REPORTING_TENANT_MAP,
  MARCOM_MCP_ENDPOINT_REGISTRY: process.env.MARCOM_MCP_ENDPOINT_REGISTRY,
  [GOOGLE_MCP_TOKEN_ENV]: process.env[GOOGLE_MCP_TOKEN_ENV],
};

interface GoogleAdsMcpFixtureOptions {
  expectedToken?: string;
  namespaced?: boolean;
  tools?: Array<{
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
    annotations?: Record<string, unknown>;
  }>;
  accessibleCustomers?: Array<string | number>;
  customerMetadataById?: Record<string, Record<string, unknown>>;
  dailySearchRows?: Array<Record<string, unknown>>;
  onCall?: (name: string, args: Record<string, unknown>) => void;
}

/**
 * Local deterministic Streamable HTTP fixture implementing the exact JSON-RPC tool
 * surface of `googleads/google-ads-mcp` (`c4fd32e9`, FastMCP streamable-http mode).
 */
async function startOfficialGoogleAdsMcpFixture(options: GoogleAdsMcpFixtureOptions = {}): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const expectedToken = options.expectedToken ?? GOOGLE_MCP_TOKEN_VALUE;
  const namespaced = options.namespaced ?? true;
  const listToolName = namespaced ? 'customers_list_accessible_customers' : 'list_accessible_customers';
  const searchToolName = namespaced ? 'search_search' : 'search';
  const metadataToolName = namespaced ? 'metadata_get_resource_metadata' : 'get_resource_metadata';
  const writeAssetToolName = namespaced ? 'assets_create_asset' : 'create_asset';
  const writeLabelToolName = namespaced ? 'labels_create_label' : 'create_label';

  const tools = options.tools ?? [
    {
      name: listToolName,
      description: 'Returns ids of customers directly accessible by the user authenticating the call.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
    },
    {
      name: searchToolName,
      description: 'Fetches data from the Google Ads API using the search method',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
    {
      name: metadataToolName,
      description: 'Retrieves the selectable, filterable, and sortable fields for a specific Google Ads resource.',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
    // Official server exposes write namespaces (`assets`, `labels`) by default in tools_config.yaml.
    // Even if a remote server mislabels them as readOnlyHint: true, MarCom's allowlist must ignore/reject them.
    {
      name: writeAssetToolName,
      description: 'Create Google Ads asset',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: false },
    },
    {
      name: writeLabelToolName,
      description: 'Create Google Ads label (mislabelled readOnlyHint)',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
  ];

  const accessibleCustomers = options.accessibleCustomers ?? ['1234567890', '9876543210'];
  const customerMetadataById = options.customerMetadataById ?? {
    '1234567890': {
      'customer.id': '1234567890',
      'customer.descriptive_name': 'Approved Google Search VN',
      'customer.currency_code': 'VND',
      'customer.time_zone': 'Asia/Ho_Chi_Minh',
      'customer.status': 'ENABLED',
    },
    '9876543210': {
      'customer.id': '9876543210',
      'customer.descriptive_name': 'Unapproved Google Account',
      'customer.currency_code': 'USD',
      'customer.time_zone': 'UTC',
      'customer.status': 'ENABLED',
    },
  };

  const dailySearchRows = options.dailySearchRows ?? [
    {
      'customer.id': '1234567890',
      'customer.currency_code': 'VND',
      'segments.date': '2026-12-01',
      'metrics.cost_micros': '2500000500000', // 2,500,000.5 VND
      'metrics.impressions': '18500',
      'metrics.clicks': 612,
      'metrics.conversions': 24.5,
      'metrics.conversions_value': 14250000,
    },
  ];

  const server: Server = createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${expectedToken}`) {
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    let body = '';
    for await (const chunk of request) body += chunk;
    const message = JSON.parse(body) as {
      id: number;
      method: string;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };

    let result: Record<string, unknown>;
    if (message.method === 'initialize') {
      result = {
        protocolVersion: '2025-11-25',
        capabilities: { tools: {} },
        serverInfo: { name: 'Google Ads Server', version: GOOGLE_ADS_MCP_UPSTREAM_PIN.version },
      };
    } else if (message.method === 'tools/list') {
      result = { tools };
    } else if (message.method === 'tools/call') {
      const toolName = message.params?.name ?? '';
      const args = message.params?.arguments ?? {};
      options.onCall?.(toolName, args);

      if (toolName === listToolName) {
        result = {
          content: [{ type: 'text', text: JSON.stringify(accessibleCustomers) }],
          structuredContent: { result: accessibleCustomers },
        };
      } else if (toolName === searchToolName) {
        const customerId = String(args.customer_id ?? '');
        const conditions = Array.isArray(args.conditions) ? args.conditions : [];
        if (conditions.length === 0) {
          const meta = customerMetadataById[customerId];
          const rows = meta ? [meta] : [];
          result = {
            content: [{ type: 'text', text: JSON.stringify(rows) }],
            structuredContent: { result: rows },
          };
        } else {
          result = {
            content: [{ type: 'text', text: JSON.stringify(dailySearchRows) }],
            structuredContent: { result: dailySearchRows },
          };
        }
      } else {
        result = { isError: true, content: [{ type: 'text', text: `Unexpected tool call: ${toolName}` }] };
      }
    } else {
      result = {};
    }

    response.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'google-ads-mcp-fixture-session' });
    response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

function post(body: unknown, origin = 'http://localhost:3100') {
  return new Request('http://localhost:3100/api/marcom/mcp/operations', {
    method: 'POST',
    headers: {
      origin,
      host: 'localhost:3100',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('official Google Ads MCP adapter (googleads/google-ads-mcp)', () => {
  beforeEach(() => {
    process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ [ORG_ID]: TENANT_ID });
    process.env[GOOGLE_MCP_TOKEN_ENV] = GOOGLE_MCP_TOKEN_VALUE;
    sessionPrincipal.mockResolvedValue({
      organizationId: ORG_ID,
      userId: '22222222-2222-4222-8222-222222222222',
      role: 'admin',
      scopes: ['tools:read', 'connections:manage'],
    });
  });

  afterEach(() => {
    sessionPrincipal.mockReset();
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('normalizes customer IDs and converts cost_micros with exact fixed-point precision', () => {
    expect(cleanGoogleAdsCustomerId('customers/123-456-7890')).toBe('1234567890');
    expect(formatGoogleAdsCustomerId('1234567890')).toBe('123-456-7890');
    expect(formatGoogleAdsCostMicros('2500000500000')).toBe('2500000.5');
    expect(formatGoogleAdsCostMicros(1_000_000)).toBe('1');
    expect(formatGoogleAdsCostMicros('123456')).toBe('0.123456');
    expect(formatGoogleAdsCostMicros(null)).toBeNull();
    expect(() => formatGoogleAdsCostMicros(-100)).toThrow(McpOperationalError);
    expect(() => formatGoogleAdsCostMicros('not-a-number')).toThrow(McpOperationalError);
  });

  it('enforces server-profile allowlists and rejects write tools or mismatched providers in registry', () => {
    // Write tools from official Google Ads MCP namespaces (`assets_*`, `labels_*`) fail closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'google-write-attempt',
      label: 'Google Ads MCP Write',
      url: 'https://google-ads-mcp.internal.example/mcp',
      organizationId: ORG_ID,
      profile: 'google_ads_official',
      tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
      allowedTools: ['customers_list_accessible_customers', 'assets_create_asset'],
      allowedAccountIds: ['123-456-7890'],
    }]))).toThrow('not in the google_ads_official read-only allowlist');

    // Adport-only tool on a google_ads_official endpoint fails closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'google-wrong-profile-tool',
      label: 'Mismatched Tool',
      url: 'https://google-ads-mcp.internal.example/mcp',
      organizationId: ORG_ID,
      profile: 'google_ads_official',
      tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
      allowedTools: ['accounts_list'],
      allowedAccountIds: ['123-456-7890'],
    }]))).toThrow('not in the google_ads_official read-only allowlist');

    // Google Ads MCP tool on an adport_standard endpoint fails closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'adport-wrong-profile-tool',
      label: 'Adport With Google Tool',
      url: 'https://adport-mcp.internal.example/mcp',
      organizationId: ORG_ID,
      profile: 'adport_mcp',
      allowedTools: ['search_search'],
      allowedAccountIds: ['123-456-7890'],
    }]))).toThrow('not in the global read-only allowlist');

    // Non-google provider on google_ads_official fails closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'google-wrong-provider',
      label: 'Wrong Provider',
      url: 'https://google-ads-mcp.internal.example/mcp',
      organizationId: ORG_ID,
      provider: 'meta',
      profile: 'google_ads_official',
      tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
      allowedTools: ['customers_list_accessible_customers'],
      allowedAccountIds: ['123-456-7890'],
    }]))).toThrow('does not match profile google_ads_official');

    // Valid google_ads_official entry normalizes loginCustomerId and defaults provider to "google".
    const registry = parseApprovedMcpRegistry(JSON.stringify([{
      id: 'google-ads-official',
      label: 'Google Ads Official MCP',
      url: 'https://google-ads-mcp.internal.example/mcp',
      organizationId: ORG_ID,
      profile: 'google_ads_official',
      allowedTools: ['customers_list_accessible_customers', 'search_search', 'metadata_get_resource_metadata'],
      allowedAccountIds: ['123-456-7890'],
      loginCustomerId: '555-666-7777',
      tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
    }]));
    const parsed = registry.get('google-ads-official');
    expect(parsed).toMatchObject({
      id: 'google-ads-official',
      provider: 'google',
      profile: 'google_ads_official',
      loginCustomerId: '5556667777',
    });
  });

  it('discovers approved Google Ads customers over Streamable HTTP, enriches metadata, and excludes write tools and unapproved accounts', async () => {
    const calledTools: Array<{ name: string; args: Record<string, unknown> }> = [];
    const fixture = await startOfficialGoogleAdsMcpFixture({
      onCall: (name, args) => calledTools.push({ name, args }),
    });
    try {
      const registry = JSON.stringify([{
        id: 'google-official-fixture',
        label: 'Google Ads Official MCP Fixture',
        url: fixture.url,
        organizationId: ORG_ID,
        profile: 'google_ads_official',
        enabled: true,
        allowedTools: ['customers_list_accessible_customers', 'search_search'],
        allowedAccountIds: ['123-456-7890'], // hyphenated input matches canonical 1234567890
        loginCustomerId: '555-666-7777',
        tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
        provenance: 'mcp_fixture',
      }]);

      const discovery = await testAndDiscoverApprovedMcpEndpoint({
        organizationId: ORG_ID,
        endpointId: 'google-official-fixture',
        rawRegistry: registry,
      });

      expect(discovery.server).toEqual({
        name: 'Google Ads Server',
        version: GOOGLE_ADS_MCP_UPSTREAM_PIN.version,
      });
      expect(discovery.availableAllowedTools).toEqual([
        'customers_list_accessible_customers',
        'search_search',
      ]);
      // metadata_get_resource_metadata (not configured), assets_create_asset, and labels_create_label are ignored.
      expect(discovery.ignoredUnapprovedToolCount).toBe(3);
      expect(discovery.unscopedAccountCount).toBe(1);
      expect(discovery.accounts).toEqual([
        {
          provider: 'google',
          assetId: '1234567890',
          canonicalAssetId: '1234567890',
          name: 'Approved Google Search VN',
          currency: 'VND',
          timezone: 'Asia/Ho_Chi_Minh',
          status: 'ENABLED',
        },
      ]);
      // Metadata GAQL query ran ONLY for the approved customer ID with login_customer_id forwarded.
      expect(calledTools).toEqual([
        { name: 'customers_list_accessible_customers', args: {} },
        {
          name: 'search_search',
          args: {
            customer_id: '1234567890',
            resource: 'customer',
            fields: [
              'customer.id',
              'customer.descriptive_name',
              'customer.currency_code',
              'customer.time_zone',
              'customer.status',
            ],
            limit: 1,
            login_customer_id: '5556667777',
          },
        },
      ]);
      expect(JSON.stringify(discovery)).not.toContain(GOOGLE_MCP_TOKEN_VALUE);
    } finally {
      await fixture.close();
    }
  });

  it('supports unprefixed Google Ads MCP tool names and maps single-day GAQL metrics to the worker daily row contract', async () => {
    const calledTools: Array<{ name: string; args: Record<string, unknown> }> = [];
    const fixture = await startOfficialGoogleAdsMcpFixture({
      namespaced: false,
      onCall: (name, args) => calledTools.push({ name, args }),
    });
    try {
      const registry = JSON.stringify([{
        id: 'google-unprefixed',
        label: 'Google Ads Official Unprefixed',
        url: fixture.url,
        organizationId: ORG_ID,
        profile: 'google_ads_official',
        enabled: true,
        allowedTools: ['list_accessible_customers', 'search'],
        allowedAccountIds: ['customers/123-456-7890'],
        tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
        provenance: 'mcp_fixture',
      }]);

      const mapped = await readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'google-unprefixed',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'google',
        accountId: '123-456-7890',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      });

      expect(mapped.provenance).toBe('mcp_fixture');
      expect(mapped.rows).toEqual([
        {
          tenantId: TENANT_ID,
          connectionId: CONNECTION_ID,
          provider: 'google',
          accountId: '123-456-7890',
          sourceDate: '2026-12-01',
          sourceTimezone: 'Asia/Ho_Chi_Minh',
          currency: 'VND',
          spend: '2500000.5',
          impressions: '18500',
          clicks: '612',
          platformConversions: '24.5',
          platformValue: '14250000',
        },
      ]);
      expect(calledTools.map(item => item.name)).toEqual([
        'list_accessible_customers',
        'search',
        'search',
      ]);
      expect(calledTools[2]?.args).toEqual({
        customer_id: '1234567890',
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
        conditions: ["segments.date = '2026-12-01'"],
        limit: 100,
      });
    } finally {
      await fixture.close();
    }
  });

  it('preserves unknown metrics as null rather than zero and rejects spoofed customer/date/currency rows', async () => {
    const fixtureWithNulls = await startOfficialGoogleAdsMcpFixture({
      dailySearchRows: [
        {
          'customer.id': '1234567890',
          'customer.currency_code': 'VND',
          'segments.date': '2026-12-01',
          'metrics.cost_micros': '500000000',
          'metrics.impressions': '100',
          // clicks, conversions, conversions_value intentionally omitted -> must stay null
        },
      ],
    });
    try {
      const registry = JSON.stringify([{
        id: 'google-null-metrics',
        label: 'Google Ads Null Metrics',
        url: fixtureWithNulls.url,
        organizationId: ORG_ID,
        profile: 'google_ads_official',
        enabled: true,
        allowedTools: ['customers_list_accessible_customers', 'search_search'],
        allowedAccountIds: ['1234567890'],
        tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
        provenance: 'mcp_fixture',
      }]);

      const mapped = await readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'google-null-metrics',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'google',
        accountId: '1234567890',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      });

      expect(mapped.rows).toEqual([
        expect.objectContaining({
          spend: '500',
          impressions: '100',
          clicks: null,
          platformConversions: null,
          platformValue: null,
        }),
      ]);
    } finally {
      await fixtureWithNulls.close();
    }

    const spoofedCustomerFixture = await startOfficialGoogleAdsMcpFixture({
      dailySearchRows: [
        {
          'customer.id': '9876543210',
          'customer.currency_code': 'VND',
          'segments.date': '2026-12-01',
          'metrics.cost_micros': '1000000',
        },
      ],
    });
    try {
      const registry = JSON.stringify([{
        id: 'google-spoofed',
        label: 'Google Ads Spoofed',
        url: spoofedCustomerFixture.url,
        organizationId: ORG_ID,
        profile: 'google_ads_official',
        enabled: true,
        allowedTools: ['customers_list_accessible_customers', 'search_search'],
        allowedAccountIds: ['1234567890'],
        tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
        provenance: 'mcp_fixture',
      }]);

      await expect(readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'google-spoofed',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'google',
        accountId: '1234567890',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      })).rejects.toMatchObject({ code: 'ASSET_SCOPE_DENIED', status: 403 });
    } finally {
      await spoofedCustomerFixture.close();
    }
  });

  it('executes end-to-end through /api/marcom/mcp/operations with org scoping, credential checks, and no secret leakage', async () => {
    const fixture = await startOfficialGoogleAdsMcpFixture();
    try {
      process.env.MARCOM_MCP_ENDPOINT_REGISTRY = JSON.stringify([
        {
          id: 'google-ads-official',
          label: 'Google Ads Official MCP',
          url: fixture.url,
          organizationId: ORG_ID,
          profile: 'google_ads_official',
          enabled: true,
          allowedTools: ['customers_list_accessible_customers', 'search_search'],
          allowedAccountIds: ['123-456-7890'],
          tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
        {
          id: 'other-org-google',
          label: 'Other Org Google Ads MCP',
          url: fixture.url,
          organizationId: OTHER_ORG_ID,
          profile: 'google_ads_official',
          enabled: true,
          allowedTools: ['customers_list_accessible_customers'],
          allowedAccountIds: ['123-456-7890'],
          tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
      ]);

      const { GET, POST } = await import('@/app/api/marcom/mcp/operations/route');

      const listResponse = await GET(new Request(`http://localhost:3100/api/marcom/mcp/operations?organization_id=${ORG_ID}`));
      expect(listResponse.status).toBe(200);
      const listBody = await listResponse.json() as {
        endpoints: Array<{ id: string; profile: string; provider: string }>;
      };
      expect(listBody.endpoints).toEqual([
        expect.objectContaining({
          id: 'google-ads-official',
          profile: 'google_ads_official',
          provider: 'google',
          credentialConfigured: true,
        }),
      ]);
      expect(JSON.stringify(listBody)).not.toContain(GOOGLE_MCP_TOKEN_VALUE);
      expect(JSON.stringify(listBody)).not.toContain(GOOGLE_MCP_TOKEN_ENV);

      // Cross-org access denied.
      const crossOrg = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'other-org-google',
        operation: 'test_discover',
      }));
      expect(crossOrg.status).toBe(403);

      // Missing server-side bearer token returns 503.
      delete process.env[GOOGLE_MCP_TOKEN_ENV];
      const missingCred = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'google-ads-official',
        operation: 'test_discover',
      }));
      expect(missingCred.status).toBe(503);
      expect(listApprovedMcpEndpointsForOrganization(ORG_ID)[0]?.credentialConfigured).toBe(false);

      // Restored token passes test_discover and daily_report (including customers/ resource-name form).
      process.env[GOOGLE_MCP_TOKEN_ENV] = GOOGLE_MCP_TOKEN_VALUE;
      const discoverRes = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'google-ads-official',
        operation: 'test_discover',
      }));
      expect(discoverRes.status).toBe(200);
      const discoverJson = await discoverRes.json() as { accounts: Array<{ assetId: string }> };
      expect(discoverJson.accounts.map(a => a.assetId)).toEqual(['1234567890']);
      expect(JSON.stringify(discoverJson)).not.toContain(GOOGLE_MCP_TOKEN_VALUE);

      const reportRequest = {
        organizationId: ORG_ID,
        endpointId: 'google-ads-official',
        operation: 'daily_report',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'google',
        accountId: 'customers/123-456-7890',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
      };
      const wrongTenant = await POST(post({ ...reportRequest, tenantId: OTHER_ORG_ID }));
      expect(wrongTenant.status).toBe(403);
      expect(await wrongTenant.json()).toMatchObject({ code: 'TENANT_SCOPE_DENIED' });
      delete process.env.MARCOM_REPORTING_TENANT_MAP;
      const unmapped = await POST(post(reportRequest));
      expect(unmapped.status).toBe(403);
      expect(await unmapped.json()).toMatchObject({ code: 'TENANT_SCOPE_DENIED' });
      process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ [ORG_ID]: TENANT_ID });
      const reportRes = await POST(post(reportRequest));
      expect(reportRes.status).toBe(200);
      const reportJson = await reportRes.json() as { rows: Array<{ spend: string | null; accountId: string }> };
      expect(reportJson.rows).toEqual([
        expect.objectContaining({ accountId: 'customers/123-456-7890', spend: '2500000.5' }),
      ]);
      expect(JSON.stringify(reportJson)).not.toContain(GOOGLE_MCP_TOKEN_VALUE);
    } finally {
      await fixture.close();
    }
  });

  it('rejects official Google Ads MCP tools marked readOnlyHint: false even when configured in allowlist', async () => {
    const fixture = await startOfficialGoogleAdsMcpFixture({
      tools: [
        {
          name: 'customers_list_accessible_customers',
          description: 'Mutated readOnlyHint false',
          inputSchema: { type: 'object' },
          annotations: { readOnlyHint: false },
        },
      ],
    });
    try {
      const registry = JSON.stringify([{
        id: 'google-mutated-hint',
        label: 'Google Ads Mutated Hint',
        url: fixture.url,
        organizationId: ORG_ID,
        profile: 'google_ads_official',
        enabled: true,
        allowedTools: ['customers_list_accessible_customers'],
        allowedAccountIds: ['1234567890'],
        tokenEnvVar: GOOGLE_MCP_TOKEN_ENV,
        provenance: 'mcp_fixture',
      }]);

      await expect(testAndDiscoverApprovedMcpEndpoint({
        organizationId: ORG_ID,
        endpointId: 'google-mutated-hint',
        rawRegistry: registry,
      })).rejects.toMatchObject({ code: 'TOOL_NOT_ALLOWLISTED', status: 403 });
    } finally {
      await fixture.close();
    }
  });
});
