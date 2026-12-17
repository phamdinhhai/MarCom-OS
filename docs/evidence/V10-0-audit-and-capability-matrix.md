# MarCom OS V10.0 — Track A Audit & Live Capability Matrix

**Date:** 2026-12-17  
**Authoritative HEAD Audited:** `6649029` (`main`, synced with `origin/main` and VPS `123.31.39.227` / `https://marcom.losa247.vn`)  
**VPS Runtime Envelope:** 2 vCPU · 3.9 GB RAM (`2.2 GB` used / `1.7 GB` available, `4.0 GB` swap) · `38 GB` disk (`26 GB` free) · `marcom-engine` (`active`) · `marcom-cloud` (`active`)

---

## 1. Live Provider Read/Write Capability Matrix (Verified 2026-12-17, Read-Only Probes)

| Provider | Connection ID | Auth Mode | Live Read | MCP Write Tools | Native API Write Capability | Budget Ownership Verified | Current Write Gate Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Meta Ads** | `0bf5a035-1a02-4b66-94af-874b55dc7416` | System User Token | **LIVE VERIFIED** (4 EDTE BMs, 16 active accounts, Graph API v27.0 + MCP) | **0 / 40** (all 40 MCP tools read-only) | **AUTHORIZED (`ads_management: granted`, `business_management: granted`, `pages_manage_ads: granted`)** via Graph API `v27.0` (`POST /{entity_id}`) | **VERIFIED** (`EDA95` uses ABO: Campaign has no budget, Ad Set `120251448700090764` owns `daily_budget: 100000 VND`, zero-decimal currency) | **Ready for controlled single-target execution** (gated behind Owner approval hash + live revalidation + read-back + kill switch; default `read_only` until Owner enables) |
| **TikTok Ads** | `128d553c-69a9-40fa-8189-01526b27adba` | Official MCP OAuth (PKCE + DCR) | **LIVE VERIFIED** (7 enabled accounts via `tt-ads-mcp-layer`) | **0 / 31** (all 31 MCP tools read-only) | **BLOCKED (`code: 40105`)** — MCP OAuth token is audience-bound to MCP server and rejected by native `/open_api/v1.3/*` endpoints | Read via MCP `smart_plus_*_get` / `adgroup_get` | **Contract-tested only**; requires separate Native TikTok Marketing API `v1.3` `Access-Token` with ad management write scope for live mutations |
| **Google Sheets (EDURA)** | 4 templates (`EDURA_MARKETING_V1`, `EDURA_SALE_V1`, `EDURA_JLPT_MARKETING_V1`, `EDURA_JLPT_SALE_V1`) | Service Account (Read-only) | **LIVE VERIFIED** (4/4 `connected`, `source_max_date = 2026-12-16`) | N/A | Read-only by design | N/A | Read-only business data source |

---

## 2. Source Code Audit Findings & Gaps vs V10.0 Requirements

### A. Optimization Workspace UI (`apps/adport/apps/cloud/app/dashboard/marcom/optimization/optimization-client.tsx`)
- **Current state:** 1,153-line tab container (`queue`, `budget`, `rules`, `actions`, `kpi`) defaulting to a card stack (`queue`) rather than the shared `Hiệu suất Quảng cáo` table.
- **Gaps:**
  1. Not table-first — users must switch between `/reports/marketing` and `/optimization` to inspect ad performance vs recommendations.
  2. `runActionPreview` calls `mode: 'action_preview'` (`preview_v6_ad_action`) which only writes `blocked_read_only` and trusts client `ownerConfirmed: true` without an immutable server-side approval record or payload hash.
  3. Entity selector is hardcoded to `entityLevel: 'campaign'`; no row-level `Tối ưu` column, no inline investigation drawer (`Tổng quan / Bằng chứng / Phương án / Lịch sử`), no bulk eligible-subset preview, and KPI tab duplicates Settings.

### B. Deterministic Diagnosis & Post-Action Evaluation (`apps/web/v7_workspace_engine.py`)
- **Current state:** `build_v7_optimization_diagnosis` only queries `campaign` level; `compute_data_readiness` returns portfolio-level `safeForAutoMutation: False` only; `evaluate_post_action_outcomes` anchors to `created_at` (draft time) instead of confirmed execution time, ignores `account_id`/`entity_level`, counts raw fact rows (`len(sub)`) instead of distinct complete dates, includes the partial action day, and omits `D14/D30` + EDURA business metrics.
- **Fixes required in Track C:**
  1. Extend deterministic diagnosis to support `account`, `campaign`, `adset`, `ad`, and `tracking` grains with **per-entity confidence & eligibility**, preserving attribution grain disclosure (never copying campaign C3/revenue to child Ads).
  2. Upgrade `evaluate_post_action_outcomes` to evaluate ONLY `executed_verified` / `executed` records, anchored to confirmed execution timestamp, excluding the partial execution day, counting distinct observed dates, comparing equal-duration baseline vs `D1/D3/D7/D14/D30`, and attaching EDURA business metrics only when attribution grain & maturity are valid.

### C. Action Execution Service (`apps/web/v6_advanced.py` + `apps/adport/apps/cloud/lib/cloud/`)
- **Current state:** `preview_v6_ad_action` reads stale PostgreSQL `v_ad_entities` instead of fetching live provider state, has no immutable approval hash/expiry/version binding, no per-target lock/idempotency check against live provider, no Meta Graph API v27.0 live write adapter, and no read-back verification.
- **Fixes required in Track C:**
  1. Build a dedicated server-side **V10 Execution Boundary** (`lib/cloud/v10-action-executor.ts`) supporting:
     - Live capability matrix (`GET /api/marcom/v10/capabilities`)
     - Live state fetch & budget-owner resolution (`POST /api/marcom/v10/actions` with `action: 'preview'`) — resolves CBO vs ABO budget owner from live Meta Graph API `v27.0`, checks zero-decimal VND minor units, rejects unsupported Ad-level budget edits, lists affected child entities when targeting parent Campaign/Ad Set.
     - Immutable Approval Token (`sha256` payload hash + expected state version + 15-minute expiry + connection ID) (`action: 'approve'`).
     - Controlled Execution (`action: 'execute'`) gated by server-side execution mode (`read_only` default, `manual_approval`, `rule_auto`), global kill switch, per-target lease, idempotency key, live state revalidation, single Meta Graph API `v27.0` write (or honest `blocked_missing_native_write_token` for TikTok), and mandatory read-back verification (`executed_verified` vs `pending_verification` / `failed` / `unknown`).

### D. AI Accuracy & Structured Output (`apps/adport/apps/cloud/lib/cloud/v6-ai-agent.ts` + `components/v7/global-copilot.tsx`)
- **Current state:**
  1. Malformed JSON tool arguments silently default to `{}` (line 938), risking unintended all-scope queries!
  2. Serialized tool results are sliced by raw character count (`.slice(0, 14000)` at line 948) and context is sliced (`.slice(0, 2200)` at line 1051), creating invalid JSON fragments!
  3. Response is unstructured Markdown text only — no validated `StructuredAiResponse` (`summary`, `findings[]`, `visuals[]`, `recommendedActions[]`, `uiActions[]`, `followUpQuestions[]`, `executionMeta`) and no Recharts/table visual renderer referencing verified tool results.
- **Fixes required in Track C:**
  1. Reject malformed JSON / invalid schema tool arguments with explicit error feedback to the model (never coerce to `{}`).
  2. Replace raw `.slice()` truncation with structured bounded payloads + explicit `truncated: boolean` / `totalRows` / `returnedRows` metadata.
  3. Add typed `StructuredAiResponse` output grounded in deterministic tool evidence (evidenceRefs, entityRefs, metricRefs, validated chart/table specs referencing actual tool rows, never invented numbers) and render it in the Copilot panel & V10 Preview.

---

## 3. Reusable Components Confirmed (Zero Duplication)
- Shared reporting engine: `apps/web/v81_performance.py` (`c1` ad-sum vs `c1_account` account-level, KPI boundaries `<28% / 28-30% / >30%`, `<70k / 70-90k / >90k`, `<180k / 180-200k / >200k`, `tracking` + 4 provider hierarchy levels).
- Shared UI table & filter primitives: `components/v5/business-report-controls.tsx` (`BusinessTable`), `components/v5/unified-filter-bar.tsx`, `components/v5/business-workspace.tsx` (`MarketingAdsTablesSection`).
- Existing vaults & providers: `lib/cloud/mcp-connection-store.ts`, `lib/cloud/meta-graph-api.ts`, `lib/cloud/ai-provider-hub.ts`, `lib/cloud/google-sheets-vault.ts`.
- Existing database tables: `optimization_rules`, `optimization_recommendations`, `optimization_actions`, `ad_entities`, `ad_fact_daily`, `business_contacts`, `business_payments`.
