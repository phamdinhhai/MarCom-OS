# MARCOM-UX-UAT-01 — Rà soát MarCom Ads ngày 2026-12-09

Phạm vi kiểm tra gồm mã nguồn đang làm việc, ảnh chụp V8 có sẵn và dữ liệu nguồn live trong PostgreSQL cục bộ. Các truy vấn dùng giao dịch chỉ đọc và giới hạn ở một workspace. Portal cục bộ trả HTTP 307 về đăng nhập khi truy cập không có phiên. Khâu kiểm thử trình duyệt có đăng nhập trên bản sửa vẫn ở trạng thái REVIEW.

| Vấn đề | Kết quả |
|---|---|
| Ngôn ngữ VI | Creatives ghi trực tiếp các nhãn All Platforms, All Accounts, Sort và Compare. Bộ chọn cột ghi trực tiếp Customize Columns và Search metrics. Reports còn trạng thái Running report. Ảnh giao diện Trung tâm tối ưu có các cụm Read-Only, Backtest, Contact, Creative và nội dung bản tin do engine tạo. |
| Preview | Bản grid chỉ dùng ảnh `thumbnail_url`, bảng chưa có preview. PostgreSQL có 0/9 quảng cáo Meta, 0/498 quảng cáo TikTok và 0/498 mẫu TikTok có thumbnail. Không có bản ghi mẫu Meta riêng. Nhánh TikTok dựng mẫu từ báo cáo hiệu suất và không lấy tệp media. Nguồn dữ liệu đọc media đúng phạm vi và khả năng tải ảnh/phát video chưa được xác minh. |
| Reach | `reach` là tổng giá trị Reach từng ngày ở cấp báo cáo. Một người có thể được đếm lại qua các ngày hoặc các thực thể. Các bảng hiệu suất ở Tổng quan, Quảng cáo, Nội dung quảng cáo và Báo cáo dùng một cột mặc định. Bảng so sánh mẫu và tệp CSV/XLSX dùng cùng định nghĩa. Preset cũ được chuẩn hóa khi mở. |
| Hook % | `mcp-live-runner.ts` chuẩn hóa Meta `3_second_video_plays` và TikTok `video_watched_2s`. Reporting lấy tổng lượt xem 3 giây nếu có, hoặc tổng lượt xem 2 giây, rồi chia cho tổng impressions. Meta thiếu tử số 3 giây trên cả 288 dòng ngày cấp quảng cáo, gồm 24 dòng có impressions. TikTok có tử số 2 giây trên 1.701/1.701 dòng cấp quảng cáo. Tỷ lệ gộp hai nền tảng hoặc gộp khi thiếu tử số có thể gây sai lệch. Chưa đối soát theo mẫu và ngày với Ads Manager. |
| Bố cục | Ảnh 768 px cho thấy cặp ngày bị tách hàng và đơn vị VND xuống dòng. Ảnh Trung tâm tối ưu 1440 px cho thấy tên chiến dịch dài đẩy nhóm nút xuống hàng. Cần kiểm tra trên bản trình duyệt đã sửa ở mobile, tablet và desktop, gồm tên dài và bảng rộng. |
| Trung tâm tối ưu | Sửa liên kết sang đúng tài khoản, chiến dịch và kỳ phân tích. Mục rà soát chỉ dẫn đến chiến dịch. Mức đổi ngân sách cần nhập rõ khi xem trước, trong giới hạn ±20%. Kiểm tra tiếp luồng giữ bộ lọc, đối chiếu bằng chứng, phê duyệt đúng payload và đánh giá D1/D3/D7 trong UAT. |

Nguồn ảnh [Tổng quan 768 px](V8-001/v8-07-overview-tablet.png) và [Trung tâm tối ưu 1440 px](V8-001/v8-04-optimization-desktop.png).

Định nghĩa video từ [Meta for Business](https://pl-pl.facebook.com/business/resources/video-advertising) và [TikTok API for Business](https://business-api.tiktok.com/portal/docs/supported-metrics-in-creative-basic-reports/v1.3).

## Kiểm thử

### Rebuild cục bộ

Build `N7DxLTsgWzKMwAYtIRpQ9` từ `npm.cmd run cloud:build` thành công (63/63 bước sinh trang). Portal và Data Engine đã khởi động lại trên 3110/4173. `/login`, `/healthz` và 12/12 tệp JS/CSS trả 200. Các trang bảo vệ trả 307 khi chưa đăng nhập. Python 13/13 và Vitest 12/12. Cùng volume `marcom-engine-pgdata`, 5.117 dòng Ads live, 38.322 contacts và 13.046 payments trước và sau. Không có migration chờ áp dụng. Browser UAT vẫn ở REVIEW.

### Kiểm thử trước rebuild

- `python -B -m unittest discover -s tests -p test_v5_reporting.py -v` đạt 5/5, gồm Reach nhiều ngày, tổng, kỳ so sánh, thực thể chưa có dữ liệu và cột CSV cũ.
- `python -B -m unittest discover -s tests -p test_v6_business_intelligence.py -v` đạt 8/8, gồm liên kết đúng chiến dịch và kiểm tra rào chắn hành động.
- Trong `apps/adport/apps/cloud`, `npm.cmd test -- test/v5-ads-intelligence.test.tsx test/v5-ads-ux-a11y.test.tsx test/marcom-pages.test.tsx` đạt 12/12. `npx.cmd --no-install tsc --noEmit --incremental false` thành công.
- Đọc `ad_fact_daily` bằng `docker exec marcom-engine-db psql`, chạy `query_v5_ads` riêng với 154 dòng live tài khoản/ngày đã ẩn danh. Các hàng, tổng và chuỗi ngày đều khớp 3.781.958 từ 2026-11-08 đến 2026-12-09.
- Checkpoint giữ trong working tree cùng các sửa đổi từ trước. Chưa kiểm thử trình duyệt cho bản sửa và chưa triển khai.
