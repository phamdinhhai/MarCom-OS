'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@/components/controls';
import { Dialog } from '@/components/dialog';
import { Notice } from '@/components/feedback';
import { DashboardLink as Link } from '@/components/dashboard-navigation';
import {
  CONNECTION_METHOD_CATALOG,
  PLATFORM_FAMILIES,
  type AuthFieldSpec,
  type PlatformFamilyId,
} from '@/lib/cloud/connection-catalog';
import type { StoredMcpAccount, StoredMcpConnectionSummary } from '@/lib/cloud/mcp-connection-store';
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

function brandTone(platform: PlatformFamilyId): 'meta' | 'tiktok' | 'google' | 'commerce' {
  if (platform === 'meta_ads' || platform === 'meta_social') return 'meta';
  if (platform === 'tiktok_ads' || platform === 'tiktok_social') return 'tiktok';
  if (platform === 'google_ads') return 'google';
  return 'commerce';
}

function brandMonogram(platform: PlatformFamilyId): string {
  if (platform === 'meta_ads' || platform === 'meta_social') return 'M';
  if (platform === 'tiktok_ads' || platform === 'tiktok_social' || platform === 'tiktok_shop') return 'TT';
  if (platform === 'google_ads') return 'G';
  return 'C';
}

function platformTitle(platform: PlatformFamilyId): string {
  return PLATFORM_FAMILIES.find(item => item.id === platform)?.label ?? platform;
}

function defaultDates(): { from: string; to: string } {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
  return { from: weekAgo.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}

function buildDefaults(fields: AuthFieldSpec[]): Record<string, string | boolean> {
  const initial: Record<string, string | boolean> = {};
  for (const field of fields) {
    initial[field.name] = field.type === 'checkbox' ? false : (field.defaultValue ?? '');
  }
  return initial;
}

function formatCell(value: unknown): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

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
  const [selectedAdvertiser, setSelectedAdvertiser] = useState<string>(
    connection.selectedAccountIds?.[0] ?? accounts[0]?.id ?? '',
  );
  const [fromDate, setFromDate] = useState<string>(connection.lastLiveReport?.from ?? dates.from);
  const [toDate, setToDate] = useState<string>(connection.lastLiveReport?.to ?? dates.to);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);
  const [liveRows, setLiveRows] = useState<Array<Record<string, unknown>>>(connection.lastLiveReport?.rows ?? []);
  const [liveRowsLabel, setLiveRowsLabel] = useState<string | null>(
    connection.lastLiveReport ? `Live report (${connection.lastLiveReport.from} → ${connection.lastLiveReport.to})` : null,
  );
  const [confirmRemove, setConfirmRemove] = useState(false);

  const effectiveAdvertiser = selectedAdvertiser || accounts[0]?.id || '';
  const step1Done = accounts.length > 0;
  const step2Done = liveRows.length > 0 || Boolean(connection.lastLiveReport);

  async function runExecute(action: 'discover_accounts' | 'read_report' | 'read_campaigns') {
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
          ...(effectiveAdvertiser ? { advertiserId: effectiveAdvertiser } : {}),
          ...(action === 'read_report' ? { from: fromDate, to: toDate } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({})) as {
        ok?: boolean;
        error?: string;
        tool?: string;
        accounts?: StoredMcpAccount[];
        rows?: Array<Record<string, unknown>>;
        connection?: StoredMcpConnectionSummary;
      };
      if (!response.ok || !payload.ok) {
        setFeedback({ tone: 'error', message: payload.error ?? 'Live MCP operation failed.' });
        return;
      }
      if (payload.connection) {
        onUpdated(payload.connection);
      }
      if (action === 'discover_accounts') {
        const list = payload.accounts ?? [];
        if (list[0]?.id && !selectedAdvertiser) {
          setSelectedAdvertiser(list[0].id);
        }
        setFeedback({
          tone: 'info',
          message: list.length > 0
            ? `Discovered ${list.length} authorized account(s) via ${payload.tool}. Select an account in Step 2 to pull live performance.`
            : `Connected via ${payload.tool}, but 0 ad accounts were returned for this login.`,
        });
      } else {
        const rows = payload.rows ?? [];
        setLiveRows(rows);
        setLiveRowsLabel(
          action === 'read_report'
            ? `Live performance (${fromDate} → ${toDate}) via ${payload.tool}`
            : `Live campaigns via ${payload.tool}`,
        );
        setFeedback({
          tone: 'info',
          message: rows.length > 0
            ? `Retrieved ${rows.length} live row(s) from ${platformTitle(connection.platform)} (${payload.tool}).`
            : `Query succeeded via ${payload.tool}, with 0 rows for ${fromDate} → ${toDate}. Try a wider date range.`,
        });
      }
    } catch {
      setFeedback({ tone: 'error', message: 'Could not reach live MCP execution endpoint.' });
    } finally {
      setBusyAction(null);
    }
  }

  async function saveSelectedAccount(accountId: string) {
    setSelectedAdvertiser(accountId);
    try {
      const response = await fetch(`/api/marcom/mcp/connections/${connection.id}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          action: 'select_accounts',
          selectedAccountIds: accountId ? [accountId] : [],
        }),
      });
      const payload = await response.json().catch(() => ({})) as { connection?: StoredMcpConnectionSummary };
      if (response.ok && payload.connection) onUpdated(payload.connection);
    } catch {
      // Non-fatal UI selection persistence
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

  const columns = liveRows.length > 0 ? [...new Set(liveRows.flatMap(r => Object.keys(r)))].slice(0, 10) : [];

  return (
    <article className="saas-conn-card" data-live-mcp-card={connection.id}>
      <div className="saas-conn-head">
        <div className="saas-conn-title">
          <div className="saas-platform-badge" data-brand={brandTone(connection.platform)}>
            {brandMonogram(connection.platform)}
          </div>
          <div>
            <strong style={{ fontSize: '1rem' }}>{connection.label}</strong>
            <div className="saas-pill-row">
              <span className={`saas-pill ${connection.status === 'connected' ? 'live' : 'warn'}`}>
                {connection.status === 'connected' ? '● Live connected' : '● Needs attention'}
              </span>
              <span className="saas-pill">{platformTitle(connection.platform)}</span>
              <span className="saas-pill">{connection.authProfileLabel}</span>
              {connection.serverInfo ? (
                <span className="saas-pill">{connection.serverInfo.name} {connection.serverInfo.version}</span>
              ) : null}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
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
            <span className="saas-step-title">Discover ad accounts</span>
          </div>
          <p className="saas-step-desc">
            {step1Done
              ? `Found ${accounts.length} authorized account(s). Choose which account to query.`
              : 'Fetch the authorized ad accounts linked to this live connection.'}
          </p>
          {accounts.length > 0 ? (
            <select
              className="control-input"
              aria-label="Select authorized account"
              value={effectiveAdvertiser}
              onChange={event => void saveSelectedAccount(event.target.value)}
            >
              {accounts.map(acc => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.id}){acc.currency ? ` · ${acc.currency}` : ''}
                </option>
              ))}
            </select>
          ) : null}
          <div>
            <Button
              type="button"
              className={`button small ${step1Done ? 'secondary' : ''}`}
              pending={busyAction === 'discover_accounts'}
              pendingLabel="Discovering…"
              disabled={!canOperate || busyAction !== null}
              onClick={() => void runExecute('discover_accounts')}
            >
              {step1Done ? 'Refresh accounts' : 'Discover ad accounts'}
            </Button>
          </div>
        </div>

        <div className="saas-step" data-done={step2Done}>
          <div className="saas-step-head">
            <span className="saas-step-num">{step2Done ? '✓' : '2'}</span>
            <span className="saas-step-title">Pull live data</span>
          </div>
          <p className="saas-step-desc">
            Read real campaign metrics and save a live snapshot for Campaign Explorer.
          </p>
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
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <Button
              type="button"
              className={`button small ${step1Done && !step2Done ? '' : 'secondary'}`}
              pending={busyAction === 'read_report'}
              pendingLabel="Fetching…"
              disabled={!canOperate || !effectiveAdvertiser || busyAction !== null}
              onClick={() => void runExecute('read_report')}
            >
              Fetch live report
            </Button>
            <Button
              type="button"
              className="button secondary small"
              pending={busyAction === 'read_campaigns'}
              pendingLabel="Reading…"
              disabled={!canOperate || !effectiveAdvertiser || busyAction !== null}
              onClick={() => void runExecute('read_campaigns')}
            >
              Read campaigns
            </Button>
          </div>
        </div>

        <div className="saas-step" data-done={false}>
          <div className="saas-step-head">
            <span className="saas-step-num">3</span>
            <span className="saas-step-title">View &amp; analyze</span>
          </div>
          <p className="saas-step-desc">
            Inspect campaign spend, CTR, CPC, conversions, and cross-platform comparisons in one dashboard.
          </p>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: 'auto' }}>
            <Link className="button small" href="/dashboard/marcom/campaigns">
              Open Campaign Explorer →
            </Link>
            <Link className="button secondary small" href="/dashboard/marcom">
              Overview
            </Link>
          </div>
        </div>
      </div>

      {feedback ? (
        <div style={{ padding: '0 1.25rem 1rem' }}>
          <Notice tone={feedback.tone}>{feedback.message}</Notice>
        </div>
      ) : null}

      {liveRows.length > 0 ? (
        <div style={{ padding: '0 1.25rem 1.15rem' }} className="stack">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <strong style={{ fontSize: '0.85rem' }}>{liveRowsLabel ?? 'Live MCP Results'}</strong>
            <span className="saas-pill live">Verified live · {liveRows.length} row(s)</span>
          </div>
          <div style={{ overflowX: 'auto', border: '1px solid var(--line-soft)', borderRadius: '0.55rem' }}>
            <table className="table">
              <thead>
                <tr>
                  {columns.map(col => <th key={col}>{col}</th>)}
                </tr>
              </thead>
              <tbody>
                {liveRows.slice(0, 15).map((row, idx) => (
                  <tr key={idx}>
                    {columns.map(col => <td key={col}>{formatCell(row[col])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <details style={{ borderTop: '1px solid var(--line-soft)', padding: '0.7rem 1.25rem', background: '#fbfbfc' }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 550 }}>
          Connection details &amp; {connection.discoveredTools.length} read-only MCP tools
        </summary>
        <div className="stack" style={{ marginTop: '0.65rem' }}>
          <dl className="detail-list">
            <dt>Endpoint</dt>
            <dd><code>{connection.endpointUrl}</code></dd>
            <dt>Last verified</dt>
            <dd>{connection.lastVerifiedAt ? connection.lastVerifiedAt.replace('T', ' ').slice(0, 19) + ' UTC' : 'Never'}</dd>
            <dt>Token expiry</dt>
            <dd>{connection.expiresAt ? connection.expiresAt.replace('T', ' ').slice(0, 19) + ' UTC (auto-refreshes with stored refresh token)' : connection.tokenLifespan}</dd>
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
        {/* Step 1: Platform picker */}
        <div className="stack" style={{ gap: '0.4rem' }}>
          <span className="field-label">1. Platform</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {PLATFORM_FAMILIES.map(p => (
              <button
                key={p.id}
                type="button"
                className={`button small ${p.id === platformId ? '' : 'secondary'}`}
                onClick={() => selectPlatform(p.id)}
              >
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
  const [mcpConnections, setMcpConnections] = useState<StoredMcpConnectionSummary[]>(initialMcpConnections);
  const totalLiveCount = mcpConnections.length + nativeConnections.length;
  const [tab, setTab] = useState<HubTab>(totalLiveCount > 0 ? 'active' : 'catalog');
  const [modalPlatform, setModalPlatform] = useState<PlatformFamilyId | null>(null);

  const oauthMap = Object.fromEntries(oauthProviders.map(item => [item.id, item.available]));
  const totalAccountsDiscovered = mcpConnections.reduce((sum, c) => sum + (c.discoveredAccounts?.length ?? 0), 0);
  const fixtureAssetCount = (engineHealth?.connections ?? []).reduce((sum, c) => sum + c.assets.length, 0);

  function openConnectModal(platform: PlatformFamilyId = 'meta_ads') {
    setModalPlatform(platform);
  }

  return (
    <div className="stack">
      {/* Clean SaaS Page Header */}
      <div className="saas-header">
        <div>
          <h1>Connections</h1>
          <p>Connect your ad, social, and commerce accounts, discover assets, and pull live performance into MarCom OS.</p>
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
            {nativeConnections.length > 0 ? ` · ${nativeConnections.length} Native` : ''}
          </div>
        </div>
        <div className="saas-stat">
          <div className="saas-stat-label">Authorized accounts</div>
          <div className="saas-stat-value">{totalAccountsDiscovered}</div>
          <div className="saas-stat-sub">
            {totalAccountsDiscovered > 0 ? 'Ready to pull live reports' : 'Run Step 1 on a live connection'}
          </div>
        </div>
        <div className="saas-stat">
          <div className="saas-stat-label">Supported platforms</div>
          <div className="saas-stat-value">{PLATFORM_FAMILIES.length}</div>
          <div className="saas-stat-sub">Meta, TikTok Ads/Social/Shop, Google</div>
        </div>
        <div className="saas-stat">
          <div className="saas-stat-label">Fixture sandbox</div>
          <div className="saas-stat-value">{engineReady ? `${fixtureAssetCount} assets` : 'Offline'}</div>
          <div className="saas-stat-sub">Isolated in Fixture &amp; Engine tab</div>
        </div>
      </div>

      {/* Clean 3-Tab Navigation */}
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
          Platform catalog
          <span className="saas-tab-count">{PLATFORM_FAMILIES.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sandbox'}
          className="saas-tab"
          onClick={() => setTab('sandbox')}
        >
          Fixture &amp; Data Engine
          <span className="saas-tab-count">{fixtureAssetCount}</span>
        </button>
      </div>

      {/* TAB 1: ACTIVE CONNECTIONS (Calm, guided, actionable) */}
      {tab === 'active' ? (
        <section className="stack" aria-label="Active connections">
          {mcpConnections.length === 0 && nativeConnections.length === 0 ? (
            <div className="saas-empty">
              <h3>No live platforms connected yet</h3>
              <p>
                Connect Meta Ads, TikTok Business Official MCP, or TikTok Social MCP to discover your ad accounts and view live performance.
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Button type="button" className="button" onClick={() => openConnectModal('tiktok_ads')}>
                  Connect TikTok Ads
                </Button>
                <Button type="button" className="button secondary" onClick={() => openConnectModal('meta_ads')}>
                  Connect Meta Ads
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

              {nativeConnections.length > 0 ? (
                <div className="card">
                  <div className="card-head">
                    <h2>Native API &amp; OAuth Connections</h2>
                    <span className="card-note">{nativeConnections.length} connected</span>
                  </div>
                  <div className="card-body">
                    <ProviderConnections
                      organizationId={organizationId}
                      projectName={projectName}
                      canManage={canManage}
                      connections={nativeConnections}
                      oauthProviders={oauthProviders.filter(p => nativeConnections.some(c => c.provider === p.id))}
                    />
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* TAB 2: PLATFORM CATALOG (Clean SaaS Integration Marketplace) */}
      {tab === 'catalog' ? (
        <section aria-label="Platform catalog">
          <div className="saas-catalog-grid">
            {PLATFORM_FAMILIES.map(family => {
              const methods = CONNECTION_METHOD_CATALOG.filter(m => m.platform === family.id);
              const liveCount = mcpConnections.filter(c => c.platform === family.id).length;
              return (
                <article key={family.id} className="saas-catalog-card" data-catalog-platform={family.id}>
                  <div className="stack" style={{ gap: '0.65rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <div className="saas-platform-badge" data-brand={brandTone(family.id)}>
                          {brandMonogram(family.id)}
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
