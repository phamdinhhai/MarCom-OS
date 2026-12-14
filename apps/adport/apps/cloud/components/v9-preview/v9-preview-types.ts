/**
 * MarCom OS V9.0 Isolated Preview — Report Context Contract v9 & Typed Data Models.
 * Strictly isolated to /dashboard/marcom/v9-preview. Never writes to production tables.
 */

export type V9Area =
  | 'overview'
  | 'marketing'
  | 'sale'
  | 'revenue'
  | 'saved'
  | 'ads'
  | 'creatives'
  | 'optimization'
  | 'data'
  | 'settings';

export type V9DatePreset = '7d' | '14d' | '30d' | 'this_month' | 'custom';

export type V9GroupDim = 'marketer' | 'platform' | 'page' | 'product' | 'market' | 'tracking' | 'sale' | 'source';

export type V9MarketingTimeBasis = 'level_event_date' | 'c3_created_date' | 'dual_side_by_side';
export type V9SaleScope = 'marketing_only' | 'sale_all';
export type V9RevenueTimeBasis = 'payment_date' | 'c3_created_date';
export type V9RevenueScope = 'all_collected' | 'attributed_verified' | 'unmapped' | 'ambiguous';
export type V9CohortOutcome = 'paid_any' | 'full_l8';
export type V9AdsLevel = 'account' | 'campaign' | 'ad_group' | 'ad';
export type V9OptStage = 'open' | 'investigating' | 'planned' | 'history';

export interface ReportContextV9 {
  version: 'v9';
  area: V9Area;
  subTab?: string;
  datePreset: V9DatePreset;
  dateRange: { from: string; to: string };
  comparePrevious: boolean;
  filters: {
    platform: 'all' | 'meta' | 'tiktok';
    product: 'all' | 'Kaiwa' | 'JLPT';
    marketer: string;
    sale: string;
    kpiStatus: 'all' | 'over_kpi' | 'on_target' | 'incomplete';
  };
  marketingGroupBy: V9GroupDim[];
  marketingTimeBasis: V9MarketingTimeBasis;
  saleScope: V9SaleScope;
  saleGroupBy: V9GroupDim[];
  revenueTimeBasis: V9RevenueTimeBasis;
  revenueScope: V9RevenueScope;
  revenueGroupBy: V9GroupDim[];
  cohortOutcome: V9CohortOutcome;
  selectedMarketingKeys: string[];
  selectedSaleKeys: string[];
  adsLevel: V9AdsLevel;
  selectedEntityId: string | null;
  optimizationStage: V9OptStage;
  selectedIssueId: string | null;
  dataTab: 'sources' | 'sync' | 'catalog' | 'tracking' | 'quality';
  settingsTab: 'general' | 'kpi' | 'ai' | 'rules' | 'reports';
}

export interface NavHistoryEntry {
  label: string;
  context: ReportContextV9;
}

export interface SavedReportV9 {
  id: string;
  name: string;
  origin: 'marketing' | 'sale' | 'revenue';
  description: string;
  updatedAt: string;
  patch: Partial<ReportContextV9>;
}

export interface AccountCoverageRowV9 {
  platform: 'meta' | 'tiktok';
  accountId: string;
  accountName: string;
  status: string;
  currency: string;
  timezone: string;
  selectedForSync: boolean;
  mcpEnabled: boolean;
  queried: boolean;
  spend30d: number | null;
  category: 'synced_with_spend' | 'synced_zero_spend' | 'blocked_provider_mcp' | 'inactive_provider';
  note: string;
}

export interface VaultConnectionSummary {
  platform: 'meta_ads' | 'tiktok_ads';
  label: string;
  status: string;
  totalAccounts: number;
  activeAccounts: number;
  syncedAccounts: number;
  blockedAccounts: number;
  campaignsSynced: number;
  dailyRows: number;
  lastSyncAt: string | null;
  coverageNote: string;
  hasCoverageGap: boolean;
}

export interface VaultHealthSnapshot {
  adsConnections: VaultConnectionSummary[];
  accountMatrix: AccountCoverageRowV9[];
  workspaceScopeNote?: string | null;
  googleSheets: {
    hasServiceAccount: boolean;
    clientEmailMasked: string | null;
    sources: Array<{
      templateCode: string;
      name: string;
      enabled: boolean;
      syncIntervalMinutes: number;
      lastSyncedAt: string | null;
      lastStatus: string;
    }>;
  };
  aiHub: {
    activeProfileName: string | null;
    providerCount: number;
    enabledCount: number;
  };
  engineReachable: boolean;
  checkedAtIso: string;
}

export interface MarketingRowV9 {
  id: string;
  marketer: string;
  platform: 'meta' | 'tiktok';
  platformLabel: string;
  page: string;
  product: 'Kaiwa' | 'JLPT';
  market: 'JP' | 'VN';
  tracking: string;
  spend: number;
  spendComplete: boolean;
  c1: number | null;
  c2: number;
  c2b: number;
  c3: number;
  l4Level: number;
  l6Level: number | null; // Honest: source has no historical L6 event date
  l8Level: number;
  l4Cohort: number;
  l6Cohort: number;
  l8Cohort: number;
  revenue: number;
  cohortRevenue: number;
  kpiC3Target: number;
}

export interface TrackingDetailRowV9 {
  id: string;
  tracking: string;
  campaignId: string;
  campaignName: string;
  adGroupName: string;
  adId: string;
  adName: string;
  platform: 'meta' | 'tiktok';
  marketer: string;
  product: 'Kaiwa' | 'JLPT';
  spend: number;
  impressions: number;
  reach: number | null;
  clicks: number;
  c3: number;
  l4: number;
  l8: number;
  revenue: number;
  mappingConfidence: 'verified_tracking' | 'campaign_only';
}

export interface SaleRowV9 {
  id: string;
  sale: string;
  sourceType: 'marketing' | 'organic_referral';
  sourceLabel: string;
  marketer: string;
  product: 'Kaiwa' | 'JLPT';
  market: 'JP' | 'VN';
  l1: number;
  l2: number;
  l4: number;
  l5: number;
  l6: number;
  l7: number;
  l8: number;
  revenue: number;
}

export interface RevenueRowV9 {
  id: string;
  product: 'Kaiwa' | 'JLPT';
  marketer: string;
  sale: string;
  platform: 'meta' | 'tiktok';
  tracking: string;
  attributionScope: 'attributed_verified' | 'unmapped' | 'ambiguous';
  paymentDateRevenue: number;
  paymentTxCount: number;
  cohortRevenue: number;
  cohortC3Count: number;
}

export interface CohortWeekRowV9 {
  weekLabel: string;
  platform: 'meta' | 'tiktok';
  product: 'Kaiwa' | 'JLPT';
  marketer: string;
  sale: string;
  c3: number;
  l1: number;
  d1Paid: number | null;
  d3Paid: number | null;
  d7Paid: number | null;
  d14Paid: number | null;
  d30Paid: number | null;
  d1L8: number | null;
  d3L8: number | null;
  d7L8: number | null;
  d14L8: number | null;
  d30L8: number | null;
  medianDaysToTest: number;
  medianDaysToPay: number;
}

export interface OptimizationIssueV9 {
  id: string;
  category: 'ads' | 'data';
  severity: 'high' | 'medium';
  stage: V9OptStage;
  title: string;
  summary: string;
  entityLevel: 'campaign' | 'ad_group' | 'account' | 'source';
  entityId: string;
  entityName: string;
  platform: 'meta' | 'tiktok';
  observedMetric: string;
  targetMetric: string;
  coverageNote: string;
  suspectedCause: string;
  recommendedAction: string;
  actionType: 'reduce_budget_20' | 'pause_campaign' | 'enable_meta_accounts' | 'review_tracking';
  drillFilter: Partial<ReportContextV9['filters']>;
  historyNote?: string;
}

export interface CreativeRowV9 {
  id: string;
  name: string;
  platform: 'meta' | 'tiktok';
  format: 'Video ngắn 9:16' | 'Ảnh tĩnh' | 'Carousel';
  campaignId: string;
  campaignName: string;
  spend: number;
  impressions: number;
  ctrPct: number;
  thumbstopPct: number | null;
  c3: number;
  revenue: number;
}

export interface TrendPointV9 {
  date: string;
  label: string;
  spend: number;
  revenue: number;
  c3: number;
  plPct: number | null;
  costPerC3: number | null;
}

export const V9_AREA_LABELS: Record<V9Area, string> = {
  overview: 'Tổng quan',
  marketing: 'Hiệu quả Marketing',
  sale: 'Hiệu quả Sale',
  revenue: 'Doanh thu',
  saved: 'Báo cáo của tôi',
  ads: 'Quản lý quảng cáo',
  creatives: 'Nội dung quảng cáo',
  optimization: 'Trung tâm tối ưu',
  data: 'Dữ liệu & Kết nối',
  settings: 'Cài đặt',
};

export const V9_DIM_LABELS: Record<V9GroupDim, string> = {
  marketer: 'Nhân sự Marketing',
  platform: 'Kênh quảng cáo',
  page: 'Page / Tài khoản',
  product: 'Sản phẩm',
  market: 'Thị trường',
  tracking: 'Mã Tracking',
  sale: 'Nhân sự Sale',
  source: 'Nguồn contact',
};

export const EDURA_GLOSSARY: Array<{ code: string; name: string; source: string; definition: string }> = [
  { code: 'Chi tiêu', name: 'Chi phí quảng cáo', source: 'Meta Ads / TikTok Ads', definition: 'Chi phí quảng cáo gốc kéo trực tiếp từ nền tảng. Không cộng thêm từ sheet Chi phí K.' },
  { code: 'C1', name: 'Reach (Tiếp cận)', source: 'Meta Ads / TikTok Ads', definition: 'Số người tiếp cận duy nhất ở cấp độ tương thích; không cộng dồn tuyến tính qua các tầng không tương thích.' },
  { code: 'C2', name: 'Lượt nhấp (Click)', source: 'Meta Ads / TikTok Ads', definition: 'Lượt nhấp theo định nghĩa nghiệp vụ đã xác nhận từ nền tảng quảng cáo.' },
  { code: 'C2B', name: 'Nhắn tin', source: 'Google Sheets MKT', definition: 'Lượt khách hàng nhắn tin thực tế ghi nhận theo quy trình Marketing nội bộ.' },
  { code: 'C3', name: 'Contact Marketing', source: 'Google Sheets MKT', definition: 'Contact hợp lệ sau khi lọc trùng theo khóa chuẩn hóa.' },
  { code: 'L1', name: 'Contact Sale tiếp nhận', source: 'Google Sheets SALE', definition: 'Contact được phân bổ cho đội Sale chăm sóc (bao gồm cả nguồn ngoài Marketing khi chọn Toàn bộ Sale).' },
  { code: 'L2 / L4 / L6', name: 'Chất lượng · Lịch test · Tư vấn lộ trình', source: 'Google Sheets SALE', definition: 'L2: Đúng đối tượng; L4: Đã đặt lịch test; L5: Đã test; L6: Đã tư vấn lộ trình học.' },
  { code: 'L7 vs L8', name: 'Đóng một phần vs Đóng đủ học phí', source: 'Google Sheets SALE', definition: 'L7 là đóng một phần; L8 là hoàn tất học phí. Không đồng nhất Paid-any (đã phát sinh thanh toán) với L8.' },
  { code: 'PL (%)', name: 'Tỷ lệ chi phí / Doanh thu', source: 'Tính toán chuẩn hóa', definition: 'Chi tiêu quảng cáo / Học phí thực thu × 100%. Chỉ đánh giá xanh/đỏ khi chi tiêu nguồn nền tảng đầy đủ.' },
];

export function formatVnd(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (compact) {
    const abs = Math.abs(value);
    if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2).replace('.', ',')} tỷ đ`;
    if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace('.', ',')} tr đ`;
  }
  return `${Math.round(value).toLocaleString('vi-VN')} đ`;
}

export function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Math.round(value).toLocaleString('vi-VN');
}

export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value.toFixed(digits).replace('.', ',')}%`;
}

export function createInitialContextV9(from: string, to: string): ReportContextV9 {
  return {
    version: 'v9',
    area: 'overview',
    subTab: 'main',
    datePreset: '30d',
    dateRange: { from, to },
    comparePrevious: false,
    filters: {
      platform: 'all',
      product: 'all',
      marketer: 'all',
      sale: 'all',
      kpiStatus: 'all',
    },
    marketingGroupBy: ['marketer'],
    marketingTimeBasis: 'c3_created_date',
    saleScope: 'marketing_only',
    saleGroupBy: ['sale'],
    revenueTimeBasis: 'payment_date',
    revenueScope: 'all_collected',
    revenueGroupBy: ['product'],
    cohortOutcome: 'paid_any',
    selectedMarketingKeys: [],
    selectedSaleKeys: [],
    adsLevel: 'campaign',
    selectedEntityId: null,
    optimizationStage: 'open',
    selectedIssueId: 'iss-tiktok-c3',
    dataTab: 'sources',
    settingsTab: 'general',
  };
}

/**
 * De-identified aggregate reconciliation snapshot (14/12/2026) used ONLY inside the isolated
 * /v9-preview workspace when Docker / MarCom Data Engine is paused so the Owner can interactively
 * test all V9.0 journeys (J01–J09). Contains ZERO customer PII and NEVER touches production APIs or DB.
 */
export const V9_RECONCILED_PREVIEW_SNAPSHOT = {
  asOfLabel: '14/12/2026 · Bản chụp đối chiếu đã ẩn danh (chỉ xem trước)',
  priorAdsDaysAvailable: 7,
  currentAdsDays: 30,
  marketingRows: [
    {
      id: 'mkt-xuandt-tt',
      marketer: 'xuandt',
      platform: 'tiktok' as const,
      platformLabel: 'TikTok Ads',
      page: 'TT_Kaiwa_JP_01',
      product: 'Kaiwa' as const,
      market: 'JP' as const,
      tracking: 'TK_KW_JP_XUANDT_01',
      spend: 124_600_000,
      spendComplete: true,
      c1: 1_940_000,
      c2: 17_420,
      c2b: 1_510,
      c3: 432,
      l4Level: 109,
      l6Level: null,
      l8Level: 21,
      l4Cohort: 98,
      l6Cohort: 102,
      l8Cohort: 18,
      revenue: 428_500_000,
      cohortRevenue: 374_000_000,
      kpiC3Target: 220_000,
    },
    {
      id: 'mkt-nhannv-tt',
      marketer: 'nhannv',
      platform: 'tiktok' as const,
      platformLabel: 'TikTok Ads',
      page: 'TT_JLPT_VN_02',
      product: 'JLPT' as const,
      market: 'VN' as const,
      tracking: 'TK_JL_VN_NHANNV_02',
      spend: 99_520_000,
      spendComplete: true,
      c1: 1_360_000,
      c2: 12_180,
      c2b: 984,
      c3: 421,
      l4Level: 96,
      l6Level: null,
      l8Level: 18,
      l4Cohort: 89,
      l6Cohort: 92,
      l8Cohort: 16,
      revenue: 365_000_000,
      cohortRevenue: 326_000_000,
      kpiC3Target: 220_000,
    },
    {
      id: 'mkt-minhtq-meta',
      marketer: 'minhtq',
      platform: 'meta' as const,
      platformLabel: 'Meta Ads',
      page: 'FB_Kaiwa_Official',
      product: 'Kaiwa' as const,
      market: 'JP' as const,
      tracking: 'FB_KW_JP_MINHTQ_01',
      spend: 1_459_518, // Real audited finding: only 1/6 active Meta accounts enabled
      spendComplete: false,
      c1: 210_000,
      c2: 2_484,
      c2b: 460,
      c3: 290,
      l4Level: 72,
      l6Level: null,
      l8Level: 16,
      l4Cohort: 64,
      l6Cohort: 70,
      l8Cohort: 14,
      revenue: 344_500_000,
      cohortRevenue: 298_000_000,
      kpiC3Target: 220_000,
    },
  ] satisfies MarketingRowV9[],
  trackingDetails: [
    {
      id: 'trk-01',
      tracking: 'TK_KW_JP_XUANDT_01',
      campaignId: '187973300674011',
      campaignName: 'TT_Kaiwa_JP_Lead_Thang12_A',
      adGroupName: 'AG_Nu_22_32_Tokyo',
      adId: '187973300674901',
      adName: 'VID_Review_HocVien_N3_Hook1',
      platform: 'tiktok' as const,
      marketer: 'xuandt',
      product: 'Kaiwa' as const,
      spend: 74_200_000,
      impressions: 1_240_000,
      reach: 980_000,
      clicks: 10_420,
      c3: 242,
      l4: 61,
      l8: 12,
      revenue: 249_000_000,
      mappingConfidence: 'verified_tracking' as const,
    },
    {
      id: 'trk-02',
      tracking: 'TK_KW_JP_XUANDT_02',
      campaignId: '187973300674022',
      campaignName: 'TT_Kaiwa_JP_Mess_Thang12_B',
      adGroupName: 'AG_ThucTapSinh_Osaka',
      adId: '187973300674902',
      adName: 'VID_GiaoVienBanXu_Demo30s',
      platform: 'tiktok' as const,
      marketer: 'xuandt',
      product: 'Kaiwa' as const,
      spend: 50_400_000,
      impressions: 960_000,
      reach: 710_000,
      clicks: 7_000,
      c3: 190,
      l4: 48,
      l8: 9,
      revenue: 179_500_000,
      mappingConfidence: 'verified_tracking' as const,
    },
    {
      id: 'trk-03',
      tracking: 'TK_JL_VN_NHANNV_02',
      campaignId: '187973300674033',
      campaignName: 'TT_JLPT_N3N2_Lead_Q4',
      adGroupName: 'AG_SinhVien_HN_HCM',
      adId: '187973300674903',
      adName: 'VID_LoTrinh_JLPT_6Thang',
      platform: 'tiktok' as const,
      marketer: 'nhannv',
      product: 'JLPT' as const,
      spend: 99_520_000,
      impressions: 1_510_000,
      reach: 1_360_000,
      clicks: 12_180,
      c3: 421,
      l4: 96,
      l8: 18,
      revenue: 365_000_000,
      mappingConfidence: 'verified_tracking' as const,
    },
    {
      id: 'trk-04',
      tracking: 'FB_KW_JP_MINHTQ_01',
      campaignId: '120214998210044',
      campaignName: 'FB_Kaiwa_JP_Inbox_Active1',
      adGroupName: 'AS_JP_24_35_Broad',
      adId: '120214998210944',
      adName: 'IMG_UuDai_Kaiwa_1Kem1',
      platform: 'meta' as const,
      marketer: 'minhtq',
      product: 'Kaiwa' as const,
      spend: 1_459_518,
      impressions: 245_000,
      reach: 210_000,
      clicks: 2_484,
      c3: 290,
      l4: 72,
      l8: 16,
      revenue: 344_500_000,
      mappingConfidence: 'campaign_only' as const,
    },
  ] satisfies TrackingDetailRowV9[],
  saleRows: [
    { id: 'sale-01', sale: 'LinhNT (Sale 01)', sourceType: 'marketing' as const, sourceLabel: 'Contact Marketing', marketer: 'xuandt', product: 'Kaiwa' as const, market: 'JP' as const, l1: 312, l2: 241, l4: 108, l5: 84, l6: 76, l7: 14, l8: 22, revenue: 438_000_000 },
    { id: 'sale-02', sale: 'TrangHT (Sale 02)', sourceType: 'marketing' as const, sourceLabel: 'Contact Marketing', marketer: 'nhannv', product: 'JLPT' as const, market: 'VN' as const, l1: 289, l2: 204, l4: 92, l5: 69, l6: 62, l7: 11, l8: 18, revenue: 362_000_000 },
    { id: 'sale-03', sale: 'HuyNQ (Sale 03)', sourceType: 'marketing' as const, sourceLabel: 'Contact Marketing', marketer: 'minhtq', product: 'Kaiwa' as const, market: 'JP' as const, l1: 246, l2: 185, l4: 77, l5: 60, l6: 54, l7: 9, l8: 15, revenue: 338_000_000 },
    { id: 'sale-04', sale: 'LinhNT (Sale 01)', sourceType: 'organic_referral' as const, sourceLabel: 'Giới thiệu & Tự nhiên', marketer: 'Không qua Ads', product: 'Kaiwa' as const, market: 'JP' as const, l1: 68, l2: 61, l4: 34, l5: 29, l6: 26, l7: 4, l8: 11, revenue: 214_000_000 },
    { id: 'sale-05', sale: 'TrangHT (Sale 02)', sourceType: 'organic_referral' as const, sourceLabel: 'Giới thiệu & Tự nhiên', marketer: 'Không qua Ads', product: 'JLPT' as const, market: 'VN' as const, l1: 52, l2: 44, l4: 24, l5: 20, l6: 18, l7: 3, l8: 8, revenue: 142_000_000 },
  ] satisfies SaleRowV9[],
  revenueRows: [
    { id: 'rev-01', product: 'Kaiwa' as const, marketer: 'xuandt', sale: 'LinhNT (Sale 01)', platform: 'tiktok' as const, tracking: 'TK_KW_JP_XUANDT_01', attributionScope: 'attributed_verified' as const, paymentDateRevenue: 428_500_000, paymentTxCount: 31, cohortRevenue: 374_000_000, cohortC3Count: 432 },
    { id: 'rev-02', product: 'JLPT' as const, marketer: 'nhannv', sale: 'TrangHT (Sale 02)', platform: 'tiktok' as const, tracking: 'TK_JL_VN_NHANNV_02', attributionScope: 'attributed_verified' as const, paymentDateRevenue: 365_000_000, paymentTxCount: 28, cohortRevenue: 326_000_000, cohortC3Count: 421 },
    { id: 'rev-03', product: 'Kaiwa' as const, marketer: 'minhtq', sale: 'HuyNQ (Sale 03)', platform: 'meta' as const, tracking: 'FB_KW_JP_MINHTQ_01', attributionScope: 'ambiguous' as const, paymentDateRevenue: 198_500_000, paymentTxCount: 15, cohortRevenue: 171_000_000, cohortC3Count: 172 },
    { id: 'rev-04', product: 'Kaiwa' as const, marketer: 'minhtq', sale: 'HuyNQ (Sale 03)', platform: 'meta' as const, tracking: '(Chưa gắn mã tracking)', attributionScope: 'unmapped' as const, paymentDateRevenue: 146_000_000, paymentTxCount: 12, cohortRevenue: 127_000_000, cohortC3Count: 118 },
  ] satisfies RevenueRowV9[],
  cohortRows: [
    { weekLabel: 'Tuần 17/11 – 23/11', platform: 'tiktok' as const, product: 'Kaiwa' as const, marketer: 'xuandt', sale: 'LinhNT (Sale 01)', c3: 142, l1: 136, d1Paid: 1.4, d3Paid: 2.8, d7Paid: 5.6, d14Paid: 7.7, d30Paid: 9.2, d1L8: 0.7, d3L8: 1.4, d7L8: 3.5, d14L8: 4.9, d30L8: 6.3, medianDaysToTest: 2.4, medianDaysToPay: 8.5 },
    { weekLabel: 'Tuần 24/11 – 30/11', platform: 'tiktok' as const, product: 'JLPT' as const, marketer: 'nhannv', sale: 'TrangHT (Sale 02)', c3: 158, l1: 151, d1Paid: 1.9, d3Paid: 3.2, d7Paid: 5.1, d14Paid: 7.0, d30Paid: null, d1L8: 0.6, d3L8: 1.9, d7L8: 3.2, d14L8: 4.4, d30L8: null, medianDaysToTest: 2.8, medianDaysToPay: 9.2 },
    { weekLabel: 'Tuần 01/12 – 07/12', platform: 'meta' as const, product: 'Kaiwa' as const, marketer: 'minhtq', sale: 'HuyNQ (Sale 03)', c3: 134, l1: 129, d1Paid: 2.2, d3Paid: 3.7, d7Paid: 6.0, d14Paid: null, d30Paid: null, d1L8: 1.5, d3L8: 2.2, d7L8: 3.7, d14L8: null, d30L8: null, medianDaysToTest: 1.9, medianDaysToPay: 6.8 },
    { weekLabel: 'Tuần 08/12 – 14/12', platform: 'tiktok' as const, product: 'Kaiwa' as const, marketer: 'xuandt', sale: 'LinhNT (Sale 01)', c3: 118, l1: 112, d1Paid: 1.7, d3Paid: 2.5, d7Paid: null, d14Paid: null, d30Paid: null, d1L8: 0.8, d3L8: 1.7, d7L8: null, d14L8: null, d30L8: null, medianDaysToTest: 2.1, medianDaysToPay: 7.4 },
  ] satisfies CohortWeekRowV9[],
  creatives: [
    { id: 'cr-01', name: 'VID_Review_HocVien_N3_Hook1', platform: 'tiktok' as const, format: 'Video ngắn 9:16' as const, campaignId: '187973300674011', campaignName: 'TT_Kaiwa_JP_Lead_Thang12_A', spend: 74_200_000, impressions: 1_240_000, ctrPct: 0.84, thumbstopPct: 31.4, c3: 242, revenue: 249_000_000 },
    { id: 'cr-02', name: 'VID_LoTrinh_JLPT_6Thang', platform: 'tiktok' as const, format: 'Video ngắn 9:16' as const, campaignId: '187973300674033', campaignName: 'TT_JLPT_N3N2_Lead_Q4', spend: 99_520_000, impressions: 1_510_000, ctrPct: 0.81, thumbstopPct: 28.9, c3: 421, revenue: 365_000_000 },
    { id: 'cr-03', name: 'VID_GiaoVienBanXu_Demo30s', platform: 'tiktok' as const, format: 'Video ngắn 9:16' as const, campaignId: '187973300674022', campaignName: 'TT_Kaiwa_JP_Mess_Thang12_B', spend: 50_400_000, impressions: 960_000, ctrPct: 0.73, thumbstopPct: 24.1, c3: 190, revenue: 179_500_000 },
    { id: 'cr-04', name: 'IMG_UuDai_Kaiwa_1Kem1', platform: 'meta' as const, format: 'Ảnh tĩnh' as const, campaignId: '120214998210044', campaignName: 'FB_Kaiwa_JP_Inbox_Active1', spend: 1_459_518, impressions: 245_000, ctrPct: 1.01, thumbstopPct: null, c3: 290, revenue: 344_500_000 },
  ] satisfies CreativeRowV9[],
  trend: [
    { date: '2026-11-18', label: '18/11', spend: 28_400_000, revenue: 138_000_000, c3: 146, plPct: 20.6, costPerC3: 194_520 },
    { date: '2026-11-23', label: '23/11', spend: 34_200_000, revenue: 152_000_000, c3: 162, plPct: 22.5, costPerC3: 211_111 },
    { date: '2026-11-28', label: '28/11', spend: 38_900_000, revenue: 164_500_000, c3: 171, plPct: 23.6, costPerC3: 227_485 },
    { date: '2026-12-03', label: '03/12', spend: 41_100_000, revenue: 198_000_000, c3: 194, plPct: 20.8, costPerC3: 211_855 },
    { date: '2026-12-08', label: '08/12', spend: 43_800_000, revenue: 241_000_000, c3: 226, plPct: 18.2, costPerC3: 193_805 },
    { date: '2026-12-14', label: '14/12', spend: 39_179_518, revenue: 244_500_000, c3: 244, plPct: 16.0, costPerC3: 160_571 },
  ] satisfies TrendPointV9[],
  initialIssues: [
    {
      id: 'iss-tiktok-c3',
      category: 'ads' as const,
      severity: 'high' as const,
      stage: 'open' as const,
      title: 'Giá C3 chiến dịch TT_Kaiwa_JP_Lead_Thang12_A vượt KPI +39%',
      summary: 'Giá C3 đạt 306.612 đ so với ngưỡng 220.000 đ trong 7 ngày gần nhất; tỷ lệ L4/C3 giảm còn 25,2%.',
      entityLevel: 'campaign' as const,
      entityId: '187973300674011',
      entityName: 'TT_Kaiwa_JP_Lead_Thang12_A',
      platform: 'tiktok' as const,
      observedMetric: 'Giá C3: 306.612 đ · PL: 29,8%',
      targetMetric: 'KPI Giá C3 ≤ 220.000 đ',
      coverageNote: 'Đủ dữ liệu (TikTok 7/7 TK hoạt động đã truy vấn · 5 TK có chi tiêu · Tracking xác thực TK_KW_JP_XUANDT_01).',
      suspectedCause: 'Tần suất hiển thị tăng cao trên nhóm tuổi 22–32 tại Tokyo làm CTR video giảm từ 1,12% xuống 0,84%.',
      recommendedAction: 'Giảm ngân sách chiến dịch -20% (từ 11 tr/ngày xuống 8,8 tr/ngày) và thay hook 3 giây đầu.',
      actionType: 'reduce_budget_20' as const,
      drillFilter: { platform: 'tiktok' as const, kpiStatus: 'over_kpi' as const },
    },
    {
      id: 'iss-meta-coverage',
      category: 'data' as const,
      severity: 'high' as const,
      stage: 'open' as const,
      title: 'Meta Ads có 2/8 tài khoản hoạt động bị chặn bởi Meta Ads MCP rollout (EDA92 & 1 TK)',
      summary: '6/8 tài khoản Meta đã truy vấn bình thường (EDA90 chi 1,46 tr đ; 5 TK khác 0 đ), nhưng EDA92 (1606503820588574) bị Meta MCP từ chối rollout. Hệ thống đã khóa đánh giá Đạt/Vượt KPI và khóa đề xuất tăng/giảm ngân sách Meta.',
      entityLevel: 'source' as const,
      entityId: '1606503820588574',
      entityName: 'Meta Ads · EDA92 (mcpEnabled=false)',
      platform: 'meta' as const,
      observedMetric: 'Chi tiêu đồng bộ: 1,46 tr đ (6/8 TK) · C3 Sheets: 290',
      targetMetric: 'Bổ sung đọc Graph API cho TK bị chặn MCP + rà soát đủ BM Meta EDURA',
      coverageNote: 'KHÓA ĐÁNH GIÁ KPI & TỐI ƯU: Chưa đủ độ phủ nguồn (populationCompatible=false). Không phát sinh khuyến nghị tăng/giảm ngân sách Meta.',
      suspectedCause: 'Meta trả về lỗi rollout Ads MCP cho EDA92 và 665348390801537; ngoài ra có thể còn TK Meta thuộc BM khác chưa gán cho System User.',
      recommendedAction: 'Mở Dữ liệu & Kết nối → Xem Ma trận 16 tài khoản Ads để kiểm tra EDA92 và xác nhận danh sách BM Meta.',
      actionType: 'enable_meta_accounts' as const,
      drillFilter: { platform: 'meta' as const, kpiStatus: 'incomplete' as const },
    },
    {
      id: 'iss-unmapped-rev',
      category: 'data' as const,
      severity: 'medium' as const,
      stage: 'open' as const,
      title: '146 tr đ thực thu Meta chưa gắn mã tracking Ads',
      summary: '12 giao dịch học phí Kaiwa có nhân sự phụ trách nhưng thiếu mã Link Checking nên chưa quy bổ về chiến dịch cụ thể.',
      entityLevel: 'source' as const,
      entityId: 'edura_tracking_unmapped',
      entityName: 'Đối soát Tracking — Meta Kaiwa',
      platform: 'meta' as const,
      observedMetric: 'Chưa liên kết: 146,00 tr đ (12,8% tổng thực thu)',
      targetMetric: 'Tỷ lệ liên kết xác thực ≥ 85%',
      coverageNote: 'Doanh thu chưa liên kết được giữ tách biệt trong mục Doanh thu, không tự gán ép vào quảng cáo.',
      suspectedCause: '118 contact Facebook inbox thiếu mã tracking trong sheet C3 K.',
      recommendedAction: 'Rà soát danh sách mã tracking chưa khớp tại Dữ liệu & Kết nối → Tracking.',
      actionType: 'review_tracking' as const,
      drillFilter: { platform: 'meta' as const },
    },
    {
      id: 'iss-tiktok-mess',
      category: 'ads' as const,
      severity: 'medium' as const,
      stage: 'investigating' as const,
      title: 'Chiến dịch TT_Kaiwa_JP_Mess_Thang12_B có Giá C3 265.263 đ',
      summary: 'Đang theo dõi hiệu quả sau khi đổi mẫu video giáo viên bản xứ 30s.',
      entityLevel: 'campaign' as const,
      entityId: '187973300674022',
      entityName: 'TT_Kaiwa_JP_Mess_Thang12_B',
      platform: 'tiktok' as const,
      observedMetric: 'Giá C3: 265.263 đ · L8: 9',
      targetMetric: 'KPI Giá C3 ≤ 220.000 đ',
      coverageNote: 'Đủ mẫu C3 (190 contact); cohort tuần cuối chưa đủ 14 ngày.',
      suspectedCause: 'Tỷ lệ nhấp tốt nhưng chuyển đổi C2B → C3 giảm nhẹ ở nhóm tối.',
      recommendedAction: 'Theo dõi thêm 3 ngày trước khi xem xét tạm dừng nhóm quảng cáo.',
      actionType: 'pause_campaign' as const,
      drillFilter: { platform: 'tiktok' as const, product: 'Kaiwa' as const },
    },
  ] satisfies OptimizationIssueV9[],
  initialSavedReports: [
    {
      id: 'rep-mkt-tiktok-kpi',
      name: 'TikTok Kaiwa — Rà soát Giá C3 vượt KPI',
      origin: 'marketing' as const,
      description: 'Lọc Kênh = TikTok Ads, Sản phẩm = Kaiwa, phân nhóm Nhân sự MKT → Tracking, góc nhìn Ngày tạo C3.',
      updatedAt: '14/12/2026 14:20',
      patch: {
        filters: { platform: 'tiktok', product: 'Kaiwa', marketer: 'all', sale: 'all', kpiStatus: 'over_kpi' },
        marketingGroupBy: ['marketer', 'tracking'],
        marketingTimeBasis: 'c3_created_date',
      },
    },
    {
      id: 'rep-sale-all-team',
      name: 'Hiệu quả đội Sale — Toàn bộ nguồn contact',
      origin: 'sale' as const,
      description: 'Phạm vi Toàn bộ contact Sale, phân nhóm Nhân sự Sale → Nguồn contact.',
      updatedAt: '14/12/2026 11:05',
      patch: {
        saleScope: 'sale_all',
        saleGroupBy: ['sale', 'source'],
      },
    },
    {
      id: 'rep-rev-verified',
      name: 'Doanh thu đã gán Ads xác thực theo Sản phẩm',
      origin: 'revenue' as const,
      description: 'Góc nhìn Ngày thanh toán × Phạm vi Đã gán Ads xác thực, nhóm theo Sản phẩm.',
      updatedAt: '13/12/2026 18:40',
      patch: {
        revenueTimeBasis: 'payment_date',
        revenueScope: 'attributed_verified',
        revenueGroupBy: ['product'],
      },
    },
  ] satisfies SavedReportV9[],
};

export const AUDITED_16_ACCOUNT_MATRIX: AccountCoverageRowV9[] = [
  // Meta Ads (8 discovered, 8 ACTIVE, 6 MCP-enabled queried, 2 blocked by Meta MCP rollout)
  { platform: 'meta', accountId: '797839443363250', accountName: 'EDA90', status: 'ACTIVE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 1_459_518, category: 'synced_with_spend', note: 'Đồng bộ thành công (7 chiến dịch, 16 dòng ngày).' },
  { platform: 'meta', accountId: '1606503820588574', accountName: 'EDA92', status: 'ACTIVE', currency: 'VND', timezone: '—', selectedForSync: true, mcpEnabled: false, queried: false, spend30d: null, category: 'blocked_provider_mcp', note: 'Bị chặn bởi giới hạn rollout Meta Ads MCP (mcpEnabled=false). Cần fallback Graph API.' },
  { platform: 'meta', accountId: '665348390801537', accountName: 'TK Meta BM #2 (665348...)', status: 'ACTIVE', currency: 'VND', timezone: '—', selectedForSync: true, mcpEnabled: false, queried: false, spend30d: null, category: 'blocked_provider_mcp', note: 'Bị chặn bởi giới hạn rollout Meta Ads MCP (mcpEnabled=false).' },
  { platform: 'meta', accountId: '1495026762143307', accountName: 'EDA91', status: 'ACTIVE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 0, category: 'synced_zero_spend', note: 'Đã truy vấn kỳ 15/11–14/12: 0 đ chi tiêu.' },
  { platform: 'meta', accountId: '1270379804457280', accountName: 'EDA93', status: 'ACTIVE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 0, category: 'synced_zero_spend', note: 'Đã truy vấn kỳ 15/11–14/12: 0 đ chi tiêu.' },
  { platform: 'meta', accountId: '1596053861656033', accountName: 'EDA94', status: 'ACTIVE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 0, category: 'synced_zero_spend', note: 'Đã truy vấn kỳ 15/11–14/12: 0 đ chi tiêu.' },
  { platform: 'meta', accountId: '1216032589684578', accountName: 'QC1', status: 'ACTIVE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 0, category: 'synced_zero_spend', note: 'Đã truy vấn kỳ 15/11–14/12: 0 đ chi tiêu.' },
  { platform: 'meta', accountId: '369952813960308', accountName: '369952813960308', status: 'ACTIVE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 0, category: 'synced_zero_spend', note: 'Đã truy vấn kỳ 15/11–14/12: 0 đ chi tiêu.' },
  // TikTok Ads (8 discovered, 7 STATUS_ENABLE queried, 5 with spend, 2 zero spend, 1 STATUS_CONTRACT_PENDING)
  { platform: 'tiktok', accountId: '7541323488670695440', accountName: 'Kaiwa 2', status: 'STATUS_ENABLE', currency: 'VND', timezone: 'Asia/Bangkok', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 90_514_754, category: 'synced_with_spend', note: 'Đồng bộ đầy đủ (90,51 tr đ).' },
  { platform: 'tiktok', accountId: '7533443349383151633', accountName: 'JLPT01', status: 'STATUS_ENABLE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 72_478_204, category: 'synced_with_spend', note: 'Đồng bộ đầy đủ (72,48 tr đ).' },
  { platform: 'tiktok', accountId: '7522817457938612231', accountName: 'EDURA01', status: 'STATUS_ENABLE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 43_511_962, category: 'synced_with_spend', note: 'Đồng bộ đầy đủ (43,51 tr đ).' },
  { platform: 'tiktok', accountId: '6766555977174024198', accountName: 'Tri Dang', status: 'STATUS_ENABLE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 22_873_905, category: 'synced_with_spend', note: 'Đồng bộ đầy đủ (22,87 tr đ).' },
  { platform: 'tiktok', accountId: '7558663003218952199', accountName: 'EDURA06', status: 'STATUS_ENABLE', currency: 'VND', timezone: 'Asia/Bangkok', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 87_497, category: 'synced_with_spend', note: 'Đồng bộ đầy đủ (87.497 đ).' },
  { platform: 'tiktok', accountId: '7557192699280097281', accountName: 'Edura05', status: 'STATUS_ENABLE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 0, category: 'synced_zero_spend', note: 'Đã truy vấn kỳ 15/11–14/12: 0 đ chi tiêu.' },
  { platform: 'tiktok', accountId: '7589997734459916304', accountName: 'Edura07', status: 'STATUS_ENABLE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: true, mcpEnabled: true, queried: true, spend30d: 0, category: 'synced_zero_spend', note: 'Đã truy vấn kỳ 15/11–14/12: 0 đ chi tiêu.' },
  { platform: 'tiktok', accountId: '7534988096904282129', accountName: 'Edura_66vzy6', status: 'STATUS_CONTRACT_PENDING', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', selectedForSync: false, mcpEnabled: false, queried: false, spend30d: null, category: 'inactive_provider', note: 'Tài khoản chưa kích hoạt hợp đồng trên TikTok (STATUS_CONTRACT_PENDING).' },
];
