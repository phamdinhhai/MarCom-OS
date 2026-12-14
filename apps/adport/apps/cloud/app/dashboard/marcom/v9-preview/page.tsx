import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { V9PreviewApp } from '@/components/v9-preview/v9-preview-app';
import type { VaultConnectionSummary, VaultHealthSnapshot } from '@/components/v9-preview/v9-preview-types';
import { resolveDatePreset } from '@/lib/cloud/ads-metric-catalog';
import { getAiHubSummary } from '@/lib/cloud/ai-provider-hub';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { getGoogleSheetsConfigSummary } from '@/lib/cloud/google-sheets-vault';
import { listAllStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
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

  const [rawMcpConns, engineReachable] = await Promise.all([
    listAllStoredMcpConnections().catch(() => []),
    probeEngineReachable(engineConfig?.origin),
  ]);

  const adsConnections: VaultConnectionSummary[] = rawMcpConns
    .filter((c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads')
    .map((c) => {
      const accounts = Array.isArray(c.discoveredAccounts) ? c.discoveredAccounts : [];
      const totalAccounts = c.discoveredAccountCount ?? accounts.length;
      const activeAccounts =
        accounts.filter((a) => a.status?.toUpperCase() === 'ACTIVE' || a.queryable === true).length || totalAccounts;
      const syncedAccounts = c.syncState?.accountsSynced ?? c.selectedAccountIds?.length ?? 0;
      const hasCoverageGap = activeAccounts > 0 && syncedAccounts < activeAccounts;
      const label = c.platform === 'meta_ads' ? 'Meta Ads (Official MCP)' : 'TikTok Ads (Official MCP)';
      return {
        platform: c.platform as 'meta_ads' | 'tiktok_ads',
        label,
        status: c.status,
        totalAccounts,
        activeAccounts,
        syncedAccounts,
        campaignsSynced: c.syncState?.campaignRowsPersisted ?? 0,
        dailyRows: c.syncState?.dailyRowsPersisted ?? 0,
        lastSyncAt: c.syncState?.lastSyncAt ?? null,
        hasCoverageGap,
        coverageNote: hasCoverageGap
          ? `Mới bật đồng bộ ${syncedAccounts}/${activeAccounts} tài khoản hoạt động (tổng ${totalAccounts} tài khoản đã cấp quyền). Cần bật các tài khoản còn lại để đủ chi tiêu.`
          : `Đang đồng bộ ${syncedAccounts}/${activeAccounts} tài khoản hoạt động (tổng ${totalAccounts} tài khoản đã cấp quyền).`,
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
    // Vault file not initialized in test/clean env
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
    googleSheets: sheetsSummary,
    aiHub,
    engineReachable,
    checkedAtIso: new Date().toISOString(),
  };

  return (
    <V9PreviewApp
      initialFrom={range.from}
      initialTo={range.to}
      vault={vault}
    />
  );
}
