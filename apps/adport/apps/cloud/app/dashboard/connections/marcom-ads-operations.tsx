'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/controls';
import { Notice } from '@/components/feedback';
import type {
  MarcomConnectionEntry,
  MarcomConnectionHealth,
  MarcomEngineActionResult,
  MarcomEngineOperation,
  MarcomEngineProvider,
} from '@/lib/marcom-analytics';
import { isExpiredConnection, isRevokedConnection, isVerifiedLiveAsset } from './commerce-health';

type Props = {
  organizationId: string;
  canManage: boolean;
  canOperate: boolean;
  health: MarcomConnectionHealth | null;
  engineReady: boolean;
  nowMs?: number;
};

type CardState = {
  busy: MarcomEngineOperation | null;
  error: string | null;
  result: MarcomEngineActionResult | null;
  selectedAssetId: string;
  confirmDisconnect: boolean;
};

const ADS_PROVIDER_META: Array<{ id: MarcomEngineProvider; name: string; priority: string; liveEnv: string[] }> = [
  {
    id: 'meta',
    name: 'Meta Ads',
    priority: 'Primary',
    liveEnv: ['META_APP_ID', 'META_APP_SECRET', 'META_LOGIN_CONFIG_ID'],
  },
  {
    id: 'tiktok',
    name: 'TikTok Ads',
    priority: 'Primary',
    liveEnv: ['TIKTOK_APP_ID', 'TIKTOK_APP_SECRET'],
  },
  {
    id: 'google',
    name: 'Google Ads',
    priority: 'Available',
    liveEnv: ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_DEVELOPER_TOKEN'],
  },
];

function provenanceLabel(asset: MarcomConnectionEntry['assets'][number], nowMs: number): string {
  if (asset.source_type === 'provider_fixture') return 'Provider fixture';
  if (asset.source_type === 'live') {
    return isVerifiedLiveAsset(asset, nowMs) ? 'Verified live' : 'Live verification pending';
  }
  return asset.source_type;
}

function summarizeSync(asset: MarcomConnectionEntry['assets'][number]): string {
  const syncs = asset.sync ?? [];
  if (!syncs.length) return 'No sync history yet';
  const failed = syncs.find(item => item.status === 'failed' || Boolean(item.error_category));
  if (failed) return `Sync error (${failed.error_category ?? 'unknown'})`;
  const lastSuccess = syncs
    .map(item => item.last_success_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  return lastSuccess ? `Last synced ${lastSuccess.replace('T', ' ').slice(0, 19)} UTC` : `${syncs.length} resource(s) tracked`;
}

function formatCell(value: unknown): string {
  if (value == null) return 'Unknown';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function AdsProviderOperationsCard({
  organizationId,
  canManage,
  canOperate,
  spec,
  connections,
  engineReady,
  nowMs,
}: {
  organizationId: string;
  canManage: boolean;
  canOperate: boolean;
  spec: (typeof ADS_PROVIDER_META)[number];
  connections: MarcomConnectionEntry[];
  engineReady: boolean;
  nowMs: number;
}) {
  const router = useRouter();
  const activeConnection = connections.find(
    item => item.status === 'active' && !isRevokedConnection(item) && !isExpiredConnection(item, nowMs),
  ) ?? connections[0] ?? null;

  const assets = activeConnection?.assets ?? [];
  const [state, setState] = useState<CardState>({
    busy: null,
    error: null,
    result: null,
    selectedAssetId: assets[0]?.asset_id ?? '',
    confirmDisconnect: false,
  });

  const selectedAsset = assets.find(asset => asset.asset_id === state.selectedAssetId) ?? assets[0] ?? null;
  const isFixture = selectedAsset?.source_type === 'provider_fixture';
  const isActive = Boolean(
    activeConnection
    && activeConnection.status === 'active'
    && !isRevokedConnection(activeConnection)
    && !isExpiredConnection(activeConnection, nowMs),
  );
  const canExecute = Boolean(canOperate && engineReady && isActive && activeConnection?.id && selectedAsset);

  async function runAction(operation: MarcomEngineOperation, confirmed?: boolean) {
    if (!canExecute || !activeConnection?.id || !selectedAsset) return;
    setState(prev => ({ ...prev, busy: operation, error: null }));
    try {
      const response = await fetch('/api/marcom/engine/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          provider: spec.id,
          connectionId: activeConnection.id,
          assetId: selectedAsset.asset_id,
          operation,
          ...(confirmed ? { confirmed: true } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({})) as MarcomEngineActionResult & { error?: string };
      if (!response.ok) {
        setState(prev => ({ ...prev, busy: null, error: payload.error ?? `${spec.name} operation failed.` }));
        return;
      }
      setState(prev => ({ ...prev, busy: null, result: payload, error: null, confirmDisconnect: false }));
      if (payload.reload || payload.synced) {
        router.refresh();
      }
    } catch {
      setState(prev => ({ ...prev, busy: null, error: `Could not reach ${spec.name} Data Engine endpoint.` }));
    }
  }

  const rows = state.result?.rows ?? [];
  const columns = rows.length ? [...new Set(rows.flatMap(row => Object.keys(row)))] : [];
  const statusLabel = !activeConnection
    ? 'Not provisioned in Data Engine'
    : isRevokedConnection(activeConnection)
      ? 'Revoked'
      : isExpiredConnection(activeConnection, nowMs)
        ? 'Expired'
        : selectedAsset
          ? `Active · ${provenanceLabel(selectedAsset, nowMs)}`
          : 'Active · No asset bound';

  return (
    <article
      className="card"
      aria-label={`${spec.name} Data Engine operations`}
      data-ads-engine-provider={spec.id}
    >
      <div className="card-head">
        <div>
          <h3>{spec.name}</h3>
          <p className="hint">{spec.priority} advertising connector · {statusLabel}</p>
        </div>
        <span className={`status ${isActive ? '' : 'warn'}`}>{statusLabel}</span>
      </div>
      <div className="card-body stack">
        {selectedAsset ? (
          <>
            <dl className="detail-list">
              <dt>Account / Asset</dt>
              <dd>
                {assets.length > 1 ? (
                  <select
                    className="control-input"
                    aria-label={`${spec.name} account`}
                    value={selectedAsset.asset_id}
                    onChange={event => setState(prev => ({ ...prev, selectedAssetId: event.target.value, result: null, error: null }))}
                  >
                    {assets.map(asset => (
                      <option key={asset.asset_id} value={asset.asset_id}>
                        {asset.asset_id} · {provenanceLabel(asset, nowMs)} ({asset.currency ?? 'VND'})
                      </option>
                    ))}
                  </select>
                ) : (
                  `${selectedAsset.asset_id} · ${selectedAsset.currency ?? 'VND'} · ${selectedAsset.source_timezone ?? 'Asia/Ho_Chi_Minh'}`
                )}
              </dd>
              <dt>Sync status</dt>
              <dd>{summarizeSync(selectedAsset)}</dd>
            </dl>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <Button
                type="button"
                className="button secondary small"
                pending={state.busy === 'discover'}
                pendingLabel="Discovering…"
                disabled={!canExecute || state.busy !== null}
                onClick={() => void runAction('discover')}
              >
                Discover account
              </Button>
              <Button
                type="button"
                className="button secondary small"
                pending={state.busy === 'test'}
                pendingLabel="Testing…"
                disabled={!canExecute || state.busy !== null}
                onClick={() => void runAction('test')}
              >
                Test connection
              </Button>
              <Button
                type="button"
                className="button secondary small"
                pending={state.busy === 'campaigns'}
                pendingLabel="Reading…"
                disabled={!canExecute || state.busy !== null}
                onClick={() => void runAction('campaigns')}
              >
                Read campaigns
              </Button>
              <Button
                type="button"
                className="button secondary small"
                pending={state.busy === 'performance'}
                pendingLabel="Reading…"
                disabled={!canExecute || state.busy !== null}
                onClick={() => void runAction('performance')}
              >
                Read daily performance
              </Button>
              <Button
                type="button"
                className="button small"
                pending={state.busy === 'fixture_sync' || state.busy === 'sync_ads'}
                pendingLabel="Syncing…"
                disabled={!canExecute || state.busy !== null}
                onClick={() => void runAction(isFixture ? 'fixture_sync' : 'sync_ads')}
              >
                Sync now
              </Button>
              {canManage && isActive ? (
                !state.confirmDisconnect ? (
                  <Button
                    type="button"
                    className="button secondary small"
                    disabled={state.busy !== null}
                    onClick={() => setState(prev => ({ ...prev, confirmDisconnect: true, error: null }))}
                  >
                    Disconnect
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      className="button small"
                      pending={state.busy === 'disconnect'}
                      pendingLabel="Disconnecting…"
                      disabled={state.busy !== null}
                      onClick={() => void runAction('disconnect', true)}
                    >
                      Confirm disconnect
                    </Button>
                    <Button
                      type="button"
                      className="button secondary small"
                      disabled={state.busy !== null}
                      onClick={() => setState(prev => ({ ...prev, confirmDisconnect: false }))}
                    >
                      Cancel
                    </Button>
                  </>
                )
              ) : null}
            </div>
          </>
        ) : (
          <p className="hint">
            No active {spec.name} asset is currently provisioned in MarCom Data Engine. Configure live server credentials ({spec.liveEnv.join(', ')}) or run the fixture workspace.
          </p>
        )}

        {state.error ? <Notice tone="error">{state.error}</Notice> : null}

        {state.result ? (
          <div className="stack" role="status" aria-live="polite">
            <p className="hint">
              {state.result.synced
                ? `${spec.name} sync completed (${state.result.provenance ?? 'Provider fixture'}). Dashboard data refreshed.`
                : [
                    state.result.provenance,
                    state.result.health ? `Health: ${state.result.health}` : null,
                    state.result.checkedAt ? `Checked: ${state.result.checkedAt}` : null,
                    rows.length ? `${rows.length} row(s)` : null,
                  ].filter(Boolean).join(' · ') || 'Operation completed.'}
            </p>
            {rows.length > 0 ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      {columns.map(col => <th key={col}>{col}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 12).map((row, index) => (
                      <tr key={index}>
                        {columns.map(col => <td key={col}>{formatCell(row[col])}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function MarcomAdsOperations({
  organizationId,
  canManage,
  canOperate,
  health,
  engineReady,
  nowMs = Date.now(),
}: Props) {
  const byProvider = (provider: MarcomEngineProvider) =>
    (health?.connections ?? []).filter(item => item.provider === provider);

  return (
    <section className="stack" aria-label="Advertising Data Engine operations and sync" style={{ marginTop: '1.5rem' }}>
      <div className="card-head" style={{ padding: 0 }}>
        <div>
          <h2>Meta &amp; TikTok Data Operations &amp; Sync</h2>
          <p className="hint">
            Discover accounts, test access, read campaigns and daily performance, and sync data directly into MarCom reporting.
          </p>
        </div>
      </div>

      {!engineReady ? (
        <Notice tone="info">
          MarCom Data Engine is not reachable right now. Start the unified product with <code>npm.cmd run product:start</code> to run direct reads and synchronization.
        </Notice>
      ) : null}

      <div className="stack">
        {ADS_PROVIDER_META.map(spec => (
          <AdsProviderOperationsCard
            key={spec.id}
            organizationId={organizationId}
            canManage={canManage}
            canOperate={canOperate}
            spec={spec}
            connections={byProvider(spec.id)}
            engineReady={engineReady}
            nowMs={nowMs}
          />
        ))}
      </div>

      <details className="card">
        <summary className="card-head" style={{ cursor: 'pointer' }}>
          <strong>Live Meta &amp; TikTok Owner Setup Checklist (server-side only)</strong>
        </summary>
        <div className="card-body stack">
          <p className="hint">
            Fixture mode works immediately for end-to-end verification. To connect live advertising accounts, add your approved app credentials to <code>apps/adport/apps/cloud/.env.local</code> (never committed to Git) and restart with <code>npm.cmd run product:start</code>:
          </p>
          <dl className="detail-list">
            <dt>Meta Ads OAuth</dt>
            <dd><code>META_APP_ID</code>, <code>META_APP_SECRET</code>, <code>META_LOGIN_CONFIG_ID</code> (from Meta for Developers · Marketing API with <code>ads_read</code>)</dd>
            <dt>TikTok Ads OAuth</dt>
            <dd><code>TIKTOK_APP_ID</code>, <code>TIKTOK_APP_SECRET</code> (from TikTok for Business Marketing API)</dd>
            <dt>Official MCP Servers</dt>
            <dd>Configure approved endpoints in <code>MARCOM_MCP_ENDPOINT_REGISTRY</code> with server-side token env var references</dd>
          </dl>
        </div>
      </details>
    </section>
  );
}
