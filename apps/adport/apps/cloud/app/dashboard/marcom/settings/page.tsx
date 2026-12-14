import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { getAiHubSummary } from '@/lib/cloud/ai-provider-hub';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listAllStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { getGoogleSheetsConfigSummary } from '@/lib/cloud/google-sheets-vault';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { AiSettingsClient } from './ai-settings-client';

export const metadata: Metadata = { title: 'Cài đặt' };
export const dynamic = 'force-dynamic';

export default async function MarcomSettingsPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const config = resolveV5EngineConfig(tenant.organizationId, hostHeader);
  const connections = (await listAllStoredMcpConnections().catch(() => [])).filter(
    (c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads',
  );
  let sheetsCount = 0;
  try {
    sheetsCount = getGoogleSheetsConfigSummary().sources.filter((s) => s.enabled).length;
  } catch {
    sheetsCount = 0;
  }
  const initialHub = getAiHubSummary();

  return (
    <div className="v5-page">
      <div>
        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Cài đặt hệ thống & Nhà cung cấp AI</h1>
        <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
          Quản trị kết nối AI do Chủ sở hữu kiểm soát, ngôn ngữ mặc định và ranh giới an toàn dữ liệu thực.
        </p>
      </div>

      <AiSettingsClient initialHub={initialHub} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '0.98rem', fontWeight: 700 }}>Trạng thái vận hành thực tế</h2>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '160px 1fr', rowGap: 8, fontSize: '0.83rem' }}>
            <dt style={{ color: '#64748b' }}>Nguồn dữ liệu thực</dt>
            <dd style={{ margin: 0, fontWeight: 600 }}>
              {connections.length} kết nối Ads (Meta &amp; TikTok) · {sheetsCount} nguồn Google Sheets EDURA
            </dd>
            <dt style={{ color: '#64748b' }}>Chính sách dữ liệu</dt>
            <dd style={{ margin: 0 }}>Chỉ dữ liệu thật — không hiển thị fixture/demo trong sản xuất</dd>
            <dt style={{ color: '#64748b' }}>Chính sách ghi Ads</dt>
            <dd style={{ margin: 0 }}>Chỉ đọc (Read-only) mặc định; mọi thay đổi live cần xác nhận Chủ sở hữu</dd>
            <dt style={{ color: '#64748b' }}>MarCom Data Engine</dt>
            <dd style={{ margin: 0 }}>
              {config ? <span style={{ color: '#047857', fontWeight: 600 }}>Đang kết nối</span> : <span style={{ color: '#b45309' }}>Chưa kết nối</span>}
            </dd>
          </dl>
        </section>

        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '0.98rem', fontWeight: 700 }}>Quản trị nguồn &amp; đồng bộ</h2>
          <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: '#64748b' }}>
            Quản lý kết nối Meta/TikTok Ads, Google Sheets Marketing &amp; Sale, lịch đồng bộ và đối soát tracking.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link href="/dashboard/marcom/sources" className="btn btn-sm btn-ghost" style={{ textDecoration: 'none' }}>
              Dữ liệu &amp; Google Sheets
            </Link>
            <Link href="/dashboard/connections" className="btn btn-sm btn-ghost" style={{ textDecoration: 'none' }}>
              Kết nối Meta &amp; TikTok
            </Link>
            <Link href="/dashboard/marcom/sync" className="btn btn-sm btn-ghost" style={{ textDecoration: 'none' }}>
              Đồng bộ &amp; Đối soát
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
