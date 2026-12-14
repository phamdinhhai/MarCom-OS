'use client';

import { createContext, createElement, useContext, useEffect, useState } from 'react';

export type Locale = 'vi' | 'en';

export const VI_DICT: Record<string, string> = {
  // Navigation Groups (V9.0 Canonical 6-Area IA)
  'nav.group.executive': 'Điều hành',
  'nav.group.reports': 'Báo cáo',
  'nav.group.ads': 'Quảng cáo',
  'nav.group.analytics': 'Báo cáo',
  'nav.group.workspace': 'Không gian làm việc',
  'nav.group.optimization': 'Hành động & Hệ thống',
  'nav.group.system': 'Hành động & Hệ thống',
  'nav.group.data': 'Hành động & Hệ thống',

  // Navigation Items
  'nav.overview': 'Tổng quan',
  'nav.reportMarketing': 'Hiệu quả Marketing',
  'nav.reportSale': 'Hiệu quả Sale',
  'nav.reportCohort': 'Cohort & chuyển đổi',
  'nav.reportRevenue': 'Doanh thu',
  'nav.reportSaved': 'Báo cáo của tôi',
  'nav.ads': 'Quản lý quảng cáo',
  'nav.creatives': 'Nội dung quảng cáo',
  'nav.bi': 'Hiệu quả Marketing',
  'nav.reports': 'Báo cáo của tôi',
  'nav.optimization': 'Trung tâm tối ưu',
  'nav.rules': 'Quy tắc tự động',
  'nav.actions': 'Lịch sử hành động',
  'nav.sources': 'Dữ liệu & Kết nối',
  'nav.connections': 'Kết nối nền tảng',
  'nav.sync': 'Đồng bộ & Đối soát',
  'nav.settings': 'Cài đặt',

  // Shell & Common
  'shell.copilot': 'MarCom AI Agent',
  'shell.syncReady': 'Sẵn sàng đồng bộ',
  'shell.lastSync': 'Đồng bộ gần nhất',
  'shell.accountSettings': 'Cài đặt tài khoản',
  'shell.signOut': 'Đăng xuất',
  'shell.skipToContent': 'Bỏ qua tới nội dung chính',
  'common.loading': 'Đang tải dữ liệu...',
  'common.empty': 'Chưa có dữ liệu trong khoảng thời gian đã chọn.',
  'common.refresh': 'Làm mới',
  'common.exportCsv': 'Xuất CSV',
  'common.exportXlsx': 'Xuất Excel (.xlsx)',
  'common.save': 'Lưu thay đổi',
  'common.cancel': 'Hủy',
  'common.confirm': 'Xác nhận',
  'common.dismiss': 'Bỏ qua',
  'common.undo': 'Hoàn tác',
  'common.askAi': 'Hỏi AI',
  'common.explainMetric': 'Giải thích chỉ số',
  'common.analyzeSelected': 'Phân tích mục đã chọn',
  'common.allPlatforms': 'Tất cả nền tảng (Meta + TikTok)',
  'common.allProducts': 'Tất cả sản phẩm (Kaiwa + JLPT)',
  'common.allMarkets': 'Tất cả thị trường (Nhật + Việt)',
  'common.allMarketers': 'Tất cả nhân viên tiếp thị',
  'common.allSales': 'Tất cả tư vấn viên',
  'common.unknown': 'Chưa xác định',

  // Date presets
  'date.today': 'Hôm nay',
  'date.yesterday': 'Hôm qua',
  'date.7d': '7 ngày qua',
  'date.14d': '14 ngày qua',
  'date.30d': '30 ngày qua',
  'date.90d': '90 ngày qua',
  'date.this_week': 'Tuần này',
  'date.last_week': 'Tuần trước',
  'date.this_month': 'Tháng này',
  'date.last_month': 'Tháng trước',
  'date.max': 'Toàn bộ dữ liệu',
  'date.custom': 'Tùy chọn ngày',

  // Entity levels
  'level.account': 'Tài khoản',
  'level.campaign': 'Chiến dịch',
  'level.adset': 'Nhóm quảng cáo',
  'level.ad': 'Quảng cáo',
  'level.creative': 'Nội dung quảng cáo',

  // Copilot
  'copilot.title': 'MarCom AI Agent · Trợ lý phân tích Marketing',
  'copilot.subtitle': 'Hiểu ngữ cảnh trang hiện tại · Chỉ gọi tool dữ liệu thật · Không gửi PII khách hàng',
  'copilot.placeholder': 'Hỏi về Giá C3, chất lượng L2/C3, doanh thu thực thu, so sánh Meta/TikTok hoặc yêu cầu lọc báo cáo...',
  'copilot.send': 'Gửi',
  'copilot.thinking': 'Đang gọi công cụ phân tích...',
  'copilot.contextLabel': 'Ngữ cảnh đang gắn',
  'copilot.applyUi': 'Áp dụng vào giao diện',
  'copilot.applied': 'Đã áp dụng',
};

export const EN_DICT: Record<string, string> = {
  'nav.group.executive': 'Executive',
  'nav.group.analytics': 'Analytics',
  'nav.group.workspace': 'Workspace',
  'nav.group.optimization': 'Optimization',
  'nav.group.system': 'System',
  'nav.group.data': 'System',
  'nav.overview': 'Overview',
  'nav.reportMarketing': 'Marketing Report',
  'nav.reportSale': 'Sale Report',
  'nav.reportCohort': 'Cohort & Conversion',
  'nav.reportRevenue': 'Revenue',
  'nav.reportSaved': 'My Reports',
  'nav.ads': 'Ads Manager',
  'nav.creatives': 'Creatives',
  'nav.bi': 'Marketing Report',
  'nav.reports': 'My Reports',
  'nav.optimization': 'Optimization Center',
  'nav.rules': 'Automation Rules',
  'nav.actions': 'Action History',
  'nav.sources': 'Data & Connections',
  'nav.connections': 'Connections',
  'nav.sync': 'Sync & Reconciliation',
  'nav.settings': 'Settings',
  'shell.copilot': 'MarCom AI Agent',
  'shell.syncReady': 'Ready to sync',
  'shell.lastSync': 'Last sync',
  'shell.accountSettings': 'Account settings',
  'shell.signOut': 'Sign out',
  'shell.skipToContent': 'Skip to content',
  'common.loading': 'Loading...',
  'common.empty': 'No data available in the selected range.',
  'common.refresh': 'Refresh',
  'common.exportCsv': 'Export CSV',
  'common.exportXlsx': 'Export Excel (.xlsx)',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',
  'common.dismiss': 'Dismiss',
  'common.undo': 'Undo',
  'common.askAi': 'Ask AI',
  'common.explainMetric': 'Explain metric',
  'common.analyzeSelected': 'Analyze selected',
  'common.allPlatforms': 'All Platforms (Meta + TikTok)',
  'common.allProducts': 'All Products (Kaiwa + JLPT)',
  'common.allMarkets': 'All Markets (JP + VN)',
  'common.allMarketers': 'All Marketers',
  'common.allSales': 'All Sales',
  'common.unknown': 'Unknown',
  'date.today': 'Today',
  'date.yesterday': 'Yesterday',
  'date.7d': 'Last 7 days',
  'date.14d': 'Last 14 days',
  'date.30d': 'Last 30 days',
  'date.90d': 'Last 90 days',
  'date.this_week': 'This week',
  'date.last_week': 'Last week',
  'date.this_month': 'This month',
  'date.last_month': 'Last month',
  'date.max': 'Maximum available',
  'date.custom': 'Custom range',
  'level.account': 'Accounts',
  'level.campaign': 'Campaigns',
  'level.adset': 'Ad Sets / Ad Groups',
  'level.ad': 'Ads',
  'level.creative': 'Creatives',
  'copilot.title': 'MarCom Copilot · AI Marketing Assistant',
  'copilot.subtitle': 'Context-aware · Live grounded tools only · Customer PII redacted',
  'copilot.placeholder': 'Ask about Cost/C3, L2/C3 quality, collected tuition, Meta vs TikTok, or apply report filters...',
  'copilot.send': 'Send',
  'copilot.thinking': 'Running live analytical tools...',
  'copilot.contextLabel': 'Active context',
  'copilot.applyUi': 'Apply to view',
  'copilot.applied': 'Applied',
};

export function translate(locale: Locale, key: string, fallback?: string): string {
  const dict = locale === 'en' ? EN_DICT : VI_DICT;
  return dict[key] ?? VI_DICT[key] ?? fallback ?? key;
}

export function formatViDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const m = isoDate.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatViVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Math.round(amount))} ₫`;
}

export function formatViNumber(num: number | null | undefined, digits = 0): string {
  if (num === null || num === undefined || !Number.isFinite(num)) return '—';
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(num);
}

interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: string, fallback?: string) => string;
  text: (vi: string, en: string) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'vi',
  setLocale: () => {},
  t: (key, fallback) => translate('vi', key, fallback),
  text: (vi) => vi,
});

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('vi');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('marcom_locale');
      if (saved === 'en' || saved === 'vi') setLocaleState(saved);
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem('marcom_locale', next);
    } catch {
      // ignore
    }
  };

  return createElement(
    LocaleContext.Provider,
    { value: { locale, setLocale, t: (k, fb) => translate(locale, k, fb), text: (vi, en) => locale === 'vi' ? vi : en } },
    children,
  );
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}
