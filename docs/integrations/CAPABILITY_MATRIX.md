# Capability and permission matrix

Read/write capability is tracked per tenant connection and operation. As of `2026-12-07` (`f038569`), **TikTok Ads** and **TikTok Social** read-only Official MCP operations are `LIVE_READ_VERIFIED` for the internal workspace; Meta Ads, Google Ads, Shopee, TikTok Shop, and KiotViet remain `FIXTURE_VERIFIED` (AUTH-01B `BLOCKED_PERMISSION` for live reads); Lazada, Sapo, and Pancake remain `NOT_VERIFIED`; and **all provider write operations remain DISABLED**.

| Platform | Intended read | Intended write | Auth / permission investigation | Candidate | State |
|---|---|---|---|---|---|
| Meta Ads | accounts, campaigns, ad sets, ads, daily insights | pause/resume, budget; conversion separate (DISABLED) | Official Meta Ads MCP (`https://mcp.facebook.com/ads`, v27.0) via Employee System User Token verified live (8 discovered / 6 MCP-enabled accounts, `EDA90` live spend `1,250,267 VND`, 16 daily rows, 210 campaign/day rows persisted to PostgreSQL). Strict read-only allowlist enforced over 116 exposed tools; writes DISABLED. | Official MCP / R01/R02 | LIVE_READ_VERIFIED (Official MCP + Postgres) |
| Google Ads | customers, GAQL reports | mutate campaign/budget; offline conversion (DISABLED) | OAuth, customer permissions, API project/developer token rules | R01/R03/R06/R07/R09 | FIXTURE_VERIFIED |
| TikTok Ads | advertisers, campaigns, ad groups, ads, daily integrated reports | update status/budget; events (DISABLED) | Official Business MCP (`https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer`, OAuth 2.0 + S256 PKCE + DCR + RFC 8707 `resource`, 30-day auth); durable historical sync & headless background scheduler verified live across 7 enabled / 5 active accounts (127 daily rows, 923 campaign/day rows, 238 active campaigns, 163 ad groups, 163 ads persisted to PostgreSQL). Writes DISABLED. | Official MCP / R01/R04 | LIVE_READ_VERIFIED (Official MCP + Postgres) |
| TikTok Social | organic user profile, paginated post list & video analytics | publish (DISABLED) | Official Social MCP (OAuth 2.0 + S256 PKCE + DCR, 1-year auth); durable PostgreSQL sync & headless scheduler verified live (profile + 3 organic posts with publish dates, views, reach, likes, watch time). Writes DISABLED. | Official MCP | LIVE_READ_VERIFIED (Official MCP + Postgres) |
| Shopee | shops, orders, items, refunds, settlement if available | product/stock/price later | partner app, shop authorization, signing, region/approved permissions | R12/R13 | FIXTURE_VERIFIED |
| TikTok Shop | shops, orders, refunds, finance | product/stock later | Partner Center app, seller authorization, market/scopes/signing | R14/R43 | FIXTURE_VERIFIED |
| Lazada | sellers, orders, finance | stock/price later | Open Platform app, OAuth/signature, country | R15/R16 | NOT_VERIFIED |
| KiotViet | invoices and returns | optional | public API credentials, retailer and branch access | R18/R44 | FIXTURE_VERIFIED |
| Sapo | orders/refunds/customers | optional | Private App/partner authorization; multi-tenant review | R19 | NOT_VERIFIED |
| Pancake | conversations/lead/order | optional | official POS/API account access and scopes | R20 | NOT_VERIFIED |
| CSV | mapped ads metrics/orders | none | authorized exports; upload validation | Python standard library and Supabase RPC | FIXTURE_VERIFIED |

## Runtime evidence fields

P0-003 fixture coverage includes Meta/Google/TikTok Ads accounts, campaigns and metrics, plus Shopee/TikTok Shop orders and returns and KiotViet invoices and returns. Shop discovery, settlement, financial reporting and all provider writes remain unverified. Live grants and approved assets remain pending. [Evidence](../evidence/P0-003.md)

`provider, connection_ref, operation, transport, endpoint_or_tool, api_version, required_scopes, granted_scopes, account_role, app_review_status, source_commit, status, checked_at, evidence_ref, disabled_reason`.

P0-004 direct-operation states are available for provisioned assets. Fixture direct reads are verified through HTTP and Chromium. Live profiles are server-side only and remain pending until a bounded authorized response records `live_read_verified_at`. No provider operation is marked `LIVE_READ_VERIFIED`.

P0-005 adds Meta campaign/day Insights via Adport `MetaAdsProvider.insights` with `level=campaign`. This is `FIXTURE_VERIFIED` with separately specified campaign totals and nullable metrics. It requires an explicitly granted `campaign_performance` operation and authorized Meta read access to the asset. Google and TikTok Ads keep account/day reporting and campaign lists. Shopee, TikTok Shop and KiotViet preserve existing fixture contracts. AUTH-01B remains `BLOCKED_PERMISSION` for live reads.

Status: NOT_IMPLEMENTED, IMPLEMENTED, FIXTURE_VERIFIED, BLOCKED_PERMISSION, LIVE_READ_VERIFIED, LIVE_WRITE_VERIFIED, DISABLED. Only enable a write after operation-specific verification in authorized test environment plus approval gate. Keep all unknown permission/review requirements explicitly unknown. OAuth token != asset permission != App Review. No claim that official MCP exempts commercial apps from platform review.

## North Star application runtime status

`FORK-01` verified Adport Cloud `v0.19.1` local sign-in and native navigation in an isolated Supabase environment. This is application `LOCAL_E2E` evidence, not provider authorization. `FORK-02` records Nalarin as blocked by its clean-database migration failure. VentaSync serves its Community sign-in page but its AGPL adoption and authenticated provider paths are pending. The MarCom Analytics link is opt-in via server-side `MARCOM_ANALYTICS_ORIGIN` and preserves separate sessions. [P0-006](../evidence/P0-006.md)

## Official documentation anchors (re-check)
- [Meta Marketing API](https://developers.facebook.com/docs/marketing-apis/) and [Meta Ads MCP](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview)
- [Google Ads API](https://developers.google.com/google-ads/api/docs/start)
- [TikTok Business API](https://business-api.tiktok.com/portal/docs) and [TikTok Shop Partner Center](https://partner.tiktokshop.com/)
- [Shopee Open Platform](https://open.shopee.com/), [Lazada Open Platform](https://open.lazada.com/)
P0-007 Commerce UI evidence: provider order line items, returns/refunds and product activity are fixture-verified for Shopee, TikTok Shop and KiotViet through the existing scoped persistence views. This does not change provider authorization state. No provider is `LIVE_READ_VERIFIED`.

P0-009/P0-011 expose Commerce and Attribution summaries through the Adport server-side MarCom bridge. The fork build, typecheck and focused bridge tests pass. Native cross-application browser UAT remains REVIEW. P0-010 durable attribution event ingestion and replay SQL passed locally. No live provider or CRM capability is enabled.

## V4.1 Live Official MCP Read Verification (2026-12-07, `f038569`)

- **TikTok Ads (`LIVE_READ_VERIFIED` via Official MCP — read-only):** Connected via OAuth 2.0 + S256 PKCE + Dynamic Client Registration + RFC 8707 `resource` (`https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer`, server `tt-ads-mcp-layer v4.0.0`, 31 read-only tools). Verified `auth_advertiser_get`, `advertiser_info_get`, and batched `report_integrated_get` (`AUCTION_ADVERTISER` + `AUCTION_CAMPAIGN`) across 7 enabled / 5 active advertiser accounts for `2026-11-08 → 2026-12-07` (`185,465,746 VND` spend, `2,632` platform conversions, `100` campaign rows). QPS `40100` retry and 365-day date cap enforced. All write tools remain **DISABLED**.
- **TikTok Social (`LIVE_READ_VERIFIED` via Official MCP — read-only):** Connected via OAuth 2.0 + S256 PKCE + DCR (23 read-only tools). Verified `account_user_get` and `account_user_post_list_get` (profile + 3 organic posts). All write tools remain **DISABLED**.
- **Meta Ads, Google Ads, Shopee, TikTok Shop, KiotViet:** Remain `FIXTURE_VERIFIED`. Meta Official MCP (`https://mcp.facebook.com/ads`, v27.0) disables public DCR and requires Owner System User Token / User Access Token or Meta App ID + Secret. OAuth token != App Review for commercial multi-tenant distribution.
