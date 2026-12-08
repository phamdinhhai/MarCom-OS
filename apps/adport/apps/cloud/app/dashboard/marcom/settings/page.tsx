import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { getAiWorkspaceSettings, getProviderAvailability } from '@/lib/cloud/ai-settings-store';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { AiSettingsClient } from './ai-settings-client';

export const metadata: Metadata = { title: 'Cài đặt · MarCom OS' };
export const dynamic = 'force-dynamic';

export default async function MarcomSettingsPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const config = resolveV5EngineConfig(tenant.organizationId, hostHeader);
  const connections = (await listStoredMcpConnections(tenant.organizationId).catch(() => [])).filter(
    (c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads',
  );
  const aiSettings = getAiWorkspaceSettings();
  const providers = getProviderAvailability();

  return (
    <div className="v5-page">
      <div>
        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Cài đặt không gian làm việc</h1>
        <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
          Cấu hình hệ thống nội bộ MarCom OS V7.0 · Meta Ads, TikTok Ads, EDURA Google Sheets &amp; MarCom Copilot
        </p>
      </div>

      <AiSettingsClient initialSettings={aiSettings} providers={providers} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14 }}>
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Phạm vi sản phẩm</h2>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '150px 1fr', rowGap: 8, fontSize: '0.84rem' }}>
            <dt style={{ color: '#64748b' }}>Chế độ vận hành</dt>
            <dd style={{ margin: 0, fontWeight: 600 }}>Nội bộ 1 Chủ sở hữu (MarCom OS V7.0)</dd>
            <dt style={{ color: '#64748b' }}>Nguồn dữ liệu hoạt động</dt>
            <dd style={{ margin: 0 }}>Meta Ads, TikTok Ads, Google Sheets MKT &amp; SALE (EDURA)</dd>
            <dt style={{ color: '#64748b' }}>Chính sách thực thi</dt>
            <dd style={{ margin: 0 }}>Read-only mặc định; mọi thay đổi live cần xác nhận rõ ràng</dd>
            <dt style={{ color: '#64748b' }}>Kết nối đang hoạt động</dt>
            <dd style={{ margin: 0 }}>{connections.length} kết nối MCP đã mã hóa trong vault</dd>
          </dl>
        </section>

        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Độ chính xác dữ liệu &amp; Hạ tầng</h2>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '155px 1fr', rowGap: 8, fontSize: '0.84rem' }}>
            <dt style={{ color: '#64748b' }}>Cầu nối Data Engine</dt>
            <dd style={{ margin: 0, fontWeight: 600, color: config ? '#047857' : '#b45309' }}>
              {config ? `Đã kết nối (${config.origin})` : 'Chưa cấu hình'}
            </dd>
            <dt style={{ color: '#64748b' }}>Tiền tệ &amp; múi giờ</dt>
            <dd style={{ margin: 0 }}>Bảo toàn tiền tệ &amp; múi giờ theo từng tài khoản; đa tiền tệ gắn cờ MIXED</dd>
            <dt style={{ color: '#64748b' }}>Tính toán tỷ lệ</dt>
            <dd style={{ margin: 0 }}>CTR, CPC, CPM, CPA, ROAS tính lại từ tổng; Reach không cộng dồn</dd>
            <dt style={{ color: '#64748b' }}>Tách biệt doanh thu</dt>
            <dd style={{ margin: 0 }}>Tách biệt hoàn toàn Conversion Value nền tảng với Học phí thực thu</dd>
          </dl>
        </section>
      </div>

      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong style={{ fontSize: '0.9rem' }}>Liên kết quản trị nhanh</strong>
          <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
            Quản lý kết nối MCP, nguồn Google Sheets, lịch đồng bộ nền hoặc tài khoản đăng nhập.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/dashboard/marcom/sources" className="btn btn-sm btn-ghost">Nguồn dữ liệu Sheets</Link>
          <Link href="/dashboard/connections" className="btn btn-sm btn-ghost">Kết nối nền tảng</Link>
          <Link href="/dashboard/marcom/sync" className="btn btn-sm btn-ghost">Lịch đồng bộ &amp; Đối soát</Link>
          <Link href="/dashboard/preferences" className="btn btn-sm btn-ghost">Tài khoản Chủ sở hữu</Link>
        </div>
      </section>
    </div>
  );
}
