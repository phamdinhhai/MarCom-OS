# Resume checkpoint — update each session

Checkpoint: 2026-12-08 (**V5.0 — MARCOM ADS INTELLIGENCE V1** on `main`), delivering the dedicated **Meta Ads & TikTok Ads Intelligence Product**: custom 7-page Ads Manager frontend, additive full-hierarchy PostgreSQL schema (`20261208000100_v5_ads_intelligence.sql`), unified Reporting Query & pure-stdlib CSV/XLSX Export Engine (`apps/web/v5_reporting.py`), live 4-level daily sync (Account/Campaign/AdSet/Ad + Creatives + Placement Breakdowns), and Data Coverage Report (`docs/integrations/V5_DATA_COVERAGE.md`).

- **Runtime state (active locally):** Unified product running at `http://localhost:3110` ↔ `http://127.0.0.1:4173/healthz` via `python -B scripts/start_product.py` with persistent Docker Postgres volume `marcom-engine-pgdata` and headless 60s background sync scheduler.
- **Live verified in PostgreSQL (V5.0 full hierarchy, `2026-11-08 → 2026-12-08`):**
  - **Meta Ads Official MCP (System User):** `6` enabled accounts (`8` discovered), `8` campaigns, `9` ad sets, `9` ads; `17` acct/day, `244` camp/day, `266` adset/day, `269` ad/day; live video (`3_second_video_plays` = `3,679`) & engagement (`post_reaction` = `11`).
  - **TikTok Business Official MCP (OAuth PKCE/DCR):** `8` accounts (`7` enabled, `5` active), `250` campaigns, `388` ad groups, `466` ads, `466` creatives; `137` acct/day, `982` camp/day, `1,267` adset/day, `1,564` ad/day + `127` `placement` breakdown rows.
- **Verification:** Python unit suite `25/25` OK; Cloud Vitest `8/8` OK (`v5-ads-intelligence.test.tsx`, `marcom-pages.test.tsx`, `marcom-campaigns-and-social.test.tsx`); `tsc --noEmit` 0 errors; `next build` 60/60 routes OK; live Saved Reports CRUD & 32,396-byte `.xlsx` export verified; live authenticated Chromium E2E across all 7 V5 pages passed with 0 errors.
- **Gate status & next actions:** `V5-01` (`MARCOM ADS INTELLIGENCE V1`) is `REVIEW` awaiting Owner UAT sign-off. Out-of-scope V4 platforms remain frozen per V5.0 directive.
- **Protected untracked files (do not stage/delete):** `.turbo/`, `docs/evidence/P0-006/screenshots.zip`, `docs/integrations/adport-marcom-patches/0013-mcp-http-fixture.patch`.

### Prior checkpoints (preserved)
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


