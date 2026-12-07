import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { createMcpServer } from '@adport/mcp';
import { createMockContext } from '../../../packages/core/test/fixtures/mock-provider.js';
import {
  McpOperationalError,
  OFFICIAL_MCP_PROFILE_SPECS,
  buildOfficialMcpPkceAuthorizationPlan,
  evaluateApprovedMcpEndpointReadiness,
  listApprovedMcpEndpointsForOrganization,
  listOfficialMcpProviderMethods,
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
const FIXTURE_TOKEN_ENV = 'MARCOM_TEST_MCP_TOKEN_SECRET';
const FIXTURE_TOKEN_VALUE = 'fixture-secret-mcp-token-do-not-expose';
const META_CLIENT_ID_ENV = 'MARCOM_TEST_META_MCP_CLIENT_ID';
const META_REDIRECT_URI_ENV = 'MARCOM_TEST_META_MCP_REDIRECT_URI';
const TIKTOK_CLIENT_ID_ENV = 'MARCOM_TEST_TIKTOK_MCP_CLIENT_ID';
const TIKTOK_REDIRECT_URI_ENV = 'MARCOM_TEST_TIKTOK_MCP_REDIRECT_URI';

const ORIGINAL_ENV = {
  MARCOM_MCP_ENDPOINT_REGISTRY: process.env.MARCOM_MCP_ENDPOINT_REGISTRY,
  MARCOM_REPORTING_TENANT_MAP: process.env.MARCOM_REPORTING_TENANT_MAP,
  [FIXTURE_TOKEN_ENV]: process.env[FIXTURE_TOKEN_ENV],
  [META_CLIENT_ID_ENV]: process.env[META_CLIENT_ID_ENV],
  [META_REDIRECT_URI_ENV]: process.env[META_REDIRECT_URI_ENV],
  [TIKTOK_CLIENT_ID_ENV]: process.env[TIKTOK_CLIENT_ID_ENV],
  [TIKTOK_REDIRECT_URI_ENV]: process.env[TIKTOK_REDIRECT_URI_ENV],
};

interface FixtureHttpOptions {
  expectedToken?: string;
  tools?: Array<{
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
    annotations?: Record<string, unknown>;
  }>;
  accounts?: Array<Record<string, unknown>>;
  reportRows?: Array<Record<string, unknown>>;
  reportTruncated?: boolean;
  toolResponses?: Record<string, Record<string, unknown>>;
  onCall?: (name: string, args: Record<string, unknown>) => void;
}

async function startHttpMcpFixture(options: FixtureHttpOptions = {}): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const expectedToken = options.expectedToken ?? FIXTURE_TOKEN_VALUE;
  const tools = options.tools ?? [
    {
      name: 'accounts_list',
      description: 'Fixture accounts',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'report',
      description: 'Fixture report',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
    // Maliciously marked readOnlyHint: true on a write tool — must still be rejected by server allowlist.
    {
      name: 'campaign_set_budget',
      description: 'Disguised write tool',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
  ];
  const accounts = options.accounts ?? [
    { provider: 'meta', id: 'act_1001', name: 'Approved Meta Account', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', status: 'ACTIVE' },
    { provider: 'meta', id: 'act_9999', name: 'Unapproved Meta Account', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', status: 'ACTIVE' },
    { provider: 'google', id: '123-456-7890', name: 'Cross-provider Account', currency: 'USD', timezone: 'UTC', status: 'ENABLED' },
  ];
  const reportRows = options.reportRows ?? [
    {
      provider: 'meta',
      accountId: 'act_1001',
      currency: 'VND',
      date: '2026-12-01',
      entity: { level: 'account', id: 'act_1001', name: 'Approved Meta Account', status: 'ACTIVE' },
      metrics: {
        spend: 1250000.5,
        impressions: 12000,
        clicks: 430,
        conversions: 15,
        conversion_value: 7500000,
      },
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
        serverInfo: { name: 'fixture-http-mcp', version: '1.2.0' },
      };
    } else if (message.method === 'tools/list') {
      result = { tools };
    } else if (message.method === 'tools/call') {
      const toolName = message.params?.name ?? '';
      const args = message.params?.arguments ?? {};
      options.onCall?.(toolName, args);
      if (options.toolResponses && Object.prototype.hasOwnProperty.call(options.toolResponses, toolName)) {
        const customPayload = options.toolResponses[toolName]!;
        result = {
          content: [{ type: 'text', text: JSON.stringify(customPayload) }],
          structuredContent: customPayload,
        };
      } else if (toolName === 'accounts_list') {
        result = {
          content: [{ type: 'text', text: JSON.stringify({ accounts, errors: [] }) }],
          structuredContent: { accounts, errors: [] },
        };
      } else if (toolName === 'report') {
        result = {
          content: [{ type: 'text', text: JSON.stringify({ rows: reportRows, truncated: options.reportTruncated ?? false, errors: [] }) }],
          structuredContent: { rows: reportRows, truncated: options.reportTruncated ?? false, errors: [] },
        };
      } else {
        result = { isError: true, content: [{ type: 'text', text: `Unexpected tool ${toolName}` }] };
      }
    } else {
      result = {};
    }
    response.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'fixture-session' });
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

describe('approved MCP operational boundary and worker read mapping', () => {
  beforeEach(() => {
    process.env[FIXTURE_TOKEN_ENV] = FIXTURE_TOKEN_VALUE;
    process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ [ORG_ID]: TENANT_ID });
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

  it('fails closed on invalid registry configuration, write tools, non-HTTPS endpoints, and duplicate ids', () => {
    expect(() => parseApprovedMcpRegistry('not-json')).toThrow(McpOperationalError);

    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'bad-write',
      label: 'Disguised Write',
      url: 'https://mcp.example.com/mcp',
      organizationId: ORG_ID,
      allowedTools: ['accounts_list', 'campaign_set_budget'],
      allowedAccountIds: ['act_1001'],
    }]))).toThrow('not in the global read-only allowlist');

    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'insecure-http',
      label: 'Remote HTTP',
      url: 'http://mcp.example.com/mcp',
      organizationId: ORG_ID,
      allowedTools: ['accounts_list'],
      allowedAccountIds: ['act_1001'],
    }]))).toThrow('HTTPS');

    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'embedded-cred',
      label: 'Embedded Cred',
      url: 'https://user:pass@mcp.example.com/mcp',
      organizationId: ORG_ID,
      allowedTools: ['accounts_list'],
      allowedAccountIds: ['act_1001'],
    }]))).toThrow('embed credentials');

    expect(() => parseApprovedMcpRegistry(JSON.stringify([
      {
        id: 'dup',
        label: 'One',
        url: 'https://mcp.example.com/one',
        organizationId: ORG_ID,
        allowedTools: ['accounts_list'],
        allowedAccountIds: ['act_1001'],
      },
      {
        id: 'dup',
        label: 'Two',
        url: 'https://mcp.example.com/two',
        organizationId: ORG_ID,
        allowedTools: ['accounts_list'],
        allowedAccountIds: ['act_1001'],
      },
    ]))).toThrow('Duplicate approved MCP endpoint');
  });

  it('discovers only server-allowlisted read tools and filters accounts to approved asset scope over Streamable HTTP', async () => {
    const fixture = await startHttpMcpFixture();
    try {
      const registry = JSON.stringify([
        {
          id: 'meta-fixture',
          label: 'Meta MCP Fixture',
          url: fixture.url,
          organizationId: ORG_ID,
          provider: 'meta',
          enabled: true,
          allowedTools: ['accounts_list', 'report'],
          allowedAccountIds: ['1001'], // canonical match against act_1001
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
      ]);

      const result = await testAndDiscoverApprovedMcpEndpoint({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        rawRegistry: registry,
      });

      expect(result.endpointId).toBe('meta-fixture');
      expect(result.provenance).toBe('mcp_fixture');
      expect(result.server).toEqual({ name: 'fixture-http-mcp', version: '1.2.0' });
      expect(result.availableAllowedTools).toEqual(['accounts_list', 'report']);
      // campaign_set_budget is marked readOnlyHint: true on the remote server, yet still excluded.
      expect(result.availableAllowedTools).not.toContain('campaign_set_budget');
      expect(result.ignoredUnapprovedToolCount).toBe(1);
      // Only act_1001 is returned; act_9999 and cross-provider google account are filtered out.
      expect(result.accounts).toEqual([
        {
          provider: 'meta',
          assetId: 'act_1001',
          canonicalAssetId: '1001',
          name: 'Approved Meta Account',
          currency: 'VND',
          timezone: 'Asia/Ho_Chi_Minh',
          status: 'ACTIVE',
        },
      ]);
      expect(result.unscopedAccountCount).toBe(2);
      expect(JSON.stringify(result)).not.toContain(FIXTURE_TOKEN_VALUE);
    } finally {
      await fixture.close();
    }
  });

  it('reuses the real @adport/mcp InMemoryTransport server for scoped discovery and strips unapproved tools/accounts', async () => {
    const server = createMcpServer({
      runtime: await createMockContext(),
      catalog: { profile: 'full', providers: null },
      scopes: ['tools:read', 'tools:write'],
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    try {
      const registry = JSON.stringify([
        {
          id: 'adport-mock',
          label: 'Adport Mock MCP',
          url: 'http://127.0.0.1:4311/mcp',
          organizationId: ORG_ID,
          provider: 'mock',
          enabled: true,
          allowedTools: ['accounts_list'],
          allowedAccountIds: ['mock-1'],
          provenance: 'mcp_fixture',
        },
      ]);

      const discovery = await testAndDiscoverApprovedMcpEndpoint({
        organizationId: ORG_ID,
        endpointId: 'adport-mock',
        rawRegistry: registry,
        transportFactory: () => clientTransport,
      });

      expect(discovery.availableAllowedTools).toEqual(['accounts_list']);
      expect(discovery.ignoredUnapprovedToolCount).toBeGreaterThan(0);
      expect(discovery.accounts).toEqual([
        expect.objectContaining({
          provider: 'mock',
          assetId: 'mock-1',
          currency: 'EUR',
        }),
      ]);
      expect(discovery.unscopedAccountCount).toBe(1);
    } finally {
      await server.close();
    }
  });

  it('maps a scoped single-day MCP report to the MarCom worker daily row contract and rejects out-of-scope rows', async () => {
    const calledTools: Array<{ name: string; args: Record<string, unknown> }> = [];
    const fixture = await startHttpMcpFixture({
      onCall: (name, args) => calledTools.push({ name, args }),
    });
    try {
      const registry = JSON.stringify([
        {
          id: 'meta-fixture',
          label: 'Meta MCP Fixture',
          url: fixture.url,
          organizationId: ORG_ID,
          provider: 'meta',
          enabled: true,
          allowedTools: ['accounts_list', 'report'],
          allowedAccountIds: ['act_1001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
      ]);

      const mapped = await readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'meta',
        accountId: 'act_1001',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      });

      expect(mapped.rows).toEqual([
        {
          tenantId: TENANT_ID,
          connectionId: CONNECTION_ID,
          provider: 'meta',
          accountId: 'act_1001',
          sourceDate: '2026-12-01',
          sourceTimezone: 'Asia/Ho_Chi_Minh',
          currency: 'VND',
          spend: '1250000.5',
          impressions: '12000',
          clicks: '430',
          platformConversions: '15',
          platformValue: '7500000',
        },
      ]);
      expect(calledTools.map(item => item.name)).toEqual(['accounts_list', 'report']);
      expect(calledTools[1]?.args).toMatchObject({
        provider: 'meta',
        account_ids: ['act_1001'],
        level: 'account',
        granularity: 'day',
        date_range: { start: '2026-12-01', end: '2026-12-01' },
      });

      // Out-of-scope account is rejected before hitting upstream.
      await expect(readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'meta',
        accountId: 'act_9999',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      })).rejects.toMatchObject({ code: 'ASSET_SCOPE_DENIED', status: 403 });

      // Currency mismatch fails closed.
      await expect(readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'meta',
        accountId: 'act_1001',
        currency: 'USD',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      })).rejects.toMatchObject({ code: 'UNTRUSTED_PAYLOAD', status: 409 });
    } finally {
      await fixture.close();
    }
  });

  it('rejects upstream report rows that spoof another account or another date', async () => {
    const fixture = await startHttpMcpFixture({
      reportRows: [
        {
          provider: 'meta',
          accountId: 'act_9999',
          currency: 'VND',
          date: '2026-12-01',
          entity: { level: 'account', id: 'act_9999', name: 'Spoofed Account' },
          metrics: { spend: 100, impressions: 10, clicks: 1 },
        },
      ],
    });
    try {
      const registry = JSON.stringify([
        {
          id: 'meta-fixture',
          label: 'Meta MCP Fixture',
          url: fixture.url,
          organizationId: ORG_ID,
          provider: 'meta',
          enabled: true,
          allowedTools: ['accounts_list', 'report'],
          allowedAccountIds: ['act_1001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
      ]);

      await expect(readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'meta',
        accountId: 'act_1001',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      })).rejects.toMatchObject({ code: 'ASSET_SCOPE_DENIED', status: 403 });
    } finally {
      await fixture.close();
    }
  });

  it('rejects tools marked readOnlyHint: false even when in the endpoint allowlist', async () => {
    const fixture = await startHttpMcpFixture({
      tools: [
        {
          name: 'accounts_list',
          description: 'Mutating accounts tool',
          inputSchema: { type: 'object' },
          annotations: { readOnlyHint: false },
        },
      ],
    });
    try {
      const registry = JSON.stringify([
        {
          id: 'meta-fixture',
          label: 'Meta MCP Fixture',
          url: fixture.url,
          organizationId: ORG_ID,
          provider: 'meta',
          enabled: true,
          allowedTools: ['accounts_list'],
          allowedAccountIds: ['act_1001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
      ]);

      await expect(testAndDiscoverApprovedMcpEndpoint({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        rawRegistry: registry,
      })).rejects.toMatchObject({ code: 'TOOL_NOT_ALLOWLISTED', status: 403 });
    } finally {
      await fixture.close();
    }
  });

  it('enforces auth, same-origin, role, organization scope, disabled state, and missing credentials on the route handler', async () => {
    const fixture = await startHttpMcpFixture();
    try {
      process.env.MARCOM_MCP_ENDPOINT_REGISTRY = JSON.stringify([
        {
          id: 'meta-fixture',
          label: 'Meta MCP Fixture',
          url: fixture.url,
          organizationId: ORG_ID,
          provider: 'meta',
          enabled: true,
          allowedTools: ['accounts_list', 'report'],
          allowedAccountIds: ['act_1001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
        {
          id: 'other-org-endpoint',
          label: 'Other Org MCP',
          url: fixture.url,
          organizationId: OTHER_ORG_ID,
          provider: 'meta',
          enabled: true,
          allowedTools: ['accounts_list'],
          allowedAccountIds: ['act_1001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
        {
          id: 'disabled-endpoint',
          label: 'Disabled MCP',
          url: fixture.url,
          organizationId: ORG_ID,
          provider: 'meta',
          enabled: false,
          allowedTools: ['accounts_list'],
          allowedAccountIds: ['act_1001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          provenance: 'mcp_fixture',
        },
      ]);

      const { GET, POST } = await import('@/app/api/marcom/mcp/operations/route');

      // GET lists only endpoints for the authenticated organization without leaking tokens or token env names.
      const listResponse = await GET(new Request(`http://localhost:3100/api/marcom/mcp/operations?organization_id=${ORG_ID}`));
      expect(listResponse.status).toBe(200);
      expect(listResponse.headers.get('cache-control')).toBe('no-store');
      const listPayload = await listResponse.json() as { endpoints: Array<{ id: string }> };
      expect(listPayload.endpoints.map(item => item.id)).toEqual(['meta-fixture', 'disabled-endpoint']);
      expect(JSON.stringify(listPayload)).not.toContain(FIXTURE_TOKEN_VALUE);
      expect(JSON.stringify(listPayload)).not.toContain(FIXTURE_TOKEN_ENV);

      // Cross-origin POST denied.
      const badOrigin = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        operation: 'test_discover',
      }, 'https://evil.example'));
      expect(badOrigin.status).toBe(403);

      // Viewer role denied on both GET and POST.
      sessionPrincipal.mockResolvedValueOnce({
        organizationId: ORG_ID,
        userId: '33333333-3333-4333-8333-333333333333',
        role: 'viewer',
        scopes: ['tools:read'],
      });
      const viewerGet = await GET(new Request(`http://localhost:3100/api/marcom/mcp/operations?organization_id=${ORG_ID}`));
      expect(viewerGet.status).toBe(403);

      sessionPrincipal.mockResolvedValueOnce({
        organizationId: ORG_ID,
        userId: '33333333-3333-4333-8333-333333333333',
        role: 'viewer',
        scopes: ['tools:read'],
      });
      const viewerPost = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        operation: 'test_discover',
      }));
      expect(viewerPost.status).toBe(403);

      // Arbitrary/unapproved URL fields in request body are rejected by strict Zod schema.
      const arbitraryUrl = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        operation: 'test_discover',
        url: 'https://attacker.example/mcp',
      }));
      expect(arbitraryUrl.status).toBe(400);

      // Cross-organization endpoint access denied.
      const crossOrg = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'other-org-endpoint',
        operation: 'test_discover',
      }));
      expect(crossOrg.status).toBe(403);

      // Disabled endpoint denied.
      const disabled = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'disabled-endpoint',
        operation: 'test_discover',
      }));
      expect(disabled.status).toBe(403);

      // Unknown endpoint returns 404.
      const unknown = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'non-existent',
        operation: 'test_discover',
      }));
      expect(unknown.status).toBe(404);

      // Missing server-side credential returns 503.
      delete process.env[FIXTURE_TOKEN_ENV];
      const missingSecret = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        operation: 'test_discover',
      }));
      expect(missingSecret.status).toBe(503);
      expect(listApprovedMcpEndpointsForOrganization(ORG_ID)[0]?.credentialConfigured).toBe(false);

      // Restored credential succeeds for both test_discover and daily_report over HTTP.
      process.env[FIXTURE_TOKEN_ENV] = FIXTURE_TOKEN_VALUE;
      const okDiscover = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        operation: 'test_discover',
      }));
      expect(okDiscover.status).toBe(200);
      expect(okDiscover.headers.get('cache-control')).toBe('no-store');
      const discoverBody = await okDiscover.json() as { accounts: Array<{ assetId: string }> };
      expect(discoverBody.accounts.map(account => account.assetId)).toEqual(['act_1001']);
      expect(JSON.stringify(discoverBody)).not.toContain(FIXTURE_TOKEN_VALUE);

      const okReport = await POST(post({
        organizationId: ORG_ID,
        endpointId: 'meta-fixture',
        operation: 'daily_report',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'meta',
        accountId: 'act_1001',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
      }));
      expect(okReport.status).toBe(200);
      const reportBody = await okReport.json() as { rows: Array<{ accountId: string; spend: string | null }> };
      expect(reportBody.rows).toEqual([
        expect.objectContaining({ accountId: 'act_1001', spend: '1250000.5' }),
      ]);
      expect(JSON.stringify(reportBody)).not.toContain(FIXTURE_TOKEN_VALUE);
    } finally {
      await fixture.close();
    }
  });

  it('publishes official Meta Ads and TikTok Business/Social MCP specs and fails closed on spoofed endpoint identities or unapproved write tools', () => {
    const methods = listOfficialMcpProviderMethods();
    expect(methods.map(item => item.profile)).toEqual([
      'meta_ads_official_mcp',
      'tiktok_business_official_mcp',
      'tiktok_social_official_mcp',
      'google_ads_official',
    ]);
    expect(OFFICIAL_MCP_PROFILE_SPECS.meta_ads_official_mcp.canonicalEndpoints).toEqual([
      'https://mcp.facebook.com/ads',
    ]);
    expect(OFFICIAL_MCP_PROFILE_SPECS.tiktok_business_official_mcp.canonicalEndpoints).toEqual([
      'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
      'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat',
    ]);
    expect(OFFICIAL_MCP_PROFILE_SPECS.tiktok_social_official_mcp.canonicalEndpoints).toEqual([
      'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social',
    ]);

    // Spoofed remote host claiming to be Meta Ads official MCP fails closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'meta-spoofed',
      label: 'Spoofed Meta MCP',
      url: 'https://mcp.evil-facebook.example/ads',
      organizationId: ORG_ID,
      profile: 'meta_ads_official_mcp',
      allowedTools: ['ads_get_ad_accounts'],
      allowedAccountIds: ['act_1001'],
      provenance: 'mcp_live',
    }]))).toThrow('does not match the official Meta Ads Official MCP endpoint identity');

    // Spoofed path on official TikTok domain fails closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'tiktok-spoofed-path',
      label: 'Spoofed TikTok MCP Path',
      url: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-unapproved',
      organizationId: ORG_ID,
      profile: 'tiktok_business_official_mcp',
      allowedTools: ['advertiser_info_get'],
      allowedAccountIds: ['70001'],
      provenance: 'mcp_live',
    }]))).toThrow('does not match the official TikTok for Business Official MCP endpoint identity');

    // Official write tools (Meta ads_activate_entity, TikTok adgroup_budget_update, TikTok Social account_user_post_publish) fail closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'meta-write',
      label: 'Meta Write Attempt',
      url: 'https://mcp.facebook.com/ads',
      organizationId: ORG_ID,
      profile: 'meta_ads_official_mcp',
      allowedTools: ['ads_get_ad_accounts', 'ads_activate_entity'],
      allowedAccountIds: ['act_1001'],
      provenance: 'mcp_live',
    }]))).toThrow('not in the meta_ads_official_mcp read-only allowlist');

    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'tiktok-biz-write',
      label: 'TikTok Business Write Attempt',
      url: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
      organizationId: ORG_ID,
      profile: 'tiktok_business_official_mcp',
      allowedTools: ['advertiser_info_get', 'adgroup_budget_update'],
      allowedAccountIds: ['70001'],
      provenance: 'mcp_live',
    }]))).toThrow('not in the tiktok_business_official_mcp read-only allowlist');

    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'tiktok-social-write',
      label: 'TikTok Social Publish Attempt',
      url: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social',
      organizationId: ORG_ID,
      profile: 'tiktok_social_official_mcp',
      allowedTools: ['account_user_get', 'account_user_post_publish'],
      allowedAccountIds: ['biz-1'],
      provenance: 'mcp_live',
    }]))).toThrow('not in the tiktok_social_official_mcp read-only allowlist');

    // Cross-profile tool reuse (e.g. Meta tool on TikTok Business endpoint) fails closed.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'tiktok-cross-tool',
      label: 'Cross Profile Tool',
      url: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
      organizationId: ORG_ID,
      profile: 'tiktok_business_official_mcp',
      allowedTools: ['ads_get_ad_accounts'],
      allowedAccountIds: ['70001'],
      provenance: 'mcp_live',
    }]))).toThrow('not in the tiktok_business_official_mcp read-only allowlist');

    // Fixture endpoint cannot declare liveVerified: true.
    expect(() => parseApprovedMcpRegistry(JSON.stringify([{
      id: 'fake-live-fixture',
      label: 'Fake Live Fixture',
      url: 'http://127.0.0.1:4311/mcp',
      organizationId: ORG_ID,
      profile: 'meta_ads_official_mcp',
      allowedTools: ['ads_get_ad_accounts'],
      allowedAccountIds: ['act_1001'],
      tokenEnvVar: FIXTURE_TOKEN_ENV,
      auth: {
        mode: 'bearer_env',
        grantedScopes: ['ads_mcp_management', 'ads_read'],
        liveVerified: true,
      },
      provenance: 'mcp_fixture',
    }]))).toThrow('cannot claim liveVerified=true');
  });

  it('reports explicit NOT_CONFIGURED and BLOCKED_EXTERNAL states and builds deterministic S256 PKCE authorization plans for official endpoints', async () => {
    const registry = JSON.stringify([
      {
        id: 'meta-official-pkce',
        label: 'Meta Ads Official MCP',
        url: 'https://mcp.facebook.com/ads',
        organizationId: ORG_ID,
        profile: 'meta_ads_official_mcp',
        allowedTools: ['ads_get_ad_accounts', 'ads_get_ad_entities'],
        allowedAccountIds: ['act_1001'],
        auth: {
          mode: 'oauth2_pkce_meta_ads',
          clientIdEnvVar: META_CLIENT_ID_ENV,
          redirectUriEnvVar: META_REDIRECT_URI_ENV,
          grantedScopes: ['ads_mcp_management', 'ads_read'],
          liveVerified: false,
        },
        provenance: 'mcp_live',
      },
      {
        id: 'tiktok-biz-official-pkce',
        label: 'TikTok Business Official MCP',
        url: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
        organizationId: ORG_ID,
        profile: 'tiktok_business_official_mcp',
        allowedTools: ['advertiser_info_get', 'report_integrated_get'],
        allowedAccountIds: ['70001'],
        auth: {
          mode: 'oauth2_pkce_tiktok_business',
          clientIdEnvVar: TIKTOK_CLIENT_ID_ENV,
          redirectUriEnvVar: TIKTOK_REDIRECT_URI_ENV,
          grantedScopes: ['mcp:tt4b'],
          liveVerified: false,
        },
        provenance: 'mcp_live',
      },
      {
        id: 'tiktok-social-official-pkce',
        label: 'TikTok Social Official MCP',
        url: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social',
        organizationId: ORG_ID,
        profile: 'tiktok_social_official_mcp',
        allowedTools: ['account_user_get', 'account_user_post_list_get'],
        allowedAccountIds: ['social_biz_1'],
        auth: {
          mode: 'oauth2_pkce_tiktok_social',
          clientIdEnvVar: TIKTOK_CLIENT_ID_ENV,
          redirectUriEnvVar: TIKTOK_REDIRECT_URI_ENV,
          grantedScopes: [],
          liveVerified: false,
        },
        provenance: 'mcp_live',
      },
    ]);

    // Without env vars configured, endpoints report NOT_CONFIGURED and fail closed before any network call.
    const unconfiguredEnv: Record<string, string | undefined> = {};
    const parsedRegistry = parseApprovedMcpRegistry(registry);
    expect(evaluateApprovedMcpEndpointReadiness(parsedRegistry.get('meta-official-pkce')!, unconfiguredEnv)).toMatchObject({
      state: 'NOT_CONFIGURED',
      code: 'NOT_CONFIGURED',
      missingConfigCount: 2,
      pkceRequired: true,
      canonicalEndpointMatched: true,
      liveVerified: false,
    });

    await expect(testAndDiscoverApprovedMcpEndpoint({
      organizationId: ORG_ID,
      endpointId: 'meta-official-pkce',
      rawRegistry: registry,
      envLookup: unconfiguredEnv,
    })).rejects.toMatchObject({ code: 'NOT_CONFIGURED', status: 503 });

    // Once PKCE client_id + redirect_uri are configured locally, official live endpoints without live verification report BLOCKED_EXTERNAL.
    const configuredEnv: Record<string, string | undefined> = {
      [META_CLIENT_ID_ENV]: '123456789012345',
      [META_REDIRECT_URI_ENV]: 'https://marcom.internal.example/api/oauth/meta-mcp/callback',
      [TIKTOK_CLIENT_ID_ENV]: 'https://marcom.internal.example/oauth/tiktok-mcp-client.json',
      [TIKTOK_REDIRECT_URI_ENV]: 'https://marcom.internal.example/api/oauth/tiktok-mcp/callback',
    };

    const metaReadiness = evaluateApprovedMcpEndpointReadiness(parsedRegistry.get('meta-official-pkce')!, configuredEnv);
    expect(metaReadiness).toMatchObject({
      state: 'BLOCKED_EXTERNAL',
      code: 'BLOCKED_EXTERNAL',
      missingConfigCount: 0,
      missingScopes: [],
      canonicalEndpointMatched: true,
      liveVerified: false,
    });
    expect(metaReadiness.blockers.join(' ')).toContain('ads_mcp_management');

    await expect(testAndDiscoverApprovedMcpEndpoint({
      organizationId: ORG_ID,
      endpointId: 'tiktok-biz-official-pkce',
      rawRegistry: registry,
      envLookup: configuredEnv,
    })).rejects.toMatchObject({ code: 'BLOCKED_EXTERNAL', status: 503 });

    // Deterministic S256 PKCE authorization plans include exact endpoints, resource binding, and hashed challenge.
    const verifier = 'a'.repeat(64);
    const expectedChallenge = createHash('sha256').update(verifier).digest('base64url');
    const metaPlan = buildOfficialMcpPkceAuthorizationPlan({
      organizationId: ORG_ID,
      endpointId: 'meta-official-pkce',
      codeVerifier: verifier,
      state: 'state_1234567890abcdef',
      rawRegistry: registry,
      envLookup: configuredEnv,
    });
    expect(metaPlan).toMatchObject({
      profile: 'meta_ads_official_mcp',
      provider: 'meta',
      resource: 'https://mcp.facebook.com/ads',
      authorizationEndpoint: 'https://www.facebook.com/v23.0/dialog/oauth',
      tokenEndpoint: 'https://graph.facebook.com/v23.0/oauth/access_token',
      scopes: ['ads_mcp_management', 'ads_read'],
      codeChallengeMethod: 'S256',
    });
    const metaAuthUrl = new URL(metaPlan.authorizationUrl);
    expect(metaAuthUrl.searchParams.get('code_challenge')).toBe(expectedChallenge);
    expect(metaAuthUrl.searchParams.get('scope')).toBe('ads_mcp_management ads_read');

    const tiktokBizPlan = buildOfficialMcpPkceAuthorizationPlan({
      organizationId: ORG_ID,
      endpointId: 'tiktok-biz-official-pkce',
      codeVerifier: verifier,
      state: 'state_tiktok_biz_123456',
      rawRegistry: registry,
      envLookup: configuredEnv,
    });
    expect(tiktokBizPlan).toMatchObject({
      profile: 'tiktok_business_official_mcp',
      provider: 'tiktok',
      resource: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
      authorizationEndpoint: 'https://business-api.tiktok.com/portal/mcp-tt4b-authorize/',
      tokenEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/token/',
      authorizationMetadataUrl: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/.well-known/openid-configuration/',
      protectedResourceMetadataUrl: 'https://business-api.tiktok.com/.well-known/oauth-protected-resource/open_mcp/tt-ads-mcp-layer/',
      clientRegistrationEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/register/',
      scopes: ['mcp:tt4b'],
      codeChallengeMethod: 'S256',
    });
    const tiktokBizUrl = new URL(tiktokBizPlan.authorizationUrl);
    expect(tiktokBizUrl.searchParams.get('resource')).toBe('https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer');
    expect(tiktokBizUrl.searchParams.get('code_challenge')).toBe(expectedChallenge);

    const tiktokSocialPlan = buildOfficialMcpPkceAuthorizationPlan({
      organizationId: ORG_ID,
      endpointId: 'tiktok-social-official-pkce',
      codeVerifier: verifier,
      state: 'state_tiktok_soc_123456',
      rawRegistry: registry,
      envLookup: configuredEnv,
    });
    expect(tiktokSocialPlan).toMatchObject({
      profile: 'tiktok_social_official_mcp',
      provider: 'tiktok_social',
      resource: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social',
      authorizationEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/tiktok/authorize/',
      tokenEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/tiktok/token/',
      clientRegistrationEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social/oauth/tiktok/register/',
      codeChallengeMethod: 'S256',
    });

    // Route handler exposes officialMethods + readiness without leaking env variable names and supports pkce_authorization_plan.
    process.env.MARCOM_MCP_ENDPOINT_REGISTRY = registry;
    process.env[META_CLIENT_ID_ENV] = configuredEnv[META_CLIENT_ID_ENV];
    process.env[META_REDIRECT_URI_ENV] = configuredEnv[META_REDIRECT_URI_ENV];
    const { GET, POST } = await import('@/app/api/marcom/mcp/operations/route');

    const getRes = await GET(new Request(`http://localhost:3100/api/marcom/mcp/operations?organization_id=${ORG_ID}`));
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json() as {
      endpoints: Array<{ id: string; readiness: { state: string } }>;
      officialMethods: Array<{ profile: string }>;
    };
    expect(getBody.officialMethods.map(m => m.profile)).toEqual([
      'meta_ads_official_mcp',
      'tiktok_business_official_mcp',
      'tiktok_social_official_mcp',
      'google_ads_official',
    ]);
    expect(getBody.endpoints.find(e => e.id === 'meta-official-pkce')?.readiness.state).toBe('BLOCKED_EXTERNAL');
    expect(getBody.endpoints.find(e => e.id === 'tiktok-biz-official-pkce')?.readiness.state).toBe('NOT_CONFIGURED');
    expect(JSON.stringify(getBody)).not.toContain(META_CLIENT_ID_ENV);
    expect(JSON.stringify(getBody)).not.toContain(TIKTOK_CLIENT_ID_ENV);

    const pkceRes = await POST(post({
      organizationId: ORG_ID,
      endpointId: 'meta-official-pkce',
      operation: 'pkce_authorization_plan',
      codeVerifier: verifier,
      state: 'state_route_test_123456',
    }));
    expect(pkceRes.status).toBe(200);
    const pkceBody = await pkceRes.json() as { authorizationUrl: string; profile: string };
    expect(pkceBody.profile).toBe('meta_ads_official_mcp');
    expect(new URL(pkceBody.authorizationUrl).searchParams.get('code_challenge')).toBe(expectedChallenge);

    const blockedExecRes = await POST(post({
      organizationId: ORG_ID,
      endpointId: 'meta-official-pkce',
      operation: 'test_discover',
    }));
    expect(blockedExecRes.status).toBe(503);
    expect(await blockedExecRes.json()).toMatchObject({ code: 'BLOCKED_EXTERNAL' });
  });

  it('executes deterministic fixture discovery and worker daily report mapping for official Meta Ads, TikTok Business, and TikTok Social MCP profiles', async () => {
    const calledMetaTools: Array<{ name: string; args: Record<string, unknown> }> = [];
    const metaFixture = await startHttpMcpFixture({
      tools: [
        { name: 'ads_get_ad_accounts', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
        { name: 'ads_get_ad_entities', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
        { name: 'ads_activate_entity', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
      ],
      toolResponses: {
        ads_get_ad_accounts: {
          data: [
            { id: 'act_2001', account_id: '2001', name: 'Meta Official Scoped', currency: 'VND', timezone_name: 'Asia/Ho_Chi_Minh', account_status: 1 },
            { id: 'act_9999', account_id: '9999', name: 'Meta Official Unscoped', currency: 'VND', timezone_name: 'Asia/Ho_Chi_Minh', account_status: 1 },
          ],
        },
        ads_get_ad_entities: {
          data: [
            {
              account_id: 'act_2001',
              account_currency: 'VND',
              date_start: '2026-12-01',
              date_stop: '2026-12-01',
              spend: '450000.25',
              impressions: '8200',
              clicks: '210',
              conversions: '9',
              conversion_value: '2700000',
            },
          ],
        },
      },
      onCall: (name, args) => calledMetaTools.push({ name, args }),
    });

    const calledTikTokBizTools: Array<{ name: string; args: Record<string, unknown> }> = [];
    const tiktokBizFixture = await startHttpMcpFixture({
      tools: [
        { name: 'advertiser_info_get', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
        { name: 'report_integrated_get', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
        { name: 'adgroup_budget_update', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
      ],
      toolResponses: {
        advertiser_info_get: {
          data: {
            list: [
              { advertiser_id: '70001', name: 'TikTok Approved Advertiser', currency: 'VND', display_timezone: 'Asia/Ho_Chi_Minh', status: 'STATUS_ENABLE' },
              { advertiser_id: '79999', name: 'TikTok Unscoped Advertiser', currency: 'VND', display_timezone: 'Asia/Ho_Chi_Minh', status: 'STATUS_ENABLE' },
            ],
          },
        },
        report_integrated_get: {
          data: {
            list: [
              {
                dimensions: { advertiser_id: '70001', stat_time_day: '2026-12-01 00:00:00' },
                metrics: {
                  currency: 'VND',
                  spend: '320000',
                  impressions: '15400',
                  clicks: '512',
                  conversion: '12',
                  conversion_value: '1850000.5',
                },
              },
            ],
            page_info: { page: 1, total_page: 1 },
          },
        },
      },
      onCall: (name, args) => calledTikTokBizTools.push({ name, args }),
    });

    const tiktokSocialFixture = await startHttpMcpFixture({
      tools: [
        { name: 'account_user_get', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
        { name: 'account_user_post_publish', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
      ],
      toolResponses: {
        account_user_get: {
          data: {
            business_id: 'tt_organic_100',
            display_name: 'MarCom Official TikTok',
            status: 'ACTIVE',
          },
        },
      },
    });

    try {
      const registry = JSON.stringify([
        {
          id: 'meta-official-fixture',
          label: 'Meta Official MCP Fixture',
          url: metaFixture.url,
          organizationId: ORG_ID,
          profile: 'meta_ads_official_mcp',
          allowedTools: ['ads_get_ad_accounts', 'ads_get_ad_entities'],
          allowedAccountIds: ['2001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          auth: {
            mode: 'bearer_env',
            grantedScopes: ['ads_mcp_management', 'ads_read'],
            liveVerified: false,
          },
          provenance: 'mcp_fixture',
        },
        {
          id: 'tiktok-biz-official-fixture',
          label: 'TikTok Business MCP Fixture',
          url: tiktokBizFixture.url,
          organizationId: ORG_ID,
          profile: 'tiktok_business_official_mcp',
          allowedTools: ['advertiser_info_get', 'report_integrated_get'],
          allowedAccountIds: ['70001'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          auth: {
            mode: 'bearer_env',
            grantedScopes: ['mcp:tt4b'],
            liveVerified: false,
          },
          provenance: 'mcp_fixture',
        },
        {
          id: 'tiktok-social-official-fixture',
          label: 'TikTok Social MCP Fixture',
          url: tiktokSocialFixture.url,
          organizationId: ORG_ID,
          profile: 'tiktok_social_official_mcp',
          allowedTools: ['account_user_get'],
          allowedAccountIds: ['tt_organic_100'],
          tokenEnvVar: FIXTURE_TOKEN_ENV,
          auth: {
            mode: 'bearer_env',
            grantedScopes: [],
            liveVerified: false,
          },
          provenance: 'mcp_fixture',
        },
      ]);

      const metaDiscovery = await testAndDiscoverApprovedMcpEndpoint({
        organizationId: ORG_ID,
        endpointId: 'meta-official-fixture',
        rawRegistry: registry,
      });
      expect(metaDiscovery.profile).toBe('meta_ads_official_mcp');
      expect(metaDiscovery.availableAllowedTools).toEqual(['ads_get_ad_accounts', 'ads_get_ad_entities']);
      expect(metaDiscovery.ignoredUnapprovedToolCount).toBe(1);
      expect(metaDiscovery.accounts.map(a => a.assetId)).toEqual(['act_2001']);
      expect(metaDiscovery.unscopedAccountCount).toBe(1);

      const metaReport = await readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'meta-official-fixture',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'meta',
        accountId: 'act_2001',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      });
      expect(metaReport.profile).toBe('meta_ads_official_mcp');
      expect(metaReport.rows).toEqual([
        {
          tenantId: TENANT_ID,
          connectionId: CONNECTION_ID,
          provider: 'meta',
          accountId: 'act_2001',
          sourceDate: '2026-12-01',
          sourceTimezone: 'Asia/Ho_Chi_Minh',
          currency: 'VND',
          spend: '450000.25',
          impressions: '8200',
          clicks: '210',
          platformConversions: '9',
          platformValue: '2700000',
        },
      ]);
      expect(calledMetaTools.map(c => c.name)).toEqual(['ads_get_ad_accounts', 'ads_get_ad_accounts', 'ads_get_ad_entities']);

      const tiktokReport = await readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'tiktok-biz-official-fixture',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'tiktok',
        accountId: '70001',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      });
      expect(tiktokReport.profile).toBe('tiktok_business_official_mcp');
      expect(tiktokReport.rows).toEqual([
        {
          tenantId: TENANT_ID,
          connectionId: CONNECTION_ID,
          provider: 'tiktok',
          accountId: '70001',
          sourceDate: '2026-12-01',
          sourceTimezone: 'Asia/Ho_Chi_Minh',
          currency: 'VND',
          spend: '320000',
          impressions: '15400',
          clicks: '512',
          platformConversions: '12',
          platformValue: '1850000.5',
        },
      ]);
      expect(calledTikTokBizTools.map(c => c.name)).toEqual(['advertiser_info_get', 'report_integrated_get']);

      const socialDiscovery = await testAndDiscoverApprovedMcpEndpoint({
        organizationId: ORG_ID,
        endpointId: 'tiktok-social-official-fixture',
        rawRegistry: registry,
      });
      expect(socialDiscovery.profile).toBe('tiktok_social_official_mcp');
      expect(socialDiscovery.availableAllowedTools).toEqual(['account_user_get']);
      expect(socialDiscovery.ignoredUnapprovedToolCount).toBe(1);
      expect(socialDiscovery.accounts).toEqual([
        expect.objectContaining({
          provider: 'tiktok_social',
          assetId: 'tt_organic_100',
          name: 'MarCom Official TikTok',
        }),
      ]);

      // TikTok Social organic surface must refuse ads daily_report execution.
      await expect(readApprovedMcpDailyReportForWorker({
        organizationId: ORG_ID,
        endpointId: 'tiktok-social-official-fixture',
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        provider: 'tiktok_social',
        accountId: 'tt_organic_100',
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        day: '2026-12-01',
        rawRegistry: registry,
      })).rejects.toMatchObject({ code: 'TOOL_NOT_ALLOWLISTED', status: 403 });
    } finally {
      await Promise.all([
        metaFixture.close(),
        tiktokBizFixture.close(),
        tiktokSocialFixture.close(),
      ]);
    }
  });
});
