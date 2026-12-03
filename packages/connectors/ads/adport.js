const { readTransport, readFailure } = require('./read-contract');

const METRICS = ['account_id', 'account_currency', 'date_start', 'date_stop', 'spend', 'impressions', 'clicks',
  'actions', 'action_values'];

function accountId(value) {
  const id = String(value ?? '').replace(/^act_/, '');
  if (!/^\d+$/.test(id)) throw new TypeError('Invalid Meta account ID');
  return id;
}

function metric(value, whole = false) {
  if (value == null) return null;
  const decimal = String(value);
  if (!(whole ? /^\d{1,19}$/ : /^\d{1,18}(\.\d{1,6})?$/).test(decimal)) {
    throw new TypeError('Invalid Meta metric');
  }
  if (whole && BigInt(decimal) > 9223372036854775807n) throw new TypeError('Invalid Meta count');
  return decimal;
}

function purchase(rows) {
  if (rows == null) return null;
  if (!Array.isArray(rows)) throw new TypeError('Invalid Meta action metric');
  const purchases = rows.filter(row => row.action_type === 'omni_purchase');
  if (purchases.length > 1) throw new TypeError('Ambiguous Meta purchase metric');
  return metric(purchases[0]?.value);
}

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(day + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === day;
}

function mapMetaDaily(row, scope, account, day) {
  if (!validDay(day) || row.date_start !== day || row.date_stop !== day ||
      accountId(row.account_id) !== account.id || !/^[A-Z]{3}$/.test(row.account_currency) ||
      row.account_currency !== account.currency) {
    throw new TypeError('Meta report does not match the authorized account and day');
  }
  return {
    tenantId: scope.tenantId,
    connectionId: scope.connectionId,
    provider: 'meta',
    sourceName: 'meta',
    accountId: account.id,
    sourceDate: day,
    sourceTimezone: account.timezone,
    currency: account.currency,
    spend: metric(row.spend),
    impressions: metric(row.impressions, true),
    clicks: metric(row.clicks, true),
    platformConversions: purchase(row.actions),
    platformValue: purchase(row.action_values),
  };
}

// Called by a server worker with a vault-resolved read credential and an allowlisted account scope.
async function createAdportMetaReader(scope, accessToken, fetchImpl = fetch) {
  if (!scope?.tenantId || !scope.connectionId || !accessToken || !Array.isArray(scope.accounts) || !scope.accounts.length) {
    throw new TypeError('A scoped Meta read connection is required');
  }
  const trusted = { tenantId: scope.tenantId, connectionId: scope.connectionId };
  const accounts = new Map(scope.accounts.map(account => {
    const id = accountId(account.id);
    if (!/^[A-Z]{3}$/.test(account.currency) || typeof account.timezone !== 'string' || !account.timezone) {
      throw new TypeError('Account currency and timezone are required');
    }
    new Intl.DateTimeFormat('en', { timeZone: account.timezone });
    return [id, { id, currency: account.currency, timezone: account.timezone }];
  }));
  const { MetaAdsProvider, MetaGraphClient, DEFAULT_GRAPH_VERSION } = await import('@adport/provider-meta');

  function provider(path) {
    let requests = 0;
    const client = new MetaGraphClient({ accessToken }, DEFAULT_GRAPH_VERSION, (input, options = {}) => {
      const url = new URL(input);
      if (url.origin !== 'https://graph.facebook.com' || url.username || url.password ||
          url.pathname !== '/' + DEFAULT_GRAPH_VERSION + '/' + path ||
          (options.method ?? 'GET') !== 'GET' || ++requests > 10) {
        throw new Error('Meta request outside read scope or request budget');
      }
      return readTransport(fetchImpl, input, options);
    });
    return new MetaAdsProvider(client);
  }

  function selected(id) {
    const account = accounts.get(accountId(id));
    if (!account) throw new Error('Account outside authorized connection scope');
    return account;
  }

  async function read(operation) {
    try {
      return await operation();
    } catch (error) {
      throw readFailure('Meta', error);
    }
  }

  return Object.freeze({
    async listAccounts() {
      const rows = await read(() => provider('me/adaccounts').listAccounts());
      return rows.map(row => ({ ...row, id: accountId(row.id) }))
        .filter(row => accounts.has(row.id) && row.currency === accounts.get(row.id).currency)
        .map(row => ({ id: row.id, name: row.name, status: row.status, ...accounts.get(row.id) }));
    },
    async listCampaigns(id) {
      const account = selected(id);
      const result = await read(() => provider('act_' + account.id + '/campaigns')
        .listCampaigns({ account_id: account.id, limit: 100 }));
      return result.campaigns.map(row => ({ id: row.id, accountId: account.id, name: row.name, status: row.status }));
    },
    async readCampaign(id, campaignId) {
      const account = selected(id);
      if (!/^\d{1,32}$/.test(campaignId)) throw new TypeError('Invalid Meta campaign ID');
      const reader = provider('act_' + account.id + '/campaigns');
      const listing = await read(() => reader.listCampaigns({ account_id: account.id, limit: 100 }));
      if (!listing.campaigns.some(row => row.id === campaignId)) throw new Error('Campaign outside scoped listing');
      const item = await read(() => provider(campaignId).getCampaign({ account_id: account.id, campaign_id: campaignId }));
      if (item.id !== campaignId) throw new TypeError('Unexpected Meta campaign');
      return { id: item.id, name: item.name, status: item.status, objective: item.objective };
    },
    async readDaily(id, day) {
      const account = selected(id);
      if (!validDay(day)) throw new TypeError('Expected a calendar date in YYYY-MM-DD format');
      const rows = await read(() => provider('act_' + account.id + '/insights').insights({
        account_id: account.id, level: 'account', fields: METRICS, limit: 2,
        time_range: { since: day, until: day },
      }));
      if (rows.length > 1) throw new TypeError('Meta returned more than one account/day row');
      return rows.map(row => mapMetaDaily(row, trusted, account, day));
    },
    async readCampaignDaily(id, day) {
      const account = selected(id);
      if (!validDay(day)) throw new TypeError('Expected a completed reporting day');
      const rows = await read(() => provider('act_' + account.id + '/insights').insights({
        account_id: account.id, level: 'campaign',
        fields: [...METRICS, 'campaign_id', 'campaign_name'], limit: 101,
        time_range: { since: day, until: day },
      }));
      if (rows.length > 100) throw new TypeError('Campaign report exceeds the 100 row limit');
      const seen = new Set();
      return rows.map(row => {
        if (typeof row.campaign_id !== 'string' || !/^\d{1,32}$/.test(row.campaign_id) || seen.has(row.campaign_id)) {
          throw new TypeError('Invalid campaign report grain');
        }
        seen.add(row.campaign_id);
        return { ...mapMetaDaily(row, trusted, account, day), campaignId: row.campaign_id,
          name: typeof row.campaign_name === 'string' ? row.campaign_name : null };
      });
    },
  });
}

module.exports = { createAdportMetaReader };
