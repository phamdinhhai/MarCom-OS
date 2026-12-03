function scopedAccounts(scope, normalizeId) {
  if (!scope?.tenantId || !scope.connectionId || !Array.isArray(scope.accounts) || !scope.accounts.length) {
    throw new TypeError('A scoped ads connection is required');
  }
  const accounts = new Map();
  for (const entry of scope.accounts) {
    const id = normalizeId(entry.id);
    if (!/^[A-Z]{3}$/.test(entry.currency) || typeof entry.timezone !== 'string' || !entry.timezone || accounts.has(id)) {
      throw new TypeError('Unique accounts with currency and timezone are required');
    }
    timezone(entry.timezone);
    accounts.set(id, { id, currency: entry.currency, timezone: entry.timezone });
  }
  return accounts;
}

function timezone(value) {
  if (typeof value !== 'string' || !value || /^[+-]/.test(value)) throw new TypeError('IANA timezone required');
  return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
}

function selectedAccount(accounts, id) {
  const account = accounts.get(id);
  if (!account) throw new TypeError('Account outside authorized scope');
  return account;
}

function calendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError('Expected YYYY-MM-DD');
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) throw new TypeError('Invalid calendar day');
}

function metric(value, integers = false) {
  if (value == null) return null;
  const string = String(value);
  if (integers) {
    if (!/^\d{1,19}$/.test(string) || BigInt(string) > 9223372036854775807n ||
        (typeof value === 'number' && !Number.isSafeInteger(value))) throw new TypeError('Invalid provider count');
  } else if (!/^\d{1,18}(\.\d{1,6})?$/.test(string)) {
    throw new TypeError('Invalid provider metric');
  }
  return string;
}

async function readTransport(fetchImpl, input, options, authEndpoint = false) {
  const response = await fetchImpl(input, { ...options, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if ([401, 403, 429].includes(response.status) || (authEndpoint && response.status === 400)) {
    const error = new Error('Provider read was rejected');
    if (response.status === 429) error.category = 'rate_limit';
    else error.code = '42501';
    throw error;
  }
  return response;
}

function readFailure(provider, cause) {
  const error = new Error('Adport ' + provider + ' read failed');
  if (cause?.code === '42501') error.code = '42501';
  if (cause?.category === 'rate_limit') error.category = 'rate_limit';
  return error;
}

module.exports = { scopedAccounts, timezone, selectedAccount, calendarDay, metric, readTransport, readFailure };
