'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { V5SavedReport } from '@/lib/marcom-v5';
import { formatViDate } from '@/lib/i18n/vi';

function resolveOriginMeta(report: V5SavedReport): { label: string; href: string } {
  const cfg = (report.config ?? {}) as Record<string, unknown>;
  if (cfg.kind === 'business_performance_v81') {
    const ctx = (cfg.context ?? {}) as Record<string, unknown>;
    const scope = String(ctx.scope ?? 'marketing');
    const encoded = encodeURIComponent(JSON.stringify(cfg));
    if (scope.startsWith('sale')) {
      return {
        label: 'Hiệu quả Sale',
        href: `/dashboard/marcom/reports/sale?bao-cao=${encoded}`,
      };
    }
    return {
      label: 'Hiệu quả Marketing',
      href: `/dashboard/marcom/reports/marketing?bao-cao=${encoded}`,
    };
  }
  return {
    label: 'Quản lý quảng cáo',
    href: `/dashboard/marcom/explorer?reportId=${encodeURIComponent(report.id)}`,
  };
}

export function SavedReportLibraryClient({
  initialReports,
}: {
  initialReports: V5SavedReport[];
}) {
  const [reports, setReports] = useState<V5SavedReport[]>(initialReports);
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const visible = reports.filter((r) =>
    `${r.name} ${r.description ?? ''}`.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')),
  );

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/marcom/v5/saved-reports?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Không thể xóa báo cáo đã lưu.');
      setReports((prev) => prev.filter((r) => r.id !== id));
      setConfirmDeleteId(null);
      setStatusMessage('Đã xóa cấu hình báo cáo khỏi thư viện.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Lỗi xóa báo cáo.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="v5-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Báo cáo của tôi (Thư viện cấu hình đã lưu)
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Bấm <strong>Mở báo cáo</strong> để khôi phục đúng bộ lọc, phân nhóm và góc nhìn thời gian ngay trong không gian báo cáo gốc.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/dashboard/marcom/reports/marketing" className="btn btn-sm btn-primary" style={{ textDecoration: 'none' }}>
            + Tạo cấu hình từ Marketing
          </Link>
          <Link href="/dashboard/marcom/reports/sale" className="btn btn-sm btn-ghost" style={{ textDecoration: 'none' }}>
            + Từ Hiệu quả Sale
          </Link>
        </div>
      </div>

      {statusMessage && (
        <div role="status" style={{ padding: '9px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, color: '#1e3a8a', fontSize: '0.83rem' }}>
          {statusMessage}
        </div>
      )}

      <section className="business-panel">
        <div className="business-section-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0 }}>Danh sách báo cáo đã lưu ({visible.length})</h2>
            <input
              type="search"
              aria-label="Tìm báo cáo đã lưu"
              placeholder="Tìm theo tên báo cáo..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ height: 32, padding: '0 10px', borderRadius: 7, border: '1px solid #d5dce6', fontSize: '0.82rem', minWidth: 220 }}
            />
          </div>
          <Link href="/dashboard/marcom/reports" style={{ fontSize: '0.78rem', color: '#64748b' }}>
            Trình tạo báo cáo Ads nâng cao →
          </Link>
        </div>

        <div className="v5-table-wrap business-table">
          <table className="v5-table">
            <thead>
              <tr>
                <th>Tên báo cáo</th>
                <th>Không gian gốc</th>
                <th>Mô tả</th>
                <th>Cập nhật</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                    {reports.length === 0
                      ? 'Chưa có báo cáo nào được lưu. Hãy mở Hiệu quả Marketing hoặc Hiệu quả Sale và bấm "Lưu / Xuất → Lưu báo cáo".'
                      : 'Không tìm thấy báo cáo nào khớp từ khóa.'}
                  </td>
                </tr>
              ) : (
                visible.map((rep) => {
                  const origin = resolveOriginMeta(rep);
                  return (
                    <tr key={rep.id}>
                      <th scope="row" style={{ fontWeight: 600 }}>{rep.name}</th>
                      <td>
                        <span className="business-meta-pill">{origin.label}</span>
                      </td>
                      <td style={{ color: '#475569' }}>{rep.description || 'Cấu hình bộ lọc & cột đã lưu'}</td>
                      <td style={{ color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
                        {rep.updated_at ? formatViDate(rep.updated_at) : '—'}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                          <Link href={origin.href} className="btn btn-sm btn-primary" style={{ textDecoration: 'none' }}>
                            Mở báo cáo
                          </Link>
                          {confirmDeleteId === rep.id ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ background: '#fef2f2', color: '#b91c1c', borderColor: '#fecaca' }}
                                disabled={busyId === rep.id}
                                onClick={() => void handleDelete(rep.id)}
                              >
                                {busyId === rep.id ? 'Đang xóa…' : 'Xác nhận xóa'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Hủy
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => setConfirmDeleteId(rep.id)}
                            >
                              Xóa
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
