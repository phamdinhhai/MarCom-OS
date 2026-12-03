# Test and release gates

| ID | Test | Expected evidence |
|---|---|---|
| T01 | Upstream build/install at pin | command, exit status, version; no credentials exposed |
| T02 | Auth + account discovery | sanitized live read, scopes, correct account; refresh/revoke separate test |
| T03 | Pagination + incremental sync | fixture multiple pages; cursor only advances on committed write |
| T04 | Retry/replay | inject timeout, 429 and failure; no duplicate rows; no retry on permission error |
| T05 | Ads reconciliation | same account/day/currency/attribution query; spend and metrics match or explained delta |
| T06 | Commerce reconciliation | count/orders/status/refund/actual revenue match eligible records |
| T07 | Dedup / profit / MER | BR-01–09 cases incl duplicated cross-source order, missing COGS, zero spend |
| T08 | Tenant isolation | tenant A cannot read/update/export B; worker and BI negative cases |
| T09 | Token/webhook security | log redaction, callback state/replay, invalid signature, revoke stops jobs |
| T10 | CSV fallback | bad rows quarantined, dry-run, replay stable, source label CSV not live |
| T11 | Attribution | allocation <= eligible revenue, unknown kept, refunds re-evaluated |
| T12 | Mutation (gated) | disabled default; deny wrong approval; authorized sandbox write then read verification; ambiguous timeout halt |
| T13 | Conversion (gated) | trusted paid event, consent, stable event ID, dedup, receipt; no synthetic sale |
| T14 | Operational readiness | backup restore, job replay, alert, deployment rollback, UAT |

## Go/no-go
- D5: T01/T03/T05/T06/T07 or clearly labeled CSV/demo evidence. No fake live status.
- D10 internal pilot: at least 1 live ads + 1 live sales, T02–T10 relevant paths, T14; no unresolved critical security/tenant/data correctness blocker. Dashboard private and read-only.
- External MVP: approved provider access and license, security review, operational owners, customer data terms, reproducible deployment. Coverage reported honestly; blocked platforms not marketed as working.
- Write/Conversion release: T12/T13 separately per operation and provider; rollback/kill switch documented. Approval by owner before enablement.

Commands are discovered from actual package manifests/CI; do not claim npm scripts exist before checking. Save sanitized test output in evidence notes with date, commit, environment, expected/actual. Unit fixtures do not establish live access.
