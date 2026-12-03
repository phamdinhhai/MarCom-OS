# Current state — handoff snapshot

Last updated 2026-12-03, session P0-006 / North Star L0. [Task board](TASKS.md) · [Session log](SESSION_LOG.md)

| Area | State |
|---|---|
| Workspace | Local `main` at `cae6ed4`, preserving P0-004/P0-005 history. No remote changes. |
| Database | Seven Supabase migrations. Scoped provider assets, local activation/revoke, atomic writer, provenance-aware reports and worker fences tested on Postgres 17.12. |
| CSV fallback | HTTP preview/commit/replay through PostgREST. The original CSV report still reconciles 100m spend, 470m net revenue, 4.70× MER and 80m contribution. |
| Ads | Meta, Google Ads and TikTok Ads complete disposable fixture reads and durable persistence. Account and campaign discovery and daily Ads metrics display by origin. |
| Sales | Shopee, TikTok Shop and KiotViet complete disposable fixture reads and durable order/return evidence. Source totals are available for review. Settled provider revenue is unknown. |
| Scheduler | Scoped Node runner exercises claim, idempotent writes and checkpoint. Inactive n8n export prepared. Runtime scheduling and production endpoint await approval. |
| Product dashboard | Bootstrap and Chart.js Overview, scoped campaign explorer, filtered commerce orders/returns, P&L cost coverage and provider cards. Meta campaign/day direct metrics verified locally. Metabase is optional. |
| Fork-first candidates | Adport Cloud `v0.19.1` boots and supports local authenticated navigation at `http://127.0.0.1:3000` in isolated ForkLab. Nalarin clean Docker migration fails before frontend startup. VentaSync Community sign-in serves at `http://127.0.0.1:4182`. |
| Bridge | Isolated Adport branch adds a server-configured, HTTPS-or-loopback-only link to MarCom Analytics. Unit coverage passes. Cross-subsystem browser and auth boundary test is still open. |
| Marketing audit | Optional pinned Claude Ads offline diagnostics ran on a scoped account snapshot. Missing evidence leaves score and wasted spend unknown. CRM/n8n reference contract prepared. |
| Release | NO-GO. G02 remains REVIEW because the original upstream audit had a critical transitive advisory, Nalarin is not runnable, and T18 cross-subsystem verification is open. Live provider access, settlement, D10 security and owner approval remain open. |

## Next actions

1. AUTH-01B — record approved tenant, asset/scope grants, app review, vault references and rotation owners by operation. Provision the first pilot profile from secret storage. [Runbook](../engineering/RUNBOOK.md)
2. ADS-01B / SALES-01B — run bounded live Ads and order/return reads on authorized accounts. Confirm settlement/source-of-truth policy before promoting native commerce evidence into settled revenue.
3. JOB-01B — deploy the authenticated worker endpoint and verify the inactive workflow in an approved private n8n instance.
4. DEMO-01B / SEC-01 — verify the private product dashboard authorization and release gates with approved data. Evaluate optional Metabase separately.
5. FORK-03 — obtain an upstream Adport release or owner-approved `cross-spawn` remediation, rerun T17 and test the opt-in MarCom link with separate authentication for T18. Keep the existing dashboard as fallback.

VND and Asia/Ho_Chi_Minh remain provisional defaults. [Decision](../adr/0006-provider-evidence-and-optional-bi.md) · [Evidence](../evidence/P0-003.md)

Direct provider reads and historical sync use separate entry points. Provider order value, payment timestamp, net sales and settled revenue are presented separately. [Decision](../adr/0007-direct-provider-operations.md) · [Evidence](../evidence/P0-004.md)
