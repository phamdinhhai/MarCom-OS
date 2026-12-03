# 08 — Acceptance test suite (North Star)

Run real tests; do not simply copy these rows into evidence as PASS. Test levels: STATIC (source/metadata), FIXTURE (synthetic, SDK actual execution), LOCAL_E2E (real local services), LIVE_READ (authorized provider), LIVE_SYNC (authorized persisted), APPROVED_WRITE (sandbox/explicitly approved asset), UAT (owner). Higher levels cannot be inferred from lower. Actual codebase may have equivalent tests: reuse and link evidence instead of writing duplicates. All tests below are target criteria.

| ID | Scenario and steps | Expected pass | Required level |
|---|---|---|---|
| T01 | Fresh checkout pinned main app + subsystem; launch isolated DB, auth, UI; stop/start | Real routes and data persist, no hidden hosted dependency for selected core path; reproducible runbook | LOCAL_E2E |
| T02 | Login admin/operator/viewer, expired session; attempt other workspace/asset/API route | correct role/tenant denial; no raw secret, session invalidation; protected subsystem links | LOCAL_E2E |
| T03 | Connect wizard per provider: authorize/app config, discover assets, select authorized ID, verify scope; deny wrong account, invalid state/token, expired token; refresh/reconnect/disconnect | actual auth/read success where granted; missing access explicit; local disconnect distinct from provider revoke | LOCAL_E2E + LIVE_READ per provider |
| T04 | Read one completed window via direct read; compare native UI/export; monitor 401/403/429/timeout | fields match definition, currency, timezone; 0 vs unknown preserved; direct read does not implicitly ingest; bounded retries | LIVE_READ |
| T05 | Sync initial 7 days then incremental; replay same window/job, duplicate source, restated metric; fail sink and recover | stable grain, no duplicate, atomic write/checkpoint, next sync updates; no unapproved scope | LOCAL_E2E + LIVE_SYNC |
| T06 | Concurrent jobs, expire lease, revoked connection, restart worker, 429, failed permission; execute scheduled workflow 3 times | single valid lease holder, stale writer denied, retries bounded, permission failure not replayed; freshness visible | LOCAL_E2E + approved live sync scheduler |
| T07 | Ads account/campaign reports, date range compare, search/paging, drilldown; compare campaign subtotal without double grain | actual campaign metrics at supported grain, exact labels; platform conversion independent; export matches filtered data | LOCAL_E2E + LIVE_READ |
| T08 | Commerce shop, orders, products, returns; partial refund, unpaid/cancel, line items, inventory where supported | values accurate; source evidence not mislabelled as paid or settled; scope and pagination work | LOCAL_E2E + LIVE_READ |
| T09 | Original CSV fixtures, preview vs commit, idempotent import, viewer denial, invalid currency/date/duplicates; browser UI | 100m spend / 470m net / 4.70 MER / 80m contribution; no invalid write | LOCAL_E2E |
| T10 | Canonical sales across CSV/POS/shop; same order mirrored, refund, unknown fee, paid timestamp, cross-currency | dedup & exact approved financial policy; missing inputs flagged; live source reconciles native report | LOCAL_E2E + LIVE_SYNC + owner policy |
| T11 | Lead/touchpoint/order/payment replay, exact ID match, missing match, two touches, refund | allocated + unattributed = eligible net; no PII leak; live evidence for one actual matched path; no inferred exact links | LOCAL_E2E + authorized live evidence |
| T12 | Claude Ads snapshot with enough/missing fields, unsupported platforms, repeat same input | deterministic findings, coverage, no unsupported score, sanitized evidence, no write calls | LOCAL_E2E |
| T13 | Preview exact asset/action/payload, approval expiry/hash mismatch/role denial, duplicate and timeout, then approved test write and read-after-write | no write before approval; exact verified result; audit, bounded retry and recovery, no auto budget changes; at least one Ads and commerce operation | LOCAL_E2E + APPROVED_WRITE |
| T14 | Approved conversion event: consent missing, duplicate event ID, retry, invalid scope, receipt | unauthorized blocked, same event not double sent, actual receipt/verification | LOCAL_E2E + approved test event |
| T15 | Browser journeys, date/currency formatting, 1366×768 and 390px, navigation, loading/empty/error/fixture/live labels; export | all 5 journeys functional, no fake button, no page overflow (local table scroll OK), readable data | LOCAL_E2E + UAT |
| T16 | Internal deployment private access/TLS or approved private local setup, secret scan, no PII in logs, backup + disposable restore, restart, auth route protection | runbook reproducible, access constrained, restore works; release review GO only when verified | LOCAL_E2E + internal deployment evidence + owner |
| T17 | Source audit: exact pin/license/NOTICE, install script review, vulnerability scan, transitive lock; compare adoption to rebuild | approved license, no unapproved copy, known findings mitigated or owner-accepted with evidence; provenance | STATIC + runtime build |
| T18 | Cross-subsystem navigation, identity/asset mapping, direct API read, one source owner; app failure | correct auth boundaries; no duplicated ingestion; unavailable subsystem shown without destroying current dashboard | LOCAL_E2E |
| T19 | Freshness and reconcile 3 consecutive sync cycles; native data restatement, partial failures | source SLA measured; discrepancy documented; last successful live sync vs fixture separate | LIVE_SYNC |
| T20 | Advanced model / MMM / CLV / multi-touch: data sufficiency, holdout or calibration where appropriate, reproducibility | coverage and uncertainty shown; insufficient data => blocked/not applicable only with owner-approved scope | LOCAL_E2E + actual eligible dataset |
| T21 | Multi-brand/workspace, per-source filters, permissions, export and audit | no cross-scope data, clear business ownership | LOCAL_E2E + UAT |
| T22 | Social/CRM workflow and expanded provider catalog: connect, read, sync, optional approved action | operation-specific evidence, honest unsupported states; per-provider T03–T06 | LIVE_READ/LIVE_SYNC |

## Evidence format (one file per meaningful slice; reuse existing docs/evidence)
```
Goal IDs / task IDs:
Commit / upstream SHA / package pin:
Environment + data origin (fixture/import/live/test asset):
Operation + granted scopes + sanitized asset alias:
Test IDs + exact command + observed result + timestamp:
Expected vs actual / native reconciliation:
Screenshot or test log path (redacted):
Security & license review:
Result PASS / FAIL / BLOCKED / NOT_RUN:
Limitations / follow-up:
```
No token, personal data, secret URL, real account number in evidence. Record failure accurately. Screenshots alone do not prove backend authorization or live origin. Preserve old regression command paths if still valid, otherwise document replacements and equivalence.

## Release checklist
- Run existing `npm.cmd test`, `& ./scripts/test-db.ps1`, `python -B scripts/local_dashboard.py --test --browser` in appropriate Windows workspace; if repo pivot changes command, keep old analytics test and new app test. P0-004 reported 11 contracts, 7 migrations, browser E2E; counts may grow. Do not assert pass without execution.
- For upstream app use its pinned test/build instructions. For integrations test real local services; no fixture pretending to be live.
- Owner signs financial policy, license decisions, authorized assets and final UAT. Production/public deployment not implied by internal GO. No release with unresolved critical auth, data leak, unapproved mutation or data reconciliation failure.
