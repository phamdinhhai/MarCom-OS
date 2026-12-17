# Current state — handoff snapshot

## 2026-12-17 · Owner UI update · REVIEW

- Đã thêm danh sách Ads xấu/Ads tốt trên Tổng quan bằng các bộ lọc KPI `any_bad` và `all_good`, kèm chi phí, C3, Giá C3, Giá C2B, doanh thu thực thu, PL và ROAS.
- Đã thêm biểu đồ tròn tỷ trọng cho biểu đồ phân tích và các bảng kênh, đổi giá trị chưa ánh xạ về `Khác`, gỡ C1 cấp tài khoản khỏi schema hiển thị và công thức.
- Trang Nội dung quảng cáo hiện truy vấn cấp quảng cáo và tính ROAS thực thu = doanh thu gán cho quảng cáo / chi phí cùng quảng cáo. “Báo cáo của tôi” không còn trên điều hướng, URL cũ chuyển về Hiệu quả Marketing.
- Kiểm thử cục bộ: Python `96/96`, Vitest tập trung `33/33`, typecheck và Next build `64/64`. Chromium với dữ liệu kiểm thử xác nhận Tổng quan trên 1.440 và 390 px, hai biểu đồ tròn, liên kết xem Ads, ROAS dạng lưới/bảng và sắp xếp theo ROAS.
- Next action: Owner UAT trên runtime có dữ liệu xác thực, kiểm tra tỷ trọng và các Ads ưu tiên.

## 2026-12-17 · MarCom OS V10.0 Gate C Production Rollout & Native UI Standardization (`a6a4b19`) · REVIEW

- Đã triển khai **Gate C** lên trang sản xuất **`https://marcom.losa247.vn/dashboard/marcom/optimization`** (chuyển `/v10-preview` sang redirect về `/optimization`) và chuẩn hóa 100% giao diện theo hệ thống thiết kế chung của MarCom OS:
  1. **Đồng bộ giao diện & quy tắc Icon (`components/v10/optimization-workspace-v10.tsx`, `components/v5/business-report-controls.tsx`):**
     - Bỏ nhãn kỹ thuật `Chỉ phân tích (Read-only)` khỏi đầu trang (vẫn giữ cơ chế khóa `read_only` mặc định ở backend & trong tab `Lịch sử & kết quả` với nhãn `Đề xuất & Xem trước`).
     - Gỡ toàn bộ 17 `react-icons` trang trí thừa trên tab, bộ lọc và nút bảng để đồng bộ 100% với `Hiệu quả Marketing`, `Hiệu quả Sale` và `Tổng quan`.
     - Dùng chung `UnifiedFilterBar` (`30 ngày qua · Kênh · Nhân sự Marketing · Page · Sản phẩm · + Thêm bộ lọc`) và bảng **`BusinessTable` 2 tầng 29 cột chuẩn `BC MKT TT`** mặc định ở tầng **`Mã quảng cáo` (`tracking`)** để fill đầy đủ C1, C2, C2B, C3, Giá C3, L4, L6, L8, DT, PL, kèm cột **`Tối ưu`** ghim phải (`Chi tiết` + `Xem trước`) và `Cột hiển thị`.
     - Sửa lỗi crash tab `Việc cần xử lý (24)` do lệch tên trường `platform` / `entityRef` / `possibleCauses` từ Data Engine.
  2. **Kiểm thử & Deploy VPS (`a6a4b19`):**
     - Python `pytest` (`test_v10_optimization.py` + `test_v81_performance.py` + `test_v81_kpi.py`): **36/36 PASS**.
     - Cloud Vitest (`v10-action-executor.test.ts` 7/7 + `v10-ai-accuracy-gold.test.ts` 29/29 + `v10-gate-c-production.test.tsx` 1/1): **37/37 PASS**.
     - `tsc --noEmit`: **0 lỗi** · VPS `next build`: **PASS** (`4.6m` compile + `32.2s` tsc) · `marcom-engine` & `marcom-cloud` **`active`** (`LOCAL_CLOUD_HTTP=200`).
- **Trạng thái an toàn:** Chế độ vận hành vẫn là `read_only` (không gửi lệnh ghi trực tiếp lên Meta/TikTok). Chờ Owner kiểm tra trực tiếp trên `https://marcom.losa247.vn/dashboard/marcom/optimization` để nghiệm thu UAT Gate C (`V10-08`).

## 2026-12-17 · MarCom OS V10.0 Track C (Execution Boundary, AI Accuracy, Post-Action Eval) & Isolated Gate B Preview (`1b99713`) · REVIEW

- Đã hoàn tất **Track A (Audit + Live Capability Matrix)**, **Track C (Backend Execution Boundary, AI Accuracy & Post-Action Evaluation)** và triển khai bản xem trước cô lập **Gate B** tại **`https://marcom.losa247.vn/dashboard/marcom/v10-preview`** (giữ nguyên 100% trang sản xuất `/dashboard/marcom/optimization` và giữ mặc định `mode: read_only`, không thực thi bất kỳ lệnh ghi live nào):
  1. **Ma trận khả năng ghi thực tế (Live Read-Only Probe trên VPS Vault):**
     - **Meta Ads (`0bf5a035-1a02-4b66-94af-874b55dc7416`):** MCP có 40 tool đọc (`0` tool ghi), nhưng System User token hiện tại **đã có quyền `ads_management: granted`** qua Graph API `v27.0` (xác minh chiến dịch `EDA95` chạy ABO, ngân sách ở Ad Set theo đơn vị VND không thập phân).
     - **TikTok Ads (`128d553c-69a9-40fa-8189-01526b27adba`):** Official MCP chỉ đọc (`31` tool đọc), token OAuth MCP trả `code: 40105` trên Marketing API `v1.3` — khóa ghi trung thực cho đến khi Owner gắn Native TikTok Marketing API `v1.3` write token.
  2. **Track C — Execution Service, Multi-Level Diagnosis, Post-Action D1–D30 & AI Accuracy:**
     - `apps/adport/apps/cloud/lib/cloud/v10-action-executor.ts` + `/api/marcom/v10/actions`: live capability matrix, execution policy (`read_only` mặc định, trần `±20%`, `50tr đ/ngày`, `5 thao tác/ngày`, `360 phút` cooldown, Kill Switch), live Meta state preview, kiểm tra ABO/CBO & từ chối sửa ngân sách cấp Ad kèm `suggestedBudgetOwner`, phê duyệt gắn `payloadHash` 15 phút, idempotency và đọc lại xác minh (`executed_verified`).
     - `apps/web/v7_workspace_engine.py`: chẩn đoán đa cấp (`account`/`campaign`/`adset`/`ad`/`tracking`) không bịa C3/doanh thu xuống Ad con; nâng cấp `evaluate_post_action_outcomes` neo theo ngày thực thi đã xác minh, loại ngày thao tác một phần, đếm ngày quan sát phân biệt cho `D1/D3/D7/D14/D30`.
     - `apps/adport/apps/cloud/lib/cloud/v6-ai-agent.ts` + `components/v7/global-copilot.tsx`: từ chối JSON tham số lỗi thay vì `{}` (`parseToolArgumentsStrict`), giới hạn payload bằng JSON hợp lệ có `_meta` thay vì `.slice()` (`boundStructuredPayload`), lọc prompt injection + PII (`sanitizeUntrustedText`), và hiển thị `StructuredAiResponse` (`kpi_strip`, `comparison_table`) bám dữ liệu tool thật.
  3. **Track B — Bản xem trước cô lập Gate B (`/dashboard/marcom/v10-preview`):**
     - Đủ 5 phân khu (`Tối ưu quảng cáo` table-first với 4 cấp + `Mã Tracking`, bộ lọc tách biệt, cột `Tối ưu` ghim phải, ngăn `Chi tiết` 4 tab và hộp thoại `Xem trước` trực tiếp; `Việc cần xử lý` master-detail; `Kế hoạch tối ưu`; `Quy tắc tự động` AND/OR + Dry-Run dữ liệu thật; `Lịch sử & kết quả` kèm Ma trận khả năng thực thi).
- **Kiểm thử & Deploy VPS (`1b99713`):** Python `pytest` **29/29 PASS** (`test_v10_optimization.py` + `test_v81_performance.py`), TypeScript Vitest **36/36 PASS** (`v10-action-executor.test.ts` 7/7 + `v10-ai-accuracy-gold.test.ts` 29/29 gồm bộ 25 câu hỏi vàng EDURA), `tsc --noEmit` **0 lỗi**, `next build` trên VPS **PASS** (`2.1m` compile + `71s` tsc sau khi giải phóng RAM vật lý), `marcom-engine` (`4173`) & `marcom-cloud` (`3110`) đều `active` (`2,931 MB` RAM trống). Chi tiết tại [V10-0-gate-b-review-package.md](../evidence/V10-0-gate-b-review-package.md).
- **Cổng chặn hiện tại:** Chờ Owner bấm **Allow** hộp thoại Chrome remote debugging để chụp tự động 3 kích thước màn hình (`1440×900`, `1280×800`, `768×1024`) và phê duyệt chính thức **Gate B** trước khi chuyển sang Gate C.

## 2026-12-15 · Dedicated VPS Provisioning & Development Runtime (`123.31.39.227` · `https://marcom.losa247.vn`) · OPERATIONAL

- Đã khởi tạo trọn vẹn môi trường phát triển chính trên VPS riêng **Bizfly Cloud `123.31.39.227` (`ubuntu-2vcpu-4gb-1-0ui6p`, Ubuntu 26.04 LTS, 2 vCPU, 3.8 GiB RAM, 4 GiB swap, 38 GB disk / 27 GB trống)** theo đúng chỉ dẫn *Dedicated VPS Initialization & Development Execution Directive* & phê duyệt public HTTPS của Chủ sở hữu:
  1. **Truy cập & Bảo mật (`root` & `marcomdev`):**
     - Xác minh kết nối SSH (`marcom-new` / `marcom-new-dev`), quyền sở hữu workspace `/srv/marcom` thuộc `marcomdev:marcomdev`, không cấp `NOPASSWD` sudo bừa bãi.
     - Tường lửa `UFW` chỉ mở `22/tcp`, `80/tcp`, `443/tcp`; toàn bộ CSDL/API/Next.js bind riêng trên `127.0.0.1` (`55322`, `55321`, `4173`, `3110`).
  2. **Di chuyển mã nguồn & Toolchain tương thích:**
     - Clone từ `https://github.com/phamdinhhai/MarCom-OS.git` vào `/srv/marcom` (nhánh `main`), đồng bộ nguyên vẹn 2 commit cục bộ mới nhất (`9a00ec7`, `ac66123`) cùng tài liệu nghiệp vụ đã rà soát sạch PII (`HANDOFF_Marketing_Sale.md`, `MarCom_OS_Master_Instruction_V9.0.md`) — loại trừ hoàn toàn PII, workbook `.xlsx`, khóa SSH riêng tư, kho credential `.marcom-vault/` và `node_modules` Windows.
     - Cài đặt đúng bộ công cụ dự án: `Node.js v22.24.0`, `pnpm 11.8.0`, `Python 3.14.4` (`/srv/marcom/.venv` + `pytest`, `openpyxl`), `Docker Engine 29.1.3` + `Compose v2.40.3`, `postgresql-client 18.7`, `Caddy 2.6.2`, `logrotate`.
  3. **Runtime Ứng dụng, CSDL & Xác thực HTTPS (`https://marcom.losa247.vn`):**
     - `/srv/marcom/ops/adport-dev-compose.yml`: chạy `supabase_db_adport` (Postgres 17 + `pg_cron` trên `127.0.0.1:55322`) + `supabase_auth_adport` (GoTrue `v2.170.0` trên `127.0.0.1:55321`); áp dụng trọn vẹn **44/44 migration** Cloud và khởi tạo tài khoản phát triển `owner@marcom.internal` (tự động cấp tổ chức `77c1b74a-4dcf-4333-8e41-2a344560d0cd` + hoàn tất onboarding).
     - `systemd`: chạy bền vững `marcom-engine.service` (`127.0.0.1:4173`, kèm `marcom-engine-db` & `marcom-engine-rest`) + `marcom-cloud.service` (`127.0.0.1:3110`) + `caddy.service` (`https://marcom.losa247.vn`, proxy `/auth/v1/* → 55321` và `/* → 3110`), tồn tại sau khi ngắt SSH; kèm bộ script `/srv/marcom/ops/vps-{start,stop,status,update,rollback}.sh`.
  4. **Claude Code Native & Phiên `tmux` (`marcom`):**
     - Cài đặt chính thức Claude Code native **`2.1.347`** dưới user `marcomdev` tại `/home/marcomdev/.local/bin/claude`, thiết lập [CLAUDE.md](../../CLAUDE.md) tổng hợp đầy đủ ngữ cảnh sản phẩm, và dựng sẵn phiên `tmux` bền vững **`marcom`** tại `/srv/marcom`.
     - **Việc còn lại phía Owner:** Chạy `ssh marcom-new-dev` → `tmux attach -t marcom` → `claude login` để hoàn tất đăng nhập Anthropic OAuth trên VPS (không chuyển thủ công credential cục bộ từ Windows), đồng thời dùng thông tin đăng nhập tại `/srv/marcom/ops/.dev-owner.env` khi đăng nhập thử giao diện dev `https://marcom.losa247.vn/login`.
- **Kiểm thử trên VPS:** Python `pytest tests/` **87 passed + 40 subtests**, `next typegen` + `tsc --noEmit` **0 lỗi**, Cloud Vitest (`--maxWorkers=1`) **5 files / 40/40 PASS**, `pnpm build` **63/63 routes PASS**, kiểm chứng Chrome thật đăng nhập thành công trên `https://marcom.losa247.vn/login` → `/dashboard/marcom` → `/dashboard/marcom/reports/marketing` với `0` lỗi console/page/5xx. Tài nguyên lúc vận hành: RAM dùng `1.1 GiB` / còn trống **`2.7 GiB`**, Swap `7.6 MiB` / `4.0 GiB`, ổ đĩa dùng `12 GB` / còn trống **`27 GB`**.

## 2026-12-15 · V9.0 Live UAT Refinement — Unified Marketing + Ads Tables, Full Excel `BC MKT TT` Schema & Non-Destructive 2-Tier Column Customization (`V9-08` REVIEW — Đang chạy live trên `:3110` / `:4173`)

- Thực hiện trọn bộ phản hồi UAT trực tiếp của Chủ sở hữu sau khi bật Docker & kiểm thử live tại `http://localhost:3110/dashboard/marcom/reports/marketing`:
  1. **Gộp trực tiếp các bảng Quản lý quảng cáo vào `Hiệu quả Marketing` (`components/v5/business-workspace.tsx`, `components/nav.tsx`, `overview-client.tsx`):**
     - Hiển thị bảng **`Hiệu suất Quảng cáo`** (4 tab `Tài khoản · Chiến dịch · Nhóm quảng cáo · Quảng cáo`, mặc định **`Quảng cáo`**, hỗ trợ khoan sâu `Tài khoản → Chiến dịch → Nhóm QC → Quảng cáo` và lọc tự động theo dòng đang tích ở bảng trên) ngay bên dưới bảng tổng hợp `Theo Marketer / Theo Page / Theo Kênh` trong cùng một trang, bỏ mục `Quản lý quảng cáo` tách rời khỏi sidebar (giữ route `/dashboard/marcom/explorer` tương thích ngược).
     - Bỏ hẳn cụm nút chuyển chế độ xem (`Ngày tạo C3 / Ngày đạt Level / Song song hai chiều`); cả bảng trên và bảng dưới luôn áp dụng mặc định **`Song song hai chiều`** (`29` cột chuẩn `BC MKT TT` chia 3 dải 2 tầng), đồng bộ tức thì theo thanh bộ lọc và `Cột hiển thị`.
     - Tinh gọn đầu bảng `Hiệu suất Quảng cáo` thành 1 hàng công cụ cân đối (`Hiệu suất Quảng cáo` + 4 tab bên trái — bỏ huy hiệu số lượng `552`; ô tìm kiếm + `Ẩn chưa gắn Ads` bên phải; bỏ nút `Xem thư viện Creative`, bỏ chú thích thừa & pill `Toàn bộ phạm vi bộ lọc`), hiển thị đầy đủ tên trên **1 dòng duy nhất** không cắt/không xuống dòng, và thêm bộ chọn `Số dòng` cố định `{5, 15, 25, 50, 100}` (mặc định `25`, lấy tối đa `1.000` thực thể/tab từ backend).
  2. **Chuẩn hóa đủ 100% trường Excel `BC MKT TT` & ánh xạ cấp Chiến dịch + tên Ads chuẩn tracking (`apps/web/v81_performance.py`, `lib/cloud/business-report.ts`):**
     - Bổ sung các chỉ số gốc của Excel `BC tổng (Kaiwa)` / `Link tracking` vào mặc định: **`Chi phí`**, **`C1`**, **`Giá C1 (CPM)`** (`Chi phí / C1 × 1.000`), **`C2`**, **`Giá C2`**, **`C2B`**, **`Giá C2B`**, **`C3`**, **`C3/ngày`**, **`Giá C3`**; cụm `Ngày tạo C3`: **`L4`**, **`L6`**, **`L8`**, **`C2/C1`**, **`C3/C2B`**, **`L4/C3`**, **`L8/C3`**, **`DT theo cts`**, **`PL`**, **`ARPU (cts)`** (`20` cột mặc định); cụm `Ngày đạt Level`: **`L4`**, **`L6`**, **`L8`**, **`L4/C3`**, **`L8/C3`**, **`L8/L4`**, **`DT lũy kế`**, **`PL`**, **`ARPU lũy kế`** (`29` cột ở `Song song hai chiều`).
     - Chuẩn hóa tên hiển thị trên tab `Quảng cáo` ưu tiên mã tracking có cấu trúc (ví dụ `TIKTOK_mess_xuandt_P130_LPN_HUYENANH`, `TIKTOK_mess_xuandt_P126_LPN_SHIRAKIDEMOCANTIM`) thay vì caption video TikTok; đồng thời đọc đủ `campaign_id` / `adset_id` cho 52 bản ghi `v_ad_tracking_map` `verified` cấp chiến dịch (không suy diễn/nhân bản dữ liệu xuống Ad con) và hiển thị tên tài khoản thực (`Kaiwa 2`, `JLPT01`, `EDURA01`, `Tri Dang`, `EDA90`).
  3. **Sửa triệt để lỗi tùy chỉnh cột làm mất định dạng 2 tầng & mất cột khi đổi chiều thời gian (`business-workspace.tsx`, `business-report-controls.tsx`, `globals.css`):**
     - Quản lý `mktTimeMode` (`cohort` / `event` / `dual`) độc lập với danh sách cột tùy chỉnh theo từng băng (`base` / `cohort` / `event`) và sinh tiêu đề 2 tầng động `buildMarketingColumnGroups(metrics)` đảm bảo `sum(colSpan) === metrics.length` trong mọi trường hợp; thêm/bỏ/đổi thứ tự cột không làm vỡ tiêu đề 2 tầng và luôn được giữ nguyên khi chuyển qua lại `Ngày tạo C3` ↔ `Ngày đạt Level` ↔ `Song song hai chiều`. Sửa ghim cố định cột đầu tiên & căn phải popover `Cột hiển thị` không chạm sidebar.
- **Kiểm thử & Runtime live:** Python `pytest tests/` **87/87 PASS**, `tsc --noEmit` **0 lỗi**, Cloud Vitest **48/48 PASS**, `next build` **63/63 routes PASS**, kiểm chứng Chrome thật trực tiếp tại `http://localhost:3110/dashboard/marcom/reports/marketing` (`console_errors=0`, `page_errors=0`, `http_5xx=0`, `overflow_px=0`, `100%` tên không cắt chữ, đủ 5 mốc `{5, 15, 25, 50, 100}`). Runtime đang chạy live trên `:3110` và `:4173` với volume `marcom-engine-pgdata` & scheduler 60s.

## 2026-12-14 · V9.0 Gate C Production Rollout (`V9-03..V9-07` IMPLEMENTED & VERIFIED · Gate B `V9-02` PASS · `V9-08` REVIEW chờ UAT live trên Docker)

- Chủ sở hữu đã chính thức phê duyệt **Gate B (`V9-02` → `PASS`)**, chốt 4 quyết định chính sách sản phẩm và xác nhận giữ **định dạng bảng 2 tầng kiểu Excel** cho chế độ **`Song song hai chiều`** (`Theo ngày SX C3` xanh lam | `Theo ngày đạt Level` xanh lá, các trường con ở dưới).
- Đã hoàn tất triển khai trọn bộ **5 lát cắt dọc Gate C lên các route sản xuất** (bảo toàn 100% dữ liệu PostgreSQL, `.marcom-vault/`, quyền chỉ đọc `V7-07` và trạng thái tắt Docker Desktop để giữ dung lượng ổ C):
  1. **Slice 1 (`V9-07` — Shell 6 khu vực, ẩn `EN` & Dữ liệu & Kết nối 100% tiếng Việt):**
     - Chuẩn hóa điều hướng 6 khu vực trong `components/nav.tsx` & `lib/i18n/vi.ts` (`Tổng quan` · `Báo cáo` [`Hiệu quả Marketing`, `Hiệu quả Sale`, `Doanh thu`, `Báo cáo của tôi`] · `Quảng cáo` [`Quản lý quảng cáo`, `Nội dung quảng cáo`] · `Hành động & Hệ thống` [`Trung tâm tối ưu`, `Dữ liệu & Kết nối`, `Cài đặt`]) — không có mục Cohort rời ở sidebar.
     - Tạm ẩn nút đổi `EN` bán phần trong `components/v7/global-copilot.tsx` nhưng giữ nguyên kiến trúc `LocaleProvider`/`lib/i18n/` cho tương lai.
     - Hợp nhất quản trị Meta Ads & TikTok Ads (đọc theo đúng `tenant.organizationId` qua `listStoredMcpConnections`, kèm ma trận tài khoản & trạng thái `Chưa đủ dữ liệu` cho các TK bị chặn MCP) ngay trong `/dashboard/marcom/sources` (`page.tsx` + `data-sources-client.tsx`).
  2. **Slice 2 (`V9-03` — Tổng quan ưu tiên hành động & 4 khối Ads thu gọn):**
     - Nâng cấp `app/dashboard/marcom/overview-client.tsx` bổ sung dải **`Ưu tiên xử lý hôm nay`** (tách *Vấn đề quảng cáo* có nút 1 chạm `Điều tra ngay →` sang Marketing lọc sẵn `Vượt ngưỡng`, vs *Cảnh báo dữ liệu* trỏ thẳng `Dữ liệu & Kết nối`), và đưa cả 4 khối Ads bảo lưu (`So sánh Meta Ads & TikTok Ads`, `Hiệu quả theo tài khoản`, `Chiến dịch chi tiêu cao nhất`, `Quảng cáo nổi bật`) vào nhóm `<details>` thu gọn gọn gàng tuân thủ đúng bộ lọc hiện tại khi mở rộng.
  3. **Slice 3 (`V9-03` & `V9-04` — Marketing `Ngày tạo C3` + Excel 2 tầng, Sale + Cohort nhúng, Doanh thu 2 trục, Thư viện Báo cáo của tôi):**
     - `components/v5/business-workspace.tsx`: Marketing mặc định **`Ngày tạo C3`**, 1 chạm chuyển **`Ngày đạt Level`** (tách biệt `Ngày thanh toán`) hoặc **`Song song hai chiều`** giữ nguyên **bảng 2 tầng kiểu Excel (`v5-th-group-row`)**; nhúng tab **`Chuyển đổi theo thời gian (D1–D30)`** vào **CẢ** `Hiệu quả Marketing` và `Hiệu quả Sale`; nâng cấp `RevenuePanel` thành **2 trục độc lập** (`Ngày thanh toán / Ngày tạo C3` × `Tất cả / Đã gán Ads xác thực / Chưa liên kết Ads`, `Δ = 0 đ`); cập nhật chú giải 4 nhãn KPI chuẩn (`Đạt KPI · Theo dõi · Vượt ngưỡng · Chưa đủ dữ liệu`).
     - `/dashboard/marcom/reports/saved` (`saved-library-client.tsx` + `page.tsx`): thay trình khám phá trùng lặp bằng **Thư viện Báo cáo của tôi** gọn nhẹ — bấm **`Mở báo cáo`** mở thẳng không gian Marketing/Sale/Explorer kèm `?bao-cao=...` đã khôi phục.
  4. **Slice 4 (`V9-05` — Trung tâm tối ưu bỏ nhập Entity ID thủ công):**
     - `app/dashboard/marcom/optimization/optimization-client.tsx`: gỡ bỏ hoàn toàn ô gõ tay `Nhập Entity ID (...)`, thay bằng bộ chọn thực thể tự động gắn trực tiếp với `decisionQueue`, hiển thị thực thể gắn sẵn và giữ rào chắn chỉ đọc `V7-07`.
- **Kiểm thử Gate C:** `tsc --noEmit` **0 lỗi**, Cloud Vitest **8 files / 55/55 PASS** (gồm `test/v9-gate-c-production.test.tsx`), Python `pytest tests/` **85/85 PASS**, `npm.cmd run build` **PASS (63/63 routes)**.
- **Bước cuối Gate D (`V9-08`):** Khi bạn sẵn sàng bật lại Docker Desktop, chạy `python scripts/start_product.py` và kiểm tra trực tiếp ứng dụng sản xuất tại `http://localhost:3110/dashboard/marcom` để chốt nghiệm thu UAT live `V9-08`.

## 2026-12-14 · V9.0 Gate B Review Package, P0 16-Account Coverage Audit & Symmetric KPI Guards · REVIEW (Chờ Owner phê duyệt Gate B)

- Nền `9c89b25`. Thực hiện trọn bộ chỉ dẫn **Gate B Review & Pre-Rollout Correction Directive** (chưa mở Gate C, giữ nguyên V8.4 sản xuất và trạng thái tắt Docker Desktop để bảo toàn ổ C):
  1. **P0 — Kiểm toán 16 tài khoản Ads thực tế từ `.marcom-vault/mcp-connections.enc.json` & `mcp-live-runner.ts`:**
     - **Meta Ads (`8` phát hiện · `8` ACTIVE):** `6` tài khoản `mcpEnabled=true` đã truy vấn thành công (`EDA90` = `1.459.518 đ`, 5 TK `EDA91/93/94/QC1/369952813960308` = `0 đ`); **`2` tài khoản ACTIVE bị chặn bởi giới hạn rollout Meta Ads MCP (`mcpEnabled=false`) là `EDA92` (`1606503820588574`) và `665348390801537`**. Đã sửa `mcp-live-runner.ts` ghi nhận `complete_coverage=false`, `blocked_accounts_count`, `blocked_account_ids` và `lastSyncStatus='partial'` thay vì báo `ok` che giấu thiếu hụt.
     - **TikTok Ads (`8` phát hiện · `7` `STATUS_ENABLE` · `1` `STATUS_CONTRACT_PENDING`):** Đã truy vấn đủ **7/7** tài khoản hoạt động (`5` TK có chi tiêu `229.466.322 đ`: `Kaiwa 2`, `JLPT01`, `EDURA01`, `Tri Dang`, `EDURA06`; `2` TK `Edura05/Edura07` = `0 đ`; `Edura_66vzy6` chưa kích hoạt hợp đồng). Ghi nhận lỗi metadata `selectedAccountIds` chỉ giữ 1 ID cũ trong khi đồng bộ `all` vẫn chạy đủ 7 TK.
  2. **P0 — Khóa đánh giá KPI & Rule Engine đối xứng Meta & TikTok (`v81_performance.py`, `v6_bi_engine.py`, `lib/cloud/kpi-coverage-guard.ts`):**
     - Khi **Meta HOẶC TikTok** thiếu độ phủ tài khoản hoặc tử/mẫu không cùng quần thể (trừ khi đã lọc xuống đúng 1 thực thể `account`/`campaign`/`ad` xác thực), ép KPI về `INSUFFICIENT_DATA` (`Chưa đủ độ phủ nguồn`), đặt `populationCompatible=False`, `optimizationEligible=False` và **khóa hoàn toàn cảnh báo/đề xuất tăng-giảm ngân sách**.
  3. **Sửa Org-ID theo đúng ranh giới Tenant & Chế độ chạy preview nhẹ không cần Docker:**
     - Chuyển `/dashboard/marcom/v9-preview/page.tsx` về `listStoredMcpConnections(tenant.organizationId)` (tuyệt đối không đọc xuyên tenant; chẩn đoán lệch cookie `adport_project` chỉ trong phạm vi các project thuộc chính tài khoản đăng nhập).
     - Bổ sung launcher chạy nhẹ không cần Docker `scripts/start_v9_preview.py` mở `http://127.0.0.1:3115/v9-preview` (chỉ hoạt động khi bật cờ `MARCOM_V9_PREVIEW_STANDALONE=1`, trả HTTP `404` trong sản xuất), cập nhật mặc định Marketing sang **`Ngày tạo C3`**, tách rõ `Ngày lên level (Khác ngày thanh toán)`, và bổ sung chuyển trạng thái `Bản chụp 14/12` / `Trống (Offline)` / `Lỗi (Error)`.
  4. **Gói nghiệm thu Owner hoàn chỉnh ([V9-0-gate-b-review-package.md](../evidence/V9-0-gate-b-review-package.md)):**
     - **Kiểm thử:** `tsc --noEmit` `0` lỗi; Cloud focused Vitest `7` files **50/50 PASS** (`v9-preview.test.tsx` 8/8); Python `pytest tests/` **85/85 PASS** (`test_v81_performance.py` 19/19); `npm.cmd run build` PASS (`63/63` routes).
     - **Playwright Chrome thật (không bật Docker):** **22 ảnh chụp** trên 3 viewport (`1440×900`, `1280×800`, `768×1024`, `max_overflow_px = 0`, `console_errors = 0`, `page_errors = 0`, `above_fold = true` 100%: Tổng quan `y = 319,6px`, Marketing `y = 309,5px`) + **9 video H.264 `.mp4`** quay đủ 9 hành trình `J01–J09` (`all_journeys_passed = true`, `repeated_inputs = 0`) tại `docs/evidence/V9-0-review/`.
- **Cổng chờ Chủ sở hữu:** 4 quyết định chính sách sản phẩm (4 khối Ads cuối Tổng quan thu gọn theo bộ lọc hiện tại; Marketing mặc định `Ngày tạo C3` + tách `Ngày đạt Level` / `Song song hai chiều` / `Ngày thanh toán`; khóa KPI toàn hệ thống theo 4 nhãn `Đạt KPI / Theo dõi / Vượt ngưỡng / Chưa đủ dữ liệu` + nhãn `Phạm vi tài khoản đã xác minh`; tạm ẩn nút `EN` giữ `lib/i18n/`) **ĐÃ ĐƯỢC CHỐT**. Chỉ còn bước bạn xem trực tiếp `http://127.0.0.1:3115/v9-preview` (`python scripts/start_v9_preview.py`) và phê duyệt chính thức **Gate B (`V9-02`)** trước khi mở Gate C (`V9-03..V9-08`).

## 2026-12-14 · V9.0 Gate A (UX/Data Audit + ADR-0018) & Gate B (Isolated Interactive Preview `/dashboard/marcom/v9-preview`) · REVIEW (Chờ Owner phê duyệt trước Gate C)

- Nền `fdf40af` (V8.4). Thực hiện đúng cổng thiết kế bắt buộc trong Master Instruction V9.0 (Mục 1, 22, 25): **chưa chỉnh sửa bất kỳ route sản xuất nào trước khi Chủ sở hữu phê duyệt thiết kế Gate B**.
  1. **Gate A (`V9-01` / `V90-01` — REVIEW):**
     - Xuất bản [ADR-0018](../adr/0018-v90-product-design-rebaseline-and-workflow-contract.md) và [V9-0-audit-and-contract.md](../evidence/V9-0-audit-and-contract.md) đối chiếu trực tiếp toàn bộ 11 lỗi mục 3.1 và chênh lệch dữ liệu mục 16.1 từ bộ 68 ảnh chụp V8.4 + kho kết nối cục bộ.
     - Xác định 3 nguyên nhân gốc trọng yếu:
       - **Meta Ads `Giá C3 5.033 đ` & `PL 0,79%` thấp bất thường:** Kho MCP thực tế (`0761dab2-87a8-42cf-88b7-7543656bdb04`) mới bật đồng bộ **`1/6` tài khoản Meta hoạt động** (`1.459.518 đ`), trong khi Google Sheets `C3 K` chứa toàn bộ `290` contact từ cả 6 tài khoản Meta.
       - **`/dashboard/connections` hiện tiếng Anh & `LIVE CONNECTIONS 0`:** Trang kết nối còn giữ UI Adport cũ tiếng Anh và gọi `listStoredMcpConnections(tenant.organizationId)` bị lệch org-ID khi chạy phiên dev/Playwright.
       - **Ads con trong `02h2` hiện `—` cho C3/Thực thu:** Google Sheets gắn liên kết ở cấp **Mã Tracking / Chiến dịch**, chưa gắn tới từng Ad con.
     - Mở lại các mục tiêu UX liên quan (`V83-02..07` → `REOPENED`), bảo toàn nguyên vẹn các mốc dữ liệu & bảo mật đã đạt (`V8-01..06`).
  2. **Gate B (`V9-02` / `V90-02` — REVIEW — Cô lập an toàn tại `/dashboard/marcom/v9-preview`):**
     - Dựng bản xem trước tương tác độ trung thực cao bằng đúng stack Next.js / React / Recharts hiện có (`apps/adport/apps/cloud/app/dashboard/marcom/v9-preview/page.tsx` + `components/v9-preview/*`), **không đụng tới bất kỳ trang sản xuất V8.4 nào**, có dải nhãn rõ `Bản xem trước V9.0 · Chỉ đọc · Chưa thay thế giao diện sản xuất` và nút thoát `← Thoát về V8.4`.
     - Đọc trực tiếp trạng thái kho kết nối thật (không lộ secret/PII: `Meta 1/6 TK`, `TikTok 5/7 TK`, `Google Sheets EDURA`, `AI Hub`) và hỗ trợ chuyển đổi minh bạch giữa **Trạng thái trống trung thực khi Data Engine tắt (Offline)** và **Bản chụp đối chiếu 14/12 đã ẩn danh (chỉ xem trước)** để Owner bấm thử trọn bộ 9 hành trình ngay cả khi Docker đang dừng để tiết kiệm ổ C.
     - Trình diễn đầy đủ **6 khu vực điều hướng chuẩn** (không có mục Cohort rời ở sidebar), thanh chọn ngày ẩn ô `Từ/Đến` tới khi chọn `Tùy chọn ngày`, **Tổng quan ưu tiên hành động (`J01`)**, **Marketing table-first + `Phân nhóm theo` hợp nhất (đóng bằng Esc/bấm ngoài) + `SelectionActionBar` nội tuyến + `Chi tiết Tracking & Ads` mặc định cấp Tracking (`J02`)**, **Sale tách `Contact từ Marketing` / `Toàn bộ Sale` không cột Chi tiêu (`J03`)**, **module chung `Chuyển đổi theo thời gian` (`D1–D30`, `Paid-any` vs `L8`, ô `Chưa đủ tuổi`) nhúng trong cả Marketing & Sale kế thừa nguyên bộ lọc (`J04`)**, **Doanh thu 2 trục độc lập `Thời gian × Phạm vi phân bổ` với `Δ = 0 đ` (`J05`)**, **Quảng cáo & Nội dung quảng cáo có chi tiết thực thể (`J06`)**, **Trung tâm tối ưu 4 giai đoạn gắn tự động `entityId` — bỏ hoàn toàn ô nhập ID thủ công (`J07`)**, **Thư viện Báo cáo của tôi khôi phục đúng không gian gốc — bỏ Explorer thứ 2 (`J08`)**, **Dữ liệu & Kết nối + Cài đặt 100% tiếng Việt (`J09`)**, nút `← Quay lại` khôi phục ngữ cảnh trước và **MarCom AI Agent (`Ctrl+K`)**.
- **Kiểm thử đã chạy:**
  - `tsc --noEmit --incremental false`: **0 lỗi**.
  - Cloud focused Vitest (`7` files gồm `test/v9-preview.test.tsx` 7/7 hành trình J01–J09): **49/49 PASS**.
  - Python `pytest tests/`: **84/84 PASS** (chạy lại `test_server_origin.py` 5/5 pass sau lỗi socket loopback nhất thời WinError 10053 khi chạy song song Vitest).
  - `npm.cmd run build` (`apps/adport/apps/cloud`): **0 lỗi** (bao gồm route `/dashboard/marcom/v9-preview`).
- **Trạng thái Docker / Ổ C:** Docker Desktop vẫn giữ trạng thái dừng theo yêu cầu trước của Chủ sở hữu để bảo toàn dung lượng ổ C; toàn bộ volume `marcom-engine-pgdata` và `.marcom-vault/` được bảo toàn nguyên vẹn.
- **Cổng chờ Chủ sở hữu (Bắt buộc trước Gate C):**
  1. Xem và phê duyệt bản xem trước Gate B (`/dashboard/marcom/v9-preview`, khi bật lại product tại `http://localhost:3110/dashboard/marcom/v9-preview`) để mở khóa triển khai lát cắt dọc Gate C (`V9-03..V9-07`).
  2. Chốt 4 quyết định nghiệp vụ trong [V9-0-audit-and-contract.md](../evidence/V9-0-audit-and-contract.md) (4 khối Ads cuối Tổng quan, góc nhìn mặc định Marketing, khóa đánh xanh KPI khi Meta mới đồng bộ `1/6` TK, và ẩn tạm nút đổi ngôn ngữ `EN` bán phần).

## 2026-12-14 · V8.3/V8.4 Full 11-Screen SaaS UX Polish, Single-Layer Surface System, 4-Viewport Responsive & MarCom AI Agent Upgrade · REVIEW

- Nền `b0114cc` (V8.3 Table Identity). Thực hiện trọn bộ đợt kiểm toán & tối ưu 11 màn hình theo phản hồi trực tiếp của Chủ sở hữu:
  1. **Sửa 2 yêu cầu trực tiếp & toàn bộ P0/P1 trên 11 màn hình:**
     - Đổi nhãn `+ Tách theo…` → **`+ Tách thêm tầng`** (`business-report-controls.tsx`), lọc ẩn dòng trống 100% giá trị null/0.
     - **Bộ chọn ngày theo Preset duy nhất trên toàn hệ thống (`unified-filter-bar.tsx`, `reports-builder-client.tsx`, `creatives-client.tsx`):** Mặc định chỉ hiển thị dropdown preset (`30 ngày qua`, …) + chú thích bấm được `DD/MM/YYYY – DD/MM/YYYY`; chỉ bung cặp ô `Từ ngày → Đến ngày` (`ViDateInput`) khi chọn `Tùy chọn ngày`.
     - **Quản lý quảng cáo (`/explorer`):** Hợp nhất thành 1 `UnifiedFilterBar` duy nhất + dải KPI 1 hàng gọn (`.v5-kpi-strip-compact`).
     - **Dữ liệu & Kết nối (`/sources`):** Việt hóa 100% (bỏ toàn bộ chuỗi kỹ thuật tiếng Anh), thu gọn khung JSON Service Account sau nút `Cập nhật khóa JSON` khi đã cấu hình, dùng `ufb-select` không chạm mũi tên.
     - **Báo cáo của tôi (`/reports/saved`) & Nội dung quảng cáo (`/creatives`):** Việt hóa 3 chế độ hiển thị (`Bảng dữ liệu / Biểu đồ xu hướng / So sánh cột`), thay khung xám trống 180px bằng dải trạng thái gọn `.creative-no-thumb-bar`, kẹp 3 dòng ad copy.
     - **Cài đặt (`/settings`) & Trung tâm tối ưu (`/optimization`):** Thay toàn bộ class nút lỗi `v5-btn-*` bằng `.btn .btn-sm .btn-primary`/`.btn-ghost`, thu gọn biểu mẫu thêm AI mặc định, gom tiêu đề Trung tâm tối ưu về 1 dải trạng thái + gắn mốc giờ bản tin rõ ràng.
  2. **Hệ thống bề mặt 1 tầng sạch (Single-Layer SaaS Elevation) & Responsive 4 kích thước (`globals.css`, `shell.tsx`):**
     - Nền canvas trung tính nhẹ `#f4f5f7`, chỉ giữ **1 tầng thẻ trắng duy nhất** với viền mảnh `#d6dbe3` + bóng nhẹ `0 1px 2px rgba(15,23,42,0.04)`, bỏ hoàn toàn tình trạng hộp lồng trong hộp bên trong thẻ (phân cách các nhóm chỉ số bằng đường kẻ ngang phẳng `#e6e9ef`).
     - Bổ sung thẻ ngữ nghĩa `<main>`, sửa đệm phải `2.25rem` cho `<select>`, tối ưu responsive toàn diện **Desktop (`1440px`) · Laptop (`1280px`) · Tablet (`768px`) · Mobile (`390px`)** đạt **`0px` tràn ngang** trên cả 11 màn hình (mobile `390px` gọn thanh header + nút menu chuẩn).
  3. **Hỗ trợ nhân sự mới, Biểu đồ xu hướng mới, Bảng Marketing 2 chiều (`Ngày SX C3` & `Ngày lên level`) & Nâng cấp MarCom AI Agent:**
     - **Biểu đồ xu hướng mới (`business-trend.tsx`):** Bỏ `Kết hợp (Cột & Đường)`, `Chuẩn hóa (% mốc đầu kỳ = 100%)` và checkbox so sánh trùng lặp; thay bằng 3 góc nhìn 1 chạm (`Chi tiêu & Doanh thu (PL)` · `C3 & Giá C3` · `Chuyển đổi L4 & L8`), bộ chọn `So sánh theo:` và dải đối chiếu kỳ trước trung thực (tự báo thiếu ngày Ads kỳ trước `7/30 ngày`).
     - **Bảng Hiệu quả Marketing 2 chiều đúng nghiệp vụ Excel `BC tổng` (`v81_performance.py`, `business-workspace.tsx`, `business-report-controls.tsx`):** Tính đầy đủ `l4_event`, `l6_event` (trung thực `null` do nguồn chưa có ngày L6), `l8_event`, `l4_event_per_c3`, `l8_event_per_c3`, `cohort_pl_pct`; mặc định mở **`Song song 2 chiều`** với 2 dải tiêu đề phân màu (`Theo ngày SX C3` xanh lam | `Theo ngày lên level` xanh lá) kèm chuyển nhanh `Song song 2 chiều | Ngày SX C3 | Ngày lên level`. Live kiểm chứng: `C3 1.152`, `L4/L6/L8 theo SX C3 = 277 / 289 / 56` (`DT 464,0M đ`, `PL 48,96%`) vs `L4/L8 theo ngày lên level = 284 / 107` (`DT lũy kế 1.154,56M đ`, `PL 27,61%`).
     - **Gộp `Độ chín Cohort (D1–D30)` làm tab phụ thứ 2 bên trong `Hiệu quả Marketing` (`nav.tsx`, `reports/cohort/page.tsx`):** Rút gọn menu Phân tích từ 7 xuống 6 mục sắc nét, giữ nguyên tương thích đường dẫn `/dashboard/marcom/reports/cohort`.
     - Bổ sung nút **`Từ điển chỉ số`** trên thanh đầu trang (popover giải thích chuẩn EDURA `C1–C3`, `L1–L8`, `Paid-any vs L8`, `PL`, `ARPU`, `ROAS thực thu` + luồng 3 bước cho nhân sự mới).
     - Nâng cấp backend AI Agent: thêm công cụ chẩn đoán nhanh **`diagnose_kpi_anomaly`** (so sánh kỳ này vs kỳ liền trước trong 1 lần gọi), mở rộng `ALLOWED_UI_PATHS` cho toàn bộ trang báo cáo V8.3, trả về gợi ý câu hỏi đào sâu tiếp theo (`followUpPrompts`).
     - Nâng cấp giao diện AI Agent: phím tắt toàn cục **`Ctrl+K`**, 6 **Kịch bản phân tích 1 chạm (Playbooks)**, chuyển chế độ **`Nhanh` / `Chuyên sâu`** (`fastCopilot` / `deepAnalysis`), lưu lịch sử phiên (`+ Phiên mới`), nút sao chép, chip công cụ tiếng Việt và ô nhập đa dòng (`Enter` gửi, `Shift+Enter` xuống dòng).
- **Kiểm thử & Bằng chứng (`docs/evidence/V8-3/v84-*.png`):**
  - `tsc --noEmit`: **0 lỗi**; Cloud Vitest (`7` files): **46/46 pass**; `next build`: **0 lỗi (63/63 routes)**.
  - Playwright 4-viewport audit (`Desktop 1440×900` 11/11 trang + `Laptop 1280×800` + `Tablet 768×1024` + `Mobile 390×844`): **`overflow_px=0` trên 100% màn hình & kích thước, `console_errors=0`, `page_errors=0`**, xác minh live Preset-only Date, Từ điển chỉ số, AI Agent (`Ctrl+K` + 6 Playbooks), `/sources` và `/settings`.
- **Hạng mục chờ Owner:** Nghiệm thu UAT chính thức (`V83-07`), cấu hình AI Provider Key tại `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` vẫn giữ Read-Only `BLOCKED_EXTERNAL`).

## 2026-12-14 · V8.3 Product Information Architecture, Business Workflows & SaaS Experience · REVIEW

- Nền `648f9b2` (V8.2). Triển khai toàn diện Master Instruction V8.3 ([ADR-0017](../adr/0017-v83-information-architecture-workflows-and-filter-semantics.md)) trên dữ liệu thật (`marcom-engine-pgdata`), bảo toàn 100% kết nối Meta/TikTok MCP, EDURA Google Sheets, lịch sử dữ liệu, quy tắc tối ưu và ranh giới Read-Only mặc định:
  1. **Sửa triệt để các lỗi cốt lõi mục 3.1 & 3.2:**
     - **Lọc đa giá trị xuyên suốt Cohort & Doanh thu (`apps/web/v6_bi_engine.py`):** Truyền đầy đủ mảng đa giá trị (`platform`, `marketer`, `page`, `product`, `market`, `sale`, `source`, `campaign`, `ad`), không nới lỏng về `all`; khai báo minh bạch `unsupportedFilters` nếu bộ lọc không áp dụng (`account`, `adset`, AST). Kiểm chứng live: Cohort C3 toàn bộ `1.149` vs chọn `xuandt + nhannv` = `1.116`; Doanh thu toàn bộ `1.154.560.250 ₫` vs `xuandt + nhannv` = `702.497.222 ₫` (`reconciliation.balanced = true`, `Δ = 0 ₫`).
     - **Tách rõ cấp phân cấp nền tảng vs Facets nghiệp vụ quan hệ (`apps/web/v81_performance.py`):** Cấp nền tảng (`platform → account → campaign → adset → ad`) báo rõ cấp con không khớp kèm nút gỡ chủ động; Facets nghiệp vụ (`product`, `market`, `source`, `marketer`, `sale`, `page`) **không bao giờ tự xóa** lựa chọn cố ý của người dùng, giữ nguyên kết quả 0 khớp kèm `conflictHints` gợi ý gỡ xung đột.
     - **Ngữ nghĩa lọc nhanh KPI chính xác (sau tổng hợp):** Tách riêng `kpiFilter` (`any_bad`, `warning_only`, `all_good` yêu cầu tất cả KPI áp dụng đều Đạt và loại trừ nhóm chưa đủ dữ liệu, `insufficient`, hoặc theo từng chỉ số) — kết hợp `AND` mà không ghi đè `metricConditions` tùy chỉnh.
     - **Công bố tường minh mẫu số PL & giao nhau L8/L6:** Bổ sung `attributed_revenue` và `metricMeta` (`PL = 27,48%` tính trên `822.825.083 ₫` doanh thu gán kênh Ads vs `1.154.560.250 ₫` tổng học phí toàn kỳ; `L8/L6 = 2,09%` = `6` contact có đủ bằng chứng L6 & L8 / `287` contact L6) kèm tooltip giải thích trực tiếp trên thẻ KPI.
  2. **Kiến trúc điều hướng chuẩn 4 nhóm / 6 đích đến + tương thích ngược `/bi`:**
     - Điều hướng chuẩn trong `components/nav.tsx`: **Điều hành** (`Tổng quan`), **Phân tích** (`Hiệu quả Marketing`, `Hiệu quả Sale`, `Cohort & chuyển đổi`, `Doanh thu`, `Báo cáo của tôi`, `Quản lý quảng cáo`, `Nội dung quảng cáo`), **Tối ưu** (`Trung tâm tối ưu`), **Hệ thống** (`Dữ liệu & Kết nối`, `Cài đặt`).
     - 5 trang báo cáo chuyên biệt dưới `/dashboard/marcom/reports/{marketing,sale,cohort,revenue,saved}` kèm tương thích ngược cho `/dashboard/marcom/bi?tab=...` và `/dashboard/marcom/reports`.
  3. **Hành vi chọn dòng & xem chi tiết chuẩn SaaS + Kiến trúc bộ lọc 1 tầng + Ngày Việt Nam `DD/MM/YYYY`:**
     - **Mỗi trang đúng 1 thanh bộ lọc dữ liệu duy nhất:** Tổng quan gọn 1 hàng (`Ngày · So sánh · Kênh · Sản phẩm · + Thêm bộ lọc · Làm mới`), bỏ cụm lọc màu KPI khỏi thanh toàn trang Tổng quan và gắn nhãn phạm vi `Phạm vi áp dụng: Ngày · Kênh · Tài khoản` ngay trên 4 khối Ads nền tảng; chuyển cụm `Lọc dòng KPI` về đúng thanh bảng trong `Hiệu quả Marketing`; gộp `Phân tích theo` + `Phân nhóm (Pivot)` thành 1 nút `AnalyzeByPicker` duy nhất; đưa `Đã lưu / Lưu / Xuất` lên góc tiêu đề trang; xóa nút `Bộ lọc` & `Làm mới` lặp lại bên trong `Chi tiết quảng cáo` nội tuyến.
     - Bỏ cơ chế tự mở modal khi tích checkbox; thay bằng **`SelectionActionBar`** theo ngữ cảnh (`Xem Ads chi tiết` mở bảng Ads nội tuyến có thu gọn trong Hiệu quả Marketing, `Lọc báo cáo theo lựa chọn`, `Xem nguồn Marketing →` trong Sale, `Hỏi AI Agent`, `Bỏ chọn ×`) và **`AdQuickPreview`** gọn nhẹ không khóa cuộn trang khi bấm xem nhanh 1 Ads.
     - Bảo toàn đủ 6 khối V8.1 + 4 khối Ads cuối trên Tổng quan, công bố rõ phạm vi lọc của 4 khối nền tảng khi đang bật bộ lọc nghiệp vụ, và truyền đủ ngữ cảnh lọc qua link `Xem báo cáo →`.
     - Hiển thị ngày Việt Nam tường minh `DD/MM/YYYY` (`ViDateInput`), phân tách Cohort `Đã trả tiền (Paid-any)` vs `Đóng đủ (L8)` + Heatmap xanh dương + kẹp ngày đúng kỳ lọc, tổ chức lại Trung tâm tối ưu thành 4 tab chuẩn (`Việc cần xử lý`, `Kế hoạch tối ưu`, `Quy tắc tự động`, `Lịch sử hành động`), và đồng bộ `activeReport` thực tế vào **`MarCom AI Agent`** (`Ctrl+K`).
- **Kiểm thử & Bằng chứng (`docs/evidence/V8-3/v83-01..08-*.png`):**
  - Python `pytest tests/`: **84/84 pass (6.63s)**; `tsc --noEmit`: **0 lỗi**; Cloud Vitest (`7` files): **46/46 pass**; `npm run build`: **0 lỗi (63/63 routes)**.
  - Benchmark IPv4 thực tế: `performance` lạnh `3.237,9 ms` → ấm **`206,0 ms`**, `facets` **`53,4 ms`**.
  - Playwright Chromium E2E `J01–J07` (Desktop `1440×900` + Tablet `768×900`): **`console_errors=0`, `page_errors=0`, `http_5xx=0`**, 8 ảnh kiểm chứng trực quan tại `docs/evidence/V8-3/`.
- **Hạng mục chờ Owner:** Nghiệm thu UAT chính thức (`V83-07`), cấu hình AI Provider Key tại `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` vẫn giữ Read-Only `BLOCKED_EXTERNAL`).

## 2026-12-14 · V8.2 Unified UX, Recharts Dual-Axis Trends, Side-Drawer Ads Detail & 120s Snapshot Cache · REVIEW

- Nền `dc3e509` (V8.1). Thực hiện trọn vẹn 4 quyết định UX/Hiệu năng đã được Owner phê duyệt trực tiếp ([ADR-0016](../adr/0016-v82-unified-ux-recharts-and-snapshot-cache.md)):
  1. **Gom gọn nút bấm & giữ nguyên 5 khối kinh doanh + 4 khối Ads cuối trên Tổng quan:** Gộp toàn bộ tùy chỉnh từng khối vào 1 nút `⚙ Tùy chỉnh` duy nhất; xóa sạch nút thừa/trùng lặp; tích hợp lọc toàn trang từ 1 thanh lọc duy nhất.
  2. **Biểu đồ xu hướng Recharts chuẩn phân tích (`components/v5/business-trend.tsx`):** Cài đặt `recharts` (MIT), hỗ trợ **Dual-Axis Combo** (Cột Chi tiêu/Thực thu trục trái + Đường PL/tỷ lệ trục phải, nhãn trục gọn tiếng Việt `25 Tr`, `100 Tr`, `220%`), vùng ngưỡng KPI (`ReferenceArea`/`ReferenceLine`: PL 28–30%, Giá C2B 70k–90k, Giá C3 180k–200k), Tooltip nổi gắn màu KPI + biến động kỳ trước, thanh thu phóng `Brush`, **Đa chuỗi**, **Small Multiples đồng bộ (`syncId`)**, và **Chuẩn hóa (% mốc đầu kỳ)**.
  3. **Hệ thống Bộ lọc Hợp nhất (`components/v5/unified-filter-bar.tsx`) + Backend Snapshot Cache 120s & Cascading Facets (`apps/web/v81_performance.py`):**
     - 1 thanh lọc dính chung xuyên suốt Tổng quan, Báo cáo kinh doanh và Quảng cáo: Ngày + So sánh + các Pill đa chọn có tìm kiếm & `count` sống + **Lọc nhanh 1 chạm theo màu KPI** (`Mọi KPI | Vượt ngưỡng | Theo dõi | Đạt`) + **Ngăn trượt phải `Bộ lọc nâng cao`** (`createPortal`, `z-index: 120`) cho điều kiện `VÀ / HOẶC` trên thuộc tính nguồn và chỉ số sau tổng hợp.
     - **Snapshot Cache 120s** (single-flight lock, tự động invalidate khi đồng bộ hoặc thay đổi KPI/mapping) + **Cascading Facets API (`view="facets"`)** kèm **Conflict Auto-Guard** kiểm chứng phân tầng từ trên xuống (`platform → account → product → market → source → marketer → sale → page → campaign → adset → ad`).
     - Benchmark thực tế (IPv4 trực tiếp): `performance` ấm đạt **`225,3 ms`** (nhanh gấp ~25–30× so với truy vấn lạnh `5,78 s`); `facets` + Conflict Auto-Guard đạt **`38,7 ms`**.
  4. **Ngăn trượt phải `Chi tiết quảng cáo` & hợp nhất Tab BI:**
     - Tích chọn 1+ dòng trên Tổng quan / BI mở **Ngăn trượt phải `Chi tiết quảng cáo`** (`components/v5/ads-detail-drawer.tsx`, `min(1080px, 92vw)`, `createPortal`, đóng bằng `Esc`) thay vì chèn bảng khổng lồ vào giữa trang.
     - Hợp nhất **`Cohort D1–D30`** và **`Doanh thu 3 góc nhìn`** thành 2 tab đồng bộ ngay trong `Báo cáo kinh doanh` (`/dashboard/marcom/bi`), giữ đúng ngữ nghĩa chưa đủ ngày (`Chưa đủ D1/D7/D14/D30`) và tách riêng doanh thu chưa gán Ads (`337.663.268 đ = 273.277.100 đ xác thực + 64.386.168 đ chưa gán`, độ lệch `0 đ`).
- **Kiểm thử & Bằng chứng trực quan (`docs/evidence/V8-2/v82-01..08-*.png`):**
  - Python `pytest tests/`: **81/81 pass (6.79s)**; `tsc --noEmit`: **0 lỗi**; Cloud Vitest (`7` files): **46/46 pass**; `npm run build`: **0 lỗi (63/63 routes)**.
  - Live runtime đang chạy tại `http://localhost:3110` + `http://127.0.0.1:4173/healthz` + scheduler 60s.
  - Playwright Chromium có đăng nhập thật (Desktop `1440x900` + Tablet `768x900`): **`console_errors=0`, `page_errors=0`, `http_5xx=0`**, xác minh đủ 8 ảnh chụp trực quan (`Overview`, `Recharts Dual-Axis Trend`, `Ads Side Drawer 50 rows`, `BI Workspace`, `Advanced Filter Drawer`, `Cohort D1–D30`, `Doanh thu 3 góc nhìn`, `Overview Tablet`).
- **Hạng mục chờ Owner:** Nghiệm thu UAT chính thức (`V82-01`/`V81-01`/`V8-07`), kích hoạt AI Provider Key trong `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` vẫn giữ Read-Only `BLOCKED_EXTERNAL`).

## 2026-12-14 · V8.1 Business Reporting & Analytics Workspace · REVIEW

- Nền `a5418ac` (V8.0). Hoàn thiện toàn diện Master Instruction V8.1; bằng chứng QA trước đó ở [V8-1-review.md](../evidence/V8-1-review.md), [ADR-0015](../adr/0015-v81-business-reporting-and-kpi-evidence.md).
- **Runtime thật (local):** Portal `http://localhost:3110`, Data Engine `http://127.0.0.1:4173/healthz`, volume `marcom-engine-pgdata`, scheduler chạy nền 60s. Backup trước khi đổi schema: `pg_dump` 76,06 MB (`scratch/backups/marcom-engine-db-pre-v81-20261214.sql`). Đã áp dụng migration cộng thêm `20261212000100_v81_kpi_policy_bands.sql` (`kpi_targets.warning_max`), không mất dữ liệu.
- **Tối ưu & sửa lỗi live đã xác minh:**
  1. **Phân loại Ads 100% (519/519 Ads live) & dọn `ad_tracking_map`:** `classify_ad_hierarchy` (`Ad → Ad Set/Ad Group → Campaign`) phân loại đủ 519/519 Ads Meta+TikTok (10 cặp Marketer–Page: `xuandt`/`nhannv`/`datkh`); đã chuẩn hóa 362 bản ghi `mess`/`messs`/`kaiwa1` còn sót trong `ad_tracking_map` (`0` bản ghi lỗi / `2.648` bản ghi, giữ nguyên `ad_id` và mapping thủ công).
  2. **Độ phủ đồng bộ thực tế & KPI màu điều kiện (Xanh/Vàng/Đỏ):** `v81_performance.py` đọc `v_live_sync_ledger` (`meta` & `tiktok` đều `succeeded` đủ cửa sổ `2026-11-15..2026-12-14`), khôi phục chính xác Chi tiêu tổng (`224.907.562 ₫`), Học phí thực thu (`1.129.152.036 ₫`), `PL 27,58%` (**Đạt**), `Giá C2B 76.162 ₫` (**Theo dõi**), `Giá C3 197.982 ₫` (**Theo dõi**), C1 (`3.505.162` theo ADR-0013), C2 (`31.929`), C3 (`1.136`), L8 (`55`). Meta Ads xanh, TikTok Ads đỏ (`PL 35,4%`, `Giá C3 261.956 ₫`), từng Page (`P130 23,26%` xanh, `P119 30,11%` đỏ, `P122 43,67%` đỏ) khớp 100% tới từng đồng.
  3. **Giao diện, Styling & User Flow chuẩn chỉ:** Nâng cấp thẻ KPI Tài chính nổi bật + chú giải màu KPI (`● Đạt · ● Theo dõi · ● Vượt ngưỡng`), Popover thả nổi không đẩy lệch layout (`Chọn chỉ số`, `Phân nhóm`, `Lưu hoặc xuất`), bảng có sticky header/footer + highlight hover & dòng đang chọn, vừa khít cả 9 cột Kênh trên 1440px không cắt cột `PL`; tích hợp `Chi tiết quảng cáo` nội tuyến (huy hiệu `Đang lọc: xuandt` + nút `Bỏ chọn ×` + 1 thanh tìm kiếm/thao tác thống nhất, tải 50 Ads live ngay trong trang); thanh 9 **Mẫu báo cáo nhanh** 1 chạm trong BI Workspace; chế độ **Chuẩn hóa (% mốc đầu kỳ)** + legend bật/tắt chuỗi trên biểu đồ xu hướng; bảo tồn nguyên vẹn 4 khối cuối Overview (`So sánh Meta Ads & TikTok Ads`, `Hiệu quả theo tài khoản`, `Chiến dịch chi tiêu cao nhất`, `Quảng cáo nổi bật`).
- **Kiểm thử & Bằng chứng trực quan (`docs/evidence/V8-1/v81-01..05-*.png`):**
  - Python `pytest tests/`: **80/80 pass (6.87s)**; `tsc --noEmit`: **0 lỗi**; Cloud Vitest (`7` files): **46/46 pass**; `npm run build`: **0 lỗi**.
  - Live XLSX export (`POST /api/marcom/v6/bi`): HTTP `200` (`4.152 bytes`), chứa đủ 3 mã màu KPI (`FFE5F4EA`, `FFFFF3CD`, `FFFDE8E7`) & sheet trạng thái KPI.
  - Playwright Chromium có đăng nhập thật (Desktop `1440x900` + Tablet `768x900`): **`console_errors=0`, `page_errors=0`, `http_5xx=0`**, xác minh Overview (`GOOD=12, WARNING=6, BAD=5`), `xuandt` drill-down 50 Ads nội tuyến, BI Preset `Hiệu quả Page` (`GOOD=6, BAD=2`), Bộ lọc đa trường (`Kênh · TikTok Ads ×`), và Biểu đồ chuẩn hóa.
- **Hạng mục chờ Owner:** Nghiệm thu UAT chính thức (`V81-01`/`V8-07`), xác nhận danh mục tên hiển thị Page / mẫu số ARPU mặc định nếu muốn đổi, kích hoạt AI Provider Key trong `/dashboard/marcom/settings`, và cấp quyền ghi Ads (`V7-07` vẫn giữ Read-Only `BLOCKED_EXTERNAL`).

## 2026-12-12 · V81-01 · IN_PROGRESS (lịch sử)

- Tiếp nối working tree V8.1 của phiên Codex `Inspect MarCom OS workspace`; xem [V8-1-review.md](../evidence/V8-1-review.md). Full Cloud Vitest với URL fixture và `ADPORT_RUN_DATABASE_TESTS=0` đạt **1114 passed, 187 skipped, 0 failed / 170 files** sau khi sửa đường dẫn PDF.js trên Windows. SQL KPI pass trên PostgreSQL cô lập kèm rollback. Staging VPS `/srv/marcom-os` & `https://marcom.os.losa247.vn` đã dựng thành công.

## 2026-12-09 V8.0 Production Data Integrity & Product Experience (`MARCOM V8` · Real-Data-Only · Live Google Sheets `SERIAL_NUMBER` · Owner-Controlled AI Hub · Vietnamese UX)

- **Authoritative ADR:** [ADR-0014](../adr/0014-v8-production-real-data-and-owner-ai-hub.md) — `V8-01..V8-06` PASS, `V8-07` `REVIEW` (awaiting formal Owner UAT sign-off).
- **Production Real-Data-Only & Backup (`V8-01`):**
  - Created recoverable `pg_dump` backup (`79.47 MB`) prior to cleanup; removed `1` V6.1 test rule, `4` test recommendations, `2` test actions and revoked `8` legacy seeded fixture `platform_connections` while preserving 100% of live Meta/TikTok facts and real EDURA records intact.
- **Live Google Sheets `SERIAL_NUMBER` Sync, Master Dictionaries & Exact Reconciliation (`V8-02`, `V8-03`):**
  - Switched `apps/adport/apps/cloud/lib/cloud/google-sheets-vault.ts` to `dateTimeRenderOption=SERIAL_NUMBER`, eliminating `MM/DD`↔`DD/MM` inversion, duplicate payment keys, and future payment dates, and restoring live `C2B` (`2,592` buckets / `8,673` messages).
  - Updated `apps/web/v6_sheets_connector.py` & `v6_bi_engine.py` with canonical Sale (`36` clean labels) and Marketer (`13` clean labels) dictionaries rejecting 9-digit VLOOKUP customer IDs, `Total` summary rows, and channel/noise tokens (`mess`, `sale`, `x`). Verified exact live reconciliation: `xuandt` Kaiwa `10` txns = `56,705,500 VND` (`0 VND` variance), `JLPT` `22` txns = `107,777,210 VND` (`0 VND` variance), `future_pay = 0`.
  - Added partial prior-period comparison guard (`v5_reporting.py`: hides misleading `%` deltas when `priorDays < 50%`), unexecuted-action guard in `v7_workspace_engine.py` (never computes D1/D3/D7 on `blocked_read_only` actions), and `C1 (Reach)` (`reach` / `reach_daily_sum`) across Overview KPI strip, Ads Explorer, presets, and exports per [ADR-0013](../adr/0013-reach-daily-sum.md).
- **Owner-Controlled Multi-Provider AI Hub & Consolidated Vietnamese UX (`V8-04`, `V8-05`, `V8-06`):**
  - Built `apps/adport/apps/cloud/lib/cloud/ai-provider-hub.ts` (AES-256-GCM vault `.marcom-vault/ai-providers.enc.json`, `openai`, `anthropic`, `gemini`, `openrouter`, `openai_compatible`, SSRF URL validation, zero auto-activated env keys, real 3-step `Auth + Completion + Tool Calling` verification, per-task routing, optional explicit fallback) + rebuilt `/dashboard/marcom/settings`.
  - Consolidated 8-item Vietnamese navigation (`Dữ liệu & Kết nối`), replaced `ForkLab Owner` with `Chủ sở hữu nội bộ`, added safe `<MarkdownView />` renderer, compacted Overview & BI filters (`Bộ lọc nâng cao` popover + Active Filter Chips), and upgraded Split/Expanded `MarCom Copilot` (`global-copilot.tsx`) with truthful `not_configured` / `provider_error` reporting.
- **Verification Summary (`V8-07`):**
  - Python `pytest` (`test_v5_reporting.py`, `test_v6_business_intelligence.py`): **13/13 PASS**; `tsc --noEmit`: **0 errors**; Cloud Vitest (`6` files): **27/27 PASS**; `next build`: **clean**; live runtime (`http://localhost:3110` + `http://127.0.0.1:4173/healthz`) + `verify_v80_uat.py` Playwright Chromium Desktop & Tablet E2E: **0 console errors, 0 page errors, 0 HTTP 5xx**, screenshots visually inspected in `docs/evidence/V8-001/v8-01..07-*.png`.

## 2026-12-09 · MARCOM-UX-UAT-02 · REVIEW

- Chi tiêu, C1 (Reach) và C2 (Click) là cột cố định của bảng hiệu suất. Đã bổ sung C1 vào KPI, bảo toàn qua preset và Copilot, Việt hóa các nhãn chính và đưa bộ ba lên trước các cột tùy chọn.
- Build `EJwyme-0WNtszgQ3-2k3W` đã chạy tại 3110/4173. Chromium fixture desktop/tablet, Python 13/13 và Vitest 19/19 đạt. Browser UAT có đăng nhập vẫn mở. [Bằng chứng kiểm thử](../evidence/MARCOM-UX-UAT-02.md)

## 2026-12-09 · MARCOM-UX-UAT-01

- Rebuild cục bộ đã nạp bản Reach và Trung tâm tối ưu. Build `N7DxLTsgWzKMwAYtIRpQ9` từ `npm.cmd run cloud:build` thành công (63/63 bước sinh trang). Portal và Data Engine đã khởi động lại trên 3110/4173. `/login`, `/healthz` và 12/12 tệp JS/CSS trả 200. Các trang bảo vệ trả 307 khi chưa đăng nhập. Python 13/13 và Vitest 12/12. Cùng volume `marcom-engine-pgdata`, 5.117 dòng Ads live, 38.322 contacts và 13.046 payments trước và sau. Không có migration chờ áp dụng. Browser UAT vẫn ở REVIEW.

- Reach cộng theo ngày đã dùng chung cho các bảng hiệu suất, preset và xuất báo cáo. Trung tâm tối ưu mở đúng chiến dịch và không điền sẵn mức đổi ngân sách.
- Tiếng Việt, preview media, đối soát Hook %, bố cục responsive và luồng Trung tâm tối ưu còn ở REVIEW. PostgreSQL và kiểm thử cục bộ đã được đối chiếu. Browser UAT cho bản sửa đang chờ phiên đăng nhập hợp lệ. [Bằng chứng kiểm tra](../evidence/MARCOM-UX-UAT-01.md)

## 2026-12-09 V7.0 AI-Native Marketing Workspace (`MARCOM AI WORKSPACE V7` · Vietnamese-First · Embedded Copilot · Sub-Second SQL Perf)

- **Authoritative ADR & Scope Freeze:**
  - Authored [ADR-0012](../adr/0012-v7-ai-native-vietnamese-workspace-and-scope-freeze.md) establishing `V7-01..V7-09` as the active product target for **Meta Ads + TikTok Ads + 2 EDURA Google Sheets sources** (single internal Owner) and transitioning unrelated legacy Commerce/POS/Enterprise SaaS goals (`G06`, `G09`, `G12`, `G17`–`G22`) to `DEFERRED_OWNER` in [GOAL_REGISTER](../north-star/GOAL_REGISTER.md) without removing prior code or evidence.
- **SQL Performance Optimization & Persistent V7 Schema (`20261209000200_v7_ai_workspace_and_perf.sql` — Verified Live):**
  - Applied cleanly onto persistent PostgreSQL (`marcom-engine-pgdata`) preserving 100% of V5 live Meta/TikTok facts and V6.1 EDURA data (`10` V7 composite indexes, `2` new tables `ai_briefings` & `budget_plans`, `38,265` contacts, `13,038` payments).
  - Added RLS-checked SQL aggregation RPCs (`v7_query_attribution_coverage`, `v7_query_bi_summary`) + indexed date-window enrichment in `v6_bi_engine.py`, achieving dramatic verified Cold vs Warm speedups against the `13.07s` V6.1 cold baseline:
    - **Attribution Coverage (`38k` contacts + `13k` payments):** **`0.187s` Cold / `0.166s` Warm** (**70x cold speedup**), `balanced: true`, `Delta = 0 đ`, multi-dimensional breakdowns (`byPlatform`, `byProduct`, `byMarket`, `byMarketer`, `byCohortMonth`).
    - **BI Executive Overview (`postgres_rpc_v7`):** **`0.174s` Cold / `0.163s` Warm** (**75x cold speedup**).
    - **Multi-Layer Optimization Diagnosis:** **`0.56s` Cold** (down from `17.01s`, **30x speedup**).
    - **Budget Allocation Planner:** **`0.47s`**; **Proactive Daily Briefing (persisted):** **`0.27s`**; **Post-Action Evaluation (D1/D3/D7):** **`0.43s`**.
- **Vietnamese-First UX, Global Analysis Context & Embedded Context-Aware Copilot:**
  - Implemented shared Vietnamese-first localization (`lib/i18n/vi.ts`, default `vi` + `VI/EN` toggle), 3-group Vietnamese sidebar (`Không gian làm việc`, `Tối ưu hiệu suất`, `Quản lý dữ liệu`), and shared `GlobalAnalysisProvider` (`lib/cloud/analysis-context.tsx`) persisting filters/dates/selection across pages with 1-click Undo history.
  - Built persistent collapsible right-side **MarCom Copilot** (`Ctrl+K`, `components/v7/global-copilot.tsx`) + inline `<AskAiButton>` across Overview, Ads Explorer, Creatives, BI Hub, Optimization Workspace, and Data Sources, plus configurable fast/reasoning model tiers (`lib/cloud/ai-settings-store.ts`, `/dashboard/marcom/settings`).
  - Upgraded `lib/cloud/v6-ai-agent.ts` to 18 validated tools (12 read-only business tools + `query_optimization_diagnosis`, `query_budget_plan`, `ui_set_filters`, `ui_set_columns`, `ui_navigate`, `ui_draft_rule`, `ui_preview_action` with schema allowlists & zero raw PII). **Verified live against OpenAI `gpt-4o-mini`:** HTTP 200, `llmMode: "live_llm_tool_calling"`, `8,965` tokens (`\$0.001599`), `3` tool calls, emitted `2` validated reversible UI actions (`ui_set_filters` + `ui_set_columns`) + grounded Vietnamese Kaiwa revenue summary.
- **Unified 8-Step Optimization Decision Workspace (`apps/web/v7_workspace_engine.py` + `optimization-client.tsx`):**
  - Rebuilt Optimization Center around the 8-step decision bar (`1. Quan sát → 8. Học hỏi`) with Data Readiness badge, Kill Switch, Proactive Daily Briefing (deterministic in headless scheduler, max 1/day, zero LLM calls per tick), Multi-Layer Decision Queue (separating Performance Signal vs Data Confidence + peer-group baselines), AND/OR Rules + Copilot NL drafting, Budget Allocation Planner (no constant-ROAS fabrication), Semi-Auto Action Preview (strict read-only default), and Post-Action Evaluation (D1/D3/D7 vs 7d baseline with observational caveats).
- **Verification & Visual Evidence (`docs/evidence/V7-001/`):**
  - Python V5/V6/V7 unit suite (`tests/test_v6_business_intelligence.py`, `tests/test_v5_reporting.py`): **11/11 PASS (0.017s)**; Cloud Vitest: **9/9 PASS**; `tsc --noEmit`: **0 errors**; `next build`: **63/63 routes**.
  - **Authenticated Playwright Chromium E2E** across Overview, Ads Explorer + Global Copilot panel, BI Hub, Optimization Workspace (Queue/Budget/Actions D1-D3-D7), Data Sources Attribution Readiness, Settings AI Config, and Tablet (`768x900`) viewport: **0 console errors, 0 page errors, 0 HTTP 5xx**, with `7` visually inspected screenshots saved in `docs/evidence/V7-001/v7-01..07-*.png`.
  - **Honest Remaining External Gates:** Live Google Sheets API polling (`LIVE_SHEET_VERIFIED`) awaits Owner Service Account JSON + Sheet URLs in `/dashboard/marcom/sources`; live Meta/TikTok ad writes (`V7-07`) remain `DISABLED` pending explicit Owner write authorization; formal Owner UAT (`V7-09`) remains `REVIEW`.

## 2026-12-08 V6.1 Live Business Intelligence & Optimization Completion (`MARCOM PERFORMANCE & OPTIMIZATION V6.1`)

- **Runtime, Persistent Database & Migration Verification (`marcom-engine-pgdata`):**
  - Started the unified product via `python -B scripts/start_product.py` (`Data Engine` `127.0.0.1:4173` + `Cloud Portal` `localhost:3110` + headless 60s background scheduler).
  - Verified directly in `marcom-engine-db` that migration `20261209000100_v6_business_intelligence.sql` is applied (`9` V6 tables active alongside V5 tables) while preserving 100% of existing V5 live advertising data intact: **Meta (`live`)**: `6` accounts, `8` campaigns, `9` ad sets, `9` ads, `806` daily rows; **TikTok (`live`)**: `8` accounts, `250` campaigns, `388` ad groups, `466` ads, `466` creatives, `3,940` daily rows.
- **Full-History Real EDURA Workbook Ingestion, Exact Reconciliation & Tracking Coverage (`REAL_XLSX_VERIFIED` · `BUSINESS_RECONCILED`):**
  - Fixed PostgreSQL `21000` (`ON CONFLICT DO UPDATE` duplicate batch keys) in `apps/web/v6_sheets_connector.py` across all 6 ingested tables, fixed payment-period filtering in `apps/web/v6_bi_engine.py`, and upgraded `fetch_paginated` (10,000-row batching) + single-flight 300s write-invalidated V6 cache (dropping warm BI latency from `24.2s` to `0.279s`).
  - Ingested full history of both real EDURA workbooks into persistent PostgreSQL with zero raw customer PII stored: **`38,265` deduplicated contacts** (`MKT: 38,253`, `SALE: 26,848` merged), **`13,038` payment rows** (`7,115` authoritative), **`9,616` C2B message buckets**, **`2,220` tracking keys**.
  - **Exact Financial Reconciliation (DB → API):**
    - `xuandt` Kaiwa (`2026-12-01..2026-12-07`, `SALE:L8new`): **`56,705,500 VND` (`10` txns, `10` unique payers)** — `0 VND` variance.
    - `JLPT` (`2026-12-01..2026-12-08`, `MKT:L8_JLPT`): **`107,777,210 VND` (`22` txns, `19` unique payers)** — `0 VND` variance.
  - **Tracking & Payment Allocation Coverage (`query_v6_mapping_coverage`):** `2,220` tracking codes (`62` exact/confirmed, `13` ambiguous/suggested, `2,145` unmapped); `38,265` MKT C3 contacts (`3,211` mapped verified, `91` ambiguous, `34,963` unmapped); `7,115` authoritative payments (`41,895,900,113 VND` total) = `2,052,485,627 VND` (`384` txns) allocated to verified ads + `49,079,600 VND` (`9` txns) **held back in ambiguous bucket (never allocated to ads)** + `39,794,334,886 VND` (`6,722` txns) unallocated → **`reconciliationDelta = 0.0 VND` (`balanced: true`)**.
  - **Ads Explorer Full Business Funnel Enrichment (27 Metrics):** Live TikTok campaigns joined directly with real EDURA tuition revenue (e.g., campaign `1879733006743697`: Spend `23,340,584 VND`, `202` C3, Cost/C3 `115,547 VND`, `60` L4, `14` L8, Collected Tuition `109,394,000 VND`, Business ROAS `4.69x`).
- **Headless Background Sync, Scheduled Rule Engine, Real LLM Agent & Semi-Auto Guardrails:**
  - Extended `POST /api/marcom/mcp/scheduler/tick` to run headless Meta/TikTok sync, due Google Sheets polling sync (`1–5 min` configurable, non-destructive on error), and scheduled deterministic rule evaluation (`evaluate_scheduled_v6_rules` with KPI-relative multipliers, freshness guard, single-flight lock, and Python 3.10 fractional-second cooldown parsing). **Verified 2 consecutive headless ticks with browser closed:** Tick #1 evaluated `1` rule → created `2` persisted recommendations; Tick #2 evaluated `1` rule → created `0` recommendations (exact cooldown deduplication).
  - Implemented **Real Multi-Step LLM Tool-Calling AI Marketing Agent** (`apps/adport/apps/cloud/lib/cloud/v6-ai-agent.ts`, 12 typed read-only business tools, recursive PII redaction, prompt-injection isolation, truthful fallback badge). **Verified live against OpenAI `gpt-4o-mini`:** HTTP 200, `llmMode: "live_llm_tool_calling"`, `4,490` tokens, `piiRedacted: true`, executed 3 live tools (`query_revenue` Kaiwa `67ms`, `query_revenue` JLPT `39ms`, `query_tracking_coverage` `51ms`) returning exact live reconciled numbers.
  - Implemented **Semi-Automatic Optimization Action Preview & Guardrail Gate** (`preview_v6_ad_action` + UI panel in Optimization Center): **verified live** rejecting `adjust_budget` at `ad` level (`status: "failed"`) and holding Owner-confirmed campaign pause safely at read-only boundary (`status: "blocked_read_only"`, `live_write_enabled: false`, honest Meta read-only allowlist & TikTok 31 read-only tools capability report) logged in `public.optimization_actions`.
  - Added BI Hub Time Perspective selector, additional filters (`level`, `paymentStatus`, `timeInJapan`), and live UTF-8 BOM CSV (`695` bytes) + OOXML XLSX (`3,599` bytes) exports (`/reporting/v6/bi-export`).
- **Verification Summary:**
  - Python V6/V6.1 tests (`tests/test_v6_business_intelligence.py` 6/6) & V5 tests (`tests/test_v5_reporting.py` 4/4): **PASS**; Cloud MarCom Vitest (`v5-ads-intelligence.test.tsx`, `marcom-pages.test.tsx`, `marcom-engine-action-route.test.ts`): **9/9 PASS**; `tsc --noEmit`: **0 errors**; `next build`: **63/63 routes**.
  - **Authenticated Playwright Chromium E2E across all 5 live screens** (`Overview`, `Ads Explorer`, `Data Sources` + `Data Mapping` BALANCED coverage + `Data Quality Checks`, `BI Hub` + `Sale Performance` + `Cohort & 3-View Revenue`, `Optimization Center` + `KPI Targets` + `Semi-Auto Action Preview` + `Audit Ledger`): **5/5 HTTP 200, `0` console errors, `0` page errors, `0` HTTP 5xx**.
  - **Honest Remaining External Gates:** Live Google Sheets API polling (`LIVE_SHEET_VERIFIED` / `DURABLE_SYNC_VERIFIED` for Sheets) awaits Owner pasting Google Service Account JSON + sharing the two live Spreadsheet URLs in `/dashboard/marcom/sources`; live Meta/TikTok ad writes remain `DISABLED` pending explicit Owner write-scope authorization; formal Owner UAT (`OWNER_ACCEPTED`) remains open.

## 2026-12-08 V6.0 Marketing Performance & Ads Optimization (`MARCOM PERFORMANCE & OPTIMIZATION V6`)

- **Authoritative Directive & ADR:**
  - Authored [MASTER_INSTRUCTION_V6_0.md](../north-star/MASTER_INSTRUCTION_V6_0.md) and [ADR-0011](../adr/0011-v6-marketing-sale-bi-and-ads-optimization.md) extending V5.0 (`6e0025e`) with **Google Sheets URL Connector & Near-Realtime Sync**, **Marketing–Sale Business Intelligence (C2B/C3/L1–L8/Cohort/3-View Revenue)**, and **Monitoring + Deterministic Rule Engine/Backtesting + Read-Only AI Marketing Agent**.
- **PostgreSQL V6 Schema & PII-Minimized Connector (`EDURA_MARKETING_V1` & `EDURA_SALE_V1`):**
  - Added additive migration `supabase/migrations/20261209000100_v6_business_intelligence.sql` (`business_data_sources`, `business_contacts`, `contact_level_events`, `business_payments`, `message_events`, `ad_tracking_map`, `kpi_targets`, `data_quality_checks`, `optimization_rules`, `optimization_recommendations`, `optimization_actions`, RLS views `v_*`, atomic RPCs `ingest_v6_business_sync`, `upsert_v6_tracking_map`, `manage_v6_kpi_target`, `manage_v6_optimization`).
  - Built UI-configurable **Encrypted Google Service Account JSON Vault** (`apps/adport/apps/cloud/lib/cloud/google-sheets-vault.ts`, AES-256-GCM in `.marcom-vault/google-sheets-config.enc.json`, zero-dependency RS256 JWT token minting + Google Sheets API v4 `spreadsheets.values.batchGet`, private key never returned to browser).
  - Built zero-dependency streaming **Google Sheets & EDURA XLSX Connector** (`apps/web/v6_sheets_connector.py`): strips all customer PII (`TÊN`, `Email`, `SĐT`, `ZALO/LINE`, `LINK FB`), handles headerless/numeric-index/empty-top sheets and `1899-12-30` Excel serial guards, and performs 7-Tier Ad→Tracking matching.
- **Exact Live Reconciliation Against Real EDURA Workbooks (`Copy of 1. BC MKT TT.xlsx` & `Copy of BÁO CÁO SALE - MKT.xlsx`, cutoff `2026-09-01`):**
  - **Marketing (`EDURA_MARKETING_V1`):** `3,693` deduplicated contacts, `687` payments, `2,592` C2B daily buckets, `296` tracking keys; automatically logged `6,799` `#REF!` errors in `L8` and `3,875` `#N/A` errors in `L8_JLPT`.
  - **Sale (`EDURA_SALE_V1`):** `3,431` deduplicated contacts, `447` payments (`L8new`), `280` tracking keys; deduplicated `156` overlap IDs and kept `2,282` missing Time-in-Japan rows explicitly as `unknown`.
  - **Financial Reconciliation (Exact to the Dong):**
    - `SALE:L8new` (`2026-12-01..2026-12-07`, `xuandt`): **`10` txns = `56,705,500 VND`** (100% exact match to `HANDOFF_Marketing_Sale.md`).
    - `MKT:L8_JLPT` (`2026-12-01..2026-12-08`): **`22` txns = `107,777,210 VND`** (100% exact match to `HANDOFF_Marketing_Sale.md`).
- **V6 BI, Ads Tracking Enrichment & Optimization Center:**
  - Extended `apps/web/v6_bi_engine.py` + `apps/web/server.py` (`/reporting/v6/*`) and enriched `/reporting/v5/query` with **Business Funnel** columns (`C3`, `Giá C3`, `L2/C3`, `L4`, `Giá L4`, `L8`, `Thực thu`, `Business ROAS`, `PL %`) right inside Ads Explorer.
  - Added 3 new custom V6 pages + API routes: **Data Sources & JSON Setup** (`/dashboard/marcom/sources`), **Marketing & Sale BI Hub** (`/dashboard/marcom/bi` — Executive Funnel, Marketing Performance, Sale Performance with anti-spend-duplication, Contact Quality, Weekly Cohort D1/D7/D14/D30 Matrix, 3-View Revenue), and **Optimization & AI Center** (`/dashboard/marcom/optimization` — 6-Category Alert Center, Deterministic Rule Builder + Point-in-Time Backtesting, Read-Only AI Marketing Agent, KPI Targets & Action Ledger + `Disable All Automation` Kill Switch).
- **Verification Summary:**
  - Python unit suite (`tests/` including `tests/test_v6_business_intelligence.py` T01–T17 & backtesting): **28/28 PASS**.
  - Cloud Vitest (`v5-ads-intelligence.test.tsx`, `marcom-pages.test.tsx`, `marcom-campaigns-and-social.test.tsx`): **9/9 PASS**.
  - `npx tsc --noEmit`: **0 errors**; `npm.cmd run build`: **63/63 routes built cleanly** in 50s.
  - Note: Docker Desktop was stopped during this turn; running `python -B scripts/start_product.py` with Docker Desktop started will automatically apply `20261209000100_v6_business_intelligence.sql` onto persistent `marcom-engine-pgdata` (preserving all V5 live Meta/TikTok rows) and enable 1-click live Google Sheets / XLSX sync in UI.

## 2026-12-08 V5.0 Meta & TikTok Ads Intelligence Product (`MARCOM ADS INTELLIGENCE V1`)

- **Strategic Product Reset (Master Directive V5.0):**
  - Strictly scoped the active single-user product to **Meta Ads & TikTok Ads ONLY** (`MARCOM_INTERNAL_SINGLE_USER=1`). Frozen external platforms (Google Ads, GA4, GSC, TikTok Social/Organic, Facebook Pages, Instagram Organic, Zalo, Shopee, TikTok Shop, KiotViet, CRM, POS, Commerce, Attribution, Billing/Plans/Teams) are hidden from active navigation and Connection Center UX while preserved intact in backend code.
  - Rebuilt the custom MarCom OS Ads Intelligence frontend inside `apps/adport/apps/cloud` with custom branding (`MarCom OS · Meta & TikTok Ads`), live sync status indicator, sticky Ads Manager data tables, and exact **7-item navigation**:
    1. **Overview** (`/dashboard/marcom`) — Executive KPI strip, switchable SVG Daily Trend chart, Meta vs TikTok comparison, Account comparison, Top Campaigns, Top Ads with click-through drill-down.
    2. **Ads Explorer** (`/dashboard/marcom/explorer`) — 5 entity tabs (`Accounts`, `Campaigns`, `Ad Sets / Ad Groups`, `Ads`, `Creatives`), hierarchical drill-down breadcrumbs, multi-condition Filter Builder (`AND`/`OR`, 15 operators), searchable Column Selector with 4 built-in presets + saveable custom presets, Breakdown selector, Date presets + period comparison, server-side pagination, sticky header/column, Entity & Creative Detail Drawer, CSV & XLSX export.
    3. **Reports** (`/dashboard/marcom/reports`) — Custom Report Builder + Quick Templates + Saved Views persisted in PostgreSQL (`public.saved_reports`) + Table/Line/Bar visualizations + CSV & XLSX export.
    4. **Creatives** (`/dashboard/marcom/creatives`) — Creative Analytics Grid & Table views, format/platform/account/date filters, honest placeholder when upstream omits preview media, and Side-by-Side Creative Comparison (up to 4 creatives).
    5. **Connections** (`/dashboard/connections`) — Scoped strictly to Meta Ads & TikTok Ads with both live Official MCP connections preserved untouched.
    6. **Data Sync** (`/dashboard/marcom/sync`) — Per-platform & per-account coverage matrix, Sync All / Meta / TikTok / Account actions, 7D/30D/90D/Custom backfill, background schedule cadence (`15m/60m/6h/Manual`), and PostgreSQL Sync Ledger.
    7. **Settings** (`/dashboard/marcom/settings`) — Minimal internal single-user workspace & accuracy rules (no SaaS bloat).
- **Additive PostgreSQL Schema & Unified Reporting/Export Engine:**
  - Applied additive migration `supabase/migrations/20261208000100_v5_ads_intelligence.sql` (`ad_entities`, `ad_fact_daily` with `extra_metrics jsonb`, `ad_breakdown_daily`, `saved_reports`, RLS-enforced views `v_ad_*`, atomic RPCs `ingest_v5_ads_sync`, `upsert_saved_report`, `delete_saved_report`) onto persistent `marcom-engine-pgdata` with zero data loss.
  - Added unified Python query & export engine (`apps/web/v5_reporting.py` mounted at `/reporting/v5/*` + authenticated Cloud proxies `/api/marcom/v5/*`): recomputes all ratios (`CTR`, `CPC`, `CPM`, `CPA`, `CVR`, `ROAS`, `Hook Rate`, `Hold Rate`) from summed numerators/denominators; protects non-additive `Reach`/`Frequency` (`null` on multi-grain rollups); separates `null` (`—`) from `0`; flags multi-currency rollups as `MIXED`; exports ALL matching rows as UTF-8 BOM CSV or pure-stdlib multi-sheet OOXML `.xlsx` (`Report Data` + `Report Metadata`).
- **Live V5.0 Full-Hierarchy Sync Verified in PostgreSQL (`2026-11-08 → 2026-12-08`):**
  - **Meta Ads Official MCP (System User):** `6` enabled accounts (`8` discovered), `8` campaigns, `9` ad sets, `9` ads; real daily facts: `17` acct/day, `244` camp/day, `266` adset/day, `269` ad/day; extended live metrics captured (`3_second_video_plays` = `3,679`, `post_reaction` = `11`).
  - **TikTok Business Official MCP (OAuth PKCE/DCR):** `8` accounts (`7` enabled, `5` active), `250` campaigns, `388` ad groups, `466` ads, `466` creatives; real daily facts: `137` acct/day, `982` camp/day, `1,267` adset/day, `1,564` ad/day + `127` `placement` breakdown rows.
  - **Data Coverage Matrix:** [V5_DATA_COVERAGE.md](../integrations/V5_DATA_COVERAGE.md).
- **Verification Summary:**
  - Python unit suite (`tests/`): **25/25 passed** (including `tests/test_v5_reporting.py`).
  - Cloud Vitest (`v5-ads-intelligence.test.tsx`, `marcom-pages.test.tsx`, `marcom-campaigns-and-social.test.tsx`): **8/8 passed**.
  - `npx tsc --noEmit`: **0 errors**; `npm.cmd run build`: **60/60 routes built cleanly**.
  - Live Saved Reports PostgreSQL CRUD roundtrip & live 32,396-byte `.xlsx` export verified; live authenticated Chromium E2E verified across all 7 V5.0 pages with 0 console/page/500 errors.
  - **Gate status:** **`MARCOM ADS INTELLIGENCE V1`** is `REVIEW` (technically complete and live-verified; awaiting Owner UAT sign-off). Broad multi-platform North Star release gate remains `NO-GO` by V5.0 scope freeze.

## 2026-12-07 V4.2 Durable Live PostgreSQL Sync, Headless Scheduler & Live Meta + TikTok Official MCP

- **Durable PostgreSQL Persistence & Restart Recovery (Workstream A — Verified):**
  - Added canonical additive migration `supabase/migrations/20261207000100_live_sync_and_social.sql` (`ad_campaign_daily`, `ad_entity_performance`, `social_profiles`, `social_posts`, `v_provider_campaign_daily`, `v_provider_entity_performance`, `v_social_profiles`, `v_social_posts`, `v_live_sync_ledger`, and atomic idempotent `public.ingest_live_mcp_sync` RPC enforcing one authoritative live source per `(tenant_id, provider, asset_id, 'live')`).
  - Upgraded `scripts/local_dashboard.py` with `--persistent` mode (`marcom-engine-pgdata` named Docker volume + migration tracker, default in `scripts/start_product.py`) while keeping `--test` 100% disposable. **Restart recovery verified:** stopped and restarted `start_product.py` cleanly; all live TikTok & Meta PostgreSQL rows survived intact with zero data loss.
- **Headless Background Sync Scheduler (Verified):**
  - Added Bearer-authenticated `POST /api/marcom/mcp/scheduler/tick` (`timingSafeEqual` on `MARCOM_REPORTING_TOKEN`, no browser session required) invoked by a real background scheduler thread inside `scripts/start_product.py`.
  - **Verified headless (browser closed, Owner logged out):** Cycle #1 automatically persisted live TikTok Business (`127` advertiser/day rows, `923` campaign/day rows, `238` active spending campaigns out of `6,307` platform campaigns, `163` ad groups, `163` ads) and TikTok Social (`1` profile, `3` organic posts) into PostgreSQL; Cycle #2 & post-restart Cycle #1 respected `nextSyncDueAt` freshness & error backoff without duplicate spend.
- **Live Meta Ads Official MCP + Connect-Platform Audit Fixes (Workstream B — Verified Live):**
  - Audited full connect-platform pipeline and resolved 5 concrete defects: (1) Meta `ads_get_ad_accounts` & `ads_get_ad_entities` live contract (`client_conversation_id`, `scheduled_task_run`, `fields: [...]`, JSON-stringified `ad_entities`, `{ value, unit }` `amount_spent`, `is_ads_mcp_enabled`/`is_queryable` filtering, `timezone_name` enrichment); (2) defense-in-depth read-only allowlist (`ALLOWED_LIVE_MCP_READ_TOOLS` + `readOnlyHint !== false`) across Meta's 116 exposed tools; (3) reconnect deduplication (`findReusableMcpConnectionId`) preserving history/schedule; (4) `ensureFreshAccessToken` on `Test health`; (5) 15-minute error backoff on scheduler failures.
  - **Live Meta Official MCP (System User Token — `EDA90` active out of 6 enabled / 8 discovered accounts):** synced and persisted into PostgreSQL (`16` advertiser/day rows, `210` campaign/day rows, `7` campaigns, `7` ad sets, `7` ads — exact reconciled live spend **`1,250,267 VND`**, `17,165` impressions, `354` clicks, `254` platform conversions).
- **Live TikTok Social Organic Analytics (Workstream C — Verified Live):**
  - `/dashboard/marcom/social` now displays **`● Verified live (PostgreSQL)`** profile (`Pham Dinh Hai @phamhaaii`) and **3 organic posts** with real publish dates (`2025-03-01`, `2024-02-26`, `2024-02-19`), views (`485`, `391`, `500`), reach (`441`, `275`, `359`), likes, comments, shares, favorites, average watch time (`6.5s`, `5.6s`, `7.1s`), and full watch rate (`0.4%`, `6.0%`, `15.1%`). Ungranted scopes remain `Unknown`; organic metrics remain strictly separated from paid Ads spend.
- **Core Marketing Functions Completed (PostgreSQL-Backed):**
  - **Campaign Explorer (`/dashboard/marcom/campaigns`):** `● Verified live (PostgreSQL)` Cross-Platform Comparison (**Meta Ads `1,250,267 VND` vs TikTok Ads `186,172,812 VND` = exact `187,423,079 VND` total**), Daily Spend & Conversions SVG chart, Account Breakdown, Campaigns / Ad Groups / Ads & Creatives tabs, prior-period comparison, explicit missing-source coverage notice (`Google Ads` reported as `Unknown`), Durable Sync Ledger (`5` jobs), and authenticated CSV Export (`GET /api/marcom/advertising/export`, HTTP 200 `text/csv`, `389` lines).
  - **Overview (`/dashboard/marcom`):** Live Advertising Overview 30D + Daily Spend Chart + Account pills + existing Business Overview & Claude Ads diagnostics.
- **Status breakdown (truthful gates):**
  - TikTok Business Official MCP: `Live authorized` · `Live read verified` · `Durable historical sync verified` · `Background scheduled sync verified` (pending Owner acceptance).
  - TikTok Social Official MCP: `Live authorized` · `Live read verified` · `Durable historical sync verified` · `Background scheduled sync verified` (pending Owner acceptance).
  - Meta Ads Official MCP (System User): `Live authorized` · `Live read verified` · `Durable historical sync verified` (multi-cycle background sync & Owner acceptance pending).
  - Google Ads, Shopee, TikTok Shop, KiotViet: `FIXTURE_VERIFIED`; all provider writes remain `DISABLED`. **Release gate remains NO-GO** pending Commerce live reads, multi-cycle 60m soak, security audit, and Owner UAT.

## 2026-12-07 V4.0/V4.1 internal single-user product & live TikTok Official MCP auto-sync (`f038569`)

- **Operating mode:** Internal single-user product first (`MARCOM_INTERNAL_SINGLE_USER=1` default via `npm.cmd run product:start` / `scripts/start_product.py`). Adport Cloud (`http://localhost:3110`) is the sole User Portal; MarCom Data Engine (`http://127.0.0.1:4173`) runs internally behind server-side Bearer reporting/action bridges.
- **UI & Connection Architecture (V4.1):**
  - Replaced legacy mixed connection panels with a 3-tab SaaS **Connections Hub** (`/dashboard/connections`: `Active connections`, `Platform catalog`, `Fixture & Data Engine`), `+ Connect platform` 3-step modal separating **Platform/Product Family → Integration/Runtime → Authentication Profile**, real official color brand SVG logos (`components/logos.tsx`), and **Google Inter + JetBrains Mono** typography.
  - Added dedicated **Campaign Explorer** (`/dashboard/marcom/campaigns`) and **Social Analytics** (`/dashboard/marcom/social`), simplified single-user sidebar, AES-256-GCM encrypted server-side MCP vault (`.marcom-vault/mcp-connections.enc.json`, gitignored), and direct encrypted token onboarding (`POST /api/connections/[provider]/direct`).
- **First LIVE Authorized Platform Reads & Auto-Sync (Read-Only):**
  - **TikTok Business Official MCP** (`tt-ads-mcp-layer v4.0.0`, OAuth 2.0 + S256 PKCE + Dynamic Client Registration + RFC 8707 `resource`): live connected with **31 read-only tools**, **8 authorized advertiser accounts** (`7` `STATUS_ENABLE`, `5` active with spend). Auto-synced last 30 days (`2026-11-08 → 2026-12-07`) across all enabled accounts in batched chunks of 5: **185,465,746 VND spend**, **5,241,876 impressions**, **27,165 clicks** (`0.52%` CTR), **2,632 platform conversions** (`70,466 VND` avg CPA), and **100 synced campaign rows** (top 40 rendered in Campaign Explorer, KPIs surfaced on Connections, Campaign Explorer, and Overview with strict `● Verified live` provenance separate from `Provider fixture` rows).
  - **TikTok Social Official MCP** (OAuth 2.0 + S256 PKCE + DCR): live connected with **23 read-only tools**, discovered organic profile and synced **3 live organic posts** (`account_user_post_list_get`), separated from paid Ads metrics.
  - **Automatic Sync Mechanism:** immediate auto-sync on OAuth/token connect (`oauth/callback` & `POST /api/marcom/mcp/connections`), single-flight stale-while-revalidate refresh (`auto_sync_if_due`, configurable `15m / 60m / 6h / manual`), automatic exponential-backoff retry on TikTok QPS `40100`, and strict 365-day custom range validation + `7D / 30D / 90D / Lifetime / Custom` presets.
- **Verification:** `npx vitest run test/v41-connection-center-mcp.test.tsx` **4/4 passed**; full Cloud Vitest **1,207 passed / 155 files** (4 pre-existing upstream env-domain/PDF-worker failures unrelated to MarCom); `tsc --noEmit` and `next build` (**53 routes**) passed with 0 errors; live authenticated Chromium E2E across Connections, Campaign Explorer, and Overview passed with **0 console/HTTP errors**. No secrets or tokens logged or committed.
- **Open blockers & release gate:**
  - **Meta Ads live connection** pending Owner System User / User Access Token or Meta App ID + Secret + Login Config ID (Meta blocks public DCR on `https://mcp.facebook.com/ads`).
  - **Durable Postgres persistence of live MCP daily rows** (promoting encrypted vault snapshots into `ad_metrics_daily` with `source_type = 'verified_live'`) and **TikTok Social live section on `/dashboard/marcom/social`** remain next implementation tasks.
  - **Google Ads, Shopee, TikTok Shop, KiotViet** remain `FIXTURE_VERIFIED`; **Zalo** remains policy-gated; all provider writes remain disabled. **Release gate remains NO-GO** pending Meta/Commerce live verification, durable historical sync, security audit, and Owner UAT.

## 2026-12-05 P0-014 integrated browser verification

- Authenticated Chromium ran against reconstructed Adport `69c7b74e` at `http://localhost:3110` while MarCom Analytics ran at `http://127.0.0.1:4173`.
- Native Analytics rendered mapped fixture reporting with spend 100m VND, net revenue 470m VND, MER 4.70x and contribution profit 80m VND.
- Native Commerce rendered provider orders, line items, returns, products and separated reported, paid, net and unknown settled revenue.
- Native Attribution rendered `fixture-attribution-run` with 470m allocated and 2m unattributed VND.
- Connections and Accounts rendered explicit empty/configuration states. The upstream `/dashboard/reports` route returned HTTP 500 with no connected ad account and remains an open defect.
- Evidence: [P0-014](../evidence/P0-014.md) and screenshots in `../evidence/P0-014-screens/`. This is automated browser verification with fixture data, not owner UAT or live verification.

## 2026-12-05 P0-015 frontend runtime recovery

- P0-014 screenshots were correctly classified as failed positive evidence. A short JWT secret caused PostgREST to exit, and the Windows standalone image runtime lacked libvips DLLs for sharp.
- Fork `177ef872` updates the upstream standalone preparation script to copy the complete Windows sharp package. Login and authenticated native routes now render the styled Adport shell with CSS, fonts and icons.
- The no-account Reports workflow now renders Adport's native `No connected ad platforms` state instead of an Internal Server Error. A single kept fixture process also verified positive Analytics, Commerce and Attribution values with styled screens and zero browser errors.
- Evidence: [P0-015](../evidence/P0-015.md), login and authenticated screenshots under `../evidence/P0-015-*.png`. Release remains NO-GO.

## 2026-12-05 P0-016 Connection Center catalog

- Fork `0041e85d` reuses native Adport connection management and surfaces Google Ads, Meta Ads and TikTok Ads when their OAuth applications are not configured. Each shows `Configuration required` and exact server-side field names without exposing values.
- Added Commerce catalog cards for Shopee, TikTok Shop and KiotViet using the existing MarCom SDK-backed server profile path. Cards show required profile fields, supported reads and vault guidance.
- Typecheck, production build and authenticated styled browser verification passed. Evidence: [P0-016](../evidence/P0-016.md) and `../evidence/P0-016-connections.png`.
- Live provider authorization remains blocked on owner credentials, app approval, scopes and asset grants. Release remains NO-GO.

## 2026-12-05 P0-017 connectivity fixture lifecycle

- Existing provider operation runners, SDK adapters, worker ledger and fixture transports passed the full root browser/HTTP lifecycle. Commerce cards now link to the existing Commerce operations route.
- `npm.cmd test` passed 16 tests. `python -u -B scripts/local_dashboard.py --test --browser` passed fixture persistence, six provider displays, direct reads, sync gates, CSV reconciliation and tenant isolation.
- Evidence: [P0-017](../evidence/P0-017.md). Live credentials, app approval and owner asset grants remain external blockers.

## 2026-12-06 P0-018 deterministic MCP client

- Fork `e2ba7d05` adopts `@modelcontextprotocol/client` 2.4.0 and implements a server-side read-only MCP client with transport validation, handshake, discovery, allowlist, deterministic calls and close lifecycle.
- Two local MCP fixture tests pass. No LLM, provider credential or live endpoint is required for deterministic calls.
- Evidence: [P0-018](../evidence/P0-018.md). Next implementation is Connection Center test action and MCP-to-worker scope mapping.

## 2026-12-06 Monorepo consolidation verification

- Active Adport source was imported with history into `apps/adport` by root commit `28ee505`; `D:/AI-for-Enterprise/MarCom-OS` is now the authoritative development repository. ForkLab `adport-marcom` remains an unchanged rollback/reference checkout at `636d1cb6`.
- Provenance is preserved in [ADPORT_FORK_MANIFEST](../integrations/ADPORT_FORK_MANIFEST.md): upstream `be2b4d0e`, Apache-2.0, patch series and imported source commit are recorded. No `.git`, credentials, `.env`, `node_modules` or generated build output was imported.
- Verification from the actual integrated source: `npm.cmd test` passed 22/22; `python -u -B scripts/local_dashboard.py --test --browser` passed; imported Adport package build, Cloud typecheck and Cloud production build passed from `apps/adport`.
- Runtime boundaries remain separate: the imported Adport application and the root MarCom Data Engine use independent manifests, dependency trees, authentication and runtime services. Authenticated cross-application UAT and live provider verification remain open.

## 2026-12-06 V3 connectivity wave

- Shopee Order Status Push webhook is integrated at root commit `6f23c20`: raw-body HMAC verification, bounded replay window, fail-closed shop routing, tenant/connection mapping, idempotent replay deduplication and conflicting replay rejection through the existing attribution ingestion boundary. Local webhook tests, root 34-test suite, n8n tests and browser/vertical fixture suite pass.
- Official Meta Ads, TikTok Business and TikTok Social MCP profiles are represented in the existing approved registry at `e5453cb` with canonical endpoint identity, provider-specific read allowlists, S256 PKCE planning and explicit `BLOCKED_EXTERNAL` readiness. No live official MCP claim.
- Zalo local audit disposition: `zca-js` rejected for unofficial browser/cookie/reverse-engineered personal-account transport; ZaloCRM deferred/blocked for AGPL-3.0 obligations, same unofficial transport dependency and missing approved official OA boundary. No source adoption.
- QA found and root commit `8035aa6` fixed the Adport `member` role mismatch and TikTok Shop product operation/fixture parity. Root `npm.cmd test` remains 34/34.
- Official Google Ads MCP adapter attempt was reverted because its merge with the existing Meta/TikTok MCP registry produced failing focused tests; it remains a READY rework task, not an implemented capability. Cloud production build remains unstable at Windows Next static generation exit `3221226505`.

## 2026-12-06 Commerce lifecycle and MCP operations

- Root commit `af95a6a` extends existing Shopee and TikTok Shop adapters with server-side authorization URL/code exchange, scoped refresh-token rotation, bounded shop discovery, endpoint validation, API error classification and TikTok Shop product reads. Existing adapter/worker contracts remain compatible.
- Root commit `15d56d2` adds the approved MCP operational boundary in imported Adport: fail-closed endpoint registry, server-side credential indirection, explicit read tool allowlist, account scope filtering, deterministic daily-row mapping and tenant/role/origin checks.
- Fixture verification: root `npm.cmd test` passed 34/34; root Chromium/vertical suite passed. Commerce lifecycle tests use deterministic local SDK transports only; MCP tests use local HTTP/InMemory fixtures only. No live credentials or provider writes were used.
- QA verified two-runtime fixture startup, health, wrong-bearer/wrong-tenant and action denial paths. Authenticated direct-read action remains blocked because disposable infrastructure has no legitimate token issuance/export path; no JWT was forged. Cloud production build remains environmentally unstable at Windows Next static generation exit `3221226505` after compile/typecheck.

## 2026-12-06 Connection Center health bridge

- Root `apps/web/server.py` now exposes a server-to-server read-only `/reporting/connections` contract using the existing bearer token and mapped tenant scope. The payload contains sanitized stable connection IDs, provider status, expiry/revocation, scopes, assets and sync health; credentials and `auth_ref` are never returned.
- Imported Adport Connection Center now aggregates multiple Commerce connections/assets per provider and renders accurate provenance states. KiotViet fixture assets have guarded server-side actions for discovery, Test Connection, products, orders, invoice lookup and admin disconnect; missing direct-read credentials or unsupported states show explicit unavailable messaging rather than fake actions.
- Verification: root Python syntax, Node 30/30, disposable browser/vertical suite, Cloud focused tests 39/39, Cloud typecheck and production build passed. Wrong bearer and cross-tenant bridge requests return 403.
- This remains local/fixture verification. Live provider authorization, direct live reads, synchronization reconciliation and owner UAT remain open; release remains NO-GO.

- Root `apps/web/server.py` now exposes a server-to-server read-only `/reporting/connections` contract using the existing bearer token and mapped tenant scope. The payload contains sanitized provider status, expiry/revocation, scopes, assets and sync health; credentials and `auth_ref` are never returned.
- Imported Adport Connection Center now consumes the bridge server-side and renders accurate Commerce states: `Configuration required`, `Active · Provider fixture`, `Active · Verified live`, `Expired`, `Revoked` and `Sync error`. No unsupported mutation button was added.
- Verification: root Python syntax, Node 22/22, disposable browser/vertical suite, Cloud bridge tests 19/19, Cloud typecheck and production build passed. Wrong bearer and cross-tenant bridge requests return 403.
- This remains local/fixture verification. Live provider authorization, direct live reads, synchronization reconciliation and owner UAT remain open; release remains NO-GO.

## 2026-12-06 KiotViet read lifecycle parity

- Root commit `4883b48` extends the existing KiotViet adapter and direct-read boundary with tenant-scoped readiness, pending/expired/revoked states, bounded branch discovery, branch selection, Test Connection, bounded product reads, single-invoice lookup and revoke enforcement.
- Single-invoice reads reject cross-branch invoices; product inventory is filtered to the authorized branch. SDK authentication failures map to permission (`42501`) and throttling maps to `rate_limit` without exposing provider response bodies.
- Verification: `npm.cmd test` passed 20/20; `python -u -B scripts/local_dashboard.py --test` passed disposable CSV, six-provider fixture jobs, attribution, eight dashboard screens, direct reads, pending activation, tenant/role denial and disconnect checks.
- This is fixture-backed local verification only. Live KiotViet retailer credentials, approved branch authorization, vault enrollment, live reads and live synchronization remain blocked externally; release remains NO-GO.

Last updated 2026-12-07, V4.1 live TikTok Official MCP auto-sync (`f038569`). [Task board](TASKS.md) · [Session log](SESSION_LOG.md)

| Area | State |
|---|---|
| Workspace | Local `main` at `f038569` (monorepo with integrated `apps/adport` + root MarCom Data Engine; 3 protected untracked files preserved). |
| Database | Nine Supabase migrations. Scoped provider assets, local activation/revoke, atomic writer, attribution events/results, provenance-aware reports, worker fences and disposable `pg_dump`/`pg_restore` rehearsal tested on Postgres 17.12. |
| CSV fallback | HTTP preview/commit/replay through PostgREST. Original CSV fixture still reconciles 100m spend, 470m net revenue, 4.70× MER and 80m contribution. |
| Ads | **TikTok Ads (Official MCP)** is `LIVE_READ_VERIFIED` across 7 enabled / 5 active accounts (30d live spend `185,465,746 VND`, 100 campaign rows, auto-sync enabled). Meta Ads and Google Ads are `FIXTURE_VERIFIED` (Meta Official MCP 3 auth profiles + Direct Token ready; awaiting Owner token/App ID). |
| Social / Organic | **TikTok Social (Official MCP)** is `LIVE_READ_VERIFIED` (profile + 3 organic posts synced on Connection Hub). Facebook Pages & Instagram Business have UI/contract readiness (`Fixture preview`) pending live Page/IG tokens. |
| Sales | Shopee (including HMAC webhook), TikTok Shop and KiotViet complete disposable fixture reads and durable order/return evidence. Settled provider revenue remains `Unknown`. Live credentials pending. |
| Scheduler / Sync | Live MCP uses on-connect auto-sync + single-flight stale-while-revalidate (`15m/60m/6h/manual`). Data Engine scoped Node worker exercises claim, idempotent writes and checkpoint; inactive n8n export prepared awaiting internal deployment approval. |
| Product dashboard | Single-user Adport Cloud portal (`http://localhost:3110`) with Google Inter typography, real brand SVG logos, SaaS Connection Hub, Campaign Explorer (live MCP + fixture comparison), Social Analytics, Overview, Commerce, Attribution, and Marketing Audit. |
| Bridge | Server-side Bearer reporting/action bridges (`/reporting/summary`, `/reporting/advertising`, `/reporting/commerce`, `/reporting/attribution`, `/reporting/connections`, `/reporting/audit`, `/reporting/provider-action`) keep auth boundaries and credentials isolated server-side. |
| Marketing audit | Native `/dashboard/marcom` executes read-only Claude Ads diagnostics on mapped snapshots and keeps insufficient-data states explicit. |
| Release | **NO-GO.** TikTok Ads/Social Official MCP read-only live sync is verified locally; Meta Ads live read, durable Postgres live daily ingestion, Commerce live reads, security audit, and Owner UAT remain open. |

## Next actions

1. **Meta Ads Live Connection (`AUTH-01B` / `ADS-01B`):** Connect Owner's Meta Ads System User Token / User Access Token (or Meta App ID + Secret) via Connections Hub `+ Connect platform → Meta Ads` to run bounded live reads alongside TikTok Ads.
2. **Durable Live Sync to Postgres (`V41-04`):** Persist live Official MCP daily/campaign metrics into MarCom Data Engine `ad_metrics_daily` / `campaigns` with `source_type = 'verified_live'` to unlock daily trend charts, cross-platform Meta vs TikTok comparison, and Attribution linking.
3. **Social Analytics Live Surface (`V41-05`):** Render live TikTok Social Official MCP profile & organic post metrics directly on `/dashboard/marcom/social` (separate from fixture preview).
4. **Commerce Live & Settlement Policy (`SALES-01B` / `G11`):** Provision authorized Shopee / TikTok Shop / KiotViet credentials and confirm canonical settlement/source-of-truth rules.
5. **Security & Owner UAT (`SEC-01` / `QA-02` / `G16`):** Complete full security check, reconciliation UAT, and private deployment sign-off before any release promotion.

VND and Asia/Ho_Chi_Minh remain provisional defaults. [Decision](../adr/0006-provider-evidence-and-optional-bi.md) · [Evidence](../evidence/P0-003.md)

## 2026-12-04 P0-007 checkpoint

- Commerce fixture workflow is browser-verified for provider orders, line-item evidence, returns/refunds, product activity, source provenance and unknown settled values. The new migration only adds `items` to the existing RLS-protected detail view.
- `docs/OWNER_ACTIONS.md` consolidates owner configuration and bounded live-read actions for all six core providers without secrets.
- Tests passed: `npm.cmd test` (14, including attribution contracts), n8n contract tests (3), and `python -u -B scripts/local_dashboard.py --test --browser` including PostgREST, worker, Chromium, role and tenant isolation.
- G09 and live portions of G04 remain blocked or partial because no authorized provider assets, scopes or vault references are available. Release remains NO-GO.

Adport fork `3c5bcbba` now includes the native Commerce route and sidebar link. Root fixture/reporting verification passed after Docker recovery. Keep FORK-04 REVIEW until authenticated cross-application Adport UAT is rerun.

Attribution runtime persistence is implemented in migration `20261205000100_attribution_events.sql` with scoped ingestion and summary reporting. `scripts/test-db.ps1` passed the new insert/replay/conflict assertions and all existing SQL/worker regressions. Live CRM/n8n matching and browser UAT remain open.

Next executable action: connect the validated attribution contract to an approved CRM/n8n event source when owner authorization is available, or run the bounded Meta and Shopee live-read workflow from `docs/OWNER_ACTIONS.md` immediately when provider credentials arrive.

Attribution contract slice completed in P0-008. Event validation, replay deduplication, exact source-order matching and unattributed revenue are covered by 14 passing Node tests. The contract is not an active CRM/n8n ingestion route and does not satisfy the live G13 gate.

Adport fork `69c7b74e` now includes a native Attribution dashboard that consumes the server-side summary contract. Focused bridge tests, typecheck, production build and root SQL/fixture verification pass. Authenticated Adport UAT remains open.

Attribution execution is now fixture-verified in P0-012. The existing worker ledger claims an attribution partition, runs exact-reference matching and persists balanced results atomically. Next attribution gate is live CRM/n8n evidence and owner policy.

Adport fork reproducibility is documented in `docs/integrations/ADPORT_FORK_MANIFEST.md` with upstream pin `be2b4d0e37a...`, fork commit `69c7b74e` and eight applyable patches. No dedicated remote was created because owner authorization is still required.

Clean reconstruction P0-013 passed. The patched upstream checkout matched the fork tracked tree, dependency builds and typecheck passed, production routes were generated and the app returned HTTP 200 on port 3110. Root fixture Chromium passes. The combined explicit-mapping run currently loses its disposable PostgREST container before readiness, so authenticated Adport UAT remains open with a concrete orchestration defect.

Direct provider reads and historical sync use separate entry points. Provider order value, payment timestamp, net sales and settled revenue are presented separately. [Decision](../adr/0007-direct-provider-operations.md) · [Evidence](../evidence/P0-004.md)
