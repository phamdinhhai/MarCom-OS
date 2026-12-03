# ADR-0006 — Provider evidence, scoped writes and optional BI

Date 2026-12-03. Accepted for implementation and disposable fixtures. The live release gate remains open.

Reuse the daily Ads table, Supabase RLS, worker login scopes and the Postgres ledger. A configured provider asset binds connection, account or shop, currency, timezone and origin. A worker derives origin from the leased scope. Writing as live additionally requires a verified read timestamp and a server-side credential reference. Report views preserve CSV, provider fixture and live as distinct origins. Providers use stable external IDs within the tenant, connection and asset. One provider asset per tenant and origin prevents duplicate ingestion through multiple connections.

Keep provider campaign metadata, orders, items and refunds as typed source evidence. Store item IDs, model IDs and quantities with order evidence. Preserve unknown source amounts and currency. Settlement evidence and the approved sales-source reconciliation policy are prerequisites to enter canonical revenue. CSV remains the recognized sales path in this sprint. A trade mirrored across CSV and a native provider contributes revenue once through CSV. Separate account-grain native dashboards preserve null measurements and separate platform conversion values.

Use bounded worker calls, the existing partition lease and the atomic provider finish function. One failed batch rolls back its output, checkpoint and success status. A replay may repeat a complete read without changing identical rows. Window bounds are completed calendar dates, with UTC timestamps for commerce update windows and account-local dates for Ads reports.

The existing Bootstrap product dashboard reads the SQL views. Metabase remains an optional private BI integration, with its own license and release gates. The local dashboard and CSV demo can run independently. [P0-003 evidence](../evidence/P0-003.md)
