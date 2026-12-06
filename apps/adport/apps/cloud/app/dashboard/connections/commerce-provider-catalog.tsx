const providers = [
  { name: 'Shopee', fields: 'partner_id, partner_key, shop_id, access_token, refresh_token', feature: 'Shop discovery, orders, products and returns' },
  { name: 'TikTok Shop', fields: 'app_key, app_secret, access_token, shop_cipher, shop_id', feature: 'Shop discovery, orders, products and returns' },
  { name: 'KiotViet', fields: 'client_id, client_secret, retailer, branch_id', feature: 'Branch discovery, invoices, products and returns' },
];

export function CommerceProviderCatalog() {
  return <section className="card" aria-label="Commerce connections">
    <div className="card-head"><h2>Commerce platforms</h2><span className="card-note">Owner-managed server profiles</span></div>
    <div className="card-body stack">
      <p className="hint">Commerce providers use the existing MarCom SDK adapters and server-side pilot profiles. Secrets never pass through the browser.</p>
      <div className="dashboard-grid">
        {providers.map(provider => <article className="card" key={provider.name} aria-label={`${provider.name} commerce connection`}>
          <div className="card-head"><h3>{provider.name}</h3><span className="status warn">Configuration required</span></div>
          <div className="card-body stack"><p><strong>Connection method</strong><br />Server-side SDK profile</p><p><strong>Required profile fields</strong><br /><code>{provider.fields}</code></p><p><strong>Available after authorization</strong><br />{provider.feature}</p><p className="hint">Configure in the server-side vault referenced by <code>MARCOM_PILOT_PROFILES</code>. Run a bounded fixture or live read after asset authorization.</p><p><a className="button secondary small" href="/dashboard/marcom/commerce">Open Commerce operations</a></p></div>
        </article>)}
      </div>
    </div>
  </section>;
}
