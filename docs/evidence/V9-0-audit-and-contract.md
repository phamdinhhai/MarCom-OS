# MarCom OS V9.0 — Gate A Audit, Route Inventory & Interaction Contract

- **Date:** 2026-12-14
- **Baseline HEAD:** `fdf40af` (`main`)
- **Evidence Reviewed:** `docs/evidence/V8-4-full-capture/` (68 screenshots + `manifest.json`), `docs/HANDOFF_Marketing_Sale.md`, `.marcom-vault/mcp-connections.enc.json` (sanitized metadata only), live Next.js route tree, and V8.1–V8.4 backend engines (`apps/web/v81_performance.py`, `apps/web/v6_bi_engine.py`, `apps/web/v5_reporting.py`).
- **Status:** Gate A (`V9-01`) complete; Gate B interactive preview (`V9-02`) built at `/dashboard/marcom/v9-preview` for Owner design review.

---

## 1. Reproduced V8.4 Review Findings (Section 3.1 Verification)

| Evidence | Finding Reproduced on Actual Code & Screenshots | Root Cause Verified | Canonical V9 Disposition |
|---|---|---|---|
| `01a-default-full.png` | Giant 5-row KPI panel fills ~75% of desktop viewport; no prioritized issues above the fold | `overview-client.tsx` renders 19 KPIs in 5 stacked rows before channel table & trend; no issue strip | Compact 1-row executive KPI bar + **Ưu tiên xử lý hôm nay** (Ads issues vs Data issues with 1-click drill-downs) above the fold; retain all 19 selectable KPIs & 4 protected final blocks |
| `02a-default-dual-marketer.png`, `02f*` | Marketing table pushed to bottom 25%; 6 overlapping toolbar clusters | `business-workspace.tsx` stacks 2 sub-tabs + filter bar + 4-row KPI panel + primary tabs + 3-mode time pills + `+ Tách thêm tầng` + KPI filter + column picker | Compact 1-line KPI strip → **table visible in first viewport**; ONE `Phân nhóm theo` builder + ONE `Góc nhìn thời gian` selector (`Ngày tạo C3` / `Ngày lên level` / `Song song 2 chiều` advanced option) |
| `02h2-inline-ads-expanded.png` | Inline Ads resembles a nested Ads Explorer; `C3/Giá C3/L4/L8/Thực thu` show `—` on individual TikTok ads | `EmbeddedAds` mounts `AdsExplorerClient` with 5 entity tabs & export buttons; EDURA Sheets tracks at **Tracking/Campaign grain**, not child Ad ID grain | Lightweight shared inline detail table defaulting to **Tracking** (actual attribution grain with real C3/L4/L8/Thực thu) + toggle to Campaign/Ad hierarchy with clear grain disclosure |
| `03a-default-sale-mkt.png` | Sale looks like Marketing with different columns; giant 3-row KPI box above table; no embedded Cohort | `business-workspace.tsx` reuses Marketing scaffold for Sale without Sale-specific quality funnel or embedded conversion-over-time | Dedicated Sale workflow: `Contact từ Marketing` vs `Toàn bộ contact Sale`, compact Input-Quality & Conversion funnel strip (`L1→L2→L4→L5→L6→L8`), embedded `Chuyển đổi theo thời gian`, zero ad spend duplication |
| `04a-all-3-views.png`, `04b–d` | Time basis (`Theo ngày thu`, `Theo cohort C3`) and attribution (`Theo quảng cáo`) shown as peer tabs | `RevenuePanel` uses single `revMode` tablist | Two independent axes: **Góc nhìn thời gian** (`Ngày thanh toán` \| `Ngày tạo C3`) × **Phạm vi doanh thu** (`Tất cả thực thu` \| `Đã gán Ads xác thực` \| `Chưa liên kết` \| `Mơ hồ`) + `Phân nhóm theo` + balanced reconciliation (`Δ = 0 đ`) |
| `05a-default-table.png` | Saved reports embeds a competing full Ads Explorer + sidebar builder | `/reports/saved` renders `ReportsBuilderClient` | Clean **Saved Report Library** opening each saved report directly inside its originating workspace (`Marketing`, `Sale`, `Revenue`, `Ads`) with full state restore; `Tạo báo cáo` launches host workspace |
| `06*`, `07*` | Ads Explorer (`Nội dung quảng cáo` tab) overlaps with `/creatives` | Both expose creative tables/metrics | One primary owner per job: **Quản lý quảng cáo** (`Account → Campaign → Ad Set → Ad`) + **Nội dung quảng cáo** (visual grid/preview/compare), linked via shared detail view |
| `08e-tab-actions.png` | Action preview form asks user to type raw Entity ID (`Nhập Entity ID (VD: 187973300674...)`) | `optimization-client.tsx` renders free-text entity ID input | Master-detail Decision Worklist (`Việc cần xử lý · Đang theo dõi · Kế hoạch · Lịch sử`); actions bind automatically to the selected entity from an issue/report — zero manual ID copying |
| `09e-connections-meta-tiktok.png` | Legacy English Adport UI AND showed `LIVE CONNECTIONS 0` | `connection-hub.tsx` is unlocalized English; vault holds 3 live connections under org `0761dab2-...` while test session minted a different dev org ID | Unified Vietnamese **Dữ liệu & Kết nối** shell (`Nguồn dữ liệu · Đồng bộ · Danh mục · Tracking · Chất lượng`) showing truthful org-resolved live auth vs last sync vs historical cache |
| `00d-locale-en.png` | `EN` toggle translates only sidebar while main body stays Vietnamese | Most V8 pages hardcode Vietnamese prose without `t(...)` keys | Complete Vietnamese primary experience; hide broken `EN` switch unless full parity is implemented (see Owner policy decision #4) |
| `00b–c` | AI playbooks concentrated in right chat drawer | Playbooks only listed when `turns.length === 0` in `global-copilot.tsx` | Keep global `Ctrl+K` agent + map contextual 1-click triggers directly to KPI anomalies, selected rows, data issues, and optimization issues |

---

## 2. Section 16.1 Data Verification Findings (Root Causes Confirmed)

1. **Why Meta Ads acquisition costs appeared abnormally low (`Giá C3 = 5.033 đ`, `PL = 0,79%`):**
   - Verified directly from `.marcom-vault/mcp-connections.enc.json` summary metadata:
     - `tiktok_ads`: `connected`, `8` accounts discovered, **`5/7` active accounts syncing** (`275` active campaigns, `228.271.776 đ` spend).
     - `meta_ads`: `connected`, `8` accounts discovered, **ONLY `1/6` active accounts syncing** (`7` campaigns, `16` daily rows, `1.459.518 đ` spend) due to Meta Ads MCP account rollout / upstream permission limits on the other 5 Meta accounts.
     - Meanwhile, Google Sheets `C3 K` records all **`290`** Facebook/Meta contacts across all 6 Meta accounts!
   - **Required fix:** Never paint Meta `Giá C3` / `PL` bright green while account coverage is `1/6`; surface an explicit amber **Thiếu dữ liệu chi tiêu Meta (1/6 tài khoản)** badge and Data Issue card on Overview & Marketing.
2. **Why Spend/Revenue totals differed across screenshots (`02a`, `00d`, `05a`):**
   - Between `02a` (`227,20M đ`) and `00d` (`229,73M đ`), the 60s background scheduler synced newly delivered TikTok spend; `05a` (`230,9M đ` on `/reports/saved`) queries campaign-level `v5/query` (`415` campaigns) whereas `v81_performance` uses ad-level facts + `120s` snapshot cache. Using one declared snapshot timestamp and explicitly disclosing attribution grain (`PL` on `822,8M đ` Marketing Ads attributed cash vs `1.154,56M đ` total receipts) makes every number reconcilable.
3. **Why individual Ads in `02h2` showed `—` for business metrics:**
   - EDURA Sheets (`Tên ads` / `C3 K`) maps primarily at **Tracking Key / Campaign grain**, not individual child Ad ID grain. Per V9 Section 8 & 16, MarCom must **never** allocate campaign-level contacts/revenue down to child ads arbitrarily — instead show **Tracking-level** business results as the default Marketing detail view and clearly label Ad-level rows where mapping stops at Campaign/Tracking.

---

## 3. Route & Component Inventory (Before V8.4 → Canonical V9.0)

| Current Route | Current Owner Component | V9.0 Canonical Destination | Disposition |
|---|---|---|---|
| `/dashboard/marcom` | `overview-client.tsx` | **Tổng quan** | Refine above-the-fold executive strip + issue queue; retain 4 protected final blocks |
| `/dashboard/marcom/reports/marketing` | `business-workspace.tsx` | **Báo cáo → Hiệu quả Marketing** | Table-first workspace + unified `Phân nhóm theo` + inline Tracking/Ads + embedded `Chuyển đổi theo thời gian` |
| `/dashboard/marcom/reports/cohort` | `cohort/page.tsx` → `BusinessWorkspace` | Alias → **Hiệu quả Marketing (Chuyển đổi theo thời gian)** | No standalone sidebar entry; route preserved as context-preserving redirect/alias |
| `/dashboard/marcom/reports/sale` | `business-workspace.tsx` | **Báo cáo → Hiệu quả Sale** | Dedicated Sale quality/conversion workflow + embedded `Chuyển đổi theo thời gian` |
| `/dashboard/marcom/reports/revenue` | `business-workspace.tsx` | **Báo cáo → Doanh thu** | Independent 2-axis controls (`Góc nhìn thời gian` × `Phạm vi doanh thu`) + reconciliation |
| `/dashboard/marcom/reports/saved` & `/reports` | `reports-builder-client.tsx` | **Báo cáo → Báo cáo của tôi** | Replace competing Explorer with clean Library reopening originating workspaces |
| `/dashboard/marcom/bi` | `bi/page.tsx` | Alias → Canonical `/reports/*` | Preserved for backward compatibility & saved URLs |
| `/dashboard/marcom/explorer` | `ads-explorer-client.tsx` | **Quảng cáo → Quản lý quảng cáo** | Canonical provider object hierarchy + single-entity detail |
| `/dashboard/marcom/creatives` | `creatives-client.tsx` | **Quảng cáo → Nội dung quảng cáo** | Canonical visual creative grid/compare linked from Ads |
| `/dashboard/marcom/optimization` | `optimization-client.tsx` | **Trung tâm tối ưu** | Master-detail 4-stage worklist (`Việc cần xử lý · Đang theo dõi · Kế hoạch · Lịch sử`); zero manual ID entry; Rules/KPI config moved to Settings with deep link |
| `/dashboard/marcom/sources`, `/connections`, `/sync` | `data-sources-client.tsx`, `connection-hub.tsx`, `sync-client.tsx` | **Dữ liệu & Kết nối** | Unified Vietnamese 5-tab administration (`Nguồn dữ liệu · Đồng bộ · Danh mục · Tracking · Chất lượng`); remove English detour |
| `/dashboard/marcom/settings`, `/preferences` | `ai-settings-client.tsx`, `settings/page.tsx` | **Cài đặt** | 5 tabs (`Chung · KPI · AI Agent · Quy tắc & chính sách · Tùy chọn báo cáo`) |
| `/dashboard/marcom/v9-preview` | `components/v9-preview/*` | **Gate B Interactive Preview** | Isolated non-destructive preview for Owner design approval |
| Frozen legacy routes (`/campaigns`, `/social`, `/commerce`, `/attribution`, `/billing`, `/team`, `/organization`) | Upstream/legacy | Inactive (hidden from active nav) | Preserved without allocating dev resources |

---

## 4. End-to-End Journey Contract (J01–J09)

- **J01 Daily monitoring:** Overview (`1440×900` first viewport) → see red KPI breach (`TikTok Giá C3 263k > 200k`) or data warning (`Meta 1/6 tài khoản`) → click `Điều tra Giá C3 →` → lands on Marketing with `Kênh=TikTok, Khoảng ngày=30d, KPI=Vượt ngưỡng` pre-applied (1 click, zero re-entry).
- **J02 Marketing investigation:** Marketing table-first → multi-select `xuandt + nhannv` → `Phân nhóm theo: Nhân sự Marketing → Page` → inspect totals → click `Xem Tracking & Ads` inline (shows Tracking-level C3/L8/Thực thu + Campaign/Ad grain) → `Lưu báo cáo` / `Xuất XLSX`.
- **J03 Sale quality:** Sale → toggle `Contact từ Marketing` / `Toàn bộ contact Sale` → inspect `L1 → L2/L1 → L4 → L5/L4 → L6/L4 → L8` → break down by `Nguồn contact` → click `Xem nguồn Marketing →` (zero duplicated Spend, no forced Ads modal).
- **J04 Conversion timing (Embedded Cohort):** From Marketing or Sale (keeping current Marketer/Sale/date filters) → switch to `Chuyển đổi theo thời gian` → select outcome (`Đã trả tiền` vs `Đóng đủ L8`) & horizon (`D1/D7/D14/D30`) → inspect mature vs immature cohorts → switch back with exact state intact.
- **J05 Revenue:** Revenue → independently toggle `Góc nhìn thời gian` (`Ngày thanh toán` vs `Ngày tạo C3`) & `Phạm vi doanh thu` (`Tất cả` / `Đã gán Ads` / `Chưa liên kết` / `Mơ hồ`) → group by `Sản phẩm / Marketer / Sale / Tracking` → inspect balanced reconciliation (`Δ = 0 đ`).
- **J06 Ads investigation:** From Marketing Tracking row or Optimization issue → open Ads hierarchy / Single-Entity Detail (provider ID preserved) → inspect Creative → `← Quay lại` restores exact originating report state.
- **J07 Optimization:** From Overview/Marketing alert or Optimization Worklist → select issue in `Việc cần xử lý` → inspect evidence + AI diagnosis (if configured) → `Lập kế hoạch` / `Xem trước hành động (Chỉ đọc)` bound directly to the entity (NO manual Entity ID typing) → move to `Đang theo dõi` or `Lịch sử`.
- **J08 Saved reports:** Save view in Marketing/Sale/Revenue → open `Báo cáo của tôi` library → click `Mở báo cáo` → restores exact originating workspace, filters, grouping, time basis, metrics, sort, and date preset mode.
- **J09 Data & AI operations:** From any data warning pill → jump straight to exact issue in `Dữ liệu & Kết nối` (unified Vietnamese UI) or `Cài đặt → AI Agent` → verify/retry → return to original report.

---

## 5. Owner-Confirmed Product Policy Decisions (Ratified 2026-12-14)

1. **Quyết định 1 — Bốn khối cuối Tổng quan (ĐÃ CHỐT):** Bảo lưu cả 4 chức năng (`So sánh Meta và TikTok`, `Hiệu quả theo tài khoản`, `Chiến dịch chi tiêu cao nhất`, `Quảng cáo nổi bật`) trong một nhóm có thể thu gọn phía dưới Tổng quan. Khi mở rộng, từng khối phải sử dụng đúng phạm vi bộ lọc hiện tại.
2. **Quyết định 2 — Bốn góc nhìn thời gian chuẩn & Mặc định Marketing (ĐÃ CHỐT — đã hiệu đính thuật ngữ):**
   - **`Ngày tạo C3` (Mặc định của Báo cáo Marketing):** Đánh giá chất lượng và hiệu quả Marketing.
   - **`Ngày đạt Level`:** Đánh giá kết quả chuyển đổi phát sinh trong kỳ *(tách biệt hoàn toàn khỏi `Ngày thanh toán` — đã gỡ cách gọi nhầm "Dòng tiền kỳ" trước đó)*.
   - **`Song song hai chiều`:** Đối chiếu chuyên sâu *(giữ làm chế độ tùy chọn, không mặc định mở)*.
   - **`Ngày thanh toán`:** Đánh giá dòng tiền thực tế.
3. **Quyết định 3 — Khóa đánh giá KPI toàn hệ thống (ĐÃ CHỐT):** Mở rộng cho toàn bộ **Meta, TikTok, Marketing, Sale và mọi báo cáo** có phạm vi chi phí/kết quả không tương thích hoặc dữ liệu chưa đầy đủ, với 4 nhãn chuẩn duy nhất:
   - KPI đạt, dữ liệu đầy đủ → **`Đạt KPI`**
   - KPI trong vùng cảnh báo → **`Theo dõi`**
   - KPI vượt ngưỡng → **`Vượt ngưỡng`**
   - Phạm vi chi phí và kết quả không tương thích / thiếu dữ liệu → **`Chưa đủ dữ liệu`** (khóa đánh giá Đạt/Vượt và khóa đề xuất tối ưu)
   - Khi xác định chính xác nhóm contact thuộc tài khoản đã đồng bộ, vẫn có thể tính KPI cho phạm vi đó nhưng bắt buộc ghi rõ **`Phạm vi tài khoản đã xác minh (không phải toàn nền tảng)`**.
4. **Quyết định 4 — Tạm ẩn nút `EN` (ĐÃ CHỐT):** Ưu tiên 100% tiếng Việt hoàn chỉnh cho nội bộ EDURA; tạm ẩn nút `EN` bán phần và giữ lại kiến trúc localization (`lib/i18n/`) để bổ sung tiếng Anh sau này.

---

## 5. Gate B — Isolated Interactive Preview (`V9-02`) Implementation Summary

- **Isolated Route (zero production routes modified):** `/dashboard/marcom/v9-preview`
  - Server component: `apps/adport/apps/cloud/app/dashboard/marcom/v9-preview/page.tsx` (reads real sanitized vault health from `listAllStoredMcpConnections`, `getGoogleSheetsConfigSummary`, `getAiHubSummary`, plus read-only Data Engine `/health` reachability — zero secrets, zero PII).
  - Client modules: `apps/adport/apps/cloud/components/v9-preview/{v9-preview.css,v9-preview-types.ts,v9-group-picker.tsx,v9-cohort-panel.tsx,v9-reports-views.tsx,v9-ops-views.tsx,v9-preview-app.tsx}`.
- **Connected Journeys Implemented & Tested (`apps/adport/apps/cloud/test/v9-preview.test.tsx` — 7/7 PASS):**
  - Canonical 6-area Vietnamese shell (zero standalone Cohort sidebar item; custom date inputs hidden until `Tùy chọn ngày`; `← Quay lại` history stack restoring exact prior context).
  - `J01` Overview → 1-click drill from TikTok high-priority issue into pre-filtered Marketing + Meta `1/6` coverage warning linking to Data & Connections + collapsible protected 4 final Ads blocks.
  - `J02` Marketing table-first + unified `Phân nhóm theo` popover (primary + reorderable `+ Tách thêm tầng`, closes on outside click & `Escape`) + inline `SelectionActionBar` (no blocking modal) + inline `Chi tiết Tracking & Ads` defaulting to Tracking grain with explicit child-Ad grain disclosure.
  - `J03` & `J04` Sale workflow (`Contact từ Marketing` vs `Toàn bộ contact Sale`, zero Ad spend column) + shared embedded `Chuyển đổi theo thời gian` (`D1–D30`, `Paid-any` vs `L8`, explicit `Chưa đủ tuổi` state) inside BOTH Marketing & Sale retaining active filters.
  - `J05` Revenue 2 independent axes (`Ngày thanh toán` vs `Ngày tạo C3` × `Tất cả / Đã gán Ads xác thực / Chưa liên kết / Mơ hồ`, balanced `Δ = 0 đ`).
  - `J06` Ads Manager hierarchy + Creatives comparison + Single-Entity Detail with return link.
  - `J07` Optimization 4-stage decision worklist with automatic entity-bound read-only action preview (`V7-07` read-only gate) — **zero manual Entity ID input**.
  - `J08` Saved Report Library restoring exact filters/grouping/time basis inside host workspace — **zero competing second Explorer**.
  - `J09` Unified 100% Vietnamese `Dữ liệu & Kết nối` (displaying real sanitized vault health) & `Cài đặt` + contextual `MarCom AI Agent (Ctrl+K)` + honest Offline Empty mode toggle.
- **Verification Evidence:**
  - `npx.cmd tsc --noEmit --incremental false`: **0 errors**
  - `npx.cmd vitest run` (7 Cloud focused files): **49/49 PASS**
  - `pytest tests/`: **84/84 PASS**
  - `npm.cmd run build` (`apps/adport/apps/cloud`): **PASS** (includes `/dashboard/marcom/v9-preview`)
- **Gate Status:** `V9-01` (`REVIEW`) + `V9-02` (`REVIEW`) complete; **`V9-03..V9-08` strictly paused pending explicit Owner Gate B design approval**.
