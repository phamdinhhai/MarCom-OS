'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@/components/controls';
import { Notice } from '@/components/feedback';
import type { MarcomConnectionAction, MarcomConnectionActionResult, MarcomConnectionEntry, MarcomConnectionHealth } from '@/lib/marcom-analytics';
import {
  COMMERCE_PROVIDERS,
  isExpiredConnection,
  isRevokedConnection,
  isVerifiedLiveAsset,
  summarizeProviderHealth,
  type CommerceProviderSpec,
} from './commerce-health';

type Props = {
  organizationId: string;
  canManage: boolean;
  canOperate?: boolean;
  health: MarcomConnectionHealth | null;
  analyticsOrigin?: string | null;
  directActionsEnabled?: boolean;
  nowMs?: number;
};

type ActionState = {
  busy: MarcomConnectionAction | null;
  error: string | null;
  result: MarcomConnectionActionResult | null;
  selectedBranchId: string;
  invoiceId: string;
};

function assetOriginLabel(asset: MarcomConnectionEntry['assets'][number], nowMs: number): string {
  if (asset.source_type === 'provider_fixture') return 'Provider fixture';
  if (asset.source_type === 'live') {
    return isVerifiedLiveAsset(asset, nowMs) ? 'Verified live' : 'Live verification pending';
  }
  return asset.source_type;
}

function summarizeSync(asset: MarcomConnectionEntry['assets'][number]): string {
  const syncs = asset.sync ?? [];
  if (!syncs.length) return 'No sync history';
  const failed = syncs.find(item => item.status === 'failed' || Boolean(item.error_category));
  if (failed) return `Sync error (${failed.error_category ?? 'unknown'})`;
  const succeeded = syncs.filter(item => item.last_success_at).length;
  return succeeded ? `${succeeded}/${syncs.length} resources synced` : `${syncs.length} resource(s) tracked`;
}

function formatCell(value: unknown): string {
  if (value == null) return 'Unknown';
  if (Array.isArray(value)) {
    return value.map(item => {
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        return [record.itemId, record.modelId, record.quantity].map(part => part == null ? 'Unknown' : String(part)).join(' / ');
      }
      return String(item);
    }).join(', ');
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function KiotVietFixtureWorkflow({
  organizationId,
  canManage,
  canOperate,
  connection,
  analyticsOrigin,
  directActionsEnabled,
  nowMs,
}: {
  organizationId: string;
  canManage: boolean;
  canOperate: boolean;
  connection: MarcomConnectionEntry;
  analyticsOrigin?: string | null;
  directActionsEnabled: boolean;
  nowMs: number;
}) {
  const router = useRouter();
  const fixtureAssets = connection.assets.filter(asset => asset.source_type === 'provider_fixture');
  const [state, setState] = useState<ActionState>({
    busy: null,
    error: null,
    result: null,
    selectedBranchId: fixtureAssets[0]?.asset_id ?? '',
    invoiceId: '',
  });

  if (!fixtureAssets.length) return null;

  const selectedAsset = fixtureAssets.find(asset => asset.asset_id === state.selectedBranchId) ?? fixtureAssets[0]!;
  const hasConnectionId = typeof connection.id === 'string' && connection.id.length > 0;
  const activeConnection = connection.status === 'active'
    && !isRevokedConnection(connection)
    && !isExpiredConnection(connection, nowMs);
  const executable = canOperate && directActionsEnabled && hasConnectionId && activeConnection;
  const disconnectExecutable = executable && canManage;

  async function runAction(operation: MarcomConnectionAction) {
    if (!executable || !connection.id) return;
    if (operation === 'order' && !state.invoiceId.trim()) {
      setState(prev => ({ ...prev, error: 'Enter a KiotViet invoice ID before running single-invoice lookup.' }));
      return;
    }
    setState(prev => ({ ...prev, busy: operation, error: null }));
    try {
      const response = await fetch('/api/marcom/connections/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          provider: 'kiotviet',
          connectionId: connection.id,
          assetId: selectedAsset.asset_id,
          operation,
          ...(operation === 'order' ? { recordId: state.invoiceId.trim() } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({})) as MarcomConnectionActionResult & { error?: string };
      if (!response.ok) {
        setState(prev => ({ ...prev, busy: null, error: payload.error ?? 'KiotViet operation failed.' }));
        return;
      }
      if (payload.reload) {
        setState(prev => ({ ...prev, busy: null, result: payload, error: null }));
        router.refresh();
        return;
      }
      setState(prev => ({ ...prev, busy: null, result: payload, error: null }));
    } catch {
      setState(prev => ({ ...prev, busy: null, error: 'Could not reach the KiotViet operation bridge.' }));
    }
  }

  const rows = state.result?.rows ?? [];
  const columns = rows.length ? [...new Set(rows.flatMap(row => Object.keys(row)))] : [];

  return (
    <div className="stack" aria-label="KiotViet fixture operations">
      <div className="stack">
        <label className="field">
          <span className="field-label">Authorized KiotViet branch</span>
          <select
            className="control-input"
            aria-label="Authorized KiotViet branch"
            value={selectedAsset.asset_id}
            onChange={event => setState(prev => ({ ...prev, selectedBranchId: event.target.value, result: null, error: null }))}
          >
            {fixtureAssets.map(asset => (
              <option key={asset.asset_id} value={asset.asset_id}>
                Branch {asset.asset_id} · {assetOriginLabel(asset, nowMs)} ({asset.currency ?? 'VND'})
              </option>
            ))}
          </select>
        </label>
        <p className="hint">
          Branch selection is scoped to server-provisioned KiotViet fixture assets. Credentials remain in server-side storage.
        </p>
      </div>

      {executable ? (
        <div className="stack">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <Button
              type="button"
              className="button secondary small"
              pending={state.busy === 'discover'}
              pendingLabel="Discovering…"
              disabled={state.busy !== null}
              onClick={() => void runAction('discover')}
            >
              Discover branch
            </Button>
            <Button
              type="button"
              className="button secondary small"
              pending={state.busy === 'test'}
              pendingLabel="Testing…"
              disabled={state.busy !== null}
              onClick={() => void runAction('test')}
            >
              Test Connection
            </Button>
            <Button
              type="button"
              className="button secondary small"
              pending={state.busy === 'products'}
              pendingLabel="Reading…"
              disabled={state.busy !== null}
              onClick={() => void runAction('products')}
            >
              Read products
            </Button>
            <Button
              type="button"
              className="button secondary small"
              pending={state.busy === 'orders'}
              pendingLabel="Reading…"
              disabled={state.busy !== null}
              onClick={() => void runAction('orders')}
            >
              Read invoices
            </Button>
            {disconnectExecutable ? (
              <Button
                type="button"
                className="button danger small"
                pending={state.busy === 'disconnect'}
                pendingLabel="Revoking…"
                disabled={state.busy !== null}
                onClick={() => void runAction('disconnect')}
              >
                Disconnect / revoke
              </Button>
            ) : (
              <span className="hint">Disconnect / revoke requires owner or admin access.</span>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'flex-end' }}>
            <label className="field" style={{ flex: '1 1 11rem', margin: 0 }}>
              <span className="field-label">Single invoice ID</span>
              <Input
                aria-label="KiotViet invoice ID"
                value={state.invoiceId}
                maxLength={64}
                placeholder="e.g. 731"
                disabled={state.busy !== null}
                onChange={event => setState(prev => ({ ...prev, invoiceId: event.target.value }))}
              />
            </label>
            <Button
              type="button"
              className="button secondary small"
              pending={state.busy === 'order'}
              pendingLabel="Looking up…"
              disabled={state.busy !== null}
              onClick={() => void runAction('order')}
            >
              Lookup invoice
            </Button>
          </div>
        </div>
      ) : (
        <Notice tone="info">
          {!activeConnection
            ? 'Direct KiotViet actions are unavailable while this connection is inactive, expired, or revoked.'
            : !canOperate
              ? 'Direct KiotViet actions require an operator, admin, or owner workspace role.'
              : <>Direct KiotViet actions (Discover branch, Test Connection, bounded products/invoices read, Disconnect / revoke) are unavailable from this server bridge until <code>MARCOM_DIRECT_READ_TOKEN</code> and a connection identifier are exposed by the server contract.{analyticsOrigin ? <> Run them directly in the separate <a href={`${analyticsOrigin}/?view=integrations`} target="_blank" rel="noopener noreferrer">MarCom Integration Center</a>.</> : null}</>}
        </Notice>
      )}

      {state.error ? <Notice tone="error">{state.error}</Notice> : null}

      {state.result ? (
        <div className="stack" role="status" aria-live="polite">
          <p className="hint">
            {[
              state.result.provenance,
              state.result.health,
              state.result.reload ? 'Connection revoked locally.' : null,
              state.result.more ? 'Bounded first page returned' : null,
            ].filter(Boolean).join(' · ') || 'Operation completed.'}
          </p>
          {rows.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>{columns.map(column => <th key={column}>{column}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={String(row.id ?? index)}>
                      {columns.map(column => <td key={column}>{formatCell(row[column])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : state.result.rows ? (
            <p className="hint">No records returned for this branch.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ConnectionDetailsList({
  provider,
  connections,
  organizationId,
  canManage,
  canOperate,
  analyticsOrigin,
  directActionsEnabled,
  nowMs,
}: {
  provider: CommerceProviderSpec;
  connections: Array<{ entry: MarcomConnectionEntry; status: { label: string; tone: string } }>;
  organizationId: string;
  canManage: boolean;
  canOperate: boolean;
  analyticsOrigin?: string | null;
  directActionsEnabled: boolean;
  nowMs: number;
}) {
  if (!connections.length) return null;
  return (
    <div className="stack" aria-label={`${provider.name} provisioned connections`}>
      <p><strong>Provisioned connections ({connections.length})</strong></p>
      <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {connections.map(({ entry, status }, index) => {
          const key = entry.id ?? `${entry.provider}-${index}`;
          const assetSummary = entry.assets.length
            ? entry.assets.map(asset => `${asset.asset_id} (${assetOriginLabel(asset, nowMs)} · ${summarizeSync(asset)})`).join('; ')
            : `No authorized ${provider.assetLabel} selected`;
          return (
            <li
              key={key}
              className="stack"
              style={{ borderTop: '1px solid var(--line-soft)', paddingTop: '0.65rem', gap: '0.45rem' }}
              aria-label={`${provider.name} connection ${index + 1}`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span>Connection {index + 1}{entry.expires_at ? ` · expires ${entry.expires_at}` : ''}</span>
                <span className={`status ${status.tone}`}>{status.label}</span>
              </div>
              <p className="hint" style={{ margin: 0 }}>{assetSummary}</p>
              {provider.key === 'kiotviet' ? (
                <KiotVietFixtureWorkflow
                  organizationId={organizationId}
                  canManage={canManage}
                  canOperate={canOperate}
                  connection={entry}
                  analyticsOrigin={analyticsOrigin}
                  directActionsEnabled={directActionsEnabled}
                  nowMs={nowMs}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function CommerceProviderCatalog({
  organizationId = '',
  canManage = false,
  canOperate,
  health,
  analyticsOrigin = null,
  directActionsEnabled = false,
  nowMs,
}: Partial<Props> & { health: MarcomConnectionHealth | null }) {
  const referenceNow = nowMs ?? Date.now();
  const effectiveOperate = canOperate ?? canManage;
  const summaries = COMMERCE_PROVIDERS.map(provider => summarizeProviderHealth(provider, health, referenceNow));
  return (
    <section className="card" aria-label="Commerce connections">
      <div className="card-head">
        <h2>Commerce platforms</h2>
        <span className="card-note">Owner-managed server profiles</span>
      </div>
      <div className="card-body stack">
        <p className="hint">
          Commerce providers use the existing MarCom SDK adapters and server-side pilot profiles. Secrets never pass through the browser.
        </p>
        <div className="dashboard-grid">
          {summaries.map(({ provider, status, connections }) => (
            <article className="card" key={provider.key} aria-label={`${provider.name} commerce connection`}>
              <div className="card-head">
                <h3>{provider.name}</h3>
                <span className={`status ${status.tone}`}>{status.label}</span>
              </div>
              <div className="card-body stack">
                <p><strong>Connection method</strong><br />Server-side SDK profile</p>
                <p><strong>Required credential keys</strong><br /><code>{provider.fields}</code></p>
                <p><strong>Available after authorization</strong><br />{provider.feature}</p>
                <ConnectionDetailsList
                  provider={provider}
                  connections={connections}
                  organizationId={organizationId}
                  canManage={canManage}
                  canOperate={effectiveOperate}
                  analyticsOrigin={analyticsOrigin}
                  directActionsEnabled={directActionsEnabled}
                  nowMs={referenceNow}
                />
                <p className="hint">
                  Configure in the server-side vault referenced by <code>MARCOM_PILOT_PROFILES</code>. Run a bounded fixture or live read after asset authorization.
                </p>
                <p>
                  <a className="button secondary small" href="/dashboard/marcom/commerce">Open Commerce operations</a>
                </p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
