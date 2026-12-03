# Repository register — reuse first

Inventory based on previous research, not a live build audit. Every version/commit, exact license, endpoint and permissions must be verified in SRC-01. P0 = evaluate immediately, not mandatory deployment. Modes: ADOPT package/service, ADAPT thin wrapper, REFERENCE design only, DEFER. Choose ONE primary runtime per provider/resource.

| ID | Repo / source | Mode | Priority | Reuse / decision |
|---|---|---|---|---|
| R01 | [Adport](https://github.com/ynnickw/adport) | ADOPT/ADAPT | P0 | Run locally first; provider, CLI/MCP, policies. Candidate Apache-2.0; verify direct upstream access, tenant credentials. |
| R02 | [Get Meta MCP](https://github.com/get-mcp-ads/meta-ads-mcp-server) | ADOPT/ADAPT | P0 | Meta reads, preview-first writes; alternative to R01. |
| R03 | [Get Google MCP](https://github.com/get-mcp-ads/google-ads-mcp-server) | ADOPT/ADAPT | P0 | Google reports and mutations; alternative to R01. |
| R04 | [Get TikTok MCP](https://github.com/get-mcp-ads/tiktok-ads-mcp-server) | ADOPT/ADAPT | P0 | TikTok reporting, client, writes; alternative to R01. |
| R05 | [Meta Business SDK](https://github.com/meta/facebook-nodejs-business-sdk) | ADOPT | P0 | Official SDK fallback. |
| R06 | [Google Ads Python](https://github.com/googleads/google-ads-python) | ADOPT | P0 | Official SDK fallback; Python sidecar if needed. |
| R07 | [Google Ads API TypeScript](https://github.com/Opteo/google-ads-api) | ADOPT | P0 | Community alternative; check API version. |
| R08 | [TikTok Business SDK](https://github.com/tiktok/tiktok-business-api-sdk) | ADOPT/REFERENCE | P0 | Official endpoint/SDK; adapt minimally. |
| R09 | [Google Ads MCP](https://github.com/googleads/google-ads-mcp) | ADOPT | P1 | Official server; restrict tools to read. |
| R10 | [MKT CLI](https://github.com/diorrego/mkt-cli) | REFERENCE | P1 | Rust read/write, dry-run and retry semantics. |
| R11 | [Nalarin](https://github.com/masgant99/nalarin-agentic-ads-studio) | REFERENCE | P1 | UI, budget policy, OAuth, approval. |
| R12 | [Shopee SDK](https://github.com/congminh1254/shopee-sdk) | ADOPT | P0 | Signing, token storage, seller API; verify MIT and coverage. |
| R13 | [Shopee MCP](https://github.com/congminh1254/shopee-mcp) | ADAPT/REFERENCE | P0 | Supabase and auth callback; alternative if simpler. |
| R14 | [TikTok Shop SDKs](https://github.com/isaackogan/TikTok-Shop-Api-SDKs) | ADOPT | P0 | Community OpenAPI/SDK; verify current Partner API. |
| R15 | [Lazada PHP](https://github.com/EcomPHP/lazada-php) | ADOPT/REFERENCE | P1 | Signing/API; sidecar or thin TS implementation. |
| R16 | [EasyCB Go](https://github.com/easycb/easycb-go) | REFERENCE | P1 | Marketplace SDK fallback. |
| R17 | [Ecom Connector](https://github.com/toanprof/ecom-connector) | REFERENCE | P1 | Common interface; inspect unfinished mappings. |
| R18 | [KiotViet SDK](https://github.com/epoxyteam/kiotviet-client-sdk) | ADOPT | P0/P1 | Vietnam POS orders/invoices. |
| R19 | [Sapo MCP](https://github.com/nguyennguyenit/Sapo-MCP) | ADAPT | P0/P1 | Private App single-tenant; isolate per tenant. |
| R20 | [Pancake POS docs](https://dev.pos.pancake.vn/developers/en) | ADAPT | P0/P1 | Official API; small custom adapter, no verified full GitHub SDK. |
| R21 | [Haravan OAuth](https://github.com/Haravan/Omni_OAuth2_nodejs) | REFERENCE | P2 | Old sample; verify license/API. |
| R22 | [Nhanh.vn SDK](https://github.com/puleeno/nhanh-vn-sdk) | REFERENCE | P2 | No license confirmed. |
| R23 | [Zalo SDKs](https://github.com/zaloplatform) | DEFER | P2 | OA, not Zalo Ads. |
| R24 | [Lemon Ecom](https://github.com/MakeSomeFakeNews/lemon-ecom) | REFERENCE | P1 | GPL-3.0 candidate; study order/payout/fee concepts only pending legal review. |
| R25 | [VentaSync](https://github.com/VentaVerse/ventasync) | REFERENCE | P1 | AGPL candidate; study reconciliation and stock only. |
| R26 | [Shopify App JS](https://github.com/Shopify/shopify-app-js) | ADOPT | P2 | Official; orders/refunds/webhooks. |
| R27 | [Amazon SP API](https://github.com/amzn/selling-partner-api-sdk) | DEFER | P2 | Seller SDK, not Amazon Ads. |
| R28 | [Airbyte](https://github.com/airbytehq/airbyte) | REFERENCE/OPTIONAL | P1 | Existing instance only if faster; license per component; sync semantics. |
| R29 | [Nango](https://github.com/NangoHQ/nango) | OPTIONAL | P1 | OAuth gateway if existing approved deployment; custom signing may be needed. |
| R30 | [n8n](https://github.com/n8n-io/n8n) | ADOPT | P0 | Internal scheduler, webhooks, alerts; check commercial use. |
| R31 | [Metabase](https://github.com/metabase/metabase) | ADOPT | P0 | Internal BI; no public tenant data; embedding license check. |
| R32 | [dbt Ad Reporting](https://github.com/fivetran/dbt_ad_reporting) | ADAPT | P0/P1 | SQL/data model, Fivetran schema mapping required. |
| R33 | [dbt Shopify](https://github.com/fivetran/dbt_shopify) | REFERENCE | P1 | Order/refund models. |
| R34 | [AutoPost](https://github.com/aialvi/autopost) | REFERENCE | P1 | Profit/attribution UI; no license confirmed, no copying. |
| R35 | [Agoranomos](https://github.com/agoranomos/agoranomos) | REFERENCE | P1 | BI pipeline, dbt, pre-alpha. |
| R36 | [Rudder Transformer](https://github.com/rudderlabs/rudder-transformer) | REFERENCE | P1 | Conversion event mapping; license/destination verification. |
| R37 | [Snowplow Attribution](https://github.com/snowplow/dbt-snowplow-attribution) | REFERENCE | P2 | Multi-touch logic if enough data; license check. |
| R38 | [Claude Ads](https://github.com/AgriciDaniel/claude-ads) | ADOPT | P2 | Python audit/read-only, no live write adapters in prior review. |
| R39 | [Meridian](https://github.com/google/meridian) | DEFER | P2 | MMM only after data volume/quality. |
| R40 | [PyMC Marketing](https://github.com/pymc-labs/pymc-marketing) | DEFER | P2 | CLV/MMM. |
| R41 | [dlt](https://github.com/dlt-hub/dlt) | OPTIONAL | P2 | Python data ingestion, only if necessary. |
| R42 | [Bootstrap](https://github.com/twbs/bootstrap) | ADOPT | P0 | Pin 5.3.8 (MIT) for local dashboard CSS. See [P0-002 evidence](../evidence/P0-002.md). |
| R43 | [TikTok Shop npm SDK](https://www.npmjs.com/package/tiktok-shop-api) | ADOPT | P0 | Pin 0.1.1, MIT, generated Orders and Returns client. |
| R44 | [KiotViet npm SDK](https://www.npmjs.com/package/kiotviet-client-sdk) | ADOPT | P0/P1 | Pin 0.5.0, MIT, invoice and return reads scoped by branch. |
| R45 | [node-postgres](https://github.com/brianc/node-postgres) | ADOPT | P0 | Pin pg 8.23.1, MIT, parameterized scoped worker calls. |
| R46 | [Chart.js](https://github.com/chartjs/Chart.js) | ADOPT | P0 | Pin 4.5.1, MIT, local trend and breakdown charts. |
| R47 | [Tabler](https://github.com/tabler/tabler) | REFERENCE | P1 | Reviewed 1.4.0, MIT. Existing Bootstrap components cover the UI needs without a second stylesheet. |

## Decision tree
1. Can existing runtime read authorized data with a bounded test, in <= half-day spike? Adopt, pin and wrap.
2. Does candidate lack one resource? Add thin official SDK adapter; do not replace whole stack.
3. Is implementation hosted-only, stale, unlicensed, or hard to isolate? Reject for production; reference or fallback.
4. No API permission? Authorized CSV, manual import or select another source. Do not create bypasses.
5. For writes, separate read/write runtime permissions and approvals; no provider-wide enablement.

Record actual selected commit/license and dependency notices in SOURCE_AUDIT; links above are candidates, not approved dependencies.
