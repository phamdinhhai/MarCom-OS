# 06 — Provider targets, auth & capability verification

Status baseline from P0-004 owner report: 6 adapters fixture E2E; direct read subset; zero live verified. Others candidates. Do not confuse Ads vs Shop vs Organic. Each operation records endpoint/version, asset, granted scope, source pin, method, test evidence and owner. Required permission must be rechecked from official docs at execution time, not assumed from this plan.

| Provider / scope | Read target | Write target | Preferred route / auth | Acceptance |
|---|---|---|---|---|
| Meta Ads INS | accounts/campaign/adset/ad, daily metrics at supported grain | pause/resume, budget preview | Adport Cloud / existing provider; official MCP fallback; OAuth/app/asset scopes (ads_read, ads_management where required, ads_mcp_management for applicable MCP) | T03–T07,T13 |
| Google Ads INS | customer/campaign/ad group/GAQL metrics | campaign status/budget | Adport Google or official SDK/MCP; OAuth, developer token/access rules, customer role | T03–T07,T13 |
| TikTok Ads INS | advertisers/campaign/adgroup/report | status/budget | Adport TikTok or official MCP OAuth/Business API; verify scopes/eligibility | T03–T07,T13 |
| Shopee INS | shop/orders/items/products/returns, finance if permitted | stock/price test | VentaSync or SDK, partner signing/shop authorization | T03–T06,T08,T13 |
| TikTok Shop INS | shop/order/product/return/settlement | stock/price test | VentaSync or SDK, Partner Center market/scopes/signing | T03–T06,T08,T13 |
| KiotViet INS | retailer/branches/invoice/order/return/product | optional approved update | existing SDK, client credential grant, retailer authorization | T03–T06,T08 |
| Lazada INS extension | seller/orders/products/returns/finance | optional stock/price | VentaSync or SDK, Open Platform seller auth/signature | T03–T06,T08 |
| CRM VN INS extension | one of Pancake/Sapo/existing CRM: leads, orders, conversation reference | conversion event separate | approved official API/webhook, Sapo Private App | T03,T08,T11 |
| Shopify/WooCommerce ENS | orders/products/refunds/webhooks | optional stock/price | official SDK | T03–T06,T08 |
| Amazon seller/ads ENS | SP-API orders/finance, Ads separate | scoped update | official partner authorization separately | T03–T08 |
| Haravan/Nhanh.vn/Tiki ENS | orders, refunds, products | optional | official API, community SDK if audited | T03–T08 |
| Microsoft/LinkedIn/Pinterest/Reddit/Snap/Apple/X Ads ENS | supported campaign metrics | optional approved | upstream provider or official APIs | T03–T07 |
| GA4/Search Console ENS | traffic, event, source metrics | none | official Google API | T03–T06 |
| Zalo OA/Meta organic/TikTok social ENS | own account content/metrics/lead references | publish/comment only after approval | official platform API/MCP | T03–T06,T13 |
| CRM conversions ENS | event upload/dedup | Meta CAPI, Google offline conversion, TikTok Events where authorized | existing event mapper/official SDK | T11,T14 |

## Connection verification
`IMPLEMENTED` != `FIXTURE_VERIFIED` != `AUTHORIZED` != `LIVE_READ_VERIFIED` != `LIVE_SYNC_VERIFIED` != `LIVE_WRITE_VERIFIED`. Store separately per operation/asset/tenant. No single provider-wide green badge. Read and write scope separate. Check app review/partner enrollment vs OAuth grant vs asset role. Official MCP is transport, not permission bypass. Use approved OAuth/state/PKCE as supported, server-side refresh/expiry/revoke. Store vault pointer only; no browser token exposure. If provider uses API credentials instead of OAuth, support appropriate owner-managed secure configuration, not fake OAuth.

## Bounded live spike (one asset first)
Owner provides tenant, provider, approved asset, scope, credential ref, read window, request budget and environment. Never collect real secret in docs/chat. Test discovery + 1 resource + 1 completed day/window, compare native UI/export at same timezone/currency/metric context. Record sanitized evidence and limitations, then enable approved initial sync (e.g. last 7 days before 30-day backfill). Stop on 401/403 and show actual blocker. Rate-limit retry respects quota and Retry-After; cap page/time. No mutation. For test write, require separate exact payload approval, target test asset and rollback/verification plan; never retry uncertain mutation blindly.
