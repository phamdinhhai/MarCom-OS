# Connector source matrix

| Provider | Adopted source | Version / commit | License | Authentication | Supported operations | Fixture evidence |
|---|---|---|---|---|---|---|
| Meta Ads | Adport `apps/cloud/lib/cloud/provider-oauth.ts`, `packages/connectors/ads/adport.js` | Adport fork `0041e85d`, upstream `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` | Apache-2.0 | Facebook Login for Business OAuth, `ads_read`/`ads_management` | Account discovery, campaigns, daily insights, audit | `npm.cmd test`, provider fixture suite |
| Google Ads | Adport `apps/cloud/lib/cloud/google-oauth.ts`, `packages/connectors/ads/google.js` | Same pin | Apache-2.0 | Google OAuth 2.0 refresh token | Customer/account discovery, campaigns, daily reports | `npm.cmd test`, provider fixture suite |
| TikTok Ads | Adport `apps/cloud/lib/cloud/provider-oauth.ts`, `packages/connectors/ads/tiktok.js` | Same pin | Apache-2.0 | TikTok for Business OAuth | Advertiser discovery, campaigns, daily reports | `npm.cmd test`, provider fixture suite |
| Shopee | MarCom `packages/connectors/commerce/shopee.js` and installed Shopee SDK adapter | Root HEAD `628cb64` | Recorded in SOURCE_AUDIT | Partner signing, shop access/refresh token | Shop, product, order, return reads and sync | `npm.cmd test`, `python -B scripts/local_dashboard.py --test --browser` |
| TikTok Shop | MarCom `packages/connectors/commerce/tiktok_shop.js` and installed SDK adapter | Root HEAD `628cb64` | Recorded in SOURCE_AUDIT | App key/secret, access token, shop cipher | Shop, product, order, return reads and sync | `npm.cmd test`, fixture suite |
| KiotViet | MarCom `packages/connectors/commerce/kiotviet.js` and installed SDK adapter | Root HEAD `628cb64` | Recorded in SOURCE_AUDIT | Client credentials, retailer and branch context | Branch, invoice, product and return reads and sync | `npm.cmd test`, fixture suite |

The main shell adopts Adport's OAuth broker and the MarCom engine retains the server-side commerce adapters. No browser credential or token handoff is used.

