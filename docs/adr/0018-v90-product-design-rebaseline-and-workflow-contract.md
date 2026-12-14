# ADR-0018: V9.0 Product Design Rebaseline, Canonical Sitemap & Workflow-First Interaction Contract

- **Date:** 2026-12-14
- **Status:** ACCEPTED (Gate B approved by Owner 2026-12-14; Gate C vertical production slices implemented and verified; Gate D live UAT pending Docker restart)
- **Supersedes (UX/IA/Interaction scope):** Conflicting navigation, control layout, and execution-order decisions in ADR-0016 (V8.2) and ADR-0017 (V8.3)
- **Retains:** Live Meta & TikTok Ads connectivity, EDURA Marketing/Sale Google Sheets & XLSX normalization, production real-data-only provenance (ADR-0014), reach daily-sum & C2 click semantics (ADR-0013), Owner-confirmed KPI thresholds (ADR-0015), AES-256-GCM server-side AI Provider Hub, and read-only default for advertising mutations

## Context

Owner UAT review of V8.4 (`fdf40af` + 68-screenshot archive `docs/evidence/V8-4-full-capture/`) concluded that despite technical stability (`0` console/page errors, `0px` measured overflow), the product experience remains fragmented and difficult to use:

1. **Overview & Marketing first-viewport crowding:** Multi-row KPI panels push actionable issues (Overview) and the primary investigative table (Marketing/Sale) below the fold on `1440×900` and `1280×800`.
2. **Overlapping report controls:** Marketing combines primary view tabs, `+ Tách thêm tầng`, 3-mode time pills, KPI row filter, column picker, and inline Ads toggle into competing control clusters.
3. **Nested application duplication:** Inline Ads inside Marketing resembles a full Ads Explorer; `Báo cáo của tôi` (`/reports/saved`) hosts a second custom Ads builder alongside a library sidebar instead of opening the originating workspace; `/dashboard/connections` drops the user into legacy English Adport UI.
4. **Conflated analytical axes:** Revenue displays time perspective (`Ngày thanh toán` vs `Ngày tạo C3`) and attribution scope (`Đã gán Ads`) as mutually exclusive peer tabs instead of two independent axes.
5. **Technical friction in Optimization & Localization:** Action preview asks users to type raw Entity IDs; `EN` locale toggle translates only the sidebar.
6. **Data-coverage disclosure gap:** Meta Ads currently syncs spend on only `1/6` active accounts (`1.459.518 đ`) while Google Sheets `C3 K` records all `290` Facebook/Meta contacts, causing Meta `Giá C3` (`5.033 đ`) and `PL` (`0,79%`) to display bright green without a partial-account warning.

## Decision

### 1. Mandatory Design-First Delivery Gate (Gate A → Gate B → Owner Approval → Gate C → Gate D)
- **No wholesale production UI rewrite** may occur until the Owner reviews and approves the interactive high-fidelity preview under `/dashboard/marcom/v9-preview` (Gate B).
- Existing production routes remain untouched during Gate A/B except for independently verifiable correctness fixes and regression tests.

### 2. Canonical 6-Area Information Architecture (One Home Per Job)

| Primary Area | Canonical Sub-views / Modes | Primary Job |
|---|---|---|
| **Tổng quan** | Executive dashboard | Surface health, prioritized issues & 1-click drill-downs above the fold; retain 4 protected final Ads blocks |
| **Báo cáo** | `Hiệu quả Marketing` · `Hiệu quả Sale` · `Doanh thu` · `Báo cáo của tôi` | Business analysis & saved-report library reopening host workspaces |
| **Quảng cáo** | `Quản lý quảng cáo` · `Nội dung quảng cáo` | Platform object hierarchy (`Account → Campaign → Ad Set → Ad`) & creative evidence |
| **Trung tâm tối ưu** | `Việc cần xử lý` · `Đang theo dõi` · `Kế hoạch` · `Lịch sử` | Continuous master-detail decision worklist without manual Entity ID entry |
| **Dữ liệu & Kết nối** | `Nguồn dữ liệu` · `Đồng bộ` · `Danh mục nghiệp vụ` · `Tracking` · `Chất lượng` | Unified Vietnamese data & connection administration (replacing English legacy detour) |
| **Cài đặt** | `Chung` · `KPI` · `AI Agent` · `Quy tắc & chính sách` · `Tùy chọn báo cáo` | Single owner for policies, rules, KPI thresholds & AI provider profiles |

- **No standalone Cohort primary navigation item.** One shared embedded **`Chuyển đổi theo thời gian`** (`D1 / D3 / D7 / D14 / D30`, separating `Paid-any` vs `L8` and explicit maturity) is embedded inside Marketing, Sale, Revenue, Ads Detail, and Optimization evidence. Existing `/dashboard/marcom/reports/cohort` bookmarks resolve cleanly to the embedded view with preserved context.
- **Global `MarCom AI Agent` (`Ctrl+K`)** plus contextual entry points tied to KPIs, row selections, entities, data issues, and optimization worklist items.

### 3. Core Workspace Contracts
- **Table-first Marketing & Sale:** Compact 1-row filter bar + compact 1-line KPI strip → primary table visible in the first `1440×900` / `1280×800` viewport.
- **One `Phân nhóm theo` control:** Single reorderable multi-dimension grouping builder (eliminating split primary-view tabs + separate breakdown picker).
- **Independent Revenue axes:** `Góc nhìn thời gian` (`Ngày thanh toán` | `Ngày tạo C3`) × `Phạm vi doanh thu` (`Tất cả thực thu` | `Đã gán Ads xác thực` | `Chưa liên kết` | `Mơ hồ`), with balanced reconciliation (`Δ = 0 đ`) never summing period cash and cohort totals.
- **Versioned Report Context Contract v9:** Carries origin/destination, date/comparison/time basis, shared + page + grouped metric predicates, grouping, metrics, selected rows, sort, and snapshot across J01–J09 without silent widening to `all`, with deterministic `Back` restoration.
- **System-Wide Partial-Coverage & Population-Compatibility Guard (Owner Decision 3):** Applies symmetrically to **Meta, TikTok, Marketing, Sale, and all reports**. Standardized 4-state KPI labels: `Đạt KPI`, `Theo dõi`, `Vượt ngưỡng`, `Chưa đủ dữ liệu`. Suppress definitive KPI classification and optimization recommendations whenever cost/outcome populations are incompatible or source coverage is incomplete; verified account-subset calculations must explicitly disclose `Phạm vi tài khoản đã xác minh (không phải toàn nền tảng)`.
- **Four Distinct Time Perspectives (Owner Decision 2):** `Ngày tạo C3` (Marketing default — chất lượng & hiệu quả Marketing), `Ngày đạt Level` (chuyển đổi phát sinh trong kỳ — strictly distinct from `Ngày thanh toán`), `Song song hai chiều` (đối chiếu chuyên sâu, optional), `Ngày thanh toán` (dòng tiền thực tế).
- **Four Protected Final Overview Blocks (Owner Decision 1):** Preserved inside a collapsible lower Overview section (`So sánh Meta và TikTok`, `Hiệu quả theo tài khoản`, `Chiến dịch chi tiêu cao nhất`, `Quảng cáo nổi bật`), each strictly honoring active filters when expanded.
- **Vietnamese-Only Active UI with Preserved i18n Architecture (Owner Decision 4):** Hide incomplete `EN` toggle; keep `lib/i18n/` intact for future English parity.

## Consequences
- Gate B preview at `/dashboard/marcom/v9-preview` lets the Owner test J01–J09 interactively before any production route is replaced in Gate C.
- All historical V5–V8 data, vaults, KPI policies, saved reports, and protected Overview blocks remain preserved.
- Affected V8 UX acceptance goals (`V83-02..07`, `V82-01`, `V81-01`, `V8-04`, `V8-07`) are formally reopened as `REOPENED` / superseded by `V9-01..V9-08` while preserving passed data-integrity milestones (`V8-01`, `V8-02`, `V8-03`, `V8-05`, `V8-06`).
