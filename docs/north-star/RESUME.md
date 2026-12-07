# Resume checkpoint — update each session

Checkpoint: 2026-12-07 (`f038569` on `main`), following V4.0 single-user product, V4.1 Connection Methods & Auth Profiles SaaS Hub (real brand SVG logos + Inter typography), and **first LIVE TikTok Business & Social Official MCP OAuth + multi-account auto-sync verification**.

- **Runtime state (active locally):** Unified product running on `http://localhost:3110` (Adport Cloud Portal, `MARCOM_INTERNAL_SINGLE_USER=1`) ↔ `http://127.0.0.1:4173/healthz` (MarCom Data Engine) via `npm.cmd run product:start` / `python -B scripts/start_product.py --portal-port 3110 --engine-port 4173`. Encrypted MCP credentials persisted in gitignored `apps/adport/apps/cloud/.marcom-vault/mcp-connections.enc.json` (AES-256-GCM; no tokens logged or committed).
- **Live verified capabilities (`f038569`):**
  - **TikTok Business Official MCP (`tt-ads-mcp-layer v4.0.0`):** OAuth 2.0 + S256 PKCE + DCR + RFC 8707 `resource` connected live (31 read-only tools, 8 discovered accounts, 7 enabled, 5 active with spend). Auto-synced last 30 days (`2026-11-08 → 2026-12-07`): `185,465,746 VND` spend, `5,241,876` impressions, `27,165` clicks (`0.52%` CTR), `2,632` conversions (`70,466 VND` CPA), 100 campaign rows — visible with `● Verified live` badge on `/dashboard/connections`, `/dashboard/marcom/campaigns`, and `/dashboard/marcom`.
  - **TikTok Social Official MCP:** OAuth 2.0 + S256 PKCE + DCR connected live (23 read-only tools, profile + 3 organic posts synced on Connections Hub, separated from paid Ads).
  - **Auto-sync engine:** Immediate auto-sync on OAuth/token connect + single-flight stale-while-revalidate periodic refresh (`15m/60m/6h/manual`) + automatic exponential-backoff retry on TikTok QPS `40100` + 365-day validation & `7D/30D/90D/Lifetime/Custom` presets.
- **Test evidence:** `npx vitest run test/v41-connection-center-mcp.test.tsx` (4/4 passed); full Cloud Vitest 1,207 passed / 155 files (4 pre-existing upstream env-domain/PDF-worker failures unrelated to MarCom); `tsc --noEmit` & `next build` (53 routes, 0 errors); live authenticated Chromium E2E across Connections, Campaigns, Overview (0 console/HTTP errors).
- **Goal transitions:** G01 & G14 remain `PASS`; **G05 moved `BLOCKED_EXTERNAL` → `REVIEW`** (live TikTok Business read verified; pending Owner reconciliation sign-off & durable DB persistence). Release gate remains **NO-GO**.
- **Blockers & Next READY tasks:**
  1. `V41-03` (BLOCKED on Owner credential): Connect **Meta Ads** via System User / User Access Token or Meta App ID + Secret (Meta blocks public DCR on `https://mcp.facebook.com/ads`).
  2. `V41-04` (READY): Persist live Official MCP daily/campaign metrics into MarCom Postgres `ad_metrics_daily` / `campaigns` (`source_type = 'verified_live'`) for historical daily trend charts and cross-platform Meta vs TikTok comparison.
  3. `V41-05` (READY): Display live TikTok Social Official MCP organic profile & posts directly on `/dashboard/marcom/social`.
  4. `SALES-01B` / `G06` / `G11` (BLOCKED_EXTERNAL): Provision live Shopee / TikTok Shop / KiotViet credentials and confirm settlement/source-of-truth policy.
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


