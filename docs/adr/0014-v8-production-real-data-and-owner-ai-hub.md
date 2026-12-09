# ADR 0014 — V8.0 Production Real-Data Integrity, Live Google Sheets Serialization & Owner-Controlled AI Provider Hub

- **Date:** 2026-12-09
- **Status:** Accepted for V8.0 internal product delivery (awaiting Owner UAT acceptance `V8-07`)
- **Supersedes / Refines:** Extends [ADR-0011](0011-v6-marketing-sale-bi-and-ads-optimization.md), [ADR-0012](0012-v7-ai-native-vietnamese-workspace-and-scope-freeze.md), and [ADR-0013](0013-reach-daily-sum.md)

## Context

Owner UAT following V7.0 identified concrete production integrity, data-quality, UX, and AI-governance gaps:
1. Production Postgres still held V6.1 verification test records (`1` test rule, `4` test recommendations, `2` test actions) and `8` legacy seeded fixture `platform_connections` rows.
2. Live Google Sheets API sync (`google-sheets-vault.ts`) requested `dateTimeRenderOption=FORMATTED_STRING`, causing `MM/DD`↔`DD/MM` date inversion, duplicate payment keys, future payment dates, and missed `C2B` rows.
3. EDURA parser (`v6_sheets_connector.py`) fell back to `C3 K` Col 20 (9-digit VLOOKUP customer IDs) when Sale was blank, ingested `Total` summary header row `ID 427895335`, and lacked canonical Sale/Marketer dictionaries (allowing `mess`, `sale`, `x`, and typos into filter dropdowns).
4. Partial prior-period coverage (`2/30` days) produced misleading `+3977.7%` deltas; unexecuted actions (`blocked_read_only`) were passed into D1/D3/D7 post-action evaluation.
5. AI provider configuration used implicit `process.env` keys and lacked multi-provider management, explicit Owner activation, and truthful unconfigured/error reporting.
6. UI contained `ForkLab Owner` branding remnants, raw Markdown (`###`/`**`) in briefings/recommendations, oversized BI filter rows, and English enum/status labels.

## Decision

1. **Strict Production Real-Data-Only & Recoverable Backup Policy:**
   - Capture full `pg_dump` backup prior to cleanup, remove confirmed verification test records and legacy fixture connections while preserving 100% of live Meta/TikTok facts and real EDURA data, and enforce `source_type = 'live'` / trusted provenance across production queries.
2. **Canonical Google Sheets Serialization & Master Dictionaries:**
   - Fetch Google Sheets values with `dateTimeRenderOption=SERIAL_NUMBER` + `valueRenderOption=UNFORMATTED_VALUE`.
   - Enforce canonical Sale/Marketer normalization dictionaries rejecting numeric IDs and channel/noise tokens (`mess`, `fb`, `tiktok`, `sale`, `x`, `xx`, `không`) and clamping future-dated anomalies.
3. **Reporting & Evaluation Accuracy Guards:**
   - Add `comparisonCoverage` (`currentDays`, `priorDays`, `complete`, `note`) in `v5_reporting.py` and suppress percentage deltas when prior-period coverage is `<50%`.
   - Restrict `evaluate_post_action_outcomes` in `v7_workspace_engine.py` to actually executed actions (`executed`).
   - Support `reach` / `reach_daily_sum` (`C1`) consistently across Overview, Ads Explorer, presets, and exports per [ADR-0013](0013-reach-daily-sum.md).
4. **Owner-Controlled Multi-Provider AI Hub (`ai-provider-hub.ts`):**
   - Store encrypted AI provider profiles (`openai`, `anthropic`, `gemini`, `openrouter`, `openai_compatible`) in `.marcom-vault/ai-providers.enc.json` (AES-256-GCM) with SSRF/URL validation.
   - **Never auto-activate `process.env` API keys**; expose detected env keys only as explicit Owner activation choices.
   - Verify real 3-step capabilities (`Auth` + `Completion` + `Tool Calling`) per profile, support per-task routing and optional Owner-approved fallback, and return truthful `not_configured` / `provider_error` states without deterministic disguise.
5. **Vietnamese-First Consolidated Workspace & Rendered Markdown:**
   - Consolidate navigation to 8 Vietnamese items, replace `ForkLab Owner` with `Chủ sở hữu nội bộ`, render Markdown cleanly via `<MarkdownView />`, compact Overview & BI filters (`Bộ lọc nâng cao` popover + Active Filter Chips), and add Split/Expanded Copilot with profile selector.

## Consequences

- Zero fixture/test records leak into production queries; EDURA `L8new` & `L8_JLPT` reconcile to `0 VND` variance against live Google Sheets.
- Sale (`36` clean labels) and Marketer (`13` clean labels) dropdowns contain zero 9-digit IDs or `mess` tokens.
- Owner retains 100% control over AI credentials, model routing, and read-only ad write gates (`V7-07` remains `BLOCKED_EXTERNAL`).
