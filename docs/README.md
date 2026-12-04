# MarCom OS — Engineering documentation

**Baseline:** 2026-12-03 • v1.0 • Fast-track • Vietnamese docs, English code identifiers.

Workspace đã có migration Supabase, công cụ import CSV và kiểm thử báo cáo bằng fixture. `AGENTS.md` quy định quy trình triển khai. Xem [CURRENT_STATE](delivery/CURRENT_STATE.md) để biết trạng thái hiện tại và [RUNBOOK](engineering/RUNBOOK.md) để chạy kiểm thử cục bộ.

## Reading map
| Cần làm gì | Đọc |
|---|---|
| Thực thi Internal North Star | [North Star](north-star/README.md), [goal register](north-star/GOAL_REGISTER.md), [checkpoint](north-star/RESUME.md) |
| Hiểu sản phẩm và scope | [PRD](product/PRD.md), [BUSINESS_RULES](product/BUSINESS_RULES.md) |
| Hiểu kiến trúc | [SYSTEM_DESIGN](architecture/SYSTEM_DESIGN.md), [DATA_MODEL](architecture/DATA_MODEL.md), [API_CONTRACTS](architecture/API_CONTRACTS.md) |
| Chọn và tái sử dụng repo | [REPOSITORY_REGISTER](integrations/REPOSITORY_REGISTER.md), [SOURCE_AUDIT](integrations/SOURCE_AUDIT.md), [CAPABILITY_MATRIX](integrations/CAPABILITY_MATRIX.md), [CONNECTOR_PLAYBOOK](integrations/CONNECTOR_PLAYBOOK.md) |
| Triển khai theo thứ tự | [ROADMAP](delivery/ROADMAP.md), [TASKS](delivery/TASKS.md), [CURRENT_STATE](delivery/CURRENT_STATE.md) |
| Bảo mật và test | [SECURITY](engineering/SECURITY.md), [TEST_PLAN](engineering/TEST_PLAN.md), [RUNBOOK](engineering/RUNBOOK.md), [CONTRIBUTING](engineering/CONTRIBUTING.md) |
| Cấu hình kết nối pilot | [OWNER_ACTIONS](OWNER_ACTIONS.md) |
| Handoff và quyết định | [SESSION_LOG](delivery/SESSION_LOG.md), [RISKS](delivery/RISKS.md), [ADR index](adr/README.md), [templates](templates/README.md) |

## Thứ tự ưu tiên tài liệu
Yêu cầu người dùng đã xác nhận > business rules/security bất biến > ADR đã được chấp thuận > PRD/architecture > task. Khi mâu thuẫn, ghi blocker và xin quyết định; không tự nới scope. TASKS là nguồn trạng thái task duy nhất; CURRENT_STATE là snapshot. SOURCE_AUDIT và CAPABILITY_MATRIX là nguồn evidence tích hợp. Tất cả trạng thái ban đầu là chưa xác minh, kể cả repo đã được khảo sát metadata/README/source tree ở bước nghiên cứu.

## Khởi động
Từ thư mục gốc, cài package bằng `npm.cmd ci --ignore-scripts` rồi chạy `python -B scripts/local_dashboard.py`. Mở `http://127.0.0.1:4173` và chọn **Open fixture workspace**. Xem các lệnh kiểm thử và cách kết nối môi trường dev đã được cấp quyền trong [RUNBOOK](engineering/RUNBOOK.md).
