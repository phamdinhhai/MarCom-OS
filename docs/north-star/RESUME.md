# Resume checkpoint — update each session

Checkpoint: 2026-12-08 (**V6.0 — MARCOM PERFORMANCE & OPTIMIZATION V6** on `main`), delivering **UI-Configurable Google Service Account JSON Vault + Google Sheets URL Connector (`EDURA_MARKETING_V1` & `EDURA_SALE_V1`)**, **PII-Minimized Business Data Engine (`20261209000100_v6_business_intelligence.sql`)**, **7-Tier Ad Attribution + Business Funnel Metrics in Ads Explorer**, **Marketing & Sale BI Hub (Cohort D1/D7/D14/D30 + 3-View Revenue)**, and **Optimization & AI Marketing Agent Center (Alert Center, Deterministic Rule Builder + Point-in-Time Backtesting, KPI Targets, Kill Switch)**.

- **Verified Real EDURA Workbook Reconciliation (Zero PII Stored):**
  - `Copy of 1. BC MKT TT.xlsx`: `3,693` deduplicated contacts, `687` payments, `2,592` C2B buckets, `296` tracking keys; exact JLPT period match **`107,777,210 VND` (`22` txns)**.
  - `Copy of BÁO CÁO SALE - MKT.xlsx`: `3,431` deduplicated contacts, `447` `L8new` payments, `280` tracking keys; exact `xuandt` Kaiwa period match **`56,705,500 VND` (`10` txns)**.
- **Verified Tests & Build:** Python `28/28` PASS (including `tests/test_v6_business_intelligence.py` T01–T17 & point-in-time backtesting); Cloud Vitest `9/9` PASS; `tsc --noEmit` 0 errors; `next build` **63/63 routes** OK.
- **Immediate Next Step:** Start Docker Desktop and run `python -B scripts/start_product.py` (automatically applies `20261209000100_v6_business_intelligence.sql` onto persistent `marcom-engine-pgdata`), then open `http://localhost:3110/dashboard/marcom/sources` to paste your **Google Service Account JSON** & live Sheet URLs (or click **Sync Local EDURA XLSX** for immediate PostgreSQL ingestion!).
- **Protected untracked files (do not stage/delete):** `.turbo/`, `docs/evidence/P0-006/screenshots.zip`, `docs/integrations/adport-marcom-patches/0013-mcp-http-fixture.patch`, and the two local reference XLSX workbooks in `docs/` (`Copy of 1. BC MKT TT.xlsx`, `Copy of BÁO CÁO SALE - MKT.xlsx` — contain customer PII, NEVER commit to Git!).

### Prior checkpoints (preserved)
- Checkpoint 2026-12-08 (V5.0 `6e0025e`): MARCOM ADS INTELLIGENCE V1 — 7-page Meta & TikTok Ads Intelligence product, 4,746 daily live facts + 127 placement breakdowns verified in PostgreSQL & Chromium E2E.
- Checkpoint 2026-12-07 (V4.2 `d7635ab`): Durable Live PostgreSQL Sync (`marcom-engine-pgdata`), Headless Background Sync Scheduler, Live Meta + TikTok Business + TikTok Social Official MCP.
- Checkpoint 2026-12-07 V4.0 (`bfd4709`): Unified single-user portal, Campaign Explorer, Social Analytics, and Data Engine Bearer bridges verified on fixtures.
- Independent follow-ups: G10 filtered campaign and commerce exports beyond the verified Summary CSV, G04 provider workflow readiness, and browser verification of the native Marketing Audit action. When the first Ads and Sales assets are authorized, run G05/G06 on the existing read adapters.
- External inputs: pilot tenant and allowed assets, scopes, server-side vault references and test window for Meta and Shopee first, then remaining sources. G11 needs authoritative revenue/settlement rules. G12 needs AGPL deployment approval and authorized Lazada and CRM assets. G15 needs separate exact write approvals. G16 needs a private environment and owner UAT.
- P0-007 completed the executable Commerce slice. The existing page now renders provider line-item evidence, orders, returns and products from the RLS-protected reporting views. `docs/OWNER_ACTIONS.md` is the consolidated credential-free owner checklist. Evidence: [P0-007](../evidence/P0-007.md).
- P0-008 completed the local attribution contract slice. Event validation, replay deduplication, exact order-reference allocation and the unattributed bucket pass. G13 still needs an authorized CRM/n8n matched live path. Evidence: [P0-008](../evidence/P0-008.md).
- P0-010 durable attribution event persistence, scoped ingestion and summary reporting passed `& ./scripts/test-db.ps1` with insert `1`, replay `0`, conflict denial and all existing regressions. Next exact action is a mapped browser run across Overview → Commerce → Attribution.
- P0-011 added native Adport Attribution at fork `69c7b74e`, and fork `177ef872` adds standalone Windows sharp asset packaging. Focused bridge tests, typecheck, production build and styled browser verification pass.
- P0-012 completed fixture attribution execution through the existing leased worker. `npm.cmd test` passed 16 tests and `python -u -B scripts/local_dashboard.py --test --browser` passed attribution ingestion, worker execution, balanced persistence and root Chromium regression. P0-015 adds styled authenticated Adport browser evidence. Next exact action is connected-account Reports/provider-error coverage, then owner-authorized live CRM/n8n or Ads/Sales read.
- FORK-06 completed a reproducibility manifest and nine patch files for Adport. No second remote was created. Before publishing the fork, obtain owner authorization and choose private visibility. [Manifest](../integrations/ADPORT_FORK_MANIFEST.md)
- FORK-07 clean reconstruction passed at `D:/AI-for-Enterprise/MarCom-OS-ForkLab/adport-reconstruct-20261205-122058`: all eight original patches, 1,654-file content match, frozen install, 19 dependency builds, typecheck and production build passed. Fork `177ef872` adds the ninth standalone runtime patch and styled browser evidence. Next exact action is connected-account Reports/provider-error coverage.
- Commerce external input: owner-approved VentaSync Community deployment/license decision and an authorized admin password or disposable account, followed by marketplace test credentials. Until then use the already verified Shopee, TikTok Shop and KiotViet adapters.
- Local verification commands: `& ./scripts/test-db.ps1 -VerifyRestore`, `python -B scripts/local_dashboard.py --test --browser`, and the fork run commands in the [runbook](../engineering/RUNBOOK.md).
- Evidence: [P0-006](../evidence/P0-006.md), `docs/evidence/P0-006/screenshots/`. Current internal gate: NO-GO. No live provider action is authorized by this pack alone.

## Update template
Last verified commit / branch / timestamp:
Phase + active goal + task IDs:
What changed / actual runtime state / local URLs (no secret):
Test evidence paths + commands + failures:
Goal state transitions / archive entries:
Blockers (owner input / exact failure / workaround):
Next READY task and 2 alternatives:
Safe resume commands / environment notes:
Release gate and remaining required goals:


