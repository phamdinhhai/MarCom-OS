# Current state â€” handoff snapshot

## 2026-12-14 Â· V8.1 Business Reporting & Analytics Workspace Â· REVIEW

- Ná»n `a5418ac` (V8.0). Tiáº¿p ná»‘i working tree V8.1 cá»§a Codex; báº±ng chá»©ng QA trÆ°á»›c Ä‘Ă³ á»Ÿ [V8-1-review.md](../evidence/V8-1-review.md), [ADR-0015](../adr/0015-v81-business-reporting-and-kpi-evidence.md).
- **Runtime tháº­t (local):** Portal `http://localhost:3110`, Data Engine `http://127.0.0.1:4173/healthz`, volume `marcom-engine-pgdata`. Backup trÆ°á»›c khi Ä‘á»•i schema: `pg_dump` 76,06 MB (`scratch/backups/marcom-engine-db-pre-v81-20261214.sql`). ÄĂ£ Ă¡p dá»¥ng migration cá»™ng thĂªm `20261212000100_v81_kpi_policy_bands.sql` (cá»™t `kpi_targets.warning_max`), khĂ´ng xĂ³a dá»¯ liá»‡u.
- **Sá»­a trong lÆ°á»£t nĂ y:** (1) phĂ¢n loáº¡i Ads theo cĂ¢y `Ad â†’ Ad Set/Ad Group â†’ Campaign` (`classify_ad_hierarchy`): trÆ°á»›c chá»‰ 64/510 Ads TikTok nháº­n Marketer/Page do tĂªn Ads lĂ  ná»™i dung quáº£ng cĂ¡o tá»± do, nay phá»§ 519/519 Ads live (xuandt/nhannv/datkh, 10 cáº·p Marketerâ€“Page); `mess` khĂ´ng bao giá» lĂ  Marketer; (2) C1 (Reach cá»™ng theo ngĂ y, chÆ°a loáº¡i trĂ¹ng) vĂ  C2 (tá»•ng click) theo ADR-0013 nay cĂ³ giĂ¡ trá»‹ trong Overview thay vĂ¬ `â€”`; (3) Ä‘á»™ phá»§ chi tiĂªu: tá»•ng toĂ n ká»³ xĂ©t theo ngĂ y Ä‘Ă£ Ä‘á»“ng bá»™ á»Ÿ má»i cáº¥p thá»±c thá»ƒ, hĂ ng theo Marketer/Page/Ad khĂ´ng bá»‹ áº©n chá»‰ vĂ¬ má»™t thá»±c thá»ƒ khĂ´ng cháº¡y Ä‘á»§ 30 ngĂ y; ngĂ y cĂ³ dá»¯ liá»‡u chi tiĂªu lá»—i váº«n lĂ m `spend` = unknown.
- **Äá»‘i chiáº¿u live (30 ngĂ y 10/11â€“09/12, DB tháº­t):** Chi tiĂªu 204.287.624 â‚«, Há»c phĂ­ thá»±c thu 1.074.583.508 â‚«, PL 25,9% (Äáº¡t), GiĂ¡ C2B 74.205 â‚« (Theo dĂµi), GiĂ¡ C3 188.980 â‚« (Theo dĂµi), C3 1.081, L8 48. Theo kĂªnh: TikTok PL 34,2% (VÆ°á»£t ngÆ°á»¡ng), GiĂ¡ C3 245.586 â‚« (VÆ°á»£t ngÆ°á»¡ng). Theo Marketer: nhannv PL 18,2% / xuandt PL 20,0% (Äáº¡t); datkh PL 589,7% (VÆ°á»£t ngÆ°á»¡ng).
- **ChÆ°a Ä‘áº¡t / cáº§n Owner:** Meta Ads chÆ°a Ä‘á»“ng bá»™ sau 09/12 trong lÆ°á»£t khá»Ÿi Ä‘á»™ng nĂ y (TikTok vĂ  hai Google Sheets Ä‘Ă£ tá»± Ä‘á»“ng bá»™ tá»›i 14/12; chÆ°a xĂ¡c Ä‘á»‹nh nguyĂªn nhĂ¢n Meta â€” cáº§n kiá»ƒm tra káº¿t ná»‘i trong Dá»¯ liá»‡u & Káº¿t ná»‘i); khi Ads chÆ°a phá»§ ká»³, Overview hiá»ƒn thá»‹ `â€”`/â€œChÆ°a Ä‘á»§ dá»¯ liá»‡uâ€ Ä‘Ăºng quy táº¯c thay vĂ¬ sá»‘ sai. Äá»‹nh nghÄ©a ARPU, C2 chĂ­nh thá»©c, báº£ng tĂªn Page vĂ  Ă¡nh xáº¡ Pageâ†’sáº£n pháº©m/thá»‹ trÆ°á»ng chá» Owner xĂ¡c nháº­n. Doanh thu Sale chÆ°a gĂ¡n Ads: giá»¯ á»Ÿ nhĂ³m â€œChÆ°a Ă¡nh xáº¡â€. `V8-07`/`V81-01` váº«n REVIEW; `V7-07` váº«n BLOCKED_EXTERNAL.

## 2026-12-12 Â· V81-01 Â· IN_PROGRESS (lá»‹ch sá»­)

- Tiáº¿p ná»‘i working tree V8.1 cá»§a phiĂªn Codex `Inspect MarCom OS workspace`. Fix vĂ  kiá»ƒm chá»©ng cá»¥c bá»™ Ä‘ang thá»±c hiá»‡n; xem [evidence](../evidence/V8-1-review.md). LÆ°á»£t Codex ghi Docker/PostgREST bá»‹ treo; live/browser chÆ°a Ä‘Æ°á»£c xĂ¡c minh láº¡i.
- Cá»¥c bá»™: Python 63/63, Cloud typecheck pass; full Cloud Vitest vá»›i URL fixture vĂ  `ADPORT_RUN_DATABASE_TESTS=0` Ä‘áº¡t **1114 passed, 187 skipped, 0 failed / 170 files** sau khi sá»­a Ä‘Æ°á»ng dáº«n PDF.js trĂªn Windows vĂ  tĂ¡i táº¡o bundle. SQL KPI pass trĂªn DB cĂ´ láº­p kĂ¨m rollback. VPS staging `/srv/marcom-os` Ä‘Ă£ build pass, focused Cloud 24/24, Python 48 passed + 2 subtests, `/login` 200 vĂ  protected MarCom routes 307 trĂªn loopback `3301`. Supabase REST read-only tráº£ 401; khĂ´ng cĂ³ authenticated browser/DB-RLS acceptance. Full VPS suite cĂ³ 17 OAuth fixture failures ngoĂ i scope vĂ  khĂ´ng dĂ¹ng lĂ m acceptance. ÄĂ¢y chÆ°a pháº£i DB/integration hay browser cĂ³ xĂ¡c thá»±c. Tiáº¿p theo: owner xĂ¡c nháº­n publishable key/session, browser cĂ³ xĂ¡c thá»±c, Ä‘á»‘i soĂ¡t nguá»“n Ä‘Æ°á»£c á»§y quyá»n vĂ  DB integration cĂ´ láº­p. `V8-07` váº«n REVIEW; `V7-07` váº«n BLOCKED_EXTERNAL.

## 2026-12-09 V8.0 Production Data Integrity & Product Experience (`MARCOM V8` Â· Real-Data-Only Â· Live Google Sheets `SERIAL_NUMBER` Â· Owner-Controlled AI Hub Â· Vietnamese UX)

- **Authoritative ADR:** [ADR-0014](../adr/0014-v8-production-real-data-and-owner-ai-hub.md) â€” `V8-01..V8-06` PASS, `V8-07` `REVIEW` (awaiting formal Owner UAT sign-off).
- **Production Real-Data-Only & Backup (`V8-01`):**
  - Created recoverable `pg_dump` backup (`79.47 MB`) prior to cleanup; removed `1` V6.1 test rule, `4` test recommendations, `2` test actions and revoked `8` legacy seeded fixture `platform_connections` while preserving 100% of live Meta/TikTok facts and real EDURA records intact.
- **Live Google Sheets `SERIAL_NUMBER` Sync, Master Dictionaries & Exact Reconciliation (`V8-02`, `V8-03`):**
  - Switched `apps/adport/apps/cloud/lib/cloud/google-sheets-vault.ts` to `dateTimeRenderOption=SERIAL_NUMBER`, eliminating `MM/DD`â†”`DD/MM` inversion, duplicate payment keys, and future payment dates, and restoring live `C2B` (`2,592` buckets / `8,673` messages).
  - Updated `apps/web/v6_sheets_connector.py` & `v6_bi_engine.py` with canonical Sale (`36` clean labels) and Marketer (`13` clean labels) dictionaries rejecting 9-digit VLOOKUP customer IDs, `Total` summary rows, and channel/noise tokens (`mess`, `sale`, `x`). Verified exact live reconciliation: `xuandt` Kaiwa `10` txns = `56,705,500 VND` (`0 VND` variance), `JLPT` `22` txns = `107,777,210 VND` (`0 VND` variance), `future_pay = 0`.
  - Added partial prior-period comparison guard (`v5_reporting.py`: hides misleading `%` deltas when `priorDays < 50%`), unexecuted-action guard in `v7_workspace_engine.py` (never computes D1/D3/D7 on `blocked_read_only` actions), and `C1 (Reach)` (`reach` / `reach_daily_sum`) across Overview KPI strip, Ads Explorer, presets, and exports per [ADR-0013](../adr/0013-reach-daily-sum.md).
- **Owner-Controlled Multi-Provider AI Hub & Consolidated Vietnamese UX (`V8-04`, `V8-05`, `V8-06`):**
  - Built `apps/adport/apps/cloud/lib/cloud/ai-provider-hub.ts` (AES-256-GCM vault `.marcom-vault/ai-providers.enc.json`, `openai`, `anthropic`, `gemini`, `openrouter`, `openai_compatible`, SSRF URL validation, zero auto-activated env keys, real 3-step `Auth + Completion + Tool Calling` verification, per-task routing, optional explicit fallback) + rebuilt `/dashboard/marcom/settings`.
  - Consolidated 8-item Vietnamese navigation (`Dá»¯ liá»‡u & Káº¿t ná»‘i`), replaced `ForkLab Owner` with `Chá»§ sá»Ÿ há»¯u ná»™i bá»™`, added safe `<MarkdownView />` renderer, compacted Overview & BI filters (`Bá»™ lá»c nĂ¢ng cao` popover + Active Filter Chips), and upgraded Split/Expanded `MarCom Copilot` (`global-copilot.tsx`) with truthful `not_configured` / `provider_error` reporting.
- **Verification Summary (`V8-07`):**
  - Python `pytest` (`test_v5_reporting.py`, `test_v6_business_intelligence.py`): **13/13 PASS**; `tsc --noEmit`: **0 errors**; Cloud Vitest (`6` files): **27/27 PASS**; `next build`: **clean**; live runtime (`http://localhost:3110` + `http://127.0.0.1:4173/healthz`) + `verify_v80_uat.py` Playwright Chromium Desktop & Tablet E2E: **0 console errors, 0 page errors, 0 HTTP 5xx**, screenshots visually inspected in `docs/evidence/V8-001/v8-01..07-*.png`.

## 2026-12-09 Â· MARCOM-UX-UAT-02 Â· REVIEW

- Chi tiĂªu, C1 (Reach) vĂ  C2 (Click) lĂ  cá»™t cá»‘ Ä‘á»‹nh cá»§a báº£ng hiá»‡u suáº¥t. ÄĂ£ bá»• sung C1 vĂ o KPI, báº£o toĂ n qua preset vĂ  Copilot, Viá»‡t hĂ³a cĂ¡c nhĂ£n chĂ­nh vĂ  Ä‘Æ°a bá»™ ba lĂªn trÆ°á»›c cĂ¡c cá»™t tĂ¹y chá»n.
- Build `EJwyme-0WNtszgQ3-2k3W` Ä‘Ă£ cháº¡y táº¡i 3110/4173. Chromium fixture desktop/tablet, Python 13/13 vĂ  Vitest 19/19 Ä‘áº¡t. Browser UAT cĂ³ Ä‘Äƒng nháº­p váº«n má»Ÿ. [Báº±ng chá»©ng kiá»ƒm thá»­](../evidence/MARCOM-UX-UAT-02.md)

## 2026-12-09 Â· MARCOM-UX-UAT-01

- Rebuild cá»¥c bá»™ Ä‘Ă£ náº¡p báº£n Reach vĂ  Trung tĂ¢m tá»‘i Æ°u. Build `N7DxLTsgWzKMwAYtIRpQ9` tá»« `npm.cmd run cloud:build` thĂ nh cĂ´ng (63/63 bÆ°á»›c sinh trang). Portal vĂ  Data Engine Ä‘Ă£ khá»Ÿi Ä‘á»™ng láº¡i trĂªn 3110/4173. `/login`, `/healthz` vĂ  12/12 tá»‡p JS/CSS tráº£ 200. CĂ¡c trang báº£o vá»‡ tráº£ 307 khi chÆ°a Ä‘Äƒng nháº­p. Python 13/13 vĂ  Vitest 12/12. CĂ¹ng volume `marcom-engine-pgdata`, 5.117 dĂ²ng Ads live, 38.322 contacts vĂ  13.046 payments trÆ°á»›c vĂ  sau. KhĂ´ng cĂ³ migration chá» Ă¡p dá»¥ng. Browser UAT váº«n á»Ÿ REVIEW.

- Reach cá»™ng theo ngĂ y Ä‘Ă£ dĂ¹ng chung cho cĂ¡c báº£ng hiá»‡u suáº¥t, preset vĂ  xuáº¥t bĂ¡o cĂ¡o. Trung tĂ¢m tá»‘i Æ°u má»Ÿ Ä‘Ăºng chiáº¿n dá»‹ch vĂ  khĂ´ng Ä‘iá»n sáºµn má»©c Ä‘á»•i ngĂ¢n sĂ¡ch.
- Tiáº¿ng Viá»‡t, preview media, Ä‘á»‘i soĂ¡t Hook %, bá»‘ cá»¥c responsive vĂ  luá»“ng Trung tĂ¢m tá»‘i Æ°u cĂ²n á»Ÿ REVIEW. PostgreSQL vĂ  kiá»ƒm thá»­ cá»¥c bá»™ Ä‘Ă£ Ä‘Æ°á»£c Ä‘á»‘i chiáº¿u. Browser UAT cho báº£n sá»­a Ä‘ang chá» phiĂªn Ä‘Äƒng nháº­p há»£p lá»‡. [Báº±ng chá»©ng kiá»ƒm tra](../evidence/MARCOM-UX-UAT-01.md)

## 2026-12-09 V7.0 AI-Native Marketing Workspace (`MARCOM AI WORKSPACE V7` Â· Vietnamese-First Â· Embedded Copilot Â· Sub-Second SQL Perf)

- **Authoritative ADR & Scope Freeze:**
  - Authored [ADR-0012](../adr/0012-v7-ai-native-vietnamese-workspace-and-scope-freeze.md) establishing `V7-01..V7-09` as the active product target for **Meta Ads + TikTok Ads + 2 EDURA Google Sheets sources** (single internal Owner) and transitioning unrelated legacy Commerce/POS/Enterprise SaaS goals (`G06`, `G09`, `G12`, `G17`â€“`G22`) to `DEFERRED_OWNER` in [GOAL_REGISTER](../north-star/GOAL_REGISTER.md) without removing prior code or evidence.
- **SQL Performance Optimization & Persistent V7 Schema (`20261209000200_v7_ai_workspace_and_perf.sql` â€” Verified Live):**
  - Applied cleanly onto persistent PostgreSQL (`marcom-engine-pgdata`) preserving 100% of V5 live Meta/TikTok facts and V6.1 EDURA data (`10` V7 composite indexes, `2` new tables `ai_briefings` & `budget_plans`, `38,265` contacts, `13,038` payments).
  - Added RLS-checked SQL aggregation RPCs (`v7_query_attribution_coverage`, `v7_query_bi_summary`) + indexed date-window enrichment in `v6_bi_engine.py`, achieving dramatic verified Cold vs Warm speedups against the `13.07s` V6.1 cold baseline:
    - **Attribution Coverage (`38k` contacts + `13k` payments):** **`0.187s` Cold / `0.166s` Warm** (**70x cold speedup**), `balanced: true`, `Delta = 0 Ä‘`, multi-dimensional breakdowns (`byPlatform`, `byProduct`, `byMarket`, `byMarketer`, `byCohortMonth`).
    - **BI Executive Overview (`postgres_rpc_v7`):** **`0.174s` Cold / `0.163s` Warm** (**75x cold speedup**).
    - **Multi-Layer Optimization Diagnosis:** **`0.56s` Cold** (down from `17.01s`, **30x speedup**).
    - **Budget Allocation Planner:** **`0.47s`**; **Proactive Daily Briefing (persisted):** **`0.27s`**; **Post-Action Evaluation (D1/D3/D7):** **`0.43s`**.
- **Vietnamese-First UX, Global Analysis Context & Embedded Context-Aware Copilot:**
  - Implemented shared Vietnamese-first localization (`lib/i18n/vi.ts`, default `vi` + `VI/EN` toggle), 3-group Vietnamese sidebar (`KhĂ´ng gian lĂ m viá»‡c`, `Tá»‘i Æ°u hiá»‡u suáº¥t`, `Quáº£n lĂ½ dá»¯ liá»‡u`), and shared `GlobalAnalysisProvider` (`lib/cloud/analysis-context.tsx`) persisting filters/dates/selection across pages with 1-click Undo history.
  - Built persistent collapsible right-side **MarCom Copilot** (`Ctrl+K`, `components/v7/global-copilot.tsx`) + inline `<AskAiButton>` across Overview, Ads Explorer, Creatives, BI Hub, Optimization Workspace, and Data Sources, plus configurable fast/reasoning model tiers (`lib/cloud/ai-settings-store.ts`, `/dashboard/marcom/settings`).
  - Upgraded `lib/cloud/v6-ai-agent.ts` to 18 validated tools (12 read-only business tools + `query_optimization_diagnosis`, `query_budget_plan`, `ui_set_filters`, `ui_set_columns`, `ui_navigate`, `ui_draft_rule`, `ui_preview_action` with schema allowlists & zero raw PII). **Verified live against OpenAI `gpt-4o-mini`:** HTTP 200, `llmMode: "live_llm_tool_calling"`, `8,965` tokens (`\$0.001599`), `3` tool calls, emitted `2` validated reversible UI actions (`ui_set_filters` + `ui_set_columns`) + grounded Vietnamese Kaiwa revenue summary.
- **Unified 8-Step Optimization Decision Workspace (`apps/web/v7_workspace_engine.py` + `optimization-client.tsx`):**
  - Rebuilt Optimization Center around the 8-step decision bar (`1. Quan sĂ¡t â†’ 8. Há»c há»i`) with Data Readiness badge, Kill Switch, Proactive Daily Briefing (deterministic in headless scheduler, max 1/day, zero LLM calls per tick), Multi-Layer Decision Queue (separating Performance Signal vs Data Confidence + peer-group baselines), AND/OR Rules + Copilot NL drafting, Budget Allocation Planner (no constant-ROAS fabrication), Semi-Auto Action Preview (strict read-only default), and Post-Action Evaluation (D1/D3/D7 vs 7d baseline with observational caveats).
- **Verification & Visual Evidence (`docs/evidence/V7-001/`):**
  - Python V5/V6/V7 unit suite (`tests/test_v6_business_intelligence.py`, `tests/test_v5_reporting.py`): **11/11 PASS (0.017s)**; Cloud Vitest: **9/9 PASS**; `tsc --noEmit`: **0 errors**; `next build`: **63/63 routes**.
  - **Authenticated Playwright Chromium E2E** across Overview, Ads Explorer + Global Copilot panel, BI Hub, Optimization Workspace (Queue/Budget/Actions D1-D3-D7), Data Sources Attribution Readiness, Settings AI Config, and Tablet (`768x900`) viewport: **0 console errors, 0 page errors, 0 HTTP 5xx**, with `7` visually inspected screenshots saved in `docs/evidence/V7-001/v7-01..07-*.png`.
  - **Honest Remaining External Gates:** Live Google Sheets API polling (`LIVE_SHEET_VERIFIED`) awaits Owner Service Account JSON + Sheet URLs in `/dashboard/marcom/sources`; live Meta/TikTok ad writes (`V7-07`) remain `DISABLED` pending explicit Owner write authorization; formal Owner UAT (`V7-09`) remains `REVIEW`.

## 2026-12-08 V6.1 Live Business Intelligence & Optimization Completion (`MARCOM PERFORMANCE & OPTIMIZATION V6.1`)

- **Runtime, Persistent Database & Migration Verification (`marcom-engine-pgdata`):**
  - Started the unified product via `python -B scripts/start_product.py` (`Data Engine` `127.0.0.1:4173` + `Cloud Portal` `localhost:3110` + headless 60s background scheduler).
  - Verified directly in `marcom-engine-db` that migration `20261209000100_v6_business_intelligence.sql` is applied (`9` V6 tables active alongside V5 tables) while preserving 100% of existing V5 live advertising data intact: **Meta (`live`)**: `6` accounts, `8` campaigns, `9` ad sets, `9` ads, `806` daily rows; **TikTok (`live`)**: `8` accounts, `250` campaigns, `388` ad groups, `466` ads, `466` creatives, `3,940` daily rows.
- **Full-History Real EDURA Workbook Ingestion, Exact Reconciliation & Tracking Coverage (`REAL_XLSX_VERIFIED` Â· `BUSINESS_RECONCILED`):**
  - Fixed PostgreSQL `21000` (`ON CONFLICT DO UPDATE` duplicate batch keys) in `apps/web/v6_sheets_connector.py` across all 6 ingested tables, fixed payment-period filtering in `apps/web/v6_bi_engine.py`, and upgraded `fetch_paginated` (10,000-row batching) + single-flight 300s write-invalidated V6 cache (dropping warm BI latency from `24.2s` to `0.279s`).
  - Ingested full history of both real EDURA workbooks into persistent PostgreSQL with zero raw customer PII stored: **`38,265` deduplicated contacts** (`MKT: 38,253`, `SALE: 26,848` merged), **`13,038` payment rows** (`7,115` authoritative), **`9,616` C2B message buckets**, **`2,220` tracking keys**.
  - **Exact Financial Reconciliation (DB â†’ API):**
    - `xuandt` Kaiwa (`2026-12-01..2026-12-07`, `SALE:L8new`): **`56,705,500 VND` (`10` txns, `10` unique payers)** â€” `0 VND` variance.
    - `JLPT` (`2026-12-01..2026-12-08`, `MKT:L8_JLPT`): **`107,777,210 VND` (`22` txns, `19` unique payers)** â€” `0 VND` variance.
  - **Tracking & Payment Allocation Coverage (`query_v6_mapping_coverage`):** `2,220` tracking codes (`62` exact/confirmed, `13` ambiguous/suggested, `2,145` unmapped); `38,265` MKT C3 contacts (`3,211` mapped verified, `91` ambiguous, `34,963` unmapped); `7,115` authoritative payments (`41,895,900,113 VND` total) = `2,052,485,627 VND` (`384` txns) allocated to verified ads + `49,079,600 VND` (`9` txns) **held back in ambiguous bucket (never allocated to ads)** + `39,794,334,886 VND` (`6,722` txns) unallocated â†’ **`reconciliationDelta = 0.0 VND` (`balanced: true`)**.
  - **Ads Explorer Full Business Funnel Enrichment (27 Metrics):** Live TikTok campaigns joined directly with real EDURA tuition revenue (e.g., campaign `1879733006743697`: Spend `23,340,584 VND`, `202` C3, Cost/C3 `115,547 VND`, `60` L4, `14` L8, Collected Tuition `109,394,000 VND`, Business ROAS `4.69x`).
- **Headless Background Sync, Scheduled Rule Engine, Real LLM Agent & Semi-Auto Guardrails:**
  - Extended `POST /api/marcom/mcp/scheduler/tick` to run headless Meta/TikTok sync, due Google Sheets polling sync (`1â€“5 min` configurable, non-destructive on error), and scheduled deterministic rule evaluation (`evaluate_scheduled_v6_rules` with KPI-relative multipliers, freshness guard, single-flight lock, and Python 3.10 fractional-second cooldown parsing). **Verified 2 consecutive headless ticks with browser closed:** Tick #1 evaluated `1` rule â†’ created `2` persisted recommendations; Tick #2 evaluated `1` rule â†’ created `0` recommendations (exact cooldown deduplication).
  - Implemented **Real Multi-Step LLM Tool-Calling AI Marketing Agent** (`apps/adport/apps/cloud/lib/cloud/v6-ai-agent.ts`, 12 typed read-only business tools, recursive PII redaction, prompt-injection isolation, truthful fallback badge). **Verified live against OpenAI `gpt-4o-mini`:** HTTP 200, `llmMode: "live_llm_tool_calling"`, `4,490` tokens, `piiRedacted: true`, executed 3 live tools (`query_revenue` Kaiwa `67ms`, `query_revenue` JLPT `39ms`, `query_tracking_coverage` `51ms`) returning exact live reconciled numbers.
  - Implemented **Semi-Automatic Optimization Action Preview & Guardrail Gate** (`preview_v6_ad_action` + UI panel in Optimization Center): **verified live** rejecting `adjust_budget` at `ad` level (`status: "failed"`) and holding Owner-confirmed campaign pause safely at read-only boundary (`status: "blocked_read_only"`, `live_write_enabled: false`, honest Meta read-only allowlist & TikTok 31 read-only tools capability report) logged in `public.optimization_actions`.
  - Added BI Hub Time Perspective selector, additional filters (`level`, `paymentStatus`, `timeInJapan`), and live UTF-8 BOM CSV (`695` bytes) + OOXML XLSX (`3,599` bytes) exports (`/reporting/v6/bi-export`).
- **Verification Summary:**
  - Python V6/V6.1 tests (`tests/test_v6_business_intelligence.py` 6/6) & V5 tests (`tests/test_v5_reporting.py` 4/4): **PASS**; Cloud MarCom Vitest (`v5-ads-intelligence.test.tsx`, `marcom-pages.test.tsx`, `marcom-engine-action-route.test.ts`): **9/9 PASS**; `tsc --noEmit`: **0 errors**; `next build`: **63/63 routes**.
  - **Authenticated Playwright Chromium E2E across all 5 live screens** (`Overview`, `Ads Explorer`, `Data Sources` + `Data Mapping` BALANCED coverage + `Data Quality Checks`, `BI Hub` + `Sale Performance` + `Cohort & 3-View Revenue`, `Optimization Center` + `KPI Targets` + `Semi-Auto Action Preview` + `Audit Ledger`): **5/5 HTTP 200, `0` console errors, `0` page errors, `0` HTTP 5xx**.
  - **Honest Remaining External Gates:** Live Google Sheets API polling (`LIVE_SHEET_VERIFIED` / `DURABLE_SYNC_VERIFIED` for Sheets) awaits Owner pasting Google Service Account JSON + sharing the two live Spreadsheet URLs in `/dashboard/marcom/sources`; live Meta/TikTok ad writes remain `DISABLED` pending explicit Owner write-scope authorization; formal Owner UAT (`OWNER_ACCEPTED`) remains open.

## 2026-12-08 V6.0 Marketing Performance & Ads Optimization (`MARCOM PERFORMANCE & OPTIMIZATION V6`)

- **Authoritative Directive & ADR:**
  - Authored [MASTER_INSTRUCTION_V6_0.md](../north-star/MASTER_INSTRUCTION_V6_0.md) and [ADR-0011](../adr/0011-v6-marketing-sale-bi-and-ads-optimization.md) extending V5.0 (`6e0025e`) with **Google Sheets URL Connector & Near-Realtime Sync**, **Marketingâ€“Sale Business Intelligence (C2B/C3/L1â€“L8/Cohort/3-View Revenue)**, and **Monitoring + Deterministic Rule Engine/Backtesting + Read-Only AI Marketing Agent**.
- **PostgreSQL V6 Schema & PII-Minimized Connector (`EDURA_MARKETING_V1` & `EDURA_SALE_V1`):**
  - Added additive migration `supabase/migrations/20261209000100_v6_business_intelligence.sql` (`business_data_sources`, `business_contacts`, `contact_level_events`, `business_payments`, `message_events`, `ad_tracking_map`, `kpi_targets`, `data_quality_checks`, `optimization_rules`, `optimization_recommendations`, `optimization_actions`, RLS views `v_*`, atomic RPCs `ingest_v6_business_sync`, `upsert_v6_tracking_map`, `manage_v6_kpi_target`, `manage_v6_optimization`).
  - Built UI-configurable **Encrypted Google Service Account JSON Vault** (`apps/adport/apps/cloud/lib/cloud/google-sheets-vault.ts`, AES-256-GCM in `.marcom-vault/google-sheets-config.enc.json`, zero-dependency RS256 JWT token minting + Google Sheets API v4 `spreadsheets.values.batchGet`, private key never returned to browser).
  - Built zero-dependency streaming **Google Sheets & EDURA XLSX Connector** (`apps/web/v6_sheets_connector.py`): strips all customer PII (`TĂN`, `Email`, `SÄT`, `ZALO/LINE`, `LINK FB`), handles headerless/numeric-index/empty-top sheets and `1899-12-30` Excel serial guards, and performs 7-Tier Adâ†’Tracking matching.
- **Exact Live Reconciliation Against Real EDURA Workbooks (`Copy of 1. BC MKT TT.xlsx` & `Copy of BĂO CĂO SALE - MKT.xlsx`, cutoff `2026-09-01`):**
  - **Marketing (`EDURA_MARKETING_V1`):** `3,693` deduplicated contacts, `687` payments, `2,592` C2B daily buckets, `296` tracking keys; automatically logged `6,799` `#REF!` errors in `L8` and `3,875` `#N/A` errors in `L8_JLPT`.
  - **Sale (`EDURA_SALE_V1`):** `3,431` deduplicated contacts, `447` payments (`L8new`), `280` tracking keys; deduplicated `156` overlap IDs and kept `2,282` missing Time-in-Japan rows explicitly as `unknown`.
  - **Financial Reconciliation (Exact to the Dong):**
    - `SALE:L8new` (`2026-12-01..2026-12-07`, `xuandt`): **`10` txns = `56,705,500 VND`** (100% exact match to `HANDOFF_Marketing_Sale.md`).
    - `MKT:L8_JLPT` (`2026-12-01..2026-12-08`): **`22` txns = `107,777,210 VND`** (100% exact match to `HANDOFF_Marketing_Sale.md`).
- **V6 BI, Ads Tracking Enrichment & Optimization Center:**
  - Extended `apps/web/v6_bi_engine.py` + `apps/web/server.py` (`/reporting/v6/*`) and enriched `/reporting/v5/query` with **Business Funnel** columns (`C3`, `GiĂ¡ C3`, `L2/C3`, `L4`, `GiĂ¡ L4`, `L8`, `Thá»±c thu`, `Business ROAS`, `PL %`) right inside Ads Explorer.
  - Added 3 new custom V6 pages + API routes: **Data Sources & JSON Setup** (`/dashboard/marcom/sources`), **Marketing & Sale BI Hub** (`/dashboard/marcom/bi` â€” Executive Funnel, Marketing Performance, Sale Performance with anti-spend-duplication, Contact Quality, Weekly Cohort D1/D7/D14/D30 Matrix, 3-View Revenue), and **Optimization & AI Center** (`/dashboard/marcom/optimization` â€” 6-Category Alert Center, Deterministic Rule Builder + Point-in-Time Backtesting, Read-Only AI Marketing Agent, KPI Targets & Action Ledger + `Disable All Automation` Kill Switch).
- **Verification Summary:**
  - Python unit suite (`tests/` including `tests/test_v6_business_intelligence.py` T01â€“T17 & backtesting): **28/28 PASS**.
  - Cloud Vitest (`v5-ads-intelligence.test.tsx`, `marcom-pages.test.tsx`, `marcom-campaigns-and-social.test.tsx`): **9/9 PASS**.
  - `npx tsc --noEmit`: **0 errors**; `npm.cmd run build`: **63/63 routes built cleanly** in 50s.
  - Note: Docker Desktop was stopped during this turn; running `python -B scripts/start_product.py` with Docker Desktop started will automatically apply `20261209000100_v6_business_intelligence.sql` onto persistent `marcom-engine-pgdata` (preserving all V5 live Meta/TikTok rows) and enable 1-click live Google Sheets / XLSX sync in UI.

## 2026-12-08 V5.0 Meta & TikTok Ads Intelligence Product (`MARCOM ADS INTELLIGENCE V1`)

- **Strategic Product Reset (Master Directive V5.0):**
  - Strictly scoped the active single-user product to **Meta Ads & TikTok Ads ONLY** (`MARCOM_INTERNAL_SINGLE_USER=1`). Frozen external platforms (Google Ads, GA4, GSC, TikTok Social/Organic, Facebook Pages, Instagram Organic, Zalo, Shopee, TikTok Shop, KiotViet, CRM, POS, Commerce, Attribution, Billing/Plans/Teams) are hidden from active navigation and Connection Center UX while preserved intact in backend code.
  - Rebuilt the custom MarCom OS Ads Intelligence frontend inside `apps/adport/apps/cloud` with custom branding (`MarCom OS Â· Meta & TikTok Ads`), live sync status indicator, sticky Ads Manager data tables, and exact **7-item navigation**:
    1. **Overview** (`/dashboard/marcom`) â€” Executive KPI strip, switchable SVG Daily Trend chart, Meta vs TikTok comparison, Account comparison, Top Campaigns, Top Ads with click-through drill-down.
    2. **Ads Explorer** (`/dashboard/marcom/explorer`) â€” 5 entity tabs (`Accounts`, `Campaigns`, `Ad Sets / Ad Groups`, `Ads`, `Creatives`), hierarchical drill-down breadcrumbs, multi-condition Filter Builder (`AND`/`OR`, 15 operators), searchable Column Selector with 4 built-in presets + saveable custom presets, Breakdown selector, Date presets + period comparison, server-side pagination, sticky header/column, Entity & Creative Detail Drawer, CSV & XLSX export.
    3. **Reports** (`/dashboard/marcom/reports`) â€” Custom Report Builder + Quick Templates + Saved Views persisted in PostgreSQL (`public.saved_reports`) + Table/Line/Bar visualizations + CSV & XLSX export.
    4. **Creatives** (`/dashboard/marcom/creatives`) â€” Creative Analytics Grid & Table views, format/platform/account/date filters, honest placeholder when upstream omits preview media, and Side-by-Side Creative Comparison (up to 4 creatives).
    5. **Connections** (`/dashboard/connections`) â€” Scoped strictly to Meta Ads & TikTok Ads with both live Official MCP connections preserved untouched.
    6. **Data Sync** (`/dashboard/marcom/sync`) â€” Per-platform & per-account coverage matrix, Sync All / Meta / TikTok / Account actions, 7D/30D/90D/Custom backfill, background schedule cadence (`15m/60m/6h/Manual`), and PostgreSQL Sync Ledger.
    7. **Settings** (`/dashboard/marcom/settings`) â€” Minimal internal single-user workspace & accuracy rules (no SaaS bloat).
- **Additive PostgreSQL Schema & Unified Reporting/Export Engine:**
  - Applied additive migration `supabase/migrations/20261208000100_v5_ads_intelligence.sql` (`ad_entities`, `ad_fact_daily` with `extra_metrics jsonb`, `ad_breakdown_daily`, `saved_reports`, RLS-enforced views `v_ad_*`, atomic RPCs `ingest_v5_ads_sync`, `upsert_saved_report`, `delete_saved_report`) onto persistent `marcom-engine-pgdata` with zero data loss.
  - Added unified Python query & export engine (`apps/web/v5_reporting.py` mounted at `/reporting/v5/*` + authenticated Cloud proxies `/api/marcom/v5/*`): recomputes all ratios (`CTR`, `CPC`, `CPM`, `CPA`, `CVR`, `ROAS`, `Hook Rate`, `Hold Rate`) from summed numerators/denominators; protects non-additive `Reach`/`Frequency` (`null` on multi-grain rollups); separates `null` (`â€”`) from `0`; flags multi-currency rollups as `MIXED`; exports ALL matching rows as UTF-8 BOM CSV or pure-stdlib multi-sheet OOXML `.xlsx` (`Report Data` + `Report Metadata`).
- **Live V5.0 Full-Hierarchy Sync Verified in PostgreSQL (`2026-11-08 â†’ 2026-12-08`):**
  - **Meta Ads Official MCP (System User):** `6` enabled accounts (`8` discovered), `8` campaigns, `9` ad sets, `9` ads; real daily facts: `17` acct/day, `244` camp/day, `266` adset/day, `269` ad/day; extended live metrics captured (`3_second_video_plays` = `3,679`, `post_reaction` = `11`).
  - **TikTok Business Official MCP (OAuth PKCE/DCR):** `8` accounts (`7` enabled, `5` active), `250` campaigns, `388` ad groups, `466` ads, `466` creatives; real daily facts: `137` acct/day, `982` camp/day, `1,267` adset/day, `1,564` ad/day + `127` `placement` breakdown rows.
  - **Data Coverage Matrix:** [V5_DATA_COVERAGE.md](../integrations/V5_DATA_COVERAGE.md).
- **Verification Summary:**
  - Python unit suite (`tests/`): **25/25 passed** (including `tests/test_v5_reporting.py`).
  - Cloud Vitest (`v5-ads-intelligence.test.tsx`, `marcom-pages.test.tsx`, `marcom-campaigns-and-social.test.tsx`): **8/8 passed**.
  - `npx tsc --noEmit`: **0 errors**; `npm.cmd run build`: **60/60 routes built cleanly**.
  - Live Saved Reports PostgreSQL CRUD roundtrip & live 32,396-byte `.xlsx` export verified; live authenticated Chromium E2E verified across all 7 V5.0 pages with 0 console/page/500 errors.
  - **Gate status:** **`MARCOM ADS INTELLIGENCE V1`** is `REVIEW` (technically complete and live-verified; awaiting Owner UAT sign-off). Broad multi-platform North Star release gate remains `NO-GO` by V5.0 scope freeze.

## 2026-12-07 V4.2 Durable Live PostgreSQL Sync, Headless Scheduler & Live Meta + TikTok Official MCP

- **Durable PostgreSQL Persistence & Restart Recovery (Workstream A â€” Verified):**
  - Added canonical additive migration `supabase/migrations/20261207000100_live_sync_and_social.sql` (`ad_campaign_daily`, `ad_entity_performance`, `social_profiles`, `social_posts`, `v_provider_campaign_daily`, `v_provider_entity_performance`, `v_social_profiles`, `v_social_posts`, `v_live_sync_ledger`, and atomic idempotent `public.ingest_live_mcp_sync` RPC enforcing one authoritative live source per `(tenant_id, provider, asset_id, 'live')`).
  - Upgraded `scripts/local_dashboard.py` with `--persistent` mode (`marcom-engine-pgdata` named Docker volume + migration tracker, default in `scripts/start_product.py`) while keeping `--test` 100% disposable. **Restart recovery verified:** stopped and restarted `start_product.py` cleanly; all live TikTok & Meta PostgreSQL rows survived intact with zero data loss.
- **Headless Background Sync Scheduler (Verified):**
  - Added Bearer-authenticated `POST /api/marcom/mcp/scheduler/tick` (`timingSafeEqual` on `MARCOM_REPORTING_TOKEN`, no browser session required) invoked by a real background scheduler thread inside `scripts/start_product.py`.
  - **Verified headless (browser closed, Owner logged out):** Cycle #1 automatically persisted live TikTok Business (`127` advertiser/day rows, `923` campaign/day rows, `238` active spending campaigns out of `6,307` platform campaigns, `163` ad groups, `163` ads) and TikTok Social (`1` profile, `3` organic posts) into PostgreSQL; Cycle #2 & post-restart Cycle #1 respected `nextSyncDueAt` freshness & error backoff without duplicate spend.
- **Live Meta Ads Official MCP + Connect-Platform Audit Fixes (Workstream B â€” Verified Live):**
  - Audited full connect-platform pipeline and resolved 5 concrete defects: (1) Meta `ads_get_ad_accounts` & `ads_get_ad_entities` live contract (`client_conversation_id`, `scheduled_task_run`, `fields: [...]`, JSON-stringified `ad_entities`, `{ value, unit }` `amount_spent`, `is_ads_mcp_enabled`/`is_queryable` filtering, `timezone_name` enrichment); (2) defense-in-depth read-only allowlist (`ALLOWED_LIVE_MCP_READ_TOOLS` + `readOnlyHint !== false`) across Meta's 116 exposed tools; (3) reconnect deduplication (`findReusableMcpConnectionId`) preserving history/schedule; (4) `ensureFreshAccessToken` on `Test health`; (5) 15-minute error backoff on scheduler failures.
  - **Live Meta Official MCP (System User Token â€” `EDA90` active out of 6 enabled / 8 discovered accounts):** synced and persisted into PostgreSQL (`16` advertiser/day rows, `210` campaign/day rows, `7` campaigns, `7` ad sets, `7` ads â€” exact reconciled live spend **`1,250,267 VND`**, `17,165` impressions, `354` clicks, `254` platform conversions).
- **Live TikTok Social Organic Analytics (Workstream C â€” Verified Live):**
  - `/dashboard/marcom/social` now displays **`â— Verified live (PostgreSQL)`** profile (`Pham Dinh Hai @phamhaaii`) and **3 organic posts** with real publish dates (`2025-03-01`, `2024-02-26`, `2024-02-19`), views (`485`, `391`, `500`), reach (`441`, `275`, `359`), likes, comments, shares, favorites, average watch time (`6.5s`, `5.6s`, `7.1s`), and full watch rate (`0.4%`, `6.0%`, `15.1%`). Ungranted scopes remain `Unknown`; organic metrics remain strictly separated from paid Ads spend.
- **Core Marketing Functions Completed (PostgreSQL-Backed):**
  - **Campaign Explorer (`/dashboard/marcom/campaigns`):** `â— Verified live (PostgreSQL)` Cross-Platform Comparison (**Meta Ads `1,250,267 VND` vs TikTok Ads `186,172,812 VND` = exact `187,423,079 VND` total**), Daily Spend & Conversions SVG chart, Account Breakdown, Campaigns / Ad Groups / Ads & Creatives tabs, prior-period comparison, explicit missing-source coverage notice (`Google Ads` reported as `Unknown`), Durable Sync Ledger (`5` jobs), and authenticated CSV Export (`GET /api/marcom/advertising/export`, HTTP 200 `text/csv`, `389` lines).
  - **Overview (`/dashboard/marcom`):** Live Advertising Overview 30D + Daily Spend Chart + Account pills + existing Business Overview & Claude Ads diagnostics.
- **Status breakdown (truthful gates):**
  - TikTok Business Official MCP: `Live authorized` Â· `Live read verified` Â· `Durable historical sync verified` Â· `Background scheduled sync verified` (pending Owner acceptance).
  - TikTok Social Official MCP: `Live authorized` Â· `Live read verified` Â· `Durable historical sync verified` Â· `Background scheduled sync verified` (pending Owner acceptance).
  - Meta Ads Official MCP (System User): `Live authorized` Â· `Live read verified` Â· `Durable historical sync verified` (multi-cycle background sync & Owner acceptance pending).
  - Google Ads, Shopee, TikTok Shop, KiotViet: `FIXTURE_VERIFIED`; all provider writes remain `DISABLED`. **Release gate remains NO-GO** pending Commerce live reads, multi-cycle 60m soak, security audit, and Owner UAT.

## 2026-12-07 V4.0/V4.1 internal single-user product & live TikTok Official MCP auto-sync (`f038569`)

- **Operating mode:** Internal single-user product first (`MARCOM_INTERNAL_SINGLE_USER=1` default via `npm.cmd run product:start` / `scripts/start_product.py`). Adport Cloud (`http://localhost:3110`) is the sole User Portal; MarCom Data Engine (`http://127.0.0.1:4173`) runs internally behind server-side Bearer reporting/action bridges.
- **UI & Connection Architecture (V4.1):**
  - Replaced legacy mixed connection panels with a 3-tab SaaS **Connections Hub** (`/dashboard/connections`: `Active connections`, `Platform catalog`, `Fixture & Data Engine`), `+ Connect platform` 3-step modal separating **Platform/Product Family â†’ Integration/Runtime â†’ Authentication Profile**, real official color brand SVG logos (`components/logos.tsx`), and **Google Inter + JetBrains Mono** typography.
  - Added dedicated **Campaign Explorer** (`/dashboard/marcom/campaigns`) and **Social Analytics** (`/dashboard/marcom/social`), simplified single-user sidebar, AES-256-GCM encrypted server-side MCP vault (`.marcom-vault/mcp-connections.enc.json`, gitignored), and direct encrypted token onboarding (`POST /api/connections/[provider]/direct`).
- **First LIVE Authorized Platform Reads & Auto-Sync (Read-Only):**
  - **TikTok Business Official MCP** (`tt-ads-mcp-layer v4.0.0`, OAuth 2.0 + S256 PKCE + Dynamic Client Registration + RFC 8707 `resource`): live connected with **31 read-only tools**, **8 authorized advertiser accounts** (`7` `STATUS_ENABLE`, `5` active with spend). Auto-synced last 30 days (`2026-11-08 â†’ 2026-12-07`) across all enabled accounts in batched chunks of 5: **185,465,746 VND spend**, **5,241,876 impressions**, **27,165 clicks** (`0.52%` CTR), **2,632 platform conversions** (`70,466 VND` avg CPA), and **100 synced campaign rows** (top 40 rendered in Campaign Explorer, KPIs surfaced on Connections, Campaign Explorer, and Overview with strict `â— Verified live` provenance separate from `Provider fixture` rows).
  - **TikTok Social Official MCP** (OAuth 2.0 + S256 PKCE + DCR): live connected with **23 read-only tools**, discovered organic profile and synced **3 live organic posts** (`account_user_post_list_get`), separated from paid Ads metrics.
  - **Automatic Sync Mechanism:** immediate auto-sync on OAuth/token connect (`oauth/callback` & `POST /api/marcom/mcp/connections`), single-flight stale-while-revalidate refresh (`auto_sync_if_due`, configurable `15m / 60m / 6h / manual`), automatic exponential-backoff retry on TikTok QPS `40100`, and strict 365-day custom range validation + `7D / 30D / 90D / Lifetime / Custom` presets.
- **Verification:** `npx vitest run test/v41-connection-center-mcp.test.tsx` **4/4 passed**; full Cloud Vitest **1,207 passed / 155 files** (4 pre-existing upstream env-domain/PDF-worker failures unrelated to MarCom); `tsc --noEmit` and `next build` (**53 routes**) passed with 0 errors; live authenticated Chromium E2E across Connections, Campaign Explorer, and Overview passed with **0 console/HTTP errors**. No secrets or tokens logged or committed.
- **Open blockers & release gate:**
  - **Meta Ads live connection** pending Owner System User / User Access Token or Meta App ID + Secret + Login Config ID (Meta blocks public DCR on `https://mcp.facebook.com/ads`).
  - **Durable Postgres persistence of live MCP daily rows** (promoting encrypted vault snapshots into `ad_metrics_daily` with `source_type = 'verified_live'`) and **TikTok Social live section on `/dashboard/marcom/social`** remain next implementation tasks.
  - **Google Ads, Shopee, TikTok Shop, KiotViet** remain `FIXTURE_VERIFIED`; **Zalo** remains policy-gated; all provider writes remain disabled. **Release gate remains NO-GO** pending Meta/Commerce live verification, durable historical sync, security audit, and Owner UAT.

## 2026-12-05 P0-014 integrated browser verification

- Authenticated Chromium ran against reconstructed Adport `69c7b74e` at `http://localhost:3110` while MarCom Analytics ran at `http://127.0.0.1:4173`.
- Native Analytics rendered mapped fixture reporting with spend 100m VND, net revenue 470m VND, MER 4.70x and contribution profit 80m VND.
- Native Commerce rendered provider orders, line items, returns, products and separated reported, paid, net and unknown settled revenue.
- Native Attribution rendered `fixture-attribution-run` with 470m allocated and 2m unattributed VND.
- Connections and Accounts rendered explicit empty/configuration states. The upstream `/dashboard/reports` route returned HTTP 500 with no connected ad account and remains an open defect.
- Evidence: [P0-014](../evidence/P0-014.md) and screenshots in `../evidence/P0-014-screens/`. This is automated browser verification with fixture data, not owner UAT or live verification.

## 2026-12-05 P0-015 frontend runtime recovery

- P0-014 screenshots were correctly classified as failed positive evidence. A short JWT secret caused PostgREST to exit, and the Windows standalone image runtime lacked libvips DLLs for sharp.
- Fork `177ef872` updates the upstream standalone preparation script to copy the complete Windows sharp package. Login and authenticated native routes now render the styled Adport shell with CSS, fonts and icons.
- The no-account Reports workflow now renders Adport's native `No connected ad platforms` state instead of an Internal Server Error. A single kept fixture process also verified positive Analytics, Commerce and Attribution values with styled screens and zero browser errors.
- Evidence: [P0-015](../evidence/P0-015.md), login and authenticated screenshots under `../evidence/P0-015-*.png`. Release remains NO-GO.

## 2026-12-05 P0-016 Connection Center catalog

- Fork `0041e85d` reuses native Adport connection management and surfaces Google Ads, Meta Ads and TikTok Ads when their OAuth applications are not configured. Each shows `Configuration required` and exact server-side field names without exposing values.
- Added Commerce catalog cards for Shopee, TikTok Shop and KiotViet using the existing MarCom SDK-backed server profile path. Cards show required profile fields, supported reads and vault guidance.
- Typecheck, production build and authenticated styled browser verification passed. Evidence: [P0-016](../evidence/P0-016.md) and `../evidence/P0-016-connections.png`.
- Live provider authorization remains blocked on owner credentials, app approval, scopes and asset grants. Release remains NO-GO.

## 2026-12-05 P0-017 connectivity fixture lifecycle

- Existing provider operation runners, SDK adapters, worker ledger and fixture transports passed the full root browser/HTTP lifecycle. Commerce cards now link to the existing Commerce operations route.
- `npm.cmd test` passed 16 tests. `python -u -B scripts/local_dashboard.py --test --browser` passed fixture persistence, six provider displays, direct reads, sync gates, CSV reconciliation and tenant isolation.
- Evidence: [P0-017](../evidence/P0-017.md). Live credentials, app approval and owner asset grants remain external blockers.

## 2026-12-06 P0-018 deterministic MCP client

- Fork `e2ba7d05` adopts `@modelcontextprotocol/client` 2.4.0 and implements a server-side read-only MCP client with transport validation, handshake, discovery, allowlist, deterministic calls and close lifecycle.
- Two local MCP fixture tests pass. No LLM, provider credential or live endpoint is required for deterministic calls.
- Evidence: [P0-018](../evidence/P0-018.md). Next implementation is Connection Center test action and MCP-to-worker scope mapping.

## 2026-12-06 Monorepo consolidation verification

- Active Adport source was imported with history into `apps/adport` by root commit `28ee505`; `D:/AI-for-Enterprise/MarCom-OS` is now the authoritative development repository. ForkLab `adport-marcom` remains an unchanged rollback/reference checkout at `636d1cb6`.
- Provenance is preserved in [ADPORT_FORK_MANIFEST](../integrations/ADPORT_FORK_MANIFEST.md): upstream `be2b4d0e`, Apache-2.0, patch series and imported source commit are recorded. No `.git`, credentials, `.env`, `node_modules` or generated build output was imported.
- Verification from the actual integrated source: `npm.cmd test` passed 22/22; `python -u -B scripts/local_dashboard.py --test --browser` passed; imported Adport package build, Cloud typecheck and Cloud production build passed from `apps/adport`.
- Runtime boundaries remain separate: the imported Adport application and the root MarCom Data Engine use independent manifests, dependency trees, authentication and runtime services. Authenticated cross-application UAT and live provider verification remain open.

## 2026-12-06 V3 connectivity wave

- Shopee Order Status Push webhook is integrated at root commit `6f23c20`: raw-body HMAC verification, bounded replay window, fail-closed shop routing, tenant/connection mapping, idempotent replay deduplication and conflicting replay rejection through the existing attribution ingestion boundary. Local webhook tests, root 34-test suite, n8n tests and browser/vertical fixture suite pass.
- Official Meta Ads, TikTok Business and TikTok Social MCP profiles are represented in the existing approved registry at `e5453cb` with canonical endpoint identity, provider-specific read allowlists, S256 PKCE planning and explicit `BLOCKED_EXTERNAL` readiness. No live official MCP claim.
- Zalo local audit disposition: `zca-js` rejected for unofficial browser/cookie/reverse-engineered personal-account transport; ZaloCRM deferred/blocked for AGPL-3.0 obligations, same unofficial transport dependency and missing approved official OA boundary. No source adoption.
- QA found and root commit `8035aa6` fixed the Adport `member` role mismatch and TikTok Shop product operation/fixture parity. Root `npm.cmd test` remains 34/34.
- Official Google Ads MCP adapter attempt was reverted because its merge with the existing Meta/TikTok MCP registry produced failing focused tests; it remains a READY rework task, not an implemented capability. Cloud production build remains unstable at Windows Next static generation exit `3221226505`.

## 2026-12-06 Commerce lifecycle and MCP operations

- Root commit `af95a6a` extends existing Shopee and TikTok Shop adapters with server-side authorization URL/code exchange, scoped refresh-token rotation, bounded shop discovery, endpoint validation, API error classification and TikTok Shop product reads. Existing adapter/worker contracts remain compatible.
- Root commit `15d56d2` adds the approved MCP operational boundary in imported Adport: fail-closed endpoint registry, server-side credential indirection, explicit read tool allowlist, account scope filtering, deterministic daily-row mapping and tenant/role/origin checks.
- Fixture verification: root `npm.cmd test` passed 34/34; root Chromium/vertical suite passed. Commerce lifecycle tests use deterministic local SDK transports only; MCP tests use local HTTP/InMemory fixtures only. No live credentials or provider writes were used.
- QA verified two-runtime fixture startup, health, wrong-bearer/wrong-tenant and action denial paths. Authenticated direct-read action remains blocked because disposable infrastructure has no legitimate token issuance/export path; no JWT was forged. Cloud production build remains environmentally unstable at Windows Next static generation exit `3221226505` after compile/typecheck.

## 2026-12-06 Connection Center health bridge

- Root `apps/web/server.py` now exposes a server-to-server read-only `/reporting/connections` contract using the existing bearer token and mapped tenant scope. The payload contains sanitized stable connection IDs, provider status, expiry/revocation, scopes, assets and sync health; credentials and `auth_ref` are never returned.
- Imported Adport Connection Center now aggregates multiple Commerce connections/assets per provider and renders accurate provenance states. KiotViet fixture assets have guarded server-side actions for discovery, Test Connection, products, orders, invoice lookup and admin disconnect; missing direct-read credentials or unsupported states show explicit unavailable messaging rather than fake actions.
- Verification: root Python syntax, Node 30/30, disposable browser/vertical suite, Cloud focused tests 39/39, Cloud typecheck and production build passed. Wrong bearer and cross-tenant bridge requests return 403.
- This remains local/fixture verification. Live provider authorization, direct live reads, synchronization reconciliation and owner UAT remain open; release remains NO-GO.

- Root `apps/web/server.py` now exposes a server-to-server read-only `/reporting/connections` contract using the existing bearer token and mapped tenant scope. The payload contains sanitized provider status, expiry/revocation, scopes, assets and sync health; credentials and `auth_ref` are never returned.
- Imported Adport Connection Center now consumes the bridge server-side and renders accurate Commerce states: `Configuration required`, `Active Â· Provider fixture`, `Active Â· Verified live`, `Expired`, `Revoked` and `Sync error`. No unsupported mutation button was added.
- Verification: root Python syntax, Node 22/22, disposable browser/vertical suite, Cloud bridge tests 19/19, Cloud typecheck and production build passed. Wrong bearer and cross-tenant bridge requests return 403.
- This remains local/fixture verification. Live provider authorization, direct live reads, synchronization reconciliation and owner UAT remain open; release remains NO-GO.

## 2026-12-06 KiotViet read lifecycle parity

- Root commit `4883b48` extends the existing KiotViet adapter and direct-read boundary with tenant-scoped readiness, pending/expired/revoked states, bounded branch discovery, branch selection, Test Connection, bounded product reads, single-invoice lookup and revoke enforcement.
- Single-invoice reads reject cross-branch invoices; product inventory is filtered to the authorized branch. SDK authentication failures map to permission (`42501`) and throttling maps to `rate_limit` without exposing provider response bodies.
- Verification: `npm.cmd test` passed 20/20; `python -u -B scripts/local_dashboard.py --test` passed disposable CSV, six-provider fixture jobs, attribution, eight dashboard screens, direct reads, pending activation, tenant/role denial and disconnect checks.
- This is fixture-backed local verification only. Live KiotViet retailer credentials, approved branch authorization, vault enrollment, live reads and live synchronization remain blocked externally; release remains NO-GO.

Last updated 2026-12-07, V4.1 live TikTok Official MCP auto-sync (`f038569`). [Task board](TASKS.md) Â· [Session log](SESSION_LOG.md)

| Area | State |
|---|---|
| Workspace | Local `main` at `f038569` (monorepo with integrated `apps/adport` + root MarCom Data Engine; 3 protected untracked files preserved). |
| Database | Nine Supabase migrations. Scoped provider assets, local activation/revoke, atomic writer, attribution events/results, provenance-aware reports, worker fences and disposable `pg_dump`/`pg_restore` rehearsal tested on Postgres 17.12. |
| CSV fallback | HTTP preview/commit/replay through PostgREST. Original CSV fixture still reconciles 100m spend, 470m net revenue, 4.70Ă— MER and 80m contribution. |
| Ads | **TikTok Ads (Official MCP)** is `LIVE_READ_VERIFIED` across 7 enabled / 5 active accounts (30d live spend `185,465,746 VND`, 100 campaign rows, auto-sync enabled). Meta Ads and Google Ads are `FIXTURE_VERIFIED` (Meta Official MCP 3 auth profiles + Direct Token ready; awaiting Owner token/App ID). |
| Social / Organic | **TikTok Social (Official MCP)** is `LIVE_READ_VERIFIED` (profile + 3 organic posts synced on Connection Hub). Facebook Pages & Instagram Business have UI/contract readiness (`Fixture preview`) pending live Page/IG tokens. |
| Sales | Shopee (including HMAC webhook), TikTok Shop and KiotViet complete disposable fixture reads and durable order/return evidence. Settled provider revenue remains `Unknown`. Live credentials pending. |
| Scheduler / Sync | Live MCP uses on-connect auto-sync + single-flight stale-while-revalidate (`15m/60m/6h/manual`). Data Engine scoped Node worker exercises claim, idempotent writes and checkpoint; inactive n8n export prepared awaiting internal deployment approval. |
| Product dashboard | Single-user Adport Cloud portal (`http://localhost:3110`) with Google Inter typography, real brand SVG logos, SaaS Connection Hub, Campaign Explorer (live MCP + fixture comparison), Social Analytics, Overview, Commerce, Attribution, and Marketing Audit. |
| Bridge | Server-side Bearer reporting/action bridges (`/reporting/summary`, `/reporting/advertising`, `/reporting/commerce`, `/reporting/attribution`, `/reporting/connections`, `/reporting/audit`, `/reporting/provider-action`) keep auth boundaries and credentials isolated server-side. |
| Marketing audit | Native `/dashboard/marcom` executes read-only Claude Ads diagnostics on mapped snapshots and keeps insufficient-data states explicit. |
| Release | **NO-GO.** TikTok Ads/Social Official MCP read-only live sync is verified locally; Meta Ads live read, durable Postgres live daily ingestion, Commerce live reads, security audit, and Owner UAT remain open. |

## Next actions

1. **Meta Ads Live Connection (`AUTH-01B` / `ADS-01B`):** Connect Owner's Meta Ads System User Token / User Access Token (or Meta App ID + Secret) via Connections Hub `+ Connect platform â†’ Meta Ads` to run bounded live reads alongside TikTok Ads.
2. **Durable Live Sync to Postgres (`V41-04`):** Persist live Official MCP daily/campaign metrics into MarCom Data Engine `ad_metrics_daily` / `campaigns` with `source_type = 'verified_live'` to unlock daily trend charts, cross-platform Meta vs TikTok comparison, and Attribution linking.
3. **Social Analytics Live Surface (`V41-05`):** Render live TikTok Social Official MCP profile & organic post metrics directly on `/dashboard/marcom/social` (separate from fixture preview).
4. **Commerce Live & Settlement Policy (`SALES-01B` / `G11`):** Provision authorized Shopee / TikTok Shop / KiotViet credentials and confirm canonical settlement/source-of-truth rules.
5. **Security & Owner UAT (`SEC-01` / `QA-02` / `G16`):** Complete full security check, reconciliation UAT, and private deployment sign-off before any release promotion.

VND and Asia/Ho_Chi_Minh remain provisional defaults. [Decision](../adr/0006-provider-evidence-and-optional-bi.md) Â· [Evidence](../evidence/P0-003.md)

## 2026-12-04 P0-007 checkpoint

- Commerce fixture workflow is browser-verified for provider orders, line-item evidence, returns/refunds, product activity, source provenance and unknown settled values. The new migration only adds `items` to the existing RLS-protected detail view.
- `docs/OWNER_ACTIONS.md` consolidates owner configuration and bounded live-read actions for all six core providers without secrets.
- Tests passed: `npm.cmd test` (14, including attribution contracts), n8n contract tests (3), and `python -u -B scripts/local_dashboard.py --test --browser` including PostgREST, worker, Chromium, role and tenant isolation.
- G09 and live portions of G04 remain blocked or partial because no authorized provider assets, scopes or vault references are available. Release remains NO-GO.

Adport fork `3c5bcbba` now includes the native Commerce route and sidebar link. Root fixture/reporting verification passed after Docker recovery. Keep FORK-04 REVIEW until authenticated cross-application Adport UAT is rerun.

Attribution runtime persistence is implemented in migration `20261205000100_attribution_events.sql` with scoped ingestion and summary reporting. `scripts/test-db.ps1` passed the new insert/replay/conflict assertions and all existing SQL/worker regressions. Live CRM/n8n matching and browser UAT remain open.

Next executable action: connect the validated attribution contract to an approved CRM/n8n event source when owner authorization is available, or run the bounded Meta and Shopee live-read workflow from `docs/OWNER_ACTIONS.md` immediately when provider credentials arrive.

Attribution contract slice completed in P0-008. Event validation, replay deduplication, exact source-order matching and unattributed revenue are covered by 14 passing Node tests. The contract is not an active CRM/n8n ingestion route and does not satisfy the live G13 gate.

Adport fork `69c7b74e` now includes a native Attribution dashboard that consumes the server-side summary contract. Focused bridge tests, typecheck, production build and root SQL/fixture verification pass. Authenticated Adport UAT remains open.

Attribution execution is now fixture-verified in P0-012. The existing worker ledger claims an attribution partition, runs exact-reference matching and persists balanced results atomically. Next attribution gate is live CRM/n8n evidence and owner policy.

Adport fork reproducibility is documented in `docs/integrations/ADPORT_FORK_MANIFEST.md` with upstream pin `be2b4d0e37a...`, fork commit `69c7b74e` and eight applyable patches. No dedicated remote was created because owner authorization is still required.

Clean reconstruction P0-013 passed. The patched upstream checkout matched the fork tracked tree, dependency builds and typecheck passed, production routes were generated and the app returned HTTP 200 on port 3110. Root fixture Chromium passes. The combined explicit-mapping run currently loses its disposable PostgREST container before readiness, so authenticated Adport UAT remains open with a concrete orchestration defect.

Direct provider reads and historical sync use separate entry points. Provider order value, payment timestamp, net sales and settled revenue are presented separately. [Decision](../adr/0007-direct-provider-operations.md) Â· [Evidence](../evidence/P0-004.md)

## Remote staging checkpoint â€” 2026-12-12
- VPS `project02` is operational for development at `/srv/marcom-os`; Cloud is loopback-only on `127.0.0.1:3301` with `/login` 200 and protected MarCom routes returning auth redirects.
- Supabase staging pooler is reachable over verified TLS. Fourteen MarCom migrations are applied to the previously empty database; 31 tables, 31 RLS-enabled tables and 31 policies verified. No product data has been imported.
- Local/remote focused tests and build are green; authenticated browser UAT, authorized source reconciliation and Owner approval remain required before closing V81-01 or declaring production readiness.

## Product staging configured â€” 2026-12-12
- Cloud runtime on project02 now uses the verified Supabase Session Pooler DB endpoint with TLS, server-only secret handling and `127.0.0.1:3301` loopback binding. `/login` is 200 and protected MarCom routes redirect to auth; runtime secret scan passed.
- Product staging is configured and runnable. Keep production release NO-GO until authenticated browser UAT and Owner approval are recorded.

## Public staging endpoint â€” 2026-12-12
- `https://marcom.os.losa247.vn` is live through Nginx + Letâ€™s Encrypt and proxies to Cloud loopback `127.0.0.1:3301`. HTTP-to-HTTPS redirect, login 200, protected-route auth redirect and certificate renewal dry-run passed.
- Treat this as public staging/development only. Production release remains gated on authenticated UAT, source reconciliation and Owner approval.

## 2026-12-14 Â· V81-01 Â· live QA follow-up

- Force scheduler verification completed on the running persistent product. TikTok Business, TikTok Social and both EDURA Sheets sources synced successfully. Meta MCP still returns `Error POSTing to endpoint: Internal Server Error` before ingest and remains the only stale live source, with the existing 15-minute backoff. No provider write or source-sheet mutation occurred.
- Authenticated V8.1 browser QA completed with `GOOD=9`, `BAD=5`, `UNAVAILABLE=4`, `INSUFFICIENT_DATA=12`, 17 selectable group rows, embedded Ads detail after selection, BI summary, and zero console/page/5xx errors. Focused Python suites passed 44 tests, focused Cloud Vitest passed 28 tests, and TypeScript passed.
- Evidence: [V8.1 live QA](../evidence/V8-1-live-qa-20261214.md) and screenshots in `../evidence/V8-1/`. Gate remains REVIEW pending Meta freshness, Owner definitions for ARPU/C2/Page, and Owner UAT.


## Latest commit and handoff

- `eecf348` (`docs(v8.1): record live QA commit`) is pushed to `origin/main`; feature commit is `03a0f9c` (`feat(v8.1): business reporting workspace and live QA evidence`).
- Protected local artifacts remain untracked by design: `.turbo/`, the two Owner XLSX workbooks, `docs/HANDOFF_Marketing_Sale.md`, the P0-006 screenshots ZIP and the MCP fixture patch.

- Scheduler timeout hardening is committed in `ea76841`. The fresh runtime cycle completed within the 180s launcher wait. TikTok/Social and Sheets synced, while Meta still returned one upstream failure.
