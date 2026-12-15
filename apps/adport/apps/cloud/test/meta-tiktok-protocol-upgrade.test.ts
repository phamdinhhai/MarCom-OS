import { describe, expect, it, vi } from 'vitest';
import {
  META_GRAPH_API_VERSION,
  buildMetaGraphV5FactRow,
  discoverMetaGraphAdAccounts,
  exchangeMetaLongLivedToken,
  extractMetaGraphAction,
  fetchMetaGraphAccountComplete,
  normalizeMetaAccountId,
} from '@/lib/cloud/meta-graph-api';
import { OFFICIAL_MCP_PROFILE_SPECS } from '@/lib/cloud/mcp-operations';
import { discoverTikTokMcpOAuthEndpoints } from '@/lib/cloud/tiktok-oauth-discovery';

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Meta Graph API v27.0 direct fallback & long-lived token upgrade', () => {
  it('unifies Meta Graph API version to v27.0 in OFFICIAL_MCP_PROFILE_SPECS', () => {
    expect(META_GRAPH_API_VERSION).toBe('v27.0');
    expect(OFFICIAL_MCP_PROFILE_SPECS.meta_ads_official_mcp.authorizationEndpoint).toBe(
      'https://www.facebook.com/v27.0/dialog/oauth',
    );
    expect(OFFICIAL_MCP_PROFILE_SPECS.meta_ads_official_mcp.tokenEndpoint).toBe(
      'https://graph.facebook.com/v27.0/oauth/access_token',
    );
  });

  it('upgrades a short-lived Meta user token via fb_exchange_token and falls back safely on error', async () => {
    const okFetch = vi.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url));
      expect(u.pathname).toBe('/v27.0/oauth/access_token');
      expect(u.searchParams.get('grant_type')).toBe('fb_exchange_token');
      expect(u.searchParams.get('client_id')).toBe('1234567890');
      expect(u.searchParams.get('client_secret')).toBe('sec-abc');
      expect(u.searchParams.get('fb_exchange_token')).toBe('short-tok');
      return jsonResp({ access_token: 'long-lived-tok', expires_in: 5184000 });
    });

    const upgraded = await exchangeMetaLongLivedToken({
      accessToken: 'short-tok',
      clientId: '1234567890',
      clientSecret: 'sec-abc',
      fetchImpl: okFetch as unknown as typeof fetch,
    });
    expect(upgraded.upgraded).toBe(true);
    expect(upgraded.accessToken).toBe('long-lived-tok');
    expect(upgraded.expiresAt).not.toBeNull();

    const failFetch = vi.fn(async () => jsonResp({ error: { message: 'Already long-lived' } }, 400));
    const fallback = await exchangeMetaLongLivedToken({
      accessToken: 'sys-user-tok',
      clientId: '1234567890',
      clientSecret: 'sec-abc',
      fetchImpl: failFetch as unknown as typeof fetch,
    });
    expect(fallback.upgraded).toBe(false);
    expect(fallback.accessToken).toBe('sys-user-tok');
  });

  it('paginates /me/adaccounts, strips act_ prefix, and maps numeric statuses', async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const s = String(url);
      calls.push(s);
      if (!s.includes('after=')) {
        return jsonResp({
          data: [
            {
              id: 'act_1606503820588574',
              account_id: '1606503820588574',
              name: 'EDA92',
              currency: 'VND',
              timezone_name: 'Asia/Ho_Chi_Minh',
              account_status: 1,
              business: { name: 'EDURA BM' },
            },
          ],
          paging: {
            cursors: { after: 'CUR_PAGE_2' },
            next: 'https://graph.facebook.com/v27.0/me/adaccounts?after=CUR_PAGE_2',
          },
        });
      }
      return jsonResp({
        data: [
          {
            id: 'act_999000111',
            name: 'Archived Acct',
            currency: 'USD',
            timezone_name: 'UTC',
            account_status: 2,
          },
        ],
      });
    });

    const accounts = await discoverMetaGraphAdAccounts('tok-1', { fetchImpl: mockFetch as unknown as typeof fetch });
    expect(calls).toHaveLength(2);
    expect(accounts).toHaveLength(2);
    expect(accounts[0]).toMatchObject({
      id: '1606503820588574',
      name: 'EDA92',
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      status: 'ACTIVE',
      businessName: 'EDURA BM',
      queryable: true,
    });
    expect(accounts[1]).toMatchObject({
      id: '999000111',
      status: 'DISABLED',
    });
    expect(normalizeMetaAccountId('act_12345')).toBe('12345');
  });

  it('fetches full Account → Campaign → Ad Set → Ad → Creative insights via Meta Graph API with reach and actions', async () => {
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url));
      if (u.pathname.endsWith('/adcreatives')) {
        return jsonResp({
          data: [
            {
              id: 'cr_1',
              name: 'Creative Kaiwa',
              title: 'Hoc Kaiwa',
              body: 'Dang ky ngay',
              object_type: 'VIDEO',
              call_to_action_type: 'SEND_MESSAGE',
              thumbnail_url: 'https://cdn.example/t.jpg',
            },
          ],
        });
      }
      const level = u.searchParams.get('level');
      if (level === 'account') {
        return jsonResp({
          data: [
            {
              account_id: '1606503820588574',
              account_currency: 'VND',
              date_start: '2026-12-14',
              date_stop: '2026-12-14',
              spend: '1500000',
              impressions: '25000',
              reach: '18500',
              frequency: '1.35',
              clicks: '620',
              inline_link_clicks: '410',
              outbound_clicks: [{ action_type: 'outbound_click', value: '390' }],
              actions: [
                { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '38' },
                { action_type: 'lead', value: '12' },
                { action_type: 'video_view', value: '4200' },
              ],
              video_thruplay_watched_actions: [{ action_type: 'video_view', value: '950' }],
            },
          ],
        });
      }
      if (level === 'campaign') {
        return jsonResp({
          data: [
            {
              campaign_id: 'cmp_1',
              campaign_name: 'FB_mess_xuandt_P122_KAIWA',
              objective: 'OUTCOME_ENGAGEMENT',
              date_start: '2026-12-14',
              spend: '1500000',
              impressions: '25000',
              reach: '18500',
              clicks: '620',
              inline_link_clicks: '410',
              actions: [{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '38' }],
            },
          ],
        });
      }
      if (level === 'adset') {
        return jsonResp({
          data: [
            {
              campaign_id: 'cmp_1',
              campaign_name: 'FB_mess_xuandt_P122_KAIWA',
              adset_id: 'as_1',
              adset_name: 'AdSet Kaiwa JP',
              date_start: '2026-12-14',
              spend: '1500000',
              impressions: '25000',
              reach: '18500',
              clicks: '620',
            },
          ],
        });
      }
      return jsonResp({
        data: [
          {
            campaign_id: 'cmp_1',
            campaign_name: 'FB_mess_xuandt_P122_KAIWA',
            adset_id: 'as_1',
            adset_name: 'AdSet Kaiwa JP',
            ad_id: 'ad_1',
            ad_name: 'FB_mess_xuandt_P122_KAIWA_V1',
            date_start: '2026-12-14',
            spend: '1500000',
            impressions: '25000',
            reach: '18500',
            clicks: '620',
          },
        ],
      });
    });

    const result = await fetchMetaGraphAccountComplete(
      { id: '1606503820588574', name: 'EDA92', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', mcpEnabled: false, queryable: true },
      { preset: '7d', from: '2026-12-10', to: '2026-12-15', queryLifetime: false },
      'tok-live',
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(result.via).toBe('meta_graph_api');
    expect(result.accountSummary.spend).toBe(1500000);
    expect(result.dailyRowsForDb).toHaveLength(1);
    expect(result.campaignDailyForDb).toHaveLength(1);
    expect(result.v5FactDaily.length).toBe(4); // account + campaign + adset + ad
    const acctFact = result.v5FactDaily.find(r => r.entity_level === 'account')!;
    expect(acctFact.reach).toBe(18500);
    expect(acctFact.link_clicks).toBe(410);
    expect(acctFact.outbound_clicks).toBe(390);
    expect(acctFact.leads).toBe(12);
    expect(acctFact.thruplay).toBe(950);
    expect((acctFact.extra_metrics as Record<string, number>).messaging_conversations).toBe(38);
    expect(result.v5Entities.some(e => e.entity_level === 'creative' && e.entity_id === 'cr_1')).toBe(true);
    expect(extractMetaGraphAction(undefined, ['lead'])).toBeNull();
    expect(buildMetaGraphV5FactRow({ id: '1', name: 'A' }, 'VND', 'ad', 'ad_1', '2026-12-14', { spend: '10', reach: '20' }).reach).toBe(20);
  });
});

describe('TikTok MCP RFC 9728 / RFC 8414 dynamic OAuth metadata discovery', () => {
  it('resolves endpoints from .well-known metadata and rejects untrusted origins', async () => {
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes('oauth-protected-resource')) {
        return jsonResp({
          authorization_servers: ['https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth'],
        });
      }
      return jsonResp({
        authorization_endpoint: 'https://business-api.tiktok.com/portal/mcp-tt4b-authorize/',
        token_endpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/token/',
        // Untrusted origin must be rejected in favor of pinned fallback!
        registration_endpoint: 'https://evil.example.com/oauth/register',
      });
    });

    const resolved = await discoverTikTokMcpOAuthEndpoints({
      protectedResourceMetadataUrl: 'https://business-api.tiktok.com/.well-known/oauth-protected-resource/open_mcp/tt-ads-mcp-layer/',
      authorizationMetadataUrl: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/.well-known/openid-configuration/',
      fallbackAuthorizationEndpoint: 'https://business-api.tiktok.com/portal/mcp-tt4b-authorize/',
      fallbackTokenEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/token/',
      fallbackRegistrationEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/register/',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(resolved.discoveredViaWellKnown).toBe(true);
    expect(resolved.authorizationEndpoint).toBe('https://business-api.tiktok.com/portal/mcp-tt4b-authorize');
    expect(resolved.tokenEndpoint).toBe('https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/token');
    expect(resolved.registrationEndpoint).toBe('https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/register');
  });

  it('falls back cleanly to static endpoints when .well-known is unreachable', async () => {
    const failingFetch = vi.fn(async () => {
      throw new Error('network timeout');
    });

    const resolved = await discoverTikTokMcpOAuthEndpoints({
      protectedResourceMetadataUrl: 'https://business-api.tiktok.com/.well-known/oauth-protected-resource/open_mcp/tt-ads-mcp-layer/',
      authorizationMetadataUrl: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/.well-known/openid-configuration/',
      fallbackAuthorizationEndpoint: 'https://business-api.tiktok.com/portal/mcp-tt4b-authorize/',
      fallbackTokenEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/token/',
      fallbackRegistrationEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/register/',
      fetchImpl: failingFetch as unknown as typeof fetch,
    });

    expect(resolved.discoveredViaWellKnown).toBe(false);
    expect(resolved.authorizationEndpoint).toBe('https://business-api.tiktok.com/portal/mcp-tt4b-authorize');
    expect(resolved.tokenEndpoint).toBe('https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/token');
    expect(resolved.registrationEndpoint).toBe('https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer/oauth/register');
  });
});
