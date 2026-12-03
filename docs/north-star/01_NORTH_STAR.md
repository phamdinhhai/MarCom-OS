# 01 — North Star, outcomes & scope

## North Star
Một nhân viên vận hành nội bộ có thể đăng nhập, kết nối tài khoản quảng cáo và nguồn bán hàng đã được ủy quyền từ giao diện, đồng bộ hoặc đọc trực tiếp dữ liệu, xem hiệu suất theo thời gian, đi từ campaign đến lead/đơn hàng có bằng chứng, đối soát doanh thu/chi phí/lợi nhuận và thực hiện thay đổi được phê duyệt trên nền tảng mà không phải sửa code hoặc dùng CLI cho nghiệp vụ thường ngày.

Không phải ERP thay thế toàn bộ phần mềm bán hàng; không phải generic AI agent; không phải công cụ cộng các chỉ số conversion tự báo cáo. North Star đo kết quả vận hành chứ không đo số dòng code, số adapter, số repo hay số migration.

## Personas / jobs to be done
- Owner: nhìn hiệu quả toàn doanh nghiệp, MER, doanh thu thuần, contribution, nguồn nào cần đầu tư thêm; duyệt policy doanh thu và hành động có tác động.
- Marketer: kết nối account, tìm campaign/creative, so sánh kỳ, audit, đề xuất thay đổi; truy cập trực tiếp nền tảng khi cần.
- Sales/Commerce operator: xem đơn, SKU, gian hàng, return, settlement; đối soát nguồn; điều chỉnh inventory/price khi được duyệt.
- Analyst: kiểm tra provenance, coverage, data freshness, attribution method, xuất báo cáo, kiểm tra chênh lệch.
- Admin: cấu hình app credentials/vault một lần, membership, asset, quyền, lịch sync, xử lý lỗi và revoke.

## Hai mốc, không nhập nhằng
**Internal North Star (INS)** — bắt buộc tất cả G01–G16 trong register. Một portal nội bộ deploy được, ít nhất 1 workspace thực, cả 3 Ads (Meta/Google/TikTok) và cả 3 nguồn commerce/POS đã có adapter (Shopee/TikTok Shop/KiotViet) có live read được ủy quyền, ít nhất một Ads + một Sales nguồn có sync lịch sử và reconcile E2E (sau đó hoàn tất sync cho 6 nguồn), canonical revenue từ ít nhất 1 nguồn thật, attribution deterministic từ ít nhất 1 đường lead/order thật có bằng chứng, audit read-only, thao tác write-back được kiểm chứng trên sandbox/test asset hoặc asset thật có approval riêng: tối thiểu một Ads và một commerce operation. Lazada và một nguồn CRM Việt Nam (Pancake/Sapo hoặc CRM hiện có) là mục tiêu INS mở rộng bắt buộc G12, trừ khi owner xác nhận thay đổi scope bằng ADR. Không có asset/permission thì giữ BLOCKED, không đổi thành pass. Owner có thể chọn nguồn thay thế có lý do, nhưng không được gọi target ban đầu đã đạt.

**Extended North Star (ENS)** — G17–G22: mở rộng toàn bộ matrix P1, organic/social/CRM, attribution nâng cao, nhiều đơn vị/brand, automation có approval, nâng chất lượng trải nghiệm, mở rộng export và đánh giá MMM/CLV nếu đủ dữ liệu. Không bắt buộc billing, public sign-up, app marketplace, microservices hoặc SaaS scaling. MMM chỉ đạt khi dữ liệu phù hợp; không bịa dữ liệu để hoàn thành. Nếu ENS goal bị owner loại bỏ, ghi DEFERRED_OWNER và scope version, không xóa lịch sử.

## North Star scorecard (đề xuất, owner duyệt)
| Outcome | INS threshold | Evidence |
|---|---|---|
| Daily usability | 5 luồng chính hoàn thành trên UI, không sửa code | UAT video/screenshot + browser E2E |
| Connection | 6/6 core provider live read; Lazada + CRM path theo G12 | scope + sanitized response + UI |
| Freshness | Ads <= 3h, sales <= 30m nếu API/quota cho phép; SLA theo nguồn | 3 chu kỳ liên tiếp, age hiển thị |
| Data reliability | 0 duplicate trên replay, 0 cross-tenant/asset leak, 0 silent unknown→0 | DB/HTTP tests |
| Reconciliation | Spend exact ở grain/currency/timezone đã chốt hoặc chênh lệch giải thích; revenue đối soát nguồn authoritative | native export + reconciliation report |
| Attribution | 100% allocated + unattributed = eligible revenue trong scope; 1 live matched path | order/payment + touchpoint evidence |
| Write-back | 1 Ads + 1 commerce action verified trên asset được duyệt, có read-after-write và audit | preview, approval, receipt, verification |
| Internal operation | restart/recovery/backup restore thử, access chỉ người có quyền, runbook | test restore, security checklist |
| User adoption | owner/marketer/operator nghiệm thu 5 journeys | signed-off checklist |

Các ngưỡng freshness là mục tiêu đề xuất, không hứa quota. Chênh lệch do conversion restatement, rounding, refund/timezone phải có giải thích; không đặt tolerance tùy ý để pass. Không dùng live nếu chưa được owner cấp quyền, không dùng customer data trong screenshots.

## Done / stop
- INTERNAL_NORTH_STAR_ACHIEVED chỉ khi toàn bộ mục bắt buộc pass ở cấp evidence yêu cầu, có owner sign-off và internal release gate GO. Còn blocker thì INTERNAL_BLOCKED (không phải achieved).
- EXTENDED_NORTH_STAR_ACHIEVED khi mục mở rộng được phê duyệt pass, owner xác nhận. Nếu không có task runnable, checkpoint, liệt kê chính xác owner inputs và dừng phiên; resume khi điều kiện thay đổi. Không vòng lặp vô hạn hoặc chạy ngầm không được phép.
