# Session log — append only

## P0-020 — 2026-12-06

- Consolidated the adopted Adport Main Application into the authoritative MarCom-OS repository with `git subtree add --prefix=apps/adport`, preserving active fork history through root commit `28ee505`. ForkLab remains a rollback/reference workspace and was not deleted or reset.
- Imported source provenance: active fork `636d1cb6`, upstream pin `be2b4d0e`, Apache-2.0. No credentials, `.env`, `.git`, `node_modules` or generated artifacts were imported.
- Integrated verification: root `npm.cmd test` 22/22; root disposable browser/vertical test passed; imported workspace package build, `@adport/cloud` typecheck and production build passed. The migrated Cloud build generated 45 static pages including Connections, OAuth, MCP and native MarCom routes.
- Remaining: authenticated cross-application UAT, live provider verification, and worker/Connection Center operational slices. Subagent API retries remained unavailable due to `ENOTFOUND`; continue in direct execution mode.

## P0-024 — 2026-12-06

- Integrated Shopee order-status webhook code 3 at `6f23c20` through the existing event/attribution boundary: HMAC raw-body verification, replay window, tenant routing, idempotent deduplication and conflict denial. Local webhook suite 7/7, root suite 34/34, n8n 3/3 and browser/vertical fixture verification passed.
- Integrated official Meta Ads/TikTok Business/TikTok Social MCP profile readiness at `e5453cb`: canonical endpoint identity, profile-specific read allowlists, S256 PKCE plans and explicit external blockers. Live official MCP access remains unverified.
- Zalo evaluation rejected unofficial `zca-js` and deferred AGPL ZaloCRM service adoption; no source changes. QA identified role and TikTok Shop product parity defects, fixed and committed as `8035aa6`; root suite remains 34/34.
- Official Google Ads MCP adapter attempt was reverted (`9e89563`) after focused tests exposed unresolved schema/dispatch conflicts with the existing official Meta/TikTok MCP registry. Rework remains READY; no false completion recorded.

## P0-023 — 2026-12-06

- Integrated Shopee/TikTok Shop lifecycle/read parity at `af95a6a`: authorization URL, code exchange, scoped shop discovery, refresh rotation, error classification and TikTok Shop products using existing SDKs and local fixtures.
- Integrated approved MCP operations at `15d56d2`: endpoint registry, credential indirection, explicit read allowlist, account scope and worker daily-row mapper with route-level auth/origin/org checks.
- Authenticated QA started actual imported Adport and MarCom runtimes. Health, reporting scope and action denial paths passed; direct-read positive execution remains blocked because the disposable MarCom stack has no legitimate user-token issuance/export path and no interactive admin seed. No token forging or unauthorized credentials used.
- Root `npm.cmd test` passed 34/34; root browser/vertical passed. Added `wait_http` handling for transient `RemoteDisconnected`/socket `OSError` readiness flakes. Cloud typecheck/focused tests pass; production build still hits Windows Next worker exit `3221226505` during static generation.

## P0-022 — 2026-12-06

- Integrated Connection Center operational extension at `0d6bd04`: multi-connection/provenance aggregation, truthful future/live/fixture/revoked/expired states, corrected server profile field names, and guarded KiotViet fixture actions through `/api/marcom/connections/action`.
- Root `/reporting/connections` now returns a stable sanitized connection ID required by the guarded action bridge. The action route requires same-origin requests, mapped tenant scope, operator/editor read roles, owner/admin disconnect role and server-side direct-read credentials; unavailable dependencies remain explicit 503/403 states.
- Verification: root Node suite 30/30, root Chromium/vertical suite passed, Cloud focused Connection Center/MCP/analytics tests 39/39, Cloud typecheck and production build passed (46 routes). No live provider credentials or mutations were used.
- Remaining: provision a server-side MarCom direct-read session token and run authenticated two-runtime fixture UAT; live authorization and owner acceptance remain open.

## P0-021 — 2026-12-06

- Implemented the first post-monorepo Connection Center vertical slice. Root `/reporting/connections` uses constant-time bearer validation, strict mapped tenant scope and sanitized connection/asset/sync health. Imported Adport Commerce cards consume it server-side and render truthful readiness/health states without exposing credentials or adding fake mutation actions.
- Verification from `D:/AI-for-Enterprise/MarCom-OS`: `npm.cmd test` 22/22, disposable Chromium/vertical suite passed, Python syntax passed. Verification from `apps/adport`: bridge-focused Vitest 19/19, Cloud typecheck and production build passed.
- Wrong bearer and cross-tenant requests are denied with HTTP 403. Live authorization, live reads/sync and owner UAT remain open.

## P0-019 — 2026-12-06

- Implemented and integrated KiotViet read lifecycle parity in root commit `4883b48`, preserving the existing adapter contract while adding tenant-scoped readiness, branch discovery/selection, Test Connection, bounded products, single-invoice lookup, strict branch filtering and revoke/expiry enforcement.
- Verification: `npm.cmd test` passed 20/20. `python -u -B scripts/local_dashboard.py --test` passed disposable provider jobs, attribution, dashboard screens, direct reads, activation/role/tenant denial and disconnect checks.
- Evidence is fixture-backed only. Live KiotViet retailer credentials, approved branch access, vault enrollment and live read/sync verification remain blocked. Release remains NO-GO.
- Next: integrate durable worker cursor/error classification and active Adport Connection Center health bridge when subagent service/API availability returns; do not duplicate existing MCP HTTP fixture.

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

- Started from root `main` at `013feac` with the North Star pack untracked. The existing MarCom dashboard returned HTTP 200 at `http://127.0.0.1:4173`.
- Reused the isolated Adport Cloud clone at `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8`. Playwright captured local sign-in and protected routes. Typecheck and focused navigation and OAuth tests passed. The optional upstream HTTP tests skipped. The isolated fork build passed.
- The original production audit found a critical advisory for `cross-spawn@7.0.6`. The isolated fork pins `7.1.0`, reports zero known vulnerabilities from the production audit, and passes 28 focused tests for navigation and OAuth. Full-suite findings remain open.
- Nalarin Docker images built but clean migration failed on missing `ix_refresh_tokens_token`. VentaSync Community returned a local sign-in page on port 4182. No provider credentials, live reads, live writes or customer data were used.
- Root regression: `npm.cmd test`, n8n contract tests, `npm.cmd audit --omit=dev`, `scripts/test-db.ps1` and `scripts/local_dashboard.py --test --browser` passed. Evidence: [P0-006](../evidence/P0-006.md).
- Final bridge probe passed with the existing sanitized local Adport account: anonymous users do not see the MarCom link, authenticated users open the independent MarCom sign-in page, and no Adport cookie is sent to the analytics origin. The bridge still has no shared identity or asset mapping.
- Extended `scripts/test-db.ps1 -VerifyRestore` with a disposable backup/restore rehearsal. The restored database preserved the CSV reconciliation and tenant boundary. No existing database or production data was touched.

## North Star G10 — 2026-12-04

- UI-01E delivered the Summary CSV in Overview and Profitability. It reuses the current SQL period reporting path and server session, preserves null metrics, and carries the selected and optional previous period. Chromium downloaded both views. HTTP tests verified viewer and operator export, anonymous and tenant denial, and exact reconciliation. [Evidence](../evidence/P0-006.md)
- During cleanup, an earlier interactive fixture container pair was removed and the local dashboard was restarted on port 4173. The fixture database was disposable, and the restarted fixture passed sign-in and Summary CSV verification. No project or upstream database was removed.

## North Star G03/G04 — 2026-12-04

- Adport fork `b03672dd` added native `/dashboard/marcom`. It checks the public MarCom `reporting-v1` health contract from the Adport server, renders workspace and separate-session facts, and exposes explicit not-configured/unavailable/ready states. Chromium passed the ready path with no browser credential forwarding. Direct tenant/asset reporting remains pending.
- Extended the native route to server-side reporting reads through `/reporting/summary`. Fork `582acb39` and root `76b787c` delivered the slice. A fixture tenant mapping displayed KPI, comparison, trend, advertising breakdown, revenue breakdown and provenance in Chromium. No browser token or cookie was forwarded. Live organization mapping remains owner-controlled.
- Added native read-only Marketing Audit execution through `/reporting/audit` in fork `dc2d49c4`. The route reuses the existing Claude Ads runner and preserves insufficient-data output. Unit, build and root fixture regression passed. No live provider audit is claimed.
- P0-007 Commerce functional coverage — 2026-12-04: Added migration `20261204000100_commerce_order_detail.sql` to project persisted provider `items` into the existing tenant-scoped Commerce detail view. The dashboard renders line-item evidence while preserving reported order value, payment evidence, net sales and unknown settled amount. Added browser and HTTP assertions for Commerce order, return/refund and product workflows across Shopee, TikTok Shop and KiotViet fixtures. Added `docs/OWNER_ACTIONS.md` with credential-free provider setup and bounded live-read actions. `python -u -B scripts/local_dashboard.py --test --browser` passed the disposable CSV, worker, PostgREST, Chromium and tenant-isolation suite. No live credentials or provider writes were used. [Evidence](../evidence/P0-007.md)
- P0-008 Attribution contract — 2026-12-04: Added `packages/attribution/contract.js` and contract tests for source-scoped v1 event validation, replay deduplication, conflicting duplicate rejection, exact order-reference allocation and explicit unattributed revenue. `npm.cmd test` passed 14 tests. Live CRM/n8n ingestion and matched-path evidence remain open. [Evidence](../evidence/P0-008.md)
- P0-009 Adport Commerce integration — 2026-12-05: Added the scoped `/reporting/commerce` contract in MarCom and native `/dashboard/marcom/commerce` plus sidebar navigation in Adport fork `3c5bcbba`. Reused existing Commerce reporting views, Adport shell and server-side tenant mapping. Adport focused bridge tests (16), typecheck and production build passed. Docker Desktop was unavailable for the cross-application fixture browser run, so FORK-04 remains REVIEW. [Evidence](../evidence/P0-009.md)
- P0-010 Durable attribution runtime — 2026-12-05: Added `attribution_events`, `attribution_results`, `v_attribution_summary`, scoped `ingest_attribution_events` and `/attribution/events` plus `/reporting/attribution`. Exact replay and conflicting replay SQL assertions were added. Docker Desktop was unavailable, so database execution remains REVIEW. [Evidence](../evidence/P0-010.md)
- P0-011 Native Attribution dashboard — 2026-12-05: Adport fork `69c7b74e` adds `/dashboard/marcom/attribution`, a sidebar entry and a server-side mapped summary bridge. Focused tests reached 17 passing and typecheck passed. Browser verification remains pending Docker. [Evidence](../evidence/P0-011.md)
- Verification continuation — 2026-12-05: Docker restored. `& ./scripts/test-db.ps1` passed 9 migrations, 5 SQL test files, attribution insert/replay/conflict checks, provider persistence, tenant isolation, worker concurrency and CSV reconciliation. `python -u -B scripts/local_dashboard.py --test --browser` passed the existing fixture browser and HTTP suite. Adport build passed with native Commerce and Attribution routes. Cross-application Adport browser UAT remains open.
- P0-012 Attribution execution — 2026-12-05: Added `packages/attribution/runner.js`, worker-scoped input/result functions and fixture orchestration. The full event → leased job → exact match → atomic results path passed with balanced allocation and rollback coverage. `npm.cmd test` passed 16 tests, `scripts/test-db.ps1` passed 9 migrations and `local_dashboard.py --test --browser` passed. [Evidence](../evidence/P0-012.md)
- FORK-06 reproducibility — 2026-12-05: Generated eight patch files from upstream Adport `be2b4d0e37a...` to fork commit `69c7b74e` and added `ADPORT_FORK_MANIFEST.md` with clean checkout, startup, shutdown and secret-handling instructions. No dedicated remote or visibility change was made.
- FORK-07 clean reconstruction — 2026-12-05: Applied all eight patches to upstream Adport v0.19.1 in a fresh checkout. Tracked tree matched the working fork exactly at 1,654 files, frozen install passed, 19 workspace builds passed, typecheck and production build passed, and `http://127.0.0.1:3110/` returned HTTP 200. Authenticated UAT remains separate. [Evidence](../evidence/P0-013.md)
- Integrated runtime verification — 2026-12-05: Added `--keep` lifecycle support to the existing fixture runner. Root disposable runtime retained successfully and passed attribution, HTTP and Chromium regression. The combined run with explicit reporting variables still loses PostgREST before readiness. Kept FORK-04/FORK-05 REVIEW and recorded the concrete orchestration defect in P0-013.
- 2026-12-05 P0-014: Ran authenticated Chromium against reconstructed Adport `69c7b74e` and MarCom Analytics simultaneously. Separate hostnames preserved cookie isolation and enabled server-side tenant mapping. Verified Overview, native Analytics, Commerce, Attribution, Marketing Audit, Connections and Accounts with fixture provenance. Analytics showed 100m spend, 470m net revenue, 4.70x MER and 80m contribution. Commerce showed orders, returns, products and unknown settled revenue. Attribution showed 470m allocated and 2m unattributed. Upstream Reports returned HTTP 500 with no connected ad accounts. Evidence: [P0-014](../evidence/P0-014.md), screenshots under `../evidence/P0-014-screens/`. No live provider or owner UAT claimed.
- 2026-12-05 P0-015: Reviewed all P0-014 screenshots and confirmed they were not valid positive product evidence. Root causes were an invalid 28-character PostgREST JWT secret and missing Windows sharp libvips DLLs in standalone output. Fork `177ef872` updated the upstream prepare script, rebuilt successfully, loaded CSS/public assets, and passed browser console/HTTP integrity checks. Reports no-account state rendered `No connected ad platforms`. Positive mapped reporting remains pending one captured token/mapping run. [Evidence](../evidence/P0-015.md)
- 2026-12-05 P0-015 continuation: Re-ran one kept fixture process with a valid JWT secret and aligned reporting token. Styled authenticated Adport screens verified Analytics 100m spend, 470m net revenue, 4.70x MER, 80m contribution, Commerce orders/returns/products and unknown settled revenue, Attribution 470m allocated plus 2m unattributed. Reports no-account state rendered `No connected ad platforms`. Full journey had zero console errors and zero failed HTTP responses. Positive fixture evidence is in `docs/evidence/P0-015-positive-*.png`. Live verification and owner UAT remain open.
- 2026-12-05 P0-016: Adopted native Adport connection management and exposed configuration-required states for Google Ads, Meta Ads and TikTok Ads. Added a thin Commerce provider catalog for existing Shopee, TikTok Shop and KiotViet SDK-backed server profiles. Typecheck, production build and authenticated browser verification passed. No credentials or live connections were used. Evidence: [P0-016](../evidence/P0-016.md).
- 2026-12-05 P0-017: Ran the existing full fixture browser and HTTP lifecycle. Six provider fixture displays, direct reads, pending activation, manual sync gates, CSV reconciliation, role denial, tenant isolation and local disconnect passed. Added a link from Commerce connection cards to the existing Commerce operations route. No live authorization claimed. Evidence: [P0-017](../evidence/P0-017.md).
- 2026-12-06 P0-018: Implemented official SDK-backed deterministic read-only MCP client in Adport fork `e2ba7d05`. Local fixture verified handshake, tool discovery, allowlisted `accounts_list` call and rejection of write tools. Typecheck passed. No live provider MCP endpoint or credentials used. Evidence: [P0-018](../evidence/P0-018.md).
- 2026-12-07 Meta/TikTok priority wave: integrated Meta Ads extended read parity (ad sets/ads, Pages/Instagram reads, token inspection/exchange, Graph error classification and signed webhook normalization) at `b8305ed`, Meta Pages/Instagram contract at `e628c78`, TikTok Ads campaign/ad group/ad daily parity and `platformValue` extraction at `4709fa3`, and bounded TikTok Social/Organic Display API v2 contract with S256 PKCE and signed webhook verification at `68764b0`. All are read-only, server-side credential-bound and fixture-verified; live provider status remains BLOCKED_EXTERNAL.
- Verification 2026-12-07: root `npm test` passed 69/69; connector suite includes Meta/TikTok Ads and Social contracts. Cloud focused connectivity suite passed 105/105 across OAuth, MCP, Connection Center and account selection. Fixed the Cloud empty-state fixture to use onboarding variant at `34f7405`; protected untracked artifacts remain untouched. Cloud production build remains an environmental Windows Next worker blocker (`3221226505`); no live credentials, writes or owner UAT were used.
- Product hardening 2026-12-07: integrated `1af3466` (null-safe reporting aggregation, empty-date validation, bounded provider error categories), `5b092be` (bearer-authenticated attribution ingestion without browser Origin, while preserving CSRF for cookie routes), `4651496` (camelCase pilot profile validation and non-secret diagnostics), `0234456` (preserve attribution route ordering), `7874cdf` (TikTok monetary `platformValue` semantics), and `a7ac451` (Adport MarCom loading/timeout/truthful unavailable and empty states). Verified Python suite 19/19, root Node suite 70/70, n8n 3/3, Cloud focused 131/131, disposable Chromium/backend journey pass, Cloud typecheck pass and production build pass with 48 pages. A readiness commit was rejected/reverted after an unsafe merge conflict; no partial readiness code remains integrated.
- Final validation rerun 2026-12-07: Python 19/19, root Node 70/70, n8n 3/3, Cloud focused 131/131, Cloud typecheck and production build pass. No live provider credentials, live writes, or production changes were used; protected untracked artifacts remain untouched.
- Meta/TikTok OAuth verification route 2026-12-07: integrated `POST /api/connections/[provider]/verify` (`apps/adport/apps/cloud/app/api/connections/[provider]/verify/route.ts`), server helper (`lib/cloud/oauth-connection-verify.ts`), and 7 deterministic route tests (`test/oauth-connection-verify-route.test.ts`) into authoritative `apps/adport`. Enforces Meta/TikTok provider allowlist, same-origin, strict payload size/schema, session organization binding, owner/admin/member role + `tools:read` scope, rate limiting, fail-closed missing/revoked/pending/expired checks, encrypted server-side credential lookup, account re-discovery, sanitized error recording and audit logging. Verified Cloud focused 138/138, Cloud typecheck and production build (48 static pages, route registered), Python 19/19, root Node 70/70 and n8n 3/3. No live credentials or writes used.
- Unified single-workspace consolidation & runtime verification 2026-12-07: wired Meta/TikTok `Verify connection` action in `provider-connections.tsx` and added `McpProviderCatalog` (`mcp-provider-catalog.tsx`) to `/dashboard/connections`, added unified single-command launcher `scripts/start_product.py` (`npm run product:start`), documented missing bridge/registry env vars in `apps/adport/apps/cloud/.env.example`, removed stale `adport-local` ForkLab git remote, and updated `docs/engineering/RUNBOOK.md`. Verified Cloud focused tests (41/41 on Connection Center/MCP/verify), Cloud typecheck/build (48 static pages), and authenticated Chromium E2E across `http://localhost:3110/login` -> `/dashboard/connections` (Meta/TikTok/MCP/Commerce fixture active/Zalo) -> `/dashboard/marcom` (`100.000.000 ₫` spend, `470.000.000 ₫` net revenue, `4.70×` MER, `80.000.000 ₫` contribution) -> `/dashboard/marcom/commerce` (`500.000.000 ₫` reported/paid, `470.000.000 ₫` net) -> `/dashboard/marcom/attribution` (`fixture-attribution-run`) with 0 console/HTTP errors. No live provider credentials used; release remains NO-GO pending live authorization.
