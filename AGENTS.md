# AGENTS.md — MarCom OS

## Mission
Xây dựng nền tảng Marketing & Commerce Intelligence đa tenant. Ưu tiên **Adopt → Adapt → Integrate → Build**; pilot read-only trước, dùng source hiện có, không tự xây lại SDK/BI/workflow engine. Kế hoạch khởi tạo 2026-12-03; chưa có bằng chứng build hoặc live API trong repo dự án.

## Bắt đầu mỗi phiên
1. Đọc [docs/README.md](docs/README.md), [CURRENT_STATE](docs/delivery/CURRENT_STATE.md), [TASKS](docs/delivery/TASKS.md), [ROADMAP](docs/delivery/ROADMAP.md).
2. Kiểm tra working tree, package manifests, migrations và các test thực tế. Không giả định file/app tồn tại chỉ vì được mô tả trong docs.
3. Chọn một task READY hoặc task IN_PROGRESS được giao; xác minh dependencies. Đọc tài liệu được liên kết tại task; không mở rộng scope ngoài acceptance criteria.
4. Trước khi viết code, tìm module upstream trong [REPOSITORY_REGISTER](docs/integrations/REPOSITORY_REGISTER.md). Ưu tiên chạy độc lập, import package, adapter mỏng. Ghi lại repo, commit, license, phạm vi và evidence vào [SOURCE_AUDIT](docs/integrations/SOURCE_AUDIT.md).
5. Nếu cần quyền hoặc credential chưa có, đánh dấu BLOCKED, ghi rõ blocker, chuyển sang task độc lập hoặc CSV fallback. Không tự tìm secret, giả lập success hoặc dùng cookie/reverse engineering để vượt quyền.

## Rules không được vi phạm
- Tenant ID lấy từ session/authorization đáng tin cậy; enforce RBAC, RLS và worker scope. Không dùng service role ở browser. Credential server-side, vault/mã hóa, không commit/log secrets hoặc PII.
- Default read-only; mọi mutation quảng cáo/commerce cần capability live-verified, preview, approval đúng payload và scope, limits, idempotency, audit, verify; không tự tăng ngân sách, chạy quảng cáo hay chốt/đòi thanh toán.
- Tách platform-reported conversions khỏi doanh thu thật; không cộng trùng revenue đa nguồn; thiếu dữ liệu = unknown, không biến thành 0. Không dựng dữ liệu demo thành dữ liệu thật.
- Không copy code repo chưa xác nhận license; GPL/AGPL/ELv2/source-available chỉ reference hoặc dùng theo license đã duyệt. Pin commit/version; ghi LICENSE/NOTICE và provenance. Không clone/fork toàn bộ nếu adapter nhỏ đủ dùng.
- Không thêm framework/service nếu giải quyết được bằng stack hiện có. Thay đổi kiến trúc, business rules, scope, provider, data contract phải có ADR; không tự sửa acceptance để hợp thức hóa test fail.
- Không thực hiện live write hoặc thay đổi production nếu chưa có approval rõ ràng. Không chạy migration phá hủy hoặc reset DB thật.

## Definition of done
Code + tests + evidence + docs; actual commands/output, file paths, limitations, gate status. Chỉ DONE khi acceptance đạt. Mock/fixture không phải live verification. Nếu không chạy được test, ghi nguyên nhân và giữ task REVIEW/BLOCKED.

## Kết thúc mỗi phiên
- Cập nhật TASKS (status, evidence, next action), CURRENT_STATE (mốc hiện tại, blocker, next tasks), append SESSION_LOG; không xóa lịch sử.
- Cập nhật capability matrix, source audit, schema/API docs khi có thay đổi; tạo ADR nếu đổi quyết định.
- Báo cáo task ID, thay đổi, test đã chạy, blocker và việc tiếp theo; không tuyên bố production-ready khi chưa qua release gate.
