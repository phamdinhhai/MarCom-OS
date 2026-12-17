# ADR-0019: Ad-level C1, dashboard priority lists and share charts

Ngày 2026-12-17. Theo yêu cầu cập nhật giao diện MarCom.

## Quyết định

- C1 báo cáo lấy từ lượt tiếp cận theo bản ghi quảng cáo và ngày. Giá C1 và C2/C1 dùng cùng chỉ số này.
- Tổng quan hiển thị tối đa năm quảng cáo mỗi nhóm theo ngưỡng KPI `any_bad` và `all_good`, sắp theo chi phí giảm dần.
- Biểu đồ tròn biểu diễn tỷ trọng của chỉ số có thể cộng gộp khi có số liệu tương thích.
- Nội dung quảng cáo hiển thị ROAS bằng doanh thu thực thu đã gán cho quảng cáo chia cho chi phí cùng quảng cáo trong kỳ.
- URL Báo cáo của tôi chuyển về Hiệu quả Marketing.

## Bằng chứng

- Python 96/96, Vitest 33/33, Cloud typecheck và Next build 64/64. Chromium kiểm thử giao diện trên viewport 1.440 và 390 px bằng API fixture.
- Cấu hình cũ có `c1_account` được đọc dưới dạng C1 duy nhất. [Checkpoint](../north-star/RESUME.md)
