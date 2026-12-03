# Resume checkpoint — update each session

Seed: 2026-12-03; last supplied report P0-004 `d7e90fc` on main. Actual repo state unknown after strategic pivot instruction. No local runtime inspection in this documentation pack. Do not assume this file overrides actual newer state.

- Current phase: L0 runtime evaluation complete; G02 REVIEW.
- Last verified: root `main` at `013feac`; Adport Cloud `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` boots at `http://127.0.0.1:3000` in ForkLab; MarCom dashboard at `http://127.0.0.1:4173`; VentaSync sign-in at `http://127.0.0.1:4182`. Nalarin clean Docker migration fails on `ix_refresh_tokens_token`.
- Next action: obtain upstream Adport security release or owner approval for the isolated `cross-spawn@7.1.0` override, then rerun T17 and browser-test the opt-in MarCom Analytics link with independent login/session to satisfy T18. Preserve P0-004 and existing DB.
- Next independent actions: G04 connection UX reuse, G10 existing analytics bridge; G05/G06 owner authorization in parallel.
- Known external blockers: provider assets/scopes/vault references, revenue policy, private deployment/n8n if used, license decisions, controlled test write approvals and UAT.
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
