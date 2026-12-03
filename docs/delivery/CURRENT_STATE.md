# Current state — handoff snapshot

Last updated 2026-12-03, session P0-005. [Task board](TASKS.md) · [Session log](SESSION_LOG.md)

| Area | State |
|---|---|
| Workspace | Local baseline `0cdad76` and P0-003 `677134f` on `main`, no remote. |
| Database | Seven Supabase migrations. Scoped provider assets, local activation/revoke, atomic writer, provenance-aware reports and worker fences tested on Postgres 17.12. |
| CSV fallback | HTTP preview/commit/replay through PostgREST. The original CSV report still reconciles 100m spend, 470m net revenue, 4.70× MER and 80m contribution. |
| Ads | Meta, Google Ads and TikTok Ads complete disposable fixture reads and durable persistence. Account and campaign discovery and daily Ads metrics display by origin. |
| Sales | Shopee, TikTok Shop and KiotViet complete disposable fixture reads and durable order/return evidence. Source totals are available for review. Settled provider revenue is unknown. |
| Scheduler | Scoped Node runner exercises claim, idempotent writes and checkpoint. Inactive n8n export prepared. Runtime scheduling and production endpoint await approval. |
| Product dashboard | Bootstrap and Chart.js Overview, scoped campaign explorer, filtered commerce orders/returns, P&L cost coverage and provider cards. Meta campaign/day direct metrics verified locally. Metabase is optional. |
| Marketing audit | Optional pinned Claude Ads offline diagnostics ran on a scoped account snapshot. Missing evidence leaves score and wasted spend unknown. CRM/n8n reference contract prepared. |
| Release | NO-GO. App access, eligible assets, bounded live reads, settlement, D10 security and owner approval remain open. |

## Next actions

1. AUTH-01B — record approved tenant, asset/scope grants, app review, vault references and rotation owners by operation. Provision the first pilot profile from secret storage. [Runbook](../engineering/RUNBOOK.md)
2. ADS-01B / SALES-01B — run bounded live Ads and order/return reads on authorized accounts. Confirm settlement/source-of-truth policy before promoting native commerce evidence into settled revenue.
3. JOB-01B — deploy the authenticated worker endpoint and verify the inactive workflow in an approved private n8n instance.
4. DEMO-01B / SEC-01 — verify the private product dashboard authorization and release gates with approved data. Evaluate optional Metabase separately.

VND and Asia/Ho_Chi_Minh remain provisional defaults. [Decision](../adr/0006-provider-evidence-and-optional-bi.md) · [Evidence](../evidence/P0-003.md)

Direct provider reads and historical sync use separate entry points. Provider order value, payment timestamp, net sales and settled revenue are presented separately. [Decision](../adr/0007-direct-provider-operations.md) · [Evidence](../evidence/P0-004.md)
