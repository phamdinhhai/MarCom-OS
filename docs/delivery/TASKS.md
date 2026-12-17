# Task board — single source of task status

`READY` = eligible; `IN_PROGRESS`, `BLOCKED`, `REVIEW`, `DONE`, `DEFERRED` have literal meanings. Promote TODO after dependencies satisfy acceptance. The CSV path is eligible for the demo gate. Record evidence and owner on each update. IDs stable; append tasks rather than renumbering.

| ID | Pri | Task / adoption path | Dependencies | Acceptance / proof | Status |
|---|---|---|---|---|---|
| V90-01 | P0 | Gate A — Audit thực tế V8.4 (3.1 & 16.1), kiểm kê route/thành phần, lập ADR-0018 và Hợp đồng tương tác J01–J09 | V83-01 | [ADR-0018](../adr/0018-v90-product-design-rebaseline-and-workflow-contract.md), [V9-0-audit-and-contract.md](../evidence/V9-0-audit-and-contract.md), `GOAL_REGISTER.md` cập nhật `V9-01..08` | DONE |
| V90-02 | P0 | Gate B — Bản xem trước tương tác (`/dashboard/marcom/v9-preview` + chạy nhẹ không Docker `/v9-preview`), kiểm toán 16 tài khoản Ads, khóa KPI đối xứng Meta/TikTok và gói nghiệm thu Owner (`22` ảnh + `9` video `J01–J09`) | V90-01 | [V9-0-gate-b-review-package.md](../evidence/V9-0-gate-b-review-package.md), Owner phê duyệt Gate B & 4 quyết định chính sách | DONE |
| V90-03 | P0 | Gate C–D — Triển khai toàn bộ 5 lát cắt dọc lên sản xuất (`V9-03..V9-07`: Shell 6 khu vực + ẩn EN + Dữ liệu & Kết nối tiếng Việt, Tổng quan ưu tiên + 4 khối Ads thu gọn, Marketing `Ngày tạo C3` + Excel 2 tầng `Song song hai chiều`, Sale + Cohort nhúng, Doanh thu 2 trục, Thư viện Báo cáo lưu, Trung tâm tối ưu bỏ nhập ID thủ công) & chuẩn bị UAT live (`V9-08`) | V90-02 | `tsc=0`, Cloud Vitest `55/55` (8 files gồm `v9-gate-c-production.test.tsx`), Python `85/85`, `next build` PASS; chờ Owner bật lại Docker chạy UAT live `V9-08` | REVIEW (chờ UAT live trên Docker) |
| UI-2026-12-17 | P0 | Cập nhật Tổng quan, biểu đồ và chỉ số C1/ROAS theo yêu cầu Owner | V90-03 | C1 cấp tài khoản bị loại; hai danh sách Ads tốt/xấu; biểu đồ tròn; nhãn Khác; ROAS doanh thu thực thu/chi phí; URL Báo cáo của tôi chuyển hướng; focused suites và build PASS | REVIEW |
| V83-01 | P0 | Triển khai Master Instruction V8.3: Sửa lọc đa giá trị Cohort/Doanh thu, Facets quan hệ không tự xóa, ngữ nghĩa KPI chính xác, công bố mẫu số PL & L8/L6, Sitemap 4 nhóm / 5 trang báo cáo chuyên biệt, `SelectionActionBar` (không tự mở modal), `AdQuickPreview`, ngày `DD/MM/YYYY`, Trung tâm tối ưu 4 phân mục và `MarCom AI Agent` đúng ngữ cảnh | V82-01 | Python 84/84, tsc 0, Vitest 46/46, next build 0, Warm query 206ms, Facets 53.4ms, Playwright E2E `J01–J07` 0 lỗi, 8 ảnh `docs/evidence/V8-3/v83-01..08-*.png`, [ADR-0017](../adr/0017-v83-information-architecture-workflows-and-filter-semantics.md) | REOPENED (tiếp nối sang V90-01/02) |
| V82-01 | P0 | Tái thiết kế UX & hiệu năng V8.2 theo 4 quyết định Owner: UnifiedFilterBar + Cascading Facets & Conflict Auto-Guard, Snapshot Cache 120s, biểu đồ Recharts Dual-Axis/KPI Band/Brush, Ngăn trượt phải Chi tiết Ads & Bộ lọc nâng cao, hợp nhất tab Cohort D1–D30 & Doanh thu 3 góc nhìn vào BI Workspace | V81-01 | Python 81/81, tsc 0, Vitest 46/46, next build 0, Warm query 225ms, Facets 38.7ms, Playwright Desktop & Tablet 0 lỗi, 8 ảnh `docs/evidence/V8-2/v82-01..08-*.png`, [ADR-0016](../adr/0016-v82-unified-ux-recharts-and-snapshot-cache.md) | REVIEW (tiếp nối sang V83-01) |
| V81-01 | P0 | Tiếp nối master instruction V8.1 của phiên Codex; sửa lỗi tính đúng báo cáo, so sánh/khôi phục và KPI scoped | R01 đã adopt; DB cô lập cho migration; Owner cho đối soát/UAT | Unknown khác 0; L8 có bằng chứng; comparison và export đúng scope; SQL, đối soát nguồn và browser có xác thực; [evidence](../evidence/V8-1-review.md) | REVIEW (live-verified; chờ Owner UAT) |
| BOOT-01 | P0 | Inspect existing repo; select existing framework; minimal dev env, env.example and gitignore | — | actual inventory, install/test commands, no secrets | DONE |
| SRC-01 | P0 | Timeboxed source audit R01–09, R12–14, R18–20, R30–32 | — | pinned candidates, license, actual commands, fallback decision, source audit evidence | DONE |
| AUTH-01 | P0 | Inventory authorized provider assets/permissions; start required app review | — | connection refs, requested/granted scopes and blockers; no tokens in docs | REVIEW |
| DB-01 | P0 | Minimal Supabase schema, RLS, memberships, connection/job tables | BOOT-01 | migrations apply dev; tenant negative tests; scoped worker design | DONE |
| ADS-01 | P0 | Run Adport R01 read spike; fallback R02–08 per provider | BOOT-01,SRC-01,AUTH-01 | one authorized account discovery + bounded daily report or explicit blocked reason | REVIEW |
| SALES-01 | P0 | Select one accessible POS/CRM/shop SDK; bounded read spike | BOOT-01,SRC-01,AUTH-01 | order/items/status from actual source, or blocked reason | REVIEW |
| JOB-01 | P0 | Adopt internal n8n scheduler + Postgres job ledger; minimal worker only if needed | DB-01 | enqueue, lock, checkpoint, retry/replay test; no embedded tokens in workflow export | REVIEW |
| ADS-02 | P0 | Thin wrapper for chosen ads runtime; canonical daily metrics and backfill | ADS-01,DB-01,JOB-01 | T03–05 pass; currency/context/freshness stored | TODO |
| SALES-02 | P0 | Thin order/refund adapter and canonical order model | SALES-01,DB-01,JOB-01 | T03/04/06; order dedup/status/refunds correct | TODO |
| CSV-01 | P0 | Validated import for ads and sales, dry-run and source label | DB-01 | T10; synthetic fixtures; import idempotent, clear CSV-only | DONE |
| BI-01 | Optional | Adopt private Metabase or existing BI | DB-01 | private connection, scoped dashboard access, license decision | REVIEW |
| DATA-01 | P0 | Adapt dbt reporting semantics into SQL views; net revenue/MER/coverage | DB-01 | T07 on fixtures, canonical metric definitions documented | DONE |
| DEMO-01 | P0 | End-to-end D5 report | DATA-01,BI-01A; ADS-02+SALES-02 OR CSV-01 | reconcile ads and revenue, declare actual source coverage; no fake live | REVIEW |
| ADS-03 | P1 | Add Google/TikTok/Meta remaining providers, one at a time | ADS-02,SRC-01,AUTH-01 | separate T02–05 evidence per provider; no overlapping ingestion | TODO |
| SALES-03 | P1 | Add Shopee/TikTok Shop or Vietnam POS not yet used; dedup order references | SALES-02,SRC-01,AUTH-01 | T06/07 per provider; unknown links quarantined | TODO |
| QA-01 | P0 | Expiry, 429, replay, failed data, webhook signature where used | JOB-01,ADS-02,SALES-02 | T03/04/09; sanitized reports | TODO |
| SEC-01 | P0 | Full tenant isolation, credential safety, revoke, scope for product dashboard and any optional BI deployed | DB-01,BI-01A,JOB-01 | T08/09 plus secret scan; zero critical findings | TODO |
| QA-02 | P0 | Reconcile report, UAT, restore/rollback test | DEMO-01,ADS-02,SALES-02,SEC-01 | T05/06/07/14; explain all material variance | TODO |
| OPS-01 | P0 | D10 pilot release/read-only handoff | QA-01,QA-02 | live Ads + Sales; release checklist, owner approval; otherwise no-go | TODO |
| ATTR-01 | P1 | Capture referral/UTM/lead/order evidence; unknown bucket | SALES-02,ADS-02 | T11, no forced mapping, coverage metric | TODO |
| PROFIT-01 | P1 | Fees/payout/COGS coverage and contribution | SALES-02,DATA-01 | known vs partial; BR-03/04 verified | TODO |
| UI-01 | P1 | Minimal connection/status and customer-facing report UI | OPS-01,SEC-01 | tenant filters, no tokens client, no public BI link | TODO |
| WRITE-01 | P1 gated | Implement one approved campaign mutation via chosen runtime | OPS-01,AUTH-01,SEC-01 | T12; exact approval + limits + verify, sandbox first | TODO |
| CONV-01 | P1 gated | Trusted paid-event conversion upload (Meta first if allowed) | OPS-01,ATTR-01,AUTH-01 | T13, consent/dedup, no synthetic purchase | TODO |
| AI-01 | P2 | Adopt Claude Ads Python engine, read-only snapshot analysis | DATA-01,OPS-01 | documented input/output, no mutations, reproducible diagnostic | DEFERRED |
| EXP-01 | P2 | Lazada, Shopify, Sapo, Haravan, Amazon, etc. per demand | OPS-01 | separate provider audit and live gates | DEFERRED |
| BOOT-02 | P0 | Initialize local Git and protect local artifacts | BOOT-01 | Git `main`, verified ignore rules, no remote | DONE |
| AUTH-01A | P0 | Prepare pilot authorization inventory | SRC-01 | candidate, requested operation, credential reference and evidence requirements documented | DONE |
| AUTH-01B | P0 | Obtain provider grants and app-review state | AUTH-01A | authorized tenant, approved assets, granted read scopes and vault references | BLOCKED |
| ADS-01A | P0 | Adopt Adport Meta read adapter, account/campaign mapping and daily fixture contract | SRC-01 | installed module and read-scope tests pass | DONE |
| ADS-01B | P0 | Meta authorized account, campaign and dated report | ADS-01A,AUTH-01B | bounded live read and sanitized provider evidence | BLOCKED |
| SALES-01A | P0 | Adopt Shopee SDK, map order/items/refund and test incremental pages | SRC-01 | pinned SDK, source IDs, pagination and replay contract tested | DONE |
| SALES-01B | P0 | Authorized Shopee orders and returns read | SALES-01A,AUTH-01B | bounded live read and settlement evidence | BLOCKED |
| BI-01A | P0 | Deliver local SQL dashboard using licensed components | DB-01,DATA-01,CSV-01 | eight P0 screens and fixture/CSV labels verified under RLS | DONE |
| BI-01B | Optional | Provision and verify private BI | BI-01A | approved instance/license and scoped data access tests | BLOCKED |
| CSV-01A | P0 | Verify CSV HTTP import end-to-end | CSV-01,BI-01A | disposable PostgREST HTTP, preview/commit/replay and role/tenant denial | DONE |
| DEMO-01A | P0 | Reconcile local dashboard and CSV path | BI-01A,CSV-01A,DATA-01 | browser and SQL fixture evidence | DONE |
| DEMO-01B | P0 | Prepare authorized private demo | DEMO-01A,SEC-01 | release scope, private authorization and approved provenance | BLOCKED |
| JOB-01A | P0 | Test concurrent ledger, expiry, retry and checkpoint recovery | DB-01 | independent logins and durable output/checkpoint test | DONE |
| JOB-01B | P0 | Adopt n8n internal scheduler | JOB-01A | workflow specification completed; configured execution awaits approval | BLOCKED |
| BOOT-03 | P0 | Validate and commit local baseline | BOOT-02 | regression, staged hygiene and first local commit | DONE |
| DATA-02 | P0 | Scope and persist provider reads and checkpoints | DB-01,JOB-01A | atomic writer, immutable source identity, replay, stale/revoked denial, CSV reconciliation | DONE |
| ADS-02A | P0 | End-to-end Meta fixture persistence | ADS-01A,DATA-02 | scoped account, campaign, daily rows through the worker and dashboard | DONE |
| SALES-02A | P0 | End-to-end Shopee fixture evidence | SALES-01A,DATA-02 | order, items, separate refunds and checkpoint, settled amount unknown | DONE |
| ADS-03A | P0 | Expand Google and TikTok Ads fixture coverage via Adport | SRC-01,DATA-02 | scoped discovery, campaigns and account/day metrics through worker and dashboard | DONE |
| SALES-03A | P0 | Expand TikTok Shop and KiotViet fixture coverage | SRC-01,SALES-02A | scoped orders/invoices and returns, worker persistence and dashboard evidence | DONE |
| JOB-01C | P0 | Execute bounded provider worker jobs | JOB-01A,DATA-02 | claimed attempt, durable output/checkpoint, replay and concurrency evidence | DONE |
| UI-01A | P0 | Display provider origins, readiness and fixture sync locally | BI-01A,DATA-02 | HTTP authorization, RLS, dashboard visibility, operator-only fixture sync | DONE |
| UI-01B | P0 | Add internal-pilot connection actions and direct provider reads | UI-01A,DATA-02 | selected-tenant activation, local revoke, scoped fixture reads, unchanged sync state and visible provenance | DONE |
| UI-01C | P0 | Product Overview, campaign explorer, Commerce and P&L | UI-01B,DATA-01 | local charts, period comparison, filters and unknown handling | DONE |
| UI-01D | P0 | Provide guided actions and status per provisioned connection | UI-01B | browser fixture actions, separate fixture/live state, role and scope regression | DONE |
| ADS-02B | P0 | Adopt Meta campaign/day Insights for direct reads | ADS-02A,UI-01B | campaign-grain response, null-safe ratios and HTTP fixture | DONE |
| AI-01A | P1 | Adopt offline Claude Ads AccountSnapshot diagnostics | DATA-02 | bounded, scoped input, upstream execution and insufficient-data result | DONE |
| ATTR-01A | P1 | Define source-scoped CRM and n8n reference envelope | DATA-02 | reference fields, idempotency and matching rules documented | DONE |
| ATTR-01B | P1 | Validate attribution event envelope and exact-reference reconciliation | ATTR-01A,DATA-02 | replay deduplication, conflicting event rejection, exact order reference allocation and unattributed bucket tests | DONE |
| ATTR-01C | P1 | Durable attribution event ingestion and reporting boundary | ATTR-01B,DB-01 | RLS-scoped event RPC, exact replay persistence, conflicting replay denial and attribution summary contract | DONE |
| FORK-05 | P1 | Native Attribution dashboard in Adport shell | ATTR-01C,FORK-03 | Native mapped route, empty state, summary rows and bridge authorization tests | REVIEW |
| ATTR-01D | P1 | Execute attribution model through leased worker | ATTR-01C,JOB-01A | Fixture event ingestion, worker claim, exact matching, atomic result persistence, rollback and balanced output | DONE |
| FORK-06 | P1 | Publish reproducible Adport fork manifest | FORK-01,FORK-03 | Upstream pin, patch series, startup/shutdown instructions, no secrets or second remote without authorization | DONE |
| FORK-07 | P1 | Clean reconstruct and start patched Adport fork | FORK-06 | All patches apply, tracked source matches fork, frozen install, dependency build, typecheck, production build and HTTP startup | DONE |
| FORK-01 | P0 | Compare isolated Ads application runtimes (G02) | SRC-01 | T01, T17 and T18, immutable pins and app decision | REVIEW |
| FORK-02 | P0 | Evaluate optional VentaSync Community (G02, G12) | SRC-01 | Community runtime, protected workflows and approved AGPL deployment | REVIEW |
| FORK-03 | P0 | Link Adport to MarCom Analytics (G02, G03) | FORK-01 | T18 auth boundary, asset mapping, direct read and subsystem-failure behavior | REVIEW |
| QA-02A | P0 | Rehearse disposable backup and restore (G16) | DB-01, DEMO-01A | Restored CSV metrics reconcile and cross-tenant access remains denied | DONE |
| UI-01E | P0 | Export Overview and Profitability period summaries (G10) | UI-01C | CSV matches reported period, preserves unknown and origin, passes tenant denial and Chromium download | DONE |
| UI-01F | P0 | Native Analytics workspace status in Adport shell (G03/G04) | FORK-03 | Server-side reporting health contract, workspace label, separate auth and unavailable state | REVIEW |
| UI-01G | P0 | Complete Commerce provider evidence detail in product page | UI-01C,DATA-02 | Browser and HTTP fixture workflow shows orders, line items, returns, products, provenance and unsettled values | DONE |
| FORK-04 | P0 | Expose Commerce reporting in Adport main application | FORK-03,UI-01G | Native Adport route requests scoped Commerce contract and renders orders, returns, products and revenue stages; typecheck, build and bridge tests | REVIEW |
| V40-01 | P0 | Deliver internal single-user portal, 1-command launcher, Campaign Explorer & Social Analytics | FORK-07 | `MARCOM_INTERNAL_SINGLE_USER=1` sidebar, `scripts/start_product.py`, `/dashboard/marcom/campaigns`, `/dashboard/marcom/social`, Bearer reporting/action bridges verified E2E | DONE |
| V41-01 | P0 | Connection Methods & Auth Profiles catalog, encrypted MCP vault & SaaS Connections Hub with official brand SVG logos | V40-01 | Platform → Method → Auth Profile catalog, AES-256-GCM vault, 3-step Connect modal, real SVG logos, Google Inter typography, Vitest + build + Chromium verified | DONE |
| V41-02 | P0 | Live TikTok Business & Social Official MCP OAuth PKCE/DCR, multi-account batched sync & auto-sync engine | V41-01 | Live OAuth PKCE+DCR (`resource` param), QPS `40100` retry, 365-day validation, batched `All enabled accounts` sync, on-connect + scheduled auto-sync verified live with 0 browser errors | DONE |
| V41-03 | P0 | Live Meta Ads Official MCP / Direct Token connection & bounded live read | V41-01,AUTH-01B | Owner supplies Meta System User/User Access Token or Meta App ID+Secret; live accounts and campaign insights verified | DONE |
| V41-04 | P0 | Persist live Official MCP daily/campaign metrics into MarCom Postgres (`verified_live`) | V41-02,DATA-02 | Live TikTok & Meta MCP advertiser/day, campaign/day, adgroup/ad rows persisted atomically into PostgreSQL with `live` provenance, persistent volume restart recovery, headless background scheduler & CSV export | DONE |
| V41-05 | P0 | Surface live TikTok Social Official MCP profile & organic posts on `/dashboard/marcom/social` | V41-02 | Social Analytics displays verified live PostgreSQL TikTok organic profile/posts with dates, views, reach, engagement & watch metrics strictly separate from paid Ads spend | DONE |
| V42-01 | P1 | Audit & harden Connect Platform flow (reconnect deduplication, strict read-only allowlist, Meta MCP schema, OAuth test refresh, scheduler backoff) | V41-03,V41-04 | All 5 audit defects fixed, tested, and verified live on Meta + TikTok Business + TikTok Social | DONE |
| V70-01 | P0 | Vietnamese-first localization, 3-group sidebar & Global Analysis Context (`lib/i18n/vi.ts`, `analysis-context.tsx`) | V42-01 | Default Vietnamese UX across all active screens, `VI/EN` toggle, shared filters/dates/Undo verified in Desktop & Tablet E2E screenshots | REVIEW |
| V70-02 | P0 | SQL query performance indexes & RLS aggregation RPCs (`20261209000200_v7_ai_workspace_and_perf.sql`) | V42-01 | Cold Attribution Coverage `0.187s`, Cold BI Overview `0.174s`, Cold Diagnosis `0.56s` on `38,265` contacts / `13,038` payments | DONE |
| V70-03 | P0 | Persistent Global Context-Aware MarCom Copilot (`Ctrl+K`), embedded `<AskAiButton>` & safe validated UI tools | V70-01,V70-02 | Live OpenAI `gpt-4o-mini` emits validated `ui_set_filters` + `ui_set_columns`, tracks token cost, zero PII | REVIEW |
| V70-04 | P0 | Unified 8-step Optimization Decision Workspace (Proactive Daily Briefing, Multi-Layer Queue, AND/OR rules, Budget Planner, D1/D3/D7 Evaluation) | V70-02 | All V7 engine endpoints, deterministic daily scheduler briefing, unit tests (`11/11`) & Chromium E2E verified (`0` errors) | REVIEW |
| V70-05 | P0 | Live Google Sheets near-realtime polling (`EDURA_MARKETING_V1` & `EDURA_SALE_V1`) & Owner UAT sign-off | V70-01..V70-04 | Owner pastes Google Service Account JSON + live Sheet URLs in `/dashboard/marcom/sources` and signs off UAT | BLOCKED |

## Task update protocol
Add entry below for every attempted task: date/session ID, task ID, owner, status transition, files changed, evidence (commands and sanitized outcome), blockers and next action. Mark BLOCKED_PERMISSION in capability ledger when appropriate; a blocked live read is not DONE. Use [task template](../templates/TASK_TEMPLATE.md) for detailed implementation notes. No fabricated checkmarks.

### MARCOM-UX-UAT-02 · 2026-12-09 · REVIEW

- V5-01, V70-01. Khóa Chi tiêu, C1 và C2 ở các bảng hiệu suất, sửa đường ghi đè cấu hình cột, Việt hóa nhãn. Chromium fixture đã qua trên desktop và tablet. Bản mới đang chạy cục bộ, chờ Owner xác nhận với phiên đã đăng nhập. [Bằng chứng kiểm thử](../evidence/MARCOM-UX-UAT-02.md)

### MARCOM-UX-UAT-01 · 2026-12-09 · REVIEW

- Rebuild cục bộ thành công. Build `N7DxLTsgWzKMwAYtIRpQ9` đang chạy trên 3110/4173. HTTP smoke đạt, UAT có đăng nhập còn mở.

- V5-01, V70-01 và V70-04 nhận phản hồi UAT về ngôn ngữ, media, Reach, Hook %, bố cục và luồng Trung tâm tối ưu. Reach và đường dẫn chiến dịch đã có bản sửa và kiểm thử cục bộ.
- Kiểm chứng tiếp trên browser có đăng nhập, kiểm tra quyền đọc media Meta/TikTok và đối soát Hook theo quảng cáo/ngày trước khi đóng UAT. [Bằng chứng kiểm tra](../evidence/MARCOM-UX-UAT-01.md)

### V7.0 · 2026-12-09 · Owner Internal

- `V70-02` → DONE; `V70-01`, `V70-03`, `V70-04` → REVIEW (technically complete and live-verified; awaiting formal Owner UAT); `V70-05` → BLOCKED on Owner Google Service Account JSON + live EDURA Sheet URLs & formal UAT sign-off.
- Evidence: ADR-0012, migration `20261209000200_v7_ai_workspace_and_perf.sql` (`10` indexes, `2` tables, `5` RPCs), Cold/Warm benchmarks (`0.187s` Attribution Coverage, `0.174s` BI Overview, `0.56s` Diagnosis on `38,265` contacts / `13,038` payments), live OpenAI `gpt-4o-mini` Copilot (`8,965` tokens, `\$0.001599`, `2` validated UI actions), Python `11/11` PASS, Cloud Vitest `9/9` PASS, `tsc --noEmit` 0 errors, `next build` `63/63` routes, and Playwright Chromium E2E across Desktop (`1440x900`) & Tablet (`768x900`) with `7` screenshots in `docs/evidence/V7-001/` (`0` console/page/5xx errors).

### V4.0 / V4.1 · 2026-12-07 · Owner Internal

- `V40-01` → DONE (`bfd4709`, `3b55d0b`, `f2ae8d9`). Delivered internal single-user portal defaults (`MARCOM_INTERNAL_SINGLE_USER=1`), `scripts/start_product.py`, Campaign Explorer, Social Analytics, Google Inter + JetBrains Mono typography, and direct encrypted token routes.
- `V41-01` → DONE (`4981ca2`, `45ea9ec`, `e3404b2`). Delivered 6-layer Connection Methods & Authentication Profiles catalog, AES-256-GCM server-side MCP vault, SaaS 3-tab Connections Hub with 3-step `+ Connect platform` modal, and official color brand SVG logos (`components/logos.tsx`).
- `V41-02` → DONE (`0a9992c`, `f038569`). Fixed TikTok Official MCP OAuth RFC 8707 `resource`, JSON error-code handling (`code: 40100` exponential backoff retry, `code: 40002` >365-day validation), multi-account batched sync (`All enabled accounts`), TikTok Social Official MCP profile/post sync, and automatic sync on connect + configurable periodic refresh (`15m/60m/6h/manual`). Verified `vitest` (`v41-connection-center-mcp.test.tsx` 4/4, Cloud suite 1,207 passed), `tsc --noEmit`, `next build` (53 routes), and live authenticated Chromium E2E across Owner's live TikTok Business Official MCP (7 enabled / 5 active accounts, 185,465,746 VND 30d spend, 2,632 conversions, 100 campaign rows) and TikTok Social Official MCP (3 organic posts) with 0 console/HTTP errors.
- `V41-03` → BLOCKED on Meta Ads Owner credentials (System User / User Access Token or Meta App ID + Secret; Meta blocks public DCR).
- `V41-04` / `V41-05` → READY for next implementation cycle. Release gate remains NO-GO pending Meta/Commerce live reads, durable Postgres live persistence, security audit, and Owner UAT.

### P0-014 · 2026-12-05 · Owner Codex

- FORK-03 / FORK-04 / FORK-05 → authenticated browser verification completed for the reconstructed Adport shell and native Analytics, Commerce and Attribution routes. The existing local owner account and disposable fixture runtime were used. [Evidence](../evidence/P0-014.md)
- Native Connections and Accounts rendered their real empty/configuration states. The upstream Reports route returned HTTP 500 with no connected ad accounts and remains REVIEW. No live provider action or owner UAT was claimed.
- Next action: isolate and fix or document the upstream Reports runtime defect, then repeat the Reports journey. Continue independent connection readiness and authorized Ads/Sales reads when owner grants are available.

### P0-015 · 2026-12-05 · Owner Codex

- FORK-07 / FORK-03 / FORK-04 / FORK-05 → runtime recovery. Identified invalid sub-32-character PostgREST JWT secret and missing Windows sharp libvips DLLs. Adopted the existing upstream standalone preparation path and added the minimum native asset copy. Fork `177ef872` build passed and browser integrity passed with no console or failed asset responses. [Evidence](../evidence/P0-015.md)
- Reports no-account behavior renders the native empty/configuration state. Positive mapped Analytics, Commerce and Attribution now pass in one kept fixture process with matching reporting token and organization mapping. Connected-account reports and provider-error variants remain open.

### P0-016 · 2026-12-05 · Owner Codex

- G04 / FORK-03 → Connection Center catalog completed by adopting native `ProviderConnections` and adding a thin readiness presentation. Google Ads, Meta Ads and TikTok Ads are visible with configuration-required states. Commerce cards expose existing SDK-backed Shopee, TikTok Shop and KiotViet server-profile paths. [Evidence](../evidence/P0-016.md)
- Typecheck and production build passed. Live OAuth and commerce reads remain owner-gated.

### P0-017 · 2026-12-05 · Owner Codex

- G04 / G07 / G08 / G09 → reused existing provider operation runners, SDK adapters and worker fixtures. Full root Chromium/HTTP lifecycle passed for six provider displays, direct reads, sync gates, replay and tenant denial. Commerce catalog cards link to the existing operations route. [Evidence](../evidence/P0-017.md)
- Next action: connected-account report error matrix and one owner-authorized Commerce profile lifecycle.

### P0-018 · 2026-12-06 · Owner Codex

- CONN-04 → adopted official `@modelcontextprotocol/client` 2.4.0 and implemented deterministic read-only MCP client runtime in Adport. Fixture handshake, discovery, allowlist and call passed. [Evidence](../evidence/P0-018.md)
- Next action: expose server-side MCP connection test and map authorized MCP account results into existing asset/worker scope.

### Initial task notes
- 2026-12-03: Board seeded from planning; BOOT-01, SRC-01, AUTH-01 are READY. Owners and repository baseline TBD.

### P0-001 · 2026-12-03 · Owner Codex

- BOOT-01 → DONE. Inventoried the docs-only workspace and tools, added placeholder environment and ignore rules, and verified the first runnable local commands. [Inventory](../evidence/BOOT-01.md)
- SRC-01 → DONE. Pinned the candidate repositories, checked licenses and smoke-tested the published Adport CLI. Authenticated provider reads remain separate spikes. [Source evidence](../evidence/SRC-01.md)
- AUTH-01 → BLOCKED. No pilot tenant, approved assets or read scopes supplied. Record the first approved Ads and commerce connections and app-review state. [Access evidence](../evidence/AUTH-01.md)
- DB-01 → DONE. Applied migrations in disposable Supabase Postgres, verified RLS and composite tenant keys and implemented scoped worker access. [SQL evidence](../evidence/P0-001-db-csv-reporting.md)
- ADS-01 / SALES-01 → BLOCKED. Local Adport CLI passed the smoke test. Both bounded provider reads require AUTH-01. [Capability matrix](../integrations/CAPABILITY_MATRIX.md)
- JOB-01 → REVIEW. Postgres ledger functionality verified. End-to-end scheduling awaits an approved internal n8n instance, license decision and credential references for scoped access. [Ledger evidence](../evidence/P0-001-db-csv-reporting.md)
- CSV-01 → DONE. Python dry-run, rejected row reporting, fixture-to-RPC import and repeat import with zero changes passed. [Import evidence](../evidence/P0-001-db-csv-reporting.md)
- DATA-01 → DONE. Adapted the account/day aggregation into tenant-scoped SQL views. Reconciled eligible CSV revenue and tested missing or unaligned data. [Reporting evidence](../evidence/P0-001-db-csv-reporting.md)
- BI-01 → BLOCKED. Private instance and license decision pending. Verify tenant access and dashboard scope before connecting any pilot data. [Source audit](../evidence/SRC-01.md)
- DEMO-01 → BLOCKED. Synthetic Ads and Sales reconciled as a SQL preview. The private dashboard and BI acceptance depend on BI-01. [Reconciliation](../evidence/P0-001-db-csv-reporting.md)

### P0-002 · 2026-12-03 · Owner Codex

- Decomposed AUTH-01, ADS-01, SALES-01, BI-01, DEMO-01 and JOB-01. Local implementation parts were eligible without credentials and reached DONE where their fixture and HTTP contracts passed. Live and shared gates stay on their own rows.
- BOOT-02, BI-01A, CSV-01A and DEMO-01A completed the local product slice. The dashboard serves SQL results and the existing CSV contract through authenticated Supabase REST. Browser, cross-tenant and recap tests passed. [Evidence](../evidence/P0-002.md)
- ADS-01A and SALES-01A completed the read adapter portions. The remaining steps are provider authorization, bounded live reads, and durable provider-specific writes after the source policy is confirmed. [Source audit](../integrations/SOURCE_AUDIT.md)
- JOB-01A passed concurrent database execution. JOB-01B has a workflow specification and awaits an approved internal n8n instance, license and deployment credential references. [Workflow specification](../../workflows/n8n/README.md)
- AUTH-01B, ADS-01B, SALES-01B, BI-01B and DEMO-01B await the recorded external dependencies. ADS-02 and SALES-02 retain their gates. [Current state](CURRENT_STATE.md)

### P0-003 · 2026-12-03 · Owner Codex

- BOOT-03 created baseline 0cdad76 after regression and staged-file checks. DATA-02 and JOB-01C implement an atomic scoped writer and runner for complete bounded windows.
- ADS-02A, ADS-03A, SALES-02A, SALES-03A and UI-01A passed disposable provider fixtures. Live verification remains with AUTH-01B, ADS-01B and SALES-01B and operation-specific provider approvals. ADS-02/SALES-02 and ADS-03/SALES-03 remain gated on live verification and settlement where applicable.
- JOB-01B stays blocked on approved n8n runtime and deployed internal worker endpoint. BI-01 and BI-01B are optional under ADR-0006. The authorized private demo and security release gate remain pending. [Evidence](../evidence/P0-003.md)

### P0-004 · 2026-12-03 · Owner Codex

- UI-01B → DONE for local acceptance. Added account/shop selection, activation, scoped test and read actions, local disconnect, and separate manual synchronization.
- ADS-02A and SALES-02A retain their fixture persistence proof. Added direct Meta campaign details, Shopee shop/products/order details, TikTok Shop shop discovery and order detail. The dashboard shows date comparisons, payment timestamp and product activity. [Evidence](../evidence/P0-004.md)
- AUTH-01B, ADS-01B, SALES-01B and DEMO-01B retain their external blockers. The next eligible live action is a bounded read on an approved profile. AI-01 retains its status. The audit identified CLI scoring and diagnostics for a future snapshot integration. [Source audit](../integrations/SOURCE_AUDIT.md)

### P0-005 · 2026-12-03 · Owner Codex

- UI-01C, UI-01D and ADS-02B added product reports, guided provider cards and one-day Meta campaign Insights through the existing read-only operation runner. Local browser and disposable API verified.
- AI-01A executed Claude Ads Core on a normalized account snapshot and kept insufficient-data outputs explicit. ATTR-01A defines CRM/n8n reference evidence. AI-01 and ATTR-01 retain their integration and rollout dependencies.
- AUTH-01B, ADS-01B and SALES-01B remain blocked on authorized assets and server-side credentials. Google/TikTok campaign performance, native settlement and higher-grain audit evidence remain open. [Evidence](../evidence/P0-005.md)

### P0-006 / North Star L0 — 2026-12-03 · Owner Codex

- FORK-01 is REVIEW. Adport Cloud boots locally and leads the comparison. The isolated fork remediated the original critical transitive advisory. The full original suite had four failures and skipped the optional HTTP integration. Nalarin built both images and failed a clean Compose migration while dropping missing `ix_refresh_tokens_token`. [Evidence](../evidence/P0-006.md)
- FORK-02 is REVIEW. VentaSync Community serves local sign-in and has an inherited empty dashboard capture. Live marketplace access and AGPL deployment approval remain open. [Evidence](../evidence/P0-006.md)
- FORK-02 follow-up remains BLOCKED_EXTERNAL for authenticated runtime verification. The local container has an admin identity but no approved password or marketplace credentials. The Community database is empty for orders/products/stores. Keep SDK-backed Commerce paths independent and do not alter the upstream auth state. [P0-006 evidence](../evidence/P0-006.md)
- FORK-03 is REVIEW. Native Adport sign-in, protected sidebar link and independent MarCom sign-in passed in Chromium. T18 still needs explicit asset mapping, authorized direct read, one sync owner and subsystem failure coverage. [North Star resume](../north-star/RESUME.md)
- FORK-03 native workspace route is implemented in Adport fork `b03672dd`. It reads the server-side MarCom `reporting-v1` health contract and shows ready/unavailable/not-configured state. Chromium verified the ready path. Direct reporting reads, asset mapping and failure recovery remain REVIEW. [P0-006 evidence](../evidence/P0-006.md)
- UI-01G is REVIEW pending owner/runtime mapping decision. Native `/dashboard/marcom` now renders mapped fixture reporting with KPI, previous period, trend, spend breakdown, revenue breakdown and provenance. Browser verification passed on the fixture workspace. Live tenant mapping and direct live reporting remain blocked. [P0-006 evidence](../evidence/P0-006.md)
- AI-01B is REVIEW pending browser evidence. Native `/dashboard/marcom` exposes Marketing Audit using the existing Claude Ads runner through `/reporting/audit`, with insufficient-data and recommendation states preserved. No live audit is claimed. [P0-006 evidence](../evidence/P0-006.md)
- QA-02A is DONE for the disposable backup/restore slice. Postgres retained CSV reporting and tenant isolation after restoring the synthetic database. QA-02 and G16 retain their release and UAT requirements. [Evidence](../evidence/P0-006.md)
- `UI-01E` is DONE for local acceptance. Added scoped Overview/Profitability Summary CSV export with previous-period rows and unknown preservation. HTTP, viewer, cross-tenant and Chromium download assertions passed. [P0-006 evidence](../evidence/P0-006.md)
- `UI-01G` is DONE for local acceptance. The Commerce page exposes provider line-item evidence through a backward-compatible reporting view projection. Chromium and HTTP fixture checks cover Shopee `order-001`, TikTok Shop and KiotViet order evidence, returns, product activity, source provenance and unknown settled amount. [P0-007 evidence](../evidence/P0-007.md)
- `ATTR-01B` is DONE for the implementation/contract slice. `packages/attribution/contract.js` validates source-scoped v1 events, rejects timezone-less or cross-tenant payloads, deduplicates exact replays, rejects conflicting duplicates and allocates eligible revenue only on exact order references while preserving an unattributed bucket. Live CRM/n8n ingestion and live matched-path evidence remain open. [P0-008 evidence](../evidence/P0-008.md)
- `FORK-04` is REVIEW. Adport fork `3c5bcbba` adds `/dashboard/marcom/commerce`, a scoped `/reporting/commerce` bridge and native orders/returns/products/revenue-stage tables. Typecheck, focused bridge tests and production build passed. Root fixture/browser verification passes, but the combined Adport+MarCom run with explicit reporting environment currently loses the disposable PostgREST container before readiness. Fix orchestration, then run authenticated UAT. [P0-009 evidence](../evidence/P0-009.md) [P0-013 evidence](../evidence/P0-013.md)
- `ATTR-01C` is DONE for local implementation and SQL E2E. Migration `20261205000100_attribution_events.sql` adds durable scoped events, idempotent RPC ingestion and attribution summary reporting. `scripts/test-db.ps1` passed 9 migrations, including insert `1`, replay `0`, conflicting replay denial and all existing regressions. Live CRM/n8n evidence remains open. [P0-010 evidence](../evidence/P0-010.md)
- `FORK-05` is REVIEW. Adport fork `69c7b74e` adds `/dashboard/marcom/attribution` with model/run, allocated and unattributed revenue, order count and empty states. Focused bridge tests (17), typecheck and production build pass. Root fixture verification passed, while authenticated Adport browser UAT remains open. [P0-011 evidence](../evidence/P0-011.md)
- `ATTR-01D` is DONE for local fixture E2E. `packages/attribution/runner.js` claims the existing attribution partition, executes `attributeRevenue`, persists atomic results and rolls back on sink failure. The fixture dashboard run passed event ingestion, exact matching, balanced allocation and the full root Chromium/regression suite. Live CRM/n8n matching remains open. [P0-012 evidence](../evidence/P0-012.md)
- `FORK-06` is DONE for local reproducibility documentation. Added pinned upstream/fork manifest and eight patch files under `docs/integrations/adport-marcom-patches/`. No second remote was created or published. Dedicated fork repository remains pending owner authorization. [Adport fork manifest](../integrations/ADPORT_FORK_MANIFEST.md)
- `FORK-07` is DONE for clean reconstruction. All eight patches applied to the upstream pin, 1,654 tracked files matched the working fork, frozen install passed, 19 workspace builds passed, typecheck passed, production build generated all three native MarCom routes and the app returned HTTP 200 at port 3110. Authenticated browser UAT remains separate. [P0-013 evidence](../evidence/P0-013.md)
- G01 and G14 passed local acceptance. AI-01A now labels unsupported platforms explicitly. The pinned Claude Ads scorer produced a deterministic result on its healthy Meta fixture. [Goal archive](../north-star/GOAL_ARCHIVE.md)

### V5.0 Meta & TikTok Ads Intelligence (`MARCOM ADS INTELLIGENCE V1`) · 2026-12-08

- `V5-01` → **REVIEW** (awaiting Owner UAT sign-off). Implemented Master Instruction V5.0 across backend, database, and custom 7-page frontend strictly scoped to **Meta Ads & TikTok Ads**:
  - Metric & Dimension Catalog (`apps/adport/apps/cloud/lib/cloud/ads-metric-catalog.ts`) with 8 metric groups, 4 column presets, `null` vs `0` formatting, date presets & comparison ranges.
  - Additive PostgreSQL schema (`supabase/migrations/20261208000100_v5_ads_intelligence.sql`) + unified reporting query & pure-stdlib CSV/XLSX export engine (`apps/web/v5_reporting.py` mounted at `/reporting/v5/*` + authenticated Cloud proxies `/api/marcom/v5/*`).
  - Expanded live Meta & TikTok Official MCP sync (`mcp-live-runner.ts`) retrieving & persisting full 5-level entity hierarchies and real 4-level daily facts (`14` accounts, `258` campaigns, `397` ad sets/ad groups, `475` ads/creatives, `4,746` daily fact rows, `127` TikTok placement breakdown rows).
  - Rebuilt 7-page single-user Ads Intelligence portal (`Overview`, `Ads Explorer`, `Reports`, `Creatives`, `Connections`, `Data Sync`, `Settings`) with sticky tables, drill-down breadcrumbs, multi-condition Filter Builder, searchable Column Selector, Saved Views CRUD, and CSV/XLSX exports.
  - Verified Python `25/25`, Vitest `8/8`, `tsc --noEmit`, `next build` (`60` routes), live PostgreSQL sync & XLSX export, and live authenticated Chromium E2E with 0 errors. Evidence: [V5 Data Coverage Report](../integrations/V5_DATA_COVERAGE.md).

### V6.0 Marketing Performance & Ads Optimization · 2026-12-08

- `V6-01` → **REVIEW** (`65d765b` + V6.1 completion; technically complete and live-verified against persistent Postgres, real EDURA workbooks, live Meta/TikTok data, live OpenAI tool-calling, headless scheduler, and 5-screen Chromium E2E; awaiting live Google Sheets Service Account JSON/URLs from Owner and formal Owner UAT sign-off). Implemented [MASTER_INSTRUCTION_V6_0.md](../north-star/MASTER_INSTRUCTION_V6_0.md), [ADR-0011](../adr/0011-v6-marketing-sale-bi-and-ads-optimization.md), and V6.1 completion:
  - Applied `supabase/migrations/20261209000100_v6_business_intelligence.sql` onto persistent `marcom-engine-pgdata` (preserving Meta `806` + TikTok `3,940` daily live rows), ingested full history of both real EDURA workbooks (`38,265` deduplicated contacts, `13,038` payments, `9,616` C2B buckets, `2,220` tracking keys, zero customer PII stored).
  - Fixed PostgreSQL `21000` batch dedup (`v6_sheets_connector.py`), payment-period filter propagation (`v6_bi_engine.py`), Python 3.10 fractional-second cooldown parsing (`v6_advanced.py`), and 10k-row `fetch_paginated` + single-flight 300s write-invalidated cache (`24.2s` → `0.279s` warm).
  - Verified exact DB→API financial reconciliation (`56,705,500 VND` xuandt Kaiwa `L8new`, `107,777,210 VND` `L8_JLPT`), balanced Tracking Coverage (`delta = 0.0 VND`, `49,079,600 VND` ambiguous held back), BI CSV/XLSX export, 2 headless scheduler cycles (`rulesEvaluated: 1`, `recommendationsCreated: 2 → 0`), Semi-Auto Action Preview guardrails (Ad-level budget rejected; campaign pause `blocked_read_only`), Real Multi-Step OpenAI `gpt-4o-mini` Tool-Calling Agent (`3` live tools, `4,490` tokens, `piiRedacted: true`), and authenticated Playwright Chromium E2E across all 5 screens (`0` console/page/5xx errors).

### V8.0 Production Data Integrity & Product Experience · 2026-12-09

- `V8-01..V8-06` → **DONE** (live-verified on persistent `marcom-engine-pgdata`, live Meta/TikTok MCP, live EDURA Google Sheets, and Playwright Chromium Desktop & Tablet); `V8-07` → **REVIEW** (awaiting formal Owner UAT sign-off). Implemented [ADR-0014](../adr/0014-v8-production-real-data-and-owner-ai-hub.md):
  - Created `79.47 MB` recoverable `pg_dump` backup, removed V6.1 test rules/recs/actions & legacy fixture connections while keeping all live Meta/TikTok & EDURA data intact.
  - Switched `google-sheets-vault.ts` to `SERIAL_NUMBER`, added canonical Sale (`36`) & Marketer (`13`) dictionaries in `v6_sheets_connector.py` / `v6_bi_engine.py`, added partial prior-period guard in `v5_reporting.py`, unexecuted-action D1/D3/D7 guard in `v7_workspace_engine.py`, and `C1 (Reach)` across Overview/Explorer/Reports.
  - Built Owner-controlled Multi-Provider AI Hub (`ai-provider-hub.ts`, `ai-settings-client.tsx`), consolidated 8-item Vietnamese UX, `<MarkdownView />`, compact BI filters, and Split/Expanded `MarCom Copilot`.
  - Verified Python `13/13`, `tsc` `0` errors, Vitest `27/27`, `next build` clean, `verify_v80_uat.py` (`console_errors=0, page_errors=0, http_5xx=0`), and screenshots `docs/evidence/V8-001/v8-01..07-*.png`.

### V81-01 · 2026-12-14 · live QA & UI/UX polish completion

- Status: `REVIEW` (technically complete and live-verified; awaiting formal Owner UAT sign-off).
- Verified live on `marcom-engine-pgdata` (`localhost:3110` + `127.0.0.1:4173/healthz`, migration `20261212000100` applied after `76.06 MB` backup): 519/519 Ads classified via `classify_ad_hierarchy`, `0` legacy `mess` rows in `ad_tracking_map`, `v_live_sync_ledger` coverage restoring live 30d (`15/11–14/12`) Spend (`224.9M ₫`), Revenue (`1.129B ₫`), PL (`27.58%` GOOD), Cost/C2B (`76.162 ₫` WARNING), Cost/C3 (`197.982 ₫` WARNING), normalized trend view, 9 one-click presets, elevated popovers, and inline Ads drill-down (`50` live Ads for `xuandt`).
- Tests: Python `80/80` PASS, `tsc --noEmit` `0` errors, Cloud Vitest `46/46` PASS, `next build` PASS, live XLSX export with real KPI cell fills, Playwright Desktop & Tablet E2E (`console_errors=0, page_errors=0, http_5xx=0`). Screenshots: `docs/evidence/V8-1/v81-01..05-*.png`. [Review Evidence](../evidence/V8-1-review.md)
- Next action: Owner UAT sign-off (`V81-01`/`V8-07`); optional Owner confirmation of Page display names / ARPU default; AI Provider activation in Settings; `V7-07` remains Read-Only `BLOCKED_EXTERNAL`.
