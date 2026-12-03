# PRD — Product requirements

## Mục tiêu
Cho doanh nghiệp xem chi phí marketing, doanh thu thật, hiệu quả và lợi nhuận đóng góp; quản trị nhiều tài khoản quảng cáo, gian hàng và CRM; sau đó tương tác ngược với nền tảng một cách có kiểm soát. Ưu tiên Việt Nam, mở rộng quốc tế. Người dùng: chủ doanh nghiệp, marketing manager, analyst, operator, admin.

## Internal MVP

Chọn Main Application từ ứng dụng upstream đã build và chạy. Giữ đăng nhập, navigation, workflow và nghiệp vụ sẵn có. Tích hợp Commerce, Analytics và audit dưới dạng subsystem độc lập khi phù hợp. Ưu tiên kết nối nền tảng, campaign, đơn hàng, catalog, đối soát doanh thu/lợi nhuận và marketing audit. Billing, public signup, SSO tổng quát và tối ưu SaaS thương mại được hoãn. [ADR-0009](../adr/0009-fork-first-internal-product.md)

Internal North Star cần G01–G16 và năm hành trình UAT. Pilot bắt đầu từ một nguồn Ads và một nguồn Sales đã ủy quyền. INS mở rộng tới sáu nguồn core, Lazada và một CRM Việt Nam, attribution có bằng chứng, hai thao tác ghi đã duyệt và nghiệm thu vận hành nội bộ. ENS theo phạm vi owner xác nhận. [Blueprint](../north-star/02_PRODUCT_BLUEPRINT.md) · [Acceptance](../north-star/08_ACCEPTANCE_TESTS.md)

## Phạm vi và mốc
| Mốc | Scope | Outcome |
|---|---|---|
| D5 first demo | 1 ads + 1 sales source (live nếu có quyền; CSV nếu không) | Spend + net revenue + MER, filter ngày, freshness |
| D10 pilot | Meta + một Ads khác nếu sẵn quyền, 1 nguồn doanh thu thật, sync định kỳ | Dashboard nội bộ, đối soát, cách ly tenant, log lỗi |
| W3–4 MVP | Meta/Google/TikTok, Shopee/TikTok Shop, một POS/CRM, tùy quyền | Kết nối nhiều account, order/refund, profit coverage, lead/order mapping |
| Sau gate | Conversion upload, pause/resume, chỉnh budget, thêm Lazada/POS | Preview/approval/audit; không bật ghi mặc định |
| Later | Shopify, Amazon, Haravan, Nhanh.vn, Zalo OA, AI audit, MMM | Chỉ thêm khi có nhu cầu, quyền và dữ liệu đủ |

## Functional requirements
- FR-01: Organization + RBAC; tạo/kết nối/revoke tài khoản, test connection, trạng thái scopes và capability.
- FR-02: Sync accounts, campaigns, ad groups, ads, daily metrics; initial backfill, incremental, re-fetch window.
- FR-03: Sync stores, orders, items, status, refunds; fees/COGS khi có nguồn; tránh trùng giữa POS và marketplace.
- FR-04: Dashboard spend, impressions/clicks, platform conversions, actual orders/revenue, MER, data coverage; filter tenant, account/store/date/currency; drill-down campaign, source và freshness.
- FR-05: Tracking touchpoints, lead → order/payment mapping; unknown source và attribution coverage; không ép gán doanh thu.
- FR-06: Conversion upload từ order/payment tin cậy, có quyền/consent và chống trùng (gated).
- FR-07: Write-back qua approval; trước tiên pause/resume hoặc budget update đã xác minh; không tự động chạy chiến dịch.
- FR-08: CSV import có mapping, validation, idempotency, label nguồn; dùng fallback không giả danh live.
- FR-09: AI read-only phân tích data chuẩn; optional sau pilot.

## Non-goals MVP
Không thay thế ERP/POS, kho vận/kế toán, social scheduler, full marketing automation, MMM, auto bidding, billing SaaS hoàn chỉnh hoặc reverse-engineered APIs. Dùng giao diện của Main Application hoặc subsystem đã đáp ứng workflow.

## Acceptance cấp sản phẩm
Dashboard đối soát được theo cùng account/date/currency/timezone/attribution window; revenue không double count; dữ liệu stale/missing được hiển thị; 1 live Ads + 1 live sales mới gọi là pilot live. CSV-only chỉ là demo. External release cần quyền/API review, license, security, vận hành được xác minh.

## Assumptions chưa được xác nhận
2–3 kỹ sư trong 10 ngày làm việc; 5 ngày nếu solo với 1 Ads + 1 Sales + BI. API credentials và approval là dependency, không cam kết thời điểm. Stack TypeScript/Supabase/n8n/Metabase là baseline đề xuất; thích ứng với repo đang có.
