import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvForTests } from '@/lib/env';
import { HttpError } from '@/lib/http';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  requireScope: vi.fn(),
  providerAllowed: vi.fn(),
  rateLimit: vi.fn(),
  listConnections: vi.fn(),
  loadCredential: vi.fn(),
  setVerification: vi.fn(),
  recordAudit: vi.fn(),
  discover: vi.fn(),
}));

vi.mock('@/lib/cloud/auth', () => ({
  sessionPrincipal: mocks.session,
  requireScope: mocks.requireScope,
}));
vi.mock('@/lib/cloud/provider-rollout', () => ({
  providerAllowedForOrganization: mocks.providerAllowed,
}));
vi.mock('@/lib/cloud/repository', () => ({
  enforceRateLimit: mocks.rateLimit,
  listConnections: mocks.listConnections,
  loadProviderCredential: mocks.loadCredential,
  setConnectionVerification: mocks.setVerification,
  recordAudit: mocks.recordAudit,
}));
vi.mock('@/lib/cloud/runtime', () => ({
  discoverProviderAccounts: mocks.discover,
}));

import { POST } from '@/app/api/connections/[provider]/verify/route';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG_ID = '22222222-2222-4222-8222-222222222222';
const BASE_URL = 'https://app.adport.test';

function postVerify(
  provider: string,
  body: unknown = { organization_id: ORG_ID },
  origin: string | null = BASE_URL,
) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (origin !== null) headers.origin = origin;
  return POST(
    new Request(`${BASE_URL}/api/connections/${provider}/verify`, {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ provider }) },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ADPORT_CLOUD_BASE_URL', BASE_URL);
  resetEnvForTests();
  mocks.session.mockResolvedValue({
    organizationId: ORG_ID,
    userId: 'user-1',
    role: 'owner',
    scopes: ['tools:read', 'tools:write', 'connections:manage'],
  });
  mocks.requireScope.mockImplementation((principal: { scopes?: string[] }, scope: string) => {
    if (!principal.scopes?.includes(scope)) throw new HttpError(`API key lacks required scope: ${scope}`, 403);
  });
  mocks.providerAllowed.mockReturnValue(true);
  mocks.rateLimit.mockResolvedValue(true);
  mocks.listConnections.mockResolvedValue([
    {
      id: 'conn-meta',
      provider: 'meta',
      status: 'connected',
      externalLabel: 'Meta Ads',
      lastError: null,
      scopes: ['ads_read', 'ads_management'],
      connectedAt: new Date('2026-12-01T00:00:00Z'),
      lastVerifiedAt: null,
      accountSelectionId: null,
    },
    {
      id: 'conn-tiktok',
      provider: 'tiktok',
      status: 'connected',
      externalLabel: 'TikTok Ads',
      lastError: null,
      scopes: ['ads_management', 'reporting'],
      connectedAt: new Date('2026-12-01T00:00:00Z'),
      lastVerifiedAt: null,
      accountSelectionId: null,
    },
  ]);
  mocks.setVerification.mockResolvedValue(undefined);
  mocks.recordAudit.mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetEnvForTests();
});

describe('POST /api/connections/[provider]/verify', () => {
  it('verifies a Meta OAuth connection via server-side encrypted credential, updates status, and records audit', async () => {
    const secretToken = 'EAAB_super_secret_meta_token';
    mocks.loadCredential.mockResolvedValue({
      connectionId: 'conn-meta',
      accessToken: secretToken,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    mocks.discover.mockResolvedValue({
      accounts: [
        { provider: 'meta', id: 'act_1001', name: 'Main Meta Account', currency: 'VND', status: 'ACTIVE' },
        { provider: 'meta', id: 'act_1002', name: 'Backup Meta Account', currency: 'VND', status: 'ACTIVE' },
      ],
      pages: [{ id: 'page_1', name: 'Brand Page' }],
      credential: { accessToken: secretToken },
    });

    const response = await postVerify('meta');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const json = await response.json();
    expect(json).toEqual({
      verified: true,
      provider: 'meta',
      status: 'connected',
      accountCount: 2,
      pageCount: 1,
      accounts: [
        { id: 'act_1001', name: 'Main Meta Account', currency: 'VND', status: 'ACTIVE' },
        { id: 'act_1002', name: 'Backup Meta Account', currency: 'VND', status: 'ACTIVE' },
      ],
    });
    expect(JSON.stringify(json)).not.toContain(secretToken);

    expect(mocks.session).toHaveBeenCalledWith(ORG_ID);
    expect(mocks.loadCredential).toHaveBeenCalledWith(ORG_ID, 'meta');
    expect(mocks.discover).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG_ID, userId: 'user-1' }),
      'meta',
      expect.objectContaining({ accessToken: secretToken }),
    );
    expect(mocks.setVerification).toHaveBeenCalledWith(ORG_ID, 'meta', {
      ok: true,
      label: '2 accessible Meta Ads accounts',
      subject: 'act_1001,act_1002',
    });
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG_ID }),
      expect.objectContaining({
        event: 'note',
        provider: 'meta',
        tool: 'oauth_verify',
        accountId: '*',
      }),
    );
    expect(JSON.stringify(mocks.recordAudit.mock.calls)).not.toContain(secretToken);
  });

  it('verifies a TikTok OAuth connection for owner, admin, and member roles', async () => {
    const secretToken = 'tiktok_secret_grant_value';
    mocks.loadCredential.mockResolvedValue({
      connectionId: 'conn-tiktok',
      accessToken: secretToken,
    });
    mocks.discover.mockResolvedValue({
      accounts: [{ provider: 'tiktok', id: '7123456789', name: 'TikTok Advertiser' }],
      credential: { accessToken: secretToken },
    });

    for (const role of ['owner', 'admin', 'member'] as const) {
      mocks.session.mockResolvedValueOnce({
        organizationId: ORG_ID,
        userId: 'user-1',
        role,
        scopes: ['tools:read'],
      });
      const response = await postVerify('tiktok');
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({
        verified: true,
        provider: 'tiktok',
        status: 'connected',
        accountCount: 1,
      });
      expect(JSON.stringify(body)).not.toContain(secretToken);
    }
  });

  it('rejects viewer role and unauthorized organization bindings', async () => {
    mocks.session.mockResolvedValueOnce({
      organizationId: ORG_ID,
      userId: 'viewer-1',
      role: 'viewer',
      scopes: ['tools:read'],
    });
    const viewerRes = await postVerify('meta');
    expect(viewerRes.status).toBe(403);
    expect(mocks.loadCredential).not.toHaveBeenCalled();

    mocks.session.mockResolvedValueOnce({
      organizationId: OTHER_ORG_ID,
      userId: 'user-1',
      role: 'owner',
      scopes: ['tools:read'],
    });
    const mismatchRes = await postVerify('meta', { organization_id: ORG_ID });
    expect(mismatchRes.status).toBe(403);
    expect(mocks.loadCredential).not.toHaveBeenCalled();
  });

  it('rejects unsupported providers, cross-origin requests, missing origin, and malformed payloads', async () => {
    expect((await postVerify('google')).status).toBe(404);
    expect((await postVerify('openai')).status).toBe(404);
    expect((await postVerify('meta', { organization_id: ORG_ID }, 'https://evil.example')).status).toBe(403);
    expect((await postVerify('meta', { organization_id: ORG_ID }, null)).status).toBe(403);
    expect((await postVerify('meta', { organization_id: 'not-a-uuid' })).status).toBe(400);
    expect((await postVerify('meta', { organization_id: ORG_ID, access_token: 'browser-secret' })).status).toBe(400);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.loadCredential).not.toHaveBeenCalled();
  });

  it('fails closed when connection is missing, revoked, pending selection, or missing encrypted credential', async () => {
    mocks.listConnections.mockResolvedValueOnce([]);
    expect((await postVerify('meta')).status).toBe(404);

    mocks.listConnections.mockResolvedValueOnce([
      {
        id: 'conn-meta',
        provider: 'meta',
        status: 'revoked',
        externalLabel: 'Meta Ads',
        lastError: null,
        scopes: [],
        connectedAt: new Date(),
        lastVerifiedAt: null,
        accountSelectionId: null,
      },
    ]);
    expect((await postVerify('meta')).status).toBe(409);

    mocks.listConnections.mockResolvedValueOnce([
      {
        id: 'conn-meta',
        provider: 'meta',
        status: 'connected',
        externalLabel: 'Meta Ads',
        lastError: null,
        scopes: [],
        connectedAt: new Date(),
        lastVerifiedAt: null,
        accountSelectionId: '33333333-3333-4333-8333-333333333333',
      },
    ]);
    expect((await postVerify('meta')).status).toBe(409);

    mocks.loadCredential.mockResolvedValueOnce(undefined);
    expect((await postVerify('tiktok')).status).toBe(409);
    expect(mocks.discover).not.toHaveBeenCalled();
    expect(mocks.setVerification).not.toHaveBeenCalled();
  });

  it('fails closed on expired Meta grant and records error status and audit without calling provider', async () => {
    const expiredToken = 'EAAB_expired_secret';
    mocks.loadCredential.mockResolvedValueOnce({
      connectionId: 'conn-meta',
      accessToken: expiredToken,
      expiresAt: Math.floor(Date.now() / 1000) - 60,
    });

    const response = await postVerify('meta');
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toMatchObject({
      verified: false,
      provider: 'meta',
      status: 'error',
      accountCount: 0,
      accounts: [],
    });
    expect(body.error).toContain('expired');
    expect(JSON.stringify(body)).not.toContain(expiredToken);
    expect(mocks.discover).not.toHaveBeenCalled();
    expect(mocks.setVerification).toHaveBeenCalledWith(ORG_ID, 'meta', {
      ok: false,
      error: expect.stringContaining('expired'),
    });
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG_ID }),
      expect.objectContaining({ provider: 'meta', tool: 'oauth_verify' }),
    );
  });

  it('sanitizes upstream provider errors and updates connection error state without leaking tokens', async () => {
    const secretToken = 'tiktok_live_secret_token_999';
    mocks.loadCredential.mockResolvedValueOnce({
      connectionId: 'conn-tiktok',
      accessToken: secretToken,
    });
    mocks.discover.mockRejectedValueOnce(new Error(`TikTok HTTP 401 invalid_grant for token=${secretToken}`));

    const response = await postVerify('tiktok');
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).not.toContain(secretToken);
    const body = JSON.parse(text);
    expect(body).toMatchObject({
      verified: false,
      provider: 'tiktok',
      status: 'error',
      accountCount: 0,
      accounts: [],
    });
    expect(body.error).toContain('TikTok Ads rejected the stored grant');
    expect(mocks.setVerification).toHaveBeenCalledWith(ORG_ID, 'tiktok', {
      ok: false,
      error: body.error,
    });
    expect(JSON.stringify(mocks.setVerification.mock.calls)).not.toContain(secretToken);
    expect(JSON.stringify(mocks.recordAudit.mock.calls)).not.toContain(secretToken);
  });
});
