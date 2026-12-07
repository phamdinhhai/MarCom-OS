'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@/components/controls';
import { Notice } from '@/components/feedback';
import {
  CONNECTION_METHOD_CATALOG,
  PLATFORM_FAMILIES,
  type AuthFieldSpec,
  type PlatformFamilyId,
} from '@/lib/cloud/connection-catalog';
import type { StoredMcpConnectionSummary } from '@/lib/cloud/mcp-connection-store';

type Props = {
  organizationId: string;
  canManage: boolean;
  canOperate: boolean;
  oauthAvailability: Record<string, boolean>;
  initialMcpConnections: StoredMcpConnectionSummary[];
};

const INTEGRATION_LABELS: Record<string, string> = {
  sdk_api: 'SDK / API',
  mcp: 'MCP Server',
  cli: 'CLI',
  browser: 'Browser',
  webhook: 'Webhook',
  file_import: 'File Import',
};

const RUNTIME_LABELS: Record<string, string> = {
  native_adapter: 'Native adapter',
  remote_http_mcp: 'Official Remote MCP (HTTP)',
  local_http_mcp: 'Self-hosted MCP (HTTP)',
  hosted_mcp: 'Third-party Hosted MCP',
  local_browser_profile: 'Local Browser Profile',
  local_cli: 'Local CLI',
  file_upload: 'CSV File Import',
};

function buildDefaults(fields: AuthFieldSpec[]): Record<string, string | boolean> {
  const initial: Record<string, string | boolean> = {};
  for (const field of fields) {
    if (field.type === 'checkbox') {
      initial[field.name] = false;
    } else {
      initial[field.name] = field.defaultValue ?? '';
    }
  }
  return initial;
}

export function ConnectionWizard({
  organizationId,
  canManage,
  canOperate,
  oauthAvailability,
  initialMcpConnections,
}: Props) {
  const router = useRouter();
  const [platformId, setPlatformId] = useState<PlatformFamilyId>('meta_ads');
  const methodsForPlatform = CONNECTION_METHOD_CATALOG.filter(m => m.platform === platformId);
  const [methodId, setMethodId] = useState<string>(methodsForPlatform[0]!.id);
  const currentMethod = methodsForPlatform.find(m => m.id === methodId) ?? methodsForPlatform[0]!;
  const [authId, setAuthId] = useState<string>(currentMethod.authOptions[0]!.id);
  const currentAuth = currentMethod.authOptions.find(a => a.id === authId) ?? currentMethod.authOptions[0]!;

  const [fieldValues, setFieldValues] = useState<Record<string, string | boolean>>(() => buildDefaults(currentAuth.fields));
  const [verifyNow, setVerifyNow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);

  const [mcpConnections, setMcpConnections] = useState<StoredMcpConnectionSummary[]>(initialMcpConnections);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [tableFeedback, setTableFeedback] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);

  function selectPlatform(nextPlatform: PlatformFamilyId) {
    setPlatformId(nextPlatform);
    const nextMethods = CONNECTION_METHOD_CATALOG.filter(m => m.platform === nextPlatform);
    const firstMethod = nextMethods[0]!;
    setMethodId(firstMethod.id);
    const firstAuth = firstMethod.authOptions[0]!;
    setAuthId(firstAuth.id);
    setFieldValues(buildDefaults(firstAuth.fields));
    setFeedback(null);
  }

  function selectMethod(nextMethodId: string) {
    setMethodId(nextMethodId);
    const nextMethod = methodsForPlatform.find(m => m.id === nextMethodId) ?? methodsForPlatform[0]!;
    const firstAuth = nextMethod.authOptions[0]!;
    setAuthId(firstAuth.id);
    setFieldValues(buildDefaults(firstAuth.fields));
    setFeedback(null);
  }

  function selectAuth(nextAuthId: string) {
    setAuthId(nextAuthId);
    const nextAuth = currentMethod.authOptions.find(a => a.id === nextAuthId) ?? currentMethod.authOptions[0]!;
    setFieldValues(buildDefaults(nextAuth.fields));
    setFeedback(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) {
      setFeedback({ tone: 'error', message: 'Owner or admin access is required to configure connections.' });
      return;
    }
    setFeedback(null);

    if (currentAuth.handler === 'navigate') {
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
          message: `Server OAuth app is not configured yet (${hint}). Set them in apps/adport/apps/cloud/.env.local or pick an Access Token profile above.`,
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
          setFeedback({ tone: 'error', message: result.error ?? 'Token verification failed. Check credentials and retry.' });
          return;
        }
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
        setMcpConnections(prev => [result.connection!, ...prev.filter(item => item.id !== result.connection!.id)]);
        setFieldValues(buildDefaults(currentAuth.fields));
        if (result.connection.status === 'connected') {
          setFeedback({
            tone: 'info',
            message: `Connected ${result.connection.label} (${result.connection.discoveredTools.length} read-only tool(s) discovered). Encrypted server-side.`,
          });
        } else if (result.connection.status === 'error') {
          setFeedback({
            tone: 'error',
            message: `Saved ${result.connection.label} (encrypted), but live MCP handshake failed: ${result.connection.lastError ?? 'check URL/token'}. You can retry Test & Discover below.`,
          });
        } else {
          setFeedback({
            tone: 'info',
            message: `Saved ${result.connection.label} (encrypted). Click Test & Discover below to verify the MCP server.`,
          });
        }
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
          setFeedback({ tone: 'error', message: result.error ?? 'Unable to start Official MCP OAuth flow.' });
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

  async function testMcpConnection(connectionId: string) {
    if (!canOperate) return;
    setTestingId(connectionId);
    setTableFeedback(null);
    try {
      const response = await fetch(`/api/marcom/mcp/connections/${connectionId}/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId }),
      });
      const result = await response.json().catch(() => ({})) as {
        verified?: boolean;
        connection?: StoredMcpConnectionSummary;
        tools?: string[];
        error?: string;
      };
      if (result.connection) {
        setMcpConnections(prev => prev.map(item => (item.id === connectionId ? result.connection! : item)));
      }
      if (!response.ok || !result.verified) {
        setTableFeedback({ tone: 'error', message: result.error ?? 'MCP verification failed.' });
      } else {
        setTableFeedback({
          tone: 'info',
          message: `Verified MCP server (${result.tools?.length ?? 0} read-only tools discovered).`,
        });
      }
    } catch {
      setTableFeedback({ tone: 'error', message: 'Could not reach MCP test endpoint.' });
    } finally {
      setTestingId(null);
    }
  }

  async function deleteMcpConnection(connectionId: string) {
    if (!canManage) return;
    setDeletingId(connectionId);
    setTableFeedback(null);
    try {
      const response = await fetch('/api/marcom/mcp/connections', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId, connectionId, confirmed: true }),
      });
      const result = await response.json().catch(() => ({})) as { disconnected?: boolean; error?: string };
      if (!response.ok || !result.disconnected) {
        setTableFeedback({ tone: 'error', message: result.error ?? 'Could not remove MCP connection.' });
        return;
      }
      setMcpConnections(prev => prev.filter(item => item.id !== connectionId));
      setConfirmDeleteId(null);
      setTableFeedback({ tone: 'info', message: 'MCP connection removed.' });
      router.refresh();
    } catch {
      setTableFeedback({ tone: 'error', message: 'Could not reach MCP delete endpoint.' });
    } finally {
      setDeletingId(null);
    }
  }

  const submitLabel = currentAuth.handler === 'navigate'
    ? currentAuth.label
    : currentAuth.handler === 'adport_oauth'
      ? `Continue with ${currentMethod.label} OAuth`
      : currentAuth.handler === 'mcp_oauth_pkce'
        ? `Authorize ${currentMethod.label} (OAuth + PKCE)`
        : currentAuth.handler === 'mcp_token_connect'
          ? (verifyNow ? 'Verify & save MCP connection' : 'Save MCP connection')
          : 'Verify & choose ad accounts';

  return (
    <section className="stack" aria-label="Add Platform Connection wizard" style={{ marginBottom: '1.5rem' }}>
      <div className="card">
        <div className="card-head">
          <div>
            <h2>Add Platform Connection</h2>
            <p className="hint">Platform → Connection Method → Authentication Profile (only relevant credentials shown).</p>
          </div>
          <span className="card-note">
            {INTEGRATION_LABELS[currentMethod.integrationType]} · {RUNTIME_LABELS[currentMethod.runtimeType]}
          </span>
        </div>

        <div className="card-body stack">
          {/* Step 1: Platform / Product family */}
          <div className="stack" style={{ gap: '0.45rem' }}>
            <strong className="field-label">1. Select platform / product family</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }} role="tablist" aria-label="Select platform">
              {PLATFORM_FAMILIES.map(family => {
                const active = family.id === platformId;
                return (
                  <button
                    key={family.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`button small ${active ? '' : 'secondary'}`}
                    onClick={() => selectPlatform(family.id)}
                  >
                    {family.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Connection method */}
          <div className="stack" style={{ gap: '0.45rem' }}>
            <strong className="field-label">2. Connection method</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }} role="tablist" aria-label="Select connection method">
              {methodsForPlatform.map(method => {
                const active = method.id === currentMethod.id;
                return (
                  <button
                    key={method.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`button small ${active ? '' : 'secondary'}`}
                    onClick={() => selectMethod(method.id)}
                  >
                    {method.label}
                  </button>
                );
              })}
            </div>
            <p className="hint" style={{ margin: 0 }}>{currentMethod.summary}</p>
          </div>

          {/* Step 3: Authentication profile */}
          <div className="stack" style={{ gap: '0.45rem' }}>
            <strong className="field-label">3. Authentication method</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }} role="tablist" aria-label="Select authentication method">
              {currentMethod.authOptions.map(option => {
                const active = option.id === currentAuth.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`button small ${active ? '' : 'secondary'}`}
                    onClick={() => selectAuth(option.id)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Configuration Panel */}
          <div
            className="card"
            style={{ background: '#fafafa' }}
            aria-label="Dynamic connection configuration"
            data-selected-connector={currentMethod.id}
            data-selected-auth={currentAuth.id}
          >
            <div className="card-body stack">
              <p style={{ margin: 0 }}>{currentAuth.summary}</p>
              <dl className="detail-list">
                <dt>Capabilities</dt>
                <dd>{currentMethod.capabilities.join(' · ')}</dd>
                <dt>Sync support</dt>
                <dd>
                  {[
                    currentMethod.syncSupport.directRead ? 'Direct Read' : null,
                    currentMethod.syncSupport.manualSync ? 'Manual Sync' : null,
                    currentMethod.syncSupport.scheduledSync ? 'Scheduled Sync' : null,
                    currentMethod.syncSupport.webhook ? 'Webhook' : null,
                  ].filter(Boolean).join(' · ') || 'File / on-demand'}
                  {' · Reconnect: '}
                  {currentMethod.syncSupport.reconnectBehavior}
                </dd>
                <dt>Token lifespan</dt>
                <dd>{currentAuth.tokenLifespan}</dd>
                {currentAuth.requiredScopes.length > 0 ? (
                  <>
                    <dt>Required scopes</dt>
                    <dd><code>{currentAuth.requiredScopes.join(', ')}</code></dd>
                  </>
                ) : null}
                {currentAuth.clientToMcpAuth ? (
                  <>
                    <dt>Client → MCP Auth</dt>
                    <dd>{currentAuth.clientToMcpAuth}</dd>
                  </>
                ) : null}
                {currentAuth.mcpToProviderAuth ? (
                  <>
                    <dt>MCP → Provider Auth</dt>
                    <dd>{currentAuth.mcpToProviderAuth}</dd>
                  </>
                ) : null}
              </dl>

              <form className="stack" onSubmit={handleSubmit} autoComplete="off">
                {currentAuth.fields.map(field => {
                  if (field.type === 'checkbox') {
                    return (
                      <label key={field.name} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(fieldValues[field.name])}
                          disabled={busy}
                          onChange={event => setFieldValues(prev => ({ ...prev, [field.name]: event.target.checked }))}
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
                          onChange={event => setFieldValues(prev => ({ ...prev, [field.name]: event.target.value }))}
                        >
                          {field.options.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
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
                        onChange={event => setFieldValues(prev => ({ ...prev, [field.name]: event.target.value }))}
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
                      onChange={event => setVerifyNow(event.target.checked)}
                    />
                    <span className="field-hint">Run live MCP handshake &amp; read-only tool discovery before saving</span>
                  </label>
                ) : null}

                {feedback ? <Notice tone={feedback.tone}>{feedback.message}</Notice> : null}

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button
                    type="submit"
                    className="button"
                    pending={busy}
                    pendingLabel="Connecting…"
                    disabled={!canManage && currentAuth.handler !== 'navigate'}
                  >
                    {submitLabel}
                  </Button>
                  <span className="field-hint">Credentials are encrypted AES-256-GCM server-side and never returned to the browser.</span>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Multi-Method MCP Connections Management Table */}
      <div className="card" aria-label="Configured MCP connections">
        <div className="card-head">
          <div>
            <h2>Configured MCP Connections ({mcpConnections.length})</h2>
            <p className="hint">Supports multiple MCP connections per platform (Official, Self-hosted, Hosted) with isolated credentials.</p>
          </div>
        </div>
        <div className="card-body stack">
          {tableFeedback ? <Notice tone={tableFeedback.tone}>{tableFeedback.message}</Notice> : null}
          {mcpConnections.length === 0 ? (
            <p className="empty">No dynamic MCP connections saved yet. Use the wizard above to connect Official Meta/TikTok MCP or a Community/Hosted MCP server.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Connection</th>
                    <th>Platform &amp; Method</th>
                    <th>Auth Profile</th>
                    <th>Status</th>
                    <th>Read-only Tools</th>
                    <th>Last Verified</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {mcpConnections.map(conn => (
                    <tr key={conn.id} data-mcp-saved-id={conn.id}>
                      <td>
                        <strong>{conn.label}</strong>
                        <div className="cell-sub"><code>{conn.endpointUrl}</code></div>
                      </td>
                      <td>
                        {conn.platform}
                        <div className="cell-sub">{RUNTIME_LABELS[conn.runtimeType] ?? conn.runtimeType}</div>
                      </td>
                      <td>
                        {conn.authProfileLabel}
                        <div className="cell-sub">{conn.expiresAt ? `Expires ${conn.expiresAt.slice(0, 10)}` : conn.tokenLifespan}</div>
                      </td>
                      <td>
                        <span className={`status ${conn.status === 'connected' ? '' : conn.status === 'error' ? 'critical' : 'warn'}`}>
                          {conn.status === 'connected' ? 'Connected' : conn.status === 'error' ? 'Needs attention' : 'Pending verification'}
                        </span>
                        {conn.lastError ? <div className="cell-sub">{conn.lastError}</div> : null}
                      </td>
                      <td>
                        {conn.discoveredTools.length > 0
                          ? <code>{conn.discoveredTools.slice(0, 4).join(', ')}{conn.discoveredTools.length > 4 ? ` +${conn.discoveredTools.length - 4}` : ''}</code>
                          : 'Not probed yet'}
                      </td>
                      <td>{conn.lastVerifiedAt ? conn.lastVerifiedAt.replace('T', ' ').slice(0, 19) : 'Never'}</td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <Button
                            type="button"
                            className="button secondary small"
                            pending={testingId === conn.id}
                            pendingLabel="Testing…"
                            disabled={!canOperate || testingId !== null}
                            onClick={() => void testMcpConnection(conn.id)}
                          >
                            Test &amp; discover
                          </Button>
                          {canManage ? (
                            confirmDeleteId === conn.id ? (
                              <>
                                <Button
                                  type="button"
                                  className="button small"
                                  pending={deletingId === conn.id}
                                  pendingLabel="Removing…"
                                  onClick={() => void deleteMcpConnection(conn.id)}
                                >
                                  Confirm remove
                                </Button>
                                <Button
                                  type="button"
                                  className="button secondary small"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </Button>
                              </>
                            ) : (
                              <Button
                                type="button"
                                className="button secondary small"
                                onClick={() => setConfirmDeleteId(conn.id)}
                              >
                                Disconnect
                              </Button>
                            )
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
