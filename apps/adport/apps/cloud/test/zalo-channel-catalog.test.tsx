// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZaloChannelCatalog } from '@/app/dashboard/connections/zalo-channel-catalog';
import { listZaloCatalogForOrganization } from '@/lib/cloud/zalo-catalog';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ZaloChannelCatalog UI', () => {
  it('renders all four Zalo channel cards with truthful default readiness and zero personal credential inputs', () => {
    const catalog = listZaloCatalogForOrganization(ORG_ID, {});
    render(
      <ZaloChannelCatalog
        organizationId={ORG_ID}
        canManage
        canOperate
        catalog={catalog}
      />,
    );

    const section = screen.getByRole('region', { name: 'Zalo messaging channels' });
    expect(within(section).queryAllByRole('textbox')).toHaveLength(0);

    const oaCard = within(screen.getByRole('article', { name: 'Zalo Official Account (OA) Zalo channel' }));
    expect(oaCard.getByText('Configuration required')).toBeTruthy();
    expect(oaCard.getByText('Official Zalo API')).toBeTruthy();
    expect(oaCard.getByText('appId, appSecret, oaId, accessToken, refreshToken')).toBeTruthy();

    const botCard = within(screen.getByRole('article', { name: 'Zalo Bot Zalo channel' }));
    expect(botCard.getByText('Configuration required')).toBeTruthy();
    expect(botCard.getByText('botToken, webhookSecret')).toBeTruthy();

    const crmCard = within(screen.getByRole('article', { name: 'ZaloCRM Service (Isolated) Zalo channel' }));
    expect(crmCard.getByText('Blocked · Compliance gate')).toBeTruthy();
    expect(crmCard.getByText('Isolated external service · Compliance-gated')).toBeTruthy();
    expect(crmCard.queryByRole('button', { name: 'Test fixture connection' })).toBeNull();

    const personalCard = within(screen.getByRole('article', { name: 'Zalo Personal (Unofficial / Cookie / QR / IMEI) Zalo channel' }));
    expect(personalCard.getByText('Unsupported · Policy locked')).toBeTruthy();
    expect(personalCard.getByText('Hard-locked · Unsupported policy')).toBeTruthy();
    expect(personalCard.getByRole('alert').textContent).toContain('unsupported_policy');
    expect(personalCard.queryByRole('button')).toBeNull();
  });

  it('allows owner/admin to probe a ready loopback fixture via /api/marcom/zalo and hides the action for non-admin members', async () => {
    const catalog = listZaloCatalogForOrganization(ORG_ID, {
      MARCOM_TEST_ZALO_OA_SECRET: 'local-fixture-secret',
      MARCOM_ZALO_PROFILES: JSON.stringify([
        {
          id: 'oa-loopback-1',
          organizationId: ORG_ID,
          method: 'zalo_oa',
          label: 'Internal OA Loopback',
          provenance: 'fixture',
          endpointUrl: 'http://127.0.0.1:4555/oa/health',
          credentialEnvVars: ['MARCOM_TEST_ZALO_OA_SECRET'],
        },
      ]),
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      Response.json({
        organizationId: ORG_ID,
        method: 'zalo_oa',
        profileId: 'oa-loopback-1',
        label: 'Internal OA Loopback',
        readiness: 'ready_fixture',
        provenance: 'fixture',
        reachable: true,
        httpStatus: 200,
        serviceName: 'zalo-oa-loopback',
        accountLabel: 'MarCom Internal OA',
        checkedAt: '2026-12-06T12:00:00.000Z',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(
      <ZaloChannelCatalog
        organizationId={ORG_ID}
        canManage={false}
        canOperate
        catalog={catalog}
      />,
    );

    const memberOaCard = within(screen.getByRole('article', { name: 'Zalo Official Account (OA) Zalo channel' }));
    expect(memberOaCard.getByText('Ready · Loopback fixture')).toBeTruthy();
    expect(memberOaCard.queryByRole('button', { name: 'Test fixture connection' })).toBeNull();
    expect(memberOaCard.getByText(/Owner or admin access is required/i)).toBeTruthy();

    rerender(
      <ZaloChannelCatalog
        organizationId={ORG_ID}
        canManage
        canOperate
        catalog={catalog}
      />,
    );

    const adminOaCard = within(screen.getByRole('article', { name: 'Zalo Official Account (OA) Zalo channel' }));
    fireEvent.click(adminOaCard.getByRole('button', { name: 'Test fixture connection' }));

    expect(await adminOaCard.findByText(/Loopback fixture reachable/i)).toBeTruthy();
    expect(adminOaCard.getByText(/MarCom Internal OA/i)).toBeTruthy();

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/marcom/zalo');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      organizationId: ORG_ID,
      method: 'zalo_oa',
      operation: 'test_connection',
      profileId: 'oa-loopback-1',
    });
  });
});
