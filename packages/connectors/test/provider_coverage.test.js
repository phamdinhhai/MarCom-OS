const assert = require('node:assert/strict');
const test = require('node:test');
const { createGoogleReader } = require('../ads/google');
const { createTikTokReader } = require('../ads/tiktok');

const { TZ, DAY, GOOGLE, TIKTOK, googleFixture, tikTokFixture } = require('./fixtures/ads-coverage');

test('Google Ads raw GAQL scopes requests, follows SDK pages and preserves null and zero', async () => {
  const scope = { tenantId: 'tenant-a', connectionId: 'google-a', accounts: [{ id: GOOGLE, currency: 'VND', timezone: TZ }] };
  const calls = [];
  const reader = await createGoogleReader(scope, { clientId: 'fixture', clientSecret: 'fixture', refreshToken: 'fixture', developerToken: 'fixture' }, googleFixture(calls));
  assert.equal((await reader.listAccounts()).length, 1);
  assert.deepEqual((await reader.listCampaigns(GOOGLE)).map((row) => row.id), ['42', '43']);
  assert.deepEqual((await reader.readDaily(GOOGLE, DAY))[0], {
    tenantId: 'tenant-a', connectionId: 'google-a', provider: 'google', sourceName: 'google',
    accountId: GOOGLE, sourceDate: DAY, sourceTimezone: TZ, currency: 'VND', spend: '202500.125001',
    impressions: '1000', clicks: '0', platformConversions: null, platformValue: null,
  });
  const before = calls.length;
  await assert.rejects(reader.readDaily('9876543210', DAY), /outside authorized scope/);
  await assert.rejects(reader.readDaily(GOOGLE, '2026-02-30'), /Invalid calendar day/);
  assert.equal(calls.length, before);
});

test('TikTok Ads verifies scoped advertiser metadata, pages campaigns and keeps unknown metrics', async () => {
  const scope = { tenantId: 'tenant-a', connectionId: 'tiktok-a', accounts: [{ id: TIKTOK, currency: 'VND', timezone: TZ }] };
  const calls = [];
  const reader = await createTikTokReader(scope, { appId: 'fixture', secret: 'fixture', accessToken: 'fixture' }, tikTokFixture(calls));
  assert.deepEqual((await reader.listAccounts()).map((row) => row.id), [TIKTOK]);
  assert.deepEqual((await reader.listCampaigns(TIKTOK)).map((row) => row.id), ['9', '10']);
  assert.deepEqual((await reader.readDaily(TIKTOK, DAY))[0], {
    tenantId: 'tenant-a', connectionId: 'tiktok-a', provider: 'tiktok', sourceName: 'tiktok',
    accountId: TIKTOK, sourceDate: DAY, sourceTimezone: TZ, currency: 'VND', spend: '125000',
    impressions: null, clicks: '8', platformConversions: '2', platformValue: null,
  });
  const before = calls.length;
  await assert.rejects(reader.listCampaigns('999'), /outside authorized scope/);
  assert.equal(calls.length, before);
});
