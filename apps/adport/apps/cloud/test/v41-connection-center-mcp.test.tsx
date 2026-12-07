import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sessionPrincipal: vi.fn(),
  recordAudit: vi.fn(),
  probeMcpServer: vi.fn(),
  createMcpHttpTransport: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal: mocks.sessionPrincipal }));
vi.mock('@/lib/cloud/repository', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('@/lib/cloud/mcp-client', () => ({
  createMcpHttpTransport: mocks.createMcpHttpTransport,
  probeMcpServer: mocks.probeMcpServer,
}));

import { CONNECTION_METHOD_CATALOG } from '@/lib/cloud/connection-catalog';
import { ConnectionWizard } from '@/app/dashboard/connections/connection-wizard';
import { DELETE as deleteMcp, GET as listMcp, POST as createMcp } from '@/app/api/marcom/mcp/connections/route';
import { POST as testMcp } from '@/app/api/marcom/mcp/connections/[id]/test/route';
import { POST as startMcpOAuth } from '@/app/api/marcom/mcp/oauth/start/route';
import { POST as schedulerTick } from '@/app/api/marcom/mcp/scheduler/tick/route';
import {
  extractProviderApiError,
  generateMetaConversationId,
  invokeReadOnlyToolWithRetry,
  normalizeDiscoveredAccounts,
  persistLiveSyncToEngine,
  resolveReportWindow,
} from '@/lib/cloud/mcp-live-runner';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
let tempDir: string;

beforeEach(() => {
  vi.clearAllMocks();
  tempDir = mkdtempSync(path.join(tmpdir(), 'marcom-mcp-vault-'));
  process.env.MARCOM_MCP_VAULT_PATH = path.join(tempDir, 'vault.enc.json');
  process.env.ADPORT_CLOUD_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  process.env.ADPORT_CLOUD_BASE_URL = 'http://localhost:3110';
  mocks.sessionPrincipal.mockResolvedValue({ organizationId: ORG_ID, userId: USER_ID, role: 'owner', scopes: ['tools:read'] });
  mocks.recordAudit.mockResolvedValue(undefined);
  mocks.createMcpHttpTransport.mockReturnValue({ mocked: true });
});

afterEach(() => {
  delete process.env.MARCOM_MCP_VAULT_PATH;
  vi.unstubAllGlobals();
  rmSync(tempDir, { recursive: true, force: true });
});

describe('V4.1 Connection Methods & Authentication Profiles', () => {
  it('separates Meta Ads, TikTok Ads, TikTok Social, and TikTok Shop with distinct auth profiles', () => {
    const metaMcp = CONNECTION_METHOD_CATALOG.find(item => item.id === 'meta_official_mcp');
    expect(metaMcp?.authOptions.map(o => o.id)).toEqual(['system_user_token', 'user_access_token', 'oauth_login']);

    const tiktokBizMcp = CONNECTION_METHOD_CATALOG.find(item => item.id === 'tiktok_business_official_mcp');
    const tiktokSocialMcp = CONNECTION_METHOD_CATALOG.find(item => item.id === 'tiktok_social_official_mcp');
    expect(tiktokBizMcp?.platform).toBe('tiktok_ads');
    expect(tiktokSocialMcp?.platform).toBe('tiktok_social');
    expect(tiktokBizMcp?.authOptions[0]?.tokenLifespan).toContain('30 days');
    expect(tiktokSocialMcp?.authOptions[0]?.tokenLifespan).toContain('1 year');

    const html = renderToStaticMarkup(
      <ConnectionWizard
        organizationId={ORG_ID}
        canManage
        canOperate
        oauthAvailability={{ meta: false, tiktok: false, google: false }}
        initialMcpConnections={[]}
      />,
    );
    expect(html).toContain('Add Platform Connection');
    expect(html).toContain('Official Meta Ads MCP');
    expect(html).toContain('System User Token (Employee)');
    expect(html).toContain('Client → MCP Auth');
  });

  it('saves encrypted Meta Official MCP System User connection, probes tools, lists without secrets, and deletes cleanly', async () => {
    mocks.probeMcpServer.mockResolvedValue({
      server: { name: 'meta-ads-mcp', version: '1.0.0' },
      tools: [
        { name: 'ads_get_ad_accounts', description: 'List ad accounts', readOnly: true },
        { name: 'ads_get_ad_entities', description: 'List campaigns', readOnly: true },
      ],
      discoveryTool: 'ads_get_ad_accounts',
      discoveryResult: { structuredContent: { accounts: [{ id: 'act_1' }, { id: 'act_2' }] } },
    });

    const createResp = await createMcp(new Request('http://localhost:3110/api/marcom/mcp/connections', {
      method: 'POST',
      headers: { origin: 'http://localhost:3110', 'content-type': 'application/json' },
      body: JSON.stringify({
        organizationId: ORG_ID,
        connectorId: 'meta_official_mcp',
        authProfileId: 'system_user_token',
        label: 'Meta BM System User MCP',
        endpointUrl: 'https://mcp.facebook.com/ads',
        accessToken: 'EAA-ultra-secret-mcp-token',
      }),
    }));
    expect(createResp.status).toBe(200);
    const createdText = await createResp.text();
    expect(createdText).not.toContain('EAA-ultra-secret-mcp-token');
    const created = JSON.parse(createdText) as { connection: { id: string; status: string; discoveredAccountCount: number; discoveredTools: string[] } };
    expect(created.connection.status).toBe('connected');
    expect(created.connection.discoveredAccountCount).toBe(2);
    expect(created.connection.discoveredTools).toContain('ads_get_ad_accounts');

    const listResp = await listMcp(new Request(`http://localhost:3110/api/marcom/mcp/connections?organizationId=${ORG_ID}`));
    expect(listResp.status).toBe(200);
    const listText = await listResp.text();
    expect(listText).toContain('Meta BM System User MCP');
    expect(listText).not.toContain('EAA-ultra-secret-mcp-token');

    const testResp = await testMcp(
      new Request(`http://localhost:3110/api/marcom/mcp/connections/${created.connection.id}/test`, {
        method: 'POST',
        headers: { origin: 'http://localhost:3110', 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId: ORG_ID }),
      }),
      { params: Promise.resolve({ id: created.connection.id }) },
    );
    expect(testResp.status).toBe(200);

    const delResp = await deleteMcp(new Request('http://localhost:3110/api/marcom/mcp/connections', {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3110', 'content-type': 'application/json' },
      body: JSON.stringify({ organizationId: ORG_ID, connectionId: created.connection.id, confirmed: true }),
    }));
    expect(delResp.status).toBe(200);
  });

  it('starts TikTok Business Official MCP OAuth + S256 PKCE + RFC 8707 resource via Dynamic Client Registration and rejects autofilled email as Meta App ID', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      expect(url).toBe('https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/register');
      return Response.json({ client_id: 'dcr_client_999' });
    }));

    const startResp = await startMcpOAuth(new Request('http://localhost:3110/api/marcom/mcp/oauth/start', {
      method: 'POST',
      headers: { origin: 'http://localhost:3110', 'content-type': 'application/json' },
      body: JSON.stringify({
        organizationId: ORG_ID,
        connectorId: 'tiktok_business_official_mcp',
        authProfileId: 'oauth_pkce_dcr',
        label: 'TikTok Business Official MCP',
        endpointUrl: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
      }),
    }));
    expect(startResp.status).toBe(200);
    const body = await startResp.json() as { authorizationUrl: string };
    const authUrl = new URL(body.authorizationUrl);
    expect(authUrl.origin).toBe('https://business-api.tiktok.com');
    expect(authUrl.pathname).toBe('/portal/mcp-tt4b-authorize');
    expect(authUrl.searchParams.get('client_id')).toBe('dcr_client_999');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('scope')).toBe('mcp:tt4b');
    expect(authUrl.searchParams.get('resource')).toBe('https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer');

    const badMetaResp = await startMcpOAuth(new Request('http://localhost:3110/api/marcom/mcp/oauth/start', {
      method: 'POST',
      headers: { origin: 'http://localhost:3110', 'content-type': 'application/json' },
      body: JSON.stringify({
        organizationId: ORG_ID,
        connectorId: 'meta_official_mcp',
        authProfileId: 'oauth_login',
        label: 'Meta Official MCP',
        endpointUrl: 'https://mcp.facebook.com/ads',
        clientId: 'marcom-local-owner@example.test',
        clientSecret: 'autofilled-pass',
      }),
    }));
    expect(badMetaResp.status).toBe(400);
    expect(await badMetaResp.text()).toContain('numeric digits only');
  });

  it('detects TikTok JSON API errors with isError:false, retries QPS 40100 automatically, and validates 365-day date cap', async () => {
    const qpsErr = extractProviderApiError({
      code: 40100,
      message: 'App 7654365494146318337 reaches the QPS limit 50, current QPS is 51.',
      data: {},
    });
    expect(qpsErr?.retryable).toBe(true);
    expect(qpsErr?.code).toBe(40100);

    const dateErr = extractProviderApiError({
      code: 40002,
      message: 'Invalid start_date/end_date range.',
    });
    expect(dateErr?.retryable).toBe(false);

    let attempts = 0;
    const recovered = await invokeReadOnlyToolWithRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          return {
            isError: false,
            content: [{ type: 'text', text: JSON.stringify({ code: 40100, message: 'QPS limit 50 reached', data: {} }) }],
          };
        }
        return {
          isError: false,
          content: [{ type: 'text', text: JSON.stringify({ code: 0, data: { list: [{ dimensions: { campaign_id: 'c1' }, metrics: { spend: '150000' } }] } }) }],
        };
      },
      'report_integrated_get',
      {},
      { maxAttempts: 4, baseDelayMs: 5 },
    );
    expect(attempts).toBe(3);
    expect((recovered as { code: number }).code).toBe(0);

    await expect(
      invokeReadOnlyToolWithRetry(
        async () => ({
          isError: false,
          content: [{ type: 'text', text: JSON.stringify({ code: 40002, message: 'Invalid date range' }) }],
        }),
        'report_integrated_get',
        {},
        { maxAttempts: 3, baseDelayMs: 5 },
      ),
    ).rejects.toThrow('Invalid date range');

    expect(() => resolveReportWindow({
      preset: 'custom',
      from: '2020-01-01',
      to: '2026-12-07',
      platform: 'tiktok_ads',
    })).toThrow(/365 days/);

    const lifetime = resolveReportWindow({ preset: 'lifetime', platform: 'tiktok_ads' });
    expect(lifetime.queryLifetime).toBe(true);
  });

  it('keeps Meta token-only profiles free of unrelated developer app fields, enforces Bearer auth on headless scheduler tick, and posts durable live sync payloads to Data Engine', async () => {
    const metaMcp = CONNECTION_METHOD_CATALOG.find(item => item.id === 'meta_official_mcp');
    const metaSys = metaMcp?.authOptions.find(o => o.id === 'system_user_token');
    const metaUser = metaMcp?.authOptions.find(o => o.id === 'user_access_token');
    expect(metaSys?.fields.map(f => f.name)).toEqual(['label', 'endpoint_url', 'access_token']);
    expect(metaUser?.fields.map(f => f.name)).toEqual(['label', 'endpoint_url', 'access_token']);
    expect(metaSys?.requiredScopes).toEqual(['ads_mcp_management', 'ads_read']);

    const metaNative = CONNECTION_METHOD_CATALOG.find(item => item.id === 'meta_native_api');
    const nativeSys = metaNative?.authOptions.find(o => o.id === 'system_user_token');
    expect(nativeSys?.fields.filter(f => f.required).map(f => f.name)).toEqual(['access_token']);

    process.env.MARCOM_REPORTING_TOKEN = 'test-scheduler-bearer-secret';
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';
    process.env.MARCOM_REPORTING_TENANT_MAP = JSON.stringify({ [ORG_ID]: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });

    const deniedResp = await schedulerTick(new Request('http://localhost:3110/api/marcom/mcp/scheduler/tick', {
      method: 'POST',
      headers: { authorization: 'Bearer wrong-token' },
    }));
    expect(deniedResp.status).toBe(403);

    const okResp = await schedulerTick(new Request('http://localhost:3110/api/marcom/mcp/scheduler/tick', {
      method: 'POST',
      headers: { authorization: 'Bearer test-scheduler-bearer-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ cycle: 1 }),
    }));
    expect(okResp.status).toBe(200);
    const tickBody = await okResp.json() as { ok: boolean; cycle: number; totalConnections: number };
    expect(tickBody.ok).toBe(true);
    expect(tickBody.cycle).toBe(1);
    expect(tickBody.totalConnections).toBe(0);

    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe('http://127.0.0.1:4173/reporting/live-ingest');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer test-scheduler-bearer-secret');
      return Response.json({
        ok: true,
        job_id: '33333333-3333-4333-8333-333333333333',
        daily_changed: 30,
        campaigns_changed: 40,
        campaign_daily_changed: 120,
        entities_changed: 25,
        social_profiles_changed: 0,
        social_posts_changed: 0,
      });
    }));

    const receipt = await persistLiveSyncToEngine({
      organizationId: ORG_ID,
      connectionId: '44444444-4444-4444-8444-444444444444',
      provider: 'tiktok',
      resource: 'provider.ads',
      windowStart: '2026-11-08',
      windowEnd: '2026-12-07',
      idempotencyKey: 'test:key:1',
      daily: [{ asset_id: '123', source_date: '2026-12-01', spend: 100000 }],
    });
    expect(receipt.persisted).toBe(true);
    expect(receipt.dailyChanged).toBe(30);
    expect(receipt.campaignDailyChanged).toBe(120);
  });

  it('normalizes Meta Official MCP ad_accounts (including mcpEnabled/queryable), generates 20-char conversation ID, and deduplicates reconnects', async () => {
    const cid = generateMetaConversationId();
    expect(cid).toMatch(/^[A-Za-z0-9]{20}$/);

    const parsed = normalizeDiscoveredAccounts({
      ad_accounts: [
        {
          ad_account_id: '797839443363250',
          ad_account_name: 'EDA90',
          business_name: 'EDTE CORP 2',
          is_ads_mcp_enabled: true,
          is_queryable: true,
          account_status: 'ACTIVE',
          currency: 'VND',
        },
        {
          ad_account_id: '1606503820588574',
          ad_account_name: 'EDA92',
          is_ads_mcp_enabled: false,
          is_queryable: true,
          account_status: 'ACTIVE',
          currency: 'VND',
          is_ads_mcp_disabled_reason: 'Ads MCP is gradually being rolled out.',
        },
      ],
    });
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ id: '797839443363250', name: 'EDA90', businessName: 'EDTE CORP 2', mcpEnabled: true, queryable: true });
    expect(parsed[1]).toMatchObject({ id: '1606503820588574', name: 'EDA92', mcpEnabled: false, unavailableReason: 'Ads MCP is gradually being rolled out.' });

    mocks.probeMcpServer.mockResolvedValue({
      server: { name: 'meta-ads-mcp', version: '1.0.0' },
      tools: [{ name: 'ads_get_ad_accounts', description: 'List accounts', readOnly: true }],
      discoveryTool: 'ads_get_ad_accounts',
      discoveryResult: { structuredContent: { ad_accounts: [{ ad_account_id: '797839443363250' }] } },
    });

    const first = await createMcp(new Request('http://localhost:3110/api/marcom/mcp/connections', {
      method: 'POST',
      headers: { origin: 'http://localhost:3110', 'content-type': 'application/json' },
      body: JSON.stringify({
        organizationId: ORG_ID,
        connectorId: 'meta_official_mcp',
        authProfileId: 'system_user_token',
        label: 'Meta Reconnect Test',
        endpointUrl: 'https://mcp.facebook.com/ads',
        accessToken: 'EAA-token-v1',
        verifyNow: false,
      }),
    }));
    const second = await createMcp(new Request('http://localhost:3110/api/marcom/mcp/connections', {
      method: 'POST',
      headers: { origin: 'http://localhost:3110', 'content-type': 'application/json' },
      body: JSON.stringify({
        organizationId: ORG_ID,
        connectorId: 'meta_official_mcp',
        authProfileId: 'system_user_token',
        label: 'Meta Reconnect Test',
        endpointUrl: 'https://mcp.facebook.com/ads',
        accessToken: 'EAA-token-v2',
        verifyNow: false,
      }),
    }));
    const id1 = ((await first.json()) as { connection: { id: string } }).connection.id;
    const id2 = ((await second.json()) as { connection: { id: string } }).connection.id;
    expect(id2).toBe(id1);
  });
});
