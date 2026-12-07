# Current state — handoff snapshot

## 2026-12-05 P0-014 integrated browser verification

- Authenticated Chromium ran against reconstructed Adport `69c7b74e` at `http://localhost:3110` while MarCom Analytics ran at `http://127.0.0.1:4173`.
- Native Analytics rendered mapped fixture reporting with spend 100m VND, net revenue 470m VND, MER 4.70x and contribution profit 80m VND.
- Native Commerce rendered provider orders, line items, returns, products and separated reported, paid, net and unknown settled revenue.
- Native Attribution rendered `fixture-attribution-run` with 470m allocated and 2m unattributed VND.
- Connections and Accounts rendered explicit empty/configuration states. The upstream `/dashboard/reports` route returned HTTP 500 with no connected ad account and remains an open defect.
- Evidence: [P0-014](../evidence/P0-014.md) and screenshots in `../evidence/P0-014-screens/`. This is automated browser verification with fixture data, not owner UAT or live verification.

## 2026-12-05 P0-015 frontend runtime recovery

- P0-014 screenshots were correctly classified as failed positive evidence. A short JWT secret caused PostgREST to exit, and the Windows standalone image runtime lacked libvips DLLs for sharp.
- Fork `177ef872` updates the upstream standalone preparation script to copy the complete Windows sharp package. Login and authenticated native routes now render the styled Adport shell with CSS, fonts and icons.
- The no-account Reports workflow now renders Adport's native `No connected ad platforms` state instead of an Internal Server Error. A single kept fixture process also verified positive Analytics, Commerce and Attribution values with styled screens and zero browser errors.
- Evidence: [P0-015](../evidence/P0-015.md), login and authenticated screenshots under `../evidence/P0-015-*.png`. Release remains NO-GO.

## 2026-12-05 P0-016 Connection Center catalog

- Fork `0041e85d` reuses native Adport connection management and surfaces Google Ads, Meta Ads and TikTok Ads when their OAuth applications are not configured. Each shows `Configuration required` and exact server-side field names without exposing values.
- Added Commerce catalog cards for Shopee, TikTok Shop and KiotViet using the existing MarCom SDK-backed server profile path. Cards show required profile fields, supported reads and vault guidance.
- Typecheck, production build and authenticated styled browser verification passed. Evidence: [P0-016](../evidence/P0-016.md) and `../evidence/P0-016-connections.png`.
- Live provider authorization remains blocked on owner credentials, app approval, scopes and asset grants. Release remains NO-GO.

## 2026-12-05 P0-017 connectivity fixture lifecycle

- Existing provider operation runners, SDK adapters, worker ledger and fixture transports passed the full root browser/HTTP lifecycle. Commerce cards now link to the existing Commerce operations route.
- `npm.cmd test` passed 16 tests. `python -u -B scripts/local_dashboard.py --test --browser` passed fixture persistence, six provider displays, direct reads, sync gates, CSV reconciliation and tenant isolation.
- Evidence: [P0-017](../evidence/P0-017.md). Live credentials, app approval and owner asset grants remain external blockers.

## 2026-12-06 P0-018 deterministic MCP client

- Fork `e2ba7d05` adopts `@modelcontextprotocol/client` 2.4.0 and implements a server-side read-only MCP client with transport validation, handshake, discovery, allowlist, deterministic calls and close lifecycle.
- Two local MCP fixture tests pass. No LLM, provider credential or live endpoint is required for deterministic calls.
- Evidence: [P0-018](../evidence/P0-018.md). Next implementation is Connection Center test action and MCP-to-worker scope mapping.

## 2026-12-06 Monorepo consolidation verification

- Active Adport source was imported with history into `apps/adport` by root commit `28ee505`; `D:/AI-for-Enterprise/MarCom-OS` is now the authoritative development repository. ForkLab `adport-marcom` remains an unchanged rollback/reference checkout at `636d1cb6`.
- Provenance is preserved in [ADPORT_FORK_MANIFEST](../integrations/ADPORT_FORK_MANIFEST.md): upstream `be2b4d0e`, Apache-2.0, patch series and imported source commit are recorded. No `.git`, credentials, `.env`, `node_modules` or generated build output was imported.
- Verification from the actual integrated source: `npm.cmd test` passed 22/22; `python -u -B scripts/local_dashboard.py --test --browser` passed; imported Adport package build, Cloud typecheck and Cloud production build passed from `apps/adport`.
- Runtime boundaries remain separate: the imported Adport application and the root MarCom Data Engine use independent manifests, dependency trees, authentication and runtime services. Authenticated cross-application UAT and live provider verification remain open.

## 2026-12-06 V3 connectivity wave

- Shopee Order Status Push webhook is integrated at root commit `6f23c20`: raw-body HMAC verification, bounded replay window, fail-closed shop routing, tenant/connection mapping, idempotent replay deduplication and conflicting replay rejection through the existing attribution ingestion boundary. Local webhook tests, root 34-test suite, n8n tests and browser/vertical fixture suite pass.
- Official Meta Ads, TikTok Business and TikTok Social MCP profiles are represented in the existing approved registry at `e5453cb` with canonical endpoint identity, provider-specific read allowlists, S256 PKCE planning and explicit `BLOCKED_EXTERNAL` readiness. No live official MCP claim.
- Zalo local audit disposition: `zca-js` rejected for unofficial browser/cookie/reverse-engineered personal-account transport; ZaloCRM deferred/blocked for AGPL-3.0 obligations, same unofficial transport dependency and missing approved official OA boundary. No source adoption.
- QA found and root commit `8035aa6` fixed the Adport `member` role mismatch and TikTok Shop product operation/fixture parity. Root `npm.cmd test` remains 34/34.
- Official Google Ads MCP adapter attempt was reverted because its merge with the existing Meta/TikTok MCP registry produced failing focused tests; it remains a READY rework task, not an implemented capability. Cloud production build remains unstable at Windows Next static generation exit `3221226505`.

## 2026-12-06 Commerce lifecycle and MCP operations

- Root commit `af95a6a` extends existing Shopee and TikTok Shop adapters with server-side authorization URL/code exchange, scoped refresh-token rotation, bounded shop discovery, endpoint validation, API error classification and TikTok Shop product reads. Existing adapter/worker contracts remain compatible.
- Root commit `15d56d2` adds the approved MCP operational boundary in imported Adport: fail-closed endpoint registry, server-side credential indirection, explicit read tool allowlist, account scope filtering, deterministic daily-row mapping and tenant/role/origin checks.
- Fixture verification: root `npm.cmd test` passed 34/34; root Chromium/vertical suite passed. Commerce lifecycle tests use deterministic local SDK transports only; MCP tests use local HTTP/InMemory fixtures only. No live credentials or provider writes were used.
- QA verified two-runtime fixture startup, health, wrong-bearer/wrong-tenant and action denial paths. Authenticated direct-read action remains blocked because disposable infrastructure has no legitimate token issuance/export path; no JWT was forged. Cloud production build remains environmentally unstable at Windows Next static generation exit `3221226505` after compile/typecheck.

## 2026-12-06 Connection Center health bridge

- Root `apps/web/server.py` now exposes a server-to-server read-only `/reporting/connections` contract using the existing bearer token and mapped tenant scope. The payload contains sanitized stable connection IDs, provider status, expiry/revocation, scopes, assets and sync health; credentials and `auth_ref` are never returned.
- Imported Adport Connection Center now aggregates multiple Commerce connections/assets per provider and renders accurate provenance states. KiotViet fixture assets have guarded server-side actions for discovery, Test Connection, products, orders, invoice lookup and admin disconnect; missing direct-read credentials or unsupported states show explicit unavailable messaging rather than fake actions.
- Verification: root Python syntax, Node 30/30, disposable browser/vertical suite, Cloud focused tests 39/39, Cloud typecheck and production build passed. Wrong bearer and cross-tenant bridge requests return 403.
- This remains local/fixture verification. Live provider authorization, direct live reads, synchronization reconciliation and owner UAT remain open; release remains NO-GO.

- Root `apps/web/server.py` now exposes a server-to-server read-only `/reporting/connections` contract using the existing bearer token and mapped tenant scope. The payload contains sanitized provider status, expiry/revocation, scopes, assets and sync health; credentials and `auth_ref` are never returned.
- Imported Adport Connection Center now consumes the bridge server-side and renders accurate Commerce states: `Configuration required`, `Active · Provider fixture`, `Active · Verified live`, `Expired`, `Revoked` and `Sync error`. No unsupported mutation button was added.
- Verification: root Python syntax, Node 22/22, disposable browser/vertical suite, Cloud bridge tests 19/19, Cloud typecheck and production build passed. Wrong bearer and cross-tenant bridge requests return 403.
- This remains local/fixture verification. Live provider authorization, direct live reads, synchronization reconciliation and owner UAT remain open; release remains NO-GO.

## 2026-12-06 KiotViet read lifecycle parity

- Root commit `4883b48` extends the existing KiotViet adapter and direct-read boundary with tenant-scoped readiness, pending/expired/revoked states, bounded branch discovery, branch selection, Test Connection, bounded product reads, single-invoice lookup and revoke enforcement.
- Single-invoice reads reject cross-branch invoices; product inventory is filtered to the authorized branch. SDK authentication failures map to permission (`42501`) and throttling maps to `rate_limit` without exposing provider response bodies.
- Verification: `npm.cmd test` passed 20/20; `python -u -B scripts/local_dashboard.py --test` passed disposable CSV, six-provider fixture jobs, attribution, eight dashboard screens, direct reads, pending activation, tenant/role denial and disconnect checks.
- This is fixture-backed local verification only. Live KiotViet retailer credentials, approved branch authorization, vault enrollment, live reads and live synchronization remain blocked externally; release remains NO-GO.

Last updated 2026-12-07, Meta/TikTok priority connectivity wave. [Task board](TASKS.md) · [Session log](SESSION_LOG.md)

| Area | State |
|---|---|
| Workspace | Local implementation checkpoint `22368aa` on `main`, preserving P0-004/P0-005 history. |
| Database | Seven Supabase migrations. Scoped provider assets, local activation/revoke, atomic writer, provenance-aware reports, worker fences and disposable `pg_dump`/`pg_restore` rehearsal tested on Postgres 17.12. |
| CSV fallback | HTTP preview/commit/replay through PostgREST. The original CSV report still reconciles 100m spend, 470m net revenue, 4.70× MER and 80m contribution. |
| Ads | Meta, Google Ads and TikTok Ads complete disposable fixture reads and durable persistence. Account and campaign discovery and daily Ads metrics display by origin. |
| Sales | Shopee, TikTok Shop and KiotViet complete disposable fixture reads and durable order/return evidence. Source totals are available for review. Settled provider revenue is unknown. |
| Scheduler | Scoped Node runner exercises claim, idempotent writes and checkpoint. Inactive n8n export prepared. Runtime scheduling and production endpoint await approval. |
| Product dashboard | Bootstrap and Chart.js Overview, scoped campaign explorer, filtered commerce orders/returns, P&L cost coverage and provider cards. Overview and Profitability export the scoped period Summary CSV. Meta campaign/day direct metrics verified locally. Metabase is optional. |
| Fork-first candidates | Adport Cloud `v0.19.1` boots and supports local authenticated navigation at `http://127.0.0.1:3000` in isolated ForkLab. Nalarin clean Docker migration fails before frontend startup. VentaSync Community sign-in serves at `http://127.0.0.1:4182`. |
| Bridge | Adport fork `b03672dd` adds native `/dashboard/marcom` reporting. Fixture mapping displays KPI, comparison, trend, channel breakdown and provenance. Health and bridge diagnostics remain secondary. Live tenant mapping and direct live reporting remain open. |
| Marketing audit | Native MarCom page exposes server-side Claude Ads audit execution and keeps insufficient-data states explicit. Live provider audit and score remain unverified. |
| Release | NO-GO. G02 remains REVIEW with full-suite findings, private runtime verification and parts of T18 open. Live provider access, settlement, approved operations and owner UAT remain open. |

## Next actions

1. AUTH-01B — record approved tenant, asset/scope grants, app review, vault references and rotation owners by operation. Provision the first pilot profile from secret storage. [Runbook](../engineering/RUNBOOK.md)
2. ADS-01B / SALES-01B — run bounded live Ads and order/return reads on authorized accounts. Confirm settlement/source-of-truth policy before promoting native commerce evidence into settled revenue.
3. JOB-01B — deploy the authenticated worker endpoint and verify the inactive workflow in an approved private n8n instance.
4. DEMO-01B / SEC-01 — verify the private product dashboard authorization and release gates with approved data. Evaluate optional Metabase separately.
5. FORK-03 — continue T18 through approved asset mapping, direct read and subsystem failure. The local fork audit and protected link are verified. Keep the existing dashboard available as the fallback.

VND and Asia/Ho_Chi_Minh remain provisional defaults. [Decision](../adr/0006-provider-evidence-and-optional-bi.md) · [Evidence](../evidence/P0-003.md)

## 2026-12-04 P0-007 checkpoint

- Commerce fixture workflow is browser-verified for provider orders, line-item evidence, returns/refunds, product activity, source provenance and unknown settled values. The new migration only adds `items` to the existing RLS-protected detail view.
- `docs/OWNER_ACTIONS.md` consolidates owner configuration and bounded live-read actions for all six core providers without secrets.
- Tests passed: `npm.cmd test` (14, including attribution contracts), n8n contract tests (3), and `python -u -B scripts/local_dashboard.py --test --browser` including PostgREST, worker, Chromium, role and tenant isolation.
- G09 and live portions of G04 remain blocked or partial because no authorized provider assets, scopes or vault references are available. Release remains NO-GO.

Adport fork `3c5bcbba` now includes the native Commerce route and sidebar link. Root fixture/reporting verification passed after Docker recovery. Keep FORK-04 REVIEW until authenticated cross-application Adport UAT is rerun.

Attribution runtime persistence is implemented in migration `20261205000100_attribution_events.sql` with scoped ingestion and summary reporting. `scripts/test-db.ps1` passed the new insert/replay/conflict assertions and all existing SQL/worker regressions. Live CRM/n8n matching and browser UAT remain open.

Next executable action: connect the validated attribution contract to an approved CRM/n8n event source when owner authorization is available, or run the bounded Meta and Shopee live-read workflow from `docs/OWNER_ACTIONS.md` immediately when provider credentials arrive.

Attribution contract slice completed in P0-008. Event validation, replay deduplication, exact source-order matching and unattributed revenue are covered by 14 passing Node tests. The contract is not an active CRM/n8n ingestion route and does not satisfy the live G13 gate.

Adport fork `69c7b74e` now includes a native Attribution dashboard that consumes the server-side summary contract. Focused bridge tests, typecheck, production build and root SQL/fixture verification pass. Authenticated Adport UAT remains open.

Attribution execution is now fixture-verified in P0-012. The existing worker ledger claims an attribution partition, runs exact-reference matching and persists balanced results atomically. Next attribution gate is live CRM/n8n evidence and owner policy.

Adport fork reproducibility is documented in `docs/integrations/ADPORT_FORK_MANIFEST.md` with upstream pin `be2b4d0e37a...`, fork commit `69c7b74e` and eight applyable patches. No dedicated remote was created because owner authorization is still required.

Clean reconstruction P0-013 passed. The patched upstream checkout matched the fork tracked tree, dependency builds and typecheck passed, production routes were generated and the app returned HTTP 200 on port 3110. Root fixture Chromium passes. The combined explicit-mapping run currently loses its disposable PostgREST container before readiness, so authenticated Adport UAT remains open with a concrete orchestration defect.

Direct provider reads and historical sync use separate entry points. Provider order value, payment timestamp, net sales and settled revenue are presented separately. [Decision](../adr/0007-direct-provider-operations.md) · [Evidence](../evidence/P0-004.md)
