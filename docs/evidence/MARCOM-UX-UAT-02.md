# MARCOM-UX-UAT-02 — Chi tiêu, C1 và C2 · 2026-12-09

Ảnh phản hồi của Owner cho thấy màn Quảng cáo ở chế độ VI thiếu Reach trong KPI và bảng, đồng thời còn nhãn tiếng Anh. Đã xác nhận cấu hình cột mặc định trong ngữ cảnh phân tích thay thế preset của Explorer bằng một danh sách thiếu Reach. Dải KPI dùng danh sách riêng cũng thiếu Reach.

- Bảng báo cáo hiệu suất Meta/TikTok V5 luôn hiển thị Chi tiêu, C1 (Reach) và C2 (Click). Preset cũ, Copilot và bộ chọn cột đều đi qua cùng quy tắc. C1 cộng Reach từng ngày theo phạm vi báo cáo. C2 dùng tổng lượt nhấp do nền tảng báo cáo.
- Explorer đặt ba cột ngay sau tên đối tượng và dùng chúng trong dải KPI. Tổng quan, Nội dung quảng cáo, Báo cáo đã lưu và các bảng chiến dịch của Kế hoạch ngân sách cũng dùng bộ ba. BI hiển thị ba KPI quảng cáo ở cấp nền tảng và thời gian.
- Đã Việt hóa các tiêu đề cột, KPI, bộ lọc, bộ chọn cột, phân trang và các nhãn chính ở Quảng cáo, Nội dung quảng cáo, Báo cáo, BI, Trung tâm tối ưu, Dữ liệu và Đồng bộ. Các tên quảng cáo, hồ sơ và thông báo nguồn có thể do người dùng hoặc nền tảng cung cấp.
- Phạm vi kiểm tra là màn hình MarCom Ads đang dùng cùng các KPI quảng cáo liên quan. Các bảng giao dịch, khách hàng, nguồn đồng bộ và lịch sử hành động giữ dữ liệu theo đúng cấp nghiệp vụ.

## Kiểm thử và bản chạy

- Python V5/V6 đạt 13/13 qua lệnh `python -B -m unittest discover -s tests -p 'test_v[56]*.py' -v`. Kiểm thử bao gồm tổng Reach nhiều ngày và C1/C2 trong dữ liệu tối ưu.
- Vitest đạt 19/19 qua `npm.cmd test -- test/v5-ads-intelligence.test.tsx test/v5-ads-ux-a11y.test.tsx test/marcom-pages.test.tsx test/v5-routing-auth-branding.test.tsx`. Đã thử cả năm cấp trong Explorer, preset cũ, bản vá cột của Copilot, cột bắt buộc trong bộ chọn, thẻ và bảng mẫu quảng cáo, báo cáo đã lưu.
- Playwright Chromium chạy component thực tế với dữ liệu fixture ở 1440 × 900 và 768 × 900. Kiểm chứng ba cột đều nằm trong vùng nhìn ban đầu, cột khóa vẫn hiện khi áp preset cũ và Copilot, chuyển VI/EN hoạt động và trang không tràn ngang. [Ảnh desktop fixture](MARCOM-UX-UAT-02-explorer-desktop.png) · [Ảnh tablet fixture](MARCOM-UX-UAT-02-explorer-tablet.png)
- PostgreSQL cục bộ có đủ Chi tiêu, C1 và C2 ở 256/256 dòng Meta và 1.052/1.052 dòng TikTok cấp chiến dịch. Kiểm tra trực tiếp bằng truy vấn đọc trên dữ liệu live đã đồng bộ.
- `npm.cmd run cloud:build` thành công, TypeScript và sinh trang 63/63. Bản `EJwyme-0WNtszgQ3-2k3W` đã chạy trên portal 3110 và Data Engine 4173. Màn đăng nhập và health trả 200. Các trang cần đăng nhập trả 307 từ phiên kiểm tra. PostgreSQL giữ nguyên volume và số dòng trước/sau (5.137 quảng cáo-ngày live, 38.322 khách hàng, 13.046 thanh toán).
- Browser UAT có phiên Owner vẫn REVIEW. Ảnh fixture chỉ kiểm tra giao diện và hành vi cột.
