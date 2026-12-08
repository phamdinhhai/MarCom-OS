import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

export default async function MarcomSettingsPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const config = resolveV5EngineConfig(tenant.organizationId, hostHeader);
  const connections = (await listStoredMcpConnections(tenant.organizationId).catch(() => [])).filter(
    (c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads',
  );

  return (
    <div className="v5-page">
      <div>
        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Settings</h1>
        <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
          Internal single-user configuration for MarCom OS · Meta &amp; TikTok Ads Intelligence
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14 }}>
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Workspace Scope</h2>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '140px 1fr', rowGap: 8, fontSize: '0.84rem' }}>
            <dt style={{ color: '#64748b' }}>Product Mode</dt>
            <dd style={{ margin: 0, fontWeight: 600 }}>Internal Single-User (V5.0)</dd>
            <dt style={{ color: '#64748b' }}>Active Platforms</dt>
            <dd style={{ margin: 0 }}>Meta Ads, TikTok Ads (2 platforms strictly)</dd>
            <dt style={{ color: '#64748b' }}>Write Policy</dt>
            <dd style={{ margin: 0 }}>Read-only analytics &amp; reporting (live mutations blocked)</dd>
            <dt style={{ color: '#64748b' }}>Active Connections</dt>
            <dd style={{ margin: 0 }}>{connections.length} encrypted vault connection(s)</dd>
          </dl>
        </section>

        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Data Accuracy &amp; Runtime</h2>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '150px 1fr', rowGap: 8, fontSize: '0.84rem' }}>
            <dt style={{ color: '#64748b' }}>Data Engine Bridge</dt>
            <dd style={{ margin: 0, fontWeight: 600, color: config ? '#047857' : '#b45309' }}>
              {config ? `Connected (${config.origin})` : 'Not configured'}
            </dd>
            <dt style={{ color: '#64748b' }}>Currency Safety</dt>
            <dd style={{ margin: 0 }}>Per-account currency preserved; multi-currency totals flagged MIXED</dd>
            <dt style={{ color: '#64748b' }}>Ratio Policy</dt>
            <dd style={{ margin: 0 }}>CTR, CPC, CPM, CPA, ROAS recomputed from summed totals; Reach non-additive</dd>
            <dt style={{ color: '#64748b' }}>Revenue Separation</dt>
            <dd style={{ margin: 0 }}>Platform-reported conversion value strictly separate from settled revenue</dd>
          </dl>
        </section>
      </div>

      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong style={{ fontSize: '0.9rem' }}>Quick Administration Links</strong>
          <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
            Manage encrypted platform credentials, background sync schedule, or owner login credentials.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/dashboard/connections" className="btn btn-sm btn-ghost">Connections</Link>
          <Link href="/dashboard/marcom/sync" className="btn btn-sm btn-ghost">Data Sync Schedule</Link>
          <Link href="/dashboard/preferences" className="btn btn-sm btn-ghost">Owner Account</Link>
        </div>
      </section>
    </div>
  );
}
