'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@/components/controls';
import { Dialog } from '@/components/dialog';
import { Notice } from '@/components/feedback';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import { ProviderLogo } from '@/components/logos';
import {
  CONNECTION_METHOD_CATALOG,
  PLATFORM_FAMILIES,
  type AuthFieldSpec,
  type PlatformFamilyId,
} from '@/lib/cloud/connection-catalog';
import type {
  LiveReportPreset,
  StoredMcpAccount,
  StoredMcpConnectionSummary,
} from '@/lib/cloud/mcp-connection-store';
import type { ConnectionView, OAuthProviderView } from './provider-connections';
import { ProviderConnections } from './provider-connections';
import { MarcomAdsOperations } from './marcom-ads-operations';
import { McpProviderCatalog } from './mcp-provider-catalog';
import { CommerceProviderCatalog } from './commerce-provider-catalog';
import { ZaloChannelCatalog } from './zalo-channel-catalog';
import type { MarcomConnectionHealth } from '@/lib/marcom-analytics';
import type { ApprovedMcpEndpointSummary, OfficialMcpProfileSpec } from '@/lib/cloud/mcp-operations';
import type { ZaloCatalogSnapshot } from '@/lib/cloud/zalo-catalog';

type HubTab = 'active' | 'catalog' | 'sandbox';

type Props = {
  organizationId: string;
  projectName: string;
  canManage: boolean;
  canOperate: boolean;
  oauthProviders: OAuthProviderView[];
  nativeConnections: ConnectionView[];
  initialMcpConnections: StoredMcpConnectionSummary[];
  engineHealth: MarcomConnectionHealth | null;
  engineReady: boolean;
  analyticsOrigin: string | null;
  directActionsEnabled: boolean;
  envMcpEndpoints: ApprovedMcpEndpointSummary[];
  officialMcpMethods: OfficialMcpProfileSpec[];
  zaloCatalog: ZaloCatalogSnapshot;
};

const V5_ACTIVE_PLATFORMS = PLATFORM_FAMILIES.filter(p => p.id === 'meta_ads' || p.id === 'tiktok_ads');

function platformTitle(platform: PlatformFamilyId): string {
  return PLATFORM_FAMILIES.find(item => item.id === platform)?.label ?? platform;
}

function defaultDates(): { from: string; to: string } {
  const now = new Date();
  const monthAgo = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  return { from: monthAgo.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}

function buildDefaults(fields: AuthFieldSpec[]): Record<string, string | boolean> {
  const initial: Record<string, string | boolean> = {};
  for (const field of fields) {
    initial[field.name] = field.type === 'checkbox' ? false : (field.defaultValue ?? '');
  }
  return initial;
}

function formatMoney(value: unknown, currency = 'VND'): string {
  if (value == null || value === '') return 'Unknown';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 'Unknown';
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(numeric);
}

function formatNumber(value: unknown): string {
  if (value == null || value === '') return 'Unknown';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 'Unknown';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(numeric);
}

function formatPercent(value: unknown): string {
  if (value == null || value === '') return 'Unknown';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 'Unknown';
  return `${numeric.toFixed(2)}%`;
}

function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  return `${iso.replace('T', ' ').slice(0, 16)} UTC`;
}

const PRESET_OPTIONS: Array<{ id: LiveReportPreset; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: 'lifetime', label: 'Lifetime' },
  { id: 'custom', label: 'Custom' },
];

function LiveMcpWorkspaceCard({
  organizationId,
  canManage,
  canOperate,
  connection,
  onUpdated,
  onRemoved,
}: {
  organizationId: string;
  canManage: boolean;
  canOperate: boolean;
  connection: StoredMcpConnectionSummary;
  onUpdated: (next: StoredMcpConnectionSummary) => void;
  onRemoved: (id: string) => void;
}) {
  const dates = defaultDates();
  const accounts: StoredMcpAccount[] = connection.discoveredAccounts ?? [];
  const enabledCount = accounts.filter(
    a => (!a.status || a.status === 'STATUS_ENABLE' || a.status === 'ACTIVE') && a.mcpEnabled !== false && a.queryable !== false,
  ).length;
  const [selectedAdvertiser, setSelectedAdvertiser] = useState<string>(
    connection.lastLiveReport?.advertiserId ?? 'all',
  );
  const [preset, setPreset] = useState<LiveReportPreset>(connection.lastLiveReport?.preset ?? '30d');
  const [fromDate, setFromDate] = useState<string>(
    connection.lastLiveReport?.from && /^\d{4}-\d{2}-\d{2}$/.test(connection.lastLiveReport.from)
      ? connection.lastLiveReport.from
      : dates.from,
  );
  const [toDate, setToDate] = useState<string>(
    connection.lastLiveReport?.to && /^\d{4}-\d{2}-\d{2}$/.test(connection.lastLiveReport.to)
      ? connection.lastLiveReport.to
      : dates.to,
  );
  const [intervalMinutes, setIntervalMinutes] = useState<number>(connection.syncState?.intervalMinutes ?? 60);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const autoSyncAttemptedRef = useRef(false);

  const liveSnapshot = connection.lastLiveReport ?? null;
  const liveRows = liveSnapshot?.rows ?? [];
  const totals = liveSnapshot?.totals ?? null;
  const currency = totals?.currency ?? accounts.find(a => a.currency)?.currency ?? 'VND';
  const step1Done = accounts.length > 0;
  const step2Done = Boolean(liveSnapshot && (liveRows.length > 0 || connection.syncState?.lastSyncStatus === 'ok'));

  // Automatic stale-while-revalidate sync on mount if data is missing or past nextSyncDueAt
  useEffect(() => {
    if (!canOperate || connection.status !== 'connected' || autoSyncAttemptedRef.current) return;
    const syncState = connection.syncState;
    if (syncState && syncState.intervalMinutes === 0) return;
    const hasRows = Boolean(connection.lastLiveReport && connection.lastLiveReport.rows.length > 0);
    const nextDueMs = syncState?.nextSyncDueAt ? Date.parse(syncState.nextSyncDueAt) : 0;
    const isDue = !hasRows || !Number.isFinite(nextDueMs) || Date.now() >= nextDueMs;
    if (!isDue) return;

    autoSyncAttemptedRef.current = true;
    setAutoSyncing(true);
    void fetch(`/api/marcom/mcp/connections/${connection.id}/execute`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        organizationId,
        action: 'auto_sync_if_due',
        advertiserId: 'all',
        preset: '30d',
      }),
    })
      .then(async response => {
        const payload = await response.json().catch(() => ({})) as {
          ok?: boolean;
          skipped?: boolean;
          rows?: Array<Record<string, unknown>>;
          connection?: StoredMcpConnectionSummary;
          error?: string;
        };
        if (response.ok && payload.ok && payload.connection) {
          onUpdated(payload.connection);
          if (!payload.skipped) {
            setFeedback({
              tone: 'info',
              message: `Auto-synced ${payload.rows?.length ?? 0} live campaign(s) across authorized accounts.`,
            });
          }
        }
      })
      .catch(() => undefined)
      .finally(() => setAutoSyncing(false));
  }, [canOperate, connection.id, connection.status, connection.syncState, connection.lastLiveReport, organizationId, onUpdated]);

  async function runSync(action: 'discover_accounts' | 'sync_now') {
    if (!canOperate) return;
    setBusyAction(action);
    setFeedback(null);
    try {
      const response = await fetch(`/api/marcom/mcp/connections/${connection.id}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          action,
          ...(action === 'sync_now'
            ? {
                advertiserId: selectedAdvertiser || 'all',
                preset,
                ...(preset === 'custom' ? { from: fromDate, to: toDate } : {}),
              }
            : {}),
        }),
      });
      const payload = await response.json().catch(() => ({})) as {
        ok?: boolean;
        error?: string;
        tool?: string;
        accounts?: StoredMcpAccount[];
        rows?: Array<Record<string, unknown>>;
        totals?: { accountsWithData?: number; accountsQueried?: number };
        connection?: StoredMcpConnectionSummary;
      };
      if (!response.ok || !payload.ok) {
        setFeedback({ tone: 'error', message: payload.error ?? 'Live MCP sync failed.' });
        return;
      }
      if (payload.connection) {
        onUpdated(payload.connection);
      }
      if (action === 'discover_accounts') {
        const list = payload.accounts ?? [];
        setFeedback({
          tone: 'info',
          message: list.length > 0
            ? `Discovered ${list.length} authorized account(s) via ${payload.tool}.`
            : `Connected via ${payload.tool}, but 0 ad accounts were returned for this login.`,
        });
      } else {
        const rows = payload.rows ?? [];
        const withData = payload.totals?.accountsWithData ?? 0;
        const queried = payload.totals?.accountsQueried ?? 1;
        setFeedback({
          tone: 'info',
          message: rows.length > 0
            ? `Synced ${rows.length} live campaign(s) across ${withData}/${queried} active account(s).`
            : `Sync succeeded across ${queried} account(s), with 0 spend in this date range. Try 90D or Lifetime.`,
        });
      }
    } catch {
      setFeedback({ tone: 'error', message: 'Could not reach live MCP sync endpoint.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function saveSyncInterval(nextMinutes: number) {
    setIntervalMinutes(nextMinutes);
    try {
      const response = await fetch(`/api/marcom/mcp/connections/${connection.id}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          action: 'update_sync_config',
          autoSyncOnConnect: true,
          intervalMinutes: nextMinutes,
        }),
      });
      const payload = await response.json().catch(() => ({})) as { connection?: StoredMcpConnectionSummary };
      if (response.ok && payload.connection) onUpdated(payload.connection);
    } catch {
      // Non-fatal preference persistence
    }
  }

  async function runTest() {
    setBusyAction('test');
    setFeedback(null);
    try {
      const response = await fetch(`/api/marcom/mcp/connections/${connection.id}/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId }),
      });
      const payload = await response.json().catch(() => ({})) as {
        verified?: boolean;
        tools?: string[];
        connection?: StoredMcpConnectionSummary;
        error?: string;
      };
      if (payload.connection) onUpdated(payload.connection);
      setFeedback(payload.verified
        ? { tone: 'info', message: `Connection healthy (${payload.tools?.length ?? 0} read-only tools active).` }
        : { tone: 'error', message: payload.error ?? 'Connection check failed.' });
    } catch {
      setFeedback({ tone: 'error', message: 'Could not reach MCP test endpoint.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function runRemove() {
    setBusyAction('delete');
    try {
      const response = await fetch('/api/marcom/mcp/connections', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId, connectionId: connection.id, confirmed: true }),
      });
      if (response.ok) {
        onRemoved(connection.id);
      } else {
        setFeedback({ tone: 'error', message: 'Could not remove this connection.' });
      }
    } finally {
      setBusyAction(null);
    }
  }

  const hasStructuredCampaignRows = liveRows.length > 0 && ('campaign_name' in liveRows[0]! || 'spend' in liveRows[0]!);

  return (
    <article className="saas-conn-card" data-live-mcp-card={connection.id}>
      <div className="saas-conn-head">
        <div className="saas-conn-title">
          <div className="saas-platform-badge" aria-hidden="true">
            <ProviderLogo name={connection.platform} />
          </div>
          <div>
            <strong style={{ fontSize: '1rem' }}>{connection.label}</strong>
            <div className="saas-pill-row">
              <span className={`saas-pill ${connection.status === 'connected' ? 'live' : 'warn'}`}>
                {autoSyncing ? '↻ Auto-syncing…' : connection.status === 'connected' ? '● Live connected' : '● Needs attention'}
              </span>
              <span className="saas-pill">{platformTitle(connection.platform)}</span>
              <span className="saas-pill">{connection.authProfileLabel}</span>
              <span className="saas-pill accent">
                {intervalMinutes > 0 ? `Auto-sync: every ${intervalMinutes}m` : 'Sync: Manual only'}
              </span>
              {connection.syncState?.postgresPersisted ? (
                <span className="saas-pill live">● Synced to PostgreSQL</span>
              ) : null}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <Button
            type="button"
            className="button small"
            pending={busyAction === 'sync_now' || autoSyncing}
            pendingLabel="Syncing…"
            disabled={!canOperate || busyAction !== null}
            onClick={() => void runSync('sync_now')}
          >
            Sync live data now
          </Button>
          <Button
            type="button"
            className="button secondary small"
            pending={busyAction === 'test'}
            pendingLabel="Testing…"
            disabled={busyAction !== null}
            onClick={() => void runTest()}
          >
            Test health
          </Button>
          {canManage ? (
            confirmRemove ? (
              <>
                <Button
                  type="button"
                  className="button small"
                  pending={busyAction === 'delete'}
                  pendingLabel="Removing…"
                  onClick={() => void runRemove()}
                >
                  Confirm disconnect
                </Button>
                <Button type="button" className="button secondary small" onClick={() => setConfirmRemove(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button type="button" className="button secondary small" onClick={() => setConfirmRemove(true)}>
                Disconnect
              </Button>
            )
          ) : null}
        </div>
      </div>

      {/* 3-Step Guided Post-Connect Workflow */}
      <div className="saas-steps">
        <div className="saas-step" data-done={step1Done}>
          <div className="saas-step-head">
            <span className="saas-step-num">{step1Done ? '✓' : '1'}</span>
            <span className="saas-step-title">Authorized accounts</span>
          </div>
          <p className="saas-step-desc">
            {step1Done
              ? `${accounts.length} account(s) discovered (${enabledCount || accounts.length} active). Sync all accounts at once or filter one.`
              : 'Automatically discovers authorized ad accounts on connect.'}
          </p>
          {accounts.length > 0 ? (
            <select
              className="control-input"
              aria-label="Select authorized account scope"
              value={selectedAdvertiser}
              onChange={event => setSelectedAdvertiser(event.target.value)}
            >
              <option value="all">
                All enabled accounts ({enabledCount || accounts.length})
              </option>
              {accounts.map(acc => {
                const bmPrefix = acc.businessName ? `[${acc.businessName}] ` : '';
                const spendLabel = typeof acc.spend === 'number'
                  ? ` · ${formatMoney(acc.spend, acc.currency ?? currency)}`
                  : '';
                const statusSuffix = acc.mcpEnabled === false && typeof acc.spend === 'number'
                  ? ' [Graph API v27.0]'
                  : acc.mcpEnabled === false
                    ? ' [Ads MCP not enabled]'
                    : acc.queryable === false
                      ? ' [Not queryable]'
                      : acc.status && acc.status !== 'STATUS_ENABLE' && acc.status !== 'ACTIVE'
                        ? ` [${acc.status}]`
                        : '';
                return (
                  <option key={acc.id} value={acc.id}>
                    {bmPrefix}{acc.name}{spendLabel}{statusSuffix}
                  </option>
                );
              })}
            </select>
          ) : null}
          <div>
            <Button
              type="button"
              className={`button small ${step1Done ? 'secondary' : ''}`}
              pending={busyAction === 'discover_accounts'}
              pendingLabel="Discovering…"
              disabled={!canOperate || busyAction !== null}
              onClick={() => void runSync('discover_accounts')}
            >
              {step1Done ? 'Refresh accounts' : 'Discover ad accounts'}
            </Button>
          </div>
        </div>

        <div className="saas-step" data-done={step2Done}>
          <div className="saas-step-head">
            <span className="saas-step-num">{step2Done ? '✓' : '2'}</span>
            <span className="saas-step-title">Sync schedule &amp; window</span>
          </div>
          <p className="saas-step-desc">
            Runs automatically on connect &amp; refreshes on schedule. Choose a window to pull immediately:
          </p>
          <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }} role="group" aria-label="Date range preset">
            {PRESET_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                className={`button small ${preset === opt.id ? '' : 'secondary'}`}
                onClick={() => setPreset(opt.id)}
                disabled={busyAction !== null}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {preset === 'custom' ? (
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <input
                className="control-input"
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={e => setFromDate(e.target.value)}
                style={{ flex: '1 1 7.5rem', minWidth: 0 }}
              />
              <input
                className="control-input"
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={e => setToDate(e.target.value)}
                style={{ flex: '1 1 7.5rem', minWidth: 0 }}
              />
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="control-input"
              aria-label="Auto-sync cadence"
              value={String(intervalMinutes)}
              onChange={e => void saveSyncInterval(Number(e.target.value))}
              style={{ flex: '1 1 9rem' }}
            >
              <option value="15">Auto-refresh every 15m</option>
              <option value="60">Auto-refresh every 60m</option>
              <option value="360">Auto-refresh every 6h</option>
              <option value="0">Manual sync only</option>
            </select>
            <Button
              type="button"
              className={`button small ${step1Done && !step2Done ? '' : 'secondary'}`}
              pending={busyAction === 'sync_now'}
              pendingLabel="Syncing…"
              disabled={!canOperate || busyAction !== null}
              onClick={() => void runSync('sync_now')}
            >
              Sync now
            </Button>
          </div>
        </div>

        <div className="saas-step" data-done={step2Done}>
          <div className="saas-step-head">
            <span className="saas-step-num">{step2Done ? '✓' : '3'}</span>
            <span className="saas-step-title">View &amp; analyze</span>
          </div>
          <p className="saas-step-desc">
            {connection.syncState?.lastSyncAt
              ? `Last synced ${formatUtcTimestamp(connection.syncState.lastSyncAt)} (${connection.syncState.rowsSynced} campaigns).`
              : 'Synced live performance appears automatically in Overview and Campaign Explorer.'}
          </p>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: 'auto' }}>
            <Link className="button small" href="/dashboard/marcom/explorer">
              Open Ads Explorer →
            </Link>
            <Link className="button secondary small" href="/dashboard/marcom/sync">
              Data Sync
            </Link>
          </div>
        </div>
      </div>

      {feedback ? (
        <div style={{ padding: '0 1.25rem 1rem' }}>
          <Notice tone={feedback.tone}>{feedback.message}</Notice>
        </div>
      ) : null}

      {/* Live Totals KPI Strip */}
      {totals ? (
        <div style={{ padding: '0 1.25rem 1rem' }}>
          <div className="metrics" aria-label="Live synced totals">
            <div className="metric">
              <div className="metric-label">Live Spend</div>
              <div className="metric-value">{formatMoney(totals.spend, currency)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Impressions</div>
              <div className="metric-value">{formatNumber(totals.impressions)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Clicks</div>
              <div className="metric-value">{formatNumber(totals.clicks)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Conversions</div>
              <div className="metric-value">{formatNumber(totals.conversions)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">CTR</div>
              <div className="metric-value">{formatPercent(totals.ctr)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Avg CPA</div>
              <div className="metric-value">{formatMoney(totals.cpa, currency)}</div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Top Synced Campaigns Preview Table */}
      {liveRows.length > 0 ? (
        <div style={{ padding: '0 1.25rem 1.15rem' }} className="stack">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.85rem' }}>
              {liveSnapshot?.advertiserLabel ?? liveSnapshot?.advertiserId ?? 'Live Campaigns'} · {liveSnapshot?.from} → {liveSnapshot?.to}
            </strong>
            <span className="saas-pill live">● Verified live · {liveRows.length} campaign(s)</span>
          </div>
          <div style={{ overflowX: 'auto', border: '1px solid var(--line-soft)', borderRadius: '0.55rem' }}>
            {hasStructuredCampaignRows ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Campaign</th>
                    <th>Spend</th>
                    <th>Impressions</th>
                    <th>Clicks</th>
                    <th>CTR</th>
                    <th>Conversions</th>
                    <th>CPA</th>
                  </tr>
                </thead>
                <tbody>
                  {liveRows.slice(0, 12).map((row, idx) => (
                    <tr key={`${String(row.campaign_id ?? idx)}:${idx}`}>
                      <td>{String(row.account_name ?? row.advertiser_id ?? '—')}</td>
                      <td>
                        <strong style={{ fontWeight: 550 }}>{String(row.campaign_name ?? row.campaign_id ?? 'Unnamed')}</strong>
                      </td>
                      <td>{formatMoney(row.spend, String(row.currency ?? currency))}</td>
                      <td>{formatNumber(row.impressions)}</td>
                      <td>{formatNumber(row.clicks)}</td>
                      <td>{formatPercent(row.ctr)}</td>
                      <td>{formatNumber(row.conversion ?? row.conversions)}</td>
                      <td>{formatMoney(row.cost_per_conversion, String(row.currency ?? currency))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    {[...new Set(liveRows.flatMap(r => Object.keys(r)))].slice(0, 8).map(col => <th key={col}>{col}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {liveRows.slice(0, 12).map((row, idx) => (
                    <tr key={idx}>
                      {[...new Set(liveRows.flatMap(r => Object.keys(r)))].slice(0, 8).map(col => (
                        <td key={col}>{row[col] == null ? '—' : String(row[col])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : null}

      <details style={{ borderTop: '1px solid var(--line-soft)', padding: '0.7rem 1.25rem', background: '#fbfbfc' }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 550 }}>
          Connection details, sync schedule &amp; {connection.discoveredTools.length} read-only MCP tools
        </summary>
        <div className="stack" style={{ marginTop: '0.65rem' }}>
          <dl className="detail-list">
            <dt>Endpoint</dt>
            <dd><code>{connection.endpointUrl}</code></dd>
            <dt>Last sync</dt>
            <dd>
              {formatUtcTimestamp(connection.syncState?.lastSyncAt)}
              {connection.syncState?.lastSyncTrigger ? ` (${connection.syncState.lastSyncTrigger})` : ''}
              {connection.syncState?.lastSyncMessage ? ` · ${connection.syncState.lastSyncMessage}` : ''}
            </dd>
            <dt>Next auto-sync</dt>
            <dd>{intervalMinutes > 0 ? formatUtcTimestamp(connection.syncState?.nextSyncDueAt) : 'Manual sync only'}</dd>
            <dt>Token expiry</dt>
            <dd>{connection.expiresAt ? `${formatUtcTimestamp(connection.expiresAt)} (auto-refreshes via stored refresh token)` : connection.tokenLifespan}</dd>
            <dt>Read-only tools</dt>
            <dd><code>{connection.discoveredTools.join(', ') || 'None'}</code></dd>
          </dl>
        </div>
      </details>
    </article>
  );
}

function ConnectPlatformModal({
  organizationId,
  initialPlatform,
  oauthAvailability,
  onClose,
  onSavedMcp,
}: {
  organizationId: string;
  initialPlatform: PlatformFamilyId;
  oauthAvailability: Record<string, boolean>;
  onClose: () => void;
  onSavedMcp: (connection: StoredMcpConnectionSummary) => void;
}) {
  const router = useRouter();
  const [platformId, setPlatformId] = useState<PlatformFamilyId>(initialPlatform);
  const methodsForPlatform = CONNECTION_METHOD_CATALOG.filter(m => m.platform === platformId);
  const [methodId, setMethodId] = useState<string>(methodsForPlatform[0]!.id);
  const currentMethod = methodsForPlatform.find(m => m.id === methodId) ?? methodsForPlatform[0]!;
  const [authId, setAuthId] = useState<string>(currentMethod.authOptions[0]!.id);
  const currentAuth = currentMethod.authOptions.find(a => a.id === authId) ?? currentMethod.authOptions[0]!;
  const [fieldValues, setFieldValues] = useState<Record<string, string | boolean>>(() => buildDefaults(currentAuth.fields));
  const [verifyNow, setVerifyNow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);

  function selectPlatform(next: PlatformFamilyId) {
    setPlatformId(next);
    const nextMethods = CONNECTION_METHOD_CATALOG.filter(m => m.platform === next);
    const m = nextMethods[0]!;
    setMethodId(m.id);
    const a = m.authOptions[0]!;
    setAuthId(a.id);
    setFieldValues(buildDefaults(a.fields));
    setFeedback(null);
  }

  function selectMethod(nextMethodId: string) {
    setMethodId(nextMethodId);
    const m = methodsForPlatform.find(item => item.id === nextMethodId) ?? methodsForPlatform[0]!;
    const a = m.authOptions[0]!;
    setAuthId(a.id);
    setFieldValues(buildDefaults(a.fields));
    setFeedback(null);
  }

  function selectAuth(nextAuthId: string) {
    setAuthId(nextAuthId);
    const a = currentMethod.authOptions.find(item => item.id === nextAuthId) ?? currentMethod.authOptions[0]!;
    setFieldValues(buildDefaults(a.fields));
    setFeedback(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (currentAuth.handler === 'navigate') {
      onClose();
      router.push(currentAuth.navigateHref ?? '/dashboard/marcom');
      return;
    }

    if (currentAuth.handler === 'adport_oauth') {
      const providerKey = currentMethod.providerKey;
      if (!oauthAvailability[providerKey]) {
        const hint = providerKey === 'meta'
          ? 'META_APP_ID, META_APP_SECRET, META_LOGIN_CONFIG_ID'
          : providerKey === 'tiktok'
            ? 'TIKTOK_APP_ID, TIKTOK_APP_SECRET'
            : 'GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET';
        setFeedback({
          tone: 'error',
          message: `Server OAuth app is not configured yet (${hint}). Switch to an Access Token or Official MCP option above.`,
        });
        return;
      }
      window.location.href = `/api/oauth/${providerKey}/start?organization_id=${encodeURIComponent(organizationId)}&return_to=${encodeURIComponent('/dashboard/connections')}`;
      return;
    }

    setBusy(true);
    try {
      if (currentAuth.handler === 'direct_ads_token') {
        const providerKey = currentMethod.providerKey;
        const payload: Record<string, unknown> = {
          organization_id: organizationId,
          access_token: String(fieldValues.access_token ?? '').trim(),
          return_to: '/dashboard/connections',
        };
        if (providerKey === 'meta') {
          const appId = String(fieldValues.app_id ?? '').trim();
          const appSecret = String(fieldValues.app_secret ?? '').trim();
          if (appId) payload.app_id = appId;
          if (appSecret) payload.app_secret = appSecret;
        } else if (providerKey === 'tiktok') {
          const appId = String(fieldValues.app_id ?? '').trim();
          const secret = String(fieldValues.secret ?? '').trim();
          if (appId) payload.app_id = appId;
          if (secret) payload.secret = secret;
          if (fieldValues.sandbox === true) payload.sandbox = true;
        }
        const response = await fetch(`/api/connections/${providerKey}/direct`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const result = await response.json().catch(() => ({})) as { redirect?: string; error?: string };
        if (!response.ok || !result.redirect) {
          setFeedback({ tone: 'error', message: result.error ?? 'Token verification failed.' });
          return;
        }
        onClose();
        router.push(result.redirect);
        return;
      }

      if (currentAuth.handler === 'mcp_token_connect') {
        const response = await fetch('/api/marcom/mcp/connections', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            organizationId,
            connectorId: currentMethod.id,
            authProfileId: currentAuth.id,
            label: String(fieldValues.label ?? currentMethod.label).trim(),
            endpointUrl: String(fieldValues.endpoint_url ?? currentMethod.defaultEndpoint ?? '').trim(),
            ...(String(fieldValues.access_token ?? '').trim() ? { accessToken: String(fieldValues.access_token).trim() } : {}),
            verifyNow,
          }),
        });
        const result = await response.json().catch(() => ({})) as { connection?: StoredMcpConnectionSummary; error?: string };
        if (!response.ok || !result.connection) {
          setFeedback({ tone: 'error', message: result.error ?? 'Could not save MCP connection.' });
          return;
        }
        onSavedMcp(result.connection);
        onClose();
        router.refresh();
        return;
      }

      if (currentAuth.handler === 'mcp_oauth_pkce') {
        const response = await fetch('/api/marcom/mcp/oauth/start', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            organizationId,
            connectorId: currentMethod.id,
            authProfileId: currentAuth.id,
            label: String(fieldValues.label ?? currentMethod.label).trim(),
            endpointUrl: String(fieldValues.endpoint_url ?? currentMethod.defaultEndpoint ?? '').trim(),
            ...(String(fieldValues.client_id ?? '').trim() ? { clientId: String(fieldValues.client_id).trim() } : {}),
            ...(String(fieldValues.client_secret ?? '').trim() ? { clientSecret: String(fieldValues.client_secret).trim() } : {}),
          }),
        });
        const result = await response.json().catch(() => ({})) as { authorizationUrl?: string; error?: string };
        if (!response.ok || !result.authorizationUrl) {
          setFeedback({ tone: 'error', message: result.error ?? 'Unable to start Official MCP OAuth.' });
          return;
        }
        window.location.href = result.authorizationUrl;
      }
    } catch {
      setFeedback({ tone: 'error', message: 'Connection request failed. Check your network and retry.' });
    } finally {
      setBusy(false);
    }
  }

  const submitLabel = currentAuth.handler === 'navigate'
    ? currentAuth.label
    : currentAuth.handler === 'adport_oauth'
      ? `Continue with OAuth`
      : currentAuth.handler === 'mcp_oauth_pkce'
        ? `Authorize with ${platformTitle(platformId)}`
        : currentAuth.handler === 'mcp_token_connect'
          ? (verifyNow ? 'Verify & connect' : 'Save connection')
          : 'Verify & select ad accounts';

  return (
    <Dialog title={`Connect ${platformTitle(platformId)}`} onClose={() => { if (!busy) onClose(); }}>
      <div className="stack" style={{ gap: '1rem' }}>
        {/* Step 1: Platform picker (V5.0 active scope: Meta Ads & TikTok Ads) */}
        <div className="stack" style={{ gap: '0.4rem' }}>
          <span className="field-label">1. Platform</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {V5_ACTIVE_PLATFORMS.map(p => (
              <button
                key={p.id}
                type="button"
                className={`button small ${p.id === platformId ? '' : 'secondary'}`}
                onClick={() => selectPlatform(p.id)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <span className="saas-platform-badge-sm" aria-hidden="true"><ProviderLogo name={p.id} /></span>
                {p.shortLabel}
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: Method cards */}
        <div className="stack" style={{ gap: '0.4rem' }}>
          <span className="field-label">2. Connection method</span>
          <div className="stack" style={{ gap: '0.45rem' }} role="radiogroup" aria-label="Connection method">
            {methodsForPlatform.map(method => {
              const selected = method.id === currentMethod.id;
              return (
                <button
                  key={method.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className="saas-method-option"
                  onClick={() => selectMethod(method.id)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <strong style={{ fontSize: '0.875rem' }}>{method.label}</strong>
                    <span className="saas-pill">{method.integrationType.toUpperCase()}</span>
                  </div>
                  <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>{method.summary}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Auth profile + dynamic form */}
        <div className="stack" style={{ gap: '0.55rem' }}>
          <span className="field-label">3. Authentication method</span>
          {currentMethod.authOptions.length > 1 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {currentMethod.authOptions.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  className={`button small ${opt.id === currentAuth.id ? '' : 'secondary'}`}
                  onClick={() => selectAuth(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}

          <p className="field-hint" style={{ margin: 0 }}>{currentAuth.summary}</p>
          {currentAuth.clientToMcpAuth ? (
            <div style={{ fontSize: '0.76rem', color: 'var(--muted)', padding: '0.55rem 0.7rem', borderRadius: '0.5rem', background: '#f6f7f9' }}>
              <div><strong>Client → MCP:</strong> {currentAuth.clientToMcpAuth}</div>
              {currentAuth.mcpToProviderAuth ? <div><strong>MCP → Provider:</strong> {currentAuth.mcpToProviderAuth}</div> : null}
            </div>
          ) : null}

          <form className="stack" onSubmit={handleSubmit} autoComplete="off">
            {currentAuth.fields.map(field => {
              if (field.type === 'checkbox') {
                return (
                  <label key={field.name} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(fieldValues[field.name])}
                      disabled={busy}
                      onChange={e => setFieldValues(prev => ({ ...prev, [field.name]: e.target.checked }))}
                    />
                    <span className="field-hint">{field.label}</span>
                  </label>
                );
              }
              if (field.type === 'select' && field.options) {
                return (
                  <label key={field.name} className="field">
                    <span className="field-label">{field.label}</span>
                    <select
                      className="control-input"
                      name={field.name}
                      value={String(fieldValues[field.name] ?? field.defaultValue ?? '')}
                      disabled={busy}
                      onChange={e => setFieldValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                    >
                      {field.options.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                    </select>
                  </label>
                );
              }
              return (
                <label key={`${currentMethod.id}:${currentAuth.id}:${field.name}`} className="field">
                  <span className="field-label">{field.label}</span>
                  <Input
                    name={field.name}
                    type={field.type}
                    required={Boolean(field.required)}
                    placeholder={field.placeholder}
                    value={String(fieldValues[field.name] ?? '')}
                    autoComplete={field.type === 'password' ? 'new-password' : 'off'}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    spellCheck={false}
                    disabled={busy}
                    onChange={e => setFieldValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                  />
                  {field.hint ? <span className="field-hint">{field.hint}</span> : null}
                </label>
              );
            })}

            {currentAuth.handler === 'mcp_token_connect' ? (
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={verifyNow}
                  disabled={busy}
                  onChange={e => setVerifyNow(e.target.checked)}
                />
                <span className="field-hint">Verify MCP handshake &amp; discover read-only tools immediately</span>
              </label>
            ) : null}

            {feedback ? <Notice tone={feedback.tone}>{feedback.message}</Notice> : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.35rem' }}>
              <Button type="button" className="button secondary" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" className="button" pending={busy} pendingLabel="Connecting…">
                {submitLabel}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </Dialog>
  );
}

export function ConnectionHub({
  organizationId,
  projectName,
  canManage,
  canOperate,
  oauthProviders,
  nativeConnections,
  initialMcpConnections,
  engineHealth,
  engineReady,
  analyticsOrigin,
  directActionsEnabled,
  envMcpEndpoints,
  officialMcpMethods,
  zaloCatalog,
}: Props) {
  const [mcpConnections, setMcpConnections] = useState<StoredMcpConnectionSummary[]>(
    initialMcpConnections.filter(c => c.platform === 'meta_ads' || c.platform === 'tiktok_ads'),
  );
  const activeNativeConnections = nativeConnections.filter(c => c.provider === 'meta' || c.provider === 'tiktok');
  const totalLiveCount = mcpConnections.length + activeNativeConnections.length;
  const [tab, setTab] = useState<HubTab>(totalLiveCount > 0 ? 'active' : 'catalog');
  const [modalPlatform, setModalPlatform] = useState<PlatformFamilyId | null>(null);

  const oauthMap = Object.fromEntries(oauthProviders.map(item => [item.id, item.available]));
  const totalAccountsDiscovered = mcpConnections.reduce((sum, c) => sum + (c.discoveredAccounts?.length ?? 0), 0);
  const enabledAccountsCount = mcpConnections.reduce(
    (sum, c) => sum + (c.discoveredAccounts ?? []).filter(a => (!a.status || a.status === 'STATUS_ENABLE' || a.status === 'ACTIVE') && a.mcpEnabled !== false && a.queryable !== false).length,
    0,
  );
  const persistedCount = mcpConnections.filter(c => c.syncState?.postgresPersisted).length;

  function openConnectModal(platform: PlatformFamilyId = 'meta_ads') {
    setModalPlatform(platform);
  }

  return (
    <div className="stack">
      {/* Clean V5.0 Two-Platform Header */}
      <div className="saas-header">
        <div>
          <h1>Connections</h1>
          <p>Connect Meta Ads and TikTok Ads via Official MCP, Native API/OAuth, or Direct Access Token.</p>
        </div>
        {canManage ? (
          <Button type="button" className="button" onClick={() => openConnectModal('meta_ads')}>
            + Connect platform
          </Button>
        ) : null}
      </div>

      {/* 4-Tile Overview Strip */}
      <div className="saas-stats" aria-label="Connection overview">
        <div className="saas-stat">
          <div className="saas-stat-label">Live connections</div>
          <div className="saas-stat-value">{totalLiveCount}</div>
          <div className="saas-stat-sub">
            {mcpConnections.length > 0 ? `${mcpConnections.length} MCP` : 'None yet'}
            {activeNativeConnections.length > 0 ? ` · ${activeNativeConnections.length} Native` : ''}
          </div>
        </div>
        <div className="saas-stat">
          <div className="saas-stat-label">Authorized ad accounts</div>
          <div className="saas-stat-value">{totalAccountsDiscovered}</div>
          <div className="saas-stat-sub">
            {enabledAccountsCount > 0 ? `${enabledAccountsCount} active & queryable` : 'Run discovery on a live connection'}
          </div>
        </div>
        <div className="saas-stat">
          <div className="saas-stat-label">Active platforms</div>
          <div className="saas-stat-value">2</div>
          <div className="saas-stat-sub">Meta Ads &amp; TikTok Ads</div>
        </div>
        <div className="saas-stat">
          <div className="saas-stat-label">PostgreSQL persistence</div>
          <div className="saas-stat-value">{engineReady ? `${persistedCount}/${mcpConnections.length}` : 'Offline'}</div>
          <div className="saas-stat-sub">
            <Link href="/dashboard/marcom/sync">View Data Sync &amp; coverage →</Link>
          </div>
        </div>
      </div>

      {/* Clean 2-Tab Navigation (Active connections | Add Platform) */}
      <div className="saas-tabs" role="tablist" aria-label="Connection views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'active'}
          className="saas-tab"
          onClick={() => setTab('active')}
        >
          Active connections
          <span className="saas-tab-count">{totalLiveCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'catalog'}
          className="saas-tab"
          onClick={() => setTab('catalog')}
        >
          Connection methods
          <span className="saas-tab-count">{V5_ACTIVE_PLATFORMS.length}</span>
        </button>
      </div>

      {/* TAB 1: ACTIVE CONNECTIONS */}
      {tab === 'active' ? (
        <section className="stack" aria-label="Active connections">
          {mcpConnections.length === 0 && activeNativeConnections.length === 0 ? (
            <div className="saas-empty">
              <h3>No advertising platforms connected yet</h3>
              <p>
                Connect Meta Ads or TikTok Ads to discover ad accounts and synchronize historical performance into PostgreSQL.
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Button type="button" className="button" onClick={() => openConnectModal('meta_ads')}>
                  Connect Meta Ads
                </Button>
                <Button type="button" className="button secondary" onClick={() => openConnectModal('tiktok_ads')}>
                  Connect TikTok Ads
                </Button>
              </div>
            </div>
          ) : (
            <>
              {mcpConnections.map(conn => (
                <LiveMcpWorkspaceCard
                  key={conn.id}
                  organizationId={organizationId}
                  canManage={canManage}
                  canOperate={canOperate}
                  connection={conn}
                  onUpdated={next => setMcpConnections(prev => prev.map(item => (item.id === next.id ? next : item)))}
                  onRemoved={id => setMcpConnections(prev => prev.filter(item => item.id !== id))}
                />
              ))}

              {activeNativeConnections.length > 0 ? (
                <div className="card">
                  <div className="card-head">
                    <h2>Native API &amp; OAuth Connections</h2>
                    <span className="card-note">{activeNativeConnections.length} connected</span>
                  </div>
                  <div className="card-body">
                    <ProviderConnections
                      organizationId={organizationId}
                      projectName={projectName}
                      canManage={canManage}
                      connections={activeNativeConnections}
                      oauthProviders={oauthProviders.filter(p => activeNativeConnections.some(c => c.provider === p.id))}
                    />
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* TAB 2: TWO-PLATFORM CONNECTION CATALOG */}
      {tab === 'catalog' ? (
        <section aria-label="Platform catalog">
          <div className="saas-catalog-grid">
            {V5_ACTIVE_PLATFORMS.map(family => {
              const methods = CONNECTION_METHOD_CATALOG.filter(m => m.platform === family.id);
              const liveCount = mcpConnections.filter(c => c.platform === family.id).length;
              return (
                <article key={family.id} className="saas-catalog-card" data-catalog-platform={family.id}>
                  <div className="stack" style={{ gap: '0.65rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <div className="saas-platform-badge" aria-hidden="true">
                          <ProviderLogo name={family.id} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.975rem' }}>{family.label}</strong>
                          <div style={{ marginTop: '0.15rem' }}>
                            {liveCount > 0 ? (
                              <span className="saas-pill live">● {liveCount} connected</span>
                            ) : (
                              <span className={`saas-pill ${family.badge === 'Primary' ? 'accent' : ''}`}>{family.badge}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.825rem', color: 'var(--muted)', lineHeight: 1.45 }}>
                      {family.description}
                    </p>
                    <div className="saas-pill-row">
                      {methods.slice(0, 3).map(m => (
                        <span key={m.id} className="saas-pill">{m.label.replace(/Official |Self-hosted \/ |Third-party /g, '')}</span>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.5rem', borderTop: '1px solid var(--line-soft)' }}>
                    <span style={{ fontSize: '0.76rem', color: 'var(--faint)' }}>{methods.length} method(s)</span>
                    <Button
                      type="button"
                      className={`button small ${liveCount > 0 ? 'secondary' : ''}`}
                      onClick={() => openConnectModal(family.id)}
                    >
                      {liveCount > 0 ? 'Add connection' : 'Connect'}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* TAB 3: FIXTURE SANDBOX & LEGACY DATA ENGINE TOOLS */}
      {tab === 'sandbox' ? (
        <section className="stack" aria-label="Fixture sandbox and legacy engine tools">
          <Notice tone="info">
            This tab contains the synthetic fixture Data Engine sandbox, Commerce SDK profiles (Shopee, TikTok Shop, KiotViet), Zalo channels, and legacy Adport OAuth settings — kept separate from your live Connections view.
          </Notice>
          <MarcomAdsOperations
            organizationId={organizationId}
            canManage={canManage}
            canOperate={canOperate}
            health={engineHealth}
            engineReady={engineReady}
          />
          <CommerceProviderCatalog
            organizationId={organizationId}
            canManage={canManage}
            canOperate={canOperate}
            health={engineHealth}
            analyticsOrigin={analyticsOrigin}
            directActionsEnabled={directActionsEnabled}
          />
          <ZaloChannelCatalog
            organizationId={organizationId}
            canManage={canManage}
            canOperate={canOperate}
            catalog={zaloCatalog}
          />
          <ProviderConnections
            organizationId={organizationId}
            projectName={projectName}
            canManage={canManage}
            connections={nativeConnections}
            oauthProviders={oauthProviders}
          />
          <McpProviderCatalog
            organizationId={organizationId}
            canOperate={canOperate}
            endpoints={envMcpEndpoints}
            officialMethods={officialMcpMethods}
          />
        </section>
      ) : null}

      {modalPlatform ? (
        <ConnectPlatformModal
          organizationId={organizationId}
          initialPlatform={modalPlatform}
          oauthAvailability={oauthMap}
          onClose={() => setModalPlatform(null)}
          onSavedMcp={saved => {
            setMcpConnections(prev => [saved, ...prev.filter(item => item.id !== saved.id)]);
            setTab('active');
          }}
        />
      ) : null}
    </div>
  );
}
