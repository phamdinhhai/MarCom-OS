'use client';

import { useCallback, useState } from 'react';
import type { BusinessTemplateCode, GoogleSheetsConfigSummary } from '@/lib/cloud/google-sheets-vault';
import { PlatformBadge, StatusBadge } from '@/components/v5/ads-ui-primitives';

interface SourcesDbPayload {
  sources: Array<{
    id: string;
    source_kind: string;
    template_code: string;
    name: string;
    spreadsheet_url: string | null;
    spreadsheet_id: string | null;
    auth_mode: string;
    sync_interval_minutes: number;
    status: string;
    last_synced_at: string | null;
    source_max_date: string | null;
    row_counts: Record<string, number>;
  }>;
  qualityChecks: Array<{
    check_key: string;
    source_code: string;
    category: string;
    severity: string;
    title: string;
    detail: string;
    affected_count: number;
    status: string;
    detected_at: string;
  }>;
  trackingMap: Array<{
    tracking_key: string;
    provider: string | null;
    campaign_id: string | null;
    ad_id: string | null;
    ad_name: string | null;
    match_tier: number;
    confidence: number;
    status: string;
    product_code: string;
    market_code: string;
    marketer_code: string | null;
    campaign_purpose: string | null;
  }>;
  localWorkbooksAvailable: Record<string, boolean>;
}

export function DataSourcesClient({
  initialVault,
  initialDb,
}: {
  initialVault: GoogleSheetsConfigSummary;
  initialDb: SourcesDbPayload | null;
}) {
  const [tab, setTab] = useState<'sheets' | 'mapping' | 'quality'>('sheets');
  const [vault, setVault] = useState<GoogleSheetsConfigSummary>(initialVault);
  const [db, setDb] = useState<SourcesDbPayload | null>(initialDb);

  const [saJsonInput, setSaJsonInput] = useState('');
  const [mktUrl, setMktUrl] = useState(
    initialVault.sources.find((s) => s.templateCode === 'EDURA_MARKETING_V1')?.spreadsheetUrl ?? '',
  );
  const [saleUrl, setSaleUrl] = useState(
    initialVault.sources.find((s) => s.templateCode === 'EDURA_SALE_V1')?.spreadsheetUrl ?? '',
  );
  const [syncInterval, setSyncInterval] = useState(
    initialVault.sources[0]?.syncIntervalMinutes ?? 5,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const reload = useCallback(async () => {
    const res = await fetch('/api/marcom/v6/sources', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { vault: GoogleSheetsConfigSummary; db: SourcesDbPayload | null };
      setVault(data.vault);
      setDb(data.db);
    }
  }, []);

  const callSourcesApi = async (busyKey: string, payload: Record<string, unknown>, successMsg: string) => {
    setBusy(busyKey);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; vault?: GoogleSheetsConfigSummary; result?: Record<string, unknown> };
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      if (data.vault) setVault(data.vault);
      setNotice(successMsg);
      await reload();
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setSaJsonInput(reader.result);
    };
    reader.readAsText(file);
  };

  const verifyTrackingRow = async (row: SourcesDbPayload['trackingMap'][number], nextStatus: 'verified' | 'rejected') => {
    setBusy(`map:${row.tracking_key}`);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'manage',
          kind: 'tracking_map',
          action: 'upsert',
          item: { ...row, status: nextStatus, match_tier: nextStatus === 'verified' ? 7 : row.match_tier, confidence: nextStatus === 'verified' ? 1.0 : 0.0 },
        }),
      });
      if (!res.ok) throw new Error('Failed to update tracking mapping.');
      setNotice(`Updated mapping "${row.tracking_key}" → ${nextStatus}.`);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mapping update failed.');
    } finally {
      setBusy(null);
    }
  };

  const dbSources = db?.sources ?? [];
  const qualityChecks = db?.qualityChecks ?? [];
  const trackingRows = db?.trackingMap ?? [];
  const localAvail = db?.localWorkbooksAvailable ?? {};

  return (
    <div className="v5-page">
      <div>
        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
          Business Data Sources (Google Sheets · EDURA Templates)
        </h1>
        <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
          Configure Google Service Account JSON securely in UI, connect private Marketing &amp; Sale Sheets by URL (read-only), or sync local EDURA workbooks with strict PII stripping
        </p>
      </div>

      {/* Tabs */}
      <div className="v5-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'sheets'} className={`v5-tab ${tab === 'sheets' ? 'is-active' : ''}`} onClick={() => setTab('sheets')}>
          Google Sheets &amp; JSON Setup
        </button>
        <button type="button" role="tab" aria-selected={tab === 'mapping'} className={`v5-tab ${tab === 'mapping' ? 'is-active' : ''}`} onClick={() => setTab('mapping')}>
          Data Mapping ({trackingRows.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'quality'} className={`v5-tab ${tab === 'quality' ? 'is-active' : ''}`} onClick={() => setTab('quality')}>
          Data Quality Checks ({qualityChecks.length})
        </button>
      </div>

      {notice && (
        <div style={{ padding: '10px 14px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, color: '#065f46', fontSize: '0.84rem' }}>
          {notice}
        </div>
      )}
      {error && (
        <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#991b1b', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      {tab === 'sheets' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Step 1: Google Service Account JSON Configuration right on UI */}
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>1. Google Service Account JSON (Encrypted AES-256-GCM Vault)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Paste or upload your Google Service Account key file once. Private keys are encrypted server-side and never returned to the browser.
                </p>
              </div>
              <StatusBadge status={vault.hasServiceAccount ? 'ACTIVE' : 'PAUSED'} />
            </div>

            {vault.hasServiceAccount && vault.clientEmail && (
              <div style={{ padding: '10px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontSize: '0.82rem', color: '#1e3a8a' }}>
                  <strong>Share both Google Sheets (Viewer / Read-only) with:</strong>{' '}
                  <code style={{ background: '#fff', padding: '2px 6px', borderRadius: 4 }}>{vault.clientEmail}</code>
                  {vault.projectId ? <span style={{ marginLeft: 8, color: '#475569' }}>(Project: {vault.projectId})</span> : null}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      void navigator.clipboard?.writeText(vault.clientEmail!);
                      setCopiedEmail(true);
                      setTimeout(() => setCopiedEmail(false), 2000);
                    }}
                  >
                    {copiedEmail ? 'Copied!' : 'Copy Email'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={busy !== null}
                    onClick={() => void callSourcesApi('clear_sa', { action: 'clear_service_account' }, 'Removed Service Account JSON from vault.')}
                  >
                    Remove Key
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <label htmlFor="sa-json-input" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                  Paste Service Account JSON or upload `.json` key file:
                </label>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
                  style={{ fontSize: '0.78rem' }}
                />
              </div>
              <textarea
                id="sa-json-input"
                rows={4}
                placeholder='{"type": "service_account", "project_id": "...", "client_email": "...@....iam.gserviceaccount.com", "private_key": "-----BEGIN PRIVATE KEY-----\n..."}'
                value={saJsonInput}
                onChange={(e) => setSaJsonInput(e.target.value)}
                style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontFamily: 'var(--font-mono), monospace', fontSize: '0.76rem' }}
              />
              <div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!saJsonInput.trim() || busy !== null}
                  onClick={async () => {
                    const res = await callSourcesApi(
                      'save_sa',
                      { action: 'save_service_account', serviceAccountJson: saJsonInput },
                      'Service Account JSON validated and saved in encrypted server vault.',
                    );
                    if (res) setSaJsonInput('');
                  }}
                >
                  {busy === 'save_sa' ? 'Encrypting & Saving...' : 'Save Service Account JSON'}
                </button>
              </div>
            </div>
          </section>

          {/* Step 2: Marketing & Sale Sheet URLs + Instant Local XLSX Sync */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 14 }}>
            {([
              {
                code: 'EDURA_MARKETING_V1' as BusinessTemplateCode,
                title: 'Marketing Data — Template EDURA_MARKETING_V1',
                subtitle: 'Reads raw source sheets: C3 K, C2B, L8, L8_JLPT, Data dưới 3 tháng, Tên ads (skips broken derived reports)',
                urlValue: mktUrl,
                setUrl: setMktUrl,
              },
              {
                code: 'EDURA_SALE_V1' as BusinessTemplateCode,
                title: 'Sale Data — Template EDURA_SALE_V1',
                subtitle: 'Reads raw source sheets: Total, C3, Tên sale, L4, L8new (fixes thompt omission, L8 double-count & AE/AF shift)',
                urlValue: saleUrl,
                setUrl: setSaleUrl,
              },
            ]).map((tpl) => {
              const dbRow = dbSources.find((s) => s.template_code === tpl.code);
              const vaultRow = vault.sources.find((s) => s.templateCode === tpl.code);
              return (
                <section key={tpl.code} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '0.96rem' }}>{tpl.title}</h3>
                      <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>{tpl.subtitle}</p>
                    </div>
                    <StatusBadge status={dbRow ? 'ACTIVE' : 'PAUSED'} />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Google Sheets URL (Read-only):</label>
                    <input
                      type="url"
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      value={tpl.urlValue}
                      onChange={(e) => tpl.setUrl(e.target.value)}
                      style={{ width: '100%', padding: '7px 10px', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <label style={{ fontSize: '0.76rem', color: '#475569', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      Auto-sync:
                      <select
                        value={syncInterval}
                        onChange={(e) => setSyncInterval(Number(e.target.value))}
                        style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.78rem' }}
                      >
                        <option value={1}>Every 1 min</option>
                        <option value={3}>Every 3 min</option>
                        <option value={5}>Every 5 min</option>
                        <option value={15}>Every 15 min</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={!tpl.urlValue.trim() || !vault.hasServiceAccount || busy !== null}
                      onClick={() =>
                        void callSourcesApi(
                          `live:${tpl.code}`,
                          {
                            action: 'sync_google_sheet',
                            templateCode: tpl.code,
                            spreadsheetUrl: tpl.urlValue,
                            syncIntervalMinutes: syncInterval,
                          },
                          `Synced live Google Sheet (${tpl.code}) into PostgreSQL.`,
                        )
                      }
                    >
                      {busy === `live:${tpl.code}` ? 'Syncing Google Sheet...' : 'Verify & Sync Live URL'}
                    </button>
                    {localAvail[tpl.code] && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={busy !== null}
                        onClick={() =>
                          void callSourcesApi(
                            `xlsx:${tpl.code}`,
                            { action: 'sync_local_xlsx', templateCode: tpl.code },
                            `Imported & normalized local EDURA workbook (${tpl.code}) into PostgreSQL.`,
                          )
                        }
                      >
                        {busy === `xlsx:${tpl.code}` ? 'Importing XLSX...' : 'Sync Local EDURA XLSX'}
                      </button>
                    )}
                  </div>

                  {dbRow && (
                    <div style={{ padding: '8px 10px', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.76rem', color: '#334155' }}>
                      <div>
                        <strong>Persisted in PostgreSQL:</strong>{' '}
                        {Object.entries(dbRow.row_counts ?? {})
                          .map(([k, v]) => `${k}: ${Number(v).toLocaleString()}`)
                          .join(' · ')}
                      </div>
                      <div style={{ color: '#64748b', marginTop: 2 }}>
                        Source: <code>{dbRow.source_kind}</code> · Max date: <strong>{dbRow.source_max_date ?? '—'}</strong> · Last synced: {dbRow.last_synced_at?.slice(0, 19).replace('T', ' ') ?? '—'} UTC
                      </div>
                    </div>
                  )}
                  {vaultRow?.lastMessage && (
                    <div style={{ fontSize: '0.74rem', color: vaultRow.lastStatus === 'error' ? '#b91c1c' : '#047857' }}>
                      {vaultRow.lastMessage}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'mapping' && (
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>7-Tier Ad Tracking &amp; Business Classification Map</h2>
          <p style={{ margin: '0 0 12px', fontSize: '0.8rem', color: '#64748b' }}>
            Tier 1/3 exact matches auto-verify. Tier 5/6 suggestions never allocate revenue until confirmed by Owner below.
          </p>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Tracking Key (Sheets)</th>
                  <th>Platform</th>
                  <th>Matched Ad / Campaign</th>
                  <th>Tier</th>
                  <th>Product / Market / Marketer</th>
                  <th>Status</th>
                  <th className="is-num">Action</th>
                </tr>
              </thead>
              <tbody>
                {trackingRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                      Sync Marketing or Sale data first to populate tracking keys.
                    </td>
                  </tr>
                ) : (
                  trackingRows.map((row) => (
                    <tr key={row.tracking_key}>
                      <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <strong>{row.tracking_key}</strong>
                      </td>
                      <td><PlatformBadge platform={row.provider} /></td>
                      <td style={{ fontSize: '0.78rem' }}>
                        {row.ad_name ?? row.ad_id ?? row.campaign_id ?? <span style={{ color: '#94a3b8' }}>Unlinked</span>}
                      </td>
                      <td>Tier {row.match_tier} ({Math.round((row.confidence ?? 0) * 100)}%)</td>
                      <td style={{ fontSize: '0.78rem' }}>
                        {row.product_code.toUpperCase()} · {row.market_code.toUpperCase()} · {row.marketer_code ?? '—'}
                      </td>
                      <td><StatusBadge status={row.status === 'verified' ? 'ACTIVE' : row.status === 'rejected' ? 'ERROR' : 'PAUSED'} /></td>
                      <td className="is-num">
                        {row.status !== 'verified' ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busy === `map:${row.tracking_key}`}
                            onClick={() => void verifyTrackingRow(row, 'verified')}
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            disabled={busy === `map:${row.tracking_key}`}
                            onClick={() => void verifyTrackingRow(row, 'rejected')}
                          >
                            Unlink
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'quality' && (
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>Data Quality &amp; Spreadsheet Reconciliation Checks</h2>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Source</th>
                  <th>Category</th>
                  <th>Issue</th>
                  <th className="is-num">Affected</th>
                </tr>
              </thead>
              <tbody>
                {qualityChecks.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                      No data quality issues logged yet.
                    </td>
                  </tr>
                ) : (
                  qualityChecks.map((dq) => (
                    <tr key={dq.check_key}>
                      <td><StatusBadge status={dq.severity === 'critical' ? 'ERROR' : dq.severity === 'warning' ? 'PAUSED' : 'ACTIVE'} /></td>
                      <td><code>{dq.source_code}</code></td>
                      <td>{dq.category}</td>
                      <td>
                        <strong>{dq.title}</strong>
                        <div style={{ fontSize: '0.76rem', color: '#475569' }}>{dq.detail}</div>
                      </td>
                      <td className="is-num"><strong>{dq.affected_count.toLocaleString()}</strong></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
