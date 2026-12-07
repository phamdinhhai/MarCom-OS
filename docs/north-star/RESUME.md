# Resume checkpoint — update each session

Checkpoint: 2026-12-07, following V4.0 internal single-user product delivery (unified runtime, Meta/TikTok operations & Sync Now, Campaign Explorer, Social Analytics, simplified navigation).

- Status: Local unified internal product is running and authenticated E2E verified (`http://localhost:3110` ↔ `http://127.0.0.1:4173` via `npm.cmd run product:start`). G01 and G14 PASS; commercial SaaS release gate remains NO-GO pending live Meta/TikTok credentials, App Review, live reads/syncs, and Owner UAT.
- Verified capabilities in Main Portal (`apps/adport/apps/cloud`): simplified single-user sidebar (`MARCOM_INTERNAL_SINGLE_USER=1`), `/dashboard/connections` (native OAuth + Meta/TikTok Verify + Meta/TikTok/Google Data Engine Discover/Test/Read Campaigns/Read Performance/Sync Now/Disconnect + Official MCP Test & discover + Commerce + Zalo), `/dashboard/marcom/campaigns` (Advertising Overview KPIs, Meta vs TikTok vs Google comparison, synced campaigns, daily breakdown), `/dashboard/marcom/social` (Facebook Pages, Instagram Business, TikTok Social readiness + fixture preview), `/dashboard/marcom` (Overview + Audit), `/dashboard/marcom/commerce`, `/dashboard/marcom/attribution`.
- Next action: Owner configures live `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET` in `apps/adport/apps/cloud/.env.local` (and optional `MARCOM_MCP_ENDPOINT_REGISTRY`) to execute live Meta/TikTok OAuth/MCP authorization and bounded live reads, OR continue wiring Shopee/TikTok Shop interactive engine actions and Creative Intelligence / Marketing Audit enhancements.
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


