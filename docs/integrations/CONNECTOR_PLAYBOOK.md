# Connector implementation playbook

## P0 pattern
1. Verify credentials via approved environment, repo license and commit. Build upstream independently with fixture/demo before credentials.
2. Select smallest supported interface: package import > subprocess/sidecar API > MCP client (no LLM needed) > thin official REST adapter. Never execute shell with untrusted strings; restrict tool names and arguments.
3. Test account discovery, permission, one bounded date range, pagination. Map actual fields into canonical model; maintain fixtures with synthetic/redacted payloads.
4. Implement initial sync and incremental checkpoints; idempotent upserts; currency/timezone; re-fetch mutable windows. Track per resource status.
5. Compare sample with source UI/export and save sanitized evidence. Update capability matrix and audit record. Only then expose live-read status.

## Resource priority
| Connector | First vertical slice | Later |
|---|---|---|
| Ads | account, campaign daily spend/impressions/clicks, platform conversions/value | ad-group/ad/creative, breakdowns, historical re-fetch, gated writes |
| Marketplace | shop, orders, items, statuses, refunds | fees/payout, inventory, products, gated write |
| POS/CRM | order/invoice, paid status, lead/conversation reference | customer identity, webhook, attribution |
| CSV | date, source/account, currency, spend; order ID, source/store, status, amount | mapping profiles, correction import |

## Sync specifics
Start with bounded 7-day sample then 7–30-day backfill if quota permits. Ads initial schedule 1–3h; orders 5–15m or verified webhook; finance daily; all configurable. Re-fetch last N days based on actual attribution/reporting window and source correction latency, not hard-coded across platforms. Persist query context and cursor. Retry transient reads with jitter and Retry-After; cap attempts. Refresh token under per-connection lock; revoke cancels future jobs. Permission failure blocks connector; no fallback identity. Webhook dedup via provider event ID or approved stable hash. Reconcile periodically even with webhooks.

## Write path (post-pilot)
Operator proposes action → policy checks tenant/account/capability, fresh remote snapshot, amount limits → immutable preview hash + TTL → authorized human approval → worker atomically consumes approval → single bounded mutation → read-after-write → audit and result. On ambiguous timeout stop and inspect remote state; no blind retry. Rollback only as a new approved action where supported. No autonomous activation/deletion/spend expansion.
