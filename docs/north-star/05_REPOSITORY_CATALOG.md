# 05 — Repository catalog (research inventory)

Tổng hợp các repo đã xuất hiện trong các lượt nghiên cứu trước, thêm vài lead từ lần đối chiếu này và dependency thực tế. Bao gồm repo liên quan gián tiếp, SDK chính thức, community và ứng viên Việt Nam. Không phải danh sách dependency phải clone toàn bộ. `LEAD` = chưa xác minh tồn tại/đổi tên/license/runtime; `REFERENCE` = đọc thiết kế, không copy khi chưa có license. `CANDIDATE` = cần audit. Các nhãn không xác nhận live hoặc license. Official SDK vẫn cần API permission; community SDK có thể gọi official endpoints. Không sử dụng reverse engineering để vượt quyền. Giữ R01–R41 trong register cũ; catalog dùng slug làm khóa, không thay ID.

## Full applications / advertising / commerce

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [ynnickw/adport](https://github.com/ynnickw/adport) | Main shell + Ads operations | RUN FIRST |
| [masgant99/nalarin-agentic-ads-studio](https://github.com/masgant99/nalarin-agentic-ads-studio) | Full Ads app alternative | RUN FALLBACK |
| [aialvi/autopost](https://github.com/aialvi/autopost) | Marketing to revenue, P&L, Shopify | REFERENCE license unresolved |
| [VentaVerse/ventasync](https://github.com/VentaVerse/ventasync) | Multi-marketplace ERP | RUN conditional AGPL |
| [MakeSomeFakeNews/lemon-ecom](https://github.com/MakeSomeFakeNews/lemon-ecom) | Cross-border ERP, settlement | REFERENCE GPL; fallback conditional |
| [agoranomos/agoranomos](https://github.com/agoranomos/agoranomos) | Marketing BI, dbt/dlt | REFERENCE pre-alpha |
| [bhavipopli/open-commerce-ops](https://github.com/bhavipopli/open-commerce-ops) | Shopify and Google Ads operations | CANDIDATE |
| [rtx9/adhub](https://github.com/rtx9/adhub) | Auth, templates, PPC resources | REFERENCE partial |
| [codustry/marketeer](https://github.com/codustry/marketeer) | Omnichannel marketing/commerce | LEAD documentation-heavy |
| [forint573/erp-integrator-vortex](https://github.com/forint573/erp-integrator-vortex) | ERP connector platform | LEAD implementation not established |
| [curtiskline/meta-ads-manager](https://github.com/curtiskline/meta-ads-manager) | Meta dashboard | CANDIDATE |
| [clawnify/OpenAdsReport](https://github.com/clawnify/OpenAdsReport) | Ads report UI | LEAD hosted dependency |
| [chirag127/Campaign-Manager](https://github.com/chirag127/Campaign-Manager) | Campaign and lead dashboard | LEAD |
| [frappe/erpnext](https://github.com/frappe/erpnext) | ERP/CRM/accounting | DEFER |
| [odoo/odoo](https://github.com/odoo/odoo) | ERP and marketing modules | DEFER community vs enterprise |
| [OCA/connector](https://github.com/OCA/connector) | Odoo integration framework | REFERENCE |
| [vendurehq/vendure](https://github.com/vendurehq/vendure) | Headless commerce alternative, new lead | DEFER not marketplace connector |

## Official SDK / API

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [googleads/google-ads-python](https://github.com/googleads/google-ads-python) | Google Ads Python | FALLBACK official |
| [googleads/google-ads-java](https://github.com/googleads/google-ads-java) | Google Ads Java | DEFER official |
| [googleads/google-ads-php](https://github.com/googleads/google-ads-php) | Google Ads PHP | DEFER official |
| [googleads/google-ads-dotnet](https://github.com/googleads/google-ads-dotnet) | Google Ads .NET | DEFER official |
| [googleads/googleads-python-lib](https://github.com/googleads/googleads-python-lib) | Ad Manager SOAP legacy, not modern Ads | REFERENCE |
| [googleapis/google-cloud-python](https://github.com/googleapis/google-cloud-python) | GA4/BigQuery client libraries | CANDIDATE official |
| [googleapis/google-api-nodejs-client](https://github.com/googleapis/google-api-nodejs-client) | Google APIs | CANDIDATE official |
| [meta/facebook-python-business-sdk](https://github.com/meta/facebook-python-business-sdk) | Meta business APIs | FALLBACK official |
| [meta/facebook-nodejs-business-sdk](https://github.com/meta/facebook-nodejs-business-sdk) | Meta business APIs | FALLBACK official |
| [facebook/facebook-php-business-sdk](https://github.com/facebook/facebook-php-business-sdk) | Meta business APIs | DEFER official |
| [facebook/facebook-java-business-sdk](https://github.com/facebook/facebook-java-business-sdk) | Meta business APIs | DEFER official |
| [tiktok/tiktok-business-api-sdk](https://github.com/tiktok/tiktok-business-api-sdk) | TikTok Business API | FALLBACK official |
| [BingAds/BingAds-Python-SDK](https://github.com/BingAds/BingAds-Python-SDK) | Microsoft Ads | DEFER official |
| [amzn/selling-partner-api-sdk](https://github.com/amzn/selling-partner-api-sdk) | Amazon seller SDK | DEFER official |
| [amzn/selling-partner-api-models](https://github.com/amzn/selling-partner-api-models) | Amazon seller API schema | REFERENCE official |
| [Shopify/shopify-app-js](https://github.com/Shopify/shopify-app-js) | Shopify app and API | CANDIDATE official |
| [Shopify/shopify-api-js](https://github.com/Shopify/shopify-api-js) | Shopify API legacy/status check | REFERENCE official |
| [Shopify/shopify_python_api](https://github.com/Shopify/shopify_python_api) | Shopify Python | DEFER official |
| [woocommerce/woocommerce-rest-api-js-lib](https://github.com/woocommerce/woocommerce-rest-api-js-lib) | WooCommerce API | CANDIDATE official |
| [ebay/ebay-oauth-nodejs-client](https://github.com/ebay/ebay-oauth-nodejs-client) | eBay auth only | DEFER official |
| [Opteo/google-ads-api](https://github.com/Opteo/google-ads-api) | Google Ads community TS | FALLBACK |

## MCP / Ads CLI / marketing audit

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [get-mcp-ads/meta-ads-mcp-server](https://github.com/get-mcp-ads/meta-ads-mcp-server) | Meta read/write tools | FALLBACK |
| [get-mcp-ads/google-ads-mcp-server](https://github.com/get-mcp-ads/google-ads-mcp-server) | Google read/write tools | FALLBACK |
| [get-mcp-ads/tiktok-ads-mcp-server](https://github.com/get-mcp-ads/tiktok-ads-mcp-server) | TikTok read/write tools | FALLBACK |
| [RoyAzran/mcp-ads](https://github.com/RoyAzran/mcp-ads) | Multi Ads MCP | CANDIDATE |
| [mharnett/mcp-marketing-suite](https://github.com/mharnett/mcp-marketing-suite) | Ads/GA4/Search tools | CANDIDATE |
| [pipeboard-co/meta-ads-mcp](https://github.com/pipeboard-co/meta-ads-mcp) | Meta Ads MCP | CANDIDATE verify hosted needs |
| [pipeboard-co/pipeboard-cli](https://github.com/pipeboard-co/pipeboard-cli) | Hosted gateway CLI | REFERENCE dependency |
| [Synter-Media-AI/mcp-server](https://github.com/Synter-Media-AI/mcp-server) | Hosted service MCP client | REFERENCE not full backend |
| [googleads/google-ads-mcp](https://github.com/googleads/google-ads-mcp) | Official Google MCP | FALLBACK read allowlist |
| [diorrego/mkt-cli](https://github.com/diorrego/mkt-cli) | Rust Ads CLI | FALLBACK |
| [AgriciDaniel/claude-ads](https://github.com/AgriciDaniel/claude-ads) | Offline marketing audit engine | ADOPT diagnostic |
| [imrenagicom/adsctl](https://github.com/imrenagicom/adsctl) | Meta CLI new search lead | CANDIDATE no OAuth provisioning |

## Marketplace SDK / Vietnam

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [congminh1254/shopee-sdk](https://github.com/congminh1254/shopee-sdk) | Shopee Open API v2 | ADOPT existing |
| [congminh1254/shopee-mcp](https://github.com/congminh1254/shopee-mcp) | Shopee MCP, auth callback | REFERENCE/ADAPT |
| [EcomPHP/shopee-php](https://github.com/EcomPHP/shopee-php) | Shopee PHP | FALLBACK |
| [EcomPHP/lazada-php](https://github.com/EcomPHP/lazada-php) | Lazada PHP | FALLBACK |
| [EcomPHP/tiktokshop-php](https://github.com/EcomPHP/tiktokshop-php) | TikTok Shop PHP | FALLBACK |
| [isaackogan/TikTok-Shop-Api-SDKs](https://github.com/isaackogan/TikTok-Shop-Api-SDKs) | TikTok Shop OpenAPI/SDK | ADOPT verify published package |
| [ipfans/tiktok](https://github.com/ipfans/tiktok) | TikTok Shop Go | CANDIDATE |
| [easycb/easycb-go](https://github.com/easycb/easycb-go) | Shopee/Lazada/TikTok Shop/other | FALLBACK |
| [toanprof/ecom-connector](https://github.com/toanprof/ecom-connector) | VN multi-marketplace TS | REFERENCE incomplete mappings |
| [QuoVadis86/shopee-sdk](https://github.com/QuoVadis86/shopee-sdk) | Shopee Go | LEAD |
| [Naputt1/shopee-v2-go](https://github.com/Naputt1/shopee-v2-go) | Shopee Go | LEAD |
| [quangnamttp/shopee](https://github.com/quangnamttp/shopee) | Shopee affiliate examples | REFERENCE not seller API |
| [xKeNcHii/lazada-sdk](https://github.com/xKeNcHii/lazada-sdk) | Lazada TypeScript | LEAD no confirmed license |
| [epoxyteam/kiotviet-client-sdk](https://github.com/epoxyteam/kiotviet-client-sdk) | KiotViet SDK candidate | CANDIDATE compare package origin |
| [epoxyteam/kiotviet-fnb-sdk](https://github.com/epoxyteam/kiotviet-fnb-sdk) | KiotViet F&B | CANDIDATE |
| [hi02102002/kiotviet-sdk](https://github.com/hi02102002/kiotviet-sdk) | KiotViet community SDK | LEAD |
| [tunv777/kiotviet-client-sdk](https://github.com/tunv777/kiotviet-client-sdk) | KiotViet community SDK | LEAD |
| [nguyenthieutoan/n8n-nodes-kiotviet-official](https://github.com/nguyenthieutoan/n8n-nodes-kiotviet-official) | Community n8n node despite name | CANDIDATE |
| [nguyennguyenit/Sapo-MCP](https://github.com/nguyennguyenit/Sapo-MCP) | Sapo Private App read/write | CANDIDATE isolate |
| [hmphu/mysapo.vn](https://github.com/hmphu/mysapo.vn) | Sapo API reference | LEAD |
| [Haravan/Omni_OAuth2_nodejs](https://github.com/Haravan/Omni_OAuth2_nodejs) | Haravan official old OAuth sample | REFERENCE |
| [Haravan/Omni_OAuth2_php](https://github.com/Haravan/Omni_OAuth2_php) | Haravan official old OAuth sample | REFERENCE |
| [NguyenDuyPhong/haravan_api_php](https://github.com/NguyenDuyPhong/haravan_api_php) | Haravan PHP community | LEAD |
| [puleeno/nhanh-vn-sdk](https://github.com/puleeno/nhanh-vn-sdk) | Nhanh.vn PHP SDK | LEAD license unresolved |
| [zaloplatform/zalo-php-sdk](https://github.com/zaloplatform/zalo-php-sdk) | Zalo OA official | CANDIDATE |
| [zaloplatform/zalo-java-sdk](https://github.com/zaloplatform/zalo-java-sdk) | Zalo OA official | CANDIDATE |
| [field-vn/zalo](https://github.com/field-vn/zalo) | Zalo OA Laravel | CANDIDATE |
| [NightOwl-VN/zalobot-sdk](https://github.com/NightOwl-VN/zalobot-sdk) | Zalo Bot | LEAD |
| [tikivn/open-api-samples](https://github.com/tikivn/open-api-samples) | Tiki old official samples | REFERENCE |
| [phuctranfxvn/open-api-docs](https://github.com/phuctranfxvn/open-api-docs) | Tiki docs | LEAD |

## Data integration / orchestration

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [airbytehq/airbyte](https://github.com/airbytehq/airbyte) | ETL sources, connector patterns | OPTIONAL license per module |
| [NangoHQ/nango](https://github.com/NangoHQ/nango) | OAuth token gateway | OPTIONAL license check |
| [dlt-hub/dlt](https://github.com/dlt-hub/dlt) | Python ingestion | OPTIONAL |
| [ota2000/dlt-community-sources](https://github.com/ota2000/dlt-community-sources) | Community data sources | LEAD |
| [meltano/meltano](https://github.com/meltano/meltano) | Singer integration | OPTIONAL |
| [activepieces/activepieces](https://github.com/activepieces/activepieces) | Workflow integrations | FALLBACK |
| [n8n-io/n8n](https://github.com/n8n-io/n8n) | Internal orchestration | ADOPT existing workflow |
| [apache/airflow](https://github.com/apache/airflow) | Pipeline orchestration | DEFER |
| [dagster-io/dagster](https://github.com/dagster-io/dagster) | Data orchestration | DEFER |
| [PrefectHQ/prefect](https://github.com/PrefectHQ/prefect) | Workflow runtime | DEFER |
| [supabase/supabase](https://github.com/supabase/supabase) | Database/auth stack | ADOPT existing |
| [PostgREST/postgrest](https://github.com/PostgREST/postgrest) | HTTP gateway | ADOPT existing |

## Events / conversion / attribution / MMM

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [rudderlabs/rudder-server](https://github.com/rudderlabs/rudder-server) | CDP event delivery | OPTIONAL |
| [rudderlabs/rudder-transformer](https://github.com/rudderlabs/rudder-transformer) | Destination mapping | REFERENCE/ADAPT |
| [jitsucom/jitsu](https://github.com/jitsucom/jitsu) | Event pipeline | OPTIONAL |
| [snowplow/snowplow](https://github.com/snowplow/snowplow) | Behavior tracking | OPTIONAL |
| [DP6/marketing-data-sync](https://github.com/DP6/marketing-data-sync) | Conversion/audience activation | REFERENCE older code |
| [valmi-io/valmi-activation](https://github.com/valmi-io/valmi-activation) | Reverse ETL | LEAD |
| [Multiwoven/multiwoven](https://github.com/Multiwoven/multiwoven) | Reverse ETL | LEAD prior lookup 404 |
| [drt-hub/drt](https://github.com/drt-hub/drt) | Reverse ETL | LEAD |
| [spacedog69/attribution-lab](https://github.com/spacedog69/attribution-lab) | Attribution demo | LEAD |
| [fivetran/dbt_ad_reporting](https://github.com/fivetran/dbt_ad_reporting) | Ads reporting models | ADAPT existing logic |
| [fivetran/dbt_shopify](https://github.com/fivetran/dbt_shopify) | Shopify reporting models | REFERENCE |
| [snowplow/dbt-snowplow-attribution](https://github.com/snowplow/dbt-snowplow-attribution) | Multi-touch attribution | CANDIDATE license check |
| [snowplow/dbt-snowplow-fractribution](https://github.com/snowplow/dbt-snowplow-fractribution) | Fractional attribution | LEAD |
| [DP6/Marketing-Attribution-Models](https://github.com/DP6/Marketing-Attribution-Models) | Attribution models | CANDIDATE |
| [google/meridian](https://github.com/google/meridian) | MMM | DEFER until enough data |
| [facebookexperimental/Robyn](https://github.com/facebookexperimental/Robyn) | MMM | DEFER |
| [pymc-labs/pymc-marketing](https://github.com/pymc-labs/pymc-marketing) | MMM/CLV | DEFER |
| [tracking202/prosper202](https://github.com/tracking202/prosper202) | PPC tracking | LEAD license check |
| [getcoherence/openpartner](https://github.com/getcoherence/openpartner) | Affiliate/creator attribution | CANDIDATE |
| [dubinc/dub](https://github.com/dubinc/dub) | Link tracking and conversion | CANDIDATE license per module |

## Social / CRM / web analytics

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [gitroomhq/postiz-app](https://github.com/gitroomhq/postiz-app) | Social publishing | CANDIDATE |
| [postiz-app/postiz-app](https://github.com/postiz-app/postiz-app) | Possible renamed/alias upstream, resolve canonical | LEAD |
| [inovector/mixpost](https://github.com/inovector/mixpost) | Social scheduling | CANDIDATE community vs pro |
| [mautic/mautic](https://github.com/mautic/mautic) | Marketing automation | CANDIDATE |
| [chatwoot/chatwoot](https://github.com/chatwoot/chatwoot) | Omnichannel inbox | CANDIDATE |
| [twentyhq/twenty](https://github.com/twentyhq/twenty) | CRM | CANDIDATE |
| [erxes/erxes](https://github.com/erxes/erxes) | Customer experience/marketing | CANDIDATE |
| [dittofeed/dittofeed](https://github.com/dittofeed/dittofeed) | Customer journeys | CANDIDATE |
| [espocrm/espocrm](https://github.com/espocrm/espocrm) | CRM | CANDIDATE |
| [PostHog/posthog](https://github.com/PostHog/posthog) | Product analytics | OPTIONAL |
| [matomo-org/matomo](https://github.com/matomo-org/matomo) | Web/ecommerce analytics | OPTIONAL |
| [plausible/analytics](https://github.com/plausible/analytics) | Web analytics | OPTIONAL |
| [umami-software/umami](https://github.com/umami-software/umami) | Web analytics | OPTIONAL |
| [Openpanel-dev/openpanel](https://github.com/Openpanel-dev/openpanel) | Web/product analytics | OPTIONAL |

## BI / dashboard / UI / testing

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [metabase/metabase](https://github.com/metabase/metabase) | Private BI | OPTIONAL license and access |
| [apache/superset](https://github.com/apache/superset) | BI | OPTIONAL |
| [getredash/redash](https://github.com/getredash/redash) | SQL dashboard | OPTIONAL |
| [lightdash/lightdash](https://github.com/lightdash/lightdash) | dbt BI | OPTIONAL |
| [evidence-dev/evidence](https://github.com/evidence-dev/evidence) | SQL reports | OPTIONAL |
| [grafana/grafana](https://github.com/grafana/grafana) | Operational monitoring | OPTIONAL |
| [dbt-labs/dbt-core](https://github.com/dbt-labs/dbt-core) | Transforms | OPTIONAL |
| [twbs/bootstrap](https://github.com/twbs/bootstrap) | Existing UI components | ADOPT existing |
| [tabler/tabler](https://github.com/tabler/tabler) | Bootstrap UI template | CANDIDATE if shell fails |
| [chartjs/Chart.js](https://github.com/chartjs/Chart.js) | Charts | CANDIDATE |
| [apache/echarts](https://github.com/apache/echarts) | Charts alternative | OPTIONAL |
| [TanStack/table](https://github.com/TanStack/table) | Tables | OPTIONAL |
| [olifolkerd/tabulator](https://github.com/olifolkerd/tabulator) | Interactive data table | OPTIONAL |
| [microsoft/playwright-python](https://github.com/microsoft/playwright-python) | Browser E2E | ADOPT existing |

## Discovery lists (not applications)

| Repository | Phạm vi | Hướng sử dụng |
|---|---|---|
| [hermoso-ai/awesome-ai-ads](https://github.com/hermoso-ai/awesome-ai-ads) | Ads discovery | LEAD |
| [ridloabelian/awesome-meta-platform](https://github.com/ridloabelian/awesome-meta-platform) | Meta discovery | LEAD |
| [mbuzzco/awesome-attribution](https://github.com/mbuzzco/awesome-attribution) | Attribution discovery | LEAD |
| [lifesight/awesome-marketing-measurement](https://github.com/lifesight/awesome-marketing-measurement) | Measurement discovery | LEAD |

## Official endpoints / organizations / discovery (không tính repo riêng)

- [Meta Ads MCP](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview); [Marketing API](https://developers.facebook.com/docs/marketing-apis/).
- [TikTok Business API](https://business-api.tiktok.com/portal/docs); [TikTok MCP authorization](https://business-api.tiktok.com/portal/docs/mcp-authorization/v1.3); [TikTok Shop Partner Center](https://partner.tiktokshop.com/).
- [Google Ads API](https://developers.google.com/google-ads/api/docs/start); [Shopee Open Platform](https://open.shopee.com/); [Lazada Open Platform](https://open.lazada.com/).
- [Pancake POS developers](https://dev.pos.pancake.vn/developers/en); [Sapo API](https://support.sapo.vn/gioi-thieu-api); [Nhanh.vn](https://developers.nhanh.group/app/); [Tiki](https://open.tiki.vn/web).
- [Haravan org](https://github.com/Haravan), [Zalo platform](https://github.com/zaloplatform), [EcomPHP](https://github.com/EcomPHP), [Get MCP Ads](https://github.com/get-mcp-ads), [MeltanoLabs](https://github.com/MeltanoLabs).
- Topics: [shopee-api](https://github.com/topics/shopee-api), [lazada-api](https://github.com/topics/lazada-api), [marketing-attribution](https://github.com/topics/marketing-attribution), [marketing-dashboard](https://github.com/topics/marketing-dashboard), [campaign-management](https://github.com/topics/campaign-management), [reverse-etl](https://github.com/topics/reverse-etl).
- Earlier unresolved links (do not treat as usable): `Haravan/haravan_php_api` returned unverified; preserve as search lead only. Multiwoven returned 404 previously; resolve official replacement if useful.

**Count: 144 distinct GitHub repository links** (including alias/uncertain leads; not all verified). No claim of exhaustive GitHub coverage.
