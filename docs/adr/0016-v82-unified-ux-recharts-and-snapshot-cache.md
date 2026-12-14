# ADR-0016: V8.2 Unified Filter UX, Recharts Dual-Axis Trends, Side-Drawer Ads Detail & 120s Snapshot Cache

- **Date:** 2026-12-14
- **Status:** Accepted by Owner (design approved; implementation in `REVIEW` awaiting formal UAT)
- **Supersedes / Extends:** [ADR-0015](0015-v81-business-reporting-and-kpi-evidence.md)

## Context

Sau khi hoàn thiện V8.1 (`dc3e509`), chủ sở hữu đánh giá sản phẩm thực tế và xác định 4 nút thắt UX & hiệu năng chính:

1. **Rối nút chức năng:** Các khối trên Tổng quan và Báo cáo kinh doanh xuất hiện nhiều nút riêng lẻ lặp lại (`Làm mới`, `Đặt lại`, `Chọn chỉ số`, `Phân nhóm`, `Lưu/Xuất`, `Hỏi AI...`).
2. **Bộ lọc chưa thống nhất & thiếu logic tương tác phân tầng:** Bộ lọc chưa gọn thành 1 thanh dính xuyên suốt; chưa có đếm số lượng theo từng lựa chọn (`count`), chưa lọc phân tầng (cascading) và chưa tự phát hiện xung đột giữa bộ lọc cha–con; thiếu nút lọc nhanh 1 chạm theo trạng thái màu KPI (`Đạt / Theo dõi / Vượt ngưỡng`).
3. **Biểu đồ xu hướng SVG thô sơ:** Thiếu Dual-Axis Combo (Bar + Line), không có vùng ngưỡng KPI, không có Tooltip nổi đa chỉ số kèm biến động so kỳ trước và không có thanh thu phóng theo ngày (`Brush`).
4. **Hiệu năng truy vấn & luồng điều hướng chi tiết:** Mỗi lần đổi bộ lọc truy vấn lạnh mất ~5,7s; trang `Cohort` / `Doanh thu 3 góc nhìn` nằm tách rời kiểu cũ; chèn bảng `Chi tiết quảng cáo` vào giữa trang đẩy lệch toàn bộ mạch đọc.

## Decision

Thực hiện 4 quyết định đã được Owner chốt trực tiếp:

1. **Giữ trọn 5 khối kinh doanh + 4 khối Ads cuối trên Tổng quan, gom triệt để nút thừa:**
   - Gộp các điều khiển từng khối thành 1 nút `⚙ Tùy chỉnh` duy nhất; bỏ toàn bộ nút trùng lặp ở đầu trang và trong thẻ; bổ sung lọc toàn trang đa chiều từ 1 thanh lọc chung.
2. **Xây lại Biểu đồ xu hướng bằng `recharts` (`apps/adport/apps/cloud/components/v5/business-trend.tsx`):**
   - Hỗ trợ **Dual-Axis Combo** (Cột trục trái `Chi tiêu` / `Học phí thực thu`, Đường trục phải `PL %` hoặc chỉ số tỷ lệ/đơn giá), nhãn trục rút gọn tiếng Việt (`25 Tr`, `100 Tr`, `220%`), vùng ngưỡng KPI (`ReferenceArea`/`ReferenceLine` cho PL 28–30%, Giá C2B 70k–90k, Giá C3 180k–200k), Tooltip nổi gắn badge màu KPI + so sánh kỳ trước, thanh thu phóng `Brush`, chế độ **Đa chuỗi**, **Small Multiples đồng bộ (`syncId`)**, và **Chuẩn hóa (% mốc đầu kỳ)**.
3. **Hệ thống Bộ lọc hợp nhất (`UnifiedFilterBar`) + Backend Cascading Facets & Snapshot Cache 120s:**
   - **Backend (`apps/web/v81_performance.py`, `apps/web/v6_bi_engine.py`):** Bổ sung Snapshot Cache 120s có single-flight lock (tự động xóa cache khi đồng bộ hoặc thay đổi KPI/mapping) và endpoint `view="facets"` kiểm chứng phân tầng từ trên xuống (`platform → account → product → market → source → marketer → sale → page → campaign → adset → ad`), trả về `count` sống cho từng lựa chọn + `sanitizedFilters`/`droppedInvalid` (Conflict Auto-Guard).
   - **Frontend (`components/v5/unified-filter-bar.tsx`):** 1 thanh lọc dính chung cho Tổng quan, Báo cáo kinh doanh và Quảng cáo gồm: Ngày + So sánh + các Pill đa chọn có tìm kiếm & số lượng + 1-Click KPI Quick Filter (`Mọi KPI | Vượt ngưỡng | Theo dõi | Đạt`) + **Ngăn trượt phải `Bộ lọc nâng cao`** (`createPortal` lên `document.body`, `z-index: 120`) cho điều kiện `VÀ / HOẶC` trên thuộc tính nguồn và chỉ số sau tổng hợp.
4. **Ngăn trượt phải `Chi tiết quảng cáo` & hợp nhất Tab BI:**
   - Khi tích chọn 1 hoặc nhiều dòng trên Tổng quan / BI, mở **Ngăn trượt phải `Chi tiết quảng cáo`** (`components/v5/ads-detail-drawer.tsx`, rộng `min(1080px, 92vw)`, `createPortal` lên `document.body`, nhấn `Esc` đóng) thay vì chèn bảng khổng lồ vào giữa trang.
   - Đưa **`Cohort D1–D30`** và **`Doanh thu 3 góc nhìn`** thành 2 tab đồng bộ ngay trong `Báo cáo kinh doanh` (`/dashboard/marcom/bi`), dùng chung bộ lọc và ngôn ngữ thiết kế.

## Consequences

- **Tốc độ tương tác:** Truy vấn `performance` ấm đạt ~`158–207 ms` (nhanh gấp ~30× so với truy vấn lạnh `5,78 s`), truy vấn `facets` + Conflict Auto-Guard đạt ~`26–28 ms`, không chớp trắng giao diện khi đổi bộ lọc (`is-fetching`).
- **Tính chính xác & an toàn:** Giữ nguyên 100% quy tắc V8.0/V8.1 (chỉ dữ liệu thật, không quy ô Cohort chưa đủ ngày về 0%, tách riêng doanh thu chưa gán Ads, giữ Read-Only mặc định cho Ads write).
- **Phụ thuộc mới:** Thêm thư viện chuẩn `recharts` (MIT license) vào `apps/adport/apps/cloud/package.json` và `apps/adport/pnpm-lock.yaml`.
