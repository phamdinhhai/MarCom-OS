# ADR-0008 — Product reporting and offline diagnostics

Accepted for local implementation on 2026-12-03.

Reuse Bootstrap for layout, Chart.js for visualization and the existing Supabase reporting views and RLS-protected reads for all product screens. The Overview uses the canonical CSV ledger for revenue and period KPIs. Its provider spend breakdown keeps provenance separate and selects records with the reporting currency and timezone. The Commerce screen separates provider orders and returns from canonical sales. Profitability uses the existing eligible paid-order rule and reports order coverage for each cost line. Multi-day KPIs retain the daily completeness rule.

Run Meta campaign/day Insights through the installed Adport provider as an operation-specific direct read. Use account and reporting-day checks for every response row, a bounded row count and a distinct campaign ID. Use the existing provider authorization checks without changing persistence or worker grants.

Use Claude Ads Core 3.0.0 from commit `660b53340df3a0fb58347d3b4ea5bd4feff3145b` as an optional offline diagnostics runtime. An operator supplies one tenant-scoped account and a reporting date range. MarCom maps persisted data to the upstream AccountSnapshot and exposes the upstream result. Leave waste and scores unknown where evidence is missing. This route neither calls a provider nor runs the upstream plugin or editor export.

The platform owner provisions authorization server-side. Integration Center shows the approved asset, discovery, test and bounded sync actions. Local disconnect applies to the MarCom connection. Provider-side OAuth revocation remains with the provider owner.
