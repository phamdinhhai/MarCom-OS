# MarCom OS | North Star execution pack

**Version 1.0 — 2026-12-03 — Internal-first / Fork-first**

Đây là tài liệu bổ sung cho project hiện hữu, không thay thế lịch sử P0-001…P0-004. Mục tiêu là dùng nguyên các ứng dụng/module upstream tối đa, có sản phẩm thực tế nhanh, sau đó hoàn thiện Marketing → Revenue → Profit và quản trị hai chiều. Các tiêu chí trong pack là đề xuất để owner phê duyệt khi áp dụng, không phải kết quả test đã đạt.

## Cách đưa vào project
1. Giải nén ZIP tại root để có `docs/north-star/`. Không ghi đè docs cũ hoặc database.
2. Gửi nguyên [LONG_PHASE_AGENT_INSTRUCTION.md](LONG_PHASE_AGENT_INSTRUCTION.md) cho coding agent. Agent đọc AGENTS.md hiện tại và lập ADR điều chỉnh quy tắc cũ “không fork full app nếu adapter đủ” thành “ưu tiên adopt ứng dụng nguyên khối nếu giảm thời gian đến chức năng sử dụng được”. Giữ nguyên security, approval và license gate. Owner cho phép thay đổi định hướng khi giao instruction này; các quyền live vẫn cần ủy quyền riêng.
3. Agent kiểm tra Git/workspace thực tế trước khi cập nhật `AGENTS.md` bằng [AGENTS_APPENDIX.md](AGENTS_APPENDIX.md), thêm link pack vào `docs/README.md`, reconcile roadmap/backlog và ghi ADR mới không trùng số. Không đánh dấu task cũ DONE lại chỉ vì đổi kiến trúc.
4. [GOAL_REGISTER.md](GOAL_REGISTER.md) là register cấp outcome; `docs/delivery/TASKS.md` vẫn là task board thực thi. [GOAL_ARCHIVE.md](GOAL_ARCHIVE.md) lưu evidence mục tiêu đã đạt; [RESUME.md](RESUME.md) là điểm tiếp tục phiên. Không duy trì hai task board độc lập.

## Thứ tự đọc
| File | Vai trò |
|---|---|
| [01_NORTH_STAR.md](01_NORTH_STAR.md) | Mục tiêu, scope, personas, ngưỡng dừng |
| [02_PRODUCT_BLUEPRINT.md](02_PRODUCT_BLUEPRINT.md) | Các module, luồng nghiệp vụ và UX đích |
| [03_FORK_FIRST_ARCHITECTURE.md](03_FORK_FIRST_ARCHITECTURE.md) | Main app, subsystem, adopt nguyên ứng dụng, tránh rebuild |
| [04_REPOSITORY_SHORTLIST.md](04_REPOSITORY_SHORTLIST.md) | Top repo và playbook đấu nối |
| [05_REPOSITORY_CATALOG.md](05_REPOSITORY_CATALOG.md) | Dan mục rộng theo lĩnh vực, gồm cả lead chưa xác minh |
| [06_PROVIDER_MATRIX.md](06_PROVIDER_MATRIX.md) | Phạm vi provider, auth/read/write, live gates |
| [07_DATA_AND_ATTRIBUTION.md](07_DATA_AND_ATTRIBUTION.md) | Doanh thu, identity, attribution, reconcile |
| [08_ACCEPTANCE_TESTS.md](08_ACCEPTANCE_TESTS.md) | Test IDs, expected outcomes, negative tests |
| [09_LONG_PHASE_ROADMAP.md](09_LONG_PHASE_ROADMAP.md) | Dependency, long-phase, fallback, timebox |
| [GOAL_REGISTER.md](GOAL_REGISTER.md) | Trạng thái mục tiêu và điều kiện nghiệm thu |
| [GOAL_ARCHIVE.md](GOAL_ARCHIVE.md) | Archive chỉ cho mục tiêu đã có evidence |
| [RESUME.md](RESUME.md) | Handoff, next action, blockers |
| [LONG_PHASE_AGENT_INSTRUCTION.md](LONG_PHASE_AGENT_INSTRUCTION.md) | Instruction thực thi xuyên phiên |
| [AGENTS_APPENDIX.md](AGENTS_APPENDIX.md) | Quy tắc ngắn để ghép vào root AGENTS.md |
| [SOURCE_NOTES.md](SOURCE_NOTES.md) | Nguồn căn cứ và giới hạn xác minh |

## Baseline đã biết
P0-004 (báo cáo owner): commit `d7e90fc`, branch main local, 6 provider fixture E2E, 7 migration, 11 contract tests, 8 UI screens. Direct operations, manual fixture sync, server-side pilot profile, RLS, job ledger và CSV reporting hoạt động theo báo cáo. Chưa có live read, production auth/hosted worker/n8n runtime, settlement policy chưa chốt. P0-005/pivot thực tế sau đó chưa được cung cấp. Không giả định Adport Cloud/Nalarin/VentaSync đã chạy. Hãy xác minh lại workspace và ưu tiên công việc chưa đạt.
