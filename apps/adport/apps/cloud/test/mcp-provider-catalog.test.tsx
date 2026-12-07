// @vitest-environment jsdom
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { McpProviderCatalog } from '@/app/dashboard/connections/mcp-provider-catalog';
import { ProviderConnections, type ConnectionView } from '@/app/dashboard/connections/provider-connections';
import { listOfficialMcpProviderMethods, type ApprovedMcpEndpointSummary } from '@/lib/cloud/mcp-operations';
import { OAUTH_PROVIDERS } from '@/lib/cloud/types';

const refreshMock = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: refreshMock }) }));

const readyFixtureEndpoint: ApprovedMcpEndpointSummary = {
  id: 'meta-fixture-mcp',
  label: 'Meta Ads MCP Fixture',
  origin: 'http://127.0.0.1:4199',
  profile: 'meta_ads_official_mcp',
  provider: 'meta',
  enabled: true,
  allowedTools: ['ads_get_ad_accounts', 'ads_insights_performance_trend'],
  allowedAccountCount: 1,
  credentialConfigured: true,
  provenance: 'mcp_fixture',
  readiness: {
    state: 'READY_FIXTURE',
    code: 'OK',
    blockers: [],
    missingConfigCount: 0,
    missingScopes: [],
    authMode: 'bearer_env',
    pkceRequired: false,
    canonicalEndpointMatched: false,
    liveVerified: false,
  },
};

const blockedLiveEndpoint: ApprovedMcpEndpointSummary = {
  id: 'tiktok-live-mcp',
  label: 'TikTok Business Official MCP',
  origin: 'https://ads.tiktok.com',
  profile: 'tiktok_business_official_mcp',
  provider: 'tiktok',
  enabled: true,
  allowedTools: ['advertiser_info_get'],
  allowedAccountCount: 1,
  credentialConfigured: false,
  provenance: 'mcp_live',
  readiness: {
    state: 'BLOCKED_EXTERNAL',
    code: 'BLOCKED_EXTERNAL',
    blockers: ['Live TikTok Business MCP requires app approval and OAuth/PKCE authorization.'],
    missingConfigCount: 1,
    missingScopes: ['reporting.read'],
    authMode: 'oauth2_pkce_tiktok_business',
    pkceRequired: true,
    canonicalEndpointMatched: true,
    liveVerified: false,
  },
};

describe('Connection Center Meta/TikTok verify and MCP catalog', () => {
  it('verifies connected Meta and TikTok OAuth connections via POST /api/connections/[provider]/verify', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ verified: true, accountCount: 2, pageCount: 1 }), { status: 200 }),
    );
    const connections: ConnectionView[] = [{
      provider: 'meta',
      status: 'connected',
      externalLabel: '2 accessible Meta Ads account(s)',
      connectedAt: '2026-12-07T00:00:00Z',
      lastVerifiedAt: '2026-12-07T01:00:00Z',
      lastError: null,
    }];
    const view = render(
      <ProviderConnections
        organizationId="11111111-1111-4111-8111-111111111111"
        projectName="Unified Workspace"
        canManage={true}
        connections={connections}
        oauthProviders={OAUTH_PROVIDERS.map(id => ({ id, available: true }))}
      />,
    );
    try {
      const row = within(view.getByRole('listitem', { name: 'Meta Ads' }));
      fireEvent.click(row.getByRole('button', { name: 'Manage Meta Ads' }));
      const menu = within(row.getByRole('dialog', { name: 'Manage Meta Ads' }));
      fireEvent.click(menu.getByRole('button', { name: 'Verify Meta Ads connection' }));
      await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/connections/meta/verify',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ organization_id: '11111111-1111-4111-8111-111111111111' }),
        }),
      );
      expect(refreshMock).toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      view.unmount();
    }
  });

  it('renders official Meta/TikTok MCP readiness and executes test_discover only on ready endpoints', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({
        endpointId: 'meta-fixture-mcp',
        label: 'Meta Ads MCP Fixture',
        profile: 'meta_ads_official_mcp',
        provenance: 'mcp_fixture',
        server: { name: 'meta-mcp-fixture', version: '1.0.0' },
        allowedTools: ['ads_get_ad_accounts'],
        availableAllowedTools: ['ads_get_ad_accounts'],
        ignoredUnapprovedToolCount: 0,
        accounts: [{ provider: 'meta', assetId: 'act_123', canonicalAssetId: '123', name: 'Fixture Meta', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', status: 'ACTIVE' }],
        unscopedAccountCount: 0,
      }), { status: 200 }),
    );
    const view = render(
      <McpProviderCatalog
        organizationId="11111111-1111-4111-8111-111111111111"
        canOperate={true}
        endpoints={[readyFixtureEndpoint, blockedLiveEndpoint]}
        officialMethods={listOfficialMcpProviderMethods()}
      />,
    );
    try {
      const readyCard = within(view.getByRole('article', { name: 'Meta Ads MCP Fixture MCP endpoint' }));
      const blockedCard = within(view.getByRole('article', { name: 'TikTok Business Official MCP MCP endpoint' }));
      expect(blockedCard.queryByRole('button', { name: /Test & discover/i })).toBeNull();
      expect(blockedCard.getByText(/Blocked · External approval/i)).toBeTruthy();

      fireEvent.click(readyCard.getByRole('button', { name: /Test & discover/i }));
      await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/marcom/mcp/operations',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            organizationId: '11111111-1111-4111-8111-111111111111',
            endpointId: 'meta-fixture-mcp',
            operation: 'test_discover',
          }),
        }),
      );
      await waitFor(() => expect(readyCard.getByText(/Discovered 1 scoped account/i)).toBeTruthy());
    } finally {
      fetchSpy.mockRestore();
      view.unmount();
    }
  });
});
