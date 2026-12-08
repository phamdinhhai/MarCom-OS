# ADR-0011 — V6.0 Marketing–Sale Business Intelligence, Google Sheets Near-Realtime Sync & Guardrailed Ads Optimization

- **Status:** Proposed (Ready for Owner Approval)
- **Date:** 2026-12-08
- **Supersedes / Extends:** Extends V5.0 (`MARCOM ADS INTELLIGENCE V1`, commit `6e0025e`) and ADR-0008 / ADR-0009; preserves ADR-0001 (Reuse-First) and ADR-0003 (Read-Only Default & Attribution Integrity).

## Context

MarCom OS V5.0 successfully unified live Meta Ads and TikTok Ads reporting across all 5 entity levels (`Account → Campaign → Ad Set/Ad Group → Ad → Creative`) into persistent PostgreSQL (`ad_entities`, `ad_fact_daily`, `ad_breakdown_daily`). However, as documented in [HANDOFF_Marketing_Sale.md](../HANDOFF_Marketing_Sale.md) and the two live operational workbooks (`Copy of 1. BC MKT TT.xlsx`, 10 sheets / 1.44M formula cells / 35,571 error cells; `Copy of BÁO CÁO SALE - MKT.xlsx`, 45 sheets / 1.29M formula cells / 103 error cells), advertising platforms alone cannot measure real business outcomes (`C2B`, deduplicated `C3`, `L1–L8` Sale qualification/test milestones, and actual collected tuition payments).

Additionally, the spreadsheets suffer from broken `IMPORTRANGE`/`VLOOKUP` links, omitted personnel in manual `SUM` ranges (`thompt`, `datkh`, `Lienqtm`), `L8` double-counting, wrong denominators (`L8/L6` labeled `L8/L4`), and payment-date distortion (`AE/AF` collapsing multi-installment revenue onto a single date).

## Decision

1. **Extend V5.0 Scope with Google Sheets as Internal Business Data Sources (NOT Google Ads):**
   - Keep active advertising platforms strictly to **Meta Ads** and **TikTok Ads**.
   - Add **Google Sheets API v4** (`spreadsheets.values.batchGet`, read-only via Service Account or OAuth 2.0) + local XLSX parser fallback to ingest ONLY raw source sheets using versioned templates (`EDURA_MARKETING_V1`, `EDURA_SALE_V1`).
   - Do **NOT** ingest derived formula report tabs (`BC tổng`, `Link tracking`, `Báo cáo MKT new/cũ`) as sources of truth; recompute all KPIs deterministically in PostgreSQL/Python.

2. **Enforce Strict Source-of-Truth Precedence & Dual Metric Systems:**
   - **Meta/TikTok** are authoritative for `Spend`, `C1` (Reach), `C2` (Click), `Impressions`, and Video/Creative metrics. `Chi phí K` is stored only for historical reconciliation and never added to live Ad Spend.
   - **Google Sheets MKT/SALE** are authoritative for `C2B`, `C3`, `L1–L8`, Test records, Payments, Product, Market, Marketer, and Sale dimensions.
   - Maintain **Platform Metrics** (`Platform Conversion`, `Platform ROAS`) and **Business Metrics** (`C3`, `Cost/C3`, `L2/C3`, `L4`, `L8`, `Collected Tuition`, `Business ROAS`, `PL`) side-by-side without conflation.

3. **PII Minimization at Ingestion Boundary:**
   - Workbook inspection confirmed direct PII columns (`Tên`, `Email`, `Số ĐT`, `ZALO/LINE`, `LINK FB`) in `C3 K`, `Data dưới 3 tháng`, and Sale sheets.
   - Strip or server-side pepper-hash direct PII before writing to `business_contacts`; store only canonical `contact_key` and analytical attributes. Never send raw PII to browser payloads, logs, exports, or LLM tools.

4. **7-Tier Attribution & Provisional Business-Rule Gating:**
   - Link Ads to Contacts/Payments via deterministic tiers 1–5 (`Ad ID`, `Verified Tracking`, `Exact Ad Name + Window`, `Historical Ad Name`, `Rule-Based Classification`), reserving AI (Tier 6) strictly for unconfirmed suggestions (`status = 'suggested'`) requiring manual Owner confirmation (Tier 7).
   - KPIs depending on unconfirmed rules from `HANDOFF_Marketing_Sale.md` Section 11 (dedup key, `T2.1–T3` test mapping, `L8` full-payment rule, surcharge `x/y`, cohort maturity) are explicitly flagged **`Provisional`** and blocked from triggering automatic budget/pause actions.

5. **Phased Read-First → Guardrailed Optimization Rollout:**
   - Phases 1–5 (Sheets Sync, Business Data Engine, BI Reports, Alert Center, Deterministic Rule Engine + Point-in-Time Backtesting, Read-Only AI Agent) remain **strictly read-only** against ad platforms.
   - Phase 6 (Level 3 Semi-Auto & Level 4 Auto ad mutations) requires prior live verification of provider write scopes/tools, pre/post state audit logging, hard spend/edit caps, staleness blocks, idempotency, and a global `Disable All Automation` kill switch.

## Consequences

- **Positive:** Eliminates 35,674+ spreadsheet errors, enables true full-funnel Ad-to-Revenue optimization (`Spend → C3 → L2–L8 → Collected Tuition`), protects customer PII, and preserves 100% of V5.0 live connectivity and PostgreSQL history.
- **Trade-offs / Risks:** Near-realtime Google Sheets sync (`1–5 min`) is subject to Google Sheets API quotas (`300 req/min/project`, `60 req/min/user`) and `IMPORTRANGE` propagation latency; mitigated via `batchGet`, row-hash diffing, exponential backoff, and freshness guards.
- **Compliance:** Satisfies `AGENTS.md` architecture/business-rule ADR requirement and read-only default until explicit Phase 6 write authorization.
