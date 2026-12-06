import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import {
  ZALO_CHANNEL_METHODS,
  ZALO_METHOD_SPECS,
  ZaloCatalogError,
  assertNoForbiddenZaloAuthFields,
  findForbiddenZaloAuthField,
  listZaloCatalogForOrganization,
  parseZaloServerProfiles,
  testZaloFixtureConnection,
} from '@/lib/cloud/zalo-catalog';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '99999999-9999-4999-8999-999999999999';
const OA_SECRET_VALUE = 'zalo-oa-fixture-secret-never-return';
const BOT_SECRET_VALUE = 'zalo-bot-fixture-secret-never-return';

async function startLoopbackZaloFixture(options: {
  expectedToken: string;
  body: Record<string, unknown>;
  status?: number;
}): Promise<{ url: string; close: () => Promise<void> }> {
  const server: Server = createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${options.expectedToken}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    res.writeHead(options.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(options.body));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind loopback Zalo fixture server.');
  }
  return {
    url: `http://127.0.0.1:${address.port}/health`,
    close: () => new Promise<void>((resolve, reject) => server.close(err => (err ? reject(err) : resolve()))),
  };
}

let activeClose: (() => Promise<void>) | null = null;

afterEach(async () => {
  if (activeClose) {
    await activeClose();
    activeClose = null;
  }
});

describe('zalo-catalog unit boundaries', () => {
  it('exposes the four truthful Zalo methods with exact default readiness and policy locks', () => {
    expect(ZALO_CHANNEL_METHODS).toEqual([
      'zalo_oa',
      'zalo_bot',
      'zalocrm_service',
      'zalo_personal_unofficial',
    ]);
    expect(ZALO_METHOD_SPECS.zalo_oa.official).toBe(true);
    expect(ZALO_METHOD_SPECS.zalo_bot.official).toBe(true);
    expect(ZALO_METHOD_SPECS.zalocrm_service.category).toBe('isolated_external_service');
    expect(ZALO_METHOD_SPECS.zalocrm_service.defaultReadiness).toBe('blocked_compliance');
    expect(ZALO_METHOD_SPECS.zalo_personal_unofficial.category).toBe('unsupported_policy');
    expect(ZALO_METHOD_SPECS.zalo_personal_unofficial.defaultReadiness).toBe('unsupported_policy');
    expect(ZALO_METHOD_SPECS.zalo_personal_unofficial.selectable).toBe(false);
    expect(ZALO_METHOD_SPECS.zalo_personal_unofficial.allowedOperations).toEqual([]);

    const snapshot = listZaloCatalogForOrganization(ORG_A, {});
    expect(snapshot.policy.personalAccountAuthAllowed).toBe(false);
    expect(snapshot.policy.defaultMode).toBe('read_only');

    const byId = new Map(snapshot.methods.map(item => [item.method.id, item]));
    expect(byId.get('zalo_oa')?.readiness).toBe('configuration_required');
    expect(byId.get('zalo_bot')?.readiness).toBe('configuration_required');
    expect(byId.get('zalocrm_service')?.readiness).toBe('blocked_compliance');
    expect(byId.get('zalo_personal_unofficial')?.readiness).toBe('unsupported_policy');
    expect(byId.get('zalo_personal_unofficial')?.canTestConnection).toBe(false);
  });

  it('rejects cookie, QR, IMEI, and personal session fields recursively and in server profile configs', () => {
    for (const payload of [
      { cookie: 'abc' },
      { nested: { qrCode: 'data:image/png;base64,xxx' } },
      { items: [{ imei: '1234567890' }] },
      { sessionToken: 'secret' },
      { zpw_sek: 'token' },
      { browser_profile: 'chrome' },
    ]) {
      expect(findForbiddenZaloAuthField(payload)).not.toBeNull();
      expect(() => assertNoForbiddenZaloAuthFields(payload)).toThrow(ZaloCatalogError);
    }

    expect(() =>
      parseZaloServerProfiles(
        JSON.stringify([
          {
            id: 'bad-personal',
            organizationId: ORG_A,
            method: 'zalo_personal_unofficial',
            label: 'Disallowed personal',
            provenance: 'fixture',
            endpointUrl: 'http://127.0.0.1:4999/health',
            credentialEnvVars: ['ZALO_OA_SECRET'],
          },
        ]),
      ),
    ).toThrow(/unsupported_policy/i);

    expect(() =>
      parseZaloServerProfiles(
        JSON.stringify([
          {
            id: 'bad-env-name',
            organizationId: ORG_A,
            method: 'zalo_oa',
            label: 'Bad env ref',
            provenance: 'fixture',
            endpointUrl: 'http://127.0.0.1:4999/health',
            credentialEnvVars: ['ZALO_PERSONAL_COOKIE'],
          },
        ]),
      ),
    ).toThrow(/cookie, QR, IMEI/i);
  });

  it('enforces tenant isolation, loopback-only fixtures, and ZaloCRM compliance gating', () => {
    expect(() =>
      parseZaloServerProfiles(
        JSON.stringify([
          {
            id: 'non-loopback-fixture',
            organizationId: ORG_A,
            method: 'zalo_oa',
            label: 'Remote fixture rejected',
            provenance: 'fixture',
            endpointUrl: 'https://oa.example.com/health',
            credentialEnvVars: ['ZALO_OA_SECRET'],
          },
        ]),
      ),
    ).toThrow(/loopback/i);

    const envLookup: Record<string, string | undefined> = {
      ZALO_OA_SECRET: OA_SECRET_VALUE,
      ZALOCRM_TOKEN: 'zalocrm-fixture-token',
      MARCOM_ZALO_PROFILES: JSON.stringify([
        {
          id: 'oa-fixture-a',
          organizationId: ORG_A,
          method: 'zalo_oa',
          label: 'Org A OA Fixture',
          provenance: 'fixture',
          endpointUrl: 'http://127.0.0.1:4555/oa/health',
          credentialEnvVars: ['ZALO_OA_SECRET'],
        },
        {
          id: 'crm-unapproved',
          organizationId: ORG_A,
          method: 'zalocrm_service',
          label: 'Unapproved ZaloCRM',
          provenance: 'fixture',
          endpointUrl: 'http://127.0.0.1:4556/crm/health',
          credentialEnvVars: ['ZALOCRM_TOKEN'],
          complianceApproved: false,
          officialTransportConfirmed: false,
        },
      ]),
    };

    const orgASnapshot = listZaloCatalogForOrganization(ORG_A, envLookup);
    const orgAoa = orgASnapshot.methods.find(item => item.method.id === 'zalo_oa')!;
    const orgAcrm = orgASnapshot.methods.find(item => item.method.id === 'zalocrm_service')!;
    expect(orgAoa.readiness).toBe('ready_fixture');
    expect(orgAoa.canTestConnection).toBe(true);
    expect(orgAcrm.readiness).toBe('blocked_compliance');
    expect(orgAcrm.canTestConnection).toBe(false);

    const orgBSnapshot = listZaloCatalogForOrganization(ORG_B, envLookup);
    const orgBoa = orgBSnapshot.methods.find(item => item.method.id === 'zalo_oa')!;
    expect(orgBoa.readiness).toBe('configuration_required');
    expect(orgBoa.profiles).toHaveLength(0);
    expect(JSON.stringify(orgASnapshot)).not.toContain(OA_SECRET_VALUE);
  });

  it('probes an official loopback fixture without exposing credentials and blocks live/unofficial probes', async () => {
    const fixture = await startLoopbackZaloFixture({
      expectedToken: BOT_SECRET_VALUE,
      body: { ok: true, service: 'zalo-bot-fixture', bot_name: 'MarCom Official Bot Fixture' },
    });
    activeClose = fixture.close;

    const envLookup: Record<string, string | undefined> = {
      ZALO_BOT_SECRET: BOT_SECRET_VALUE,
      ZALO_LIVE_OA_SECRET: OA_SECRET_VALUE,
      MARCOM_ZALO_PROFILES: JSON.stringify([
        {
          id: 'bot-loopback',
          organizationId: ORG_A,
          method: 'zalo_bot',
          label: 'Official Bot Loopback',
          provenance: 'fixture',
          endpointUrl: fixture.url,
          credentialEnvVars: ['ZALO_BOT_SECRET'],
        },
        {
          id: 'oa-live-unverified',
          organizationId: ORG_A,
          method: 'zalo_oa',
          label: 'Live OA Unverified',
          provenance: 'live_unverified',
          endpointUrl: 'https://openapi.zalo.me/v2.0/oa/getoa',
          credentialEnvVars: ['ZALO_LIVE_OA_SECRET'],
        },
      ]),
    };

    const probe = await testZaloFixtureConnection({
      organizationId: ORG_A,
      method: 'zalo_bot',
      profileId: 'bot-loopback',
      envLookup,
    });
    expect(probe).toMatchObject({
      organizationId: ORG_A,
      method: 'zalo_bot',
      profileId: 'bot-loopback',
      readiness: 'ready_fixture',
      provenance: 'fixture',
      reachable: true,
      httpStatus: 200,
      serviceName: 'zalo-bot-fixture',
      accountLabel: 'MarCom Official Bot Fixture',
    });
    expect(JSON.stringify(probe)).not.toContain(BOT_SECRET_VALUE);

    await expect(
      testZaloFixtureConnection({
        organizationId: ORG_A,
        method: 'zalo_oa',
        profileId: 'oa-live-unverified',
        envLookup,
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED_COMPLIANCE', status: 403 });

    await expect(
      testZaloFixtureConnection({
        organizationId: ORG_A,
        method: 'zalo_personal_unofficial',
        envLookup,
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_POLICY', status: 403 });
  });
});
