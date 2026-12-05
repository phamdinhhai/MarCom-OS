# Resume checkpoint — update each session

Checkpoint: 2026-12-04, following the P0-006 evaluation and local summary export.

- Status: G01 and G14 PASS. G02 REVIEW, G03 PARTIAL with native MarCom route, G04 PARTIAL. G16 disposable restore passed, with deployment and UAT pending.
- Baseline and runtime: root implementation checkpoint `22368aa`. Original Adport Cloud `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` opened at `http://127.0.0.1:3000`. The adapted fork `dc2d49c4` ran on `http://localhost:3100` during the native Analytics report and audit implementation checks and then stopped. MarCom fixture runs at `http://127.0.0.1:4173` with the verified Summary CSV, `reporting-v1` health, reporting and audit contracts. VentaSync sign-in is at `http://127.0.0.1:4182`. Nalarin clean Docker migration fails on `ix_refresh_tokens_token`.
- Next action: continue FORK-03/T18 from fork `b03672dd` with owner-approved organization → tenant mapping, direct live reporting authorization and subsystem failure behavior. Fixture native reporting is verified. Reproduce Adport's skipped HTTP tests and review four full-suite failures before deployment. Use native Adport account APIs and the existing MarCom scope model.
- Independent follow-ups: G10 filtered campaign and commerce exports beyond the verified Summary CSV, G04 provider workflow readiness, and browser verification of the native Marketing Audit action. When the first Ads and Sales assets are authorized, run G05/G06 on the existing read adapters.
- External inputs: pilot tenant and allowed assets, scopes, server-side vault references and test window for Meta and Shopee first, then remaining sources. G11 needs authoritative revenue/settlement rules. G12 needs AGPL deployment approval and authorized Lazada and CRM assets. G15 needs separate exact write approvals. G16 needs a private environment and owner UAT.
- P0-007 completed the executable Commerce slice. The existing page now renders provider line-item evidence, orders, returns and products from the RLS-protected reporting views. `docs/OWNER_ACTIONS.md` is the consolidated credential-free owner checklist. Evidence: [P0-007](../evidence/P0-007.md).
- P0-008 completed the local attribution contract slice. Event validation, replay deduplication, exact order-reference allocation and the unattributed bucket pass. G13 still needs an authorized CRM/n8n matched live path. Evidence: [P0-008](../evidence/P0-008.md).
- P0-010 durable attribution event persistence, scoped ingestion and summary reporting passed `& ./scripts/test-db.ps1` with insert `1`, replay `0`, conflict denial and all existing regressions. Next exact action is a mapped browser run across Overview → Commerce → Attribution.
- P0-011 added native Adport Attribution at fork `69c7b74e`. Focused bridge tests and typecheck pass. After Docker returns, run the fixture API and browser journey across Overview → Commerce → Attribution.
- P0-012 completed fixture attribution execution through the existing leased worker. `npm.cmd test` passed 16 tests and `python -u -B scripts/local_dashboard.py --test --browser` passed attribution ingestion, worker execution, balanced persistence and root Chromium regression. Next exact action is authenticated Adport browser UAT, then owner-authorized live CRM/n8n or Ads/Sales read.
- FORK-06 completed a reproducibility manifest and eight patch files for Adport. No second remote was created. Before publishing the fork, obtain owner authorization and choose private visibility. [Manifest](../integrations/ADPORT_FORK_MANIFEST.md)
- FORK-07 clean reconstruction passed at `D:/AI-for-Enterprise/MarCom-OS-ForkLab/adport-reconstruct-20261205-122058`: all eight patches, 1,654-file content match, frozen install, 19 dependency builds, typecheck, production build and HTTP 200 on port 3110. Next exact action is authenticated browser UAT with the mapped MarCom fixture environment.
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
