'use client';

import { useState } from 'react';
import { Button } from '@/components/controls';
import { Notice } from '@/components/feedback';
import type {
  ApprovedMcpEndpointSummary,
  McpDiscoveryResult,
  McpReadinessState,
  OfficialMcpProfileSpec,
} from '@/lib/cloud/mcp-operations';

type Props = {
  organizationId: string;
  canOperate: boolean;
  endpoints: ApprovedMcpEndpointSummary[];
  officialMethods: OfficialMcpProfileSpec[];
};

type ProbeState = {
  busyEndpointId: string | null;
  errors: Record<string, string | undefined>;
  results: Record<string, McpDiscoveryResult | undefined>;
};

function readinessBadge(state: McpReadinessState): { label: string; className: string } {
  switch (state) {
    case 'READY_LIVE':
      return { label: 'Ready · Live verified', className: 'status' };
    case 'READY_FIXTURE':
      return { label: 'Ready · Fixture', className: 'status' };
    case 'BLOCKED_EXTERNAL':
      return { label: 'Blocked · External approval', className: 'status warn' };
    case 'DISABLED':
      return { label: 'Disabled', className: 'status neutral' };
    case 'NOT_CONFIGURED':
    default:
      return { label: 'Configuration required', className: 'status warn' };
  }
}

export function McpProviderCatalog({
  organizationId,
  canOperate,
  endpoints,
  officialMethods,
}: Props) {
  const [state, setState] = useState<ProbeState>({
    busyEndpointId: null,
    errors: {},
    results: {},
  });

  async function runTestDiscover(endpointId: string) {
    if (!canOperate) return;
    setState(prev => ({
      ...prev,
      busyEndpointId: endpointId,
      errors: { ...prev.errors, [endpointId]: undefined },
    }));
    try {
      const response = await fetch('/api/marcom/mcp/operations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          endpointId,
          operation: 'test_discover',
        }),
      });
      const payload = await response.json().catch(() => ({})) as McpDiscoveryResult & { error?: string };
      if (!response.ok) {
        setState(prev => ({
          ...prev,
          busyEndpointId: null,
          errors: { ...prev.errors, [endpointId]: payload.error ?? 'MCP discovery failed.' },
        }));
        return;
      }
      setState(prev => ({
        ...prev,
        busyEndpointId: null,
        results: { ...prev.results, [endpointId]: payload },
        errors: { ...prev.errors, [endpointId]: undefined },
      }));
    } catch {
      setState(prev => ({
        ...prev,
        busyEndpointId: null,
        errors: { ...prev.errors, [endpointId]: 'Could not reach the MCP operations endpoint.' },
      }));
    }
  }

  return (
    <section className="card" aria-label="Official MCP endpoints">
      <div className="card-head">
        <h2>Official MCP &amp; approved read-only endpoints</h2>
        <span className="card-note">Read-only allowlist · Server-side credentials only</span>
      </div>
      <div className="card-body stack">
        <p className="hint">
          Approved MCP endpoints are configured server-side via <code>MARCOM_MCP_ENDPOINT_REGISTRY</code>.
          Live Meta and TikTok MCP endpoints remain externally blocked until app approval, OAuth/PKCE authorization,
          and live verification are completed.
        </p>

        {endpoints.length > 0 ? (
          <div className="dashboard-grid">
            {endpoints.map(endpoint => {
              const badge = readinessBadge(endpoint.readiness.state);
              const canTest = canOperate && (
                endpoint.readiness.state === 'READY_FIXTURE' || endpoint.readiness.state === 'READY_LIVE'
              );
              const discovery = state.results[endpoint.id];
              const error = state.errors[endpoint.id];

              return (
                <article
                  className="card"
                  key={endpoint.id}
                  aria-label={`${endpoint.label} MCP endpoint`}
                  data-mcp-endpoint={endpoint.id}
                  data-mcp-readiness={endpoint.readiness.state}
                >
                  <div className="card-head">
                    <h3>{endpoint.label}</h3>
                    <span className={badge.className}>{badge.label}</span>
                  </div>
                  <div className="card-body stack">
                    <p className="hint">
                      Profile: <code>{endpoint.profile}</code> · Provenance:{' '}
                      <code>{endpoint.provenance}</code> · Scoped accounts: {endpoint.allowedAccountCount}
                    </p>
                    <p className="hint">
                      Allowed tools: <code>{endpoint.allowedTools.join(', ')}</code>
                    </p>
                    {endpoint.readiness.blockers.length > 0 ? (
                      <Notice tone="info">{endpoint.readiness.blockers.join(' ')}</Notice>
                    ) : null}
                    {canTest ? (
                      <div>
                        <Button
                          className="button secondary small"
                          type="button"
                          pending={state.busyEndpointId === endpoint.id}
                          pendingLabel="Testing…"
                          onClick={() => void runTestDiscover(endpoint.id)}
                        >
                          Test &amp; discover
                        </Button>
                      </div>
                    ) : null}
                    {error ? <Notice tone="error">{error}</Notice> : null}
                    {discovery ? (
                      <Notice tone="info">
                        Discovered {discovery.accounts.length} scoped account{discovery.accounts.length === 1 ? '' : 's'}
                        {' '}and {discovery.availableAllowedTools.length} allowlisted tool{discovery.availableAllowedTools.length === 1 ? '' : 's'}
                        {discovery.server ? ` (${discovery.server.name} ${discovery.server.version})` : ''}.
                      </Notice>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <Notice tone="info">
            No approved MCP endpoints are configured for this workspace yet. Add entries to{' '}
            <code>MARCOM_MCP_ENDPOINT_REGISTRY</code> on the Adport server to enable fixture or verified live MCP discovery.
          </Notice>
        )}

        <div className="dashboard-grid">
          {officialMethods.map(spec => {
            const matched = endpoints.filter(endpoint => endpoint.profile === spec.profile);
            return (
              <article
                className="card"
                key={spec.profile}
                aria-label={`${spec.label} profile`}
                data-mcp-profile={spec.profile}
              >
                <div className="card-head">
                  <h3>{spec.label}</h3>
                  <span className={`status ${matched.length > 0 ? '' : 'neutral'}`}>
                    {matched.length > 0 ? `${matched.length} configured` : 'Not configured'}
                  </span>
                </div>
                <div className="card-body stack">
                  {spec.canonicalEndpoints.length > 0 ? (
                    <p className="hint">Endpoint: <code>{spec.canonicalEndpoints.join(', ')}</code></p>
                  ) : null}
                  <p className="hint">
                    Required scopes: <code>{spec.requiredScopes.join(', ')}</code>
                    {spec.pkceMethod ? ` · PKCE ${spec.pkceMethod}` : ''}
                  </p>
                  <p className="hint">{spec.liveVerificationNote}</p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
