# ADR-0017: V8.3 Information Architecture, Business Workflows, Relational Facets & Metric Disclosure

- **Date:** 2026-12-14
- **Status:** Accepted for V8.3 implementation (`REVIEW` pending Owner UAT)
- **Extends / Supersedes where specified:** [ADR-0016](0016-v82-unified-ux-recharts-and-snapshot-cache.md), [ADR-0015](0015-v81-business-reporting-and-kpi-evidence.md)

## 1. Context & Baseline Audit (`648f9b2`)

Reproduced all confirmed Section 3.1 & 3.2 findings on live `marcom-engine-pgdata` (`2026-11-15..2026-12-14`):

1. **Multi-value filter widening in Cohort/Revenue:** `business-workspace.tsx` collapsed multi-value `filters` into single-value or `'all'` and omitted `page`, `account`, `campaign`, `adset`, `ad`, and advanced conditions.
2. **Stale `activeReport` in Global Context:** `business-workspace.tsx` published `activeReport: 'performance'` even while on Cohort or Revenue views.
3. **Unscoped legacy Overview Ads blocks:** The 4 final blocks (`So sánh Meta Ads & TikTok Ads`, `Hiệu quả theo tài khoản`, `Chiến dịch chi tiêu cao nhất`, `Quảng cáo nổi bật`) queried `/api/marcom/v5/query` without forwarding `marketer`, `page`, `product`, `market` filters.
4. **Auto-opening modal on checkbox select:** Checking a row automatically opened `AdsDetailDrawer` (locking `document.body` scroll and mounting full `AdsExplorerClient`).
5. **KPI Quick Filter ambiguity:** V8.2 modeled `GOOD` as `OR` across `pl_pct`, `cost_per_c2b`, `cost_per_c3`, which matched rows having 1 green KPI and 1 red KPI.
6. **Rigid 11-level facet auto-pruning:** V8.2 treated relational business facets (`marketer`, `sale`, `page`, `product`, `market`, `source`) as a strict parent-child cascade and auto-dropped deliberate business selections.
7. **Live metric reconciliation disclosure (`2026-11-15..2026-12-14`):**
   - `spend = 226,077,236 VND`; `collected_revenue = 1,142,642,036 VND`; `attributed_revenue (Marketing ads-channel cash receipts) = 815,413,217 VND` → `pl_pct = spend / attributed_revenue = 27.73%` (whereas `spend / collected_revenue = 19.79%`). Both populations are valid and must be disclosed explicitly via `attributed_revenue` and metric-detail tooltips.
   - `L6 = 286`, `L8 = 55`, verified intersection `L6 ∩ L8 = 6` → `l8_per_l6 = 6 / 286 = 2.10%` (49 other L8 contacts did not have an observed L6 milestone). Expose exact intersection numerators and denominator explanations on demand.

## 2. Target Sitemap & Route Compatibility

| Nav Group | Canonical Destination | Route | Compatibility / Notes |
|---|---|---|---|
| Điều hành | Tổng quan | `/dashboard/marcom` | Preserves all 6 V8.1 sections + 4 Ads blocks with scoped business context |
| Phân tích · Báo cáo | Hiệu quả Marketing | `/dashboard/marcom/reports/marketing` | Primary BC tổng + Link tracking workspace with inline collapsible Ads detail |
| Phân tích · Báo cáo | Hiệu quả Sale | `/dashboard/marcom/reports/sale` | Dedicated Sale personnel, contact quality & L1–L8 (`Contact từ Marketing` vs `Toàn bộ contact Sale`) |
| Phân tích · Báo cáo | Cohort & chuyển đổi | `/dashboard/marcom/reports/cohort` | Dedicated D1/D7/D14/D30 heatmap, paid-any vs L8 toggle, exact date clamping |
| Phân tích · Báo cáo | Doanh thu | `/dashboard/marcom/reports/revenue` | Dedicated 3-mode Revenue workspace (`Theo ngày thu`, `Theo cohort C3`, `Theo quảng cáo`) |
| Phân tích · Báo cáo | Báo cáo của tôi | `/dashboard/marcom/reports/saved` | Canonical saved-report manager (reuses `ReportsBuilderClient`; `/dashboard/marcom/reports` preserved as alias) |
| Phân tích · Quảng cáo | Quản lý quảng cáo | `/dashboard/marcom/explorer` | Canonical native entity hierarchy (`Account → Campaign → Ad Group → Ad`) |
| Phân tích · Quảng cáo | Nội dung quảng cáo | `/dashboard/marcom/creatives` | Visual creative asset & performance subpage |
| Tối ưu | Trung tâm tối ưu | `/dashboard/marcom/optimization` | Reorganized into `Việc cần xử lý`, `Kế hoạch tối ưu`, `Quy tắc tự động`, `Lịch sử hành động` |
| Hệ thống | Dữ liệu & Kết nối | `/dashboard/marcom/sources` | Sources, sync, dictionaries, tracking, data quality (`/sync`, `/connections` remain accessible) |
| Hệ thống | Cài đặt | `/dashboard/marcom/settings` | General, KPI policy (canonical home), AI Provider Hub, optimization policy |

- Legacy `/dashboard/marcom/bi` (including `?tab=cohort|revenue|performance` and `?view=cohort|revenue|sale`) remains functional via full compatibility redirect/mount without dropping URL query state or saved report configs.

## 3. Core Architectural Decisions

1. **Provider Hierarchy vs Relational Business Facets:**
   - True provider hierarchy (`platform → account → campaign → adset → ad`) constrains child options and explicitly reports invalidated children when a parent changes.
   - Business dimensions (`product`, `market`, `source`, `marketer`, `sale`, `page`) are **relational facets** with self-excluding counts (`countUnit: "facts"`). Deliberate business selections with zero intersection are **preserved** (never auto-deleted) with an explicit zero-match explanation and conflict hints.
   - Facet requests are versioned/aborted (`AbortController` + request sequence) to prevent stale overwrites.
2. **Exact KPI Quick Filter Semantics (Server-Side Post-Aggregation):**
   - Supported `kpiFilter` modes: `all` (Mọi KPI), `any_bad` (Có KPI vượt ngưỡng: ≥1 KPI áp dụng là BAD), `warning_only` (Cần theo dõi: ≥1 WARNING và không có BAD), `all_good` (Đạt toàn bộ KPI: ≥1 KPI áp dụng và tất cả KPI áp dụng đều GOOD — chưa đủ dữ liệu không tính là Đạt), `insufficient` (Chưa đủ dữ liệu), plus single-metric filters (`pl_pct`, `cost_per_c2b`, `cost_per_c3` × status).
   - Composed independently alongside custom `metricConditions` (never overwrites user advanced conditions).
3. **Explicit Selection, Inline Detail & Compact Quick Preview:**
   - Checkbox toggles selection **only**; never auto-opens a modal.
   - Selecting ≥1 row surfaces a contextual action bar (`Xem Ads chi tiết`, `Lọc báo cáo theo lựa chọn`, `Hỏi AI Agent`, `Bỏ chọn`) with tuple semantics (OR across selected tuples, AND within each tuple).
   - Marketing report renders inline collapsible Ads detail; single-Ad Quick Preview opens a compact non-blocking side panel without mounting the full `AdsExplorerClient`.
4. **End-to-End Multi-Value Cohort & Revenue Queries:**
   - `v6_bi_engine.py` `view="cohort"` and `view="revenue"` accept full multi-value `filters` arrays (`platform`, `product`, `market`, `marketer`, `sale`, `page`, `source`) and disclose any unsupported filter explicitly (`unsupportedFilters`) without widening to `all`.
   - Cohort supports `metricMode: "paid_any" | "l8"` and clamps exact contact dates within `[from, to]`.
5. **Contextual AI Agent & Vietnamese-First Dates:**
   - Global `MarCom AI Agent` receives exact `activeReport` (`overview`, `marketing`, `sale`, `cohort`, `revenue`, `saved_reports`, `ads_explorer`, `creatives`, `optimization_center`, `data_sources`, `settings`), active filters, and selected entities.
   - Explicit `DD/MM/YYYY` visible Vietnamese date controls across active reporting toolbars (retaining ISO `YYYY-MM-DD` in API payloads).
