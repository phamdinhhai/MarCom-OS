const { scopedAccounts, timezone, selectedAccount, calendarDay, metric, readTransport, readFailure } = require('./read-contract');

const AUTH_API_CODES = new Set([40001, 40102, 40104, 40105, 40107, 40110, 40111]);
const RATE_LIMIT_API_CODES = new Set([40100, 40133]);

function classifyTikTokFailure(error) {
  const apiCode = Number.isSafeInteger(error?.details?.code) ? error.details.code : null;
  if (apiCode !== null) {
    if (RATE_LIMIT_API_CODES.has(apiCode)) {
      return readFailure('TikTok', { category: 'rate_limit' });
    }
    if (AUTH_API_CODES.has(apiCode)) {
      return readFailure('TikTok', { code: '42501' });
    }
  }
  return readFailure('TikTok', error);
}

function entityId(value, label) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new TypeError(`TikTok ${label} IDs must be exact`);
  const id = String(value ?? '').trim();
  if (!/^\d{1,32}$/.test(id)) throw new TypeError(`Invalid TikTok ${label} ID`);
  return id;
}

function accountId(value) {
  return entityId(value, 'advertiser');
}

function optionalIdList(values, label, max = 100) {
  if (values == null) return undefined;
  if (!Array.isArray(values) || values.length === 0 || values.length > max) {
    throw new TypeError(`TikTok ${label} filter must contain 1 to ${max} IDs`);
  }
  return [...new Set(values.map((v) => entityId(v, label)))];
}

function mapMetrics(row, scope, account, sourceDate) {
  const metrics = row.metrics ?? {};
  return {
    ...scope, provider: 'tiktok', sourceName: 'tiktok', accountId: account.id, sourceDate,
    sourceTimezone: account.timezone, currency: account.currency,
    spend: metric(metrics.spend), impressions: metric(metrics.impressions, true), clicks: metric(metrics.clicks, true),
    platformConversions: metric(metrics.conversion),
    platformValue: metric(metrics.total_complete_payment_value),
  };
}

function mapRaw(row, scope, account, sourceDate) {
  if (accountId(row.dimensions?.advertiser_id) !== account.id) throw new TypeError('TikTok row outside authorized advertiser');
  return mapMetrics(row, scope, account, sourceDate);
}

const REPORT_LEVELS = {
  campaign: {
    dataLevel: 'AUCTION_CAMPAIGN',
    dimension: 'campaign_id',
    nameMetric: 'campaign_name',
    idField: 'campaignId',
    label: 'campaign',
  },
  adgroup: {
    dataLevel: 'AUCTION_ADGROUP',
    dimension: 'adgroup_id',
    nameMetric: 'adgroup_name',
    idField: 'adGroupId',
    label: 'ad group',
  },
  ad: {
    dataLevel: 'AUCTION_AD',
    dimension: 'ad_id',
    nameMetric: 'ad_name',
    idField: 'adId',
    label: 'ad',
  },
};

async function createTikTokReader(scope, credentials, fetchImpl = fetch) {
  const accounts = scopedAccounts(scope, accountId);
  if (!['appId', 'secret', 'accessToken'].every(key => typeof credentials?.[key] === 'string' && credentials[key])) {
    throw new TypeError('TikTok requires a scoped app grant');
  }
  const { TikTokClient, TIKTOK_API_VERSION } = await import('@adport/provider-tiktok');
  const auth = { appId: credentials.appId, secret: credentials.secret, accessToken: credentials.accessToken,
    sandbox: credentials.sandbox === true };
  const origin = auth.sandbox ? 'https://sandbox-ads.tiktok.com' : 'https://business-api.tiktok.com';
  const allowed = new Set(['oauth2/advertiser/get', 'advertiser/info', 'campaign/get', 'adgroup/get', 'ad/get', 'report/integrated/get']
    .map(path => '/open_api/' + TIKTOK_API_VERSION + '/' + path + '/'));
  const client = new TikTokClient(auth, async (input, opts = {}) => {
    const url = new URL(input);
    const path = url.pathname;
    if (url.origin !== origin || !allowed.has(path) ||
        (opts.method ?? 'GET') !== 'GET' || url.username || url.password || url.hash) throw new Error('TikTok request outside read scope');
    return readTransport(fetchImpl, input, opts);
  });
  const trusted = { tenantId: scope.tenantId, connectionId: scope.connectionId };
  const read = async (operation) => { try { return await operation(); } catch (error) {
    throw classifyTikTokFailure(error);
  } };

  async function accountDetails(ids) {
    const response = await read(() => client.get('advertiser/info', {
      advertiser_ids: ids, fields: ['name', 'currency', 'status', 'timezone'],
    }));
    if (!Array.isArray(response.list)) throw new TypeError('Missing TikTok advertiser details');
    const details = response.list.map((row) => {
      const id = accountId(row.advertiser_id);
      const account = selectedAccount(accounts, id);
      if (!ids.includes(id) || row.currency !== account.currency || timezone(row.timezone) !== timezone(account.timezone)) {
        throw new TypeError('TikTok advertiser metadata does not match the authorized account');
      }
      return { ...account, name: row.name ?? id, status: row.status ?? null };
    });
    if (new Set(details.map(account => account.id)).size !== details.length) {
      throw new TypeError('Duplicate TikTok advertiser metadata');
    }
    return details;
  }

  async function paged(path, params, size, maxPages) {
    const rows = [];
    for (let page = 1; page <= maxPages; page++) {
      const data = await read(() => client.get(path, { ...params, page, page_size: size }));
      if (!Array.isArray(data.list) || data.list.length > size) throw new TypeError('Invalid TikTok report page');
      rows.push(...data.list);
      const info = data.page_info;
      if (info == null && data.list.length < size) return rows;
      if (info && info.page === page && Number.isSafeInteger(info.total_page) &&
          info.total_page === 0 && data.list.length === 0 && page === 1) return rows;
      if (!info || info.page !== page || !Number.isSafeInteger(info.total_page) ||
          info.total_page < page || (info.page_size != null && info.page_size !== size)) {
        throw new TypeError('Invalid TikTok page metadata');
      }
      if (page === info.total_page) return rows;
    }
    throw new TypeError('TikTok read exceeded its page budget');
  }

  async function readEntityDaily(value, sourceDate, levelKey) {
    const account = selectedAccount(accounts, accountId(value));
    calendarDay(sourceDate);
    const details = await accountDetails([account.id]);
    if (details.length !== 1) throw new TypeError('TikTok advertiser metadata unavailable');
    const level = REPORT_LEVELS[levelKey];
    const rows = await paged('report/integrated/get', {
      advertiser_id: account.id,
      report_type: 'BASIC',
      data_level: level.dataLevel,
      dimensions: [level.dimension],
      metrics: [level.nameMetric, 'spend', 'impressions', 'clicks', 'conversion', 'total_complete_payment_value'],
      start_date: sourceDate,
      end_date: sourceDate,
    }, 100, 1);
    const seen = new Set();
    return rows.map((row) => {
      if (row.dimensions?.advertiser_id != null && accountId(row.dimensions.advertiser_id) !== account.id) {
        throw new TypeError('TikTok row outside authorized advertiser');
      }
      const id = entityId(row.dimensions?.[level.dimension], level.label);
      if (seen.has(id)) throw new TypeError(`Duplicate TikTok ${level.label} report row`);
      seen.add(id);
      const rawName = row.metrics?.[level.nameMetric];
      return {
        ...mapMetrics(row, trusted, account, sourceDate),
        [level.idField]: id,
        name: typeof rawName === 'string' && rawName.length ? rawName : null,
      };
    });
  }

  return Object.freeze({
    async listAccounts() {
      const authorized = await read(() => client.get('oauth2/advertiser/get', { app_id: auth.appId, secret: auth.secret }));
      if (!Array.isArray(authorized.list)) throw new TypeError('Missing TikTok advertiser grants');
      const ids = [...new Set(authorized.list.map((row) => accountId(row.advertiser_id)).filter(id => accounts.has(id)))];
      if (ids.length > 100) throw new TypeError('TikTok advertiser discovery exceeded 100 scoped accounts');
      return ids.length ? accountDetails(ids) : [];
    },
    async listCampaigns(value) {
      const account = selectedAccount(accounts, accountId(value));
      const rows = await paged('campaign/get', { advertiser_id: account.id }, 100, 5);
      return rows.map((row) => {
        if (accountId(row.advertiser_id ?? account.id) !== account.id) throw new TypeError('Unexpected TikTok campaign row');
        return { id: entityId(row.campaign_id, 'campaign'), accountId: account.id, name: row.campaign_name ?? null, status: row.operation_status ?? null };
      });
    },
    async readCampaign(value, campaignId) {
      const account = selectedAccount(accounts, accountId(value));
      const id = entityId(campaignId, 'campaign');
      const rows = await paged('campaign/get', {
        advertiser_id: account.id,
        filtering: { campaign_ids: [id] },
      }, 100, 1);
      const match = rows.find((row) => entityId(row.campaign_id, 'campaign') === id);
      if (!match || accountId(match.advertiser_id ?? account.id) !== account.id) {
        throw new TypeError('TikTok campaign outside authorized advertiser');
      }
      if (rows.length > 1) throw new TypeError('TikTok returned unexpected campaign rows');
      return {
        id,
        accountId: account.id,
        name: match.campaign_name ?? null,
        status: match.operation_status ?? null,
        objective: match.objective_type ?? null,
      };
    },
    async listAdGroups(value, options = {}) {
      const account = selectedAccount(accounts, accountId(value));
      const campaignIds = optionalIdList(options?.campaignIds, 'campaign');
      const adGroupIds = optionalIdList(options?.adGroupIds, 'ad group');
      const filtering = (campaignIds || adGroupIds)
        ? { ...(campaignIds ? { campaign_ids: campaignIds } : {}), ...(adGroupIds ? { adgroup_ids: adGroupIds } : {}) }
        : undefined;
      const rows = await paged('adgroup/get', {
        advertiser_id: account.id,
        ...(filtering ? { filtering } : {}),
      }, 100, 5);
      return rows.map((row) => {
        if (accountId(row.advertiser_id ?? account.id) !== account.id) throw new TypeError('Unexpected TikTok ad group row');
        const id = entityId(row.adgroup_id, 'ad group');
        const campaignId = row.campaign_id == null ? null : entityId(row.campaign_id, 'campaign');
        if (campaignIds && (!campaignId || !campaignIds.includes(campaignId))) {
          throw new TypeError('TikTok ad group outside requested campaign filter');
        }
        if (adGroupIds && !adGroupIds.includes(id)) {
          throw new TypeError('TikTok ad group outside requested ad group filter');
        }
        return {
          id,
          accountId: account.id,
          campaignId,
          name: row.adgroup_name ?? null,
          status: row.operation_status ?? null,
        };
      });
    },
    async listAds(value, options = {}) {
      const account = selectedAccount(accounts, accountId(value));
      const campaignIds = optionalIdList(options?.campaignIds, 'campaign');
      const adGroupIds = optionalIdList(options?.adGroupIds, 'ad group');
      const adIds = optionalIdList(options?.adIds, 'ad');
      const filtering = (campaignIds || adGroupIds || adIds)
        ? {
            ...(campaignIds ? { campaign_ids: campaignIds } : {}),
            ...(adGroupIds ? { adgroup_ids: adGroupIds } : {}),
            ...(adIds ? { ad_ids: adIds } : {}),
          }
        : undefined;
      const rows = await paged('ad/get', {
        advertiser_id: account.id,
        ...(filtering ? { filtering } : {}),
      }, 100, 5);
      return rows.map((row) => {
        if (accountId(row.advertiser_id ?? account.id) !== account.id) throw new TypeError('Unexpected TikTok ad row');
        const id = entityId(row.ad_id, 'ad');
        const campaignId = row.campaign_id == null ? null : entityId(row.campaign_id, 'campaign');
        const adGroupId = row.adgroup_id == null ? null : entityId(row.adgroup_id, 'ad group');
        if (campaignIds && (!campaignId || !campaignIds.includes(campaignId))) {
          throw new TypeError('TikTok ad outside requested campaign filter');
        }
        if (adGroupIds && (!adGroupId || !adGroupIds.includes(adGroupId))) {
          throw new TypeError('TikTok ad outside requested ad group filter');
        }
        if (adIds && !adIds.includes(id)) {
          throw new TypeError('TikTok ad outside requested ad filter');
        }
        return {
          id,
          accountId: account.id,
          campaignId,
          adGroupId,
          name: row.ad_name ?? null,
          status: row.operation_status ?? null,
        };
      });
    },
    async readDaily(value, sourceDate) {
      const account = selectedAccount(accounts, accountId(value));
      calendarDay(sourceDate);
      const details = await accountDetails([account.id]);
      if (details.length !== 1) throw new TypeError('TikTok advertiser metadata unavailable');
      const rows = await paged('report/integrated/get', {
        advertiser_id: account.id, report_type: 'BASIC', data_level: 'AUCTION_ADVERTISER',
        dimensions: ['advertiser_id'],
        metrics: ['spend', 'impressions', 'clicks', 'conversion', 'total_complete_payment_value'],
        start_date: sourceDate, end_date: sourceDate,
      }, 100, 2);
      if (rows.length > 1) throw new TypeError('TikTok returned more than one account/day row');
      return rows.map((row) => mapRaw(row, trusted, account, sourceDate));
    },
    async readCampaignDaily(value, sourceDate) {
      return readEntityDaily(value, sourceDate, 'campaign');
    },
    async readAdGroupDaily(value, sourceDate) {
      return readEntityDaily(value, sourceDate, 'adgroup');
    },
    async readAdDaily(value, sourceDate) {
      return readEntityDaily(value, sourceDate, 'ad');
    },
  });
}

module.exports = { createTikTokReader };
