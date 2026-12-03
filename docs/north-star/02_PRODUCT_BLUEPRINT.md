# 02 — Product blueprint & UX

## Product shell
Ưu tiên chạy nguyên Adport Cloud hoặc Nalarin, không dựng một shell mới nếu shell upstream usable. Commerce chạy nguyên VentaSync nếu được duyệt license và build. Các subsystem có thể mở từ navigation nội bộ hoặc deep link (không giả vờ SSO); giữ auth riêng và route được bảo vệ. MarCom cũ cung cấp Analytics. Chỉ mở menu có chức năng; placeholder ghi Coming later, không button giả. Tên/branding/VI locale tùy owner; không xóa attribution/license upstream.

| Module | User-facing functions INS | Extended / optional | Reuse chính |
|---|---|---|---|
| Workspace & auth | login/logout; workspace selector; admin/operator/viewer; credential admin; account scope | multi-brand, SSO nếu có nhu cầu | Main app Auth + RLS |
| Integration Center | provider catalog, connect, auth/callback hoặc owner-managed profile, discover/select account/shop, test, initial sync, reconnect, expiry/error, disconnect | self-service nhiều provider, OAuth rotation | Main app connections, SDK auth |
| Business Overview | range, compare, scope filter, revenue/spend/MER/contribution, trend, coverage, drill-down | scheduled reports | Existing SQL + upstream UI/chart |
| Advertising | account/campaign lists, details, daily spend, impressions, clicks, conversion context, CTR/CPC/CPM/CPA/ROAS; campaign filter + status | ad group/ad/creative, budget pacing, creative preview | Adport Cloud/Nalarin + provider tools |
| Ads Operations | preview pause/resume hoặc budget action, approval, submit, read-after-write, audit; off by default | campaign creation, rules, bulk dry-run | upstream policy and operation tools |
| Commerce | store, order list/detail, line items, product/SKU, status, refund, finance evidence, export | inventory, shipping, fulfillment | VentaSync + existing SDK adapters |
| Commerce Operations | approved test stock/price change, verify and audit | publish/update listing, bulk adjustments | VentaSync or official SDK |
| Revenue & Profit | reported vs paid vs net vs settled, COGS/fee/refund completeness; breakdown, P&L contribution | product margin, store payout reconciliation | Existing SQL + ERP references |
| Leads & Attribution | import/webhook first-party touchpoint, lead, order, payment; deterministic match, unmatched bucket, campaign-linked revenue | multi-touch, lookback models, offline/CAPI | existing CRM/n8n + DP6/Snowplow |
| Marketing Audit | diagnostics from actual supported data; coverage, evidence, recommendation, export | alerts, AI assistant, cross-channel insights | Claude Ads offline engine |
| Data & Sync | CSV preview/commit/replay, sync now, status/attempt/records/last success; retry, freshness, errors | scheduled export, approved n8n | Existing worker, n8n |
| Admin & Operations | user/role, source-of-truth, currency/timezone, backup/restore, audit | multi-org onboarding, SSO | main app + existing controls |

## Five mandatory journeys (UAT)
1. Admin connects authorized Meta/Google/TikTok account: configure app server-side once → connect via provider-specific method → discover → select → test → sync → dashboard. No raw secret in browser URL/log; for providers requiring user API key, use protected POST/write-only field or owner-managed vault ref, never return it. No fake OAuth button. User knows exact missing permission.
2. Marketer selects 7/30-day range, compares previous period, filters account/campaign, drills into campaign, sees platform ROAS distinguished from first-party ROAS, exports results. No account-level metrics fabricated at campaign grain.
3. Commerce operator connects shop/POS, opens orders, line items, products and returns, identifies unsettled vs settled amounts, verifies one reconciliation. Source owns operational records; analytics is read model.
4. Owner opens unified dashboard, sees spend/revenue/profit with coverage, selects matched campaign → touchpoint/lead → order/payment; sees unknown/unattributed separately. CSV/fixture/live never silently blended.
5. Operator proposes approved safe action, previews exact asset/payload, approver confirms, executes on authorized test asset, reads after write, sees receipt, audit and failure state. No unsupervised action or automatic budget increase.

## UX quality bar
Responsive desktop (primary 1366×768) and narrower viewport 390px: no horizontal page overflow; tables may scroll locally; sticky header only if useful. Clear nav active state, readable currency/timezone, keyboard focus, loading/empty/error/revoked/permission/fixture/partial states. No raw technical IDs as primary labels unless names unavailable. Show source/age/coverage in detail. Charts consume query results not hard-coded values. Test browser flows, not just screenshots. UI polish after functions work; do not redesign upstream if usable.

## Direct read vs sync vs writes
Direct read = on demand, bounded, not automatically ingestion. Historical sync = scheduled/triggered via source-owned primary connector into analytics, retries/lease/checkpoint. Write = distinct capability, approval and idempotency. Avoid two active sync owners for same account/resource/grain; duplicate tool registry must not enable writes by default.
