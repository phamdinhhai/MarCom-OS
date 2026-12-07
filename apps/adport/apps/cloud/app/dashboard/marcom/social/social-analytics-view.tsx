'use client';

import { useState } from 'react';
import { Button } from '@/components/controls';
import { Notice } from '@/components/feedback';
import { ProviderLogo } from '@/components/logos';
import type { StoredMcpConnectionSummary } from '@/lib/cloud/mcp-connection-store';
import type { SocialChannelId, SocialChannelSpec, SocialFixturePreview } from '@/lib/cloud/social-analytics';
import type { MarcomSocialPostRow, MarcomSocialProfileRow, MarcomSocialReport } from '@/lib/marcom-analytics';

type Props = {
  organizationId: string;
  canOperate: boolean;
  channels: SocialChannelSpec[];
  liveSocialConnections?: StoredMcpConnectionSummary[];
  socialReport?: MarcomSocialReport | null;
  filterFrom?: string;
  filterTo?: string;
};

function formatCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Unknown';
  return value.toLocaleString('en-US');
}

function formatRate(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Unknown';
  return `${(value <= 1 ? value * 100 : value).toFixed(1)}%`;
}

function formatSeconds(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Unknown';
  return `${value.toFixed(1)}s`;
}

export function SocialAnalyticsView({
  organizationId,
  canOperate,
  channels,
  liveSocialConnections = [],
  socialReport = null,
  filterFrom = '',
  filterTo = '',
}: Props) {
  const [busyChannel, setBusyChannel] = useState<SocialChannelId | null>(null);
  const [syncingConnId, setSyncingConnId] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{ tone: 'info' | 'error'; message: string } | null>(null);
  const [errors, setErrors] = useState<Partial<Record<SocialChannelId, string>>>({});
  const [previews, setPreviews] = useState<Partial<Record<SocialChannelId, SocialFixturePreview>>>({});

  async function runLiveSocialSync(connectionId: string) {
    if (!canOperate) return;
    setSyncingConnId(connectionId);
    setSyncFeedback(null);
    try {
      const response = await fetch(`/api/marcom/mcp/connections/${connectionId}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          organizationId,
          action: 'sync_now',
          preset: '30d',
        }),
      });
      const payload = await response.json().catch(() => ({})) as {
        ok?: boolean;
        rows?: unknown[];
        postgres?: { persisted?: boolean };
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        setSyncFeedback({ tone: 'error', message: payload.error ?? 'Could not sync TikTok Social connection.' });
        return;
      }
      setSyncFeedback({
        tone: 'info',
        message: `Synced ${payload.rows?.length ?? 0} live organic TikTok post(s)${payload.postgres?.persisted ? ' and persisted to PostgreSQL' : ''}.`,
      });
      if (typeof window !== 'undefined') window.location.reload();
    } catch {
      setSyncFeedback({ tone: 'error', message: 'TikTok Social sync endpoint is unreachable.' });
    } finally {
      setSyncingConnId(null);
    }
  }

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

  const dbProfiles: MarcomSocialProfileRow[] = socialReport?.profiles ?? [];
  const dbPosts: MarcomSocialPostRow[] = socialReport?.posts ?? [];
  const hasPostgresSocial = dbProfiles.length > 0 || dbPosts.length > 0;
  const primaryLiveConn = liveSocialConnections[0] ?? null;

  // Fallback to live MCP snapshot only if Postgres sync has not run yet
  const fallbackSnapshotPosts = !hasPostgresSocial && primaryLiveConn?.lastLiveReport?.rows
    ? primaryLiveConn.lastLiveReport.rows
    : [];

  const totalViewsKnown = dbPosts.length > 0 && dbPosts.every(p => p.video_views != null)
    ? dbPosts.reduce((s, p) => s + (p.video_views ?? 0), 0)
    : null;
  const totalLikesKnown = dbPosts.length > 0 && dbPosts.every(p => p.likes != null)
    ? dbPosts.reduce((s, p) => s + (p.likes ?? 0), 0)
    : null;

  return (
    <div className="stack">
      {/* LIVE TIKTOK SOCIAL SECTION (Strictly organic, separate from paid Ads spend) */}
      {(primaryLiveConn || hasPostgresSocial) ? (
        <section className="card" aria-label="Live TikTok Social organic analytics" data-live-social-section="tiktok_social">
          <div className="card-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div className="saas-platform-badge" aria-hidden="true">
                <ProviderLogo name="tiktok_social" />
              </div>
              <div>
                <h2>TikTok Social · Organic Performance</h2>
                <p className="hint" style={{ margin: 0 }}>
                  Live authorized organic profile &amp; posts via Official TikTok Social MCP — strictly separate from paid TikTok Ads spend.
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="saas-pill live">
                ● {hasPostgresSocial ? 'Verified live (PostgreSQL)' : 'Verified live (MCP snapshot)'}
              </span>
              {primaryLiveConn ? (
                <Button
                  type="button"
                  className="button small"
                  pending={syncingConnId === primaryLiveConn.id}
                  pendingLabel="Syncing…"
                  disabled={!canOperate || syncingConnId !== null}
                  onClick={() => void runLiveSocialSync(primaryLiveConn.id)}
                >
                  Sync TikTok Social now
                </Button>
              ) : null}
            </div>
          </div>

          <div className="card-body stack">
            {syncFeedback ? <Notice tone={syncFeedback.tone}>{syncFeedback.message}</Notice> : null}

            {/* Date filter for published posts */}
            <form method="get" className="performance-toolbar" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', alignItems: 'flex-end' }}>
              <label>
                Published from
                <input className="control-input" type="date" name="from" defaultValue={filterFrom} />
              </label>
              <label>
                Published to
                <input className="control-input" type="date" name="to" defaultValue={filterTo} />
              </label>
              <button type="submit" className="button secondary small">Filter posts</button>
              {(filterFrom || filterTo) ? (
                <a className="button secondary small" href="/dashboard/marcom/social">Clear dates</a>
              ) : null}
            </form>

            {/* Profile KPIs — ungranted scopes explicitly render Unknown, never fabricated */}
            {dbProfiles.length > 0 ? (
              dbProfiles.map(profile => (
                <div key={`${profile.connection_id}:${profile.account_id}`} className="stack" style={{ gap: '0.65rem' }}>
                  <p className="hint" style={{ margin: 0 }}>
                    Account: <strong>{profile.display_name ?? profile.account_id}</strong>
                    {profile.username ? ` (@${profile.username})` : ''}
                    {' · '}Last synced to PostgreSQL: {profile.synced_at.replace('T', ' ').slice(0, 16)} UTC
                  </p>
                  <div className="metrics" aria-label="TikTok Social profile metrics">
                    <div className="metric"><div className="metric-label">Followers</div><div className="metric-value">{formatCount(profile.followers_count)}</div></div>
                    <div className="metric"><div className="metric-label">Following</div><div className="metric-value">{formatCount(profile.following_count)}</div></div>
                    <div className="metric"><div className="metric-label">Total Likes</div><div className="metric-value">{formatCount(profile.total_likes)}</div></div>
                    <div className="metric"><div className="metric-label">Synced Posts</div><div className="metric-value">{dbPosts.length}</div></div>
                    <div className="metric"><div className="metric-label">Post Views (known)</div><div className="metric-value">{formatCount(totalViewsKnown)}</div></div>
                    <div className="metric"><div className="metric-label">Post Likes (known)</div><div className="metric-value">{formatCount(totalLikesKnown)}</div></div>
                  </div>
                </div>
              ))
            ) : primaryLiveConn ? (
              <p className="hint" style={{ margin: 0 }}>
                Connected as <strong>{primaryLiveConn.discoveredAccounts?.[0]?.name ?? primaryLiveConn.label}</strong>. Click <strong>Sync TikTok Social now</strong> to persist organic history into PostgreSQL.
              </p>
            ) : null}

            {/* Organic Content Table */}
            {dbPosts.length > 0 ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Post / Caption</th>
                      <th>Post ID</th>
                      <th>Published</th>
                      <th>Views</th>
                      <th>Reach</th>
                      <th>Likes</th>
                      <th>Comments</th>
                      <th>Shares</th>
                      <th>Favorites</th>
                      <th>Avg Watch</th>
                      <th>Full Watch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dbPosts.map(post => (
                      <tr key={post.post_id}>
                        <td>{post.caption ?? 'TikTok Video (caption scope not granted)'}</td>
                        <td><code>{post.post_id}</code></td>
                        <td>{post.published_at ? post.published_at.slice(0, 10) : 'Unknown'}</td>
                        <td>{formatCount(post.video_views)}</td>
                        <td>{formatCount(post.reach)}</td>
                        <td>{formatCount(post.likes)}</td>
                        <td>{formatCount(post.comments)}</td>
                        <td>{formatCount(post.shares)}</td>
                        <td>{formatCount(post.favorites)}</td>
                        <td>{formatSeconds(post.average_time_watched)}</td>
                        <td>{formatRate(post.full_video_watched_rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : fallbackSnapshotPosts.length > 0 ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Post ID</th>
                      <th>Caption</th>
                      <th>Views</th>
                      <th>Likes</th>
                      <th>Comments</th>
                      <th>Shares</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fallbackSnapshotPosts.map((row, idx) => (
                      <tr key={`${String(row.item_id ?? idx)}`}>
                        <td><code>{String(row.item_id ?? '—')}</code></td>
                        <td>{String(row.caption ?? 'TikTok Video')}</td>
                        <td>{formatCount(typeof row.video_views === 'number' ? row.video_views : null)}</td>
                        <td>{formatCount(typeof row.likes === 'number' ? row.likes : null)}</td>
                        <td>{formatCount(typeof row.comments === 'number' ? row.comments : null)}</td>
                        <td>{formatCount(typeof row.shares === 'number' ? row.shares : null)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty">No organic TikTok posts match the current date filter.</p>
            )}

            <p className="hint" style={{ margin: 0 }}>
              Note: Metrics displaying <code>Unknown</code> reflect optional TikTok Social scopes not yet granted on the current account token — unavailable metrics are never estimated or coerced to zero.
            </p>
          </div>
        </section>
      ) : null}

      {/* CHANNEL READINESS & FIXTURE PREVIEWS (Facebook Pages, Instagram Business, TikTok Social contract) */}
      {channels.map(channel => {
        const preview = previews[channel.id];
        const error = errors[channel.id];
        const isLiveConnected = channel.id === 'tiktok_social' && Boolean(primaryLiveConn);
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
              <span className={`status ${isLiveConnected || channel.readiness === 'READY_LIVE' ? '' : 'warn'}`}>
                {isLiveConnected ? 'Live connected (Official MCP)' : channel.readiness === 'READY_LIVE' ? 'Live credentials configured' : 'Live setup required'}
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
