# Source audit ledger

SRC-01 pinned candidates and ran the Adport CLI smoke test on 2026-12-03. See the [source audit record](../evidence/SRC-01.md) for commits, licenses, commands and fallback decisions. Provider live reads still await authorized connections and bounded tests.

UI-2026-12-17 mở rộng fork Adport Cloud đã pin `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` (Apache-2.0) và dùng `PieChart` từ Recharts `3.11.3` (MIT, phiên bản khóa trong `apps/adport/pnpm-lock.yaml`). Giữ các API đọc nội bộ đang dùng. [ADR-0019](../adr/0019-dashboard-ads-priority-c1-and-pie-charts.md)

P0-002 added direct package provenance and fixture contract evidence in [P0-002](../evidence/P0-002.md). Adport Meta and Shopee SDK are implementation candidates only. Their live capabilities remain unverified.

| Candidate | Prior observation | Next proof | State |
|---|---|---|---|
| Adport R01 | pinned commit and Apache-2.0 license; CLI `0.19.0` install/help passed | account/report read, tenant isolation, file-level license review | FIXTURE_VERIFIED |
| Get MCP R02–04 | pinned commits, Apache-2.0 `LICENSE`/`NOTICE`, manifests inspected | auth, read-tool allowlist and bounded read after AUTH-01 | NOT_RUN |
| Shopee SDK R12–13 | pinned commits, MIT licenses and manifests inspected | signing fixture, refresh, orders, verify response | NOT_RUN |
| TikTok Shop R14 | pinned commit, MIT license and generated SDK tree inspected | version, signing, scopes, orders/refund, region | NOT_RUN |
| Vietnam R18–20 | R18/R19 pinned MIT repos and R20 docs returned HTTP 200 | actual available account and read orders | NOT_RUN |
| n8n/Metabase R30–31 | pinned commits and license texts inspected | approved internal instance, commercial use, private access | NOT_RUN |
| Bootstrap / dashboard | Bootstrap 5.3.8, MIT, publish commit `25aa8cc0b32f0d1a54be575347e6d84b70b1acd7` | local CSS, browser navigation and tenant checks | FIXTURE_VERIFIED |
| Adport Meta module | `@adport/provider-meta` 0.19.0, Apache-2.0, peeled Adport commit `02c8a12...` | fixture transport account/campaign/Insights read and adapter scope checks | FIXTURE_VERIFIED |
| Shopee SDK | `@congminh1254/shopee-sdk` 2.15.0, MIT, publish commit `8d4788d...` | SDK init, orders/details/returns fixture mapping, pagination and checkpoint contract | FIXTURE_VERIFIED |

SRC-01 records candidate pins and original smoke results. P0-002 records the more recent package choices and tests.

P0-003 adopts Adport Google and TikTok modules at `0.19.0` (Apache-2.0), `tiktok-shop-api@0.1.1` (MIT), `kiotviet-client-sdk@0.5.0` (MIT), and `pg@8.23.1` (MIT). The Adport raw read surfaces preserve unknown metrics. Published package commits, transport fixtures and persistence tests are recorded in [P0-003 evidence](../evidence/P0-003.md).

P0-004 reviewed pinned entrypoints for Get MCP Ads R02–04, official Google Ads MCP R09, MKT CLI R10, Nalarin R11, TikTok Shop SDK R14, Sapo MCP R19, Lemon Ecom R24, VentaSync R25, AutoPost R34 and Claude Ads R38. The installed Adport and commerce SDKs remain the adopted runtime because their scoped read contracts already pass. Nalarin contributes OAuth/account UI reference. Sapo MCP has order/product read tools. Claude Ads has report validation and scoring. Lemon Ecom is GPL-3.0, VentaSync is AGPL-3.0 and AutoPost has no license evidence in the audited commit. Those sources remain reference-only. Official MCP candidates do not remove provider authorization or App Review requirements. [P0-004 evidence](../evidence/P0-004.md)

## Mandatory audit record (one per dependency)
Copy [source audit template](../templates/SOURCE_AUDIT_TEMPLATE.md) here or link a dedicated evidence file. Include repo URL, immutable commit/tag, date, license path/NOTICE, upstream file paths/functions, exact build/smoke test command, sanitized result, API version/scopes, read/write classification, host dependency, secret storage, tenant boundary, known limitations, decision ADOPT/ADAPT/REJECT/REFERENCE and owner. No live secrets or account identifiers.

## P0-004 module review

Public GitHub repository metadata, recursive source trees and selected raw sources were fetched at the pins below. License results for reused packages are from the installed artifacts and prior evidence. Other entries indicate source review or candidate status. [Repository URLs](REPOSITORY_REGISTER.md) · [Package pins](../evidence/P0-003.md)

| Candidate and pin | Reusable module or service | Decision |
|---|---|---|
| Adport R01 0.19.0, Apache-2.0 | `MetaAdsProvider.listAccounts/listCampaigns/getCampaign/insights`. `GoogleAdsRestClient` for accessible customers and GAQL. `TikTokClient.get` for discovery, campaigns and reporting. | Adopt these modules. Keep current transport constraints and mappings. Google provider exposes `mutate` with `validateOnly` for a future preview spike under WRITE-01. |
| Get Meta R02 `52fa3417`, Apache-2.0 | `src/platforms/meta/tools.ts` and `reporting-context.ts`. Read tooling and report dimensions. | Read-only MCP fallback for a concrete report gap. |
| Get Google R03 `bac137c8`, Apache-2.0 | `src/platforms/google-ads/discovery-tools.ts`, `client.ts`, `src/core/google-oauth.ts`. | Fallback discovery and report service. Keep Adport for current GAQL. |
| Get TikTok R04 `1de86b0e`, Apache-2.0 | `src/platforms/tiktok/tools.ts` and `client.ts`. | Read-only fallback. The server tool registry also needs a write-tool review before adoption. |
| Official Google MCP R09 `c4fd32e9`, Apache-2.0 | `ads_mcp/tools/search.py` and `get_resource_metadata.py`. Server also has asset creation tools. | Candidate for bounded GAQL and metadata reads under a tool allowlist. |
| Official Meta Ads MCP | Meta developer documentation returned HTTP 200 and identifies the Ads MCP server. | Hosted service candidate. Tool, grant and asset verification remain open. [Official documentation](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview) |
| Official TikTok Ads MCP | Checked TikTok Business API and candidate help links. Business API docs resolved. Candidate links returned the generic Business Resource Center. | No official Ads MCP tool contract confirmed. Keep the installed TikTok Ads adapter and official Business SDK fallback. [Official API docs](https://business-api.tiktok.com/portal/docs?id=1738455508553729) |
| MKT CLI R10 `3f3737ba`, MIT OR Apache-2.0 | `crates/mkt-cli/src/commands/campaign.rs` and `mkt-core/src/auth/token.rs`. | Service-interface fallback for campaign operations. Runtime and tenant credential isolation remain untested. |
| Nalarin R11 `c500cc5a`, MIT | `backend/app/services/meta_ads_oauth.py` exposes `build_oauth_url`, `exchange_code` and `list_ad_accounts`. Google OAuth and `backend/app/core/oauth_state.py` are scoped candidates for later self-service. | Review those modules at OAuth implementation. The current provisioned pilot uses signed sessions and existing adapters. |
| Shopee R12 npm 2.15.0, MIT | `shop.getShopInfo`, `product.getItemList`, `order.getOrderList/getOrderDetail` and `returns.getReturnList`. | Adopt SDK signing and managers. Keep bounded projections and existing order/refund mapping. |
| TikTok Shop R14 `cba355a9` and R43 npm 0.1.1, MIT | R14 generated Orders, Products and Authorization clients. Installed R43 has `authorization.getAuthorizedShops` and `orders.getOrderDetail`. | Adopt R43 for current reads. Confirm market and exact Partner API version before using finance or products endpoints. |
| KiotViet R44 npm 0.5.0, MIT | `invoices.list`, `returns.list`, SDK token acquisition. | Adopt existing branch-scoped adapter. Returns list is scoped after receipt. |
| Sapo R19 `65a7af8c`, MIT | `src/server.ts#createServer`, `src/client/http.ts`, `src/tools/orders-counter.ts`, `src/tools/order-transactions.ts` and `src/analytics/reports.ts`. | Ready for a private-app read-tool spike after a tenant is authorized. Select a read-only mode and audit the full tool registry per tenant. |
| Lemon Ecom R24 `725dc4c2`, GPL-3.0 | `lemon-web/src/api/ecom/order.js` and `report.js`. | Reference pending license approval. |
| VentaSync R25 `48cd26ca`, AGPL-3.0 | `app/Actions/Sales/OrderReads.php`, `Catalog/ProductReads.php`, `Channels/Orders/FeePayload.php`. | Reference pending license approval. |
| AutoPost R34 `bdff809c`, no license confirmed | `src/lib/platforms/shopify/sync.ts` uses local database, Shopify client and Drizzle. `src/components/dashboard/profit-chart.tsx` is a product reference. | Reference only. |
| Claude Ads R38 `660b5334`, MIT | `plugins/paid-ads/claude_ads_core/cli.py` exposes ingest, score, diagnose and render. `scoring.py#score_account` consumes a versioned audit contract. | Candidate for an approved offline snapshot audit. No scorer port or plugin deployment in P0-004. |

Short hashes above identify the audited public source trees. Re-resolve to full pins before any new dependency or service adoption. No external code was copied and no upstream service was given project data.

## Timebox
Half-day per P0 candidate; prioritize usable paths. If blocked by review/credentials record BLOCKED and continue independent tasks; if build/quality fails choose fallback. Keep actual evidence separate from hypotheses. Re-audit on upstream update.

## P0-007 Commerce product adoption

The existing Shopee SDK `2.15.0`, TikTok Shop SDK `0.1.1` and KiotViet SDK `0.5.0` adapters remain the adopted source readers. The product reuses their normalized order/refund/item contracts and the existing provider writer. A thin reporting projection adds persisted `items` to `v_provider_commerce_detail` for browser order detail. No upstream source was copied, no new dependency was added, and no settlement value was inferred. Fixture evidence is recorded in [P0-007](../evidence/P0-007.md).

## P0-013 Adport reconstruction

The pinned Apache-2.0 Adport Cloud source at `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` was cloned into a clean checkout and all eight MarCom patch files applied. The reconstructed tracked tree matched the customized fork exactly. `pnpm install --frozen-lockfile`, 19 workspace dependency builds, Cloud typecheck, production build and HTTP startup passed. No source, credentials or runtime state was copied from the working checkout.
## P0-005 adoption

| Module and pin | Adopted interface | Product integration and verification |
|---|---|---|
| Bootstrap `5.3.8`, MIT. Tabler `1.4.0` metadata, MIT | Bootstrap forms, responsive tables, grid utilities and buttons | Keep existing Bootstrap and CSS. Tabler overlaps these components and was not installed. |
| Chart.js `4.5.1`, MIT, `9c5cf9fac7ec04a71b516e2aff3f7d76876be369` | UMD `Chart` line and bar controllers | Map existing reports to datasets in the Overview. Verify with Chromium. |
| Adport Meta `0.19.0`, Apache-2.0 | `MetaAdsProvider.getCampaign` and `insights({ level: 'campaign' })` | A bounded campaign/day mapping validates account, date, currency and unique campaign ID. Fixture transport verifies different campaign and account counts. |
| Existing Adport Google/TikTok `0.19.0` and commerce SDKs `2.15.0 / 0.1.1 / 0.5.0` | Google search and TikTok campaign/report reads, Shopee shop/product/order, TikTok Shop authorization/order, KiotViet invoices and returns | Existing read adapters and worker reused from P0-004. No change to granted operations beyond Meta campaign/day. |
| Claude Ads Core `3.0.0`, MIT, `660b53340df3a0fb58347d3b4ea5bd4feff3145b` | `diagnostics.run_diagnostics`, `control_registry.load_control_registry` and AccountSnapshot v1 | Reviewed pinned source, schema and license. Execute the module offline with Python 3.12. Use its scoring policy and findings; the existing account totals are insufficient for a score or waste. |
| Get MCP Ads and official SDK/MCP | Prior Apache-2.0 community MCP read tools and provider-specific official candidates | Keep as fallback for capability gaps. Existing Adport and SDK methods cover this slice. |

See [notices](../../third-party-notices/README.md) and [P0-005 evidence](../evidence/P0-005.md).

## P0-006 fork-first runtime audit

| Candidate and immutable pin | Runtime evidence | License / security | Decision |
|---|---|---|---|
| Adport Cloud `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` (`v0.19.1`) | `apps/cloud` booted against isolated Supabase. Local Playwright signed in and visited dashboard, connections, accounts, reports, approvals, audit, policies and organization. Adapted branch `582acb39` adds native `/dashboard/marcom`, server-side health and reporting reads, mapped fixture KPI and separate sign-in. | Apache-2.0. Original lock had critical `cross-spawn@7.0.6`. Isolated branch pins `7.1.0` and `pnpm audit --prod` reports zero known vulnerabilities. Four full-suite failures remain open. | Primary shell candidate. Continue owner-approved live mapping, direct live read and T18 failure behavior. |
| Nalarin `c500cc5a132142ff3de815bf6d15c50d490ea522` | Docker images built. Clean disposable Postgres deployment fails Alembic migration while dropping missing `ix_refresh_tokens_token`; frontend never starts. | MIT. | REFERENCE fallback until upstream migration is repaired. |
| VentaSync `48cd26ca0981ffb974534a1a7274def5b45d84be` | Community container returned local sign-in page at `http://127.0.0.1:4182`. Authenticated marketplace workflow not exercised. | AGPL-3.0-or-later. | REFERENCE/conditional adoption pending owner and license review. |
| Claude Ads `660b53340df3a0fb58347d3b4ea5bd4feff3145b` | Existing MarCom offline runner executes normalized snapshots. Unsupported platform and insufficient-data states remain explicit. | MIT. | ADOPT as read-only diagnostics on approved snapshots. |

See [P0-006 runtime evidence](../evidence/P0-006.md). Screenshots are sanitized local test UI only. No live provider operation is verified.

## V4.1 Official MCP live verification & runtime audit (2026-12-07)

| Service / endpoint | Runtime evidence (`0a9992c` .. `f038569`) | Auth / security boundary | Decision |
|---|---|---|---|
| **TikTok Business Official MCP** (`https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer`, `tt-ads-mcp-layer v4.0.0`) | Live Streamable HTTP MCP handshake + `listTools` discovered 31 read-only tools. Live OAuth 2.0 + S256 PKCE + DCR + RFC 8707 `resource` passed with TikTok Business account (no Developer account required). Live `auth_advertiser_get`, `advertiser_info_get`, and batched `report_integrated_get` synced 8 accounts (5 active) & 100 campaign rows. Handled shared-gateway QPS `40100` retry and 365-day custom range limit. | Read-only allowlist enforced in `mcp-live-runner.ts`; tokens & refresh tokens stored server-side with AES-256-GCM in gitignored `.marcom-vault/mcp-connections.enc.json`. Zero writes executed. | **ADOPT (Read-Only Live Verified)** |
| **TikTok Social Official MCP** (Official TikTok Social MCP endpoint) | Live Streamable HTTP MCP handshake + `listTools` discovered 23 read-only tools via OAuth 2.0 + S256 PKCE + DCR. Live `account_user_get` and `account_user_post_list_get` synced organic profile and 3 posts cleanly separated from Ads spend. | Same AES-256-GCM server-side vault & read-only allowlist. Zero writes executed. | **ADOPT (Read-Only Live Verified)** |
| **Meta Ads Official MCP** (`https://mcp.facebook.com/ads`, Graph `v27.0`) | Live Streamable HTTP MCP handshake + `listTools` exposed 116 tools (0 missing `readOnlyHint`, strict read-only subset enforced). Public DCR rejected (`400`), Employee System User Token verified live: `ads_get_ad_accounts` discovered 8 accounts (6 MCP-enabled, 2 rollout-disabled); `ads_get_ad_entities` synced `EDA90` (16 daily rows, 210 campaign/day rows, 7 campaigns/adsets/ads, exact `1,250,267 VND`) durably into PostgreSQL. | Server-side AES-256-GCM vault + strict `ALLOWED_LIVE_MCP_READ_TOOLS` allowlist + `readOnlyHint !== false`. Zero writes executed. | **ADOPT (Read-Only Live + Postgres Verified)** |
