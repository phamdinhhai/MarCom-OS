import { headers } from 'next/headers';
import { requireDashboardTenant } from '@/lib/cloud/dashboard';
import { getGoogleSheetsConfigSummary } from '@/lib/cloud/google-sheets-vault';
import { listStoredMcpConnections } from '@/lib/cloud/mcp-connection-store';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import { fetchV6Sources } from '@/lib/marcom-v6';
import { DataSourcesClient, type AdsConnectionCardSummary } from './data-sources-client';

export const dynamic = 'force-dynamic';

export default async function DataSourcesPage() {
  const tenant = await requireDashboardTenant();
  const h = await headers();
  const config = resolveV5EngineConfig(tenant.organizationId, h.get('host'));
  const vault = getGoogleSheetsConfigSummary();

  // Strictly tenant-scoped MCP lookup (never reads foreign organizations).
  const [db, rawMcpConns] = await Promise.all([
    config ? fetchV6Sources(config).catch(() => null) : Promise.resolve(null),
    listStoredMcpConnections(tenant.organizationId).catch(() => []),
  ]);

  let workspaceScopeHint: string | null = null;
  if (rawMcpConns.length === 0 && tenant.projects.length > 1) {
    for (const proj of tenant.projects) {
      if (proj.id === tenant.organizationId) continue;
      const other = await listStoredMcpConnections(proj.id).catch(() => []);
      if (other.length > 0) {
        workspaceScopeHint = `Workspace hiện tại (${tenant.organizationName}) chưa gắn kết nối MCP Ads; kết nối đang thuộc project "${proj.name}" của chính tài khoản bạn.`;
        break;
      }
    }
  }

  const adsConnections: AdsConnectionCardSummary[] = rawMcpConns
    .filter((c) => c.platform === 'meta_ads' || c.platform === 'tiktok_ads')
    .map((c) => {
      const accounts = Array.isArray(c.discoveredAccounts) ? c.discoveredAccounts : [];
      const selectedSet = Array.isArray(c.selectedAccountIds) && c.selectedAccountIds.length > 0
        ? new Set(c.selectedAccountIds)
        : null;
      const scopedAccounts = selectedSet ? accounts.filter((a) => selectedSet.has(a.id)) : accounts;
      const activeList = scopedAccounts.filter(
        (a) => !a.status || ['ACTIVE', 'STATUS_ENABLE'].includes(a.status.toUpperCase()),
      );
      const blockedList = activeList.filter(
        (a) => (a.mcpEnabled === false || a.queryable === false) && typeof a.spend !== 'number',
      );
      return {
        id: c.id,
        organizationId: c.organizationId,
        platform: c.platform as 'meta_ads' | 'tiktok_ads',
        label: c.platform === 'meta_ads' ? 'Meta Ads (Official MCP + Graph API v27.0)' : 'TikTok Ads (Official MCP)',
        status: c.status,
        lastSyncAt: c.syncState?.lastSyncAt ?? null,
        lastSyncStatus: c.syncState?.lastSyncStatus ?? 'never',
        totalAccounts: c.discoveredAccountCount ?? accounts.length,
        activeAccounts: activeList.length,
        queriedAccounts: c.syncState?.accountsSynced ?? Math.max(0, activeList.length - blockedList.length),
        blockedAccounts: blockedList.length,
        campaignsSynced: c.syncState?.campaignRowsPersisted ?? 0,
        selectedAccountIds: c.selectedAccountIds ?? [],
        accounts: accounts.map((a) => ({
          id: a.id,
          name: a.name || a.id,
          businessName: a.businessName ?? null,
          status: a.status ?? 'ACTIVE',
          mcpEnabled: a.mcpEnabled !== false,
          queryable: a.queryable !== false,
          unavailableReason: a.unavailableReason ?? null,
          spend: typeof a.spend === 'number' ? a.spend : null,
        })),
      };
    });

  return (
    <DataSourcesClient
      initialVault={vault}
      initialDb={db as never}
      initialAdsConnections={adsConnections}
      workspaceScopeHint={workspaceScopeHint}
    />
  );
}
