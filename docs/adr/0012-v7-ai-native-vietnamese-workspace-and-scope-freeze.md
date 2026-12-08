# ADR-0012 — MarCom OS V7.0 AI-Native Vietnamese Workspace, Query Performance & Current-Scope Freeze

- **Status:** Accepted
- **Date:** 2026-12-09
- **Supersedes / Extends:** ADR-0011 (V6 Marketing & Sale BI), Master Directive V5.0, Master Directive V7.0

## Context
MarCom OS V5.0 and V6.1 established live authorized Meta Ads and TikTok Ads Official MCP synchronization into persistent PostgreSQL (`marcom-engine-pgdata`), zero-PII ingestion and exact financial reconciliation of real EDURA Marketing & Sale workbooks (`56,705,500 VND` xuandt Kaiwa `L8new` and `107,777,210 VND` `L8_JLPT`), headless scheduled rule evaluation, and live OpenAI tool-calling.

However, four operational gaps prevented daily-use maturity:
1. Primary UI remained mixed English/Vietnamese instead of Vietnamese-first.
2. AI existed only inside a tab of Optimization Center without shared page context or safe UI interaction tools.
3. Cold analytical queries scanned `38,265` contacts + `13,038` payments via repeated PostgREST pagination (~`13.07s` cold).
4. Legacy multi-platform Commerce/POS/enterprise SaaS North Star goals (`G06`, `G09`, `G12`, `G17`–`G22`) remained open/blocked even though the Owner explicitly froze product scope to **Meta Ads + TikTok Ads + 2 EDURA Google Sheets sources** for **one internal Owner**.

## Decisions
1. **Vietnamese-First Localization (`lib/i18n/vi.ts`):** Default product language is Vietnamese (`vi`) with optional secondary English (`en`), Vietnamese date/number/VND formatting, and approved EDURA terminology while preserving standard marketing acronyms (`Ads`, `Campaign`, `ROAS`, `CTR`, `CPC`, `CPM`, `CPA`, `C2B`, `C3`, `L1–L8`, `PL`) and raw upstream entity IDs/names.
2. **Global Analysis Context & Embedded Copilot (`analysis-context.tsx`, `global-copilot.tsx`, `v6-ai-agent.ts`):** Expose one persistent collapsible right-side **MarCom Copilot** (`Ctrl+K`) across every workspace screen, backed by 18 validated read-only + safe-UI tools (`ui_set_filters`, `ui_set_columns`, `ui_navigate`, `ui_draft_rule`, `ui_preview_action` with 1-click Undo; zero arbitrary JS/SQL; zero raw customer PII sent to LLMs) plus configurable fast/reasoning model tiers (`ai-settings-store.ts`).
3. **Server-Side SQL Performance & V7 Persistence (`20261209000200_v7_ai_workspace_and_perf.sql`):** Add composite B-tree indexes across `business_contacts`, `business_payments`, `message_events`, `ad_tracking_map`, and `ad_fact_daily`, plus RLS-checked SQL aggregation RPCs (`v7_query_attribution_coverage`, `v7_query_bi_summary`) eliminating full-table PostgREST downloads on common Overview & Attribution Coverage queries. Add `ai_briefings`, `budget_plans`, extended V7 recommendation workflow statuses, and D1/D3/D7 post-action evaluation columns on `optimization_actions`.
4. **Unified 8-Step Optimization Decision Workspace (`v7_workspace_engine.py`, `optimization-client.tsx`):** Consolidate Proactive Daily Briefings (deterministic in scheduler — zero LLM calls per tick), Multi-Layer Diagnosis & Peer-Group Anomaly Detection (performance signal separated from data confidence & Data Readiness badge), AND/OR Intelligent Rules + Natural-Language Drafting, Budget Allocation Planner (no linear constant-ROAS fabrication), Semi-Auto Action Preview (strict read-only default until Owner write authorization), and D1/D3/D7 Post-Action Evaluation (explicit observational caveats).
5. **Current-Scope North Star & Legacy Goal Deferral:** Establish `V7-01..V7-09` as the active product acceptance target. Legacy unrelated Commerce, POS, Lazada/Shopee/KiotViet, and multi-tenant Enterprise SaaS goals (`G06`, `G09`, `G12`, `G17`–`G22`) are explicitly transitioned to `DEFERRED_OWNER` in `GOAL_REGISTER.md` while preserving all prior code and historical evidence untouched.

## Consequences
- Daily reporting and optimization workflows operate natively in Vietnamese with sub-second SQL-backed Overview & Attribution Coverage queries and persistent contextual AI.
- Existing live Meta & TikTok encrypted MCP vaults, persistent PostgreSQL data, and read-only safety boundaries remain 100% intact.
- Live Google Sheets polling (`LIVE_SHEET_VERIFIED`) and live Meta/TikTok ad write authorization (`V7-07`) remain cleanly gated on Owner credentials and explicit write sign-off.
