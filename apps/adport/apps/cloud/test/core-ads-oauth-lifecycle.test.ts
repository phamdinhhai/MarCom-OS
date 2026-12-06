import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '@adport/core';
import { policySchema } from '@adport/core';
import { GET as start } from '@/app/api/oauth/[provider]/start/route';
import { GET as callback } from '@/app/api/oauth/[provider]/callback/route';
import { POST as saveSelection } from '@/app/api/account-selection/route';
import { decryptSecret, digestState, encryptSecret } from '@/lib/crypto';
import { resetEnvForTests } from '@/lib/env';
import type { SelectablePage } from '@/lib/cloud/account-selection';
import type { OAuthProvider, StoredProviderCredential, TenantPrincipal } from '@/lib/cloud/types';

type CoreAdsProvider = 'meta' | 'google' | 'tiktok';

interface StoredTransaction {
  organizationId: string;
  userId: string;
  provider: OAuthProvider;
  verifierCiphertext: string;
  returnPath: string;
  consumedAt?: number;
}

interface StagedSelectionRecord {
  id: string;
  organizationId: string;
  userId: string;
  provider: CoreAdsProvider;
  accounts: Account[];
  pages?: SelectablePage[];
  grant: { credential: StoredProviderCredential; scopes: string[] };
  returnPath: string;
  saved?: boolean;
}

interface SavedSelectionState {
  provider: CoreAdsProvider;
  accountIds: string[];
  pageIds?: string[];
  enableAccess: boolean;
  credential: StoredProviderCredential;
  scopes: string[];
}

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const FOREIGN_USER_ID = '33333333-3333-4333-8333-333333333333';
const BASE_URL = 'https://app.adport.test';

const CORE_OAUTH_ENV: Record<string, string> = {
  ADPORT_CLOUD_BASE_URL: BASE_URL,
  GOOGLE_ADS_CLIENT_ID: 'fixture-google-client.apps.googleusercontent.com',
  GOOGLE_ADS_CLIENT_SECRET: 'fixture-google-client-secret-do-not-leak',
  META_APP_ID: '123456789012',
  META_APP_SECRET: 'fixture-meta-app-secret-do-not-leak',
  META_LOGIN_CONFIG_ID: '987654321098',
  TIKTOK_APP_ID: '7000000000123',
  TIKTOK_APP_SECRET: 'fixture-tiktok-app-secret-do-not-leak',
};

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  createTransaction: vi.fn(),
  consumeTransaction: vi.fn(),
  recordAudit: vi.fn(),
  stageSelection: vi.fn(),
  saveSelection: vi.fn(),
  getRevision: vi.fn(),
  getPolicy: vi.fn(),
  getEntitlement: vi.fn(),
  captureProductEvent: vi.fn(),
}));

vi.mock('@/lib/cloud/auth', () => ({ sessionPrincipal: mocks.session }));
vi.mock('@/lib/cloud/product-analytics', () => ({ captureProductEvent: mocks.captureProductEvent }));
vi.mock('@/lib/cloud/plans', () => ({ getOrganizationEntitlement: mocks.getEntitlement }));
vi.mock('@/lib/cloud/account-selection', () => ({
  getConnectionRevision: mocks.getRevision,
  stageAccountSelection: mocks.stageSelection,
  saveAccountSelection: mocks.saveSelection,
}));
vi.mock('@/lib/cloud/repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/cloud/repository')>();
  return {
    ...original,
    createOAuthTransaction: mocks.createTransaction,
    consumeOAuthTransaction: mocks.consumeTransaction,
    recordAudit: mocks.recordAudit,
    getOrganizationPolicy: mocks.getPolicy,
  };
});

const ownerPrincipal: TenantPrincipal = {
  organizationId: ORG_ID,
  userId: USER_ID,
  role: 'owner',
  scopes: [],
};

function routeContext(provider: CoreAdsProvider) {
  return { params: Promise.resolve({ provider }) };
}

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

describe('Meta, Google, and TikTok native OAuth fixture lifecycle', () => {
  let transactions: Map<string, StoredTransaction>;
  let stagedSelections: Map<string, StagedSelectionRecord>;
  let savedSelections: Map<CoreAdsProvider, SavedSelectionState>;
  let auditEntries: Array<Record<string, unknown>>;

  beforeEach(() => {
    vi.resetAllMocks();
    transactions = new Map();
    stagedSelections = new Map();
    savedSelections = new Map();
    auditEntries = [];

    for (const [key, value] of Object.entries(CORE_OAUTH_ENV)) {
      vi.stubEnv(key, value);
    }
    resetEnvForTests();

    mocks.session.mockImplementation(async (requestedOrgId?: string) => {
      if (requestedOrgId && requestedOrgId !== ownerPrincipal.organizationId) {
        throw new Error('You do not have access to this organization.');
      }
      return ownerPrincipal;
    });
    mocks.getRevision.mockResolvedValue(undefined);
    mocks.getPolicy.mockResolvedValue(policySchema.parse({}));
    mocks.getEntitlement.mockResolvedValue({
      plan: { id: 'operator', name: 'Operator', maxActiveAccounts: 5 },
    });
    mocks.recordAudit.mockImplementation(async (_principal: TenantPrincipal, entry: Record<string, unknown>) => {
      auditEntries.push(entry);
    });

    mocks.createTransaction.mockImplementation(async (input: {
      organizationId: string;
      userId: string;
      provider: OAuthProvider;
      state: string;
      verifier: string;
      returnPath?: string;
      googleDataManager?: boolean;
    }) => {
      const key = `${input.provider}:${digestState(input.state)}`;
      const aad = `oauth:${input.organizationId}:${input.userId}:${input.provider}`;
      transactions.set(key, {
        organizationId: input.organizationId,
        userId: input.userId,
        provider: input.provider,
        verifierCiphertext: encryptSecret(
          { verifier: input.verifier, ...(input.provider === 'google' && input.googleDataManager ? { googleDataManager: true } : {}) },
          aad,
        ),
        returnPath: input.returnPath ?? '/dashboard/connections',
      });
    });

    mocks.consumeTransaction.mockImplementation(async (provider: OAuthProvider, state: string, userId: string) => {
      const key = `${provider}:${digestState(state)}`;
      const tx = transactions.get(key);
      if (!tx || tx.userId !== userId || tx.consumedAt) {
        throw new Error('OAuth state is invalid, expired, or already used.');
      }
      tx.consumedAt = Date.now();
      const aad = `oauth:${tx.organizationId}:${userId}:${provider}`;
      const secret = decryptSecret<{ verifier: string; googleDataManager?: boolean }>(tx.verifierCiphertext, aad);
      return {
        organizationId: tx.organizationId,
        verifier: secret.verifier,
        returnPath: tx.returnPath,
        ...(provider === 'google' && secret.googleDataManager === true ? { googleDataManager: true } : {}),
      };
    });

    mocks.stageSelection.mockImplementation(async (input: {
      principal: TenantPrincipal;
      id: string;
      provider: CoreAdsProvider;
      accounts: Account[];
      pages?: SelectablePage[];
      grant: { credential: StoredProviderCredential; scopes: string[] };
      returnPath: string;
    }) => {
      stagedSelections.set(input.id, {
        id: input.id,
        organizationId: input.principal.organizationId,
        userId: input.principal.userId!,
        provider: input.provider,
        accounts: input.accounts,
        pages: input.pages,
        grant: input.grant,
        returnPath: input.returnPath,
      });
    });

    mocks.saveSelection.mockImplementation(async (
      principal: TenantPrincipal,
      selectionId: string,
      accountIds: string[],
      pageIds?: string[],
      activation?: { maxActiveAccounts: number | null },
    ) => {
      const staged = stagedSelections.get(selectionId);
      if (!staged || staged.saved || staged.organizationId !== principal.organizationId || staged.userId !== principal.userId) {
        throw new Error('This account selection has expired or was already saved. Re-authorize to choose accounts again.');
      }
      if (staged.provider === 'meta' && staged.pages !== undefined && pageIds === undefined) {
        throw new Error('Choose Facebook Pages before saving. Refresh this selection and try again.');
      }
      const allowedAccounts = new Set(staged.accounts.map(account => account.id));
      if (accountIds.some(id => !allowedAccounts.has(id))) {
        throw new Error('Only accounts returned by this authorization may be added.');
      }
      const allowedPages = new Set((staged.pages ?? []).map(page => page.id));
      if ((pageIds ?? []).some(id => staged.provider !== 'meta' || !allowedPages.has(id))) {
        throw new Error('Only Pages returned by this authorization may be added.');
      }
      staged.saved = true;
      savedSelections.set(staged.provider, {
        provider: staged.provider,
        accountIds,
        pageIds,
        enableAccess: Boolean(activation),
        credential: staged.grant.credential,
        scopes: staged.grant.scopes,
      });
      return {
        returnPath: `/dashboard/accounts?select_provider=${staged.provider}&accounts_saved=${staged.provider}${activation ? '&access_enabled=1' : ''}`,
        count: accountIds.length,
      };
    });

    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetEnvForTests();
  });

  describe('Meta Ads native OAuth lifecycle', () => {
    it('completes start, two-step token exchange, account/Page discovery, selection commit, and rejects state replay', async () => {
      const startResponse = await start(
        new Request(`https://untrusted-host.test/api/oauth/meta/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('meta'),
      );
      expect(startResponse.status).toBe(307);

      const authUrl = new URL(startResponse.headers.get('location')!);
      expect(authUrl.origin).toBe('https://www.facebook.com');
      expect(authUrl.pathname).toMatch(/^\/v\d+\.\d+\/dialog\/oauth$/);
      expect(authUrl.searchParams.get('client_id')).toBe(CORE_OAUTH_ENV.META_APP_ID);
      expect(authUrl.searchParams.get('config_id')).toBe(CORE_OAUTH_ENV.META_LOGIN_CONFIG_ID);
      expect(authUrl.searchParams.get('redirect_uri')).toBe(`${BASE_URL}/api/oauth/meta/callback`);
      expect(authUrl.href).not.toContain(CORE_OAUTH_ENV.META_APP_SECRET);

      const state = authUrl.searchParams.get('state')!;
      expect(state.length).toBeGreaterThan(20);

      const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
        const requestUrl = new URL(typeof input === 'string' ? input : input.toString());
        if (requestUrl.origin === 'https://graph.facebook.com' && requestUrl.pathname.endsWith('/oauth/access_token')) {
          if (requestUrl.searchParams.get('code') === 'meta-auth-code-001') {
            expect(requestUrl.searchParams.get('client_id')).toBe(CORE_OAUTH_ENV.META_APP_ID);
            expect(requestUrl.searchParams.get('client_secret')).toBe(CORE_OAUTH_ENV.META_APP_SECRET);
            expect(requestUrl.searchParams.get('redirect_uri')).toBe(`${BASE_URL}/api/oauth/meta/callback`);
            return createJsonResponse({ access_token: 'meta-short-lived-token-secret', expires_in: 3600 });
          }
          if (requestUrl.searchParams.get('grant_type') === 'fb_exchange_token') {
            expect(requestUrl.searchParams.get('fb_exchange_token')).toBe('meta-short-lived-token-secret');
            return createJsonResponse({ access_token: 'meta-long-lived-token-secret', expires_in: 5_184_000 });
          }
        }
        if (requestUrl.origin === 'https://graph.facebook.com' && requestUrl.pathname.endsWith('/me/adaccounts')) {
          expect(new Headers(init?.headers).get('authorization')).toBe('Bearer meta-long-lived-token-secret');
          return createJsonResponse({
            data: [
              { account_id: '1001001001', name: 'VN Performance Meta', currency: 'VND', account_status: 1 },
              { account_id: '2002002002', name: 'VN Brand Meta', currency: 'VND', account_status: 2 },
            ],
          });
        }
        if (requestUrl.origin === 'https://graph.facebook.com' && requestUrl.pathname.endsWith('/me/accounts')) {
          expect(new Headers(init?.headers).get('authorization')).toBe('Bearer meta-long-lived-token-secret');
          return createJsonResponse({
            data: [
              { id: '90001', name: 'MarCom Official Page', category: 'Retail', tasks: ['ADVERTISE', 'ANALYZE'] },
              { id: '90002', name: 'MarCom Backup Page', category: 'Retail', tasks: ['ANALYZE'] },
            ],
          });
        }
        throw new Error(`Unexpected Meta fetch: ${requestUrl.toString()}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const callbackResponse = await callback(
        new Request(`https://untrusted-host.test/api/oauth/meta/callback?code=meta-auth-code-001&state=${encodeURIComponent(state)}`),
        routeContext('meta'),
      );
      expect(callbackResponse.status).toBe(307);

      const selectionRedirect = new URL(callbackResponse.headers.get('location')!);
      expect(selectionRedirect.origin).toBe(BASE_URL);
      expect(selectionRedirect.pathname).toBe('/account-selection');
      const selectionId = selectionRedirect.searchParams.get('selection_id')!;
      expect(selectionId).toMatch(/^[0-9a-f-]{36}$/i);

      const staged = stagedSelections.get(selectionId);
      expect(staged).toBeDefined();
      expect(staged?.accounts).toEqual([
        { provider: 'meta', id: '1001001001', name: 'VN Performance Meta', currency: 'VND', status: 'ACTIVE' },
        { provider: 'meta', id: '2002002002', name: 'VN Brand Meta', currency: 'VND', status: 'DISABLED' },
      ]);
      expect(staged?.pages).toEqual([
        { id: '90001', name: 'MarCom Official Page', category: 'Retail', tasks: ['ADVERTISE', 'ANALYZE'] },
        { id: '90002', name: 'MarCom Backup Page', category: 'Retail', tasks: ['ANALYZE'] },
      ]);
      expect(staged?.grant.credential).toMatchObject({ accessToken: 'meta-long-lived-token-secret' });
      expect(staged?.grant.scopes).toEqual(['ads_read', 'ads_management']);
      expect(JSON.stringify(auditEntries)).not.toContain('meta-long-lived-token-secret');
      expect(JSON.stringify(auditEntries)).not.toContain('meta-short-lived-token-secret');

      // Replaying the consumed state must fail before any provider exchange or discovery fetch.
      fetchMock.mockClear();
      const replayResponse = await callback(
        new Request(`https://app.adport.test/api/oauth/meta/callback?code=meta-auth-code-001&state=${encodeURIComponent(state)}`),
        routeContext('meta'),
      );
      const replayLocation = new URL(replayResponse.headers.get('location')!);
      expect(replayLocation.pathname).toBe('/dashboard/connections');
      expect(replayLocation.searchParams.get('error')).toBe('Meta Ads connection failed. Please retry.');
      expect(fetchMock).not.toHaveBeenCalled();

      // Reject saving an unreturned account ID, then commit the chosen account and Page subset.
      const invalidSelection = await saveSelection(new Request(`${BASE_URL}/api/account-selection`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId: ORG_ID, selectionId, accountIds: ['9999999999'], pageIds: ['90001'] }),
      }));
      expect(invalidSelection.status).toBe(403);

      const commitResponse = await saveSelection(new Request(`${BASE_URL}/api/account-selection`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId: ORG_ID,
          selectionId,
          accountIds: ['1001001001'],
          pageIds: ['90001'],
          enableAccess: true,
        }),
      }));
      expect(commitResponse.status).toBe(200);
      expect(commitResponse.headers.get('cache-control')).toBe('no-store');
      expect(await commitResponse.json()).toEqual({
        returnPath: '/dashboard/accounts?select_provider=meta&accounts_saved=meta&access_enabled=1',
        count: 1,
      });
      expect(savedSelections.get('meta')).toMatchObject({
        accountIds: ['1001001001'],
        pageIds: ['90001'],
        enableAccess: true,
      });

      // Re-submitting the one-time account selection fails closed.
      const selectionReplay = await saveSelection(new Request(`${BASE_URL}/api/account-selection`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId: ORG_ID, selectionId, accountIds: ['1001001001'], pageIds: ['90001'] }),
      }));
      expect(selectionReplay.status).toBe(403);
    });

    it('sanitizes Meta token exchange and account discovery errors without leaking tokens or CLI hints', async () => {
      const startExchangeFail = await start(
        new Request(`${BASE_URL}/api/oauth/meta/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('meta'),
      );
      const exchangeState = new URL(startExchangeFail.headers.get('location')!).searchParams.get('state')!;

      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(
        createJsonResponse({ error: { message: 'Invalid verification code EAAB-secret-exchange-leak', code: 100 } }, 400),
      ));

      const exchangeFailResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/meta/callback?code=expired-code&state=${encodeURIComponent(exchangeState)}`),
        routeContext('meta'),
      );
      const exchangeFailLocation = new URL(exchangeFailResponse.headers.get('location')!);
      expect(exchangeFailLocation.pathname).toBe('/dashboard/connections');
      expect(exchangeFailLocation.searchParams.get('error')).toBe('Meta Ads connection failed. Please retry.');
      expect(exchangeFailLocation.href).not.toContain('EAAB-secret-exchange-leak');
      expect(stagedSelections.size).toBe(0);

      const startDiscoveryFail = await start(
        new Request(`${BASE_URL}/api/oauth/meta/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('meta'),
      );
      const discoveryState = new URL(startDiscoveryFail.headers.get('location')!).searchParams.get('state')!;

      vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
        const requestUrl = new URL(typeof input === 'string' ? input : input.toString());
        if (requestUrl.pathname.endsWith('/oauth/access_token')) {
          return createJsonResponse({ access_token: 'meta-token-for-discovery-fail', expires_in: 3600 });
        }
        return createJsonResponse({
          error: {
            message: 'Malformed access token EAAB-secret-discovery-leak. Run `adport connect meta`.',
            code: 190,
          },
        }, 401);
      }));

      const discoveryFailResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/meta/callback?code=valid-code&state=${encodeURIComponent(discoveryState)}`),
        routeContext('meta'),
      );
      const discoveryFailLocation = new URL(discoveryFailResponse.headers.get('location')!);
      const discoveryError = discoveryFailLocation.searchParams.get('error') ?? '';
      expect(discoveryFailLocation.pathname).toBe('/dashboard/connections');
      expect(discoveryError).toContain('Meta Ads was authorized, but account verification failed.');
      expect(discoveryError).toContain('HTTP 401');
      expect(discoveryError).toContain('re-authorize Meta Ads');
      expect(discoveryError).not.toContain('EAAB-secret-discovery-leak');
      expect(discoveryError).not.toContain('adport connect');
      expect(stagedSelections.size).toBe(0);
    });
  });

  describe('Google Ads native OAuth lifecycle', () => {
    it('completes PKCE start, code exchange, MCC hierarchy discovery, selection commit, and rejects state replay', async () => {
      const startResponse = await start(
        new Request(`${BASE_URL}/api/oauth/google/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('google'),
      );
      expect(startResponse.status).toBe(307);

      const authUrl = new URL(startResponse.headers.get('location')!);
      expect(authUrl.origin + authUrl.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
      expect(authUrl.searchParams.get('client_id')).toBe(CORE_OAUTH_ENV.GOOGLE_ADS_CLIENT_ID);
      expect(authUrl.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/adwords');
      expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
      expect(authUrl.searchParams.get('access_type')).toBe('offline');
      expect(authUrl.href).not.toContain(CORE_OAUTH_ENV.GOOGLE_ADS_CLIENT_SECRET);

      const state = authUrl.searchParams.get('state')!;
      const challenge = authUrl.searchParams.get('code_challenge')!;
      const savedTx = transactions.get(`google:${digestState(state)}`)!;
      const savedVerifier = decryptSecret<{ verifier: string }>(
        savedTx.verifierCiphertext,
        `oauth:${ORG_ID}:${USER_ID}:google`,
      ).verifier;
      expect(savedTx.verifierCiphertext).not.toContain(savedVerifier);
      expect(pkceChallenge(savedVerifier)).toBe(challenge);

      const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
        const requestUrl = new URL(typeof input === 'string' ? input : input.toString());
        if (requestUrl.href === 'https://oauth2.googleapis.com/token') {
          const body = new URLSearchParams(String(init?.body));
          if (body.get('grant_type') === 'authorization_code') {
            expect(body.get('code')).toBe('google-auth-code-001');
            expect(body.get('code_verifier')).toBe(savedVerifier);
            expect(body.get('client_id')).toBe(CORE_OAUTH_ENV.GOOGLE_ADS_CLIENT_ID);
            expect(body.get('client_secret')).toBe(CORE_OAUTH_ENV.GOOGLE_ADS_CLIENT_SECRET);
            expect(body.get('redirect_uri')).toBe(`${BASE_URL}/api/oauth/google/callback`);
            return createJsonResponse({
              access_token: 'google-initial-access-secret',
              refresh_token: 'google-refresh-token-secret',
              scope: 'https://www.googleapis.com/auth/adwords',
              expires_in: 3600,
            });
          }
          if (body.get('grant_type') === 'refresh_token') {
            expect(body.get('refresh_token')).toBe('google-refresh-token-secret');
            return createJsonResponse({
              access_token: 'google-runtime-access-secret',
              expires_in: 3600,
              scope: 'https://www.googleapis.com/auth/adwords',
            });
          }
        }
        if (requestUrl.origin === 'https://googleads.googleapis.com' && requestUrl.pathname.endsWith('/customers:listAccessibleCustomers')) {
          expect(new Headers(init?.headers).get('login-customer-id')).toBeNull();
          return createJsonResponse({
            resourceNames: ['customers/1112223334', 'customers/5556667778'],
          });
        }
        if (requestUrl.origin === 'https://googleads.googleapis.com' && requestUrl.pathname.endsWith('/customers/1112223334/googleAds:search')) {
          const payload = JSON.parse(String(init?.body)) as { query: string };
          if (payload.query.includes('FROM customer ')) {
            return createJsonResponse({
              results: [{ customer: { id: '1112223334', descriptiveName: 'MarCom MCC', currencyCode: 'VND', status: 'ENABLED', manager: true } }],
            });
          }
          if (payload.query.includes('FROM customer_client')) {
            expect(new Headers(init?.headers).get('login-customer-id')).toBe('1112223334');
            return createJsonResponse({
              results: [
                { customerClient: { clientCustomer: 'customers/1112223334', id: '1112223334', level: 0, manager: true } },
                { customerClient: { clientCustomer: 'customers/9990001112', id: '9990001112', level: 1, manager: false, descriptiveName: 'Child Search Account', currencyCode: 'VND', status: 'ENABLED' } },
              ],
            });
          }
        }
        if (requestUrl.origin === 'https://googleads.googleapis.com' && requestUrl.pathname.endsWith('/customers/5556667778/googleAds:search')) {
          return createJsonResponse({
            results: [{ customer: { id: '5556667778', descriptiveName: 'Direct Performance Account', currencyCode: 'USD', status: 'ENABLED', manager: false } }],
          });
        }
        throw new Error(`Unexpected Google fetch: ${requestUrl.toString()}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const callbackResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/google/callback?code=google-auth-code-001&state=${encodeURIComponent(state)}`),
        routeContext('google'),
      );
      expect(callbackResponse.status).toBe(307);

      const selectionRedirect = new URL(callbackResponse.headers.get('location')!);
      expect(selectionRedirect.pathname).toBe('/account-selection');
      const selectionId = selectionRedirect.searchParams.get('selection_id')!;

      const staged = stagedSelections.get(selectionId);
      expect(staged).toBeDefined();
      expect(staged?.accounts).toEqual([
        { provider: 'google', id: '5556667778', name: 'Direct Performance Account', currency: 'USD', status: 'ENABLED' },
        { provider: 'google', id: '9990001112', name: 'Child Search Account', currency: 'VND', status: 'ENABLED' },
      ]);
      expect(staged?.grant.credential).toEqual({
        refreshToken: 'google-refresh-token-secret',
        loginCustomerIds: { '9990001112': '1112223334' },
      });
      expect(staged?.grant.scopes).toEqual(['https://www.googleapis.com/auth/adwords']);
      expect(JSON.stringify(auditEntries)).not.toContain('google-refresh-token-secret');

      // Replaying state or using another user fails before hitting Google token endpoint.
      fetchMock.mockClear();
      const replayResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/google/callback?code=google-auth-code-001&state=${encodeURIComponent(state)}`),
        routeContext('google'),
      );
      expect(new URL(replayResponse.headers.get('location')!).searchParams.get('error')).toBe('Google Ads connection failed. Please retry.');
      expect(fetchMock).not.toHaveBeenCalled();

      // Commit selected child account through the account selection API.
      const commitResponse = await saveSelection(new Request(`${BASE_URL}/api/account-selection`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId: ORG_ID, selectionId, accountIds: ['9990001112'], enableAccess: true }),
      }));
      expect(commitResponse.status).toBe(200);
      expect(await commitResponse.json()).toEqual({
        returnPath: '/dashboard/accounts?select_provider=google&accounts_saved=google&access_enabled=1',
        count: 1,
      });
      expect(savedSelections.get('google')).toMatchObject({
        accountIds: ['9990001112'],
        enableAccess: true,
        credential: { refreshToken: 'google-refresh-token-secret', loginCustomerIds: { '9990001112': '1112223334' } },
      });
    });

    it('rejects foreign-user callback state and sanitizes Google permission/revoked discovery failures', async () => {
      const startForeign = await start(
        new Request(`${BASE_URL}/api/oauth/google/start?organization_id=${ORG_ID}`),
        routeContext('google'),
      );
      const foreignState = new URL(startForeign.headers.get('location')!).searchParams.get('state')!;
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      mocks.session.mockResolvedValueOnce({ ...ownerPrincipal, userId: FOREIGN_USER_ID });
      const foreignResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/google/callback?code=google-code&state=${encodeURIComponent(foreignState)}`),
        routeContext('google'),
      );
      expect(new URL(foreignResponse.headers.get('location')!).searchParams.get('error')).toBe('Google Ads connection failed. Please retry.');
      expect(fetchMock).not.toHaveBeenCalled();

      const startPermissionFail = await start(
        new Request(`${BASE_URL}/api/oauth/google/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('google'),
      );
      const permissionState = new URL(startPermissionFail.headers.get('location')!).searchParams.get('state')!;

      vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
        const requestUrl = new URL(typeof input === 'string' ? input : input.toString());
        if (requestUrl.href === 'https://oauth2.googleapis.com/token') {
          return createJsonResponse({
            access_token: 'google-access-for-403',
            refresh_token: 'google-refresh-for-403',
            expires_in: 3600,
          });
        }
        return createJsonResponse({
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            message: "The caller does not have permission. User doesn't have permission to access customer; set login-customer-id. token=google-secret-leak",
          },
        }, 403);
      }));

      const failResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/google/callback?code=google-code&state=${encodeURIComponent(permissionState)}`),
        routeContext('google'),
      );
      const failLocation = new URL(failResponse.headers.get('location')!);
      const errorText = failLocation.searchParams.get('error') ?? '';
      expect(failLocation.pathname).toBe('/dashboard/connections');
      expect(errorText).toContain('Google Ads was authorized, but account verification failed.');
      expect(errorText).toContain('account access failed (HTTP 403)');
      expect(errorText).toContain('manager account');
      expect(errorText).not.toContain('google-secret-leak');
      expect(errorText).not.toContain('invalid, expired, or revoked');
      expect(stagedSelections.size).toBe(0);
    });
  });

  describe('TikTok Ads native OAuth lifecycle', () => {
    it('completes start, auth_code exchange, advertiser discovery, selection commit, and rejects state replay', async () => {
      const startResponse = await start(
        new Request(`${BASE_URL}/api/oauth/tiktok/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('tiktok'),
      );
      expect(startResponse.status).toBe(307);

      const authUrl = new URL(startResponse.headers.get('location')!);
      expect(authUrl.origin + authUrl.pathname).toBe('https://business-api.tiktok.com/portal/auth');
      expect(authUrl.searchParams.get('app_id')).toBe(CORE_OAUTH_ENV.TIKTOK_APP_ID);
      expect(authUrl.searchParams.get('redirect_uri')).toBe(`${BASE_URL}/api/oauth/tiktok/callback`);
      expect(authUrl.href).not.toContain(CORE_OAUTH_ENV.TIKTOK_APP_SECRET);

      const state = authUrl.searchParams.get('state')!;

      const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
        const requestUrl = new URL(typeof input === 'string' ? input : input.toString());
        if (requestUrl.pathname.endsWith('/oauth2/access_token/')) {
          expect(init?.method).toBe('POST');
          const body = JSON.parse(String(init?.body)) as Record<string, string>;
          expect(body).toEqual({
            app_id: CORE_OAUTH_ENV.TIKTOK_APP_ID,
            secret: CORE_OAUTH_ENV.TIKTOK_APP_SECRET,
            auth_code: 'tiktok-auth-code-001',
          });
          return createJsonResponse({
            code: 0,
            message: 'OK',
            data: { access_token: 'tiktok-long-term-token-secret' },
          });
        }
        if (requestUrl.pathname.endsWith('/oauth2/advertiser/get/')) {
          expect(new Headers(init?.headers).get('Access-Token')).toBe('tiktok-long-term-token-secret');
          expect(requestUrl.searchParams.get('app_id')).toBe(CORE_OAUTH_ENV.TIKTOK_APP_ID);
          expect(requestUrl.searchParams.get('secret')).toBe(CORE_OAUTH_ENV.TIKTOK_APP_SECRET);
          return createJsonResponse({
            code: 0,
            message: 'OK',
            data: {
              list: [
                { advertiser_id: '710000000001', advertiser_name: 'TikTok VN Growth' },
                { advertiser_id: '710000000002', advertiser_name: 'TikTok VN Catalog' },
              ],
            },
          });
        }
        if (requestUrl.pathname.endsWith('/advertiser/info/')) {
          expect(new Headers(init?.headers).get('Access-Token')).toBe('tiktok-long-term-token-secret');
          return createJsonResponse({
            code: 0,
            message: 'OK',
            data: {
              list: [
                { advertiser_id: '710000000001', name: 'TikTok VN Growth', currency: 'VND', status: 'STATUS_ENABLE' },
                { advertiser_id: '710000000002', name: 'TikTok VN Catalog', currency: 'VND', status: 'STATUS_DISABLE' },
              ],
            },
          });
        }
        throw new Error(`Unexpected TikTok fetch: ${requestUrl.toString()}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const callbackResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/tiktok/callback?auth_code=tiktok-auth-code-001&state=${encodeURIComponent(state)}`),
        routeContext('tiktok'),
      );
      expect(callbackResponse.status).toBe(307);

      const selectionRedirect = new URL(callbackResponse.headers.get('location')!);
      expect(selectionRedirect.pathname).toBe('/account-selection');
      const selectionId = selectionRedirect.searchParams.get('selection_id')!;

      const staged = stagedSelections.get(selectionId);
      expect(staged).toBeDefined();
      expect(staged?.accounts).toEqual([
        { provider: 'tiktok', id: '710000000001', name: 'TikTok VN Growth', currency: 'VND', status: 'ENABLE' },
        { provider: 'tiktok', id: '710000000002', name: 'TikTok VN Catalog', currency: 'VND', status: 'DISABLE' },
      ]);
      expect(staged?.grant.credential).toEqual({ accessToken: 'tiktok-long-term-token-secret' });
      expect(staged?.grant.scopes).toEqual(['ads_management', 'reporting']);
      expect(JSON.stringify(auditEntries)).not.toContain('tiktok-long-term-token-secret');

      // Replaying the consumed TikTok state fails closed with zero provider network calls.
      fetchMock.mockClear();
      const replayResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/tiktok/callback?auth_code=tiktok-auth-code-001&state=${encodeURIComponent(state)}`),
        routeContext('tiktok'),
      );
      expect(new URL(replayResponse.headers.get('location')!).searchParams.get('error')).toBe('TikTok Ads connection failed. Please retry.');
      expect(fetchMock).not.toHaveBeenCalled();

      // Commit selected advertiser via account selection API.
      const commitResponse = await saveSelection(new Request(`${BASE_URL}/api/account-selection`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId: ORG_ID, selectionId, accountIds: ['710000000001'], enableAccess: false }),
      }));
      expect(commitResponse.status).toBe(200);
      expect(await commitResponse.json()).toEqual({
        returnPath: '/dashboard/accounts?select_provider=tiktok&accounts_saved=tiktok',
        count: 1,
      });
      expect(savedSelections.get('tiktok')).toMatchObject({
        accountIds: ['710000000001'],
        enableAccess: false,
      });
    });

    it('rejects wrong code param and sanitizes TikTok business-error discovery failures', async () => {
      const startWrongParam = await start(
        new Request(`${BASE_URL}/api/oauth/tiktok/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('tiktok'),
      );
      const wrongParamState = new URL(startWrongParam.headers.get('location')!).searchParams.get('state')!;
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      // TikTok requires auth_code, not OAuth2 code.
      const wrongParamResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/tiktok/callback?code=wrong-param&state=${encodeURIComponent(wrongParamState)}`),
        routeContext('tiktok'),
      );
      expect(new URL(wrongParamResponse.headers.get('location')!).searchParams.get('error')).toBe('TikTok Ads connection failed. Please retry.');
      expect(fetchMock).not.toHaveBeenCalled();

      const startDiscoveryFail = await start(
        new Request(`${BASE_URL}/api/oauth/tiktok/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext('tiktok'),
      );
      const discoveryState = new URL(startDiscoveryFail.headers.get('location')!).searchParams.get('state')!;

      vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
        const requestUrl = new URL(typeof input === 'string' ? input : input.toString());
        if (requestUrl.pathname.endsWith('/oauth2/access_token/')) {
          return createJsonResponse({
            code: 0,
            message: 'OK',
            data: { access_token: 'tiktok-token-for-40105-fail' },
          });
        }
        return createJsonResponse({
          code: 40105,
          message: 'Access token is invalid: tiktok-secret-body-leak',
          request_id: 'req-tiktok-40105',
        }, 200);
      }));

      const failResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/tiktok/callback?auth_code=tiktok-code&state=${encodeURIComponent(discoveryState)}`),
        routeContext('tiktok'),
      );
      const failLocation = new URL(failResponse.headers.get('location')!);
      const errorText = failLocation.searchParams.get('error') ?? '';
      expect(failLocation.pathname).toBe('/dashboard/connections');
      expect(errorText).toContain('TikTok Ads was authorized, but account verification failed.');
      expect(errorText).toContain('rejected the stored grant');
      expect(errorText).toContain('re-authorize TikTok Ads');
      expect(errorText).not.toContain('tiktok-secret-body-leak');
      expect(errorText).not.toContain('adport connect');
      expect(stagedSelections.size).toBe(0);
    });
  });

  describe.each(['meta', 'google', 'tiktok'] as const)('%s shared OAuth security boundaries', (provider) => {
    it('denies start when viewer role or unconfigured OAuth app', async () => {
      mocks.session.mockResolvedValueOnce({ ...ownerPrincipal, role: 'viewer' });
      const viewerResponse = await start(
        new Request(`${BASE_URL}/api/oauth/${provider}/start?organization_id=${ORG_ID}`),
        routeContext(provider),
      );
      expect(viewerResponse.status).toBe(401);
      expect(mocks.createTransaction).not.toHaveBeenCalled();

      if (provider === 'meta') vi.stubEnv('META_APP_SECRET', undefined);
      if (provider === 'google') vi.stubEnv('GOOGLE_ADS_CLIENT_SECRET', undefined);
      if (provider === 'tiktok') vi.stubEnv('TIKTOK_APP_SECRET', undefined);
      resetEnvForTests();

      const unconfiguredResponse = await start(
        new Request(`${BASE_URL}/api/oauth/${provider}/start?organization_id=${ORG_ID}`),
        routeContext(provider),
      );
      expect(unconfiguredResponse.status).toBe(503);
      expect(mocks.createTransaction).not.toHaveBeenCalled();
    });

    it('consumes state and aborts without token exchange when provider returns an OAuth denial error', async () => {
      const startResponse = await start(
        new Request(`${BASE_URL}/api/oauth/${provider}/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext(provider),
      );
      const state = new URL(startResponse.headers.get('location')!).searchParams.get('state')!;
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const deniedResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/${provider}/callback?error=access_denied&error_description=User+denied+token-secret&state=${encodeURIComponent(state)}`),
        routeContext(provider),
      );
      const location = new URL(deniedResponse.headers.get('location')!);
      expect(location.pathname).toBe('/dashboard/connections');
      expect(location.searchParams.get('error')).toMatch(/connection failed\. Please retry\.$/);
      expect(location.href).not.toContain('token-secret');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(stagedSelections.size).toBe(0);

      // Consumed denied state cannot be replayed with a code either.
      const codeParam = provider === 'tiktok' ? 'auth_code' : 'code';
      const replayAfterDenial = await callback(
        new Request(`${BASE_URL}/api/oauth/${provider}/callback?${codeParam}=stolen-code&state=${encodeURIComponent(state)}`),
        routeContext(provider),
      );
      expect(new URL(replayAfterDenial.headers.get('location')!).searchParams.get('error')).toMatch(/connection failed\. Please retry\.$/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fails closed without exchanging code if role is downgraded during provider consent', async () => {
      const startResponse = await start(
        new Request(`${BASE_URL}/api/oauth/${provider}/start?organization_id=${ORG_ID}&return_to=%2Fdashboard%2Fconnections`),
        routeContext(provider),
      );
      const state = new URL(startResponse.headers.get('location')!).searchParams.get('state')!;
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      mocks.session
        .mockResolvedValueOnce(ownerPrincipal)
        .mockResolvedValueOnce({ ...ownerPrincipal, role: 'member' });

      const codeParam = provider === 'tiktok' ? 'auth_code' : 'code';
      const downgradedResponse = await callback(
        new Request(`${BASE_URL}/api/oauth/${provider}/callback?${codeParam}=valid-code&state=${encodeURIComponent(state)}`),
        routeContext(provider),
      );
      const location = new URL(downgradedResponse.headers.get('location')!);
      expect(location.pathname).toBe('/dashboard/connections');
      expect(location.searchParams.get('error')).toMatch(/connection failed\. Please retry\.$/);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(stagedSelections.size).toBe(0);
    });

    it('rejects missing or duplicate callback code/state parameters before consuming state', async () => {
      const startResponse = await start(
        new Request(`${BASE_URL}/api/oauth/${provider}/start?organization_id=${ORG_ID}`),
        routeContext(provider),
      );
      const state = new URL(startResponse.headers.get('location')!).searchParams.get('state')!;
      const codeParam = provider === 'tiktok' ? 'auth_code' : 'code';
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      for (const query of [
        `${codeParam}=only-code`,
        `state=${encodeURIComponent(state)}`,
        `${codeParam}=c1&${codeParam}=c2&state=${encodeURIComponent(state)}`,
        `${codeParam}=c1&state=${encodeURIComponent(state)}&state=second`,
      ]) {
        const res = await callback(
          new Request(`${BASE_URL}/api/oauth/${provider}/callback?${query}`),
          routeContext(provider),
        );
        expect(new URL(res.headers.get('location')!).searchParams.get('error')).toMatch(/connection failed\. Please retry\.$/);
      }
      expect(mocks.consumeTransaction).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(stagedSelections.size).toBe(0);
    });
  });
});
