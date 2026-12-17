'use client';

import { useLocale } from '@/lib/i18n/vi';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import type { V5CoverageResponse } from '@/lib/marcom-v5';
import type { StoredMcpConnectionSummary } from '@/lib/cloud/mcp-connection-store';
import { PlatformBadge, StatusBadge } from '@/components/v5/ads-ui-primitives';
import { AskAiButton } from '@/components/v7/global-copilot';

export function DataSyncClient({
  initialCoverage,
  initialConnections,
}: {
  initialCoverage: V5CoverageResponse | null;
  initialConnections: StoredMcpConnectionSummary[];
}) {
  const { text: tx } = useLocale();
  const [coverage, setCoverage] = useState<V5CoverageResponse | null>(initialCoverage);
  const [preset, setPreset] = useState<'7d' | '30d' | '90d' | '180d' | '365d' | 'custom'>('30d');
  const [customFrom, setCustomFrom] = useState(() => new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10));
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [cadence, setCadence] = useState<number>(initialConnections[0]?.syncState?.intervalMinutes ?? 60);
  const [syncingTarget, setSyncingTarget] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reloadCoverage = useCallback(async () => {
    try {
      const res = await fetch('/api/marcom/v5/coverage', { cache: 'no-store' });
      if (res.ok) {
        setCoverage((await res.json()) as V5CoverageResponse);
      }
    } catch {
      // ignore
    }
  }, []);

  const triggerSync = async (opts: { platform: 'all' | 'meta' | 'tiktok'; advertiserId?: string; label: string }) => {
    setSyncingTarget(opts.label);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v5/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync',
          platform: opts.platform,
          advertiserId: opts.advertiserId ?? 'all',
          preset,
          ...(preset === 'custom' ? { from: customFrom, to: customTo } : {}),
        }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        results?: Array<{ label: string; ok: boolean; rowsSynced?: number; accountsSynced?: number; error?: string }>;
      };
      if (!res.ok) throw new Error(body.error ?? `Sync failed (${res.status})`);
      const summary = (body.results ?? [])
        .map((r) => (r.ok ? `${r.label}: ${r.rowsSynced ?? 0} active campaigns across ${r.accountsSynced ?? 0} accounts` : `${r.label}: ${r.error}`))
        .join(' · ');
      setNotice(summary || 'Sync completed.');
      await reloadCoverage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncingTarget(null);
    }
  };

  const updateSchedule = async (minutes: number) => {
    setCadence(minutes);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v5/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_schedule', platform: 'all', intervalMinutes: minutes }),
      });
      if (!res.ok) throw new Error('Failed to update background sync cadence.');
      setNotice(minutes === 0 ? 'Background auto-sync set to Manual only.' : `Background auto-sync schedule updated to every ${minutes} minutes.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Schedule update failed.');
    }
  };

  const platforms = coverage?.platforms ?? [];
  const accounts = coverage?.accounts ?? [];
  const ledger = coverage?.ledger ?? [];

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>Đồng bộ dữ liệu &amp; Độ phủ lịch sử</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Đồng bộ đầy đủ 5 cấp (Tài khoản → Chiến dịch → Nhóm QC → Quảng cáo → Nội dung) vào PostgreSQL bền vững
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <AskAiButton
            label="Kiểm tra độ mới dữ liệu"
            prompt="Kiểm tra tình trạng đồng bộ mới nhất của Meta Ads, TikTok Ads và Google Sheets EDURA; cảnh báo nếu có nguồn dữ liệu bị trễ hoặc lỗi."
          />
          <Link href="/dashboard/marcom/sources" className="btn btn-sm btn-ghost">Nguồn Google Sheets</Link>
          <Link href="/dashboard/connections" className="btn btn-sm btn-ghost">Quản lý kết nối</Link>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={syncingTarget !== null}
            onClick={() => void triggerSync({ platform: 'all', label: 'all' })}
          >
            {syncingTarget === 'all' ? 'Đang đồng bộ Meta + TikTok...' : 'Đồng bộ tất cả nền tảng'}
          </button>
        </div>
      </div>

      {/* Sync Controls & Backfill Bar */}
      <div className="v5-toolbar">
        <div className="v5-toolbar-group">
          <strong style={{ fontSize: '0.8rem' }}>Cửa sổ đồng bộ / Backfill:</strong>
          <select
            aria-label={tx("Khoảng ngày bổ sung", "Backfill window")}
            value={preset}
            onChange={(e) => setPreset(e.target.value as '7d' | '30d' | '90d' | '180d' | '365d' | 'custom')}
            style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem', background: '#fff' }}
          >
            <option value="7d">7 ngày gần nhất (tăng dần)</option>
            <option value="30d">30 ngày gần nhất (tiêu chuẩn)</option>
            <option value="90d">{tx("Bổ sung 90 ngày gần nhất", "90 ngày gần nhất (backfill)")}</option>
            <option value="180d">{tx("Bổ sung 6 tháng gần nhất (180 ngày)", "6 tháng gần nhất (backfill)")}</option>
            <option value="365d">{tx("Bổ sung 12 tháng gần nhất (365 ngày)", "12 tháng gần nhất (backfill)")}</option>
            <option value="custom">{tx("Chọn khoảng ngày cần bổ sung", "Tùy chọn khoảng backfill")}</option>
          </select>
          {preset === 'custom' && (
            <>
              <input
                type="date"
                aria-label={tx("Bổ sung từ ngày", "Backfill date from")}
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
              <span>→</span>
              <input
                type="date"
                aria-label={tx("Bổ sung đến ngày", "Backfill date to")}
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
            </>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={syncingTarget !== null}
            onClick={() => void triggerSync({ platform: 'meta', label: 'meta' })}
          >
            {syncingTarget === 'meta' ? 'Syncing Meta...' : 'Sync Meta Ads'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={syncingTarget !== null}
            onClick={() => void triggerSync({ platform: 'tiktok', label: 'tiktok' })}
          >
            {syncingTarget === 'tiktok' ? 'Syncing TikTok...' : 'Sync TikTok Ads'}
          </button>
        </div>

        <div className="v5-toolbar-group" style={{ marginLeft: 'auto' }}>
          <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Background schedule:
            <select
              value={cadence}
              onChange={(e) => void updateSchedule(Number(e.target.value))}
              style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem', background: '#fff' }}
            >
              <option value={15}>{tx("Mỗi 15 phút", "Every 15 min")}</option>
              <option value={60}>{tx("Mỗi giờ", "Every 60 min")}</option>
              <option value={360}>{tx("Mỗi 6 giờ", "Every 6 hours")}</option>
              <option value={0}>{tx("Chỉ đồng bộ thủ công", "Manual only")}</option>
            </select>
          </label>
        </div>
      </div>

      {notice && (
        <div role="status" style={{ padding: '10px 14px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, color: '#065f46', fontSize: '0.84rem' }}>
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      {/* Platform Coverage Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 14 }}>
        {platforms.map((p) => (
          <section key={p.provider} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <PlatformBadge platform={p.provider} />
              <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                {p.minDate && p.maxDate ? `${p.minDate} → ${p.maxDate}` : 'No daily facts yet'}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, fontSize: '0.76rem' }}>
              {[
                ['Accounts', p.accounts],
                ['Campaigns', p.campaigns],
                ['Ad Sets', p.adsets],
                ['Ads', p.ads],
                ['Creatives', p.creatives],
              ].map(([lbl, cnt]) => (
                <div key={String(lbl)} style={{ padding: '6px 8px', background: '#f8fafc', borderRadius: 7, border: '1px solid #e2e8f0' }}>
                  <div style={{ color: '#64748b', fontSize: '0.68rem' }}>{lbl}</div>
                  <strong style={{ fontSize: '0.95rem' }}>{Number(cnt).toLocaleString()}</strong>
                </div>
              ))}
            </div>
            <div style={{ fontSize: '0.76rem', color: '#475569' }}>
              Daily facts persisted: <strong>{p.factRows.account}</strong> acct/day · <strong>{p.factRows.campaign}</strong> camp/day · <strong>{p.factRows.adset}</strong> adset/day · <strong>{p.factRows.ad}</strong> ad/day · <strong>{p.breakdownRows}</strong> breakdown rows
            </div>
          </section>
        ))}
      </div>

      {/* Per-Account Coverage Table */}
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
        <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>{tx('Độ phủ dữ liệu theo tài khoản', 'Account coverage')} ({accounts.length})</h2>
        <div className="v5-table-wrap">
          <table className="v5-table">
            <thead>
              <tr>
                <th>{tx("Tài khoản", "Account")}</th>
                <th>{tx("Nền tảng", "Platform")}</th>
                <th>{tx("Trạng thái", "Status")}</th>
                <th>{tx("Tiền tệ / Múi giờ", "Currency / TZ")}</th>
                <th className="is-num">{tx("Chiến dịch", "Campaigns")}</th>
                <th className="is-num">{tx("Nhóm quảng cáo", "Ad Sets")}</th>
                <th className="is-num">{tx("Quảng cáo", "Ads")}</th>
                <th className="is-num">{tx("Dòng dữ liệu ngày", "Daily Rows")}</th>
                <th>{tx("Khoảng ngày", "Date Range")}</th>
                <th className="is-num">{tx("Thao tác", "Action")}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                    {tx('Chưa có tài khoản được đồng bộ. Chọn Đồng bộ tất cả nền tảng để bắt đầu.', 'No synced accounts yet. Select Sync All Platforms to begin.')}
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const totalFacts = acc.factCounts.account + acc.factCounts.campaign + acc.factCounts.adset + acc.factCounts.ad;
                  const key = `${acc.provider}:${acc.account_id}`;
                  return (
                    <tr key={key}>
                      <td>
                        <strong>{acc.account_name}</strong>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>ID: {acc.account_id}</div>
                      </td>
                      <td><PlatformBadge platform={acc.provider} /></td>
                      <td><StatusBadge status={acc.status} /></td>
                      <td style={{ fontSize: '0.78rem' }}>{acc.currency} · {acc.source_timezone}</td>
                      <td className="is-num">{acc.entityCounts.campaign}</td>
                      <td className="is-num">{acc.entityCounts.adset}</td>
                      <td className="is-num">{acc.entityCounts.ad}</td>
                      <td className="is-num">{totalFacts.toLocaleString()}</td>
                      <td style={{ fontSize: '0.78rem' }}>{acc.minDate && acc.maxDate ? `${acc.minDate} → ${acc.maxDate}` : '—'}</td>
                      <td className="is-num">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={syncingTarget !== null}
                          onClick={() => void triggerSync({ platform: acc.provider, advertiserId: acc.account_id, label: key })}
                        >
                          {syncingTarget === key ? 'Syncing...' : 'Sync'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* PostgreSQL Sync Ledger */}
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
        <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>{tx("Lịch sử đồng bộ gần đây", "PostgreSQL Sync Ledger (Recent Jobs)")}</h2>
        <div className="v5-table-wrap" style={{ maxHeight: 340 }}>
          <table className="v5-table">
            <thead>
              <tr>
                <th>{tx("Thời gian (UTC)", "Time (UTC)")}</th>
                <th>{tx("Nền tảng", "Platform")}</th>
                <th>{tx("Loại dữ liệu", "Resource")}</th>
                <th>{tx("Khoảng ngày", "Window")}</th>
                <th>{tx("Trạng thái", "Status")}</th>
                <th>{tx("Chi tiết", "Details")}</th>
              </tr>
            </thead>
            <tbody>
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#64748b' }}>
                    {tx("Chưa có lần đồng bộ nào.", "No sync ledger entries yet.")}
                  </td>
                </tr>
              ) : (
                ledger.map((job) => (
                  <tr key={job.id}>
                    <td style={{ fontSize: '0.78rem' }}>{job.updated_at.slice(0, 19).replace('T', ' ')}</td>
                    <td><PlatformBadge platform={job.provider} /></td>
                    <td><code>{job.resource}</code></td>
                    <td style={{ fontSize: '0.78rem' }}>{job.window_start} → {job.window_end}</td>
                    <td><StatusBadge status={job.status} /></td>
                    <td style={{ fontSize: '0.76rem', color: '#475569' }}>
                      {job.error_category
                        ? `Error: ${job.error_category}`
                        : job.metrics
                          ? Object.entries(job.metrics)
                              .slice(0, 4)
                              .map(([k, v]) => `${k}=${String(v)}`)
                              .join(', ')
                          : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
