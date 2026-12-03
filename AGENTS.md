# AGENTS.md — MarCom OS

## Mission
Triển khai Marketing & Commerce cho nội bộ theo **Clone full application → Run → Adopt → Customize → Integrate → Build only missing functions**. Chạy nguyên ứng dụng upstream trong môi trường riêng trước khi tùy biến. Khi Main Application đạt kiểm thử, giữ MarCom hiện tại làm Analytics & Data Engine.

## Bắt đầu mỗi phiên
1. Đọc [docs/README.md](docs/README.md), [CURRENT_STATE](docs/delivery/CURRENT_STATE.md), [TASKS](docs/delivery/TASKS.md), [ROADMAP](docs/delivery/ROADMAP.md) và [North Star](docs/north-star/README.md), gồm [chỉ dẫn thực thi](docs/north-star/LONG_PHASE_AGENT_INSTRUCTION.md), [goal register](docs/north-star/GOAL_REGISTER.md) và [checkpoint](docs/north-star/RESUME.md).
2. Kiểm tra working tree, package manifests, migrations và các test thực tế. Không giả định file/app tồn tại chỉ vì được mô tả trong docs.
3. Chọn một task READY hoặc task IN_PROGRESS được giao; xác minh dependencies. Đọc tài liệu được liên kết tại task; không mở rộng scope ngoài acceptance criteria.
4. Trước khi viết code, tìm ứng dụng upstream trong [REPOSITORY_REGISTER](docs/integrations/REPOSITORY_REGISTER.md). Clone, pin commit, build, chạy và kiểm thử trên browser. Dùng module hoặc adapter cho các chức năng còn thiếu. Ghi repo, commit, license, phạm vi và evidence vào [SOURCE_AUDIT](docs/integrations/SOURCE_AUDIT.md).
5. Nếu cần quyền hoặc credential chưa có, đánh dấu BLOCKED, ghi rõ blocker, chuyển sang task độc lập hoặc CSV fallback. Không tự tìm secret, giả lập success hoặc dùng cookie/reverse engineering để vượt quyền.

## Rules không được vi phạm
- Tenant ID lấy từ session/authorization đáng tin cậy; enforce RBAC, RLS và worker scope. Không dùng service role ở browser. Credential server-side, vault/mã hóa, không commit/log secrets hoặc PII.
- Default read-only; mọi mutation quảng cáo/commerce cần capability live-verified, preview, approval đúng payload và scope, limits, idempotency, audit, verify; không tự tăng ngân sách, chạy quảng cáo hay chốt/đòi thanh toán.
- Tách platform-reported conversions khỏi doanh thu thật; không cộng trùng revenue đa nguồn; thiếu dữ liệu = unknown, không biến thành 0. Không dựng dữ liệu demo thành dữ liệu thật.
- Pin commit/version và ghi LICENSE/NOTICE cùng provenance. Chỉ adopt code có license đã xác nhận. GPL/AGPL/ELv2/source-available dùng làm tham khảo hoặc triển khai theo license đã duyệt. Phân biệt Community và Pro, giữ kiểm tra license và tuân thủ điều kiện AGPL.
- Không thêm framework/service nếu giải quyết được bằng stack hiện có. Thay đổi kiến trúc, business rules, scope, provider, data contract phải có ADR; không tự sửa acceptance để hợp thức hóa test fail.
- Không thực hiện live write hoặc thay đổi production nếu chưa có approval rõ ràng. Không chạy migration phá hủy hoặc reset DB thật.

## Fork-first evaluation
- Bảo toàn workspace, lịch sử và DB hiện tại. Dùng worktree hoặc clone riêng, database và credentials test riêng cho từng upstream.
- So sánh login, navigation, chức năng thực tế, license và khả năng vận hành. Lưu evidence giao diện nguyên bản trước khi tùy biến.
- Tích hợp REST, MCP, CLI, n8n, webhook hoặc liên kết nội bộ. Giữ biên xác thực của từng subsystem.
- Lặp CHECK → IDENTIFY GOAL → IMPLEMENT → TEST → VERIFY → ARCHIVE → CONTINUE. Ưu tiên regression và security, tiếp đến kết nối được ủy quyền và luồng dùng được. Ghi checkpoint khi hết công việc khả thi hoặc chạm giới hạn phiên. Giữ cổng owner approval và UAT cho INS và xác nhận phạm vi trước khi triển khai ENS.

## Definition of done
Code + tests + evidence + docs; actual commands/output, file paths, limitations, gate status. Chỉ DONE khi acceptance đạt. Mock/fixture không phải live verification. Nếu không chạy được test, ghi nguyên nhân và giữ task REVIEW/BLOCKED.

## Kết thúc mỗi phiên
- Cập nhật TASKS (status, evidence, next action), CURRENT_STATE (mốc hiện tại, blocker, next tasks), append SESSION_LOG; không xóa lịch sử.
- Cập nhật GOAL_REGISTER và RESUME sau mỗi vòng. Chỉ thêm goal vào GOAL_ARCHIVE khi đạt đúng mức evidence và owner approval tương ứng. Ghi local checkpoint sau kiểm thử và rà soát file được stage.
- Cập nhật capability matrix, source audit, schema/API docs khi có thay đổi; tạo ADR nếu đổi quyết định.
- Báo cáo task ID, thay đổi, test đã chạy, blocker và việc tiếp theo; không tuyên bố production-ready khi chưa qua release gate.
