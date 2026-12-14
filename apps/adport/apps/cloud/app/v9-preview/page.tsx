import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { V9PreviewApp } from '@/components/v9-preview/v9-preview-app';
import {
  AUDITED_16_ACCOUNT_MATRIX,
  type VaultHealthSnapshot,
} from '@/components/v9-preview/v9-preview-types';

export const metadata: Metadata = {
  title: 'Bản xem trước thiết kế V9.0 (Không cần Docker) — MarCom OS',
};

export const dynamic = 'force-dynamic';

/**
 * Lightweight standalone Gate B design preview route.
 * Strictly disabled (HTTP 404) unless explicitly launched via `scripts/start_v9_preview.py`
 * on loopback with `MARCOM_V9_PREVIEW_STANDALONE=1`. Never reads encrypted vault secrets or writes DB.
 */
export default function StandaloneV9PreviewPage() {
  if (process.env.MARCOM_V9_PREVIEW_STANDALONE !== '1') {
    notFound();
  }

  const standaloneVault: VaultHealthSnapshot = {
    adsConnections: [
      {
        platform: 'tiktok_ads',
        label: 'TikTok Ads (Official MCP)',
        status: 'connected',
        totalAccounts: 8,
        activeAccounts: 7,
        syncedAccounts: 7,
        blockedAccounts: 0,
        campaignsSynced: 275,
        dailyRows: 123,
        lastSyncAt: '2026-12-14T14:59:07.321Z',
        hasCoverageGap: false,
        coverageNote:
          'Đã truy vấn đủ 7/7 tài khoản STATUS_ENABLE (5 TK có chi tiêu 229,47 tr đ, 2 TK 0 đ; 1 TK STATUS_CONTRACT_PENDING chưa kích hoạt).',
      },
      {
        platform: 'meta_ads',
        label: 'Meta Ads (Official MCP)',
        status: 'connected',
        totalAccounts: 8,
        activeAccounts: 8,
        syncedAccounts: 6,
        blockedAccounts: 2,
        campaignsSynced: 7,
        dailyRows: 16,
        lastSyncAt: '2026-12-14T14:58:43.307Z',
        hasCoverageGap: true,
        coverageNote:
          'Đã truy vấn 6/8 tài khoản hoạt động (EDA90 chi 1,46 tr đ; 5 TK 0 đ); 2 tài khoản (EDA92 & 665348...) bị chặn bởi giới hạn rollout Meta Ads MCP.',
      },
    ],
    accountMatrix: AUDITED_16_ACCOUNT_MATRIX,
    workspaceScopeNote:
      'Đang chạy ở chế độ xem trước nhẹ không cần Docker (chỉ đọc · không đọc tệp bí mật vault · không ghi cơ sở dữ liệu sản xuất).',
    googleSheets: {
      hasServiceAccount: true,
      clientEmailMasked: 'edur***@gserviceaccount.com (Đã ẩn)',
      sources: [
        {
          templateCode: 'EDURA_MARKETING_V1',
          name: 'BC MKT TT (10 sheets)',
          enabled: true,
          syncIntervalMinutes: 3,
          lastSyncedAt: '2026-12-14T14:58:00Z',
          lastStatus: 'ok',
        },
        {
          templateCode: 'EDURA_SALE_V1',
          name: 'BÁO CÁO SALE - MKT (45 sheets)',
          enabled: true,
          syncIntervalMinutes: 5,
          lastSyncedAt: '2026-12-14T14:58:00Z',
          lastStatus: 'ok',
        },
      ],
    },
    aiHub: {
      activeProfileName: 'Chủ sở hữu cấu hình tại Cài đặt > Nhà cung cấp AI',
      providerCount: 1,
      enabledCount: 0,
    },
    engineReachable: false,
    checkedAtIso: '2026-12-14T15:00:00.000Z',
  };

  return (
    <V9PreviewApp
      initialFrom="2026-11-15"
      initialTo="2026-12-14"
      vault={standaloneVault}
      initialDataMode="reconciled_snapshot"
      standaloneMode
    />
  );
}
