# MARCOM OS V9.0 — Gate B Owner Review Package (Pre-Rollout)

- **Checkpoint nền:** `9c89b25` → bản cập nhật Gate B Review Package (2026-12-14)
- **Trạng thái cổng:** `V9-01` (`REVIEW`) · `V9-02` (`REVIEW — CHỜ PHÊ DUYỆT THIẾT KẾ CỦA CHỦ SỞ HỮU`) · **Gate C (`V9-03..V9-08`) CHƯA MỞ**
- **Bảo toàn sản xuất:** Giao diện V8.4 nguyên bản, toàn bộ dữ liệu PostgreSQL (`marcom-engine-pgdata`), kết nối MCP/Sheets/AI trong `.marcom-vault/`, và trạng thái tắt Docker Desktop để bảo toàn ổ C đều được giữ nguyên 100%.

---

## 1. URL xem trước & Hướng dẫn chạy nhẹ không cần Docker

### A. Chế độ chạy nhẹ không cần Docker (Khuyến nghị để duyệt thiết kế Gate B ngay)
Chỉ khởi chạy Next.js UI gắn cứng trên loopback `127.0.0.1:3115` với cờ `MARCOM_V9_PREVIEW_STANDALONE=1` (tuyệt đối không bật Docker Desktop, không khởi tạo Postgres/Supabase, không đọc tệp bí mật vault, không ghi DB sản xuất — ngoài cờ này route `/v9-preview` trả HTTP `404`):

```powershell
Set-Location D:\AI-for-Enterprise\MarCom-OS
python scripts/start_v9_preview.py
```

- **Preview URL:** `http://127.0.0.1:3115/v9-preview`
- Trên thanh đầu trang có 3 nút chuyển trạng thái minh bạch: **`Bản chụp 14/12`** (đã ẩn danh hoàn toàn, chỉ xem trước) · **`Trống (Offline)`** · **`Lỗi (Error)`**.

### B. Chế độ tích hợp có đăng nhập (Khi bạn cho phép bật lại Docker / Full Stack)
- **Preview URL:** `http://localhost:3110/dashboard/marcom/v9-preview` (đi qua `requireDashboardTenant()`, chỉ đọc kết nối MCP đúng phạm vi `tenant.organizationId` qua `listStoredMcpConnections(tenant.organizationId)`).

---

## 2. Bộ ảnh chụp mọi không gian chính (22 ảnh · 3 kích thước màn hình)

Thư mục: `docs/evidence/V9-0-review/screenshots/`

| Kích thước | Các màn hình đã chụp | Trạng thái tràn ngang (`overflow_px`) |
|---|---|---|
| **Desktop (`1440×900`)** | `01_overview`, `02_marketing`, `03_marketing_cohort`, `04_sale`, `05_revenue`, `06_saved_library`, `07_ads_manager`, `08_creatives`, `09_optimization`, `10_data_connections`, `11_settings`, `12_copilot_drawer`, `13_offline_empty`, `14_error_state` | `0 px` trên 14/14 màn hình |
| **Laptop (`1280×800`)** | `01_overview`, `02_marketing`, `03_optimization`, `04_data` | `0 px` trên 4/4 màn hình |
| **Tablet (`768×1024`)** | `01_overview`, `02_marketing`, `03_optimization`, `04_data` | `0 px` trên 4/4 màn hình |

---

## 3. Video quay thực tế 9 hành trình người dùng đầu-cuối (`J01–J09`)

Thư mục: `docs/evidence/V9-0-review/recordings/` (định dạng H.264 `.mp4`, mở trực tiếp trên Windows Media Player / trình duyệt):

1. `J01_overview_to_marketing_back.mp4` — Tổng quan → 1 chạm `Điều tra Giá C3 →` sang Marketing lọc sẵn `TikTok + Vượt KPI` → `← Quay lại Tổng quan` khôi phục đúng ngữ cảnh.
2. `J02_marketing_table_group_selection_tracking.mp4` — Marketing mặc định `Ngày tạo C3` → popover `Phân nhóm theo` (`+ Tách thêm tầng`, đóng bằng `Esc`) → chọn dòng hiện `SelectionActionBar` nội tuyến (không tự bung modal) + `Chi tiết Tracking & Ads` mặc định cấp Tracking.
3. `J03_sale_scope_breakdown.mp4` — Hiệu quả Sale (0 cột Chi tiêu) → chuyển `Toàn bộ contact Sale` → `+ Tách thêm tầng: Nguồn contact` tách rõ `Giới thiệu & Tự nhiên`.
4. `J04_embedded_cohort_marketing_sale.mp4` — `Chuyển đổi theo thời gian (D1–D30)` nhúng trong cả Marketing và Sale, kế thừa nguyên bộ lọc `Sản phẩm = Kaiwa`, tách `Paid-any` vs `L8` và giữ ô `Chưa đủ tuổi`.
5. `J05_revenue_two_axes_reconciled.mp4` — Doanh thu 2 trục độc lập (`Ngày thanh toán` vs `Ngày tạo C3` × `Tất cả / Đã gán Ads xác thực / Chưa liên kết / Mơ hồ`), đối soát cân bằng `Δ = 0 đ`.
6. `J06_ads_entity_detail_and_creatives.mp4` — Quản lý quảng cáo → Chi tiết 1 thực thể chiến dịch → Nội dung quảng cáo so sánh song song 2 mẫu sáng tạo.
7. `J07_optimization_worklist_zero_manual_id.mp4` — Trung tâm tối ưu 4 giai đoạn → Xem trước hành động chỉ đọc gắn tự động `entityId = 187973300674011` (**0 ô nhập Entity ID thủ công**) → chuyển trạng thái sang `Kế hoạch`.
8. `J08_saved_library_restore_and_back.mp4` — Thư viện Báo cáo của tôi (**0 Explorer thứ 2**) → `Mở báo cáo` khôi phục đúng bộ lọc/phân nhóm ngay trong Marketing → `← Quay lại`.
9. `J09_data_matrix_settings_offline_error.mp4` — Dữ liệu & Kết nối 100% tiếng Việt (Ma trận 16 tài khoản Ads) → Cài đặt (ẩn nút `EN` bán phần) → kiểm chứng trung thực trạng thái `Trống (Offline)` và `Lỗi (Error)`.

---

## 4. So sánh tương tác đo đạc: V8.4 vs V9.0

**Kết quả đo thực tế trên Chrome (`docs/evidence/V9-0-review/metrics.json`):** `all_journeys_passed = true` (**9/9 hành trình đạt**), `console_errors = 0`, `page_errors = 0`, `max_overflow_px = 0` trên cả 3 viewport (`1440×900`, `1280×800`, `768×1024`), `repeated_inputs = 0` trên toàn bộ 9 hành trình.

- **Khả năng nhìn thấy ở màn hình đầu tiên (`above_fold = true` 100%):**
  - Tổng quan — nút hành động ưu tiên `Điều tra Giá C3 →`: **`y = 319,6 px`** (`1440×900`), **`y = 352,9 px`** (`1280×800`), **`y = 576,9 px`** (`768×1024`).
  - Hiệu quả Marketing — bảng dữ liệu chính: **`y = 309,5 px`** (`1440×900` & `1280×800`, nằm ở 34% phía trên màn hình), **`y = 477,3 px`** (`768×1024`).

| Hành trình | V8.4 (Kiểm toán từ 68 ảnh chụp) | V9.0 Preview (Đo thực tế trên Chrome) | Mức giảm ma sát |
|---|---|---|---|
| **J01 — Điều tra vấn đề từ Tổng quan** | 5 hàng KPI chiếm ~75% màn đầu, không có nút 1 chạm điều tra vấn đề; phải tự mở menu + chọn 2 bộ lọc | 1 chạm `Điều tra Giá C3 →` ngay tại `y = 319,6px` + `← Quay lại` khôi phục nguyên ngữ cảnh | **2 click · 0 nhập lại · 2 chuyển màn** (PASS) |
| **J02 — Phân nhóm & kiểm tra Ads trong Marketing** | 6 cụm nút chồng chéo, bảng chính bị đẩy xuống 25% dưới màn hình, `<details>` không tự đóng, ads con hiện `—` không giải thích | Bảng chính nằm tại `y = 309,5px`, 1 nút `Phân nhóm theo` đóng bằng `Esc`, mặc định `Ngày tạo C3` + Tracking có C3/L8/Thực thu | **4 click · 0 nhập lại · 1 chuyển màn** (PASS) |
| **J03 — Hiệu quả Sale + Tách nguồn** | 3 hàng KPI đè phía trên bảng; thiếu tách nguồn nhanh | 0 cột Chi tiêu, đổi `Toàn bộ contact Sale` + `+ Tách thêm tầng: Nguồn contact` tại chỗ | **5 click · 0 nhập lại · 1 chuyển màn** (PASS) |
| **J04 — Cohort dùng chung Marketing & Sale** | Sale thiếu tab Cohort nhúng; phải rời ngữ cảnh sang trang khác | Cùng 1 module `Chuyển đổi theo thời gian` nhúng trong cả Marketing & Sale, kế thừa nguyên bộ lọc, bỏ mục Cohort rời khỏi sidebar | **5 click · 0 nhập lại · 2 chuyển màn** (PASS) |
| **J05 — Doanh thu 2 trục** | 3 tab đồng cấp khiến thời gian & phạm vi phân bổ loại trừ nhau | 2 thanh chọn độc lập (`Thời gian` × `Phạm vi phân bổ`) + phương trình `Δ = 0 đ` luôn hiển thị | **3 click · 0 nhập lại · 1 chuyển màn** (PASS) |
| **J06 — Quản lý Ads & So sánh Creative** | Bảng rời rạc, thiếu màn chi tiết 1 thực thể gắn ngữ cảnh | Chi tiết 1 thực thể chiến dịch + so sánh song song 2 mẫu sáng tạo | **5 click · 0 nhập lại · 3 chuyển màn** (PASS) |
| **J07 — Xem trước hành động tối ưu** | Yêu cầu gõ tay `Nhập Entity ID (VD: 187973300674...)` | Gắn tự động `entityId = 187973300674011` từ hàng đợi quyết định, giữ khóa chỉ đọc `V7-07` | **3 click · 0 nhập mã ID thủ công** (PASS) |
| **J08 — Mở báo cáo đã lưu** | Nhúng trình khám phá Ads thứ 2 cạnh tranh với Marketing/Sale | Thư viện gọn → mở khôi phục trực tiếp trong Marketing + `← Quay lại` | **3 click · 0 nhập lại · 3 chuyển màn** (PASS) |
| **J09 — Kết nối, Cài đặt & Trạng thái lỗi/trống** | `/connections` tiếng Anh cũ + `LIVE CONNECTIONS 0` do lệch cookie project; nút `EN` chỉ dịch sidebar | 100% tiếng Việt, ma trận 16 tài khoản Ads rõ nguyên nhân, ẩn tạm nút `EN`, kiểm chứng `Offline` & `Error` | **5 click · 0 nhập lại · 3 chuyển màn** (PASS) |

---

## 5. P0 — Ma trận kiểm toán độ phủ 16 tài khoản quảng cáo (Bằng chứng thực tế từ kho kết nối & `mcp-live-runner.ts`)

Kỳ đồng bộ xác minh gần nhất: **`2026-11-15 .. 2026-12-14`** (lưu ngày `2026-12-14T14:58–14:59 UTC`).

### A. Meta Ads (`8` phát hiện · `8` ACTIVE · `8` được chọn · `6` truy vấn thành công · `2` bị chặn bởi Meta Ads MCP rollout)

| ID tài khoản | Tên tài khoản | Trạng thái gốc | Đã chọn | MCP Enabled | Truy vấn | Chi tiêu 30 ngày | Phân loại & Nguyên nhân thực tế |
|---|---|---|---|---|---|---|---|
| `797839443363250` | **EDA90** | `ACTIVE` | Có | `true` | Thành công | **1.459.518 đ** | `synced_with_spend` — 7 chiến dịch, 16 dòng ngày, 24.170 imp, 523 click. |
| `1606503820588574` | **EDA92** | `ACTIVE` | Có | **`false`** | **Bị chặn** | `—` | **`blocked_provider_mcp` (Giới hạn phía Meta):** `"Ads MCP is gradually being rolled out..."`. **Tài khoản EDURA hoạt động bị thiếu chi tiêu trên MCP.** |
| `665348390801537` | TK BM #2 (`665348...`) | `ACTIVE` | Có | **`false`** | **Bị chặn** | `—` | **`blocked_provider_mcp` (Giới hạn phía Meta):** Cùng lỗi rollout Meta Ads MCP (có thể là TK ngoài phạm vi EDURA — cần Owner xác nhận). |
| `1495026762143307` | **EDA91** | `ACTIVE` | Có | `true` | Thành công | `0 đ` | `synced_zero_spend` — Truy vấn thành công, 0 chi tiêu trong kỳ 30 ngày. |
| `1270379804457280` | **EDA93** | `ACTIVE` | Có | `true` | Thành công | `0 đ` | `synced_zero_spend` — Truy vấn thành công, 0 chi tiêu trong kỳ 30 ngày. |
| `1596053861656033` | **EDA94** | `ACTIVE` | Có | `true` | Thành công | `0 đ` | `synced_zero_spend` — Truy vấn thành công, 0 chi tiêu trong kỳ 30 ngày. |
| `1216032589684578` | **QC1** | `ACTIVE` | Có | `true` | Thành công | `0 đ` | `synced_zero_spend` — Truy vấn thành công, 0 chi tiêu trong kỳ 30 ngày. |
| `369952813960308` | `369952813960308` | `ACTIVE` | Có | `true` | Thành công | `0 đ` | `synced_zero_spend` — Truy vấn thành công, 0 chi tiêu trong kỳ 30 ngày. |

### B. TikTok Ads (`8` phát hiện · `7` STATUS_ENABLE · `7` truy vấn thành công · `5` có chi tiêu · `1` STATUS_CONTRACT_PENDING)

| ID tài khoản | Tên tài khoản | Trạng thái gốc | Múi giờ | Truy vấn | Chi tiêu 30 ngày | Phân loại & Nguyên nhân thực tế |
|---|---|---|---|---|---|---|
| `7541323488670695440` | **Kaiwa 2** | `STATUS_ENABLE` | `Asia/Bangkok` | Thành công | **90.514.754 đ** | `synced_with_spend` — 2,36M imp, 9.872 click. |
| `7533443349383151633` | **JLPT01** | `STATUS_ENABLE` | `Asia/Ho_Chi_Minh` | Thành công | **72.478.204 đ** | `synced_with_spend` — 2,23M imp, 13.384 click. |
| `7522817457938612231` | **EDURA01** | `STATUS_ENABLE` | `Asia/Ho_Chi_Minh` | Thành công | **43.511.962 đ** | `synced_with_spend` — 970k imp, 4.926 click. |
| `6766555977174024198` | **Tri Dang** | `STATUS_ENABLE` | `Asia/Ho_Chi_Minh` | Thành công | **22.873.905 đ** | `synced_with_spend` — 638k imp, 4.247 click. |
| `7558663003218952199` | **EDURA06** | `STATUS_ENABLE` | `Asia/Bangkok` | Thành công | **87.497 đ** | `synced_with_spend` — 2.889 imp, 6 click. |
| `7557192699280097281` | **Edura05** | `STATUS_ENABLE` | `Asia/Ho_Chi_Minh` | Thành công | `0 đ` | `synced_zero_spend` — Truy vấn bình thường, 0 chi tiêu kỳ 30 ngày. |
| `7589997734459916304` | **Edura07** | `STATUS_ENABLE` | `Asia/Ho_Chi_Minh` | Thành công | `0 đ` | `synced_zero_spend` — Truy vấn bình thường, 0 chi tiêu kỳ 30 ngày. |
| `7534988096904282129` | **Edura_66vzy6** | `STATUS_CONTRACT_PENDING` | `Asia/Ho_Chi_Minh` | Không áp dụng | `—` | `inactive_provider` — Tài khoản chưa kích hoạt hợp đồng trên TikTok. |

> **Lưu ý lỗi nội bộ phát hiện thêm trên TikTok metadata:** `selectedAccountIds` trong vault chỉ chứa 1 ID cũ (`7589997734459916304` — `Edura07`), trong khi đồng bộ thực tế `advertiserId='all'` vẫn kéo đủ cả **7/7** tài khoản `STATUS_ENABLE` (`229.466.322 đ`, `275` chiến dịch hoạt động). Ngoài ra cả 2 nền tảng mới có `7/30` ngày dữ liệu kỳ trước, nên `%` so sánh kỳ trước tiếp tục được giữ ẩn trung thực.

---

## 6. Phát hiện lỗi dữ liệu & Các bản sửa không phá hủy đã kiểm thử trước Gate C

1. **Sửa ghi nhận độ phủ Meta & TikTok trong `mcp-live-runner.ts`:**
   - Trước đây Meta luôn đánh dấu `lastSyncStatus: 'ok'` và không gửi `blocked_accounts_count` / `complete_coverage: false` lên PostgreSQL dù `EDA92` & `665348390801537` bị chặn MCP rollout.
   - **Đã sửa:** Tính tường minh `blockedActiveMetaAccounts` và `blockedActiveTikTokAccounts`, lưu `complete_coverage`, `blocked_accounts_count`, `blocked_account_ids` vào `persistLiveSyncToEngine` và đánh dấu `lastSyncStatus: 'partial'` khi có tài khoản hoạt động bị chặn.
2. **Triển khai khóa đánh giá KPI đối xứng Meta & TikTok (`v81_performance.py`, `v6_bi_engine.py`, `kpi-coverage-guard.ts`):**
   - Trước đây chỉ có cảnh báo nhẹ; hàng tổng hợp hoặc hàng nền tảng thiếu độ phủ vẫn có thể bị đánh `GOOD` / `BAD` hoặc kích hoạt cảnh báo tối ưu sai.
   - **Đã sửa & kiểm thử (`tests/test_v81_performance.py` 19/19 PASS + `test/v9-preview.test.tsx` 8/8 PASS):** Khi **Meta HOẶC TikTok** có `complete_coverage=False` hoặc `blocked_accounts_count > 0` (trừ khi đã lọc xuống đúng 1 thực thể `account`/`campaign`/`ad` đã xác thực), hệ thống đặt `populationCompatible=False`, `optimizationEligible=False`, ép KPI về `INSUFFICIENT_DATA` (`Chưa đủ độ phủ nguồn`) và **khóa hoàn toàn cảnh báo/đề xuất tăng-giảm ngân sách** trong Rule Engine.
3. **Xác minh & giữ chặt ranh giới Tenant cho Org-ID mismatch (`app/dashboard/marcom/v9-preview/page.tsx`):**
   - Nguyên nhân `09e-connections-meta-tiktok.png` hiện `0` kết nối: người dùng Owner có nhiều project trong `private.project_memberships`, phiên Playwright không truyền cookie `adport_project=0761dab2-...` nên `requireDashboardTenant()` chọn `projects[0]`.
   - **Đã sửa an toàn:** Chuyển `/dashboard/marcom/v9-preview/page.tsx` về `listStoredMcpConnections(tenant.organizationId)` (tuyệt đối không đọc xuyên tenant); nếu user có nhiều project thuộc chính tài khoản mình thì hiển thị ghi chú rõ để chọn đúng workspace.
4. **Cấp độ phân bổ (Attribution Grain) & Lộ trình nâng cấp cấp Ad trong tương lai:**
   - Mặc định hiển thị đối soát kinh doanh ở cấp **Mã Tracking** (nơi EDURA Sheets khớp C3/L4/L8/Thực thu), bảo toàn `Ad ID` dạng chuỗi và tuyệt đối không chia đều C3/doanh thu cấp chiến dịch xuống từng Ad con.
   - **Lộ trình tương lai hợp lệ (không bịa dữ liệu lịch sử):** Bổ sung tham số động `__AID__` (TikTok) và `{{ad.id}}` (Meta) vào URL đích / form nhận C3 để dữ liệu phát sinh mới từ thời điểm bật có thể đối soát chính xác tới từng Ad ID.

---

## 7. Hạn chế còn tồn tại & Các điểm cần Chủ sở hữu xác nhận

1. **Chi tiêu Meta Ads (`EDA92` + khả năng còn BM khác):**
   - `EDA92` (`1606503820588574`) đang bị chặn bởi rollout Meta Ads MCP. Trong bước kỹ thuật tiếp theo (khi bật lại Docker), có thể dùng chính `system_user_token` hiện có để gọi read-only **Meta Marketing Graph API** cho các tài khoản `mcpEnabled=false` — **cần bạn xác nhận** liệu EDURA có đang chạy chi tiêu Meta trên `EDA92` hay thêm tài khoản thuộc BM/agency khác chưa gán cho System User này hay không.
2. **Quyền ghi nền tảng Ads (`V7-07`):** Vẫn giữ **Chỉ đọc (Read-only) `BLOCKED_EXTERNAL`** cho tới khi có phê duyệt riêng.
3. **Docker Desktop:** Đang giữ trạng thái tắt để bảo toàn ổ C (~2,67 GB trống). Bản xem trước nhẹ `/v9-preview` chạy hoàn toàn không cần Docker.

---

## 8. Đề nghị phê duyệt chính thức cổng Gate B

Vui lòng xem trực tiếp bản xem trước tại `http://127.0.0.1:3115/v9-preview` (chạy bằng `python scripts/start_v9_preview.py`), xem bộ ảnh trong `docs/evidence/V9-0-review/screenshots/` và 9 video hành trình trong `docs/evidence/V9-0-review/recordings/`, sau đó xác nhận:

- [x] **4 quyết định chính sách sản phẩm (ĐÃ ĐƯỢC CHỦ SỞ HỮU PHÊ DUYỆT 14/12/2026):**
  1. Giữ đủ 4 khối Ads cuối Tổng quan (`So sánh Meta và TikTok`, `Hiệu quả theo tài khoản`, `Chiến dịch chi tiêu cao nhất`, `Quảng cáo nổi bật`) trong nhóm thu gọn phía dưới, từng khối tuân thủ đúng bộ lọc hiện tại khi mở rộng.
  2. Mặc định Marketing theo **`Ngày tạo C3`**; tách rõ 4 chế độ (`Ngày tạo C3`, `Ngày đạt Level`, `Song song hai chiều`, `Ngày thanh toán` — không đồng nhất `Ngày đạt Level` với `Ngày thanh toán`).
  3. Mở rộng khóa KPI toàn hệ thống (Meta, TikTok, Marketing, Sale, mọi báo cáo) theo đúng 4 nhãn **`Đạt KPI` · `Theo dõi` · `Vượt ngưỡng` · `Chưa đủ dữ liệu`**, kèm nhãn **`Phạm vi tài khoản đã xác minh (không phải toàn nền tảng)`** cho tính toán phạm vi hẹp đã xác thực.
  4. Tạm ẩn nút đổi ngôn ngữ `EN`, giữ nguyên kiến trúc localization cho tương lai.
- [ ] **Phê duyệt thiết kế tương tác Gate B (`V9-02`)** sau khi kiểm tra trực tiếp `http://127.0.0.1:3115/v9-preview` + ảnh/video để mở khóa triển khai **Gate C (`V9-03..V9-07`)**.
- [ ] *(Tùy chọn)* Xác nhận phạm vi tài khoản Meta (`EDA92` / fallback Graph API read-only & danh sách BM Meta thực tế của EDURA).
