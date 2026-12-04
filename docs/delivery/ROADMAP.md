# Roadmap — Internal North Star

Follow outcomes L0–L6 in the North Star roadmap. L0 evaluates entire upstream applications, L1 connects protected subsystems, L2 verifies the first authorized Ads and Sales pair, L3–L5 complete coverage, financial truth, attribution and approved operations, and L6 verifies private deployment and UAT. The legacy D1–D10 plan below records the fast-track baseline. ENS begins after INS acceptance and scope confirmation. [North Star roadmap](../north-star/09_LONG_PHASE_ROADMAP.md) · [Goal register](../north-star/GOAL_REGISTER.md)

Adport Cloud v0.19.1 leads the local selection. Keep the existing Analytics and Data Engine and six fixture paths available during acceptance. VentaSync is a conditional commerce subsystem. [ADR-0009](../adr/0009-fork-first-internal-product.md) · [P0-006 evidence](../evidence/P0-006.md)

## Legacy fast-track milestones

The first implementation session verified the local D1 database tasks and the CSV-to-SQL reporting path. The private D5 dashboard and live provider milestones remain subject to the gates below. [Current state](CURRENT_STATE.md)

P0-002 delivered the local D5 CSV path through PostgREST and a tenant-authorized browser dashboard. Fixture-backed Ads and Sales adapters and concurrent worker tests can proceed independently of permissions. Complete bounded provider live reads, private BI and n8n execution when approved environments are available. [Sprint evidence](../evidence/P0-002.md)

P0-003 extends the local dashboard to six fixture providers through an atomic worker and writer. Continue with explicit provider grants, bounded live-read comparison, settlement policy and approved scheduler deployment. Metabase is optional. [P0-003 evidence](../evidence/P0-003.md)

P0-004 adds scoped direct reads and a pilot profile contract to Integration Center. Run a bounded live read when the first approved asset is provisioned. Product activity and date comparison use existing SQL reporting. [P0-004 evidence](../evidence/P0-004.md)

P0-005 adds Overview charts, campaign and commerce exploration, P&L coverage, connection cards and optional offline diagnostics. First live pilot remains a bounded Meta Ads and Shopee read after approved profiles are provisioned. [P0-005 evidence](../evidence/P0-005.md)

P0-007 completes the runnable Commerce fixture slice. The existing page now exposes provider order line-item evidence, returns and product activity for Shopee, TikTok Shop and KiotViet, while preserving unsettled values as unknown. Owner setup and live-read prerequisites are consolidated in [OWNER_ACTIONS](../OWNER_ACTIONS.md). [P0-007 evidence](../evidence/P0-007.md)

D1–D10 are working days from actual kickoff, not promised dates. Assumes 2–3 engineers, existing infrastructure and authorized credentials. Permission approvals may take longer; no wait on blocked connector. W3–4 are expansion targets. Keep TASKS as authoritative status.

| Day | Stream A — integration | Stream B — data and product | Gate |
|---|---|---|---|
| D1 | SRC-01, AUTH-01; identify live Ads source | BOOT-01, DB-01, SALES-01; choose actual revenue source | Candidate access + schema selected |
| D2 | ADS-01 spike, fallback per provider | SALES-01 spike; JOB-01, BI-01 bootstrap | One ads and one sales route or CSV fallback |
| D3–4 | ADS-02 initial read sync | SALES-02 order sync; DATA-01 views; CSV-01 fallback | End-to-end raw → canonical → BI |
| D5 | Backfill, reconcile Ads | Reconcile revenue, MER and dashboard demo | Authorized report with explicit provenance |
| D6–7 | ADS-03 add other available providers | SALES-03 add second source, order dedup | More coverage if permissions available |
| D8 | QA-01 retry/refresh/replay | ATTR-01 basic evidence tracking, coverage | Reliable sync and data quality |
| D9 | SEC-01 tenant and token tests | QA-02 reconciliation, UAT, restore | Release candidate |
| D10 | Fix blockers, release read-only | OPS-01 runbook/handoff | Pilot go/no-go |
| W3 | Ads coverage, permissions | Shopee/TikTok Shop/POS, refund/fees, attribution | Marketing-to-revenue MVP |
| W4 | WRITE-01 gated pause/resume or budget | CONV-01 conversion upload, minimal UI | Verified operations only |
| Later | AI-01 Claude Ads, more providers | MMM, advanced commerce, external product | Separate release gates |

## Solo 5-day alternative
D1 choose one accessible Ads and one sales source + schema. D2 get bounded read or CSV. D3 normalize and sync with n8n. D4 Metabase dashboard + reconcile. D5 tenant/security/replay/backup check and demo. Defer multi-platform expansion, attribution, write-back and UI. If no live credentials, deliver CSV-only demo explicitly; do not call it a live pilot.

## Parallel work
Integration stream owns provider contracts and credential handling; data stream owns canonical schema, mapping, BI and reconciliation; third engineer if available handles security/QA/operations and permission tracking. Owner names TBD. Integrate through contracts and synthetic fixtures, not shared uncommitted files.
