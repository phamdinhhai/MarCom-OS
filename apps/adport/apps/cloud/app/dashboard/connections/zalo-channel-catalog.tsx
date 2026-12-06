'use client';

import { useState } from 'react';
import { Button } from '@/components/controls';
import { Notice } from '@/components/feedback';
import type {
  ZaloCatalogSnapshot,
  ZaloChannelMethodId,
  ZaloMethodStatus,
  ZaloProbeResult,
} from '@/lib/cloud/zalo-catalog';

type Props = {
  organizationId: string;
  canManage: boolean;
  canOperate?: boolean;
  catalog: ZaloCatalogSnapshot;
};

type ProbeState = {
  busyKey: string | null;
  errors: Partial<Record<ZaloChannelMethodId, string>>;
  results: Partial<Record<ZaloChannelMethodId, ZaloProbeResult>>;
};

function categoryBadge(method: ZaloMethodStatus['method']): string {
  switch (method.category) {
    case 'official_api':
      return 'Official Zalo API';
    case 'isolated_external_service':
      return 'Isolated external service · Compliance-gated';
    case 'unsupported_policy':
      return 'Hard-locked · Unsupported policy';
  }
}

export function ZaloChannelCatalog({
  organizationId,
  canManage,
  canOperate,
  catalog,
}: Props) {
  const effectiveOperate = canOperate ?? canManage;
  const [state, setState] = useState<ProbeState>({
    busyKey: null,
    errors: {},
    results: {},
  });

  async function runTestConnection(methodId: Exclude<ZaloChannelMethodId, 'zalo_personal_unofficial'>, profileId: string) {
    if (!canManage) return;
    const busyKey = `${methodId}:${profileId}`;
    setState(prev => ({
      ...prev,
      busyKey,
      errors: { ...prev.errors, [methodId]: undefined },
    }));
    try {
      const response = await fetch('/api/marcom/zalo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          method: methodId,
          operation: 'test_connection',
          profileId,
        }),
      });
      const payload = await response.json().catch(() => ({})) as ZaloProbeResult & { error?: string };
      if (!response.ok) {
        setState(prev => ({
          ...prev,
          busyKey: null,
          errors: { ...prev.errors, [methodId]: payload.error ?? 'Zalo connection check failed.' },
        }));
        return;
      }
      setState(prev => ({
        ...prev,
        busyKey: null,
        results: { ...prev.results, [methodId]: payload },
        errors: { ...prev.errors, [methodId]: undefined },
      }));
    } catch {
      setState(prev => ({
        ...prev,
        busyKey: null,
        errors: { ...prev.errors, [methodId]: 'Could not reach the Zalo readiness endpoint.' },
      }));
    }
  }

  return (
    <section className="card" aria-label="Zalo messaging channels">
      <div className="card-head">
        <h2>Zalo channels</h2>
        <span className="card-note">Dedicated internal evaluation · Official &amp; compliance boundaries</span>
      </div>
      <div className="card-body stack">
        <p className="hint">
          Zalo channels are managed separately from paid-media OAuth and commerce adapters. Credentials stay in server-side
          vault/environment storage (<code>MARCOM_ZALO_PROFILES</code>). Personal cookie, QR, IMEI, and unofficial session
          fields are permanently rejected.
        </p>

        <div className="dashboard-grid">
          {catalog.methods.map(entry => {
            const { method } = entry;
            const probeResult = state.results[method.id];
            const probeError = state.errors[method.id];
            const isPolicyLocked = entry.readiness === 'unsupported_policy' || method.id === 'zalo_personal_unofficial';

            return (
              <article
                className="card"
                key={method.id}
                aria-label={`${method.name} Zalo channel`}
                data-zalo-method={method.id}
                data-zalo-readiness={entry.readiness}
              >
                <div className="card-head">
                  <h3>{method.name}</h3>
                  <span className={`status ${entry.statusTone}`}>{entry.statusLabel}</span>
                </div>
                <div className="card-body stack">
                  <p>
                    <strong>Classification</strong><br />
                    {categoryBadge(method)}
                  </p>
                  <p>
                    <strong>Connection method</strong><br />
                    {method.connectionMethod}
                  </p>
                  {method.requiredCredentialKeys.length > 0 ? (
                    <p>
                      <strong>Server-side credential keys</strong><br />
                      <code>{method.requiredCredentialKeys.join(', ')}</code>
                    </p>
                  ) : (
                    <p>
                      <strong>Server-side credential keys</strong><br />
                      None permitted (policy-locked)
                    </p>
                  )}
                  <p>
                    <strong>Scope &amp; capabilities</strong><br />
                    {method.summary}
                  </p>

                  {method.externalServiceNote ? (
                    <Notice tone="info">{method.externalServiceNote}</Notice>
                  ) : null}

                  {isPolicyLocked ? (
                    <Notice tone="error">{method.policyNote}</Notice>
                  ) : (
                    <p className="hint">{method.policyNote}</p>
                  )}

                  {entry.profiles.length > 0 ? (
                    <div className="stack" aria-label={`${method.name} server profiles`}>
                      <p><strong>Server profiles ({entry.profiles.length})</strong></p>
                      <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                        {entry.profiles.map(profile => {
                          const busyKey = `${method.id}:${profile.id}`;
                          return (
                            <li
                              key={profile.id}
                              className="stack"
                              style={{ borderTop: '1px solid var(--line-soft)', paddingTop: '0.6rem', gap: '0.4rem' }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <span>{profile.label} · <code>{profile.origin}</code></span>
                                <span className={`status ${profile.canTestConnection ? '' : 'warn'}`}>
                                  {profile.provenance === 'fixture' ? 'Loopback fixture' : 'Live unverified'}
                                </span>
                              </div>
                              {profile.canTestConnection && method.id !== 'zalo_personal_unofficial' ? (() => {
                                const testableMethodId = method.id;
                                return canManage ? (
                                  <div>
                                    <Button
                                      type="button"
                                      className="button secondary small"
                                      pending={state.busyKey === busyKey}
                                      pendingLabel="Checking…"
                                      disabled={state.busyKey !== null}
                                      onClick={() => void runTestConnection(testableMethodId, profile.id)}
                                    >
                                      Test fixture connection
                                    </Button>
                                  </div>
                                ) : (
                                  <span className="hint">
                                    {effectiveOperate
                                      ? 'Owner or admin access is required to run Zalo connection checks.'
                                      : 'Read-only access: connection checks require owner or admin access.'}
                                  </span>
                                );
                              })() : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  {entry.blockers.length > 0 ? (
                    <div className="stack">
                      <p><strong>Required gates / blockers</strong></p>
                      <ul className="hint" style={{ margin: 0, paddingLeft: '1.1rem' }}>
                        {entry.blockers.map(blocker => (
                          <li key={blocker}>{blocker}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {probeError ? <Notice tone="error">{probeError}</Notice> : null}

                  {probeResult ? (
                    <Notice tone="info">
                      {[
                        'Loopback fixture reachable',
                        probeResult.serviceName ? `service: ${probeResult.serviceName}` : null,
                        probeResult.accountLabel ? `account: ${probeResult.accountLabel}` : null,
                        `HTTP ${probeResult.httpStatus}`,
                      ].filter(Boolean).join(' · ')}
                    </Notice>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
