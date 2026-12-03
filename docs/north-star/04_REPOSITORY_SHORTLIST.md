# 04 — Top repositories & concrete integration playbook

Priority is functional leverage, not GitHub stars. “Adopt” means conditional on exact pin, license and test. No claim applications ran in user's workspace. Catalog lists research leads beyond shortlist.

| Rank / role | Repo | Adopt / adapt exactly | Validation / fallback |
|---|---|---|---|
| 1 Main application | [Adport](https://github.com/ynnickw/adport) | Clone full repo; `apps/cloud`, Supabase Auth, connections/OAuth, reports, policy, API/MCP, provider packages | run pinned local docs; real browser; Nalarin or existing shell if fail |
| 2 Commerce app | [VentaSync](https://github.com/VentaVerse/ventasync) | Run standalone Community UI + shop connectors, orders/products/inventory, API/export | AGPL approval, community/pro split; existing SDK path if fail |
| 3 Alternative main | [Nalarin](https://github.com/masgant99/nalarin-agentic-ads-studio) | Full Docker deployment, OAuth/account UI and ads ops | MIT candidate; compare actual UX + API; choose only one main |
| 4 Existing analytics | MarCom OS P0-004 | Preserve DB, worker, CSV, direct reads, six adapters, SQL; expose analytics deep links | run regression suite; no rewrite |
| 5 Ads intelligence | [Claude Ads](https://github.com/AgriciDaniel/claude-ads) | adopt offline snapshot ingest/diagnose/score/render CLI, supported coverage rules | no claim live connector; run compatible Python env, no score if insufficient |
| 6 Ads fallback | [Get MCP Ads](https://github.com/get-mcp-ads) | Meta/Google/TikTok per-provider clients/tools, preview-first writes if verified | one primary provider per resource; read allowlist |
| 7 Shopee | [shopee-sdk](https://github.com/congminh1254/shopee-sdk) + [shopee-mcp](https://github.com/congminh1254/shopee-mcp) | retain installed SDK 2.15.0; signing, token lifecycle, orders/products/finance; MCP auth callback reference | live seller authorization, exact market/endpoints |
| 8 TikTok Shop | [TikTok-Shop-Api-SDKs](https://github.com/isaackogan/TikTok-Shop-Api-SDKs) | retain package `tiktok-shop-api@0.1.1` as evidenced, verify origin/pin; generated signing, orders/refunds/products/finance | region/version/permissions; EasyCB or approved official SDK |
| 9 KiotViet | [epoxyteam/kiotviet-client-sdk](https://github.com/epoxyteam/kiotviet-client-sdk) | compare existing `kiotviet-client-sdk@0.5.0` (publish origin doivjpxx per P0-003, not assume same repo); invoices/returns/branches | reconcile actual package origin, API key grant |
| 10 Sales VN | [Sapo-MCP](https://github.com/nguyennguyenit/Sapo-MCP) | use isolated Private App read tools + orders/refund; alternative Pancake official API or existing CRM | scope/tenant/app license; no broad destructive tools |
| 11 Data transforms | [dbt_ad_reporting](https://github.com/fivetran/dbt_ad_reporting), [dbt_shopify](https://github.com/fivetran/dbt_shopify) | adapt SQL grain/mapping only, source schema not identical | preserve existing SQL; no mandatory dbt stack |
| 12 Orchestration | [n8n](https://github.com/n8n-io/n8n) | import inactive existing workflow, approve private instance, run internal worker | no embedded provider secrets; local runner fallback |
| 13 Attribution | [DP6 Marketing Attribution](https://github.com/DP6/Marketing-Attribution-Models), [Snowplow attribution](https://github.com/snowplow/dbt-snowplow-attribution) | model/tests or package if license permits; start deterministic ID match | do not assume events exist; unmatched explicit |
| 14 Event activation | [Rudder Transformer](https://github.com/rudderlabs/rudder-transformer), [DP6 marketing-data-sync](https://github.com/DP6/marketing-data-sync) | destination mapping and approved event uploads | permission/consent/dedup; use one route per event |
| 15 Official SDK fallback | [Meta SDK](https://github.com/meta/facebook-nodejs-business-sdk), [Google Ads Python](https://github.com/googleads/google-ads-python), [TikTok Business](https://github.com/tiktok/tiktok-business-api-sdk) | fill precise provider capability gaps | verify version & current scopes |
| 16 References | [AutoPost](https://github.com/aialvi/autopost), [Lemon Ecom](https://github.com/MakeSomeFakeNews/lemon-ecom) | study UX, profit/settlement; no code copied unless license approved | no license confirmed for AutoPost; GPL Lemon |

## Adoption sequence
A. Run full apps first, browser screenshot & capability inventory. B. Select one shell and commerce subsystem. C. Link existing analytics, preserve working data. D. Activate one authorized Ads + Sales pair, prove live read and sync, then repeat for all core. E. Add remaining functions via upstream tools. F. Introduce attribution and controlled write. G. Expand coverage. Each slice yields a working user action, not just source audit.

## Full app acceptance before customizing
- Cold start from pinned checkout, clean env, documented local launch, sign-in, protected routes, actual functions vs demo, persistence across restart.
- List exact source paths/exports and UI routes actually exercised. Record auth requirements & missing features; do not count uncalled SDK methods as user features.
- Prefer upstream UI as-is; minimal branding/nav. Do not duplicate Ads/Commerce CRUD in MarCom if native app serves it.
- For commercial/source-available license, internal use is not automatic permission; AGPL network source obligations may apply. Owner decides, with legal review where necessary. No license = reference only, no copying or modification absent permission.
