# Goal register — active outcomes

Baseline seed from P0-004 report, not verified against current workspace. Reconcile on first run; preserve history. `PARTIAL` means some prior implementation/evidence, not acceptance. `BLOCKED_EXTERNAL` means acceptance depends on owner/provider, independent preparation can proceed. Other states: OPEN, READY, IN_PROGRESS, REVIEW, PASS, REGRESSED, DEFERRED_OWNER. Do not use percentage as substitute for gates. Only PASS with required test evidence and owner approval where specified. Update status, evidence paths and next action after each cycle; archive PASS in GOAL_ARCHIVE.md. All INS goals required unless owner changes scope via ADR; ENS expansion list must be explicitly fixed by owner, not silently cherry-picked.

| Goal | Tier | Outcome | Test IDs | Pass condition | Status | Evidence / next step |
|---|---|---|---|---|---|---|
| G01 | INS | Preserve baseline & regression | T09,T17 | Prior implementation reported; verify actual HEAD | PASS | Root regression and SQL/browser evidence in [P0-006](../evidence/P0-006.md). No North Star release implied. |
| G02 | INS | Select and run full Main Application | T01,T17,T18 | Pinned upstream app boots and real usable UI; score and ADR | REVIEW | Adport Cloud local UI verified at pin `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8`. Original transitive critical advisory was remediated only in isolated branch. Nalarin fails clean migration. T18 remains open. [P0-006](../evidence/P0-006.md) |
| G03 | INS | Working private portal/auth/navigation | T02,T15,T18 | 5 journeys accessible; actual auth and roles, no fake menu | PARTIAL | Native `/dashboard/marcom` route renders mapped fixture reporting and keeps separate auth. Private deployment, role journeys and UAT pending. [P0-006](../evidence/P0-006.md) |
| G04 | INS | Connect platform workflow | T03,T15 | UI initiation, asset selection, test/reconnect/disconnect; proper per-provider auth | PARTIAL | Server-side profiles & fixture activation reported |
| G05 | INS | First authorized Ads read | T03,T04 | One real authorized account, bounded read reconciled | BLOCKED_EXTERNAL | Need approved asset/scopes/vault ref |
| G06 | INS | First authorized Sales read | T03,T04,T08 | One real authorized source, order/refund read reconciled | BLOCKED_EXTERNAL | Need approved shop/POS |
| G07 | INS | Scheduled durable live sync | T05,T06,T19 | One Ads+Sales live pipeline, then all 6 core sync; 3 cycles | PARTIAL | Fixture worker E2E, live/approved scheduler pending |
| G08 | INS | All three core Ads coverage | T03,T04,T07 | Meta, Google, TikTok live read; campaign details/metrics where supported | PARTIAL | 3 fixture E2E, no live verification |
| G09 | INS | All three core Sales coverage | T03,T04,T08 | Shopee, TikTok Shop, KiotViet live read orders/products/returns per capability | PARTIAL | 3 fixture E2E, no live verification |
| G10 | INS | Business dashboards and export | T07,T08,T09,T15 | Range/compare, campaign/shop/product detail, coverage, export | PARTIAL | Native Adport shell renders mapped fixture Overview KPI, comparison, trend, spend/revenue breakdown and existing Summary CSV export. Commerce/product detail and UAT remain open. [P0-006](../evidence/P0-006.md) |
| G11 | INS | Canonical revenue and contribution | T09,T10 | Owner policy, one actual reconciled revenue source, duplicate prevention | PARTIAL | CSV recognized, provider evidence only |
| G12 | INS | Lazada + Vietnam CRM source | T03,T05,T08,T11 | Lazada live read/sync and one CRM/Pancake/Sapo path live | OPEN | Candidate, no implementation evidence |
| G13 | INS | Deterministic marketing attribution | T11 | One live matched lead→order→payment, allocation balances, unknown bucket | OPEN | No verified path |
| G14 | INS | Marketing audit read-only | T12 | Offline diagnostics on valid snapshot, coverage limits | PASS | P0-005 HTTP/Chromium audit path plus P0-006 deterministic pinned Meta, missing-data and unsupported-platform checks. Live provider diagnostics are not claimed. |
| G15 | INS | Controlled two-way operation | T13 | One Ads + one commerce action on authorized sandbox/test asset or explicit approved real asset | OPEN | Write disabled; approval needed |
| G16 | INS | Private internal release & UAT | T02,T15,T16,T19 | 5 journeys pass + owner sign-off, internal release GO | BLOCKED_EXTERNAL | Disposable PostgreSQL restore passed. Private deployment, live freshness and UAT pending. [P0-006](../evidence/P0-006.md) |
| G17 | ENS | Additional commerce/POS providers | T03,T05,T08,T22 | Approved expansion list from matrix, provider-specific live evidence | OPEN | Scope confirm |
| G18 | ENS | Additional ads/analytics providers | T03,T05,T07,T22 | Approved Ads/GA4 expansion, comparable grain | OPEN | Scope confirm |
| G19 | ENS | CRM/social content + conversion activation | T11,T14,T22 | Approved event delivery + social/CRM journeys | OPEN | Scope/consent needed |
| G20 | ENS | Advanced attribution and profitability | T10,T11,T20 | Multi-touch/fee/payout detail, reproducible models; MMM only if adequate | OPEN | Data sufficiency required |
| G21 | ENS | Controlled rules, broader write-back | T13,T14 | Approval and audit for selected additional operations, no unapproved automation | OPEN | Operation-specific authorization |
| G22 | ENS | Extended usability/operations & final acceptance | T15,T16,T21,T22 | Approved expansion scope UAT, multi-brand if needed, ENS sign-off | OPEN | Scope confirm |
