// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommerceProviderCatalog } from '@/app/dashboard/connections/commerce-provider-catalog';
import {
  COMMERCE_PROVIDERS,
  connectionStatusFor,
  summarizeProviderHealth,
} from '@/app/dashboard/connections/commerce-health';
import type { MarcomConnectionEntry, MarcomConnectionHealth } from '@/lib/marcom-analytics';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

afterEach(() => {
  cleanup();
  refresh.mockReset();
  vi.unstubAllGlobals();
});

const NOW = Date.parse('2026-12-06T12:00:00Z');
const ORG_ID = '11111111-1111-4111-8111-111111111111';
const KIOTVIET_CONN_ID = '00000000-0000-0000-0000-000000001006';

function makeConnection(overrides: Partial<MarcomConnectionEntry> = {}): MarcomConnectionEntry {
  return {
    provider: 'kiotviet',
    status: 'active',
    expired: false,
    revoked: false,
    expires_at: null,
    scopes: [],
    assets: [],
    ...overrides,
  };
}

describe('commerce connection health rules', () => {
  it('exposes exact runtime camelCase credential keys for all three commerce providers', () => {
    const byKey = new Map(COMMERCE_PROVIDERS.map(item => [item.key, item.fields]));
    expect(byKey.get('shopee')).toBe('partnerId, partnerKey, accessToken');
    expect(byKey.get('tiktok_shop')).toBe('appKey, appSecret, accessToken, shopCipher');
    expect(byKey.get('kiotviet')).toBe('clientId, clientSecret, retailerName');
  });

  it('does not mark future live_read_verified_at timestamps as verified live', () => {
    const status = connectionStatusFor(makeConnection({
      assets: [{
        asset_id: '77',
        source_type: 'live',
        currency: 'VND',
        source_timezone: 'Asia/Ho_Chi_Minh',
        live_read_verified_at: '2026-12-07T00:00:00Z',
        sync: [],
      }],
    }), NOW);
    expect(status).toEqual({
      label: 'Active · Live verification pending',
      tone: 'warn',
      state: 'active_pending_verification',
    });
  });

  it('distinguishes mixed live and fixture provenance instead of promoting the connection to Verified live', () => {
    const status = connectionStatusFor(makeConnection({
      assets: [
        {
          asset_id: '77',
          source_type: 'live',
          currency: 'VND',
          source_timezone: 'Asia/Ho_Chi_Minh',
          live_read_verified_at: '2026-12-05T10:00:00Z',
          sync: [],
        },
        {
          asset_id: '78',
          source_type: 'provider_fixture',
          currency: 'VND',
          source_timezone: 'Asia/Ho_Chi_Minh',
          live_read_verified_at: null,
          sync: [],
        },
      ],
    }), NOW);
    expect(status).toEqual({
      label: 'Active · Mixed provenance',
      tone: 'warn',
      state: 'active_mixed',
    });
  });

  it('handles revoked and expired status even when boolean flags or timestamps are null/false', () => {
    expect(connectionStatusFor(makeConnection({
      status: 'revoked',
      revoked: false,
      expired: false,
      expires_at: null,
    }), NOW)).toMatchObject({ label: 'Revoked', state: 'revoked' });

    expect(connectionStatusFor(makeConnection({
      status: 'expired',
      revoked: false,
      expired: false,
      expires_at: null,
    }), NOW)).toMatchObject({ label: 'Expired · Reconnect required', state: 'expired' });

    expect(connectionStatusFor(makeConnection({
      status: 'active',
      revoked: false,
      expired: false,
      expires_at: '2026-12-06T11:59:59Z',
    }), NOW)).toMatchObject({ label: 'Expired · Reconnect required', state: 'expired' });
  });

  it('aggregates multiple connections for the same provider without hiding secondary failures', () => {
    const kiotviet = COMMERCE_PROVIDERS.find(item => item.key === 'kiotviet')!;
    const health: MarcomConnectionHealth = {
      tenant: 'tenant-a',
      role: 'operator',
      connections: [
        makeConnection({
          id: KIOTVIET_CONN_ID,
          assets: [{
            asset_id: '77',
            source_type: 'provider_fixture',
            currency: 'VND',
            source_timezone: 'Asia/Ho_Chi_Minh',
            live_read_verified_at: null,
            sync: [],
          }],
        }),
        makeConnection({
          id: '00000000-0000-0000-0000-000000001007',
          status: 'active',
          assets: [{
            asset_id: '78',
            source_type: 'live',
            currency: 'VND',
            source_timezone: 'Asia/Ho_Chi_Minh',
            live_read_verified_at: '2026-12-05T10:00:00Z',
            sync: [{ resource: 'provider.orders', status: 'failed', error_category: 'rate_limit', last_success_at: null }],
          }],
        }),
      ],
    };
    const summary = summarizeProviderHealth(kiotviet, health, NOW);
    expect(summary.connections).toHaveLength(2);
    expect(summary.status).toEqual({
      label: 'Needs attention · 1/2 active',
      tone: 'critical',
      state: 'sync_error',
    });
    expect(summary.connections[0]?.status.label).toBe('Active · Provider fixture');
    expect(summary.connections[1]?.status.label).toBe('Sync error · rate_limit');
  });
});

describe('CommerceProviderCatalog UI', () => {
  it('renders multiple connections per provider and corrected camelCase credential keys', () => {
    const health: MarcomConnectionHealth = {
      tenant: 'tenant-a',
      role: 'operator',
      connections: [
        makeConnection({
          provider: 'shopee',
          assets: [{
            asset_id: '10',
            source_type: 'provider_fixture',
            currency: 'VND',
            source_timezone: 'Asia/Ho_Chi_Minh',
            live_read_verified_at: null,
            sync: [],
          }],
        }),
        makeConnection({
          provider: 'shopee',
          status: 'revoked',
          revoked: false,
          assets: [{
            asset_id: '11',
            source_type: 'live',
            currency: 'VND',
            source_timezone: 'Asia/Ho_Chi_Minh',
            live_read_verified_at: null,
            sync: [],
          }],
        }),
      ],
    };
    render(<CommerceProviderCatalog organizationId={ORG_ID} canManage health={health} nowMs={NOW} />);

    const shopeeCard = within(screen.getByRole('article', { name: 'Shopee commerce connection' }));
    expect(shopeeCard.getByText('partnerId, partnerKey, accessToken')).toBeTruthy();
    expect(shopeeCard.getByText('1/2 active · 1 need attention')).toBeTruthy();
    expect(shopeeCard.getByText('Provisioned connections (2)')).toBeTruthy();
    expect(shopeeCard.getByRole('listitem', { name: 'Shopee connection 1' })).toBeTruthy();
    expect(shopeeCard.getByRole('listitem', { name: 'Shopee connection 2' })).toBeTruthy();

    const tiktokCard = within(screen.getByRole('article', { name: 'TikTok Shop commerce connection' }));
    expect(tiktokCard.getByText('appKey, appSecret, accessToken, shopCipher')).toBeTruthy();
    expect(tiktokCard.getByText('Configuration required')).toBeTruthy();

    const kiotvietCard = within(screen.getByRole('article', { name: 'KiotViet commerce connection' }));
    expect(kiotvietCard.getByText('clientId, clientSecret, retailerName')).toBeTruthy();
  });

  it('renders an honest unavailable notice instead of fake buttons when direct execution bridge is not wired', () => {
    const health: MarcomConnectionHealth = {
      tenant: 'tenant-a',
      role: 'operator',
      connections: [
        makeConnection({
          // No connection id from /reporting/connections, and directActionsEnabled false.
          assets: [{
            asset_id: '77',
            source_type: 'provider_fixture',
            currency: 'VND',
            source_timezone: 'Asia/Ho_Chi_Minh',
            live_read_verified_at: null,
            sync: [],
          }],
        }),
      ],
    };
    render(
      <CommerceProviderCatalog
        organizationId={ORG_ID}
        canManage
        health={health}
        analyticsOrigin="http://127.0.0.1:4173"
        directActionsEnabled={false}
        nowMs={NOW}
      />,
    );

    const kiotvietCard = within(screen.getByRole('article', { name: 'KiotViet commerce connection' }));
    expect(kiotvietCard.getByLabelText('Authorized KiotViet branch')).toBeTruthy();
    expect(kiotvietCard.queryByRole('button', { name: 'Test Connection' })).toBeNull();
    expect(kiotvietCard.queryByRole('button', { name: 'Discover branch' })).toBeNull();
    expect(kiotvietCard.queryByRole('button', { name: 'Disconnect / revoke' })).toBeNull();
    expect(kiotvietCard.getByRole('status').textContent).toContain('MARCOM_DIRECT_READ_TOKEN');
    expect(kiotvietCard.getByRole('link', { name: 'MarCom Integration Center' }).getAttribute('href')).toBe('http://127.0.0.1:4173/?view=integrations');
  });

  it('executes KiotViet fixture branch selection, Test Connection, products, invoices and disconnect through the server route', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        provenance: 'Provider fixture',
        health: 'Reachable',
        rows: [{ id: '78', name: 'Secondary KiotViet Branch', status: 'ACTIVE' }],
      }))
      .mockResolvedValueOnce(Response.json({
        provenance: 'Provider fixture',
        rows: [{ id: '8', code: 'FIXTURE-SKU', name: 'Fixture KiotViet Item' }],
        more: false,
      }))
      .mockResolvedValueOnce(Response.json({
        provenance: 'Provider fixture',
        rows: [{ id: '731', status: 'Completed', reportedOrderValue: '268000', paidRevenue: null, netSales: null, settledRevenue: null }],
      }))
      .mockResolvedValueOnce(Response.json({ reload: true }));
    vi.stubGlobal('fetch', fetchMock);

    const health: MarcomConnectionHealth = {
      tenant: 'tenant-a',
      role: 'admin',
      connections: [
        makeConnection({
          id: KIOTVIET_CONN_ID,
          assets: [
            { asset_id: '77', source_type: 'provider_fixture', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh', live_read_verified_at: null, sync: [] },
            { asset_id: '78', source_type: 'provider_fixture', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh', live_read_verified_at: null, sync: [] },
          ],
        }),
      ],
    };

    render(
      <CommerceProviderCatalog
        organizationId={ORG_ID}
        canManage
        canOperate
        health={health}
        directActionsEnabled
        nowMs={NOW}
      />,
    );

    const kiotvietCard = within(screen.getByRole('article', { name: 'KiotViet commerce connection' }));
    fireEvent.change(kiotvietCard.getByLabelText('Authorized KiotViet branch'), { target: { value: '78' } });

    fireEvent.click(kiotvietCard.getByRole('button', { name: 'Test Connection' }));
    expect(await kiotvietCard.findByText('Secondary KiotViet Branch')).toBeTruthy();

    fireEvent.click(kiotvietCard.getByRole('button', { name: 'Read products' }));
    expect(await kiotvietCard.findByText('FIXTURE-SKU')).toBeTruthy();

    fireEvent.change(kiotvietCard.getByLabelText('KiotViet invoice ID'), { target: { value: '731' } });
    fireEvent.click(kiotvietCard.getByRole('button', { name: 'Lookup invoice' }));
    expect(await kiotvietCard.findByText('268000')).toBeTruthy();

    fireEvent.click(kiotvietCard.getByRole('button', { name: 'Disconnect / revoke' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());

    const calls = fetchMock.mock.calls.map(([url, init]) => ({
      url,
      body: JSON.parse(String((init as RequestInit).body)),
    }));
    expect(calls).toEqual([
      { url: '/api/marcom/connections/action', body: { organizationId: ORG_ID, provider: 'kiotviet', connectionId: KIOTVIET_CONN_ID, assetId: '78', operation: 'test' } },
      { url: '/api/marcom/connections/action', body: { organizationId: ORG_ID, provider: 'kiotviet', connectionId: KIOTVIET_CONN_ID, assetId: '78', operation: 'products' } },
      { url: '/api/marcom/connections/action', body: { organizationId: ORG_ID, provider: 'kiotviet', connectionId: KIOTVIET_CONN_ID, assetId: '78', operation: 'order', recordId: '731' } },
      { url: '/api/marcom/connections/action', body: { organizationId: ORG_ID, provider: 'kiotviet', connectionId: KIOTVIET_CONN_ID, assetId: '78', operation: 'disconnect' } },
    ]);
  });

  it('hides disconnect/revoke for non-admin operators while preserving read-only actions', () => {
    const health: MarcomConnectionHealth = {
      tenant: 'tenant-a',
      role: 'operator',
      connections: [
        makeConnection({
          id: KIOTVIET_CONN_ID,
          assets: [
            { asset_id: '77', source_type: 'provider_fixture', currency: 'VND', source_timezone: 'Asia/Ho_Chi_Minh', live_read_verified_at: null, sync: [] },
          ],
        }),
      ],
    };

    render(
      <CommerceProviderCatalog
        organizationId={ORG_ID}
        canManage={false}
        canOperate
        health={health}
        directActionsEnabled
        nowMs={NOW}
      />,
    );

    const kiotvietCard = within(screen.getByRole('article', { name: 'KiotViet commerce connection' }));
    expect(kiotvietCard.getByRole('button', { name: 'Test Connection' })).toBeTruthy();
    expect(kiotvietCard.queryByRole('button', { name: 'Disconnect / revoke' })).toBeNull();
    expect(kiotvietCard.getByText('Disconnect / revoke requires owner or admin access.')).toBeTruthy();
  });
});
