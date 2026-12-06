import type { MarcomConnectionEntry, MarcomConnectionHealth } from '@/lib/marcom-analytics';

export type CommerceProviderSpec = {
  key: 'shopee' | 'tiktok_shop' | 'kiotviet';
  name: string;
  fields: string;
  feature: string;
  assetLabel: string;
  orderLabel: string;
};

export const COMMERCE_PROVIDERS: readonly CommerceProviderSpec[] = [
  {
    key: 'shopee',
    name: 'Shopee',
    fields: 'partnerId, partnerKey, accessToken',
    feature: 'Shop discovery, orders, products and returns',
    assetLabel: 'shop',
    orderLabel: 'order',
  },
  {
    key: 'tiktok_shop',
    name: 'TikTok Shop',
    fields: 'appKey, appSecret, accessToken, shopCipher',
    feature: 'Shop discovery, orders, products and returns',
    assetLabel: 'shop',
    orderLabel: 'order',
  },
  {
    key: 'kiotviet',
    name: 'KiotViet',
    fields: 'clientId, clientSecret, retailerName',
    feature: 'Branch discovery, invoices, products and returns',
    assetLabel: 'branch',
    orderLabel: 'invoice',
  },
];

export type ConnectionStatusSummary = {
  label: string;
  tone: '' | 'warn' | 'critical' | 'neutral';
  state: 'configuration_required' | 'revoked' | 'expired' | 'pending' | 'sync_error' | 'active_live' | 'active_fixture' | 'active_mixed' | 'active_pending_verification' | 'active';
};

export type ProviderHealthSummary = {
  provider: CommerceProviderSpec;
  status: ConnectionStatusSummary;
  connections: Array<{
    entry: MarcomConnectionEntry;
    status: ConnectionStatusSummary;
  }>;
  activeCount: number;
  attentionCount: number;
};

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isRevokedConnection(connection: MarcomConnectionEntry): boolean {
  return Boolean(connection.revoked) || connection.status === 'revoked';
}

export function isExpiredConnection(connection: MarcomConnectionEntry, nowMs: number): boolean {
  if (connection.expired) return true;
  if (connection.status === 'expired') return true;
  const expiresAt = parseTimestamp(connection.expires_at);
  return expiresAt !== null && expiresAt <= nowMs;
}

export function isVerifiedLiveAsset(asset: MarcomConnectionEntry['assets'][number], nowMs: number): boolean {
  if (asset.source_type !== 'live') return false;
  const verifiedAt = parseTimestamp(asset.live_read_verified_at);
  return verifiedAt !== null && verifiedAt <= nowMs;
}

export function connectionStatusFor(connection: MarcomConnectionEntry, nowMs = Date.now()): ConnectionStatusSummary {
  if (isRevokedConnection(connection)) {
    return { label: 'Revoked', tone: 'neutral', state: 'revoked' };
  }
  if (isExpiredConnection(connection, nowMs)) {
    return { label: 'Expired · Reconnect required', tone: 'warn', state: 'expired' };
  }
  if (connection.status !== 'active') {
    const label = connection.status === 'pending'
      ? 'Pending activation'
      : `Unavailable · ${connection.status}`;
    return { label, tone: 'warn', state: 'pending' };
  }
  const failed = connection.assets
    .flatMap(asset => asset.sync ?? [])
    .find(sync => sync.status === 'failed' || Boolean(sync.error_category));
  if (failed) {
    return { label: `Sync error · ${failed.error_category ?? 'unknown'}`, tone: 'critical', state: 'sync_error' };
  }

  const assets = connection.assets ?? [];
  const hasVerifiedLive = assets.some(asset => isVerifiedLiveAsset(asset, nowMs));
  const hasUnverifiedLive = assets.some(asset => asset.source_type === 'live' && !isVerifiedLiveAsset(asset, nowMs));
  const hasFixture = assets.some(asset => asset.source_type === 'provider_fixture');
  const hasUnknownSource = assets.some(asset => asset.source_type !== 'live' && asset.source_type !== 'provider_fixture');

  if (hasVerifiedLive && (hasFixture || hasUnverifiedLive || hasUnknownSource)) {
    return { label: 'Active · Mixed provenance', tone: 'warn', state: 'active_mixed' };
  }
  if (hasVerifiedLive) {
    return { label: 'Active · Verified live', tone: '', state: 'active_live' };
  }
  if (hasFixture && hasUnverifiedLive) {
    return { label: 'Active · Mixed provenance', tone: 'warn', state: 'active_mixed' };
  }
  if (hasUnverifiedLive) {
    return { label: 'Active · Live verification pending', tone: 'warn', state: 'active_pending_verification' };
  }
  if (hasFixture) {
    return { label: 'Active · Provider fixture', tone: '', state: 'active_fixture' };
  }
  return { label: 'Active · Asset selection required', tone: 'warn', state: 'active' };
}

export function summarizeProviderHealth(
  provider: CommerceProviderSpec,
  health: MarcomConnectionHealth | null,
  nowMs = Date.now(),
): ProviderHealthSummary {
  const entries = (health?.connections ?? []).filter(item => item.provider === provider.key);
  if (!entries.length) {
    return {
      provider,
      status: { label: 'Configuration required', tone: 'warn', state: 'configuration_required' },
      connections: [],
      activeCount: 0,
      attentionCount: 0,
    };
  }
  const evaluated = entries.map(entry => ({ entry, status: connectionStatusFor(entry, nowMs) }));
  const healthyStates = new Set<ConnectionStatusSummary['state']>(['active_live', 'active_fixture']);
  const activeCount = evaluated.filter(item => item.status.state.startsWith('active')).length;
  const attentionCount = evaluated.filter(item => !healthyStates.has(item.status.state)).length;

  if (evaluated.length === 1) {
    return {
      provider,
      status: evaluated[0]!.status,
      connections: evaluated,
      activeCount,
      attentionCount,
    };
  }

  const states = new Set(evaluated.map(item => item.status.state));
  let aggregate: ConnectionStatusSummary;
  if (states.size === 1) {
    const first = evaluated[0]!.status;
    aggregate = { ...first, label: `${first.label} (${evaluated.length} connections)` };
  } else if (evaluated.some(item => item.status.state === 'sync_error')) {
    aggregate = {
      label: `Needs attention · ${activeCount}/${evaluated.length} active`,
      tone: 'critical',
      state: 'sync_error',
    };
  } else if (activeCount > 0 && attentionCount > 0) {
    aggregate = {
      label: `${activeCount}/${evaluated.length} active · ${attentionCount} need attention`,
      tone: 'warn',
      state: 'active_mixed',
    };
  } else if (activeCount === evaluated.length) {
    aggregate = {
      label: `${evaluated.length} active · Mixed provenance`,
      tone: 'warn',
      state: 'active_mixed',
    };
  } else if (evaluated.every(item => item.status.state === 'revoked')) {
    aggregate = { label: `Revoked (${evaluated.length} connections)`, tone: 'neutral', state: 'revoked' };
  } else {
    aggregate = {
      label: `Needs attention (${evaluated.length} connections)`,
      tone: 'warn',
      state: evaluated.some(item => item.status.state === 'expired') ? 'expired' : 'pending',
    };
  }

  return {
    provider,
    status: aggregate,
    connections: evaluated,
    activeCount,
    attentionCount,
  };
}
