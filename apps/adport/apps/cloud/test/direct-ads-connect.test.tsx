import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sessionPrincipal: vi.fn(),
  discoverProviderAccounts: vi.fn(),
  getConnectionRevision: vi.fn(),
  stageAccountSelection: vi.fn(),
  recordAudit: vi.fn(),
  providerAllowedForOrganization: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal: mocks.sessionPrincipal }));
vi.mock('@/lib/cloud/runtime', () => ({ discoverProviderAccounts: mocks.discoverProviderAccounts }));
vi.mock('@/lib/cloud/account-selection', () => ({
  getConnectionRevision: mocks.getConnectionRevision,
  stageAccountSelection: mocks.stageAccountSelection,
}));
vi.mock('@/lib/cloud/repository', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('@/lib/cloud/provider-rollout', () => ({ providerAllowedForOrganization: mocks.providerAllowedForOrganization }));

import { POST } from '@/app/api/connections/[provider]/direct/route';
import { ProviderConnections } from '@/app/dashboard/connections/provider-connections';
import { ToastProvider } from '@/components/toast';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

function requestFor(provider: string, body: unknown, origin = 'http://localhost:3110') {
  return POST(
    new Request(`http://localhost:3110/api/connections/${provider}/direct`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ provider }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sessionPrincipal.mockResolvedValue({ organizationId: ORG_ID, userId: '22222222-2222-4222-8222-222222222222', role: 'owner', scopes: ['tools:read'] });
  mocks.providerAllowedForOrganization.mockReturnValue(true);
  mocks.getConnectionRevision.mockResolvedValue(null);
  mocks.stageAccountSelection.mockResolvedValue(undefined);
  mocks.recordAudit.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Direct Meta and TikTok API token connection', () => {
  it('renders Connect buttons on Meta Ads and TikTok Ads rows even when OAuth env vars are not set', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <ProviderConnections
          organizationId={ORG_ID}
          projectName="Internal Workspace"
          canManage
          connections={[]}
          oauthProviders={[
            { id: 'google', available: false },
            { id: 'meta', available: false },
            { id: 'tiktok', available: false },
          ]}
        />
      </ToastProvider>,
    );
    expect(html).toContain('aria-label="Connect Meta Ads"');
    expect(html).toContain('aria-label="Connect TikTok Ads"');
    expect(html).toContain('Connect now with your Meta Ads Access Token');
    expect(html).toContain('Connect now with your TikTok Ads Access Token');
  });

  it('verifies Meta access token server-side, discovers accounts/pages, and stages account selection without echoing secrets', async () => {
    mocks.discoverProviderAccounts.mockResolvedValue({
      accounts: [{ id: 'act_123', name: 'Main Meta Ad Account', currency: 'VND', status: 'ACTIVE' }],
      pages: [{ id: 'page_1', name: 'Brand Page' }],
      credential: { accessToken: 'EAA-secret-token' },
    });

    const response = await requestFor('meta', {
      organization_id: ORG_ID,
      access_token: 'EAA-secret-token',
    });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('/account-selection?selection_id=');
    expect(text).not.toContain('EAA-secret-token');
    expect(mocks.stageAccountSelection).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
  });

  it('requires TikTok App ID and Secret when not configured on server, and stages accounts when supplied', async () => {
    const missing = await requestFor('tiktok', {
      organization_id: ORG_ID,
      access_token: 'tt-secret-token',
    });
    expect(missing.status).toBe(400);

    mocks.discoverProviderAccounts.mockResolvedValue({
      accounts: [{ id: '7001', name: 'TikTok Advertiser', currency: 'VND', status: 'STATUS_ENABLE' }],
      credential: { accessToken: 'tt-secret-token', appId: '70001', secret: 'tt-app-secret' },
    });
    const ok = await requestFor('tiktok', {
      organization_id: ORG_ID,
      access_token: 'tt-secret-token',
      app_id: '70001',
      secret: 'tt-app-secret',
    });
    expect(ok.status).toBe(200);
    const body = await ok.text();
    expect(body).toContain('/account-selection?selection_id=');
    expect(body).not.toContain('tt-secret-token');
    expect(body).not.toContain('tt-app-secret');
  });
});
