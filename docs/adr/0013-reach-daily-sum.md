# ADR 0013 — Reach trong báo cáo hiệu suất quảng cáo

Ngày 2026-12-09. Quy ước do Owner yêu cầu trong đợt rà soát MARCOM-UX-UAT-01.

Báo cáo V5 hiển thị một chỉ số Reach. Trường `reach` cộng các giá trị Reach ngày do nền tảng gửi cho các bản ghi thuộc đúng cấp và bộ lọc hiện tại. Tổng qua nhiều ngày hoặc thực thể có thể đếm trùng người xem. Các dòng có hoạt động mà thiếu Reach làm tổng tương ứng ở trạng thái chưa xác định. Tần suất tiếp tục dùng giá trị nền tảng hoặc tính theo Reach của một bản ghi ngày.

Trường `reach_daily_sum` tiếp tục trả cùng giá trị trong JSON để tương thích. Preset, báo cáo đã lưu và tệp xuất quy về cột `reach`. Quy ước áp dụng cho báo cáo hiệu suất Meta/TikTok V5 và giữ nguyên định nghĩa các chỉ số nguồn của nền tảng. Kiểm thử phát hành theo [MARCOM-UX-UAT-01](../evidence/MARCOM-UX-UAT-01.md).

Bổ sung theo Owner ngày 2026-12-09. Ba chỉ số nền tảng bắt buộc của bảng hiệu suất quảng cáo V5 là Chi tiêu, C1 (Reach) và C2 (Click), theo thứ tự đó. C2 lấy tổng lượt nhấp theo nền tảng. Preset, cấu hình cột và Copilot giữ cả ba chỉ số. [Bằng chứng kiểm thử](../evidence/MARCOM-UX-UAT-02.md)
