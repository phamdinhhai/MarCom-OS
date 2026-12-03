# Session log — append only

## INIT-001 — 2026-12-03
- Scope: prepared repository-ready documentation from prior research and fast-track implementation plan.
- Decisions: adopt/adapt existing engines; one provider runtime per resource; internal BI; read-only pilot; live evidence required.
- Artifacts: AGENTS.md, docs tree, task board, ADRs and templates.
- Code/test: none; no runtime, app review or API permission verified.
- Next: BOOT-01, SRC-01, AUTH-01.

## New session template
Copy [SESSION_TEMPLATE](../templates/SESSION_TEMPLATE.md) below, append in chronological order. Do not delete prior entries. Never include secrets, full customer records or raw token responses.

## P0-001 — 2026-12-03

- Owner Codex. Inventory found docs only and no Git metadata. BOOT-01, SRC-01, DB-01, CSV-01 and DATA-01 reached DONE. JOB-01 is in REVIEW. AUTH-01, ADS-01, SALES-01, BI-01 and DEMO-01 are BLOCKED. [Task board](TASKS.md)
- Adopted Supabase, the Python standard CSV parser and the dbt account/day grouping pattern. Adport was smoke-tested in a temporary directory. Added four migrations, a CSV CLI, a test harness and fixture tests. [Source audit](../evidence/SRC-01.md) · [ADR-0004](../adr/0004-csv-fallback-contract.md)
- `& ./scripts/test-db.ps1` passed on Supabase Postgres 17.12. Both CLI dry-runs returned exit 2 for rejected fixture rows. SQL assertions covered replay, reporting, scoped database worker access and tenant isolation. [Test evidence](../evidence/P0-001-db-csv-reporting.md)
- The results use synthetic fixtures. The live provider, internal scheduler and private BI gates remain open. [Current state](CURRENT_STATE.md)
- Next, identify the approved read connections, n8n instance and private BI instance. Run bounded read spikes, scheduler integration and a private CSV demo when their dependencies clear.

## P0-002 — 2026-12-03

- Owner Codex. Initialized Git `main` locally with no remote. Split implementation, mapping and contract proof from authorization and live verification. Previous DONE rows are retained. [Task board](TASKS.md)
- Delivered loopback dashboard with eight screens and signed tenant access to Supabase SQL, CSV preview and commit. Completed BI-01A, CSV-01A and DEMO-01A. [ADR-0005](../adr/0005-local-dashboard-and-pilot-defaults.md)
- Adopted Adport Meta 0.19.0 and Shopee SDK 2.15.0 in thin read adapters. Local fixture contracts verified discovery, report, order/refund mapping and pagination. Completed the implementation portions ADS-01A and SALES-01A. [Source audit](../integrations/SOURCE_AUDIT.md)
- JOB-01A verified concurrent workers, lease expiry, retries and checkpoint recovery in database. JOB-01B awaits approved n8n workflow execution. [n8n specification](../../workflows/n8n/README.md)
- `npm.cmd test`, `& ./scripts/test-db.ps1` and `python -B scripts/local_dashboard.py --test --browser` passed. Provider, hosted gateway and private BI verification remain open. No production or remote Git changes. [Evidence](../evidence/P0-002.md)

## Local dashboard startup — 2026-12-03

- Started the interactive fixture stack with `python -B scripts/local_dashboard.py --port 4173` after a connection-refused report. Verified HTTP 200, fixture sign-in, and the reconciled Overview on port 4173. Documented the interactive terminal lifecycle. [Runbook](../engineering/RUNBOOK.md)

## P0-003 — 2026-12-03

- Baseline commit `0cdad76` created after regression, ignore-rule and high-signal secret checks. No remote was configured.
- Added six-provider persistence contract. Meta, Google, TikTok, Shopee, TikTok Shop and KiotViet fixtures run through scoped adapters, a leased worker and an atomic provider writer. Source provenance and unsettled commerce evidence remain separate from CSV revenue. [ADR-0006](../adr/0006-provider-evidence-and-optional-bi.md)
- The local dashboard now shows native provider Ads and commerce evidence, last successful sync, errors, authorization status and an operator-only fixture sync action. Metabase is optional.
- `npm.cmd test`, `& ./scripts/test-db.ps1`, `python -B scripts/local_dashboard.py --test --browser`, `node --test workflows/n8n/provider-read-sync.test.js` and `npm.cmd audit --omit=dev` were executed. No live API or production write was attempted. [Evidence](../evidence/P0-003.md)

## P0-004 — 2026-12-03

- Owner Codex. Added tenant-scoped Integration Center activation/revoke, secret-injected pilot profiles, direct Ads/commerce reads and a separate sync action using the existing worker. [ADR-0007](../adr/0007-direct-provider-operations.md)
- Added Meta campaign detail, Shopee shop/product/order reads, TikTok Shop authorized shop/order reads, reporting ranges, prior-period comparison and source-level product activity.
- `npm.cmd test`, `& ./scripts/test-db.ps1` and `python -B scripts/local_dashboard.py --test --browser` passed. Local fixture checks covered authorization, direct-read provenance and unchanged sync rows, disconnect, product activity and date filtering. [Evidence](../evidence/P0-004.md)
- Reviewed pinned upstream module paths. No dependency was added. Live provider APIs remain blocked pending operation-specific authorized assets. [Source audit](../integrations/SOURCE_AUDIT.md)
- Restarted the disposable dashboard at `http://127.0.0.1:4173` and verified HTTP 200. [Local runbook](../engineering/RUNBOOK.md)

## P0-005 — 2026-12-03

- Owner Codex. Started from P0-004 `d7e90fc` and retained screenshot commit `fb762c8`. Adopted Chart.js, Meta campaign/day Insights and optional pinned Claude Ads diagnostics. Kept the existing Bootstrap stack, schema, RLS and worker. [ADR-0008](../adr/0008-product-reporting-and-audit.md)
- Delivered Overview charts, campaign search/sort/pagination, commerce filters and details, P&L coverage, and provider connection cards. Prepared CRM/n8n reference envelope.
- Ran connector, workflow contract, disposable SQL, PostgREST/Chromium and offline diagnostics checks. Captured the full fixture dashboard. No approvals or live provider evidence were supplied. [Evidence](../evidence/P0-005.md)

## P0-006 / North Star L0 — 2026-12-03

- Verified actual workspace state: root `main` remains at `013feac`, North Star docs were untracked, and the existing MarCom dashboard answered HTTP 200 at `http://127.0.0.1:4173`.
- Cloned/ran Adport Cloud at `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` in isolated ForkLab with local Supabase. Playwright captured local sign-in and seven protected routes. Adport typecheck passed, focused navigation/OAuth/HTTP tests passed, and full build passed in an isolated branch.
- Adport original production audit found `cross-spawn@7.0.6` critical. An isolated adoption branch pins `7.1.0`, passes `pnpm audit --prod`, adds a server-configured MarCom Analytics link, and passes 27 focused tests. This is pending upstream/owner acceptance and does not change the main MarCom runtime yet.
- Nalarin Docker images built but clean migration failed on missing `ix_refresh_tokens_token`. VentaSync Community returned a local sign-in page on port 4182. No provider credentials, live reads, live writes or customer data were used.
- Root regression: `npm.cmd test`, n8n contract tests, `npm.cmd audit --omit=dev`, `scripts/test-db.ps1` and `scripts/local_dashboard.py --test --browser` passed. Evidence: [P0-006](../evidence/P0-006.md).
- Final bridge probe passed with the existing sanitized local Adport account: anonymous users do not see the MarCom link, authenticated users open the independent MarCom sign-in page, and no Adport cookie is sent to the analytics origin. The bridge still has no shared identity or asset mapping.
- Extended `scripts/test-db.ps1 -VerifyRestore` with a disposable backup/restore rehearsal. The restored database preserved the CSV reconciliation and tenant boundary. No existing database or production data was touched.
