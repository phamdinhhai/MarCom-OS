# Resume checkpoint — update each session

## Checkpoint 2026-12-17 · UI-2026-12-17 · REVIEW

- Tổng quan có hai danh sách Ads theo KPI và biểu đồ tròn. Giao diện và báo cáo dùng nhãn Khác, C1 theo quảng cáo và ROAS thực thu theo từng Ads. URL Báo cáo của tôi chuyển về Hiệu quả Marketing.
- Python 96/96, Vitest tập trung 33/33, typecheck, Next build và Chromium với API kiểm thử đều qua.
- Tiếp theo đối chiếu kết quả trên phiên có xác thực và nghiệm thu theo [ADR-0019](../adr/0019-dashboard-ads-priority-c1-and-pie-charts.md).

## Checkpoint 2026-12-17 · V10.0 Gate C Production & Native UI Standardization Deployed (`a6a4b19`)

- Đã đưa V10.0 lên sản xuất tại `https://marcom.losa247.vn/dashboard/marcom/optimization` và chuẩn hóa 100% theo `UnifiedFilterBar`, bảng `BusinessTable` 2 tầng 29 cột chuẩn `BC MKT TT` (mặc định `Mã quảng cáo` để fill đầy đủ chỉ số + cột `Tối ưu` ghim phải), bỏ nhãn `Chỉ phân tích (Read-only)` ở header và bỏ 17 icon thừa lệch style.
- Kiểm thử: Python **36/36 PASS**, Cloud Vitest V10 **37/37 PASS**, `tsc --noEmit` **0 lỗi**, VPS build **PASS**, `marcom-engine` & `marcom-cloud` `active` (`LOCAL_CLOUD_HTTP=200`).
- Việc tiếp theo: Chờ Owner kiểm tra trực tiếp `https://marcom.losa247.vn/dashboard/marcom/optimization` để xác nhận nghiệm thu UAT Gate C (`V10-08`) và quyết định có mở thử nghiệm ghi có kiểm soát trên 1 mục tiêu Meta hay giữ `read_only`.

## Checkpoint 2026-12-17 · MarCom OS V10.0 Track C & Isolated Gate B Preview Deployed (`1b99713`)

- **Đã hoàn tất & đẩy lên VPS (`123.31.39.227` · `https://marcom.losa247.vn`):**
  - Track A: [V10-0-audit-and-capability-matrix.md](../evidence/V10-0-audit-and-capability-matrix.md) (Meta `ads_management: granted` trên System User token `v27.0`, ABO VND; TikTok MCP chỉ đọc, `40105` trên `v1.3`).
  - Track C: `v10-action-executor.ts` + `/api/marcom/v10/actions` (`7/7` Vitest PASS), `v7_workspace_engine.py` multi-level diagnosis + post-action `D1/D3/D7/D14/D30` (`29/29` Python PASS), `v6-ai-agent.ts` + `global-copilot.tsx` strict JSON / bounded payloads / prompt-injection filter / grounded `StructuredAiResponse` + 25-Q EDURA gold suite (`29/29` Vitest PASS), `tsc --noEmit` **0 lỗi**.
  - Track B: Bản xem trước cô lập Gate B tại `https://marcom.losa247.vn/dashboard/marcom/v10-preview` (`marcom-engine` & `marcom-cloud` `active`, RAM trống `2.93 GB`, `mode: read_only`, không thay đổi `/dashboard/marcom/optimization`).
  - Lưu ý vận hành VPS 4 GB RAM: luôn dừng tạm `marcom-cloud` + `marcom-engine` (với `trap` tự khởi động lại) + `RAYON_NUM_THREADS=1 NODE_OPTIONS="--max-old-space-size=1280"` khi chạy `next build` để tránh swap thrashing HDD (rút từ 35+ phút xuống `2.1m` compile + `71s` tsc).
- **Việc tiếp theo:** Chờ Owner bấm **Allow** trên Chrome remote debugging để hoàn tất chụp ảnh 3 viewport (`1440×900`, `1280×800`, `768×1024`) + duyệt **Gate B** ([V10-0-gate-b-review-package.md](../evidence/V10-0-gate-b-review-package.md)) trước khi chạy Gate C.

## Checkpoint 2026-12-15 · VPS Development Baseline Operational (`123.31.39.227` · `https://marcom.losa247.vn`)

- Đã thiết lập đầy đủ môi trường phát triển chính trên VPS `123.31.39.227` (`ubuntu-2vcpu-4gb-1-0ui6p`):
  - Mã nguồn `/srv/marcom` (nhánh `main`, thuộc `marcomdev:marcomdev`), toolchain (`Node v22.24.0`, `pnpm 11.8.0`, `Python 3.14.4` `.venv`, `Docker 29.1.3`, `psql 18.7`, `Caddy 2.6.2`).
  - CSDL + Auth (`supabase_db_adport` 44/44 migrations + `supabase_auth_adport` GoTrue `v2.170.0`), Data Engine (`marcom-engine.service` `127.0.0.1:4173`), Cloud Portal (`marcom-cloud.service` `127.0.0.1:3110`), HTTPS Caddy (`https://marcom.losa247.vn`), bộ script `/srv/marcom/ops/vps-{start,stop,status,update,rollback}.sh`.
  - Claude Code native `2.1.347` dưới `marcomdev`, `CLAUDE.md` đầy đủ ngữ cảnh dự án và phiên `tmux` bền vững `marcom`.
- **Kiểm thử VPS:** `pytest tests/` **87/87 PASS**, `tsc` **0 lỗi**, Vitest (`--maxWorkers=1`) **40/40 PASS**, `next build` **63/63 PASS**, HTTPS Chrome E2E (`https://marcom.losa247.vn/login` → `/dashboard/marcom` → `/dashboard/marcom/reports/marketing`) **0 lỗi**. RAM còn trống `2.7 GiB`, Disk còn trống `27 GB`.
- **Việc Owner cần làm trên VPS:** Chạy `ssh marcom-new-dev` → `tmux attach -t marcom` → `claude login` để xác thực Anthropic OAuth cho Claude Code trên VPS.

## Checkpoint 2026-12-15 · V9.0 Live UAT Refinement (`V9-08` REVIEW — Unified Marketing + Ads Tables & Excel `BC MKT TT` Parity)

- Đã khởi động lại đầy đủ Docker (`supabase_*_adport` + `marcom-engine-db` volume `marcom-engine-pgdata`) và runtime sản phẩm tại `http://localhost:3110` + `http://127.0.0.1:4173/healthz`, đồng thời xử lý trọn bộ phản hồi UAT trực tiếp của Owner:
  - **Gộp 4 bảng Quảng cáo (`Tài khoản · Chiến dịch · Nhóm quảng cáo · Quảng cáo`, mặc định `Quảng cáo`) vào thẳng `Hiệu quả Marketing`**; bỏ cụm nút chuyển chế độ xem thời gian, cả hai bảng luôn hiển thị mặc định **`Song song hai chiều`** (`29` cột chuẩn `BC MKT TT`) đồng bộ 100%; bỏ mục `Quản lý quảng cáo` tách rời khỏi sidebar (`nav.tsx`), giữ route `/dashboard/marcom/explorer` tương thích ngược.
  - **Đủ 100% cột chuẩn Excel `BC MKT TT`** (`29` cột `Song song hai chiều`: `Chi phí`, `C1`, `Giá C1 (CPM)`, `C2`, `Giá C2`, `C2B`, `Giá C2B`, `C3`, `C3/ngày`, `Giá C3`, cụm `Ngày tạo C3` và cụm `Ngày đạt Level`), chuẩn hóa tên Ads ưu tiên mã tracking chuẩn trên 1 dòng không cắt/không xuống dòng, mở khóa 52 map `verified` cấp Chiến dịch (`v81_performance.py`) mà không nhân bản xuống Ad con.
  - **Sửa lỗi mất tiêu đề 2 tầng khi tùy chỉnh cột** trong `Cột hiển thị`; tinh gọn đầu bảng `Hiệu suất Quảng cáo` 1 hàng cân đối (bỏ nhãn số `552` ở đầu bảng), thêm chọn `Số dòng` cố định `{5, 15, 25, 50, 100}` (mặc định `25`).
- **Kiểm thử:** `pytest tests/` **87/87 PASS**, `tsc` **0 lỗi**, Cloud Vitest **48/48 PASS**, `next build` **63/63 PASS**, Chrome live verification tại `:3110` **0 lỗi console/page/5xx**.
- **Cổng tiếp theo:** Chủ sở hữu kiểm tra trực tiếp trên `http://localhost:3110/dashboard/marcom/reports/marketing` và xác nhận chốt `V9-08` (giữ `V7-07` chỉ đọc mặc định).

## Checkpoint 2026-12-14 · V9.0 Gate C Production Rollout (`V9-03..V9-07` REVIEW · Gate B `V9-02` PASS)

- Đã triển khai trọn bộ **Gate C (`V9-03..V9-07`)** lên các trang sản xuất sau khi Owner phê duyệt Gate B & chốt 4 quyết định chính sách + giữ định dạng bảng 2 tầng kiểu Excel cho `Song song hai chiều`:
  - **Shell & Dữ liệu (`V9-07`):** Sidebar 6 khu vực (`nav.tsx`), tạm ẩn nút `EN` giữ `lib/i18n/` (`global-copilot.tsx`), tích hợp kết nối Meta/TikTok & ma trận tài khoản 100% tiếng Việt theo đúng `tenant.organizationId` ngay trong `/dashboard/marcom/sources`.
  - **Tổng quan (`V9-03`):** Bổ sung dải `Ưu tiên xử lý hôm nay` + thu gọn 4 khối Ads bảo lưu theo bộ lọc hiện tại (`overview-client.tsx`).
  - **Marketing, Sale, Cohort, Doanh thu & Báo cáo lưu (`V9-03`, `V9-04`):** Marketing mặc định `Ngày tạo C3`, giữ nguyên bảng 2 tầng kiểu Excel khi chọn `Song song hai chiều`; nhúng `Chuyển đổi theo thời gian (D1–D30)` vào cả Marketing & Sale; Doanh thu 2 trục độc lập (`business-workspace.tsx`); `/dashboard/marcom/reports/saved` chuyển sang Thư viện Báo cáo lưu khôi phục đúng không gian gốc (`saved-library-client.tsx`).
  - **Trung tâm tối ưu (`V9-05`):** Gỡ bỏ ô nhập tay `Entity ID`, thay bằng bộ chọn thực thể tự động gắn từ `decisionQueue` (`optimization-client.tsx`), giữ chế độ chỉ đọc `V7-07`.
- **Kiểm thử:** `tsc` 0 lỗi, Cloud Vitest **55/55 PASS** (8 files gồm `v9-gate-c-production.test.tsx`), Python **85/85 PASS**, `next build` PASS (`63/63` routes). Docker Desktop vẫn giữ tắt theo yêu cầu tiết kiệm ổ C.
- **Cổng cuối (`V9-08`):** Chờ Owner bật lại Docker khi thuận tiện (`python scripts/start_product.py`) để chạy nghiệm thu UAT live tại `http://localhost:3110/dashboard/marcom`.

## Checkpoint 2026-12-14 · V9.0 Gate B Review Package & P0 Coverage Guards · REVIEW (Chờ Owner duyệt trước Gate C)

- Hoàn tất chỉ dẫn **Gate B Review & Pre-Rollout Correction Directive** (nền `9c89b25`), giữ nguyên V8.4 sản xuất và giữ Docker Desktop dừng để bảo toàn ổ C:
  - **P0 Kiểm toán 16 tài khoản Ads (Meta 8 + TikTok 8):** Chứng minh thực tế từ vault — Meta có `6/8` TK `mcpEnabled=true` đã truy vấn (`EDA90` = `1,46 tr đ`, 5 TK `0 đ`) và **`2` TK bị chặn rollout Meta Ads MCP (`EDA92` `1606503820588574`, `665348390801537`)**; TikTok đã truy vấn đủ **`7/7` TK `STATUS_ENABLE`** (`5` TK có chi tiêu `229,47 tr đ`, `2` TK `0 đ`; `1` TK `STATUS_CONTRACT_PENDING`).
  - **P0 Khóa đánh giá KPI & Rule Engine đối xứng Meta/TikTok:** Cập nhật `mcp-live-runner.ts`, `v81_performance.py`, `v6_bi_engine.py`, `kpi-coverage-guard.ts` — ép `INSUFFICIENT_DATA` và khóa đề xuất tối ưu khi thiếu độ phủ nguồn (trừ khi đã lọc xuống đúng 1 thực thể đã xác thực).
  - **Tenant-safe & Chạy nhẹ không Docker:** Chuyển `/dashboard/marcom/v9-preview/page.tsx` về `listStoredMcpConnections(tenant.organizationId)`; bổ sung `scripts/start_v9_preview.py` mở `http://127.0.0.1:3115/v9-preview` (`MARCOM_V9_PREVIEW_STANDALONE=1`, trả `404` trong sản xuất); mặc định Marketing = **`Ngày tạo C3`**.
  - **Bằng chứng trình duyệt & Kiểm thử:** `tsc` 0 lỗi, Cloud Vitest **50/50**, Python **85/85**, `next build` PASS, Playwright Chrome thật trên `1440×900` / `1280×800` / `768×1024`: **22 ảnh chụp** (`0px` overflow, `0` console/page errors, `above_fold=true` 100%) + **9 video `.mp4` (`J01–J09` 9/9 PASS)** tại `docs/evidence/V9-0-review/` và báo cáo tổng hợp [V9-0-gate-b-review-package.md](../evidence/V9-0-gate-b-review-package.md).
- **Chặn cổng Gate C:** 4 quyết định chính sách (4 khối Tổng quan thu gọn theo bộ lọc, `Ngày tạo C3` / `Ngày đạt Level` / `Song song hai chiều` / `Ngày thanh toán`, 4 nhãn KPI chuẩn toàn hệ thống, tạm ẩn `EN` giữ `lib/i18n/`) **ĐÃ CHỐT**. Đang dừng đúng cổng chờ Chủ sở hữu phê duyệt chính thức **Gate B (`V9-02`)** trước khi triển khai `V9-03..V9-08`.

## Checkpoint 2026-12-14 · V9.0 Gate A (`V9-01`) & Gate B Preview (`V9-02`) · REVIEW (Chờ Owner duyệt trước Gate C)

- Phiên 14/12 (Master Instruction V9.0 — Product Design Rebaseline & Workflow-First SaaS Experience, [ADR-0018](../adr/0018-v90-product-design-rebaseline-and-workflow-contract.md), [Audit & Contract](../evidence/V9-0-audit-and-contract.md)):
  - **Gate A (`V9-01` / `V90-01`):** Đối chiếu đầy đủ 11 lỗi UX mục 3.1 và sai lệch dữ liệu mục 16.1 từ bộ 68 ảnh chụp V8.4 + kiểm tra kho kết nối thật (xác nhận Meta MCP mới bật `1/6` tài khoản hoạt động, `/connections` còn UI tiếng Anh cũ + lọc sai org-ID trên phiên dev, và Google Sheets chỉ map tới cấp Tracking/Chiến dịch). Mở lại `V83-02..07` và bổ sung `V9-01..V9-08`.
  - **Gate B (`V9-02` / `V90-02`):** Xây dựng bản xem trước tương tác độ trung thực cao cô lập hoàn toàn tại `/dashboard/marcom/v9-preview` (`apps/adport/apps/cloud/app/dashboard/marcom/v9-preview/page.tsx`, `components/v9-preview/*`, `test/v9-preview.test.tsx`). Không thay đổi bất kỳ route sản xuất V8.4 nào. Minh họa đủ 6 khu vực điều hướng chuẩn (không có mục Cohort rời ở sidebar), trọn bộ 9 hành trình `J01–J09`, nút `← Quay lại` khôi phục ngữ cảnh, trạng thái trống trung thực khi Data Engine tắt + chế độ bản chụp đối chiếu 14/12 đã ẩn danh để bấm thử khi Docker đang dừng.
- **Kiểm thử:** `tsc --noEmit` `0` lỗi; Cloud Vitest `7` files **49/49 PASS** (gồm `v9-preview.test.tsx` 7/7); Python `84/84` PASS; `npm.cmd run build` PASS.
- **Chặn cổng trước Gate C:** Chờ Chủ sở hữu xem xét & phê duyệt Gate B (`/dashboard/marcom/v9-preview`) + 4 quyết định nghiệp vụ trong [V9-0-audit-and-contract.md](../evidence/V9-0-audit-and-contract.md). Giữ nguyên Docker dừng (bảo toàn ổ C) và `V7-07` chỉ đọc mặc định.

## Checkpoint 2026-12-14 · V84-UX-POLISH & AI-AGENT-UPGRADE · REVIEW

- Phiên 14/12 (Audit & Tối ưu toàn diện 11 màn hình + Single-Layer Surface System + Responsive 4 kích thước + Từ điển chỉ số EDURA + Nâng cấp MarCom AI Agent):
  - **Giao diện & Bề mặt (`globals.css`, `shell.tsx`, 8 màn hình MarCom):** Sửa `+ Tách thêm tầng`, áp dụng bộ chọn ngày theo Preset duy nhất trên mọi trang (chỉ mở `ViDateInput` khi chọn `Tùy chọn ngày`), hợp nhất Ads Explorer về 1 thanh lọc + dải KPI gọn, Việt hóa 100% & thu gọn JSON trên `/sources`, sửa toàn bộ nút `.btn` trên `/settings`, tinh gọn `/creatives`, `/reports/saved`, `/optimization`; chuyển sang hệ bề mặt 1 tầng sạch (canvas `#f4f5f7`, viền `#d6dbe3`, không hộp lồng hộp); đạt **`0px` tràn ngang** trên cả 4 viewport (`1440px`, `1280px`, `768px`, `390px`).
  - **Hiệu quả Marketing 2 chiều & Gộp Cohort (`v81_performance.py`, `business-workspace.tsx`, `business-report-controls.tsx`, `nav.tsx`):** Bổ sung đầy đủ chỉ số `Ngày lên level` (`l4_event=284`, `l6_event=null` trung thực, `l8_event=107`, `l4_event_per_c3`, `l8_event_per_c3`) và `cohort_pl_pct`; mặc định mở `Song song 2 chiều` (`Theo ngày SX C3` | `Theo ngày lên level`) ngay trong `Hiệu quả Marketing`; gộp `Độ chín Cohort (D1–D30)` làm tab phụ thứ 2 bên trong `Hiệu quả Marketing` và rút gọn menu trái.
  - **Nhân sự mới & MarCom AI Agent (`global-copilot.tsx`, `v6-ai-agent.ts`):** Bổ sung popover **Từ điển chỉ số EDURA (C1–L8)** ngay trên thanh đầu trang; nâng cấp AI Agent với công cụ `diagnose_kpi_anomaly` so sánh kỳ trước 1 chạm, điều hướng chuẩn V8.3, `followUpPrompts`, phím tắt `Ctrl+K`, 6 Playbooks, chế độ `Nhanh / Chuyên sâu`, lưu lịch sử phiên (`+ Phiên mới`), sao chép và chip công cụ tiếng Việt.
- Kiểm thử: Python `84/84` PASS, `tsc` `0` lỗi, Cloud Vitest `46/46` PASS, `next build` PASS (`63/63`), Playwright 4-viewport audit `0` lỗi (`overflow_px=0` trên 11/11 màn hình Desktop + Laptop/Tablet/Mobile), ảnh kiểm chứng tại `docs/evidence/V8-3/v84-*.png`. Runtime thật đang chạy tại `http://localhost:3110` và `http://127.0.0.1:4173/healthz`.
- Việc chờ Owner: Nghiệm thu UAT chính thức (`V83-07`), kích hoạt AI Provider Key trong `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` vẫn giữ Read-Only).

## Checkpoint 2026-12-14 · V83-01..07 · REVIEW

- Phiên 14/12 (Master Instruction V8.3 — Product IA, Business Workflows & SaaS Experience, [ADR-0017](../adr/0017-v83-information-architecture-workflows-and-filter-semantics.md)):
  - **Backend (`v81_performance.py`, `v6_bi_engine.py`):** Hỗ trợ lọc đa giá trị end-to-end cho Cohort & Doanh thu kèm `unsupportedFilters`; tách cấp nền tảng (`platform→account→campaign→adset→ad`) khỏi Facets nghiệp vụ quan hệ (giữ nguyên điều kiện giao rỗng + `conflictHints`, không tự xóa); ngữ nghĩa `kpiFilter` (`any_bad`/`warning_only`/`all_good`/`insufficient`) kết hợp độc lập với `metricConditions`; công bố tường minh `attributed_revenue` và `metricMeta` (`PL 27,48%` trên `822,8M đ` gán Ads vs `1,154B đ` tổng; `L8∩L6 = 6/287`).
  - **Frontend & Sitemap:** Chuẩn hóa 4 nhóm / 6 đích đến với 5 trang báo cáo chuyên biệt `/reports/{marketing,sale,cohort,revenue,saved}` + tương thích ngược `/bi?tab=...`; ngày Việt Nam tường minh `DD/MM/YYYY` (`ViDateInput`); thay tự mở modal khi tích checkbox bằng `SelectionActionBar` + Ads nội tuyến có thu gọn + `AdQuickPreview` gọn nhẹ; Cohort Heatmap tách `Đã trả tiền` vs `Đóng đủ (L8)` + kẹp ngày; Doanh thu 3 góc nhìn đối soát cân bằng (`Δ = 0 đ`); Trung tâm tối ưu 4 phân mục chuẩn; đồng bộ `activeReport` thực tế vào `MarCom AI Agent`.
- Kiểm thử: Python `84/84` PASS (`6.63s`), `tsc` `0` lỗi, Vitest `46/46` PASS, `next build` PASS (`63/63`), Benchmark `perf` lạnh `3.237,9ms` / ấm `206,0ms`, `facets` `53,4ms`, Playwright Chromium E2E `J01–J07` `0` lỗi với 8 ảnh kiểm chứng trực quan tại `docs/evidence/V8-3/v83-01..08-*.png`.
- Việc chờ Owner: Nghiệm thu UAT chính thức (`V83-07`) tại `http://localhost:3110/dashboard/marcom`, kích hoạt AI Provider Key trong `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` vẫn giữ Read-Only).

## Checkpoint 2026-12-14 · V82-01 · REVIEW

- Phiên 14/12 (V8.2 UX & Performance Redesign theo 4 quyết định Owner, [ADR-0016](../adr/0016-v82-unified-ux-recharts-and-snapshot-cache.md)):
  - **Backend (`v81_performance.py`, `v6_bi_engine.py`):** Bổ sung Snapshot Cache 120s (single-flight + tự động invalidate khi đồng bộ/cập nhật) và endpoint Cascading Facets (`view="facets"`) kèm Conflict Auto-Guard theo cây phân cấp 11 tầng. Benchmark thực tế: `performance` ấm **`225,3 ms`** (~25–30× nhanh hơn lạnh `5,78 s`), `facets` **`38,7 ms`**.
  - **Frontend (`business-trend.tsx`, `unified-filter-bar.tsx`, `ads-detail-drawer.tsx`, `business-workspace.tsx`, `overview-client.tsx`, `ads-explorer-client.tsx`):** Cài `recharts`, xây lại Biểu đồ xu hướng Dual-Axis Combo + vùng ngưỡng KPI + Tooltip màu KPI + thanh zoom `Brush` + Small Multiples (`syncId`) + Chuẩn hóa %; dựng 1 thanh `UnifiedFilterBar` dính dùng chung toàn sản phẩm (lọc nhanh màu KPI 1 chạm + Pill đa chọn có `count` + Ngăn trượt phải `Bộ lọc nâng cao` portaled `z-index: 120`); chuyển `Chi tiết quảng cáo` sang Ngăn trượt phải (`min(1080px, 92vw)`, `Esc` đóng); hợp nhất 2 tab `Cohort D1–D30` và `Doanh thu 3 góc nhìn` ngay trong `/dashboard/marcom/bi`; giữ nguyên 5 khối kinh doanh + 4 khối Ads cuối trên Tổng quan và gom gọn toàn bộ điều khiển vào 1 nút `⚙ Tùy chỉnh` mỗi khối.
- Kiểm thử: Python `81/81` PASS (`6.79s`), `tsc` `0` lỗi, Vitest `46/46` PASS, `next build` PASS (`63/63`), Playwright Chromium Desktop & Tablet `0` console/page/5xx errors với 8 ảnh chụp đã kiểm tra trực quan tại `docs/evidence/V8-2/v82-01..08-*.png`. Runtime thật đang chạy tại `http://localhost:3110` và `http://127.0.0.1:4173/healthz`.
- Việc chờ Owner: Nghiệm thu UAT chính thức (`V82-01`/`V81-01`/`V8-07`), cấu hình AI Provider Key trong `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` vẫn giữ Read-Only).

## Checkpoint 2026-12-14 · V81-01 · REVIEW

- Phiên 14/12 (hoàn thiện V8.1 & UI/UX polish): sao lưu DB (`76,06 MB`), áp migration `20261212000100`, sửa `classify_ad_hierarchy` (519/519 Ads live + dọn 362 `mess` trong `ad_tracking_map` về `0` lỗi), đọc `v_live_sync_ledger` cho độ phủ chi tiêu (`224.907.562 ₫` Chi tiêu, `1.129.152.036 ₫` Thực thu, `PL 27,58%` xanh, `Giá C2B 76.162 ₫` vàng, `Giá C3 197.982 ₫` vàng trên cửa sổ live `15/11–14/12`), bổ sung biểu đồ chuẩn hóa `% mốc đầu kỳ` + legend bấm bật/tắt, 9 Preset 1 chạm và nâng cấp toàn diện styling/popover/drill-down nội tuyến.
- Kiểm thử: Python `80/80` PASS, `tsc` `0` lỗi, Vitest `46/46` PASS, `next build` PASS, live XLSX export đủ 3 màu KPI, Playwright Chromium Desktop & Tablet (`console_errors=0, page_errors=0, http_5xx=0`, ảnh `docs/evidence/V8-1/v81-01..05-*.png`).
- Việc chờ Owner: nghiệm thu UAT chính thức tại `http://localhost:3110/dashboard/marcom` (`V81-01`/`V8-07`), xác nhận danh mục tên Page / ARPU nếu cần đổi, cấu hình AI key trong `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` giữ Read-Only mặc định).

## Checkpoint 2026-12-12 · V81-01 · IN_PROGRESS (lịch sử)

- Working tree V8.1 tiếp nối phiên Codex `Inspect MarCom OS workspace`; [evidence](../evidence/V8-1-review.md). Không dùng evidence V8.0 bên dưới để xác nhận runtime V8.1.
- Đã kiểm tra payment/spend, SQL KPI trên PostgreSQL cô lập (rollback verified), Python 63/63, Cloud typecheck và 28 test tập trung. Xem evidence để phân biệt fixture và các cổng chưa đạt.
- Full Cloud với URL fixture và DB tests tắt: **1114 pass / 187 skip / 0 fail** sau khi sửa đường dẫn PDF.js trên Windows và tái tạo bundle. Launcher `python -B scripts/local_dashboard.py --test --browser --port 4174` không có output và đã dừng; chưa đạt browser/DB integration.
- Remote staging đã dựng tại `/srv/marcom-os` trên VPS project02 bằng source snapshot đã lọc; build/typecheck pass, focused Cloud 24/24, Python 48 passed + 2 subtests, `/login` 200 và protected MarCom routes 307 trên loopback `3301`. Supabase REST read-only trả 401 với publishable key; chưa có authenticated session nên chưa chạy browser UAT/DB-RLS. Full remote suite có 17 OAuth fixture failures do base URL mismatch, không dùng làm acceptance. Tiếp theo: owner xác nhận publishable key/session, browser có xác thực, đối soát nguồn được ủy quyền và DB integration cô lập. Không apply lên DB thật hoặc dùng workbook/PII làm fixture.

### Checkpoint V8.0 (lịch sử)

Checkpoint: 2026-12-09 (**V8.0 — PRODUCTION DATA INTEGRITY, LIVE GOOGLE SHEETS `SERIAL_NUMBER`, OWNER-CONTROLLED AI HUB & VIETNAMESE UX** on `main`, [ADR-0014](../adr/0014-v8-production-real-data-and-owner-ai-hub.md)), running live on `localhost:3110` + `127.0.0.1:4173/healthz` + 60s headless scheduler (`marcom-engine-pgdata`).

- **V8.0 Verified Outcomes (`V8-01..V8-07`):**
  - Created `79.47 MB` recoverable `pg_dump` backup and removed confirmed V6.1 test rules/recs/actions + legacy fixture connections while preserving 100% of live Meta/TikTok & EDURA data.
  - Switched live Google Sheets sync (`google-sheets-vault.ts`) to `SERIAL_NUMBER`, added canonical Sale (`36`) & Marketer (`13`) dictionaries (`bad=[]`), verified exact `0 VND` reconciliation (`56,705,500 VND` xuandt Kaiwa `L8new`, `107,777,210 VND` `L8_JLPT`), `future_pay=0`, and live `C2B` (`2,592` buckets / `8,673` msgs).
  - Added partial prior-period comparison guard (`v5_reporting.py`), unexecuted-action D1/D3/D7 guard (`v7_workspace_engine.py`), and `C1 (Reach)` (`reach` / `reach_daily_sum`) across Overview, Ads Explorer, presets & exports ([ADR-0013](../adr/0013-reach-daily-sum.md)).
  - Built Owner-controlled Multi-Provider AI Hub (`ai-provider-hub.ts`, zero auto-activated env keys, 3-step `Auth+Completion+ToolCalling` verify), 8-item Vietnamese nav (`Chủ sở hữu nội bộ`), `<MarkdownView />`, compact BI filters, and Split/Expanded `MarCom Copilot`.
  - **Verification:** Python `13/13` PASS, `tsc --noEmit` `0` errors, Vitest `27/27` PASS, `next build` clean, `verify_v80_uat.py` Playwright Desktop & Tablet E2E (`console_errors=0, page_errors=0, http_5xx=0`, `docs/evidence/V8-001/v8-01..07-*.png`).
- **Remaining Owner Gates:** Formal Owner UAT sign-off (`V8-07`), Owner AI provider activation in `/dashboard/marcom/settings`, and explicit Meta/TikTok ad write authorization (`V7-07` remains `BLOCKED_EXTERNAL` / read-only default).

### Prior checkpoints (preserved)
2026-12-09 · MARCOM-UX-UAT-02. Chi tiêu, C1 và C2 hiện cố định trong bảng hiệu suất. Portal/Data Engine 3110/4173 đang chạy build `EJwyme-0WNtszgQ3-2k3W`. Chờ browser UAT có đăng nhập. [Bằng chứng kiểm thử](../evidence/MARCOM-UX-UAT-02.md)

2026-12-09 · Build `N7DxLTsgWzKMwAYtIRpQ9` đã chạy trên portal 3110 và Data Engine 4173. Kiểm thử tiếp với phiên UAT đã đăng nhập. [Bằng chứng kiểm tra](../evidence/MARCOM-UX-UAT-01.md)

2026-12-09 · MARCOM-UX-UAT-01 · REVIEW. Đã kiểm tra dữ liệu live cục bộ, sửa Reach cộng theo ngày và lỗi điều hướng/xem trước tại Trung tâm tối ưu. Phiên tiếp theo kiểm thử browser với xác thực, xác minh quyền đọc media, đối soát Hook và hoàn thiện luồng VI/responsive. [Bằng chứng kiểm tra](../evidence/MARCOM-UX-UAT-01.md)

Checkpoint: 2026-12-09 (**V7.0 — AI-NATIVE MARKETING WORKSPACE · VIETNAMESE-FIRST · EMBEDDED COPILOT · SUB-SECOND SQL PERF** on `main`), verified live on persistent `marcom-engine-pgdata` (`Data Engine` `127.0.0.1:4173` + `Cloud Portal` `localhost:3110` + headless 60s background scheduler).

- **Verified Live V7.0 Migration, Data Preservation & Sub-Second SQL Benchmarks:**
  - Migration `20261209000200_v7_ai_workspace_and_perf.sql` verified applied (`10` V7 composite indexes, `ai_briefings` & `budget_plans`, `v7_query_attribution_coverage` & `v7_query_bi_summary` RPCs); preserved `38,265` contacts, `13,038` payments, and all V5 live Meta/TikTok rows intact.
  - **Cold vs Warm Benchmarks (vs `13.07s` V6.1 cold baseline):** Attribution Coverage `0.187s` cold / `0.166s` warm (70x faster), BI Executive Overview `0.174s` cold / `0.163s` warm (`postgres_rpc_v7`, 75x faster), Multi-Layer Diagnosis `0.56s` cold (30x faster), Budget Plan `0.47s`, Daily Briefing `0.27s`, Post-Action Eval D1/D3/D7 `0.43s`.
- **Verified Vietnamese-First UX, Global Context, Context-Aware Copilot & 7-Screenshot Playwright E2E:**
  - Full Vietnamese-first workspace (`lib/i18n/vi.ts`, `VI/EN` toggle), 3-group sidebar, persistent right-side **MarCom Copilot (`Ctrl+K`)** + inline `<AskAiButton>` across screens, 18 validated tools, fast/reasoning model settings (`/dashboard/marcom/settings`), and 8-step Optimization Decision Workspace.
  - **Live OpenAI `gpt-4o-mini` Copilot:** HTTP 200, `8,965` tokens (`\$0.001599`), `3` tool calls, emitted `2` validated reversible UI actions (`ui_set_filters` + `ui_set_columns`) + grounded Vietnamese Kaiwa revenue analysis with zero customer PII.
  - **Tests & E2E:** Python `11/11` PASS, Cloud Vitest `9/9` PASS, `tsc --noEmit` 0 errors, `next build` `63/63` routes, Playwright Chromium E2E across Desktop (`1440x900`) & Tablet (`768x900`) with **0 console / 0 page / 0 HTTP 5xx errors** and `7` visually inspected screenshots in `docs/evidence/V7-001/`.
- **Immediate Next Owner Actions:**
  1. Open `http://localhost:3110/dashboard/marcom` (currently running live) to review the V7.0 Vietnamese AI Workspace and complete Owner UAT (`V7-09`).
  2. Open `http://localhost:3110/dashboard/marcom/sources` to paste **Google Service Account JSON** + live EDURA Google Sheets URLs to enable automatic 1–5 minute live Sheets polling (`V7-03`).
  3. Live Meta/TikTok ad writes (`V7-07`) remain strictly `DISABLED` until explicit Owner write-scope authorization.
- **Protected untracked files (do not stage/delete):** `.turbo/`, `docs/evidence/P0-006/screenshots.zip`, `docs/integrations/adport-marcom-patches/0013-mcp-http-fixture.patch`, `docs/HANDOFF_Marketing_Sale.md`, and the two local reference XLSX workbooks in `docs/` (`Copy of 1. BC MKT TT.xlsx`, `Copy of BÁO CÁO SALE - MKT.xlsx` — contain customer PII, NEVER commit to Git!).

### Prior checkpoints (preserved)
- Checkpoint 2026-12-08 (V6.1 `f29fd26`): Full-history EDURA reconciliation (`38,265` contacts, `13,038` payments, exact `56,705,500 VND` & `107,777,210 VND`, `delta = 0.0 VND`), 2 headless scheduler cycles, OpenAI tool-calling & Semi-Auto guardrails verified live.
- Checkpoint 2026-12-08 (V5.0 `6e0025e`): MARCOM ADS INTELLIGENCE V1 — 7-page Meta & TikTok Ads Intelligence product, 4,746 daily live facts + 127 placement breakdowns verified in PostgreSQL & Chromium E2E.
- Checkpoint 2026-12-07 (V4.2 `d7635ab`): Durable Live PostgreSQL Sync (`marcom-engine-pgdata`), Headless Background Sync Scheduler, Live Meta + TikTok Business + TikTok Social Official MCP.
- Checkpoint 2026-12-07 V4.0 (`bfd4709`): Unified single-user portal, Campaign Explorer, Social Analytics, and Data Engine Bearer bridges verified on fixtures.
- Independent follow-ups: G10 filtered campaign and commerce exports beyond the verified Summary CSV, G04 provider workflow readiness, and browser verification of the native Marketing Audit action. When the first Ads and Sales assets are authorized, run G05/G06 on the existing read adapters.
- External inputs: pilot tenant and allowed assets, scopes, server-side vault references and test window for Meta and Shopee first, then remaining sources. G11 needs authoritative revenue/settlement rules. G12 needs AGPL deployment approval and authorized Lazada and CRM assets. G15 needs separate exact write approvals. G16 needs a private environment and owner UAT.
- P0-007 completed the executable Commerce slice. The existing page now renders provider line-item evidence, orders, returns and products from the RLS-protected reporting views. `docs/OWNER_ACTIONS.md` is the consolidated credential-free owner checklist. Evidence: [P0-007](../evidence/P0-007.md).
- P0-008 completed the local attribution contract slice. Event validation, replay deduplication, exact order-reference allocation and the unattributed bucket pass. G13 still needs an authorized CRM/n8n matched live path. Evidence: [P0-008](../evidence/P0-008.md).
- P0-010 durable attribution event persistence, scoped ingestion and summary reporting passed `& ./scripts/test-db.ps1` with insert `1`, replay `0`, conflict denial and all existing regressions. Next exact action is a mapped browser run across Overview → Commerce → Attribution.
- P0-011 added native Adport Attribution at fork `69c7b74e`, and fork `177ef872` adds standalone Windows sharp asset packaging. Focused bridge tests, typecheck, production build and styled browser verification pass.
- P0-012 completed fixture attribution execution through the existing leased worker. `npm.cmd test` passed 16 tests and `python -u -B scripts/local_dashboard.py --test --browser` passed attribution ingestion, worker execution, balanced persistence and root Chromium regression. P0-015 adds styled authenticated Adport browser evidence. Next exact action is connected-account Reports/provider-error coverage, then owner-authorized live CRM/n8n or Ads/Sales read.
- FORK-06 completed a reproducibility manifest and nine patch files for Adport. No second remote was created. Before publishing the fork, obtain owner authorization and choose private visibility. [Manifest](../integrations/ADPORT_FORK_MANIFEST.md)
- FORK-07 clean reconstruction passed at `D:/AI-for-Enterprise/MarCom-OS-ForkLab/adport-reconstruct-20261205-122058`: all eight original patches, 1,654-file content match, frozen install, 19 dependency builds, typecheck and production build passed. Fork `177ef872` adds the ninth standalone runtime patch and styled browser evidence. Next exact action is connected-account Reports/provider-error coverage.
- Commerce external input: owner-approved VentaSync Community deployment/license decision and an authorized admin password or disposable account, followed by marketplace test credentials. Until then use the already verified Shopee, TikTok Shop and KiotViet adapters.
- Local verification commands: `& ./scripts/test-db.ps1 -VerifyRestore`, `python -B scripts/local_dashboard.py --test --browser`, and the fork run commands in the [runbook](../engineering/RUNBOOK.md).
- Evidence: [P0-006](../evidence/P0-006.md), `docs/evidence/P0-006/screenshots/`. Current internal gate: NO-GO. No live provider action is authorized by this pack alone.

## Update template
Last verified commit / branch / timestamp:
Phase + active goal + task IDs:
What changed / actual runtime state / local URLs (no secret):
Test evidence paths + commands + failures:
Goal state transitions / archive entries:
Blockers (owner input / exact failure / workaround):
Next READY task and 2 alternatives:
Safe resume commands / environment notes:
Release gate and remaining required goals:



## V81-REMOTE-02 — 2026-12-12
- Completed remote staging initialization on project02: filtered source snapshot, Node/pnpm/Python toolchain, Cloud build/typecheck, focused Cloud/Python tests, loopback runtime and empty Supabase schema initialization.
- DB evidence: 14/14 migrations, 31 public tables, 31 RLS tables, 31 policies, KPI rows remain zero; rollback probe passed. No provider writes or PII import.
- Next: authenticated browser UAT with an owner-approved staging user/session, read-only source reconciliation, then Owner review. Keep V81-01 in REVIEW/IN_PROGRESS until those gates are evidenced.

## V81-REMOTE-03 — 2026-12-12
- Configured the staged product runtime with Supabase pooler TLS and restarted Cloud loopback-only at `127.0.0.1:3301`; login/auth redirect smoke checks and runtime secret scan passed.
- Product staging is runnable. Remaining gates are authenticated browser UAT, authorized source reconciliation and Owner approval; no production deployment or provider write.

## V81-PUBLIC-STAGING-04 — 2026-12-12
- Published staging endpoint `https://marcom.os.losa247.vn` via Nginx and Let’s Encrypt. Public HTTP/HTTPS/auth redirect checks pass; renewal dry-run pass.
- Keep public endpoint classified as staging/development. Next gate is authenticated browser UAT and Owner approval; do not perform provider writes or call this production-ready.

## Checkpoint 2026-12-14 · V81-01 · live QA follow-up

- Force scheduler tick confirmed TikTok Business, TikTok Social and both EDURA Sheets sync successfully. Meta MCP remains blocked by upstream `Error POSTing to endpoint: Internal Server Error`; last successful Meta window ends 2026-12-09 and no provider write was attempted.
- Authenticated browser E2E now has `GOOD=9`, `BAD=5`, `UNAVAILABLE=4`, `INSUFFICIENT_DATA=12`, 17 selectable rows, embedded Ads detail and BI summary with zero console/page/5xx errors. Python focused suites 44 passed, focused Cloud Vitest 28 passed, TypeScript passed.
- Continue with Meta MCP recovery, Owner confirmation of ARPU/C2/Page semantics, and formal UAT. Evidence is [V8.1 live QA](../evidence/V8-1-live-qa-20261214.md).
