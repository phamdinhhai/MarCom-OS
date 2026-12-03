# Current state — handoff snapshot

Last updated 2026-12-03, session P0-002. [Task board](TASKS.md) · [Session log](SESSION_LOG.md)

| Area | State |
|---|---|
| Workspace | Local Git `main` initialized without a remote or commit. Package manifest pins Adport 0.19.0, Meta module 0.19.0, Shopee SDK 2.15.0 and Bootstrap 5.3.8. |
| Database | Five Supabase migrations verified on Postgres 17.12. RLS, tenant foreign keys, scoped worker logins, SQL reports and a dashboard order view pass tests. |
| CSV fallback | HTTP preview/commit/replay works through PostgREST. Fixture and Imported CSV states are explicit. Dashboard reads the SQL views under a signed tenant session. |
| Ads | ADS-01A adapter contract passes account discovery, campaign retrieval and exact-day Meta Insights transport fixtures. ADS-01B needs an authorized Ads connection and live read. |
| Sales | SALES-01A adapter contract passes Shopee order/detail/return pagination and watermark fixtures. SALES-01B needs an authorized shop and settlement evidence. |
| Scheduler | JOB-01A passes contention, lease expiry, replay, rollback and checkpoint recovery. JOB-01B has an n8n specification but no approved internal instance. |
| BI | BI-01A local dashboard passes browser and tenant checks with Bootstrap. BI-01B private BI license, instance and scope remain open. |
| Release | NO-GO for live pilot. Provider access and the D10 security, QA, operational and approval gates are still open. |

## Next actions

1. AUTH-01B — record approved pilot tenant, asset references, granted read scopes, app-review status and vault references for Meta and Shopee.
2. ADS-01B / SALES-01B — run one bounded live account/campaign/report read and one bounded orders/returns read. Keep provider rows out of CSV reporting until source-specific writers are reconciled.
3. JOB-01B / BI-01B — connect approved internal n8n and private BI instances. Verify scheduler retries and BI cross-tenant denial in development.
4. DEMO-01B — reconcile an authorized export or live route in a private dashboard and record provenance/coverage.
5. Unblock SEC-01 and live-dependent P0s when prerequisites pass. VND and Asia/Ho_Chi_Minh are provisional defaults. Refund settlement, FX and cross-source source-of-truth policy remain owner decisions.
