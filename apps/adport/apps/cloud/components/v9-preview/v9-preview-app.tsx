'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { GlobalDateControl } from './v9-group-picker';
import {
  AdsManagerView,
  ContextualCopilotDrawer,
  CreativesView,
  DataAndConnectionsView,
  GlossaryModal,
  OptimizationWorklistView,
  SettingsView,
} from './v9-ops-views';
import {
  MarketingView,
  OverviewView,
  RevenueView,
  SaleView,
  SavedReportsLibraryView,
} from './v9-reports-views';
import {
  V9_AREA_LABELS,
  V9_RECONCILED_PREVIEW_SNAPSHOT,
  createInitialContextV9,
  type NavHistoryEntry,
  type OptimizationIssueV9,
  type ReportContextV9,
  type SavedReportV9,
  type V9Area,
  type V9OptStage,
  type VaultHealthSnapshot,
} from './v9-preview-types';
import './v9-preview.css';

interface V9PreviewAppProps {
  initialFrom: string;
  initialTo: string;
  vault: VaultHealthSnapshot;
  initialDataMode?: 'offline_empty' | 'error_state' | 'reconciled_snapshot' | 'live';
  standaloneMode?: boolean;
}

export function V9PreviewApp({
  initialFrom,
  initialTo,
  vault,
  initialDataMode,
  standaloneMode = false,
}: V9PreviewAppProps) {
  const [context, setContext] = useState<ReportContextV9>(() =>
    createInitialContextV9(initialFrom, initialTo),
  );
  const [historyStack, setHistoryStack] = useState<NavHistoryEntry[]>([]);
  const [dataMode, setDataMode] = useState<'offline_empty' | 'error_state' | 'reconciled_snapshot' | 'live'>(
    initialDataMode ?? (vault.engineReachable ? 'live' : 'reconciled_snapshot'),
  );
  const [issues, setIssues] = useState<OptimizationIssueV9[]>(
    () => V9_RECONCILED_PREVIEW_SNAPSHOT.initialIssues,
  );
  const [savedReports, setSavedReports] = useState<SavedReportV9[]>(
    () => V9_RECONCILED_PREVIEW_SNAPSHOT.initialSavedReports,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copilotMessages, setCopilotMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  // Keyboard shortcut Ctrl+K / Cmd+K for Copilot
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCopilotOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateContext = useCallback((patch: Partial<ReportContextV9>) => {
    setContext((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateFilters = useCallback((patch: Partial<ReportContextV9['filters']>) => {
    setContext((prev) => ({ ...prev, filters: { ...prev.filters, ...patch } }));
  }, []);

  const navigateSidebar = useCallback((area: V9Area) => {
    setHistoryStack([]);
    setContext((prev) => ({
      ...prev,
      area,
      subTab: 'main',
      selectedEntityId: null,
    }));
    setMobileNavOpen(false);
  }, []);

  const navigateWithHistory = useCallback(
    (label: string, targetArea: V9Area, patch?: Partial<ReportContextV9>) => {
      setContext((prev) => {
        setHistoryStack((stack) => [...stack, { label, context: prev }]);
        return {
          ...prev,
          ...patch,
          area: targetArea,
          filters: patch?.filters ? { ...prev.filters, ...patch.filters } : prev.filters,
        };
      });
      setMobileNavOpen(false);
    },
    [],
  );

  const handleGoBack = useCallback(() => {
    setHistoryStack((stack) => {
      const previous = stack[stack.length - 1];
      if (!previous) return stack;
      setContext(previous.context);
      return stack.slice(0, -1);
    });
  }, []);

  const handleOpenEntityDetail = useCallback(
    (entityId: string, _label: string) => {
      navigateWithHistory(V9_AREA_LABELS[context.area], 'ads', {
        adsLevel: 'campaign',
        selectedEntityId: entityId,
      });
    },
    [context.area, navigateWithHistory],
  );

  const handleSaveReport = useCallback(
    (name: string, origin: 'marketing' | 'sale' | 'revenue', patch: Partial<ReportContextV9>, description: string) => {
      const next: SavedReportV9 = {
        id: `rep-${Date.now()}`,
        name,
        origin,
        description,
        updatedAt: 'Vừa lưu',
        patch,
      };
      setSavedReports((prev) => [next, ...prev]);
      showToast(`Đã lưu báo cáo "${name}" vào Báo cáo của tôi.`);
    },
    [showToast],
  );

  const handleOpenSavedReport = useCallback(
    (report: SavedReportV9) => {
      navigateWithHistory('Báo cáo của tôi', report.origin, {
        subTab: 'main',
        ...report.patch,
      });
      showToast(`Đã khôi phục cấu hình "${report.name}".`);
    },
    [navigateWithHistory, showToast],
  );

  const handleDuplicateSavedReport = useCallback(
    (report: SavedReportV9) => {
      const copy: SavedReportV9 = {
        ...report,
        id: `rep-copy-${Date.now()}`,
        name: `${report.name} (Bản sao)`,
        updatedAt: 'Vừa nhân bản',
      };
      setSavedReports((prev) => [copy, ...prev]);
      showToast(`Đã nhân bản "${report.name}".`);
    },
    [showToast],
  );

  const handleDeleteSavedReport = useCallback(
    (id: string) => {
      setSavedReports((prev) => prev.filter((r) => r.id !== id));
      showToast('Đã xóa cấu hình khỏi danh sách xem trước.');
    },
    [showToast],
  );

  const handleTransitionIssue = useCallback(
    (id: string, nextStage: V9OptStage, note: string) => {
      setIssues((prev) =>
        prev.map((iss) => (iss.id === id ? { ...iss, stage: nextStage, historyNote: note } : iss)),
      );
      showToast(note);
    },
    [showToast],
  );

  const handleAskCopilot = useCallback(
    (prompt: string) => {
      setCopilotOpen(true);
      const reply = [
        `Đang xem ngữ cảnh: ${V9_AREA_LABELS[context.area]} (Kênh: ${context.filters.platform}, Sản phẩm: ${context.filters.product}).`,
        prompt.toLowerCase().includes('meta') || prompt.includes('5.033')
          ? '• Phát hiện nguồn: Meta Ads hiện mới bật đồng bộ 1/6 tài khoản hoạt động (chi tiêu 1,46 tr đ), trong khi Google Sheets ghi nhận 290 C3 từ toàn bộ các tài khoản Facebook. Vì vậy Giá C3 Meta (5.033 đ) và PL (0,79%) đang bị thiếu chi tiêu gốc, chưa được đánh xanh KPI.'
          : '• Điểm ưu tiên cao nhất hiện tại: Chiến dịch TikTok TT_Kaiwa_JP_Lead_Thang12_A có Giá C3 306.612 đ (+39% so với KPI 220.000 đ). Khuyến nghị mở Trung tâm tối ưu để xem trước phương án giảm ngân sách -20% (chế độ chỉ đọc).',
        '• Ghi chú trung thực: Đây là tóm tắt ngữ cảnh cục bộ trong bản xem trước V9.0, chưa gọi LLM ngoài hoặc thao tác ghi trực tiếp.',
      ].join('\n');
      setCopilotMessages((prev) => [...prev, { role: 'user', text: prompt }, { role: 'assistant', text: reply }]);
    },
    [context.area, context.filters.platform, context.filters.product],
  );

  const openIssueCount = issues.filter((i) => i.stage === 'open').length;
  const metaGapCount = vault.adsConnections.filter((c) => c.hasCoverageGap).length;
  const backEntry = historyStack.length > 0 ? historyStack[historyStack.length - 1] : null;

  const commonReportProps = {
    context,
    dataMode,
    marketingRows: V9_RECONCILED_PREVIEW_SNAPSHOT.marketingRows,
    trackingDetails: V9_RECONCILED_PREVIEW_SNAPSHOT.trackingDetails,
    saleRows: V9_RECONCILED_PREVIEW_SNAPSHOT.saleRows,
    revenueRows: V9_RECONCILED_PREVIEW_SNAPSHOT.revenueRows,
    cohortRows: V9_RECONCILED_PREVIEW_SNAPSHOT.cohortRows,
    trend: V9_RECONCILED_PREVIEW_SNAPSHOT.trend,
    issues,
    savedReports,
    priorAdsDaysAvailable: V9_RECONCILED_PREVIEW_SNAPSHOT.priorAdsDaysAvailable,
    currentAdsDays: V9_RECONCILED_PREVIEW_SNAPSHOT.currentAdsDays,
    onUpdateContext: updateContext,
    onUpdateFilters: updateFilters,
    onNavigateWithHistory: navigateWithHistory,
    onOpenEntityDetail: handleOpenEntityDetail,
    onSaveReport: handleSaveReport,
    onOpenSavedReport: handleOpenSavedReport,
    onDuplicateSavedReport: handleDuplicateSavedReport,
    onDeleteSavedReport: handleDeleteSavedReport,
    onAskCopilot: handleAskCopilot,
  };

  return (
    <div className="v9-root" data-testid="v9-preview-root">
      {/* Isolated Preview Banner — Clearly labels V9.0 preview, Read-Only, & Data Mode */}
      <div className="v9-preview-banner">
        <div className="v9-preview-banner-left">
          <span className="v9-preview-tag">Bản xem trước V9.0 · Chỉ đọc</span>
          <span>
            {standaloneMode ? 'Chế độ nhẹ không cần Docker' : 'Cô lập tại /dashboard/marcom/v9-preview'} · Chưa thay thế giao diện sản xuất ·{' '}
            {dataMode === 'offline_empty'
              ? 'Trạng thái trống trung thực khi Data Engine tắt'
              : dataMode === 'error_state'
              ? 'Mô phỏng trạng thái lỗi kết nối (503)'
              : dataMode === 'live'
              ? 'Kết nối trực tiếp Data Engine'
              : V9_RECONCILED_PREVIEW_SNAPSHOT.asOfLabel}
          </span>
        </div>

        <div className="v9-preview-banner-actions">
          <div className="v9-mode-toggle" role="group" aria-label="Chọn chế độ dữ liệu xem trước">
            <button
              type="button"
              className={dataMode === 'reconciled_snapshot' ? 'active' : ''}
              onClick={() => setDataMode('reconciled_snapshot')}
              data-testid="v9-mode-snapshot"
            >
              Bản chụp 14/12
            </button>
            <button
              type="button"
              className={dataMode === 'offline_empty' ? 'active' : ''}
              onClick={() => setDataMode('offline_empty')}
              data-testid="v9-mode-offline"
            >
              Trống (Offline)
            </button>
            <button
              type="button"
              className={dataMode === 'error_state' ? 'active' : ''}
              onClick={() => setDataMode('error_state')}
              data-testid="v9-mode-error"
            >
              Lỗi (Error)
            </button>
          </div>
          {!standaloneMode ? (
            <Link href="/dashboard/marcom" className="v9-exit-link">
              ← Thoát về V8.4
            </Link>
          ) : null}
        </div>
      </div>

      {/* Main 6-Area V9 Shell */}
      <div className="v9-shell">
        <aside
          className={`v9-sidebar ${mobileNavOpen ? 'open' : ''}`}
          aria-label="Điều hướng chính MarCom OS V9.0"
          data-testid="v9-sidebar"
        >
          <div className="v9-brand">
            <div>
              <div className="v9-brand-title">
                <span className="v9-brand-dot" />
                <span>MarCom OS</span>
              </div>
              <div className="v9-brand-sub">EDURA · Meta &amp; TikTok</div>
            </div>
            <span className="v9-pill v9-pill-info">V9.0</span>
          </div>

          {/* 1. Tổng quan */}
          <div className="v9-nav-group">
            <button
              type="button"
              className={`v9-nav-item ${context.area === 'overview' ? 'active' : ''}`}
              onClick={() => navigateSidebar('overview')}
              data-testid="v9-nav-overview"
            >
              <span>Tổng quan</span>
            </button>
          </div>

          {/* 2. Báo cáo (NO standalone Cohort item!) */}
          <div className="v9-nav-group">
            <div className="v9-nav-section-label">Báo cáo</div>
            <button
              type="button"
              className={`v9-nav-item v9-nav-child ${context.area === 'marketing' ? 'active' : ''}`}
              onClick={() => navigateSidebar('marketing')}
              data-testid="v9-nav-marketing"
            >
              <span>Hiệu quả Marketing</span>
            </button>
            <button
              type="button"
              className={`v9-nav-item v9-nav-child ${context.area === 'sale' ? 'active' : ''}`}
              onClick={() => navigateSidebar('sale')}
              data-testid="v9-nav-sale"
            >
              <span>Hiệu quả Sale</span>
            </button>
            <button
              type="button"
              className={`v9-nav-item v9-nav-child ${context.area === 'revenue' ? 'active' : ''}`}
              onClick={() => navigateSidebar('revenue')}
              data-testid="v9-nav-revenue"
            >
              <span>Doanh thu</span>
            </button>
            <button
              type="button"
              className={`v9-nav-item v9-nav-child ${context.area === 'saved' ? 'active' : ''}`}
              onClick={() => navigateSidebar('saved')}
              data-testid="v9-nav-saved"
            >
              <span>Báo cáo của tôi</span>
            </button>
          </div>

          {/* 3. Quảng cáo */}
          <div className="v9-nav-group">
            <div className="v9-nav-section-label">Quảng cáo</div>
            <button
              type="button"
              className={`v9-nav-item v9-nav-child ${context.area === 'ads' ? 'active' : ''}`}
              onClick={() => navigateSidebar('ads')}
              data-testid="v9-nav-ads"
            >
              <span>Quản lý quảng cáo</span>
            </button>
            <button
              type="button"
              className={`v9-nav-item v9-nav-child ${context.area === 'creatives' ? 'active' : ''}`}
              onClick={() => navigateSidebar('creatives')}
              data-testid="v9-nav-creatives"
            >
              <span>Nội dung quảng cáo</span>
            </button>
          </div>

          {/* 4. Trung tâm tối ưu */}
          <div className="v9-nav-group">
            <div className="v9-nav-section-label">Hành động &amp; Hệ thống</div>
            <button
              type="button"
              className={`v9-nav-item ${context.area === 'optimization' ? 'active' : ''}`}
              onClick={() => navigateSidebar('optimization')}
              data-testid="v9-nav-optimization"
            >
              <span>Trung tâm tối ưu</span>
              {openIssueCount > 0 ? <span className="v9-nav-badge">{openIssueCount}</span> : null}
            </button>

            {/* 5. Dữ liệu & Kết nối */}
            <button
              type="button"
              className={`v9-nav-item ${context.area === 'data' ? 'active' : ''}`}
              onClick={() => navigateSidebar('data')}
              data-testid="v9-nav-data"
            >
              <span>Dữ liệu &amp; Kết nối</span>
              {metaGapCount > 0 ? <span className="v9-nav-badge warn">2 MCP</span> : null}
            </button>

            {/* 6. Cài đặt */}
            <button
              type="button"
              className={`v9-nav-item ${context.area === 'settings' ? 'active' : ''}`}
              onClick={() => navigateSidebar('settings')}
              data-testid="v9-nav-settings"
            >
              <span>Cài đặt</span>
            </button>
          </div>

          <div className="v9-sidebar-footer">
            <div>Không gian nội bộ · 1 Chủ sở hữu</div>
            <div>Chỉ đọc mặc định · Tiếng Việt 100%</div>
          </div>
        </aside>

        {/* Main workspace column */}
        <div className="v9-main-col">
          <header className="v9-topbar">
            <div className="v9-topbar-left">
              <button
                type="button"
                className="v9-btn v9-btn-sm v9-mobile-menu-btn"
                onClick={() => setMobileNavOpen((v) => !v)}
                aria-label="Mở menu điều hướng"
              >
                ☰ Menu
              </button>

              {backEntry ? (
                <button
                  type="button"
                  className="v9-btn v9-btn-sm"
                  onClick={handleGoBack}
                  data-testid="v9-back-btn"
                >
                  ← Quay lại {backEntry.label}
                </button>
              ) : null}

              <nav className="v9-breadcrumb" aria-label="Vị trí hiện tại">
                <span>MarCom OS</span>
                <span>/</span>
                <strong>{V9_AREA_LABELS[context.area]}</strong>
                {context.area === 'marketing' && context.subTab === 'cohort' ? (
                  <>
                    <span>/</span>
                    <span>Chuyển đổi theo thời gian</span>
                  </>
                ) : null}
                {context.area === 'sale' && context.subTab === 'cohort' ? (
                  <>
                    <span>/</span>
                    <span>Chuyển đổi theo thời gian</span>
                  </>
                ) : null}
              </nav>
            </div>

            <div className="v9-topbar-right">
              <GlobalDateControl
                preset={context.datePreset}
                dateRange={context.dateRange}
                onChange={(datePreset, dateRange) => updateContext({ datePreset, dateRange })}
              />
              <button
                type="button"
                className="v9-btn v9-btn-sm"
                onClick={() => setGlossaryOpen(true)}
              >
                Từ điển chỉ số
              </button>
              <button
                type="button"
                className={`v9-btn v9-btn-sm ${copilotOpen ? 'v9-btn-primary' : ''}`}
                onClick={() => setCopilotOpen((v) => !v)}
                data-testid="v9-copilot-toggle"
              >
                MarCom AI (Ctrl+K)
              </button>
            </div>
          </header>

          {toast ? (
            <div
              role="status"
              style={{
                padding: '7px 18px',
                background: '#eff6ff',
                borderBottom: '1px solid #bfdbfe',
                color: '#1e3a8a',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              {toast}
            </div>
          ) : null}

          <div className="v9-content-wrap">
            <main className="v9-content">
              {context.area === 'overview' ? <OverviewView {...commonReportProps} /> : null}
              {context.area === 'marketing' ? <MarketingView {...commonReportProps} /> : null}
              {context.area === 'sale' ? <SaleView {...commonReportProps} /> : null}
              {context.area === 'revenue' ? <RevenueView {...commonReportProps} /> : null}
              {context.area === 'saved' ? <SavedReportsLibraryView {...commonReportProps} /> : null}
              {context.area === 'ads' ? (
                <AdsManagerView
                  context={context}
                  dataMode={dataMode}
                  trackingDetails={V9_RECONCILED_PREVIEW_SNAPSHOT.trackingDetails}
                  vault={vault}
                  onUpdateContext={updateContext}
                  onUpdateFilters={updateFilters}
                  onNavigateWithHistory={navigateWithHistory}
                />
              ) : null}
              {context.area === 'creatives' ? (
                <CreativesView
                  creatives={V9_RECONCILED_PREVIEW_SNAPSHOT.creatives}
                  dataMode={dataMode}
                  onOpenEntityDetail={handleOpenEntityDetail}
                />
              ) : null}
              {context.area === 'optimization' ? (
                <OptimizationWorklistView
                  context={context}
                  issues={issues}
                  onUpdateContext={updateContext}
                  onTransitionIssue={handleTransitionIssue}
                  onNavigateWithHistory={navigateWithHistory}
                />
              ) : null}
              {context.area === 'data' ? (
                <DataAndConnectionsView context={context} vault={vault} onUpdateContext={updateContext} />
              ) : null}
              {context.area === 'settings' ? (
                <SettingsView context={context} vault={vault} onUpdateContext={updateContext} />
              ) : null}
            </main>

            {copilotOpen ? (
              <ContextualCopilotDrawer
                context={context}
                vault={vault}
                messages={copilotMessages}
                onSend={handleAskCopilot}
                onClose={() => setCopilotOpen(false)}
              />
            ) : null}
          </div>
        </div>
      </div>

      {glossaryOpen ? <GlossaryModal onClose={() => setGlossaryOpen(false)} /> : null}
    </div>
  );
}
