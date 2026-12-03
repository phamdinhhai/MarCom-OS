const { scopedAccounts, timezone, selectedAccount, calendarDay, metric, readTransport, readFailure } = require('./read-contract');

function accountId(value) {
  const id = String(value ?? '').replace(/^customers\//, '').replace(/-/g, '');
  if (!/^\d{10}$/.test(id)) throw new TypeError('Invalid Google Ads customer ID');
  return id;
}

function micros(value) {
  const text = metric(value, true);
  if (text === null) return null;
  const units = BigInt(text);
  const fraction = (units % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
  return String(units / 1000000n) + (fraction ? '.' + fraction : '');
}

function verifiedCustomer(row, account) {
  if (!row || accountId(row.id) !== account.id || row.currencyCode !== account.currency ||
      timezone(row.timeZone) !== timezone(account.timezone) || row.manager !== false) {
    throw new TypeError('Google customer metadata does not match the authorized account');
  }
  return { ...account, name: row.descriptiveName ?? account.id, status: row.status ?? null };
}

async function createGoogleReader(scope, credentials, fetchImpl = fetch) {
  const accounts = scopedAccounts(scope, accountId);
  if (!['clientId', 'clientSecret', 'refreshToken', 'developerToken'].every(key => typeof credentials?.[key] === 'string' && credentials[key])) {
    throw new TypeError('Google requires a scoped OAuth grant and developer token');
  }
  const { GoogleAdsRestClient, DEFAULT_API_VERSION } = await import('@adport/provider-google');
  const loginCustomerId = credentials.loginCustomerId == null ? undefined : accountId(credentials.loginCustomerId);
  const auth = { clientId: credentials.clientId, clientSecret: credentials.clientSecret,
    refreshToken: credentials.refreshToken, loginCustomerId };
  const trusted = { tenantId: scope.tenantId, connectionId: scope.connectionId };

  function client(allowDiscovery = false) {
    let requests = 0;
    return new GoogleAdsRestClient(auth, DEFAULT_API_VERSION, async (input, opts = {}) => {
      const url = new URL(input);
      const match = url.pathname.match(/^\/[^/]+\/customers\/(\d{10})\/googleAds:search$/);
      const token = url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/token' && opts.method === 'POST';
      const discovery = url.origin === 'https://googleads.googleapis.com' && allowDiscovery &&
        url.pathname === '/' + DEFAULT_API_VERSION + '/customers:listAccessibleCustomers' && opts.method === 'GET';
      const search = url.origin === 'https://googleads.googleapis.com' && url.pathname.startsWith('/' + DEFAULT_API_VERSION + '/') &&
        match && accounts.has(match[1]) && opts.method === 'POST';
      if (!(token || discovery || search) || url.search || url.hash || url.username || url.password || ++requests > 16) {
        throw new Error('Google request outside read scope or request budget');
      }
      const headers = { ...(opts.headers ?? {}) };
      if (discovery || search) headers['developer-token'] = credentials.developerToken;
      return readTransport(fetchImpl, input, { ...opts, headers }, token);
    });
  }

  async function read(operation) {
    try { return await operation(); } catch (error) {
      throw readFailure('Google', error);
    }
  }

  return Object.freeze({
    async listAccounts() {
      const sdk = client(true);
      const ids = await read(() => sdk.listAccessibleCustomers());
      const accessible = new Set(ids.map(accountId));
      if (loginCustomerId && !accessible.has(loginCustomerId)) return [];
      const found = [];
      for (const account of accounts.values()) {
        if (!loginCustomerId && !accessible.has(account.id)) continue;
        const rows = await read(() => sdk.search(account.id,
          'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, customer.manager FROM customer LIMIT 1',
          { maxRows: 1 }));
        if (rows.length) found.push(verifiedCustomer(rows[0].customer, account));
      }
      return found;
    },
    async listCampaigns(value) {
      const account = selectedAccount(accounts, accountId(value));
      const rows = await read(() => client().search(account.id,
        'SELECT customer.id, campaign.id, campaign.name, campaign.status FROM campaign ORDER BY campaign.id LIMIT 101',
        { maxRows: 101 }));
      if (rows.length > 100) throw new TypeError('Google campaign read exceeded 100 rows');
      return rows.map((row) => {
        const id = metric(row.campaign?.id, true);
        if (!id || accountId(row.customer?.id) !== account.id) throw new TypeError('Unexpected Google campaign row');
        return { id, accountId: account.id, name: row.campaign.name ?? null, status: row.campaign.status ?? null };
      });
    },
    async readDaily(value, sourceDate) {
      const account = selectedAccount(accounts, accountId(value));
      calendarDay(sourceDate);
      const query = "SELECT customer.id, customer.currency_code, customer.time_zone, customer.manager, segments.date, " +
        "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value " +
        "FROM customer WHERE segments.date = '" + sourceDate + "'";
      const rows = await read(() => client().search(account.id, query, { maxRows: 2 }));
      if (rows.length > 1) throw new TypeError('Google returned more than one account/day row');
      return rows.map((row) => {
        verifiedCustomer(row.customer, account);
        if (row.segments?.date !== sourceDate) throw new TypeError('Unexpected Google report day');
        const m = row.metrics ?? {};
        return { ...trusted, provider: 'google', sourceName: 'google', accountId: account.id,
          sourceDate, sourceTimezone: account.timezone, currency: account.currency, spend: micros(m.costMicros),
          impressions: metric(m.impressions, true), clicks: metric(m.clicks, true),
          platformConversions: metric(m.conversions), platformValue: metric(m.conversionsValue) };
      });
    },
  });
}

module.exports = { createGoogleReader };
