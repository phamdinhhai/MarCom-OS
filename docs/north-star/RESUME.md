# Resume checkpoint — update each session

Checkpoint: 2026-12-07 (V4.2 on `main`), delivering **Durable Live PostgreSQL Sync (`marcom-engine-pgdata` restart recovery)**, **Headless Background Sync Scheduler**, **Live Meta Ads + TikTok Ads + TikTok Social Official MCP Integration**, **Core Marketing UI (Daily Charts, Campaign/Ad-Group/Ad Explorer, Meta vs TikTok Live Comparison, CSV Export)**, and **Connect-Platform Audit Fixes**.

- **Runtime state (active locally):** Unified product running on `http://localhost:3110` ↔ `http://127.0.0.1:4173/healthz` via `python -B scripts/start_product.py --portal-port 3110 --engine-port 4173 --scheduler-poll-seconds 60`. Persistent Docker Postgres volume `marcom-engine-pgdata` verified surviving full stop/restart with zero data loss.
- **Live verified in PostgreSQL (3 platforms live, read-only):**
  - **Meta Ads Official MCP (System User):** 8 discovered / 6 MCP-enabled accounts (`EDA90` active) → `16` daily rows, `210` campaign/day rows, `7` campaigns, `7` ad sets, `7` ads, exact reconciled spend `1,250,267 VND`.
  - **TikTok Business Official MCP (OAuth PKCE/DCR):** 8 discovered / 7 enabled / 5 active accounts → `127` daily rows, `923` campaign/day rows, `238` active campaigns (out of `6,307` on platform), `163` ad groups, `163` ads, `186,172,812 VND`.
  - **TikTok Social Official MCP (OAuth PKCE/DCR):** `1` profile (`Pham Dinh Hai @phamhaaii`), `3` organic posts with publish dates, views, reach, engagement, and watch-time metrics rendered on `/dashboard/marcom/social` (`● Verified live (PostgreSQL)`), strictly separated from paid Ads spend.
- **Verified tests & E2E:** Python unit suite `21/21` OK; Cloud focused Vitest `8/8` (`v41-connection-center-mcp.test.tsx` + `marcom-campaigns-and-social.test.tsx`); `tsc --noEmit` & `next build` (`55` routes, 0 errors); live authenticated Chromium E2E across Connections, Campaign Explorer (Meta vs TikTok live comparison + SVG Daily Chart + Ad Groups/Ads + CSV Export HTTP 200 `389` lines + Durable Sync Ledger), Social Analytics, and Overview (`0` console/HTTP errors).
- **Remaining blockers & next actions:** Google Ads live credentials (`G08`), Shopee / TikTok Shop / KiotViet live credentials & settlement rules (`G06`/`G09`/`G11`), multi-cycle 60m soak verification, security audit (`SEC-01`), and Owner UAT (`G16`). Release gate remains **NO-GO**.
- **Protected untracked files (do not stage/delete):** `.turbo/`, `docs/evidence/P0-006/screenshots.zip`, `docs/integrations/adport-marcom-patches/0013-mcp-http-fixture.patch`.

### Prior checkpoints (preserved)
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


