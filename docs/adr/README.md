# Architecture decision records

Baseline decisions are **proposed**, not proof of implemented infrastructure. Accept/reject with owner after inspecting target repo. Supersede old ADR rather than rewriting its history.

| ADR | Decision | State |
|---|---|---|
| [0001](0001-reuse-first.md) | Adopt/adapt thin wrappers; choose one runtime | Proposed |
| [0002](0002-data-platform.md) | Supabase + internal n8n + internal BI | Proposed |
| [0003](0003-read-only-and-attribution.md) | Read-only default, evidence-based revenue | Proposed; safety rules mandatory |
| [0004](0004-csv-fallback-contract.md) | CSV fallback, reporting grain and worker scope | Accepted for development fixtures |
| [0005](0005-local-dashboard-and-pilot-defaults.md) | Loopback SQL dashboard and provisional VND/Ho Chi Minh City defaults | Accepted for local slice; pilot policy provisional |
| [0006](0006-provider-evidence-and-optional-bi.md) | Scoped provider writes, separate settlement evidence and optional Metabase | Accepted for implementation and fixtures |
| [0007](0007-direct-provider-operations.md) | Direct reads, connection activation and product evidence | Accepted for internal pilot implementation |
| [0008](0008-product-reporting-and-audit.md) | Product reporting, campaign Insights and optional offline diagnostics | Accepted for local implementation |
| [0009](0009-fork-first-internal-product.md) | Evaluate complete upstream apps and adopt the internal product | Accepted |

| [0013](0013-reach-daily-sum.md) | Dùng Reach cộng theo ngày trong các báo cáo hiệu suất quảng cáo V5 | Owner xác nhận quy ước |
| [0014](0014-v8-production-real-data-and-owner-ai-hub.md) | V8.0 Real-Data-Only, Google Sheets SERIAL_NUMBER, Master Dictionaries & Owner-Controlled AI Hub | Accepted for V8.0 |
| [0015](0015-v81-business-reporting-and-kpi-evidence.md) | V8.1: Bằng chứng và phạm vi báo cáo Marketing–Sale | Đề xuất; đang kiểm chứng |
| [0016](0016-v82-unified-ux-recharts-and-snapshot-cache.md) | V8.2: Unified Filter UX, Recharts Dual-Axis Trends, Side-Drawer Ads Detail & 120s Snapshot Cache | Owner đã duyệt hướng thiết kế; chờ UAT |
| [0017](0017-v83-information-architecture-workflows-and-filter-semantics.md) | V8.3: Product IA (6 Destinations), Business Workflows, Relational Facets, KPI Filter Semantics & Metric Disclosure | Accepted for V8.3; đang triển khai |
| [0019](0019-dashboard-ads-priority-c1-and-pie-charts.md) | C1 cấp quảng cáo, danh sách Ads ưu tiên, biểu đồ tròn và ROAS doanh thu/chi phí | Implemented; chờ Owner UAT |

Use [ADR template](../templates/ADR_TEMPLATE.md) for new decisions.
