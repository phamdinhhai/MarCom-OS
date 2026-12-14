import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { V9PreviewApp } from '@/components/v9-preview/v9-preview-app';
import {
  type AccountCoverageRowV9,
  type VaultConnectionSummary,
  type VaultHealthSnapshot,
} from '@/components/v9-preview/v9-preview-types';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { getAiHubSummary } from '@/lib/cloud/ai-provider-hub';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { getGoogleSheetsConfigSummary } from '@/lib/cloud/google-sheets-vault';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';

export const metadata: Metadata = {
  title: 'Bản xem trước thiết kế V9.0 — MarCom OS',
};

export const dynamic = 'force-dynamic';

function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [user = '', domain] = email.split('@');
  if (!domain) return '***';
  return `${user.slice(0, 4)}***@${domain}`;
}

async function probeEngineReachable(origin: string | undefined): Promise<boolean> {
  if (!origin) return false;
  try {
    const res = await fetch(`${origin.replace(/\/$/, '')}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(1200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export default async function MarcomV9PreviewPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const hostHeader = h.get('x-forwarded-host') ?? h.get('host');
  const range = resolveDatePreset('30d');
  const engineConfig = resolveV5EngineConfig(tenant.organizationId, hostHeader);

  // Strictly tenant-scoped: ONLY read MCP connections belonging to the authorized tenant.organizationId.
  const [rawMcpConns, engineReachable] = await Promise.all([
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
    probeEngineReachable(engineConfig?.origin),
  ]);

  let workspaceScopeNote: string | null = null;
  if (rawMcpConns.length === 0 && tenant.projects.length > 1) {
    // Only inspect other projects explicitly owned by THIS SAME signed-in user (never foreign tenants).
    for (const proj of tenant.projects) {
      if (proj.id === tenant.organizationId) continue;
      const other = await listStoredMcpConnections(proj.id).catch(() => []);
      if (other.length > 0) {
        workspaceScopeNote = `Workspace hiện tại (${tenant.organizationName}) chưa có kết nối MCP Ads; kết nối đang gắn với project khác của tài khoản bạn (${proj.name}). Chuyển đúng workspace trong cookie dự án để xem dữ liệu trực tiếp.`;
        break;
      }
    }
  }

  const accountMatrix: AccountCoverageRowV9[] = [];
  const adsConnections: VaultConnectionSummary[] = rawMcpConns
    .filter((c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads')
    .map((c) => {
      const accounts = Array.isArray(c.discoveredAccounts) ? c.discoveredAccounts : [];
      const totalAccounts = c.discoveredAccountCount ?? accounts.length;
      const activeList = accounts.filter(
        (a) => !a.status || a.status.toUpperCase() === 'ACTIVE' || a.status.toUpperCase() === 'STATUS_ENABLE',
      );
      const blockedList = activeList.filter((a) => a.mcpEnabled === false || a.queryable === false);
      const activeAccounts = activeList.length || totalAccounts;
      const syncedAccounts = c.syncState?.accountsSynced ?? Math.max(0, activeAccounts - blockedList.length);
      const blockedAccounts = blockedList.length;
      const hasCoverageGap = blockedAccounts > 0 || (activeAccounts > 0 && syncedAccounts < activeAccounts);
      const label = c.platform === 'meta_ads' ? 'Meta Ads (Official MCP)' : 'TikTok Ads (Official MCP)';
      const platKey: 'meta' | 'tiktok' = c.platform === 'meta_ads' ? 'meta' : 'tiktok';

      for (const a of accounts) {
        const inactive = Boolean(a.status && !['ACTIVE', 'STATUS_ENABLE'].includes(a.status.toUpperCase()));
        const blocked = !inactive && (a.mcpEnabled === false || a.queryable === false);
        const spend = typeof a.spend === 'number' ? a.spend : null;
        accountMatrix.push({
          platform: platKey,
          accountId: a.id,
          accountName: a.name || a.id,
          status: a.status ?? 'ACTIVE',
          currency: a.currency ?? 'VND',
          timezone: a.timezone ?? '—',
          selectedForSync: Boolean(c.selectedAccountIds?.includes(a.id)),
          mcpEnabled: a.mcpEnabled !== false,
          queried: !inactive && !blocked,
          spend30d: blocked || inactive ? null : spend,
          category: blocked
            ? 'blocked_provider_mcp'
            : inactive
            ? 'inactive_provider'
            : spend && spend > 0
            ? 'synced_with_spend'
            : 'synced_zero_spend',
          note: blocked
            ? a.unavailableReason ?? 'Bị chặn bởi giới hạn rollout MCP của nền tảng.'
            : inactive
            ? `Tài khoản chưa kích hoạt trên nền tảng (${a.status}).`
            : spend && spend > 0
            ? 'Đã đồng bộ dữ liệu có chi tiêu.'
            : 'Đã truy vấn: 0 đ chi tiêu trong kỳ chọn.',
        });
      }

      return {
        platform: c.platform as 'meta_ads' | 'tiktok_ads',
        label,
        status: c.status,
        totalAccounts,
        activeAccounts,
        syncedAccounts,
        blockedAccounts,
        campaignsSynced: c.syncState?.campaignRowsPersisted ?? 0,
        dailyRows: c.syncState?.dailyRowsPersisted ?? 0,
        lastSyncAt: c.syncState?.lastSyncAt ?? null,
        hasCoverageGap,
        coverageNote: hasCoverageGap
          ? `Đã truy vấn ${syncedAccounts}/${activeAccounts} tài khoản hoạt động; ${blockedAccounts} tài khoản bị chặn bởi giới hạn rollout MCP nền tảng.`
          : `Đã truy vấn đầy đủ ${syncedAccounts}/${activeAccounts} tài khoản hoạt động (tổng ${totalAccounts} tài khoản được phát hiện).`,
      };
    });

  let sheetsSummary = {
    hasServiceAccount: false,
    clientEmailMasked: null as string | null,
    sources: [] as VaultHealthSnapshot['googleSheets']['sources'],
  };
  try {
    const rawSheets = getGoogleSheetsConfigSummary();
    sheetsSummary = {
      hasServiceAccount: rawSheets.hasServiceAccount,
      clientEmailMasked: maskEmail(rawSheets.clientEmail),
      sources: rawSheets.sources.map((s) => ({
        templateCode: s.templateCode,
        name: s.name,
        enabled: s.enabled,
        syncIntervalMinutes: s.syncIntervalMinutes,
        lastSyncedAt: s.lastSyncedAt ?? null,
        lastStatus: s.lastStatus ?? 'idle',
      })),
    };
  } catch {
    // Vault file not initialized
  }

  let aiHub = { activeProfileName: null as string | null, providerCount: 0, enabledCount: 0 };
  try {
    const hub = getAiHubSummary();
    const activeId = hub.routing.fastCopilot ?? hub.routing.deepAnalysis;
    const active = hub.profiles.find((p) => p.id === activeId) ?? hub.profiles.find((p) => p.enabled) ?? null;
    aiHub = {
      activeProfileName: active ? `${active.displayName} (${active.provider})` : null,
      providerCount: hub.profiles.length,
      enabledCount: hub.enabledProfileCount,
    };
  } catch {
    // AI hub unavailable
  }

  const vault: VaultHealthSnapshot = {
    adsConnections,
    accountMatrix,
    workspaceScopeNote,
    googleSheets: sheetsSummary,
    aiHub,
    engineReachable,
    checkedAtIso: new Date().toISOString(),
  };

  return <V9PreviewApp initialFrom={range.from} initialTo={range.to} vault={vault} />;
}
