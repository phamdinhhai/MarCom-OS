'use client';

import { useState } from 'react';
import { Button } from '@/components/controls';
import { Notice } from '@/components/feedback';
import { ProviderLogo } from '@/components/logos';
import type { SocialChannelId, SocialChannelSpec, SocialFixturePreview } from '@/lib/cloud/social-analytics';

type Props = {
  organizationId: string;
  canOperate: boolean;
  channels: SocialChannelSpec[];
};

export function SocialAnalyticsView({ organizationId, canOperate, channels }: Props) {
  const [busyChannel, setBusyChannel] = useState<SocialChannelId | null>(null);
  const [errors, setErrors] = useState<Partial<Record<SocialChannelId, string>>>({});
  const [previews, setPreviews] = useState<Partial<Record<SocialChannelId, SocialFixturePreview>>>({});

  async function runFixturePreview(channel: SocialChannelId) {
    if (!canOperate) return;
    setBusyChannel(channel);
    setErrors(prev => ({ ...prev, [channel]: undefined }));
    try {
      const response = await fetch('/api/marcom/social', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          channel,
          action: 'fixture_preview',
        }),
      });
      const payload = await response.json().catch(() => ({})) as SocialFixturePreview & { error?: string };
      if (!response.ok) {
        setErrors(prev => ({ ...prev, [channel]: payload.error ?? 'Could not run social preview.' }));
        setBusyChannel(null);
        return;
      }
      setPreviews(prev => ({ ...prev, [channel]: payload }));
      setBusyChannel(null);
    } catch {
      setErrors(prev => ({ ...prev, [channel]: 'Social analytics endpoint is unreachable.' }));
      setBusyChannel(null);
    }
  }

  return (
    <div className="stack">
      {channels.map(channel => {
        const preview = previews[channel.id];
        const error = errors[channel.id];
        return (
          <article key={channel.id} className="card" data-social-channel={channel.id}>
            <div className="card-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div className="saas-platform-badge" aria-hidden="true">
                  <ProviderLogo name={channel.id} />
                </div>
                <div>
                  <h2>{channel.name}</h2>
                  <p className="hint">{channel.capabilities.join(' · ')}</p>
                </div>
              </div>
              <span className={`status ${channel.readiness === 'READY_LIVE' ? '' : 'warn'}`}>
                {channel.readiness === 'READY_LIVE' ? 'Live credentials configured' : 'Live setup required'}
              </span>
            </div>
            <div className="card-body stack">
              <dl className="detail-list">
                <dt>Required scopes</dt>
                <dd><code>{channel.requiredScopes.join(', ')}</code></dd>
                <dt>Webhook verification</dt>
                <dd>{channel.webhookContract}</dd>
                <dt>Live configuration</dt>
                <dd>{channel.ownerAction}</dd>
              </dl>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                <Button
                  type="button"
                  className="button secondary small"
                  pending={busyChannel === channel.id}
                  pendingLabel="Loading preview…"
                  disabled={!canOperate || busyChannel !== null}
                  onClick={() => void runFixturePreview(channel.id)}
                >
                  Load fixture preview
                </Button>
              </div>

              {error ? <Notice tone="error">{error}</Notice> : null}

              {preview ? (
                <div className="stack" role="status" aria-live="polite">
                  <p className="hint">
                    <strong>{preview.provenance}</strong> · {preview.account.name} ({preview.account.handle}) · Followers: {preview.account.followers?.toLocaleString('en-US') ?? 'Unknown'}
                  </p>
                  <div className="metrics">
                    {preview.insights.map(item => (
                      <div key={item.metric} className="metric">
                        <div className="metric-label">{item.metric}</div>
                        <div className="metric-value">{item.value == null ? 'Unknown' : item.value.toLocaleString('en-US')}</div>
                        <div className="hint">{item.period}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Content</th>
                          <th>Published</th>
                          <th>Views</th>
                          <th>Likes</th>
                          <th>Comments</th>
                          <th>Shares</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.content.map(item => (
                          <tr key={item.id}>
                            <td>{item.title}</td>
                            <td>{item.publishedAt.slice(0, 10)}</td>
                            <td>{item.views?.toLocaleString('en-US') ?? 'Unknown'}</td>
                            <td>{item.likes?.toLocaleString('en-US') ?? 'Unknown'}</td>
                            <td>{item.comments?.toLocaleString('en-US') ?? 'Unknown'}</td>
                            <td>{item.shares?.toLocaleString('en-US') ?? 'Unknown'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}
