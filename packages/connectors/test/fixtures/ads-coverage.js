const assert = require('node:assert/strict');

const TZ = 'Asia/Ho_Chi_Minh';
const DAY = '2026-12-01';
const GOOGLE = '1234567890';
const TIKTOK = '1001';

function googleFixture(calls, id = GOOGLE, developerToken = 'fixture') {
  return async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(init.redirect, 'error');
    if (url.origin === 'https://googleads.googleapis.com') assert.equal(init.headers['developer-token'], developerToken);
    calls.push(url.pathname);
    if (url.origin === 'https://oauth2.googleapis.com') {
      assert.equal(url.pathname, '/token');
      assert.equal(init.headers['developer-token'], undefined);
      return Response.json({ access_token: 'synthetic', expires_in: 3600 });
    }
    assert.equal(url.origin, 'https://googleads.googleapis.com');
    if (url.pathname.endsWith('customers:listAccessibleCustomers')) {
      return Response.json({ resourceNames: ['customers/' + id, 'customers/9876543210'] });
    }
    assert.equal(url.pathname, '/v25/customers/' + id + '/googleAds:search');
    const { query, pageToken } = JSON.parse(init.body);
    if (query.includes('FROM campaign')) {
      return Response.json({
        results: [{ customer: { id }, campaign: { id: pageToken ? '43' : '42', name: 'Fixture campaign', status: 'ENABLED' } }],
        ...(pageToken ? {} : { nextPageToken: 'fixture-page2' }),
      });
    }
    const customer = { id, descriptiveName: 'Fixture Google', currencyCode: 'VND', timeZone: TZ, status: 'ENABLED', manager: false };
    if (!query.includes('segments.date')) return Response.json({ results: [{ customer }] });
    assert.ok(query.includes("segments.date = '" + DAY + "'"));
    return Response.json({ results: [{ customer, segments: { date: DAY },
      metrics: { costMicros: '202500125001', impressions: '1000', clicks: '0' } }] });
  };
}

function tikTokFixture(calls, id = TIKTOK) {
  return async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://business-api.tiktok.com');
    assert.equal(init.method, 'GET');
    calls.push(url.pathname);
    const respond = (data) => Response.json({ code: 0, data });
    if (url.pathname.endsWith('/oauth2/advertiser/get/')) {
      return respond({ list: [{ advertiser_id: id }, { advertiser_id: '999' }] });
    }
    if (url.pathname.endsWith('/advertiser/info/')) {
      assert.deepEqual(JSON.parse(url.searchParams.get('advertiser_ids')), [id]);
      return respond({ list: [{ advertiser_id: id, name: 'Fixture TikTok', currency: 'VND', timezone: TZ }] });
    }
    assert.equal(url.searchParams.get('advertiser_id'), id);
    if (url.pathname.endsWith('/campaign/get/')) {
      const page = Number(url.searchParams.get('page'));
      return respond({ list: [{ campaign_id: page === 1 ? '9' : '10', advertiser_id: id,
        campaign_name: 'Fixture campaign', operation_status: 'ENABLE' }],
        page_info: { page, total_page: 2, page_size: 100 } });
    }
    assert.ok(url.pathname.endsWith('/report/integrated/get/'));
    assert.equal(url.searchParams.get('start_date'), DAY);
    assert.equal(url.searchParams.get('end_date'), DAY);
    return respond({ list: [{ dimensions: { advertiser_id: id }, metrics: { spend: '125000', clicks: '8', conversion: '2' } }] });
  };
}

module.exports = { TZ, DAY, GOOGLE, TIKTOK, googleFixture, tikTokFixture };
