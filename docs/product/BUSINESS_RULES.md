# Business rules — canonical semantics

| ID | Quy tắc |
|---|---|
| BR-01 | Spend, currency, timezone, attribution window lấy từ nguồn; lưu nguyên bản và normalized. Không cộng nhiều currency nếu thiếu FX có nguồn và ngày hiệu lực. |
| BR-02 | Platform conversions/value do Ads báo cáo tách khỏi order/payment thật. Không cộng conversion value Google + Meta + TikTok thành doanh thu thực. |
| BR-03 | Gross sales = tổng giá trị bán hàng theo chính sách đã chọn (ghi rõ discount/tax/shipping); net revenue = gross sales − refunds/adjustments không trùng. Không tính cancelled/unpaid vào paid revenue. |
| BR-04 | Contribution profit = net revenue − net COGS − phí sàn/thanh toán/vận chuyển − ad spend − biến phí khác. Thiếu cấu phần trọng yếu => unknown/partial, hiển thị coverage; không gọi là net income. |
| BR-05 | MER = actual net revenue / ad spend cùng phạm vi/kỳ/FX; denominator 0 => N/A. Platform ROAS = platform conversion value / platform spend. First-party ROAS = attributed actual revenue / spend. |
| BR-06 | CPA/CAC dùng denominator xác định rõ: conversions, paid customers mới, hoặc qualified leads. Không đánh đồng lead với sale. |
| BR-07 | Một order thật chỉ được tính một lần trên toàn tenant. Marketplace/POS/CRM trùng order phải match bằng external reference có bằng chứng; chưa match thì chọn source of truth hoặc quarantine, không sum mù. |
| BR-08 | Attribution chỉ dùng evidence (UTM, click ID, referral, customer/order reference hợp lệ). Không infer identity từ tên hoặc số liệu tổng hợp. Unknown phải được giữ. |
| BR-09 | Phân bổ trên một order/model version không vượt net revenue đủ điều kiện; refund điều chỉnh attribution theo policy. Attribution không chứng minh incrementality. |
| BR-10 | Purchase conversion chỉ sinh từ payment/order state đáng tin cậy; agent/chat không tự xác nhận thanh toán, chốt đơn hoặc yêu cầu chuyển tiền. Consent, platform policy, dedup bắt buộc. |
| BR-11 | Write-back mặc định disabled. Approval chỉ cho đúng tenant/account/object/action/payload version, TTL; read-after-write; không retry mù khi timeout. |
| BR-12 | Freshness và partial coverage hiển thị rõ; failed sync không ghi đè dữ liệu trước bằng 0; checkpoint chỉ commit sau ghi thành công. |

## Ví dụ test
- Đơn Shopee 1.000.000đ đồng thời xuất hiện ở POS với cùng external reference: doanh thu thật 1.000.000đ, không 2.000.000đ.
- Meta báo 1.000.000đ conversion value, Google báo 1.000.000đ cùng order: lưu hai platform metrics, doanh thu thật vẫn 1.000.000đ.
- Gross 500 triệu, refund 30, COGS đã điều chỉnh 200, fees 50, ads 100, biến phí 40: net 470, contribution 80 triệu, MER 4,7x. Nếu COGS thiếu: profit unknown.
- 1.000.000đ order có two-touch model 40/60: 400.000đ và 600.000đ; khi hoàn 200.000đ, phân bổ lại 320.000đ và 480.000đ nếu chính sách theo tỷ lệ.
