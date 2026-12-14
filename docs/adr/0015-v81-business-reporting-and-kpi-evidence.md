# ADR-0015 — V8.1: bằng chứng và phạm vi báo cáo Marketing–Sale

- **Trạng thái:** Đề xuất, đang kiểm chứng (`V81-01`); chưa phê duyệt production.
- **Ngày:** 2026-12-12
- **Liên quan:** [ADR-0011](0011-v6-marketing-sale-bi-and-ads-optimization.md), [ADR-0013](0013-reach-daily-sum.md), [ADR-0014](0014-v8-production-real-data-and-owner-ai-hub.md), [QA V8.1](../evidence/V8-1-review.md).

## Quyết định đề xuất

1. Giữ ba loại bằng chứng riêng: giao dịch thu tiền, trạng thái/mốc do nguồn ghi nhận, và tình trạng thanh toán đủ học phí có bằng chứng. Số tiền dương hoặc snapshot L8 không chứng minh từng giao dịch là trả đủ; không điền ngày hay suy ra mốc trung gian. Điều chỉnh báo cáo trước; thay đổi dữ liệu lịch sử hoặc khóa ingest cần kế hoạch đối soát và phê duyệt riêng.
2. Giữ `null` cho chỉ số không có đủ dữ liệu, kể cả chi phí và tỷ lệ dựa trên chi tiêu. `0` chỉ đại diện cho giá trị đã quan sát; trạng thái chính sách KPI là thông tin riêng, không thay thế giá trị. Không so sánh tiền khác currency trên cùng một thang số.
3. BI dùng hai cửa sổ ngày không giao nhau và cùng độ dài, với coverage riêng cho từng kỳ. Chi tiết Ads theo bộ lọc kinh doanh chưa hỗ trợ so sánh khi chưa xây được tập Ads lịch sử tương ứng. JSON và CSV phải giữ cùng membership và không biến chi phí chưa phân bổ thành số.
4. Dùng Adport đã adopt và Data Engine hiện tại. Thay đổi KPI trên tenant scope hiện hữu; cận cảnh báo có thể bỏ trống, nhưng bản ghi chưa tìm thấy không được báo cập nhật/xóa thành công. Không thay đổi quyền ghi Ads hoặc kích hoạt AI provider.

## Kiểm chứng trước khi chấp nhận

Fixture regression → migration và tenant/RBAC trên PostgreSQL cách ly → đối soát dữ liệu đã được cấp quyền → browser có xác thực desktop/tablet → Owner UAT. Không coi health check, fixture hay kết quả V8.0 là evidence V8.1 live. Trì hoãn rekey hoặc nhập lại dữ liệu cho tới khi chứng minh không mất dữ liệu và không cộng trùng.
