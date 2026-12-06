import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { createMcpServer } from '@adport/mcp';
import { createMockContext } from '../../../packages/core/test/fixtures/mock-provider.js';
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
const FIXTURE_TOKEN_ENV = 'MARCOM_TEST_MCP_TOKEN_SECRET';
const FIXTURE_TOKEN_VALUE = 'fixture-secret-mcp-token-do-not-expose';

const ORIGINAL_ENV = {
  MARCOM_MCP_ENDPOINT_REGISTRY: process.env.MARCOM_MCP_ENDPOINT_REGISTRY,
  [FIXTURE_TOKEN_ENV]: process.env[FIXTURE_TOKEN_ENV],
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
      if (toolName === 'accounts_list') {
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
});
