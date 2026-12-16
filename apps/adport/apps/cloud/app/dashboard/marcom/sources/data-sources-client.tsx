'use client';

import { useLocale } from '@/lib/i18n/vi';
import { useCallback, useState } from 'react';
import Link from 'next/link';
import type { BusinessTemplateCode, GoogleSheetsConfigSummary } from '@/lib/cloud/google-sheets-vault';
import { PlatformBadge, StatusBadge } from '@/components/v5/ads-ui-primitives';
import { formatViDate, formatViVnd } from '@/lib/i18n/vi';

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
  mappingCoverage?: {
    trackingCodes: {
      total: number;
      exactMapped: number;
      confirmed: number;
      ambiguousSuggested: number;
      unmapped: number;
      rejected: number;
      verifiedRate: number | null;
    };
    contacts: {
      totalMktContacts: number;
      mappedVerified: number;
      ambiguousSuggested: number;
      unmapped: number;
      mappingRate: number | null;
    };
    payments: {
      totalTransactions: number;
      totalAmount: number;
      allocatedTransactions: number;
      allocatedAmount: number;
      ambiguousHeldBackTransactions: number;
      ambiguousHeldBackAmount: number;
      unallocatedTransactions: number;
      unallocatedAmount: number;
      allocationRate: number | null;
      reconciliationDelta: number;
      balanced: boolean;
    };
    breakdowns?: {
      byPlatform?: Array<{ key: string; total: number; verified: number; ambiguous: number; rate: number | null }>;
      byProduct?: Array<{ key: string; total: number; verified: number; ambiguous: number; rate: number | null }>;
      byMarket?: Array<{ key: string; total: number; verified: number; ambiguous: number; rate: number | null }>;
      byMarketer?: Array<{ key: string; total: number; verified: number; ambiguous: number; rate: number | null }>;
      byCohortMonth?: Array<{ month: string; total: number; verified: number; rate: number | null }>;
    };
    windowCoverage?: {
      adsMinDate?: string | null;
      adsMaxDate?: string | null;
      businessMinDate?: string | null;
      businessMaxDate?: string | null;
    };
    policy: string;
  };
  localWorkbooksAvailable: Record<string, boolean>;
}

export interface AdsConnectionCardSummary {
  id: string;
  organizationId?: string;
  platform: 'meta_ads' | 'tiktok_ads';
  label: string;
  status: string;
  lastSyncAt: string | null;
  lastSyncStatus: string;
  totalAccounts: number;
  activeAccounts: number;
  queriedAccounts: number;
  blockedAccounts: number;
  campaignsSynced: number;
  selectedAccountIds?: string[];
  accounts: Array<{
    id: string;
    name: string;
    businessName?: string | null;
    status: string;
    mcpEnabled: boolean;
    queryable: boolean;
    unavailableReason: string | null;
    spend: number | null;
  }>;
}

export function DataSourcesClient({
  initialVault,
  initialDb,
  initialAdsConnections = [],
  workspaceScopeHint = null,
}: {
  initialVault: GoogleSheetsConfigSummary;
  initialDb: SourcesDbPayload | null;
  initialAdsConnections?: AdsConnectionCardSummary[];
  workspaceScopeHint?: string | null;
}) {
  const { text: tx } = useLocale();
  const [tab, setTab] = useState<'sheets' | 'mapping' | 'quality'>('sheets');
  const [vault, setVault] = useState<GoogleSheetsConfigSummary>(initialVault);
  const [db, setDb] = useState<SourcesDbPayload | null>(initialDb);

  const [saJsonInput, setSaJsonInput] = useState('');
  const [showJsonEditor, setShowJsonEditor] = useState(!initialVault.hasServiceAccount);
  const [mktUrl, setMktUrl] = useState(
    initialVault.sources.find((s) => s.templateCode === 'EDURA_MARKETING_V1')?.spreadsheetUrl ?? '',
  );
  const [saleUrl, setSaleUrl] = useState(
    initialVault.sources.find((s) => s.templateCode === 'EDURA_SALE_V1')?.spreadsheetUrl ?? '',
  );
  const [jlptMktUrl, setJlptMktUrl] = useState(
    initialVault.sources.find((s) => s.templateCode === 'EDURA_JLPT_MARKETING_V1')?.spreadsheetUrl ?? '',
  );
  const [jlptSaleUrl, setJlptSaleUrl] = useState(
    initialVault.sources.find((s) => s.templateCode === 'EDURA_JLPT_SALE_V1')?.spreadsheetUrl ?? '',
  );
  const [syncInterval, setSyncInterval] = useState(
    initialVault.sources[0]?.syncIntervalMinutes ?? 5,
  );
  const [importCutoff, setImportCutoff] = useState<string>('all');
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({});
  const isBusy = (key: string) => Boolean(busyKeys[key]);
  const setKeyBusy = (key: string, val: boolean) =>
    setBusyKeys((prev) => {
      if (val) return { ...prev, [key]: true };
      const next = { ...prev };
      delete next[key];
      return next;
    });
  const [selectedByConn, setSelectedByConn] = useState<Record<string, string[]>>(() => {
    const map: Record<string, string[]> = {};
    for (const c of initialAdsConnections) {
      map[c.id] = c.selectedAccountIds && c.selectedAccountIds.length > 0
        ? c.selectedAccountIds
        : c.accounts
            .filter((a) => ['ACTIVE', 'STATUS_ENABLE'].includes(a.status.toUpperCase()))
            .map((a) => a.id);
    }
    return map;
  });
  const [bmFilter, setBmFilter] = useState<string>('all');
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
    setKeyBusy(busyKey, true);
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
      await reload().catch(() => undefined);
      return null;
    } finally {
      setKeyBusy(busyKey, false);
    }
  };

  const saveAdsScope = async (conn: AdsConnectionCardSummary) => {
    if (!conn.organizationId) return;
    const ids = selectedByConn[conn.id] ?? [];
    if (ids.length === 0) {
      setError('Vui lòng chọn ít nhất 1 tài khoản quảng cáo để đồng bộ.');
      return;
    }
    const key = `scope:${conn.id}`;
    setKeyBusy(key, true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(`/api/marcom/mcp/connections/${encodeURIComponent(conn.id)}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: conn.organizationId,
          action: 'select_accounts',
          selectedAccountIds: ids,
          purgeUnselected: true,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string; purge?: { purged?: boolean; entitiesDeleted?: number; factsDeleted?: number } };
      if (!res.ok) throw new Error(body.error ?? `Lưu phạm vi thất bại (${res.status})`);
      const purgeNote = body.purge?.purged
        ? ` Đã tự động dọn ${body.purge.entitiesDeleted ?? 0} đối tượng và ${body.purge.factsDeleted ?? 0} dòng dữ liệu ngoài phạm vi.`
        : '';
      setNotice(`Đã lưu phạm vi ${ids.length} tài khoản cho ${conn.label}.${purgeNote}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu phạm vi tài khoản.');
    } finally {
      setKeyBusy(key, false);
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
    const key = `map:${row.tracking_key}`;
    setKeyBusy(key, true);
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
      setKeyBusy(key, false);
    }
  };

  const dbSources = db?.sources ?? [];
  const qualityChecks = db?.qualityChecks ?? [];
  const trackingRows = db?.trackingMap ?? [];
  const coverage = db?.mappingCoverage ?? null;
  const localAvail = db?.localWorkbooksAvailable ?? {};

  const resolveMinDateCutoff = (): string | null => {
    if (importCutoff === 'all') return null;
    if (importCutoff === '2026-09-01') return '2026-09-01';
    const days = importCutoff === '90d' ? 90 : 180;
    const d = new Date(Date.now() - days * 86_400_000);
    return d.toISOString().slice(0, 10);
  };

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Dữ liệu &amp; Kết nối (Google Sheets · Meta Ads · TikTok Ads)
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Quản trị nguồn Google Sheets EDURA, kết nối nền tảng quảng cáo, lịch đồng bộ và đối soát Tracking.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Link href="/dashboard/connections" className="btn btn-sm btn-ghost">Kết nối Meta &amp; TikTok</Link>
          <Link href="/dashboard/marcom/sync" className="btn btn-sm btn-ghost">Lịch đồng bộ Ads</Link>
        </div>
      </div>

      {/* Tabs */}
      <div className="v5-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'sheets'} className={`v5-tab ${tab === 'sheets' ? 'is-active' : ''}`} onClick={() => setTab('sheets')}>
          Google Sheets &amp; Cấu hình JSON
        </button>
        <button type="button" role="tab" aria-selected={tab === 'mapping'} className={`v5-tab ${tab === 'mapping' ? 'is-active' : ''}`} onClick={() => setTab('mapping')}>
          Đối soát Tracking &amp; Mapping ({trackingRows.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'quality'} className={`v5-tab ${tab === 'quality' ? 'is-active' : ''}`} onClick={() => setTab('quality')}>
          Kiểm tra chất lượng dữ liệu ({qualityChecks.length})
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
          {/* V9.0 Unified Vietnamese Meta & TikTok Ads Connections + Account Coverage Matrix */}
          <section style={{ background: '#fff', border: '1px solid #d6dbe3', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>Nền tảng quảng cáo (Meta Ads &amp; TikTok Ads)</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Trạng thái kết nối thực tế và độ phủ tài khoản quảng cáo trong phạm vi workspace hiện tại.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <Link href="/dashboard/marcom/sync" className="btn btn-sm btn-ghost">Lịch sử đồng bộ</Link>
                <Link href="/dashboard/connections" className="btn btn-sm btn-ghost">Quản lý OAuth / Kết nối mới</Link>
              </div>
            </div>

            {workspaceScopeHint ? (
              <div style={{ padding: '9px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, color: '#1e3a8a', fontSize: '0.82rem' }}>
                {workspaceScopeHint}
              </div>
            ) : null}

            {initialAdsConnections.length === 0 ? (
              <div style={{ fontSize: '0.83rem', color: '#64748b' }}>
                Chưa phát hiện kết nối Meta Ads hoặc TikTok Ads gắn với workspace hiện tại.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 10 }}>
                  {initialAdsConnections.map((conn) => {
                    const hasGap = conn.blockedAccounts > 0 || (conn.activeAccounts > 0 && conn.queriedAccounts < conn.activeAccounts);
                    return (
                      <div key={conn.id} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.88rem' }}>{conn.label}</strong>
                          <span
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: hasGap ? '#fffbeb' : '#f0fdf4',
                              color: hasGap ? '#92400e' : '#15803d',
                              border: `1px solid ${hasGap ? '#fde68a' : '#bbf7d0'}`,
                            }}
                          >
                            {hasGap
                              ? `Chưa đủ dữ liệu (${conn.queriedAccounts}/${conn.activeAccounts} TK · ${conn.blockedAccounts} bị chặn MCP)`
                              : `Đủ độ phủ (${conn.queriedAccounts}/${conn.activeAccounts} TK)`}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: 6 }}>
                          Phát hiện: <strong>{conn.totalAccounts}</strong> TK · Hoạt động: <strong>{conn.activeAccounts}</strong> · Chiến dịch đồng bộ: <strong>{conn.campaignsSynced}</strong>
                          {conn.lastSyncAt ? ` · Đồng bộ gần nhất: ${formatViDate(conn.lastSyncAt)}` : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {initialAdsConnections.some((c) => c.accounts.length > 0) ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {/* Meta Business Manager (BM) quick scope picker */}
                    {initialAdsConnections
                      .filter((c) => c.platform === 'meta_ads' && c.accounts.length > 0)
                      .map((conn) => {
                        const selectedSet = new Set(selectedByConn[conn.id] ?? []);
                        const bmGroups = new Map<string, AdsConnectionCardSummary['accounts']>();
                        for (const acc of conn.accounts) {
                          const bm = acc.businessName?.trim() || '(Chưa gắn BM)';
                          const list = bmGroups.get(bm) ?? [];
                          list.push(acc);
                          bmGroups.set(bm, list);
                        }
                        const sortedBms = Array.from(bmGroups.entries()).sort((a, b) => {
                          const aSelected = a[1].some((x) => selectedSet.has(x.id)) ? 0 : 1;
                          const bSelected = b[1].some((x) => selectedSet.has(x.id)) ? 0 : 1;
                          if (aSelected !== bSelected) return aSelected - bSelected;
                          return a[0].localeCompare(b[0]);
                        });
                        return (
                          <div key={`bm-picker-${conn.id}`} style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                              <div>
                                <strong style={{ fontSize: '0.84rem', color: '#0f172a' }}>
                                  Chọn phạm vi Business Manager (BM) đồng bộ cho Meta Ads
                                </strong>
                                <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                                  Đang chọn <strong>{selectedSet.size}</strong> / {conn.accounts.length} tài khoản. Bỏ chọn BM ngoài phạm vi và bấm Lưu để chỉ đồng bộ đúng BM đã chọn và tự động gỡ dữ liệu cũ ngoài phạm vi.
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                <select
                                  aria-label="Lọc theo Business Manager"
                                  className="ufb-select"
                                  value={bmFilter}
                                  onChange={(e) => setBmFilter(e.target.value)}
                                >
                                  <option value="all">Hiển thị tất cả BM ({sortedBms.length})</option>
                                  <option value="__selected__">Chỉ tài khoản đang chọn ({selectedSet.size})</option>
                                  {sortedBms.map(([bmName, list]) => (
                                    <option key={bmName} value={bmName}>{bmName} ({list.length} TK)</option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={isBusy(`scope:${conn.id}`) || !conn.organizationId}
                                  onClick={() => void saveAdsScope(conn)}
                                >
                                  {isBusy(`scope:${conn.id}`) ? 'Đang lưu & dọn...' : 'Lưu phạm vi BM & dọn ngoài phạm vi'}
                                </button>
                              </div>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              {sortedBms.map(([bmName, list]) => {
                                const bmIds = list.map((x) => x.id);
                                const selectedInBm = bmIds.filter((id) => selectedSet.has(id)).length;
                                const allChecked = selectedInBm === bmIds.length && bmIds.length > 0;
                                const someChecked = selectedInBm > 0;
                                return (
                                  <label
                                    key={bmName}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      padding: '4px 9px',
                                      borderRadius: 6,
                                      fontSize: '0.76rem',
                                      cursor: 'pointer',
                                      background: someChecked ? '#eff6ff' : '#fff',
                                      border: `1px solid ${someChecked ? '#93c5fd' : '#cbd5e1'}`,
                                      color: someChecked ? '#1e3a8a' : '#475569',
                                      fontWeight: someChecked ? 600 : 400,
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={allChecked}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        setSelectedByConn((prev) => {
                                          const next = new Set(prev[conn.id] ?? []);
                                          for (const id of bmIds) {
                                            if (checked) next.add(id);
                                            else next.delete(id);
                                          }
                                          return { ...prev, [conn.id]: Array.from(next) };
                                        });
                                      }}
                                    />
                                    <span>{bmName}</span>
                                    <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>({selectedInBm}/{bmIds.length})</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}

                    <div style={{ overflowX: 'auto' }}>
                      <table className="v5-table" style={{ fontSize: '0.8rem' }}>
                        <thead>
                          <tr>
                            <th style={{ width: 34 }}>Chọn</th>
                            <th>Nền tảng</th>
                            <th>Business Manager (BM)</th>
                            <th>Tài khoản (ID)</th>
                            <th>Trạng thái</th>
                            <th>Độ phủ đồng bộ</th>
                            <th style={{ textAlign: 'right' }}>Chi tiêu kỳ gần nhất</th>
                          </tr>
                        </thead>
                        <tbody>
                          {initialAdsConnections.flatMap((conn) => {
                            const selectedSet = new Set(selectedByConn[conn.id] ?? []);
                            return conn.accounts
                              .filter((acc) => {
                                if (conn.platform !== 'meta_ads' || bmFilter === 'all') return true;
                                if (bmFilter === '__selected__') return selectedSet.has(acc.id);
                                return (acc.businessName?.trim() || '(Chưa gắn BM)') === bmFilter;
                              })
                              .map((acc) => {
                                const inactive = !['ACTIVE', 'STATUS_ENABLE'].includes(acc.status.toUpperCase());
                                const syncedViaGraph = !inactive && !acc.mcpEnabled && acc.spend !== null;
                                const blocked = !inactive && !syncedViaGraph && (!acc.mcpEnabled || !acc.queryable);
                                const isChecked = selectedSet.has(acc.id);
                                return (
                                  <tr key={`${conn.id}-${acc.id}`} style={{ opacity: isChecked ? 1 : 0.6 }}>
                                    <td>
                                      <input
                                        type="checkbox"
                                        aria-label={`Chọn tài khoản ${acc.name}`}
                                        checked={isChecked}
                                        onChange={(e) => {
                                          const checked = e.target.checked;
                                          setSelectedByConn((prev) => {
                                            const next = new Set(prev[conn.id] ?? []);
                                            if (checked) next.add(acc.id);
                                            else next.delete(acc.id);
                                            return { ...prev, [conn.id]: Array.from(next) };
                                          });
                                        }}
                                      />
                                    </td>
                                    <td><PlatformBadge platform={conn.platform === 'meta_ads' ? 'meta' : 'tiktok'} /></td>
                                    <td>
                                      {conn.platform === 'meta_ads' ? (
                                        <span
                                          style={{
                                            display: 'inline-block',
                                            padding: '2px 7px',
                                            borderRadius: 6,
                                            fontSize: '0.74rem',
                                            fontWeight: 600,
                                            background: acc.businessName ? '#f1f5f9' : '#fafafa',
                                            color: acc.businessName ? '#1e293b' : '#94a3b8',
                                            border: '1px solid #e2e8f0',
                                          }}
                                        >
                                          {acc.businessName || 'Chưa gắn BM'}
                                        </span>
                                      ) : (
                                        <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>TikTok BC</span>
                                      )}
                                    </td>
                                    <td>
                                      <div style={{ fontWeight: 600 }}>{acc.name}</div>
                                      <code style={{ fontSize: '0.72rem', color: '#64748b' }}>{acc.id}</code>
                                    </td>
                                    <td>{acc.status}</td>
                                    <td>
                                      {syncedViaGraph ? (
                                        <span style={{ color: '#15803d', fontWeight: 600 }} title="Tự động đồng bộ qua Meta Marketing Graph API v27.0">
                                          Đã đồng bộ (Graph API v27.0)
                                        </span>
                                      ) : blocked ? (
                                        <span style={{ color: '#b91c1c', fontWeight: 600 }} title={acc.unavailableReason ?? ''}>
                                          Chặn MCP rollout (Chưa đủ dữ liệu)
                                        </span>
                                      ) : inactive ? (
                                        <span style={{ color: '#64748b' }}>Chưa kích hoạt</span>
                                      ) : (
                                        <span style={{ color: '#15803d', fontWeight: 600 }}>Đã truy vấn (MCP)</span>
                                      )}
                                    </td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                      {blocked || inactive || acc.spend === null ? '—' : formatViVnd(acc.spend)}
                                    </td>
                                  </tr>
                                );
                              });
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          {/* Step 1: Google Service Account JSON Configuration right on UI */}
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>{tx("Tài khoản dịch vụ Google (JSON được mã hóa)", "1. Google Service Account JSON (Encrypted AES-256-GCM Vault)")}</h2>
                <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  {tx("Dán hoặc tải lên tệp khóa tài khoản dịch vụ Google. Khóa được mã hóa và lưu ở máy chủ.", "Paste or upload your Google Service Account key file once. Private keys are encrypted server-side and never returned to the browser.")}
                </p>
              </div>
              <StatusBadge status={vault.hasServiceAccount ? 'ACTIVE' : 'PAUSED'} />
            </div>

            {vault.hasServiceAccount && vault.clientEmail && (
              <div style={{ padding: '10px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontSize: '0.82rem', color: '#1e3a8a' }}>
                  <strong>{tx('Chia sẻ quyền Xem (chỉ đọc) cả 2 file Google Sheets cho:', 'Share both Google Sheets (Viewer / Read-only) with:')}</strong>{' '}
                  <code style={{ background: '#fff', padding: '2px 6px', borderRadius: 4 }}>{vault.clientEmail}</code>
                  {vault.projectId ? <span style={{ marginLeft: 8, color: '#475569' }}>({tx('Dự án', 'Project')}: {vault.projectId})</span> : null}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      void navigator.clipboard?.writeText(vault.clientEmail!);
                      setCopiedEmail(true);
                      setTimeout(() => setCopiedEmail(false), 2000);
                    }}
                  >
                    {copiedEmail ? tx('Đã sao chép', 'Copied!') : tx('Sao chép Email', 'Copy Email')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setShowJsonEditor((v) => !v)}
                  >
                    {showJsonEditor ? tx('Ẩn khung nhập JSON', 'Hide JSON Editor') : tx('Cập nhật khóa JSON', 'Update JSON Key')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: '#b91c1c' }}
                    disabled={isBusy('clear_sa')}
                    onClick={async () => {
                      const res = await callSourcesApi('clear_sa', { action: 'clear_service_account' }, tx('Đã gỡ khóa tài khoản dịch vụ khỏi kho mã hóa.', 'Removed Service Account JSON from vault.'));
                      if (res) setShowJsonEditor(true);
                    }}
                  >
                    {tx('Gỡ khóa', 'Remove Key')}
                  </button>
                </div>
              </div>
            )}

            {showJsonEditor && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <label htmlFor="sa-json-input" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    {tx('Dán tệp JSON Tài khoản dịch vụ hoặc tải lên file .json:', 'Paste Service Account JSON or upload .json key file:')}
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
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={!saJsonInput.trim() || isBusy('save_sa')}
                    onClick={async () => {
                      const res = await callSourcesApi(
                        'save_sa',
                        { action: 'save_service_account', serviceAccountJson: saJsonInput },
                        tx('Đã xác thực và lưu khóa JSON vào kho mã hóa máy chủ.', 'Service Account JSON validated and saved in encrypted server vault.'),
                      );
                      if (res) {
                        setSaJsonInput('');
                        setShowJsonEditor(false);
                      }
                    }}
                  >
                    {isBusy('save_sa') ? tx('Đang mã hóa & lưu...', 'Encrypting & Saving...') : tx('Lưu khóa vào kho mã hóa', 'Save Service Account JSON')}
                  </button>
                  {vault.hasServiceAccount && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowJsonEditor(false)}>
                      {tx('Hủy', 'Cancel')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Step 2: Marketing & Sale Sheet URLs + Instant Local XLSX Sync */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 14 }}>
            {([
              {
                code: 'EDURA_MARKETING_V1' as BusinessTemplateCode,
                title: tx('Marketing Kaiwa (EDURA_MARKETING_V1)', 'Marketing Kaiwa — EDURA_MARKETING_V1'),
                subtitle: tx('Đọc trực tiếp sheet nguồn: C3 K, C2B, L8, L8_JLPT, Data dưới 3 tháng, Tên ads.', 'Reads raw source sheets: C3 K, C2B, L8, L8_JLPT, Data dưới 3 tháng, Tên ads'),
                urlValue: mktUrl,
                setUrl: setMktUrl,
              },
              {
                code: 'EDURA_SALE_V1' as BusinessTemplateCode,
                title: tx('Sale Kaiwa (EDURA_SALE_V1)', 'Sale Kaiwa — EDURA_SALE_V1'),
                subtitle: tx('Đọc trực tiếp sheet nguồn: Total, C3, Tên sale, L4, L8new và tự động lọc trùng giao dịch học phí.', 'Reads raw source sheets: Total, C3, Tên sale, L4, L8new with payment deduplication'),
                urlValue: saleUrl,
                setUrl: setSaleUrl,
              },
              {
                code: 'EDURA_JLPT_MARKETING_V1' as BusinessTemplateCode,
                title: tx('Marketing JLPT (EDURA_JLPT_MARKETING_V1)', 'Marketing JLPT — EDURA_JLPT_MARKETING_V1'),
                subtitle: tx('Đọc trực tiếp từ 1. BC MKT JLPT 2021: C3 J, C2B (JLPT), L6, L8 (tự động chống trùng với L8_JLPT).', 'Reads raw source sheets from 1. BC MKT JLPT 2021: C3 J, C2B, L6, L8'),
                urlValue: jlptMktUrl,
                setUrl: setJlptMktUrl,
              },
              {
                code: 'EDURA_JLPT_SALE_V1' as BusinessTemplateCode,
                title: tx('Sale JLPT (EDURA_JLPT_SALE_V1)', 'Sale JLPT — EDURA_JLPT_SALE_V1'),
                subtitle: tx('Nguồn Edura_ Sales_MKT_HỌP 2026 (cấp quyền Viewer cho Service Account để kích hoạt đồng bộ).', 'Source: Edura_ Sales_MKT_HỌP 2026 (grant Viewer access to Service Account)'),
                urlValue: jlptSaleUrl,
                setUrl: setJlptSaleUrl,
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
                    <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>{tx('Đường dẫn Google Sheets (Chỉ đọc):', 'Google Sheets URL (Read-only):')}</label>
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
                      {tx('Tự động đồng bộ:', 'Auto-sync:')}
                      <select
                        className="ufb-select"
                        value={syncInterval}
                        onChange={(e) => setSyncInterval(Number(e.target.value))}
                      >
                        <option value={1}>{tx('Mỗi phút', 'Every 1 min')}</option>
                        <option value={3}>{tx('Mỗi 3 phút', 'Every 3 min')}</option>
                        <option value={5}>{tx('Mỗi 5 phút', 'Every 5 min')}</option>
                        <option value={15}>{tx('Mỗi 15 phút', 'Every 15 min')}</option>
                      </select>
                    </label>
                    <label style={{ fontSize: '0.76rem', color: '#475569', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {tx('Lịch sử:', 'History:')}
                      <select
                        className="ufb-select"
                        value={importCutoff}
                        onChange={(e) => setImportCutoff(e.target.value)}
                      >
                        <option value="all">{tx('Toàn bộ lịch sử', 'Full History (All rows)')}</option>
                        <option value="2026-09-01">{tx('Từ 01/09/2026', 'Since 2026-09-01')}</option>
                        <option value="180d">{tx('180 ngày qua', 'Last 180 days')}</option>
                        <option value="90d">{tx('90 ngày qua', 'Last 90 days')}</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={!tpl.urlValue.trim() || !vault.hasServiceAccount || isBusy(`live:${tpl.code}`)}
                      onClick={() =>
                        void callSourcesApi(
                          `live:${tpl.code}`,
                          {
                            action: 'sync_google_sheet',
                            templateCode: tpl.code,
                            spreadsheetUrl: tpl.urlValue,
                            syncIntervalMinutes: syncInterval,
                            minDateCutoff: resolveMinDateCutoff(),
                          },
                          tx(`Đã đồng bộ trực tiếp Google Sheet (${tpl.code}) vào hệ thống.`, `Synced live Google Sheet (${tpl.code}) into PostgreSQL.`),
                        )
                      }
                    >
                      {isBusy(`live:${tpl.code}`) ? tx('Đang đồng bộ...', 'Syncing Google Sheet...') : tx('Xác minh & Đồng bộ URL', 'Verify & Sync Live URL')}
                    </button>
                    {localAvail[tpl.code] && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={isBusy(`xlsx:${tpl.code}`)}
                        onClick={() =>
                          void callSourcesApi(
                            `xlsx:${tpl.code}`,
                            {
                              action: 'sync_local_xlsx',
                              templateCode: tpl.code,
                              minDateCutoff: resolveMinDateCutoff(),
                            },
                            tx(`Đã nhập và chuẩn hóa dữ liệu từ file Excel nội bộ (${tpl.code}).`, `Imported & normalized local EDURA workbook (${tpl.code}).`),
                          )
                        }
                      >
                        {isBusy(`xlsx:${tpl.code}`) ? tx('Đang nhập Excel...', 'Importing XLSX...') : tx('Đồng bộ từ file Excel nội bộ', 'Sync Local EDURA XLSX')}
                      </button>
                    )}
                  </div>

                  {dbRow && (
                    <div style={{ padding: '8px 10px', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.76rem', color: '#334155' }}>
                      <div>
                        <strong>{tx('Đã lưu trong hệ thống:', 'Persisted in DB:')}</strong>{' '}
                        {Object.entries(dbRow.row_counts ?? {})
                          .map(([k, v]) => `${k}: ${Number(v).toLocaleString('vi-VN')}`)
                          .join(' · ')}
                      </div>
                      <div style={{ color: '#64748b', marginTop: 2 }}>
                        {tx('Nguồn:', 'Source:')} <code>{dbRow.source_kind}</code> · {tx('Dữ liệu đến ngày:', 'Max date:')} <strong>{formatViDate(dbRow.source_max_date)}</strong> · {tx('Đồng bộ lúc:', 'Last synced:')} {dbRow.last_synced_at?.slice(0, 19).replace('T', ' ') ?? '—'} UTC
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {coverage && (
            <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1rem' }}>Độ phủ mã theo dõi và phân bổ học phí</h2>
                  <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>{coverage.policy}</p>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span className={`v7-readiness-badge is-${(coverage.contacts.mappingRate ?? 0) >= 0.4 ? 'ready' : (coverage.contacts.mappingRate ?? 0) >= 0.05 ? 'partial' : 'insufficient'}`}>
                    Độ sẵn sàng: {(coverage.contacts.mappingRate ?? 0) >= 0.4 ? 'Sẵn sàng tối ưu' : 'Đủ phân tích · Chưa tự động hóa'}
                  </span>
                  <StatusBadge status={coverage.payments.balanced ? 'ACTIVE' : 'ERROR'} />
                </div>
              </div>
              {coverage.windowCoverage && (
                <div style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', fontSize: '0.76rem', color: '#92400e' }}>
                  <strong>Chênh lệch cửa sổ lịch sử:</strong> Dữ liệu Ads live đã đồng bộ từ <strong>{formatViDate(coverage.windowCoverage.adsMinDate)} → {formatViDate(coverage.windowCoverage.adsMaxDate)}</strong>, trong khi dữ liệu kinh doanh Google Sheets/XLSX trải từ <strong>{formatViDate(coverage.windowCoverage.businessMinDate)} → {formatViDate(coverage.windowCoverage.businessMaxDate)}</strong>. Độ cân bằng thanh toán (Delta = 0) chỉ xác nhận không thất thoát, không đồng nghĩa 100% attribution.
                </div>
              )}
              <div className="v5-kpi-strip">
                <div className="v5-kpi">
                  <div className="v5-kpi-label">Mã Tracking (Xác thực / Tổng)</div>
                  <div className="v5-kpi-value">
                    {coverage.trackingCodes.confirmed.toLocaleString('vi-VN')} / {coverage.trackingCodes.total.toLocaleString('vi-VN')}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                    Chính xác: {coverage.trackingCodes.exactMapped} · Mơ hồ: {coverage.trackingCodes.ambiguousSuggested} · Chưa map: {coverage.trackingCodes.unmapped}
                  </div>
                </div>
                <div className="v5-kpi">
                  <div className="v5-kpi-label">{tx("C3 tiếp thị đã đối chiếu mã", "Contact MKT C3 đã map xác thực")}</div>
                  <div className="v5-kpi-value">
                    {coverage.contacts.mappedVerified.toLocaleString('vi-VN')} / {coverage.contacts.totalMktContacts.toLocaleString('vi-VN')}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                    Tỷ lệ: {coverage.contacts.mappingRate !== null ? `${(coverage.contacts.mappingRate * 100).toFixed(1)}%` : '—'} · Mơ hồ: {coverage.contacts.ambiguousSuggested}
                  </div>
                </div>
                <div className="v5-kpi">
                  <div className="v5-kpi-label">Học phí phân bổ vào Ads xác thực</div>
                  <div className="v5-kpi-value">
                    {formatViVnd(coverage.payments.allocatedAmount)}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                    {coverage.payments.allocatedTransactions} giao dịch · Giữ lại (mơ hồ): {formatViVnd(coverage.payments.ambiguousHeldBackAmount)}
                  </div>
                </div>
                <div className="v5-kpi">
                  <div className="v5-kpi-label">Học phí chưa phân bổ &amp; Độ lệch</div>
                  <div className="v5-kpi-value">
                    {formatViVnd(coverage.payments.unallocatedAmount)}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: coverage.payments.balanced ? '#047857' : '#b91c1c' }}>
                    Tổng: {formatViVnd(coverage.payments.totalAmount)} · Độ lệch: {coverage.payments.reconciliationDelta} ₫ ({coverage.payments.balanced ? tx('Cân bằng', 'BALANCED') : tx('Có độ lệch', 'MISMATCH')})
                  </div>
                </div>
              </div>

              {/* Multi-Dimensional Attribution Coverage Breakdown */}
              {coverage.breakdowns && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10, marginTop: 12 }}>
                  {([
                    ['Theo Nền tảng', coverage.breakdowns.byPlatform],
                    ['Theo Sản phẩm', coverage.breakdowns.byProduct],
                    ['Theo Thị trường', coverage.breakdowns.byMarket],
                    ['Theo Marketer (Top)', coverage.breakdowns.byMarketer?.slice(0, 6)],
                  ] as const).map(([title, rows]) => (
                    <div key={title} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 10, background: '#f8fafc' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.8rem', marginBottom: 6 }}>{title}</div>
                      {(rows ?? []).length === 0 ? (
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>Chưa có dữ liệu</div>
                      ) : (rows ?? []).map((r) => (
                        <div key={r.key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', padding: '2px 0' }}>
                          <span><strong>{r.key}</strong> ({r.verified.toLocaleString('vi-VN')}/{r.total.toLocaleString('vi-VN')})</span>
                          <span style={{ color: (r.rate ?? 0) >= 0.3 ? '#047857' : '#92400e', fontWeight: 600 }}>
                            {r.rate !== null ? `${(r.rate * 100).toFixed(1)}%` : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
          <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '1rem' }}>{tx('Đối chiếu mã theo dõi và phân loại kinh doanh', 'Ad Tracking & Business Classification Map')}</h2>
          <p style={{ margin: '0 0 12px', fontSize: '0.8rem', color: '#64748b' }}>
            {tx('Các mã khớp chính xác (Bậc 1–3) tự động xác thực. Các gợi ý mơ hồ (Bậc 5–6) chỉ được phân bổ doanh thu sau khi bạn xác nhận bên dưới.', 'Tier 1/3 exact matches auto-verify. Tier 5/6 suggestions never allocate revenue until confirmed by Owner below.')}
          </p>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>{tx("Mã theo dõi trong Sheets", "Tracking Key (Sheets)")}</th>
                  <th>{tx("Nền tảng", "Platform")}</th>
                  <th>{tx("Quảng cáo hoặc chiến dịch khớp", "Matched Ad / Campaign")}</th>
                  <th>{tx("Mức khớp", "Tier")}</th>
                  <th>{tx("Sản phẩm / Thị trường / Nhân viên tiếp thị", "Product / Market / Marketer")}</th>
                  <th>{tx("Trạng thái", "Status")}</th>
                  <th className="is-num">{tx("Thao tác", "Action")}</th>
                </tr>
              </thead>
              <tbody>
                {trackingRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                      {tx("Đồng bộ dữ liệu tiếp thị hoặc tư vấn để có mã theo dõi.", "Sync Marketing or Sale data first to populate tracking keys.")}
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
                        {row.ad_name ?? row.ad_id ?? row.campaign_id ?? <span style={{ color: '#94a3b8' }}>{tx('Chưa liên kết', 'Unlinked')}</span>}
                      </td>
                      <td>{tx('Bậc', 'Tier')} {row.match_tier} ({Math.round((row.confidence ?? 0) * 100)}%)</td>
                      <td style={{ fontSize: '0.78rem' }}>
                        {row.product_code.toUpperCase()} · {row.market_code.toUpperCase()} · {row.marketer_code ?? '—'}
                      </td>
                      <td><StatusBadge status={row.status === 'verified' ? 'ACTIVE' : row.status === 'rejected' ? 'ERROR' : 'PAUSED'} /></td>
                      <td className="is-num">
                        {row.status !== 'verified' ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={isBusy(`map:${row.tracking_key}`)}
                            onClick={() => void verifyTrackingRow(row, 'verified')}
                          >
                            {tx("Xác nhận", "Confirm")}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            disabled={isBusy(`map:${row.tracking_key}`)}
                            onClick={() => void verifyTrackingRow(row, 'rejected')}
                          >
                            {tx("Gỡ liên kết", "Unlink")}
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
        </div>
      )}

      {tab === 'quality' && (
        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '1rem' }}>{tx('Kiểm tra chất lượng dữ liệu và đối soát bảng tính', 'Data Quality & Spreadsheet Reconciliation')}</h2>
          <div className="v5-table-wrap">
            <table className="v5-table">
              <thead>
                <tr>
                  <th>{tx("Mức độ", "Severity")}</th>
                  <th>{tx("Nguồn", "Source")}</th>
                  <th>{tx("Nhóm lỗi", "Category")}</th>
                  <th>{tx("Vấn đề", "Issue")}</th>
                  <th className="is-num">{tx("Số dòng ảnh hưởng", "Affected")}</th>
                </tr>
              </thead>
              <tbody>
                {qualityChecks.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                      {tx("Chưa ghi nhận lỗi chất lượng dữ liệu.", "No data quality issues logged yet.")}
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
