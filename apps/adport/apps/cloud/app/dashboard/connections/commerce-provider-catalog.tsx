import type { MarcomConnectionHealth } from '@/lib/marcom-analytics';

const providers = [
  { key: 'shopee', name: 'Shopee', fields: 'partner_id, partner_key, shop_id, access_token, refresh_token', feature: 'Shop discovery, orders, products and returns' },
  { key: 'tiktok_shop', name: 'TikTok Shop', fields: 'app_key, app_secret, access_token, shop_cipher, shop_id', feature: 'Shop discovery, orders, products and returns' },
  { key: 'kiotviet', name: 'KiotViet', fields: 'client_id, client_secret, retailer, branch_id', feature: 'Branch discovery, invoices, products and returns' },
];

function statusFor(provider: string, health: MarcomConnectionHealth | null) {
  const connection = health?.connections.find(item => item.provider === provider);
  if (!connection) return { label: 'Configuration required', tone: 'warn' };
  if (connection.revoked) return { label: 'Revoked', tone: 'warn' };
  if (connection.expired) return { label: 'Expired · Reconnect required', tone: 'warn' };
  const failed = connection.assets.flatMap(asset => asset.sync).find(sync => sync.status === 'failed' || sync.error_category);
  if (failed) return { label: `Sync error · ${failed.error_category ?? 'unknown'}`, tone: 'warn' };
  const live = connection.assets.some(asset => asset.live_read_verified_at && asset.source_type === 'live');
  const fixture = connection.assets.some(asset => asset.source_type === 'provider_fixture');
  return { label: connection.status === 'active' ? (live ? 'Active · Verified live' : fixture ? 'Active · Provider fixture' : 'Active') : connection.status, tone: connection.status === 'active' ? 'ok' : 'warn' };
}

export function CommerceProviderCatalog({ health }: { health: MarcomConnectionHealth | null }) {
  return <section className="card" aria-label="Commerce connections">
    <div className="card-head"><h2>Commerce platforms</h2><span className="card-note">Owner-managed server profiles</span></div>
    <div className="card-body stack">
      <p className="hint">Commerce providers use the existing MarCom SDK adapters and server-side pilot profiles. Secrets never pass through the browser.</p>
      <div className="dashboard-grid">
        {providers.map(provider => { const status = statusFor(provider.key, health); return <article className="card" key={provider.name} aria-label={`${provider.name} commerce connection`}>
          <div className="card-head"><h3>{provider.name}</h3><span className={`status ${status.tone}`}>{status.label}</span></div>
          <div className="card-body stack"><p><strong>Connection method</strong><br />Server-side SDK profile</p><p><strong>Required profile fields</strong><br /><code>{provider.fields}</code></p><p><strong>Available after authorization</strong><br />{provider.feature}</p><p className="hint">Configure in the server-side vault referenced by <code>MARCOM_PILOT_PROFILES</code>. Run a bounded fixture or live read after asset authorization.</p><p><a className="button secondary small" href="/dashboard/marcom/commerce">Open Commerce operations</a></p></div>
        </article>; })}
      </div>
    </div>
  </section>;
}
