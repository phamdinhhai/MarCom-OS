# Resume checkpoint — update each session

Checkpoint: 2026-12-03, following the P0-006 evaluation.

- Status: G01 and G14 PASS. G02 REVIEW, G03 PARTIAL. G16 disposable restore passed, with deployment and UAT pending.
- Baseline and runtime: root implementation checkpoint `3bda890` (fork-evaluation changes from `cae6ed4` preserved). Original Adport Cloud `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` opened at `http://127.0.0.1:3000`. The isolated fork `490cd94a` ran on `http://localhost:3100` during the browser test and then stopped. MarCom fixture runs at `http://127.0.0.1:4173`. VentaSync sign-in is at `http://127.0.0.1:4182`. Nalarin clean Docker migration fails on `ix_refresh_tokens_token`.
- Next action: continue FORK-03/T18 with asset mapping, direct read and subsystem failure. Reproduce Adport's skipped HTTP tests and review four full-suite failures before deployment. Use the native Adport accounts/API contract and the existing MarCom scope model.
- Independent follow-ups: G10 filtered exports for the existing analytics UX and G04 provider workflow readiness. When the first Ads and Sales assets are authorized, run G05/G06 immediately on the existing read adapters.
- External inputs: pilot tenant and allowed assets, scopes, server-side vault references and test window for Meta and Shopee first, then remaining sources. G11 needs authoritative revenue/settlement rules. G12 needs AGPL deployment approval and authorized Lazada and CRM assets. G15 needs separate exact write approvals. G16 needs a private environment and owner UAT.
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
