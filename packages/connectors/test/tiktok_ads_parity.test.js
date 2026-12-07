'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createTikTokReader } = require('../ads/tiktok');

const TZ = 'Asia/Ho_Chi_Minh';
const DAY = '2026-12-01';
const ADVERTISER_ID = '7000000000000000001';
const SCOPE = {
  tenantId: 'tenant-tiktok',
  connectionId: 'conn-tiktok-1',
  accounts: [{ id: ADVERTISER_ID, currency: 'VND', timezone: TZ }],
};
const CREDS = {
  appId: 'fixture-app',
  secret: 'fixture-secret-do-not-leak',
  accessToken: 'fixture-token-do-not-leak',
};

function makeFixtureFetch(calls, overrides = {}) {
  return async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    calls.push({ origin: url.origin, pathname: url.pathname, params: Object.fromEntries(url.searchParams.entries()) });
    const respond = (data) => Response.json({ code: 0, data });

    if (overrides[url.pathname]) {
      return overrides[url.pathname](url, init);
    }
    if (url.pathname.endsWith('/oauth2/advertiser/get/')) {
      return respond({ list: [{ advertiser_id: ADVERTISER_ID }, { advertiser_id: '9999999999999999999' }] });
    }
    if (url.pathname.endsWith('/advertiser/info/')) {
      return respond({
        list: [{ advertiser_id: ADVERTISER_ID, name: 'Fixture TikTok Advertiser', currency: 'VND', timezone: TZ, status: 'STATUS_ENABLE' }],
      });
    }
    if (url.pathname.endsWith('/campaign/get/')) {
      const filtering = url.searchParams.get('filtering') ? JSON.parse(url.searchParams.get('filtering')) : null;
      if (filtering?.campaign_ids) {
        const wanted = filtering.campaign_ids;
        const rows = wanted.includes('1700000000000001')
          ? [{
              advertiser_id: ADVERTISER_ID,
              campaign_id: '1700000000000001',
              campaign_name: 'Prospecting VN',
              operation_status: 'ENABLE',
              objective_type: 'WEB_CONVERSIONS',
            }]
          : [];
        return respond({ list: rows, page_info: { page: 1, total_page: rows.length ? 1 : 0, page_size: 100 } });
      }
      return respond({
        list: [{
          advertiser_id: ADVERTISER_ID,
          campaign_id: '1700000000000001',
          campaign_name: 'Prospecting VN',
          operation_status: 'ENABLE',
        }],
        page_info: { page: 1, total_page: 1, page_size: 100 },
      });
    }
    if (url.pathname.endsWith('/adgroup/get/')) {
      const page = Number(url.searchParams.get('page'));
      const filtering = url.searchParams.get('filtering') ? JSON.parse(url.searchParams.get('filtering')) : null;
      if (filtering?.campaign_ids) {
        return respond({
          list: [{
            advertiser_id: ADVERTISER_ID,
            campaign_id: '1700000000000001',
            adgroup_id: '1800000000000001',
            adgroup_name: 'Broad 18-35',
            operation_status: 'ENABLE',
          }],
          page_info: { page: 1, total_page: 1, page_size: 100 },
        });
      }
      return respond({
        list: [{
          advertiser_id: ADVERTISER_ID,
          campaign_id: '1700000000000001',
          adgroup_id: page === 1 ? '1800000000000001' : '1800000000000002',
          adgroup_name: page === 1 ? 'Broad 18-35' : 'Retargeting 7d',
          operation_status: page === 1 ? 'ENABLE' : 'DISABLE',
        }],
        page_info: { page, total_page: 2, page_size: 100 },
      });
    }
    if (url.pathname.endsWith('/ad/get/')) {
      const page = Number(url.searchParams.get('page'));
      const filtering = url.searchParams.get('filtering') ? JSON.parse(url.searchParams.get('filtering')) : null;
      if (filtering?.adgroup_ids) {
        return respond({
          list: [{
            advertiser_id: ADVERTISER_ID,
            campaign_id: '1700000000000001',
            adgroup_id: '1800000000000001',
            ad_id: '1900000000000001',
            ad_name: 'UGC Video A',
            operation_status: 'ENABLE',
          }],
          page_info: { page: 1, total_page: 1, page_size: 100 },
        });
      }
      return respond({
        list: [{
          advertiser_id: ADVERTISER_ID,
          campaign_id: '1700000000000001',
          adgroup_id: '1800000000000001',
          ad_id: page === 1 ? '1900000000000001' : '1900000000000002',
          ad_name: page === 1 ? 'UGC Video A' : 'UGC Video B',
          operation_status: 'ENABLE',
        }],
        page_info: { page, total_page: 2, page_size: 100 },
      });
    }
    if (url.pathname.endsWith('/report/integrated/get/')) {
      const level = url.searchParams.get('data_level');
      const requestedMetrics = JSON.parse(url.searchParams.get('metrics'));
      assert.ok(requestedMetrics.includes('total_complete_payment_value'));
      assert.ok(!requestedMetrics.includes('total_complete_payment_rate'));
      if (level === 'AUCTION_ADVERTISER') {
        return respond({
          list: [{
            dimensions: { advertiser_id: ADVERTISER_ID },
            metrics: { spend: '500000.50', impressions: '12000', clicks: '240', conversion: '12', total_complete_payment_value: '2400000' },
          }],
          page_info: { page: 1, total_page: 1, page_size: 100 },
        });
      }
      if (level === 'AUCTION_CAMPAIGN') {
        return respond({
          list: [{
            dimensions: { campaign_id: '1700000000000001' },
            metrics: { campaign_name: 'Prospecting VN', spend: '300000', impressions: '8000', clicks: '160', conversion: '8', total_complete_payment_value: '1500000.25' },
          }],
          page_info: { page: 1, total_page: 1, page_size: 100 },
        });
      }
      if (level === 'AUCTION_ADGROUP') {
        return respond({
          list: [{
            dimensions: { adgroup_id: '1800000000000001' },
            metrics: { adgroup_name: 'Broad 18-35', spend: '150000', clicks: '80', conversion: '4' },
          }],
          page_info: { page: 1, total_page: 1, page_size: 100 },
        });
      }
      if (level === 'AUCTION_AD') {
        return respond({
          list: [{
            dimensions: { ad_id: '1900000000000001' },
            metrics: { ad_name: 'UGC Video A', spend: '75000', impressions: '2500', clicks: '0', conversion: '0', total_complete_payment_value: '0' },
          }],
          page_info: { page: 1, total_page: 1, page_size: 100 },
        });
      }
    }
    throw new Error('Unexpected TikTok fixture route: ' + url.pathname);
  };
}

test('TikTok Ads reader supports campaign detail, paged ad groups and ads, and campaign/adgroup/ad daily reporting parity', async () => {
  const calls = [];
  const reader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch(calls));

  assert.deepEqual(Object.keys(reader), [
    'listAccounts',
    'listCampaigns',
    'readCampaign',
    'listAdGroups',
    'listAds',
    'readDaily',
    'readCampaignDaily',
    'readAdGroupDaily',
    'readAdDaily',
  ]);

  // Campaign detail read
  assert.deepEqual(await reader.readCampaign(ADVERTISER_ID, '1700000000000001'), {
    id: '1700000000000001',
    accountId: ADVERTISER_ID,
    name: 'Prospecting VN',
    status: 'ENABLE',
    objective: 'WEB_CONVERSIONS',
  });

  // Paged ad groups + filtered ad groups
  assert.deepEqual(await reader.listAdGroups(ADVERTISER_ID), [
    { id: '1800000000000001', accountId: ADVERTISER_ID, campaignId: '1700000000000001', name: 'Broad 18-35', status: 'ENABLE' },
    { id: '1800000000000002', accountId: ADVERTISER_ID, campaignId: '1700000000000001', name: 'Retargeting 7d', status: 'DISABLE' },
  ]);
  assert.deepEqual(await reader.listAdGroups(ADVERTISER_ID, { campaignIds: ['1700000000000001'] }), [
    { id: '1800000000000001', accountId: ADVERTISER_ID, campaignId: '1700000000000001', name: 'Broad 18-35', status: 'ENABLE' },
  ]);

  // Paged ads + filtered ads
  assert.deepEqual(await reader.listAds(ADVERTISER_ID), [
    { id: '1900000000000001', accountId: ADVERTISER_ID, campaignId: '1700000000000001', adGroupId: '1800000000000001', name: 'UGC Video A', status: 'ENABLE' },
    { id: '1900000000000002', accountId: ADVERTISER_ID, campaignId: '1700000000000001', adGroupId: '1800000000000001', name: 'UGC Video B', status: 'ENABLE' },
  ]);
  assert.deepEqual(await reader.listAds(ADVERTISER_ID, { adGroupIds: ['1800000000000001'] }), [
    { id: '1900000000000001', accountId: ADVERTISER_ID, campaignId: '1700000000000001', adGroupId: '1800000000000001', name: 'UGC Video A', status: 'ENABLE' },
  ]);

  // Advertiser daily report with platformValue mapped from total_complete_payment_value
  assert.deepEqual(await reader.readDaily(ADVERTISER_ID, DAY), [{
    tenantId: SCOPE.tenantId,
    connectionId: SCOPE.connectionId,
    provider: 'tiktok',
    sourceName: 'tiktok',
    accountId: ADVERTISER_ID,
    sourceDate: DAY,
    sourceTimezone: TZ,
    currency: 'VND',
    spend: '500000.50',
    impressions: '12000',
    clicks: '240',
    platformConversions: '12',
    platformValue: '2400000',
  }]);

  // Campaign daily report
  assert.deepEqual(await reader.readCampaignDaily(ADVERTISER_ID, DAY), [{
    tenantId: SCOPE.tenantId,
    connectionId: SCOPE.connectionId,
    provider: 'tiktok',
    sourceName: 'tiktok',
    accountId: ADVERTISER_ID,
    sourceDate: DAY,
    sourceTimezone: TZ,
    currency: 'VND',
    spend: '300000',
    impressions: '8000',
    clicks: '160',
    platformConversions: '8',
    platformValue: '1500000.25',
    campaignId: '1700000000000001',
    name: 'Prospecting VN',
  }]);

  // Ad group daily report preserves omitted metrics as null (unknown, not 0)
  assert.deepEqual(await reader.readAdGroupDaily(ADVERTISER_ID, DAY), [{
    tenantId: SCOPE.tenantId,
    connectionId: SCOPE.connectionId,
    provider: 'tiktok',
    sourceName: 'tiktok',
    accountId: ADVERTISER_ID,
    sourceDate: DAY,
    sourceTimezone: TZ,
    currency: 'VND',
    spend: '150000',
    impressions: null,
    clicks: '80',
    platformConversions: '4',
    platformValue: null,
    adGroupId: '1800000000000001',
    name: 'Broad 18-35',
  }]);

  // Ad daily report preserves explicit zero values distinct from null
  assert.deepEqual(await reader.readAdDaily(ADVERTISER_ID, DAY), [{
    tenantId: SCOPE.tenantId,
    connectionId: SCOPE.connectionId,
    provider: 'tiktok',
    sourceName: 'tiktok',
    accountId: ADVERTISER_ID,
    sourceDate: DAY,
    sourceTimezone: TZ,
    currency: 'VND',
    spend: '75000',
    impressions: '2500',
    clicks: '0',
    platformConversions: '0',
    platformValue: '0',
    adId: '1900000000000001',
    name: 'UGC Video A',
  }]);
});

test('TikTok Ads reader enforces sandbox origin isolation and strict input/scope/grain/filter guards', async () => {
  const calls = [];
  const reader = await createTikTokReader(SCOPE, { ...CREDS, sandbox: true }, makeFixtureFetch(calls));
  await reader.listAdGroups(ADVERTISER_ID);
  assert.ok(calls.every((call) => call.origin === 'https://sandbox-ads.tiktok.com'));

  const before = calls.length;
  // Out-of-scope advertiser rejected before any network call
  await assert.rejects(reader.readCampaign('9999999999999999999', '1700000000000001'), /outside authorized scope/);
  await assert.rejects(reader.listAdGroups('9999999999999999999'), /outside authorized scope/);
  await assert.rejects(reader.listAds('9999999999999999999'), /outside authorized scope/);
  await assert.rejects(reader.readCampaignDaily('9999999999999999999', DAY), /outside authorized scope/);
  await assert.rejects(reader.readAdGroupDaily('9999999999999999999', DAY), /outside authorized scope/);
  await assert.rejects(reader.readAdDaily('9999999999999999999', DAY), /outside authorized scope/);
  // Invalid IDs, filters, and calendar dates rejected before any network call
  await assert.rejects(reader.readCampaign(ADVERTISER_ID, 'not-a-number'), /Invalid TikTok campaign ID/);
  await assert.rejects(reader.listAdGroups(ADVERTISER_ID, { campaignIds: [] }), /filter must contain 1 to 100 IDs/);
  await assert.rejects(reader.listAds(ADVERTISER_ID, { adIds: ['bad-id'] }), /Invalid TikTok ad ID/);
  await assert.rejects(reader.readCampaignDaily(ADVERTISER_ID, '2026-02-30'), /Invalid calendar day/);
  await assert.rejects(reader.readAdGroupDaily(ADVERTISER_ID, '2026-13-01'), /Invalid calendar day/);
  await assert.rejects(reader.readAdDaily(ADVERTISER_ID, 'invalid-day'), /Expected YYYY-MM-DD/);
  assert.equal(calls.length, before);
});

test('TikTok Ads reader rejects cross-advertiser rows, filter drift, duplicate report grain, and over-budget pages', async () => {
  // Cross-advertiser adgroup row
  const crossAdvReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch([], {
    '/open_api/v1.3/adgroup/get/': () => Response.json({
      code: 0,
      data: {
        list: [{ advertiser_id: '9999999999999999999', campaign_id: '1700000000000001', adgroup_id: '1800000000000001', adgroup_name: 'Foreign' }],
        page_info: { page: 1, total_page: 1, page_size: 100 },
      },
    }),
  }));
  await assert.rejects(crossAdvReader.listAdGroups(ADVERTISER_ID), /Unexpected TikTok ad group row/);

  // Filter drift on ads
  const filterDriftReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch([], {
    '/open_api/v1.3/ad/get/': () => Response.json({
      code: 0,
      data: {
        list: [{ advertiser_id: ADVERTISER_ID, campaign_id: '1700000000000001', adgroup_id: '1800000000009999', ad_id: '1900000000000001', ad_name: 'Wrong group' }],
        page_info: { page: 1, total_page: 1, page_size: 100 },
      },
    }),
  }));
  await assert.rejects(
    filterDriftReader.listAds(ADVERTISER_ID, { adGroupIds: ['1800000000000001'] }),
    /outside requested ad group filter/,
  );

  // Duplicate campaign report grain
  const duplicateReportReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch([], {
    '/open_api/v1.3/report/integrated/get/': () => Response.json({
      code: 0,
      data: {
        list: [
          { dimensions: { campaign_id: '1700000000000001' }, metrics: { campaign_name: 'A', spend: '10' } },
          { dimensions: { campaign_id: '1700000000000001' }, metrics: { campaign_name: 'A', spend: '20' } },
        ],
        page_info: { page: 1, total_page: 1, page_size: 100 },
      },
    }),
  }));
  await assert.rejects(duplicateReportReader.readCampaignDaily(ADVERTISER_ID, DAY), /Duplicate TikTok campaign report row/);

  // Entity report exceeding 1-page (100-row) budget
  const overBudgetReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch([], {
    '/open_api/v1.3/report/integrated/get/': () => Response.json({
      code: 0,
      data: {
        list: [{ dimensions: { ad_id: '1900000000000001' }, metrics: { ad_name: 'A', spend: '10' } }],
        page_info: { page: 1, total_page: 2, page_size: 100 },
      },
    }),
  }));
  await assert.rejects(overBudgetReader.readAdDaily(ADVERTISER_ID, DAY), /exceeded its page budget/);

  // Missing campaign detail fails closed
  const missingCampaignReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch([]));
  await assert.rejects(missingCampaignReader.readCampaign(ADVERTISER_ID, '1700000000009999'), /outside authorized advertiser/);

  // API-level auth/rate-limit error on new endpoints is classified and sanitized
  const authFailReader = await createTikTokReader(SCOPE, CREDS, async () => Response.json({
    code: 40105,
    message: 'Revoked token ' + CREDS.accessToken,
  }));
  await assert.rejects(authFailReader.listAdGroups(ADVERTISER_ID), (err) => {
    assert.equal(err.message, 'Adport TikTok read failed');
    assert.equal(err.code, '42501');
    assert.ok(!err.message.includes(CREDS.accessToken));
    return true;
  });
});

test('TikTok Ads platformValue maps monetary total_complete_payment_value, retains explicit zero, and never substitutes total_complete_payment_rate', async () => {
  // Rate-only payload (total_complete_payment_rate present, total_complete_payment_value absent) -> platformValue must stay null
  const rateOnlyCalls = [];
  const rateOnlyReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch(rateOnlyCalls, {
    '/open_api/v1.3/report/integrated/get/': (url) => {
      const requestedMetrics = JSON.parse(url.searchParams.get('metrics'));
      assert.ok(requestedMetrics.includes('total_complete_payment_value'));
      assert.ok(!requestedMetrics.includes('total_complete_payment_rate'));
      const level = url.searchParams.get('data_level');
      const dimensions = level === 'AUCTION_ADVERTISER'
        ? { advertiser_id: ADVERTISER_ID }
        : { campaign_id: '1700000000000001' };
      return Response.json({
        code: 0,
        data: {
          list: [{
            dimensions,
            metrics: {
              ...(level === 'AUCTION_CAMPAIGN' ? { campaign_name: 'Rate Only Campaign' } : {}),
              spend: '200000',
              impressions: '5000',
              clicks: '100',
              conversion: '5',
              total_complete_payment_rate: '0.05',
            },
          }],
          page_info: { page: 1, total_page: 1, page_size: 100 },
        },
      });
    },
  }));

  const [advRateOnly] = await rateOnlyReader.readDaily(ADVERTISER_ID, DAY);
  assert.equal(advRateOnly.platformValue, null);
  const [campRateOnly] = await rateOnlyReader.readCampaignDaily(ADVERTISER_ID, DAY);
  assert.equal(campRateOnly.platformValue, null);

  // Both rate and monetary value present -> uses total_complete_payment_value, never total_complete_payment_rate
  const monetaryReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch([], {
    '/open_api/v1.3/report/integrated/get/': () => Response.json({
      code: 0,
      data: {
        list: [{
          dimensions: { advertiser_id: ADVERTISER_ID },
          metrics: {
            spend: '200000',
            impressions: '5000',
            clicks: '100',
            conversion: '5',
            total_complete_payment_rate: '0.05',
            total_complete_payment_value: '950000.75',
          },
        }],
        page_info: { page: 1, total_page: 1, page_size: 100 },
      },
    }),
  }));
  const [advMonetary] = await monetaryReader.readDaily(ADVERTISER_ID, DAY);
  assert.equal(advMonetary.platformValue, '950000.75');

  // Explicit zero monetary value alongside non-zero rate -> retains '0' distinct from null
  const zeroValueReader = await createTikTokReader(SCOPE, CREDS, makeFixtureFetch([], {
    '/open_api/v1.3/report/integrated/get/': () => Response.json({
      code: 0,
      data: {
        list: [{
          dimensions: { advertiser_id: ADVERTISER_ID },
          metrics: {
            spend: '200000',
            impressions: '5000',
            clicks: '100',
            conversion: '0',
            total_complete_payment_rate: '0.12',
            total_complete_payment_value: '0',
          },
        }],
        page_info: { page: 1, total_page: 1, page_size: 100 },
      },
    }),
  }));
  const [advZero] = await zeroValueReader.readDaily(ADVERTISER_ID, DAY);
  assert.equal(advZero.platformValue, '0');
});
