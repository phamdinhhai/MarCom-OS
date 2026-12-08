# MASTER INSTRUCTION V6.0

# MARCOM OS — MARKETING PERFORMANCE & ADS OPTIMIZATION

## MASTER PRODUCT DIRECTIVE V6.0

### TWO AD PLATFORMS + GOOGLE SHEETS BUSINESS DATA · FULL FUNNEL INTELLIGENCE (SPEND → C3 → L1–L8 → TUITION) · GUARDRAILED CLOSED-LOOP ADS OPTIMIZATION · INTERNAL SINGLE-USER

---

## 1. STRATEGIC EVOLUTION (INHERITING V5.0 `6e0025e`)

MarCom OS V5.0 (`MARCOM ADS INTELLIGENCE V1`, commit `6e0025e`) delivered a working single-user Meta Ads & TikTok Ads Intelligence product with live Official MCP sync across all 5 entity levels (`Account → Campaign → Ad Set/Ad Group → Ad → Creative`), 4-level daily PostgreSQL facts (`ad_fact_daily`), unified query & CSV/XLSX export engine (`apps/web/v5_reporting.py`), and a custom 7-page frontend.

**V6.0 elevates MarCom OS from an Ads Reporting product into a Closed-Loop Marketing Performance & Ads Optimization System** connecting:

```text
Meta Ads + TikTok Ads (Spend, Reach/C1, Click/C2, Impressions, Video/Creative)
        +
Google Sheets — MKT (C2B, C3, Tracking, Historical Cost Reconciliation, Tuition MKT)
        +
Google Sheets — SALE (L1–L8, Test Schedule/Completion, Tuition Payments, Sale Assignment)
        ↓
MarCom Data Engine (PostgreSQL · Incremental Sync · Deduplication · 7-Tier Ad Attribution)
        ↓
Business Intelligence Layer (Executive · Marketing · Ads Tracking · Sale · Contact Quality · Cohort · 3-View Revenue · KPI)
        ↓
Optimization & Action Center (Monitor → Alerts → Deterministic Rules + Backtesting → AI Recommendations & Agent → Guardrailed Semi-Auto / Auto Execution)
```

### Unchanged Hard Guardrails
1. **Strict Advertising Platform Scope:** ONLY **Meta Ads** and **TikTok Ads**. Google Sheets is an internal **Business Data Source**, NOT an expansion to Google Ads. Frozen V4 platforms remain inactive in UX and preserved intact in backend code.
2. **Single-User Internal Product:** No SaaS multi-tenant billing, team workflows, enterprise approval hierarchies, or standalone CRM/POS rebuild.
3. **Reuse First:** Preserve all existing live encrypted Meta/TikTok MCP connections (`.marcom-vault/mcp-connections.enc.json`), persistent PostgreSQL volume (`marcom-engine-pgdata`), `apps/web/v5_reporting.py`, `packages/attribution`, `scripts/marketing_audit.py` (Claude Ads), and headless scheduler (`scripts/start_product.py`).
4. **Data Truthfulness & PII Minimization:**
   - Never fabricate historical L2–L8 event timestamps from snapshot levels.
   - Never coerce `null` / missing / unmatured cohort cells into `0`.
   - Never mix platform-reported conversion values with actual collected tuition payments.
   - Never double-count Ad Spend from `Chi phí K` on top of Meta/TikTok Spend, and never duplicate Ad Spend across multiple Sales when filtering by Sale.
   - **PII Minimization:** Source sheets (`C3 K`, `Data dưới 3 tháng`, Sale sheets) contain customer names, emails, phone numbers, Zalo/Line, and Facebook profile links. On ingestion, **strip or SHA-256 hash direct PII** using a server-side pepper; NEVER expose raw customer phone/email/name/notes in dashboards, API responses, logs, exports, or LLM prompts.
5. **Default Read-Only; Verified Guardrailed Writes Only:** Live ad mutations (`Pause`, `Resume`, `Budget Change`) remain **DISABLED** until Phase 6 verifies actual provider write tool catalogs/scopes AND enforces explicit owner confirmation, limits, freshness checks, idempotency, verification, and a global `Disable All Automation` kill switch.

---

## 2. AUTHORITATIVE SOURCE-OF-TRUTH MATRIX

Every KPI has ONE authoritative primary source to eliminate multi-source conflicts:

| Metric / Dimension | Authoritative Source | Rules & Notes |
|---|---|---|
| `Spend` | **Meta Ads / TikTok Ads** | Primary ad spend in account currency. `Chi phí K` is ingested ONLY as `historical_reconciliation_cost` (with optional `x=108%`, `y=105%` surcharge flag marked **provisional**) and NEVER added onto Meta/TikTok Spend. |
| `C1` (Reach) | **Meta Ads / TikTok Ads** | **Reach** (NOT Impressions). `Spend/C1 × 1000` is Cost per 1,000 Reach; non-additive across multi-day/entity rollups unless provider returns exact unique window reach. |
| `C2` (Click) | **Meta Ads / TikTok Ads** | Configured click metric (`clicks` or `link_clicks`). Keep standard Impression-based `CPM` and `CTR` clearly separated from `C2/C1`. |
| `Impressions`, Video/Creative | **Meta Ads / TikTok Ads** | Standard `CPM`, `CTR`, 2s/3s/6s views, ThruPlay, quartiles, engagement. |
| `C2B` (Messages) | **Google Sheets MKT** (`C2B`) | Internal messaging volume per workflow definition. |
| `C3` (Marketing Contact) | **Google Sheets MKT** (`C3 K` + verified JLPT source) | Deduplicated Marketing contacts (`COUNT DISTINCT contact_key`). Must flag whether JLPT C3 coverage is verified or partial. |
| `L1` (Sale Intake) | **Google Sheets SALE** (`Total` + verified Sale sheets) | Deduplicated contacts accepted by Sale across ALL sources (`MKT + Hotline + Network + Referral`). `L1 >= C3` is normal. |
| `L2`–`L6` | **Google Sheets SALE** (`Total`, `L4`, Sale sheets) | `L2` = Qualified/Right target (separate from unreachable/unverified), `L3` = Interested, `L4` = Test scheduled, `L5` = Test completed, `L6` = Roadmap consulted. |
| `L7` (Partial Payment) | **Google Sheets SALE** + **Payments** | Paid partial tuition, not yet paid in full. |
| `L8` (Full Payment) | **Google Sheets SALE** + **Payments** (`L8new`, `L8_JLPT`) | Paid full tuition per confirmed tuition rule. Positive payment (`amount > 0`) alone is `paid_any`, NOT `L8`. |
| `Collected Revenue` (`Thực thu`) | **Business Payments** (`L8new` / `L8` / `L8_JLPT` deduplicated by transaction key) | Summed strictly by `paid_at` for Payment-Date Revenue, or joined by `contact_key` within explicit observation window for Cohort Revenue. Never sum both MKT `L8` and SALE `L8new` together. |
| `Marketer`, `Sale`, `Product`, `Market` | **Google Sheets** + **Master Mapping** | `Product` (`Kaiwa`, `JLPT`), `Market` (`JP`, `VN`, `Unknown`), personnel codes normalized via master aliases. |
| `KPI Targets` | **MarCom KPI Management** (or restored KPI sheet) | Versioned by scope (`product`, `platform`, `market`, `marketer`, `sale`, `campaign`) and `effective_from..effective_to`. Never hardcode `90,000 VND`. |

### Parallel Metric Systems (Never Conflated)
- **Platform Metrics:** `Platform Conversions`, `Platform CPA`, `Platform Conversion Value`, `Platform ROAS`, `Platform Leads`
- **Business Metrics:** `C3`, `Cost per C3`, `L2/C3`, `L4`, `Cost per L4`, `L5`, `L8`, `Cost per L8`, `Collected Tuition Revenue`, `Business ROAS`, `PL (Spend / Revenue)`

---

## 3. MODULE 1 — GOOGLE SHEETS URL CONNECTOR & NEAR-REALTIME SYNC (P0)

### 3.1. Connection UX & Authentication
- Owner configures Google credentials **once** server-side (stored encrypted in `.marcom-vault/`):
  1. **Service Account (Recommended for automated background sync):** Display the Service Account email; Owner shares both private spreadsheets as **Viewer (Read-only)** without making files public.
  2. **Google OAuth 2.0 (Alternative):** Single owner sign-in with `https://www.googleapis.com/auth/spreadsheets.readonly` + `drive.metadata.readonly`.
  3. **Local XLSX Upload / Fixture Import (Offline Dev & Verification Fallback):** Parses the exact workbook structure (`Copy of 1. BC MKT TT.xlsx`, `Copy of BÁO CÁO SALE - MKT.xlsx`) through the identical normalization pipeline for zero-credential local testing and reconciliation before live URL connection.
- After one-time auth, adding/updating a Business Data Source requires ONLY pasting the Google Sheets URL, picking a template (`EDURA_MARKETING_V1` or `EDURA_SALE_V1`), previewing detected sheets/headers/row counts, and clicking **Verify & Connect**.

### 3.2. Verified Source Templates (Grounded in Actual Workbook Audit)
Do **NOT** sync all 55 sheets or derived formula dashboards (`BC tổng (Kaiwa)`, `Link tracking`, `Copy of Link tracking`, `Báo cáo MKT new/cũ/new 2`, `Dưới3thang`, hidden `#REF!` sheets). Recompute all reports from raw source sheets to eliminate the 35,674+ spreadsheet formula errors documented in [HANDOFF_Marketing_Sale.md](../HANDOFF_Marketing_Sale.md).

**Template `EDURA_MARKETING_V1` (from `Copy of 1. BC MKT TT.xlsx`):**
- `C3 K` *(Row-1 headers: `A:ID, B:Marketer, C:Ngày, D:Kênh, E:Nguồn, F:Tên Ads, G:Khóa, K:Địa chỉ, M:L4, N:Ngày lên L4, R:Level sale, U/V:Tên sale, W:Level`; strip `H:Tên` PII)* → Marketing Contacts (Kaiwa).
- `C2B` *(Detect first non-empty header/data row; `E:marketer, F:date, G:channel, I:tracking, N:market`)* → Messaging events.
- `L8` *(Headerless Row 1 = data: `A:ID, B:amount, C:paid_date, D:marketer, E:market, H:tracking, J:sale, L:channel`)* → Kaiwa payments (reconciliation cross-check against `L8new`).
- `L8_JLPT` *(Row 1 = numeric column indices `1..28`, actual headers on Row 2+; `A:ID, C:sale, E:paid_date, K:tuition_due, L:paid_amount, M:payment_status, Q/U:marketer, X:tracking, Y:channel, AB:contact_date`)* → JLPT payments & full-payment status.
- `Tên ads` *(Row 1 `B:Tên ads`, `A:date`)* → Tracking name master catalog.
- `Chi phí K` *(`B:date, C:ad_name, E:spend, F:reach, G:clicks, H:surcharge_flag, P:channel`)* → Historical cost reconciliation ONLY (isolated from Meta/TikTok live Spend).
- `Data dưới 3 tháng` *(Row-1 headers; extract `C:ID, H:Link Checking, X:Thời gian Qua`; strip `J:TÊN, K:Email, L/N:SĐT, O:ZALO/LINE, P:LINK FB` PII)* → Customer time-in-Japan enrichment.

**Template `EDURA_SALE_V1` (from `Copy of BÁO CÁO SALE - MKT.xlsx`):**
- `Total` *(Row 1 = numeric column indices `1..34`, headers below; extract `B:intake_date, C:ID, D:marketer, E:contact_date, F:channel, G:source, H:Link Checking, I:course, M:address, R:level, S:contact_status, U:appointment_date, V:reject_reason, W:occupation, X:time_in_japan, Y:sale, Z:level_short, AA:test_status, AB:test_date`; ignore buggy derived `AC/AD/AE/AF`; strip PII columns `J–P`)* → Consolidated Sale Contacts.
- `C3` *(Headerless Row 1: `A:ID, B:sale`; deduplicate overlapping block row `10044`)* → Contact-to-Sale assignment lookup.
- `Tên sale` *(Row 1 `A:ID`, `B:sale`)* → Assignment reconciliation.
- `L4` *(Headerless Row 1: `A:ID, B:test_status, C:test_date`)* → Test scheduling & completion records.
- `L8new` *(Row 1 headers: `A:ID, B:Số tiền đóng, C:ngày đóng, D:tên mkter, E:Địa chỉ`)* → Primary Kaiwa payment transactions (NEVER deduplicate payments solely by `contact_id`—preserve multiple installments!).
- Active Individual Sale Sheets (`Phuongnt`, `tamttt`, `thompt`, `quannv`, `anhnm`, `Duyenlt`, `Trangnl`, `trinhnh`, `Lienqtm`, `Hoavd`) → **Header-driven mapping** (NOT positional, since `V/W/X` meanings differ per Sale!) used to backfill missing fields and capture `Lienqtm` (missing from `Total` formula) and `thompt` (missing from `SUM(B:H)`).

### 3.3. Near-Realtime Sync Strategy & Rate-Limit Safety
- Use `spreadsheets.values.batchGet` (Google Sheets API v4) with explicit bounded ranges and payload sizing (`<= 2 MB` per batch), exponential backoff on HTTP `429`/`503` respecting Google's `300 req/min/project` and `60 req/min/user` quotas.
- Combine:
  1. **Initial Sync** (full batched load + row SHA-256 hash)
  2. **Incremental Polling** (`1–3 min` for C2B/C3, `1–5 min` for Sale/L4/Payments, `15–30 min` for Meta/TikTok Ads, `30–60 min` for Master Tracking)
  3. **Row-Hash Change Detection** (detects changes produced by `IMPORTRANGE`/`QUERY`/`ARRAYFORMULA` even when no user edited the cell directly; records observed level-change events with `observed_at` strictly distinct from `achieved_at`!)
  4. **Optional Google Drive Watch** (webhook trigger that marks source dirty for immediate batch re-read)
  5. **Daily Reconciliation** + **Manual Sync Now**
  6. **Freshness Tracking** (`last_synced_at`, `source_max_date`, `stale_after_minutes`, `error_count`) surfaced across all dashboards and enforced as a hard precondition in the Rule Engine.

---

## 4. MODULE 2 — BUSINESS DATA ENGINE, 7-TIER ATTRIBUTION & SCHEMA (P0)

### 4.1. Additive PostgreSQL Migration (`supabase/migrations/20261209000100_v6_business_intelligence.sql`)
Reuse existing `public.ad_entities`, `public.ad_fact_daily`, `public.ad_breakdown_daily`, `public.saved_reports`, `public.sync_jobs`, `public.sync_checkpoints`. Add canonical V6 tables (all tenant-scoped, RLS-enforced, security-invoker views):

| Table | Grain | Purpose |
|---|---|---|
| `public.business_data_sources` | 1 per connected Sheet/XLSX source | URL/spreadsheet ID, template (`EDURA_MARKETING_V1`/`EDURA_SALE_V1`), auth ref, sync cadence, freshness/cutoff metadata |
| `public.sheet_row_hashes` | 1 per `(source_id, sheet_name, row_key)` | Deterministic row-hash state for incremental diffing & change detection |
| `public.business_contacts` | 1 per deduplicated `contact_key` | Normalized contact (no raw PII), `source_group` (`mkt`, `hotline`, `network`, `referral`, `unknown`), `mkt_created_at`, `sale_intake_at`, `marketer_code`, `current_sale_code`, `product_code`, `market_code`, `channel`, `tracking_raw`, `current_level`, `time_in_japan`, `occupation`, `reject_reason`, `provisional_flags jsonb` |
| `public.contact_assignments` | 1 per Sale assignment/handoff | `contact_key`, `sale_code`, `assignment_type` (`initial`, `current`, `closer`), `assigned_at`, `observed_at` |
| `public.contact_level_events` | 1 per verified or observed level milestone | `contact_key`, `level_code` (`C3`, `L1`–`L8`), `event_kind` (`verified_source_date` vs `observed_snapshot_change`), `occurred_at`, `observed_at`, `evidence` |
| `public.test_records` | 1 per test schedule/attempt | `contact_key`, `raw_test_status` (`T2.1`, `T2.2`, `T2.3`, `T3`, etc.), `mapped_stage` (`scheduled`/`completed`/`unknown`, provisional until confirmed), `scheduled_at`, `tested_at` |
| `public.enrollments` | 1 per course enrollment | `contact_key`, `product_code`, `tuition_due`, `discount`, `payment_status` (`partial`/`full`/`unknown`) |
| `public.business_payments` | 1 per payment transaction | `tx_key`, `contact_key`, `product_code`, `paid_at`, `amount`, `currency`, `source_sheet`, `is_authoritative`, `payment_type` (`deposit`/`installment`/`full`/`refund`) |
| `public.message_events` | 1 per C2B row | `event_date`, `marketer_code`, `channel`, `tracking_raw`, `market_code`, `message_count` |
| `public.ad_tracking_map` | 1 per tracking/ad mapping | `provider`, `account_id`, `campaign_id`, `adset_id`, `ad_id`, `tracking_key`, `match_tier` (`1`–`7`), `confidence`, `status` (`verified`/`suggested`/`rejected`), `product_code`, `market_code`, `marketer_code`, `creative_concept`, `audience_segment`, `funnel_stage`, `custom_tags jsonb` |
| `public.kpi_targets` | 1 per KPI scope & window | `kpi_code`, `target_value`, `comparison_op`, `product_code`, `platform`, `market_code`, `marketer_code`, `sale_code`, `effective_from`, `effective_to` |
| `public.data_quality_checks` | 1 per detected anomaly | `source_id`, `category` (`duplicate_id`, `missing_id`, `formula_error`, `unmapped_tracking`, `stale_source`, `reconciliation_diff`), `severity`, `affected_count`, `sample_keys jsonb`, `status` |
| `public.optimization_rules` | 1 per alert/automation rule | `name`, `scope jsonb`, `entity_level`, `conditions jsonb`, `observation_days`, `min_evidence jsonb`, `action_type`, `execution_mode` (`monitor`/`recommend`/`semi_auto`/`auto`), `cooldown_minutes`, `limits jsonb`, `enabled` |
| `public.optimization_recommendations` | 1 per rule/AI recommendation | `source` (`rule`/`ai`), `severity`, `entity_ref jsonb`, `title`, `evidence jsonb`, `proposed_action jsonb`, `preconditions jsonb`, `status` (`open`/`confirmed`/`dismissed`/`executed`) |
| `public.optimization_actions` | 1 per executed/previewed action | `recommendation_id`, `rule_id`, `provider`, `entity_id`, `action_type`, `idempotency_key`, `before_state jsonb`, `after_state jsonb`, `status`, `verified_at`, `post_eval jsonb` |

### 4.2. 7-Tier Ad → Contact → Payment Matching Engine
1. **Tier 1:** Exact `ad_id` (matching platform + account) → Auto-verified
2. **Tier 2:** Exact verified `tracking_key` in `ad_tracking_map` → Auto-verified
3. **Tier 3:** Exact `ad_name` + platform + account + overlapping active date window → Auto-verified
4. **Tier 4:** Historical Ad Name Mapping (handles renamed ads) → Verified
5. **Tier 5:** Rule-based Tracking Name Parser (`TIKTOK_mess_xuandt_P130_LPN_...` → extracts `channel`, `purpose`, `marketer`, `product`, `market`) → Populates Ad Classification dimensions, never guesses revenue attribution without Ad link
6. **Tier 6:** AI-assisted Candidate Suggestions → Strictly saved as `status = 'suggested'` (NEVER auto-allocates revenue!)
7. **Tier 7:** Manual Owner Confirmation UI (`Data Mapping` screen) → Promotes suggestion to `verified`

---

## 5. MODULE 3 — MARKETING–SALE BI REPORTS & GLOBAL FILTER ENGINE (P0)

### 5.1. Global Filter Engine & Anti-Duplication Semantics
Unified query contract (`POST /reporting/v6/query`) shared across all BI & Ads views:
- **Filter groups:** Advertising (`platform`, `account`, `campaign`, `adset`, `ad`, `creative`, `classification tags`), Personnel (`marketer`, `sale`), Business (`product`, `market`, `channel`, `source_group`), Customer (`time_in_japan`, `occupation`, `reject_reason`), Funnel (`current_level`, `achieved_milestone`, `test_status`), Payment (`partial`, `full`, `paid_any`, `amount_range`), Time Axis (`marketing_cohort`, `sale_cohort`, `milestone_event`, `payment_date`, `snapshot`), Performance thresholds, Data Quality (`unmapped`, `duplicate`, `unknown`, `stale`).
- **Anti-Spend-Duplication Rule:** When filtering or grouping by `Sale`, **NEVER multiply or split Ad Spend across Sales** unless an approved cost-allocation policy is enabled; render Sale funnel & payment outcomes cleanly alongside an explicit `"Spend shown at Ad/Marketing grain"` indicator.

### 5.2. Target Navigation & Core Views (Consolidated Cleanly — Reuse Tabs/Views to Avoid Page Bloat)
1. **Executive Overview** (`/dashboard/marcom`): Spend, C3, Cost/C3, L4, Collected Revenue, PL, Business ROAS, Daily Spend vs Collected Revenue chart, Funnel Cohort bar, Product/Market/Platform/Marketer breakdowns, Active Critical Alerts, Data Freshness bar.
2. **Ads Explorer & Ad Tracking** (`/dashboard/marcom/explorer`): Extends V5.0 Ads Explorer with business columns (`C2B`, `C3`, `Cost/C3`, `L2/C3`, `L4`, `Cost/L4`, `L5`, `L8`, `Cost/L8`, `Collected Revenue`, `Business ROAS`, `PL`, `Mapping Coverage %`) and drill-down `Platform → Account → Campaign → Ad Set → Ad → Contact Cohort → Sale Outcome → Payment`.
3. **Creatives** (`/dashboard/marcom/creatives`): Extends V5.0 Creative Analytics with Creative Concept tags, `L2/C3`, `L4/C3`, `L8`, and `Business ROAS` per creative.
4. **Marketing & Sale BI** (`/dashboard/marcom/bi` with tabs: `Marketing Performance` | `Sale Performance` | `Contact Quality` | `Cohort Matrix (D1/D7/D14/D30)` | `Revenue & ROAS (3 Views)`):
   - Separates **Revenue by Payment Date**, **Revenue by Contact Cohort**, and **Revenue by Mapped Ads**.
   - Unmatured cohort cells (`today - cohort_date < D`) render `—` (never `0%`).
   - Reconciles all `HANDOFF_Marketing_Sale.md` discrepancies (e.g., `thompt` missing from `B:H`, `L8` double-count, `L8/L4` wrong denominator, `Dưới3thang` broken filter).
5. **Custom Reports & KPI Management** (`/dashboard/marcom/reports` with `Report Builder` | `KPI Targets` tabs): Manage scoped KPI targets (effective dates, product/platform/market/personnel) + full CSV/XLSX export.
6. **Optimization Center** (`/dashboard/marcom/optimization` with `Alert Center` | `Automation Rules & Backtesting` | `AI Recommendations` | `AI Marketing Agent` | `Action History` tabs).
7. **Data & Settings** (`/dashboard/connections`, `/dashboard/marcom/sources` for Google Sheets URLs + Data Mapping + Sync/Data Quality, `/dashboard/marcom/settings`).

---

## 6. MODULE 4 — MONITORING, RULE ENGINE, AI AGENT & GUARDRAILED OPTIMIZATION (P1–P2)

### 6.1. Alert Center (6 Categories) & Deterministic Rule Engine + Backtesting (P1)
- 6 alert categories: `Budget Monitoring`, `Ads Performance`, `Contact Quality`, `Conversion`, `Revenue`, `Data Quality`. Every alert deep-links directly into pre-filtered Ads Explorer or BI view.
- **Deterministic Rule Engine** (pure SQL/Python logic — NO LLM cost per evaluation tick):
  - Built-in rule library: `No Contact`, `High Cost C3`, `Low Quality (L2/C3)`, `Low Test Rate`, `High Cost L8`, `Strong Performer (Scale Candidate)`, `Creative Fatigue`, `Overspending`, `Tracking Error`, `Stale Data`.
  - **Hard Safety Preconditions:** Rules NEVER fire if Ads or Sheets data is stale beyond threshold, below minimum spend/contact evidence, below cohort maturity window (for L4/L8/ROAS rules), or missing verified mapping.
- **Point-in-Time Rule Backtesting:** Evaluates a rule across the last 30–90 historical days using **strictly information known as-of each evaluation timestamp** (zero future leakage!), reporting triggered ads, false positives from delayed conversions, and subsequent L8 outcomes.

### 6.2. AI Recommendations & Interactive AI Marketing Agent (P1)
- Structured Recommendations (Root cause, Evidence metrics, Cohort maturity check, Proposed action, Preconditions — never vague prose).
- Interactive Agent backed ONLY by typed read-only business tools (`query_ads_performance`, `query_marketing_funnel`, `query_sale_funnel`, `query_cohort_performance`, `query_revenue`, `compare_entities`, `check_data_quality`, `evaluate_rule`, `create_recommendation`) + existing Claude Ads snapshot diagnostics (`scripts/marketing_audit.py`).
- **Security & Prompt-Injection Defense:** No arbitrary SQL generation by LLM; no raw PII passed to LLM; ad names, sheet notes, and customer fields are explicitly sandboxed as untrusted data, never executable instructions.

### 6.3. 4-Level Automation & Execution Guardrails (P2 — Strictly Gated)
- `Level 1 Monitor` → `Level 2 AI Recommend` → `Level 3 Semi-Auto (1-Click Owner Confirmation)` → `Level 4 Auto (Pre-Authorized Scope & Limits)`.
- **Before enabling ANY Level 3/4 write action:**
  1. Audit live Meta Official MCP (116 tools) and TikTok Official MCP (31 tools) + Native API/SDK write capabilities & permissions; document exact write capability status in `CAPABILITY_MATRIX.md`.
  2. Enforce pre-execution live state/budget fetch, max budget delta cap, max daily edits cap, conflict lock across rules, idempotency key, `before_state`/`after_state` audit log, live post-execution verification, 3/7-day outcome evaluation, and global **`Disable All Automation`** kill switch.

---

## 7. PROVISIONAL BUSINESS RULES (TRACKED EXPLICITLY)

Until Owner explicitly confirms each item from `HANDOFF_Marketing_Sale.md` Section 11, dependent KPIs carry a visible **`Provisional`** badge and are **blocked from driving Level 4 automatic budget/pause actions**:

1. Official C3/L1 dedup key & window (`ID` vs hashed phone vs `person + product`; re-entry window)
2. Official `T2.1 / T2.2 / T2.3 / T3` mapping to `L4` (scheduled) vs `L5` (completed)
3. Full-payment `L8` tuition rule (tuition due after discount/scholarship, installment vs full, refunds)
4. Primary payment source & transaction key per product (`L8new` vs `L8` for Kaiwa; `L8_JLPT` for JLPT)
5. Spend basis for `PL` (raw Meta/TikTok Spend vs adjusted Spend with `x=108%`, `y=105%`)
6. Official KPI targets by product/platform/market/marketer/period
7. Cohort maturity windows (`D7 / D14 / D30`) for Kaiwa vs JLPT
8. Sale attribution rule on reassignment (`initial` vs `current` vs `closer`) & `datkh` / `Lienqtm` inclusion
9. Market normalization rules (`JP` vs `VN` vs `Unknown`, `LPN` markers)
10. Level 3/4 automation scope & daily budget/pause limits

---

## 8. PARALLEL PHASED EXECUTION PLAN & ACCEPTANCE TARGET (`MARCOM PERFORMANCE & OPTIMIZATION V6`)

| Phase | Priority | Parallel Deliverables | Verification & Exit Criteria |
|---|---|---|---|
| **Phase 1** | P0 | Google Sheets URL Connector (`Service Account` + `OAuth` + XLSX fallback), `EDURA_MARKETING_V1` & `EDURA_SALE_V1` parsers, PII stripping, row-hash incremental sync, `Data Sources` UI | Both workbooks & live URLs parse cleanly into PostgreSQL with freshness tracking, rate-limit retry, and 0 raw PII stored |
| **Phase 2** | P0 | Migration `20261209000100_v6_business_intelligence.sql`, Contact/Payment/Test/Level normalization, 7-tier Ad Tracking & Attribution engine, `Data Mapping` UI, Data Quality Checker | All `HANDOFF_Marketing_Sale.md` tests **T01–T17** pass deterministically; exact reconciliation against workbook periods (`56,705,500 VND` Kaiwa period check, `thompt` restored, no `L8` double-count, no `AE/AF` date shift) |
| **Phase 3** | P0 | Unified `/reporting/v6/query` + Global Filter Engine; Executive Overview, Ads Explorer + Business Metrics (C3/L2/L4/L8/Revenue/ROAS/PL), Marketing & Sale BI, Contact Quality, Cohort Matrix, 3-View Revenue, KPI Management, CSV/XLSX Export | Live Meta + TikTok + Sheets data renders end-to-end across all BI & Ads views with 0 browser errors and verified anti-spend-duplication |
| **Phase 4** | P1 | Alert Center (6 categories), Deterministic Rule Engine, Rule Builder UI, Point-in-Time Rule Backtesting (no future leakage) | Rules detect synthetic & live anomalies accurately; stale-data guard suppresses false triggers; backtesting passes unit & E2E tests |
| **Phase 5** | P1 | AI Recommendations engine + Interactive AI Marketing Agent wired to typed read-only business tools + Claude Ads audit | Agent answers natural-language Marketing/Sale questions using real PostgreSQL tool outputs with structured citations & prompt-injection guardrails |
| **Phase 6** | P2 | Live write-capability audit (Meta/TikTok MCP + Native API/SDK), Level 3 Semi-Auto confirmation & Level 4 Guardrailed Auto execution, Action History, Kill Switch, Post-Action Evaluation | Verified on sandbox/approved test asset ONLY with pre/post state, idempotency, limits, kill switch, and Owner sign-off |

### Acceptance Target: `MARCOM PERFORMANCE & OPTIMIZATION V6`
- **V6-Core (Phases 1–3) PASS** requires: live Meta + TikTok + Google Sheets synced to PostgreSQL, T01–T17 reconciliation tests passing, all BI + Ads Explorer views verified in Chromium with 0 errors, and Owner UAT.
- **V6-Opt (Phases 4–6) PASS** requires: Alert Center + Deterministic Rules + Backtesting + AI Agent verified, live write-capability audit complete, and explicit Owner sign-off on any Level 3/4 automation limits.
